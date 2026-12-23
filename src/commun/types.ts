import type { ModeArrondi } from './argent'
import type { Categorie } from './depenses'

export interface Adresse {
  nom: string
  rue: string
  numeroRue: string
  npa: string
  localite: string
  pays: string
}

export interface Reglages {
  entreprise: Adresse & { telephone: string; email: string; ide: string }
  /** Titulaire du compte, exactement comme à la banque. */
  banque: Adresse & { iban: string }
  /** Image PNG ou JPEG en base64 (« data:image/png;base64,… »). */
  logo: string
  facturation: {
    premierNumero: number
    delaiJours: number
    tarifHoraire: number
    tarifDeplacement: number
    uniteHeures: string
    uniteDeplacement: string
    libelleHeures: string
    libelleDeplacement: string
    arrondi: ModeArrondi
    mentionTva: string
    phraseFin: string
    joindreHeures: boolean
    montrerNc: boolean
  }
  devis: {
    /** `null` : pas de durée de validité. */
    validiteJours: number | null
    /** Centièmes de pour cent : 30 % vaut 3000. 0 : aucun acompte annoncé. */
    acomptePourcent: number
    texte: string
    conditions: string
    phraseFin: string
    /** Place pour « Bon pour accord », date et signature. */
    signature: boolean
  }
  etapes: string[]
  /** Sous-dossiers créés dans le dossier d'un nouveau projet. */
  sousDossiers: string[]
  dossiers: {
    /** Dossier qui contient ceux des clients et des projets. Vide : aucun dossier n'est créé. */
    racine: string
    /** Dossier de comptabilité : une copie de chaque facture y va, par année. */
    comptabilite: string
    /** Emplacement de l'Excel de secours. */
    excel: string
    /** Second emplacement de sauvegarde, par exemple un disque externe. */
    sauvegarde: string
  }
}

export interface Client extends Adresse {
  id: number
  code: string
  email: string
  telephone: string
  notes: string
  delaiJours: number | null
  archive: boolean
}
export type SorteDossier = 'entreprise' | 'particulier'
export type ClientSaisi = Omit<Client, 'id'> & { id?: number; creerDossier?: SorteDossier | null }
export interface DossierPropose {
  chemin: string
  /** Le dossier est déjà là : il est repris tel quel. */
  existe: boolean
}
/** Fiche enregistrée. `avertissement` : le dossier demandé n'a pas pu être créé. */
export type Enregistre<T> = T & { avertissement?: string }
export interface ClientResume extends Client {
  nbProjets: number
  ouvertCents: number
}

export type TypeProjet = 'technique' | 'menuiserie' | 'cecb' | 'autre'
export type ModeFacturation = 'heures' | 'forfait'

export interface Etape {
  id: number
  nom: string
}

export interface Projet {
  id: number
  clientId: number
  numero: string
  clientFinal: string
  lieu: string
  objet: string
  reference: string
  type: TypeProjet
  mode: ModeFacturation
  tarifHoraire: number
  tarifDeplacement: number
  /** Montant convenu saisi à la main, en plus des devis acceptés dans le logiciel. */
  montantPrevu: number | null
  dossier: string
  notes: string
  archive: boolean
}
export type ProjetSaisi = Omit<Projet, 'id'> & { id?: number; etapes: { id?: number; nom: string }[]; creerDossier?: boolean }
export interface ProjetResume extends Projet {
  clientNom: string
  heuresC: number
  heuresNc: number
  /** Prix convenu : devis acceptés au forfait et montant saisi à la main. `null` : aucun. */
  convenuCents: number | null
  /** Ce que donnerait une facture finale aujourd'hui : travail pas encore facturé, moins les acomptes émis. */
  aFacturerCents: number
  derniereHeure: string | null
}
export interface ProjetDetail extends ProjetResume {
  etapes: (Etape & { heuresC: number; heuresNc: number; deplacement: number; valeurCents: number })[]
  pieces: PieceResume[]
  devis: DevisResume[]
}

export interface Heure {
  id: number
  date: string
  /** `null` : temps interne, sans client. */
  projetId: number | null
  etapeId: number | null
  description: string
  /** Plages tapées à la saisie (« 6-7/930-12 »), gardées pour mémoire. */
  plages: string
  heuresC: number
  heuresNc: number
  trajet: string
  deplacement: number
}
export type HeureSaisie = Omit<Heure, 'id'> & { id?: number }
export interface HeureDetail extends Heure {
  projetNom: string | null
  clientId: number | null
  clientNom: string | null
  etapeNom: string | null
  /** Pièces émises qui comptent ces heures, par exemple « F65 DA1 ». */
  surPieces: string | null
  /** Vrai dès que les heures sont sur une facture finale émise. */
  verrouillee: boolean
}
export interface FiltreHeures {
  du?: string
  au?: string
  projetId?: number
  clientId?: number
  internes?: boolean
}

export type TypePiece = 'DA' | 'FF' | 'AV'
export type StatutPiece = 'brouillon' | 'emise' | 'remplacee'
export type TypeRabais = 'aucun' | 'pourcent' | 'montant'

export type OrigineLigne = 'libre' | 'heures' | 'deplacement' | 'etape' | 'acompte'

export interface Ligne {
  /** `titre` : ligne de texte en gras, sans montant. */
  type: 'titre' | 'ligne'
  description: string
  unite: string
  quantite: number
  prix: number
  origine: OrigineLigne
  etapeId: number | null
  /** Demande d'acompte déduite par cette ligne. */
  acompteId: number | null
  /** Changée à la main : « Reprendre les heures » n'y touche plus. */
  modifiee: boolean
  /** Quantité notée dans les heures, pour montrer l'écart. */
  quantiteNotee: number | null
  /** Devis accepté dont la ligne est reprise. */
  devisId: number | null
}

export interface PieceBase {
  id: number
  numero: string
  type: TypePiece
  rang: number
  version: number
  clientId: number
  projetId: number | null
  statut: StatutPiece
  date: string | null
  delaiJours: number
  reference: string
  objet: string
  corrigeId: number | null
}

export interface PieceResume extends PieceBase {
  nom: string
  clientNom: string
  projetNom: string | null
  echeance: string | null
  totalCents: number
  payeCents: number
  avoirCents: number
  soldeCents: number
  dernierPaiement: string | null
}

export interface Paiement {
  id: number
  pieceId: number
  date: string | null
  montant: number
  note: string
}

/** Retour d'un document émis en brouillon, ou sa suppression. */
export type SorteRetrait = 'brouillon' | 'suppression'

export interface Retrait {
  /** Pourquoi ce n'est pas possible, et quoi faire. */
  empeche: string | null
  consequences: string[]
  attention: string[]
}

export interface PieceDetail extends PieceResume {
  texte: string
  phraseFin: string
  rabaisType: TypeRabais
  /** Centièmes de pour cent, ou centimes, selon `rabaisType`. */
  rabaisValeur: number
  rabaisLibelle: string
  arrondi: ModeArrondi
  joindreHeures: boolean
  montrerNc: boolean
  baseHeures: boolean
  lignes: Ligne[]
  paiements: Paiement[]
  avoirs: { id: number; nom: string; totalCents: number; statut: StatutPiece }[]
  remplaceePar: { id: number; nom: string } | null
  corrige: { id: number; nom: string; statut: StatutPiece } | null
  /** Le brouillon ne correspond plus aux heures ou aux acomptes actuels. */
  aActualiser: string[]
  pdfPresent: boolean
}

export type BrouillonSaisi = Pick<
  PieceDetail,
  | 'numero' | 'date' | 'delaiJours' | 'reference' | 'objet' | 'texte' | 'phraseFin'
  | 'rabaisType' | 'rabaisValeur' | 'rabaisLibelle' | 'arrondi' | 'joindreHeures' | 'montrerNc' | 'lignes'
>

export type NouvellePiece =
  | {
      type: 'DA'
      projetId: number
      base: { sorte: 'heures'; etapes: (number | null)[] } | { sorte: 'montant'; montant: number; description: string }
    }
  | { type: 'FF'; projetId: number; inclureHeures: boolean }
  | { type: 'FF'; projetId: null; clientId: number }

export type StatutDevis = 'brouillon' | 'emis' | 'accepte' | 'refuse' | 'remplace'
export type ChoixDevis = 'compris' | 'option' | 'variante'

export interface LigneDevis {
  type: 'titre' | 'ligne'
  description: string
  unite: string
  quantite: number
  prix: number
  /** Sur un titre : vaut pour les lignes qui le suivent, jusqu'au titre suivant. */
  choix: ChoixDevis
  /** Option ou variante choisie par le client. */
  retenu: boolean
}

export interface DevisResume {
  id: number
  numero: string
  version: number
  /** « Devis 26-03 » */
  nom: string
  clientId: number
  clientNom: string
  projetId: number | null
  statut: StatutDevis
  date: string | null
  valableJusqu: string | null
  /** Client final, lieu et objet. */
  descriptif: string
  /** Montant accepté, sinon celui du devis. */
  totalCents: number
  /** Le total est celui de la variante la moins chère. */
  aPartirDe: boolean
  decideLe: string | null
  facturation: ModeFacturation | null
  acomptePourcent: number
}

export interface DevisDetail extends DevisResume {
  validiteJours: number | null
  clientFinal: string
  lieu: string
  objet: string
  reference: string
  type: TypeProjet
  texte: string
  conditions: string
  phraseFin: string
  signature: boolean
  rabaisType: TypeRabais
  rabaisValeur: number
  rabaisLibelle: string
  arrondi: ModeArrondi
  corrigeId: number | null
  lignes: LigneDevis[]
  projetNom: string | null
  corrige: { id: number; nom: string; statut: StatutDevis } | null
  remplacePar: { id: number; nom: string; statut: StatutDevis } | null
  /** Facture émise qui reprend ce devis. */
  factureSur: { id: number; nom: string } | null
}

export type DevisSaisi = Pick<
  DevisDetail,
  | 'numero' | 'date' | 'validiteJours' | 'clientFinal' | 'lieu' | 'objet' | 'reference' | 'type' | 'texte' | 'conditions' | 'phraseFin'
  | 'acomptePourcent' | 'signature' | 'rabaisType' | 'rabaisValeur' | 'rabaisLibelle' | 'arrondi' | 'lignes'
>

export type NouveauDevis = { projetId: number } | { projetId: null; clientId: number }

export interface AcceptationDevis {
  date: string
  /** Position, dans les lignes, des titres d'options et de variante choisis. */
  retenues: number[]
  facturation: ModeFacturation
  /** Projet existant à compléter, ou `null` pour en créer un. */
  projetId: number | null
  preparerAcompte: boolean
}

export interface DevisAccepte {
  devis: DevisDetail
  projetId: number
  /** Demande d'acompte préparée, s'il y en a une. */
  acompteId: number | null
  avertissements: string[]
}

export interface Controle {
  bloquants: string[]
  avertissements: string[]
}

export interface Emission {
  piece: PieceDetail
  avertissements: string[]
}

export interface Accueil {
  brouillons: PieceResume[]
  ouvertes: PieceResume[]
  aFacturer: ProjetResume[]
  /** Brouillons et devis sans réponse. */
  devis: DevisResume[]
  factureAnnee: number
  encaisseAnnee: number
  heuresSemaine: { heuresC: number; heuresNc: number }
}

export interface Sauvegarde {
  chemin: string
  /** Jour des données, et heure si elle est connue. */
  date: string
  /** Sur cet ordinateur, ou dans le dossier de sauvegarde choisi. */
  lieu: 'ordinateur' | 'dossier'
  /** Faite pendant un essai. */
  essai: boolean
}

/** Réglage sensible d'une sauvegarde, à côté de celui d'aujourd'hui. Vide : aucun. */
export interface ReglageRepris {
  nom: string
  valeur: string
  actuel: string
}

/** Où en est la sauvegarde dans le dossier choisi. */
export interface EtatSauvegarde {
  /** Vide : aucun dossier choisi. */
  dossier: string
  reussie: string | null
  /** Dernier essai manqué, effacé à la réussite suivante. */
  echec: { quand: string; message: string } | null
}

export type Justificatif = '' | 'ticket' | 'facture'

export interface Depense {
  id: number
  date: string
  numero: string
  montant: number
  categorie: Categorie
  fournisseur: string
  description: string
  justificatif: Justificatif
  /** `null` : pas encore payée. */
  payeLe: string | null
}
export type DepenseSaisie = Omit<Depense, 'id'> & { id?: number }

/** Ce qui se saisit à la main pour une année. */
export interface BilanSaisi {
  /** `null` : pas saisi. */
  stockCents: number | null
  /** `null` : la proposition du logiciel est reprise. */
  travauxCents: number | null
  /** Part privée du véhicule, en centièmes de pour cent. */
  partPrivee: number | null
  remarques: string
}

export interface FactureOuverte {
  id: number
  nom: string
  date: string
  clientNom: string
  resteCents: number
}
export interface TravauxProjet {
  id: number
  nom: string
  clientNom: string
  montantCents: number
}

export interface Bilan {
  annee: number
  /** Vrai tant que l'année n'est pas finie. */
  provisoire: boolean
  /** Factures et acomptes émis dans l'année, avoirs déduits. */
  factureCents: number
  encaisseCents: number
  /** Toutes les dépenses, immobilisations comprises. */
  depensesCents: number
  immobilisationsCents: number
  /** Facturé moins les dépenses sans les immobilisations, avant inventaires. */
  resultatCents: number
  categories: { categorie: Categorie; montantCents: number; nombre: number }[]
  /** Demandes d'acompte émises dans l'année, et celles pas encore déduites au 31 décembre. */
  acomptesCents: number
  acomptesOuvertsCents: number
  ouvertes: FactureOuverte[]
  travaux: TravauxProjet[]
  dettes: Depense[]
  saisi: BilanSaisi
  /** Montant retenu : saisi à la main, sinon la proposition. */
  travauxCents: number
  alertes: string[]
}
