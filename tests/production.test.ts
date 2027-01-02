import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {shortlist, missingText, improve, subtitles, verdict} from '../packages/cli/src/production.ts';
import {primeSpeech,neuralEndpoint} from '../packages/cli/src/narrator.ts';
import {tourCopy} from '../packages/cli/src/url-tour.ts';
import type {Plan} from '../packages/cli/src/plan.ts';
import {mixBytes} from '../packages/cli/src/audio.ts';

test('a director focus ranks live candidates only and never invents a term',()=>{
 const items=[{kind:'tab' as const,label:'Project news',target:'#a',score:10},
   {kind:'tab' as const,label:'News',target:'#b',score:1}];
 assert.deepEqual(shortlist(items,'news'),[items[1],items[0]]);
 assert.deepEqual(shortlist(items,'Submit'),[]);
 assert.throws(()=>shortlist(items,'   '));
});

test('translation packets expose only copy, bind to the edit and reject empty lines',()=>{
 const doc={source:{captureId:'1'},cards:{title:'Demo'},steps:[{caption:'Start',text:'private-user-input'}]};
 const {request,missing}=missingText(doc,['en','de'],'en',{});
 assert.deepEqual(missing,['de']);
 assert(!JSON.stringify(request).includes('private-user-input'));
 request.translations.de={Demo:'Demo',Start:'Anfangen'};
 assert.deepEqual(missingText(doc,['de'],'en',{},request).missing,[]);
 doc.steps[0].caption='Stop';
 assert.throws(()=>missingText(doc,['de'],'en',{},request));
 assert.throws(()=>missingText(doc,['xx'],'en',{}));
});

test('URL copy is based on the observed result and preserves the literal label',()=>{
 const dict=tourCopy({title:'Places',steps:[{opportunity:{kind:'search',term:'Paris',label:'Find'},
   caption:'Lookup',confirmed:{result:'Paris 2'},observed:'Old'}, {caption:'Found'}]});
 assert.match(dict['zh-CN'].Lookup,/搜索.*Paris/);
 assert.match(dict.de.Found,/Paris 2/);
 assert(!JSON.stringify(dict).includes('Old'));
});

test('VTT groups contiguous cues on the final frame clock',()=>{
 const vtt=subtitles({fps:30,frames:[{caption:'A < B'},{caption:'A < B'},{},{caption:'C'}]} as Plan);
 assert.match(vtt,/00:00:00.000 --> 00:00:00.067\nA &lt; B/);
 assert.match(vtt,/00:00:00.100 --> 00:00:00.133\nC/);
});

test('edit-only repair is bounded and quality cannot be traded for a new warning',()=>{
 const result=improve({warnings:['Camera velocity','crop']},limit=>({warnings:limit===1.35?['new warning']:[]}));
 assert.equal(result.selected,2);
 assert.equal(result.attempts.length,3);
 assert.equal(improve({warnings:['privacy']},()=>assert.fail()).selected,0);
 const cut={file:'movie',captureId:'take',plannedFrames:18,output:{decodedFrames:18},qa:{status:'checked'}};
 assert.equal(verdict([cut],1),'checked');
 assert.equal(verdict([cut],2),'blocked');
 assert.equal(verdict([cut,{...cut,captureId:'another'}],2),'blocked');
 assert.equal(verdict([{...cut,plannedFrames:19}],1),'blocked');
 assert.equal(verdict([{...cut,qa:{status:'review'}}],1),'review');
});

test('local neural adapter accepts PCM, deduplicates cues and refuses redirects',async()=>{
 for (const endpoint of ['https://example.org/v1/audio/speech','http://127.0.0.1:3000/a','http://127.0.0.1:70000/v1/audio/speech'])
   assert.throws(()=>neuralEndpoint(endpoint));
 const plan={frames:[{caption:'Here'},{caption:'Here'}],fps:30,events:[]} as unknown as Plan;
 const wav=mixBytes(plan,{});
 wav.writeInt16LE(1234,46);
 const calls:string[]=[];
 const server=createServer((req,res)=>{
   let data='';
   req.on('data',b=>data+=b);
   req.on('end',()=>{
     const body=JSON.parse(data);calls.push(body.input);
     if(body.language==='de') res.writeHead(302,{Location:'/other'}).end();
     else res.end(wav);
   });
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 try {
   const origin=server.address();
   assert(origin && typeof origin!=='string');
   const opts={'neural-url':'http://127.0.0.1:'+origin.port+'/v1/audio/speech'};
   await primeSpeech(plan,opts,'en');
   await assert.rejects(primeSpeech(plan,opts,'de'));
   assert.deepEqual(calls,['Here','Here']);
 } finally {server.close();server.closeAllConnections()}
});
