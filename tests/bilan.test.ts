import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import type { DepenseSaisie } from '../src/commun/types'
import type { Contexte } from '../src/noyau/base'
import { anneesBilan, enregistrerBilan, lireBilan } from '../src/noyau/bilan'
import { enregistrerDepense, listerDepenses, supprimerDepense } from '../src/noyau/depenses'
import { ecrireExcelSecours } from '../src/noyau/excel'
import { exporterBilan } from '../src/noyau/exportBilan'
import { corrigerPiece, creerAvoir, creerPiece, enregistrerBrouillon, enregistrerPaiement, lirePieceDetail } from '../src/noyau/pieces'
import { lireProjetDetail } from '../src/noyau/projets'
import { client, contexte, dossierTemporaire, emettre, heure, POPPLER, projet, saisie, texte } from './aide'

const depense = (ctx: Contexte, plus: Partial<DepenseSaisie>) => enregistrerDepense(ctx, {
  date: '2026-03-10', numero: '', montant: 10000, categorie: 'marchandises', fournisseur: 'Bois Inventé SA', description: 'Panneaux',
  justificatif: 'facture', payeLe: '2026-03-10', ...plus,
})

/** Pièce datée, émise, à partir d'une demande en montant. */
async function acompte(ctx: Contexte, projetId: number, montant: number, date: string) {
  const p = creerPiece(ctx, { type: 'DA', projetId, base: { sorte: 'montant', montant, description: 'Acompte' } })
  enregistrerBrouillon(ctx, p.id, saisie(p, { date }))
  return emettre(ctx, p.id)
}

test('dépenses : numérotées par année, modifiées et supprimées', () => {
  const ctx = contexte()
  const a = depense(ctx, {})
  expect(a.numero).toBe('1')
  expect(depense(ctx, {}).numero).toBe('2')
  expect(depense(ctx, { date: '2025-12-31' }).numero).toBe('1')
  expect(enregistrerDepense(ctx, { ...a, montant: 12000 }).montant).toBe(12000)
  supprimerDepense(ctx, a.id)
  expect(listerDepenses(ctx)).toHaveLength(2)
  expect(() => depense(ctx, { montant: 0 })).toThrow(/montant/)
  expect(() => depense(ctx, { date: '2026-02-30' })).toThrow(/date/)
})

test('bilan : facturé, encaissé, dépenses par catégorie et état au 31 décembre', async () => {
  const ctx = contexte()
  ctx.aujourdhui = () => '2027-02-01'
  const p = projet(ctx, client(ctx).id)
  const da = await acompte(ctx, p.id, 100000, '2025-12-15')
  enregistrerPaiement(ctx, { pieceId: da.id, date: '2026-01-05', montant: 100000, note: '' })
  const da2 = await acompte(ctx, p.id, 50000, '2026-06-01')
  enregistrerPaiement(ctx, { pieceId: da2.id, date: '2026-07-01', montant: 20000, note: '' })
  enregistrerPaiement(ctx, { pieceId: da2.id, date: '2027-01-10', montant: 30000, note: '' })
  depense(ctx, { montant: 30000, payeLe: null })
  depense(ctx, { montant: 500000, categorie: 'immobilisations', payeLe: '2027-01-15' })
  depense(ctx, { montant: -1000 })
  depense(ctx, { date: '2025-05-01', montant: 700, categorie: 'carburant', payeLe: '2025-05-01' })

  const b = lireBilan(ctx, 2026)
  expect(b).toMatchObject({
    provisoire: false, factureCents: 50000, encaisseCents: 120000, depensesCents: 529000, immobilisationsCents: 500000,
    resultatCents: 21000, acomptesCents: 50000, acomptesOuvertsCents: 150000,
  })
  expect(b.categories.find((c) => c.categorie === 'marchandises')).toMatchObject({ montantCents: 29000, nombre: 2 })
  expect(b.ouvertes.map((o) => o.resteCents)).toEqual([30000])
  expect(b.dettes.map((d) => d.montant)).toEqual([30000, 500000])
  // Au 31.12.2025, l'acompte n'était pas encore payé.
  expect(lireBilan(ctx, 2025).ouvertes.map((o) => o.resteCents)).toEqual([100000])
  expect(anneesBilan(ctx)).toEqual([2027, 2026, 2025])
})

test('travaux en cours : heures non facturées à la date, moins les acomptes en montant', async () => {
  const ctx = contexte()
  ctx.aujourdhui = () => '2027-02-01'
  const c = client(ctx)
  const p = projet(ctx, c.id)
  heure(ctx, { projetId: p.id, date: '2026-11-02', heuresC: 8000, deplacement: 1000 })
  heure(ctx, { projetId: p.id, date: '2027-01-05', heuresC: 3000 })
  expect(lireBilan(ctx, 2026).travauxCents).toBe(84000)
  await acompte(ctx, p.id, 30000, '2026-12-01')
  expect(lireBilan(ctx, 2026).travaux.map((t) => t.montantCents)).toEqual([54000])
  // Une facture finale émise après le 31 décembre ne change pas l'état à cette date.
  const ff = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
  enregistrerBrouillon(ctx, ff.id, saisie(ff, { date: '2027-01-20' }))
  await emettre(ctx, ff.id)
  expect(lireBilan(ctx, 2026).travauxCents).toBe(54000)
  expect(lireBilan(ctx, 2027).travauxCents).toBe(0)

  const forfait = projet(ctx, c.id, { numero: '999', mode: 'forfait', montantPrevu: 50000 })
  heure(ctx, { projetId: forfait.id, date: '2026-12-01', heuresC: 9000 })
  expect(lireBilan(ctx, 2026).travaux.find((t) => t.id === forfait.id)?.montantCents).toBe(50000)
})

test('travaux en cours : à chaque étape, égaux au reste à facturer du projet', async () => {
  const ctx = contexte()
  const p = projet(ctx, client(ctx).id)
  const [e1, e2] = p.etapes.map((e) => e.id) as [number, number]
  const verifier = (attendu: number) => {
    expect(lireBilan(ctx, 2026).travauxCents).toBe(attendu)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(attendu)
  }
  heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 10000 })
  heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 4000 })
  verifier(140000)
  // Acompte sur les heures d'une étape, avec un rabais de 10 % : la finale le rattrapera.
  const da = creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [e1] } })
  enregistrerBrouillon(ctx, da.id, saisie(da, { rabaisType: 'pourcent', rabaisValeur: 1000 }))
  verifier(140000)
  await emettre(ctx, da.id)
  verifier(50000)
  // Acompte libre, puis avoir partiel sur le premier.
  await acompte(ctx, p.id, 20000, '2026-12-01')
  verifier(30000)
  const av = creerAvoir(ctx, da.id)
  enregistrerBrouillon(ctx, av.id, saisie(av, { lignes: [{ ...av.lignes[0]!, prix: 15000 }] }))
  await emettre(ctx, av.id)
  verifier(45000)
  const ff = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
  expect(ff.totalCents).toBe(45000)
  await emettre(ctx, ff.id)
  verifier(0)
  // Du travail repris après la finale.
  heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 1500 })
  verifier(15000)
})

test('avoir déduit, correction d’une autre année signalée, saisie à la main et seuil de TVA', async () => {
  const ctx = contexte()
  ctx.aujourdhui = () => '2027-02-01'
  const p = projet(ctx, client(ctx).id)
  const da = await acompte(ctx, p.id, 9_500_000, '2026-04-01')
  expect(lireBilan(ctx, 2026).alertes.join()).toMatch(/approche/)
  const av = creerAvoir(ctx, da.id)
  enregistrerBrouillon(ctx, av.id, saisie(av, { date: '2026-05-01', lignes: [{ ...av.lignes[0]!, prix: 100000 }] }))
  await emettre(ctx, av.id)
  expect(lireBilan(ctx, 2026)).toMatchObject({ factureCents: 9_400_000, acomptesOuvertsCents: 9_400_000 })

  const autre = await acompte(ctx, p.id, 1000, '2026-12-30')
  const v2 = corrigerPiece(ctx, autre.id)
  await emettre(ctx, v2.id)
  expect(lirePieceDetail(ctx, v2.id).date).toBe('2027-02-01')
  expect(lireBilan(ctx, 2026).alertes.join()).toMatch(/compte en 2027/)

  const b = enregistrerBilan(ctx, 2026, { stockCents: 250000, travauxCents: 40000, partPrivee: 2000, remarques: 'Bois en stock' })
  expect(b).toMatchObject({ travauxCents: 40000, saisi: { stockCents: 250000 } })
  expect(() => enregistrerBilan(ctx, 2026, { ...b.saisi, partPrivee: 20000 })).toThrow(/100/)
})

test('export en PDF et Excel, sans écraser un ancien, et Excel de secours avec les dépenses', async () => {
  const ctx = contexte()
  depense(ctx, {})
  const dossier = dossierTemporaire()
  const un = await exporterBilan(ctx, 2026, dossier)
  await exporterBilan(ctx, 2026, dossier)
  expect(readdirSync(join(dossier, 'Bilans')).sort()).toEqual([
    'Récapitulatif 2026 au 2026-12-23 (2).pdf', 'Récapitulatif 2026 au 2026-12-23 (2).xlsx',
    'Récapitulatif 2026 au 2026-12-23.pdf', 'Récapitulatif 2026 au 2026-12-23.xlsx',
  ])
  if (POPPLER) {
    const { readFileSync } = await import('node:fs')
    const contenu = texte(readFileSync(un.pdf)).join('\n')
    for (const attendu of ['Récapitulatif 2026', 'Marchandises', '100,00', 'Stock : pas saisi.']) expect(contenu).toContain(attendu)
  }
  await ecrireExcelSecours(ctx, dossier)
})
