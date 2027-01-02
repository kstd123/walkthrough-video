import {chromium} from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
if(!process.argv[2]){
 if(process.platform!=='linux'||!process.env.GITHUB_ACTIONS) throw Error('Linux CI only');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wv-display-'));
 try {
  const r=spawnSync('xvfb-run',['-a','-s','-screen 0 3072x2304x24 -nolisten tcp -fbdir '+dir,process.execPath,fileURLToPath(import.meta.url),dir],{stdio:'inherit',timeout:30000});
  if(r.error||r.status)throw r.error||Error('test display returned '+r.status)
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}else{
 const dir=process.argv[2];
 if (!process.env.XAUTHORITY || !process.env.DISPLAY?.startsWith(':') || !dir.startsWith(path.join(os.tmpdir(),'wv-display-'))) throw Error('Private X display required');
 const browser=await chromium.launch({channel:'chrome',headless:false,args:['--disable-gpu','--window-size=1510,1140','--window-position=0,0','--force-device-scale-factor=2','--ozone-platform=x11']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2});
  await page.context().setOffline(true);
  await page.setContent(`<style>body{margin:0;background:#34cd93}section{position:absolute;top:220px;left:30px;width:1270px;height:320px;background:repeating-linear-gradient(112deg,#fcfbff 0px 30px,#bdc8fc 32px 34px)}div{position:absolute;left:50px;top:350px;width:150px;height:100px;background:#6531ef}</style>
   <section></section><div></div><script>
   let ticks=[],moves=[];
   const box=document.querySelector('div');
   document.onpointermove=e=>{if(e.buttons){box.style.left=e.clientX-50+'px';moves.push(performance.now())}};
   function tick(t){ticks.push(t);requestAnimationFrame(tick)}tick(0)
   </script>`);
  const cdp=await page.context().newCDPSession(page);
  await page.mouse.move(100,380); await delay(1200)
  const fd=fs.openSync(path.join(dir,'Xvfb_screen0'),'r');
  const h=Buffer.alloc(100);fs.readSync(fd,h,0,h.length,0);
  const off=h.readUInt32BE(0)+12*h.readUInt32BE(76), stride=h.readUInt32BE(48);
  console.log('DISPLAY-PROBE layout',await page.evaluate(()=>[outerWidth,outerHeight,innerWidth,innerHeight,devicePixelRatio]),off,stride,h.readUInt32BE(44));
  if(stride!==3072*4||h.readUInt32BE(44)!==32)throw Error('Unsupported test surface');
  const pixels=Buffer.alloc(stride*2304);
  fs.readSync(fd,pixels,0,pixels.length,off);
  const marker=Math.max(pixels.indexOf(Buffer.from([147,205,52,0,147,205,52])),pixels.indexOf(Buffer.from([147,205,52,255,147,205,52])));
  const y=Math.floor(marker/stride), x=marker%stride/4;
  console.log('DISPLAY-PROBE origin',x,y)
  if(marker<0||y>504||x>192)throw Error('Cannot isolate viewport');
  for(const spacing of [16,10,7]){
   await page.mouse.move(100,380); await page.mouse.down();await delay(200);
   await page.evaluate(()=>{moves=[];ticks=[]});
   const start=performance.now(), seen=new Map();
   let reads=0,readMs=0;
   const queue=new Set();
   let next=0;
   for(;;){
    if(queue.size>=4)await Promise.race(queue)
    const t=performance.now()-start;
    if(t>1300)break;
    const ack=cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,button:'left',force:.5,x:100+t*.75,y:380}).finally(()=>queue.delete(ack));
    queue.add(ack)
    if(t>=next){
     next+=spacing;
     const begin=performance.now();
     const size=fs.readSync(fd,pixels,0,stride*1800,off+y*stride);
     readMs+=performance.now()-begin;reads++;
     if(size!==stride*1800)throw Error('Short read');
     const row=pixels.subarray(760*stride,761*stride);
     for(let i=4*x;i<row.length;i+=4)if(row[i]===239&&row[i+1]===49&&row[i+2]===101){
       if(!seen.has(i))seen.set(i,t);break;
     }
    }
    await delay(Math.max(1,Math.min(6,next-(performance.now()-start))))
   }
   await Promise.all(queue);await page.mouse.up();
   const [raf,inputs]=await page.evaluate(()=>[ticks,moves]);
   const rate=arr=>Math.round((arr.length-1)*10000/(arr.at(-1)-arr[0]))/10;
   const changed=[...seen.values()].filter(t=>t>=100 && t<1250);
   console.log('::notice::DISPLAY-PROBE '+JSON.stringify({spacing,raf:rate(raf),inputs:rate(inputs),reads,readMs:readMs/reads,positions:changed.length,hz:rate(changed),maxGapMs:Math.max(...changed.slice(1).map((t,i)=>t-changed[i]))}));
  }
  fs.closeSync(fd)
 }finally{await browser.close()}
}
