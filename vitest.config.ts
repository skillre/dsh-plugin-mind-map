import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    // The component tests need a DOM; the Host and model tests do not care.
    environment: 'jsdom',
    include: ['tests/**/*.spec.{ts,tsx}'],
  },
})
