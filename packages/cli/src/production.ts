import {hash, type Options} from './common.ts';
import {toLocale} from './locale.ts';
import type {Plan} from './plan.ts';
import type {Opportunity} from './discovery.ts';

// A focus can select an observed safe control. It cannot invent a selector,
// input or URL. Never silently substitute another goal during recovery.
export function shortlist(items: Opportunity[], focus?: string) {
  if (!focus) return items;
  const normal = (s:string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const wanted = normal(focus);
  if (!wanted || wanted.length > 120) throw Error('Use a visible label or term for --focus.');
  const score = (x:Opportunity) => Math.max(...[x.label,x.term || ''].map(value=>{
    const label = normal(value);
    return label === wanted ? 2 : label.includes(wanted) ? 1 : 0;
  }));
  return items.filter(x=>score(x)>0).sort((a,b)=>score(b)-score(a)||b.score-a.score);
}

export function editorialText(doc: Options): string[] {
  const values = [doc.cards?.title,doc.cards?.tagline,doc.cards?.outro?.headline,doc.cards?.outro?.cta];
  for (const step of doc.steps) values.push(step.caption,step.title,step.subtitle);
  return [...new Set(values.filter((v):v is string=>typeof v==='string' && !!v.trim()))];
}

// Only send editorial text to the host agent. Never include typed input,
// selectors, capture paths, cookies or action instructions in the packet.
export function translationRequest(doc:Options, languages:string[], known:Options={}) {
  const lines=editorialText(doc);
  const source=doc.source?.captureId;
  if (!source || !lines.length) throw Error('Expected a captured timeline with editorial text.');
  return {version:1, binding:hash(JSON.stringify([source,lines])),
    translations:Object.fromEntries(languages.map(lang=>[toLocale(lang),Object.fromEntries(
      lines.map(line=>[line,known[lang]?.[line] || ''])
    )]))};
}
export function missingText(doc:Options, languages:string[], original:string, dict:Options, packet?:Options) {
  const request=translationRequest(doc,languages,dict);
  if (packet && (packet.version!==1 || packet.binding!==request.binding || !packet.translations))
    throw Error('The translation packet belongs to a different capture or edit.');
  const missing:string[]=[];
  for (const lang of languages) {
    if (toLocale(lang)!==lang) throw Error('Use canonical languages en, zh-CN, ja, de.');
    const row=request.translations[lang];
    for (const key of Object.keys(row)) {
      const text=packet?.translations?.[lang]?.[key] ?? (lang===original?key:row[key]);
      if (typeof text!=='string'||!text.trim()||text.length>800||/[\u0000-\u0008]/.test(text)) {
        missing.push(lang); row[key]='';
      } else row[key]=text.trim();
    }
  }
  return {request,missing:[...new Set(missing)]};
}

export function subtitles(plan:Pick<Plan,'frames'|'fps'>) {
  function time(index:number) {
    const ms=Math.round(index*1000/plan.fps);
    const two=(n:number)=>String(Math.floor(n)).padStart(2,'0');
    return two(ms/3600000)+':'+two(ms/60000%60)+':'+two(ms/1000%60)+'.'+String(ms%1000).padStart(3,'0');
  }
  let text='WEBVTT\n\n';
  for(let i=0;i<plan.frames.length;) {
    const caption=plan.frames[i].caption;
    let end=i+1;
    while(end<plan.frames.length && plan.frames[end].caption===caption) end++;
    if(caption?.trim()) text+=time(i)+' --> '+time(end)+'\n'+caption.trim().replace(/\s+/g,' ')
      .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'\n\n';
    i=end;
  }
  return text;
}

// Re-plan only the edit. The observation, pixels, action proof, cadence and
// manual step choices stay fixed. Reject any cut introducing a new warning.
export function improve<T extends {warnings:string[]}>(first:T, trial:(limit:number)=>T) {
  const attempts=[{maxScale:null as number|null, warnings:first.warnings.slice()}];
  let best=first, selected=0;
  for(const limit of [1.35,1.12]) {
    if (!best.warnings.some(w=>/camera|crop|framing|zoom|outside|clipped/i.test(w))) break;
    const next=trial(limit);
    attempts.push({maxScale:limit,warnings:next.warnings.slice()});
    if(next.warnings.length<best.warnings.length && next.warnings.every(w=>best.warnings.includes(w))) {
      best=next; selected=attempts.length-1;
    }
  }
  return {best,attempts,selected};
}

export function verdict(renders:Options[], count:number) {
  if(!count || renders.length!==count || renders.some(r=>!r.file || !r.captureId ||
     r.captureId!==renders[0].captureId || !(r.plannedFrames>0) || r.output?.decodedFrames!==r.plannedFrames ||
     !['checked','review'].includes(r.qa?.status))) return 'blocked';
  return renders.some(r=>r.qa.status==='review')?'review':'checked';
}
