import { defineConfig } from 'vite';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gmBuildArtifacts } from '@gm/sdk/vite';

import { manifest } from './src/manifest.js';

export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    __SHUTTLE_ART__: existsSync(new URL('./public/assets/', import.meta.url)),
    __GM_BUILD__: JSON.stringify(mode === 'published' ? 'published' : mode === 'test' ? 'test' : 'draft'),
  },
  resolve: {
    // The pinned SDK's barrels also load Rapier and the texture transcoder. This build only uses the renderer and tier.
    alias: [
      // Keep the standalone chunk on the touch entry point of the pinned host.
      { find: /^@gm\/host$/, replacement: fileURLToPath(new URL('overlay.js', import.meta.resolve('@gm/host'))) },
      { find: /^@gm\/sdk\/three$/, replacement: fileURLToPath(new URL('renderer.js', import.meta.resolve('@gm/sdk/three'))) },
      { find: /^@gm\/sdk\/assets$/, replacement: fileURLToPath(new URL('tier.js', import.meta.resolve('@gm/sdk/assets'))) },
    ],
  },
  plugins: [
    gmBuildArtifacts({
      manifest,
      designDir: fileURLToPath(new URL('./design/', import.meta.url)),
      assetsLockFile: fileURLToPath(new URL('./assets.lock.json', import.meta.url)),
      creditsFile: fileURLToPath(new URL('./CREDITS.md', import.meta.url)),
    }),
  ],
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1', port: 23173 },
  build: { target: 'es2022' },
}));
