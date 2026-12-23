import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { Ligne, NouvellePiece } from '../src/commun/types'
import type { Contexte } from '../src/noyau/base'
import { enregistrerClient, listerClients, supprimerClient } from '../src/noyau/clients'
import { enregistrerHeure, listerHeures, supprimerHeure } from '../src/noyau/heures'
import {
  actualiserBrouillon, annulerAvoir, cheminPdf, controlerPiece, corrigerPiece, creerAvoir, creerPiece, emettrePiece, enregistrerBrouillon,
  enregistrerPaiement, heuresADemander, lirePieceDetail, listerPieces, prochainNumero, supprimerPaiement,
} from '../src/noyau/pieces'
import { enregistrerProjet, lireProjetDetail, supprimerProjet } from '../src/noyau/projets'
import { enregistrerReglages } from '../src/noyau/reglages'
import { remettreEnBrouillon, supprimerBrouillon, supprimerEmise } from '../src/noyau/retrait'
import { listerSauvegardes } from '../src/noyau/sauvegarde'
import { AUJOURDHUI, REGLAGES_TEST, client, contexte, emettre, heure, projet, saisie } from './aide'

const LIBRE: Ligne = {
  type: 'ligne', description: 'Fourniture', unite: 'pc', quantite: 1000, prix: 0, origine: 'libre',
  etapeId: null, acompteId: null, modifiee: false, quantiteNotee: null, devisId: null,
}

function chantier(ctx: Contexte) {
  const c = client(ctx)
  const p = projet(ctx, c.id)
  const [e1, e2, e3, e4] = p.etapes.map((e) => e.id) as [number, number, number, number]
  const da = (...etapes: (number | null)[]): NouvellePiece => ({ type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes } })
  const ff: NouvellePiece = { type: 'FF', projetId: p.id, inclureHeures: true }
  return { c, p, e1, e2, e3, e4, da, ff }
}

describe('acomptes et facture finale', () => {
  test('parcours complet : DA1, DA2, FF partagent le numéro et le solde est exact', async () => {
    const ctx = contexte()
    const { p, e1, e2, e3, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5500, heuresNc: 1000, deplacement: 500, trajet: 'Lausanne-Bulle' })
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    expect(da1.nom).toBe('F40 DA1')
    expect(da1.totalCents).toBe(55000 + 2000)
    expect([da1.date, da1.echeance]).toEqual([AUJOURDHUI, '2027-01-22'])

    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 20000 })
    const da2 = await emettre(ctx, creerPiece(ctx, da(e2)).id)
    expect(da2.nom).toBe('F40 DA2')
    expect(da2.totalCents).toBe(200000)

    heure(ctx, { projetId: p.id, etapeId: e3, heuresC: 4000 })
    const finale = await emettre(ctx, creerPiece(ctx, ff).id)
    expect(finale.nom).toBe('F40 FF')
    expect(finale.totalCents).toBe(40000)
    expect(finale.lignes.filter((l) => l.origine === 'acompte').map((l) => [l.description, l.prix])).toEqual([
      ["Moins: Demande d'acompte n°1 (DA1)", -57000], ["Moins: Demande d'acompte n°2 (DA2)", -200000],
    ])
    // Les quatre étapes sont montrées, même vides.
    expect(finale.lignes.filter((l) => l.origine === 'etape')).toHaveLength(4)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
    expect(prochainNumero(ctx)).toBe(41)
  })

  test('un acompte émis ne change plus quand on ajoute ou modifie des heures : la différence va sur la suite', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    const h = heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 2000 })
    enregistrerHeure(ctx, { ...h, heuresC: 6000 })
    expect(lirePieceDetail(ctx, da1.id).totalCents).toBe(50000)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(30000)

    const da2 = creerPiece(ctx, da(e1))
    expect(da2.totalCents).toBe(20000)
    supprimerBrouillon(ctx, da2.id)
    expect(creerPiece(ctx, ff).totalCents).toBe(30000)
  })

  test('seuls les acomptes émis sont déduits, et un brouillon oublié est signalé', async () => {
    const ctx = contexte()
    const { p, e1, e2, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 3000 })
    await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const da2 = creerPiece(ctx, da(e2))
    const finale = creerPiece(ctx, ff)
    expect(finale.totalCents).toBe(30000)
    expect(controlerPiece(ctx, finale.id).avertissements.join()).toMatch(/F40 DA2 est encore en brouillon/)

    // DA2 part pendant que la finale est en préparation : la finale doit le voir.
    await emettre(ctx, da2.id)
    expect(lirePieceDetail(ctx, finale.id).aActualiser.join()).toMatch(/F40 DA2/)
    expect(actualiserBrouillon(ctx, finale.id).totalCents).toBe(0)
  })

  test('une DA ne peut plus partir après la facture finale du même numéro', async () => {
    const ctx = contexte()
    const { p, e1, e2, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 5000 })
    const da1 = creerPiece(ctx, da(e1))
    await emettre(ctx, creerPiece(ctx, ff).id)
    await expect(emettrePiece(ctx, da1.id)).rejects.toThrow(/F40 FF est déjà émise/)
  })

  test('une finale en brouillon n’empêche pas un acompte, et deux acomptes ne comptent jamais les mêmes heures', () => {
    const ctx = contexte()
    const { p, e1, e2, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    creerPiece(ctx, ff)
    expect(heuresADemander(ctx, p.id)[0]).toEqual({ etapeId: e1, heuresC: 5000, deplacement: 0 })
    expect(creerPiece(ctx, da(e1)).totalCents).toBe(50000)
    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 1000, deplacement: 500 })
    expect(heuresADemander(ctx, p.id).filter((e) => e.heuresC)).toEqual([{ etapeId: e2, heuresC: 1000, deplacement: 500 }])
    expect(creerPiece(ctx, da(e1, e2)).totalCents).toBe(12000)
  })

  test('un acompte préparé après la finale en brouillon garde le même numéro', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const finale = creerPiece(ctx, ff)
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    expect([finale.nom, da1.nom]).toEqual(['F40 FF', 'F40 DA1'])
    expect(actualiserBrouillon(ctx, finale.id).totalCents).toBe(0)
    expect(prochainNumero(ctx)).toBe(41)
  })

  test('une finale préparée avant la correction d’un acompte ne part pas avec l’ancien montant', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 10000 })
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const finale = creerPiece(ctx, ff)
    const v2 = corrigerPiece(ctx, da1.id)
    enregistrerBrouillon(ctx, v2.id, saisie(v2, { rabaisType: 'pourcent', rabaisValeur: 5000 }))
    await emettre(ctx, v2.id)
    await expect(emettrePiece(ctx, finale.id)).rejects.toThrow(/Reprendre/)
    actualiserBrouillon(ctx, finale.id)
    expect((await emettre(ctx, finale.id)).totalCents).toBe(50000)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
  })

  test('une finale ne part pas avec des heures changées ou supprimées, mais bien si on en a seulement ajouté', async () => {
    const ctx = contexte()
    const { p, e1, ff } = chantier(ctx)
    const h = heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const autre = heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 1000 })
    const finale = creerPiece(ctx, ff)
    enregistrerHeure(ctx, { ...h, heuresC: 7000 })
    await expect(emettrePiece(ctx, finale.id)).rejects.toThrow(/Reprendre/)
    expect(actualiserBrouillon(ctx, finale.id).totalCents).toBe(80000)
    supprimerHeure(ctx, autre.id)
    await expect(emettrePiece(ctx, finale.id)).rejects.toThrow(/Reprendre/)
    expect(actualiserBrouillon(ctx, finale.id).totalCents).toBe(70000)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 2000 })
    expect((await emettre(ctx, finale.id)).totalCents).toBe(70000)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(20000)
  })

  test('après la facture finale, de nouvelles heures vont sur un nouveau numéro sans rien refacturer', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    await emettre(ctx, creerPiece(ctx, da(e1)).id)
    await emettre(ctx, creerPiece(ctx, ff).id)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 1500 })
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(15000)
    const suite = creerPiece(ctx, ff)
    expect([suite.nom, suite.totalCents]).toEqual(['F41 FF', 15000])
    expect(suite.lignes.some((l) => l.origine === 'acompte')).toBe(false)
  })

  test('les heures NC ne sont ni facturées ni soustraites', () => {
    const ctx = contexte()
    const { p, e1, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000, heuresNc: 3000 })
    heure(ctx, { projetId: p.id, etapeId: e1, heuresNc: 2000 })
    expect(creerPiece(ctx, ff).totalCents).toBe(50000)
  })

  test('les heures sans étape sont facturées aussi', () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 1000 })
    heure(ctx, { projetId: p.id, heuresC: 2000 })
    expect(creerPiece(ctx, da(null)).totalCents).toBe(20000)
    expect(creerPiece(ctx, ff).totalCents).toBe(30000)
  })

  test('au forfait : acompte libre, puis solde du devis', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const p = projet(ctx, c.id, { mode: 'forfait', type: 'menuiserie', montantPrevu: 800000 })
    heure(ctx, { projetId: p.id, heuresC: 9000 })
    const da1 = creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'montant', montant: 240000, description: 'Acompte de 30 % selon devis' } })
    await emettre(ctx, da1.id)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(560000)
    const finale = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: false })
    expect(finale.totalCents).toBe(560000)
    await emettre(ctx, finale.id)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
  })
})

test('quoi qu’il arrive en route, la somme facturée vaut toujours le travail noté', async () => {
  // Suites d'actions tirées au hasard, mais toujours les mêmes d'une fois à l'autre.
  let graine = 7
  const hasard = (n: number) => { graine = (graine * 48271) % 2147483647; return graine % n }
  for (let essai = 0; essai < 12; essai++) {
    const ctx = contexte()
    const { p, e1, e2, e3, e4, da, ff } = chantier(ctx)
    const etapes = [e1, e2, e3, e4, null]
    const etape = () => etapes[hasard(5)]!
    const vivantes = new Map<number, ReturnType<typeof heure>>()
    const ajouter = () => { const h = heure(ctx, { projetId: p.id, etapeId: etape(), heuresC: 250 * (1 + hasard(30)), heuresNc: 250 * hasard(4), deplacement: 250 * hasard(5) }); vivantes.set(h.id, h) }
    ajouter()
    for (let i = 0; i < 25; i++) {
      const une = [...vivantes.values()][hasard(vivantes.size)]!
      const libre = !listerHeures(ctx, { projetId: p.id }).find((h) => h.id === une.id)!.verrouillee
      const action = hasard(9)
      if (action <= 2) ajouter()
      else if (action === 3 && libre) vivantes.set(une.id, enregistrerHeure(ctx, { ...une, heuresC: 250 * (1 + hasard(30)), etapeId: etape() }))
      else if (action === 4 && libre && vivantes.size > 1) { supprimerHeure(ctx, une.id); vivantes.delete(une.id) }
      else if (action === 5) {
        const b = creerPiece(ctx, da(etape(), etape()))
        if (b.totalCents > 0) await emettre(ctx, b.id)
        else supprimerBrouillon(ctx, b.id)
      } else if (action === 6) {
        const emises = listerPieces(ctx).filter((x) => x.statut === 'emise')
        const cible = emises[hasard(emises.length || 1)]
        const finale = emises.some((x) => x.type === 'FF')
        if (cible && (cible.type === 'FF' || !finale)) { const c = corrigerPiece(ctx, cible.id); actualiserBrouillon(ctx, c.id); if (lirePieceDetail(ctx, c.id).totalCents > 0) await emettre(ctx, c.id); else supprimerBrouillon(ctx, c.id) }
        else await emettre(ctx, creerPiece(ctx, ff).id)
      } else if (action >= 7) {
        // Un document émis par erreur est supprimé, ou remis en brouillon puis émis de nouveau ou supprimé.
        const emises = listerPieces(ctx).filter((x) => x.statut === 'emise')
        const cible = emises[hasard(emises.length || 1)]
        const finale = emises.some((x) => x.type === 'FF')
        if (!cible || (cible.type === 'DA' && finale)) continue
        if (action === 7) { supprimerEmise(ctx, cible.id); continue }
        remettreEnBrouillon(ctx, cible.id)
        if (hasard(2)) ajouter()
        actualiserBrouillon(ctx, cible.id)
        if (hasard(3) && lirePieceDetail(ctx, cible.id).totalCents > 0) await emettre(ctx, cible.id)
        else supprimerBrouillon(ctx, cible.id)
      }
    }
    await emettre(ctx, creerPiece(ctx, ff).id)
    const facture = listerPieces(ctx).filter((x) => x.statut === 'emise').reduce((t, x) => t + x.totalCents, 0)
    const travail = listerHeures(ctx, { projetId: p.id }).reduce((t, h) => t + h.heuresC * 10 + h.deplacement * 4, 0)
    expect(facture, `essai ${essai}`).toBe(travail)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
  }
}, 60_000)

describe('modification libre des brouillons', () => {
  test('quantité, prix, rabais, arrondi et lignes ajoutées', () => {
    const ctx = contexte()
    const { p, e1, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5250 })
    let f = creerPiece(ctx, ff)
    const lignes = f.lignes.map((l) => (l.origine === 'heures' && l.etapeId === e1 ? { ...l, quantite: 5000 } : l))
    f = enregistrerBrouillon(ctx, f.id, saisie(f, {
      lignes: [...lignes, { ...LIBRE, prix: 12345 }, { ...LIBRE, description: 'Déduction matériel', prix: -10000 }],
      rabaisType: 'montant', rabaisValeur: 5000, arrondi: '1fr',
    }))
    expect(f.totalCents).toBe(47300)
    expect(f.lignes.find((l) => l.etapeId === e1 && l.origine === 'heures')).toMatchObject({ modifiee: true, quantite: 5000, quantiteNotee: 5250 })
  })

  test('« reprendre les heures » garde ce qui a été changé à la main', () => {
    const ctx = contexte()
    const { p, e1, e2, da } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 1000 })
    let f = creerPiece(ctx, da(e1, e2))
    f = enregistrerBrouillon(ctx, f.id, saisie(f, {
      lignes: [...f.lignes.map((l) => (l.origine === 'heures' && l.etapeId === e1 ? { ...l, quantite: 4000 } : l)), { ...LIBRE, prix: 700 }],
    }))
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 500, deplacement: 1000 })
    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 2000 })
    expect(lirePieceDetail(ctx, f.id).aActualiser).toHaveLength(1)
    f = actualiserBrouillon(ctx, f.id)
    expect(f.aActualiser).toEqual([])
    expect(f.lignes.map((l) => [l.origine, l.etapeId, l.quantite, l.quantiteNotee])).toEqual([
      ['etape', e1, 0, null], ['heures', e1, 4000, 5500], ['deplacement', e1, 1000, 1000],
      ['etape', e2, 0, null], ['heures', e2, 3000, 3000], ['libre', null, 1000, null],
    ])
  })

  test('le montant d’un acompte déduit ne se falsifie pas', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    await emettre(ctx, creerPiece(ctx, da(e1)).id)
    let f = creerPiece(ctx, ff)
    f = enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: f.lignes.map((l) => (l.origine === 'acompte' ? { ...l, prix: -1 } : l)) }))
    expect(f.totalCents).toBe(0)
    f = enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: f.lignes.filter((l) => l.origine !== 'acompte') }))
    expect(f.aActualiser.join()).toMatch(/F40 DA1/)
  })

  test('numéros : décimales admises, doublons refusés, brouillon supprimé réutilisé', async () => {
    const ctx = contexte()
    const { c, p, e1, da } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const libre = creerPiece(ctx, { type: 'FF', projetId: null, clientId: c.id })
    expect(libre.nom).toBe('F41')
    expect(() => enregistrerBrouillon(ctx, libre.id, saisie(libre, { numero: '40' }))).toThrow(/déjà pris par F40 DA1/)
    expect(() => enregistrerBrouillon(ctx, libre.id, saisie(libre, { numero: 'A' }))).toThrow(/nombre/)
    expect(enregistrerBrouillon(ctx, libre.id, saisie(libre, { numero: '39.1' })).nom).toBe('F39.1')
    supprimerBrouillon(ctx, libre.id)
    expect(prochainNumero(ctx)).toBe(41)
  })
})

describe('émission', () => {
  test('la pièce et son PDF sont figés', async () => {
    const ctx = contexte()
    const { c, p, e1, da } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const f = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const avant = readFileSync(cheminPdf(ctx, f.id))
    enregistrerClient(ctx, { ...c, nom: 'Autre Nom SA' })
    enregistrerProjet(ctx, { ...p, tarifHoraire: 1 })
    expect(() => enregistrerBrouillon(ctx, f.id, saisie(f))).toThrow(/déjà émise/)
    expect(() => supprimerBrouillon(ctx, f.id)).toThrow(/déjà émise/)
    expect(lirePieceDetail(ctx, f.id).totalCents).toBe(50000)
    expect(readFileSync(cheminPdf(ctx, f.id)).equals(avant)).toBe(true)
  })

  test('refuse une facture incomplète et dit quoi compléter', async () => {
    const ctx = contexte()
    const c = client(ctx, { npa: '' })
    const f = creerPiece(ctx, { type: 'FF', projetId: null, clientId: c.id })
    await expect(emettrePiece(ctx, f.id)).rejects.toThrow(/aucune ligne[\s\S]*adresse de Menuiserie Inventée SA/)
    enregistrerReglages(ctx, { ...REGLAGES_TEST, banque: { ...REGLAGES_TEST.banque, iban: 'CH00' } })
    enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: [{ ...LIBRE, prix: 100 }] }))
    expect(controlerPiece(ctx, f.id).bloquants.join()).toMatch(/IBAN/)
    expect(existsSync(join(ctx.dossier, 'factures'))).toBe(false)
  })

  test('un montant démesuré est refusé clairement', async () => {
    const ctx = contexte()
    const f = creerPiece(ctx, { type: 'FF', projetId: null, clientId: client(ctx).id })
    enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: [{ ...LIBRE, prix: 100_000_000_000 }] }))
    await expect(emettrePiece(ctx, f.id)).rejects.toThrow(/trop grand/)
    expect(() => enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: [{ ...LIBRE, quantite: 9e12, prix: 9e12 }] }))).toThrow(/illisible/)
    enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: [{ ...LIBRE, prix: 99_999_999_995 }] }))
    expect((await emettre(ctx, f.id)).totalCents).toBe(99_999_999_995)
  })

  test('deux émissions simultanées ne font qu’une pièce', async () => {
    const ctx = contexte()
    const { p, e1, da } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const f = creerPiece(ctx, da(e1))
    const r = await Promise.allSettled([emettrePiece(ctx, f.id), emettrePiece(ctx, f.id)])
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(existsSync(cheminPdf(ctx, f.id))).toBe(true)
  })

  test('un changement pendant la création du PDF annule l’émission', async () => {
    const ctx = contexte()
    const { p, e1, da } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const f = creerPiece(ctx, da(e1))
    const emission = emettrePiece(ctx, f.id)
    enregistrerBrouillon(ctx, f.id, saisie(f, { objet: 'Autre' }))
    await expect(emission).rejects.toThrow(/a changé/)
    expect(lirePieceDetail(ctx, f.id).statut).toBe('brouillon')
  })
})

describe('heures et factures', () => {
  test('les heures d’une facture finale sont protégées, celles d’un acompte restent modifiables', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    const h = heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    await emettre(ctx, creerPiece(ctx, da(e1)).id)
    expect(listerHeures(ctx, {})[0]).toMatchObject({ surPieces: 'F40 DA1', verrouillee: false })
    enregistrerHeure(ctx, { ...h, heuresC: 5500 })
    await emettre(ctx, creerPiece(ctx, ff).id)
    expect(listerHeures(ctx, {})[0]).toMatchObject({ surPieces: 'F40 DA1, F40 FF', verrouillee: true })
    expect(() => enregistrerHeure(ctx, { ...h, heuresC: 6000 })).toThrow(/F40 FF/)
    expect(() => supprimerHeure(ctx, h.id)).toThrow(/F40 FF/)
    enregistrerHeure(ctx, { ...h, heuresC: 5500, description: 'Texte corrigé', heuresNc: 500 })
  })

  test('une seule saisie, vue par jour, projet et client', () => {
    const ctx = contexte()
    const { c, p, e1 } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, date: '2026-11-02', heuresC: 5000 })
    heure(ctx, { date: '2026-11-03', heuresNc: 1000, description: 'Comptabilité' })
    expect(listerHeures(ctx, { du: '2026-11-02', au: '2026-11-02' })).toHaveLength(1)
    expect(listerHeures(ctx, { clientId: c.id })[0]).toMatchObject({ clientNom: c.nom, projetNom: '12345 Famille Dupont-Test - Bulle - Cuisine', etapeNom: 'Validation plans' })
    expect(listerHeures(ctx, { internes: true })).toHaveLength(1)
    expect(lireProjetDetail(ctx, p.id).heuresC).toBe(5000)
  })

  test('refuse les saisies impossibles', () => {
    const ctx = contexte()
    const { p } = chantier(ctx)
    const autre = projet(ctx, client(ctx).id)
    expect(() => heure(ctx, { heuresC: 25000 })).toThrow(/24 heures/)
    expect(() => heure(ctx, {})).toThrow(/heures ou un déplacement/)
    expect(() => heure(ctx, { heuresC: 1000, date: '2026-02-30' })).toThrow(/date/)
    expect(() => heure(ctx, { heuresC: 1000, projetId: p.id, etapeId: autre.etapes[0]!.id })).toThrow(/étape/)
    heure(ctx, { projetId: p.id, trajet: 'Lausanne-Bulle' })
  })
})

describe('corrections', () => {
  test('la version corrigée remplace l’ancienne et reprend les paiements', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const v1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    enregistrerPaiement(ctx, { pieceId: v1.id, date: AUJOURDHUI, montant: 20000, note: '' })
    const b = corrigerPiece(ctx, v1.id)
    expect(corrigerPiece(ctx, v1.id).id).toBe(b.id)
    expect(b.nom).toBe('F40 DA1 (version 2)')
    enregistrerBrouillon(ctx, b.id, saisie(b, { rabaisType: 'pourcent', rabaisValeur: 1000 }))
    // Tant que la nouvelle n'est pas émise, l'ancienne compte.
    const finale = creerPiece(ctx, ff)
    expect(finale.totalCents).toBe(0)
    const v2 = await emettre(ctx, b.id)
    expect(v2).toMatchObject({ totalCents: 45000, payeCents: 20000, soldeCents: 25000 })
    expect(lirePieceDetail(ctx, v1.id)).toMatchObject({ statut: 'remplacee', soldeCents: 0, payeCents: 0 })
    expect(existsSync(cheminPdf(ctx, v1.id))).toBe(true)
    expect(lirePieceDetail(ctx, finale.id).aActualiser.length).toBeGreaterThan(0)
    expect(actualiserBrouillon(ctx, finale.id).totalCents).toBe(5000)
  })

  test('corriger une facture finale garde ses heures et ses acomptes', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 3000 })
    const v1 = await emettre(ctx, creerPiece(ctx, ff).id)
    expect(() => corrigerPiece(ctx, da1.id)).toThrow(/déjà déduit sur F40 FF/)
    const b = corrigerPiece(ctx, v1.id)
    expect(b.aActualiser).toEqual([])
    expect(actualiserBrouillon(ctx, b.id).totalCents).toBe(30000)
    await emettre(ctx, b.id)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
  })

  test('avoir : réduit le solde et l’acompte à déduire, ne dépasse jamais la facture', async () => {
    const ctx = contexte()
    const { p, e1, da, ff } = chantier(ctx)
    heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    let a = creerAvoir(ctx, da1.id)
    expect([a.nom, a.totalCents]).toEqual(['F40 AV1', 50000])
    enregistrerBrouillon(ctx, a.id, saisie(a, { lignes: [{ ...LIBRE, prix: 60000 }] }))
    await expect(emettrePiece(ctx, a.id)).rejects.toThrow(/dépasse/)
    enregistrerBrouillon(ctx, a.id, saisie(a, { lignes: [{ ...LIBRE, prix: 10000 }] }))
    a = await emettre(ctx, a.id)
    expect(lirePieceDetail(ctx, da1.id)).toMatchObject({ soldeCents: 40000, avoirCents: 10000 })
    expect(() => corrigerPiece(ctx, da1.id)).toThrow(/avoir/)
    expect(creerPiece(ctx, ff).totalCents).toBe(10000)
    annulerAvoir(ctx, a.id)
    expect(lirePieceDetail(ctx, da1.id).soldeCents).toBe(50000)
  })
})

test('paiements : partiel, solde, suppression', async () => {
  const ctx = contexte()
  const { p, e1, da } = chantier(ctx)
  heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
  const b = creerPiece(ctx, da(e1))
  expect(() => enregistrerPaiement(ctx, { pieceId: b.id, date: AUJOURDHUI, montant: 1, note: '' })).toThrow(/émise/)
  const f = await emettre(ctx, b.id)
  expect(enregistrerPaiement(ctx, { pieceId: f.id, date: '2026-12-20', montant: 30000, note: '' }).soldeCents).toBe(20000)
  const solde = enregistrerPaiement(ctx, { pieceId: f.id, date: '2026-12-22', montant: 20000, note: '' })
  expect(solde).toMatchObject({ soldeCents: 0, dernierPaiement: '2026-12-22' })
  expect(supprimerPaiement(ctx, solde.paiements[1]!.id).soldeCents).toBe(20000)
  expect(listerPieces(ctx)[0]!.soldeCents).toBe(20000)
})

test('un client, un projet facturé ou une étape avec des heures ne disparaît pas', async () => {
  const ctx = contexte()
  const { c, p, e1, da } = chantier(ctx)
  heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000 })
  expect(() => supprimerClient(ctx, c.id)).toThrow(/Archivez/)
  expect(() => enregistrerProjet(ctx, { ...p, etapes: [] })).toThrow(/contient des heures/)
  const f = await emettre(ctx, creerPiece(ctx, da(e1)).id)
  expect(() => supprimerProjet(ctx, p.id)).toThrow(/Supprimez-les d'abord, ou archivez/)

  // Sans facture, le projet s'en va avec ses heures, après une copie de sécurité.
  supprimerEmise(ctx, f.id)
  const copies = listerSauvegardes(ctx).length
  supprimerProjet(ctx, p.id)
  expect(listerHeures(ctx, {})).toEqual([])
  expect(listerSauvegardes(ctx).length).toBeGreaterThanOrEqual(copies)
  supprimerClient(ctx, c.id)
  expect(listerClients(ctx)).toEqual([])
})
