import {
  transformBundleToJSFuck,
  type AstNode,
  type ChunkCompilationReport,
  type ChunkRole,
  type FilterPattern,
  type JSFuckRolldownPluginOptions,
  type StrictEsmCheckMode,
} from 'rolldown-plugin-jsfuck';
import type { Plugin, UserConfig } from 'vite';

export type {
  ChunkCompilationReport,
  ChunkRole,
  FilterPattern,
  StrictEsmCheckMode,
};

export interface ViteJSFuckOptions extends JSFuckRolldownPluginOptions {
  /**
   * Enable or disable the plugin without removing it from `vite.config.ts`.
   * Default: `true`.
   */
  readonly enabled?: boolean;
  /**
   * Force Vite 8 / Rolldown into a single JS entry chunk (`codeSplitting: false`)
   * for zero-Blob synchronous execution.
   *
   * When `false` (default), full multi-file code-splitting (vendor chunks,
   * multiple entry points, and `React.lazy(() => import(...))`) is supported
   * with every emitted `.js` file compiled to 100% pure 6-character `[]()!+`.
   */
  readonly singleChunk?: boolean;
}

/**
 * Vite 8 (Rolldown) compiler plugin that transforms production JavaScript
 * bundles (single-file OR multi-file code-split) into 100% pure 6-character
 * JSFuck (`[]()!+`).
 *
 * Runs only during `vite build` (`apply: 'build'`) in the post-minification
 * `generateBundle` hook so dev HMR remains fast and Oxc minification never
 * constant-folds the generated JSFuck output.
 */
export function jsfuck(options: ViteJSFuckOptions = {}): Plugin {
  const enabled = options.enabled ?? true;
  const singleChunk = options.singleChunk ?? false;

  if (!enabled) {
    return {
      name: 'vite-plugin-jsfuck',
      apply: 'build',
    };
  }

  return {
    name: 'vite-plugin-jsfuck',
    apply: 'build',
    enforce: 'post',

    config(userConfig): UserConfig {
      const existingOutput = userConfig.build?.rolldownOptions?.output;
      if (singleChunk && !Array.isArray(existingOutput)) {
        return {
          build: {
            modulePreload: false,
            rolldownOptions: {
              output: {
                codeSplitting: false,
              },
            },
          },
        };
      }

      // In multi-chunk mode, disable `<link rel="modulepreload">` so non-entry
      // JSFuck chunks are fetched and decoded cleanly by the JSFuck loader.
      return {
        build: {
          modulePreload: false,
        },
      };
    },

    generateBundle: {
      order: 'post',
      handler(_outputOptions, bundle) {
        transformBundleToJSFuck(
          bundle,
          {
            parse: (input) => this.parse(input) as unknown as AstNode,
            warn: (msg) => this.warn(msg),
            error: (msg) => this.error(msg),
            info: (msg) => this.info(msg),
          },
          {
            ...options,
            multiChunk: options.multiChunk ?? (singleChunk ? false : 'auto'),
          },
          'vite-plugin-jsfuck',
        );
      },
    },
  };
}

export default jsfuck;
