import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { NouvellePiece } from '../src/commun/types'
import { lireAccueil } from '../src/noyau/accueil'
import type { Contexte } from '../src/noyau/base'
import { lireBilan } from '../src/noyau/bilan'
import { refaireCopies } from '../src/noyau/copies'
import { accepterDevis, corrigerDevis, creerDevis, emettreDevis, enregistrerDevis, listerDevis, lireDevisDetail, prochainNumeroDevis, refuserDevis, rouvrirDevis } from '../src/noyau/devis'
import { changerReglages } from '../src/noyau/dossiers'
import { enregistrerHeure, listerHeures } from '../src/noyau/heures'
import {
  actualiserBrouillon, annulerAvoir, annulerPaiements, cheminPdf, controlerPiece, corrigerPiece, creerAvoir, creerPiece, emettrePiece, enregistrerBrouillon,
  enregistrerPaiement, lirePieceDetail, listerPieces, prochainNumero, rangerPiece,
} from '../src/noyau/pieces'
import { lireProjetDetail } from '../src/noyau/projets'
import { enregistrerReglages, lireReglages } from '../src/noyau/reglages'
import {
  prevoirRetrait, prevoirRetraitDevis, remettreDevisEnBrouillon, remettreEnBrouillon, supprimerBrouillon, supprimerDevis, supprimerDevisEmis, supprimerEmise,
} from '../src/noyau/retrait'
import { listerSauvegardes } from '../src/noyau/sauvegarde'
import { AUJOURDHUI, REGLAGES_TEST, client, contexte, dossierTemporaire, emettre, heure, projet, saisie } from './aide'

const LIBRE = {
  type: 'ligne' as const, description: 'Fourniture', unite: 'pc', quantite: 1000, prix: 50000, origine: 'libre' as const,
  etapeId: null, acompteId: null, modifiee: false, quantiteNotee: null, devisId: null,
}

function chantier() {
  const ctx = contexte()
  const racine = dossierTemporaire()
  mkdirSync(join(racine, '10_Comptabilité'))
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, racine, comptabilite: join(racine, '10_Comptabilité') } })
  const c = client(ctx)
  const p = projet(ctx, c.id, { creerDossier: true })
  const [e1, e2, e3] = p.etapes.map((e) => e.id) as [number, number, number]
  heure(ctx, { projetId: p.id, etapeId: e1, heuresC: 5000, deplacement: 1000 })
  const da = (...etapes: number[]): NouvellePiece => ({ type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes } })
  const ff: NouvellePiece = { type: 'FF', projetId: p.id, inclureHeures: true }
  return { ctx, racine, c, p, e1, e2, e3, da, ff }
}

const pdfs = (racine: string) => readdirSync(racine, { recursive: true, encoding: 'utf8' }).filter((n) => n.endsWith('.pdf')).map((n) => n.replaceAll('\\', '/')).sort()

/** Tout ce que les écrans et le bilan calculent : il doit revenir au centime près. */
const etat = (ctx: Contexte, projetId: number) => JSON.parse(JSON.stringify({
  projet: lireProjetDetail(ctx, projetId), heures: listerHeures(ctx, { projetId }), pieces: listerPieces(ctx), devis: listerDevis(ctx),
  bilan: lireBilan(ctx, 2026), accueil: lireAccueil(ctx), numero: prochainNumero(ctx),
})) as unknown

async function facture(ctx: Contexte, clientId: number, date: string | null = null) {
  const f = creerPiece(ctx, { type: 'FF', projetId: null, clientId })
  enregistrerBrouillon(ctx, f.id, saisie(f, { lignes: [LIBRE], date }))
  return emettre(ctx, f.id)
}

const payer = (ctx: Contexte, pieceId: number, montant: number, date = AUJOURDHUI) => enregistrerPaiement(ctx, { pieceId, date, montant, note: '' })

describe('supprimer une facture émise', () => {
  test('un second acompte émis par erreur : tout redevient comme avant, puis le suivant reprend son nom', async () => {
    const { ctx, racine, p, e1, e2, da, ff } = chantier()
    await emettre(ctx, creerPiece(ctx, da(e1)).id)
    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 3000 })
    const avant = etat(ctx, p.id)
    const fichiers = pdfs(racine)

    const da2 = await emettre(ctx, creerPiece(ctx, da(e2)).id)
    expect(da2.nom).toBe('F40 DA2')
    expect(pdfs(racine)).toHaveLength(fichiers.length + 2)
    const prevu = prevoirRetrait(ctx, da2.id, 'suppression')
    expect(prevu.empeche).toBeNull()
    expect(prevu.consequences.join('\n')).toMatch(/F40 DA2, .*300.00.*, ne compte plus/)
    expect(prevu.consequences.join('\n')).toMatch(/redeviennent à facturer/)
    expect(prevu.attention).toEqual([expect.stringMatching(/déjà reçu F40 DA2, prévenez-le/)])

    const original = cheminPdf(ctx, da2.id)
    expect(supprimerEmise(ctx, da2.id)).toEqual([])
    expect(etat(ctx, p.id)).toEqual(avant)
    expect(pdfs(racine)).toEqual(fichiers)
    expect(existsSync(original)).toBe(true)
    expect(listerSauvegardes(ctx)).toHaveLength(1)
    expect(ctx.base.une<{ detail: string }>("SELECT detail FROM journal WHERE action = 'supprimée'")!.detail).toMatch(/"nom":"F40 DA2".*"total":30000/)

    expect((await emettre(ctx, creerPiece(ctx, da(e2)).id)).nom).toBe('F40 DA2')
    expect(pdfs(racine)).toHaveLength(fichiers.length + 2)
    expect(pdfs(racine).some((n) => n.includes('(2)'))).toBe(false)
    const finale = await emettre(ctx, creerPiece(ctx, ff).id)
    expect([finale.nom, finale.totalCents]).toEqual(['F40 FF', 0])
  })

  test('une facture payée, corrigée et avec un avoir disparaît avec tout ce qui s’y rattache', async () => {
    const { ctx, racine, c, p } = chantier()
    const avant = etat(ctx, p.id)
    const v1 = await facture(ctx, c.id)
    const c2 = corrigerPiece(ctx, v1.id)
    const v2 = await emettre(ctx, c2.id)
    const avoir = creerAvoir(ctx, v2.id)
    enregistrerBrouillon(ctx, avoir.id, saisie(avoir, { lignes: [{ ...LIBRE, prix: 10000 }] }))
    await emettre(ctx, avoir.id)
    payer(ctx, v2.id, 30000)
    payer(ctx, v2.id, 10000, '2026-12-20')
    expect(lireBilan(ctx, 2026)).toMatchObject({ factureCents: 40000, encaisseCents: 40000 })

    expect(prevoirRetrait(ctx, v1.id, 'suppression').empeche).toMatch(/remplacée par F40 \(version 2\)/)
    expect(() => supprimerEmise(ctx, v1.id)).toThrow(/remplacée/)
    const prevu = prevoirRetrait(ctx, v2.id, 'suppression').consequences.join('\n')
    expect(prevu).toMatch(/Sont aussi supprimés : F40, F40 AV1/)
    expect(prevu).toMatch(/paiement de .*300.00.* du 23.12.2026 est retiré/)
    expect(prevu).toMatch(/Plus aucune facture ne porte le numéro 40/)
    supprimerEmise(ctx, v2.id)
    expect(etat(ctx, p.id)).toEqual(avant)
    expect(pdfs(racine)).toEqual([])
    expect(ctx.base.toutes('PRAGMA foreign_key_check')).toEqual([])
  })

  test('l’ordre est clair : d’abord la facture finale, puis l’acompte qu’elle déduit', async () => {
    const { ctx, p, e1, da, ff } = chantier()
    const avant = etat(ctx, p.id)
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const finale = await emettre(ctx, creerPiece(ctx, ff).id)
    for (const sorte of ['brouillon', 'suppression'] as const)
      expect(prevoirRetrait(ctx, da1.id, sorte).empeche).toBe("F40 DA1 est déduite sur F40 FF. Remettez d'abord F40 FF en brouillon, ou supprimez-la.")
    expect(() => supprimerEmise(ctx, da1.id)).toThrow(/déduite sur F40 FF/)
    expect(() => remettreEnBrouillon(ctx, da1.id)).toThrow(/déduite sur F40 FF/)

    remettreEnBrouillon(ctx, finale.id)
    supprimerEmise(ctx, da1.id)
    // Le brouillon ne déduit plus l'acompte disparu : il réclame la totalité.
    expect(lirePieceDetail(ctx, finale.id)).toMatchObject({ statut: 'brouillon', totalCents: 54000 })
    expect(controlerPiece(ctx, finale.id).bloquants).toEqual([])
    supprimerBrouillon(ctx, finale.id)
    expect(etat(ctx, p.id)).toEqual(avant)
  })

  test('un acompte que seule une ancienne version déduisait peut partir', async () => {
    const { ctx, p, e1, da, ff } = chantier()
    const da1 = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const v1 = await emettre(ctx, creerPiece(ctx, ff).id)
    const c2 = corrigerPiece(ctx, v1.id)
    enregistrerBrouillon(ctx, c2.id, saisie(c2, { lignes: c2.lignes.filter((l) => l.origine !== 'acompte') }))
    const v2 = await emettre(ctx, c2.id)
    supprimerEmise(ctx, da1.id)
    expect(lirePieceDetail(ctx, v1.id).totalCents).toBe(0)
    expect(lirePieceDetail(ctx, v1.id).lignes.at(-1)).toMatchObject({ prix: -54000, origine: 'libre', acompteId: null })
    expect(lirePieceDetail(ctx, v2.id).totalCents).toBe(54000)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
  })

  test('un avoir supprimé rend son montant à la facture', async () => {
    const { ctx, c } = chantier()
    const f = await facture(ctx, c.id)
    const avoir = await emettre(ctx, creerAvoir(ctx, f.id).id)
    expect(lirePieceDetail(ctx, f.id).soldeCents).toBe(0)
    expect(prevoirRetrait(ctx, avoir.id, 'suppression').consequences[0]).toMatch(/^F40 redevient due de .*500.00/)
    supprimerEmise(ctx, avoir.id)
    expect(lirePieceDetail(ctx, f.id)).toMatchObject({ soldeCents: 50000, avoirs: [] })
    // Même déjà annulé.
    const autre = await emettre(ctx, creerAvoir(ctx, f.id).id)
    annulerAvoir(ctx, autre.id)
    supprimerEmise(ctx, autre.id)
    expect(lirePieceDetail(ctx, f.id).avoirs).toEqual([])
  })

  test('une année passée : prévenir avant, et le rappeler dans le bilan de cette année', async () => {
    const { ctx, c } = chantier()
    const f = await facture(ctx, c.id, '2025-11-03')
    payer(ctx, f.id, 50000, '2025-12-01')
    expect(prevoirRetrait(ctx, f.id, 'suppression').attention.join()).toMatch(/Les chiffres de 2025 changent/)
    supprimerEmise(ctx, f.id)
    ctx.base.executer("UPDATE journal SET quand = '2026-12-23T10:00:00.000Z' WHERE action = 'supprimée'")
    expect(lireBilan(ctx, 2025)).toMatchObject({ factureCents: 0, encaisseCents: 0 })
    expect(lireBilan(ctx, 2025).alertes.join()).toMatch(/F40, datée du 03.11.2025, a été supprimée le 23.12.2026/)
    expect(lireBilan(ctx, 2026).alertes.join()).not.toMatch(/supprimée/)
  })
})

describe('remettre en brouillon', () => {
  test('une facture payée redevient modifiable, puis repart sous le même nom et sans double', async () => {
    const { ctx, racine, p, e1, ff } = chantier()
    const f = await emettre(ctx, creerPiece(ctx, ff).id)
    const fichiers = pdfs(racine)
    expect(fichiers).toHaveLength(2)
    payer(ctx, f.id, f.totalCents)
    expect(prevoirRetrait(ctx, f.id, 'brouillon').consequences.join()).toMatch(/540.00.* du 23.12.2026 est retiré, à noter de nouveau/)

    const { piece, avertissements } = remettreEnBrouillon(ctx, f.id)
    expect(avertissements).toEqual([])
    expect(piece).toMatchObject({ statut: 'brouillon', nom: 'F40 FF', totalCents: 54000, paiements: [], pdfPresent: false, date: AUJOURDHUI, aActualiser: [] })
    expect(pdfs(racine)).toEqual([])
    expect(lireBilan(ctx, 2026)).toMatchObject({ factureCents: 0, encaisseCents: 0 })

    // Les heures ne sont plus verrouillées, et la facture demande de les reprendre.
    const h = listerHeures(ctx, { projetId: p.id })[0]!
    enregistrerHeure(ctx, { ...h, etapeId: e1, heuresC: 6000 })
    expect(controlerPiece(ctx, f.id).bloquants.join()).toMatch(/Reprendre/)
    actualiserBrouillon(ctx, f.id)
    const encore = await emettre(ctx, f.id)
    expect([encore.nom, encore.totalCents]).toEqual(['F40 FF', 64000])
    expect(pdfs(racine)).toEqual(fichiers)
    // Le fichier joint à un e-mail garde son nom exact.
    expect(cheminPdf(ctx, f.id)).toMatch(/FF_12345_Famille Dupont-Test\.pdf$/)
    expect(readFileSync(join(racine, fichiers[1]!)).equals(readFileSync(cheminPdf(ctx, f.id)))).toBe(true)
  })

  test('un nouvel acompte partage encore le numéro de la facture finale remise en brouillon', async () => {
    const { ctx, p, e1, e2, da, ff } = chantier()
    await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const v1 = await emettre(ctx, creerPiece(ctx, ff).id)
    const v2 = await emettre(ctx, corrigerPiece(ctx, v1.id).id)
    remettreEnBrouillon(ctx, v2.id)
    expect(lirePieceDetail(ctx, v2.id).corrige).toMatchObject({ statut: 'remplacee' })
    heure(ctx, { projetId: p.id, etapeId: e2, heuresC: 2000 })
    const da2 = await emettre(ctx, creerPiece(ctx, da(e2)).id)
    expect(da2.nom).toBe('F40 DA2')
    actualiserBrouillon(ctx, v2.id)
    const finale = await emettre(ctx, v2.id)
    expect([finale.nom, finale.totalCents]).toEqual(['F40 FF (version 2)', 0])
    expect(listerPieces(ctx).filter((x) => x.statut === 'emise').reduce((t, x) => t + x.totalCents, 0)).toBe(74000)
  })

  test('refusé avec un avoir ou une correction en préparation, avec la marche à suivre', async () => {
    const { ctx, c } = chantier()
    const f = await facture(ctx, c.id)
    const correction = corrigerPiece(ctx, f.id)
    expect(prevoirRetrait(ctx, f.id, 'brouillon').empeche).toMatch(/déjà en préparation/)
    supprimerBrouillon(ctx, correction.id)
    expect(lirePieceDetail(ctx, f.id).statut).toBe('emise')
    const avoir = await emettre(ctx, creerAvoir(ctx, f.id).id)
    expect(() => remettreEnBrouillon(ctx, f.id)).toThrow(/F40 AV1. Annulez-le ou supprimez-le/)
    annulerAvoir(ctx, avoir.id)
    remettreEnBrouillon(ctx, f.id)
    supprimerBrouillon(ctx, f.id)
    expect(listerPieces(ctx)).toEqual([])
    expect(() => prevoirRetrait(ctx, f.id, 'brouillon')).toThrow(/n'existe plus/)
  })
})

test('une facture payée redevient à encaisser', async () => {
  const { ctx, c } = chantier()
  const f = await facture(ctx, c.id)
  payer(ctx, f.id, 20000)
  payer(ctx, f.id, 30000)
  expect(annulerPaiements(ctx, f.id)).toMatchObject({ statut: 'emise', soldeCents: 50000, paiements: [] })
  expect(lireBilan(ctx, 2026)).toMatchObject({ factureCents: 50000, encaisseCents: 0 })
})

describe('les copies à retirer', () => {
  test('un fichier différent ou déplacé par l’utilisateur n’est jamais touché', async () => {
    const { ctx, racine, p, da, e1 } = chantier()
    const f = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const dossier = join(p.dossier, 'F40')
    writeFileSync(join(dossier, 'annoté.pdf'), 'autre contenu')
    writeFileSync(join(dossier, 'notes.txt'), 'notes')
    supprimerEmise(ctx, f.id)
    expect(readdirSync(dossier).sort()).toEqual(['annoté.pdf', 'notes.txt'])
    expect(pdfs(racine)).toHaveLength(1)
  })

  test('le PDF d’une facture reprise de l’ancienne comptabilité reste où il est', async () => {
    const { ctx, racine, c } = chantier()
    const f = await facture(ctx, c.id)
    // Une facture reprise a un PDF fait ailleurs, et aucun contenu produit par le logiciel.
    ctx.base.executer("UPDATE pieces SET contenu = NULL, cle_import = 'ancienne' WHERE id = ?", f.id)
    const avant = pdfs(racine)
    expect(avant.length).toBeGreaterThan(0)
    expect(prevoirRetrait(ctx, f.id, 'suppression').consequences.join()).toMatch(/Le PDF d'origine.*reste où il est/)
    supprimerEmise(ctx, f.id)
    expect(refaireCopies(ctx)).toEqual([])
    expect(pdfs(racine)).toEqual(avant)
  })

  test('un ancien dossier principal n’est plus jamais modifié', async () => {
    const { ctx, racine, p, da, e1 } = chantier()
    const f = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const avant = readdirSync(racine, { recursive: true, encoding: 'utf8' }).sort()
    const neuf = dossierTemporaire()
    changerReglages(ctx, { ...lireReglages(ctx), dossiers: { ...lireReglages(ctx).dossiers, racine: neuf, comptabilite: neuf } })
    // Ce projet n'a pas été copié : il pointe encore vers l'ancien dossier.
    expect(lireProjetDetail(ctx, p.id).dossier.startsWith(racine)).toBe(true)
    expect(supprimerEmise(ctx, f.id).join()).toMatch(/reste dans .*F40, un dossier que le logiciel n'utilise plus/)
    expect(refaireCopies(ctx)).toEqual([])
    expect(readdirSync(racine, { recursive: true, encoding: 'utf8' }).sort()).toEqual(avant)
  })

  test('si l’original manque dans les données, aucune copie n’est retirée', async () => {
    const { ctx, racine, da, e1 } = chantier()
    const f = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const avant = pdfs(racine)
    rmSync(cheminPdf(ctx, f.id))
    expect(supprimerEmise(ctx, f.id).join()).toMatch(/L'original de F40 DA1 manque.*ses copies restent/)
    expect(pdfs(racine)).toEqual(avant)
  })

  test('un dossier indisponible : la copie est retirée dès son retour, sauf si la même facture est de nouveau émise', async () => {
    const { ctx, racine, da, e1 } = chantier()
    const f = await emettre(ctx, creerPiece(ctx, da(e1)).id)
    const compta = join(racine, '10_Comptabilité')
    renameSync(compta, `${compta}-absent`)
    expect(supprimerEmise(ctx, f.id).join()).toMatch(/F40 DA1 n'a pas pu être retiré.*réessaiera/)
    expect(refaireCopies(ctx)).toHaveLength(1)
    renameSync(`${compta}-absent`, compta)
    expect(pdfs(compta)).toHaveLength(1)
    expect(refaireCopies(ctx)).toEqual([])
    expect(pdfs(compta)).toEqual([])
  })

  test('une copie qui restait à faire n’est pas faite après coup', async () => {
    const { ctx, racine, da, e1 } = chantier()
    const compta = join(racine, '10_Comptabilité')
    renameSync(compta, `${compta}-absent`)
    const { piece } = await emettrePiece(ctx, creerPiece(ctx, da(e1)).id)
    remettreEnBrouillon(ctx, piece.id)
    renameSync(`${compta}-absent`, compta)
    expect(refaireCopies(ctx)).toEqual([])
    expect(pdfs(racine)).toEqual([])
    await emettre(ctx, piece.id)
    expect(pdfs(racine)).toHaveLength(2)
    expect(rangerPiece(ctx, piece.id)).toEqual([])
  })
})

describe('devis', () => {
  async function devis(ctx: Contexte, demande: Parameters<typeof creerDevis>[1]) {
    const d = creerDevis(ctx, demande)
    enregistrerDevis(ctx, d.id, { ...d, objet: 'Escalier', acomptePourcent: 3000, lignes: [{ type: 'ligne', description: 'Escalier', unite: 'pc', quantite: 1000, prix: 800000, choix: 'compris', retenu: false }] })
    return (await emettreDevis(ctx, d.id)).devis
  }

  test('émis puis remis en brouillon ou supprimé, avec son PDF', async () => {
    const { ctx, racine, p } = chantier()
    const avant = etat(ctx, p.id)
    const d = await devis(ctx, { projetId: p.id })
    const fichiers = pdfs(racine)
    expect(fichiers).toHaveLength(1)
    const { devis: b } = remettreDevisEnBrouillon(ctx, d.id)
    expect(b).toMatchObject({ statut: 'brouillon', nom: d.nom, totalCents: 800000 })
    expect(pdfs(racine)).toEqual([])
    await emettreDevis(ctx, d.id)
    expect(pdfs(racine)).toEqual(fichiers)
    refuserDevis(ctx, d.id, AUJOURDHUI)
    expect(prevoirRetraitDevis(ctx, d.id, 'suppression').empeche).toBeNull()
    supprimerDevisEmis(ctx, d.id)
    expect(etat(ctx, p.id)).toEqual(avant)
    expect(pdfs(racine)).toEqual([])
    expect(prochainNumeroDevis(ctx)).toBe(d.numero)
  })

  test('avec ses versions', async () => {
    const { ctx, c } = chantier()
    const v1 = await devis(ctx, { projetId: null, clientId: c.id })
    const v2 = corrigerDevis(ctx, v1.id)
    expect(prevoirRetraitDevis(ctx, v1.id, 'brouillon').empeche).toMatch(/déjà en préparation/)
    await emettreDevis(ctx, v2.id)
    expect(() => supprimerDevisEmis(ctx, v1.id)).toThrow(/dernière version/)
    expect(() => supprimerDevis(ctx, v2.id)).toThrow(/déjà émis/)
    supprimerDevisEmis(ctx, v2.id)
    expect(listerDevis(ctx)).toEqual([])
    expect(ctx.base.toutes('PRAGMA foreign_key_check')).toEqual([])
  })

  test('accepté et facturé : la facture d’abord, puis la réponse, puis le devis', async () => {
    const { ctx, c } = chantier()
    const d = await devis(ctx, { projetId: null, clientId: c.id })
    const r = accepterDevis(ctx, d.id, { date: AUJOURDHUI, retenues: [], facturation: 'forfait', projetId: null, preparerAcompte: true })
    const da = await emettre(ctx, r.acompteId!)
    const ff = await emettre(ctx, creerPiece(ctx, { type: 'FF', projetId: r.projetId, inclureHeures: false }).id)
    expect(ff.totalCents).toBe(560000)
    expect(prevoirRetraitDevis(ctx, d.id, 'suppression').empeche).toMatch(/repris sur F40 FF/)
    remettreEnBrouillon(ctx, ff.id)
    expect(lireDevisDetail(ctx, d.id).factureSur).toBeNull()
    expect(prevoirRetraitDevis(ctx, d.id, 'suppression').empeche).toMatch(/Annulez d'abord la réponse/)
    rouvrirDevis(ctx, d.id)
    supprimerDevisEmis(ctx, d.id)
    expect(lirePieceDetail(ctx, ff.id).totalCents).toBe(-240000)
    supprimerBrouillon(ctx, ff.id)
    supprimerEmise(ctx, da.id)
    expect(listerPieces(ctx)).toEqual([])
    expect(ctx.base.toutes('PRAGMA foreign_key_check')).toEqual([])
  })
})
