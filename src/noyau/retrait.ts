import { formaterCHF } from '../commun/argent'
import { formaterDate } from '../commun/dates'
import { nomDevis } from '../commun/devis'
import { nomPiece } from '../commun/pieces'
import type { DevisDetail, Paiement, PieceDetail, Retrait, SorteRetrait } from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'
import { lireClient } from './clients'
import { dossiersDevis, factureDuDevis, lireBase, lireDevisDetail, type LigneBase } from './devis'
import { dossiersPiece, noterAttente, noterRetrait, pdfDuLogiciel, retirerCopies } from './fichiers'
import { deduiteSur, lirePiece, lirePieceDetail, type LignePiece } from './pieces'
import { lireProjet } from './projets'
import { sauvegarderAvant } from './sauvegarde'

// Revenir sur un document émis par erreur : le remettre en brouillon, ou le supprimer avec tout ce qui s'y rattache.
// Les heures, les acomptes et les devis redeviennent libres d'eux-mêmes : seul ce qui est émis les retient.

const paiementsDe = (ctx: Contexte, id: number) =>
  ctx.base.toutes<Paiement>('SELECT id, piece_id, date, montant, note FROM paiements WHERE piece_id = ? ORDER BY date, id', id)

const suites = <T>(ctx: Contexte, table: 'pieces' | 'devis', id: number) =>
  ctx.base.toutes<T>(`SELECT * FROM ${table} WHERE corrige_id = ? ORDER BY id`, id)

// ---------------------------------------------------------------- Factures

/**
 * Ce qui disparaît avec cette pièce : ses anciennes versions, ses avoirs et la correction en préparation.
 * La correction d'une pièce encore valable s'en va seule.
 */
function famillePiece(ctx: Contexte, p: LignePiece): LignePiece[] {
  if (p.type === 'AV') return [p]
  const famille = [p]
  for (let avant = p.corrigeId; avant !== null; avant = famille.at(-1)!.corrigeId) {
    const ancienne = lirePiece(ctx, avant)
    if (ancienne.statut !== 'remplacee') break
    famille.push(ancienne)
  }
  for (const membre of famille)
    for (const suite of suites<LignePiece>(ctx, 'pieces', membre.id)) if (!famille.some((x) => x.id === suite.id)) famille.push(suite)
  return famille
}

function empechePiece(ctx: Contexte, p: LignePiece, sorte: SorteRetrait): string | null {
  const nom = nomPiece(p)
  if (p.statut === 'brouillon') return `${nom} est déjà en brouillon.`
  if (p.statut === 'remplacee' && (p.type !== 'AV' || sorte === 'brouillon')) {
    if (p.type === 'AV') return `${nom} est annulé.`
    let suite: LignePiece | undefined = p
    while (suite?.statut === 'remplacee') suite = suites<LignePiece>(ctx, 'pieces', suite.id).find((x) => x.type !== 'AV')
    return `${nom} a été remplacée${suite ? ` par ${nomPiece(suite)}. C'est elle qu'il faut ouvrir` : ''}.`
  }
  const acompte = p.type === 'AV' ? p.corrigeId! : p.id
  const finale = p.statut === 'emise' ? deduiteSur(ctx, acompte) : undefined
  if (finale) return `${p.type === 'AV' ? 'La facture de cet avoir' : nom} est déduite sur ${nomPiece(finale)}. Remettez d'abord ${nomPiece(finale)} en brouillon, ou supprimez-la.`
  if (sorte === 'brouillon') {
    const suite = suites<LignePiece>(ctx, 'pieces', p.id).find((x) => x.statut !== 'remplacee')
    if (suite?.type === 'AV') return `${nom} a un avoir, ${nomPiece(suite)}. ${suite.statut === 'emise' ? "Annulez-le ou supprimez-le d'abord." : "Supprimez d'abord ce brouillon."}`
    if (suite) return `${nomPiece(suite)} est déjà en préparation pour corriger ${nom}. Supprimez d'abord ce brouillon.`
  }
  return null
}

/** Ce que le retrait change, à lire avant de confirmer. */
export function prevoirRetrait(ctx: Contexte, id: number, sorte: SorteRetrait): Retrait {
  const p = lirePiece(ctx, id)
  const empeche = empechePiece(ctx, p, sorte)
  if (empeche) return { empeche, consequences: [], attention: [] }
  const nom = nomPiece(p)
  const famille = sorte === 'suppression' ? famillePiece(ctx, p) : [p]
  const autres = famille.filter((x) => x.id !== id)
  const consequences: string[] = []
  const attention: string[] = []
  if (p.statut === 'emise') consequences.push(p.type === 'AV'
    ? `${nomPiece(lirePiece(ctx, p.corrigeId!))} redevient due de ${formaterCHF(p.totalCents!)}.`
    : `${nom}, ${formaterCHF(p.totalCents!)}, ne compte plus dans la comptabilité${sorte === 'brouillon' ? " jusqu'à sa nouvelle émission" : ''}.`)
  if (autres.length) consequences.push(`Sont aussi supprimés : ${autres.map(nomPiece).join(', ')}.`)
  const paiements = famille.flatMap((x) => paiementsDe(ctx, x.id))
  for (const v of paiements)
    consequences.push(`Le paiement de ${formaterCHF(v.montant)}${v.date ? ` du ${formaterDate(v.date)}` : ''} est retiré${sorte === 'brouillon' ? ', à noter de nouveau ensuite' : ''}.`)
  if (p.projetId !== null && p.type !== 'AV' && ctx.base.une('SELECT 1 FROM piece_heures WHERE piece_id = ? AND facturee = 1', id))
    consequences.push(sorte === 'brouillon' ? 'Ses heures peuvent de nouveau être modifiées.' : 'Ses heures restent notées et redeviennent à facturer.')
  if (famille.some(pdfDuLogiciel)) consequences.push("Son PDF est retiré du dossier du projet et de la comptabilité. L'original reste dans les données du logiciel.")
  if (famille.some((x) => x.pdfFichier && !pdfDuLogiciel(x))) consequences.push("Le PDF d'origine, repris de l'ancienne comptabilité, reste où il est.")
  if (sorte === 'suppression' && p.type !== 'AV' && !ctx.base.toutes<{ id: number }>('SELECT id FROM pieces WHERE numero = ?', p.numero).some((x) => !famille.some((f) => f.id === x.id)))
    consequences.push(`Plus aucune facture ne porte le numéro ${p.numero}.`)
  if (p.statut === 'emise') {
    attention.push(`Si le client a déjà reçu ${nom}, prévenez-le.${p.type === 'AV' ? '' : " Pour en garder la trace, faites plutôt un avoir."}`)
    const annees = [...new Set([p.date!, ...paiements.flatMap((v) => (v.date ? [v.date] : []))].map((d) => d.slice(0, 4)))].filter((a) => a < ctx.aujourdhui().slice(0, 4)).sort()
    if (annees.length) attention.push(`Les chiffres de ${annees.join(' et ')} changent. Si la déclaration est déjà faite, ne continuez pas : faites un avoir.`)
  }
  return { empeche: null, consequences, attention }
}

function refuser(empeche: string | null): void {
  if (empeche) throw new ErreurMetier(empeche)
}

const RETIREE = { totalCents: null, contenu: null, pdfFichier: null, pdfSha256: null }

/** Note les copies à retirer et oublie celles qui restaient à faire. À appeler dans la transaction, avant de changer la pièce. */
function retirerPdfPiece(ctx: Contexte, p: LignePiece): void {
  noterAttente(ctx, 'piece', p.id, [])
  if (!p.date) return
  const projet = p.projetId === null ? null : lireProjet(ctx, p.projetId)
  noterRetrait(ctx, nomPiece(p), p, dossiersPiece(ctx, p, p.date, lireClient(ctx, p.clientId), projet))
}

/** La facture émise redevient un brouillon : plus rien ne compte jusqu'à sa nouvelle émission. */
export function remettreEnBrouillon(ctx: Contexte, id: number): { piece: PieceDetail; avertissements: string[] } {
  ctx.base.transaction(() => {
    const p = lirePiece(ctx, id)
    refuser(empechePiece(ctx, p, 'brouillon'))
    retirerPdfPiece(ctx, p)
    noter(ctx, 'piece', id, 'remise en brouillon', { nom: nomPiece(p), total: p.totalCents, date: p.date, pdf: p.pdfFichier, contenu: p.contenu, paiements: paiementsDe(ctx, id) })
    ctx.base.executer('DELETE FROM paiements WHERE piece_id = ?', id)
    ctx.base.modifier('pieces', id, { statut: 'brouillon', echeance: null, emiseLe: null, ...RETIREE })
  })
  return { piece: lirePieceDetail(ctx, id), avertissements: retirerCopies(ctx) }
}

function effacerPieces(ctx: Contexte, famille: LignePiece[]): void {
  for (const p of famille) {
    retirerPdfPiece(ctx, p)
    ctx.base.modifier('pieces', p.id, { corrigeId: null })
    ctx.base.executer('DELETE FROM paiements WHERE piece_id = ?', p.id)
    // Une facture en préparation ne déduit plus cet acompte. Une ancienne version garde sa ligne, telle qu'elle a été imprimée.
    ctx.base.executer("DELETE FROM lignes WHERE acompte_id = ? AND piece_id IN (SELECT id FROM pieces WHERE statut = 'brouillon')", p.id)
    ctx.base.executer("UPDATE lignes SET acompte_id = NULL, origine = 'libre' WHERE acompte_id = ?", p.id)
  }
  for (const p of famille) ctx.base.executer('DELETE FROM pieces WHERE id = ?', p.id)
}

/** Supprime un brouillon, avec les anciennes versions qu'il laisserait sans suite. */
export function supprimerBrouillon(ctx: Contexte, id: number): string[] {
  ctx.base.transaction(() => {
    const p = lirePiece(ctx, id)
    if (p.statut !== 'brouillon') throw new ErreurMetier(`${nomPiece(p)} est déjà émise.`)
    const famille = famillePiece(ctx, p)
    noter(ctx, 'piece', id, 'brouillon supprimé', { nom: nomPiece(p), avec: famille.slice(1).map(nomPiece) })
    effacerPieces(ctx, famille)
  })
  return retirerCopies(ctx)
}

/** Supprime une facture émise de la comptabilité. L'historique et une copie de la base en gardent la trace. */
export function supprimerEmise(ctx: Contexte, id: number): string[] {
  refuser(empechePiece(ctx, lirePiece(ctx, id), 'suppression'))
  sauvegarderAvant(ctx)
  ctx.base.transaction(() => {
    const p = lirePiece(ctx, id)
    refuser(empechePiece(ctx, p, 'suppression'))
    const famille = famillePiece(ctx, p)
    for (const x of famille) noter(ctx, 'piece', x.id, 'supprimée', {
      nom: nomPiece(x), client: lireClient(ctx, x.clientId).nom, statut: x.statut, total: x.totalCents, date: x.date, pdf: x.pdfFichier, contenu: x.contenu,
      paiements: paiementsDe(ctx, x.id),
    })
    effacerPieces(ctx, famille)
  })
  return retirerCopies(ctx)
}

// ---------------------------------------------------------------- Devis

function familleDevis(ctx: Contexte, d: LigneBase): LigneBase[] {
  const famille = [d]
  for (let avant = d.corrigeId; avant !== null; avant = famille.at(-1)!.corrigeId) {
    const ancien = lireBase(ctx, avant)
    if (ancien.statut !== 'remplace') break
    famille.push(ancien)
  }
  for (const membre of famille)
    for (const suite of suites<LigneBase>(ctx, 'devis', membre.id)) if (!famille.some((x) => x.id === suite.id)) famille.push(suite)
  return famille
}

function empecheDevis(ctx: Contexte, d: LigneBase, sorte: SorteRetrait): string | null {
  const nom = nomDevis(d)
  if (d.statut === 'brouillon') return `${nom} est déjà en brouillon.`
  if (d.statut === 'remplace') return `${nom} a été remplacé. Ouvrez sa dernière version.`
  if (d.statut === 'accepte') {
    const facture = factureDuDevis(ctx, d.id)
    return facture ? `${nom} est repris sur ${nomPiece(facture)}. Remettez d'abord ${nomPiece(facture)} en brouillon, ou supprimez-la, puis annulez la réponse du client.`
      : `${nom} est accepté. Annulez d'abord la réponse du client.`
  }
  const suite = sorte === 'brouillon' ? suites<LigneBase>(ctx, 'devis', d.id)[0] : undefined
  return suite ? `${nomDevis(suite)} est déjà en préparation. Supprimez d'abord ce brouillon.` : null
}

export function prevoirRetraitDevis(ctx: Contexte, id: number, sorte: SorteRetrait): Retrait {
  const d = lireBase(ctx, id)
  const empeche = empecheDevis(ctx, d, sorte)
  if (empeche) return { empeche, consequences: [], attention: [] }
  const autres = sorte === 'suppression' ? familleDevis(ctx, d).slice(1) : []
  return {
    empeche: null,
    consequences: [
      sorte === 'brouillon' ? `${nomDevis(d)} redevient modifiable.` : `${nomDevis(d)} disparaît de la liste.`,
      ...(autres.length ? [`Sont aussi supprimés : ${autres.map(nomDevis).join(', ')}.`] : []),
      pdfDuLogiciel(d) ? "Son PDF est retiré du dossier du projet ou du client. L'original reste dans les données du logiciel." : "Son PDF d'origine reste où il est.",
    ],
    attention: [`Si le client a déjà reçu ${nomDevis(d)}, prévenez-le.`],
  }
}

function retirerPdfDevis(ctx: Contexte, d: LigneBase): void {
  noterAttente(ctx, 'devis', d.id, [])
  noterRetrait(ctx, nomDevis(d), d, dossiersDevis(ctx, d))
}

export function remettreDevisEnBrouillon(ctx: Contexte, id: number): { devis: DevisDetail; avertissements: string[] } {
  ctx.base.transaction(() => {
    const d = lireBase(ctx, id)
    refuser(empecheDevis(ctx, d, 'brouillon'))
    retirerPdfDevis(ctx, d)
    noter(ctx, 'devis', id, 'remis en brouillon', { nom: nomDevis(d), total: d.totalCents, date: d.date, pdf: d.pdfFichier, contenu: d.contenu })
    ctx.base.modifier('devis', id, { statut: 'brouillon', valableJusqu: null, emisLe: null, decideLe: null, ...RETIREE })
  })
  return { devis: lireDevisDetail(ctx, id), avertissements: retirerCopies(ctx) }
}

function effacerDevis(ctx: Contexte, famille: LigneBase[]): void {
  for (const d of famille) {
    retirerPdfDevis(ctx, d)
    ctx.base.modifier('devis', d.id, { corrigeId: null })
    ctx.base.executer("DELETE FROM lignes WHERE devis_id = ? AND piece_id IN (SELECT id FROM pieces WHERE statut = 'brouillon')", d.id)
    ctx.base.executer('UPDATE lignes SET devis_id = NULL WHERE devis_id = ?', d.id)
  }
  for (const d of famille) ctx.base.executer('DELETE FROM devis WHERE id = ?', d.id)
}

export function supprimerDevis(ctx: Contexte, id: number): string[] {
  ctx.base.transaction(() => {
    const d = lireBase(ctx, id)
    if (d.statut !== 'brouillon') throw new ErreurMetier(`${nomDevis(d)} est déjà émis.`)
    const famille = familleDevis(ctx, d)
    noter(ctx, 'devis', id, 'brouillon supprimé', { nom: nomDevis(d), avec: famille.slice(1).map(nomDevis) })
    effacerDevis(ctx, famille)
  })
  return retirerCopies(ctx)
}

export function supprimerDevisEmis(ctx: Contexte, id: number): string[] {
  refuser(empecheDevis(ctx, lireBase(ctx, id), 'suppression'))
  sauvegarderAvant(ctx)
  ctx.base.transaction(() => {
    const d = lireBase(ctx, id)
    refuser(empecheDevis(ctx, d, 'suppression'))
    const famille = familleDevis(ctx, d)
    for (const x of famille) noter(ctx, 'devis', x.id, 'supprimé', {
      nom: nomDevis(x), client: lireClient(ctx, x.clientId).nom, statut: x.statut, total: x.totalCents, date: x.date, pdf: x.pdfFichier, contenu: x.contenu,
    })
    effacerDevis(ctx, famille)
  })
  return retirerCopies(ctx)
}
