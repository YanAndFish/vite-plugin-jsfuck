import {
  transformChunkToJSFuck,
  type ChunkCompilationReport,
  type FilterPattern,
  type JSFuckRolldownPluginOptions,
  type StrictEsmCheckMode,
} from 'rolldown-plugin-jsfuck';
import type { Plugin, UserConfig } from 'vite';

export type {
  ChunkCompilationReport,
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
   * Automatically configure Vite 8 / Rolldown (`build.rolldownOptions.output.codeSplitting = false`)
   * so the application compiles into a single self-contained JS entry chunk
   * without cross-chunk static `import` statements.
   * Default: `true`.
   */
  readonly singleChunk?: boolean;
}

const DEFAULT_INCLUDE = /\.m?js$/;

function matchesPattern(fileName: string, pattern: FilterPattern): boolean {
  const list = Array.isArray(pattern) ? pattern : [pattern];
  return list.some((entry) =>
    typeof entry === 'string' ? fileName.includes(entry) : entry.test(fileName),
  );
}

function shouldProcessChunk(
  fileName: string,
  include: FilterPattern,
  exclude?: FilterPattern,
): boolean {
  if (!matchesPattern(fileName, include)) {
    return false;
  }
  if (exclude !== undefined && matchesPattern(fileName, exclude)) {
    return false;
  }
  return true;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Vite 8 (Rolldown) compiler plugin that transforms production JavaScript
 * bundles into 100% pure 6-character JSFuck (`[]()!+`).
 *
 * Runs only during `vite build` (`apply: 'build'`) in the post-minification
 * `generateBundle` hook so dev HMR remains fast and Oxc minification never
 * constant-folds the generated JSFuck output.
 */
export function jsfuck(options: ViteJSFuckOptions = {}): Plugin {
  const enabled = options.enabled ?? true;
  const singleChunk = options.singleChunk ?? true;
  const include = options.include ?? DEFAULT_INCLUDE;
  const strictEsmCheck: StrictEsmCheckMode = options.strictEsmCheck ?? 'warn';
  const shouldReport = options.report ?? true;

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

    config(userConfig): UserConfig | null {
      if (!singleChunk) {
        return null;
      }

      const existingOutput = userConfig.build?.rolldownOptions?.output;
      if (Array.isArray(existingOutput)) {
        return null;
      }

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
    },

    generateBundle: {
      order: 'post',
      handler(_outputOptions, bundle) {
        for (const [fileName, output] of Object.entries(bundle)) {
          if (output.type !== 'chunk') {
            continue;
          }
          if (!shouldProcessChunk(fileName, include, options.exclude)) {
            continue;
          }

          const { code, report, hasStaticEsmSyntax } = transformChunkToJSFuck(
            fileName,
            output.code,
            options,
          );

          if (hasStaticEsmSyntax && strictEsmCheck !== 'ignore') {
            const message =
              `[vite-plugin-jsfuck] Chunk "${fileName}" contains static ESM syntax ` +
              `(import/export/import.meta) that cannot run inside Function(...)(). ` +
              `Keep singleChunk: true (default) or avoid un-inlined cross-chunk imports.`;
            if (strictEsmCheck === 'error') {
              this.error(message);
            } else {
              this.warn(message);
            }
          }

          output.code = code;
          options.onChunkCompiled?.(report);

          if (shouldReport) {
            const charset = report.analysis.uniqueChars.join('');
            this.info(
              `[vite-plugin-jsfuck:${report.mode}] ${report.fileName} ` +
                `${formatBytes(report.analysis.originalBytes)} -> ` +
                `${formatBytes(report.analysis.encodedBytes)} ` +
                `(gzip: ${formatBytes(report.gzipBytes)}, ${report.analysis.expansionRatio}x, ` +
                `charset: "${charset}", ${report.durationMs}ms)`,
            );
          }
        }
      },
    },
  };
}

export default jsfuck;
