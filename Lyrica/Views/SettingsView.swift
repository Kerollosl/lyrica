import SwiftUI
import SwiftData

struct SettingsView: View {
    @Environment(AppSettings.self) private var settings
    @Environment(\.modelContext) private var context
    @Query private var songs: [StoredSong]
    @State private var confirmation: StorageAction?
    @State private var error: String?
    @ScaledMetric(relativeTo: .body) private var scaledTextSize: CGFloat = 18

    private var store: LibraryStore { LibraryStore(context: context) }

    var body: some View {
        @Bindable var settings = settings
        Form {
            Section {
                Picker("Appearance", selection: $settings.appearance) {
                    ForEach(AppSettings.Appearance.allCases) { Text($0.title).tag($0) }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Slider(value: $settings.fontSize, in: 14...30, step: 1) {
                        Text("Text size")
                    } minimumValueLabel: {
                        Image(systemName: "textformat.size.smaller").accessibilityHidden(true)
                    } maximumValueLabel: {
                        Image(systemName: "textformat.size.larger").accessibilityHidden(true)
                    }
                    .accessibilityValue("\(Int(settings.fontSize)) points")
                    Text("Abro la ventana al día")
                        .font(.system(size: scaledTextSize * settings.fontSize / 18, weight: .semibold))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityHidden(true)
                }
                .padding(.vertical, 6)
            }

            Section {
                Toggle("Read offline", isOn: Binding(get: { settings.cacheLyrics }, set: setOfflineCaching))
                Toggle("Remember songs I open", isOn: $settings.keepHistory)
            } footer: {
                Text("Read offline keeps the lyrics and translations of songs you open on this iPhone. Only keep lyrics you’re allowed to.")
            }

            Section {
                Button("Delete all songs", role: .destructive) { confirmation = .all }
                    .disabled(songs.isEmpty)
            } footer: {
                Text("\(songs.count) \(songs.count == 1 ? "song" : "songs"), kept only on this iPhone.")
            }

            Section {
                NavigationLink("About & privacy") { AboutView() }
            }
        }
        .tint(LyricaStyle.accent)
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.large)
        .confirmationDialog(confirmation?.title ?? "Your songs", isPresented: Binding(get: { confirmation != nil }, set: { if !$0 { confirmation = nil } }), titleVisibility: .visible) {
            Button(confirmation?.button ?? "Remove", role: .destructive) { performAction() }
        } message: {
            Text(confirmation?.message ?? "")
        }
        .storageAlert($error)
    }

    private func setOfflineCaching(_ enabled: Bool) {
        // Turning storage off deletes saved lyrics, so it asks first. Until confirmed, the toggle stays on.
        if enabled { settings.cacheLyrics = true } else { confirmation = .disableOffline }
    }

    private func performAction() {
        do {
            switch confirmation {
            case .all: try store.deleteAll()
            case .disableOffline: try store.clearCachedContent(); settings.cacheLyrics = false
            case nil: break
            }
        } catch { self.error = error.localizedDescription }
        confirmation = nil
    }
}

/// Where songs and lyrics come from, and what leaves the phone.
struct AboutView: View {
    var body: some View {
        Form {
            Section {
                Text("What you search for goes to Apple and to LRCLIB, which supplies the lyrics. Translation happens on this iPhone with Apple’s framework; downloading a language needs a connection. Lyrica has no accounts, analytics, or server.")
                Text("Lyrics belong to their rights holders. Finding them here doesn’t grant permission to store or share them. Translations can be imperfect.")
            }
            Section {
                Link(destination: URL(string: "https://www.apple.com/itunes/")!) { externalLinkLabel("Song details from Apple iTunes") }
                Link(destination: URL(string: "https://lrclib.net")!) { externalLinkLabel("Lyrics from LRCLIB") }
                Link(destination: AppLinks.privacyPolicy) { externalLinkLabel("Privacy Policy") }
                Link(destination: AppLinks.support) { externalLinkLabel("Support") }
            }
            Section {
                LabeledContent("Version") { Text(Self.versionText).monospacedDigit() }
            }
        }
        .tint(LyricaStyle.accent)
        .navigationTitle("About & privacy")
        .navigationBarTitleDisplayMode(.inline)
    }

    private static var versionText: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "1.0"
        let build = info?["CFBundleVersion"] as? String ?? "1"
        return "\(version) (\(build))"
    }

    private func externalLinkLabel(_ title: String) -> some View {
        HStack {
            Text(title)
            Spacer()
            Image(systemName: "arrow.up.right").font(.caption.weight(.semibold))
        }
        .frame(minHeight: 44)
    }
}

private enum StorageAction {
    case all, disableOffline

    var title: String {
        switch self {
        case .all: "Delete all songs?"
        case .disableOffline: "Turn off offline reading?"
        }
    }
    var button: String {
        switch self {
        case .all: "Delete all songs"
        case .disableOffline: "Turn off and remove lyrics"
        }
    }
    var message: String {
        switch self {
        case .all: "Removes every song, favorite, and saved lyric from this iPhone. This can’t be undone."
        case .disableOffline: "Saved lyrics and translations will be removed from this iPhone. Your songs and favorites stay."
        }
    }
}
