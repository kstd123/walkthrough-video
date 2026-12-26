// Synthetic sources shared by the offline CLI and browser tests. Neither
// needs an example bundled into the distributed engine.
export const swift = [
  'import SwiftUI',
  'struct Venue: View {',
  ' @State private var active = false',
  ' let tint = Color(red: 0.1, green: 0.2, blue: 0.7)',
  ' var body: some View {',
  ' Text("Venue").font(.largeTitle)',
  ' Button("Reserve") { withAnimation(.easeInOut(duration: 0.36)) { active.toggle() } }.tint(tint)',
  ' Text(active ? "Seat reserved" : "No reservation")',
  ' }',
  '}',
].join('\n');
export const kotlin = [
  '@Composable fun Venue() {',
  ' var active by remember { mutableStateOf(false) }',
  ' Text("Venue", fontSize = 26.sp, color = Color(0xFF123ABC))',
  ' Button(onClick = { active = !active }) { Text("Reserve") }',
  ' Text(text = if (active) "Seat reserved" else "No reservation")',
  '}',
].join('\n');

// Only test data. Independent of any bundled examples or installed mobile SDK.
export function fixtureGraph(digest: string, platform: 'ios' | 'android') {
  const ios = platform === 'ios';
  const page = (on: boolean) => [
    { src: 'title', text: 'Venue', box: [24, 76, 334, 60], size: 30 },
    { src: 'label', id: 'reserve', box: [24, 604, 342, 62], fill: '#3155bf',
      radius: 17, text: 'Reserve', ink: '#ffffff', size: 19, center: true },
    { src: 'status', id: 'seat', box: [24, 178, 342, 68], text: on ? 'Seat reserved' : 'No reservation',
      fill: on ? '#bcf8cb' : '#edf1f9', size: 20, radius: 14, center: true },
  ];
  return {
    version: 2, digest, platform, brand: 'Venue', accent: '#3155bf', start: 'start',
    files: { view: ios ? 'Venue.swift' : 'Venue.kt' },
    anchors: {
      title: ['view', ios ? 6 : 3, 'Text("Venue"'],
      label: ['view', ios ? 7 : 4, '"Reserve"'],
      handler: ['view', ios ? 7 : 4, ios ? 'active.toggle()' : 'active = !active'],
      status: ['view', ios ? 8 : 5, '"Seat reserved"'],
    },
    parts: {}, pages: { start: page(false), booked: page(true) },
    steps: [{
      to: 'booked', action: 'reserve', feedback: 'seat', via: ['handler'],
      title: ios ? '座席を予約' : 'Platz reservieren',
      result: ios ? '予約済み' : 'Platz reserviert',
      guide: {
        motion: 'crossfade', hint: ios ? '「Reserve」をタップ' : 'Auf „Reserve“ tippen',
        ending: ios ? '予約済み' : 'Platz reserviert',
      },
    }],
  };
}
