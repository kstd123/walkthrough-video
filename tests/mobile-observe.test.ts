import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { detailPermission, observeNative, observationSpec, type ObserverSpec } from '../packages/cli/src/mobile/observe.ts';
import { observationNode, readTree, androidCapture } from '../packages/cli/src/mobile/android.ts';
import { execute, type Session, type Footage } from '../packages/cli/src/mobile/devices.ts';
import { openDetailChannel, prepareIosRunner } from '../packages/cli/src/mobile/ios.ts';
import { mobileRequest, mobileTimeline, type CapturedStory } from '../packages/cli/src/mobile/timeline.ts';
import { confirmedOnset } from '../packages/cli/src/mobile/decode.ts';

const spec: ObserverSpec = {platform: 'android', device:'emulator-5888', app:'org.example.demo', text:'Note one'};
const ios: ObserverSpec = { ...spec, platform: 'ios', device:'08000000-0000-4000-8000-000000000001' };
const action = { text:spec.text, detail:'Read more', ready() {} };

test('a transient animation before synchronization cannot determine a passive arrival', () => {
  const before = new Uint8ClampedArray(128), final = new Uint8ClampedArray(128).fill(218);
  const checks = [
    { t: 1.4, pixels: final }, { t: 1.8, pixels: before },
    { t: 2.4, pixels: new Uint8ClampedArray(128).fill(170) }, { t: 2.9, pixels: final },
  ];
  assert.equal(confirmedOnset(before, final, checks), 2.4);
  assert.equal(confirmedOnset(before, before, checks), undefined);
});

test('passive mode requires an explicit simulator and safe, unique labels before any native command', async () => {
  assert.equal(observationSpec(spec).text, spec.text);
  assert.equal(observationSpec(ios).device, ios.device);
  for (const bad of [{...ios, device:'00000000-0000000000000001'}, {...spec,device:'192.0.2.1:443'},
    {...spec,device:'auto'}, {...spec,app:'not a package'}, {...spec,text:'user@example.org'},
    {...spec,detail:'Delete'}, {...spec,detail:'Note'}, {...spec,text:'Test\nX'}]) {
    assert.throws(() => observationSpec(bad));
  }
  await assert.rejects(observeNative(spec, '', () => assert.fail('must not arm'), AbortSignal.abort()), /abort/i);
  await assert.rejects(observeNative({...spec, detail:'View'}, '', () => assert.fail('must not arm'),
    new AbortController().signal), /sender confirmation/);
});

test('detail waits for primary proof, rejects stale or premature observations and cancellation', async () => {
  const controller = new AbortController();
  const now = Date.now();
  const permit = (p:Promise<number>) => detailPermission(p,controller.signal,()=>now - 300);
  let release!: (value:number)=>void;
  const authorize = permit(new Promise<number>(resolve=>{release=resolve}));
  let granted = false;
  const result = authorize(now).then(() => { granted = true; });
  await delay(20);
  assert.equal(granted,false);
  release(now - 50);
  await result;
  assert.equal(granted,true);
  await assert.rejects(authorize(now), /replayed/);
  for (const trigger of [NaN, now - 400, now + 1])
    await assert.rejects(permit(Promise.resolve(trigger))(now), /premature/);
  await assert.rejects(permit(Promise.reject(Error('unconfirmed')))(now), /Unconfirmed/);
  const blocked = permit(new Promise(()=>{}))(now);
  controller.abort();
  await assert.rejects(blocked, /cancelled/);
});

test('iOS detail permission is single-use, local, and cannot be obtained by an unrelated runner', async t => {
  const controller = new AbortController();
  let unlock!: ()=>void, calls = 0;
  const expected = Date.now();
  const channel = await openDetailChannel(controller.signal, async observed => {
    calls++;
    assert.equal(observed,expected);
    await new Promise<void>(resolve=>{unlock=resolve});
  }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'EPERM' || process.env.WV_TEST_GESTURES === '1') throw e;
    t.skip('Loopback denied by this sandbox. Run WV_TEST_GESTURES=1 with local socket access.');
  });
  if (!channel) return;
  t.after(channel.close);
  const {port, request, grant} = channel.config;
  const ask = (id:string) => new Promise<string>((resolve,reject) => {
    let reply = '';
    const client = connect(port,'127.0.0.1',()=>client.write(id+' '+expected+'\n'));
    client.setTimeout(2000,()=>client.destroy(Error('test timeout')));
    client.on('data', part => { reply += part; });
    client.on('error', (e:NodeJS.ErrnoException) => e.code === 'ECONNRESET' ? resolve(reply) : reject(e));
    client.on('close', () => resolve(reply));
  });
  assert.equal(await ask('other'),'');
  assert.equal(calls,0);
  const authorized = ask(request);
  for(let n=0; n<40 && !unlock; n++) await delay(10);
  assert.equal(calls,1);
  unlock();
  assert.equal(await authorized,grant);
  assert.equal(await ask(request),'');
  assert.equal(calls,1);
  controller.abort();
});

test('Android accepts aggregate visible labels, but not editable echoes, ambiguous or unsafe detail targets', () => {
  const el = (props:string) => '<node bounds="[12,14][400,160]" package="org.example.demo" ' + props + '/>';
  const parse = (body:string) => readTree('<hierarchy>'+body+'</hierarchy>',spec.app);
  const row = el('class="android.widget.TextView" text="Unread, Note one, 8:35" clickable="true" enabled="true"');
  const echo = el('class="android.widget.EditText" text="Note one"');
  const image = el('class="android.view.View" content-desc="a note ONE." enabled="true"');
  assert.equal(observationNode(parse(echo), spec.text), undefined);
  assert.deepEqual(observationNode(parse(echo + row), spec.text, true)?.box, {x:12,y:14,w:388,h:146});
  assert.ok(observationNode(parse(image),spec.text));
  assert.throws(() => observationNode(parse(image),spec.text,true), /enabled/);
  assert.throws(() => observationNode(parse(row + image),spec.text), /Ambiguous/);
  assert.throws(() => observationNode(parse(row.replace('Unread','Delete')),spec.text,true), /Unsafe/);
});

test('aggregate text must have one nested leaf and exactly one safe detail target', () => {
  const parse = (body: string) => readTree('<hierarchy>' + body + '</hierarchy>', spec.app);
  const attrs = 'package="org.example.demo" enabled="true" ';
  const row = '<node ' + attrs + 'content-desc="Note one · Recent" clickable="true" bounds="[0,0][400,220]">';
  const label = '<node ' + attrs + 'text="Note One" bounds="[60,30][260,80]"/>';
  const nested = row + '<node ' + attrs + 'bounds="[20,20][350,190]">' + label + '</node></node>';
  const resolve = (s: string, tap = false) => observationNode(parse(s), spec.text, tap)?.box;
  const inner = {x:60, y:30, w:200, h:50};
  assert.deepEqual(resolve(nested), inner);
  assert.deepEqual(resolve(nested, true), inner);
  assert.throws(() => resolve(row + '</node>' + label), /Ambiguous/);
  assert.throws(() => resolve(row + label + label + '</node>'), /Ambiguous/);
  assert.throws(() => resolve(nested + nested), /Ambiguous/);
  assert.throws(() => resolve(nested.replace('[260,80]', '[260,330]')), /Ambiguous/);
  assert.throws(() => resolve(nested.replace('Recent', 'Note one')), /Ambiguous/);
  assert.throws(() => resolve(nested.replace('Recent', 'Delete'), true), /Unsafe/);
  assert.throws(() => resolve(nested.replace('text="Note One"', 'text="Note One" clickable="true"'), true), /Ambiguous/);
  assert.throws(() => resolve(row + label), /complete/);
});

test('a fresh observer marker must be received exactly once, even on split process output', async () => {
  let calls = 0;
  const ready = { marker:'armed-0123',notify:()=>{calls++} };
  await execute(process.execPath, ['-e',"process.stdout.write('armed-');setTimeout(()=>process.stdout.write('0123 armed-0123'),15)"],
    undefined,5000,ready);
  assert.equal(calls,1);
  await assert.rejects(execute(process.execPath,['-e',"console.log('armed-0124')"], undefined,5000,ready), /handshake/);
  assert.equal(calls,1);
});

test('simulator observer plan stays in the private scheme and has no active steps', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-observer-test-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const session: Session = {
    app:ios.app, work:root, story:{title:'Passive',steps:[], masks:[]},
    device:{platform:'ios',state:'Booted',physical:false,id:ios.device},
    observe:action, signal:new AbortController().signal,
  };
  const runner = path.join(root,'runner');
  prepareIosRunner(runner,session,'nonce');
  const data = fs.readFileSync(path.join(runner,'Walkthrough.xcodeproj/xcshareddata/xcschemes/Walkthrough.xcscheme'),'utf8');
  const match = data.match(/key="WV_UI_PLAN" value="(.+?)"/);
  assert.ok(match);
  assert.doesNotMatch(data,/Note one|Read more|nonce/);
  const plan = JSON.parse(Buffer.from(match[1],'base64').toString());
  assert.deepEqual(plan.steps, []);
  assert.deepEqual(plan.observe, {text:action.text, detail:action.detail, marker:'nonce'});
  session.device.physical = true;
  assert.throws(() => prepareIosRunner(runner,session,'nonce'), /simulator/);
  await assert.rejects(androidCapture(session), /emulator/);
});

test('sync uses decoded motion as result time, retains the assertion, and emits only an actual detail click', () => {
  const box = {x:100,y:240,w:200,h:120};
  const movie: Footage = {
    width:780,height:1600,provider:'native',file:'private.mp4',offset:0,duration:16,epochMs:1234500,
    receipts:[
      {start:0, action:2, until:2, end:7, target:box, result:box},
      {start:7, action:10, until:10.5, end:11, target:box, result:box},
    ],
  };
  const story: CapturedStory = { title:'Observation',masks:[],steps:[
    {action:'observe'}, {action:'tap',target:'text:One',expect:'text:Two'},
  ]};
  const decoded = {frames:[],width:780,height:1600,sourceSamples:2,bytes:10,changed:[68,24],
    onsets:[5.42,10.56],codec:'test'};
  const output = () => mobileTimeline(movie, story, 'ios', false, decoded);
  assert.equal(mobileRequest(movie,story,60).checks[0].action, 2);
  assert.equal(output().steps[0].action,'observe');
  assert.deepEqual(output().events.filter(e => e.step === 0).map(e => [e.type,e.t,e.box]),
    [['result',5.42,{x:50,y:120,w:100,h:60}]]);
  assert.deepEqual(output().events.filter(e => e.type === 'click').map(e=>e.t), [10]);
  assert.deepEqual(output().calibration.assertionTimes,[7,11]);
  assert.equal(output().calibration.epochMs,1234500);
  for (const first of [0,1.9,NaN,9]) {
    decoded.onsets[0] = first;
    assert.throws(output,/pixel evidence/);
  }
});
