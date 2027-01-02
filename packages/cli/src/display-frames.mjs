// Dedicated sampler for a private Xvfb framebuffer. Keep image compression
// and Node's browser protocol off the real-time path. No synthetic frames.
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

const { surface, offset, stride, width, height, scratch, raw, signal } = workerData;
const control = new Int32Array(signal);
const fd = fs.openSync(surface,'r');
const journal = fs.openSync(path.join(scratch,'changes'),'wx+',0o600);
const bytes = width*4, size = stride*(height-1)+bytes;
const previous = Buffer.alloc(size), current = Buffer.alloc(size), verify = Buffer.alloc(size);
const samples = [];
let band, lastRead=-Infinity, reads=0, unstable=0;
function read(file, buffer, start, length, pos) {
  if (fs.readSync(file,buffer,start,length,pos)!==length) throw Error('Incomplete display read');
}
function capture() {
  const begin = performance.now();
  // A full scan of several megapixels can itself take milliseconds.
  // While a small region is changing, poll those rows for a wake-up
  // signal. Every committed observation still reads the whole viewport.
  if (band && begin-band.at>60) band=undefined;
  if (band && begin-lastRead<8) {
    const {from,until}=band;
    read(fd,verify,from,until-from,offset+from);
    if (verify.compare(previous,from,until,from,until)===0) return;
  }
  reads++;
  lastRead=begin;
  read(fd,current,0,size,offset);
  const observed = (begin+performance.now())/2;
  let first = 0, end = height;
  const same = y => current.compare(previous, y*stride, y*stride+bytes, y*stride, y*stride+bytes)===0;
  if (samples.length) {
    while (first<height && same(first)) first++;
    if (first===height) return;
    while (end>first && same(end-1)) end--;
  }
  const from=first*stride, until=(end-1)*stride+bytes;
  // The server updates memory asynchronously. Never journal a band that
  // changed under the reader. The next sample compares to the last commit.
  read(fd,verify,from,until-from,offset+from);
  if (verify.compare(current,from,until,from,until)!==0) {
    unstable++;
    lastRead=-Infinity;
    return;
  }
  band=until-from<size/5 ? {from,until,at:observed} : undefined;
  if (samples.length%30===0) {
    const stat=fs.statfsSync(scratch);
    if (stat.bavail*stat.bsize < 300e6) throw Error('Insufficient display spool space');
  }
  if (fs.writeSync(journal,current,from,until-from)!==until-from) throw Error('Incomplete display write');
  current.copy(previous,from,from,until);
  samples.push({observed,from,until});
  if (samples.length===1) parentPort.postMessage({start:performance.timeOrigin+observed});
}
try {
  while (!Atomics.load(control,0)) {
    const tick=performance.now();
    capture();
    const interval=band ? 1 : 5;
    Atomics.wait(control,0,0,Math.max(0,interval-(performance.now()-tick)));
  }
  const pixels=Buffer.alloc(bytes*height);
  const identities=new Map(), frames=[];
  let at=0;
  for (const [idx,{observed,from,until}] of samples.entries()) {
    read(journal,current,from,until-from,at);
    at+=until-from;
    // XWD is little-endian BGRX. Reconstruct only the calibrated viewport.
    for (let y=from/stride; y*stride<until; y++) {
      for(let i=y*stride,j=y*bytes; j<(y+1)*bytes; i+=4,j+=4) {
        pixels[j]=current[i+2];
        pixels[j+1]=current[i+1];
        pixels[j+2]=current[i];
        pixels[j+3]=255;
      }
    }
    const png=PNG.sync.write({width,height,data:pixels},{filterType:0,deflateLevel:2});
    const hash=createHash('sha256').update(png).digest('hex');
    const imageId=identities.get(hash)??idx;
    if(imageId===idx) {
      identities.set(hash,idx);
      fs.writeFileSync(path.join(raw,idx+'.png'),png,{flag:'wx',mode:0o600});
    }
    frames.push({idx,t:(observed-samples[0].observed)/1000,file:imageId+'.png',imageId});
  }
  parentPort.postMessage({frames,reads,unstable});
} finally {
  fs.closeSync(journal);
  fs.closeSync(fd);
}
