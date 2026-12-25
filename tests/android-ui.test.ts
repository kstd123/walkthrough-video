import assert from 'node:assert/strict';
import test from 'node:test';
import { extractAndroid } from '../packages/cli/src/studio/android-ui.ts';
import type { NativeFile } from '../packages/cli/src/studio/evidence.ts';

function parse(input: Record<string, string>) {
  const files: NativeFile[] = Object.entries(input).map(([file, text]) => ({ file, text, added: [] }));
  return extractAndroid(files);
}

test('Compose renders only visible literals and links a resource-backed state to its toggle', () => {
  const info = parse({
    'res/values/strings.xml': `<resources>
      <string name="open">View &amp; edit</string>
      <string name="visible">Expanded</string>
    </resources>`,
    'Page.kt': `@Composable
    fun Page() {
      var expanded by remember { mutableStateOf(false) }
      Button(onClick = { expanded = !expanded }) {
        Text(stringResource(id = R.string.open))
      }
      Text(text = if (expanded) stringResource(R.string.visible) else "Collapsed")
      Text("Notes", fontSize = 26.sp, color = Color(0xFF123ABC))
    }`,
  });
  assert.equal(info.transitions.length, 1);
  const [{ action, before, via, kind, result }] = info.transitions;
  assert.equal(action.kind, 'button');
  assert.equal(action.text, 'View & edit');
  assert.equal(kind, 'toggle');
  assert.equal(before?.text, 'Collapsed');
  assert.deepEqual(via, { file: 'Page.kt', line: 4 });
  assert.equal(result.text, 'Expanded');
  assert.deepEqual(result.resource, { file: 'res/values/strings.xml', line: 3 });
  assert.equal(info.elements.filter((t) => t.text === action.text).length, 1);
  const heading = info.elements.find((e) => e.kind === 'title');
  assert.equal(heading?.fontSize, 26);
  assert.equal(heading?.color, '#123abc');
});

test('XML and Java share exact controls, nested text styles and a click listener', () => {
  const info = parse({
    'res/values/resources.xml': `<resources>
      <string name="cta">Expand</string>
      <string name="alias">@string/cta</string>
      <string name="updated">Window <b>open</b></string>
      <dimen name="large">23sp</dimen><color name="ink">#ff013456</color>
    </resources>`,
    'res/layout/card.xml': `<LinearLayout android:id="@+id/card">
      <Button android:id="@+id/adjust" android:text="@string/alias"/>
      <TextView android:id="@+id/window_title"
        android:text="Window closed"
        android:textColor="@color/ink" android:textSize="@dimen/large"/>
    </LinearLayout>`,
    'res/layout/other.xml': '<Button android:id="@+id/adjust" android:text="Wrong"/>',
    'Main.java': `class Main {
      void render() {
        setContentView(R.layout.card);
        Button b = findViewById(R.id.adjust);
        TextView h = findViewById(R.id.window_title);
        b.setOnClickListener(v -> h.setText(getString(R.string.updated)));
      }
    }`,
  });
  assert.equal(info.transitions.length, 1);
  const [{ action, before, result, via }] = info.transitions;
  assert.equal(action.text, 'Expand');
  assert.equal(action.container, 'card');
  assert.equal(before?.text, 'Window closed');
  assert.equal(before?.fontSize, 23);
  assert.equal(before?.color, '#013456');
  assert.equal(result.text, 'Window open');
  assert.equal(result.resource?.line, 4);
  assert.equal(via.line, 6);
});

test('adapter enum dispatch follows one linked dialog layout, preserving its guard', () => {
  const info = parse({
    'res/values/strings.xml': '<resources><string name="choose">Pick theme</string></resources>',
    'res/layout/panel.xml': '<TextView android:id="@+id/title" android:text="Palette"/>',
    'PaletteSheet.java': 'class PaletteSheet { int getLayout() { return R.layout.panel; } }',
    'Options.kt': `fun entries() {
      if (allowed) {
        rows.add(MenuItem(Ids.Theme, Kind.Option, R.string.choose, R.drawable.ic_paint))
      }
      when (row.id) {
        Ids.Theme -> { PaletteSheet.show(activity) }
        Ids.Other -> { OtherSheet.show(activity) }
      }
    }`,
  });
  assert.equal(info.transitions.length, 1);
  const [{ action, kind, result, via }] = info.transitions;
  assert.equal(action.condition, 'allowed');
  assert.equal(action.id, 'Ids.Theme');
  assert.equal(action.icon, 'ic_paint');
  assert.equal(kind, 'modal');
  assert.equal(result.text, 'Palette');
  assert.equal(via.line, 6);
});

test('binding reveals the one hidden view in a matching layout', () => {
  const info = parse({
    'res/layout/chat_panel.xml': `<LinearLayout>
     <Button android:id="@+id/open_note" android:text="Read"/>
     <LinearLayout android:id="@+id/body" android:visibility="gone">
       <TextView android:text="New update"/>
     </LinearLayout>
    </LinearLayout>`,
    'Chat.kt': `val binding = ChatPanelBinding.inflate(inflater)
    binding.openNote.setOnClickListener {
      binding.body.isVisible = true
    }`,
  });
  assert.equal(info.transitions.length, 1);
  assert.equal(info.transitions[0].kind, 'reveal');
  assert.equal(info.transitions[0].result.text, 'New update');
});

test('startActivity requires a unique destination heading, with no guessing from class names', () => {
  const input = {
    'res/layout/help.xml': '<TextView android:id="@+id/title" android:text="Documentation"/>',
    'Main.kt': `Button(onClick = { startActivity(Intent(this, HelpActivity::class.java)) }) {
      Text("Help")
    }`,
  };
  assert.equal(parse(input).transitions.length, 0);
  const info = parse({ ...input, 'HelpActivity.kt': 'setContentView(R.layout.help)' });
  assert.equal(info.transitions.length, 1);
  assert.equal(info.transitions[0].kind, 'navigate');
  assert.equal(info.transitions[0].result.text, 'Documentation');
});

test('comments, logging, dynamic values and preview/test sources never supply demo copy', () => {
  const info = parse({
    'res/values/strings.xml':
      '<resources><string name="format">Hello %1$s</string><string name="unreferenced">unused</string></resources>',
    'res/layout/topic.xml': `<!-- <Button android:text="Wrong"/> -->
      <TextView tools:text="Preview" android:text="@{view.name}" />`,
    'Page.kt': `// Text("Wrong")
      /* nested /* Text("Wrong") */ Text("Wrong") */
      Log.i("Trace", "Wrong")
      Text("Hello, $name")
      Text("Hi " + name)
      Text(stringResource(R.string.format, value))
      Text("Password")
      Text("Shown")`,
    'src/androidTest/java/Probe.kt': 'Text("Private test data")',
    'PrototypeTest.java': 'title.setText("Wrong");',
  });
  assert.deepEqual(
    info.elements.map((e) => [e.text, e.line]),
    [['Shown', 8]],
  );
  assert.deepEqual(info.transitions, []);
});

test('a visibility assertion links an XML row to a localized string only with a production handler', () => {
  const testName = 'app/src/androidTestLocal/java/DisplayEspressoTest.kt';
  const handler = 'app/src/main/java/Display.kt';
  const translations = 'app/src/variant/res/values-fr/strings.xml';
  const input = {
    'app/src/main/res/layout/options.xml': `<FrameLayout>
        <LinearLayout android:id="@+id/row_fr" android:clickable="true">
          <TextView android:id="@+id/caption" android:text="@string/french"/>
        </LinearLayout>
      </FrameLayout>`,
    'app/src/main/res/values/strings.xml':
      '<resources><string name="french">Français</string><string name="hello">Hi</string></resources>',
    [translations]: '<resources><string name="hello">Bonjour</string></resources>',
    [handler]: `fun setup(){
        setContentView(R.layout.options)
        entries = listOf(Row(Locale.FR, findViewById(R.id.row_fr), findViewById(R.id.caption)))
        entries.forEach { entry ->
          entry.view.setOnClickListener { applyLocale(entry.locale) }
        }
      }
      private fun applyLocale(locale: Locale){
        if (changed(locale)) {
          Router.openDashboard(this)
        }
      }`,
    [testName]: `@Test fun launch(){
        Text("fixture data")
        onView(withId(R.id.row_fr)).perform(scrollTo(), click())
        verifyWelcome()
      }
      private fun verifyWelcome() {
        onView(withText("Bonjour")).check(matches(isDisplayed()))
      }`,
  };
  const info = parse(input);
  assert.equal(info.transitions.length, 1);
  const [{ action, via, result, assertion }] = info.transitions;
  assert.equal(action.id, 'row_fr');
  assert.equal(action.text, 'Français');
  assert.equal(result.text, 'Bonjour');
  assert.deepEqual(result.resource, { file: translations, line: 1 });
  assert.deepEqual(via, { file: handler, line: 10 });
  assert.deepEqual(assertion, { file: testName, line: 7 });
  assert.deepEqual(
    info.elements.map((e) => e.text),
    ['Français', 'Bonjour'],
  );
  for (const changes of [
    { [translations]: '' },
    { [handler]: '' },
    { [testName]: input[testName].replace('Bonjour', 'fixture data') },
    { [testName]: input[testName].replace('isDisplayed()', 'not(isDisplayed())') },
    { [testName]: input[testName].replace('click()', 'scrollTo()') },
    { [testName]: input[testName].replace('R.id.row_fr', 'R.id.row_other') },
  ])
    assert.deepEqual(parse({ ...input, ...changes }).transitions, []);
});

test('a discrete SeekBar requires a matching count and a real label, retaining the XML visibility guard', () => {
  const input = {
    'res/layout/preferences.xml': '<include layout="@layout/scale"/>',
    'res/layout/scale.xml': `<FrameLayout android:id="@+id/panel" android:visibility="gone">
      <TextView android:text="Density"/>
      <SeekBar android:id="@+id/slider" android:contentDescription="Density" android:max="1"/>
      <TextView android:id="@+id/comfortable" android:text="Comfortable"/>
      <TextView android:id="@+id/compact" android:text="Compact"/>
   </FrameLayout>`,
    'Preferences.kt': `setContentView(R.layout.preferences)
    val slider = findViewById(R.id.slider)
    val labels = listOf(R.id.comfortable, R.id.compact).map { findViewById(it) }
    slider.setOnSeekBarChangeListener(object: SeekBar.OnSeekBarChangeListener {
      override fun onProgressChanged(bar:SeekBar, position:Int, fromUser:Boolean) {
        if(fromUser) selectDensity(position)
      }
    })
    ViewCompat.setStateDescription(slider,labels[position].text)`,
  };
  const info = parse(input);
  assert.deepEqual(
    info.transitions.map((t) => t.result.text),
    ['Comfortable', 'Compact'],
  );
  assert.equal(info.transitions[0].action.condition, 'panel');
  assert.equal(info.transitions[0].action.text, 'Density');
  assert.equal(info.transitions[0].kind, 'select');
  assert.equal(
    parse({ ...input, 'res/layout/scale.xml': input['res/layout/scale.xml'].replace('max="1"', 'max="3"') })
      .transitions.length,
    0,
  );
});

test('radio defaults belong to the immediate XML row and group only', () => {
  const info = parse({
    'res/layout/picker.xml': `<LinearLayout>
    <LinearLayout android:id="@+id/row_a">
      <LinearLayout android:id="@+id/one" android:clickable="true">
        <TextView android:text="Shore"/>
        <ImageView android:src="@drawable/ic_radio_selected"/>
      </LinearLayout>
      <LinearLayout android:id="@+id/two" android:clickable="true">
        <TextView android:text="Park"/>
        <ImageView android:src="@drawable/ic_radio_unselected"/>
      </LinearLayout>
    </LinearLayout>
    <LinearLayout android:id="@+id/row_b">
       <LinearLayout android:id="@+id/three" android:clickable="true">
         <TextView android:text="Always"/>
       </LinearLayout>
    </LinearLayout>
 </LinearLayout>`,
  });
  assert.deepEqual(
    info.elements.filter((e) => e.text).map((e) => [e.container, e.group, e.selected]),
    [
      ['one', 'row_a', true],
      ['two', 'row_a', false],
      ['three', 'row_b', undefined],
    ],
  );
});

test('different dialogs on one source line and a toast stay tied to their own listeners', () => {
  const info = parse({
    'Alert.java': `void prepare(){
   Button a = new Button(this); a.setText("Edit");
   Button b = new Button(this); b.setText("View");
   a.setOnClickListener(v -> new AlertDialog.Builder(this).setTitle("Edit entry").show()); b.setOnClickListener(v -> new AlertDialog.Builder(this).setTitle("Entry details").show());
   Button c = new Button(this); c.setText("Undo");
   c.setOnClickListener(v -> Toast.makeText(this, "Reverted", Toast.LENGTH_SHORT).show());
 }`,
  });
  assert.deepEqual(
    info.transitions.map((t) => [t.kind, t.action.text, t.result.text]),
    [
      ['modal', 'Edit', 'Edit entry'],
      ['modal', 'View', 'Entry details'],
      ['reveal', 'Undo', 'Reverted'],
    ],
  );
});

test('Compose scopes isolate same-named state and follow explicit routes', () => {
  const info = parse({
    'Nav.kt': `@Composable fun Editor() {
    var ready by remember { mutableStateOf(false) }
    Row(modifier = Modifier.clickable { ready = true }) { Text("Start") }
    AnimatedVisibility(visible = ready) { Text("Editing") }
 }
 @Composable fun Other() {
    if (ready) Text("Not in this scope")
 }
 @Composable fun Nav() {
   NavHost(nav, "start") {
     composable("start") {
       Button(onClick = { nav.navigate("details") }) { Text("Details") }
     }
     composable("details") { Text("Item overview", fontSize = 24.sp) }
   }
 }`,
  });
  assert.deepEqual(
    info.transitions.map((t) => [t.kind, t.action.text, t.result.text]),
    [
      ['reveal', 'Start', 'Editing'],
      ['navigate', 'Details', 'Item overview'],
    ],
  );
});

test('ambiguous aliases, circular resources, unrelated layouts and unshown feedback are rejected', () => {
  const input = {
    'app/src/main/res/values/strings.xml': '<resources><string name="loop">@string/loop</string></resources>',
    'a/src/main/res/values/strings.xml': '<resources><string name="missing">Alpha</string></resources>',
    'b/src/main/res/values/strings.xml': '<resources><string name="missing">Beta</string></resources>',
    'app/src/main/res/layout/hidden.xml': '<Button android:id="@+id/open" android:text="Open"/>',
    'app/src/main/res/layout/page.xml':
      '<TextView android:text="@string/loop"/><TextView android:text="@string/missing"/>',
    'app/src/main/Page.kt': `setContentView(R.layout.page)
     binding.open.setOnClickListener { Toast.makeText(this, "Done", Toast.LENGTH_SHORT).show() }
     Button(onClick = { Toast.makeText(ctx, "Stored", Toast.LENGTH_SHORT) }) { Text("Preview") }`,
  };
  const info = parse(input);
  assert.deepEqual(
    info.elements.map((e) => e.text),
    ['Open', 'Preview'],
  );
  assert.deepEqual(info.transitions, []);
});

test('initial boolean state selects the visible button label, preserving scope and ignoring previews', () => {
  const info = parse({
    'Volume.kt': `@Composable fun Player() {
    var muted by remember { mutableStateOf(true) }
    Button(onClick = { muted = !muted }) { Text(if (muted) "Unmute" else "Mute") }
  }
  @Preview(showBackground = true) @Composable fun PreviewControls() {
    Button(onClick = { muted = false }) { Text("Test data") }
  }`,
  });
  assert.deepEqual(
    info.elements.map((e) => e.text),
    ['Mute', 'Unmute'],
  );
  assert.deepEqual(
    info.transitions.map((t) => [t.action.text, t.before?.text, t.result.text]),
    [['Unmute', 'Unmute', 'Mute']],
  );
});

test('XML onClick resolves a matching Java method, skipping controls from unrelated screens', () => {
  const info = parse({
    'res/layout/card.xml': '<Button android:onClick="expand" android:text="Details"/>',
    'res/layout/wrong.xml': '<Button android:onClick="expand" android:text="Unrelated"/>',
    'Card.java': `void create(){ setContentView(R.layout.card); }
   public void expand(View view){
      status.setText("Details expanded");
   }`,
  });
  assert.deepEqual(
    info.transitions.map((t) => [t.action.text, t.result.text]),
    [['Details', 'Details expanded']],
  );
});

test('line references preserve attribute and nested label changes in multiline diffs', () => {
  const { elements } = extractAndroid([
    {
      file: 'res/layout/entry.xml',
      text: `<Button
      android:id="@+id/primary"
      android:text="@string/hint"/>`,
      added: [3],
    },
    {
      file: 'res/values/strings.xml',
      text: `<resources>
     <string name="hint">
       Add a destination
     </string>
   </resources>`,
      added: [3],
    },
    {
      file: 'Trip.kt',
      text: `Button(onClick = { next() }) {
     Text("Next stop")
   }`,
      added: [2],
    },
  ]);
  assert.equal(elements[0].line, 3);
  assert.equal(elements[0].resource?.line, 3);
  assert.equal(elements[1].line, 2);
});
