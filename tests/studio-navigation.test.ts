import test from 'node:test';
import assert from 'node:assert/strict';
import { navigation } from '../packages/cli/src/studio/navigation.ts';
import type { NativeFile, Transition } from '../packages/cli/src/studio/evidence.ts';

test('localized tab order needs matching view IDs, a selected assertion and complete local resources', () => {
  const strings = 'res/values-fr/strings.xml';
  const t: Transition = {
    action: { file: 'Selection.kt', line: 4, text: 'Français', kind: 'row' },
    via: { file: 'Selection.kt', line: 5 },
    assertion: { file: 'RouteTest.kt', line: 3 },
    result: {
      file: strings,
      line: 2,
      resource: { file: strings, line: 2 },
      text: 'Mes trajets',
      kind: 'text',
    },
  };
  const tree: Record<string, string> = {
    [strings]:
      '<resources>\n<string name="trips">Mes trajets</string>\n<string name="map">Carte</string>\n</resources>',
    'RouteTest.kt':
      'val item = screen.findViewById<View>(R.id.trips)\nitem?.isSelected == true &&\nwithText("Mes trajets")',
    'res/layout/main.xml':
      '<include android:id="@+id/map" layout="@layout/nav_item"/>\n<include android:id="@+id/trips" layout="@layout/nav_item"/>',
    'Main.kt': [
      'tripButton = root.findViewById(R.id.trips)',
      'mapButton = root.findViewById(R.id.map)',
      'tripLabel = tripButton?.findViewById(R.id.label)',
      'mapLabel = mapButton?.findViewById(R.id.label)',
      'tripLabel?.text = getString(R.string.trips)',
      'mapLabel?.text = getString(R.string.map)',
    ].join('\n'),
  };
  const resolve = (patch: Record<string, string> = {}) => {
    const files: NativeFile[] = Object.entries({ ...tree, ...patch }).map(([file, text]) => ({
      file,
      text,
      added: [],
    }));
    return navigation(t, files);
  };
  const nav = resolve();
  assert.equal(nav!.selected, 1);
  assert.deepEqual(
    nav!.items.map((i) => i.text),
    ['Carte', 'Mes trajets'],
  );
  assert.equal(resolve({ 'Main.kt': '' }), undefined);
  assert.equal(resolve({ [strings]: tree[strings].replace('Carte', 'name@example.com') }), undefined);
  assert.equal(resolve({ 'RouteTest.kt': tree['RouteTest.kt'].replace('== true', '== false') }), undefined);
  assert.equal(
    resolve({ 'res/layout/other.xml': tree['res/layout/main.xml'].split('\n').reverse().join('\n') }),
    undefined,
  );
});
