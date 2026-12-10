import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{js,jsx}'],
      exclude: ['src/main.jsx', 'src/test/**'],
      reporter: ['text-summary', 'lcov', 'json-summary'],
      // Floor a little below the current numbers (~91% lines, ~79% branches). Raise as coverage grows.
      thresholds: { lines: 85, statements: 85, functions: 80, branches: 70 }
    }
  }
})
