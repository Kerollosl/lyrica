import Foundation

public protocol SongSearching: Sendable {
    func search(_ query: String) async throws -> [Song]
    /// The song a link points to, or the songs to choose from when it is an album or artist.
    func songs(fromAppleMusicURL url: URL) async throws -> [Song]
}

/// What an Apple Music link points to.
public struct AppleMusicReference: Equatable, Sendable {
    public enum Kind: String, Sendable { case song, album, artist, musicVideo = "music-video" }

    public let kind: Kind
    public let id: Int
    /// The album a song link mentions.
    public let albumID: Int?
    public let country: String
    /// The readable part of the link, used to search when Apple's catalog can't look the number up.
    public let words: String

    /// The link inside pasted text ("Listen to … https://music.apple.com/…"), or nil for an ordinary search.
    public static func link(in text: String) -> URL? {
        let pattern = #"(?:https?://|(?<![\p{L}\p{N}.@/-])(?:[a-z]+\.)?(?:music|itunes)\.apple\.com/)[^\s<>"]*"#
        guard let range = text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) else { return nil }
        let link = String(text[range])
        return URL(string: link.lowercased().hasPrefix("http") ? link : "https://\(link)")
    }

    public init(url: URL) throws {
        let hosts = #"^(?:(?:(?:geo|embed|beta|classical)\.)?music|(?:geo\.)?itunes)\.apple\.com$"#
        guard ["https", "http"].contains(url.scheme?.lowercased() ?? ""),
              url.host?.lowercased().range(of: hosts, options: .regularExpression) != nil,
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            throw LyricaError.invalidAppleMusicURL
        }
        func number(_ raw: String?) -> Int? {
            guard let raw, let id = Int(raw.hasPrefix("id") ? String(raw.dropFirst(2)) : raw), id > 0 else { return nil }
            return id
        }
        let path = url.pathComponents.filter { $0 != "/" }
        guard let position = path.firstIndex(where: { Kind(rawValue: $0.lowercased()) != nil }),
              let linked = Kind(rawValue: path[position].lowercased()) else { throw LyricaError.invalidAppleMusicURL }
        let own = number(path.last)
        let track = number(components.queryItems?.first { $0.name == "i" }?.value)
        guard let id = track ?? own else { throw LyricaError.invalidAppleMusicURL }
        self.id = id
        kind = track == nil ? linked : .song
        albumID = track != nil && linked == .album ? own : nil
        let storefront = path[0]
        country = storefront.range(of: "^[A-Za-z]{2}$", options: .regularExpression) != nil ? storefront.uppercased() : "US"
        let slug = path.indices.contains(position + 1) ? path[position + 1] : ""
        words = number(slug) != nil ? "" : slug.replacingOccurrences(of: "-+", with: " ", options: .regularExpression)
            .replacingOccurrences(of: " (?:single|ep)$", with: "", options: [.regularExpression, .caseInsensitive])
            .trimmingCharacters(in: .whitespaces)
    }
}

/// Finds songs in Apple's catalog and in LRCLIB's. Apple's search leaves out some very well-known recordings and
/// limits how often it can be asked; LRCLIB knows which songs have words to read.
public struct ITunesClient: SongSearching {
    private let client: HTTPClient
    private let lyrics: LRCLIBClient
    private let country: String

    public init(country: String = Locale.current.region?.identifier ?? "US",
                transport: any HTTPTransport = URLSessionTransport(), paced: Bool = true) {
        self.country = country
        client = HTTPClient(transport: transport, paced: paced)
        lyrics = LRCLIBClient(transport: transport, paced: paced)
    }

    public func search(_ query: String) async throws -> [Song] {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return [] }
        let cleaned = SongMatching.simplified(query)
        let simple = cleaned.isEmpty ? query : cleaned
        async let fromLyrics = Self.outcome { try await lyrics.catalog(simple) }
        let fromApple = await Self.outcome {
            let songs = try await catalog(query)
            // Too few hits: retry with a cleaned-up query so stray words don't hide the song.
            return songs.count < 5 && simple != query ? try await songs + catalog(simple) : songs
        }
        let known = await fromLyrics
        try Task.checkCancellation()
        let listed = (try? fromApple.get()) ?? []
        let extra = (try? known.get()) ?? (songs: [], counts: [:])
        if listed.isEmpty && extra.songs.isEmpty { _ = try fromApple.get() }
        let keys = Set(listed.map(SongMatching.key))
        return SongMatching.ranked(Self.unique(listed) + extra.songs.filter { !keys.contains(SongMatching.key($0)) },
                                   for: query, lyrics: extra.counts)
    }

    public func songs(fromAppleMusicURL link: URL) async throws -> [Song] {
        let reference = try AppleMusicReference(url: link)
        // Some songs are listed in only one storefront, so the US one is a second chance.
        for storefront in reference.country == "US" ? ["US"] : [reference.country, "US"] {
            let results = try await lookup(reference.id, country: storefront)
            let songs = Self.unique(results.compactMap(\.song))
            if let exact = songs.first(where: { $0.id == reference.id }) { return [exact] }
            if !songs.isEmpty { return songs }
            // A music video isn't a song, but its title and artist find one.
            if let video = results.first, let title = video.trackName, let artist = video.artistName {
                return try await search("\(title) \(artist)")
            }
        }
        if let album = reference.albumID {
            let songs = Self.unique(try await lookup(album, country: reference.country).compactMap(\.song))
            if !songs.isEmpty { return songs }
        }
        let songs = try await search(reference.words)
        guard !songs.isEmpty else { throw LyricaError.songNotFound }
        return songs
    }

    private static func outcome<T: Sendable>(_ work: () async throws -> T) async -> Result<T, any Error> {
        do { return .success(try await work()) } catch { return .failure(error) }
    }

    private static func unique(_ songs: [Song]) -> [Song] {
        var seen = Set<Int>()
        return songs.filter { seen.insert($0.id).inserted }
    }

    private func catalog(_ term: String) async throws -> [Song] {
        try await client.get(SearchResponse.self, url: url(path: "search", items: [
            URLQueryItem(name: "term", value: term),
            URLQueryItem(name: "media", value: "music"),
            URLQueryItem(name: "entity", value: "song"),
            URLQueryItem(name: "country", value: country),
            URLQueryItem(name: "limit", value: "200")
        ]), notFoundError: .songNotFound).results.compactMap(\.song)
    }

    private func lookup(_ id: Int, country: String) async throws -> [Track] {
        try await client.get(SearchResponse.self, url: url(path: "lookup", items: [
            URLQueryItem(name: "id", value: String(id)),
            URLQueryItem(name: "entity", value: "song"),
            URLQueryItem(name: "country", value: country),
            URLQueryItem(name: "limit", value: "200")
        ]), notFoundError: .songNotFound).results
    }

    private func url(path: String, items: [URLQueryItem]) -> URL {
        var components = URLComponents()
        components.scheme = "https"
        components.host = "itunes.apple.com"
        components.path = "/\(path)"
        components.queryItems = items
        return components.url!
    }
}

private struct SearchResponse: Decodable, Sendable {
    let results: [Track]
}

private struct Track: Decodable, Sendable {
    let kind: String?
    let trackId: Int?
    let trackName: String?
    let artistName: String?
    let collectionName: String?
    let trackTimeMillis: Double?
    let artworkUrl100: String?
    let trackViewUrl: String?

    var song: Song? {
        guard kind == "song", let id = trackId, let title = trackName, let artist = artistName else { return nil }
        return Song(id: id, title: title, artist: artist, album: collectionName ?? "",
                    duration: max(0, (trackTimeMillis ?? 0) / 1_000),
                    artworkURL: artworkUrl100.flatMap { URL(string: $0.replacingOccurrences(of: "100x100bb", with: "600x600bb")) },
                    appleMusicURL: trackViewUrl.flatMap(URL.init(string:)))
    }
}
