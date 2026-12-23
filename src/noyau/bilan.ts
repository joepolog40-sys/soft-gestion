import { formaterCHF, totalLigne } from '../commun/argent'
import { CATEGORIES, SEUIL_TVA } from '../commun/depenses'
import { formaterDate } from '../commun/dates'
import { nomPiece, nomProjet } from '../commun/pieces'
import type { Bilan, BilanSaisi, FactureOuverte, PieceBase, ProjetResume, TravauxProjet } from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'
import { listerDepenses } from './depenses'
import { listerProjets } from './projets'

// Chiffres de fin d'année, sur les montants facturés. Le logiciel les prépare, il ne donne pas de conseil fiscal.

const SIGNE = "CASE f.type WHEN 'AV' THEN -f.total_cents ELSE f.total_cents END"

const somme = <T>(liste: T[], valeur: (x: T) => number) => liste.reduce((s, x) => s + valeur(x), 0)

/** Années qui ont une facture, un paiement ou une dépense, et l'année en cours. La plus récente d'abord. */
export function anneesBilan(ctx: Contexte): number[] {
  const annees = ctx.base.toutes<{ a: string }>(`
    SELECT substr(date, 1, 4) AS a FROM pieces WHERE statut = 'emise'
    UNION SELECT substr(date, 1, 4) FROM paiements WHERE date IS NOT NULL
    UNION SELECT substr(date, 1, 4) FROM depenses`).map((x) => Number(x.a))
  return [...new Set([...annees, Number(ctx.aujourdhui().slice(0, 4))])].sort((a, b) => b - a)
}

/** Factures et acomptes pas entièrement payés à cette date. */
function ouvertesAu(ctx: Contexte, fin: string): FactureOuverte[] {
  return ctx.base.toutes<PieceBase & { date: string; clientNom: string; resteCents: number }>(`
    SELECT f.*, c.nom AS client_nom, f.total_cents
      - (SELECT coalesce(sum(v.montant), 0) FROM paiements v WHERE v.piece_id = f.id AND (v.date IS NULL OR v.date <= ?))
      - (SELECT coalesce(sum(a.total_cents), 0) FROM pieces a WHERE a.corrige_id = f.id AND a.type = 'AV' AND a.statut = 'emise' AND a.date <= ?)
      AS reste_cents
    FROM pieces f JOIN clients c ON c.id = f.client_id
    WHERE f.statut = 'emise' AND f.type <> 'AV' AND f.date <= ? ORDER BY f.date, f.id`, fin, fin, fin)
    .filter((p) => p.resteCents > 0)
    .map((p) => ({ id: p.id, nom: nomPiece(p), date: p.date, clientNom: p.clientNom, resteCents: p.resteCents }))
}

/**
 * Travail fait à cette date et pas encore facturé, proposé à partir des heures.
 * À l'heure : les heures qu'aucune pièce émise ne compte, moins les acomptes en montant pas encore déduits.
 * Au forfait sans facture finale : les heures au tarif, sans dépasser le prix convenu, moins les acomptes.
 */
function travauxAu(ctx: Contexte, projet: ProjetResume, fin: string): number {
  const finale = ctx.base.une(
    "SELECT 1 FROM pieces WHERE projet_id = ? AND type = 'FF' AND statut = 'emise' AND date <= ?", projet.id, fin) !== undefined
  if (projet.mode === 'forfait' && finale) return 0
  const comptees = projet.mode === 'forfait' ? '' : `AND NOT EXISTS (SELECT 1 FROM piece_heures ph JOIN pieces f ON f.id = ph.piece_id
    WHERE ph.heure_id = h.id AND ph.facturee = 1 AND f.statut = 'emise' AND f.date <= ?)`
  const h = ctx.base.une<{ heures: number; deplacement: number }>(`
    SELECT coalesce(sum(h.heures_c), 0) AS heures, coalesce(sum(h.deplacement), 0) AS deplacement
    FROM heures h WHERE h.projet_id = ? AND h.date <= ? ${comptees}`, projet.id, fin, ...(comptees ? [fin] : []))!
  let valeur = totalLigne(h.heures, projet.tarifHoraire) + totalLigne(h.deplacement, projet.tarifDeplacement)
  if (projet.mode === 'forfait' && projet.convenuCents !== null) valeur = Math.min(valeur, projet.convenuCents)
  // Au forfait, tous les acomptes couvrent ces heures. À l'heure, ceux qui comptent des heures les ont déjà retirées.
  return Math.max(0, valeur - acomptesOuverts(ctx, fin, projet.id, projet.mode === 'heures'))
}

/** Demandes d'acompte émises, moins leurs avoirs, qu'aucune facture finale émise à cette date ne déduit. */
function acomptesOuverts(ctx: Contexte, fin: string, projetId?: number, enMontantSeulement = false): number {
  return ctx.base.une<{ n: number }>(`
    SELECT coalesce(sum(f.total_cents - (SELECT coalesce(sum(a.total_cents), 0) FROM pieces a
      WHERE a.corrige_id = f.id AND a.type = 'AV' AND a.statut = 'emise' AND a.date <= ?)), 0) AS n
    FROM pieces f WHERE f.type = 'DA' AND f.statut = 'emise' AND f.date <= ?
      ${projetId === undefined ? '' : 'AND f.projet_id = ?'} ${enMontantSeulement ? 'AND f.base_heures = 0' : ''}
      AND NOT EXISTS (SELECT 1 FROM lignes l JOIN pieces ff ON ff.id = l.piece_id
        WHERE l.acompte_id = f.id AND ff.statut = 'emise' AND ff.date <= ?)`,
  fin, fin, ...(projetId === undefined ? [] : [projetId]), fin)!.n
}

function lireSaisi(ctx: Contexte, annee: number): BilanSaisi {
  return ctx.base.une<BilanSaisi>('SELECT stock_cents, travaux_cents, part_privee, remarques FROM bilans WHERE annee = ?', annee)
    ?? { stockCents: null, travauxCents: null, partPrivee: null, remarques: '' }
}

export function lireBilan(ctx: Contexte, annee: number): Bilan {
  const debut = `${annee}-01-01`
  const fin = `${annee}-12-31`
  const nombre = (sql: string) => ctx.base.une<{ n: number }>(sql, debut, fin)!.n
  const factureCents = nombre(`SELECT coalesce(sum(${SIGNE}), 0) AS n FROM pieces f WHERE f.statut = 'emise' AND f.date BETWEEN ? AND ?`)
  const encaisseCents = nombre('SELECT coalesce(sum(montant), 0) AS n FROM paiements WHERE date BETWEEN ? AND ?')
  const depenses = listerDepenses(ctx)
  const delAnnee = depenses.filter((d) => d.date >= debut && d.date <= fin)
  const categories = CATEGORIES.map(([categorie]) => {
    const siennes = delAnnee.filter((d) => d.categorie === categorie)
    return { categorie, montantCents: somme(siennes, (d) => d.montant), nombre: siennes.length }
  })
  const depensesCents = somme(delAnnee, (d) => d.montant)
  const immobilisationsCents = categories.find((c) => c.categorie === 'immobilisations')!.montantCents
  const travaux: TravauxProjet[] = listerProjets(ctx)
    .filter((p) => !p.archive)
    .map((p) => ({ id: p.id, nom: nomProjet(p), clientNom: p.clientNom, montantCents: travauxAu(ctx, p, fin) }))
    .filter((p) => p.montantCents > 0)
    .sort((a, b) => b.montantCents - a.montantCents)
  const saisi = lireSaisi(ctx, annee)
  return {
    annee,
    provisoire: ctx.aujourdhui() <= fin,
    factureCents,
    encaisseCents,
    depensesCents,
    immobilisationsCents,
    resultatCents: factureCents - (depensesCents - immobilisationsCents),
    categories,
    acomptesCents: nombre(`SELECT coalesce(sum(total_cents), 0) AS n FROM pieces WHERE type = 'DA' AND statut = 'emise' AND date BETWEEN ? AND ?`),
    acomptesOuvertsCents: acomptesOuverts(ctx, fin),
    ouvertes: ouvertesAu(ctx, fin),
    travaux,
    dettes: depenses.filter((d) => d.date <= fin && (d.payeLe === null || d.payeLe > fin)).reverse(),
    saisi,
    travauxCents: saisi.travauxCents ?? somme(travaux, (t) => t.montantCents),
    alertes: alertes(ctx, annee, factureCents),
  }
}

function alertes(ctx: Contexte, annee: number, factureCents: number): string[] {
  const messages: string[] = []
  if (factureCents >= SEUIL_TVA)
    messages.push(`Le chiffre d'affaires atteint ${formaterCHF(SEUIL_TVA)} : la TVA est en principe obligatoire. À voir avec la personne qui fait la déclaration.`)
  else if (factureCents >= (SEUIL_TVA * 9) / 10)
    messages.push(`Le chiffre d'affaires approche le seuil de la TVA (${formaterCHF(SEUIL_TVA)}).`)
  // Une version corrigée une autre année déplace le montant d'une année à l'autre.
  for (const p of ctx.base.toutes<PieceBase & { date: string; avant: string }>(`
    SELECT f.*, o.date AS avant FROM pieces f JOIN pieces o ON o.id = f.corrige_id
    WHERE f.statut = 'emise' AND f.type <> 'AV' AND substr(f.date, 1, 4) <> substr(o.date, 1, 4)
      AND (substr(f.date, 1, 4) = ? OR substr(o.date, 1, 4) = ?)`, String(annee), String(annee)))
    messages.push(`${nomPiece(p)}, datée du ${formaterDate(p.date)}, corrige une facture du ${formaterDate(p.avant)} : son montant compte en ${p.date.slice(0, 4)}.`)
  const brouillons = ctx.base.une<{ n: number }>(
    "SELECT count(*) AS n FROM pieces WHERE statut = 'brouillon' AND (date IS NULL OR date <= ?)", `${annee}-12-31`)!.n
  if (brouillons && annee <= Number(ctx.aujourdhui().slice(0, 4)))
    messages.push(`${brouillons} facture${brouillons > 1 ? 's' : ''} en brouillon : ${brouillons > 1 ? 'elles ne sont pas comptées' : "elle n'est pas comptée"}.`)
  const sansDate = ctx.base.une<{ n: number }>('SELECT count(*) AS n FROM paiements WHERE date IS NULL')!.n
  if (sansDate) messages.push(`${sansDate} paiement${sansDate > 1 ? 's' : ''} sans date : compté${sansDate > 1 ? 's' : ''} comme payé, mais dans les encaissements d'aucune année.`)
  return messages
}

export function enregistrerBilan(ctx: Contexte, annee: number, saisi: BilanSaisi): Bilan {
  if (!Number.isInteger(annee) || annee < 2000 || annee > 2200) throw new ErreurMetier("L'année n'est pas valable.")
  for (const n of [saisi.stockCents, saisi.travauxCents, saisi.partPrivee])
    if (n !== null && (!Number.isSafeInteger(n) || n < 0)) throw new ErreurMetier('Ces montants doivent être des nombres positifs.')
  if (saisi.partPrivee !== null && saisi.partPrivee > 10000) throw new ErreurMetier('La part privée ne peut pas dépasser 100 %.')
  ctx.base.transaction(() => {
    ctx.base.executer(
      'INSERT OR REPLACE INTO bilans (annee, stock_cents, travaux_cents, part_privee, remarques) VALUES (?, ?, ?, ?, ?)',
      annee, saisi.stockCents, saisi.travauxCents, saisi.partPrivee, saisi.remarques.trim())
    noter(ctx, 'bilan', annee, 'enregistré', saisi)
  })
  return lireBilan(ctx, annee)
}
