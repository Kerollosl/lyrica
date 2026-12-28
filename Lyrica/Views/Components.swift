import SwiftUI
import LyricaCore

/// Shared semantic surfaces keep the reader and library consistent in both appearances.
enum LyricaStyle {
    static let accent = Color("AccentColor")
    static let paper = Color(uiColor: .systemBackground)
    static let field = Color(uiColor: .secondarySystemBackground)
    static let ink = Color.primary
    /// The asset keeps secondary text at 5.9:1 (light) and 9:1 (dark); the system secondary label is dimmer.
    static let secondary = Color("SecondaryInk")
    static let accentInk = Color("AccentInk")

    /// Shared motion. A little bounce reads as physical without delaying reading.
    /// Callers pass Reduce Motion through `motion` so springs become instant changes.
    static let spring = Animation.spring(duration: 0.42, bounce: 0.3)
    static let snappy = Animation.spring(duration: 0.3, bounce: 0.18)
    static func motion(_ animation: Animation, reduce: Bool) -> Animation? { reduce ? nil : animation }

    /// Soft, continuous corners scale with the thing they round.
    static func radius(for size: CGFloat) -> CGFloat { min(max(size * 0.2, 10), 22) }
    static let rowRadius: CGFloat = 14
}

/// Filled primary action. The label uses the AccentInk asset (white on the light blue fill, black on the lighter dark-mode
/// blue) so contrast holds in both appearances; the system's prominent style would put white on the light dark-mode blue.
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

struct ArtworkView: View {
    let url: URL?
    var size: CGFloat = 60
    var demo = false

    init(url: URL?, size: CGFloat = 60, demo: Bool = false) {
        self.url = url
        self.size = size
        self.demo = demo
    }

    init(song: Song, size: CGFloat = 60) {
        self.init(url: song.artworkURL, size: size, demo: DemoContent.isDemo(song))
    }

    var body: some View {
        Group {
            if demo {
                DemoArtwork()
            } else {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        ZStack {
                            Color(uiColor: .secondarySystemFill)
                            Image(systemName: "music.note")
                                .font(.system(size: size * 0.28))
                                .foregroundStyle(LyricaStyle.secondary)
                        }
                    }
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: LyricaStyle.radius(for: size), style: .continuous))
        .accessibilityHidden(true)
    }
}

/// The example's original artwork: a sun over a hill, matching the web companion.
private struct DemoArtwork: View {
    var body: some View {
        GeometryReader { geometry in
            let side = geometry.size.width
            ZStack {
                Color(red: 0.612, green: 0.667, blue: 0.549)
                Circle()
                    .fill(Color(red: 0.957, green: 0.843, blue: 0.643))
                    .frame(width: side * 0.4, height: side * 0.4)
                    .position(x: side * 0.66, y: side * 0.33)
                HillShape()
                    .fill(Color(red: 0.239, green: 0.353, blue: 0.282))
                    .frame(width: side * 1.4, height: side * 0.65)
                    .rotationEffect(.degrees(-18))
                    .position(x: side * 0.58, y: side * 0.815)
            }
            .frame(width: side, height: side)
            .clipped()
        }
    }
}

/// A dome: an elliptical top over a flat base.
private struct HillShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.addEllipse(in: rect)
        path.addRect(CGRect(x: rect.minX, y: rect.midY, width: rect.width, height: rect.height / 2))
        return path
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
