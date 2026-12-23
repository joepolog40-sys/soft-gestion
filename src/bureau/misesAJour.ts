import type { EventEmitter } from 'node:events'
import type { EtatMiseAJour } from './pont'

/** Ce qui est utilisé de `autoUpdater`, pour pouvoir le remplacer dans les tests. */
export interface Chercheur extends Pick<EventEmitter, 'on'> {
  checkForUpdates: () => Promise<unknown>
  quitAndInstall: (silencieux: boolean, relancer: boolean) => void
}

export interface OptionsMisesAJour {
  chercheur: Chercheur
  /** Enregistre et sauvegarde tout avant l'installation. Une erreur l'annule. */
  preparer: () => Promise<void>
  /** Lance l'installateur avec les droits d'administrateur. `false` : Windows a reçu « Non ». */
  lancer: (installateur: string) => Promise<boolean>
  /** L'installateur est lancé : fermer le logiciel. */
  quitter: () => void
  signaler: (etat: EtatMiseAJour) => void
}

export function suivreMisesAJour({ chercheur, preparer, lancer, quitter, signaler }: OptionsMisesAJour) {
  let etat: EtatMiseAJour = { phase: 'ajour', version: null }
  let installateur = ''
  const passer = (phase: EtatMiseAJour['phase'], version = etat.version) => {
    etat = { phase, version }
    signaler({ ...etat })
  }
  // Une version déjà prête le reste, quoi que donnent les recherches suivantes.
  const acquis = () => etat.phase === 'prete' || etat.phase === 'installation'

  chercheur.on('update-available', (info: { version: string }) => { if (!acquis()) passer('telechargement', info.version) })
  chercheur.on('update-not-available', () => { if (!acquis()) passer('ajour', null) })
  chercheur.on('update-downloaded', (info: { version: string; downloadedFile: string }) => {
    installateur = info.downloadedFile
    if (etat.phase !== 'installation') passer('prete', info.version)
  })
  // Sans Internet, rien à montrer : la recherche suivante réessaiera.
  chercheur.on('error', (e: Error) => {
    console.warn(`Mise à jour : ${e.message}`)
    if (!acquis()) passer('echec', null)
  })

  return {
    etat: (): EtatMiseAJour => ({ ...etat }),
    async chercher(): Promise<EtatMiseAJour> {
      if (!acquis()) {
        // L'échec arrive aussi par l'événement `error`.
        await chercheur.checkForUpdates().catch(() => passer('echec', null))
      }
      return { ...etat }
    },
    /** Rend `false` si Windows a reçu « Non » : la version actuelle continue. */
    async installer(): Promise<boolean> {
      if (etat.phase !== 'prete') return false
      passer('installation')
      try {
        await preparer()
        if (!(await lancer(installateur))) {
          passer('prete')
          return false
        }
      } catch (e) {
        passer('prete')
        throw e
      }
      quitter()
      return true
    },
  }
}

export type SuiviMisesAJour = ReturnType<typeof suivreMisesAJour>
