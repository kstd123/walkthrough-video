import assert from 'node:assert/strict';

export function evaluate(data,tools) {
  assert.equal(data.version,1);
  assert.deepEqual(data.groups.map(g=>g.weight),[25,20,15,15,10,10,5]);
  const tests=data.groups.flatMap(group=>{
    assert.equal(group.tests.length*5,group.weight);
    return group.tests;
  });
  const ids=new Set(tests.map(t=>t.id));
  assert.equal(ids.size,20);
  for(const test of tests) assert(test.rule && test.name);
  for(const id of Object.keys(data.results)) assert(tools.some(t=>t.id===id));
  const rows=tools.map(tool=>{
    const evidence=data.results[tool.id];
    const results=evidence?.tests || {};
    if(evidence) assert(evidence.version);
    for(const [id,result] of Object.entries(results)) {
      assert(ids.has(id) && typeof result.passed==='boolean' && result.detail?.trim());
      assert.equal(new URL(result.source).protocol,'https:');
    }
    const entries=Object.values(results);
    const points=entries.filter(x=>x.passed).length*5;
    return {tool,version:evidence?.version,results,points,measured:entries.length,total:entries.length===20?points:null};
  });
  // No public ranking until the entire cohort has comparable evidence.
  const ready=rows.every(r=>r.total!==null);
  rows.sort((a,b)=>(ready?b.points-a.points:0)||a.tool.name.localeCompare(b.tool.name,'en'));
  return {rows,ready,tests};
}

export function benchmark(data,tools,esc) {
  const {rows,ready,tests}=evaluate(data,tools);
  return `<section id="benchmark" class="board">
        <h2>100-point benchmark</h2>
        <p class="lead">${ready?'All tests complete. Equal totals share a rank.':'Rankings pending. Every recorder needs the same 20 checks before we publish a leaderboard.'}</p>
        <div class="bench-rows">
          ${rows.map(r=>`<details>
            <summary><span>${ready?'#'+(1+rows.findIndex(x=>x.points===r.points))+' ':''}${esc(r.tool.name)}</span>
              <span>${r.measured}/20 tested</span><strong>${r.total===null?'Pending':r.total+' / 100'}</strong></summary>
            ${r.measured?`<p>${esc(r.version)} · ${r.points} points earned across ${r.measured*5} assessed points. ${20-r.measured} pending.</p>
            <dl>${tests.filter(t=>r.results[t.id]).map(t=>{
              const result=r.results[t.id];
              return `<dt>${esc(t.name)} · ${result.passed?5:0}/5</dt><dd>${esc(result.detail)} <a href="${esc(result.source)}">Evidence ↗</a></dd>`;
            }).join('')}</dl>`:'<p>No comparable test evidence collected yet. See the separate documentation checklist below.</p>'}
          </details>`).join('\n          ')}
        </div>
        <p>${esc(data.environment)}. The development build is separate from the released skill.</p>
        <p><a href="#rubric">Read the protocol ↓</a> · <a href="benchmark.json">Download evidence JSON ↗</a> · <a href="#features">Feature checklist ↓</a></p>
      </section>
      <section id="rubric">
        <h2>How to reproduce the tests</h2>
        <p>Use the same machine, browser, connection and fixture revision for every recorder. Start in a clean profile with no personal data. Log product versions, plan, elapsed time and interventions. Target 1080p at 30 fps except for the motion test. Keep the original export and run log for review.</p>
        <p>Each check earns five points for a verified pass or zero for a documented failure. Missing evidence stays pending. Keep failed attempts in the log. Never extrapolate a partial score. For a disputed test publish the new run and retain the old revision in Git.</p>
        <p><a href="https://github.com/kstd123/walkthrough-video/tree/${data.revision}/tests">Test fixtures ↗</a> · <a href="https://github.com/kstd123/walkthrough-video/issues">Request a correction ↗</a></p>
        ${data.groups.map(g=>`<details>
          <summary>${esc(g.title)}<span>${g.weight} pts</span></summary>
          <dl>${g.tests.map(t=>`<dt>${esc(t.name)}</dt><dd>${esc(t.rule)}</dd>`).join('')}</dl>
        </details>`).join('\n        ')}
      </section>`;
}
