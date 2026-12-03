/**
 * Fast, tiny synchronous LZSS compressor & runtime decoder for compact JSFuck.
 *
 * Format:
 * - Stream of blocks: 1 flag byte followed by up to 8 items (LSB to MSB).
 *   - Flag bit = 0: 1 literal byte.
 *   - Flag bit = 1: 2-byte backreference:
 *       byte0 = distance >> 4 (high 8 bits of 12-bit distance, 1..4095)
 *       byte1 = ((distance & 0x0f) << 4) | (length - 3)  (length: 3..18)
 */

const WINDOW_SIZE = 4095;
const MIN_MATCH = 3;
const MAX_MATCH = 18;
const HASH_BITS = 15;
const HASH_SIZE = 1 << HASH_BITS;
const HASH_MASK = HASH_SIZE - 1;
const MAX_CHAIN_STEPS = 32;

function hash3(data: Uint8Array, pos: number): number {
  const b0 = data[pos] ?? 0;
  const b1 = data[pos + 1] ?? 0;
  const b2 = data[pos + 2] ?? 0;
  return (((b0 << 5) ^ (b1 << 2) ^ b2) * 2654435761 >>> (32 - HASH_BITS)) & HASH_MASK;
}

/**
 * Compresses arbitrary UTF-8 / binary data using hash-chain accelerated LZSS.
 */
export function compressLZSS(input: Uint8Array): Uint8Array {
  const len = input.length;
  if (len === 0) {
    return new Uint8Array(0);
  }

  const head = new Int32Array(HASH_SIZE).fill(-1);
  const prev = new Int32Array(len).fill(-1);
  const out: number[] = [];

  let pos = 0;
  while (pos < len) {
    const flagIndex = out.length;
    out.push(0);
    let flags = 0;

    for (let bit = 0; bit < 8 && pos < len; bit++) {
      let bestLen = 0;
      let bestDist = 0;

      if (pos + MIN_MATCH <= len) {
        const h = hash3(input, pos);
        let candidate = head[h]!;
        let steps = 0;
        const minPos = Math.max(0, pos - WINDOW_SIZE);

        while (candidate >= minPos && steps < MAX_CHAIN_STEPS) {
          if (
            input[candidate] === input[pos] &&
            input[candidate + 1] === input[pos + 1] &&
            input[candidate + 2] === input[pos + 2]
          ) {
            let matchLen = MIN_MATCH;
            const maxLen = Math.min(MAX_MATCH, len - pos);
            while (
              matchLen < maxLen &&
              input[candidate + matchLen] === input[pos + matchLen]
            ) {
              matchLen++;
            }
            if (matchLen > bestLen) {
              bestLen = matchLen;
              bestDist = pos - candidate;
              if (bestLen === maxLen) {
                break;
              }
            }
          }
          candidate = prev[candidate]!;
          steps++;
        }
      }

      if (bestLen >= MIN_MATCH) {
        flags |= 1 << bit;
        out.push(bestDist >> 4);
        out.push(((bestDist & 0x0f) << 4) | (bestLen - MIN_MATCH));

        // Insert intermediate positions into hash chain
        const end = Math.min(pos + bestLen, len - MIN_MATCH + 1);
        for (let i = pos; i < end; i++) {
          const h = hash3(input, i);
          prev[i] = head[h]!;
          head[h] = i;
        }
        pos += bestLen;
      } else {
        out.push(input[pos]!);
        if (pos + MIN_MATCH <= len) {
          const h = hash3(input, pos);
          prev[pos] = head[h]!;
          head[h] = pos;
        }
        pos++;
      }
    }

    out[flagIndex] = flags;
  }

  return new Uint8Array(out);
}

/**
 * Reference TypeScript decoder for testing LZSS round-trips directly.
 */
export function decompressLZSS(compressed: Uint8Array): Uint8Array {
  const out: number[] = [];
  let p = 0;
  while (p < compressed.length) {
    const flags = compressed[p++]!;
    for (let bit = 0; bit < 8 && p < compressed.length; bit++) {
      if (flags & (1 << bit)) {
        const hi = compressed[p++]!;
        const lo = compressed[p++]!;
        const dist = (hi << 4) | (lo >> 4);
        let matchLen = (lo & 0x0f) + MIN_MATCH;
        while (matchLen--) {
          out.push(out[out.length - dist]!);
        }
      } else {
        out.push(compressed[p++]!);
      }
    }
  }
  return new Uint8Array(out);
}

/**
 * Ultra-compact curried runtime bootstrapper source for `compact` JSFuck mode.
 *
 * Receives the 4-token JSFuck string `s` where each token starts with:
 * - `'f'` ("false", len 5)     => 00
 * - `'t'` ("true", len 4)      => 01
 * - `'0'` ("0", len 1)         => 10
 * - `'u'` ("undefined", len 9) => 11
 *
 * Every 4 tokens reconstruct 1 compressed byte (MSB first), then LZSS
 * decompresses the byte stream into UTF-8 JavaScript source and runs it
 * synchronously via `Function(...)()`.
 */
export const COMPACT_DECODER_BOOTSTRAP =
  'return s=>{let b=[],i=0,v=0,k=0,c,o=[],p=0,f,m,x,y,d,l;' +
  'for(;i<s.length;){c=s[i];' +
  'v=v*4+(c=="f"?0:c=="t"?1:c=="0"?2:3);' +
  'i+=c=="f"?5:c=="t"?4:c=="0"?1:9;' +
  'if(++k==4){b.push(v);v=k=0}}' +
  'for(;p<b.length;){f=b[p++];' +
  'for(m=0;m<8&&p<b.length;m++){' +
  'if(f&(1<<m)){x=b[p++];y=b[p++];d=x*16+(y>>4);l=(y&15)+3;' +
  'while(l--)o.push(o[o.length-d])}' +
  'else o.push(b[p++])}}' +
  'Function(new TextDecoder().decode(new Uint8Array(o)))()}';

/**
 * Runtime bootstrapper source for `deflate` JSFuck mode (async via native
 * Web/Node `DecompressionStream('deflate-raw')`).
 */
export const DEFLATE_DECODER_BOOTSTRAP =
  'return async s=>{let b=[],i=0,v=0,k=0,c;' +
  'for(;i<s.length;){c=s[i];' +
  'v=v*4+(c=="f"?0:c=="t"?1:c=="0"?2:3);' +
  'i+=c=="f"?5:c=="t"?4:c=="0"?1:9;' +
  'if(++k==4){b.push(v);v=k=0}}' +
  'let t=await new Response(new Blob([new Uint8Array(b)]).stream()' +
  '.pipeThrough(new DecompressionStream("deflate-raw"))).text();' +
  'Function(t)()}';
