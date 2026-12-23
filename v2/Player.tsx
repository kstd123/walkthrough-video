import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import { Film, type Props } from './Film.tsx';
import { compile } from './plan.ts';
import { changeSteps, type EditorModel, type Changes } from './editor.ts';
import type { Options } from './common.ts';
const data = (window as any).walkthrough as Props & { editor?: EditorModel };
function Review() {
  const p = useRef<PlayerRef>(null),
    editor = data.editor;
  const [n, setFrame] = useState(0);
  const [hd, setHD] = useState(false);
  const [history, setHistory] = useState<Changes[]>([]);
  const patch = history.at(-1);
  const { plan, doc, error } = useMemo(() => {
    try {
      if (!editor || !patch) return { plan: data.plan, doc: editor?.doc };
      const doc = changeSteps(editor.doc, patch, editor.tl.captureId);
      const plan = compile(editor.tl, doc, data.plan.template, {
        ...editor.opts,
        brandData: data.plan.brand,
      });
      return { plan, doc };
    } catch (err) {
      return { plan: data.plan, doc: editor?.doc, error: String(err) };
    }
  }, [patch]);
  useEffect(() => {
    const ref = p.current!;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    ref.addEventListener('frameupdate', onFrame);
    return () => ref.removeEventListener('frameupdate', onFrame);
  }, []);
  const seek = (v: number) => {
    p.current?.pause();
    p.current?.seekTo(Math.max(0, Math.min(v, plan.frames.length - 1)));
  };
  const f = plan.frames[Math.min(n, plan.frames.length - 1)];
  const step = doc?.steps?.find((s: Options) => s.step === f.step);
  function update(change: Options) {
    if (!editor || !step) return;
    p.current?.pause();
    const steps = structuredClone(patch?.steps ?? []);
    let item = steps.find((s) => s.id === step.id);
    if (!item) {
      item = { id: step.id };
      steps.push(item);
    }
    Object.assign(item, change);
    setHistory([...history.slice(-59), { captureId: editor.tl.captureId, steps }]);
  }
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(patch, null, 2)], { type: 'application/json' }),
    );
    a.download = 'walkthrough-changes.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  const inputProps = useMemo(
    () => ({
      plan,
      audio: patch ? '' : data.audio,
      logo: data.logo,
      media: hd ? './full/' : './proxy/',
    }),
    [plan, hd, patch],
  );
  const overrides = patch?.steps.find((s) => s.id === step?.id);
  return (
    <main>
      <header>
        <b>{plan.brand.name || 'Walkthrough'}</b>
        <span>
          {plan.width} × {plan.height} · {plan.fps} fps
        </span>
      </header>
      <div className="stage">
        <Player
          ref={p}
          component={Film}
          inputProps={inputProps}
          durationInFrames={plan.frames.length}
          compositionWidth={plan.width}
          compositionHeight={plan.height}
          fps={plan.fps}
          controls
          spaceKeyToPlayOrPause
          style={{
            maxWidth: '100%',
            width: Math.min(1100, (window.innerHeight * 0.58 * plan.width) / plan.height),
          }}
        />
      </div>
      <nav>
        <button onClick={() => seek(n - 1)}>上一帧</button>
        <button onClick={() => seek(n + 1)}>下一帧</button>
        <button aria-pressed={hd} onClick={() => setHD(!hd)}>
          {hd ? '原尺寸素材' : '轻量预览'}
        </button>
        <span>
          {(n / plan.fps).toFixed(2)} 秒 · 第 {n + 1} 帧 ·{' '}
          {f.card ? '标题卡' : '步骤 ' + (f.step + 1) + ' · ' + f.camera.z.toFixed(2) + '×'}
        </span>
      </nav>
      <section>
        {plan.decisions.map((d, i) => (
          <button
            key={i}
            onClick={() => seek(d.end)}
            aria-pressed={n >= d.frame && n < (plan.decisions[i + 1]?.frame ?? plan.frames.length)}
          >
            {(d.frame / plan.fps).toFixed(1)}s　{d.reason}
          </button>
        ))}
      </section>
      {editor && (
        <section aria-label="编辑当前步骤">
          {step && !f.card && (
            <>
              <label>
                字幕
                <input
                  key={'c' + step.id}
                  value={overrides?.caption ?? step.caption ?? ''}
                  placeholder="添加步骤字幕"
                  maxLength={160}
                  onChange={(e) => update({ caption: e.target.value })}
                />
              </label>
              <label>
                镜头
                <select
                  value={step.lock ? 'lock' : step.zoom === false ? 'wide' : (step.zoom ?? 'auto')}
                  onChange={(e) => {
                    const v = e.target.value;
                    update({
                      lock: v === 'lock',
                      zoom: v === 'wide' ? false : ['auto', 'lock'].includes(v) ? 'auto' : Number(v),
                    });
                  }}
                >
                  <option value="auto">自动</option>
                  <option value="lock">锁定</option>
                  <option value="wide">全景</option>
                  {[
                    ...new Set([1.2, 1.4, 1.6, ...(typeof step.zoom === 'number' ? [step.zoom] : [])]),
                  ].map((z) => (
                    <option key={z} value={z}>
                      {z}×
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={(step.holdMs || 0) > 59000}
                onClick={() => update({ holdMs: (step.holdMs || 0) + 1000 })}
              >
                停留 +1 秒
              </button>
            </>
          )}
          {patch && (
            <>
              <button
                onClick={() => {
                  p.current?.pause();
                  setHistory(history.slice(0, -1));
                }}
              >
                撤销
              </button>
              <button disabled={!!error} onClick={download}>
                保存修改文件
              </button>
            </>
          )}
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {plan.warnings.map((w, i) => (
        <p key={i}>{w}</p>
      ))}
      <small>
        {patch
          ? '试剪时静音。将修改文件交给 Skill，重新生成配音和成片。原始时间线保持不变。'
          : '跳到镜头后可试改当前步骤，也可以直接告诉助手怎么剪。'}
      </small>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Review />);
