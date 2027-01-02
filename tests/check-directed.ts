// Inspect the private receipts and exercise the offline player of a completed
// run. No product URL is revisited. Accept only locally generated workspaces.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hash, read, type Timeline, type Options } from '../packages/cli/src/common.ts';
import { sessionBrowser, withBrowserPool } from '../packages/cli/src/browser.ts';
import { validatePlan } from '../packages/cli/src/director-plan.ts';
import { dragCadence } from '../packages/cli/src/quality.ts';
import type { Plan } from '../packages/cli/src/plan.ts';

const inputs = process.argv.slice(2);
assert(inputs.length && !(inputs.length % 2),'Supply pairs of initial observation directories and film directories');
process.env.WV_OFFLINE='1';
await withBrowserPool(async () => {
  const browser = await sessionBrowser({headless:true});
  for (let i=0; i<inputs.length; i+=2) {
    const obs = read(path.resolve(inputs[i],'observation.json'));
    const dir = path.resolve(inputs[i+1]);
    const from = (name:string)=>read(path.join(dir,name+'.json'));
    const job = from('job'), evidence=from('direction'), report=from('render-report');
    const plan = validatePlan(from('actions'));
    const tl:Timeline = from('capture/timeline');
    const [r] = report.renders;
    assert.equal(job.stage, 'complete');
    assert.equal(job.job, report.job);
    assert.equal(evidence.status, 'verified-actions');
    assert.equal(evidence.taskId, obs.taskId);
    assert.equal(evidence.observedAt,obs.observedAt);
    assert.equal(obs.probe, hash(JSON.stringify({steps:[]})));
    assert.equal(evidence.planHash,hash(JSON.stringify(plan)));
    assert.deepEqual(evidence.receipts.map((x:Options)=>[x.step,x.action,x.kind]),
      plan.steps.flatMap((s:Options,n:number)=>s.expect?[[n+1,s.action,s.expect.kind]]:[]));
    assert.equal(r.captureId,evidence.captureId);
    assert.equal(r.captureId,tl.captureId);
    assert.equal(r.captureId,from('timeline.edit').source.captureId);
    assert(tl.privacy.enabled && tl.steps.every(s=>s.ok));
    assert.equal(r.qa.director.passed,true);
    assert.notEqual(r.qa.status,'blocked');
    assert.equal(r.qa.director.finalZoom,1);
    assert.equal(r.qa.director.results,r.decodedResults.length);
    assert.equal(r.output.decodedFrames,r.frames);
    assert.equal(r.output.maxPtsError,0);
    assert.equal(r.output.avg_frame_rate,'60/1');
    assert.ok(r.output.audio.peak > 0);
    const resolve = (file:string) => {
      const p = path.resolve(dir,file);
      assert(fs.realpathSync(p).startsWith(fs.realpathSync(dir)+path.sep));
      return p;
    };
    const film:Plan=read(resolve(r.plan));
    assert.equal(film.frames.length,r.frames);
    assert.equal(film.sounds.filter(x=>x.kind==='click').length,r.qa.director.taps);
    for (const d of r.qa.director.drags)
      assert.equal(dragCadence(film.frames,d.first,d.last,film.fps).stalled,false);
    const tracks = evidence.inputs.map((input:Options,n:number)=>{
      const src:Timeline = read(path.join(resolve(input.dir),'timeline.json'));
      const cam = tl.calibration.inputs?.[n];
      assert(src.privacy.enabled && src.steps.every(s=>s.ok));
      if (cam) {
        assert.equal(cam.captureId,src.captureId);
        assert.equal(cam.platform,input.platform);
        assert.equal(input.platform==='web',src.mode!=='mobile');
        if (n) {
          assert(cam.offset + cam.response >= tl.calibration.inputs[0].trigger);
          assert(tl.calibration.visualEvidence[n-1].changed > 0);
          assert.ok(r.decodedResults.some((v:Options)=>v.track===n));
        }
      } else assert.equal(src.captureId,tl.captureId);
      return {platform:input.platform, sourceSamples:src.calibration.sourceSamples ?? src.frames.length,
        retained:src.frames.length, distinct:src.calibration.distinctFiles};
    });
    assert.equal(tracks.length,1+(plan.receivers?.length ?? 0));
    const page=await browser.newPage({offline:true,acceptDownloads:false});
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    try {
      await page.goto(pathToFileURL(resolve(r.review)).href,{timeout:90000});
      const seek=page.locator('#seek');
      assert.equal(Number(await seek.getAttribute('max')),r.frames-1);
      await page.locator('canvas').click();
      await page.waitForFunction(()=>Number((document.querySelector('#seek') as HTMLInputElement).value)>5,
        undefined,{timeout:15000});
      await page.locator('canvas').click();
      await seek.evaluate((slider:HTMLInputElement)=>{
        slider.value=slider.max;
        slider.dispatchEvent(new Event('input'));
      });
      await page.waitForTimeout(300);
      assert.equal(await page.locator('#problem').textContent(),'');
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({task:evidence.task,actions:plan.steps.length,checks:r.qa.director.results,
        template:r.template,hash:hash(fs.readFileSync(resolve(r.file))),frames:r.frames,tracks,
        motion:r.decodedCamera,holds:r.qa.director.drags.map((v:Options)=>v.maxHold),
        warnings:r.qa.warnings,player:'played offline and sought to end'}));
    } finally {await page.context().close();}
  }
});
