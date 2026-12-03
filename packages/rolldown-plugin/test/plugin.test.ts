import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isPureJSFuck } from '@vite-plugin-jsfuck/core';
import { rolldown } from 'rolldown';
import { afterEach, describe, expect, it } from 'vitest';
import {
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

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
  delete (globalThis as Record<string, unknown>).__rolldown_jsfuck_result__;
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

    // Verify Oxc minifier did NOT constant-fold our []()!+ output
    expect(isPureJSFuck(chunk.code)).toBe(true);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.analysis.isPure).toBe(true);

    // Execute in strict mode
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
});
