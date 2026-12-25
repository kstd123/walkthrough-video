import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { parse } from '../packages/cli/src/main.ts';
import { prepareStudio } from '../packages/cli/src/studio/run.ts';
import { studioPlan } from '../packages/cli/src/studio/director.ts';

test('a cross-screen edit cannot mix handlers, proof, resource attributes or the selected destination', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-route-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync('git', [
      '-C',
      repo,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=local@example.org',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ]);
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  const layout = 'app/src/main/res/layout/options.xml',
    handler = 'app/src/main/java/Settings.kt';
  const labels = 'app/src/main/res/values-fr/strings.xml';
  const proof = 'app/src/androidTest/java/DisplayEspressoTest.kt';
  git('init', '-q');
  git('commit', '-qm', 'Seed', '--allow-empty');
  write(
    layout,
    '<FrameLayout>\n' +
      '<LinearLayout android:id="@+id/row_fr" android:layout_height="68dp" android:clickable="true">\n' +
      '<TextView android:id="@+id/caption" android:text="Français"/>\n</LinearLayout>\n' +
      '<TextView android:text="Other"/>\n</FrameLayout>',
  );
  write(
    labels,
    '<resources>\n<string name="hello">Bonjour</string>\n<string name="world">Monde</string>\n<string name="map">Carte</string>\n</resources>',
  );
  write(
    handler,
    'fun setup(){\nsetContentView(R.layout.options)\nentries=listOf(Row(Locale.FR,findViewById(R.id.row_fr),findViewById(R.id.caption)))\nentries.forEach { entry -> entry.view.setOnClickListener { applyLocale(entry.locale) } }\n}\nprivate fun applyLocale(locale: Locale){\nif (changed(locale)) {\nRouter.openDashboard(this)\n}\n}',
  );
  write(
    proof,
    '@Test fun launch(){\nonView(withId(R.id.row_fr)).perform(scrollTo(), click())\nverifyWelcome()\n}\nprivate fun verifyWelcome() {\nonView(withText("Bonjour")).check(matches(isDisplayed()))\n}',
  );
  git('add', '.');
  git('commit', '-qm', 'Open dashboard');
  const opts = (...args: string[]) => parse(['studio', ...args, '--repo', repo, '--base', 'HEAD^']);
  const { evidence } = prepareStudio(opts('inspect')).jobs[0];
  assert.equal(evidence.candidates.length, 1);
  const { action, result, assertion, via } = evidence.candidates[0];
  const ref = ({ file, line, text }: { file: string; line: number; text: string }) => ({ file, line, text });
  const refs = {
    go: ref(action),
    alternate: { file: layout, line: 5, text: 'Other' },
    hello: ref(result),
    world: { file: labels, line: 3, text: 'Monde' },
    map: { file: labels, line: 4, text: 'Carte' },
  };
  const tabs = { kind: 'tabs', items: ['hello', 'world', 'map'], selected: 'hello' };
  const shot = {
    action: 'go',
    feedback: 'hello',
    via,
    assertion,
    before: { groups: [{ kind: 'links', items: ['go', 'alternate'] }] },
    after: { redacted: true, groups: [tabs] },
  };
  const render = (overrides: Record<string, unknown>, labels: unknown = refs) => {
    write(
      'direction.json',
      JSON.stringify({
        version: 1,
        digest: evidence.digest,
        platform: 'android',
        brand: 'Pocket',
        accent: '#2459fe',
        refs: labels,
        shots: [{ ...shot, ...overrides }],
      }),
    );
    return prepareStudio(opts('plan', '--direction', path.join(repo, 'direction.json'))).jobs[0];
  };
  const valid = render({});
  assert.equal(valid.evidence.steps[0].link, 'static');
  assert.throws(() => render({ action: 'alternate' }), /conflict/i);
  assert.throws(() => render({ action: 'alternate', via: { file: handler, line: 7 } }), /assertion/i);
  assert.throws(() => render({ assertion: via }), /assertion/i);
  assert.throws(() => render({ after: { groups: [{ ...tabs, selected: 'world' }] } }), /selected/i);
  assert.throws(() => render({}, { ...refs, alternate: { file: layout, line: 2, text: '68dp' } }), /label/i);
  assert.throws(
    () => render({}, { ...refs, alternate: { file: layout, line: 2, text: '@+id/row_fr' } }),
    /label/i,
  );
  const { frames, studio } = studioPlan(valid.scenes);
  const { hit } = studio!.shots[0];
  assert.deepEqual(frames[hit - 14].camera, frames[hit + 56].camera);
  assert.ok(frames[hit + 120].camera.z > frames[hit].camera.z);
});

test('a custom declarative UI uses source-bound groups even when native parsing has no built-in bridge', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-declarative-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const file = 'Routes.tsx',
    source = path.join(repo, file),
    spec = path.join(repo, 'direction.json');
  fs.writeFileSync(
    source,
    '<Button title="Find trail" onPress={go}/>\nfunction go(){ setOpen(true) }\n<Text>Nearby trails</Text>',
  );
  const opts = (...args: string[]) => parse(['studio', ...args, '--platform', 'ios', '--source', source]);
  const { evidence } = prepareStudio(opts('inspect')).jobs[0];
  assert.deepEqual(evidence.candidates, []);
  const d = {
    version: 1,
    platform: 'ios',
    digest: evidence.digest,
    brand: 'Outdoors',
    accent: '#3165cd',
    refs: {
      open: { file, line: 1, text: 'Find trail' },
      title: { file, line: 3, text: 'Nearby trails', kind: 'title' },
    },
    shots: [
      {
        action: 'open',
        feedback: 'title',
        via: { file, line: 2 },
        before: { groups: [{ kind: 'button', items: ['open'] }] },
        after: { groups: [{ kind: 'copy', items: ['title'] }] },
      },
    ],
  };
  fs.writeFileSync(spec, JSON.stringify(d));
  const job = prepareStudio(opts('plan', '--direction', spec)).jobs[0];
  assert.equal(job.evidence.steps[0].link, 'agent-interpreted');
  assert.equal(job.scenes[0].result, 'Nearby trails');
  fs.appendFileSync(source, '\n// later change');
  assert.throws(() => prepareStudio(opts('plan', '--direction', spec)), /digest/);
});
