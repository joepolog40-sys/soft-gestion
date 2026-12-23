import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { lireBilan } from '../src/noyau/bilan'
import { enregistrerClient, listerClients } from '../src/noyau/clients'
import { listerHeures } from '../src/noyau/heures'
import { actualiserBrouillon, cheminPdf, corrigerPiece, heuresADemander, listerPieces, lirePieceDetail, prochainNumero } from '../src/noyau/pieces'
import { listerProjets, lireProjetDetail } from '../src/noyau/projets'
import { enregistrerReglages, lireReglages } from '../src/noyau/reglages'
import { remettreEnBrouillon, supprimerBrouillon } from '../src/noyau/retrait'
import { FORMAT_REPRISE, reprendre, type FichierReprise } from '../src/noyau/reprise'
import { IBAN_EXEMPLE, REGLAGES_TEST, contexte, emettre } from './aide'

const PDF = Buffer.from('%PDF-1.4 inventé').toString('base64')
const ligne = (description: string, quantite: number, prix: number, acompte?: string) =>
  ({ type: 'ligne' as const, description, unite: 'hr', quantite, prix, ...(acompte ? { acompte } : {}) })

// Données inventées : un projet avec un acompte payé, une facture finale ouverte et des heures pas encore facturées.
function fichier(): FichierReprise {
  const commun = { source: 'Exemple.xlsx' }
  const heure = (cle: string, etape: number, heuresC: number) =>
    ({ ...commun, cle, projet: 'p1', etape, date: '2026-10-0' + (etape + 1), description: 'Plans', heuresC, heuresNc: 0 })
  const piece = { ...commun, client: 'c1', delaiJours: 30, arrondi: 'aucun' as const, heures: [] }
  return {
    format: FORMAT_REPRISE, version: 1,
    reglages: { entreprise: { nom: 'Autre Nom', ide: 'CHE-000.000.000' }, banque: { nom: 'Autre Titulaire', iban: IBAN_EXEMPLE } },
    clients: [{ ...commun, cle: 'c1', nom: 'Atelier Fictif SA', code: 'AF' }],
    projets: [{ ...commun, cle: 'p1', client: 'c1', numero: '99001', objet: 'Bibliothèque', type: 'technique', mode: 'heures', tarifHoraire: 10000, tarifDeplacement: 4000, etapes: ['Plans', 'Production'] }],
    heures: [heure('h1', 0, 5000), heure('h2', 1, 3000), { ...commun, cle: 'h3', projet: null, etape: null, date: '2026-10-05', description: 'Bureau', heuresC: 1000, heuresNc: 0 }],
    devis: [{
      ...commun, cle: 'd1', client: 'c1', projet: 'p1', numero: 'sans n° (01.10.26)', date: '2026-10-01', statut: 'emis', type: 'technique', objet: 'Bibliothèque',
      arrondi: 'aucun', totalCents: 80000, pdf: PDF,
      lignes: [{ ...ligne('Forfait', 1000, 80000), choix: 'compris' }, { type: 'titre', description: 'Éclairage', unite: '', quantite: 0, prix: 0, choix: 'option' }, { ...ligne('Lampes', 1000, 15000), choix: 'compris' }],
    }],
    pieces: [
      { ...piece, cle: 'f1.da1', projet: 'p1', numero: '50', type: 'DA', rang: 1, date: '2026-10-10', totalCents: 50000, lignes: [ligne('Plans', 5000, 10000)], heures: ['h1'], pdf: PDF },
      { ...piece, cle: 'f2', projet: null, numero: '50', type: 'FF', rang: 1, date: '2025-02-01', totalCents: 12300, lignes: [{ type: 'titre', description: 'Pose', unite: '', quantite: 0, prix: 0 }, ligne('Pose', 1000, 12345)], arrondi: '1fr' },
    ],
    paiements: [{ ...commun, cle: 'v1', piece: 'f1.da1', date: null, montant: 50000, note: 'Date inconnue' }],
  }
}
const charger = (ctx: Parameters<typeof reprendre>[0], f: unknown) => reprendre(ctx, JSON.stringify(f))

describe('reprise de données existantes', () => {
  test('charge tout, garde les PDF et laisse à facturer ce qui ne l’est pas encore', () => {
    const ctx = contexte()
    expect(charger(ctx, fichier())).toEqual({ ajoutes: { clients: 1, projets: 1, heures: 3, devis: 1, pieces: 2, paiements: 1 }, presents: 0 })

    const projet = lireProjetDetail(ctx, listerProjets(ctx)[0]!.id)
    expect(projet.aFacturerCents).toBe(30000)
    const pieces = listerPieces(ctx)
    const acompte = pieces.find((p) => p.type === 'DA')!
    expect([acompte.numero, acompte.totalCents, acompte.soldeCents]).toEqual(['50', 50000, 0])
    expect(existsSync(cheminPdf(ctx, acompte.id))).toBe(true)
    // Deux anciennes factures peuvent porter le même numéro. La numérotation continue après.
    expect(pieces.filter((p) => p.numero === '50')).toHaveLength(2)
    expect(prochainNumero(ctx)).toBe(51)
  })

  test('une facture finale déduit l’acompte repris', () => {
    const ctx = contexte()
    const f = fichier()
    f.pieces.push({ ...f.pieces[0]!, cle: 'f1.ff', type: 'FF', totalCents: 30000, heures: ['h1', 'h2'], lignes: [ligne('Plans', 5000, 10000), ligne('Acompte', 1000, -50000, 'f1.da1'), ligne('Production', 3000, 10000)] })
    charger(ctx, f)
    const finale = listerPieces(ctx).find((p) => p.type === 'FF' && p.projetId)!
    expect(lirePieceDetail(ctx, finale.id).lignes[1]).toMatchObject({ origine: 'acompte', acompteId: expect.any(Number) })
    expect(lireProjetDetail(ctx, finale.projetId!).aFacturerCents).toBe(0)
  })

  test('travaux en cours : un acompte repris n’est déduit qu’une fois', () => {
    const ctx = contexte()
    charger(ctx, fichier())
    // 8 heures à 100 francs, dont 5 déjà demandées en acompte.
    expect(lireBilan(ctx, 2026).travauxCents).toBe(30000)
    expect(lireBilan(ctx, 2025).travauxCents).toBe(0)
  })

  test('corriger une pièce reprise garde ses heures : rien n’est facturé deux fois', async () => {
    const ctx = contexte()
    charger(ctx, fichier())
    const acompte = listerPieces(ctx).find((p) => p.type === 'DA')!
    enregistrerClient(ctx, { ...listerClients(ctx)[0]!, rue: 'Rue Test', npa: '1700', localite: 'Fribourg' })
    const v2 = corrigerPiece(ctx, acompte.id)
    expect(actualiserBrouillon(ctx, v2.id).totalCents).toBe(50000)
    await emettre(ctx, v2.id)
    const libres = heuresADemander(ctx, acompte.projetId!).reduce((s, e) => s + e.heuresC, 0)
    expect(libres).toBe(3000)
    expect(lireProjetDetail(ctx, acompte.projetId!).aFacturerCents).toBe(30000)
    expect(lireBilan(ctx, 2026).travauxCents).toBe(30000)
  })

  test('une facture reprise se remet en brouillon ou se supprime, et recharger n’y remet pas son paiement', () => {
    const ctx = contexte()
    charger(ctx, fichier())
    const f = listerPieces(ctx).find((p) => p.payeCents > 0)!
    remettreEnBrouillon(ctx, f.id)
    expect(lirePieceDetail(ctx, f.id)).toMatchObject({ statut: 'brouillon', totalCents: f.totalCents, paiements: [] })
    expect(charger(ctx, fichier()).ajoutes).toMatchObject({ pieces: 0, paiements: 0 })
    supprimerBrouillon(ctx, f.id)
    // Supprimée pour de bon, elle ne revient que si le fichier est chargé de nouveau.
    expect(charger(ctx, fichier()).ajoutes).toMatchObject({ pieces: 1, paiements: 1 })
  })

  test('recharger n’ajoute que le nouveau et respecte les corrections faites entre-temps', () => {
    const ctx = contexte()
    charger(ctx, fichier())
    const [c] = listerClients(ctx)
    enregistrerClient(ctx, { ...c!, nom: 'Nom corrigé' })
    const f = fichier()
    f.heures.push({ ...f.heures[2]!, cle: 'h4' })
    expect(charger(ctx, f)).toEqual({ ajoutes: { clients: 0, projets: 0, heures: 1, devis: 0, pieces: 0, paiements: 0 }, presents: 9 })
    expect(listerClients(ctx).map((x) => x.nom)).toEqual(['Nom corrigé'])
    expect(readdirSync(join(ctx.dossier, 'factures', '2026'))).toHaveLength(1)
  })

  test('les réglages déjà remplis restent, et le compte bancaire ne se mélange pas', () => {
    const ctx = contexte()
    charger(ctx, fichier())
    expect(lireReglages(ctx).entreprise).toMatchObject({ nom: 'Alex Exemple', ide: 'CHE-000.000.000' })
    expect(lireReglages(ctx).banque).toEqual(REGLAGES_TEST.banque)

    const vide = contexte()
    enregistrerReglages(vide, { ...REGLAGES_TEST, banque: { ...REGLAGES_TEST.banque, nom: '', iban: '' } })
    charger(vide, fichier())
    expect(lireReglages(vide).banque.nom).toBe('Autre Titulaire')
  })

  test.each<[string, string, (f: FichierReprise) => void]>([
    ['un total faux', 'le total de la facture', (f) => { f.pieces[1]!.totalCents++ }],
    ['un total de devis faux', 'le total du devis', (f) => { f.devis[0]!.totalCents++ }],
    ['un client inconnu', '« c9 » est introuvable', (f) => { f.pieces[1]!.client = 'c9' }],
    ['une heure inconnue', '« h9 » est introuvable', (f) => { f.pieces[1]!.heures = ['h9'] }],
    ['une date impossible', "la date d'une facture", (f) => { f.pieces[1]!.date = '2026-02-30' }],
    ['un numéro qui est un chemin', "le numéro d'une facture", (f) => { f.pieces[1]!.numero = '/../../ailleurs' }],
    ['un numéro sans fin', "le numéro d'une facture", (f) => { f.pieces[1]!.numero = '1e999' }],
    ['un PDF abîmé', "un PDF n'est pas valable", (f) => { f.pieces[1]!.pdf = 'AAAA' }],
    ['une étape inconnue', "l'étape n'existe pas", (f) => { f.heures[0]!.etape = 7 }],
  ])('avec %s, rien n’est gardé', (_, message, abimer) => {
    const ctx = contexte()
    const f = fichier()
    abimer(f)
    expect(() => charger(ctx, f)).toThrow(message)
    expect([listerClients(ctx), listerHeures(ctx, {}), listerPieces(ctx)]).toEqual([[], [], []])
    const dossier = join(ctx.dossier, 'factures', '2026')
    expect(existsSync(dossier) ? readdirSync(dossier) : []).toEqual([])
  })

  test('refuse un fichier qui n’est pas le bon', () => {
    const ctx = contexte()
    expect(() => reprendre(ctx, 'abc')).toThrow('illisible')
    expect(() => charger(ctx, { a: 1 })).toThrow("n'est pas un fichier de données")
    expect(() => charger(ctx, { ...fichier(), version: 2 })).toThrow('autre version')
    expect(() => charger(ctx, { ...fichier(), pieces: undefined })).toThrow('« pieces » manque')
  })
})
