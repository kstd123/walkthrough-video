import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wv-install-'));
const win=process.platform==='win32';
const cmdExe=process.env.ComSpec||path.join(process.env.SystemRoot||'C:\\Windows','System32','cmd.exe');
const env={...process.env,WV_HOME:path.join(temp,'cache'),npm_config_cache:path.join(temp,'npm')};
const dir=path.join(temp,'隔离测试 project');
const installed=path.join(dir,'walkthrough-video');
const run=(cmd,args,cwd,env)=>{
  const p=spawnSync(cmd,args,{cwd,env,encoding:'utf8',stdio:['ignore','pipe','inherit'],timeout:240000});
  if(p.status!==0)throw p.error||Error(cmd+' failed ('+p.status+') '+p.stdout?.slice(-500));
  return p.stdout;
};
try{
  const total=fs.readdirSync('skill',{recursive:true,withFileTypes:true}).filter(d=>d.isFile()).reduce((n,d)=>n+fs.statSync(path.join(d.parentPath,d.name)).size,0);
  assert(total<300000,'Installed Skill is too large');
  const start=Date.now();
  run(win?cmdExe:'npm',win?['/d','/c','npm run link:skill -- --cache-only']:['run','link:skill','--','--cache-only'],root,env);
  fs.cpSync('skill',installed,{recursive:true});
  assert(fs.statSync(path.join(installed,'bin',win?'walkthrough.cmd':'walkthrough')).isFile());
  const ready=Date.now();
  const launch=(args)=>run(win?cmdExe:'./walkthrough',win?['/d','/c','walkthrough.cmd',...args]:args,path.join(installed,'bin'),{...env,WV_OFFLINE:'1'});
  assert.equal(launch(['--version']).trim(),JSON.parse(fs.readFileSync('packages/cli/package.json')).version);
  launch(['demo','--mode','standard','--sfx','--aspect','16:9,9:16','--out','movie']);
  const movie=path.join(installed,'bin','movie');
  const report=JSON.parse(fs.readFileSync(path.join(movie,'render-report.json')));
  assert.equal(report.version,3);
  assert.equal(report.renders.length,2);
  for(const r of report.renders){
    assert(fs.existsSync(r.file));assert(r.output.audio.peak>0);assert.equal(r.qa.status,'checked',JSON.stringify(r.qa.warnings));
    assert.equal(r.output.decodedFrames,r.qa.frames);
    assert.equal(r.mode,'standard');
  }
  const end=Date.now();
  // Count all cold-start overhead, even CLI shutdown, against the first finished demo.
  const firstMovieMs=end-start-(report.elapsedMs-report.renders[0].completedMs);
  const result={skillBytes:total,firstMovieMs,cacheMs:ready-start,installAndTwoMoviesMs:end-start,formats:report.renders.map(r=>r.format),frames:report.renders.map(r=>r.output.decodedFrames)};
  console.log(JSON.stringify(result));
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n\nInstalled Skill test\n\n    '+JSON.stringify(result)+'\n');
  run(process.execPath,['tests/check-project.ts',movie],root,{...env,WV_VERIFY_LUMO:'standard'});
  assert(firstMovieMs<120000,'Fresh install and first verified demo exceeded 120 seconds');
} finally {fs.rmSync(temp,{recursive:true,force:true})}
