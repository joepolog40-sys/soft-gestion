import type { EtatSauvegarde, Sauvegarde } from '../commun/types'
import type { ApiNoyau } from '../noyau/api'

export interface EtatSecours {
  /** Problème à montrer, ou `null` si tout est à jour. */
  message: string | null
}

export interface EtatMiseAJour {
  /** `inactif` : logiciel lancé sans installation. `echec` : la dernière recherche n'a pas abouti. */
  phase: 'inactif' | 'ajour' | 'telechargement' | 'prete' | 'installation' | 'echec'
  /** Nouvelle version en cours de téléchargement ou prête. */
  version: string | null
}

/** Ce que seul le programme Windows peut faire. */
export interface ApiBureau {
  /** Versions du logiciel, d'Electron et de Windows, sur une ligne. */
  versions: () => string
  copierVersions: () => void
  choisirDossier: (depart: string) => Promise<string | null>
  choisirLogo: () => Promise<string | null>
  /** Contenu du fichier de données choisi, ou `null`. */
  choisirReprise: () => Promise<string | null>
  ouvrirDossier: (chemin: string) => Promise<void>
  ouvrirPdf: (id: number) => Promise<void>
  montrerPdf: (id: number) => Promise<void>
  /** Ouvre un nouveau message et montre le PDF à joindre. */
  preparerEmail: (id: number) => Promise<void>
  ouvrirDevis: (id: number) => Promise<void>
  montrerDevis: (id: number) => Promise<void>
  preparerEmailDevis: (id: number) => Promise<void>
  /** Écrit le récapitulatif en PDF et en Excel, puis le montre. Rend le dossier. */
  exporterBilan: (annee: number) => Promise<string>
  sauvegarder: () => Promise<string[]>
  etatSauvegarde: () => EtatSauvegarde
  /** Demande un dossier et y sauvegarde aussitôt. `null` si rien n'est choisi. */
  choisirDossierSauvegarde: () => Promise<EtatSauvegarde | null>
  arreterSauvegarde: () => EtatSauvegarde
  /** Demande un fichier de sauvegarde, par exemple sur un nouvel ordinateur. */
  choisirSauvegarde: () => Promise<Sauvegarde | null>
  /** Remplace les données par cette sauvegarde. Le logiciel redémarre. */
  restaurer: (chemin: string) => Promise<void>
  etatSecours: () => EtatSecours
  /** Dossier d'un essai commencé avec une ancienne version, ou `null` pour le vrai travail. */
  essai: () => string | null
  /** Passe de l'essai au vrai travail. Le logiciel redémarre. */
  terminerEssai: () => Promise<void>
  etatMiseAJour: () => EtatMiseAJour
  chercherMiseAJour: () => Promise<EtatMiseAJour>
  /** Sauvegarde, puis installe et redémarre. `false` si Windows a reçu « Non ». */
  installerMiseAJour: () => Promise<boolean>
}

export interface Api extends ApiNoyau {
  bureau: ApiBureau
}

export type Reponse = { ok: true; valeur: unknown } | { ok: false; message: string }

export interface Pont {
  appeler: (groupe: string, nom: string, args: unknown[]) => Promise<Reponse>
  surEtatSecours: (action: (etat: EtatSecours) => void) => () => void
  surEtatMiseAJour: (action: (etat: EtatMiseAJour) => void) => () => void
  /** La fenêtre va se fermer : enregistrer ce qui est en cours, puis appeler `pret`. */
  surFermeture: (action: () => Promise<void>) => () => void
}
