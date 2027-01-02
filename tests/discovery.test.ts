import assert from 'node:assert/strict';
import test from 'node:test';
import { launchIsolated } from '../packages/cli/src/browser.ts';
import { observeProduct, searchTerm } from '../packages/cli/src/discovery.ts';
import { assertOpportunity } from '../packages/cli/src/url-guard.ts';

const origin = 'http://127.0.0.1';

test('search terms must come from non-sensitive, distinguishing UI samples', () => {
  const samples = ['Index of features', 'Learn', 'Delete', 'someone@example.org', 'Project Alpha',
    'Project Beta'].map(value => ({ value, score: 1 }));
  assert.equal(searchTerm(samples, {}), 'Alpha');
  assert.equal(searchTerm(samples, { limit: 4 }), 'Beta');
  assert.equal(searchTerm(samples, { hint: 'Try “Orion”' }), 'Orion');
  assert.equal(searchTerm(samples.slice(0, 4), {}), undefined);
  assert.equal(searchTerm([], { hint: 'Search items' }), undefined);
  assert.equal(searchTerm([], { hint: 'Try Casey' }, { usernames: ['Casey'] }), undefined);
});

test('passive URL discovery', { skip: process.env.WV_TEST_URL !== '1' }, async t => {
  const browser = await launchIsolated();
  t.after(() => browser.close());
  async function fixture(html: string) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
    await page.route('**/*', r => r.request().url() === origin + '/' ?
      r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html>' + html }) : r.abort());
    await page.goto(origin);
    return page;
  }

  await t.test('prefers a reachable tab over a long disclosure at the top of the page', async () => {
    const page = await fixture('<main><details><summary>Guidance for readers before exploring the collection and example below</summary></details>' +
      '<div role="tablist" style="margin-top:760px"><button role="tab" aria-selected="false">Sections</button></div>' +
      '<a href="/manual.pdf">Technical manual</a></main>');
    const view = await observeProduct(page);
    assert.deepEqual(view.candidates.map(r => r.kind), ['tab', 'detail']);
  });

  await t.test('ranks actual UI content and gives each element a unique CSS selector in a fresh context', async () => {
    const html = (nonce: number) => `<html lang="en"><title>Atlas</title>
      <nav><ul><li><a href="/help">Help</a></li></ul></nav>
      <main><h1>Explore the night sky</h1><p>Browse constellations.</p>
        <input type="search" id="s-${nonce}" placeholder="Search constellations">
        <ul><li>Orion</li><li>Cassiopeia</li></ul>
        <div role="tablist"><button role="tab" aria-selected="true">Overview</button>
          <button role="tab" id="same">Bright stars</button><button role="tab" id="same">Deep sky</button>
        </div>
        <details><summary>Visibility by season</summary>Winter</details>
        <a href="/sky">Sky map</a>
        <section style="margin-top:1200px"><h2>Seasonal charts</h2></section></main>
      <script>for (const e of ['input','click','focusin','scroll']) addEventListener(e, () => document.title = e)</script>`;
    const page = await fixture(html(874221));
    const view = await observeProduct(page);
    assert.deepEqual([view.title, view.heading, view.description, view.lang],
      ['Atlas', 'Explore the night sky', 'Browse constellations.', 'en']);
    assert.deepEqual(view.candidates.map(r => r.kind), ['search', 'tab', 'tab', 'detail', 'link', 'section']);
    assert.equal(view.candidates[0].term, 'Orion');
    assert.equal(view.candidates[4].href, origin + '/sky');
    assert.equal(await page.title(), 'Atlas');
    assert.equal(await page.locator('input').inputValue(), '');
    assert.equal(await page.evaluate(() => scrollY), 0);
    const replay = await fixture(html(987123));
    for (const item of view.candidates) {
      const match = replay.locator(item.target);
      assert.equal(await match.count(), 1, item.target);
      assert.equal(await match.evaluate(e => e.getAttribute('placeholder') || e.textContent), item.label);
      await assertOpportunity(replay, item);
    }
  });

  await t.test('never suggests private text, credentials, covered controls, writes or gated destinations', async () => {
    const page = await fixture(`<title>Demo · someone@example.org</title>
      <main><h1 data-private>Private heading</h1><p>Call +12345678901</p>
        <input type="search" placeholder="Search">
        <ul><li data-sensitive>Secret</li><li><strong class="masked">Hidden</strong></li>
          <li>someone@example.org</li><li>Orpheus</li><li><span style="opacity:0">Invisible</span></li>
          <li>天琴座</li></ul>
        <div style="opacity:0"><button role="tab">Invisible</button></div>
        <div style="position:relative"><button role="tab">Covered</button>
          <div style="position:absolute;inset:0;background:black"></div></div>
        <button role="tab" aria-disabled="true">Disabled</button>
        <button role="tab" aria-label="Publish">Forecast</button>
        <button role="tab" aria-labelledby="erase">Clear</button><span hidden id="erase">Delete</span>
        <div inert><details><summary>Inert</summary></details></div>
        <details open><summary>Close this</summary></details>
        <details><summary>Send confirmation</summary></details>
        <button type="button">Start</button>
        <form method="post"><input type="search"><button role="tab">Go</button></form>
        <form action="/logout"><input type="search"></form>
        <input type="search" value="Existing"><input type="text" placeholder="Enter a message">
        <input type="email" placeholder="Search"><input autocomplete="username" placeholder="Search">
        <a href="/%64elete">Open</a><a href="/auth/login">More info</a>
        <a href="/items?token=x">List</a><a href="/x" target="_blank">Other window</a>
        <a href="/pdf" download>Info</a><a href="https://example.org/">External</a>
        <a href="javascript:void(0)">Other</a><footer><a href="/docs">Docs</a></footer></main>`);
    const view = await observeProduct(page, { selectors: ['.masked'], usernames: ['Orpheus'] });
    assert.deepEqual([view.title, view.heading, view.description], ['', '', '']);
    assert.deepEqual(view.candidates.map(r => [r.kind, r.term]), [['search', '天琴座']]);
    assert.doesNotMatch(JSON.stringify(view), /someone|Private|Secret|Hidden|Orpheus|Existing/);
  });

  await t.test('uses a visible example and abstains when a search would require invention', async () => {
    const page = await fixture(`<label>搜索<input placeholder="例如：仙女座"></label>
      <input type="search"><nav><ul><li>Unrelated</li></ul></nav><ul hidden><li>Orion</li></ul>`);
    assert.deepEqual((await observeProduct(page)).candidates.map(r => r.term), ['仙女座']);
  });

  await t.test('prioritizes repeated catalog items and skips duplicated search and site navigation', async () => {
    const page = await fixture(`<title>Catalog | Brand</title><header><input type="search"></header>
      <a href="/brand">Brand</a><a href="/help">Index of features</a><a href="/support">Sponsor</a>
      <main><input type="search" id="catalog-search">
        <div role="grid"><button aria-label="Oak"><svg></svg></button>
        <button title="Ash"><svg></svg></button></div></main>`);
    const view = await observeProduct(page);
    assert.deepEqual(view.candidates.map(r => [r.kind, r.term, r.target]), [['search', 'Oak', '#catalog-search']]);
  });

  await t.test('samples nested accessible names without turning non-links into clicks', async () => {
    const page = await fixture(`<input placeholder="Filter by name">
      <section><div class="entry"><span><a title="Oak"><svg></svg></a></span></div>
      <div class="entry"><span><a aria-label="Ash"><svg></svg></a></span></div></section>`);
    const view = await observeProduct(page);
    assert.deepEqual(view.candidates.map(r => [r.kind, r.term]), [['search', 'Oak']]);
    await assertOpportunity(page, view.candidates[0]);
  });

  await t.test('ignores unrelated offscreen example fields and reads repeated plain rows', async () => {
    const page = await fixture(`<main><input type="search" aria-label="Search entries">
      <div><div class="row">Project Luna</div><div class="row">Project Mars</div></div>
      <input type="search" placeholder="Try Neptune" style="margin-top:1300px"></main>`);
    const view = await observeProduct(page);
    assert.deepEqual(view.candidates.map(r => [r.kind, r.term]), [['search', 'Luna']]);
  });

  await t.test('stops on authentication and human checks but ignores a sign-in link', async () => {
    for (const markup of ['<h1>Sign in to continue</h1>', '<input type="password">', '<h1>Verify you are human</h1>']) {
      const page = await fixture(markup + '<a href="/docs">Documentation</a>');
      const view = await observeProduct(page);
      assert.ok(view.blocked);
      assert.deepEqual(view.candidates, []);
    }
    const page = await fixture('<nav><a href="/login">Sign in</a></nav><h1>Library</h1><a href="/docs">Docs</a>');
    const view = await observeProduct(page);
    assert.equal(view.blocked, undefined);
    assert.deepEqual(view.candidates.map(c => c.label), ['Docs']);
  });
});
