import { execFile } from 'node:child_process'
import { join } from 'node:path'

/**
 * Lance l'installateur avec les droits d'administrateur et attend la réponse à la question de Windows.
 * Le lancement habituel d'electron-updater ferme d'abord le logiciel : un « Non » le laisserait fermé.
 */
export function lancerInstallateur(installateur: string): Promise<boolean> {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  // Le chemin passe par une variable : aucun guillemet ni apostrophe à protéger.
  const commande = "Start-Process -FilePath $env:SOFT_GESTION_INSTALLATEUR -ArgumentList '--updated','/S','--force-run' -Verb RunAs -ErrorAction Stop"
  return new Promise((fin, echec) => {
    execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', commande],
      { env: { ...process.env, SOFT_GESTION_INSTALLATEUR: installateur }, windowsHide: true },
      (e, _, erreurs) => {
        if (e) console.warn(`Installation non lancée : ${erreurs || e.message}`)
        if (!e) fin(true)
        // Un code de sortie : Windows a refusé. Sinon PowerShell n'a pas démarré.
        else if (typeof e.code === 'number') fin(false)
        else echec(e)
      })
  })
}
