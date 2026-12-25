import SwiftUI

@main
struct Lumo: App {
    var body: some Scene {
        WindowGroup { Inbox().preferredColorScheme(.light) }
    }
}

struct Inbox: View {
    @State private var filtered = false
    private let ink = Color(red: 0.09, green: 0.12, blue: 0.18)
    private let accent = Color(red: 0.33, green: 0.27, blue: 0.9)
    private let notes: [(String, String, String, Bool)] = [
        ("sun.max.fill", "Morning digest", "Your weekly roundup is ready.", true),
        ("folder.fill", "Studio", "Three files added to the project.", false),
        ("paperplane.fill", "Travel desk", "Your city guide just arrived.", true),
        ("leaf.fill", "The garden", "A quiet afternoon walk.", false),
        ("camera.fill", "Photo club", "The new collection is here.", true)
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Label("Lumo", systemImage: "circle.hexagongrid.fill")
                .font(.title3.bold()).foregroundStyle(accent)
            HStack {
                Text(verbatim: "Inbox").font(.largeTitle.bold())
                Spacer()
                Button("Filter") {
                    withAnimation(.easeInOut(duration: 0.36)) { filtered.toggle() }
                }
                .accessibilityIdentifier("filter")
                .font(.headline).buttonStyle(.borderedProminent).buttonBorderShape(.capsule)
                .foregroundStyle(.white).tint(filtered ? ink : accent)
            }
            if filtered {
                Text("Unread only")
                    .accessibilityIdentifier("unread-result")
                    .font(.subheadline.bold()).foregroundStyle(accent)
            }
            ForEach(notes.indices, id: \.self) { index in
                let note = notes[index]
                if !filtered || note.3 {
                    HStack(spacing: 14) {
                        Image(systemName: note.0)
                            .foregroundStyle(note.3 ? accent : .secondary)
                            .frame(width: 44, height: 44).background(accent.opacity(0.07), in: Circle())
                        VStack(alignment: .leading, spacing: 5) {
                            Text(note.1).font(.headline)
                            Text(note.2).foregroundStyle(.secondary).font(.subheadline)
                        }
                        Spacer()
                        if note.3 { Circle().fill(accent).frame(width: 8, height: 8) }
                    }
                    .padding(.vertical, 9).transition(.opacity)
                }
            }
            Spacer()
        }
        .padding(.horizontal, 24).padding(.top, 22).foregroundStyle(ink)
        .background(Color.white)
    }
}
