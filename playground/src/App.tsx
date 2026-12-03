import { lazy, Suspense, useEffect, useState } from 'react';
import './App.css';

const LazyLab = lazy(() => import('./LazyLab.tsx'));

interface LoadedChunkRecord {
  readonly fileName: string;
  readonly chars: number;
  readonly pure: boolean;
  readonly decodeMs: number;
  readonly role: string;
}

interface JSFuckRuntimeGlobal {
  loaded?: LoadedChunkRecord[];
  onChunkLoaded?: (record: LoadedChunkRecord) => void;
}

interface EntryInspection {
  readonly status: 'loading' | 'dev' | 'inspected' | 'error';
  readonly scriptUrl?: string;
  readonly isPure?: boolean;
  readonly totalChars?: number;
  readonly uniqueChars?: readonly string[];
  readonly preview?: string;
  readonly errorMessage?: string;
}

const PURE_JSFUCK_RE = /^[\[\]()!+]+$/;

export default function App() {
  const [count, setCount] = useState(0);
  const [uptimeSeconds, setUptimeSeconds] = useState(0);
  const [showLazyLab, setShowLazyLab] = useState(false);
  const [inspection, setInspection] = useState<EntryInspection>({
    status: 'loading',
  });
  const [loadedChunks, setLoadedChunks] = useState<readonly LoadedChunkRecord[]>(
    () => {
      const runtime = (globalThis as { __JSF__?: JSFuckRuntimeGlobal }).__JSF__;
      return runtime?.loaded ? [...runtime.loaded] : [];
    },
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setUptimeSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const host = globalThis as { __JSF__?: JSFuckRuntimeGlobal };
    const runtime = host.__JSF__;
    if (!runtime) return;

    if (runtime.loaded) {
      setLoadedChunks([...runtime.loaded]);
    }

    const prevHandler = runtime.onChunkLoaded;
    runtime.onChunkLoaded = (record) => {
      prevHandler?.(record);
      setLoadedChunks((prev) =>
        prev.some((x) => x.fileName === record.fileName)
          ? prev
          : [...prev, record],
      );
    };

    return () => {
      runtime.onChunkLoaded = prevHandler;
    };
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV) {
      setInspection({ status: 'dev' });
      return;
    }

    const scriptEl = document.querySelector<HTMLScriptElement>(
      'script[type="module"][src]',
    );
    const scriptUrl = scriptEl?.getAttribute('src') ?? undefined;
    if (!scriptUrl) {
      setInspection({
        status: 'error',
        errorMessage: '未找到 <script type="module" src="..."> 入口标签',
      });
      return;
    }

    let cancelled = false;
    fetch(scriptUrl)
      .then((res) => res.text())
      .then((text) => {
        if (cancelled) return;
        const uniqueChars = [...new Set(text)].sort();
        setInspection({
          status: 'inspected',
          scriptUrl,
          isPure: text.length > 0 && PURE_JSFUCK_RE.test(text),
          totalChars: text.length,
          uniqueChars,
          preview: text.slice(0, 220),
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setInspection({
          status: 'error',
          scriptUrl,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const allChunksPure =
    inspection.isPure === true && loadedChunks.every((chunk) => chunk.pure);

  return (
    <main className="page">
      <header className="hero">
        <div className="badge">Vite 8 + Rolldown + React 19 · Multi-Chunk</div>
        <h1>vite-plugin-jsfuck Playground</h1>
        <p className="subtitle">
          支持多文件拆包与 <code>React.lazy</code> 按需加载——每一个拆出的{' '}
          <code>.js</code> 产物均为 100% 纯 <code>[ ] ( ) ! +</code> 六字符 JSFuck。
        </p>
      </header>

      <section className="grid">
        <article className="card" data-testid="purity-card">
          <h2>1. 多文件纯 6 字符产物监控</h2>
          {inspection.status === 'loading' && <p>正在检查页面加载的 JS 产物…</p>}
          {inspection.status === 'dev' && (
            <p className="note">
              当前处于 <strong>vite dev</strong> 开发模式（保留极速 HMR）。运行{' '}
              <code>pnpm build:playground &amp;&amp; pnpm preview:playground</code>{' '}
              即可检测多文件纯 6 字符生产产物。
            </p>
          )}
          {inspection.status === 'error' && (
            <p className="error">检查失败：{inspection.errorMessage}</p>
          )}
          {inspection.status === 'inspected' && (
            <div className="purity-details">
              <div
                className={`status-pill ${allChunksPure ? 'ok' : 'fail'}`}
                data-testid="purity-status"
              >
                {allChunksPure
                  ? `100% 纯 6 字符 JSFuck 验证通过（已加载 ${1 + loadedChunks.length} 个文件）`
                  : '检测到非 JSFuck 字符'}
              </div>
              <dl className="metrics">
                <div>
                  <dt>入口文件</dt>
                  <dd>
                    <code>{inspection.scriptUrl}</code>
                  </dd>
                </div>
                <div>
                  <dt>入口字符数</dt>
                  <dd>{inspection.totalChars?.toLocaleString()} chars</dd>
                </div>
                <div>
                  <dt>唯一字符集 ({inspection.uniqueChars?.length})</dt>
                  <dd>
                    <code data-testid="purity-charset">
                      {inspection.uniqueChars?.join(' ')}
                    </code>
                  </dd>
                </div>
              </dl>

              {loadedChunks.length > 0 && (
                <div className="chunk-list" data-testid="loaded-chunks">
                  <div className="chunk-list-title">
                    运行时已加载的子分片（每个均实时校验 `/^[\[\]()!+]+$/`）：
                  </div>
                  <ul>
                    {loadedChunks.map((chunk) => (
                      <li key={chunk.fileName}>
                        <code>{chunk.fileName}</code>
                        <span className="chunk-meta">
                          {chunk.role} · {chunk.chars.toLocaleString()} chars ·{' '}
                          {chunk.decodeMs}ms · {chunk.pure ? '✅ 纯6字符' : '❌'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <pre className="code-preview">{inspection.preview}…</pre>
            </div>
          )}
        </article>

        <article className="card" data-testid="react-card">
          <h2>2. React 运行时验证</h2>
          <p className="note">
            验证多文件拆包（<code>react-vendor</code> + <code>index</code>）下
            React Hooks、事件处理与 UTF-8 字符均正常工作：
          </p>
          <div className="runtime-row">
            <button
              type="button"
              className="primary-btn"
              data-testid="counter-btn"
              onClick={() => setCount((c) => c + 1)}
            >
              点击计数：{count}
            </button>
            <span className="uptime">运行时长：{uptimeSeconds}s</span>
          </div>
          <div className="unicode-box" data-testid="unicode-box">
            UTF-8 / Emoji 校验：你好，世界！🎉 <code>[]()!+</code>
          </div>
        </article>
      </section>

      <section className="card lab-card" data-testid="lab-card">
        <h2>3. React.lazy 按需懒加载实验室（套娃编译器）</h2>
        {!showLazyLab ? (
          <div className="lazy-gate">
            <p className="note">
              点击下方按钮触发 <code>React.lazy(() =&gt; import('./LazyLab.tsx'))</code>
              ，按需通过网络拉取独立的纯 6 字符 <code>LazyLab</code> 与{' '}
              <code>jsfuck-core</code> 分片，并在上方监控列表实时显示！
            </p>
            <button
              type="button"
              className="primary-btn"
              data-testid="load-lazy-btn"
              onClick={() => setShowLazyLab(true)}
            >
              按需加载 React.lazy 纯 6 字符分片
            </button>
          </div>
        ) : (
          <Suspense fallback={<p className="note">正在拉取并解码纯 6 字符懒加载分片…</p>}>
            <LazyLab />
          </Suspense>
        )}
      </section>
    </main>
  );
}
