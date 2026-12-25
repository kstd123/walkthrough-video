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
