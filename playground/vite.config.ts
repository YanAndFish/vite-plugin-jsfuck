import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import jsfuck from 'vite-plugin-jsfuck';
import type { JSFuckMode } from '@vite-plugin-jsfuck/core';

function resolveMode(raw: string | undefined): JSFuckMode {
  if (raw === 'classic' || raw === 'deflate' || raw === 'compact') {
    return raw;
  }
  return 'compact';
}

export default defineConfig({
  plugins: [
    react(),
    jsfuck({
      enabled: process.env.JSFUCK_DISABLE !== '1',
      mode: resolveMode(process.env.JSFUCK_MODE),
      singleChunk: true,
      verify: true,
      report: true,
    }),
  ],
});
