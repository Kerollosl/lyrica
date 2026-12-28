import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import LyricaCore

private actor StubTransport: HTTPTransport {
    struct Stub: Sendable {
        let status: Int
        let body: String
    }
    private var stubs: [Stub]
    private(set) var requests: [URLRequest] = []

    init(_ stubs: [Stub], lrclib: String? = nil) { self.stubs = stubs; self.lrclib = lrclib }

    /// Search asks both catalogs at once; `lrclib` answers the lyrics one so `stubs` stay in Apple's order.
    private let lrclib: String?

    func data(for request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        if let lrclib, request.url?.host == "lrclib.net" {
            return (Data(lrclib.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!)
        }
        requests.append(request)
        guard !stubs.isEmpty else { throw URLError(.badServerResponse) }
        let stub = stubs.removeFirst()
        return (Data(stub.body.utf8), HTTPURLResponse(url: request.url!, statusCode: stub.status,
                                                   httpVersion: "HTTP/1.1", headerFields: nil)!)
    }
}

@MainActor
final class NetworkingTests: XCTestCase {
    private let trackJSON = #"{"results":[{"kind":"song","trackId":456,"trackName":"Corazón","artistName":"Example","collectionName":"Original","trackTimeMillis":200000,"artworkUrl100":"https://example.com/100x100bb.jpg"}]}"#
    private let song = Song(id: 456, title: "Corazón", artist: "Example", album: "Original", duration: 200)
    private let recordJSON = #"{"id":1,"trackName":"Corazón","artistName":"Example","albumName":"Original","duration":200,"instrumental":false,"plainLyrics":"Hola\n\nMundo","syncedLyrics":null}"#

    func testSearchEncodesQueryAndMapsMetadata() async throws {
        let transport = StubTransport([.init(status: 200, body: trackJSON), .init(status: 200, body: trackJSON)], lrclib: "[]")
        let results = try await ITunesClient(transport: transport, paced: false).search("Corazón & Example")
        XCTAssertEqual(results.first?.duration, 200)
        XCTAssertEqual(results.first?.artworkURL?.absoluteString, "https://example.com/600x600bb.jpg")
        let requests = await transport.requests
        let components = URLComponents(url: try XCTUnwrap(requests.first?.url), resolvingAgainstBaseURL: false)
        XCTAssertEqual(components?.queryItems?.first(where: { $0.name == "term" })?.value, "Corazón & Example")
    }

    func testAppleMusicLookupUsesSongIDAndStorefront() async throws {
        let transport = StubTransport([.init(status: 200, body: trackJSON)])
        let result = try await ITunesClient(transport: transport, paced: false)
            .songs(fromAppleMusicURL: URL(string: "https://music.apple.com/es/album/example/123?i=456")!)
        XCTAssertEqual(result.map(\.id), [456])
        let requests = await transport.requests
        let items = URLComponents(url: requests[0].url!, resolvingAgainstBaseURL: false)?.queryItems
        XCTAssertEqual(items?.first(where: { $0.name == "id" })?.value, "456")
        XCTAssertEqual(items?.first(where: { $0.name == "country" })?.value, "ES")
    }

    func testExactLyrics404FallsBackToConservativeSearch() async throws {
        let transport = StubTransport([.init(status: 404, body: "{}"), .init(status: 200, body: "[\(recordJSON)]")])
        let result = try await LRCLIBClient(transport: transport, paced: false).lyrics(for: song)
        XCTAssertEqual(result.lines, ["Hola", "", "Mundo"])
        let requests = await transport.requests
        XCTAssertEqual(requests.count, 2)
        XCTAssertEqual(requests[1].url?.path, "/api/search")
    }

    func testRateLimitDoesNotRetryOrFallThroughToSearch() async {
        let transport = StubTransport([.init(status: 429, body: "{}")])
        do {
            _ = try await LRCLIBClient(transport: transport, paced: false).lyrics(for: song)
            XCTFail("Expected rate limit")
        } catch { XCTAssertEqual(error as? LyricaError, .rateLimited) }
        let requests = await transport.requests
        XCTAssertEqual(requests.count, 1)
    }

    func testAppleLimitingRequestsIsNotAnOutage() async {
        let transport = StubTransport([.init(status: 403, body: "")], lrclib: "[]")
        do {
            _ = try await ITunesClient(transport: transport, paced: false).search("test")
            XCTFail("Expected rate limit")
        } catch { XCTAssertEqual(error as? LyricaError, .rateLimited) }
    }

    func testSongsAppleLeavesOutComeFromLRCLIB() async throws {
        let transport = StubTransport([.init(status: 403, body: "")], lrclib: "[\(recordJSON)]")
        let results = try await ITunesClient(transport: transport, paced: false).search("Corazón Example")
        XCTAssertEqual(results.map(\.id), [-1])
        let document = try await LRCLIBClient(transport: StubTransport([], lrclib: recordJSON), paced: false).lyrics(for: results[0])
        XCTAssertEqual(document.lines, ["Hola", "", "Mundo"])
    }

    func testOriginalsOutrankCoversAndSongsWithLyricsComeFirst() {
        func song(_ id: Int, _ title: String, _ artist: String) -> Song { Song(id: id, title: title, artist: artist, album: "", duration: 200) }
        let songs = [song(1, "Example - La luz - Piano Cover", "Piano Covers"), song(2, "La luz (Live)", "Example"), song(3, "La luz", "Example & Friend")]
        XCTAssertEqual(SongMatching.ranked(songs, for: "la luz example", lyrics: [:]).map(\.id), [3, 2, 1])
        let twins = [song(1, "La luz", "Another"), song(2, "La luz", "Example")]
        XCTAssertEqual(SongMatching.ranked(twins, for: "la luz", lyrics: ["la luz|example": 4]).first?.id, 2)
    }

    func testMissingSongFallsBackToTheAlbumItNames() async throws {
        let transport = StubTransport([.init(status: 200, body: #"{"results":[]}"#), .init(status: 200, body: trackJSON)])
        let songs = try await ITunesClient(transport: transport, paced: false)
            .songs(fromAppleMusicURL: URL(string: "https://music.apple.com/us/album/example/123?i=999")!)
        XCTAssertEqual(songs.map(\.id), [456])
    }

    func testMalformedResponseIsActionable() async {
        let transport = StubTransport([.init(status: 200, body: "not JSON")], lrclib: "[]")
        do {
            _ = try await ITunesClient(transport: transport, paced: false).search("test")
            XCTFail("Expected invalid response")
        } catch { XCTAssertEqual(error as? LyricaError, .invalidResponse) }
    }


    func testServerRetryIsBounded() async {
        let transport = StubTransport([.init(status: 503, body: "{}"), .init(status: 503, body: "{}")], lrclib: "[]")
        do {
            _ = try await ITunesClient(transport: transport, paced: false).search("test")
            XCTFail("Expected server error")
        } catch { XCTAssertEqual(error as? LyricaError, .server(503)) }
        let requests = await transport.requests
        XCTAssertEqual(requests.count, 2)
    }

    func testCancellationBeforeRequestDoesNoNetworkWork() async {
        let transport = StubTransport([.init(status: 200, body: trackJSON)])
        let task = Task {
            withUnsafeCurrentTask { $0?.cancel() }
            return try await ITunesClient(transport: transport, paced: false).search("test")
        }
        do { _ = try await task.value; XCTFail("Expected cancellation") }
        catch { XCTAssertTrue(error is CancellationError) }
        let requests = await transport.requests
        XCTAssertTrue(requests.isEmpty)
    }
    func testPacerAllowsABurstWithoutWaitingThenFailsFastAfterTooManyRequests() async throws {
        let pacer = RequestPacer()
        let policy = RequestPacer.Policy(minInterval: 0, burst: 3, window: 60)
        let start = Date()
        for _ in 0..<3 { try await pacer.wait(host: "burst.example", policy: policy) }
        XCTAssertLessThan(Date().timeIntervalSince(start), 1, "a normal burst must not be spaced out")
        do {
            try await pacer.wait(host: "burst.example", policy: policy)
            XCTFail("The fourth request would wait about a minute, so it should fail fast")
        } catch { XCTAssertEqual(error as? LyricaError, .rateLimited) }
    }

    func testPacerLeavesAHostAloneAfterA429() async {
        let pacer = RequestPacer()
        await pacer.cooldown(host: "limited.example", seconds: 30)
        do {
            try await pacer.wait(host: "limited.example", policy: .standard)
            XCTFail("Expected the cooldown to block the request")
        } catch { XCTAssertEqual(error as? LyricaError, .rateLimited) }
        do { try await pacer.wait(host: "other.example", policy: .standard) } catch { XCTFail("Other hosts are unaffected") }
    }

    func testRetryAfterIsReadAndClamped() throws {
        func response(_ value: String?) throws -> HTTPURLResponse {
            try XCTUnwrap(HTTPURLResponse(url: URL(string: "https://example.com")!, statusCode: 429, httpVersion: "HTTP/1.1",
                                          headerFields: value.map { ["Retry-After": $0] }))
        }
        XCTAssertEqual(HTTPClient.retryAfter(try response("45")), 45)
        XCTAssertEqual(HTTPClient.retryAfter(try response("1")), 5)
        XCTAssertEqual(HTTPClient.retryAfter(try response("9999")), 120)
        XCTAssertEqual(HTTPClient.retryAfter(try response(nil)), 30)
        XCTAssertEqual(HTTPClient.retryAfter(try response("Wed, 21 Oct 2026 07:28:00 GMT")), 30)
    }
}
