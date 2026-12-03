import { useMemo, useState } from 'react';
import {
  analyze,
  encode,
  type EncodeAnalysis,
} from '@vite-plugin-jsfuck/core';

type LabMode = 'compact' | 'classic';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function LazyLab() {
  const [labInput, setLabInput] = useState(
    'return "你好 JSFuck 多文件懒加载! 6 * 7 = " + (6 * 7) + " 🎉";',
  );
  const [labMode, setLabMode] = useState<LabMode>('classic');
  const [runOutput, setRunOutput] = useState<string>('');
  const [runError, setRunError] = useState<string>('');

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
    <div data-testid="lazy-lab-mounted">
      <div className="lab-header">
        <div>
          <div className="status-pill ok" data-testid="lazy-loaded-badge">
            React.lazy 异步纯 6 字符分片加载成功
          </div>
          <p className="note">
            该组件与 <code>@vite-plugin-jsfuck/core</code> 均通过独立纯{' '}
            <code>[]()!+</code> 分片按需加载，并共享同一个{' '}
            <code>react-vendor</code> 单例模块。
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
          <span>原始：{formatBytes(compiledLab.analysis.originalBytes)}</span>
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
    </div>
  );
}
