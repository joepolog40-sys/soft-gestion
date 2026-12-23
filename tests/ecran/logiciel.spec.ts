import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test'

// Parcours complets dans le vrai logiciel, avec des données inventées dans un dossier temporaire.

interface Logiciel { dossier: string; page: Page; appli: ElectronApplication; relancer: () => Promise<Page> }

const PHOTOS = process.env.PHOTOS

const test = base.extend<{ l: Logiciel; enEssai: boolean }>({
  /** `true` : une ancienne version a laissé un essai en cours. */
  enEssai: [false, { option: true }],
  l: async ({ enEssai }, utiliser) => {
    const dossier = mkdtempSync(join(tmpdir(), 'soft-gestion-'))
    if (enEssai) {
      mkdirSync(join(dossier, 'Bureau', 'test', 'Données'), { recursive: true })
      writeFileSync(join(dossier, 'Bureau', 'test', 'Données', 'gestion.sqlite'), '')
    }
    const erreurs: string[] = []
    const lancer = async () => {
      // Sur GitHub, le programme testé est celui qui vient d'être installé dans Program Files.
      const installe = process.env.LOGICIEL_INSTALLE
      const appli = await _electron.launch({ ...(installe ? { executablePath: installe, args: [] } : { args: ['.', '--no-sandbox'] }), env: { ...process.env, SOFT_GESTION_DONNEES: dossier, TZ: 'Europe/Zurich' } as Record<string, string> })
      const page = await appli.firstWindow()
      if (process.env.LOGICIEL_INSTALLE) expect(await appli.evaluate(({ app }) => app.isPackaged)).toBe(true)
      page.on('pageerror', (e) => erreurs.push(e.message))
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') erreurs.push(m.text()) })
      await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible()
      return { appli, page }
    }
    const l = { dossier, ...(await lancer()) } as Logiciel
    l.relancer = async () => {
      await l.appli.close()
      Object.assign(l, await lancer())
      return l.page
    }
    await utiliser(l)
    await l.appli.close()
    rmSync(dossier, { recursive: true, force: true })
    expect(erreurs).toEqual([])
  },
})

let numero = 0
async function photo(page: Page, nom: string) {
  if (!PHOTOS) return
  mkdirSync(PHOTOS, { recursive: true })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(PHOTOS, `${String(++numero).padStart(2, '0')}-${nom}.png`) })
}

const menu = (page: Page, nom: string) => page.getByRole('navigation').getByRole('button', { name: nom, exact: true }).click()
const total = (page: Page) => page.locator('.sommes dd.final')

async function regler(page: Page) {
  await menu(page, 'Réglages')
  const carte = (titre: string) => page.locator('section', { has: page.getByRole('heading', { name: titre }) })
  const e = carte('Entreprise')
  await e.getByLabel('Nom').fill('Alex Exemple')
  await e.getByLabel('Rue').fill('Rue du Rabot')
  await e.getByLabel('Numéro', { exact: true }).fill('7')
  await e.getByLabel('NPA').fill('1000')
  await e.getByLabel('Localité').fill('Lausanne')
  const b = carte('Compte bancaire')
  await b.getByLabel('IBAN').fill('CH93 0076 2011 6238 5295 8')
  await expect(b.getByText('faute de frappe')).toBeVisible()
  await b.getByLabel('IBAN').fill('CH9300762011623852957')
  await b.getByLabel('Titulaire du compte').fill('Alex Exemple et Sam Modèle')
  await b.getByRole('button', { name: "Reprendre l'adresse" }).click()
  await page.getByLabel('Tarif horaire (CHF)').fill('100')
  await page.getByLabel('Tarif par déplacement (CHF)').fill('40')
  await page.getByLabel('Premier numéro de facture').fill('77')
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(page.getByText('Réglages enregistrés.')).toBeVisible()
}

async function creerProjet(page: Page, plus: { devis?: string } = {}) {
  await menu(page, 'Projets')
  await page.getByRole('button', { name: 'Nouveau projet' }).click()
  await page.getByRole('button', { name: 'Nouveau client' }).click()
  const c = page.getByRole('dialog', { name: 'Nouveau client' })
  await c.getByLabel("Nom de l'entreprise").fill('Menuiserie Inventée SA')
  await c.getByLabel('Rue').fill('Chemin des Copeaux')
  await c.getByLabel('Numéro').fill('12b')
  await c.getByLabel('NPA').fill('1700')
  await c.getByLabel('Localité').fill('Fribourg')
  await c.getByLabel('Code court').fill('INV')
  await c.getByRole('button', { name: 'Enregistrer' }).click()
  const p = page.getByRole('dialog', { name: 'Nouveau projet' })
  await expect(p.getByLabel('Client facturé')).toHaveValue('Menuiserie Inventée SA')
  if (plus.devis) {
    await p.getByLabel('Type de travail').selectOption('menuiserie')
    await p.getByLabel('Montant convenu').fill(plus.devis)
  }
  await p.getByLabel('Numéro de projet').fill('12345')
  await p.getByLabel('Client final').fill('Famille Dupont-Test')
  await p.getByLabel('Lieu').fill('Bulle')
  await p.getByLabel('Objet').fill('Cuisine')
  await p.getByLabel('Référence comptable').fill('INV - A - 12345 - AC')
  await p.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /12345 Famille Dupont-Test/ })).toBeVisible()
}

async function noterHeures(page: Page, h: { comptees: string; etape?: string; nc?: string; texte?: string; deplacement?: string }) {
  const f = page.getByRole('form', { name: 'Ajouter des heures' })
  if (h.etape) await f.getByLabel('Étape').selectOption({ label: h.etape })
  await f.getByLabel('Heures comptées').fill(h.comptees)
  if (h.nc) await f.getByLabel('Non comptées').fill(h.nc)
  if (h.texte) await f.getByLabel('Commentaire').fill(h.texte)
  if (h.deplacement) await f.getByLabel('Déplacements').fill(h.deplacement)
  await f.getByLabel('Commentaire').press('Enter')
  await expect(f.getByLabel('Heures comptées')).toHaveValue('')
}

/**
 * Attend que la fenêtre de confirmation soit dessinée. Elle passe devant l'aperçu PDF : un clic envoyé dans
 * les mêmes millisecondes, plus vite qu'une main, irait encore à l'aperçu.
 */
const affiche = (page: Page) => page.evaluate(() => new Promise<void>((pret) => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(pret, 50))) }))

async function emettre(page: Page, nom: string) {
  await page.getByRole('button', { name: 'Émettre…' }).click()
  await affiche(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Émettre la facture' }).click()
  await expect(page.getByText(`${nom} est émise.`)).toBeVisible()
}

test('de la première heure au paiement', async ({ l }) => {
  let { page } = l
  await expect(page.getByRole('heading', { name: 'Pour commencer' })).toBeVisible()
  await photo(page, 'accueil-vide')
  await regler(page)
  await photo(page, 'reglages')
  await creerProjet(page)

  // Une seule saisie des heures, avec la notation habituelle.
  await menu(page, 'Heures')
  const f = page.getByRole('form', { name: 'Ajouter des heures' })
  await f.getByLabel('Projet').click()
  await page.getByRole('option', { name: /12345/ }).click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(f.getByLabel('Étape')).toHaveValue(/\d+/)
  await f.getByLabel('Heures comptées').fill('6-7/930-12')
  await expect(f.getByText('= 3,5 h')).toBeVisible()
  await noterHeures(page, { comptees: '6-7/930-12', etape: '1. Validation plans', nc: '0,5', texte: 'Plans de la cuisine', deplacement: '0,5' })
  await noterHeures(page, { comptees: '8', etape: '2. Production', texte: 'Débit et usinage' })
  await f.getByLabel('Projet').click()
  await page.getByRole('option', { name: /Interne/ }).click()
  await f.getByLabel('Heures comptées').fill('')
  await f.getByLabel('Non comptées').fill('1h15')
  await f.getByLabel('Commentaire').fill('Comptabilité')
  await f.getByRole('button', { name: 'Ajouter' }).click()
  await expect(page.locator('.filtres .total')).toHaveText('11,5 h comptées, 1,75 h non comptées')
  await photo(page, 'heures')
  await page.getByLabel('Regrouper').selectOption('client')
  await expect(page.getByRole('rowheader', { name: 'Menuiserie Inventée SA' })).toBeVisible()

  // Demande d'acompte sur l'étape 1.
  await menu(page, 'Projets')
  await page.getByRole('cell', { name: /12345/ }).click()
  await photo(page, 'projet')
  await page.getByRole('button', { name: "Demande d'acompte" }).click()
  const d = page.getByRole('dialog', { name: "Demande d'acompte" })
  await d.getByLabel(/2\. Production/).uncheck()
  await expect(d.getByText('Acompte : 370,00')).toBeVisible()
  await photo(page, 'acompte')
  await d.getByRole('button', { name: "Préparer l'acompte" }).click()
  await expect(page.getByRole('heading', { name: 'F77 DA1' })).toBeVisible()
  await expect(total(page)).toHaveText('370,00\u00a0CHF')
  await emettre(page, 'F77 DA1')
  await photo(page, 'acompte-emis')

  // Des heures ajoutées à l'étape 1 après coup : la facture finale les compte, l'acompte ne bouge pas.
  await page.getByRole('button', { name: /12345/ }).click()
  await noterHeures(page, { comptees: '1', etape: '1. Validation plans', texte: 'Retouche' })
  await page.getByRole('button', { name: 'Facture finale' }).click()
  await expect(page.getByRole('heading', { name: 'F77 FF' })).toBeVisible()
  await expect(total(page)).toHaveText('900,00\u00a0CHF')

  // Souplesse : rabais, ligne libre, arrondi.
  await page.getByLabel('Rabais', { exact: true }).selectOption('pourcent')
  await page.getByLabel('Pourcentage de rabais').fill('5')
  await page.getByRole('button', { name: 'Ajouter une ligne' }).click()
  await page.getByLabel('Description').last().fill('Quincaillerie')
  await page.getByLabel('Prix').last().fill('48,30')
  await page.getByLabel('Arrondi', { exact: true }).selectOption('1fr')
  await expect(total(page)).toHaveText('882,00\u00a0CHF')
  await expect(page.locator('iframe')).toBeVisible()
  await photo(page, 'facture-finale')
  await page.getByRole('button', { name: 'Émettre…' }).click()
  await photo(page, 'emettre')
  await affiche(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click()
  await emettre(page, 'F77 FF')

  await page.getByLabel('Montant (CHF)').fill('400')
  await page.getByRole('button', { name: 'Ajouter le paiement' }).click()
  await expect(page.getByText('Payée en partie')).toBeVisible()
  await expect(page.getByLabel('Montant (CHF)')).toHaveValue('482,00')
  await page.getByRole('button', { name: 'Marquer payée' }).click()
  await expect(page.getByText('Rien à recevoir.')).toBeVisible()
  await photo(page, 'payee')

  await menu(page, 'Factures')
  await expect(page.locator('.filtres .total')).toHaveText(/Facturé 1.252,00.CHF, reste 370,00.CHF/)
  await photo(page, 'factures')
  await menu(page, 'Accueil')
  await photo(page, 'accueil')

  // Tout est encore là après un redémarrage, avec les copies de secours.
  page = await l.relancer()
  await expect(page.locator('.chiffres')).toContainText('370,00')
  expect(readdirSync(join(l.dossier, 'donnees', 'factures', String(new Date().getFullYear())))).toEqual([
    'F77_INV_DA1_12345_Famille Dupont-Test.pdf', 'F77_INV_FF_12345_Famille Dupont-Test.pdf'])
  expect(existsSync(join(l.dossier, 'Soft Gestion', 'Soft Gestion - copie de secours.xlsx'))).toBe(true)
  expect(readdirSync(join(l.dossier, 'donnees', 'sauvegardes')).length).toBeGreaterThan(0)
})

test('au forfait, correction et avoir', async ({ l }) => {
  const { page } = l
  await regler(page)
  await creerProjet(page, { devis: '8000' })
  await page.getByRole('button', { name: "Demande d'acompte" }).click()
  await expect(page.getByRole('dialog').getByText(/Acompte : 2.400,00/)).toBeVisible()
  await page.getByRole('button', { name: "Préparer l'acompte" }).click()
  await emettre(page, 'F77 DA1')

  await page.getByRole('button', { name: 'Créer une version corrigée' }).click()
  await affiche(page)
  await page.getByRole('button', { name: 'Préparer la correction' }).click()
  await expect(page.getByRole('heading', { name: 'F77 DA1 (version 2)' })).toBeVisible()
  await page.getByLabel('Prix').fill('2000')
  await emettre(page, 'F77 DA1 (version 2)')
  await page.getByRole('button', { name: 'Faire un avoir' }).click()
  await expect(page.getByRole('heading', { name: 'F77 AV1' })).toBeVisible()
  await page.getByLabel('Prix').fill('500')
  await emettre(page, 'F77 AV1')

  await page.getByRole('button', { name: /12345/ }).click()
  await expect(page.locator('.reste strong')).toHaveText(/6.500,00.CHF/)
  await page.getByRole('button', { name: 'Facture finale' }).click()
  await expect(total(page)).toHaveText(/6.500,00.CHF/)
})

test('revenir en arrière : à encaisser, en brouillon, ou supprimé', async ({ l }) => {
  const { page } = l
  const dialogue = page.getByRole('dialog')
  const confirmer = async (ouvrir: string, bouton: string) => {
    await page.getByRole('button', { name: ouvrir, exact: true }).click()
    await expect(dialogue.getByRole('button', { name: bouton, exact: true })).toBeVisible()
    await affiche(page)
    await dialogue.getByRole('button', { name: bouton, exact: true }).click()
    await expect(dialogue).toHaveCount(0)
  }
  const projet = () => page.getByRole('button', { name: /^12345/ }).click()
  const pieces = page.locator('section', { has: page.getByRole('heading', { name: 'Facturation' }) })
  const acompte = async (nom: string) => {
    await page.getByRole('button', { name: "Demande d'acompte" }).click()
    await page.getByRole('button', { name: "Préparer l'acompte" }).click()
    await emettre(page, nom)
  }
  await regler(page)
  await creerProjet(page)
  await noterHeures(page, { comptees: '4', etape: '1. Validation plans' })
  await acompte('F77 DA1')
  await projet()
  await noterHeures(page, { comptees: '3', etape: '2. Production' })
  await acompte('F77 DA2')

  // L'acompte émis par erreur disparaît, et son montant redevient à facturer.
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(dialogue.getByText(/F77 DA2, 300,00.CHF, ne compte plus/)).toBeVisible()
  await photo(page, 'supprimer-acompte')
  await affiche(page)
  await dialogue.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(page.getByText('F77 DA2 : supprimé.')).toBeVisible()
  await expect(page.locator('.reste strong')).toHaveText(/300,00.CHF/)
  await expect(pieces.getByText('F77 DA2')).toHaveCount(0)

  // Facture finale payée, puis remise à encaisser, puis en brouillon.
  await page.getByRole('button', { name: 'Facture finale' }).click()
  await emettre(page, 'F77 FF')
  await page.getByRole('button', { name: 'Marquer payée' }).click()
  await expect(page.getByText('Rien à recevoir.')).toBeVisible()
  await photo(page, 'payee-une-erreur')
  await confirmer('Remettre à encaisser', 'Remettre à encaisser')
  await expect(page.getByLabel('Montant (CHF)')).toHaveValue('300,00')

  // L'acompte est retenu par la facture finale : le logiciel dit quoi faire.
  await projet()
  await pieces.getByText('F77 DA1').click()
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(dialogue.getByText("Remettez d'abord F77 FF en brouillon, ou supprimez-la.")).toBeVisible()
  await photo(page, 'pas-possible')
  await affiche(page)
  await dialogue.getByRole('button', { name: 'Fermer' }).last().click()
  await projet()
  await pieces.getByText('F77 FF').click()
  await confirmer('Remettre en brouillon', 'Remettre en brouillon')
  await expect(page.getByRole('button', { name: 'Émettre…' })).toBeVisible()
  await expect(page.locator('.bandeau')).toHaveCount(0)
  await page.getByLabel('Prix').last().fill('110')
  await emettre(page, 'F77 FF')
  await confirmer('Supprimer', 'Supprimer')

  // Le projet dit ce qui le retient, puis s'en va avec ses heures. Le client aussi.
  await page.getByRole('button', { name: 'Supprimer', exact: true }).first().click()
  await expect(dialogue.getByText(/a 1 facture ou acompte\. Ouvrez-les/)).toBeVisible()
  await affiche(page)
  await dialogue.getByRole('button', { name: 'Fermer' }).last().click()
  await pieces.getByText('F77 DA1').click()
  await confirmer('Supprimer', 'Supprimer')
  await expect(page.locator('.reste strong')).toHaveText(/700,00.CHF/)
  await page.getByRole('button', { name: 'Supprimer', exact: true }).first().click()
  await expect(dialogue.getByText('7 h notées')).toBeVisible()
  await affiche(page)
  await dialogue.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(page.getByRole('cell', { name: /12345/ })).toHaveCount(0)
  await menu(page, 'Clients')
  await page.getByRole('cell', { name: 'Menuiserie Inventée SA' }).click()
  await confirmer('Supprimer', 'Supprimer')
  await expect(page.getByRole('cell', { name: 'Menuiserie Inventée SA' })).toHaveCount(0)
  expect(readdirSync(join(l.dossier, 'donnees', 'sauvegardes')).length).toBeGreaterThan(0)
})

test('la saisie est protégée : frappe en cours, nombre illisible, facture incomplète', async ({ l }) => {
  let { page } = l
  await creerProjet(page)
  await noterHeures(page, { comptees: '2', etape: '1. Validation plans' })
  await page.getByRole('button', { name: 'Facture finale' }).click()
  await expect(page.getByRole('heading', { name: /F1 FF/ })).toBeVisible()

  // Quitter tout de suite après avoir tapé ne perd rien.
  await page.getByLabel('Objet').fill('Texte tapé juste avant de partir')
  await menu(page, 'Clients')
  await menu(page, 'Factures')
  await page.getByRole('cell', { name: 'F1 FF' }).click()
  await expect(page.getByLabel('Objet')).toHaveValue('Texte tapé juste avant de partir')

  // Fermer le logiciel non plus.
  await page.getByLabel('Objet').fill('Texte tapé juste avant de fermer')
  page = await l.relancer()
  await menu(page, 'Factures')
  await page.getByRole('cell', { name: 'F1 FF' }).click()
  await expect(page.getByLabel('Objet')).toHaveValue('Texte tapé juste avant de fermer')

  // Un nombre illisible bloque au lieu d'être deviné.
  await page.getByLabel('Prix').first().fill('12,3,4')
  await expect(page.getByRole('button', { name: 'Émettre…' })).toBeDisabled()
  await menu(page, 'Clients')
  await expect(page.getByRole('alert')).toContainText('illisible')
  await page.getByLabel('Prix').first().fill('90')
  await expect(total(page)).toHaveText('180,00\u00a0CHF')

  // Sans réglages, la facture ne part pas et dit pourquoi.
  await page.getByRole('button', { name: 'Émettre…' }).click()
  await expect(page.getByRole('dialog')).toContainText("L'IBAN manque")
  await expect(page.getByRole('button', { name: 'Émettre la facture' })).toHaveCount(0)
  await photo(page, 'incomplete')
})

test('modifier une heure met à jour le brouillon ouvert', async ({ l }) => {
  const { page } = l
  await regler(page)
  await creerProjet(page)
  await noterHeures(page, { comptees: '2', etape: '1. Validation plans', texte: 'Plans' })
  await page.getByRole('button', { name: 'Facture finale' }).click()
  await expect(total(page)).toHaveText('200,00\u00a0CHF')
  await page.getByRole('button', { name: /12345/ }).click()
  await page.getByRole('button', { name: 'Modifier', exact: true }).last().click()
  const f = page.getByRole('form', { name: 'Modifier les heures' })
  await f.getByLabel('Heures comptées').fill('3')
  await photo(page, 'modifier-heure')
  await f.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(f).toHaveCount(0)
  await page.getByRole('button', { name: 'Facture finale' }).click()
  await expect(page.getByText('Les heures du projet ont changé')).toBeVisible()
  await photo(page, 'a-reprendre')
  await page.getByRole('button', { name: 'Reprendre', exact: true }).click()
  await expect(total(page)).toHaveText('300,00\u00a0CHF')
})

test('une nouvelle version est annoncée sans interrompre le travail', async ({ l }) => {
  const { page, appli } = l
  await menu(page, 'Réglages')
  // La recherche est finie avant de simuler une version. Sur GitHub, l'adresse des mises à jour du logiciel installé ne répond pas.
  await page.getByRole('button', { name: 'Chercher une mise à jour' }).click()
  await expect(page.getByText(process.env.LOGICIEL_INSTALLE
    ? /La recherche n’a pas abouti/
    : /actives que dans le logiciel installé/)).toBeVisible({ timeout: 60_000 })
  await appli.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send('etat-mise-a-jour', { phase: 'prete', version: '9.9.9' }))
  await expect(page.getByText('La version 9.9.9 est prête.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Installer et redémarrer' })).toBeVisible()
  await photo(page, 'mise-a-jour')

  await page.getByRole('button', { name: 'Copier les versions' }).click()
  await expect(page.getByRole('button', { name: 'Versions copiées' })).toBeVisible()
  const copie = await appli.evaluate(({ clipboard }) => clipboard.readText())
  expect(copie).toMatch(/^Soft Gestion \d+\.\d+\.\d+ · Electron \d+\.\d+\.\d+ · SQLite \d+\.\d+\.\d+ · .+ \(.+\)$/)
  await expect(page.getByText(copie)).toBeVisible()
})

test('les dossiers des nouveaux clients et projets sont créés', async ({ l }) => {
  const { page } = l
  const racine = join(l.dossier, 'Dossiers de travail')
  mkdirSync(racine)
  await menu(page, 'Réglages')
  await page.getByLabel('Dossier des clients et projets').fill(racine)
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(page.getByText('Réglages enregistrés.')).toBeVisible()
  await photo(page, 'reglages-dossiers')

  await menu(page, 'Clients')
  await page.getByRole('button', { name: 'Nouveau client' }).click()
  const c = page.getByRole('dialog', { name: 'Nouveau client' })
  await c.getByLabel("Nom de l'entreprise").fill('Jeanne Fictive')
  await expect(c.getByText(join(racine, '01_Particuliers', 'Jeanne Fictive'))).toBeVisible()
  await photo(page, 'client-dossier')
  await c.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { name: 'Jeanne Fictive' })).toBeVisible()
  expect(readdirSync(join(racine, '01_Particuliers'))).toEqual(['Jeanne Fictive'])

  await creerProjet(page)
  const [entreprise] = readdirSync(racine).filter((n) => n !== '01_Particuliers')
  expect(entreprise).toBe('01_Menuiserie Inventée SA')
  const [projet] = readdirSync(join(racine, entreprise!))
  expect(readdirSync(join(racine, entreprise!, projet!))).toContain('01_Offres')
  await expect(page.getByRole('button', { name: 'Ouvrir le dossier' })).toBeVisible()
})

test('passage à un dossier principal tout neuf, avec les projets en cours copiés', async ({ l }) => {
  let { page } = l
  const ancienne = join(l.dossier, 'Ancien dossier')
  const neuve = join(l.dossier, 'Dossier neuf')
  for (const d of [ancienne, neuve]) mkdirSync(join(d, '10_Comptabilité'), { recursive: true })
  const reglerRacine = async (chemin: string) => {
    await menu(page, 'Réglages')
    await page.getByLabel('Dossier des clients et projets').fill(chemin)
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(page.getByText('Réglages enregistrés.')).toBeVisible()
  }
  await regler(page)
  await reglerRacine(ancienne)
  await creerProjet(page)
  const [projet] = readdirSync(join(ancienne, '01_Menuiserie Inventée SA'))

  // Le projet est copié dans une entreprise écrite en un mot, avec deux chiffres inversés. L'ancien dossier devient une archive.
  const copie = join(neuve, '01_MenuiserieInventée', projet!.replace('12345', '12354'))
  cpSync(join(ancienne, '01_Menuiserie Inventée SA', projet!), copie, { recursive: true })
  renameSync(ancienne, join(l.dossier, 'Archive'))
  page = await l.relancer()
  await menu(page, 'Réglages')
  await expect(page.getByRole('alert').getByText(`Le dossier des clients et projets est introuvable : ${ancienne}`)).toBeVisible()
  await photo(page, 'dossier-introuvable')
  await reglerRacine(neuve)
  await expect(page.getByRole('alert')).toHaveCount(0)

  const facturer = async (nom: string) => {
    await menu(page, 'Projets')
    await page.getByRole('row', { name: /12345/ }).click()
    await page.getByRole('button', { name: "Demande d'acompte" }).click()
    const d = page.getByRole('dialog')
    await d.getByRole('radio', { name: 'Montant ou pourcentage' }).click()
    await d.getByLabel('Montant (CHF)').fill('500')
    await d.getByRole('button', { name: "Préparer l'acompte" }).click()
    await emettre(page, nom)
  }
  await facturer('F77 DA1')
  expect(readdirSync(join(copie, 'F77'))).toEqual(['DA1_F77.pdf'])
  expect(readdirSync(join(neuve, '10_Comptabilité', String(new Date().getFullYear())))).toHaveLength(1)
  expect(readdirSync(neuve).sort()).toEqual(['01_MenuiserieInventée', '10_Comptabilité'])
  expect(existsSync(ancienne)).toBe(false)

  // Un dossier au nom sans rapport se choisit à la main, et ce choix tient après un redémarrage.
  const choisi = join(neuve, '01_MenuiserieInventée', 'Chantier du lac')
  mkdirSync(choisi)
  await l.appli.evaluate(({ dialog }, c) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [c] }) }, choisi)
  await menu(page, 'Projets')
  await page.getByRole('row', { name: /12345/ }).click()
  await page.getByRole('button', { name: 'Modifier' }).click()
  const m = page.getByRole('dialog', { name: 'Modifier le projet' })
  await m.getByRole('button', { name: 'Choisir…' }).click()
  await expect(m.getByLabel('Dossier du projet')).toHaveValue(choisi)
  await m.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(m).toHaveCount(0)
  page = await l.relancer()
  await facturer('F77 DA2')
  expect(readdirSync(join(choisi, 'F77'))).toEqual(['DA2_F77.pdf'])
  expect(readdirSync(join(copie, 'F77'))).toHaveLength(1)
})

test('l’arrêt de Windows fait aussi la sauvegarde', async ({ l }) => {
  const sauvegardes = join(l.dossier, 'donnees', 'sauvegardes')
  await expect.poll(() => (existsSync(sauvegardes) ? readdirSync(sauvegardes).filter((n) => n.endsWith('.sqlite')).length : 0)).toBe(1)
  rmSync(sauvegardes, { recursive: true })
  await l.appli.evaluate(({ BrowserWindow }) => { (BrowserWindow.getAllWindows()[0] as Electron.BrowserWindow).emit('session-end') })
  expect(readdirSync(sauvegardes)).toHaveLength(1)
})

test('du devis à la facture finale sans rien retaper', async ({ l }) => {
  const { page } = l
  await regler(page)
  await menu(page, 'Devis')
  await page.getByRole('button', { name: 'Nouveau devis' }).click()
  await page.getByRole('button', { name: 'Nouveau client' }).click()
  const c = page.getByRole('dialog', { name: 'Nouveau client' })
  await c.getByLabel("Nom de l'entreprise").fill('Claude Dupont-Test')
  await c.getByLabel('Rue').fill('Rue des Essais')
  await c.getByLabel('NPA').fill('1630')
  await c.getByLabel('Localité').fill('Bulle')
  await c.getByRole('button', { name: 'Enregistrer' }).click()

  const annee = String(new Date().getFullYear()).slice(2)
  await expect(page.getByRole('heading', { name: `Devis ${annee}-01` })).toBeVisible()
  await page.getByLabel('Objet').fill('Cuisine')
  await page.getByLabel('Lieu').fill('Bulle')
  const remplir = async (texte: string, unite: string, quantite: string, prix: string, n: number) => {
    await page.getByLabel('Description', { exact: true }).nth(n).fill(texte)
    await page.getByLabel('Unité').nth(n).fill(unite)
    await page.getByLabel('Quantité').nth(n).fill(quantite)
    await page.getByLabel('Prix').nth(n).fill(prix)
  }
  await remplir('Caissons et tiroirs', 'pc', '6', '500', 0)
  await page.getByRole('button', { name: 'Ajouter une variante' }).click()
  await page.getByLabel('Titre', { exact: true }).last().fill('Façades en chêne massif')
  await remplir('Façades', 'pc', '10', '450', 1)
  await page.getByRole('button', { name: 'Ajouter une variante' }).click()
  await page.getByLabel('Titre', { exact: true }).last().fill('Façades mélaminées')
  await remplir('Façades', 'pc', '10', '200', 2)
  await page.getByRole('button', { name: 'Ajouter une option' }).click()
  await page.getByLabel('Titre', { exact: true }).last().fill('Éclairage')
  await remplir('Bandes LED', 'pc', '2', '180', 3)
  // Une nouvelle ligne commune se place avant les variantes.
  await page.getByRole('button', { name: 'Ajouter une ligne', exact: true }).click()
  await remplir('Réserve pour imprévus', 'forfait', '1', '300', 1)
  await page.getByLabel('Acompte à la commande').fill('30')
  await expect(page.locator('.sommes dd.final')).toHaveText([/7.800,00.CHF/, /5.300,00.CHF/])
  await expect(page.locator('iframe')).toBeVisible()
  await photo(page, 'devis-brouillon')

  await page.getByRole('button', { name: 'Émettre…' }).click()
  await affiche(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Émettre le devis' }).click()
  await expect(page.getByText('En attente', { exact: true })).toBeVisible()
  await photo(page, 'devis-emis')
  await menu(page, 'Accueil')
  await expect(page.getByRole('heading', { name: 'Devis à suivre' })).toBeVisible()
  await page.getByRole('cell', { name: `Devis ${annee}-01` }).click()

  await page.getByRole('button', { name: 'Accepté…' }).click()
  const a = page.getByRole('dialog')
  await expect(a.getByRole('button', { name: "Enregistrer l'accord" })).toBeDisabled()
  await a.getByLabel(/chêne massif/).check()
  await a.getByLabel(/Éclairage/).check()
  await expect(a.locator('.total-modale')).toHaveText(/Montant accepté : 8.160,00.CHF/)
  await photo(page, 'devis-accepter')
  await a.getByRole('button', { name: "Enregistrer l'accord" }).click()
  await expect(page.getByRole('heading', { name: 'F77 DA1' })).toBeVisible()
  await expect(page.getByText("La demande d'acompte est prête à vérifier.")).toBeVisible()
  await expect(total(page)).toHaveText(/2.448,00.CHF/)
  await emettre(page, 'F77 DA1')

  await page.getByRole('button', { name: 'Bulle - Cuisine' }).click()
  await expect(page.locator('.reste')).toContainText(/5.712,00.CHF.*Prix convenu : 8.160,00.CHF/)
  await photo(page, 'devis-projet')
  await page.getByRole('button', { name: 'Facture finale' }).click()
  await expect(total(page)).toHaveText(/5.712,00.CHF/)
  await expect(page.getByLabel('Description').nth(1)).toHaveValue('Réserve pour imprévus')
  await photo(page, 'devis-facture')
  await emettre(page, 'F77 FF')
  await menu(page, 'Devis')
  await photo(page, 'devis-liste')
  await page.getByRole('cell', { name: `Devis ${annee}-01` }).click()
  await expect(page.getByText('Repris sur')).toContainText('F77 FF')
  await photo(page, 'devis-accepte')
  await page.getByRole('button', { name: 'Copier vers un nouveau devis' }).click()
  await affiche(page)
  await page.getByRole('button', { name: 'Créer la copie' }).click()
  await expect(page.getByRole('heading', { name: `Devis ${annee}-02` })).toBeVisible()
  await expect(page.getByLabel('Titre', { exact: true }).first()).toHaveValue('Façades en chêne massif')
})

test('un logiciel neuf travaille sur les vraies données, sans mode essai', async ({ l }) => {
  const { page } = l
  await menu(page, 'Réglages')
  await expect(page.getByRole('textbox', { name: 'Dossier des clients et projets' })).toBeEnabled()
  await expect(page.getByText(/essai/i)).toHaveCount(0)
  expect(existsSync(join(l.dossier, 'donnees', 'gestion.sqlite'))).toBe(true)
  expect(existsSync(join(l.dossier, 'Bureau'))).toBe(false)
})

test.describe('essai commencé avec une ancienne version', () => {
  test.use({ enEssai: true })

  test('il continue dans « test » sur le Bureau, puis se termine pour de bon', async ({ l }) => {
    let { page } = l
    const essai = join(l.dossier, 'Bureau', 'test')
    await expect(page.getByRole('navigation').getByText('Mode essai')).toBeVisible()
    await regler(page)
    await expect(page.getByRole('textbox', { name: 'Dossier des clients et projets' })).toBeDisabled()
    await photo(page, 'essai-reglages')
    await creerProjet(page)
    await photo(page, 'essai-projet')
    expect(existsSync(join(essai, 'Dossiers', '01_Menuiserie Inventée SA', '12345 Famille Dupont-Test - Bulle - Cuisine'))).toBe(true)

    // Refermé puis rouvert, l'essai continue.
    page = await l.relancer()
    await menu(page, 'Clients')
    await expect(page.getByText('Menuiserie Inventée SA')).toBeVisible()
    expect(existsSync(join(essai, 'Excel de secours', 'Soft Gestion - copie de secours.xlsx'))).toBe(true)
    expect(existsSync(join(l.dossier, 'donnees'))).toBe(false)
    expect(existsSync(join(l.dossier, 'Soft Gestion'))).toBe(false)

    await menu(page, 'Réglages')
    await page.getByRole('button', { name: "Terminer l'essai…" }).click()
    await photo(page, 'essai-terminer')
    const fini = l.appli.waitForEvent('close')
    await page.getByRole('dialog').getByRole('button', { name: "Terminer l'essai" }).click()
    await fini
    page = await l.relancer()
    await expect(page.getByText('Mode essai')).toHaveCount(0)
    await menu(page, 'Clients')
    await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
    await expect(page.getByText('Menuiserie Inventée SA')).toHaveCount(0)
    expect(existsSync(join(essai, 'Dossiers', '01_Menuiserie Inventée SA'))).toBe(true)
  })
})

test('charger des données existantes, deux fois', async ({ l }) => {
  const { page, appli } = l
  const fichier = join(l.dossier, 'exemple.json')
  const commun = { source: 'Exemple.xlsx', cle: 'x1' }
  writeFileSync(fichier, JSON.stringify({
    format: 'soft-gestion-reprise', version: 1, clients: [{ ...commun, nom: 'Atelier Fictif SA' }], projets: [], heures: [], devis: [],
    pieces: [{
      ...commun, client: 'x1', projet: null, numero: '12', type: 'FF', rang: 1, date: '2026-10-01', delaiJours: 30, arrondi: 'aucun', totalCents: 45000, heures: [],
      lignes: [{ type: 'ligne', description: 'Pose', unite: 'hr', quantite: 5000, prix: 9000 }],
    }],
    paiements: [],
  }))
  await appli.evaluate(({ dialog }, chemin) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chemin] }) }, fichier)
  const charger = async () => {
    await menu(page, 'Réglages')
    await page.getByRole('button', { name: 'Charger des données existantes…' }).click()
  }
  await charger()
  await expect(page.getByText('Données chargées : 1 client, 1 facture.')).toBeVisible()
  await charger()
  await expect(page.getByText('Rien de nouveau : les 2 éléments sont déjà là.')).toBeVisible()
  await menu(page, 'Factures')
  await expect(page.getByRole('cell', { name: 'Atelier Fictif SA' })).toHaveCount(1)
})

test('les dépenses se notent et le bilan de l’année se calcule', async ({ l }) => {
  const { page, dossier } = l
  await menu(page, 'Dépenses')
  const f = page.getByRole('form', { name: 'Ajouter une dépense' })
  const ajouter = async (montant: string, categorie: string, fournisseur: string) => {
    await f.getByLabel('Montant (CHF)').fill(montant)
    await f.getByLabel('Catégorie').fill(categorie)
    await f.getByLabel('Catégorie').press('Enter')
    await f.getByLabel('Fournisseur').fill(fournisseur)
    await f.getByLabel('Fournisseur').press('Enter')
    await expect(f.getByLabel('Montant (CHF)')).toHaveValue('')
  }
  await ajouter('240,50', 'march', 'Bois Inventé SA')
  await f.getByLabel('Payée', { exact: true }).uncheck()
  await ajouter('1200', 'immo', 'Machines Fictives')
  await expect(page.getByText('À payer')).toBeVisible()
  await expect(page.locator('.filtres .total strong')).toHaveText(/1.440,50.CHF/)
  await photo(page, 'depenses')

  await page.getByRole('row', { name: /Bois Inventé/ }).getByRole('button', { name: 'Modifier' }).click()
  const m = page.getByRole('dialog', { name: 'Modifier la dépense' })
  await m.getByLabel('Montant (CHF)').fill('250')
  await m.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.locator('.filtres .total strong')).toHaveText(/1.450,00.CHF/)

  await menu(page, "Fin d'année")
  await page.getByLabel('Année').selectOption(String(new Date().getFullYear()))
  await expect(page.getByTestId('depenses')).toHaveText(/1.450,00.CHF/)
  await expect(page.getByTestId('resultat')).toHaveText(/-250,00.CHF/)
  await page.getByLabel('Stock au 31 décembre (CHF)').fill('3000')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.locator('.faits')).toContainText(/3.000,00/)
  await photo(page, 'fin-annee')
  await page.getByRole('button', { name: "Créer le PDF et l'Excel" }).click()
  await expect(page.getByText(/Récapitulatif PDF et Excel enregistré/)).toBeVisible()
  expect(readdirSync(join(dossier, 'Soft Gestion', 'Bilans')).sort().map((n) => n.split('.').pop())).toEqual(['pdf', 'xlsx'])
})

test('seul un dossier s’ouvre, et seule la page du logiciel est écoutée', async ({ l }) => {
  const { page, appli, dossier } = l
  await appli.evaluate(({ shell }) => {
    const ouverts: string[] = []
    Object.assign(globalThis, { ouverts })
    shell.openPath = async (chemin) => { ouverts.push(chemin); return '' }
  })
  const programme = join(dossier, 'programme.exe')
  writeFileSync(programme, 'inoffensif')
  const ouvrirDossier = (chemin: string) => page.evaluate((c) => window.pont.appeler('bureau', 'ouvrirDossier', [c]), chemin)
  expect((await ouvrirDossier(programme)).ok).toBe(false)
  expect((await ouvrirDossier(join(dossier, 'absent'))).ok).toBe(false)
  expect((await ouvrirDossier(dossier)).ok).toBe(true)
  expect(await appli.evaluate(() => (globalThis as unknown as { ouverts: string[] }).ouverts)).toEqual([dossier + sep])

  expect(await page.evaluate(async () => Promise.all(['geolocation', 'camera', 'microphone', 'notifications']
    .map(async (name) => (await navigator.permissions.query({ name: name as PermissionName })).state)))).not.toContain('granted')

  // Une autre fenêtre, même avec le même pont, n'obtient rien.
  const autre = appli.waitForEvent('window')
  await appli.evaluate(({ app, BrowserWindow }) => {
    const preload = `${app.getAppPath()}/dist/bureau/preload.cjs`
    const fenetre = new BrowserWindow({ show: false, webPreferences: { preload, sandbox: true, contextIsolation: true } })
    void fenetre.loadURL(BrowserWindow.getAllWindows().find((f) => f !== fenetre)!.webContents.getURL())
  })
  const etrangere = await autre
  await etrangere.waitForLoadState()
  const reponse = await etrangere.evaluate(() => window.pont.appeler('lecture', 'clients', []).then(() => 'répondu', (e: Error) => e.message))
  expect(reponse).toContain('Appel refusé')
  await etrangere.close()
})

test('le dossier de sauvegarde se choisit, et se recharge sur un ordinateur vide', async ({ l }) => {
  let { page } = l
  const kDrive = join(l.dossier, 'kDrive')
  mkdirSync(kDrive)
  const choisir = (chemin: string) => l.appli.evaluate(({ dialog }, c) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [c] }) }, chemin)
  const carte = () => page.locator('section', { has: page.getByRole('heading', { name: 'Sauvegardes', exact: true }) })
  await expect(page.getByText('Dossier de sauvegarde, par exemple dans kDrive')).toBeVisible()
  await regler(page)
  await creerProjet(page)

  await menu(page, 'Réglages')
  await expect(carte().getByText('Aucun dossier choisi')).toBeVisible()
  await choisir(kDrive)
  await carte().getByRole('button', { name: 'Choisir un dossier…' }).click()
  await expect(carte().getByText(kDrive)).toBeVisible()
  await expect(carte().getByText(/Dernière sauvegarde réussie le/)).toBeVisible()
  await photo(page, 'sauvegarde-reussie')
  // Enregistrer les autres réglages ne l'oublie pas.
  await page.getByLabel('Téléphone').fill('021 000 00 00')
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(page.getByText('Réglages enregistrés.')).toBeVisible()

  // kDrive indisponible : signalé dans les réglages et dans le menu, sans bloquer.
  renameSync(kDrive, `${kDrive}-absent`)
  await carte().getByRole('button', { name: 'Sauvegarder maintenant' }).click()
  await expect(carte().getByText(/Échec le .*introuvable.*Dernière sauvegarde réussie le/)).toBeVisible()
  await expect(page.getByRole('navigation').getByText(/sauvegarde dans le dossier choisi a échoué/)).toBeVisible()
  await photo(page, 'sauvegarde-echec')
  renameSync(`${kDrive}-absent`, kDrive)
  await carte().getByRole('button', { name: 'Sauvegarder maintenant' }).click()
  await expect(page.getByRole('navigation').getByText(/a échoué/)).toHaveCount(0)

  // Un ordinateur vide : seul le dossier de sauvegarde existe.
  await l.appli.close()
  rmSync(join(l.dossier, 'donnees'), { recursive: true })
  page = await l.relancer()
  await menu(page, 'Clients')
  await expect(page.getByText('Menuiserie Inventée SA')).toHaveCount(0)
  await menu(page, 'Réglages')
  const sous = join(kDrive, 'Sauvegarde Soft Gestion')
  await choisir(join(sous, readdirSync(sous).find((n) => n.endsWith('.sqlite'))!))
  await carte().getByRole('button', { name: 'Chercher un fichier…' }).click()
  await expect(page.getByRole('dialog', { name: 'Recharger cette sauvegarde ?' })).toBeVisible()
  // Le compte et les dossiers qu'elle remettrait se lisent avant d'accepter.
  await expect(page.getByRole('dialog').getByText('CH93 0076 2011 6238 5295 7')).toBeVisible()
  await expect(page.getByRole('dialog').getByText('Alex Exemple et Sam Modèle')).toBeVisible()
  await photo(page, 'sauvegarde-recharger')
  const ferme = l.appli.waitForEvent('close')
  await page.getByRole('dialog').getByRole('button', { name: 'Recharger' }).click()
  await ferme
  page = await l.relancer()
  await menu(page, 'Clients')
  await expect(page.getByText('Menuiserie Inventée SA')).toBeVisible()
  await menu(page, 'Réglages')
  await expect(carte().getByText(kDrive)).toBeVisible()
  await expect(carte().getByText(/Dernière sauvegarde réussie le/)).toBeVisible()
})
