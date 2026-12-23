import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import type { Contexte } from '../src/noyau/base'
import { proposerDossierClient } from '../src/noyau/dossiers'
import { creerPiece, emettrePiece } from '../src/noyau/pieces'
import { enregistrerProjet } from '../src/noyau/projets'
import { enregistrerReglages, lireReglages } from '../src/noyau/reglages'
import { REGLAGES_TEST, client, contexte, dossierTemporaire, heure, projet } from './aide'

const NOM = '12345 Famille Dupont-Test - Bulle - Cuisine'

function avecRacine(ctx: Contexte, racine = dossierTemporaire()): string {
  enregistrerReglages(ctx, { ...REGLAGES_TEST, dossiers: { ...REGLAGES_TEST.dossiers, racine } })
  return racine
}

/** Tout le contenu d'un dossier, avec le texte des fichiers : sert à vérifier que rien n'a bougé. */
function contenu(dossier: string): string[] {
  return readdirSync(dossier, { recursive: true, withFileTypes: true })
    .map((e) => { const c = join(e.parentPath, e.name); return e.isDirectory() ? `${c}/` : `${c}=${readFileSync(c, 'utf8')}` }).sort()
}

test('sans dossier racine, ou sans le demander, rien n’est créé', () => {
  const ctx = contexte()
  expect(projet(ctx, client(ctx, { creerDossier: 'entreprise' }).id, { creerDossier: true }).dossier).toBe('')
  const racine = avecRacine(ctx)
  expect(projet(ctx, client(ctx).id).dossier).toBe('')
  expect(readdirSync(racine)).toEqual([])
})

test('un client crée son dossier selon sa sorte', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  client(ctx, { nom: 'Entreprise Test SA', creerDossier: 'entreprise' })
  client(ctx, { nom: 'Jeanne Fictive', creerDossier: 'particulier' })
  expect(readdirSync(racine).sort()).toEqual(['01_Entreprise Test SA', '01_Particuliers'])
  expect(readdirSync(join(racine, '01_Particuliers'))).toEqual(['Jeanne Fictive'])
})

test('un projet technique crée son dossier et ses sous-dossiers chez l’entreprise', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  const p = projet(ctx, client(ctx).id, { creerDossier: true })
  expect(p.dossier).toBe(join(racine, '01_Menuiserie Inventée SA', NOM))
  expect(readdirSync(p.dossier)).toHaveLength(14)
  expect(readdirSync(p.dossier)).toContain('01_Offres')
})

test('menuiserie chez le particulier, certificat dans 00_CECB', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  const c = client(ctx, { nom: 'Jeanne Fictive' })
  expect(projet(ctx, c.id, { type: 'menuiserie', creerDossier: true }).dossier).toBe(join(racine, '01_Particuliers', 'Jeanne Fictive'))
  expect(projet(ctx, c.id, { type: 'cecb', creerDossier: true }).dossier).toBe(join(racine, '00_CECB', '12345'))
})

test('les dossiers déjà là sont repris sans rien y changer', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  const ancien = join(racine, '01_INV', '12345_ancien libellé_F')
  mkdirSync(ancien, { recursive: true })
  writeFileSync(join(ancien, 'plan.txt'), 'plan')
  mkdirSync(join(racine, '00_CECB', '123 F'), { recursive: true })
  const depart = contenu(racine)
  // Le dossier de l'entreprise porte son code court, celui du projet commence par son numéro.
  const c = client(ctx)
  expect(projet(ctx, c.id, { creerDossier: true }).dossier).toBe(ancien)
  expect(projet(ctx, c.id, { type: 'cecb', numero: '123', creerDossier: true }).dossier).toBe(join(racine, '00_CECB', '123 F'))
  expect(contenu(racine)).toEqual(depart)
})

test('le dossier d’une entreprise est retrouvé par ses projets, même nommé autrement', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  mkdirSync(join(racine, 'Abrégé', '999 ancien'), { recursive: true })
  const c = client(ctx)
  projet(ctx, c.id, { dossier: join(racine, 'Abrégé', '999 ancien') })
  expect(projet(ctx, c.id, { creerDossier: true }).dossier).toBe(join(racine, 'Abrégé', NOM))
  expect(proposerDossierClient(ctx, c, 'entreprise')).toEqual({ chemin: join(racine, 'Abrégé'), existe: true })
})

test('un dossier impossible à créer n’empêche pas d’enregistrer', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx, join(dossierTemporaire(), 'débranché'))
  const p = projet(ctx, client(ctx).id, { creerDossier: true })
  expect(p.avertissement).toMatch(/racine est introuvable/)
  expect(p.dossier).toBe('')
  expect(existsSync(racine)).toBe(false)
  // Un fichier à la place du dossier reste intact.
  const autre = avecRacine(ctx)
  writeFileSync(join(autre, '01_Menuiserie Inventée SA'), 'fichier')
  expect(projet(ctx, p.clientId, { creerDossier: true }).avertissement).toMatch(/pas pu être créé/)
  expect(readFileSync(join(autre, '01_Menuiserie Inventée SA'), 'utf8')).toBe('fichier')
})

test('les noms refusés par Windows sont corrigés et ne sortent pas de la racine', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  client(ctx, { nom: '../..', creerDossier: 'entreprise' })
  client(ctx, { nom: 'CON', creerDossier: 'particulier' })
  expect(readdirSync(racine).sort()).toEqual(['01_..-', '01_Particuliers'])
  expect(readdirSync(join(racine, '01_Particuliers'))).toEqual(['_CON'])
})

test('le dossier se crée aussi plus tard, sur un projet existant', () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  const p = projet(ctx, client(ctx).id)
  expect(enregistrerProjet(ctx, { ...p, creerDossier: true }).dossier).toBe(join(racine, '01_Menuiserie Inventée SA', NOM))
})

test('factures rangées avec le projet, les certificats et la comptabilité', async () => {
  const ctx = contexte()
  const racine = avecRacine(ctx)
  mkdirSync(join(racine, '10_Comptabilité'))
  const c = client(ctx)
  const p = projet(ctx, c.id, { creerDossier: true })
  const certificat = projet(ctx, c.id, { type: 'cecb', numero: '7', creerDossier: true })
  const emettreFinale = async (projetId: number) => {
    heure(ctx, { projetId, heuresC: 1000 })
    expect((await emettrePiece(ctx, creerPiece(ctx, { type: 'FF', projetId, inclureHeures: true }).id)).avertissements).toEqual([])
  }
  await emettreFinale(p.id)
  await emettreFinale(certificat.id)
  expect(readdirSync(join(p.dossier, 'F40'))).toEqual(['FF_F40.pdf'])
  expect(readdirSync(join(racine, '00_CECB', 'F41'))).toEqual(['FF_F41.pdf'])
  expect(readdirSync(join(racine, '10_Comptabilité', '2026'))).toHaveLength(2)
  expect(lireReglages(ctx).dossiers.comptabilite).toBe('')
})
