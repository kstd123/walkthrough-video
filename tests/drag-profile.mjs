// Temporary isolated performance measurements. No product or user data.
import {chromium} from 'playwright-core';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
const channel=process.env.WV_CHANNEL||'chrome';
let baseline;
import {Input,BufferSource,EncodedPacketSink,MP4,WEBM} from 'mediabunny';
for(const scale of [2,1.5,1.25,1]) {
 for (const [name,args] of [['base',[]],['software',['--disable-gpu']]]) {
 const browser=await chromium.launch({channel,args:['--force-device-scale-factor='+scale,...args]});
 try {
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
   for (const q of [98,85,0]) {
    const frames=[]; let bytes=0, stream, packets=[],size;
    if(!q)try {
      ({stream}=await cdp.send('Page.startScreenRecording',{maxWidth:1440*scale,maxHeight:900*scale,frameRate:60,audio:false,captureArea:'target'}));
    } catch(e){console.log('tab unavailable',e.message);continue}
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
    if(!q){
     await cdp.send('Page.stopScreenRecording');
     const parts=[];
     for(;;){
       const r=await cdp.send('IO.read',{handle:stream,size:1000000});
       parts.push(Buffer.from(r.data,r.base64Encoded?'base64':'utf8'));
       if(r.eof)break;
     }
     await cdp.send('IO.close',{handle:stream});
     const input=new Input({formats:[MP4,WEBM],source:new BufferSource(Buffer.concat(parts))});
     const track=await input.getPrimaryVideoTrack();
     size=[await track.getDisplayWidth(),await track.getDisplayHeight()];
     for await(const pk of new EncodedPacketSink(track).packets())packets.push(pk.timestamp*1000);
     packets.sort((a,b)=>a-b);
     input.dispose();
    }
    const rate=arr=>arr.length<2?0:Math.round(10000*(arr.length-1)/(arr.at(-1)-arr[0]))/10;
    const images=frames.filter(([t,h],i)=>t>epoch+60 && t<epoch+935 && i && frames[i-1][1]!==h).map(([t])=>t);
    if (name==='base' && scale===2 && q===98) baseline=rate(images);
    console.log('DRAG-PROFILE',name,scale,q,JSON.stringify({raf:rate(raf),moves:rate(moves),size,packetCount:packets.length,images:rate(images),n:images.length,kb:Math.round(bytes/Math.max(1,frames.length)/1000)}));
   }
   await page.close()
 } finally {await browser.close()}
 }
}

if (!(baseline>=57)) throw Error('Full-size baseline below 57 fps: '+baseline);
