import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isPureJSFuck } from '@vite-plugin-jsfuck/core';
import { rolldown } from 'rolldown';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectStaticCycle,
  jsfuckRolldownPlugin,
  type ChunkCompilationReport,
} from '../src/index.js';

const tempDirs: string[] = [];

function createFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rolldown-jsfuck-'));
  tempDirs.push(dir);

  writeFileSync(
    join(dir, 'math.ts'),
    `export function answer(label: string): string { return label + ":" + (6 * 7); }\n`,
  );
  writeFileSync(
    join(dir, 'entry.ts'),
    `import { answer } from './math';
(globalThis as Record<string, unknown>).__rolldown_jsfuck_result__ = answer('你好 Rolldown 🚀');
`,
  );
  return dir;
}

function createMultiChunkFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rolldown-jsfuck-multi-'));
  tempDirs.push(dir);

  writeFileSync(
    join(dir, 'shared.ts'),
    `export const sharedState = { calls: 0 };
export function tag(name: string): string {
  sharedState.calls += 1;
  return name + "#" + sharedState.calls;
}
`,
  );

  writeFileSync(
    join(dir, 'lazy.ts'),
    `import { tag } from './shared';
export function computeLazy(x: number): string {
  return tag('懒加载分片🎉') + '=' + (x * 2);
}
`,
  );

  writeFileSync(
    join(dir, 'entry.ts'),
    `import { tag } from './shared';
const initial = tag('入口文件');
const lazyMod = await import('./lazy');
(globalThis as Record<string, unknown>).__rolldown_multi_result__ = {
  initial,
  lazy: lazyMod.computeLazy(21),
};
`,
  );

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
  const g = globalThis as Record<string, unknown>;
  delete g.__rolldown_jsfuck_result__;
  delete g.__rolldown_multi_result__;
  delete g.__JSF__;
});

describe('rolldown-plugin-jsfuck', () => {
  it('compiles minified Rolldown IIFE output to 100% pure 6-char JSFuck and executes cleanly', async () => {
    const dir = createFixture();
    const reports: ChunkCompilationReport[] = [];

    const bundle = await rolldown({
      input: join(dir, 'entry.ts'),
      plugins: [
        jsfuckRolldownPlugin({
          mode: 'compact',
          report: false,
          onChunkCompiled: (report) => reports.push(report),
        }),
      ],
    });

    const { output } = await bundle.generate({
      format: 'iife',
      minify: true,
    });
    await bundle.close();

    const chunk = output.find((item) => item.type === 'chunk');
    expect(chunk).toBeDefined();
    expect(chunk!.type).toBe('chunk');
    if (chunk!.type !== 'chunk') return;

    expect(isPureJSFuck(chunk.code)).toBe(true);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.role).toBe('single');
    expect(reports[0]!.analysis.isPure).toBe(true);

    new Function(`"use strict"; ${chunk.code}`)();
    expect(
      (globalThis as Record<string, unknown>).__rolldown_jsfuck_result__,
    ).toBe('你好 Rolldown 🚀:42');
  });

  it('supports classic mode in Rolldown as well', async () => {
    const dir = createFixture();
    const bundle = await rolldown({
      input: join(dir, 'entry.ts'),
      plugins: [
        jsfuckRolldownPlugin({
          mode: 'classic',
          report: false,
        }),
      ],
    });

    const { output } = await bundle.generate({
      format: 'iife',
      minify: true,
    });
    await bundle.close();

    const chunk = output.find((item) => item.type === 'chunk');
    expect(chunk?.type).toBe('chunk');
    if (chunk?.type !== 'chunk') return;

    expect(isPureJSFuck(chunk.code)).toBe(true);
    new Function(`"use strict"; ${chunk.code}`)();
    expect(
      (globalThis as Record<string, unknown>).__rolldown_jsfuck_result__,
    ).toBe('你好 Rolldown 🚀:42');
  });

  it('compiles multi-file code-split ESM (entry + shared + dynamic lazy) into 100% pure 6-char JSFuck and preserves singleton module state', async () => {
    const dir = createMultiChunkFixture();
    const reports: ChunkCompilationReport[] = [];

    const bundle = await rolldown({
      input: join(dir, 'entry.ts'),
      plugins: [
        jsfuckRolldownPlugin({
          mode: 'compact',
          multiChunk: 'auto',
          report: false,
          onChunkCompiled: (report) => reports.push(report),
        }),
      ],
    });

    const { output } = await bundle.generate({
      format: 'es',
      minify: true,
      codeSplitting: {
        groups: [
          {
            name: 'shared-vendor',
            test: /shared\.ts/,
          },
        ],
      },
    });
    await bundle.close();

    const chunks = output.filter((item) => item.type === 'chunk');
    // entry + shared-vendor + lazy chunk
    expect(chunks.length).toBeGreaterThanOrEqual(3);

    const outDir = join(dir, 'dist');
    for (const chunk of chunks) {
      expect(
        isPureJSFuck(chunk.code),
        `chunk ${chunk.fileName} must be pure []()!+`,
      ).toBe(true);
      writeFileSync(join(dir, chunk.fileName), chunk.code);
    }

    const entryChunk = chunks.find((c) => c.isEntry);
    expect(entryChunk).toBeDefined();

    // Execute the pure-6-char multi-file JSFuck entry in a real Node process
    const runner = `
      import { readFileSync } from 'node:fs';
      import { join } from 'node:path';
      const baseDir = ${JSON.stringify(dir)};
      globalThis.__JSF__ = {
        read: (f) => readFileSync(join(baseDir, f), 'utf8'),
      };
      const entryCode = readFileSync(join(baseDir, ${JSON.stringify(entryChunk!.fileName)}), 'utf8');
      new Function('"use strict"; ' + entryCode)();
      await globalThis.__JSF__.ready;
      console.log(JSON.stringify({
        result: globalThis.__rolldown_multi_result__,
        loaded: globalThis.__JSF__.loaded,
      }));
    `;
    void outDir;

    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', runner], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(stdout.trim()) as {
      result: { initial: string; lazy: string };
      loaded: readonly { fileName: string; pure: boolean }[];
    };

    // Both entry and lazy chunk must share the SAME `shared.ts` module instance:
    // entry increments sharedState.calls to #1, lazy increments the SAME counter to #2!
    expect(parsed.result).toEqual({
      initial: '入口文件#1',
      lazy: '懒加载分片🎉#2=42',
    });

    // Verify all fetched chunks were recorded as pure 6-char JSFuck
    expect(parsed.loaded.length).toBeGreaterThanOrEqual(2);
    expect(parsed.loaded.every((item) => item.pure)).toBe(true);
  });

  it('detects static chunk import cycles accurately', () => {
    const cyclic = new Map<string, readonly string[]>([
      ['a.js', ['b.js']],
      ['b.js', ['c.js']],
      ['c.js', ['a.js']],
    ]);
    expect(detectStaticCycle(cyclic)).toEqual(['a.js', 'b.js', 'c.js', 'a.js']);

    const dag = new Map<string, readonly string[]>([
      ['entry.js', ['vendor.js']],
      ['lazy.js', ['vendor.js']],
      ['vendor.js', []],
    ]);
    expect(detectStaticCycle(dag)).toBeNull();
  });
});
