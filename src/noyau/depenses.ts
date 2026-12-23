import { CATEGORIES } from '../commun/depenses'
import { estDate } from '../commun/dates'
import type { Depense, DepenseSaisie } from '../commun/types'
import { ErreurMetier, noter, type Contexte } from './base'

const COLONNES = 'id, date, numero, montant, categorie, fournisseur, description, justificatif, paye_le'

export const listerDepenses = (ctx: Contexte): Depense[] =>
  ctx.base.toutes<Depense>(`SELECT ${COLONNES} FROM depenses ORDER BY date DESC, id DESC`)

function lireDepense(ctx: Contexte, id: number): Depense {
  const d = ctx.base.une<Depense>(`SELECT ${COLONNES} FROM depenses WHERE id = ?`, id)
  if (!d) throw new ErreurMetier("Cette dépense n'existe plus.")
  return d
}

/** Les dépenses d'une année se numérotent à la suite, comme des tickets classés. */
function numeroSuivant(ctx: Contexte, annee: string): string {
  const numeros = ctx.base.toutes<{ numero: string }>('SELECT numero FROM depenses WHERE date LIKE ?', `${annee}-%`)
    .map((d) => (/^\d+$/.test(d.numero) ? Number(d.numero) : 0))
  return String(Math.max(0, ...numeros) + 1)
}

export function enregistrerDepense(ctx: Contexte, saisie: DepenseSaisie): Depense {
  if (!estDate(saisie.date)) throw new ErreurMetier("La date n'est pas valable.")
  if (saisie.payeLe !== null && !estDate(saisie.payeLe)) throw new ErreurMetier("La date du paiement n'est pas valable.")
  if (!Number.isSafeInteger(saisie.montant) || saisie.montant === 0) throw new ErreurMetier('Indiquez le montant.')
  if (!CATEGORIES.some(([c]) => c === saisie.categorie)) throw new ErreurMetier('Choisissez une catégorie.')
  return ctx.base.transaction(() => {
    const avant = saisie.id ? lireDepense(ctx, saisie.id) : null
    const valeurs = {
      date: saisie.date,
      numero: saisie.numero.trim() || numeroSuivant(ctx, saisie.date.slice(0, 4)),
      montant: saisie.montant,
      categorie: saisie.categorie,
      fournisseur: saisie.fournisseur.trim(),
      description: saisie.description.trim(),
      justificatif: saisie.justificatif,
      payeLe: saisie.payeLe,
    }
    if (!avant) return lireDepense(ctx, ctx.base.inserer('depenses', valeurs))
    ctx.base.modifier('depenses', avant.id, valeurs)
    noter(ctx, 'depense', avant.id, 'modifiée', avant)
    return lireDepense(ctx, avant.id)
  })
}

export function supprimerDepense(ctx: Contexte, id: number): void {
  const d = lireDepense(ctx, id)
  ctx.base.transaction(() => {
    ctx.base.executer('DELETE FROM depenses WHERE id = ?', id)
    noter(ctx, 'depense', id, 'supprimée', d)
  })
}
