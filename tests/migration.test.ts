import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { ProjetSaisi } from '../src/commun/types'
import { creerApi } from '../src/noyau/api'
import type { Contexte } from '../src/noyau/base'
import { refaireCopies } from '../src/noyau/copies'
import { creerDevis, emettreDevis, enregistrerDevis } from '../src/noyau/devis'
import { problemesDossiers, proposerDossierProjet, relierDossiers } from '../src/noyau/dossiers'
import { ecrireExcelSecours } from '../src/noyau/excel'
import { copiesEnAttente, noterAttente, ranger } from '../src/noyau/fichiers'
import { creerPiece, emettrePiece } from '../src/noyau/pieces'
import { lireProjetDetail } from '../src/noyau/projets'
import { lireReglages } from '../src/noyau/reglages'
import { client, contexte, dossierTemporaire, heure, projet } from './aide'

// Passage à un dossier principal tout neuf, avec une copie des projets en cours, et copies de PDF qui échouent.

const choisirRacine = (ctx: Contexte, racine: string) => {
  const r = lireReglages(ctx)
  return creerApi(ctx).ecriture.enregistrerReglages({ ...r, dossiers: { ...r.dossiers, racine } })
}
const dossier = (...morceaux: string[]) => { const d = join(...morceaux); mkdirSync(d, { recursive: true }); return d }
const lister = (d: string) => readdirSync(d, { recursive: true, withFileTypes: true }).map((e) => join(e.parentPath, e.name)).sort()

async function emettreAcompte(ctx: Contexte, projetId: number) {
  return emettrePiece(ctx, creerPiece(ctx, { type: 'DA', projetId, base: { sorte: 'montant', montant: 10000, description: 'Acompte' } }).id)
}

describe('reconnaître un dossier déjà là', () => {
  /** Dossier proposé pour un projet de « Nom Collé SA », dans une racine qui contient ces dossiers. */
  function trouve(dossiers: string[], plus: Partial<ProjetSaisi> = {}, nom = 'Nom Collé SA', avant?: (ctx: Contexte, racine: string, clientId: number) => void) {
    const ctx = contexte()
    const racine = dossierTemporaire()
    for (const d of dossiers) dossier(racine, ...d.split('/'))
    choisirRacine(ctx, racine)
    const c = client(ctx, { nom, code: '' })
    avant?.(ctx, racine, c.id)
    const p = projet(ctx, c.id, { numero: '45612', clientFinal: 'Famille Test', lieu: 'Bulle', objet: 'Armoire', ...plus })
    const d = proposerDossierProjet(ctx, c, p)!
    return { existe: d.existe, chemin: d.chemin.slice(racine.length + 1).replaceAll('\\', '/') }
  }

  test.each([
    ['libellé exact', '01_Nom Collé SA/45612 Famille Test - Bulle - Armoire'],
    ['entreprise en un mot, sans SA', '01_NomColle/45612 Famille Test - Bulle - Armoire'],
    ['numéro suivi d’un trait bas', '01_NomCollé/45612_Famille Test_Armoire'],
    ['tirets et accents différents', '01_NOM-COLLE/45612 - Famille Test - Bulle - Armoire_F'],
    ['deux chiffres inversés, même libellé', '01_NomCollé/45162 Famille Test - Bulle - Armoire'],
    ['sous une autre entreprise, avec un mot en commun', '01_Autre Maison/45612 Armoire'],
  ])('%s', (_, chemin) => {
    expect(trouve([chemin])).toEqual({ existe: true, chemin })
  })

  test.each([
    ['un autre numéro et un autre libellé', ['01_NomCollé/45162 Famille Autre - Cuisine']],
    ['un numéro plus long', ['01_NomCollé/456123 Famille Test - Bulle - Armoire']],
    ['un sous-numéro', ['01_NomCollé/45612-2 Famille Autre']],
    ['le même numéro ailleurs, sans rien en commun', ['01_NomCollé', '01_Autre Maison/45612 Escalier']],
    ['deux dossiers possibles', ['01_NomCollé/45612 plans', '01_NomCollé/45612 photos']],
  ])('ne confond pas avec %s', (_, dossiers) => {
    expect(trouve(dossiers)).toEqual({ existe: false, chemin: '01_NomCollé/45612 Famille Test - Bulle - Armoire' })
  })

  test('un numéro inversé qui est celui d’un autre projet n’est pas pris', () => {
    const autre = '01_NomCollé/45162 Famille Test - Bulle - Armoire'
    expect(trouve([autre], {}, undefined, (ctx, _, clientId) => { projet(ctx, clientId, { numero: '45162' }) }).existe).toBe(false)
    expect(trouve([autre], {}, undefined, (ctx, racine, clientId) => { projet(ctx, clientId, { numero: '777', dossier: join(racine, ...autre.split('/')) }) }).existe).toBe(false)
  })

  test('deux entreprises au nom proche : aucune n’est choisie au hasard', () => {
    expect(trouve(['01_Nom-Collé', '01_NomColle']).chemin).toBe('01_Nom Collé SA/45612 Famille Test - Bulle - Armoire')
  })
})

describe('changer de dossier principal', () => {
  /** Une ancienne racine avec deux projets, la comptabilité et l'Excel, et une neuve avec la copie du premier seulement. */
  function depart() {
    const ctx = contexte()
    const base = dossierTemporaire()
    const ancienne = dossier(base, 'Ancien')
    dossier(ancienne, '10_Comptabilité')
    const excel = dossier(ancienne, 'Secours')
    choisirRacine(ctx, ancienne)
    const r = lireReglages(ctx)
    creerApi(ctx).ecriture.enregistrerReglages({ ...r, dossiers: { ...r.dossiers, comptabilite: join(ancienne, '10_Comptabilité'), excel } })
    const c = client(ctx)
    const enCours = projet(ctx, c.id, { numero: '45612', creerDossier: true })
    const fini = projet(ctx, c.id, { numero: '30001', objet: 'Porte', creerDossier: true, archive: true })
    writeFileSync(join(enCours.dossier, '01_Offres', 'offre.txt'), 'offre')
    const neuve = dossier(base, 'Neuf')
    dossier(neuve, '10_Comptabilité')
    cpSync(enCours.dossier, join(neuve, '01_MenuiserieInventée', '45162 Famille Dupont-Test - Bulle - Cuisine'), { recursive: true })
    return { ctx, base, ancienne, neuve, enCours, fini }
  }

  test('les projets copiés sont reliés, rien n’est créé ni touché, et la suite va dans le nouveau', async () => {
    const { ctx, ancienne, neuve, enCours, fini } = depart()
    const avant = lister(neuve)
    const archive = lister(ancienne)
    choisirRacine(ctx, neuve)
    const lie = lireProjetDetail(ctx, enCours.id).dossier
    expect(lie).toBe(join(neuve, '01_MenuiserieInventée', '45162 Famille Dupont-Test - Bulle - Cuisine'))
    expect(lireProjetDetail(ctx, fini.id).dossier).toBe(fini.dossier)
    expect(lireReglages(ctx).dossiers).toMatchObject({ comptabilite: join(neuve, '10_Comptabilité'), excel: '' })
    expect(lister(neuve)).toEqual(avant)
    expect(problemesDossiers(ctx)).toEqual([])

    expect((await emettreAcompte(ctx, enCours.id)).avertissements).toEqual([])
    expect(readdirSync(join(lie, 'F40'))).toEqual(['DA1_F40.pdf'])
    expect(readdirSync(join(neuve, '10_Comptabilité', '2026'))).toHaveLength(1)
    expect(lister(ancienne)).toEqual(archive)
    // Un nouveau projet du même client va à côté, pas dans un deuxième dossier d'entreprise.
    expect(dirname(projet(ctx, enCours.clientId, { numero: '50000', objet: 'Table', creerDossier: true }).dossier)).toBe(dirname(lie))
    expect(readdirSync(neuve).sort()).toEqual(['01_MenuiserieInventée', '10_Comptabilité'])
  })

  test('même résultat si l’ancien dossier est renommé avant le changement', async () => {
    const { ctx, base, ancienne, neuve, enCours } = depart()
    renameSync(ancienne, join(base, 'Archive'))
    expect(problemesDossiers(ctx).join()).toMatch(/introuvable/)
    choisirRacine(ctx, neuve)
    expect(lireProjetDetail(ctx, enCours.id).dossier.startsWith(neuve)).toBe(true)
    expect((await emettreAcompte(ctx, enCours.id)).avertissements).toEqual([])
    expect(existsSync(ancienne)).toBe(false)
  })

  test('un projet se relie à la main à n’importe quel dossier, et ce choix reste', async () => {
    const { ctx, neuve, enCours } = depart()
    const choisi = dossier(neuve, '01_Tout autre nom', 'Chantier sans numéro')
    choisirRacine(ctx, neuve)
    const { ecriture } = creerApi(ctx)
    ecriture.enregistrerProjet({ ...lireProjetDetail(ctx, enCours.id), dossier: choisi })
    relierDossiers(ctx)
    choisirRacine(ctx, neuve)
    expect(ecriture.trouverDossier(enCours.id)).toBe(choisi)
    await emettreAcompte(ctx, enCours.id)
    expect(readdirSync(choisi)).toEqual(['F40'])
    // Corriger ensuite le numéro du projet ne change pas son dossier.
    expect(ecriture.enregistrerProjet({ ...lireProjetDetail(ctx, enCours.id), numero: '45162' }).dossier).toBe(choisi)
  })

  test('un projet en cours resté dans l’ancien dossier est signalé', () => {
    const { ctx, enCours, neuve } = depart()
    projet(ctx, enCours.clientId, { numero: '60000', objet: 'Volets', creerDossier: true })
    choisirRacine(ctx, neuve)
    expect(problemesDossiers(ctx)).toEqual([expect.stringMatching(/ailleurs.*60000/)])
  })

  test('premier choix du dossier, avec des projets et des factures déjà dans le logiciel', async () => {
    const ctx = contexte()
    const p = projet(ctx, client(ctx).id)
    expect((await emettreAcompte(ctx, p.id)).avertissements).toEqual([])
    const racine = dossierTemporaire()
    dossier(racine, '10_Comptabilité')
    const sien = dossier(racine, '01_Menuiserie Inventée', '12345 Famille Dupont-Test - Bulle - Cuisine')
    choisirRacine(ctx, racine)
    expect(lireProjetDetail(ctx, p.id).dossier).toBe(sien)
    expect(readdirSync(join(sien, 'F40'))).toEqual(['DA1_F40.pdf'])
    expect(readdirSync(join(racine, '10_Comptabilité', '2026'))).toHaveLength(1)
    expect(copiesEnAttente(ctx)).toEqual([])
  })

  test('un dossier de projet renommé est retrouvé, sans en créer un deuxième', async () => {
    const ctx = contexte()
    choisirRacine(ctx, dossierTemporaire())
    const p = projet(ctx, client(ctx).id, { creerDossier: true })
    const renomme = join(dirname(p.dossier), '12345 Cuisine Dupont')
    renameSync(p.dossier, renomme)
    expect((await emettreAcompte(ctx, p.id)).avertissements).toEqual([])
    expect(readdirSync(dirname(renomme))).toEqual(['12345 Cuisine Dupont'])
    expect(readdirSync(renomme)).toContain('F40')
  })
})

describe('copies en attente', () => {
  test('dossier en ligne indisponible : la facture part, les copies suivent quand il revient, une seule fois', async () => {
    const ctx = contexte()
    const base = dossierTemporaire()
    const racine = dossier(base, 'En ligne')
    dossier(racine, '10_Comptabilité')
    choisirRacine(ctx, racine)
    const p = projet(ctx, client(ctx).id, { creerDossier: true })
    renameSync(racine, join(base, 'coupé'))
    const { piece, avertissements } = await emettreAcompte(ctx, p.id)
    expect(piece.statut).toBe('emise')
    expect(avertissements.join()).toMatch(/réessaiera/)
    refaireCopies(ctx)
    expect(existsSync(racine)).toBe(false)

    renameSync(join(base, 'coupé'), racine)
    expect(refaireCopies(ctx)).toEqual([])
    expect(readdirSync(join(p.dossier, 'F40'))).toEqual(['DA1_F40.pdf'])
    expect(readdirSync(join(racine, '10_Comptabilité', '2026'))).toHaveLength(1)
    // Coupure juste après l'émission : les copies déjà faites ne sont pas doublées.
    noterAttente(ctx, 'piece', piece.id, ['projet', 'comptabilite'])
    refaireCopies(ctx)
    expect(readdirSync(join(p.dossier, 'F40'))).toHaveLength(1)
    expect(readdirSync(join(racine, '10_Comptabilité', '2026'))).toHaveLength(1)
    expect(copiesEnAttente(ctx)).toEqual([])
  })

  test('un projet sans dossier est signalé, et retrouve ses PDF quand il en reçoit un', async () => {
    const ctx = contexte()
    choisirRacine(ctx, dossierTemporaire())
    const p = projet(ctx, client(ctx).id)
    const devis = creerDevis(ctx, { projetId: p.id })
    enregistrerDevis(ctx, devis.id, { ...devis, lignes: [{ type: 'ligne', description: 'Caisson', unite: 'pc', quantite: 1000, prix: 50000, choix: 'compris', retenu: false }] })
    expect((await emettreDevis(ctx, devis.id)).avertissements.join()).toMatch(/n'a pas de dossier/)
    expect((await emettreAcompte(ctx, p.id)).avertissements.join()).toMatch(/n'a pas de dossier/)
    expect(refaireCopies(ctx)).toEqual([])
    const { dossier: cree } = creerApi(ctx).ecriture.enregistrerProjet({ ...lireProjetDetail(ctx, p.id), creerDossier: true })
    expect(readdirSync(join(cree, 'F40'))).toEqual(['DA1_F40.pdf'])
    expect(readdirSync(join(cree, '01_Offres'))).toHaveLength(1)
  })

  test('un document disparu après un retour en arrière est oublié', () => {
    const ctx = contexte()
    noterAttente(ctx, 'piece', 999, ['projet'])
    expect(refaireCopies(ctx)).toEqual([])
    expect(copiesEnAttente(ctx)).toEqual([])
  })

  test('un autre fichier du même nom n’est jamais remplacé', () => {
    const d = dossierTemporaire()
    writeFileSync(join(d, 'a.pdf'), 'ancien')
    for (let i = 0; i < 2; i++) ranger(d, '', 'a.pdf', Buffer.from('nouveau'))
    expect(readdirSync(d).sort()).toEqual(['a (2).pdf', 'a.pdf'])
    expect(readFileSync(join(d, 'a.pdf'), 'utf8')).toBe('ancien')
  })
})

test('un dossier Excel disparu est signalé, pas recréé', async () => {
  const ctx = contexte()
  const excel = join(dossierTemporaire(), 'Secours')
  const r = lireReglages(ctx)
  creerApi(ctx).ecriture.enregistrerReglages({ ...r, dossiers: { ...r.dossiers, excel } })
  await expect(ecrireExcelSecours(ctx, dossierTemporaire())).rejects.toThrow(/introuvable/)
  expect(existsSync(excel)).toBe(false)
  expect(problemesDossiers(ctx).join()).toMatch(/Excel/)
})

test('des noms très longs, avec accents, donnent des fichiers lisibles dans le bon dossier', async () => {
  const ctx = contexte()
  // Plus long que les 260 caractères que Windows accepte d'habitude.
  const racine = dossier(dossierTemporaire(), 'Synchronisé avec le bureau '.repeat(4).trim(), 'Dossiers de l’entreprise '.repeat(4).trim())
  dossier(racine, '10_Comptabilité')
  choisirRacine(ctx, racine)
  const long = 'Établissement de la Forêt-Noire & Fils à Château-d’Œx '.repeat(5)
  const c = client(ctx, { nom: long, code: '' })
  const p = projet(ctx, c.id, { clientFinal: long, objet: long, creerDossier: true })
  heure(ctx, { projetId: p.id, heuresC: 1000 })
  const { piece, avertissements } = await emettreAcompte(ctx, p.id)
  expect(avertissements).toEqual([])
  expect(p.dossier.length).toBeGreaterThan(260)
  expect(readFileSync(join(p.dossier, 'F40', 'DA1_F40.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  expect(readdirSync(join(racine, '10_Comptabilité', '2026'))).toHaveLength(1)
  expect(piece.statut).toBe('emise')
})
