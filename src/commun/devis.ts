import { calculerTotaux, montantLigne, type Totaux } from './pieces'
import type { ChoixDevis, DevisDetail, LigneDevis } from './types'

/** Un titre et les lignes qui le suivent. Avant le premier titre, les lignes forment une section sans titre. */
export interface SectionDevis {
  /** Position du titre dans les lignes, ou `null` sans titre. */
  index: number | null
  nom: string
  choix: ChoixDevis
  lignes: LigneDevis[]
  montant: number
}

type AChiffrer = Pick<DevisDetail, 'lignes' | 'rabaisType' | 'rabaisValeur' | 'arrondi'>

export function sectionsDevis(lignes: LigneDevis[]): SectionDevis[] {
  const sections: SectionDevis[] = []
  const rangs = { compris: 0, option: 0, variante: 0 }
  lignes.forEach((l, index) => {
    if (l.type === 'titre') {
      const rang = ++rangs[l.choix]
      const secours = l.choix === 'variante' ? `Variante ${rang}` : l.choix === 'option' ? `Option ${rang}` : ''
      sections.push({ index, nom: l.description.trim() || secours, choix: l.choix, lignes: [], montant: 0 })
      return
    }
    if (!sections.length) sections.push({ index: null, nom: '', choix: 'compris', lignes: [], montant: 0 })
    const section = sections[sections.length - 1]!
    section.lignes.push(l)
    section.montant += montantLigne(l)
  })
  return sections
}

/** Ce qui est compris, puis la variante et les options choisies : l'ordre du devis imprimé et de la facture. */
export function sectionsRetenues(lignes: LigneDevis[], retenues: ReadonlySet<number>): SectionDevis[] {
  const sections = sectionsDevis(lignes)
  const choisies = (choix: ChoixDevis) => sections.filter((s) => s.choix === choix && retenues.has(s.index!))
  return [...sections.filter((s) => s.choix === 'compris'), ...choisies('variante'), ...choisies('option')]
}

export function totauxRetenus(d: AChiffrer, retenues: ReadonlySet<number>): Totaux {
  const lignes = sectionsRetenues(d.lignes, retenues).flatMap((s) => s.lignes)
  return calculerTotaux({ ...d, lignes: lignes.map((l) => ({ ...l, origine: 'libre' as const })) })
}

export interface ChiffresDevis {
  /** Sans options. Avec des variantes : la moins chère. */
  totaux: Totaux
  variantes: { section: SectionDevis; totaux: Totaux }[]
  options: SectionDevis[]
}

export function chiffrerDevis(d: AChiffrer): ChiffresDevis {
  const sections = sectionsDevis(d.lignes)
  const variantes = sections.filter((s) => s.choix === 'variante').map((section) => ({ section, totaux: totauxRetenus(d, new Set([section.index!])) }))
  return {
    totaux: variantes.length ? variantes.reduce((a, b) => (b.totaux.total < a.totaux.total ? b : a)).totaux : totauxRetenus(d, new Set()),
    variantes,
    options: sections.filter((s) => s.choix === 'option'),
  }
}

/** Positions des titres d'options et de variante que le client a choisis. */
export const choixRetenus = (lignes: LigneDevis[]): Set<number> => new Set(lignes.flatMap((l, i) => (l.retenu ? [i] : [])))

export function nomDevis(d: { numero: string; version: number }): string {
  return `Devis ${d.numero}${d.version > 1 ? ` (version ${d.version})` : ''}`
}
