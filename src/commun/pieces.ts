import { arrondir, formaterQuantite, partPourcent, totalLigne, type ModeArrondi } from './argent'
import type { Ligne, Projet, TypePiece, TypeRabais } from './types'

export interface Totaux {
  /** Travaux avant rabais. */
  sousTotal: number
  rabais: number
  travaux: number
  /** Négatif : somme des acomptes déduits. */
  acomptes: number
  arrondi: number
  total: number
}

interface APayer {
  lignes: Pick<Ligne, 'type' | 'origine' | 'quantite' | 'prix'>[]
  rabaisType: TypeRabais
  rabaisValeur: number
  arrondi: ModeArrondi
}

/** Le plus grand montant admis par un bulletin QR : 999 999 999,99. */
export const MONTANT_MAX = 99_999_999_999

/** Vrai si la quantité, le prix et leur produit se calculent sans perte. */
export const ligneLisible = (l: { quantite: number; prix: number }): boolean =>
  Number.isSafeInteger(l.quantite) && Number.isSafeInteger(l.prix) && Number.isSafeInteger(l.quantite * l.prix)

export const montantLigne = (l: Pick<Ligne, 'type' | 'quantite' | 'prix'>): number =>
  l.type === 'titre' ? 0 : totalLigne(l.quantite, l.prix)

/**
 * Le total est toujours la somme de ce qui est affiché :
 * travaux, puis rabais, puis acomptes déduits, puis arrondi.
 */
export function calculerTotaux(piece: APayer): Totaux {
  let sousTotal = 0
  let acomptes = 0
  for (const l of piece.lignes) {
    if (l.origine === 'acompte') acomptes += montantLigne(l)
    else sousTotal += montantLigne(l)
  }
  const rabais =
    piece.rabaisType === 'pourcent'
      ? -partPourcent(sousTotal, piece.rabaisValeur)
      : piece.rabaisType === 'montant'
        ? -piece.rabaisValeur
        : 0
  const travaux = sousTotal + rabais
  const avant = travaux + acomptes
  const total = arrondir(avant, piece.arrondi)
  return { sousTotal, rabais: rabais || 0, travaux, acomptes, arrondi: total - avant || 0, total }
}

export function libelleRabais(r: { rabaisType: TypeRabais; rabaisValeur: number; rabaisLibelle: string }): string {
  return r.rabaisType === 'pourcent' ? `${r.rabaisLibelle} ${formaterQuantite(r.rabaisValeur * 10)} %` : r.rabaisLibelle
}

export function typeCourt(p: { type: TypePiece; rang: number }): string {
  return p.type === 'FF' ? 'FF' : `${p.type}${p.rang}`
}

/** « F65 DA1 », « F65 FF ». Hors projet, une facture s'appelle simplement « F68 ». */
export function nomPiece(p: { numero: string; type: TypePiece; rang: number; version: number; projetId: number | null }): string {
  const base = p.type === 'FF' && p.projetId === null ? `F${p.numero}` : `F${p.numero} ${typeCourt(p)}`
  return p.version > 1 ? `${base} (version ${p.version})` : base
}

export function nomProjet(p: Pick<Projet, 'numero' | 'clientFinal' | 'lieu' | 'objet'>): string {
  return [p.numero, descriptifProjet(p)].filter(Boolean).join(' ')
}

export function descriptifProjet(p: Pick<Projet, 'clientFinal' | 'lieu' | 'objet'>): string {
  return [p.clientFinal, p.lieu, p.objet].filter(Boolean).join(' - ')
}

export function titreEtape(index: number, nom: string): string {
  return `Etape ${index + 1}  ...> ${nom}`
}
