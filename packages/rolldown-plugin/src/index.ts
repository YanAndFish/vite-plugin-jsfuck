import { deflateRawSync, gzipSync } from 'node:zlib';
import {
  analyze,
  encode,
  isPureJSFuck,
  type EncodeAnalysis,
  type JSFuckMode,
} from '@vite-plugin-jsfuck/core';
import type { Plugin } from 'rolldown';

export type FilterPattern = RegExp | string | readonly (RegExp | string)[];

export type StrictEsmCheckMode = 'warn' | 'error' | 'ignore';

export interface ChunkCompilationReport {
  readonly fileName: string;
  readonly mode: JSFuckMode;
  readonly analysis: EncodeAnalysis;
  readonly gzipBytes: number;
  readonly durationMs: number;
}

export interface JSFuckRolldownPluginOptions {
  /**
   * JSFuck compilation mode:
   * - `'compact'` (default): synchronous LZSS + 4-token stream (~100x smaller than classic)
   * - `'classic'`: faithful character-by-character JSFuck
   * - `'deflate'`: raw deflate + native `DecompressionStream('deflate-raw')` (async)
   */
  readonly mode?: JSFuckMode;
  /** Chunk filename pattern(s) to compile. Defaults to `/\.m?js$/`. */
  readonly include?: FilterPattern;
  /** Chunk filename pattern(s) to skip. */
  readonly exclude?: FilterPattern;
  /** Assert strictly `/^[\[\]()!+]+$/` after compilation. Default: `true`. */
  readonly verify?: boolean;
  /** Strip trailing `//# sourceMappingURL=...` before encoding. Default: `true`. */
  readonly stripSourceMappingURL?: boolean;
  /**
   * Behavior when a chunk contains top-level static `import`/`export` or
   * `import.meta`, which cannot execute inside `Function(...)()`.
   * Default: `'warn'`.
   */
  readonly strictEsmCheck?: StrictEsmCheckMode;
  /** Log per-chunk build statistics. Default: `true`. */
  readonly report?: boolean;
  /** Optional callback receiving structured compilation stats for every compiled chunk. */
  readonly onChunkCompiled?: (report: ChunkCompilationReport) => void;
  /** Balanced AST leaf size override. */
  readonly leafSize?: number;
}

const DEFAULT_INCLUDE = /\.m?js$/;
const SOURCE_MAP_COMMENT_RE = /\n?\/\/# sourceMappingURL=[^\n]*\s*$/;
const STATIC_ESM_RE =
  /(?:^|[;\n])\s*(?:import\s+(?:[\s\S]*?\s+from\s+)?['"]|export\s+(?:default\b|const\b|let\b|var\b|function\b|class\b|\{|\*))|\bimport\.meta\b/;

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
 * Transforms an individual chunk's code string into pure 6-character JSFuck.
 */
export function transformChunkToJSFuck(
  fileName: string,
  rawCode: string,
  options: JSFuckRolldownPluginOptions = {},
): {
  readonly code: string;
  readonly report: ChunkCompilationReport;
  readonly hasStaticEsmSyntax: boolean;
} {
  const mode: JSFuckMode = options.mode ?? 'compact';
  const verify = options.verify ?? true;
  const stripSourceMap = options.stripSourceMappingURL ?? true;

  const source = stripSourceMap
    ? rawCode.replace(SOURCE_MAP_COMMENT_RE, '')
    : rawCode;

  const hasStaticEsmSyntax = STATIC_ESM_RE.test(source);
  const startedAt = performance.now();

  const encoded = encode(source, {
    mode,
    leafSize: options.leafSize,
    compressRawDeflate:
      mode === 'deflate'
        ? (bytes) => new Uint8Array(deflateRawSync(bytes))
        : undefined,
  });

  if (verify && !isPureJSFuck(encoded)) {
    throw new Error(
      `[rolldown-plugin-jsfuck] Purity check failed for chunk "${fileName}".`,
    );
  }

  const durationMs = Number((performance.now() - startedAt).toFixed(1));
  const analysis = analyze(source, encoded);
  const gzipBytes = gzipSync(encoded, { level: 9 }).byteLength;

  return {
    code: encoded,
    hasStaticEsmSyntax,
    report: {
      fileName,
      mode,
      analysis,
      gzipBytes,
      durationMs,
    },
  };
}

/**
 * Standalone Rolldown plugin that compiles final minified JS chunks to pure
 * 6-character JSFuck (`[]()!+`) inside the post-minification `generateBundle` hook.
 */
export function jsfuckRolldownPlugin(
  options: JSFuckRolldownPluginOptions = {},
): Plugin {
  const include = options.include ?? DEFAULT_INCLUDE;
  const strictEsmCheck: StrictEsmCheckMode = options.strictEsmCheck ?? 'warn';
  const shouldReport = options.report ?? true;

  return {
    name: 'rolldown-plugin-jsfuck',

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
              `[rolldown-plugin-jsfuck] Chunk "${fileName}" appears to contain static ESM syntax ` +
              `(import/export/import.meta), which cannot execute inside Function(...)(). ` +
              `Bundle into a single self-contained chunk (e.g. output.codeSplitting: false or format: 'iife').`;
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
              `[jsfuck:${report.mode}] ${report.fileName}: ` +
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

export default jsfuckRolldownPlugin;
