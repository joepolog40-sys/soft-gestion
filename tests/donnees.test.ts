import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, onTestFinished, test } from 'vitest'
import { Base, type Contexte } from '../src/noyau/base'
import { ouvrirEssai } from '../src/noyau/essai'
import { ouvrir, NOM_BASE } from '../src/noyau/index'
import { listerClients } from '../src/noyau/clients'
import { lireAccueil } from '../src/noyau/accueil'
import { ecrireExcelSecours, NOM_EXCEL } from '../src/noyau/excel'
import { cheminPdf, creerPiece, enregistrerPaiement } from '../src/noyau/pieces'
import { enregistrerReglages, lireReglages } from '../src/noyau/reglages'
import { choisirDossierSauvegarde, etatSauvegarde, listerSauvegardes, restaurer, sauvegarderJour } from '../src/noyau/sauvegarde'
import { AUJOURDHUI, REGLAGES_TEST, client, contexte, dossierTemporaire, emettre, heure, projet } from './aide'

test('sauvegarde puis restauration : on retrouve exactement l’état sauvé', () => {
  const ctx = contexte()
  client(ctx, { nom: 'Avant' })
  expect(sauvegarderJour(ctx)).toEqual([])
  client(ctx, { nom: 'Après' })
  const [s] = listerSauvegardes(ctx)
  restaurer(ctx, s!.chemin)
  const relu = ouvrir(ctx.dossier, () => AUJOURDHUI)
  expect(listerClients(relu).map((c) => c.nom)).toEqual(['Avant'])
  // L'état d'avant la restauration est gardé aussi.
  expect(listerSauvegardes(relu)).toHaveLength(2)
  relu.base.fermer()
})

test('une sauvegarde abîmée est refusée et les données restent intactes', () => {
  const ctx = contexte()
  client(ctx)
  sauvegarderJour(ctx)
  const [s] = listerSauvegardes(ctx)
  writeFileSync(s!.chemin, 'abîmé')
  expect(() => restaurer(ctx, s!.chemin)).toThrow(/illisible/)
  expect(() => restaurer(ctx, join(ctx.dossier, 'gestion.sqlite'))).toThrow(/pas une sauvegarde/)
  expect(listerClients(ctx)).toHaveLength(1)
})

test('garde 30 jours et la première de chaque mois', () => {
  const ctx = contexte()
  let jour = ''
  ctx.aujourdhui = () => jour
  for (const mois of ['09', '10', '11']) for (let j = 1; j <= 28; j++) {
    jour = `2026-${mois}-${String(j).padStart(2, '0')}`
    // Le tri ne lit que les noms : une vraie sauvegarde par semaine suffit, 84 prendraient trop de temps sous Windows.
    if (j % 7 === 0) sauvegarderJour(ctx)
    else {
      mkdirSync(join(ctx.dossier, 'sauvegardes'), { recursive: true })
      writeFileSync(join(ctx.dossier, 'sauvegardes', `gestion_${jour}.sqlite`), '')
    }
  }
  const noms = readdirSync(join(ctx.dossier, 'sauvegardes')).sort()
  expect(noms).toHaveLength(32)
  expect(noms.slice(0, 3)).toEqual(['gestion_2026-09-01.sqlite', 'gestion_2026-10-01.sqlite', 'gestion_2026-10-27.sqlite'])
})

test('copie externe avec les PDF, et disque débranché signalé sans blocage', async () => {
  const ctx = contexte()
  const externe = dossierTemporaire()
  const p = projet(ctx, client(ctx).id)
  heure(ctx, { projetId: p.id, heuresC: 1000 })
  await emettre(ctx, creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true }).id)
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, sauvegarde: externe } })
  expect(sauvegarderJour(ctx)).toEqual([])
  expect(readdirSync(join(externe, 'Sauvegarde Soft Gestion', 'factures', '2026'))).toHaveLength(1)
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, sauvegarde: join(externe, 'absent') } })
  expect(sauvegarderJour(ctx).join()).toMatch(/introuvable/)
  expect(listerSauvegardes(ctx)).toHaveLength(1)
})

describe('dossier de sauvegarde choisi', () => {
  const SOUS = 'Sauvegarde Soft Gestion'
  const rouvrir = (dossier: string, essai?: string) => {
    const ctx = ouvrir(dossier, () => AUJOURDHUI, essai)
    onTestFinished(() => { if (ctx.base.db.isOpen) ctx.base.fermer() })
    return ctx
  }
  const facture = async (ctx: Contexte) => {
    const p = projet(ctx, client(ctx).id)
    heure(ctx, { projetId: p.id, heuresC: 1000 })
    return emettre(ctx, creerPiece(ctx, { type: 'FF', projetId: p.id, inclureHeures: true }).id)
  }

  test('dit quand la dernière sauvegarde a réussi, ou pourquoi elle a échoué', () => {
    const ctx = contexte()
    expect(etatSauvegarde(ctx)).toEqual({ dossier: '', reussie: null, echec: null })
    const dossier = join(dossierTemporaire(), 'kDrive')
    mkdirSync(dossier)
    choisirDossierSauvegarde(ctx, dossier)
    expect(sauvegarderJour(ctx)).toEqual([])
    const { reussie } = etatSauvegarde(ctx)
    expect(reussie).toMatch(/^\d{4}-/)
    renameSync(dossier, `${dossier} absent`)
    expect(sauvegarderJour(ctx).join()).toMatch(/introuvable/)
    expect(etatSauvegarde(ctx)).toMatchObject({ reussie, echec: { message: expect.stringMatching(/introuvable/) } })
    renameSync(`${dossier} absent`, dossier)
    expect(sauvegarderJour(ctx)).toEqual([])
    expect(etatSauvegarde(ctx).echec).toBeNull()
    expect(() => choisirDossierSauvegarde(ctx, join(ctx.dossier, 'sauvegardes'))).toThrow(/déjà les données/)
  })

  test('sur un nouvel ordinateur, tout revient avec les PDF, et la sauvegarde continue', async () => {
    const ancien = contexte()
    const kDrive = dossierTemporaire()
    enregistrerReglages(ancien, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, sauvegarde: kDrive } })
    const f = await facture(ancien)
    const pdf = readFileSync(cheminPdf(ancien, f.id))
    sauvegarderJour(ancien)
    // L'ancien chemin n'existe pas sur le nouvel ordinateur.
    const ailleurs = join(dossierTemporaire(), 'kDrive')
    cpSync(kDrive, ailleurs, { recursive: true })
    rmSync(kDrive, { recursive: true })

    // Le dossier est choisi avant de recharger : la sauvegarde du jour de l'ancien ordinateur ne doit pas être remplacée.
    const neuf = rouvrir(join(dossierTemporaire(), 'donnees'))
    choisirDossierSauvegarde(neuf, join(ailleurs, SOUS))
    expect(sauvegarderJour(neuf)).toEqual([])
    const liste = listerSauvegardes(neuf).filter((s) => s.lieu === 'dossier')
    expect(liste).toHaveLength(2)
    const pleine = liste.find((s) => /_\d{6}\.sqlite$/.test(s.chemin))!
    expect(restaurer(neuf, pleine.chemin)).toBe(0)
    const relu = rouvrir(neuf.dossier)
    expect(readFileSync(cheminPdf(relu, f.id)).equals(pdf)).toBe(true)
    expect(lireReglages(relu).dossiers.sauvegarde).toBe(ailleurs)
    expect(sauvegarderJour(relu)).toEqual([])
    // Rien n'a disparu du dossier : l'ancien ordinateur, le nouveau encore vide, et l'état repris.
    expect(listerSauvegardes(relu).filter((s) => s.lieu === 'dossier')).toHaveLength(3)
  })

  test('un fichier choisi à la main suffit, et le dossier d’où il vient sert ensuite', () => {
    const ancien = contexte()
    const kDrive = join(dossierTemporaire(), 'kDrive')
    mkdirSync(kDrive)
    client(ancien, { nom: 'Repris' })
    choisirDossierSauvegarde(ancien, kDrive)
    sauvegarderJour(ancien)
    renameSync(kDrive, `${kDrive} 2`)
    const neuf = rouvrir(join(dossierTemporaire(), 'donnees'))
    restaurer(neuf, join(`${kDrive} 2`, SOUS, `gestion_${AUJOURDHUI}.sqlite`))
    const relu = rouvrir(neuf.dossier)
    expect(listerClients(relu).map((c) => c.nom)).toEqual(['Repris'])
    expect(lireReglages(relu).dossiers.sauvegarde).toBe(`${kDrive} 2`)
  })

  test('un PDF différent du même nom est mis de côté, et un PDF absent est compté', async () => {
    const ctx = contexte()
    const kDrive = dossierTemporaire()
    const f = await facture(ctx)
    choisirDossierSauvegarde(ctx, kDrive)
    sauvegarderJour(ctx)
    const local = cheminPdf(ctx, f.id)
    const bon = readFileSync(local)
    writeFileSync(local, Buffer.alloc(bon.length, 'x'))
    const copie = listerSauvegardes(ctx).find((s) => s.lieu === 'dossier')!.chemin
    expect(restaurer(ctx, copie)).toBe(0)
    expect(readFileSync(local).equals(bon)).toBe(true)
    expect(readFileSync(local.replace(/\.pdf$/, ' (ancien).pdf'), 'utf8')).toMatch(/^x+$/)

    rmSync(join(kDrive, SOUS, 'factures'), { recursive: true })
    expect(restaurer(rouvrir(join(dossierTemporaire(), 'donnees')), copie)).toBe(1)
  })

  test('revenir en arrière garde le dossier choisi et l’état remplacé', () => {
    const ctx = contexte()
    sauvegarderJour(ctx)
    const kDrive = dossierTemporaire()
    choisirDossierSauvegarde(ctx, kDrive)
    client(ctx, { nom: 'Après' })
    restaurer(ctx, listerSauvegardes(ctx).find((s) => s.lieu === 'ordinateur')!.chemin)
    const relu = rouvrir(ctx.dossier)
    expect(listerClients(relu)).toEqual([])
    expect(lireReglages(relu).dossiers.sauvegarde).toBe(kDrive)
  })

  test('un essai ne se mélange pas aux vraies sauvegardes', () => {
    const ctx = contexte()
    const kDrive = dossierTemporaire()
    choisirDossierSauvegarde(ctx, kDrive)
    client(ctx, { nom: 'Vrai' })
    sauvegarderJour(ctx)
    const essai = join(dossierTemporaire(), 'test')
    // Un essai partait d'une copie des vraies données.
    mkdirSync(join(essai, 'Données'), { recursive: true })
    copyFileSync(listerSauvegardes(ctx)[0]!.chemin, join(essai, 'Données', 'gestion.sqlite'))
    const e = ouvrirEssai(essai, () => AUJOURDHUI)
    onTestFinished(() => { if (e.base.db.isOpen) e.base.fermer() })
    // Le dossier du vrai travail ne sert pas pendant l'essai, tant qu'il n'y est pas choisi.
    expect(lireReglages(e).dossiers.sauvegarde).toBe('')
    choisirDossierSauvegarde(e, kDrive)
    enregistrerReglages(e, lireReglages(e))
    client(e, { nom: 'Essai' })
    expect(sauvegarderJour(e)).toEqual([])
    expect(readdirSync(kDrive).sort()).toEqual([SOUS, `${SOUS} (essai)`])
    expect(listerSauvegardes(e).filter((s) => s.lieu === 'dossier').map((s) => s.essai)).toEqual([true, false])
    expect(listerSauvegardes(ctx).filter((s) => s.lieu === 'dossier')).toHaveLength(1)
  })

  test('refuse un autre fichier SQLite sans toucher à rien', () => {
    const ctx = contexte()
    client(ctx)
    const autre = join(dossierTemporaire(), 'autre.sqlite')
    const base = new Base(autre)
    base.db.exec('CREATE TABLE x (a); PRAGMA user_version = 1')
    base.fermer()
    expect(() => restaurer(ctx, autre)).toThrow(/pas une sauvegarde/)
    expect(listerClients(ctx)).toHaveLength(1)
    expect(readdirSync(ctx.dossier).filter((n) => n.includes('restauration'))).toEqual([])
  })
})

test('refuse des données plus récentes que le logiciel', () => {
  const ctx = contexte()
  ctx.base.db.exec('PRAGMA user_version = 999')
  expect(() => ouvrir(ctx.dossier)).toThrow(/plus récente/)
  expect(existsSync(join(ctx.dossier, NOM_BASE))).toBe(true)
  ctx.base.db.exec('PRAGMA user_version = 1')
})

test('réglages : ceux qui manquent prennent leur valeur de départ', () => {
  const ctx = contexte()
  ctx.base.executer("UPDATE reglages SET valeur = '{\"delaiJours\":10}' WHERE cle = 'facturation'")
  expect(lireReglages(ctx).facturation).toMatchObject({ delaiJours: 10, uniteHeures: 'hr' })
})

test('accueil et Excel de secours', async () => {
  const ctx = contexte()
  const p = projet(ctx, client(ctx).id)
  heure(ctx, { projetId: p.id, date: '2026-12-21', heuresC: 5250, heuresNc: 500 })
  const f = await emettre(ctx, creerPiece(ctx, { type: 'DA', projetId: p.id, base: { sorte: 'heures', etapes: [null] } }).id)
  enregistrerPaiement(ctx, { pieceId: f.id, date: AUJOURDHUI, montant: 20000, note: '' })
  heure(ctx, { projetId: p.id, date: '2026-12-22', heuresC: 1000 })
  const a = lireAccueil(ctx)
  expect(a).toMatchObject({ factureAnnee: 52500, encaisseAnnee: 20000, heuresSemaine: { heuresC: 6250, heuresNc: 500 } })
  expect(a.ouvertes.map((x) => x.soldeCents)).toEqual([32500])
  expect(a.aFacturer.map((x) => x.aFacturerCents)).toEqual([10000])

  const dossier = dossierTemporaire()
  await ecrireExcelSecours(ctx, dossier)
  await ecrireExcelSecours(ctx, dossier)
  expect(readdirSync(dossier)).toEqual([NOM_EXCEL])
})
