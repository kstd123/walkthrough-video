import {pcmData} from './speech.ts';
import type {Options} from './common.ts';
import type {Plan} from './plan.ts';

// An explicitly selected local neural synthesizer. Never read this address
// from a project, saved edit, remote page, environment proxy or translation.
export function neuralEndpoint(value:string) {
  const match=/^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/v1\/audio\/speech$/.exec(value);
  if (!match || +match[1]<1024 || +match[1]>65535) throw Error('Expected a local speech server at http://127.0.0.1:PORT/v1/audio/speech');
  return value;
}
export async function primeSpeech(plan:Plan, opts:Options, locale:string) {
  if (!opts['neural-url']) return;
  const address=neuralEndpoint(opts['neural-url']);
  const cache=new Map<string,Buffer>();
  let total=0;
  for(const input of new Set(plan.frames.map(f=>f.caption))) {
    if (!input) continue;
    if (input.length>800 || cache.size>=120) throw Error('Narration exceeds the local speech budget.');
    const reply=await fetch(address,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
      headers:{'content-type':'application/json'},
      body:JSON.stringify({input,language:locale,voice:opts['voice-name'] || 'auto',
        model:opts['voice-model'] || 'default',response_format:'wav',sample_rate:48000})
    });
    if(!reply.ok || !reply.body) throw Error('Local speech service returned '+reply.status);
    const reader=reply.body.getReader();
    const chunks:Buffer[]=[];
    let bytes=0;
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      bytes+=value.length;total+=value.length;
      if(bytes>3_000_000 || total>64_000_000) {
        await reader.cancel();
        throw Error('Speech response exceeded the audio limit.');
      }
      chunks.push(Buffer.from(value));
    }
    const pcm=pcmData(Buffer.concat(chunks));
    if(pcm.length<960 || !pcm.some(b=>b!==0)) throw Error('Empty speech response.');
    cache.set(input,pcm);
  }
  opts.speechCache=cache;
}
