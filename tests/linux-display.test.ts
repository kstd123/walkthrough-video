import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { setTimeout as wait } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { displayLayout } from '../packages/cli/src/linux-display.ts';

function fixture() {
  const data=Buffer.alloc(100+8*6*4);
  for(const [offset,n] of [[0,100],[16,8],[20,6],[44,32],[48,32]]) data.writeUInt32BE(n,offset);
  const color=Buffer.from([45,89,238]);
  for(let y=1;y<=4;y++) data.fill(Buffer.from([238,89,45,0]),100+y*32+8,100+y*32+24);
  const layout=()=>displayLayout(data,{width:8,height:6},{width:4,height:4},color);
  return {data,layout};
}
test('display calibration excludes chrome and rejects missing corners or unsupported surfaces',()=>{
  const {data,layout}=fixture();
  assert.deepEqual(layout(),{width:4,height:4,offset:140,stride:32});
  data[140+96+12]=0;
  assert.throws(layout,/obscured/);
  data.writeUInt32BE(16,44);
  assert.throws(layout,/geometry/);
});

test('private sampler journals only changes and preserves pixel identity and original time',{timeout:5000},async()=>{
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'wv-test-deltas-'));
  const surface=path.join(scratch,'screen');
  const {data,layout}=fixture();
  fs.writeFileSync(surface,data);
  const signal=new SharedArrayBuffer(4), control=new Int32Array(signal);
  const worker=new Worker(new URL('../packages/cli/src/display-frames.mjs',import.meta.url),{
    workerData:{surface,scratch,raw:scratch,signal,...layout()},
  });
  try {
    const [{start}]=await once(worker,'message');
    assert.ok(Math.abs(Date.now()-start)<3000);
    const fd=fs.openSync(surface,'r+');
    try {
      for(const blue of [29,238]) {
        const previous=fs.statSync(path.join(scratch,'changes')).size;
        fs.writeSync(fd,Buffer.from([blue]),0,1,140+32);
        worker.postMessage('change');
        for(let i=0;i<200 && fs.statSync(path.join(scratch,'changes')).size===previous;i++) await wait(5);
      }
    } finally { fs.closeSync(fd); }
    const done=once(worker,'message');
    Atomics.store(control,0,1);
    worker.postMessage('stop');
    const [{frames}]=await done;
    assert.deepEqual(frames.map((f:{imageId:number})=>f.imageId),[0,1,0]);
    assert.ok(frames[0].t===0 && frames[1].t>0 && frames[2].t>frames[1].t);
    const image=PNG.sync.read(fs.readFileSync(path.join(scratch,'1.png')));
    assert.equal(image.width,4);
    assert.deepEqual([...image.data.subarray(16,20)],[45,89,29,255]);
    assert.deepEqual([...image.data.subarray(-4)],[45,89,238,255]);
  } finally {
    await worker.terminate();
    fs.rmSync(scratch,{recursive:true,force:true});
  }
});

test('short display reads fail without exporting a partial image',{timeout:5000},async()=>{
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'wv-test-partial-'));
  const surface=path.join(scratch,'screen');
  const {data,layout}=fixture();
  fs.writeFileSync(surface,data.subarray(0,160));
  const worker=new Worker(new URL('../packages/cli/src/display-frames.mjs',import.meta.url),{
    workerData:{surface,scratch,raw:scratch,signal:new SharedArrayBuffer(4),...layout()},
  });
  try {
    const [error]=await once(worker,'error');
    assert.match(error.message,/Incomplete display read/);
    assert.equal(fs.existsSync(path.join(scratch,'0.png')),false);
  } finally {
    await worker.terminate();
    fs.rmSync(scratch,{recursive:true,force:true});
  }
});
