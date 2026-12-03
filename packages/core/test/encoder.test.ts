import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  analyze,
  compressLZSS,
  decompressLZSS,
  encode,
  encodeClassic,
  encodeCompact,
  encodeDeflate,
  encodeStringLiteral,
  getPrimitiveTable,
  isPureJSFuck,
  joinBalanced,
} from '../src/index.js';

function evalStrict(jsfuckCode: string): unknown {
  return new Function(`"use strict"; return (${jsfuckCode});`)();
}

describe('@vite-plugin-jsfuck/core', () => {
  it('derives every mapped primitive strictly from []()!+ and evaluates accurately', () => {
    const table = getPrimitiveTable();
    for (const [expectedChar, expr] of Object.entries(table.chars)) {
      expect(isPureJSFuck(expr), `primitive for ${JSON.stringify(expectedChar)}`).toBe(true);
      expect(evalStrict(expr)).toBe(expectedChar);
    }
  });

  it('round-trips arbitrary strings including Unicode, CJK, and emoji in classic mode', () => {
    const sample = 'Hello, JSFuck! 你好世界 🎉 []()!+ \n\t\'"`\\${}';
    const literal = encodeStringLiteral(sample);
    expect(isPureJSFuck(literal)).toBe(true);
    expect(evalStrict(literal)).toBe(sample);
  });

  it('executes classic JSFuck code cleanly in strict mode', () => {
    const key = '__jsfuck_classic_test__';
    const source = `globalThis.${key} = [1, 2, 3].map(x => x * 14).join("-");`;
    const encoded = encodeClassic(source);
    expect(isPureJSFuck(encoded)).toBe(true);

    evalStrict(encoded);
    expect((globalThis as Record<string, unknown>)[key]).toBe('14-28-42');
    delete (globalThis as Record<string, unknown>)[key];
  });

  it('compresses and decompresses LZSS edge cases accurately', () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const cases = [
      '',
      'a',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'function hello() { return "你好世界 🚀"; }\n'.repeat(200),
      Array.from({ length: 1024 }, (_, i) => String.fromCharCode((i * 73) % 128)).join(''),
    ];

    for (const text of cases) {
      const bytes = encoder.encode(text);
      const compressed = compressLZSS(bytes);
      const restored = decompressLZSS(compressed);
      expect(decoder.decode(restored)).toBe(text);
    }
  });

  it('compiles and executes compact mode synchronously with massive size reduction', () => {
    const key = '__jsfuck_compact_test__';
    const source = `
      const greeting = "你好，JSFuck 编译器！🎉";
      const sum = Array.from({ length: 100 }, (_, i) => i + 1).reduce((a, b) => a + b, 0);
      globalThis.${key} = { greeting, sum };
    `;

    const compact = encodeCompact(source);
    expect(isPureJSFuck(compact)).toBe(true);

    evalStrict(compact);
    expect((globalThis as Record<string, unknown>)[key]).toEqual({
      greeting: '你好，JSFuck 编译器！🎉',
      sum: 5050,
    });
    delete (globalThis as Record<string, unknown>)[key];
  });

  it('scales cleanly to a ~180KB synthetic React-like bundle in compact mode', () => {
    const key = '__jsfuck_large_bundle__';
    const repeatedModule =
      'function createElement(t,p,c){return{type:t,props:p,children:c};}\n'.repeat(2600);
    const source = `${repeatedModule}\nglobalThis.${key} = createElement("div",{ok:true},"done").props.ok;`;

    const encoded = encode(source, { mode: 'compact' });
    const stats = analyze(source, encoded);

    expect(stats.isPure).toBe(true);
    expect(stats.illegalChars).toEqual([]);
    // Compact mode on ~170KB repetitive JS should stay well under 2MB (vs ~150MB classic)
    expect(stats.encodedBytes).toBeLessThan(2_000_000);

    evalStrict(encoded);
    expect((globalThis as Record<string, unknown>)[key]).toBe(true);
    delete (globalThis as Record<string, unknown>)[key];
  });

  it('compiles and executes deflate mode asynchronously via DecompressionStream', async () => {
    const key = '__jsfuck_deflate_test__';
    const source = `globalThis.${key} = "deflate-ok-🚀";`;
    const encoded = encodeDeflate(source, {
      compressRawDeflate: (bytes) => new Uint8Array(deflateRawSync(bytes)),
    });

    expect(isPureJSFuck(encoded)).toBe(true);
    await (evalStrict(encoded) as Promise<void>);
    expect((globalThis as Record<string, unknown>)[key]).toBe('deflate-ok-🚀');
    delete (globalThis as Record<string, unknown>)[key];
  });

  it('balances deep concatenation trees to logarithmic depth', () => {
    const terms = Array.from({ length: 10_000 }, () => '![]');
    const expr = joinBalanced(terms, { leafSize: 128, leafPrefix: '[]+' });
    expect(isPureJSFuck(expr)).toBe(true);
    const evaluated = evalStrict(expr);
    expect(typeof evaluated).toBe('string');
    expect((evaluated as string).length).toBe(10_000 * 'false'.length);
  });
});
