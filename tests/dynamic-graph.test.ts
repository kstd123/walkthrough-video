import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareStudio } from '../packages/cli/src/studio/run.ts';
import { parse } from '../packages/cli/src/main.ts';
import type { Options } from '../packages/cli/src/common.ts';

test('agent graph supports semantic controls, nested layout, state-only feedback and reverse transitions', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-dyn-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'Panel.swift'),
    recipe = path.join(dir, 'graph.json');
  fs.writeFileSync(
    file,
    'Text("Overview")\nButton("Animate") { current.toggle() }\nImage(systemName: current ? "sun" : "moon")\n// current.toggle()',
  );
  const base = ['tutorial', '演示状态切换', '--source', file, '--platform', 'ios'];
  const digest = prepareStudio(parse(['studio', 'inspect', ...base])).jobs[0].evidence.digest;
  const d: Options = {
    version: 2,
    platform: 'ios',
    digest,
    brand: 'Display',
    accent: '#3258af',
    start: 'day',
    files: { m: 'Panel.swift' },
    anchors: {
      one: ['m', 1, 'Text('],
      two: ['m', 2, 'Button('],
      toggle: ['m', 2, 'current.toggle()'],
      feedback: ['m', 3, 'current ?'],
    },
    parts: { top: [{ box: [20, 66, 360, 50], src: 'one', text: 'Overview', size: 24 }] },
    pages: {},
    steps: [],
  };
  for (const next of ['day', 'night']) {
    const day = next === 'day';
    d.pages[next] = [
      { use: 'top' },
      {
        flow: 'column',
        offset: [20, 155],
        gap: 12,
        children: [
          {
            id: 'switch',
            src: 'two',
            box: [0, 0, 350, 52],
            fill: '#3258af',
            text: 'Animate',
            ink: '#ffffff',
            size: 18,
          },
          { box: [0, 0, 350, 40], sample: 'Example text', size: 16 },
        ],
      },
      {
        id: 'state',
        src: 'feedback',
        box: [145, 686, 100, 100],
        symbol: day ? 'sun' : 'moon',
        ink: day ? '#ff9900' : '#303152',
      },
    ];
    d.steps.push({
      to: day ? 'night' : 'day',
      action: 'switch',
      via: ['toggle'],
      title: 'Animate',
      feedback: 'state',
      result: 'Icon changed',
      guide: { motion: 'crossfade', hint: 'Observe the icon' },
    });
  }
  const plan = (v: Options) => {
    fs.writeFileSync(recipe, JSON.stringify(v));
    return prepareStudio(parse(['studio', 'plan', ...base, '--recipe', recipe])).jobs[0];
  };
  const j = plan(d);
  assert.equal(j.evidence.route.length, 2);
  assert.equal(j.evidence.samples, 2);
  assert.deepEqual(j.scenes[0].action, [20, 155, 350, 52]);
  assert.deepEqual(j.scenes[0].feedback, [145, 686, 100, 100]);
  assert.deepEqual(
    j.scenes[0].layers.filter((l) => l.phase === 'after').map((l) => ({ ...l, phase: 'before' })),
    j.scenes[1].layers.filter((l) => l.phase === 'before'),
  );
  const reject = (change: (x: Options) => void, reason: RegExp) => {
    const copy = structuredClone(d);
    change(copy);
    assert.throws(() => plan(copy), reason);
  };
  reject((x) => (x.anchors.toggle[2] = 'wrong'), /Wrong source/);
  reject((x) => (x.anchors.toggle[1] = 4), /Missing source/);
  reject((x) => (x.steps[0].feedback = 'switch'), /did not change/);
  reject((x) => (x.parts.top = [{ use: 'top' }]), /Cyclic/);
  reject((x) => (x.pages.day[1].children[0].disabled = true), /disabled/);
  reject((x) => x.pages.night.push({ box: [0, 50, 390, 770], fill: '#ffffff' }), /covered/);
  reject((x) => (x.pages.day[1].children[0].text = 'Invented'), /Unverified/);
  reject((x) => (x.pages.day[1].children[1].id = 'secret'), /Sample labels/);
  reject((x) => (x.anchors.one[0] = '../Panel.swift'), /Unknown source/);
  reject((x) => (x.pages.day[1].children[0].src = 'absent'), /Unknown anchor/);
  reject((x) => (x.pages.day[1].children[0].onclick = 'run()'), /unknown field/);
  reject((x) => x.pages.day.push({ box: [40, 50, 100, 20], image: 'outside.png' }), /Unknown snapshot/);
  reject((x) => (x.digest = 'old'), /digest/);
});
