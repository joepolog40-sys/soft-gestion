import { readFileSync, statSync } from 'node:fs'
import { release, version as nomSysteme } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { autoUpdater } from 'electron-updater'
import { formaterMontant } from '../commun/argent'
import { formaterDate } from '../commun/dates'
import { creerApi } from '../noyau/api'
import { ErreurMetier, type Contexte } from '../noyau/base'
import { cheminPdfDevis, lireDevisDetail } from '../noyau/devis'
import { ecrireExcelSecours } from '../noyau/excel'
import { refaireCopies } from '../noyau/copies'
import { relierDossiers } from '../noyau/dossiers'
import { essaiEnCours, ouvrirEssai, quitterEssai } from '../noyau/essai'
import { exporterBilan } from '../noyau/exportBilan'
import { ouvrir } from '../noyau/index'
import { cheminPdf, lirePieceDetail } from '../noyau/pieces'
import { lireClient } from '../noyau/clients'
import { lireReglages } from '../noyau/reglages'
import {
  choisirDossierSauvegarde, decrireSauvegarde, etatSauvegarde, restaurer, sauvegarderAvant, sauvegarderJour,
} from '../noyau/sauvegarde'
import { installateurIntact, lancerInstallateur } from './elevation'
import { suivreMisesAJour, type SuiviMisesAJour } from './misesAJour'
import type { Api, EtatSecours, Reponse } from './pont'

// Les tests utilisent un dossier à part, jamais les vraies données.
const dossierTest = process.env.SOFT_GESTION_DONNEES
if (dossierTest) app.setPath('userData', dossierTest)
app.commandLine.appendSwitch('lang', 'fr-CH')

let ctx: Contexte
let api: Api
let fenetre: BrowserWindow | null = null

// ---------------------------------------------------------------- Excel de secours

const secours: EtatSecours = { message: null }
let minuterie: NodeJS.Timeout | undefined
let aEcrire = false
let ecriture: Promise<void> = Promise.resolve()

const problemes: { excel: string | null; sauvegarde: string | null; copies: string | null } = { excel: null, sauvegarde: null, copies: null }

function signaler(quoi: keyof typeof problemes, texte: string | null): void {
  problemes[quoi] = texte
  const message = [problemes.sauvegarde, problemes.copies, problemes.excel].filter(Boolean).join(' ') || null
  if (secours.message === message) return
  secours.message = message
  fenetre?.webContents.send('etat-secours', { ...secours })
}

const dossierBureau = () => (dossierTest ? join(dossierTest, 'Bureau') : app.getPath('desktop'))
const dossierExcel = () => join(dossierTest ?? app.getPath('documents'), 'Soft Gestion')

/** Écrit l'Excel après un changement. S'il est ouvert dans Excel, réessaie jusqu'à sa fermeture. */
function programmerExcel(delai = 3000): void {
  aEcrire = true
  clearTimeout(minuterie)
  minuterie = setTimeout(() => void ecrireExcel(), delai)
}

function ecrireExcel(): Promise<void> {
  ecriture = ecriture.then(async () => {
    if (!aEcrire) return
    aEcrire = false
    try {
      await ecrireExcelSecours(ctx, dossierExcel())
      signaler('excel', null)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      signaler('excel', code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
        ? "L'Excel de secours est ouvert. Il sera mis à jour dès sa fermeture."
        : e instanceof ErreurMetier ? e.message : `L'Excel de secours n'a pas pu être mis à jour : ${(e as Error).message}`)
      programmerExcel(20_000)
    }
  })
  return ecriture
}

// ---------------------------------------------------------------- Sauvegardes

function sauvegarder(): string[] {
  const echecs = sauvegarderJour(ctx)
  signaler('sauvegarde', echecs.join(' ') || null)
  return echecs
}

/** Refait les copies de PDF qui n'avaient pas pu être rangées. */
function rangerEnAttente(): void {
  try {
    signaler('copies', refaireCopies(ctx).join(' ') || null)
  } catch (e) {
    console.warn(`Copies en attente : ${(e as Error).message}`)
  }
}

/** Les sauvegardes se font à l'ouverture et à la fermeture. Entre les deux, seul ce qui a échoué est réessayé. */
function reessayerRegulierement(): void {
  setInterval(() => {
    rangerEnAttente()
    if (problemes.sauvegarde) sauvegarder()
  }, 10 * 60 * 1000)
}

// ---------------------------------------------------------------- Mises à jour

let misesAJour: SuiviMisesAJour | null = null
/** L'installateur est lancé : tout est déjà enregistré, la fermeture doit être immédiate. */
let installationLancee = false

function demarrerMisesAJour(): void {
  // Seul le logiciel installé se met à jour.
  if (!app.isPackaged) return
  autoUpdater.autoDownload = true
  // Jamais d'installation sans un clic : Windows poserait sa question au moment de partir.
  autoUpdater.autoInstallOnAppQuit = false
  misesAJour = suivreMisesAJour({
    chercheur: autoUpdater,
    preparer: async () => {
      clearTimeout(minuterie)
      aEcrire = true
      await Promise.race([ecrireExcel(), new Promise<void>((fin) => setTimeout(fin, 10_000))])
      // Sans copie de sécurité, pas de mise à jour.
      try {
        sauvegarderAvant(ctx)
      } catch (e) {
        throw new ErreurMetier(`La mise à jour est annulée : la sauvegarde a échoué (${(e as Error).message}).`)
      }
      sauvegarderJour(ctx)
    },
    intact: installateurIntact,
    lancer: (installateur) => lancerInstallateur(installateur).catch((e: Error) => {
      console.warn(`PowerShell indisponible : ${e.message}`)
      autoUpdater.quitAndInstall(true, true)
      return true
    }),
    quitter: () => {
      installationLancee = true
      // La réponse part d'abord vers l'écran.
      setImmediate(() => app.quit())
    },
    signaler: (etat) => fenetre?.webContents.send('etat-mise-a-jour', etat),
  })
  void misesAJour.chercher()
  setInterval(() => void misesAJour?.chercher(), 4 * 60 * 60 * 1000)
}

// ---------------------------------------------------------------- Fonctions de Windows

async function ouvrirFichier(chemin: string): Promise<void> {
  const erreur = await shell.openPath(chemin)
  if (erreur) throw new ErreurMetier(`Le PDF ne s'ouvre pas : ${erreur}`)
}

/** Ouvre un nouveau message dans le programme de courrier et montre le PDF à y glisser. */
async function preparerMessage(clientId: number, sujet: string, pdf: string, texte: string[]): Promise<void> {
  const corps = ['Bonjour,', '', ...texte, '', 'Meilleures salutations', lireReglages(ctx).entreprise.nom].join('\r\n')
  shell.showItemInFolder(pdf)
  await shell.openExternal(
    `mailto:${encodeURIComponent(lireClient(ctx, clientId).email).replace(/%40/g, '@')}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(corps)}`)
}

const versions = () => [
  `Soft Gestion ${app.getVersion()}`, `Electron ${process.versions.electron}`, `SQLite ${process.versions.sqlite}`, `${nomSysteme()} (${release()})`,
].join(' · ')

function creerApiBureau(): Api['bureau'] {
  return {
    versions,
    copierVersions: () => clipboard.writeText(versions()),
    choisirDossier: async (depart) => {
      const r = await dialog.showOpenDialog(fenetre!, { properties: ['openDirectory', 'createDirectory'], ...(depart ? { defaultPath: depart } : {}) })
      return r.filePaths[0] ?? null
    },
    choisirLogo: async () => {
      const r = await dialog.showOpenDialog(fenetre!, { properties: ['openFile'], filters: [{ name: 'Image', extensions: ['png', 'jpg', 'jpeg'] }] })
      const chemin = r.filePaths[0]
      if (!chemin) return null
      const image = readFileSync(chemin)
      if (image.length > 3_000_000) throw new ErreurMetier('Cette image est trop lourde. Choisissez un fichier de moins de 3 Mo.')
      const png = image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      const jpeg = image[0] === 0xff && image[1] === 0xd8
      if (!png && !jpeg) throw new ErreurMetier('Le logo doit être une image PNG ou JPEG.')
      return `data:image/${png ? 'png' : 'jpeg'};base64,${image.toString('base64')}`
    },
    choisirReprise: async () => {
      const r = await dialog.showOpenDialog(fenetre!, {
        properties: ['openFile'], defaultPath: app.getPath('downloads'), filters: [{ name: 'Données Soft Gestion', extensions: ['json'] }],
      })
      return r.filePaths[0] ? readFileSync(r.filePaths[0], 'utf8') : null
    },
    ouvrirDossier: async (chemin) => {
      // Windows lancerait un programme : seul un dossier s'ouvre. Le séparateur final écarte un programme du même nom.
      const dossier = statSync(chemin, { throwIfNoEntry: false })?.isDirectory()
      if (!dossier || await shell.openPath(chemin.endsWith(sep) ? chemin : chemin + sep)) throw new ErreurMetier(`Le dossier ${chemin} est introuvable.`)
    },
    ouvrirPdf: (id) => ouvrirFichier(cheminPdf(ctx, id)),
    montrerPdf: async (id) => shell.showItemInFolder(cheminPdf(ctx, id)),
    preparerEmail: async (id) => {
      const p = lirePieceDetail(ctx, id)
      const quoi = p.type === 'DA' ? "la demande d'acompte" : p.type === 'AV' ? "l'avoir" : 'la facture'
      await preparerMessage(p.clientId, [p.nom, p.objet].filter(Boolean).join(' - '), cheminPdf(ctx, id), [
        `Vous trouverez en pièce jointe ${quoi} ${p.nom}${p.objet ? ` (${p.objet})` : ''}, d'un montant de ${formaterMontant(p.totalCents)} CHF.`,
        ...(p.type === 'AV' || p.totalCents <= 0 ? [] : [`Échéance : ${formaterDate(p.echeance)}.`]),
      ])
    },
    ouvrirDevis: (id) => ouvrirFichier(cheminPdfDevis(ctx, id)),
    montrerDevis: async (id) => shell.showItemInFolder(cheminPdfDevis(ctx, id)),
    preparerEmailDevis: async (id) => {
      const d = lireDevisDetail(ctx, id)
      const montant = d.lignes.some((l) => l.choix === 'variante') ? '' : `, d'un montant de ${formaterMontant(d.totalCents)} CHF`
      await preparerMessage(d.clientId, [`Devis n° ${d.numero}`, d.objet].filter(Boolean).join(' - '), cheminPdfDevis(ctx, id), [
        `Vous trouverez en pièce jointe le devis n° ${d.numero}${d.descriptif ? ` (${d.descriptif})` : ''}${montant}.`,
        ...(d.valableJusqu ? [`Il est valable jusqu'au ${formaterDate(d.valableJusqu)}.`] : []),
        'Je reste à votre disposition pour toute question.',
      ])
    },
    exporterBilan: async (annee) => {
      const { pdf } = await exporterBilan(ctx, annee, dossierExcel())
      // Pendant les tests, rien n'est ouvert : sous Linux, le gestionnaire de fichiers lancé retient la fermeture.
      if (!dossierTest) shell.showItemInFolder(pdf)
      return dirname(pdf)
    },
    sauvegarder: async () => {
      aEcrire = true
      await ecrireExcel()
      return sauvegarder()
    },
    etatSauvegarde: () => etatSauvegarde(ctx),
    choisirDossierSauvegarde: async () => {
      const actuel = etatSauvegarde(ctx).dossier
      const r = await dialog.showOpenDialog(fenetre!, { title: 'Dossier de sauvegarde', properties: ['openDirectory', 'createDirectory'], ...(actuel ? { defaultPath: actuel } : {}) })
      const choisi = r.filePaths[0]
      if (!choisi) return null
      choisirDossierSauvegarde(ctx, choisi)
      sauvegarder()
      return etatSauvegarde(ctx)
    },
    arreterSauvegarde: () => {
      choisirDossierSauvegarde(ctx, '')
      signaler('sauvegarde', null)
      return etatSauvegarde(ctx)
    },
    choisirSauvegarde: async () => {
      const actuel = etatSauvegarde(ctx).dossier
      const r = await dialog.showOpenDialog(fenetre!, {
        title: 'Recharger une sauvegarde', properties: ['openFile'], filters: [{ name: 'Sauvegarde Soft Gestion', extensions: ['sqlite'] }], ...(actuel ? { defaultPath: actuel } : {}),
      })
      return r.filePaths[0] ? decrireSauvegarde(r.filePaths[0], 'dossier') : null
    },
    restaurer: async (chemin) => {
      clearTimeout(minuterie)
      await ecriture
      try {
        const manquants = restaurer(ctx, chemin)
        if (manquants) dialog.showMessageBoxSync(fenetre!, {
          type: 'warning', message: 'La sauvegarde est rechargée, mais des PDF manquent.',
          detail: `${manquants} PDF de factures ou de devis n'étaient pas à côté de la sauvegarde. Si le dossier est en ligne, attendez la fin de la synchronisation, puis rechargez la même sauvegarde.`,
        })
      } catch (e) {
        // Tant que la base est ouverte, rien n'a été remplacé et le travail continue.
        if (ctx.base.db.isOpen) throw e
        dialog.showErrorBox("La sauvegarde n'a pas pu être remise en place", `${(e as Error).message}\n\nLe logiciel redémarre.`)
      }
      if (!dossierTest) app.relaunch()
      app.exit()
    },
    etatSecours: () => ({ ...secours }),
    essai: () => ctx.essai ?? null,
    terminerEssai: async () => {
      clearTimeout(minuterie)
      await ecrireExcel()
      quitterEssai(app.getPath('userData'))
      // La sauvegarde et la fermeture de la base se font à la sortie du logiciel.
      if (!dossierTest) app.relaunch()
      app.quit()
    },
    etatMiseAJour: () => misesAJour?.etat() ?? { phase: 'inactif', version: null },
    chercherMiseAJour: async () => (await misesAJour?.chercher()) ?? { phase: 'inactif', version: null },
    installerMiseAJour: async () => (await misesAJour?.installer()) ?? false,
  }
}

/** Seule la page du logiciel est écoutée, jamais un cadre qu'elle contient, comme l'aperçu d'un PDF. */
const deLaPage = (e: IpcMainEvent | IpcMainInvokeEvent): boolean =>
  e.sender === fenetre?.webContents && e.senderFrame?.parent === null && e.senderFrame.url.startsWith('file:')

async function repondre(groupe: string, nom: string, args: unknown[]): Promise<Reponse> {
  try {
    const fonctions = Object.hasOwn(api, groupe) ? (api as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>)[groupe]! : {}
    if (!Object.hasOwn(fonctions, nom)) throw new Error(`Fonction inconnue : ${groupe}.${nom}`)
    const valeur = await fonctions[nom]!(...args)
    if (groupe === 'ecriture') programmerExcel()
    return { ok: true, valeur }
  } catch (e) {
    if (e instanceof ErreurMetier) return { ok: false, message: e.message }
    console.error(e)
    return { ok: false, message: `Une erreur inattendue s'est produite : ${(e as Error).message}` }
  }
}

// ---------------------------------------------------------------- Fenêtre et démarrage

function creerFenetre(): void {
  fenetre = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1080, minHeight: 680, show: false, backgroundColor: '#f4f5f8', title: 'Soft Gestion',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, plugins: true, spellcheck: true },
  })
  fenetre.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  fenetre.webContents.on('will-navigate', (e) => e.preventDefault())
  fenetre.once('ready-to-show', () => {
    if (!dossierTest) fenetre?.maximize()
    fenetre?.show()
  })

  // Un brouillon en cours de frappe est enregistré avant la fermeture.
  let pret = false
  fenetre.on('close', (e) => {
    if (pret) return
    e.preventDefault()
    const fermer = () => {
      if (pret) return
      pret = true
      fenetre?.close()
    }
    ipcMain.once('pret-a-fermer', fermer)
    setTimeout(fermer, 3000)
    fenetre?.webContents.send('fermeture')
  })
  // Windows s'éteint sans passer par la fermeture normale.
  fenetre.on('session-end', () => {
    try {
      sauvegarderJour(ctx)
    } catch (e) {
      console.warn(`Sauvegarde à l'arrêt de Windows : ${(e as Error).message}`)
    }
  })
  fenetre.on('closed', () => { fenetre = null })
  void fenetre.loadFile(join(__dirname, '../ecran/index.html'))
}

function demarrer(): void {
  try {
    const logiciel = app.getPath('userData')
    const vraies = join(logiciel, 'donnees')
    const essai = join(dossierBureau(), 'test')
    ctx = essaiEnCours(logiciel, essai) ? ouvrirEssai(essai) : ouvrir(vraies)
  } catch (e) {
    dialog.showErrorBox('Soft Gestion ne peut pas ouvrir ses données', `${(e as Error).message}\n\nRien n'a été modifié.`)
    app.exit(1)
    return
  }
  api = { ...creerApi(ctx), bureau: creerApiBureau() }
  ipcMain.handle('api', (e, groupe: string, nom: string, args: unknown[]) => {
    if (!deLaPage(e)) throw new Error('Appel refusé')
    return repondre(groupe, nom, args)
  })
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_, __, repondreDemande) => repondreDemande(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  creerFenetre()
  try {
    relierDossiers(ctx)
  } catch (e) {
    console.warn(`Dossiers des projets : ${(e as Error).message}`)
  }
  rangerEnAttente()
  sauvegarder()
  reessayerRegulierement()
  programmerExcel()
  demarrerMisesAJour()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (fenetre?.isMinimized()) fenetre.restore()
    fenetre?.focus()
  })
  void app.whenReady().then(demarrer)
  let termine = false
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', (e) => {
    if (termine || !ctx) return
    clearTimeout(minuterie)
    if (installationLancee) {
      // Laisser cette fermeture aboutir : redemander à quitter d'ici serait sans effet.
      ctx.base.fermer()
      termine = true
      return
    }
    e.preventDefault()
    // Au pire dix secondes : la fermeture n'attend jamais un disque bloqué.
    const limite = new Promise<void>((fin) => setTimeout(fin, 10_000))
    void Promise.race([ecrireExcel(), limite]).then(() => {
      sauvegarderJour(ctx)
      ctx.base.fermer()
      termine = true
      app.quit()
    })
  })
}
