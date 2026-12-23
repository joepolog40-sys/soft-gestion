import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/ecran',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  use: { trace: 'off' },
})
