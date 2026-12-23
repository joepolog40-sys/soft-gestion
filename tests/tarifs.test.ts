import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import type { ProjetSaisi } from '../src/commun/types'
import type { Contexte } from '../src/noyau/base'
import { lireBilan } from '../src/noyau/bilan'
import type { ContenuPiece } from '../src/noyau/contenu'
import { accepterDevis, creerDevis, emettreDevis, enregistrerDevis } from '../src/noyau/devis'
import {
  actualiserBrouillon, annulerAvoir, cheminPdf, corrigerPiece, creerAvoir, creerPiece, enregistrerBrouillon, lirePieceDetail, pdfDePiece,
} from '../src/noyau/pieces'
import { enregistrerProjet, lireProjetDetail } from '../src/noyau/projets'
import { enregistrerReglages, lireReglages } from '../src/noyau/reglages'
import { client, contexte, emettre, heure, POPPLER, projet, saisie, texte } from './aide'

// Passer de 90 à 100 francs ne change que la suite : jamais une facture, un acompte ni une année passée.

const changer = (ctx: Contexte, id: number, plus: Partial<ProjetSaisi>) => enregistrerProjet(ctx, { ...lireProjetDetail(ctx, id), ...plus })
const contenu = (ctx: Contexte, id: number) =>
  JSON.parse(ctx.base.une<{ contenu: string }>('SELECT contenu FROM pieces WHERE id = ?', id)!.contenu) as ContenuPiece
/** Quantité et prix des lignes d'heures et de déplacements qui comptent quelque chose. */
const comptees = (ctx: Contexte, id: number) => lirePieceDetail(ctx, id).lignes
  .filter((l) => l.quantite > 0 && (l.origine === 'heures' || l.origine === 'deplacement')).map((l) => [l.quantite, l.prix])

/** Un projet à 90 francs, avec 10 heures facturées en acompte et 5 pas encore. */
async function chantier(ctx: Contexte) {
  const p = projet(ctx, client(ctx).id, { tarifHoraire: 9000, tarifDeplacement: 3000 })
  const e = p.etapes[0]!.id
  heure(ctx, { projetId: p.id, etapeId: e, heuresC: 10000, deplacement: 1000 })
  const da = await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [e] } }).id)
  heure(ctx, { projetId: p.id, etapeId: e, heuresC: 5000, date: '2026-11-20' })
  return { p, e, da }
}

test('le tarif des réglages ne sert qu’aux nouveaux projets', async () => {
  const ctx = contexte()
  const { p, da } = await chantier(ctx)
  const brouillon = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
  const avant = [lireProjetDetail(ctx, p.id), lirePieceDetail(ctx, da.id), lirePieceDetail(ctx, brouillon.id), lireBilan(ctx, 2026)]
  const r = lireReglages(ctx)
  enregistrerReglages(ctx, { ...r, facturation: { ...r.facturation, tarifHoraire: 10000, tarifDeplacement: 5000 } })
  expect([lireProjetDetail(ctx, p.id), lirePieceDetail(ctx, da.id), lirePieceDetail(ctx, brouillon.id), lireBilan(ctx, 2026)]).toEqual(avant)
})

test('le nouveau tarif d’un projet ne vaut que pour ce qui n’est pas encore facturé', async () => {
  const ctx = contexte()
  const { p, da } = await chantier(ctx)
  const pdf = readFileSync(cheminPdf(ctx, da.id))
  const brouillon = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
  expect(brouillon.totalCents).toBe(45000)

  changer(ctx, p.id, { tarifHoraire: 10000, tarifDeplacement: 5000 })
  // L'acompte émis ne bouge pas : ni son montant, ni son PDF, ni ce qu'il représente dans le projet.
  expect(lirePieceDetail(ctx, da.id)).toEqual(da)
  expect(readFileSync(cheminPdf(ctx, da.id)).equals(pdf)).toBe(true)
  expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(50000)
  expect(lireProjetDetail(ctx, p.id).etapes[0]!.valeurCents).toBe(10 * 9000 + 3000 + 5 * 10000)
  // Le brouillon garde ses montants et prévient, jusqu'à « Reprendre ».
  expect(lirePieceDetail(ctx, brouillon.id)).toMatchObject({ totalCents: 45000, aActualiser: ['Le tarif du projet a changé.'] })
  const repris = actualiserBrouillon(ctx, brouillon.id)
  expect(repris.aActualiser).toEqual([])
  expect(comptees(ctx, brouillon.id)).toEqual([[10000, 9000], [5000, 10000], [1000, 3000]])
  expect(repris.totalCents).toBe(50000)

  await emettre(ctx, brouillon.id)
  expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
  // Le décompte joint montre les mêmes montants que la facture.
  if (POPPLER) {
    const page = texte(await pdfDePiece(ctx, brouillon.id)).join('\n')
    expect(page).toMatch(/Tarif horaire: 90,00 \/ 100,00/)
    expect(page.replace(/[\s'’]/g, '')).toContain('1400,00')
  }

  // Le travail suivant est au nouveau tarif, et une nouvelle hausse ne touche plus rien.
  heure(ctx, { projetId: p.id, heuresC: 1000, date: '2026-12-20' })
  changer(ctx, p.id, { tarifHoraire: 12000 })
  expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(12000)
})

test('un brouillon émis tel quel garde son tarif, sur la facture et sur le décompte', async () => {
  const ctx = contexte()
  const p = projet(ctx, client(ctx).id, { tarifHoraire: 9000 })
  heure(ctx, { projetId: p.id, heuresC: 4000 })
  const f = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
  changer(ctx, p.id, { tarifHoraire: 10000 })
  expect((await emettre(ctx, f.id)).totalCents).toBe(36000)
  expect(contenu(ctx, f.id).decompte!.etapes.flatMap((e) => e.lignes).map((l) => l.tarifHoraire)).toEqual([9000])
  expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
})

test('corriger une ancienne facture garde son tarif', async () => {
  const ctx = contexte()
  const p = projet(ctx, client(ctx).id, { tarifHoraire: 9000 })
  heure(ctx, { projetId: p.id, heuresC: 4000 })
  const f = await emettre(ctx, creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true }).id)
  changer(ctx, p.id, { tarifHoraire: 10000 })
  heure(ctx, { projetId: p.id, heuresC: 1000, date: '2026-12-01' })
  const v2 = corrigerPiece(ctx, f.id)
  expect(v2.totalCents).toBe(36000)
  // « Reprendre » ajoute l'heure oubliée au nouveau tarif, sans renchérir les anciennes.
  expect(actualiserBrouillon(ctx, v2.id).totalCents).toBe(46000)
  expect(comptees(ctx, v2.id)).toEqual([[4000, 9000], [1000, 10000]])
})

test('avec deux tarifs, changer ou retirer une ligne ne mélange pas les autres', async () => {
  const ctx = contexte()
  const { p } = await chantier(ctx)
  changer(ctx, p.id, { tarifHoraire: 10000 })
  const f = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true })
  const heures = (l: { origine: string; quantite: number }) => l.origine === 'heures' && l.quantite > 0
  // La ligne au nouveau tarif est renommée, l'autre retirée.
  const garder = f.lignes.filter((l) => !(heures(l) && l.prix === 9000)).map((l) => (heures(l) ? { ...l, description: 'Montage' } : l))
  const b = enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: garder }))
  expect(b.lignes.filter(heures)).toMatchObject([{ description: 'Montage', quantite: 5000, prix: 10000, modifiee: true }])
  heure(ctx, { projetId: p.id, etapeId: p.etapes[0]!.id, heuresC: 1000, date: '2026-12-02' })
  // Rien n'est compté deux fois : la ligne changée à la main reste, l'autre revient.
  const r = actualiserBrouillon(ctx, f.id)
  expect(r.lignes.filter(heures).map((l) => [l.description, l.quantite, l.prix, l.quantiteNotee])).toEqual([
    [lireReglages(ctx).facturation.libelleHeures, 10000, 9000, 10000], ['Montage', 5000, 10000, 6000]])
})

test('une année passée ne change plus : tarif, réglages, prix convenu, mode et archivage', async () => {
  const ctx = contexte()
  ctx.aujourdhui = () => '2026-12-20'
  const { p, da } = await chantier(ctx)
  const forfait = projet(ctx, p.clientId, { numero: '777', mode: 'forfait', montantPrevu: 30000, tarifHoraire: 9000 })
  heure(ctx, { projetId: forfait.id, heuresC: 8000 })
  const fini = projet(ctx, p.clientId, { numero: '888', archive: true })
  heure(ctx, { projetId: fini.id, heuresC: 1000 })
  const chiffres = () => { const { alertes: _, provisoire: __, ...b } = lireBilan(ctx, 2026); return b }
  const avant = chiffres()
  expect(avant.travaux.map((t) => t.montantCents)).toEqual([45000, 30000])

  ctx.aujourdhui = () => '2027-02-10'
  const r = lireReglages(ctx)
  enregistrerReglages(ctx, { ...r, facturation: { ...r.facturation, tarifHoraire: 15000 } })
  changer(ctx, p.id, { tarifHoraire: 10000, tarifDeplacement: 9900 })
  changer(ctx, forfait.id, { tarifHoraire: 12000, montantPrevu: 90000 })
  expect(chiffres()).toEqual(avant)
  // Un devis accepté en 2027 ne change pas le prix convenu de 2026.
  const d = creerDevis(ctx, { projetId: forfait.id })
  enregistrerDevis(ctx, d.id, { ...d, lignes: [{ type: 'ligne', description: 'Suite', unite: 'pc', quantite: 1000, prix: 70000, choix: 'compris', retenu: false }] })
  await emettreDevis(ctx, d.id)
  accepterDevis(ctx, d.id, { date: '2027-02-10', retenues: [], facturation: 'forfait', projetId: null, preparerAcompte: false })
  expect(chiffres()).toEqual(avant)

  // Le travail de 2026 est facturé en 2027, au nouveau tarif, puis les projets sont archivés.
  const suite = await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [p.etapes[0]!.id] } }).id)
  expect(suite.totalCents).toBe(50000)
  expect(chiffres()).toEqual(avant)
  await emettre(ctx, creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true }).id)
  changer(ctx, p.id, { archive: true, mode: 'forfait' })
  changer(ctx, forfait.id, { archive: true })
  expect(chiffres()).toEqual(avant)
  expect(lirePieceDetail(ctx, da.id).totalCents).toBe(da.totalCents)
  expect(lireBilan(ctx, 2027)).toMatchObject({ travaux: [], factureCents: 50000 })
})

test('un avoir annulé une autre année est signalé dans son année', async () => {
  const ctx = contexte()
  const { da } = await chantier(ctx)
  const av = await emettre(ctx, creerAvoir(ctx, da.id).id)
  annulerAvoir(ctx, av.id)
  expect(lireBilan(ctx, 2026).alertes.join()).not.toMatch(/annulé/)
  ctx.base.executer("UPDATE journal SET quand = '2027-03-01T10:00:00.000Z' WHERE action = 'avoir annulé'")
  expect(lireBilan(ctx, 2026).alertes.join()).toMatch(/F40 AV1.*annulé en 2027/)
})

test('quoi qu’il arrive, chaque heure est facturée une fois, au tarif du jour où elle l’a été d’abord', async () => {
  let graine = 7
  const hasard = (n: number) => { graine = (graine * 48271) % 2147483647; return graine % n }
  for (let tour = 0; tour < 6; tour++) {
    const ctx = contexte()
    let tarif = 9000
    const p = projet(ctx, client(ctx).id, { tarifHoraire: tarif })
    let facture = 0
    let attendu = 0
    let libres = 0
    for (let pas = 0; pas < 14; pas++) {
      const quoi = hasard(4)
      if (quoi < 2) {
        const heuresC = (1 + hasard(16)) * 250
        heure(ctx, { projetId: p.id, etapeId: p.etapes[hasard(4)]!.id, heuresC })
        libres += heuresC
      } else if (quoi === 2) {
        tarif = 8000 + hasard(40) * 100
        changer(ctx, p.id, { tarifHoraire: tarif })
      } else if (libres) {
        const type = hasard(3) ? 'DA' as const : 'FF' as const
        const f = creerPiece(ctx, type === 'FF' ? { type, projetId: p.id, inclureHeures: true } : { type, projetId: p.id, base: { sorte: 'heures', etapes: p.etapes.map((e) => e.id) } })
        facture += (await emettre(ctx, f.id)).totalCents
        attendu += (libres * tarif) / 1000
        libres = 0
      }
      expect(facture).toBe(attendu)
      expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe((libres * tarif) / 1000)
      expect(lireBilan(ctx, 2026).travauxCents).toBe((libres * tarif) / 1000)
    }
  }
})
