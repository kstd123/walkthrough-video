// WV_OFFLINE=1 WV_TEST_URL=1 node --test tests/url-outcome.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launchIsolated } from '../packages/cli/src/browser.ts';
import { captureView, verifyOutcome } from '../packages/cli/src/url-outcome.ts';

test('URL walkthrough evidence in synthetic pages', { skip: process.env.WV_TEST_URL !== '1' }, async t => {
  const browser = await launchIsolated();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 2 });
  await page.route('**/*', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('http://127.0.0.1/');
  const setup = async (html: string) => {
    await page.setContent('<!doctype html>' + html);
    return captureView(page);
  };
  const search = { kind: 'search', target: 'input', label: 'Search', term: 'Orion' } as const;
  await t.test('input, navigation, no-results and query echoes are insufficient', async () => {
    const before = await setup('<input type=search><nav>Orion</nav><main></main>');
    await page.fill('input', 'Orion');
    await page.locator('main').evaluate(el => el.innerHTML =
      '<p>Orion</p><p>No results for Orion</p><h2>Search results for Orion</h2>' +
      '<p>未找到 Orion</p><p>Orion not found</p><p>沒有找到 Orion</p><p>0 matches for Orion</p>' +
      '<p role=status>Orion found</p><article hidden>Orion secret</article><div data-private>Orion private</div>');
    await assert.rejects(verifyOutcome(page, before, search, 240), /No stable/);
    await page.locator('main').evaluate(el => el.innerHTML = '<ul><li>Orion collection</li></ul>');
    const outcome = await verifyOutcome(page, before, search);
    assert.equal(outcome.proof, 'search-match');
    assert.equal(outcome.label, 'Orion collection');
    assert.ok(outcome.box.y > 20 && outcome.box.w < 150);
  });
  await t.test('a static match needs a change within the same result list', async () => {
    const before = await setup('<input><ul><li>Orion</li><li>Jupiter</li></ul><ul><li>Saturn</li></ul>');
    await page.locator('ul').last().evaluate(el => el.remove());
    await assert.rejects(verifyOutcome(page, before, search, 240));
    await page.locator('li').last().evaluate(el => el.remove());
    assert.equal((await verifyOutcome(page, before, search)).proof, 'search-filter');
  });
  await t.test('repeated content can narrow to a single card or icon, but counters alone do not count', async () => {
    for (const [fixture, item] of [
      ['<div class="cell"><button></button><div>Orion in winter</div><span>10</span></div>' +
       '<div class="cell"><button></button><div>Jupiter</div><span>12</span></div>', '.cell'],
      ['<button aria-label="Orion"><svg width="12" height="12"></svg></button>' +
       '<button aria-label="Jupiter"><svg width="12" height="12"></svg></button>', 'button'],
    ]) {
      const before = await setup('<input><main>' + fixture + '<p>Orion 1</p></main>');
      await page.fill('input', 'Orion');
      await page.locator('p').evaluate(el => el.textContent = 'Orion 2');
      await assert.rejects(verifyOutcome(page, before, search, 240));
      await page.locator(item).last().evaluate(el => el.remove());
      assert.equal((await verifyOutcome(page, before, search)).proof, 'search-filter');
    }
  });
  await t.test('an accessible grid without a main landmark can narrow its visible set', async () => {
    const before = await setup('<input><section><div class=cell><span><a aria-label=Orion>' +
      '<svg width="24" height="24"></svg></a></span></div><div class=cell><span><a title=Jupiter>' +
      '<svg width="24" height="24"></svg></a></span></div></section>');
    await page.fill('input', 'Orion');
    await page.locator('.cell').last().evaluate(el => el.remove());
    assert.equal((await verifyOutcome(page, before, search)).label, 'Orion');
  });
  await t.test('masked, covered, and moving results are not stable evidence', async () => {
    await setup('<input><main></main>');
    const before = await captureView(page, { selectors: ['.masked'], usernames: ['HiddenName'] });
    await page.locator('main').evaluate(el => el.innerHTML =
      '<p class=masked>Orion collection</p><p>Orion HiddenName</p>' +
      '<p style="opacity:0">Orion invisible</p><p id=result>Orion set</p>' +
      '<div id=cover style="position:fixed;inset:0;background:white"></div>');
    await assert.rejects(verifyOutcome(page, before, search, 240));
    await page.locator('#cover').evaluate(el => el.remove());
    await page.locator('#result').evaluate(el => el.animate(
      [{transform:'translateX(0px)'},{transform:'translateX(200px)'}], { duration:900, iterations:Infinity }));
    await assert.rejects(verifyOutcome(page, before, search, 240));
    await page.locator('#result').evaluate(el => el.getAnimations().forEach(a => a.cancel()));
    // Equal positions while a parent animation waits to start must not pass.
    await page.locator('main').evaluate(el=>{el.animate([{translate:'0px'},{translate:'150px'}],
      {delay:1500,duration:100,iterations:Infinity});});
    await assert.rejects(verifyOutcome(page,before,search,330));
    await page.locator('main').evaluate(el=>el.getAnimations().forEach(a=>a.cancel()));
    await assert.rejects(verifyOutcome(page,before,search,70));
    assert.equal((await verifyOutcome(page, before, search)).label, 'Orion set');
    assert.doesNotMatch(JSON.stringify(before), /masked|HiddenName/);
  });
  await t.test('selected tab also needs new, visible content in the controlled panel', async () => {
    const before = await setup('<button role=tab aria-controls="panel">Info</button><p>Unrelated</p>' +
      '<div role=tabpanel id=panel>Original content</div>');
    const tab = { kind: 'tab', target: 'button', label: 'Info' } as const;
    await page.locator('button').evaluate(el => el.setAttribute('aria-selected', 'true'));
    await page.locator('p').evaluate(el => el.textContent = 'Unrelated change');
    await assert.rejects(verifyOutcome(page, before, tab, 240));
    await page.locator('#panel').evaluate(el => el.textContent = 'New information');
    assert.equal((await verifyOutcome(page, before, tab)).proof, 'tab-panel');
  });
  await t.test('details must open and reveal safe text', async () => {
    const before = await setup('<details><summary>Details</summary><p>demo@example.org</p></details>');
    const detail = { kind: 'detail', target: 'summary', label: 'Details' } as const;
    await page.click('summary');
    assert.doesNotMatch(JSON.stringify(await captureView(page)), /example/);
    await assert.rejects(verifyOutcome(page, before, detail, 240));
    await page.locator('p').evaluate(el => el.textContent = 'More information');
    assert.equal((await verifyOutcome(page, before, detail)).proof, 'detail-open');
  });
  await t.test('a centered heading must have moved or entered the viewport', async () => {
    const before = await setup('<section style="padding:900px 0"><h2>Examples</h2></section>');
    const section = { kind: 'section', target: 'h2', label: 'Examples' } as const;
    await page.locator('h2').evaluate(el => el.scrollIntoView({ block: 'center' }));
    const outcome = await verifyOutcome(page, before, section);
    assert.equal(outcome.proof, 'section-visible');
    assert.ok(Math.abs(outcome.box.y + outcome.box.h / 2 - 300) < 5);
    await assert.rejects(verifyOutcome(page, await captureView(page), section, 240));
  });
  await t.test('link requires destination and changed content on the same origin', async () => {
    const before = await setup('<h1>Initial page</h1>');
    const link = { kind: 'link', target: 'a', label: 'Guides', href: 'http://127.0.0.1/guides' } as const;
    await page.evaluate(() => history.pushState(null, '', '/guides'));
    await assert.rejects(verifyOutcome(page, before, link, 240));
    await page.locator('h1').evaluate(el => el.textContent = 'Guides');
    assert.equal((await verifyOutcome(page, before, link)).proof, 'link-content');
    await page.goto('http://127.0.0.1:9001/guides');
    await page.setContent('<h1>New guide</h1>');
    await assert.rejects(verifyOutcome(page, before, { ...link, href: page.url() }, 240));
  });
});
