import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: {
        main: 'index.html',
        en: 'en/index.html',
        anleitung: 'anleitung/index.html',
        vorlagen: 'vorlagen/index.html',
      },
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three')) return 'three';
          if (
            id.includes('node_modules/clipper-lib') ||
            id.includes('node_modules/earcut') ||
            id.includes('node_modules/opentype.js') ||
            id.includes('node_modules/jszip')
          ) {
            return 'cad-kernel';
          }
          if (id.includes('node_modules/react')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/lucide-react')) return 'icons';
          return undefined;
        },
      },
    },
  },
});
