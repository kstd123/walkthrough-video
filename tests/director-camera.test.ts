import test from 'node:test';
import assert from 'node:assert/strict';
import { read, root, type Ev, type Timeline } from '../packages/cli/src/common.ts';
import { compile } from '../packages/cli/src/plan.ts';
import { quality, deliveryQuality, sourceCadence } from '../packages/cli/src/quality.ts';
import { localModel } from '../packages/cli/src/editor.ts';
import { projectedBox } from '../packages/cli/src/visual.ts';

const tpl = read(root + '/templates/gradient-launch.json');
const opts = { aspect: '16:9', fps: 60, 'no-cards': true };
const viewport = { width: 1400, height: 820 };
const full = { x: 0, y: 0, w: viewport.width, h: viewport.height };

type Action = [number, string, Omit<Ev, 'step'>[]];
function recording(actions: Action[], duration: number): Timeline {
  return {
    mode: 'standard', captureId: 'sample', meta: { directed: true }, viewport,
    capture: { width: 2 * viewport.width, height: 2 * viewport.height }, calibration: {},
    duration, warnings: [], privacy: { enabled: true, samples: [{ t: 0, boxes: [] }] },
    steps: actions.map(([t, action], i) =>
      ({ i, t, action, ok: true, end: actions[i + 1]?.[0] ?? duration, id: String(i) })),
    events: actions.flatMap(([,, events], step) => events.map(e => ({ ...e, step }))),
    frames: Array.from({ length: Math.ceil(duration * 30) }, (_, idx) =>
      ({ idx, file: idx + '.jpg', t: idx / 30 })),
  };
}
function click(t: number, x: number, y: number) {
  const box = { x: x - 14, y: y - 12, w: 28, h: 24 };
  return [{ type: 'focus', box, t: t - 0.22 }, { type: 'cursor', x, y, t: t - 0.05 },
    { type: 'click', x, y, box, t }];
}
function controls() {
  return recording([
    [0, 'wait', []],
    [1.5, 'click', click(2, 240, 311)],
    [2.3, 'click', click(2.6, 280, 349)],
    [2.9, 'click', click(3.25, 340, 345)],
    [5, 'click', [...click(5.5, 1200, 330), { type: 'result', box: full, t: 5.8, zoom: false }]],
    [6, 'type', [...click(6.7, 1050, 425),
      { type: 'typing', state: 'start', t: 6.8 }, { type: 'typing', state: 'end', t: 8.7 },
      { type: 'result', box: { x: 1050, y: 515, w: 188, h: 30 }, t: 9.2 }]],
  ], 12);
}

test('nearby rapid taps share a frame, global feedback pre-rolls wide and the last shot settles', () => {
  const tl = controls(), p = compile(tl, {}, tpl, opts), q = quality(p, tl);
  assert.equal(q.director?.passed, true, q.director?.failures.join(', '));
  assert.equal(q.director.taps, 5);
  assert.equal(q.director.results, 2);
  assert.equal(p.cuts.length, 0);
  const at = (s: number) => p.frames[Math.round(s * p.fps)].camera;
  assert.equal(at(0.25).z, 1);
  assert.ok(at(2).z >= 1.4);
  assert.deepEqual(at(2), at(2.6));
  assert.deepEqual(at(2), at(3.25));
  assert.equal(at(5.5).z, 1);
  assert.equal(at(5.8).z, 1);
  assert.ok(at(8).z >= 1.5 && at(8).x > viewport.width * 0.6);
  assert.equal(at(11.6).z, 1);
  assert.ok(q.maxPan <= 0.86 && q.maxLogZoom <= 1.01);
  assert.ok(q.director.motionFrames > 20);
  assert.ok(q.framing.every(f => f.kind === 'response' || f.visible >= 0.97));
  assert.ok(p.stats.coverage >= 0.999);
});

test('a double click produces two verified taps and two separate sound cues', () => {
  const pair = click(1.8,200,150);
  const tl = recording([[0,'wait',[]],[1,'doubleClick',[...pair,{...pair[2],t:1.91}]]],4);
  const p = compile(tl, {}, tpl, opts);
  const taps = p.checks!.filter(c => c.kind === 'tap');
  assert.deepEqual(taps.map(c => c.at), p.sounds.filter(c => c.kind === 'click').map(c => c.n));
  assert.equal(taps.length, 2);
  assert.ok(taps[1].at > taps[0].at && taps.every(t => t.validHit));
  assert.equal(quality(p,tl).director?.taps, 2);
});

test('drag camera includes the entire bow and both endpoints for every pressed frame', () => {
  const tl = recording([
    [0, 'wait', []],
    [1.7, 'drag', [
      ...click(2.2, 48, 250), { type: 'drag', t: 2.2, state: 'start', x: 48, y: 250 },
      { type: 'cursor', t: 2.5, x: 389, y: 75 },
      { type: 'cursor', t: 2.88, x: 724, y: 625 },
      { type: 'cursor', t: 3, x: 808, y: 250 },
      { type: 'drag', state: 'end', t: 3.1, x: 808, y: 250 },
      { type: 'result', t: 3.4, box: { x: 45, y: 180, w: 777, h: 100 } },
    ]],
  ], 6);
  assert.equal(sourceCadence(tl,1).passed,false);
  assert.equal(quality(compile(tl,{},tpl,opts),tl).status,'blocked');
  tl.frames = Array.from({length:360},(_, idx)=>({idx,file:idx+'.jpg',t:idx/60}));
  assert.equal(sourceCadence(tl,1).passed,true);
  for (const fps of [30, 60]) for (const aspect of ['16:9', '9:16', '1:1']) {
    const p = compile(tl, {}, tpl, { ...opts, aspect, fps }), q = quality(p, tl);
    assert.equal(q.director?.passed, true, q.director?.failures.join(', '));
    const [{ first, last, visible }] = q.director.drags;
    assert.equal(visible, 1);
    assert.ok(p.frames[first].camera.z > 1.1);
    for (let at = first; at <= last; at++) {
      assert.deepEqual(p.frames[at].camera, p.frames[first].camera);
      const probe = projectedBox(p, { kind: 'tap', step: 1, at, box: { x: 48, y: 75, w: 760, h: 550 } });
      assert.equal(probe.visible, 1);
    }
    p.frames[first + 1].cursor = { x: 1401, y: 415 };
    assert.equal(quality(p, tl).status, 'blocked');
  }
  tl.events = tl.events.filter(e => e.state !== 'end');
  assert.throws(() => compile(tl, {}, tpl, opts), /drag boundaries/);
});

test('only shortcut events become cues, never typed values or arbitrary recorded strings', () => {
  const tl = recording([
    [0, 'press', [{ t: 0.1, type: 'key', text: 'Shift+1' }]],
    [1, 'type', [{ t: 1, type: 'typing', state: 'start' }, { t: 1.2, type: 'key', text: 'Q' },
      { t: 1.5, type: 'typing', state: 'end' }]],
    [2, 'press', [{ t: 2.2, type: 'key', text: 'private input' }]],
  ], 4);
  const p = compile(tl, {}, tpl, opts);
  assert.deepEqual(p.frames[30].shortcut, { label: 'Shift + 1', alpha: 1 });
  assert.ok(p.frames.slice(65).every(f => !f.shortcut));
  assert.doesNotMatch(JSON.stringify(p), /private input/);
  const doc = { source: { captureId: tl.captureId }, steps: tl.steps };
  const model = localModel(tl, doc, opts, p)!;
  assert.doesNotMatch(JSON.stringify(model), /private input|"Q"/);
  assert.equal(model.tl.meta.directed, true);
  assert.equal(compile(model.tl, model.doc, tpl, model.opts).frames[30].shortcut?.label, 'Shift + 1');
});

test('insufficient capture density limits zoom even if stationary anchors have extra pixels', () => {
  const tl = controls();
  tl.capture = { width: 900, height: 528 };
  tl.calibration = { anchorWidth: 4200, anchorHeight: 2460 };
  tl.frames[120].hd = true;
  const p = compile(tl, {}, tpl, opts);
  assert.ok(p.stats.coverage >= 0.999);
  assert.equal(p.stats.maxZ, 1);
  assert.ok(p.win.w <= tl.capture.width);
});

test('blocked camera, missing result pixels and stalls survive delivery warnings and fallback', () => {
  const tl = controls(), p = compile(tl, {}, tpl, opts), q = quality(p, tl);
  const product = {
    output: { decodedFrames: p.frames.length }, format: 'webm',
    decodedCamera: { samples: q.director!.motionFrames, stationary: 0, longest: 0 },
    decodedResults: q.director!.required.map(c => ({ ...c, contrast: 110 })),
  };
  assert.equal(deliveryQuality(q, product, opts).director?.passed, true);
  for (const defect of [
    { decodedResults: [] },
    { decodedResults: [{ ...product.decodedResults[0], contrast: 0 }, product.decodedResults[1]] },
    { decodedResults: [product.decodedResults[0], product.decodedResults[0]] },
    { decodedCamera: undefined },
    { decodedCamera: { ...product.decodedCamera, stationary: 5, longest: 4 } },
  ]) {
    const rejected = deliveryQuality(q, { ...product, ...defect }, opts);
    assert.equal(rejected.status, 'blocked');
    assert.ok(rejected.director?.failures.length);
  }
  assert.equal(q.director?.passed, true);
  p.frames[120].camera = { x: 1125, y: 400, z: 2 };
  const blocked = quality(p, tl);
  assert.equal(blocked.status, 'blocked');
  assert.ok(blocked.director?.failures.some(s => s.includes('Clipped tap')));
  assert.ok(blocked.director?.failures.includes('Abrupt camera movement'));
});

test('composite is never zoomed or wrapped twice, and all simultaneous responses are checked', () => {
  const tl = recording([[0, 'wait', [
    { t: 0.3, type: 'click' }, { t: 0.4, type: 'cursor', x: 255, y: 188 },
    { t: 1.4, type: 'result', box: { x: 440, y: 250, w: 120, h: 80 } },
    { t: 1.5, type: 'result', box: { x: 1000, y: 420, w: 180, h: 90 } },
  ]]], 5);
  tl.meta = { title: 'Review', multicam: true, multicamMotion: [[10, 50], [120, 146]], multicamFps: 60 };
  tl.frames = Array.from({ length: 300 }, (_, idx) => ({ idx, file: idx + '.jpg', t: idx / 60 }));
  tl.meta.multicamChecks = [
    { track: 0, step: 0, at: 18, kind: 'tap', box: { x: 251, y: 184, w: 8, h: 8 }, validHit: true },
    { track: 1, step: 0, at: 84, kind: 'result', box: tl.events[2].box },
    { track: 2, step: 0, at: 90, kind: 'result', box: tl.events[3].box },
  ];
  tl.viewport = tl.capture = { width: 1920, height: 1080 };
  const p = compile(tl, {}, tpl, { aspect: '16:9', fps: 60 });
  assert.equal(p.frames.length, 300);
  assert.deepEqual(p.win, { x: 0, y: 0, w: 1920, h: 1080 });
  assert.equal(p.template.frame.style, 'none');
  assert.equal(p.template.frame.radius, 0);
  assert.equal(tpl.frame.style, 'browser');
  assert.equal(p.sounds[0].n, 18);
  assert.ok(p.frames.every(f => !f.cursor && f.camera.z === 1 && !f.card));
  assert.deepEqual(p.checks?.map(c => c.at), [18, 84, 90]);
  const q = quality(p, tl);
  assert.equal(q.director?.passed, true);
  assert.equal(q.director.motionFrames, 66);
  assert.equal(q.director.results, 2);
  p.checks![2].track = 1;
  assert.equal(quality(p, tl).status, 'blocked');
  p.checks![2].track = 2;
  p.checks!.shift();
  assert.ok(quality(p, tl).director?.failures.includes('Missing recorded click geometry'));
  assert.throws(() => compile(tl, {}, tpl, { ...opts, aspect: '9:16' }), /Recompose/);
});


test('a privacy mask cannot satisfy a flat color change', () => {
  const tl = controls();
  const e = tl.events.findLast(e => e.type === 'result')!;
  e.kind = 'style';
  tl.privacy.samples = tl.frames.map(f => ({t: f.t, boxes: [e.box!]}));
  const p = compile(tl, {}, tpl, opts);
  assert.ok(quality(p, tl).director?.failures.some(error => error.startsWith('Masked subject')));
});

test('a live source needs real changes at near 60 Hz throughout the motion',()=>{
  const drag=recording([[0,'drag',[
    {type:'drag',state:'start',t:0,x:0,y:0},
    {type:'cursor',t:0,x:1,y:0},
    {type:'cursor',t:1,x:299,y:0},
    {type:'drag',state:'end',t:1,x:300,y:0},
  ]]],1.1);
  const frames=Array.from({length:61},(_,i)=>({t:i/60,idx:i,file:i+'.jpg',imageId:i}));
  drag.frames=frames;
  assert.equal(sourceCadence(drag,0).sourceFps,60);
  assert.ok(sourceCadence(drag,0).passed);
  drag.frames=frames.map(f=>({...f,imageId:Math.floor(f.idx/3)}));
  assert.equal(sourceCadence(drag,0).passed,false);
  drag.frames=frames.filter(f=>f.idx!==18 && f.idx!==19);
  assert.equal(sourceCadence(drag,0).sourceFps,58);
  assert.equal(sourceCadence(drag,0).passed,false);
  drag.frames=frames.slice(20,35);
  assert.equal(sourceCadence(drag,0).passed,false);
  drag.frames=frames.map(f=>({...f,hd:f.idx%2===1}));
  assert.equal(sourceCadence(drag,0).sourceFps,30);
  assert.equal(sourceCadence(drag,0).passed,false);
});

test('the press hold is excluded, but leading and trailing gaps inside motion still count',()=>{
  const drag=recording([[0,'drag',[
    {type:'drag',state:'start',t:0,x:0,y:0},
    {type:'cursor',t:0.09,x:1,y:0},
    {type:'cursor',t:0.825,x:809,y:0},
    {type:'drag',state:'end',t:0.946,x:810,y:0},
  ]]],1);
  const active=Array.from({length:48},(_,i)=>({t:0.11+i/60,idx:i+2,file:(i+2)+'.jpg'}));
  drag.frames=[{t:.06,idx:0,file:'press.jpg'},{t:.094,idx:1,file:'press.jpg'},...active];
  assert.equal(sourceCadence(drag,0).maxGapMs,20);
  assert.equal(sourceCadence(drag,0).passed,true);
  drag.frames=active.slice(1);
  assert.equal(sourceCadence(drag,0).passed,false);
  drag.frames=active.slice(0,-7);
  assert.equal(sourceCadence(drag,0).passed,false);
});

test('a large input jump before the first visible motion cannot hide behind 60 fps imagery',()=>{
  const drag=recording([[0,'drag',[
    {type:'drag',state:'start',t:0,x:0,y:0},
    {type:'cursor',kind:'live',t:0.14,x:0.5,y:0},
    {type:'cursor',kind:'live',t:0.293,x:48,y:0},
    ...Array.from({length:30},(_,i)=>({type:'cursor',kind:'live',t:.293+(i+1)/60,x:48+8*(i+1),y:0})),
    {type:'drag',state:'end',t:.8,x:290,y:0},
  ]]],1);
  drag.frames=Array.from({length:60},(_,idx)=>({t:idx/60,idx,file:idx+'.png'}));
  const q=sourceCadence(drag,0);
  assert.ok(q.sourceFps>=57);
  assert.equal(q.inputGapMs,153);
  assert.equal(q.passed,false);
});
