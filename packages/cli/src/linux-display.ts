import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import type { Browser, Page } from 'playwright-core';
import { launchIsolated } from './browser.ts';
import { mkdir, wait, type Timeline } from './common.ts';
import { indexStandardFrames } from './source.ts';

type Size = {width:number; height:number};
type Layout = Size & {offset:number; stride:number};

export function displayLayout(data:Buffer, screen:Size, view:Size, rgb:Buffer):Layout {
  const header=data.readUInt32BE(0)+12*data.readUInt32BE(76);
  const stride=data.readUInt32BE(48);
  if (data.readUInt32BE(16)!==screen.width || data.readUInt32BE(20)!==screen.height ||
      data.readUInt32BE(44)!==32 || data.readUInt32BE(28)!==0 || stride!==screen.width*4 ||
      header<100 || header+stride*screen.height>data.length) throw Error('Invalid XWD geometry');
  const [r,g,b]=rgb;
  const marker=Buffer.from([b,g,r]);
  const index=data.indexOf(marker,header);
  const x=(index-header)%stride, y=Math.floor((index-header)/stride);
  if(index<0 || x%4 || x+view.width*4>stride || y+view.height>screen.height)
    throw Error('Cannot locate isolated viewport');
  for(const row of [0,view.height-1]) for(const col of [0,view.width-1]) {
    const i=index+row*stride+col*4;
    if (!data.subarray(i,i+3).equals(marker)) throw Error('Viewport is obscured at '+col+','+row+' origin '+(x/4)+','+y);
  }
  return {...view,offset:index,stride};
}

export function hasPrivateDisplay() {
  return process.platform==='linux' && ['/usr/bin/xvfb-run','/usr/bin/Xvfb','/usr/bin/xauth']
    .every(file=>fs.existsSync(file));
}

// xvfb-run owns an authenticated display for one browser only. Never use
// the host's DISPLAY, framebuffer, browser profile, or a shared pool here.
export async function privateDisplay(view:Size) {
  const screen={width:view.width*2+192,height:view.height*2+504};
  const scratch=fs.mkdtempSync('/tmp/wv-x-');
  const surface=path.join(scratch,'Xvfb_screen0');
  const helper=spawn('/usr/bin/xvfb-run',['-a','-s',
    '-screen 0 '+screen.width+'x'+screen.height+'x24 -nolisten tcp -nocursor -fbdir '+scratch,
    process.execPath,'-e',
    'console.log(JSON.stringify([process.env.DISPLAY,process.env.XAUTHORITY]));process.stdin.resume()'],
    {stdio:['pipe','pipe','inherit'],env:{...process.env,DISPLAY:'',XAUTHORITY:'',TMPDIR:scratch}});
  let browser:Browser|undefined, worker:Worker|undefined, layout:Layout|undefined;
  let closed=false;
  const exit=new Promise<void>(resolve=>helper.once('close',()=>{closed=true;resolve();}));
  const close=async()=>{
    await worker?.terminate();
    await browser?.close().catch(()=>{});
    helper.stdin.end();
    await Promise.race([exit,new Promise<void>(resolve=>setTimeout(resolve,3000).unref())]);
    if (!closed) helper.kill();
    fs.rmSync(scratch,{recursive:true,force:true});
  };
  try {
    const line=await Promise.race([
      once(helper.stdout,'data',{signal:AbortSignal.timeout(7000)}),
      once(helper,'close').then(()=>{throw Error('Private Xvfb did not start');}),
    ]);
    const [display,auth]=JSON.parse(line[0].toString());
    if(!/^:\d+$/.test(display) || !auth?.startsWith(scratch+'/') || !fs.existsSync(surface))
      throw Error('Missing private Xvfb credentials or surface');
    browser=await launchIsolated({
      env:{...process.env,DISPLAY:display,XAUTHORITY:auth},headless:false,
      handleSIGINT:false,handleSIGTERM:false,
      args:['--hide-scrollbars','--disable-translate','--disable-gpu','--ozone-platform=x11',
        '--window-position=0,0','--window-size='+(view.width+70)+','+(view.height+240),
        '--force-device-scale-factor=2'],
    });
    const calibrate=async(page:Page)=>{
      // Playwright sizes the outer window using a platform estimate.
      // Chrome's real title and tab bars can leave the final rows clipped.
      // Enlarge only the backing window and verify the full CSS viewport.
      const session=await page.context().newCDPSession(page);
      try {
        const {windowId}=await session.send('Browser.getWindowForTarget');
        await session.send('Browser.setWindowBounds',{windowId,bounds:{
          left:0,top:0,width:view.width+70,height:view.height+240,
        }});
      } finally { await session.detach(); }
      // Exercise layout and software rasterization on about:blank before
      // navigating. No pointer events or product actions are replayed.
      await page.setContent('<style>div{position:absolute;width:15vw;height:12vh;background:#345}</style><div></div>');
      await page.evaluate(async()=>{
        const deadline=performance.now()+3500;
        const rect=document.querySelector('div')!;
        for(let i=0;i<32;i++) {
          await new Promise<void>((resolve,reject)=>{
            const timer=setTimeout(()=>reject(Error('Private display warmup timeout')),
              Math.max(1,deadline-performance.now()));
            requestAnimationFrame(()=>{clearTimeout(timer);resolve();});
          });
          rect.style.left=(i*2)+'vw';
        }
        rect.remove();
      });
      const rgb=randomBytes(3);
      await page.setContent('<style>html{background:#'+rgb.toString('hex')+'}</style>');
      for (let i=0;i<25;i++) {
        await wait(80);
        try {
          layout=displayLayout(fs.readFileSync(surface),screen,
            {width:view.width*2,height:view.height*2},rgb);
          return;
        } catch(e) { if(i===24) throw e; }
      }
    };
    const startCapture=async(dir:string,tl:Timeline)=>{
      if(!layout || closed) throw Error('Missing private display');
      const signal=new SharedArrayBuffer(4);
      const raw=mkdir(path.join(dir,'private'));
      const sampler=worker=new Worker(new URL('./display-frames.mjs',import.meta.url),{
        workerData:{...layout,surface,scratch,raw,signal,display,auth},
      });
      let failure:Error|undefined, finished=false;
      sampler.on('error',e=>{failure=e as Error;});
      sampler.on('exit',()=>{if(!finished) failure??=Error('Private display sampler exited');});
      const nextMessage=async(timeout:number)=>{
        const deadline=new AbortController();
        const timer=setTimeout(()=>deadline.abort(),timeout);
        try {
          return await Promise.race([
            once(sampler,'message',{signal:deadline.signal}),
            once(sampler,'exit',{signal:deadline.signal}).then(()=>{throw Error('Sampler exited unexpectedly');}),
          ]);
        } finally {clearTimeout(timer);deadline.abort();}
      };
      const [{start}]=await nextMessage(8000);
      tl.capture={width:layout.width,height:layout.height};
      tl.calibration={source:'Private Xvfb',epochMs:start};
      const check=()=>{
        if (failure) throw failure;
        if (closed) throw Error('Lost private display');
      };
      return {start,check,cancel:()=>{void sampler.terminate();},
        stop:async()=>{
          check();
          const done=nextMessage(180000);
          const control=new Int32Array(signal);
          Atomics.store(control,0,1);
          sampler.postMessage('stop');
          const [{frames,reads,unstable}]=await done;
          tl.calibration.displayReads={reads,unstable};
          finished=true;
          check();
          tl.frames=frames;
          indexStandardFrames(tl);
        }};
    };
    return {browser,calibrate,startCapture,close};
  } catch(e) {await close();throw e;}
}
