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

const singleChunk = process.env.JSFUCK_SINGLE === '1';

export default defineConfig({
  build: singleChunk
    ? undefined
    : {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'react-vendor',
                  test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                },
                {
                  name: 'jsfuck-core',
                  test: /packages[\\/]core[\\/]/,
                },
              ],
            },
          },
        },
      },
  plugins: [
    react(),
    jsfuck({
      enabled: process.env.JSFUCK_DISABLE !== '1',
      mode: resolveMode(process.env.JSFUCK_MODE),
      singleChunk,
      verify: true,
      report: true,
    }),
  ],
});
