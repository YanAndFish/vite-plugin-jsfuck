import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isPureJSFuck } from '@vite-plugin-jsfuck/core';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { jsfuck, type ChunkCompilationReport } from '../src/index.js';

const tempDirs: string[] = [];

function createViteFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vite-jsfuck-'));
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

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
  delete (globalThis as Record<string, unknown>).__vite_jsfuck_result__;
});

describe('vite-plugin-jsfuck', () => {
  it('compiles Vite 8 production output to 100% pure 6-character JSFuck', async () => {
    const root = createViteFixture();
    const reports: ChunkCompilationReport[] = [];

    await build({
      root,
      logLevel: 'silent',
      plugins: [
        jsfuck({
          mode: 'compact',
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

    // Execute the emitted JSFuck file in strict mode
    new Function(`"use strict"; ${compiledCode}`)();
    expect(
      (globalThis as Record<string, unknown>).__vite_jsfuck_result__,
    ).toBe('Hello JSFuck (你好 Vite 8 🚀)');
  });
});
