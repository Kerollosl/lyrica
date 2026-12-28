import Foundation
import XCTest
@testable import LyricaCore

final class AppleMusicReferenceTests: XCTestCase {
    func testSongInAlbumUsesQueryIDNotAlbumID() throws {
        let reference = try AppleMusicReference(url: URL(string: "https://music.apple.com/es/album/example/123?i=456&l=en")!)
        XCTAssertEqual(reference.id, 456)
        XCTAssertEqual(reference.country, "ES")
    }

    func testStandaloneSongLinks() throws {
        XCTAssertEqual(try AppleMusicReference(url: URL(string: "https://music.apple.com/us/song/example/123")!).id, 123)
        XCTAssertEqual(try AppleMusicReference(url: URL(string: "https://music.apple.com/fr/song/123")!).country, "FR")
    }

    func testAlbumArtistAndVideoLinks() throws {
        func kind(_ link: String) throws -> AppleMusicReference.Kind { try AppleMusicReference(url: URL(string: link)!).kind }
        XCTAssertEqual(try kind("https://music.apple.com/us/album/example/123"), .album)
        XCTAssertEqual(try kind("https://music.apple.com/us/artist/example/123"), .artist)
        XCTAssertEqual(try kind("https://music.apple.com/us/music-video/example/123"), .musicVideo)
        XCTAssertEqual(try kind("https://embed.music.apple.com/us/album/example/123?i=4"), .song)
        XCTAssertEqual(try kind("https://itunes.apple.com/us/album/example/id123?i=4&uo=4"), .song)
    }

    func testReadableWordsBackUpTheNumber() throws {
        XCTAssertEqual(try AppleMusicReference(url: URL(string: "https://music.apple.com/us/album/la-luz-single/123?i=4")!).words, "la luz")
        XCTAssertEqual(try AppleMusicReference(url: URL(string: "https://music.apple.com/eg/song/%D8%AA%D9%85%D9%84%D9%8A/123")!).words, "تملي")
        XCTAssertEqual(try AppleMusicReference(url: URL(string: "https://music.apple.com/us/song/123")!).words, "")
    }

    func testLinksAreFoundInsidePastedText() {
        XCTAssertEqual(AppleMusicReference.link(in: "La luz by Example https://music.apple.com/us/song/123")?.absoluteString, "https://music.apple.com/us/song/123")
        XCTAssertEqual(AppleMusicReference.link(in: "music.apple.com/us/song/123")?.absoluteString, "https://music.apple.com/us/song/123")
        XCTAssertNil(AppleMusicReference.link(in: "apple music by example"))
    }

    func testPlaylistsAndSpoofedHostsRejected() {
        for link in ["https://music.apple.com/us/playlist/test/pl.123?i=456",
                     "https://music.apple.com.evil.example/us/song/test/123",
                     "https://example.com/us/song/test/123",
                     "file://music.apple.com/us/song/test/123",
                     "https://music.apple.com/us/song/test/no-id"] {
            XCTAssertThrowsError(try AppleMusicReference(url: URL(string: link)!)) { error in
                XCTAssertEqual(error as? LyricaError, .invalidAppleMusicURL)
            }
        }
    }
}
