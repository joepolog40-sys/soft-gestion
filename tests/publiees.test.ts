import { execFileSync } from 'node:child_process'
import { transformSync } from 'esbuild'
import { describe, expect, test } from 'vitest'
import { MIGRATIONS } from '../src/noyau/migrations'

// Un logiciel installé retient seulement le numéro de sa structure. Si une étape déjà publiée changeait, ou si une
// nouvelle se glissait avant elle, il la croirait faite et la sauterait. Ce qui est publié est donc relu dans Git.
// Si un test échoue ici : remettre l'étape publiée telle quelle, et mettre le changement dans une nouvelle, à la fin.

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })

function versionsPubliees(): string[] {
  try { return git('tag', '--list', 'v*', '--sort=version:refname').split('\n').filter(Boolean) } catch { return [] }
}

function migrationsDe(version: string): string[] {
  const { code } = transformSync(git('show', `${version}:src/noyau/migrations.ts`), { loader: 'ts', format: 'cjs' })
  const module = { exports: {} as { MIGRATIONS: string[] } }
  new Function('module', 'exports', code)(module, module.exports)
  return [...module.exports.MIGRATIONS]
}

const PUBLIEES = versionsPubliees()

// Sur GitHub, ce contrôle ne doit jamais être passé en silence.
test.runIf(process.env.CI)('les versions publiées sont là pour comparer', () => {
  expect(PUBLIEES, 'Récupérer les tags : « fetch-depth: 0 » dans le workflow').not.toEqual([])
})

describe.each(PUBLIEES)('depuis la version publiée %s', (version) => {
  test('ses étapes de structure sont toujours les premières, inchangées', () => {
    const anciennes = migrationsDe(version)
    expect(anciennes.length).toBeGreaterThan(0)
    expect(MIGRATIONS.slice(0, anciennes.length)).toEqual(anciennes)
  })

  test('ses bases d’exemple n’ont pas changé', () => {
    // Vide : aucun fichier modifié ni supprimé depuis. En ajouter est permis.
    expect(git('diff', '--name-only', '--diff-filter=a', version, '--', 'tests/structures')).toBe('')
  })
})
