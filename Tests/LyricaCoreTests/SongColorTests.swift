import XCTest
@testable import LyricaCore

final class SongColorTests: XCTestCase {
    private func pixels(_ colors: [(UInt8, UInt8, UInt8)]) -> [UInt8] {
        colors.flatMap { [$0.0, $0.1, $0.2, 255] }
    }

    func testStrongestColorWinsOverGreyAndPaleColors() throws {
        let grey = [(UInt8, UInt8, UInt8)](repeating: (120, 120, 120), count: 60)
        let blue = [(UInt8, UInt8, UInt8)](repeating: (20, 40, 220), count: 30)
        let pale = [(UInt8, UInt8, UInt8)](repeating: (230, 190, 190), count: 40)
        let color = try XCTUnwrap(SongColor(pixels: pixels(grey + blue + pale)))
        XCTAssertEqual(color.hue, 234, accuracy: 1)
        XCTAssertGreaterThan(color.saturation, 0.5)
    }

    func testGreyArtworkStaysQuietAndNoPixelsGiveNothing() throws {
        let color = try XCTUnwrap(SongColor(pixels: pixels([(10, 10, 10), (200, 200, 200)])))
        XCTAssertLessThan(color.saturation, 0.2)
        XCTAssertNil(SongColor(pixels: []))
    }

    func testSongKeepsItsColor() {
        let song = Song(id: 1, title: "Vega", artist: "Alma", album: "", duration: 0)
        let again = Song(id: 2, title: "Vega", artist: "Alma", album: "Other", duration: 9)
        XCTAssertEqual(SongColor(song: song), SongColor(song: again))
    }

    func testPageColorsKeepBlackAndWhiteTextReadable() {
        func luminance(_ color: (red: Double, green: Double, blue: Double)) -> Double {
            func linear(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
            return 0.2126 * linear(color.red) + 0.7152 * linear(color.green) + 0.0722 * linear(color.blue)
        }
        for hue in stride(from: 0.0, to: 360, by: 5) {
            let color = SongColor(hue: hue, saturation: 0.88)
            let onLight = (luminance(color.rgb(lightness: 0.76)) + 0.05) / 0.05
            let onDark = 1.05 / (luminance(color.rgb(lightness: 0.24)) + 0.05)
            XCTAssertGreaterThan(onLight, 4.5, "black text at hue \(hue)")
            XCTAssertGreaterThan(onDark, 4.5, "white text at hue \(hue)")
        }
    }

    func testRGBMatchesKnownColors() {
        let red = SongColor(hue: 0, saturation: 1).rgb(lightness: 0.5)
        XCTAssertEqual(red.red, 1, accuracy: 0.001)
        XCTAssertEqual(red.green, 0, accuracy: 0.001)
        let blue = SongColor(hue: 240, saturation: 1).rgb(lightness: 0.5)
        XCTAssertEqual(blue.blue, 1, accuracy: 0.001)
        XCTAssertEqual(blue.red, 0, accuracy: 0.001)
    }
}
