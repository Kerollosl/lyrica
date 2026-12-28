import SwiftUI
import SwiftData
import LyricaCore

/// The whole app starts here: the language to read in, one search field, and the songs already opened.
struct HomeView: View {
    @Environment(\.modelContext) private var context
    @Environment(AppSettings.self) private var settings
    @Environment(LanguageCatalog.self) private var languages
    @Query(sort: \StoredSong.lastViewed, order: .reverse) private var songs: [StoredSong]
    @State private var model = SearchViewModel()
    @State private var favoritesOnly = false
    @State private var storageError: String?
    @State private var opened: Song? = LaunchOptions.opensExample ? DemoContent.song : nil
    @State private var submittedQuery: String?
    @FocusState private var isSearching: Bool

    private var trimmedQuery: String { model.query.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        List {
            Group {
                headline
                searchField.padding(.bottom, trimmedQuery.isEmpty ? 6 : 14)
                if trimmedQuery.isEmpty { record }
            }
            .listRowSeparator(.hidden)
            .listRowBackground(LyricaStyle.hero)
            .listRowInsets(EdgeInsets(top: 6, leading: 20, bottom: 0, trailing: 20))
            Group {
                if !trimmedQuery.isEmpty { searchResults } else if !songs.isEmpty { yourSongs }
            }
            .listRowSeparator(.hidden)
            .listRowBackground(LyricaStyle.paper)
            .listRowInsets(EdgeInsets(top: 6, leading: 20, bottom: 6, trailing: 20))
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.immediately)
        .background { backdrop }
        .tint(LyricaStyle.accent)
        .navigationTitle("Lyrica")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(LyricaStyle.hero, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink { SettingsView() } label: {
                    Image(systemName: "gearshape").frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel("Settings")
            }
        }
        .navigationDestination(item: $opened) { ReaderView(song: $0) }
        // Results arrive shortly after typing pauses; Return skips the wait. Every keystroke cancels the wait
        // before it, so only the finished word becomes a request.
        .task(id: [trimmedQuery, submittedQuery]) {
            guard trimmedQuery != model.searchedTerm else { return }
            if !trimmedQuery.isEmpty && submittedQuery != trimmedQuery {
                try? await Task.sleep(for: .milliseconds(600))
            }
            guard !Task.isCancelled else { return }
            await model.search(immediately: true)
        }
        .task { try? LibraryStore(context: context).clearRecentSearches() }
        .storageAlert($storageError)
    }

    /// The hero's colour also fills the space shown when the list is pulled down, and the whole first visit.
    private var backdrop: some View {
        VStack(spacing: 0) {
            LyricaStyle.hero.frame(height: isFirstVisit ? nil : 240)
            if !isFirstVisit { LyricaStyle.paper }
        }
        .ignoresSafeArea()
    }

    private var isFirstVisit: Bool { songs.isEmpty && trimmedQuery.isEmpty }

    /// With songs to list, the record rises over their edge like a sun; on a first visit it has the screen.
    private var record: some View {
        Color.clear
            .aspectRatio(songs.isEmpty ? 1 / 1.25 : 1.55, contentMode: .fit)
            .overlay {
                GeometryReader { geometry in
                    // Alone, it is wider than the phone and runs off both sides.
                    let size = geometry.size.width * (songs.isEmpty ? 1.25 : 1)
                    RecordView(name: labelName)
                        .frame(width: size, height: size)
                        .offset(x: (geometry.size.width - size) / 2)
                }
            }
            .clipShape(Rectangle().inset(by: songs.isEmpty ? -200 : 0))
            .frame(maxWidth: songs.isEmpty ? 480 : 340)
            .frame(maxWidth: .infinity)
            .padding(.top, songs.isEmpty ? 24 : 10)
    }

    /// The record's label names the language in that language: Español, العربية.
    private var labelName: String {
        let id = settings.defaultLanguage
        let locale = Locale(identifier: id)
        guard let name = locale.localizedString(forLanguageCode: id) else { return ReaderLanguage(id: id).name }
        return name.capitalized(with: locale)
    }

    // MARK: Language and search

    /// The headline is the setting: tapping the sentence changes the language every song opens in.
    private var headline: some View {
        @Bindable var settings = settings
        return Menu {
            Picker("Read songs in", selection: $settings.defaultLanguage) {
                ForEach(languages.including(settings.defaultLanguage)) { Text($0.name).tag($0.id) }
            }
        } label: {
            (Text("Read songs in\n")
                + Text(ReaderLanguage(id: settings.defaultLanguage).name).underline()
                + Text(" \(Image(systemName: "chevron.down"))").font(.headline))
                .foregroundStyle(LyricaStyle.ink)
                .font(.system(.largeTitle, design: .rounded, weight: .heavy))
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Read songs in \(ReaderLanguage(id: settings.defaultLanguage).name)")
        .accessibilityHint("Changes the language songs are translated into")
    }

    private var searchField: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass").foregroundStyle(LyricaStyle.secondary).accessibilityHidden(true)
            TextField("Song, artist or Apple link", text: $model.query, prompt: Text("Song, artist or Apple link").foregroundStyle(LyricaStyle.secondary))
                .font(.title3)
                .focused($isSearching)
                .submitLabel(.search)
                .autocorrectionDisabled()
                .onSubmit { submittedQuery = trimmedQuery }
                .accessibilityLabel("Search for a song, an artist, or an Apple Music link")
            if !model.query.isEmpty {
                Button { model.query = ""; isSearching = true } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(LyricaStyle.secondary)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear search")
            }
        }
        .padding(.leading, 18).padding(.trailing, model.query.isEmpty ? 18 : 6)
        .frame(minHeight: 54)
        .background(LyricaStyle.raised, in: Capsule())
        .contentShape(Capsule())
        .onTapGesture { isSearching = true }
    }

    // MARK: Songs

    @ViewBuilder
    private var yourSongs: some View {
        let favorites = songs.filter(\.isFavorite)
        // A filter appears only when there is something to filter.
        let filters = !favorites.isEmpty && favorites.count < songs.count
        heading("Your songs")
        if filters {
            Picker("Show", selection: $favoritesOnly) {
                Text("All").tag(false)
                Text("Favorites").tag(true)
            }
            .pickerStyle(.segmented)
        }
        ForEach(filters && favoritesOnly ? favorites : songs) { savedRow($0) }
    }

    @ViewBuilder
    private var searchResults: some View {
        let saved = matches
        let savedIDs = Set(saved.map(\.id))
        let found = model.results.filter { !savedIDs.contains($0.id) }
        if !saved.isEmpty {
            heading("Your songs")
            ForEach(saved) { savedRow($0) }
        }
        if model.isLoading || model.searchedTerm != trimmedQuery {
            SongLoadingRows().accessibilityElement().accessibilityLabel("Finding your song")
        } else if let error = model.error {
            VStack(alignment: .leading, spacing: 8) {
                Text(error).foregroundStyle(LyricaStyle.secondary)
                Button("Try again") { Task { await model.search(immediately: true) } }
                    .buttonStyle(.plain).foregroundStyle(LyricaStyle.accent)
                    .frame(minHeight: 44)
            }
            .padding(.top, 12)
        } else if found.isEmpty {
            if saved.isEmpty {
                ContentUnavailableView("No songs found", systemImage: "magnifyingglass", description: Text("Check the spelling, or paste a song link from Apple Music."))
            }
        } else {
            if !saved.isEmpty { heading("More songs") }
            ForEach(found) { song in
                songButton(song) { SongRow(song: song, detail: detail(for: song, among: found)) }
            }
        }
    }

    /// Songs already opened that match what is being typed.
    private var matches: [StoredSong] {
        guard trimmedQuery.count > 1 else { return [] }
        return Array(songs.filter { record in
            [record.title, record.artist, record.album].contains { $0.localizedStandardContains(trimmedQuery) }
        }.prefix(3))
    }

    /// Only when title and artist repeat do the album and length earn a line.
    private func detail(for song: Song, among found: [Song]) -> String? {
        let twins = found.filter { $0.title.localizedCaseInsensitiveCompare(song.title) == .orderedSame && $0.artist.localizedCaseInsensitiveCompare(song.artist) == .orderedSame }
        guard twins.count > 1 else { return nil }
        let length = song.duration > 0 ? Duration.seconds(song.duration).formatted(.time(pattern: .minuteSecond)) : ""
        return [song.album, length].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func heading(_ title: String) -> some View {
        Text(title).font(.title2.weight(.heavy)).foregroundStyle(LyricaStyle.ink)
            .padding(.top, 16)
            .accessibilityAddTraits(.isHeader)
    }

    private func savedRow(_ record: StoredSong) -> some View {
        songButton(record.song) { SongRow(song: record.song, favorite: record.isFavorite) }
            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                Button("Remove", systemImage: "trash", role: .destructive) { remove(record) }
            }
            .contextMenu {
                Button(record.isFavorite ? "Remove favorite" : "Add favorite", systemImage: record.isFavorite ? "heart.slash" : "heart") { favorite(record) }
                Button("Remove song", systemImage: "trash", role: .destructive) { remove(record) }
            }
    }

    /// A row that opens a song, without the chevron a list would add to every line.
    private func songButton(_ song: Song, label: () -> SongRow) -> some View {
        Button { opened = song } label: { label().contentShape(Rectangle()) }
            .buttonStyle(.plain)
    }

    private func favorite(_ record: StoredSong) {
        do {
            record.isFavorite.toggle()
            try context.save()
        }
        catch { storageError = error.localizedDescription }
    }

    private func remove(_ record: StoredSong) {
        do { try LibraryStore(context: context).remove(record) }
        catch { storageError = error.localizedDescription }
    }
}
