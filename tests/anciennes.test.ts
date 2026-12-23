import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { describe, expect, onTestFinished, test } from 'vitest'
import { Base, type Contexte } from '../src/noyau/base'
import { ouvrir } from '../src/noyau/index'
import { MIGRATIONS } from '../src/noyau/migrations'
import { creerPiece } from '../src/noyau/pieces'
import { choisirDossierSauvegarde, listerSauvegardes, restaurer, sauvegarderJour } from '../src/noyau/sauvegarde'
import { AUJOURDHUI, contexte, dossierTemporaire, emettre } from './aide'
import { DOSSIER, figer, importer, lire, relever } from './figer'

// La structure peut changer, mais une sauvegarde de n'importe quelle version passée doit toujours se recharger,
// complète et juste. Si un test échoue ici, c'est la migration qu'il faut corriger, jamais les fichiers de `structures`.

const jour = () => AUJOURDHUI

function rouvrir(dossier: string): Contexte {
  const ctx = ouvrir(dossier, jour)
  onTestFinished(() => { if (ctx.base.db.isOpen) ctx.base.fermer() })
  return ctx
}

const structure = (base: Base) => Object.fromEntries(
  base.toutes<{ name: string; sql: string }>("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name").map((o) => [o.name, o.sql.replace(/\s+/g, ' ')]))

test.runIf(process.env.FIGER)('fige la structure actuelle', async () => {
  await figer(contexte())
})

const VERSIONS = MIGRATIONS.map((_, i) => i + 1)

test('chaque structure a sa sauvegarde d’exemple', () => {
  const manquantes = VERSIONS.filter((v) => !existsSync(join(DOSSIER, `v${v}.sql`)))
  expect(manquantes, 'Lancer « npm run figer-structure » et ajouter les deux fichiers créés').toEqual([])
})

describe.each(VERSIONS)('une sauvegarde de la structure %i', (version) => {
  /** Un dossier de sauvegarde, avec les PDF à côté. */
  function sauvegarde(): { chemin: string; attendu: Record<string, unknown> } {
    const { sql, attendu } = lire(version)
    const dossier = join(dossierTemporaire(), 'copie')
    mkdirSync(dossier)
    const chemin = join(dossier, 'gestion_2026-12-23.sqlite')
    importer(sql, chemin)
    const base = new Base(chemin)
    const pdf = ['pieces', ...(version >= 2 ? ['devis'] : [])].flatMap((t) => base.toutes<{ pdfFichier: string }>(`SELECT pdf_fichier FROM ${t} WHERE pdf_fichier IS NOT NULL`))
    base.db.exec('PRAGMA journal_mode = DELETE')
    base.fermer()
    for (const { pdfFichier } of pdf) {
      mkdirSync(join(dossier, dirname(pdfFichier)), { recursive: true })
      writeFileSync(join(dossier, pdfFichier), `%PDF ${basename(pdfFichier)}`)
    }
    return { chemin, attendu }
  }

  test('se recharge avec chaque fiche et chaque total', () => {
    const { chemin, attendu } = sauvegarde()
    const ctx = contexte()
    expect(restaurer(ctx, chemin)).toBe(0)
    const relu = rouvrir(ctx.dossier)
    // De nouvelles informations peuvent s'ajouter. Rien de ce qui existait ne manque ni ne change.
    const releve = relever(relu)
    for (const cle of Object.keys(attendu)) expect({ [cle]: releve[cle] }).toMatchObject({ [cle]: attendu[cle] })
    expect(relu.base.toutes('PRAGMA foreign_key_check')).toEqual([])
    // Même structure qu'une base neuve : une migration déjà publiée n'a pas été modifiée.
    expect(structure(relu.base)).toEqual(structure(contexte().base))
  })

  test('permet de continuer le travail, et se sauvegarde à nouveau', async () => {
    const { chemin } = sauvegarde()
    const ctx = contexte()
    restaurer(ctx, chemin)
    const relu = rouvrir(ctx.dossier)
    const projet = relu.base.une<{ id: number }>("SELECT id FROM projets WHERE mode = 'heures'")!
    expect((await emettre(relu, creerPiece(relu, { type: 'FF', projetId: projet.id, inclureHeures: true }).id)).statut).toBe('emise')
    choisirDossierSauvegarde(relu, dossierTemporaire())
    const avant = relever(relu)
    expect(sauvegarderJour(relu)).toEqual([])
    const autre = contexte()
    restaurer(autre, listerSauvegardes(relu).find((s) => s.lieu === 'dossier')!.chemin)
    expect(relever(rouvrir(autre.dossier))).toEqual(avant)
  })
})

// Pour vérifier ici une vraie sauvegarde, jamais dans GitHub : SAUVEGARDE=<fichier> npx vitest run tests/anciennes.test.ts
test.runIf(process.env.SAUVEGARDE)('une vraie sauvegarde se recharge à l’identique', () => {
  const chemin = process.env.SAUVEGARDE!
  const source = rouvrir(dossierTemporaire())
  expect(restaurer(source, chemin)).toBe(0)
  const premier = rouvrir(source.dossier)
  choisirDossierSauvegarde(premier, dossierTemporaire())
  const attendu = relever(premier)
  expect((attendu.clients as unknown[]).length).toBeGreaterThan(0)
  expect(sauvegarderJour(premier)).toEqual([])
  const neuf = rouvrir(dossierTemporaire())
  expect(restaurer(neuf, listerSauvegardes(premier).find((s) => s.lieu === 'dossier')!.chemin)).toBe(0)
  expect(relever(rouvrir(neuf.dossier))).toEqual(attendu)
})
