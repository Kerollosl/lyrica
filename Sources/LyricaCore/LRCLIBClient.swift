import Foundation

public protocol LyricsProviding: Sendable {
    func lyrics(for song: Song) async throws -> LyricDocument
}

public struct LRCLIBClient: LyricsProviding {
    private let client: HTTPClient

    public init(transport: any HTTPTransport = URLSessionTransport(), paced: Bool = true) {
        client = HTTPClient(transport: transport, paced: paced)
    }

    public func lyrics(for song: Song) async throws -> LyricDocument {
        if song.id < 0 { return try await client.get(LRCLIBRecord.self, url: url(path: "get/\(-song.id)", items: [])).document() }
        var items = [URLQueryItem(name: "track_name", value: song.title),
                     URLQueryItem(name: "artist_name", value: song.artist),
                     URLQueryItem(name: "album_name", value: song.album)]
        if song.duration > 0 {
            items.append(URLQueryItem(name: "duration", value: String(Int(song.duration.rounded()))))
        }
        var records: [LRCLIBRecord] = []
        do {
            let exact = try await client.get(LRCLIBRecord.self, url: url(path: "get", items: items))
            if LyricsMatcher.score(exact, for: song) != nil, let document = try? exact.document() { return document }
            records.append(exact)
        } catch LyricaError.lyricsNotFound {
            // A missing exact recording is expected; search using its metadata.
        }
        // From the narrowest search to the widest; the matcher stays equally strict.
        // Credits are written many ways ("A & B", "A feat. B"); the first name finds them all.
        let title = SongMatching.title(song.title).display
        let lead = SongMatching.credits(song.artist).first ?? song.artist
        let searches = [[URLQueryItem(name: "track_name", value: title), URLQueryItem(name: "artist_name", value: lead)],
                        [URLQueryItem(name: "q", value: "\(title) \(lead)")],
                        [URLQueryItem(name: "track_name", value: title)]]
        var failure = LyricaError.lyricsNotFound
        for search in searches {
            let found = try await client.get([LRCLIBRecord].self, url: url(path: "search", items: search))
            records += found.filter { record in !records.contains { $0.id == record.id } }
            do { return try LyricsMatcher.best(records, for: song).document() }
            // An instrumental or conflicting match says more than "nothing found".
            catch let error as LyricaError where error != .lyricsNotFound { failure = error }
            catch {}
        }
        throw failure
    }

    /// Songs LRCLIB has words for, and how many transcriptions of each it returned.
    func catalog(_ query: String) async throws -> (songs: [Song], counts: [String: Int]) {
        let records = try await client.get([LRCLIBRecord].self, url: url(path: "search", items: [URLQueryItem(name: "q", value: query)]))
        var songs: [Song] = [], counts: [String: Int] = [:]
        for record in records where (try? record.document()) != nil {
            // Uploads named after a video ("Artist - Song (Official Video) | Album") aren't song titles.
            if SongMatching.matches(record.trackName, #"\s[-–|]\s"#) || record.artistName.lowercased().hasSuffix(" - topic") { continue }
            let song = Song(id: -record.id, title: record.trackName, artist: record.artistName,
                            album: record.albumName ?? "", duration: record.duration ?? 0)
            let key = SongMatching.key(song)
            if counts[key] == nil { songs.append(song) }
            counts[key, default: 0] += 1
        }
        return (songs, counts)
    }

    private func url(path: String, items: [URLQueryItem]) -> URL {
        var components = URLComponents()
        components.scheme = "https"
        components.host = "lrclib.net"
        components.path = "/api/\(path)"
        if !items.isEmpty { components.queryItems = items }
        return components.url!
    }
}

struct LRCLIBRecord: Decodable, Sendable {
    let id: Int
    let trackName: String
    let artistName: String
    let albumName: String?
    let duration: Double?
    let instrumental: Bool
    let plainLyrics: String?
    let syncedLyrics: String?

    func document() throws -> LyricDocument {
        guard !instrumental else { throw LyricaError.instrumental }
        for text in [plainLyrics, syncedLyrics].compactMap({ $0 }) {
            let document = LyricDocument(text: text, source: .lrclib)
            if !document.text.isEmpty { return document }
        }
        throw LyricaError.lyricsNotFound
    }
}

enum LyricsMatcher {
    /// How well a lyrics record fits a song, or nil when it is another recording.
    static func score(_ candidate: LRCLIBRecord, for song: Song) -> Double? {
        var theirs = SongMatching.title(candidate.trackName)
        let ours = SongMatching.title(song.title)
        guard theirs.notes == ours.notes else { return nil }
        // Uploads are sometimes titled "Artist - Song".
        if theirs.name != ours.name,
           let lead = SongMatching.credits(candidate.artistName).map({ LyricsText.normalized($0) + " " }).first(where: theirs.name.hasPrefix) {
            theirs.name = String(theirs.name.dropFirst(lead.count))
        }

        let duration = candidate.duration ?? 0
        let timed = duration > 0 && song.duration > 0
        let difference = timed ? abs(duration - song.duration) : 0
        let sameCredit = LyricsText.normalized(candidate.artistName) == LyricsText.normalized(song.artist)
        let sameArtist = sameCredit || SongMatching.artistsAgree(candidate.artistName, song.artist)
        let sameSpelling = theirs.name == ours.name
        // "Tamly Maak" and "Tamally Maak": near spellings count only for the same artist and the same length.
        if !sameSpelling {
            guard timed, difference <= 3, sameArtist, SongMatching.similarity(theirs.name, ours.name) >= 0.75 else { return nil }
        }
        // The same artist is often written in another alphabet ("Fairuz", "فيروز"). Then the title and an equal
        // length have to identify the recording.
        if !sameArtist {
            guard timed, difference <= 2, SongMatching.isLatin(candidate.artistName) != SongMatching.isLatin(song.artist) else { return nil }
        }
        if timed && difference > max(15, song.duration * 0.12) { return nil }
        let albumMatches = !song.album.isEmpty && LyricsText.normalized(candidate.albumName ?? "") == LyricsText.normalized(song.album)
        var score = 1.0
        if albumMatches { score += 0.3 }
        if sameCredit { score += 0.1 }
        if !sameSpelling { score -= 0.2 }
        score += timed ? max(0, 5 - difference) * 0.04 - max(0, difference - 5) * 0.02 : -0.2
        return score
    }

    /// The same recording is often transcribed more than once with small differences, so close candidates vote;
    /// only words that truly disagree, with no majority, are refused.
    static func best(_ candidates: [LRCLIBRecord], for song: Song) throws -> LRCLIBRecord {
        var ranked: [(index: Int, record: LRCLIBRecord, score: Double)] = []
        for (index, record) in candidates.enumerated() {
            if let score = score(record, for: song) { ranked.append((index, record, score)) }
        }
        ranked.sort { a, b in a.score == b.score ? a.index < b.index : a.score > b.score }
        guard let first = ranked.first else { throw LyricaError.lyricsNotFound }
        var sung: [(record: LRCLIBRecord, score: Double, text: String)] = []
        for item in ranked {
            if let document = try? item.record.document() { sung.append((item.record, item.score, document.text)) }
        }
        guard let winner = sung.first else { return first.record }
        let close = sung.filter { winner.score - $0.score < 0.15 }
        // A romanized copy ties with the original script: read the original.
        let native = close.filter { !SongMatching.isLatin($0.text) }
        let pool = native.isEmpty ? close : native
        let words = pool.map { Set(LyricsText.normalized($0.text).split(separator: " ")) }
        func agree(_ a: Set<Substring>, _ b: Set<Substring>) -> Bool {
            let shorter = max(1, min(a.count, b.count))
            return Double(a.intersection(b).count) >= 0.6 * Double(shorter)
        }
        let votes = words.map { mine in words.filter { agree(mine, $0) }.count }
        let most = votes.max() ?? 0
        if pool.count > 1 && most == 1 { throw LyricaError.ambiguousLyrics }
        return pool[votes.firstIndex(of: most) ?? 0].record
    }
}
