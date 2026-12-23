// Relance les tests de calculs, PDF et données avec le Node et le SQLite d'Electron, ceux du logiciel installé.
import { spawnSync } from 'node:child_process'
import electron from 'electron'

const { status } = spawnSync(electron, ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)], {
  stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AVEC_ELECTRON: '1' },
})
process.exit(status ?? 1)
