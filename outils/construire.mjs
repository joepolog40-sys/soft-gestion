// Construit le logiciel dans dist/ : la fenêtre avec Vite, la partie Windows avec esbuild.
import { rmSync } from 'node:fs'
import { build as esbuild } from 'esbuild'
import { build as vite } from 'vite'

rmSync('dist', { recursive: true, force: true })
await vite({ configFile: 'vite.config.mts' })
const commun = {
  bundle: true, platform: 'node', format: 'cjs', target: 'node24', sourcemap: true, logLevel: 'warning',
  // Ces modules lisent des fichiers à côté d'eux : ils restent dans node_modules.
  external: ['electron', 'electron-updater', 'pdfkit', 'swissqrbill', 'write-excel-file'],
}
await esbuild({ ...commun, entryPoints: ['src/bureau/main.ts'], outfile: 'dist/bureau/main.cjs' })
await esbuild({ ...commun, entryPoints: ['src/bureau/preload.ts'], outfile: 'dist/bureau/preload.cjs' })
