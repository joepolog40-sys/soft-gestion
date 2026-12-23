// Fige la structure actuelle des données : à lancer une fois après avoir ajouté une migration.
import { spawnSync } from 'node:child_process'

const { status } = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'tests/anciennes.test.ts', '-t', 'fige la structure'], {
  stdio: 'inherit', env: { ...process.env, FIGER: '1' },
})
process.exit(status ?? 1)
