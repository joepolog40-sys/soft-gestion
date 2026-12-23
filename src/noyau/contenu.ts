import type { Totaux } from '../commun/pieces'
import type { Adresse, Reglages, TypePiece } from '../commun/types'

/** Tout ce qui est imprimé sur une pièce. Figé tel quel dans la base à l'émission. */
export interface ContenuPiece {
  brouillon: boolean
  nom: string
  numero: string
  type: TypePiece
  rang: number
  version: number
  horsProjet: boolean
  emetteur: Reglages['entreprise']
  banque: Reglages['banque']
  destinataire: Adresse
  date: string
  delaiJours: number
  echeance: string
  reference: string
  objet: string
  texte: string
  phraseFin: string
  mentionTva: string
  lignes: {
    type: 'titre' | 'ligne'
    acompte: boolean
    description: string
    unite: string
    quantite: number
    prix: number
    total: number
  }[]
  rabaisLibelle: string
  totaux: Totaux
  /** Acomptes déjà émis, rappelés sur la demande suivante. */
  acomptesPrecedents: { type: string; rang: number; total: number }[]
  /** Pièce créditée par un avoir. */
  avoirSur: string | null
  messageQr: string
  decompte: Decompte | null
}

export interface Decompte {
  chantier: string
  reference: string
  tarifHoraire: number
  tarifDeplacement: number
  montrerNc: boolean
  etapes: {
    titre: string
    lignes: {
      date: string
      description: string
      heuresC: number
      heuresNc: number
      trajet: string
      deplacement: number
      tarifHoraire: number
      tarifDeplacement: number
    }[]
  }[]
}

export interface SectionImprimee {
  titre: string
  lignes: Omit<ContenuPiece['lignes'][number], 'type' | 'acompte'>[]
  montant: number
}

/** Tout ce qui est imprimé sur un devis. Figé tel quel dans la base à l'émission. */
export interface ContenuDevis {
  brouillon: boolean
  nom: string
  numero: string
  version: number
  emetteur: Reglages['entreprise']
  destinataire: Adresse
  date: string
  validiteJours: number | null
  valableJusqu: string | null
  concerne: string
  reference: string
  texte: string
  compris: SectionImprimee[]
  variantes: (SectionImprimee & { totaux: Totaux })[]
  options: SectionImprimee[]
  rabaisLibelle: string
  /** Sans options. Avec des variantes, chacune a ses propres totaux. */
  totaux: Totaux
  mentionTva: string
  acomptePourcent: number
  /** Montant de l'acompte, ou `null` quand il dépend de la variante choisie. */
  acompteCents: number | null
  delaiJours: number
  conditions: string
  phraseFin: string
  signature: boolean
}
