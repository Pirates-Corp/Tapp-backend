import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { globalSetup: './tests/mongo.ts', setupFiles: './tests/setup.ts', testTimeout: 20000, hookTimeout: 60000 },
})
