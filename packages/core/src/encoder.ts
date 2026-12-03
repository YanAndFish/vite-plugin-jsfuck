import {
  COMPACT_DECODER_BOOTSTRAP,
  DEFLATE_DECODER_BOOTSTRAP,
  compressLZSS,
} from './lzss.js';
import {
  encodeNumber,
  getPrimitiveTable,
  isPureJSFuck,
  type PureJSFuckCode,
} from './primitives.js';
import { joinBalanced } from './tree.js';

export type JSFuckMode = 'compact' | 'classic' | 'deflate';

export interface ClassicEncodeOptions {
  /** Wrap encoded string in `[]["flat"]["constructor"](...)()` so it executes. Default: `true`. */
  readonly wrapWithEval?: boolean;
  /** Execute via indirect `eval` (`Function("return eval")()(code)`) instead of `Function(code)()`. */
  readonly runInParentScope?: boolean;
  /** Number of `+` terms per balanced AST leaf. Default: `128`. */
  readonly leafSize?: number;
}

export interface CompactEncodeOptions {
  /** Number of 4-token terms per balanced AST leaf. Default: `256`. */
  readonly leafSize?: number;
}

export interface DeflateEncodeOptions {
  /**
   * Raw deflate bytes pre-compressed by the caller (e.g. via `node:zlib`
   * `deflateRawSync`). If omitted, falls back to built-in `CompressionStream`
   * only in `encodeDeflateAsync`; synchronous `encodeDeflate` requires either
   * `compressedBytes` or a `compressRawDeflate` callback.
   */
  readonly compressedBytes?: Uint8Array;
  /** Synchronous raw-deflate compressor hook (e.g. `zlib.deflateRawSync`). */
  readonly compressRawDeflate?: (bytes: Uint8Array) => Uint8Array;
  /** Number of 4-token terms per balanced AST leaf. Default: `256`. */
  readonly leafSize?: number;
}

export interface EncodeOptions {
  readonly mode?: JSFuckMode;
  readonly wrapWithEval?: boolean;
  readonly runInParentScope?: boolean;
  readonly leafSize?: number;
  readonly compressRawDeflate?: (bytes: Uint8Array) => Uint8Array;
}

export interface EncodeAnalysis {
  readonly originalBytes: number;
  readonly encodedBytes: number;
  readonly expansionRatio: number;
  readonly isPure: boolean;
  readonly uniqueChars: readonly string[];
  readonly illegalChars: readonly string[];
}

const FOUR_TOKENS = ['![]', '!![]', '[+[]]', '[][[]]'] as const;

const textEncoder = new TextEncoder();

let cachedCompactBootstrapper: PureJSFuckCode | undefined;
let cachedDeflateBootstrapper: PureJSFuckCode | undefined;

function assertPure(output: string, context: string): PureJSFuckCode {
  if (!isPureJSFuck(output)) {
    const illegal = [...new Set(output.replace(/[\[\]()!+]/g, ''))].slice(0, 10);
    throw new Error(
      `JSFuck purity violation in ${context}: found illegal characters ${JSON.stringify(illegal)}`,
    );
  }
  return output;
}

/**
 * Encodes any JavaScript string literal expression (not executed) using classic
 * character-by-character JSFuck with balanced AST concatenation.
 */
export function encodeStringLiteral(
  input: string,
  leafSize = 128,
): PureJSFuckCode {
  const table = getPrimitiveTable();

  if (input.length === 0) {
    return assertPure('([]+[])', 'encodeStringLiteral(empty)');
  }

  const terms: string[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const mapped = table.chars[ch];
    if (mapped !== undefined) {
      terms.push(mapped);
    } else {
      const codeUnit = input.charCodeAt(i);
      terms.push(`${table.stringFromCharCode}(${encodeNumber(codeUnit)})`);
    }
  }

  return assertPure(
    joinBalanced(terms, { leafSize }),
    'encodeStringLiteral',
  );
}

/**
 * Encodes arbitrary JS source using classic character-by-character JSFuck.
 * Output is strictly composed of `[]()!+`.
 */
export function encodeClassic(
  source: string,
  options: ClassicEncodeOptions = {},
): PureJSFuckCode {
  const wrapWithEval = options.wrapWithEval ?? true;
  const runInParentScope = options.runInParentScope ?? false;
  const leafSize = options.leafSize ?? 128;

  const encodedStr = encodeStringLiteral(source, leafSize);
  if (!wrapWithEval) {
    return encodedStr;
  }

  const table = getPrimitiveTable();
  if (runInParentScope) {
    const returnEval = encodeStringLiteral('return eval', leafSize);
    return assertPure(
      `${table.fnConstructor}(${returnEval})()(${encodedStr})`,
      'encodeClassic(runInParentScope)',
    );
  }

  return assertPure(
    `${table.fnConstructor}(${encodedStr})()`,
    'encodeClassic',
  );
}

/**
 * Packs a byte array into a balanced pure-JSFuck expression that evaluates to
 * a string of 4-symbol tokens (`false`, `true`, `0`, `undefined`).
 *
 * Each byte produces 4 tokens (MSB first, 2 bits per token), averaging
 * 5.5 characters per 2 bits (22 characters per byte).
 */
export function encodeBytesAsFourTokenStream(
  bytes: Uint8Array,
  leafSize = 256,
): PureJSFuckCode {
  if (bytes.length === 0) {
    return assertPure('([]+[])', 'encodeBytesAsFourTokenStream(empty)');
  }

  const terms: string[] = new Array(bytes.length * 4);
  let idx = 0;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]!;
    terms[idx++] = FOUR_TOKENS[(byte >> 6) & 3]!;
    terms[idx++] = FOUR_TOKENS[(byte >> 4) & 3]!;
    terms[idx++] = FOUR_TOKENS[(byte >> 2) & 3]!;
    terms[idx++] = FOUR_TOKENS[byte & 3]!;
  }

  // `[]+` prefix on every leaf guarantees string concatenation (never numeric addition)
  return assertPure(
    joinBalanced(terms, { leafSize, leafPrefix: '[]+' }),
    'encodeBytesAsFourTokenStream',
  );
}

function getCompactBootstrapper(): PureJSFuckCode {
  cachedCompactBootstrapper ??= encodeClassic(COMPACT_DECODER_BOOTSTRAP, {
    wrapWithEval: true,
    leafSize: 64,
  });
  return cachedCompactBootstrapper;
}

function getDeflateBootstrapper(): PureJSFuckCode {
  cachedDeflateBootstrapper ??= encodeClassic(DEFLATE_DECODER_BOOTSTRAP, {
    wrapWithEval: true,
    leafSize: 64,
  });
  return cachedDeflateBootstrapper;
}

/**
 * High-density synchronous pure 6-character JSFuck compiler.
 *
 * Compresses UTF-8 source with LZSS, packs bytes into a balanced 4-token
 * JSFuck string stream, and invokes a curried pure-JSFuck decoder bootstrapper.
 *
 * Output is 100% strictly `[]()!+` and ~100x smaller than classic mode on real
 * application bundles while executing synchronously in Node.js and browsers.
 */
export function encodeCompact(
  source: string,
  options: CompactEncodeOptions = {},
): PureJSFuckCode {
  const utf8 = textEncoder.encode(source);
  const compressed = compressLZSS(utf8);
  const tokenStream = encodeBytesAsFourTokenStream(
    compressed,
    options.leafSize ?? 256,
  );
  const bootstrapper = getCompactBootstrapper();
  return assertPure(`${bootstrapper}(${tokenStream})`, 'encodeCompact');
}

/**
 * Ultra-compact async pure 6-character JSFuck compiler using raw deflate +
 * native `DecompressionStream('deflate-raw')` at runtime.
 */
export function encodeDeflate(
  source: string,
  options: DeflateEncodeOptions,
): PureJSFuckCode {
  let compressed: Uint8Array;
  if (options.compressedBytes) {
    compressed = options.compressedBytes;
  } else if (options.compressRawDeflate) {
    compressed = options.compressRawDeflate(textEncoder.encode(source));
  } else {
    throw new Error(
      'encodeDeflate requires either `compressedBytes` or `compressRawDeflate` (e.g. zlib.deflateRawSync).',
    );
  }

  const tokenStream = encodeBytesAsFourTokenStream(
    compressed,
    options.leafSize ?? 256,
  );
  const bootstrapper = getDeflateBootstrapper();
  return assertPure(`${bootstrapper}(${tokenStream})`, 'encodeDeflate');
}

/**
 * Unified entry point for compiling JavaScript source into pure 6-character JSFuck.
 */
export function encode(
  source: string,
  options: EncodeOptions = {},
): PureJSFuckCode {
  const mode: JSFuckMode = options.mode ?? 'compact';
  switch (mode) {
    case 'compact':
      return encodeCompact(source, { leafSize: options.leafSize });
    case 'classic':
      return encodeClassic(source, {
        wrapWithEval: options.wrapWithEval,
        runInParentScope: options.runInParentScope,
        leafSize: options.leafSize,
      });
    case 'deflate':
      return encodeDeflate(source, {
        compressRawDeflate: options.compressRawDeflate,
        leafSize: options.leafSize,
      });
    default: {
      const _exhaustive: never = mode;
      throw new Error(`Unsupported JSFuck mode: ${String(_exhaustive)}`);
    }
  }
}

/**
 * Computes size, expansion ratio, and strict 6-character purity diagnostics.
 */
export function analyze(source: string, encoded: string): EncodeAnalysis {
  const originalBytes = textEncoder.encode(source).byteLength;
  const encodedBytes = textEncoder.encode(encoded).byteLength;
  const uniqueSet = new Set<string>();
  const illegalSet = new Set<string>();

  for (let i = 0; i < encoded.length; i++) {
    const ch = encoded[i]!;
    uniqueSet.add(ch);
    if (
      ch !== '[' &&
      ch !== ']' &&
      ch !== '(' &&
      ch !== ')' &&
      ch !== '!' &&
      ch !== '+'
    ) {
      illegalSet.add(ch);
    }
  }

  return {
    originalBytes,
    encodedBytes,
    expansionRatio:
      originalBytes === 0 ? 0 : Number((encodedBytes / originalBytes).toFixed(2)),
    isPure: encoded.length > 0 && illegalSet.size === 0,
    uniqueChars: [...uniqueSet].sort(),
    illegalChars: [...illegalSet].sort(),
  };
}
