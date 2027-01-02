// Explicit opt-in. This writes local workflow files only, never pushes or posts.
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {execFileSync} from 'node:child_process';

export function install({repo, pin, comment=false}) {
  if (!repo || !/^[0-9a-f]{40}$/.test(pin)) throw Error('Provide --repo DIR and --pin FULL_REVIEWED_COMMIT');
  const root=fs.realpathSync.native(repo);
  // Git for Windows may expand an 8.3 path or normalize drive casing.
  // Use Git's relative prefix, without comparing two absolute spellings.
  const info=execFileSync('git',['-C',root,'rev-parse','--is-inside-work-tree','--show-prefix'],{encoding:'utf8'});
  if(!/^true\r?\n\r?\n$/.test(info)) throw Error('Select the repository root.');
  let dest=root;
  for (const part of ['.github','workflows']) {
    dest=path.join(dest,part);
    if(!fs.existsSync(dest)) fs.mkdirSync(dest);
    if(!fs.lstatSync(dest).isDirectory() || path.relative(dest,fs.realpathSync.native(dest))) throw Error('Use real workflow directories.');
  }
  const names=comment?['walkthrough.yml','walkthrough-link.yml']:['walkthrough.yml'];
  const files=names.map(name=>({
    file:path.join(dest,name),
    text:fs.readFileSync(new URL('./templates/'+name,import.meta.url),'utf8').replaceAll('REVIEWED_COMMIT_SHA',pin)
  }));
  for (const {file,text} of files) {
    if(fs.existsSync(file) && (!fs.lstatSync(file).isFile() || fs.readFileSync(file,'utf8')!==text))
      throw Error('Existing workflow differs. Review it manually: '+file);
  }
  for(const {file,text} of files) if(!fs.existsSync(file)) fs.writeFileSync(file,text,{flag:'wx'});
  return files.map(x=>x.file);
}
if(import.meta.main) {
  const {values}=parseArgs({options:{repo:{type:'string'},pin:{type:'string'},comment:{type:'boolean'}}});
  console.log(install(values).join('\n'));
}
