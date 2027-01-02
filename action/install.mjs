// Explicit opt-in. This writes local workflow files only, never pushes or posts.
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {execFileSync} from 'node:child_process';

export function install({repo, pin, comment=false}) {
  if (!repo || !/^[0-9a-f]{40}$/.test(pin)) throw Error('Provide --repo DIR and --pin FULL_REVIEWED_COMMIT');
  const root=fs.realpathSync(repo);
  const top=execFileSync('git',['-C',root,'rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
  if(fs.realpathSync(top)!==root) throw Error('Select the repository root.');
  let dest=root;
  for (const part of ['.github','workflows']) {
    dest=path.join(dest,part);
    if(!fs.existsSync(dest)) fs.mkdirSync(dest);
    if(!fs.lstatSync(dest).isDirectory() || fs.realpathSync(dest)!==dest) throw Error('Use real workflow directories.');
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
