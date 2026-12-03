import { deflateRawSync, gzipSync } from 'node:zlib';
import {
  analyze,
  encode,
  isPureJSFuck,
  type EncodeAnalysis,
  type JSFuckMode,
} from '@vite-plugin-jsfuck/core';
import type { OutputBundle, OutputChunk, Plugin } from 'rolldown';
import {
  buildChunkRegistrationWrapper,
  buildEntryWrapper,
  detectStaticCycle,
  rewriteChunkEsm,
  type AstNode,
} from './multichunk.js';

export {
  buildChunkRegistrationWrapper,
  buildEntryWrapper,
  detectStaticCycle,
  resolveChunkPath,
  rewriteChunkEsm,
  type AstNode,
  type RewrittenChunk,
} from './multichunk.js';

export type FilterPattern = RegExp | string | readonly (RegExp | string)[];

export type StrictEsmCheckMode = 'warn' | 'error' | 'ignore';

export type ChunkRole = 'single' | 'entry' | 'chunk';

export interface ChunkCompilationReport {
  readonly fileName: string;
  readonly mode: JSFuckMode;
  readonly role: ChunkRole;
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
  /**
   * Enable multi-file pure-6-char ESM chunk linking (`Blob` ESM + lazy loader):
   * - `'auto'` (default): automatically activates whenever the bundle has >1 JS chunk or any chunk uses ESM syntax
   * - `true`: always wrap chunks through the multi-chunk ESM loader
   * - `false`: single-chunk direct execution only
   */
  readonly multiChunk?: 'auto' | boolean;
  /** Chunk filename pattern(s) to compile. Defaults to `/\.m?js$/`. */
  readonly include?: FilterPattern;
  /** Chunk filename pattern(s) to skip. */
  readonly exclude?: FilterPattern;
  /** Assert strictly `/^[\[\]()!+]+$/` after compilation. Default: `true`. */
  readonly verify?: boolean;
  /** Strip trailing `//# sourceMappingURL=...` before encoding. Default: `true`. */
  readonly stripSourceMappingURL?: boolean;
  /**
   * Behavior when single-chunk mode sees static ESM syntax, or when multi-chunk
   * mode detects a static import cycle between chunks.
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

export interface BundleTransformContext {
  parse(input: string): AstNode;
  warn(message: string): void;
  error(message: string): never;
  info(message: string): void;
}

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
  role: ChunkRole = 'single',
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
      role,
      analysis,
      gzipBytes,
      durationMs,
    },
  };
}

/**
 * Compiles all matching JS chunks inside a Rolldown/Vite `OutputBundle`,
 * supporting both single-chunk direct execution and multi-file code-splitting
 * with pure 6-character JSFuck across every emitted `.js` file.
 */
export function transformBundleToJSFuck(
  bundle: OutputBundle,
  ctx: BundleTransformContext,
  options: JSFuckRolldownPluginOptions = {},
  logPrefix = 'jsfuck',
): void {
  const include = options.include ?? DEFAULT_INCLUDE;
  const strictEsmCheck: StrictEsmCheckMode = options.strictEsmCheck ?? 'warn';
  const shouldReport = options.report ?? true;
  const multiChunkOpt = options.multiChunk ?? 'auto';
  const stripSourceMap = options.stripSourceMappingURL ?? true;

  const targetChunks: OutputChunk[] = [];
  for (const [fileName, output] of Object.entries(bundle)) {
    if (output.type !== 'chunk') {
      continue;
    }
    if (!shouldProcessChunk(fileName, include, options.exclude)) {
      continue;
    }
    targetChunks.push(output);
  }

  if (targetChunks.length === 0) {
    return;
  }

  const cleanedSources = new Map<string, string>();
  for (const chunk of targetChunks) {
    const cleaned = stripSourceMap
      ? chunk.code.replace(SOURCE_MAP_COMMENT_RE, '')
      : chunk.code;
    cleanedSources.set(chunk.fileName, cleaned);
  }

  const anyHasEsm = targetChunks.some((chunk) =>
    STATIC_ESM_RE.test(cleanedSources.get(chunk.fileName)!),
  );
  const useMultiChunk =
    multiChunkOpt === true ||
    (multiChunkOpt === 'auto' && (targetChunks.length > 1 || anyHasEsm));

  if (!useMultiChunk) {
    for (const chunk of targetChunks) {
      const { code, report, hasStaticEsmSyntax } = transformChunkToJSFuck(
        chunk.fileName,
        chunk.code,
        options,
        'single',
      );

      if (hasStaticEsmSyntax && strictEsmCheck !== 'ignore') {
        const message =
          `[${logPrefix}] Chunk "${chunk.fileName}" contains static ESM syntax ` +
          `(import/export/import.meta), which cannot execute inside Function(...)(). ` +
          `Enable multiChunk: true/'auto' or bundle as a self-contained IIFE.`;
        if (strictEsmCheck === 'error') {
          ctx.error(message);
        } else {
          ctx.warn(message);
        }
      }

      chunk.code = code;
      options.onChunkCompiled?.(report);

      if (shouldReport) {
        const charset = report.analysis.uniqueChars.join('');
        ctx.info(
          `[${logPrefix}:${report.mode}] ${report.fileName} ` +
            `${formatBytes(report.analysis.originalBytes)} -> ` +
            `${formatBytes(report.analysis.encodedBytes)} ` +
            `(gzip: ${formatBytes(report.gzipBytes)}, ${report.analysis.expansionRatio}x, ` +
            `charset: "${charset}", ${report.durationMs}ms)`,
        );
      }
    }
    return;
  }

  // --- Multi-chunk pure-6-char ESM pipeline ---
  const knownChunkNames = new Set(targetChunks.map((c) => c.fileName));
  const rewrittenMap = new Map<
    string,
    { rewrittenCode: string; staticDeps: readonly string[] }
  >();
  const staticGraph = new Map<string, readonly string[]>();

  for (const chunk of targetChunks) {
    const source = cleanedSources.get(chunk.fileName)!;
    const ast = ctx.parse(source);
    const rewritten = rewriteChunkEsm(
      chunk.fileName,
      source,
      ast,
      knownChunkNames,
    );
    rewrittenMap.set(chunk.fileName, {
      rewrittenCode: rewritten.rewrittenCode,
      staticDeps: rewritten.staticDeps,
    });
    staticGraph.set(chunk.fileName, rewritten.staticDeps);
  }

  const cycle = detectStaticCycle(staticGraph);
  if (cycle && strictEsmCheck !== 'ignore') {
    const message =
      `[${logPrefix}] Detected static import cycle between chunks: ${cycle.join(' -> ')}. ` +
      `Blob ESM linking requires an acyclic static chunk graph (dynamic imports are fine).`;
    if (strictEsmCheck === 'error') {
      ctx.error(message);
    } else {
      ctx.warn(message);
    }
  }

  for (const chunk of targetChunks) {
    const entry = rewrittenMap.get(chunk.fileName)!;
    const role: ChunkRole = chunk.isEntry ? 'entry' : 'chunk';
    const wrapped = chunk.isEntry
      ? buildEntryWrapper(chunk.fileName, entry.staticDeps, entry.rewrittenCode)
      : buildChunkRegistrationWrapper(
          chunk.fileName,
          entry.staticDeps,
          entry.rewrittenCode,
        );

    const { code, report } = transformChunkToJSFuck(
      chunk.fileName,
      wrapped,
      { ...options, stripSourceMappingURL: false },
      role,
    );

    chunk.code = code;
    options.onChunkCompiled?.(report);

    if (shouldReport) {
      const charset = report.analysis.uniqueChars.join('');
      ctx.info(
        `[${logPrefix}:${report.mode}:${role}] ${report.fileName} ` +
          `${formatBytes(report.analysis.originalBytes)} -> ` +
          `${formatBytes(report.analysis.encodedBytes)} ` +
          `(gzip: ${formatBytes(report.gzipBytes)}, ${report.analysis.expansionRatio}x, ` +
          `charset: "${charset}", ${report.durationMs}ms)`,
      );
    }
  }
}

/**
 * Standalone Rolldown plugin that compiles final minified JS chunks to pure
 * 6-character JSFuck (`[]()!+`) inside the post-minification `generateBundle` hook.
 *
 * Supports both single-chunk and multi-file code-splitting (including vendor
 * chunks and dynamic `import()` lazy chunks).
 */
export function jsfuckRolldownPlugin(
  options: JSFuckRolldownPluginOptions = {},
): Plugin {
  return {
    name: 'rolldown-plugin-jsfuck',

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
          options,
          'rolldown-plugin-jsfuck',
        );
      },
    },
  };
}

export default jsfuckRolldownPlugin;
