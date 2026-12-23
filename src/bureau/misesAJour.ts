import type { EventEmitter } from 'node:events'
import { rmSync } from 'node:fs'
import { ErreurMetier } from '../noyau/base'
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
  /** Vrai si le fichier a toujours l'empreinte publiée avec la version. */
  intact: (installateur: string, sha512: string) => Promise<boolean>
  /** Lance l'installateur avec les droits d'administrateur. `false` : Windows a reçu « Non ». */
  lancer: (installateur: string) => Promise<boolean>
  /** L'installateur est lancé : fermer le logiciel. */
  quitter: () => void
  signaler: (etat: EtatMiseAJour) => void
}

class InstallateurChange extends ErreurMetier {
  constructor() {
    super("Le fichier de la mise à jour a changé depuis son téléchargement. Il n'est pas installé. Cherchez à nouveau une mise à jour dans les réglages.")
  }
}

export function suivreMisesAJour({ chercheur, preparer, intact, lancer, quitter, signaler }: OptionsMisesAJour) {
  let etat: EtatMiseAJour = { phase: 'ajour', version: null }
  let installateur = ''
  let sha512 = ''
  const passer = (phase: EtatMiseAJour['phase'], version = etat.version) => {
    etat = { phase, version }
    signaler({ ...etat })
  }
  // Une version déjà prête le reste, quoi que donnent les recherches suivantes.
  const acquis = () => etat.phase === 'prete' || etat.phase === 'installation'

  chercheur.on('update-available', (info: { version: string }) => { if (!acquis()) passer('telechargement', info.version) })
  chercheur.on('update-not-available', () => { if (!acquis()) passer('ajour', null) })
  chercheur.on('update-downloaded', (info: { version: string; downloadedFile: string; files?: { url: string; sha512: string }[] }) => {
    installateur = info.downloadedFile
    sha512 = info.files?.find((f) => /\.exe$/i.test(f.url))?.sha512 ?? ''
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
        // Le fichier a pu attendre des jours sur le disque : il est contrôlé de nouveau, juste avant de recevoir les droits d'administrateur.
        if (!(await intact(installateur, sha512))) {
          // Effacé, il sera téléchargé à nouveau par la recherche suivante.
          rmSync(installateur, { force: true })
          throw new InstallateurChange()
        }
        if (!(await lancer(installateur))) {
          passer('prete')
          return false
        }
      } catch (e) {
        if (e instanceof InstallateurChange) passer('echec', null)
        else passer('prete')
        throw e
      }
      quitter()
      return true
    },
  }
}

export type SuiviMisesAJour = ReturnType<typeof suivreMisesAJour>
