# JSFuck 原理与 Vite 8 / Rolldown 编译器深度研究

本文档记录了我们在研究 [jsfuck.com](https://jsfuck.com/) 与 [aemkei/jsfuck](https://github.com/aemkei/jsfuck) 过程中梳理的 JavaScript 隐式类型转换机制，以及将其工程化为 **Vite 8 / Rolldown 编译器插件** 时解决的关键挑战。

---

## 1. JavaScript 的“妙妙特性”：6 字符图灵完备推导阶梯

JSFuck 仅使用 **`[`、`]`、`(`、`)`、`!`、`+`** 这 6 个字符即可表示并执行任意 JavaScript 代码。它的推导阶梯如下：

### Tier 0：布尔值与数字
- `![]` $\rightarrow$ `false`（空数组为 truthy，逻辑非为 `false`）
- `!![]` $\rightarrow$ `true`
- `+[]` $\rightarrow$ `0`（一元 `+` 触发 `Number([].toString())` $\rightarrow$ `Number("")` $\rightarrow$ `0`）
- `+!+[]` $\rightarrow$ `1`（`!0` 为 `true`，`+true` 为 `1`）
- `![ ]+[]` $\rightarrow$ `"false"`，`!![]+[]` $\rightarrow$ `"true"`，`[][[]]+[]` $\rightarrow$ `"undefined"`，`+[![]]+[]` $\rightarrow$ `"NaN"`
- `+(1 + "e" + 1000) + []` $\rightarrow$ `"Infinity"`

### Tier 1：原型方法与原生字符串
仅用 `false`、`true`、`undefined` 中已提取的字母，就足以拼出两个核心数组方法名：
- `"entries"`（全部字母来自 `false`/`true`/`undefined`）：
  `[]["entries"]() + []` $\rightarrow$ `"[object Array Iterator]"`
  由此稳定提取出 `[`、`o`、`b`、`j`、`c`、空格、`A`、`]`。
- `"flat"`（全部字母来自 `false`/`true`）：
  `[]["flat"] + []` $\rightarrow$ `"function flat() { [native code] }"`
  按 ES2019 规范，`function flat() {` 的前 17 个字符在所有 JS 引擎中严格一致，由此稳定提取 `(`、`)`、`{`。

### Tier 2：拿到 `Function` 构造器（代码执行的万能钥匙）
利用前面拿到的字母拼出 `"constructor"`：
- `[]["flat"]["constructor"]` $\rightarrow$ **`Function`**
- `[]["constructor"]` $\rightarrow$ `Array`
- `(+[])["constructor"]` $\rightarrow$ `Number`
- `([]+[])["constructor"]` $\rightarrow$ `String`
- `(![] )["constructor"]` $\rightarrow$ `Boolean`

在浏览器 `<script type="module">`（严格模式）与 Node.js ESM 下，`[]["flat"]["constructor"](code)()` 均无需依赖非严格模式特性，可稳定执行任意字符串代码。

### Tier 3：零废弃 API 覆盖全字符集（现代改进）
经典的 `aemkei/jsfuck` 依赖已废弃或属于 Annex B 的 `escape()`、`unescape()`、`String.prototype.italics()`、`fontcolor()` 等接口。在 `@vite-plugin-jsfuck/core` 中，我们改为完全基于现代标准的推导链：
1. 利用 `Number.prototype.toString(radix)`（`10..35` 对应进制 `11..36`）推导全部小写字母 `a`–`z`；
2. 利用 `[[]]["concat"]([[]]) + []` 推导 `,`；利用 `1.1e+21` 和 `1e-7` 推导 `.`、`+`、`-`；
3. 利用 WHATWG & Node.js 标准全局函数 **`btoa`**（全小写字母）：
   `Function("return btoa")()("0 ")` $\rightarrow$ `"MCA="` $\rightarrow$ 立即拿到大写 **`C`**；
4. 拼出标准方法 **`String.fromCharCode`**（`([]+[])["constructor"]["fromCharCode"]`），即可零依赖、跨引擎稳定表达全部 UTF-16 / 中文 / Emoji 字符。

---

## 2. 面向 Vite 8 / Rolldown 的三大工程难题与解法

### 难题一：Oxc Minifier 会“反编译” JSFuck
Vite 8 底层采用 Rolldown，输出管线顺序为：
`renderStart` $\rightarrow$ `renderChunk` $\rightarrow$ **`Oxc Minifier`** $\rightarrow$ `augmentChunkHash` $\rightarrow$ **`generateBundle`** $\rightarrow$ `writeBundle`。

如果在 `renderChunk` 编码，Oxc 压缩器会把 `![]+[]` 常量折叠回 `"false"`。因此插件必须在 **`generateBundle`（`order: 'post'`）** 中改写 `chunk.code`——既对最小体积的压缩后代码进行编码，又完全避开压缩器常量折叠。

### 难题二：React 产物 1000 倍体积膨胀 & AST 解析器栈溢出
一个压缩后的 React 19 应用约 185 KB：
- **经典逐字符 JSFuck**：膨胀至 ~150 MB，且十余万个左结合 `+` 节点容易导致解析器递归爆栈。
- **平衡二叉树拼接（`tree.ts`）**：按叶子分块后两两归并，将 AST 深度压到 $O(\log N)$。
- **高密度自举 6 字符编码（`compact` 模式）**：
  1. 将 UTF-8 源码通过哈希链加速的同步 **LZSS** 压缩；
  2. 将每个字节（8 bit）拆成 4 个最短 JSFuck 字符串原语（各携 2 bit）：
     - `00` $\rightarrow$ `![]`（`"false"`，仅 4 字符 `+![]`）
     - `01` $\rightarrow$ `!![]`（`"true"`，仅 5 字符 `+!![]`）
     - `10` $\rightarrow$ `[+[]]`（`"0"`，仅 6 字符 `+[+[]]`）
     - `11` $\rightarrow$ `[][[]]`（`"undefined"`，仅 7 字符 `+[][[]]`）
     平均每压缩字节仅 **22 字符**！
  3. 外层采用无逗号的柯里化自举调用：
     ```js
     []["flat"]["constructor"]("return s=>{<LZSS+4-token同步解码器>}")()(tokenStream)
     ```
  最终产物依然 **100% 严格仅包含 `[]()!+`**，而完整 React 应用体积从 ~150 MB 缩减到约 **~1.5–2 MB**（Gzip 后仅几十 KB），且**完全同步执行**。

### 难题三：ESM 静态 `import`/`export` 限制
`Function(...)()` 内部不允许顶层 `import`/`export` 或 `import.meta`。`vite-plugin-jsfuck` 默认开启 `singleChunk: true`，通过 Vite 8 / Rolldown 的 `build.rolldownOptions.output.codeSplitting: false` 自动将应用打包为单个自包含入口 Chunk，并在插件内检测静态 ESM 语法以防误用。
