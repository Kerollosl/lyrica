import SwiftUI
import SwiftData

struct LibraryView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \StoredSong.lastViewed, order: .reverse) private var songs: [StoredSong]
    @State private var query = ""
    @State private var favoritesOnly = false
    @State private var error: String?
    @State private var pendingRemoval: StoredSong?

    private var filtered: [StoredSong] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return songs.filter { record in
            (!favoritesOnly || record.isFavorite) && (term.isEmpty || [record.title, record.artist, record.album].contains { $0.localizedStandardContains(term) })
        }
    }

    var body: some View {
        List {
            Section {
                Picker("Show songs", selection: $favoritesOnly) {
                    Text("Recent").tag(false)
                    Text("Favorites").tag(true)
                }
                .pickerStyle(.segmented)
                .padding(.vertical, 4)
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))

            if filtered.isEmpty {
                emptyState
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
            } else {
                Section {
                    ForEach(filtered) { record in
                        NavigationLink { ReaderView(song: record.song) } label: {
                            SongRow(song: record.song, offline: record.document != nil)
                        }
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            Button("Remove", role: .destructive) { pendingRemoval = record }
                        }
                    }
                    .listRowBackground(Color(uiColor: .secondarySystemGroupedBackground))
                } footer: {
                    if filtered.contains(where: { $0.document != nil }) { offlineExplanation }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Color(uiColor: .systemGroupedBackground))
        .navigationTitle("Library")
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Title, artist, or album")
        .confirmationDialog("Remove this song?", isPresented: Binding(get: { pendingRemoval != nil }, set: { if !$0 { pendingRemoval = nil } }), titleVisibility: .visible) {
            Button("Remove song", role: .destructive) {
                if let record = pendingRemoval { remove(record) }
                pendingRemoval = nil
            }
            Button("Cancel", role: .cancel) { pendingRemoval = nil }
        } message: {
            Text("Removes this song, its saved lyrics, and its translations from this iPhone.")
        }
        .alert("Storage issue", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: {
            Text(error ?? "")
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label(query.isEmpty ? (favoritesOnly ? "No favorites yet" : "No songs yet") : "No matching songs", systemImage: query.isEmpty ? (favoritesOnly ? "heart" : "clock") : "magnifyingglass")
        } description: {
            Text(query.isEmpty ? (favoritesOnly ? "Tap the heart in a song to add it to Favorites." : "Songs you open will appear here.") : "Try a different title, artist, or album.")
        }
        .padding(.vertical, 28)
    }

    private var offlineExplanation: some View {
        Text("\(Image(systemName: "arrow.down.circle.fill")) Offline songs keep their lyrics on this iPhone. The rest need a connection.")
            .font(.footnote)
            .foregroundStyle(LyricaStyle.secondary)
            .textCase(nil)
            .padding(.top, 4)
    }

    private func remove(_ record: StoredSong) {
        do { try LibraryStore(context: context).remove(record) }
        catch { self.error = error.localizedDescription }
    }
}
