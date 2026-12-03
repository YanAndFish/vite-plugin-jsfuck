import { posix } from 'node:path';

export interface AstNode {
  readonly type: string;
  readonly start?: number;
  readonly end?: number;
  readonly [key: string]: unknown;
}

interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

export interface RewrittenChunk {
  readonly rewrittenCode: string;
  readonly staticDeps: readonly string[];
  readonly dynamicDeps: readonly string[];
}

const DEP_TOKEN_PREFIX = '__JSF_DEP_URL_';
const DEP_TOKEN_SUFFIX = '__';

function isAstNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof (value as { type: unknown }).type === 'string'
  );
}

function walkAst(node: AstNode, visit: (node: AstNode) => void): void {
  visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isAstNode(item)) {
          walkAst(item, visit);
        }
      }
    } else if (isAstNode(value)) {
      walkAst(value, visit);
    }
  }
}

function getStringLiteralValue(node: unknown): {
  readonly value: string;
  readonly start: number;
  readonly end: number;
} | null {
  if (
    !isAstNode(node) ||
    typeof node.start !== 'number' ||
    typeof node.end !== 'number'
  ) {
    return null;
  }
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return { value: node.value, start: node.start, end: node.end };
  }
  // Oxc minifier frequently converts dynamic import specifiers to static
  // template literals without expressions: import(`./chunk-hash.js`)
  if (
    node.type === 'TemplateLiteral' &&
    Array.isArray(node.expressions) &&
    node.expressions.length === 0 &&
    Array.isArray(node.quasis) &&
    node.quasis.length === 1 &&
    isAstNode(node.quasis[0]) &&
    typeof node.quasis[0].value === 'object' &&
    node.quasis[0].value !== null &&
    typeof (node.quasis[0].value as { cooked?: unknown }).cooked === 'string'
  ) {
    return {
      value: (node.quasis[0].value as { cooked: string }).cooked,
      start: node.start,
      end: node.end,
    };
  }
  return null;
}

/**
 * Resolves a relative specifier from `fromFileName` into a normalized POSIX
 * bundle path matching Rolldown's `chunk.fileName` (e.g. `assets/vendor.js`).
 */
export function resolveChunkPath(
  fromFileName: string,
  specifier: string,
): string | null {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    return null;
  }
  const fromDir = posix.dirname(fromFileName);
  const joined = posix.normalize(
    fromDir === '.' ? specifier : posix.join(fromDir, specifier),
  );
  return joined.replace(/^\/+/, '');
}

/**
 * Checks if the static chunk dependency graph contains a cycle.
 * Returns the cycle path if detected, or `null` if the graph is a valid DAG.
 */
export function detectStaticCycle(
  graph: ReadonlyMap<string, readonly string[]>,
): readonly string[] | null {
  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  const dfs = (node: string): readonly string[] | null => {
    state.set(node, 1);
    stack.push(node);

    const deps = graph.get(node) ?? [];
    for (const dep of deps) {
      if (!graph.has(dep)) {
        continue;
      }
      const depState = state.get(dep) ?? 0;
      if (depState === 1) {
        const startIdx = stack.indexOf(dep);
        return [...stack.slice(startIdx), dep];
      }
      if (depState === 0) {
        const found = dfs(dep);
        if (found) {
          return found;
        }
      }
    }

    stack.pop();
    state.set(node, 2);
    return null;
  };

  for (const node of graph.keys()) {
    if ((state.get(node) ?? 0) === 0) {
      const cycle = dfs(node);
      if (cycle) {
        return cycle;
      }
    }
  }

  return null;
}

/**
 * Rewrites static imports/re-exports, dynamic `import()` expressions, and
 * `import.meta.url` inside a single chunk using exact UTF-16 spans from
 * Rolldown's built-in AST parser.
 */
export function rewriteChunkEsm(
  fileName: string,
  code: string,
  ast: AstNode,
  knownChunks: ReadonlySet<string>,
): RewrittenChunk {
  const edits: TextEdit[] = [];
  const staticDepIndex = new Map<string, number>();
  const staticDeps: string[] = [];
  const dynamicDepSet = new Set<string>();

  const registerStaticDep = (targetFileName: string): string => {
    let idx = staticDepIndex.get(targetFileName);
    if (idx === undefined) {
      idx = staticDeps.length;
      staticDeps.push(targetFileName);
      staticDepIndex.set(targetFileName, idx);
    }
    return `${DEP_TOKEN_PREFIX}${idx}${DEP_TOKEN_SUFFIX}`;
  };

  walkAst(ast, (node) => {
    // 1. Static import / export-from declarations
    if (
      node.type === 'ImportDeclaration' ||
      node.type === 'ExportNamedDeclaration' ||
      node.type === 'ExportAllDeclaration'
    ) {
      const literal = getStringLiteralValue(node.source);
      if (!literal) {
        return;
      }
      const resolved = resolveChunkPath(fileName, literal.value);
      if (resolved && knownChunks.has(resolved)) {
        const token = registerStaticDep(resolved);
        edits.push({
          start: literal.start,
          end: literal.end,
          replacement: JSON.stringify(token),
        });
      }
      return;
    }

    // 2. Dynamic import('./lazy-chunk.js')
    if (
      node.type === 'ImportExpression' &&
      typeof node.start === 'number' &&
      typeof node.end === 'number'
    ) {
      const literal = getStringLiteralValue(node.source);
      if (!literal) {
        return;
      }
      const resolved = resolveChunkPath(fileName, literal.value);
      if (resolved && knownChunks.has(resolved)) {
        dynamicDepSet.add(resolved);
        edits.push({
          start: node.start,
          end: node.end,
          replacement: `globalThis.__JSF__.i(${JSON.stringify(resolved)})`,
        });
      }
      return;
    }

    // 3. import.meta.url -> resolved real HTTP URL instead of blob: URL
    if (
      node.type === 'MemberExpression' &&
      node.computed === false &&
      typeof node.start === 'number' &&
      typeof node.end === 'number' &&
      isAstNode(node.object) &&
      node.object.type === 'MetaProperty' &&
      isAstNode(node.object.meta) &&
      node.object.meta.name === 'import' &&
      isAstNode(node.object.property) &&
      node.object.property.name === 'meta' &&
      isAstNode(node.property) &&
      node.property.type === 'Identifier' &&
      node.property.name === 'url'
    ) {
      edits.push({
        start: node.start,
        end: node.end,
        replacement: `globalThis.__JSF__.u(${JSON.stringify(fileName)})`,
      });
    }
  });

  if (edits.length === 0) {
    return {
      rewrittenCode: code,
      staticDeps,
      dynamicDeps: [...dynamicDepSet],
    };
  }

  // Apply edits back-to-front so earlier offsets stay valid
  edits.sort((a, b) => b.start - a.start);
  let rewritten = code;
  for (const edit of edits) {
    rewritten =
      rewritten.slice(0, edit.start) +
      edit.replacement +
      rewritten.slice(edit.end);
  }

  return {
    rewrittenCode: rewritten,
    staticDeps,
    dynamicDeps: [...dynamicDepSet],
  };
}

/**
 * Wraps a non-entry chunk so that executing its pure-6-char JSFuck file
 * registers its static dependencies and rewritten ESM source into `globalThis.__JSF__`.
 */
export function buildChunkRegistrationWrapper(
  fileName: string,
  staticDeps: readonly string[],
  rewrittenCode: string,
): string {
  return (
    `((g)=>{g.m[${JSON.stringify(fileName)}]=[${JSON.stringify(staticDeps)},${JSON.stringify(rewrittenCode)}];})` +
    `(globalThis.__JSF__||(globalThis.__JSF__={m:{},uMap:{},p:{},loaded:[]}));`
  );
}

/**
 * Wraps an entry chunk with the tiny idempotent multi-chunk ESM loader runtime
 * (~1 KB before compression), registers the entry itself without an extra
 * network round-trip, and boots the entry module graph.
 *
 * The entire returned snippet is subsequently compiled to 100% pure `[]()!+`.
 */
export function buildEntryWrapper(
  entryFileName: string,
  staticDeps: readonly string[],
  rewrittenCode: string,
): string {
  const entryJson = JSON.stringify(entryFileName);
  const depsJson = JSON.stringify(staticDeps);
  const codeJson = JSON.stringify(rewrittenCode);

  return `((e,d,s)=>{` +
    `const g=globalThis.__JSF__||(globalThis.__JSF__={m:{},uMap:{},p:{},loaded:[]});` +
    `g.m||(g.m={});g.uMap||(g.uMap={});g.p||(g.p={});g.loaded||(g.loaded=[]);` +
    `if(!g.base){` +
      `let base="";` +
      `if(typeof document!=="undefined"){` +
        `const list=document.querySelectorAll("script[src]");` +
        `for(let k=0;k<list.length;k++){` +
          `const href=list[k].src;` +
          `const parsed=new URL(href);` +
          `const clean=parsed.origin+parsed.pathname;` +
          `if(clean.endsWith("/"+e)){base=clean.slice(0,clean.length-e.length);break;}` +
        `}` +
        `if(!base)base=document.baseURI;` +
      `}` +
      `g.base=base;` +
    `}` +
    `g.u||(g.u=(f)=>g.base?new URL(f,g.base).href:f);` +
    `const toUrl=(src)=>{` +
      `if(typeof document!=="undefined"&&typeof URL!=="undefined"&&typeof URL.createObjectURL==="function"){` +
        `return URL.createObjectURL(new Blob([src],{type:"text/javascript"}));` +
      `}` +
      `const bytes=new TextEncoder().encode(src);` +
      `let bin="";for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);` +
      `return "data:text/javascript;base64,"+btoa(bin);` +
    `};` +
    `const track=(fileName,chars,pure,decodeMs,role)=>{` +
      `if(!g.loaded.some((x)=>x.fileName===fileName)){` +
        `g.loaded.push({fileName,chars,pure,decodeMs,role});` +
        `if(typeof g.onChunkLoaded==="function")g.onChunkLoaded({fileName,chars,pure,decodeMs,role});` +
      `}` +
    `};` +
    `g.f||(g.f=async(f,role)=>{` +
      `if(g.m[f])return g.m[f];` +
      `if(!g.p["f:"+f]){` +
        `g.p["f:"+f]=(async()=>{` +
          `const t0=typeof performance!=="undefined"?performance.now():Date.now();` +
          `const txt=g.read?await g.read(f):await fetch(g.u(f)).then((r)=>{` +
            `if(!r.ok)throw new Error("JSFuck chunk HTTP "+r.status+": "+f);` +
            `return r.text();` +
          `});` +
          `const pure=txt.length>0&&/^[\\[\\]()!+]+$/.test(txt);` +
          `await Function("return("+txt+")")();` +
          `const t1=typeof performance!=="undefined"?performance.now():Date.now();` +
          `track(f,txt.length,pure,Number((t1-t0).toFixed(1)),role||"chunk");` +
          `if(!g.m[f])throw new Error("JSFuck chunk did not register: "+f);` +
          `return g.m[f];` +
        `})();` +
      `}` +
      `return g.p["f:"+f];` +
    `});` +
    `g.b||(g.b=async(f,role)=>{` +
      `if(g.uMap[f])return g.uMap[f];` +
      `if(!g.p["b:"+f]){` +
        `g.p["b:"+f]=(async()=>{` +
          `const rec=await g.f(f,role);` +
          `const depUrls=await Promise.all(rec[0].map((dep)=>g.b(dep,"static-dep")));` +
          `let src=rec[1];` +
          `for(let i=0;i<depUrls.length;i++){` +
            `src=src.replaceAll(${JSON.stringify(DEP_TOKEN_PREFIX)}+i+${JSON.stringify(DEP_TOKEN_SUFFIX)},depUrls[i]);` +
          `}` +
          `const url=toUrl(src);` +
          `g.uMap[f]=url;` +
          `return url;` +
        `})();` +
      `}` +
      `return g.p["b:"+f];` +
    `});` +
    `g.i||(g.i=async(f,role)=>{` +
      `const url=await g.b(f,role||"dynamic-lazy");` +
      `return Function("u","return import(u)")(url);` +
    `});` +
    `g.m[e]=[d,s];` +
    `g.ready=g.i(e,"entry");` +
  `})(${entryJson},${depsJson},${codeJson});`;
}
