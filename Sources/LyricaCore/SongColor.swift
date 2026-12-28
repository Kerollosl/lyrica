import Foundation

/// The colour a song's page is painted in. Only the hue and saturation come from the song; the page picks
/// the lightness, so text on it stays readable whatever the cover looks like.
public struct SongColor: Hashable, Sendable {
    /// Degrees around the colour wheel, 0..<360.
    public let hue: Double
    /// 0...1.
    public let saturation: Double

    public init(hue: Double, saturation: Double) {
        self.hue = hue
        self.saturation = saturation
    }

    static let hues: [Double] = [345, 22, 45, 152, 198, 226, 268, 8]

    /// A steady colour from the song's name, for songs without artwork and until artwork loads.
    public init(song: Song) {
        var sum: UInt32 = 7
        for character in (song.artist + song.title).unicodeScalars { sum = sum &* 31 &+ character.value }
        self.init(hue: Self.hues[Int(sum % UInt32(Self.hues.count))], saturation: 0.88)
    }

    /// The strongest colour in RGBA pixels. Grey artwork gives a warm grey.
    public init?(pixels: [UInt8]) {
        struct Bin { var weight = 0.0, x = 0.0, y = 0.0, chroma = 0.0 }
        var bins = [Bin](repeating: Bin(), count: 24)
        let count = pixels.count / 4
        guard count > 0 else { return nil }
        for index in 0..<count {
            let red = Double(pixels[index * 4]) / 255
            let green = Double(pixels[index * 4 + 1]) / 255
            let blue = Double(pixels[index * 4 + 2]) / 255
            let high = max(red, green, blue)
            let chroma = high - min(red, green, blue)
            guard chroma >= 0.12 else { continue }
            var sector: Double
            if high == red {
                sector = (green - blue) / chroma
                if sector < 0 { sector += 6 }
            } else if high == green {
                sector = (blue - red) / chroma + 2
            } else {
                sector = (red - green) / chroma + 4
            }
            let angle = sector * Double.pi / 3
            let bin = Int(sector * 4) % 24
            bins[bin].weight += chroma * chroma
            bins[bin].x += cos(angle) * chroma
            bins[bin].y += sin(angle) * chroma
            bins[bin].chroma += chroma
        }
        var best = bins[0]
        for bin in bins where bin.weight > best.weight { best = bin }
        guard best.chroma / Double(count) >= 0.015 else {
            self.init(hue: 30, saturation: 0.14)
            return
        }
        var degrees = (atan2(best.y, best.x) * 180 / Double.pi).rounded()
        if degrees < 0 { degrees += 360 }
        self.init(hue: degrees, saturation: 0.86)
    }

    /// Red, green and blue, 0...1, at a lightness of 0...1.
    public func rgb(lightness: Double) -> (red: Double, green: Double, blue: Double) {
        let reach = saturation * min(lightness, 1 - lightness)
        func channel(_ offset: Double) -> Double {
            let k = (offset + hue / 30).truncatingRemainder(dividingBy: 12)
            let slope = max(-1, min(k - 3, 9 - k, 1))
            return lightness - reach * slope
        }
        return (channel(0), channel(8), channel(4))
    }
}
