import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { hash, round, type Timeline, type Sample } from './common.ts';

export type PathSample = { step:number; index:number; count:number; t:number; file:string };

// The pointer stays put for the entire read. Record a real clock timestamp
// for masking and keep the presentation clock separate until after sealing.
export function spatialCapture(page: Page, dir:string, time:()=>number, points:PathSample[]) {
  const files = new Map<string,string>();
  return async (step:number,index:number,count:number) => {
    const begin = time();
    const pixels = await page.screenshot({type:'jpeg',quality:98,scale:'device',timeout:1800});
    const t = round((begin + time()) / 2);
    const digest = hash(pixels);
    let file = files.get(digest);
    if (!file) {
      file = (90000000 + files.size) + '.jpg';
      await fs.promises.writeFile(path.join(dir,'private',file),pixels,{flag:'wx',mode:0o600});
      files.set(digest,file);
    }
    points.push({step,index,count,t,file});
    return t;
  };
}

// Retain the original clocks in calibration. Do not stretch other inputs,
// confirmations or inter-step holds. No generated pixels or cursor-only frames.
export function stagePaths(tl:Timeline, points:PathSample[]) {
  const spans:PathSample[][] = [];
  for (const [position,point] of points.entries()) {
    if (point.index===0) spans.push([]);
    const group = spans.at(-1);
    if (!group || point.index!==group.length || !(point.t>=0 && point.t<tl.duration) ||
        !Number.isInteger(point.count) || point.count<1 || point.count>60 ||
        (group.length && (point.step!==group[0].step || point.count!==group[0].count)) ||
        (position>0 && point.t<=points[position-1].t))
      throw Error('Invalid spatial drag sample');
    group.push(point);
  }
  if (!spans.length) return;
  const ranges = spans.map(group=>{
    const a=group[0], b=group.at(-1)!;
    if (b.index!==a.count || tl.steps[a.step]?.action!=='drag' ||
        a.t<tl.steps[a.step].t || b.t>tl.steps[a.step].end)
      throw Error('Incomplete spatial drag');
    return {start:a.t,end:b.t,step:a.step,seconds:b.index/60,observed:group.map(s=>s.t)};
  });
  tl.frames = tl.frames.filter(f=>!ranges.some(r=>f.t>=r.start && f.t<=r.end));
  for (const {file,t} of points) tl.frames.push({file,t,idx:0});
  tl.frames.sort((a,b)=>a.t-b.t).forEach((f:Sample,idx)=>{f.idx=idx});
  return () => {
    const presentation = (t:number) => {
      let offset = 0;
      for (const {start,end,seconds,observed} of ranges) {
        if (t<start) break;
        if (t<end) {
          const i = observed.findIndex(x=>x>t);
          const fraction = (t-observed[i-1])/(observed[i]-observed[i-1]);
          return round(start+offset+(i-1+fraction)/60);
        }
        offset += seconds-(end-start);
      }
      return round(t+offset);
    };
    tl.calibration.spatialDrags = ranges;
    tl.calibration.recordedDuration = tl.duration;
    for (const collection of [tl.events,tl.frames,tl.steps,tl.privacy.samples])
      for (const item of collection) item.t=presentation(item.t);
    for (const step of tl.steps) step.end=presentation(step.end);
    tl.duration=presentation(tl.duration);
    tl.meta.spatialDrags=true;
  };
}
