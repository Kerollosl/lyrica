import SwiftUI
import LyricaCore

/// The record on the home screen. Its label carries the language songs are read in, and changing the language
/// turns it over to its other side. A tap spins it and shakes a few notes loose. It is decoration, so
/// VoiceOver skips it.
struct RecordView: View {
    let name: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown: String
    @State private var side = 0
    @State private var flip = 0.0
    @State private var spin = 0.0
    @State private var taps = 0
    @State private var hasArrived = false

    private static let labels = [Color(red: 1, green: 0.31, blue: 0.482), Color(red: 0.208, green: 0.761, blue: 1)]

    init(name: String) {
        self.name = name
        _shown = State(initialValue: name)
    }

    var body: some View {
        GeometryReader { geometry in
            let size = min(geometry.size.width, geometry.size.height)
            ZStack {
                VinylDisc()
                RecordLabel(name: shown, color: Self.labels[side], size: size * 0.37)
                    .rotationEffect(.degrees(spin))
            }
            .frame(width: size, height: size)
            .rotation3DEffect(.degrees(flip), axis: (x: 0, y: 1, z: 0), perspective: 0.4)
            .overlay { LooseNotes(trigger: taps, size: size) }
            .contentShape(Circle())
            .onTapGesture {
                guard !reduceMotion else { return }
                taps += 1
                turn(3)
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .sensoryFeedback(.impact(weight: .light), trigger: taps)
        .accessibilityHidden(true)
        .onAppear {
            // It arrives spinning, like a record just put on.
            guard !hasArrived else { return }
            hasArrived = true
            if !reduceMotion { turn(1) }
        }
        .onChange(of: name) { _, new in turnOver(to: new) }
    }

    /// Whole turns only, so the label always comes to rest upright.
    private func turn(_ turns: Double) {
        withAnimation(.timingCurve(0.12, 0.7, 0.2, 1, duration: 1.2 + turns * 0.5)) { spin += turns * 360 }
    }

    /// The label changes while the record is edge-on.
    private func turnOver(to new: String) {
        guard !reduceMotion else {
            shown = new
            side = 1 - side
            return
        }
        withAnimation(.easeIn(duration: 0.2)) {
            flip = 90
        } completion: {
            shown = new
            side = 1 - side
            flip = -90
            withAnimation(.spring(duration: 0.55, bounce: 0.3)) { flip = 0 }
        }
    }
}

/// Black vinyl: grooves, the wider gaps between songs, and light caught in two opposite fans.
struct VinylDisc: View {
    static let vinyl = Color(red: 0.09, green: 0.067, blue: 0.059)

    var body: some View {
        Circle()
            .fill(Self.vinyl)
            .overlay {
                Canvas { context, size in
                    let radius = min(size.width, size.height) / 2
                    let center = CGPoint(x: size.width / 2, y: size.height / 2)
                    let step = max(2, radius / 55)
                    for r in stride(from: radius * 0.4, to: radius * 0.98, by: step) {
                        let ring = Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2))
                        context.stroke(ring, with: .color(.white.opacity(0.08)), lineWidth: 0.7)
                    }
                    for gap in [0.53, 0.69, 0.84] {
                        let r = radius * gap
                        let ring = Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2))
                        context.stroke(ring, with: .color(.black.opacity(0.8)), lineWidth: max(1, radius / 80))
                    }
                }
            }
            .overlay {
                Circle().fill(AngularGradient(stops: Self.sheen, center: .center, angle: .degrees(20)))
            }
    }

    private static let sheen: [Gradient.Stop] = [
        .init(color: .white.opacity(0), location: 0),
        .init(color: .white.opacity(0.28), location: 0.07),
        .init(color: .white.opacity(0), location: 0.14),
        .init(color: .white.opacity(0), location: 0.5),
        .init(color: .white.opacity(0.22), location: 0.57),
        .init(color: .white.opacity(0), location: 0.64),
        .init(color: .white.opacity(0), location: 1),
    ]
}

private struct RecordLabel: View {
    let name: String
    let color: Color
    let size: CGFloat

    var body: some View {
        ZStack {
            Circle().fill(color)
            Circle().strokeBorder(VinylDisc.vinyl, lineWidth: max(1, size * 0.01)).padding(size * 0.05)
            Text(name)
                .font(.system(size: size * 0.2, weight: .heavy, design: .rounded))
                .minimumScaleFactor(0.3)
                .lineLimit(1)
                .frame(width: size * 0.74)
                .offset(y: -size * 0.19)
            Text("Lyrica")
                .font(.system(size: size * 0.08, weight: .semibold, design: .rounded))
                .offset(y: size * 0.2)
            Circle().fill(VinylDisc.vinyl).frame(width: size * 0.07, height: size * 0.07)
        }
        .foregroundStyle(VinylDisc.vinyl)
        .frame(width: size, height: size)
    }
}

/// Notes that float up and fade when the record is spun.
private struct LooseNotes: View {
    let trigger: Int
    let size: CGFloat

    private struct Flight {
        var travel = 0.0
        var opacity = 0.0
    }

    var body: some View {
        ZStack {
            ForEach(0..<6, id: \.self) { index in
                let lane = Double(index) - 2.5
                Image(systemName: index.isMultiple(of: 2) ? "music.note" : "music.quarternote.3")
                    .font(.system(size: size * 0.09, weight: .bold))
                    .foregroundStyle(index.isMultiple(of: 3) ? Color.white : LyricaStyle.accent)
                    .keyframeAnimator(initialValue: Flight(), trigger: trigger) { note, flight in
                        note
                            .rotationEffect(.degrees(lane * 14 * flight.travel))
                            .offset(x: size * lane * (0.09 + 0.06 * flight.travel), y: -size * (0.1 + 0.42 * flight.travel))
                            .opacity(flight.opacity)
                    } keyframes: { _ in
                        KeyframeTrack(\.travel) {
                            CubicKeyframe(1, duration: 1.3 + Double(index % 3) * 0.2)
                        }
                        KeyframeTrack(\.opacity) {
                            LinearKeyframe(1, duration: 0.12)
                            LinearKeyframe(1, duration: 0.6)
                            LinearKeyframe(0, duration: 0.55)
                        }
                    }
            }
        }
        .allowsHitTesting(false)
    }
}

/// A song's cover as a sleeve with its record part-way out. The record turns while the page is working.
struct SleeveView: View {
    let song: Song
    let color: SongColor
    var isTurning = false
    var size: CGFloat = 88
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ArtworkView(song: song, size: size)
            .background(alignment: .trailing) {
                TimelineView(.animation(paused: !isTurning || reduceMotion)) { timeline in
                    let seconds = timeline.date.timeIntervalSinceReferenceDate
                    ZStack {
                        VinylDisc()
                        Circle().fill(color.sleeve).frame(width: size * 0.3, height: size * 0.3)
                        Circle().fill(VinylDisc.vinyl).frame(width: size * 0.06, height: size * 0.06)
                    }
                    .rotationEffect(.degrees(seconds.truncatingRemainder(dividingBy: 1.8) * 200))
                }
                .frame(width: size * 0.92, height: size * 0.92)
                .offset(x: size * 0.36)
            }
            .padding(.trailing, size * 0.36)
            .accessibilityHidden(true)
    }
}
