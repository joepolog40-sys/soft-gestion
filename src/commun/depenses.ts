/** Catégories de dépenses d’un indépendant. Le chiffre d’affaires n’en fait pas partie : il vient des factures. */
export const CATEGORIES = [
  ['immobilisations', 'Immobilisations'],
  ['marchandises', 'Marchandises'],
  ['avs', 'AVS'],
  ['assurances', 'Assurances'],
  ['formation', 'Formation'],
  ['loyers', 'Loyers'],
  ['entretien', 'Entretien'],
  ['vehicules', 'Véhicules'],
  ['carburant', 'Carburant'],
  ['leasing', 'Leasing'],
  ['bureau', 'Bureau'],
  ['telephone', 'Téléphone'],
  ['honoraires', 'Honoraires'],
  ['representation', 'Représentation'],
  ['publicite', 'Publicité'],
  ['divers', 'Divers'],
] as const

export type Categorie = (typeof CATEGORIES)[number][0]

export const NOMS_CATEGORIES = Object.fromEntries(CATEGORIES) as Record<Categorie, string>

/** À partir de ce chiffre d'affaires annuel, la TVA devient obligatoire. */
export const SEUIL_TVA = 100_000_00
