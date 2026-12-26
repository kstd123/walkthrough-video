// timeline.mjs — the editable intermediate description ("timeline.edit.json").
//
// After every capture, walkthrough-video writes <out>/timeline.edit.json: one entry
// per storyboard step with its caption, zoom and scene text, plus the card text and
// global camera settings. `render --timeline` / `edit` apply that file on top of the
// saved capture (capture/timeline.json stays the untouched log) and re-render, so
// changing a caption or a zoom never re-opens the browser.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const EDIT_FILE = 'timeline.edit.json';
const PRESENTATION_KEYS = new Set(['caption', 'captionStyle', 'zoom', 'zoomOut', 'title', 'subtitle', 'scene']);

function stepAction(s) {
  return s.action || ['goto', 'click', 'type', 'hover', 'scroll', 'press', 'wait', 'caption', 'scene', 'clear'].find((k) => k in s) || null;
}

// Everything about a step except what the renderer can change afterwards.
export function actionSignature(steps) {
  const sig = (steps || []).map((s) => {
    const o = { action: stepAction(s) };
    for (const k of Object.keys(s).sort()) if (!PRESENTATION_KEYS.has(k) && k !== 'action') o[k] = s[k];
    return o;
  });
  return crypto.createHash('sha1').update(JSON.stringify(sig)).digest('hex').slice(0, 16);
}

function rel(from, to) {
  const r = path.relative(from, to);
  return r || '.';
}

// Assign recorded events to the storyboard step that produced them.
function eventsByStep(timeline) {
  const steps = timeline.steps || [];
  const map = new Map(steps.map((s) => [s.i, []]));
  for (const e of timeline.events || []) {
    if (!['caption', 'focus', 'scene', 'zoomout'].includes(e.type)) continue;
    // zero-length steps (caption, scene) share their start time with the next step:
    // pick the first step that starts at the event time, otherwise the last step started before it.
    if (map.has(e.step)) { map.get(e.step).push(e); continue; }
    const same = steps.filter((s) => Math.abs(s.t - e.t) <= 0.0015);
    let owner = same.length ? same[0] : null;
    if (!owner) for (const s of steps) if (s.t <= e.t) owner = s;
    if (!owner) owner = steps[0];
    if (e.type === 'zoomout' && owner && Math.abs(owner.t - e.t) <= 0.0015) {
      const prev = steps[steps.indexOf(owner) - 1];  // zoomOut is pushed at the end of its step
      if (prev) owner = prev;
    }
    if (owner) map.get(owner.i).push(e);
  }
  return map;
}

export function buildEditTimeline({ timeline, storyboard, storyboardPath, outDir, captureDir }) {
  const byStep = eventsByStep(timeline);
  const sbSteps = (storyboard && storyboard.steps) || [];
  const meta = timeline.meta || {};
  const steps = (timeline.steps || []).map((rec) => {
    const sb = sbSteps[rec.i] || {};
    const evs = byStep.get(rec.i) || [];
    const cap = evs.find((e) => e.type === 'caption');
    const foc = evs.find((e) => e.type === 'focus');
    const scn = evs.find((e) => e.type === 'scene');
    const out = { step: rec.i, ...(rec.id ? {id:rec.id} : {}), action: rec.action, start: rec.t, end: rec.end ?? rec.t, ok: rec.ok !== false };
    // Keep the automatic portion separate. A new recording can have an
    // entirely different amount of settled time, or use the live clock.
    if (rec.readHoldMs) out.holdMs = out.readHoldMs = rec.readHoldMs;
    const target = sb.target ?? sb[rec.action];
    if (typeof target === 'string' && !['caption', 'scene', 'wait'].includes(rec.action)) out.target = target;
    if (!rec.id && rec.action === 'type') out.typed = sb.text ?? sb.type;
    if (rec.action === 'caption') out.caption = cap ? cap.text : (sb.text ?? sb.caption ?? null);
    else if (sb.caption != null || cap) out.caption = cap ? cap.text : null;
    if (foc) out.zoom = foc.zoom === undefined ? 'auto' : foc.zoom;
    if (sb.zoomOut || evs.some((e) => e.type === 'zoomout')) out.zoomOut = true;
    if (rec.action === 'scene' || scn) { out.title = scn ? scn.title : (sb.title ?? sb.scene ?? ''); out.subtitle = scn ? (scn.subtitle || '') : (sb.subtitle || ''); }
    if (rec.ok === false) out.error = rec.error;
    return out;
  });
  return {
    kind: 'walkthrough-video/timeline',
    version: 1,
    about: 'Editable description of the finished video. Change captions, zoom, scene or card text and run: walkthrough edit <this file>. Changing action/target/typed text needs a re-record: walkthrough rerun <this file>.',
    source: {
      storyboard: storyboardPath ? rel(outDir, storyboardPath) : null,
      storyboardDir: storyboardPath ? rel(outDir, path.dirname(storyboardPath)) : null,
      capture: rel(outDir, captureDir),
      recordedAt: new Date().toISOString(),
      actionSignature: actionSignature(sbSteps),
    },
    cards: {
      title: meta.title ?? null,
      tagline: meta.tagline ?? null,
      outro: { headline: (meta.outro && meta.outro.headline) ?? null, cta: (meta.outro && meta.outro.cta) ?? null },
    },
    camera: { scale: null, maxScale: null, ease: null, release: null },
    steps,
  };
}

export function writeEditTimeline(opts) {
  const doc = buildEditTimeline(opts);
  const file = path.join(opts.outDir, EDIT_FILE);
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
  return file;
}

export function readEditTimeline(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (doc.kind && doc.kind !== 'walkthrough-video/timeline') throw new Error(file + ' is not a walkthrough-video timeline');
  if (!Array.isArray(doc.steps)) throw new Error(file + ': missing "steps" array');
  return doc;
}

export function resolveFromTimeline(timelineFile, doc) {
  const dir = path.dirname(path.resolve(timelineFile));
  const capture = path.resolve(dir, (doc.source && doc.source.capture) || 'capture');
  let storyboard = null, storyboardDir = dir;
  if (doc.source && doc.source.storyboard) {
    storyboard = path.resolve(dir, doc.source.storyboard);
    storyboardDir = doc.source.storyboardDir ? path.resolve(dir, doc.source.storyboardDir) : path.dirname(storyboard);
  }
  return { dir, capture, storyboard, storyboardDir };
}

// Compare the storyboard on disk with the one that was recorded.
export function actionChanges(doc, storyboardPath) {
  if (!storyboardPath || !fs.existsSync(storyboardPath) || !doc.source || !doc.source.actionSignature) return null;
  const sb = JSON.parse(fs.readFileSync(storyboardPath, 'utf8'));
  return actionSignature(sb.steps) !== doc.source.actionSignature;
}
