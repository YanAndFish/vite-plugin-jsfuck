export {
  analyze,
  encode,
  encodeBytesAsFourTokenStream,
  encodeClassic,
  encodeCompact,
  encodeDeflate,
  encodeStringLiteral,
  type ClassicEncodeOptions,
  type CompactEncodeOptions,
  type DeflateEncodeOptions,
  type EncodeAnalysis,
  type EncodeOptions,
  type JSFuckMode,
} from './encoder.js';

export {
  COMPACT_DECODER_BOOTSTRAP,
  DEFLATE_DECODER_BOOTSTRAP,
  compressLZSS,
  decompressLZSS,
} from './lzss.js';

export {
  JSFUCK_ALPHABET,
  PURE_JSFUCK_REGEX,
  SIMPLE,
  encodeNumber,
  getPrimitiveTable,
  isPureJSFuck,
  type PrimitiveTable,
  type PureJSFuckCode,
} from './primitives.js';

export { joinBalanced, type BalancedJoinOptions } from './tree.js';
