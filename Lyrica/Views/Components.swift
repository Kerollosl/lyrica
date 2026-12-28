import SwiftUI
import LyricaCore

/// Shared semantic surfaces keep the reader and library consistent in both appearances.
enum LyricaStyle {
    static let accent = Color("AccentColor")
    static let paper = Color(uiColor: .systemBackground)
    static let field = Color(uiColor: .secondarySystemBackground)
    /// The top of the home screen, and the search field that sits on it.
    static let hero = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.263, green: 0.063, blue: 0.122, alpha: 1)
        : UIColor(red: 1, green: 0.816, blue: 0.18, alpha: 1) })
    static let raised = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 0.149, green: 0.118, blue: 0.129, alpha: 1)
        : .white })
    static let ink = Color.primary
    /// The asset keeps secondary text at 5.9:1 (light) and 9:1 (dark); the system secondary label is dimmer.
    static let secondary = Color("SecondaryInk")
    static let accentInk = Color("AccentInk")

    /// Shared motion. A little bounce reads as physical without delaying reading.
    /// Callers pass Reduce Motion through `motion` so springs become instant changes.
    static let spring = Animation.spring(duration: 0.42, bounce: 0.3)
    static let snappy = Animation.spring(duration: 0.3, bounce: 0.18)
    static func motion(_ animation: Animation, reduce: Bool) -> Animation? { reduce ? nil : animation }

    /// A record sleeve has nearly square corners.
    static func radius(for size: CGFloat) -> CGFloat { min(max(size * 0.09, 6), 14) }
    static let rowRadius: CGFloat = 14
}

/// Filled primary action. The label uses the AccentInk asset (white on the red fill, black on the lighter dark-mode
/// pink) so contrast holds in both appearances; the system's prominent style would put white on the light pink.
struct ProminentActionStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(LyricaStyle.accentInk)
            .padding(.horizontal, 24)
            .frame(minHeight: 52)
            .background(LyricaStyle.accent, in: Capsule())
            .opacity(isEnabled ? 1 : 0.4)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.96 : 1)
            .animation(reduceMotion ? nil : LyricaStyle.snappy, value: configuration.isPressed)
    }
}

/// A song's cover. Without artwork it is a record label in the song's own colour.
struct ArtworkView: View {
    let song: Song
    var size: CGFloat = 60

    var body: some View {
        AsyncImage(url: song.artworkURL) { phase in
            if let image = phase.image {
                image.resizable().scaledToFill()
            } else {
                ZStack {
                    SongColor(song: song).sleeve
                    Circle().strokeBorder(VinylDisc.vinyl, lineWidth: size * 0.02).padding(size * 0.26)
                    Circle().strokeBorder(VinylDisc.vinyl, lineWidth: size * 0.035).padding(size * 0.33)
                    Circle().fill(VinylDisc.vinyl).frame(width: size * 0.08, height: size * 0.08)
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: LyricaStyle.radius(for: size), style: .continuous))
        .accessibilityHidden(true)
    }
}

/// Title and artist, with a third line only when something needs telling apart.
struct SongRow: View {
    let song: Song
    var favorite = false
    var detail: String?
    @Environment(\.dynamicTypeSize) private var dynamicType

    var body: some View {
        HStack(spacing: 14) {
            ArtworkView(song: song, size: 56)
            VStack(alignment: .leading, spacing: 2) {
                Text(song.title).font(.body.weight(.semibold)).foregroundStyle(LyricaStyle.ink)
                Text(song.artist).font(.subheadline).foregroundStyle(LyricaStyle.secondary)
                if let detail { Text(detail).font(.footnote).foregroundStyle(LyricaStyle.secondary) }
            }
            .lineLimit(dynamicType.isAccessibilitySize ? nil : 1)
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if favorite {
                Image(systemName: "heart.fill").font(.footnote).foregroundStyle(LyricaStyle.accent)
                    .accessibilityLabel("Favorite")
            }
        }
        .frame(minHeight: 60)
        .accessibilityElement(children: .combine)
    }
}

extension View {
    /// Saving can fail quietly in the background; this says so once.
    func storageAlert(_ message: Binding<String?>) -> some View {
        alert("Storage issue", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK") { message.wrappedValue = nil }
        } message: { Text(message.wrappedValue ?? "") }
    }
}

struct SongLoadingRows: View {
    var body: some View {
        VStack(spacing: 0) {
            ForEach(0..<5) { index in
                HStack(spacing: 14) {
                    RoundedRectangle(cornerRadius: 11).fill(LyricaStyle.field).frame(width: 56, height: 56)
                    VStack(alignment: .leading, spacing: 9) {
                        RoundedRectangle(cornerRadius: 4).fill(LyricaStyle.field).frame(width: index.isMultiple(of: 2) ? 150 : 120, height: 13)
                        RoundedRectangle(cornerRadius: 4).fill(LyricaStyle.field).frame(width: 95, height: 10)
                    }
                    Spacer()
                }
                .padding(.vertical, 10)
            }
        }
        .accessibilityHidden(true)
    }
}
