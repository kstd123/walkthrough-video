// Temporary isolated performance measurements. No product or user data.
import {chromium} from 'playwright-core';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
const channel=process.env.WV_CHANNEL||'chrome';
let baseline;
const variants=[
 ['base',[]],
 ['software',['--disable-gpu']],
 ['throughput',['--disable-frame-rate-limit','--disable-gpu-vsync']],
 ['software-fast',['--disable-gpu','--disable-frame-rate-limit','--disable-gpu-vsync']],
 ['pipeline',['--disable-gpu','--run-all-compositor-stages-before-draw']],
];
for (const [name,args] of variants) {
 const browser=await chromium.launch({channel,args:['--force-device-scale-factor=2',...args]});
 try {
  for (const scale of [2,1.5,1]) {
   const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:scale});
   await page.context().setOffline(true);
   await page.setContent(`<style>body{background:linear-gradient(120deg,#eef,#fff);margin:80px}section{width:800px;height:320px;background:repeating-linear-gradient(112deg,#fcfbff 0px 30px,#bdc8fc 32px 34px)}div{position:relative;top:100px;left:70px;width:150px;padding:8px;background:#6343ff;color:white}</style>
   <section><div>Position</div></section><script>
    let times=[],moves=[];
    const box=document.querySelector('div');
    document.onpointermove=e=>{if(e.buttons){box.style.left=e.clientX-85+'px';moves.push(performance.now())}};
    function tick(t){times.push(t);requestAnimationFrame(tick)}tick(0)
   </script>`);
   const cdp=await page.context().newCDPSession(page);
   for (const q of (scale===2?[0,98,85]:[95])) {
    const frames=[]; let bytes=0;
    if(q)await page.screencast.start({size:{width:1440*scale,height:900*scale},quality:q,fps:60,onFrame:({data,timestamp})=>{
      frames.push([timestamp,createHash('sha256').update(data).digest('hex')]);bytes+=data.length;
    }});
    await page.mouse.move(124,190); await page.mouse.down(); await delay(180);
    await page.evaluate(()=>{times=[];moves=[]});
    const epoch=Date.now(), start=performance.now(),queue=new Set();
    for(;;){
      if(queue.size>=4) await Promise.race(queue);
      const t=performance.now()-start;
      if(t>=950)break;
      const ack=cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,button:'left',force:0.5,x:124+t*.65,y:190}).finally(()=>queue.delete(ack));
      queue.add(ack); await delay(8);
    }
    await Promise.all(queue); await page.mouse.up();await delay(170);
    const [raf,moves]=await page.evaluate(()=>[times,moves]);
    if(q)await page.screencast.stop();
    const rate=arr=>arr.length<2?0:Math.round(10000*(arr.length-1)/(arr.at(-1)-arr[0]))/10;
    const images=frames.filter(([t,h],i)=>t>epoch+60 && t<epoch+935 && i && frames[i-1][1]!==h).map(([t])=>t);
    if (name==='base' && scale===2 && q===98) baseline=rate(images);
    console.log('DRAG-PROFILE',name,scale,q,JSON.stringify({raf:rate(raf),moves:rate(moves),images:rate(images),n:images.length,kb:Math.round(bytes/Math.max(1,frames.length)/1000)}));
   }
   await page.close()
  }
 } finally {await browser.close()}
}

if (!(baseline>=57)) throw Error('Full-size baseline below 57 fps: '+baseline);
