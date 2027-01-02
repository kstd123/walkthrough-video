import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launchIsolated, withBrowserPool } from '../packages/cli/src/browser.ts';
import { type Ev } from '../packages/cli/src/common.ts';
import { liveMoves, cursorArc, gestureKey, normalizedPoint, createGestures, installClipboard } from '../packages/cli/src/gestures.ts';
import { prepareProof, pixelChange, selector } from '../packages/cli/src/gesture-proof.ts';
import { record } from '../packages/cli/src/record.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('normalized gestures and shortcuts reject ambiguous and privileged inputs', () => {
  const box = {x: 11, y: 42, w: 132, h: 57};
  assert.deepEqual(normalizedPoint(box), {x: 77, y: 70.5});
  assert.deepEqual(normalizedPoint(box, [0,1]), {x: 11.5, y: 98.5});
  for (const v of [null, [1,2], [0], ['.2', 1], [1, NaN], [Infinity, 0]]) assert.throws(() => normalizedPoint(box, v));
  for (const v of ['Control+v', 'Meta+v', 'Control+s', 'Meta+q', 'F5', 'Delete', 'Edit', 'Home\n'])
    assert.throws(() => gestureKey(v));
  for (const v of ['Shift+1', 'a', 'Enter', 'Escape']) assert.equal(gestureKey(v), v);
  assert.throws(() => selector('body >> xpath=//input'));
});

test('motion reaches the requested endpoint with gradual start and stop in a bounded arc', () => {
  const size = { width: 900, height: 460 };
  const a = {x: 80, y: 200}, b = {x: 720, y: 200};
  const at = (t: number) => cursorArc(a, b, size, t);
  assert.deepEqual(at(0), a);
  assert.deepEqual(at(1), b);
  assert.ok(at(0.1).x - a.x < 6 && b.x - at(0.9).x < 6);
  assert.ok(at(0.5).y > 230 && cursorArc(a,b,size,0.5,true).y < 230);
  for (let i = 0; i <= 100; i++) {
    const p = cursorArc({ x: 800, y: 2 }, {x: 2, y: 2}, size, i / 100);
    assert.ok(p.y > 0 && p.x > 0 && p.x < size.width);
  }
});

test('only stable, unmasked pixel differences contribute to local proof bounds', () => {
  const screen = {x: 10, y: 20, w: 50, h: 32};
  const before = {width: 50, height: 32, data: new Uint8Array(50 * 32 * 4)};
  const after = structuredClone(before);
  for (let y = 7; y < 12; y++) for (let x = 5; x < 25; x++) after.data[4 * (y * 50 + x)] = 100;
  assert.equal(pixelChange(screen, before, after, before, []), undefined);
  assert.equal(pixelChange(screen, before, before, after, []), undefined);
  assert.equal(pixelChange(screen, before, after, after, [screen]), undefined);
  assert.deepEqual(pixelChange(screen, before, after, after, []),
    { kind: 'change', box: {x: 15, y: 27, w: 20, h: 5}, changedPixels: 100 });
});

test('ordinary storyboard commands cannot enable directed actions', async () => {
  await assert.rejects(record({directed:true}, '', '', {}), /reviewed/);
  await assert.rejects(record({directed:true, urlTour:true}, '', '', {}, {}), /reviewed/);
  await assert.rejects(record({directed:true, privacy:false}, '', '', {}, {}), /reviewed/);
});

const fixture = `<!doctype html><style>body{margin:0}canvas{display:block}#paint{background:#fff;width:60px;height:40px}</style>
<canvas width="550" height="200"></canvas>
<button id="shade" onclick="paint.style.background='#123456'">Shade</button>
<button id="copy" onclick="navigator.clipboard.writeText('demo-output')">Copy</button>
<button id="open" onclick="document.querySelector('section').hidden=false">Open</button>
<button id="unsafe" style="width:100px" onmouseenter="this.textContent='Delete'">Next</button>
<section hidden>Details</section><input><article></article><div id="paint"></div>
<script>
const c=document.querySelector('canvas'),ctx=c.getContext('2d');
c.onpointerdown=e=>{ctx.beginPath();ctx.moveTo(e.offsetX,e.offsetY)};
c.onpointermove=e=>{if(e.buttons) {ctx.lineWidth=6;ctx.lineTo(e.offsetX,e.offsetY);ctx.stroke()}};
c.ondblclick=()=>document.querySelector('input').focus();
document.querySelector('input').onkeydown=e=>{if(e.key==='Enter')document.querySelector('article').textContent=e.target.value};
</script>`;
const skip = process.env.WV_TEST_GESTURES !== '1';

test('isolated synthetic surface proves actions and stops on stale, unsafe or masked results', {skip}, async t => {
  const browser = await launchIsolated();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 800,height: 600}, deviceScaleFactor: 2});
  await page.route('**/*', r => r.fulfill({contentType:'text/html',body:fixture}));
  await installClipboard(page);
  await page.goto('http://127.0.0.1/');
  const events: Ev[] = [];
  const step = createGestures(page, {emit: e => events.push(e)});
  const drag = await step({action:'drag',target:'canvas',point:[0.1,0.3],toPoint:[0.8,0.8],
    expect:{kind:'change',target:'canvas',region:[0,0,1,1]}});
  assert.ok(drag && drag.box.x > 40 && drag.box.w > 300 && drag.changedPixels! > 1000);
  assert.deepEqual(events.filter(e=>e.type==='drag').map(e=>e.state), ['start','end']);
  assert.ok(events.filter(e=>e.type==='cursor').length > 10);
  const beforeDoubleClick = events.length;
  await step({action:'doubleClick',target:'canvas',point:[0.5,0.2]});
  assert.equal(events.slice(beforeDoubleClick).filter(e=>e.type==='click').length,2);
  const inputProof = await prepareProof(page, {kind:'change',target:'input'});
  const textProof = await prepareProof(page, {kind:'text',text:'Sample'});
  await step({action:'type',text:'Sample'});
  for (const proof of [inputProof,textProof]) await assert.rejects(proof(drag.box, 300), /No stable/);
  await step({action:'press',key:'Enter',expect:{kind:'text',text:'Sample',target:'article'}});
  await assert.rejects(step({action:'click',target:'#open',expect:{kind:'text',text:'Sample'}}), /Already present/);
  await step({action:'click',target:'#open',expect:{kind:'visible',target:'section'}});
  await step({action:'click',target:'#shade',expect:{kind:'style',target:'#paint',property:'background-color',
    value:'rgb(18, 52, 86)'}});
  await step({action:'click',target:'#copy',expect:{kind:'clipboard',text:'output'}});
  const stale = await prepareProof(page, {kind:'clipboard'});
  await assert.rejects(stale(drag.box, 200), /No stable/);
  await assert.rejects(step({action:'click',target:'#unsafe'}), /Unsafe/);
  await assert.rejects(step({action:'press',key:'Control+v'}), /Unsupported/);
  await assert.rejects(step({action:'click',target:'#open',expect:{kind:'visible',target:'section'}}), /Already present/);
  assert.doesNotMatch(JSON.stringify(events), /Sample|demo-output/);
});

test('recording hooks align with capture and evidence and only run once', {skip}, async t => {
  await withBrowserPool(async () => {
    const out = mkdtempSync(path.join(tmpdir(),'wv-gesture-'));
    t.after(() => rmSync(out, {recursive: true, force: true}));
    const calls:string[]=[];
    const {tl} = await record({directed:true,url:'http://127.0.0.1/',viewport:{width:800,height:600},
      steps:[{action:'click',target:'#open',expect:{kind:'visible',target:'section'}}]},out,out,{},{
      prepare:async page=>{calls.push('prepare');await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:fixture}));},
      start:async epoch=>{assert.ok(epoch > 0);calls.push('start')},
      beforeStep:async i=>{calls.push('before'+i)},
      afterStep:async(i,s,p)=>{calls.push('after'+i+s.action+p?.kind)},
      finish:async()=>{calls.push('finish')},
    });
    assert.deepEqual(calls,['prepare','start','before0','after0clickvisible','finish']);
    assert.equal(tl.meta.directed,true);
    assert.equal(tl.steps[0].ok,true);
    assert.ok(tl.frames.length > 1 && tl.events.some(e=>e.type==='zoomout'));
  });
});

test('failed live input drains outstanding moves and never replays them',async()=>{
  let active=0, peak=0;
  const sent:number[]=[];
  await assert.rejects(liveMoves(500,async u=>{
    active++;
    peak=Math.max(peak,active);
    sent.push(u);
    const n=sent.length;
    try {
      if(n===2) throw Error('input lost');
      await new Promise(done=>setTimeout(done,40));
    } finally {active--;}
  }),/input lost/);
  assert.equal(active,0);
  assert.equal(sent.length,2);
  assert.ok(peak<=4 && sent[1]>sent[0]);
});

test('HTML draggable ancestors still use browser drag and drop',{skip},async t=>{
  const browser=await launchIsolated();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setContent(`<div draggable="true" style="width:120px;height:60px"><span id="source">Move</span></div>
    <section style="margin-left:350px;height:180px">Drop</section><p>Pending</p>
    <script>
    document.querySelector('div').ondragstart=e=>e.dataTransfer.setData('text/plain','Moved');
    const zone=document.querySelector('section');
    zone.ondragover=e=>e.preventDefault();
    zone.ondrop=e=>{ e.preventDefault(); document.querySelector('p').textContent=e.dataTransfer.getData('text/plain') };
    </script>`);
  await createGestures(page)({action:'drag',target:'#source',to:'section',
    expect:{kind:'text',target:'p',text:'Moved'}});
  assert.equal(await page.locator('p').textContent(),'Moved');
});
