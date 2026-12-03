import { useEffect, useMemo, useState } from 'react';
import {
  analyze,
  encode,
  isPureJSFuck,
  type EncodeAnalysis,
} from '@vite-plugin-jsfuck/core';
import './App.css';

interface BundleInspection {
  readonly status: 'loading' | 'dev' | 'inspected' | 'error';
  readonly scriptUrl?: string;
  readonly isPure?: boolean;
  readonly totalChars?: number;
  readonly uniqueChars?: readonly string[];
  readonly preview?: string;
  readonly errorMessage?: string;
}

type LabMode = 'compact' | 'classic';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function App() {
  const [count, setCount] = useState(0);
  const [uptimeSeconds, setUptimeSeconds] = useState(0);
  const [inspection, setInspection] = useState<BundleInspection>({
    status: 'loading',
  });

  const [labInput, setLabInput] = useState(
    'return "你好 JSFuck! 6 * 7 = " + (6 * 7) + " 🎉";',
  );
  const [labMode, setLabMode] = useState<LabMode>('classic');
  const [runOutput, setRunOutput] = useState<string>('');
  const [runError, setRunError] = useState<string>('');

  useEffect(() => {
    const timer = window.setInterval(() => {
      setUptimeSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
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
          isPure: isPureJSFuck(text),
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

  const compiledLab = useMemo<{
    encoded: string;
    analysis: EncodeAnalysis;
    error: string | null;
  }>(() => {
    try {
      const wrappedSource = `globalThis.__jsfuck_lab_out__ = (() => {\n${labInput}\n})();`;
      const encoded = encode(wrappedSource, { mode: labMode });
      return {
        encoded,
        analysis: analyze(wrappedSource, encoded),
        error: null,
      };
    } catch (err: unknown) {
      return {
        encoded: '',
        analysis: analyze('', ''),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [labInput, labMode]);

  const handleRunCompiled = () => {
    setRunError('');
    setRunOutput('');
    if (!compiledLab.encoded) return;
    try {
      const host = globalThis as Record<string, unknown>;
      delete host.__jsfuck_lab_out__;
      new Function(`"use strict"; ${compiledLab.encoded}`)();
      const result = host.__jsfuck_lab_out__;
      delete host.__jsfuck_lab_out__;
      setRunOutput(
        typeof result === 'string' ? result : JSON.stringify(result, null, 2),
      );
    } catch (err: unknown) {
      setRunError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <main className="page">
      <header className="hero">
        <div className="badge">Vite 8 + Rolldown + React 19</div>
        <h1>vite-plugin-jsfuck Playground</h1>
        <p className="subtitle">
          整个 React 生产产物已被编译为 100% 仅由{' '}
          <code>[ ] ( ) ! +</code> 六个字符组成的纯 JSFuck 代码。
        </p>
      </header>

      <section className="grid">
        <article className="card" data-testid="purity-card">
          <h2>1. 产物 6 字符纯净度自检</h2>
          {inspection.status === 'loading' && <p>正在检查页面加载的 JS 产物…</p>}
          {inspection.status === 'dev' && (
            <p className="note">
              当前处于 <strong>vite dev</strong> 开发模式（保留极速 HMR）。运行{' '}
              <code>pnpm build:playground &amp;&amp; pnpm preview:playground</code>{' '}
              即可检测编译后的纯 6 字符生产产物。
            </p>
          )}
          {inspection.status === 'error' && (
            <p className="error">检查失败：{inspection.errorMessage}</p>
          )}
          {inspection.status === 'inspected' && (
            <div className="purity-details">
              <div
                className={`status-pill ${inspection.isPure ? 'ok' : 'fail'}`}
                data-testid="purity-status"
              >
                {inspection.isPure
                  ? '100% 纯 6 字符 JSFuck 验证通过'
                  : '检测到非 JSFuck 字符'}
              </div>
              <dl className="metrics">
                <div>
                  <dt>产物路径</dt>
                  <dd>
                    <code>{inspection.scriptUrl}</code>
                  </dd>
                </div>
                <div>
                  <dt>产物字符数</dt>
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
              <pre className="code-preview">{inspection.preview}…</pre>
            </div>
          )}
        </article>

        <article className="card" data-testid="react-card">
          <h2>2. React 运行时验证</h2>
          <p className="note">
            验证 React Hooks、事件处理与 UTF-8 多语言字符在纯 6 字符编译后全部工作正常：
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
        <div className="lab-header">
          <div>
            <h2>3. 在线 JSFuck 实验室（套娃编译器）</h2>
            <p className="note">
              在已被 JSFuck 编译的 React 应用中，实时调用{' '}
              <code>@vite-plugin-jsfuck/core</code> 编译并执行任意 JS 代码。
            </p>
          </div>
          <div className="mode-toggle" role="group" aria-label="编码模式">
            <button
              type="button"
              className={labMode === 'classic' ? 'active' : ''}
              onClick={() => setLabMode('classic')}
            >
              classic（经典逐字符）
            </button>
            <button
              type="button"
              className={labMode === 'compact' ? 'active' : ''}
              onClick={() => setLabMode('compact')}
            >
              compact（LZSS + 4-token）
            </button>
          </div>
        </div>

        <textarea
          className="lab-input"
          rows={3}
          value={labInput}
          onChange={(e) => setLabInput(e.target.value)}
          data-testid="lab-input"
        />

        <div className="lab-bar">
          <div className="lab-stats">
            <span>
              原始：{formatBytes(compiledLab.analysis.originalBytes)}
            </span>
            <span>
              编译后：{formatBytes(compiledLab.analysis.encodedBytes)}
            </span>
            <span>膨胀率：{compiledLab.analysis.expansionRatio}x</span>
            <span>
              字符集：<code>{compiledLab.analysis.uniqueChars.join('')}</code>
            </span>
          </div>
          <button
            type="button"
            className="primary-btn"
            data-testid="lab-run-btn"
            onClick={handleRunCompiled}
          >
            执行 6 字符编译产物
          </button>
        </div>

        {compiledLab.error && <p className="error">{compiledLab.error}</p>}
        {runOutput && (
          <div className="run-result" data-testid="lab-output">
            执行结果：<code>{runOutput}</code>
          </div>
        )}
        {runError && <p className="error">执行错误：{runError}</p>}

        <pre className="code-preview lab-preview">
          {compiledLab.encoded.slice(0, 600)}
          {compiledLab.encoded.length > 600 ? '…' : ''}
        </pre>
      </section>
    </main>
  );
}
