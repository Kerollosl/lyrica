import SwiftUI
import UIKit
import LyricaCore

extension SongColor {
    /// The top of a song's page: light enough for black text, dark enough for white in dark mode.
    var band: Color { page(light: 0.76, dark: 0.24) }
    /// Drawn covers and record labels.
    var sleeve: Color { page(light: 0.6, dark: 0.55) }

    private func page(light: Double, dark: Double) -> Color {
        Color(uiColor: UIColor { traits in
            let color = rgb(lightness: traits.userInterfaceStyle == .dark ? dark : light)
            return UIColor(red: color.red, green: color.green, blue: color.blue, alpha: 1)
        })
    }

    /// The strongest colour in a cover, or nil when it can't be loaded.
    static func artwork(at url: URL) async -> SongColor? {
        guard let (data, _) = try? await URLSession.shared.data(from: url),
              let image = UIImage(data: data)?.cgImage else { return nil }
        let side = 24
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        let isDrawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(
                data: buffer.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            return true
        }
        return isDrawn ? SongColor(pixels: pixels) : nil
    }
}
