import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  publicDir: mode === 'portable' ? false : 'public',
  plugins: [
    {
      name: 'portable-entry',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          if (mode !== 'portable') return html
          return html.replace('/src/main.tsx', '/src/main-portable.tsx')
            .replace('<title>Web interface for CUPS</title>', '<title>CUPS Web UI Portable</title>')
            .replace(/<script src="\/theme-init.js"><\/script>/, '')
            .replace(/<link rel="icon"[^>]*>/, '')
        },
      },
    },
    react(),
    tailwindcss(),
  ],
  build: {
    outDir: mode === 'portable' ? '../internal/web/portable-dist' : '../internal/web/dist',
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:6310',
        changeOrigin: true,
      },
    },
  },
}))
