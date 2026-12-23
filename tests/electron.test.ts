import { expect, test } from 'vitest'

// Sans ce contrôle, `npm run test:electron` pourrait passer avec le Node habituel sans que rien ne le dise.
test.runIf(process.env.AVEC_ELECTRON)('les tests tournent avec Electron', () => {
  expect(process.versions.electron).toBeDefined()
})
