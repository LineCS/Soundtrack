import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2020' },
  server: {
    // Lokal udvikling mod PostgREST uden Supabase' /rest/v1-præfiks (se tests/local-db.sh)
    proxy: { '/rest/v1': { target: 'http://127.0.0.1:54321', rewrite: (p) => p.replace(/^\/rest\/v1/, '') } },
  },
  preview: { proxy: { '/rest/v1': { target: 'http://127.0.0.1:54321', rewrite: (p) => p.replace(/^\/rest\/v1/, '') } } },
})
