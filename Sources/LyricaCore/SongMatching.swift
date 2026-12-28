import Foundation

/// How titles, credits and spellings are compared. The web app follows the same rules in `web/core.mjs`
/// and `web/search.mjs`; change both together.
enum SongMatching {
    /// Notes in a title that don't change the words of the song.
    private static let sameWords = #"^(?:feat|ft|featuring|with|con|prod|from|de la|music from|theme from)\b|\b(?:remaster(?:ed|izado)?|(?:album|single|original|radio|clean|explicit|main|deluxe|standard|extended|full|international|video|lp|ep) (?:version|edit|mix)|radio|explicit|clean|bonus(?: track)?|deluxe|mono|stereo|official|soundtrack|lyrics?|(?:19|20)\d\d(?: (?:version|mix))?)\b"#
    /// Notes that name a recording whose words may differ.
    private static let version = #"\b(?:live|en vivo|en directo|ao vivo|remix|rmx|mix|acoustic|acustic[oa]|acoustique|instrumental|karaoke|demo|cover|unplugged|sped up|slowed|nightcore|reprise|version|session|spanish|english|french|italian|portuguese|spanglish|part|pt|interlude|intro|outro)\b"#
    private static let covers = #"\b(?:karaoke|tribute|made famous|in the style of|originally performed|lullaby|covers?|renditions?|piano|8 bit|music box|ringtone|kidz bop|workout)\b"#
    private static let variants = #"\b(?:instrumental|remix|rmx|mix|live|en vivo|sped up|slowed|nightcore|acoustic|demo|version)\b"#

    struct Title: Equatable {
        /// The song's name in comparison form.
        var name: String
        /// The song's name as written, for asking a catalog.
        let display: String
        /// Version notes that matter, such as "live" or "remix".
        let notes: [String]
    }

    static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }

    static func title(_ raw: String) -> Title {
        var notes: [String] = []
        var name = raw
        while let range = name.range(of: #"[(\[{（【][^)\]}）】]*[)\]}）】]"#, options: .regularExpression) {
            notes.append(String(name[range]))
            name.replaceSubrange(range, with: " ")
        }
        name = name.replacingOccurrences(of: #"\s(?:feat|ft|featuring)\b.*$"#, with: " ", options: [.regularExpression, .caseInsensitive])
        // "Title - Remastered 2011": only a recognized note is cut off.
        if let dash = name.range(of: #"\s+[-–—]\s+"#, options: .regularExpression), dash.lowerBound > name.startIndex {
            let note = LyricsText.normalized(String(name[dash.upperBound...]))
            if matches(note, sameWords) || matches(note, version) {
                notes.append(note)
                name = String(name[..<dash.lowerBound])
            }
        }
        let folded = LyricsText.normalized(name)
        // A title made only of brackets or symbols is its own name.
        guard !folded.isEmpty else {
            let whole = LyricsText.normalized(raw)
            return Title(name: whole.isEmpty ? raw : whole, display: raw, notes: [])
        }
        return Title(name: folded,
                     display: name.split(whereSeparator: \.isWhitespace).joined(separator: " "),
                     notes: notes.map(LyricsText.normalized).filter { matches($0, version) && !matches($0, sameWords) }.sorted())
    }

    /// Everyone credited on a recording, as written: "A & B feat. C" is [A, B, C].
    static func credits(_ artist: String) -> [String] {
        artist.replacingOccurrences(of: #"\s*(?:[,;/&+،]|\b(?:feat|ft|featuring|with|and|vs)\b\.?|\s[xy]\s)\s*"#, with: "\n",
                                    options: [.regularExpression, .caseInsensitive])
            .components(separatedBy: "\n").filter { !LyricsText.normalized($0).isEmpty }
    }

    private static func withoutArticle(_ name: String) -> String {
        let name = LyricsText.normalized(name)
        return name.hasPrefix("the ") ? String(name.dropFirst(4)) : name
    }

    static func artistsAgree(_ a: String, _ b: String) -> Bool {
        withoutArticle(a) == withoutArticle(b)
            || !Set(credits(a).map(withoutArticle)).isDisjoint(with: credits(b).map(withoutArticle))
    }

    /// One song however it is titled or credited: used to merge the two catalogs.
    static func key(_ song: Song) -> String {
        "\(title(song.title).name)|\(credits(song.artist).first.map(withoutArticle) ?? "")"
    }

    static func isLatin(_ text: String) -> Bool { matches(text, #"\p{Script=Latin}"#) }
    private static func isOtherScript(_ text: String) -> Bool { matches(text, #"(?!\p{Script=Latin})\p{L}"#) }

    /// How alike two short names are, from 0 to 1 (edit distance, ignoring spaces).
    static func similarity(_ a: String, _ b: String) -> Double {
        let first = Array(a.filter { $0 != " " }), second = Array(b.filter { $0 != " " })
        guard !first.isEmpty, !second.isEmpty else { return 0 }
        var row = Array(0...second.count)
        for (i, letter) in first.enumerated() {
            var corner = row[0]
            row[0] = i + 1
            for j in second.indices {
                let above = row[j + 1]
                row[j + 1] = min(above + 1, row[j] + 1, corner + (letter == second[j] ? 0 : 1))
                corner = above
            }
        }
        return 1 - Double(row[second.count]) / Double(max(first.count, second.count))
    }

    /// Drops what people paste around a title: bracketed notes, "feat." tails, "official video", "lyrics".
    static func simplified(_ query: String) -> String {
        [(#"[(\[{][^)\]}]*[)\]}]"#, " "), (#"\b(?:feat|ft|featuring)\b.*$"#, " "),
         (#"\b(?:official|lyrics?|lyric video|audio|video|letra)\b"#, " "), (#"[^\p{L}\p{N}\s'’-]+"#, " ")]
            .reduce(query) { $0.replacingOccurrences(of: $1.0, with: $1.1, options: [.regularExpression, .caseInsensitive]) }
            .split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// Apple already ranks by popularity, so its order leads; matching both title and artist, and having lyrics,
    /// move a song up, and covers or variants nobody asked for move down. `lyrics` counts transcriptions by `key`.
    static func ranked(_ songs: [Song], for query: String, lyrics: [String: Int]) -> [Song] {
        let spoken = query.replacingOccurrences(of: #"^(.+?)\s+(?:by|-|–|—)\s+(.+)$"#, with: "$1 $2",
                                                options: [.regularExpression, .caseInsensitive])
        let whole = LyricsText.normalized(spoken)
        let tokens = whole.split(separator: " ")
        guard !tokens.isEmpty else { return songs }
        let artists = songs.map { LyricsText.normalized($0.artist) }
        let isArtist = artists.map { similarity($0, whole) >= 0.8 }
        // Several results credited to (nearly) this name: the search is for an artist.
        let artistSearch = isArtist.prefix(40).filter { $0 }.count >= 3
        let latinQuery = isLatin(whole)

        func score(_ song: Song, _ order: Int) -> Double {
            // Songs only the lyrics catalog has join just below Apple's best matches.
            let index = song.id < 0 ? 4 : order
            let parts = title(song.title)
            let name = parts.name.split(separator: " ")
            let artist = artists[order]
            let artistWords = artist.split(separator: " ")
            let rest = tokens.filter { !name.contains($0) }
            var points: Double = index == 0 ? 6 : -Double(min(index, 60)) * 0.7
            // Apple finds "Tamally Maak" for "تملي معاك"; letters can't be compared then.
            let comparable = latinQuery ? isLatin(artist + parts.name) : isOtherScript(artist + parts.name)
            if comparable {
                let covered = tokens.filter { name.contains($0) || artistWords.contains($0) }.count
                points += 30 * Double(covered) / Double(tokens.count)
            } else { points += latinQuery ? 30 : 48 }
            // The whole search reads as "title" or "title artist".
            if name.allSatisfy(tokens.contains) {
                if rest.isEmpty { points += 15 } else if rest.allSatisfy(artistWords.contains) { points += 30 }
            }
            if artistSearch && isArtist[order] { points += 45 }
            func unasked(_ pattern: String, in text: String) -> Bool {
                guard let found = text.range(of: pattern, options: .regularExpression) else { return false }
                return !whole.contains(text[found])
            }
            if unasked(covers, in: LyricsText.normalized("\(song.title) \(song.album) \(song.artist)")) { points -= 30 }
            if unasked(variants, in: LyricsText.normalized(song.title)) { points -= 10 }
            if let known = lyrics[key(song)], known > 0 { points += Double(2 + min(known, 6) * 3) }
            // Tidy titles before "Artist Song" uploads.
            if parts.name.hasPrefix(artist + " ") { points -= 12 }
            return points
        }
        let points = songs.indices.map { score(songs[$0], $0) }
        return songs.indices.sorted { points[$0] == points[$1] ? $0 < $1 : points[$0] > points[$1] }.map { songs[$0] }
    }
}
