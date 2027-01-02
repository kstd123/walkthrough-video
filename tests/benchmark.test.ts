import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {evaluate} from '../scripts/pages/benchmark.mjs';

const read=(name:string)=>JSON.parse(fs.readFileSync(new URL('../scripts/pages/'+name+'.json',import.meta.url),'utf8'));
const {tools}=read('tools');
test('100 points, fixed weights, no extrapolation and comparable evidence before ranking',()=>{
 const data=read('benchmark');
 data.results={};
 const cold=evaluate(data,tools);
 assert.equal(cold.ready,false);
 assert(cold.rows.every((r:{total:number|null;measured:number})=>r.total===null && r.measured===0));
 const evidence={source:'https://example.org/log',detail:'fixture',passed:true};
 for(const t of tools) data.results[t.id]={version:'test',tests:Object.fromEntries(cold.tests.map((x:{id:string})=>[x.id,{...evidence}]))};
 const full=evaluate(data,tools);
 assert.equal(full.ready,true);
 assert(full.rows.every((r:{total:number|null})=>r.total===100));
 const results=data.results[tools[0].id].tests;
 results.URL.passed=false;
 assert.equal(evaluate(data,tools).rows.at(-1)!.total,95);
 delete results.URL;
 assert.equal(evaluate(data,tools).ready,false);
 results.Diff.source='';
 assert.throws(()=>evaluate(data,tools));
 data.groups[0].weight=26;
 assert.throws(()=>evaluate(data,tools));
});
