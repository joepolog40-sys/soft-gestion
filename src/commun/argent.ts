// Tous les montants sont en centimes entiers, toutes les quantités en millièmes entiers.
// Aucun calcul ne se fait en nombres à virgule : pas d'erreur d'arrondi cachée.

export type ModeArrondi = 'aucun' | '5ct' | '1fr'

/** Arrondi au plus proche, symétrique pour les montants négatifs. */
function auPlusProche(valeur: number): number {
  const r = Math.sign(valeur) * Math.round(Math.abs(valeur))
  return r === 0 ? 0 : r
}

export function totalLigne(quantiteMilli: number, prixCents: number): number {
  return auPlusProche((quantiteMilli * prixCents) / 1000)
}

/** `pourcent` est en centièmes de pour cent : 5 % vaut 500. */
export function partPourcent(montantCents: number, pourcent: number): number {
  return auPlusProche((montantCents * pourcent) / 10000)
}

export function arrondir(cents: number, mode: ModeArrondi): number {
  const pas = mode === '1fr' ? 100 : mode === '5ct' ? 5 : 1
  return auPlusProche(cents / pas) * pas
}

const ESPACE = '\u00a0'

function grouper(entier: string): string {
  return entier.replace(/\B(?=(\d{3})+(?!\d))/g, ESPACE)
}

/** 141050 → « 1 410,50 », comme sur les factures actuelles. */
export function formaterMontant(cents: number): string {
  const abs = Math.abs(cents)
  const signe = cents < 0 ? '-' : ''
  return `${signe}${grouper(String(Math.floor(abs / 100)))},${String(abs % 100).padStart(2, '0')}`
}

export function formaterCHF(cents: number): string {
  return `${formaterMontant(cents)}${ESPACE}CHF`
}

/** 1500 → « 1,5 » ; 2000 → « 2 ». */
export function formaterQuantite(milli: number): string {
  const abs = Math.abs(milli)
  const decimales = String(abs % 1000).padStart(3, '0').replace(/0+$/, '')
  return `${milli < 0 ? '-' : ''}${grouper(String(Math.floor(abs / 1000)))}${decimales ? `,${decimales}` : ''}`
}

/** Lit un nombre tapé à la main et le rend en unités entières, ou `null` s'il est illisible. */
function lireNombre(texte: string, decimales: number): number | null {
  const net = texte.replace(/[\s\u00a0\u202f'’]/g, '').replace(/(chf|fr\.?|\.–|\.-)$/i, '')
  const m = /^([+-]?)(\d*)(?:[.,](\d*))?$/.exec(net)
  if (!m || (!m[2] && !m[3])) return null
  const fraction = m[3] ?? ''
  if (fraction.replace(/0+$/, '').length > decimales) return null
  const valeur = Number((m[2] || '0') + fraction.slice(0, decimales).padEnd(decimales, '0'))
  if (!Number.isSafeInteger(valeur)) return null
  return m[1] === '-' && valeur !== 0 ? -valeur : valeur
}

export const lireMontant = (texte: string): number | null => lireNombre(texte, 2)
export const lireQuantite = (texte: string): number | null => lireNombre(texte, 3)
