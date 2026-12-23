import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import ecrireExcel from 'write-excel-file/node'
import { formaterDate } from '../commun/dates'
import { CATEGORIES, NOMS_CATEGORIES } from '../commun/depenses'
import { nomProjet } from '../commun/pieces'
import type { Bilan } from '../commun/types'
import { ErreurMetier, type Contexte } from './base'
import { anneesBilan, lireBilan } from './bilan'
import { listerDepenses } from './depenses'
import { listerClients } from './clients'
import { listerDevis } from './devis'
import { listerHeures } from './heures'
import { listerPieces } from './pieces'
import { listerProjets } from './projets'
import { lireReglages } from './reglages'

export const NOM_EXCEL = 'Soft Gestion - copie de secours.xlsx'

type Valeur = string | number | Date | null
type Format = 'texte' | 'montant' | 'nombre' | 'date'
interface Colonne<T> { titre: string; largeur: number; format?: Format; valeur: (x: T) => Valeur }

const FORMATS: Partial<Record<Format, string>> = { montant: '#,##0.00', nombre: '0.##', date: 'dd.mm.yyyy' }

const enDate = (date: string | null) => (date ? new Date(`${date}T00:00:00Z`) : null)
const enFrancs = (cents: number) => cents / 100
const enUnites = (milli: number) => milli / 1000

function feuille<T>(sheet: string, objets: T[], colonnes: Colonne<T>[]) {
  return {
    sheet,
    columns: colonnes.map((c) => ({ width: c.largeur })),
    stickyRowsCount: 1,
    data: [
      colonnes.map((c) => ({ value: c.titre, fontWeight: 'bold' as const, backgroundColor: '#D5E0EF' })),
      ...objets.map((o) => colonnes.map((c) => {
        const value = c.valeur(o)
        if (value === null || value === '') return null
        const format = FORMATS[c.format ?? 'texte']
        return format ? { value, format } : { value }
      })),
    ],
  }
}

const ETATS_DEVIS = { brouillon: 'Brouillon', emis: 'En attente', accepte: 'Accepté', refuse: 'Refusé', remplace: 'Remplacé' } as const
const ETATS = { brouillon: 'Brouillon', emise: 'Émise', remplacee: 'Remplacée' } as const

const somme = <T>(liste: T[], valeur: (x: T) => number) => liste.reduce((s, x) => s + valeur(x), 0)

function feuilleDepenses(depenses: ReturnType<typeof listerDepenses>) {
  return feuille('Dépenses', depenses, [
    { titre: 'Date', largeur: 12, format: 'date', valeur: (d) => enDate(d.date) },
    { titre: 'Numéro', largeur: 9, valeur: (d) => d.numero },
    { titre: 'Catégorie', largeur: 18, valeur: (d) => NOMS_CATEGORIES[d.categorie] },
    { titre: 'Fournisseur', largeur: 28, valeur: (d) => d.fournisseur },
    { titre: 'Description', largeur: 45, valeur: (d) => d.description },
    { titre: 'Pièce', largeur: 10, valeur: (d) => d.justificatif },
    { titre: 'Montant CHF', largeur: 13, format: 'montant', valeur: (d) => enFrancs(d.montant) },
    { titre: 'Payée le', largeur: 12, format: 'date', valeur: (d) => enDate(d.payeLe) },
  ])
}

/** Une ligne par année, avec les totaux par catégorie. */
function feuilleAnnees(bilans: Bilan[]) {
  const montant = (titre: string, valeur: (b: Bilan) => number | null): Colonne<Bilan> =>
    ({ titre, largeur: 18, format: 'montant', valeur: (b) => { const c = valeur(b); return c === null ? null : enFrancs(c) } })
  return feuille('Fin d’année', bilans, [
    { titre: 'Année', largeur: 9, valeur: (b) => b.annee },
    montant('Facturé', (b) => b.factureCents),
    montant('Encaissé', (b) => b.encaisseCents),
    montant('Dépenses', (b) => b.depensesCents),
    montant('Résultat', (b) => b.resultatCents),
    montant('Impayé au 31.12', (b) => somme(b.ouvertes, (p) => p.resteCents)),
    montant('Travaux en cours', (b) => b.travauxCents),
    montant('Stock', (b) => b.saisi.stockCents),
    montant('Dettes fournisseurs', (b) => somme(b.dettes, (d) => d.montant)),
    ...CATEGORIES.map(([cle, nom]) => montant(nom, (b) => b.categories.find((c) => c.categorie === cle)!.montantCents)),
  ])
}

/** Écrit un classeur à part avec tout le détail d'une année. */
export async function ecrireExcelBilan(ctx: Contexte, annee: number, chemin: string): Promise<void> {
  const b = lireBilan(ctx, annee)
  const dansLannee = (date: string | null) => date !== null && date.startsWith(`${annee}-`)
  const feuilles = [
    feuilleAnnees([b]),
    feuille('Factures', listerPieces(ctx).filter((p) => p.statut === 'emise' && dansLannee(p.date)).reverse(), [
      { titre: 'Pièce', largeur: 18, valeur: (p) => p.nom },
      { titre: 'Date', largeur: 12, format: 'date', valeur: (p) => enDate(p.date) },
      { titre: 'Client', largeur: 30, valeur: (p) => p.clientNom },
      { titre: 'Projet ou objet', largeur: 45, valeur: (p) => p.projetNom ?? p.objet },
      { titre: 'Total CHF', largeur: 13, format: 'montant', valeur: (p) => enFrancs(p.type === 'AV' ? -p.totalCents : p.totalCents) },
    ]),
    feuilleDepenses(listerDepenses(ctx).filter((d) => dansLannee(d.date)).reverse()),
    feuille('Impayés au 31.12', b.ouvertes, [
      { titre: 'Pièce', largeur: 18, valeur: (p) => p.nom },
      { titre: 'Date', largeur: 12, format: 'date', valeur: (p) => enDate(p.date) },
      { titre: 'Client', largeur: 30, valeur: (p) => p.clientNom },
      { titre: 'Reste CHF', largeur: 13, format: 'montant', valeur: (p) => enFrancs(p.resteCents) },
    ]),
    feuille('Travaux en cours', b.travaux, [
      { titre: 'Projet', largeur: 45, valeur: (t) => t.nom },
      { titre: 'Client', largeur: 30, valeur: (t) => t.clientNom },
      { titre: 'Estimation CHF', largeur: 16, format: 'montant', valeur: (t) => enFrancs(t.montantCents) },
    ]),
  ]
  await ecrireExcel(feuilles as Parameters<typeof ecrireExcel>[0]).toFile(chemin)
}

/** Un dossier choisi puis renommé ou débranché n'est pas recréé : la copie y serait perdue de vue. */
export function dossierExcel(ctx: Contexte, parDefaut: string): string {
  const choisi = lireReglages(ctx).dossiers.excel
  if (choisi && !ctx.essai && !existsSync(choisi)) throw new ErreurMetier(`Le dossier de l'Excel de secours est introuvable : ${choisi}. Choisissez-le dans les réglages.`)
  return choisi || parDefaut
}

/** Écrit la copie de secours. Lève une erreur si le fichier est ouvert dans Excel : on réessaie alors plus tard. */
export async function ecrireExcelSecours(ctx: Contexte, dossierParDefaut: string): Promise<string> {
  const dossier = dossierExcel(ctx, dossierParDefaut)
  mkdirSync(dossier, { recursive: true })
  const chemin = join(dossier, NOM_EXCEL)
  const provisoire = `${chemin}.tmp`

  const clients = new Map(listerClients(ctx).map((c) => [c.id, c]))
  const pieces = listerPieces(ctx)
  const paiements = ctx.base.toutes<{ pieceId: number; date: string | null; montant: number; note: string }>(
    'SELECT piece_id, date, montant, note FROM paiements ORDER BY date, id')
  const parId = new Map(pieces.map((p) => [p.id, p]))

  const feuilles = [
    {
      sheet: 'Lisez-moi',
      columns: [{ width: 90 }],
      data: [
        [{ value: 'Copie de secours de Soft Gestion', fontWeight: 'bold' as const }],
        [{ value: `Mise à jour automatiquement par le logiciel. Dernière mise à jour : ${formaterDate(ctx.aujourdhui())}.` }],
        [{ value: 'À consulter seulement : ce qui est changé ici ne revient pas dans le logiciel et sera remplacé.' }],
      ],
    },
    feuille('Factures', pieces, [
      { titre: 'Pièce', largeur: 18, valeur: (p) => p.nom },
      { titre: 'État', largeur: 11, valeur: (p) => (p.type === 'AV' && p.statut === 'remplacee' ? 'Annulé' : ETATS[p.statut]) },
      { titre: 'Date', largeur: 12, format: 'date', valeur: (p) => enDate(p.date) },
      { titre: 'Client', largeur: 30, valeur: (p) => p.clientNom },
      { titre: 'Projet ou objet', largeur: 45, valeur: (p) => p.projetNom ?? p.objet },
      { titre: 'Référence', largeur: 26, valeur: (p) => p.reference },
      { titre: 'Total CHF', largeur: 13, format: 'montant', valeur: (p) => enFrancs(p.type === 'AV' ? -p.totalCents : p.totalCents) },
      { titre: 'Payé CHF', largeur: 13, format: 'montant', valeur: (p) => enFrancs(p.payeCents) },
      { titre: 'Avoirs CHF', largeur: 13, format: 'montant', valeur: (p) => enFrancs(p.avoirCents) },
      { titre: 'Reste CHF', largeur: 13, format: 'montant', valeur: (p) => enFrancs(p.soldeCents) },
      { titre: 'Échéance', largeur: 12, format: 'date', valeur: (p) => enDate(p.echeance) },
      { titre: 'Dernier paiement', largeur: 16, format: 'date', valeur: (p) => enDate(p.dernierPaiement) },
    ]),
    feuille('Paiements', paiements, [
      { titre: 'Date', largeur: 12, format: 'date', valeur: (v) => enDate(v.date) },
      { titre: 'Pièce', largeur: 18, valeur: (v) => parId.get(v.pieceId)?.nom ?? '' },
      { titre: 'Client', largeur: 30, valeur: (v) => parId.get(v.pieceId)?.clientNom ?? '' },
      { titre: 'Montant CHF', largeur: 13, format: 'montant', valeur: (v) => enFrancs(v.montant) },
      { titre: 'Note', largeur: 40, valeur: (v) => v.note },
    ]),
    feuilleDepenses(listerDepenses(ctx)),
    feuilleAnnees(anneesBilan(ctx).map((a) => lireBilan(ctx, a))),
    feuille('Devis', listerDevis(ctx), [
      { titre: 'Devis', largeur: 22, valeur: (d) => d.nom },
      { titre: 'État', largeur: 11, valeur: (d) => ETATS_DEVIS[d.statut] },
      { titre: 'Date', largeur: 12, format: 'date', valeur: (d) => enDate(d.date) },
      { titre: 'Client', largeur: 30, valeur: (d) => d.clientNom },
      { titre: 'Objet', largeur: 45, valeur: (d) => d.descriptif },
      { titre: 'Total CHF', largeur: 13, format: 'montant', valeur: (d) => enFrancs(d.totalCents) },
      { titre: 'Remarque', largeur: 26, valeur: (d) => (d.aPartirDe ? 'variante la moins chère' : d.facturation === 'heures' ? 'indicatif, selon les heures' : '') },
      { titre: "Valable jusqu'au", largeur: 16, format: 'date', valeur: (d) => enDate(d.valableJusqu) },
      { titre: 'Réponse le', largeur: 12, format: 'date', valeur: (d) => enDate(d.decideLe) },
    ]),
    feuille('Heures', listerHeures(ctx, {}), [
      { titre: 'Date', largeur: 12, format: 'date', valeur: (h) => enDate(h.date) },
      { titre: 'Client', largeur: 28, valeur: (h) => h.clientNom ?? 'Interne' },
      { titre: 'Projet', largeur: 42, valeur: (h) => h.projetNom ?? '' },
      { titre: 'Étape', largeur: 18, valeur: (h) => h.etapeNom ?? '' },
      { titre: 'Description', largeur: 50, valeur: (h) => h.description },
      { titre: 'Plages', largeur: 18, valeur: (h) => h.plages },
      { titre: 'Heures C', largeur: 10, format: 'nombre', valeur: (h) => enUnites(h.heuresC) },
      { titre: 'Heures NC', largeur: 10, format: 'nombre', valeur: (h) => enUnites(h.heuresNc) },
      { titre: 'Trajet', largeur: 24, valeur: (h) => h.trajet },
      { titre: 'Déplacements', largeur: 13, format: 'nombre', valeur: (h) => enUnites(h.deplacement) },
      { titre: 'Facturé sur', largeur: 20, valeur: (h) => h.surPieces ?? '' },
    ]),
    feuille('Projets', listerProjets(ctx), [
      { titre: 'Numéro', largeur: 12, valeur: (p) => p.numero },
      { titre: 'Projet', largeur: 45, valeur: (p) => nomProjet({ ...p, numero: '' }) },
      { titre: 'Client facturé', largeur: 30, valeur: (p) => p.clientNom },
      { titre: 'Référence', largeur: 26, valeur: (p) => p.reference },
      { titre: 'Tarif horaire', largeur: 13, format: 'montant', valeur: (p) => enFrancs(p.tarifHoraire) },
      { titre: 'Tarif déplacement', largeur: 17, format: 'montant', valeur: (p) => enFrancs(p.tarifDeplacement) },
      { titre: 'Prix convenu', largeur: 16, format: 'montant', valeur: (p) => (p.convenuCents === null ? null : enFrancs(p.convenuCents)) },
      { titre: 'Heures C', largeur: 10, format: 'nombre', valeur: (p) => enUnites(p.heuresC) },
      { titre: 'Heures NC', largeur: 10, format: 'nombre', valeur: (p) => enUnites(p.heuresNc) },
      { titre: 'Reste à facturer CHF', largeur: 19, format: 'montant', valeur: (p) => enFrancs(p.aFacturerCents) },
      { titre: 'Archivé', largeur: 9, valeur: (p) => (p.archive ? 'oui' : '') },
      { titre: 'Dossier', largeur: 50, valeur: (p) => p.dossier },
    ]),
    feuille('Clients', [...clients.values()], [
      { titre: 'Nom', largeur: 32, valeur: (c) => c.nom },
      { titre: 'Code', largeur: 10, valeur: (c) => c.code },
      { titre: 'Rue', largeur: 28, valeur: (c) => [c.rue, c.numeroRue].filter(Boolean).join(' ') },
      { titre: 'NPA', largeur: 8, valeur: (c) => c.npa },
      { titre: 'Localité', largeur: 20, valeur: (c) => c.localite },
      { titre: 'E-mail', largeur: 28, valeur: (c) => c.email },
      { titre: 'Téléphone', largeur: 18, valeur: (c) => c.telephone },
      { titre: 'Montant ouvert CHF', largeur: 18, format: 'montant', valeur: (c) => enFrancs(c.ouvertCents) },
      { titre: 'Notes', largeur: 40, valeur: (c) => c.notes },
    ]),
  ]
  try {
    await ecrireExcel(feuilles as Parameters<typeof ecrireExcel>[0]).toFile(provisoire)
    renameSync(provisoire, chemin)
  } catch (e) {
    rmSync(provisoire, { force: true })
    throw e
  }
  return chemin
}
