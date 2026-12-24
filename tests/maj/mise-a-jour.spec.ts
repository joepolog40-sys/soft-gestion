import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { _electron, expect, test } from '@playwright/test'

// Vraie mise à jour, sur la machine Windows jetable de GitHub : le logiciel installé reçoit la version
// suivante et l'installe. Elle vient d'un serveur local, ou de GitHub avec DEPUIS_GITHUB, comme chez l'utilisateur.
// Ne pas lancer sur un ordinateur qui a de vraies données.

const DOSSIER = join(process.env.ProgramFiles ?? '', 'Soft Gestion')
const EXE = join(DOSSIER, 'Soft Gestion.exe')
const SUIVANTE = process.env.VERSION_SUIVANTE!
const SOURCE = 'installateur-suivant'

const powershell = (commande: string) => execFileSync('powershell', ['-NoProfile', '-Command', commande], { encoding: 'utf8' }).trim()
const versionInstallee = () => powershell(`if (Test-Path '${EXE}') { (Get-Item '${EXE}').VersionInfo.ProductVersion }`)
const processus = (nom: string) => Number(powershell(`@(Get-Process | Where-Object { $_.Name -like '${nom}' }).Count`))

test('le logiciel installé se met à jour sans perdre les données', async () => {
  test.skip(process.platform !== 'win32' || !process.env.CI, 'Seulement sur la machine Windows de GitHub')
  test.setTimeout(420_000)

  const serveur = createServer((requete, reponse) => {
    const fichier = join(SOURCE, decodeURIComponent(new URL(requete.url!, 'http://local').pathname).slice(1))
    if (!existsSync(fichier) || !statSync(fichier).isFile()) { reponse.writeHead(404).end(); return }
    reponse.writeHead(200, { 'content-length': statSync(fichier).size })
    createReadStream(fichier).pipe(reponse)
  })
  if (!process.env.DEPUIS_GITHUB) {
    await new Promise<void>((pret) => serveur.listen(8765, '127.0.0.1', pret))
    writeFileSync(join(DOSSIER, 'resources', 'app-update.yml'), 'provider: generic\nurl: http://127.0.0.1:8765\nupdaterCacheDirName: soft-gestion-updater\n')
  }

  // Hors du mode essai, comme pour le vrai travail.
  const logiciel = join(process.env.APPDATA!, 'Soft Gestion')
  mkdirSync(logiciel, { recursive: true })
  writeFileSync(join(logiciel, 'mode.json'), '{"essai":false}')

  let appli = await _electron.launch({ executablePath: EXE, args: [] })
  let page = await appli.firstWindow()
  // En cas d'échec, le journal du logiciel dit à quelle étape il s'est arrêté.
  appli.process().stdout?.on('data', (d) => console.log(`[logiciel] ${d}`))
  appli.process().stderr?.on('data', (d) => console.log(`[logiciel] ${d}`))
  const donnees = join(await appli.evaluate(({ app }) => app.getPath('userData')), 'donnees')
  // Le logiciel de départ peut être une ancienne version publiée : n'utiliser ici que ce qu'elles ont toutes.
  const ecrire = async (nom: string, valeur: object): Promise<{ id: number }> => {
    const r = await page.evaluate(([n, v]) => window.pont.appeler('ecriture', n, [v]), [nom, valeur] as const)
    if (!r.ok) throw new Error(`${nom} : ${r.message}`)
    return r.valeur as { id: number }
  }
  const client = await ecrire('enregistrerClient', {
    nom: 'Client Avant Mise à Jour', code: 'MAJ', rue: '', numeroRue: '', npa: '', localite: '', pays: 'CH',
    email: '', telephone: '', notes: '', delaiJours: null, archive: false,
  })
  const projet = await ecrire('enregistrerProjet', {
    clientId: client.id, numero: '12345', clientFinal: '', lieu: '', objet: 'Projet avant mise à jour', reference: '', type: 'technique', mode: 'heures',
    tarifHoraire: 9500, tarifDeplacement: 4000, montantPrevu: null, dossier: '', notes: '', archive: false, etapes: [],
  })
  await ecrire('enregistrerHeure', {
    date: '2026-11-02', projetId: projet.id, etapeId: null, description: 'Heures avant mise à jour', plages: '', heuresC: 3500, heuresNc: 0, trajet: '', deplacement: 0,
  })

  await expect(page.getByText(`La version ${SUIVANTE} est prête.`)).toBeVisible({ timeout: 180_000 })
  const ferme = appli.waitForEvent('close', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Installer et redémarrer' }).click()
  await ferme.catch(async (e) => {
    console.log('Version installée :', versionInstallee())
    console.log(powershell("Get-Process | Where-Object { $_.Name -like 'Soft*' -or $_.Name -like 'powershell' -or $_.Name -like 'elevate' } | Format-Table Id, Name, StartTime | Out-String"))
    console.log(await page.locator('body').innerText().catch(() => 'fenêtre fermée'))
    throw e
  })

  await expect.poll(versionInstallee, { timeout: 180_000, intervals: [3000] }).toContain(SUIVANTE)
  await expect.poll(() => processus(`Soft-Gestion-Installateur*`), { timeout: 120_000, intervals: [3000] }).toBe(0)
  const relance = await expect.poll(() => processus('Soft Gestion'), { timeout: 30_000 }).toBeGreaterThan(0).then(() => true, () => false)
  console.log(relance ? 'Le logiciel a redémarré tout seul.' : 'Le logiciel n’a pas redémarré tout seul.')
  if (relance) powershell(`Get-Process 'Soft Gestion' | Stop-Process -Force; Start-Sleep 3`)

  // Une copie datée à la seconde a été faite avant d'installer.
  expect(readdirSync(join(donnees, 'sauvegardes')).filter((n) => /_\d{6}\.sqlite$/.test(n)).length).toBeGreaterThan(0)
  appli = await _electron.launch({ executablePath: EXE, args: [] })
  page = await appli.firstWindow()
  expect(await appli.evaluate(({ app }) => app.getVersion())).toBe(SUIVANTE)
  const relire = (nom: string, args: unknown[]) => page.evaluate(([n, a]) => window.pont.appeler('lecture', n, a), [nom, args] as const)
  expect(await relire('client', [client.id])).toMatchObject({ ok: true, valeur: { nom: 'Client Avant Mise à Jour' } })
  expect(await relire('projet', [projet.id])).toMatchObject({ ok: true, valeur: { objet: 'Projet avant mise à jour', tarifHoraire: 9500 } })
  expect(await relire('heures', [{}])).toMatchObject({ ok: true, valeur: [{ description: 'Heures avant mise à jour', heuresC: 3500 }] })
  await appli.close()
  serveur.close()
})
