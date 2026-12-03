import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isPureJSFuck } from '@vite-plugin-jsfuck/core';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { jsfuck, type ChunkCompilationReport } from '../src/index.js';

const tempDirs: string[] = [];

function createSingleChunkFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vite-jsfuck-single-'));
  tempDirs.push(dir);

  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <body>
    <div id="app"></div>
    <script type="module" src="/main.ts"></script>
  </body>
</html>
`,
  );

  writeFileSync(
    join(dir, 'helper.ts'),
    `export const greet = (name: string) => \`Hello \${name} (你好 Vite 8 🚀)\`;\n`,
  );

  writeFileSync(
    join(dir, 'main.ts'),
    `import { greet } from './helper';
(globalThis as Record<string, unknown>).__vite_jsfuck_result__ = greet('JSFuck');
`,
  );

  return dir;
}

function createMultiChunkFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vite-jsfuck-multi-'));
  tempDirs.push(dir);

  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <body>
    <div id="app"></div>
    <script type="module" src="/main.ts"></script>
  </body>
</html>
`,
  );

  writeFileSync(
    join(dir, 'shared.ts'),
    `export const state = { count: 0 };
export function nextLabel(prefix: string): string {
  state.count += 1;
  return prefix + ':' + state.count;
}
`,
  );

  writeFileSync(
    join(dir, 'lazy-feature.ts'),
    `import { nextLabel } from './shared';
export default function runLazy(): string {
  return nextLabel('动态分片🎉');
}
`,
  );

  writeFileSync(
    join(dir, 'main.ts'),
    `import { nextLabel } from './shared';
const first = nextLabel('主入口');
const mod = await import('./lazy-feature');
(globalThis as Record<string, unknown>).__vite_multi_result__ = {
  first,
  second: mod.default(),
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
  delete g.__vite_jsfuck_result__;
  delete g.__vite_multi_result__;
  delete g.__JSF__;
});

describe('vite-plugin-jsfuck', () => {
  it('compiles Vite 8 single-chunk production output to 100% pure 6-character JSFuck', async () => {
    const root = createSingleChunkFixture();
    const reports: ChunkCompilationReport[] = [];

    await build({
      root,
      logLevel: 'silent',
      plugins: [
        jsfuck({
          mode: 'compact',
          singleChunk: true,
          report: false,
          onChunkCompiled: (report) => reports.push(report),
        }),
      ],
    });

    const assetsDir = join(root, 'dist', 'assets');
    const jsFiles = readdirSync(assetsDir).filter((file) => file.endsWith('.js'));

    expect(jsFiles).toHaveLength(1);
    expect(reports).toHaveLength(1);

    const compiledCode = readFileSync(join(assetsDir, jsFiles[0]!), 'utf8');
    expect(isPureJSFuck(compiledCode)).toBe(true);

    new Function(`"use strict"; ${compiledCode}`)();
    expect(
      (globalThis as Record<string, unknown>).__vite_jsfuck_result__,
    ).toBe('Hello JSFuck (你好 Vite 8 🚀)');
  });

  it('compiles Vite 8 multi-file code-split output (entry + shared vendor + lazy chunk) into 100% pure 6-char JSFuck', async () => {
    const root = createMultiChunkFixture();
    const reports: ChunkCompilationReport[] = [];

    await build({
      root,
      logLevel: 'silent',
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'shared-vendor',
                  test: /shared\.ts/,
                },
              ],
            },
          },
        },
      },
      plugins: [
        jsfuck({
          mode: 'compact',
          singleChunk: false,
          report: false,
          onChunkCompiled: (report) => reports.push(report),
        }),
      ],
    });

    const distDir = join(root, 'dist');
    const assetsDir = join(distDir, 'assets');
    const jsFiles = readdirSync(assetsDir).filter((file) => file.endsWith('.js'));

    // Expect entry + shared-vendor + lazy-feature = 3 separate pure JSFuck files!
    expect(jsFiles.length).toBeGreaterThanOrEqual(3);
    expect(reports.length).toBe(jsFiles.length);

    for (const file of jsFiles) {
      const code = readFileSync(join(assetsDir, file), 'utf8');
      expect(isPureJSFuck(code), `${file} must be pure []()!+`).toBe(true);
    }

    const entryReport = reports.find((r) => r.role === 'entry');
    expect(entryReport).toBeDefined();

    // Execute the emitted multi-file JSFuck dist bundle in a real Node process
    const runner = `
      import { readFileSync } from 'node:fs';
      import { join } from 'node:path';
      const distDir = ${JSON.stringify(distDir)};
      globalThis.__JSF__ = {
        read: (f) => readFileSync(join(distDir, f), 'utf8'),
      };
      const entryCode = readFileSync(join(distDir, ${JSON.stringify(entryReport!.fileName)}), 'utf8');
      new Function('"use strict"; ' + entryCode)();
      await globalThis.__JSF__.ready;
      console.log(JSON.stringify(globalThis.__vite_multi_result__));
    `;

    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', runner], {
      encoding: 'utf8',
    });

    expect(JSON.parse(stdout.trim())).toEqual({
      first: '主入口:1',
      second: '动态分片🎉:2',
    });
  });
});
