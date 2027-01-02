// Run node scripts/pages/build.mjs [--check] after editing this directory.
// GitHub Pages serves docs/ directly. All essential content works without JS.
import fs from 'node:fs';
import {benchmark} from './benchmark.mjs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root = new URL('../../docs/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
const base = 'https://kstd123.github.io/walkthrough-video/';
const films = JSON.parse(read('films.json'));
const {reviewed, criteria, tools} = JSON.parse(read('tools.json'));
const esc = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const image = f => 'films/' + (f.slug || f.id) + '.webp';
const watch = f => 'watch/' + f.id + '/';
const clock = f => '0:' + String(Math.round(f.seconds)).padStart(2,'0');
const paths = new Set();
function output(path, body) {
  const url = new URL(path, root);
  assert(!paths.has(path), path);
  paths.add(path);
  const content = body.trim() + '\n';
  if (process.argv.includes('--check')) {
    assert(fs.readFileSync(url,'utf8') === content, 'Regenerate '+fileURLToPath(url));
  } else {
    fs.mkdirSync(new URL('.',url),{recursive:true});
    fs.writeFileSync(url, content);
  }
}
function head(path, title, description, poster, schema) {
  const video = schema['@type'] === 'VideoObject';
  const url = base + path;
  const json = JSON.stringify({'@context':'https://schema.org',url,...schema}).replaceAll('<','\\u003c');
  return `<title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}">
    <link rel="canonical" href="${url}">
    <meta name="robots" content="max-image-preview:large,max-video-preview:-1">
    <meta property="og:type" content="${video?'video.other':'website'}">
    <meta property="og:site_name" content="walkthrough-video">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(description)}">
    <meta property="og:url" content="${url}">
    <meta property="og:image" content="${base+poster}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(description)}">
    <meta name="twitter:image" content="${base+poster}">
    <script type="application/ld+json">${json}</script>`;
}
function page(prefix, meta, content) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="no-referrer">
    ${meta}
    <link rel="icon" href="${prefix}films/mark.svg?v=cat1">
    <link rel="stylesheet" href="${prefix}pages.css?v=2">
  </head>
  <body>
    <header>
      <a class="brand" href="${prefix}"><img width="31" height="31" alt="" src="${prefix}films/mark.svg?v=cat1">walkthrough-video</a>
      <a href="${prefix}#films">All films ↗</a>
    </header>
    <main>${content}</main>
    <footer><a href="${prefix}#install">Get the skill ↗</a><a href="https://github.com/kstd123/walkthrough-video">GitHub ↗</a></footer>
  </body>
</html>`;
}
const cards = items => items.map(f => `
              <a class="film" href="${watch(f)}" data-open="${f.id}" aria-haspopup="dialog"
                 data-url="${esc(f.url)}" data-ratio="${f.ratio}" data-template="${esc(f.template || '')}"
                 data-title="${esc(f.title)}" data-description="${esc(f.description)}" data-source="${esc(f.source)}">
                <span class="frame">
                  <img width="768" height="432" loading="lazy" alt="" src="${image(f)}">
                  <span class="duration">${clock(f)}</span>
                  <span class="start"><svg aria-hidden="true"><use href="#play"/></svg></span>
                </span>
                <span class="title">${esc(f.name)}</span>
                <span class="topic">${esc(f.topic)}${f.group?' · '+f.ratio:''}</span>
              </a>`).join('');
const featured = films.filter(f=>!f.group);
const groups = new Set(films.map(f=>f.group).filter(Boolean));
const homeTitle = 'Product demo videos for web, iOS & Android | walkthrough-video';
const homeDesc = `Watch ${films.length} product walkthroughs and try the free, open-source screen recording skill for Codex and Claude Code. Explore camera moves, captions and mobile demos.`;
const metadata = head('', homeTitle, homeDesc, image(featured[0]), {
  '@type':'CollectionPage', name:homeTitle, description:homeDesc,
  mainEntity:{'@type':'ItemList', itemListElement:films.map((f,i)=>({
    '@type':'ListItem',position:i+1,name:f.title,url:base+watch(f)
  }))}
});
const fragments = {
  head:metadata, demo:films.find(f=>f.id==='shadcn').url, featured:cards(featured),
  total:films.length, count:films.length-featured.length,
  archive:[...groups].map(group=>`
              <h3>${esc(group)}</h3>
              <div class="collection">${cards(films.filter(f=>f.group===group))}
              </div>`).join('')
};
output('index.html',read('home.html').replace(/\{\{(\w+)\}\}/g,(_,key)=>{
  assert(Object.hasOwn(fragments,key));
  return fragments[key];
}));

for (const [i,f] of films.entries()) {
  assert(/^[a-z0-9-]+$/.test(f.id) && f.seconds>0 && f.seconds<59.5 && f.description && Date.parse(f.uploadDate));
  assert(fs.existsSync(new URL(image(f),root)) && f.url.startsWith('https://'));
  const schema = {
    '@type':'VideoObject', name:f.title, description:f.description, thumbnailUrl:base+image(f),
    contentUrl:f.url, uploadDate:f.uploadDate, duration:'PT'+Math.round(f.seconds)+'S'
  };
  const next = films[(i+1)%films.length];
  const meta = head(watch(f),f.title+' | walkthrough-video',f.description,image(f),schema);
  output(watch(f)+'index.html',page('../../',meta,`
      <article class="film-page">
        <p class="eyebrow">${esc(f.template || 'V2 archive')} · ${f.ratio} · ${clock(f)}</p>
        <h1>${esc(f.title)}</h1>
        <video data-ratio="${f.ratio}" aria-label="${esc(f.title)}" controls playsinline preload="none" poster="../../${image(f)}" src="${esc(f.url)}"></video>
        <p>${esc(f.description)} ${esc(f.source)}</p>
        <div class="links"><a href="${esc(f.url)}">Open MP4 ↗</a><a href="../${next.id}/">Next · ${esc(next.title)} →</a></div>
        <a href="../../compare/">Compare screen recording tools →</a>
      </article>
    `));
}

const score = t => t.checks.filter(Boolean).length;
tools.sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name,'en'));
for (const t of tools) {
  assert(t.checks.length===criteria.length && t.checks.every(i=>i===null || Object.values(t.sources)[i-1]?.startsWith('https://')));
}
const data = JSON.parse(read('benchmark.json'));
output('compare/benchmark.json',JSON.stringify(data,null,2));
const ranking = 'Screen recorders for product demos';
const intro = 'Compare Screen Studio, Tella, Loom, walkthrough-video and OBS Studio by auto zoom, captions, vertical editing, webcam capture, MP4 and sharing.';
const compareHead = head('compare/',ranking+' | 100-point benchmark',intro,'films/shadcn.webp',{
  '@type':'WebPage',name:ranking,description:intro,mainEntity:{
    '@type':'ItemList',itemListOrder:'https://schema.org/ItemListUnordered',
    itemListElement:tools.map((t,i)=>({'@type':'ListItem',position:i+1,name:t.name,url:base+'compare/#'+t.id}))
  }
});
output('compare/index.html',page('../',compareHead,`
      <section class="mast">
        <p class="eyebrow">Benchmark v1 · Reviewed <time datetime="${reviewed}">${reviewed}</time></p>
        <h1>Screen recorders<br>for product demos.</h1>
        <p>Five tools. Seven dimensions. See what we could verify and which tests are still open.</p>
        <p class="disclosure">Published by the makers of walkthrough-video. We include our own product. <a href="#rubric">Scoring rules ↓</a></p>
      </section>
      ${benchmark(data,tools,esc)}
      <section id="features" class="board" aria-labelledby="rank-heading">
        <div class="bar"><h2 id="rank-heading">Feature checklist</h2><button id="reset" hidden>Reset</button></div>
        <p class="lead">Six documented features in released products. This filter is separate from the 100-point test.</p>
        <div class="picks" hidden role="group" aria-label="Choose the features to count">
          ${criteria.map(([name])=>`<button aria-pressed="true">${esc(name)}</button>`).join('\n          ')}
        </div>
        <p id="status" aria-live="polite">Select features to compare documented coverage.</p>
        <ol id="rows" role="list">
          ${tools.map((t,i)=>`<li>
            <span class="rank" aria-hidden="true">↳</span>
            <a href="#${t.id}">${esc(t.name)} <span>↘</span></a>
            <strong>${score(t)} / ${criteria.length}</strong>
            <span class="use">${esc(t.use)}</span>
            <div class="checks">
              ${t.checks.map((n,j)=>n?`<a href="${esc(Object.values(t.sources)[n-1])}" aria-label="${esc(t.name+' · '+criteria[j][0]+' verified, open source')}">✓ ${esc(criteria[j][0])}</a>`:`<span aria-label="${esc(criteria[j][0])} unverified">? ${esc(criteria[j][0])}</span>`).join('\n              ')}
            </div>
          </li>`).join('\n          ')}
        </ol>
        <p>✓ links to evidence. ? means unverified, so it stays outside the count. A question mark does not establish that a feature is missing.</p>
      </section>
      <section class="notes">
        <h2>Which one fits?</h2>
        ${tools.map(t=>`<article id="${t.id}">
          <h3>${esc(t.name)}</h3>
          <div><p>${esc(t.note)}</p>
            <div class="sources">${Object.entries(t.sources).map(([label,url])=>`<a href="${esc(url)}">${esc(label)} ↗</a>`).join(' ')}</div>
          </div>
        </article>`).join('\n        ')}
      </section>
      <section id="method">
        <h2>Checklist sources</h2>
        <p>We picked five tools for recording software demos, from local capture to hosted video. Each selected task counts once if the vendor documents it or the released code shows it. We count paid plans and supported platforms, and exclude third-party plug-ins. Ties appear alphabetically.</p>
        <dl>${criteria.map(([label,definition])=>`<dt>${esc(label)}</dt><dd>${esc(definition)}</dd>`).join('\n          ')}</dl>
        <p>We reviewed walkthrough-video v4.1.0 alongside the other tools’ public guides. This measures documented coverage only. We haven’t tested the five tools side by side for image quality, speed or ease of use.</p>
        <p><a href="https://github.com/kstd123/walkthrough-video/issues">Suggest a correction ↗</a> · <a href="../watch/social/">Watch a three-screen demo →</a></p>
      </section>
      <script src="../compare.js?v=2"></script>
    `));

const simple = path => `  <url><loc>${base+path}</loc></url>`;
output('sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${simple('')}
${simple('compare/')}
${films.map(f=>`  <url>
    <loc>${base+watch(f)}</loc>
    <video:video>
      <video:thumbnail_loc>${base+image(f)}</video:thumbnail_loc>
      <video:title>${esc(f.title)}</video:title>
      <video:description>${esc(f.description)}</video:description>
      <video:content_loc>${esc(f.url)}</video:content_loc>
      <video:duration>${Math.round(f.seconds)}</video:duration>
      <video:publication_date>${f.uploadDate}</video:publication_date>
    </video:video>
  </url>`).join('\n')}
</urlset>`);
console.log(paths.size + ' Pages files ' + (process.argv.includes('--check') ? 'verified' : 'written'));
