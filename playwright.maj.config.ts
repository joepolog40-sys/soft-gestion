import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: 'tests/maj', workers: 1, reporter: 'list', use: { trace: 'off' } })
