import Foundation
import XCTest
@testable import LyricaCore

final class LyricsMatcherTests: XCTestCase {
    private let song = Song(id: 1, title: "Corazón", artist: "Example", album: "Original", duration: 200)

    private func record(id: Int = 1, title: String = "Corazón", artist: String = "Example",
                        album: String = "Original", duration: Double = 200, instrumental: Bool = false,
                        plain: String? = "Hola\nMundo", synced: String? = nil) -> LRCLIBRecord {
        LRCLIBRecord(id: id, trackName: title, artistName: artist, albumName: album,
                     duration: duration, instrumental: instrumental, plainLyrics: plain, syncedLyrics: synced)
    }

    func testPrefersOriginalAlbumAndNearestDuration() throws {
        let remaster = record(id: 2, album: "Remastered", duration: 203, plain: "Different")
        let original = record(id: 3)
        XCTAssertEqual(try LyricsMatcher.best([remaster, original], for: song).id, 3)
    }

    func testRejectsWrongRecordingAndArtist() {
        XCTAssertNil(LyricsMatcher.score(record(title: "Corazón (Live)"), for: song))
        XCTAssertNil(LyricsMatcher.score(record(artist: "Someone Else"), for: song))
        XCTAssertNil(LyricsMatcher.score(record(duration: 240), for: song))
    }

    func testConflictingEqualMatchesAreAmbiguous() {
        XCTAssertThrowsError(try LyricsMatcher.best([record(), record(id: 2, plain: "Other words")], for: song)) {
            XCTAssertEqual($0 as? LyricaError, .ambiguousLyrics)
        }
    }

    func testAgreeingTranscriptionsOutvoteAnOddOne() throws {
        let best = try LyricsMatcher.best([record(id: 3, plain: "Different words"), record(), record(id: 2, plain: "Hola,\nmundo!")], for: song)
        XCTAssertEqual(best.id, 1)
    }

    func testCreditsAndTitleNotesDoNotHideASong() {
        let duet = Song(id: 2, title: "La luz (feat. Someone) [2011 Remaster]", artist: "Example & Friend", album: "", duration: 200)
        XCTAssertNotNil(LyricsMatcher.score(record(title: "La Luz", artist: "Example"), for: duet))
        XCTAssertNotNil(LyricsMatcher.score(record(title: "Example - La luz", artist: "Example, Friend"), for: duet))
        XCTAssertNil(LyricsMatcher.score(record(title: "La luz (Remix)", artist: "Example"), for: duet))
        XCTAssertNil(LyricsMatcher.score(record(title: "Otra", artist: "Example"), for: duet))
    }

    func testNearSpellingsAndOtherAlphabetsNeedTheSameLength() {
        let arabic = Song(id: 3, title: "Tamly Maak", artist: "Amr Diab", album: "", duration: 200)
        XCTAssertNotNil(LyricsMatcher.score(record(title: "Tamally Maak", artist: "Amr Diab"), for: arabic))
        XCTAssertNil(LyricsMatcher.score(record(title: "Tamally Maak", artist: "Amr Diab", duration: 210), for: arabic))
        XCTAssertNotNil(LyricsMatcher.score(record(title: "Tamly Maak", artist: "عمرو دياب", duration: 201), for: arabic))
        XCTAssertNil(LyricsMatcher.score(record(title: "Tamly Maak", artist: "عمرو دياب", duration: 206), for: arabic))
    }

    func testInstrumentalCopyDoesNotHideWords() throws {
        XCTAssertEqual(try LyricsMatcher.best([record(instrumental: true), record(id: 2)], for: song).id, 2)
    }

    func testIdenticalReissuesAreSafe() throws {
        XCTAssertEqual(try LyricsMatcher.best([record(), record(id: 2)], for: song).id, 1)
    }

    func testPlainLyricsPreferredAndSyncedFallbackPreservesStanzas() throws {
        XCTAssertEqual(try record(plain: "Plain", synced: "[00:01.00]Synced").document().text, "Plain")
        XCTAssertEqual(try record(plain: "", synced: "[00:01.00]Hola\n[00:02.00]\n[00:03.00]Mundo").document().lines,
                       ["Hola", "", "Mundo"])
    }

    func testInstrumentalNeverBecomesLyrics() {
        XCTAssertThrowsError(try record(instrumental: true).document()) {
            XCTAssertEqual($0 as? LyricaError, .instrumental)
        }
    }

    func testMissingDurationRanksBelowAKnownLength() throws {
        let unknown = try XCTUnwrap(LyricsMatcher.score(record(album: "Other", duration: 0), for: song))
        let known = try XCTUnwrap(LyricsMatcher.score(record(album: "Other"), for: song))
        XCTAssertLessThan(unknown, known)
    }
}
