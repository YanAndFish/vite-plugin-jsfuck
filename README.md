# vite-plugin-jsfuck

> Compile real **Vite 8 / Rolldown** and **React 19** production bundles into 100% pure 6-character **JSFuck** (`[`, `]`, `(`, `)`, `!`, `+`).

Inspired by [jsfuck.com](https://jsfuck.com/) and [aemkei/jsfuck](https://github.com/aemkei/jsfuck), this monorepo studies JavaScript's esoteric type-coercion mechanics and builds production-ready compiler plugins for **Rolldown** and **Vite 8**.

## Monorepo Architecture

```text
vite-plugin-jsfuck/
├── packages/
│   ├── core/              # @vite-plugin-jsfuck/core — pure 6-char JSFuck compiler (compact / classic / deflate)
│   ├── rolldown-plugin/   # rolldown-plugin-jsfuck — standalone Rolldown post-minify output plugin
│   └── vite-plugin/       # vite-plugin-jsfuck — Vite 8 (Rolldown) compiler plugin
├── playground/            # Standard Vite 8 + React 19 + TypeScript test application
└── docs/
    └── jsfuck-internals.md # Deep dive into JS coercion & compact 6-char encoding
```

## Key Features

- **100% Pure 6-Character Output**: Every compiled `.js` asset is strictly verified against `/^[\[\]()!+]+$/` (zero letters, zero digits, zero comments).
- **Post-Minification Rolldown Hook**: Runs in `generateBundle` (`order: 'post'`) *after* Rolldown's Oxc minifier so Oxc never constant-folds `![]+[]` back into `"false"`.
- **Three Pure 6-Char Compilation Modes**:
  - `compact` *(default)*: Synchronous LZSS compression + 4-symbol (`false`/`true`/`0`/`undefined`) bit-stream + curried `[]["flat"]["constructor"]` bootstrapper. Shrinks a real React 19 bundle by **~100×** compared to classic JSFuck while remaining 100% pure `[]()!+` and synchronous.
  - `classic`: Faithful character-by-character JSFuck modernized with `btoa` + `String.fromCharCode` (no deprecated Annex B `escape`/`unescape`/`italics`).
  - `deflate`: Raw deflate + native `DecompressionStream('deflate-raw')` async mode.
- **Balanced AST Concatenation**: Caps `+` expression recursion depth to $O(\log N)$ so massive bundles never overflow JS engine parser stacks.
- **Full Multi-File Code Splitting & `React.lazy`**: Supports vendor splitting, multiple entry points, and dynamic `import()` lazy chunks — while keeping **every emitted `.js` file** 100% strictly `[]()!+` via Rolldown's built-in AST parser (`this.parse`) + a tiny `Blob` ESM bridge loader (or opt into `singleChunk: true` for single-file synchronous execution).

## Quick Start

### Vite 8

```ts
// vite.config.ts
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import jsfuck from 'vite-plugin-jsfuck';

export default defineConfig({
  plugins: [
    react(),
    jsfuck({
      mode: 'compact', // 'compact' | 'classic' | 'deflate'
      singleChunk: false, // supports multi-file code splitting & React.lazy by default
      verify: true,
      report: true,
    }),
  ],
});
```

### Standalone Rolldown

```ts
import { rolldown } from 'rolldown';
import jsfuckRolldownPlugin from 'rolldown-plugin-jsfuck';

const bundle = await rolldown({
  input: './src/index.ts',
  plugins: [jsfuckRolldownPlugin({ mode: 'compact' })],
});

await bundle.write({
  file: './dist/bundle.js',
  format: 'iife',
  minify: true,
});
```

## Local Development & Playground

```bash
# Install workspace dependencies
pnpm install

# Build workspace packages
pnpm build

# Run unit & bundler integration tests (core, rolldown, vite)
pnpm test

# Build the Vite 8 + React 19 playground into 100% pure []()!+
pnpm build:playground

# Preview the JSFuck-compiled React app in the browser
pnpm preview:playground
```

## Deep Dive

Read [docs/jsfuck-internals.md](./docs/jsfuck-internals.md) for the full breakdown of JavaScript's type-coercion ladder, Rolldown pipeline ordering, and compact 6-character encoding.

## License

MIT
