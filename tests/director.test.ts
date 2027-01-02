import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { directorOptions, validatePlan } from '../packages/cli/src/director-plan.ts';
import { directorBoard } from '../packages/cli/src/director.ts';
import { hash, save, type Timeline, type Options } from '../packages/cli/src/common.ts';
import { dragCadence } from '../packages/cli/src/quality.ts';
import { parse } from '../packages/cli/src/main.ts';
import { seal } from '../packages/cli/src/source.ts';
import type { Frame } from '../packages/cli/src/plan.ts';

const text = 'North route';
const input = {action:'type',target:'input',text};
const last = {action:'press',key:'Enter',expect:{kind:'text',text}};
const web = {platform:'web',viewport:'phone'};
const steps = [input,last];
const drag = {action:'drag',target:'canvas',point:[.33,.65],toPoint:[.24,.88],
  expect:{kind:'change',target:'canvas',region:[0,.5,.5,.5]}};

test('plans only describe bounded gestures and results, never scripts, clocks, preset cameras or devices', () => {
  assert.doesNotThrow(()=>validatePlan({steps:[drag]}));
  for (const edit of [
    {ms:100}, {action:'wait'}, {key:'x'}, {code:'anything'}, {click:[10,10]}, {zoom:1.5},
    {point:[-1,0]}, {toPoint:[1.3,0]}, {nth:-1}, {target:'button >> text=Continue'},
    {expect:{kind:'change',region:[0.7,.8,.6,.4]}}, {caption:'name@example.com'},
    {expect:{kind:'__proto__'}}, {expect:{kind:'style',target:'#root',property:'left',after:20}},
  ]) assert.throws(()=>validatePlan({steps:[{...drag,...edit}]}));
  assert.throws(()=>validatePlan({steps:[drag],template:'test'}));
  assert.throws(()=>validatePlan({steps:[{action:'press',key:'Control+V',expect:last.expect}]}));
  assert.throws(()=>validatePlan({steps:[{...input,clear:1},last]}));
  assert.throws(()=>validatePlan({steps:[{...input,text:'a\nb'},last]}));
  assert.throws(()=>validatePlan({steps:[{...input,text:'A'.repeat(141)},last]}));
  assert.throws(()=>validatePlan({steps:Array(33).fill(drag)}));
  assert.throws(()=>validatePlan({steps:[{action:'click',target:'button',expect:{kind:'clipboard'}}]}));
  assert.throws(()=>validatePlan({steps:[drag,input]}));
  assert.doesNotThrow(()=>validatePlan({steps:[input]},true));
});

test('a single fresh typed marker binds all receivers to a visible terminal assertion', () => {
  const plan = {steps,receivers:[web]};
  assert.doesNotThrow(()=>validatePlan(plan));
  assert.throws(()=>validatePlan(plan,true));
  assert.throws(()=>validatePlan({...plan,steps:[input,input,last]}));
  assert.throws(()=>validatePlan({...plan,steps:[{...input,text:'another'},last]}));
  for (const receivers of [[],[web,web,web],[{...web,viewport:'ios'}],[{...web,device:'phone'}],
    [{platform:'android',app:'example.test'}],[{platform:'ios'},{platform:'ios'}],
    [{platform:'ios',target:'button'}],[{platform:'other'}]]) {
    assert.throws(()=>validatePlan({steps,receivers}));
  }
});

test('parse and observe reject option injection, changed scope, stale views and rehearsal outputs', t => {
  assert.throws(()=>parse(['direct','inspect','--task','a','--task=b']));
  assert.throws(()=>parse(['direct','film','--__proto__=value']));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'wv-plan-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const observed = path.join(dir,'view.json'), file = path.join(dir,'plan.json');
  const options = {out:dir,task:'Show the new route',url:'http://127.0.0.1:38091/'};
  const inspect = (extra:Options={}) => directorOptions({...options,_:['direct','inspect'],...extra});
  const film = (extra:Options={}) => directorOptions({...options,_:['direct','film',file],observed,...extra});
  const peer = {'local-peer':'http://127.0.0.1:38092'};
  const observation = (extra:Options={})=>save(observed,{kind:'walkthrough/observation',taskId:inspect().taskId,
    observedAt:Date.now(),title:'Tool',controls:[],viewport:inspect().viewport,verified:[],
    probe:hash(JSON.stringify({steps:[]})),...extra});
  save(file,{steps:[drag]});
  observation();
  assert.equal(film().template,'keynote-minimal');
  assert.equal(directorBoard(film()).steps.length,2);
  assert.throws(()=>film({task:'A different request'}));
  assert.throws(()=>film({url:options.url+'other'}));
  assert.throws(()=>film({fps:30}));
  assert.throws(()=>film({task:'Delete the account'}));
  for (const edit of [{observedAt:Date.now()-3600_001},{observedAt:Date.now()+10000},{probe:'prefix'},
    {verified:[{}]},{viewport:{width:50,height:60}},{controls:[{rect:[]}]},{taskId:'other'}]) {
    observation(edit);
    assert.throws(()=>film());
  }
  assert.throws(()=>inspect({...peer,url:'https://example.org/'}));
  assert.throws(()=>inspect({'local-peer':'http://127.0.0.1:38092/other'}));
  assert.throws(()=>inspect({...peer,_:['direct','inspect',file]}));
  observation({taskId:inspect(peer).taskId});
  save(file,{steps,receivers:[web]});
  assert.throws(()=>film());
  assert.equal(film(peer).template,'dark-devtool');
  assert.throws(()=>film({...peer,'ios-device':'physical'}));
  save(file,{steps,receivers:[{platform:'android'}]});
  assert.throws(()=>film({...peer,'android-app':'demo.app','android-device':'physical'}));
  const native=film({...peer,'android-app':'demo.app','android-device':'emulator-5556'});
  assert.equal(native.receivers[0].text,text);
});

test('a dimension change in a single unmasked frame cannot reach rendering', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'wv-seal-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(path.join(dir,'private'));
  for (const i of [0,1]) fs.writeFileSync(path.join(dir,'private',i+'.png'),
    PNG.sync.write(new PNG({width:i ? 12 : 80,height:40})));
  const tl = {capture:{width:80,height:40},viewport:{width:80,height:40},calibration:{},
    privacy:{enabled:true,samples:[{t:0,boxes:[]}]},
    frames:[0,1].map(idx=>({idx,t:idx/60,file:idx+'.png'}))} as unknown as Timeline;
  await assert.rejects(seal(dir,tl),/dimensions changed/i);
  assert.equal(fs.existsSync(path.join(dir,'timeline.json')),false);
});

test('a moving overlay cannot pass for continuous drag footage', () => {
  const sample=(hold:number, speed:number)=>dragCadence(Array.from({length:30},(_,i)=>({
    file:Math.floor(i/hold)+'.jpg',cursor:{x:i*speed,y:10}
  } as Frame)),0,29,60);
  assert.equal(sample(16,10).stalled,true);
  assert.equal(sample(3,10).stalled,false);
  assert.equal(sample(16,0).stalled,false);
});
