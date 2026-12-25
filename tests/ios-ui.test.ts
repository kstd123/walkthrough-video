import assert from 'node:assert/strict';
import test from 'node:test';
import { extractIOS } from '../packages/cli/src/studio/ios-ui.ts';

const src = (text: string, file = 'Dashboard.swift') => ({ file, text, added: [] });

test('SwiftUI links a scoped mutation to before/after texts and exact source lines', () => {
  const { elements, transitions, colors } = extractIOS([
    src(
      'struct Dashboard: View {\n' +
        ' @State private var active: Bool = false\n' +
        ' let tint = Color(red: 1, green: 0, blue: 0.5)\n' +
        ' var body: some View {\n' +
        ' Text("Explore").font(.largeTitle.bold())\n' +
        ' Button {\n' +
        '   withAnimation(.easeInOut(duration: 0.42)) { active.toggle() }\n' +
        ' } label: { Label("Star", systemImage: "star") }.accessibilityIdentifier("star").tint(tint)\n' +
        ' Text(active ? "Starred" : "All")\n' +
        ' }\n' +
        '}\n' +
        'struct Unrelated: View { var body: some View { if active { Text("Unrelated") } } }',
    ),
  ]);
  assert.equal(transitions.length, 1);
  const [{ action, via, before, result, durationMs }] = transitions;
  assert.equal(action.text, 'Star');
  assert.equal(action.icon, 'star');
  assert.equal(action.id, 'star');
  assert.equal(action.line, 6);
  assert.equal(action.resource?.line, 8);
  assert.equal(action.background, '#ff0080');
  assert.deepEqual(colors, ['#ff0080']);
  assert.equal(elements.find((e) => e.kind === 'title')?.fontSize, 34);
  assert.deepEqual(via, { file: 'Dashboard.swift', line: 7 });
  assert.equal(result.line, 9);
  assert.equal(before?.text, 'All');
  assert.equal(result.text, 'Starred');
  assert.equal(durationMs, 420);
});

test('SwiftUI handles a true initial switch, inverted branch and string assignment', () => {
  const { transitions } = extractIOS([
    src(
      [
        'struct Archive: View {',
        '@State var recent = true',
        '@State var status = "Ready"',
        'var body: some View {',
        ' Toggle("Recent", isOn: $recent)',
        ' if !recent { Text("All years") } else { Text("This year") }',
        ' Text("Bookmark").onTapGesture { status = "Saved" }',
        ' Text(status)',
        '} }',
      ].join('\n'),
    ),
  ]);
  assert.equal(transitions[0].action.selected, true);
  assert.deepEqual(
    transitions.map((t) => [t.action.text, t.before?.text, t.result.text, t.via.line]),
    [
      ['Recent', 'This year', 'All years', 5],
      ['Bookmark', 'Ready', 'Saved', 7],
    ],
  );
});

test('comments, code in strings, interpolation, dynamic values and unlinked actions are not evidence', () => {
  const { elements, transitions } = extractIOS([
    src(
      [
        '/* Button("Fake") { enabled.toggle() } /* Nested */ Text("Fake") */',
        '// Text("Never")',
        'let src = #"Button("Fake") { enabled.toggle() }"#',
        'let help = "Text(\\"Secret\\")"',
        'Text("The user is \\(user.name)")',
        'Text(user.displayName)',
        'Button("View") { if allowed { enabled.toggle() } }',
        'if enabled { Text("Later") }',
      ].join('\n'),
    ),
  ]);
  assert.deepEqual(
    elements.map((e) => e.text),
    ['View', 'Later'],
  );
  assert.equal(transitions.length, 0);
});

test('SwiftUI connects NavigationLink only to an unambiguous destination', () => {
  const menu = src(
    'struct Menu: View { var body: some View { NavigationLink(destination: Details()) { Text("More") } } }',
  );
  const details = src(
    'struct Details: View { var body: some View { Text("Body").navigationTitle("Details") } }',
    'Details.swift',
  );
  const {
    transitions: [link],
  } = extractIOS([menu, details]);
  assert.equal(link.kind, 'navigate');
  assert.equal(link.action.text, 'More');
  assert.equal(link.result.file, 'Details.swift');
  assert.equal(link.result.text, 'Details');
  assert.equal(extractIOS([menu]).transitions.length, 0);
});

test('UIKit connects target selectors and locates localized text in a strings file', () => {
  const {
    transitions: [first],
  } = extractIOS([
    src(
      [
        'class SearchController: UIViewController {',
        ' override func viewDidLoad() {',
        ' caption.text = NSLocalizedString("result.empty", comment: "initial")',
        ' search.setTitle("Search", for: .normal)',
        ' search.addTarget(self, action: #selector(self.fetch), for: .touchUpInside)',
        ' }',
        ' @objc func fetch() { caption.text = "3 results" }',
        ' @objc func clear() { caption.text = "Cleared" }',
        '}',
      ].join('\n'),
    ),
    src('/* a localized label */\n"result.empty" = "No results";', 'en.lproj/Localizable.strings'),
  ]);
  assert.equal(first.action.text, 'Search');
  assert.equal(first.before?.text, 'No results');
  assert.deepEqual(first.before?.resource, { file: 'en.lproj/Localizable.strings', line: 2 });
  assert.equal(first.result.text, '3 results');
  assert.equal(first.via.line, 5);
});

test('Objective-C connects only the selector in the current implementation', () => {
  const { transitions } = extractIOS([
    src(
      [
        '@implementation Player',
        '- (void)viewDidLoad {',
        '  [self.play setTitle:@"Play" forState:UIControlStateNormal];',
        '  label.text = @"Paused";',
        '  [self.play addTarget:self action:@selector(playSong:) forControlEvents:UIControlEventTouchUpInside];',
        '}',
        '- (IBAction)playSong:(id)sender { [label setText:@"Playing"]; }',
        '@end',
        '@implementation Another',
        '- (IBAction)playSong:(id)sender { label.text = @"Other"; }',
        '@end',
      ].join('\n'),
      'Player.m',
    ),
  ]);
  assert.deepEqual(
    transitions.map((t) => [t.action.text, t.before?.text, t.result.text, t.result.line]),
    [['Play', 'Paused', 'Playing', 7]],
  );
});

test('Interface Builder maps an outlet and an action to the owning controller', () => {
  const {
    elements,
    transitions: [first],
  } = extractIOS([
    src(
      [
        '<document><viewController customClass="Composer" id="vc">',
        '<!-- <label text="Never"/> -->',
        '<view hidden="YES"><label text="Hidden"/></view>',
        '<label id="title" text="Draft"/>',
        '<button id="submit"><state key="normal" title="Save &amp; Exit"/>',
        '<connections><action selector="save:" destination="vc"/></connections></button>',
        '<connections><outlet property="heading" destination="title"/></connections>',
        '</viewController></document>',
      ].join('\n'),
      'Main.storyboard',
    ),
    src(
      'class Composer: UIViewController { @IBAction func save(_ sender: UIButton) { heading.text = "Saved" } }',
      'Composer.swift',
    ),
  ]);
  assert.equal(first.action.text, 'Save & Exit');
  assert.equal(first.before?.text, 'Draft');
  assert.deepEqual(first.via, { file: 'Main.storyboard', line: 6 });
  assert.equal(first.result.file, 'Composer.swift');
  assert.equal(first.result.text, 'Saved');
  assert.equal(elements.length, 3);
});

test('SwiftUI reads only visible fields of literal lists, tuples and strings', () => {
  const { elements } = extractIOS([
    src(
      [
        'struct Places: View {',
        ' let towns = [',
        '  Town(name: "South Bank", distance: "1 km", secret: "Hidden", extra: "Not displayed"),',
        '  Town(name: "River Bend", distance: "2 km", secret: "Other", extra: "Ignored")',
        ' ]',
        ' let values: [(String, String)] = [("leaf", "Nature"), ("train", "Urban")]',
        ' let stops = ["East", "West"]',
        ' var body: some View {',
        '  ForEach(towns, id: \\.name) { town in',
        '   Text(town.name); Text(town.distance); Text(town.secret)',
        '  }',
        '  ForEach(values.indices, id: \\.self) { index in',
        '   let entry = values[index]',
        '   Image(systemName: entry.0); Text(entry.1)',
        '  }',
        '  List(stops, id: \\.self) { name in Text(name) }',
        ' }',
        '}',
      ].join('\n'),
    ),
  ]);
  assert.deepEqual(
    elements.map((e) => e.text),
    ['South Bank', '1 km', 'River Bend', '2 km', 'Nature', 'Urban', 'East', 'West'],
  );
  assert.deepEqual(
    elements.filter((e) => e.kind === 'row').map((e) => [e.line, e.resource?.line]),
    [
      [10, 3],
      [10, 4],
      [14, 6],
      [14, 6],
      [16, 7],
      [16, 7],
    ],
  );
  assert.equal(elements[4].icon, 'leaf');
});

test('UI evidence rejects sensitive strings, even in bound values and localizations', () => {
  const { elements } = extractIOS([
    src(
      [
        'let apiKey = "do-not-use"',
        'let address = "name@example.org"',
        'Text(apiKey); Text(address); Text("https://internal.test")',
        'Text("Question")',
        'Text("contact@example.org")',
        'Text("ｔｏｋｅｎ")',
      ].join('\n'),
    ),
    src('"Question" = "support@example.org";', 'Localizable.strings'),
  ]);
  assert.equal(elements.length, 0);
});

test('state updates must match the active control and the same conditional view', () => {
  const { transitions } = extractIOS([
    src(
      [
        'struct Details: View {',
        ' @State var enabled = false',
        ' var body: some View {',
        '   Button("Wrong branch") { if premium && entitled { enabled = true } }',
        '   Button("Wrong owner") { model.enabled.toggle() }',
        '   Button("Local flag") { let enabled = true }',
        '   Button("Enable", action: activate)',
        '   Text(enabled ? "Online" : "Offline")',
        '   Text(enabled ? "Ready" : "Pending")',
        ' }',
        ' func activate() { enabled = true }',
        '}',
      ].join('\n'),
    ),
  ]);
  assert.deepEqual(
    transitions.map((t) => [t.action.text, t.before?.text, t.result.text, t.via.line]),
    [
      ['Enable', 'Offline', 'Online', 11],
      ['Enable', 'Pending', 'Ready', 11],
    ],
  );
});

test('Xcode string catalogs use the exact source language and resource line', () => {
  const strings = [
    '{ "sourceLanguage": "de", "strings": {',
    ' "item.currency": { "localizations": {',
    ' "en": { "stringUnit": { "value": "Currency" } },',
    ' "de": { "stringUnit": { "state": "translated",',
    ' "value": "Währung"',
    ' } } } } } }',
  ].join('\n');
  const { elements } = extractIOS([
    src('Text(String(localized: "item.currency"))'),
    src(strings, 'Localizable.xcstrings'),
  ]);
  assert.equal(elements[0].text, 'Währung');
  assert.deepEqual(elements[0].resource, { file: 'Localizable.xcstrings', line: 5 });
});

test('UIKit ignores another object’s target and non-normal state button titles', () => {
  const { transitions, elements } = extractIOS([
    src(
      [
        'class Inbox: UIViewController {',
        ' override func viewDidLoad() {',
        '  stateLabel.text = "Idle"',
        '  save.setTitle("Save", for: .normal)',
        '  save.setTitle("Saving", for: .disabled)',
        '  save.addTarget(service, action: #selector(save), for: .touchUpInside)',
        ' }',
        ' @objc func save() { stateLabel.text = "Done" }',
        '}',
      ].join('\n'),
    ),
  ]);
  assert.equal(transitions.length, 0);
  assert.deepEqual(
    elements.map((e) => e.text),
    ['Idle', 'Save'],
  );
});

test('SwiftUI modals select the presentation title instead of a dismissal button', () => {
  const { transitions } = extractIOS([
    src(
      [
        'struct Route: View {',
        ' @State private var alertOpen = false',
        ' @State private var sheetOpen = false',
        ' var body: some View {',
        '  Button("Read") { alertOpen = true }',
        '   .alert("A message", isPresented: $alertOpen) { Button("OK") { } }',
        '  Button("Learn") { showSheet() }',
        '   .sheet(isPresented: $sheetOpen) { Text("How it works") }',
        ' }',
        ' func showSheet() { sheetOpen.toggle() }',
        '}',
      ].join('\n'),
    ),
  ]);
  assert.deepEqual(
    transitions.map((t) => [t.kind, t.action.text, t.result.text, t.via.line]),
    [
      ['modal', 'Read', 'A message', 5],
      ['modal', 'Learn', 'How it works', 10],
    ],
  );
});

test('disabled and hidden controls cannot produce a tap', () => {
  const { elements, transitions } = extractIOS([
    src(
      [
        'struct Inspector: View {',
        ' @State var done = false',
        ' var body: some View {',
        '   Button("Disabled"){ done.toggle() }.disabled(true)',
        '   Button("Hidden"){ done.toggle() }.hidden()',
        '   Button("Visible"){ done.toggle() }.disabled(done)',
        '   if done { Text("Result") }',
        ' } }',
      ].join('\n'),
    ),
  ]);
  assert.deepEqual(
    elements.map((e) => e.text),
    ['Disabled', 'Visible', 'Result'],
  );
  assert.deepEqual(
    transitions.map((t) => t.action.text),
    ['Visible'],
  );
});

test('UIKit UIAction can fill an explicitly empty label, without guessing arbitrary properties', () => {
  const { transitions } = extractIOS([
    src(
      [
        'class Downloads: UIViewController {',
        ' private let notice = UILabel()',
        ' override func viewDidLoad() {',
        '  open.setTitle("Open", for: .normal)',
        '  open.addAction(UIAction { _ in',
        '    self.notice.text = "Opened"',
        '    self.service.text = "Unknown"',
        '  }, for: .touchUpInside)',
        ' }',
        '}',
      ].join('\n'),
    ),
  ]);
  assert.deepEqual(
    transitions.map((t) => [t.kind, t.action.text, t.before, t.result.text]),
    [['reveal', 'Open', undefined, 'Opened']],
  );
});
