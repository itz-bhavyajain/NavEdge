import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function swBuildVersionPlugin(): Plugin {
  const buildVersion = `suzuki-edge-plus-${Date.now()}`;
  return {
    name: 'sw-build-version',
    apply: 'build',
    closeBundle() {
      const distSw = path.resolve(__dirname, 'dist', 'sw.js');
      if (fs.existsSync(distSw)) {
        const src = fs.readFileSync(distSw, 'utf8');
        fs.writeFileSync(distSw, src.replace(/__BUILD_VERSION__/g, buildVersion), 'utf8');
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), swBuildVersionPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'mediapipe-vendor': ['@mediapipe/tasks-vision', '@mediapipe/tasks-audio'],
          'lucide-vendor': ['lucide-react'],
        },
      },
    },
  },
  server: {
    port: 5173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    port: 4173,
  },
});
