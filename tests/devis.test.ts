import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { chiffrerDevis, sectionsRetenues, totauxRetenus } from '../src/commun/devis'
import type { AcceptationDevis, DevisDetail, DevisSaisi, LigneDevis } from '../src/commun/types'
import { lireAccueil } from '../src/noyau/accueil'
import { Base, type Contexte } from '../src/noyau/base'
import { supprimerClient } from '../src/noyau/clients'
import {
  accepterDevis, cheminPdfDevis, controlerDevis, corrigerDevis, creerDevis, dupliquerDevis, emettreDevis, enregistrerDevis, lireDevisDetail,
  listerDevis, pdfDeDevis, prochainNumeroDevis, refuserDevis, rouvrirDevis,
} from '../src/noyau/devis'
import { ouvrir, NOM_BASE } from '../src/noyau/index'
import { MIGRATIONS } from '../src/noyau/migrations'
import { actualiserBrouillon, controlerPiece, corrigerPiece, creerPiece, enregistrerBrouillon, lirePieceDetail } from '../src/noyau/pieces'
import { enregistrerProjet, lireProjetDetail, supprimerProjet } from '../src/noyau/projets'
import { enregistrerReglages } from '../src/noyau/reglages'
import { supprimerDevis } from '../src/noyau/retrait'
import { AUJOURDHUI, POPPLER, REGLAGES_TEST, client, contexte, dossierTemporaire, emettre, heure, projet, saisie, texte } from './aide'

const ligne = (description: string, quantite: number, prix: number, unite = 'pc'): LigneDevis =>
  ({ type: 'ligne', description, unite, quantite: quantite * 1000, prix: Math.round(prix * 100), choix: 'compris', retenu: false })
const titre = (description: string, choix: LigneDevis['choix'] = 'compris'): LigneDevis =>
  ({ type: 'titre', description, unite: '', quantite: 0, prix: 0, choix, retenu: false })

/** Cuisine : 3 000 en commun, chêne 5 000 ou mélaminé 2 000, éclairage 400 en option. */
const CUISINE = [
  titre('Fabrication'), ligne('Caissons', 4, 500), ligne('Pose', 10, 100, 'hr'),
  titre('Chêne massif', 'variante'), ligne('Façades', 10, 500),
  titre('Mélaminé', 'variante'), ligne('Façades', 10, 200),
  titre('Éclairage', 'option'), ligne('Bandes LED', 2, 200),
]

const saisir = (d: DevisDetail, plus: Partial<DevisSaisi> = {}): DevisSaisi => ({ ...d, ...plus })

async function devisEmis(ctx: Contexte, clientId: number, plus: Partial<DevisSaisi> = {}, projetId: number | null = null): Promise<DevisDetail> {
  const d = creerDevis(ctx, projetId === null ? { projetId, clientId } : { projetId })
  enregistrerDevis(ctx, d.id, saisir(d, { clientFinal: 'Famille Dupont-Test', lieu: 'Bulle', objet: 'Cuisine', lignes: [ligne('Meuble', 1, 1000)], ...plus }))
  return (await emettreDevis(ctx, d.id)).devis
}

const accord = (plus: Partial<AcceptationDevis> = {}): AcceptationDevis =>
  ({ date: AUJOURDHUI, retenues: [], facturation: 'forfait', projetId: null, preparerAcompte: false, ...plus })

describe('calcul', () => {
  const d = { lignes: CUISINE, rabaisType: 'pourcent' as const, rabaisValeur: 500, arrondi: '5ct' as const }
  test('variantes et options restent hors du total commun', () => {
    const { totaux, variantes, options } = chiffrerDevis(d)
    expect(variantes.map((v) => [v.section.nom, v.totaux.total])).toEqual([['Chêne massif', 760000], ['Mélaminé', 475000]])
    expect(totaux.total).toBe(475000)
    expect(options.map((o) => [o.nom, o.montant])).toEqual([['Éclairage', 40000]])
  })
  test('le choix du client donne le total, dans l’ordre du devis imprimé', () => {
    expect(totauxRetenus(d, new Set([3, 7])).total).toBe(798000)
    expect(sectionsRetenues(CUISINE, new Set([7, 5])).map((s) => s.nom)).toEqual(['Fabrication', 'Mélaminé', 'Éclairage'])
  })
})

describe('rédaction', () => {
  test('numéro par année, doublon refusé, brouillon supprimé réutilisé', () => {
    const ctx = contexte()
    const c = client(ctx)
    const a = creerDevis(ctx, { projetId: null, clientId: c.id })
    const b = creerDevis(ctx, { projetId: null, clientId: c.id })
    expect([a.nom, b.nom]).toEqual(['Devis 26-01', 'Devis 26-02'])
    expect(() => enregistrerDevis(ctx, b.id, saisir(b, { numero: '26-01' }))).toThrow(/existe déjà/)
    expect(enregistrerDevis(ctx, a.id, saisir(a, { numero: '231226' })).nom).toBe('Devis 231226')
    supprimerDevis(ctx, b.id)
    expect(prochainNumeroDevis(ctx)).toBe('26-01')
    ctx.aujourdhui = () => '2027-01-04'
    expect(prochainNumeroDevis(ctx)).toBe('27-01')
  })

  test('un devis incomplet dit quoi compléter', async () => {
    const ctx = contexte()
    const d = creerDevis(ctx, { projetId: null, clientId: client(ctx, { npa: '' }).id })
    enregistrerDevis(ctx, d.id, saisir(d, { lignes: [ligne('Meuble', 0, 100), titre('Vide', 'option')] }))
    expect(controlerDevis(ctx, d.id).bloquants).toEqual([
      "L'adresse de Menuiserie Inventée SA est incomplète (NPA et localité).", 'Le total du devis doit être positif.', '« Vide » n\'a aucune ligne.'])
    await expect(emettreDevis(ctx, d.id)).rejects.toThrow(/incomplète/)
    expect(existsSync(join(ctx.dossier, 'devis'))).toBe(false)
  })

  test('émis, il est figé ; une nouvelle version le remplace', async () => {
    const ctx = contexte()
    const d = await devisEmis(ctx, client(ctx).id)
    expect(d).toMatchObject({ statut: 'emis', date: AUJOURDHUI, valableJusqu: '2027-01-22', totalCents: 100000 })
    expect(() => enregistrerDevis(ctx, d.id, saisir(d))).toThrow(/déjà émis/)
    expect(() => supprimerDevis(ctx, d.id)).toThrow(/déjà émis/)
    const v2 = corrigerDevis(ctx, d.id)
    expect(corrigerDevis(ctx, d.id).id).toBe(v2.id)
    expect(() => accepterDevis(ctx, d.id, accord())).toThrow(/version 2\) est en préparation/)
    enregistrerDevis(ctx, v2.id, saisir(v2, { lignes: [ligne('Meuble', 1, 900)] }))
    await emettreDevis(ctx, v2.id)
    expect(lireDevisDetail(ctx, d.id)).toMatchObject({ statut: 'remplace', remplacePar: { nom: 'Devis 26-01 (version 2)' } })
    expect(readdirSync(join(ctx.dossier, 'devis', '2026'))).toEqual(['Devis_26-01_INV_Cuisine.pdf', 'Devis_26-01_INV_Cuisine_v2.pdf'])
  })

  test('copie pour un autre client : les lignes suivent, pas le chantier', async () => {
    const ctx = contexte()
    const d = await devisEmis(ctx, client(ctx).id, { lignes: CUISINE })
    const copie = dupliquerDevis(ctx, d.id, client(ctx, { nom: 'Autre SA' }).id)
    expect(copie).toMatchObject({ nom: 'Devis 26-02', statut: 'brouillon', clientNom: 'Autre SA', clientFinal: '', lieu: '', objet: 'Cuisine', date: null, projetId: null })
    expect(copie.lignes).toEqual(CUISINE)
  })
})

describe('du devis au projet et aux factures', () => {
  test('accepté : projet créé, acompte préparé, facture finale au montant exact, sans rien retaper', async () => {
    const ctx = contexte()
    const d = await devisEmis(ctx, client(ctx).id, {
      lignes: CUISINE, rabaisType: 'pourcent', rabaisValeur: 333, arrondi: '1fr', acomptePourcent: 3000, reference: 'REF-1',
    })
    expect(() => accepterDevis(ctx, d.id, accord())).toThrow(/Choisissez la variante/)
    expect(() => accepterDevis(ctx, d.id, accord({ retenues: [3, 5] }))).toThrow(/Choisissez la variante/)
    expect(() => accepterDevis(ctx, d.id, accord({ retenues: [0] }))).toThrow(/ne correspond pas/)
    expect(listerDevis(ctx)[0]).toMatchObject({ statut: 'emis', projetId: null })

    // (3000 + 5000 + 400) moins 3,33 %, arrondi au franc.
    const r = accepterDevis(ctx, d.id, accord({ retenues: [3, 7], preparerAcompte: true }))
    expect(r.devis).toMatchObject({ statut: 'accepte', totalCents: 812000, facturation: 'forfait' })
    const p = lireProjetDetail(ctx, r.projetId)
    expect(p).toMatchObject({
      clientFinal: 'Famille Dupont-Test', lieu: 'Bulle', objet: 'Cuisine', reference: 'REF-1', mode: 'forfait', type: 'menuiserie',
      tarifHoraire: 10000, convenuCents: 812000, aFacturerCents: 812000,
    })
    const da = lirePieceDetail(ctx, r.acompteId!)
    expect(da).toMatchObject({ nom: 'F40 DA1', totalCents: 243600 })
    expect(da.lignes[0]!.description).toBe('Acompte de 30 % selon devis n° 26-01')
    await emettre(ctx, da.id)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(568400)

    const ff = creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: false })
    expect(ff.lignes.map((l) => l.description)).toEqual([
      'Fabrication', 'Caissons', 'Pose', 'Chêne massif', 'Façades', 'Éclairage', 'Bandes LED',
      'Rabais selon devis n° 26-01', 'Rabais 3,33 %', 'Arrondi', "Moins: Demande d'acompte n°1 (DA1)"])
    expect(ff).toMatchObject({ totalCents: 568400, aActualiser: [], texte: 'Selon devis n° 26-01 du 23.12.2026' })
    const emise = await emettre(ctx, ff.id)
    expect(emise.totalCents + da.totalCents).toBe(812000)
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(0)
    expect(lireDevisDetail(ctx, d.id).factureSur?.nom).toBe('F40 FF')
    expect(() => rouvrirDevis(ctx, d.id)).toThrow(/déjà facturé sur F40 FF/)
    // La correction de la facture garde le devis.
    const v2 = corrigerPiece(ctx, emise.id)
    expect(v2).toMatchObject({ totalCents: 568400, aActualiser: [] })
  })

  test('lignes du devis modifiables sur la facture, gardées par « Reprendre »', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const d = await devisEmis(ctx, c.id, { lignes: [ligne('Meuble', 1, 1000), ligne('Pose', 5, 100, 'hr')] })
    const { projetId } = accepterDevis(ctx, d.id, accord())
    let ff = creerPiece(ctx, { type: 'FF', projetId, inclureHeures: false })
    ff = enregistrerBrouillon(ctx, ff.id, saisie(ff, { lignes: ff.lignes.map((l) => (l.description === 'Pose' ? { ...l, quantite: 6500 } : l)) }))
    ff = actualiserBrouillon(ctx, ff.id)
    expect(ff).toMatchObject({ totalCents: 165000, aActualiser: [] })
    expect(ff.lignes).toHaveLength(2)

    // Un devis complémentaire accepté pendant ce temps est signalé, puis ajouté.
    const plus = await devisEmis(ctx, c.id, { lignes: [ligne('Tablettes', 1, 200)] }, projetId)
    accepterDevis(ctx, plus.id, accord())
    expect(lireProjetDetail(ctx, projetId)).toMatchObject({ convenuCents: 170000, aFacturerCents: 170000 })
    expect(lirePieceDetail(ctx, ff.id).aActualiser).toEqual(["Devis 26-02, accepté, n'est pas repris sur cette facture."])
    ff = actualiserBrouillon(ctx, ff.id)
    expect(ff.lignes.map((l) => l.description)).toEqual(['Meuble', 'Pose', 'Devis n° 26-02 - Cuisine', 'Tablettes'])
    expect(ff).toMatchObject({ totalCents: 185000, aActualiser: [] })
    rouvrirDevis(ctx, plus.id)
    expect(lirePieceDetail(ctx, ff.id).aActualiser.join()).toMatch(/n'est plus accepté/)
    expect(actualiserBrouillon(ctx, ff.id).totalCents).toBe(165000)
  })

  test('devis accepté après la facture finale : seul le complément reste à facturer', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const { projetId } = accepterDevis(ctx, (await devisEmis(ctx, c.id)).id, accord())
    await emettre(ctx, creerPiece(ctx, { type: 'FF', projetId, inclureHeures: false }).id)
    accepterDevis(ctx, (await devisEmis(ctx, c.id, { lignes: [ligne('Tablettes', 1, 200)] }, projetId)).id, accord())
    expect(lireProjetDetail(ctx, projetId).aFacturerCents).toBe(20000)
    expect(creerPiece(ctx, { type: 'FF', projetId, inclureHeures: false })).toMatchObject({ nom: 'F41 FF', totalCents: 20000 })
  })

  test('devis indicatif : ce sont les heures réelles qui se facturent, au tarif du devis', async () => {
    const ctx = contexte()
    const d = await devisEmis(ctx, client(ctx).id, { lignes: [ligne('Dessin', 20, 90, 'hr')], type: 'technique' })
    const { projetId } = accepterDevis(ctx, d.id, accord({ facturation: 'heures' }))
    expect(lireProjetDetail(ctx, projetId)).toMatchObject({ mode: 'heures', tarifHoraire: 9000, convenuCents: null, aFacturerCents: 0 })
    heure(ctx, { projetId, heuresC: 12000 })
    const ff = creerPiece(ctx, { type: 'FF', projetId, inclureHeures: true })
    expect(ff.totalCents).toBe(108000)
    expect(ff.lignes.every((l) => l.devisId === null)).toBe(true)
  })

  test('complément au forfait sur un projet à l’heure : les deux s’ajoutent', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const p = projet(ctx, c.id)
    heure(ctx, { projetId: p.id, etapeId: p.etapes[0]!.id, heuresC: 5000 })
    accepterDevis(ctx, (await devisEmis(ctx, c.id, {}, p.id)).id, accord())
    expect(lireProjetDetail(ctx, p.id).aFacturerCents).toBe(150000)
    expect(creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true }).totalCents).toBe(150000)
  })

  test('la réserve pour imprévus reprise du devis est signalée avant l’émission', async () => {
    const ctx = contexte()
    const d = await devisEmis(ctx, client(ctx).id, { lignes: [ligne('Meuble', 1, 1000), ligne('Réserve pour imprévus', 1, 100)] })
    const { projetId } = accepterDevis(ctx, d.id, accord())
    const ff = creerPiece(ctx, { type: 'FF', projetId, inclureHeures: false })
    expect(controlerPiece(ctx, ff.id).avertissements.join()).toMatch(/réserve pour imprévus/)
    enregistrerBrouillon(ctx, ff.id, saisie(ff, { lignes: ff.lignes.slice(0, 1) }))
    expect(controlerPiece(ctx, ff.id).avertissements).toEqual([])
  })

  test('un devis au centime reste facturé au centime', async () => {
    const ctx = contexte()
    const d = await devisEmis(ctx, client(ctx).id, { lignes: [ligne('Vis', 3, 4.11)], arrondi: 'aucun' })
    const { projetId } = accepterDevis(ctx, d.id, accord())
    expect(creerPiece(ctx, { type: 'FF', projetId, inclureHeures: false }).totalCents).toBe(1233)
  })

  test('refus et retour en arrière', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const d = await devisEmis(ctx, c.id)
    expect(refuserDevis(ctx, d.id, AUJOURDHUI).statut).toBe('refuse')
    expect(() => accepterDevis(ctx, d.id, accord())).toThrow(/n'attend pas/)
    rouvrirDevis(ctx, d.id)
    const { projetId } = accepterDevis(ctx, d.id, accord())
    expect(() => supprimerProjet(ctx, projetId)).toThrow(/devis accepté/)
    expect(() => supprimerClient(ctx, c.id)).toThrow(/devis/)
    expect(() => enregistrerProjet(ctx, { ...lireProjetDetail(ctx, projetId), clientId: client(ctx, { nom: 'Autre' }).id })).toThrow(/déjà un devis/)
    rouvrirDevis(ctx, d.id)
    supprimerProjet(ctx, projetId)
    expect(lireDevisDetail(ctx, d.id)).toMatchObject({ statut: 'emis', projetId: null, totalCents: 100000 })
  })

  test('un projet existant du même client peut recevoir le devis, pas celui d’un autre', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const d = await devisEmis(ctx, c.id)
    const autre = projet(ctx, client(ctx, { nom: 'Autre' }).id)
    expect(() => accepterDevis(ctx, d.id, accord({ projetId: autre.id }))).toThrow(/autre client/)
    const sien = projet(ctx, c.id, { mode: 'forfait', montantPrevu: 50000 })
    expect(accepterDevis(ctx, d.id, accord({ projetId: sien.id })).projetId).toBe(sien.id)
    expect(creerPiece(ctx, { type: 'FF', projetId: sien.id, inclureHeures: false }).totalCents).toBe(150000)
  })

  test('quoi qu’on choisisse, la facture vaut le montant accepté', async () => {
    let graine = 11
    const hasard = (n: number) => { graine = (graine * 48271) % 2147483647; return graine % n }
    const ctx = contexte()
    const c = client(ctx)
    for (let essai = 0; essai < 25; essai++) {
      const lignes: LigneDevis[] = [ligne('Base', 1, 1000)]
      for (let i = 0; i < 6; i++) {
        lignes.push(titre(`Titre ${i}`, (['compris', 'option', 'variante'] as const)[hasard(3)]!))
        for (let j = 0; j <= hasard(3); j++) lignes.push({ ...ligne('x', 1, 1), quantite: 1 + hasard(9000), prix: 1 + hasard(30000) })
      }
      const variantes = lignes.flatMap((l, i) => (l.choix === 'variante' ? [i] : []))
      const retenues = [...(variantes.length ? [variantes[hasard(variantes.length)]!] : []), ...lignes.flatMap((l, i) => (l.choix === 'option' && hasard(2) ? [i] : []))]
      const d = await devisEmis(ctx, c.id, { lignes, arrondi: (['aucun', '5ct', '1fr'] as const)[hasard(3)]!, rabaisType: (['aucun', 'pourcent', 'montant'] as const)[hasard(3)]!, rabaisValeur: hasard(2000) })
      const r = accepterDevis(ctx, d.id, accord({ retenues }))
      expect(creerPiece(ctx, { type: 'FF', projetId: r.projetId, inclureHeures: false }).totalCents, `essai ${essai}`).toBe(r.devis.totalCents)
    }
  }, 60_000)
})

test('accueil : brouillons et devis sans réponse', async () => {
  const ctx = contexte()
  const c = client(ctx)
  creerDevis(ctx, { projetId: null, clientId: c.id })
  const emis = await devisEmis(ctx, c.id)
  const refuse = await devisEmis(ctx, c.id)
  refuserDevis(ctx, refuse.id, AUJOURDHUI)
  expect(lireAccueil(ctx).devis.map((d) => [d.nom, d.statut])).toEqual([['Devis 26-01', 'brouillon'], [emis.nom, 'emis']])
})

test('copie rangée dans 01_Offres du projet, sans créer un dossier de projet absent', async () => {
  const ctx = contexte()
  const c = client(ctx)
  const dossier = join(dossierTemporaire(), 'Projet')
  const p = projet(ctx, c.id, { dossier })
  const d = await devisEmis(ctx, c.id)
  expect(accepterDevis(ctx, d.id, accord({ projetId: p.id })).avertissements.join()).toMatch(/introuvable/)
  expect(existsSync(dossier)).toBe(false)
  mkdirSync(dossier)
  await devisEmis(ctx, c.id, {}, p.id)
  expect(readdirSync(join(dossier, '01_Offres'))).toEqual(['Devis_26-02_INV_Cuisine.pdf'])
})

test('avec un dossier racine : le projet accepté reçoit son dossier et le devis, une seule fois', async () => {
  const ctx = contexte()
  const racine = dossierTemporaire()
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, racine } })
  const c = client(ctx, { nom: 'Dupont-Test', creerDossier: 'particulier' })
  const sien = join(racine, '01_Particuliers', 'Dupont-Test')
  const d = await devisEmis(ctx, c.id)
  expect(readdirSync(join(sien, 'Devis'))).toEqual(['Devis_26-01_INV_Cuisine.pdf'])
  const r = accepterDevis(ctx, d.id, accord())
  expect(r.avertissements).toEqual([])
  expect(lireProjetDetail(ctx, r.projetId).dossier).toBe(sien)
  expect(readdirSync(join(sien, 'Devis'))).toEqual(['Devis_26-01_INV_Cuisine.pdf'])

  const entreprise = client(ctx, { nom: 'Bureau SA' })
  const t = accepterDevis(ctx, (await devisEmis(ctx, entreprise.id, { type: 'technique' })).id, accord())
  expect(readdirSync(join(lireProjetDetail(ctx, t.projetId).dossier, '01_Offres'))).toEqual(['Devis_26-02_INV_Cuisine.pdf'])
})

test('les données de la première version passent à la nouvelle sans rien perdre', () => {
  const dossier = join(dossierTemporaire(), 'donnees')
  mkdirSync(dossier)
  const ancienne = new Base(join(dossier, NOM_BASE))
  ancienne.db.exec(`${MIGRATIONS[0]!} PRAGMA user_version = 1;
    INSERT INTO clients (nom) VALUES ('Ancien');
    INSERT INTO pieces (numero, type, client_id, statut, delai_jours, arrondi) VALUES ('5', 'FF', 1, 'brouillon', 30, '5ct');
    INSERT INTO lignes (piece_id, position, type, quantite, prix, origine) VALUES (1, 0, 'ligne', 1000, 700, 'libre');`)
  ancienne.fermer()
  const ctx = ouvrir(dossier, () => AUJOURDHUI)
  expect(lirePieceDetail(ctx, 1)).toMatchObject({ totalCents: 700, lignes: [{ devisId: null }] })
  expect(readdirSync(join(dossier, 'sauvegardes'))).toHaveLength(1)
  expect(creerDevis(ctx, { projetId: null, clientId: 1 }).nom).toBe('Devis 26-01')
  ctx.base.fermer()
})

describe.skipIf(!POPPLER)('PDF du devis', () => {
  test('variantes chiffrées, option après les totaux, conditions et accord', async () => {
    const ctx = contexte()
    const d = await devisEmis(ctx, client(ctx).id, { lignes: CUISINE, acomptePourcent: 3000, conditions: 'Électricité non comprise.' })
    const page = texte(readFileSync(cheminPdfDevis(ctx, d.id))).join('\n')
    expect(page).toMatch(/Devis n° 26-01\s+Concerne : Famille Dupont-Test - Bulle - Cuisine/)
    expect(page).toMatch(/Total avec Chêne massif\s+8.000,00.CHF[\s\S]*Total avec Mélaminé\s+5.000,00.CHF[\s\S]*En option, non compris[\s\S]*Bandes LED\s+pc\s+2\s+200,00\s+400,00/)
    expect(page).toMatch(/Devis valable 30 jours, jusqu'au 22\.01\.2027\.\s+Acompte de 30 % à la commande\. Solde payable à 30 jours\.\s+Électricité non comprise\./)
    expect(page).toMatch(/Bon pour accord\s+Variante choisie : \[ +\] Chêne massif/)
    expect(page).not.toMatch(/BROUILLON/)
  })
  test('devis simple, puis long sur plusieurs pages', async () => {
    const ctx = contexte()
    const c = client(ctx)
    const court = await devisEmis(ctx, c.id, { acomptePourcent: 3000, rabaisType: 'montant', rabaisValeur: 10000 })
    expect(texte(readFileSync(cheminPdfDevis(ctx, court.id))).join()).toMatch(/Total du devis\s+900,00.CHF[\s\S]*Acompte de 30 % à la commande, soit 270,00.CHF/)
    const b = creerDevis(ctx, { projetId: null, clientId: c.id })
    enregistrerDevis(ctx, b.id, saisir(b, { lignes: Array.from({ length: 70 }, (_, i) => ligne(`Porte ${i + 1}`, 1, 10)) }))
    const long = texte(await pdfDeDevis(ctx, b.id)).join('\n')
    for (let i = 1; i <= 70; i++) expect(long).toMatch(new RegExp(`Porte ${i}\\s`))
    expect(long).toMatch(/page 3\/3|page 2\/2/)
  })
})
