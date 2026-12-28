import SwiftUI
import SwiftData
@preconcurrency import Translation
import LyricaCore

struct ReaderView: View {
    @Environment(\.modelContext) private var context
    @Environment(AppSettings.self) private var settings
    @Environment(LanguageCatalog.self) private var languages
    @Environment(\.dynamicTypeSize) private var dynamicType
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: ReaderViewModel
    @State private var showsManual = false
    @State private var retry = 0
    @State private var revealed: Set<Int> = []
    @State private var color: SongColor
    @ScaledMetric(relativeTo: .body) private var scaledSize: CGFloat = 18
    @ScaledMetric(relativeTo: .body) private var verseGap: CGFloat = 22

    init(song: Song) {
        _model = State(initialValue: ReaderViewModel.make(for: song))
        _color = State(initialValue: SongColor(song: song))
    }

    private var store: LibraryStore { LibraryStore(context: context) }
    private var translationIdentity: String {
        [model.document?.text ?? "", model.sourceOverride, model.targetLanguage, String(retry)].joined(separator: "\u{0}")
    }

    var body: some View {
        GeometryReader { geometry in
            // Two columns need room: phones stack in portrait and sit side by side in landscape.
            let stacked = geometry.size.width < 600 || dynamicType.isAccessibilitySize
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    VStack(alignment: .leading, spacing: 6) {
                        songHeader
                        languageMenu
                    }
                    .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 8)
                    .background(color.band)
                    readerContent(stacked: stacked).padding(.horizontal, 8).padding(.top, 14)
                }
                // Colour, not paper, shows when the page is pulled past its top.
                .background(alignment: .top) { color.band.frame(height: 1000).offset(y: -1000) }
            }
            .background(LyricaStyle.paper)
        }
        .tint(LyricaStyle.accent)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(color.band, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { model.toggleFavorite(store: store) } label: {
                    Image(systemName: model.isFavorite ? "heart.fill" : "heart")
                        .contentTransition(.symbolEffect(.replace))
                        .symbolEffect(.bounce, value: reduceMotion ? false : model.isFavorite)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .sensoryFeedback(.success, trigger: model.isFavorite) { _, isFavorite in isFavorite }
                .accessibilityLabel("Favorite")
                .accessibilityAddTraits(model.isFavorite ? .isSelected : [])
                optionsMenu
            }
        }
        .task { await model.load(store: store, settings: settings) }
        .task {
            guard let url = model.song.artworkURL, let found = await SongColor.artwork(at: url) else { return }
            withAnimation(LyricaStyle.motion(.easeOut(duration: 0.4), reduce: reduceMotion)) { color = found }
        }
        .task(id: translationIdentity) {
            revealed = []
            await model.prepareTranslation(store: store, settings: settings)
        }
        .background {
            if let request = model.request {
                TranslationWorker(request: request) { session in
                    await model.translate(using: session, request: request, store: store, settings: settings)
                }.id(request.id)
            }
        }
        .sheet(isPresented: $showsManual) {
            ManualLyricsView(initialText: model.document?.text ?? "") { text in
                model.useManual(text, store: store, settings: settings)
            }
        }
        .storageAlert($model.storageError)
    }

    @ViewBuilder
    private func readerContent(stacked: Bool) -> some View {
        if model.isLoading {
            VStack(alignment: .leading, spacing: 22) {
                HStack(spacing: 10) {
                    ProgressView().tint(LyricaStyle.accent)
                    Text("Finding lyrics…").font(.subheadline).foregroundStyle(LyricaStyle.secondary)
                }
                ForEach(0..<4) { index in
                    HStack(spacing: 24) {
                        RoundedRectangle(cornerRadius: 4).fill(LyricaStyle.field).frame(height: 13)
                        RoundedRectangle(cornerRadius: 4).fill(LyricaStyle.field).frame(height: 13)
                    }
                    .padding(.trailing, index.isMultiple(of: 2) ? 10 : 38)
                    .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 8).padding(.vertical, 18)
        } else if let error = model.lyricsError {
            VStack(alignment: .leading, spacing: 16) {
                Text(error).foregroundStyle(LyricaStyle.secondary)
                Button { Task { await model.load(store: store, settings: settings) } } label: {
                    Text("Try again").frame(maxWidth: .infinity)
                }
                .buttonStyle(ProminentActionStyle())
                Button("Paste lyrics") { showsManual = true }
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .padding(.horizontal, 12).padding(.vertical, 12)
        }
        if let document = model.document {
            if let message = model.translationMessage { translationNotice(message) }
            ForEach(model.presentation.lines) { line in
                lyricRow(line: line, stacked: stacked)
            }
            VStack(alignment: .leading, spacing: 12) {
                Text(model.isDemo ? DemoContent.attribution : document.attribution)
                if document.source == .lrclib && !model.isDemo {
                    Link("Lyrics from LRCLIB", destination: URL(string: "https://lrclib.net")!)
                        .frame(minHeight: 44, alignment: .leading)
                }
                if let url = model.song.appleMusicURL {
                    Link(destination: url) {
                        Label("View in Apple Music", systemImage: "arrow.up.right")
                    }
                    .frame(minHeight: 44, alignment: .leading)
                }
                Text("Machine translations may miss poetry, slang, or context.")
            }
            .font(.caption).foregroundStyle(LyricaStyle.secondary)
            .padding(.horizontal, 12).padding(.top, 32).padding(.bottom, 32)
        }
    }

    /// Progress on one line; anything the reader has to act on gets one button.
    private func translationNotice(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                if model.isTranslating { ProgressView() }
                Text(message).foregroundStyle(LyricaStyle.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !model.isTranslating && model.translated.isEmpty && !model.isAlreadyInTarget {
                Button { retry += 1 } label: { Text("Try again").frame(maxWidth: .infinity) }
                    .buttonStyle(ProminentActionStyle())
            }
        }
        .padding(.horizontal, 12).padding(.top, 4).padding(.bottom, 16)
    }

    private var songHeader: some View {
        HStack(alignment: .center, spacing: 16) {
            SleeveView(song: model.song, color: color, isTurning: model.isLoading || model.isTranslating)
            VStack(alignment: .leading, spacing: 4) {
                Text(model.song.title).font(.title2.weight(.heavy)).foregroundStyle(LyricaStyle.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Text(model.song.artist).font(.body).foregroundStyle(LyricaStyle.ink.opacity(0.8))
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }

    private func lyricRow(line: ReaderLine, stacked: Bool) -> some View {
        let index = line.index
        let original = line.text
        let selected = model.presentation.selectedLineID == line.id
        let translation = model.translated.indices.contains(index) ? model.translated[index] : ""
        let hasTranslation = !translation.isEmpty
        let concealed = settings.hideTranslations && hasTranslation && !selected && !revealed.contains(index)
        return Group {
            if original.isEmpty {
                // Verse breaks scale with the reading size so stanzas stay distinct at large text.
                Color.clear.frame(height: verseGap * settings.fontSize / 18).accessibilityHidden(true)
            } else {
                Group {
                    if stacked {
                        VStack(alignment: .leading, spacing: 2) {
                            // Stacked pairs need a clearer difference than side-by-side columns do.
                            lyricText(original, language: model.sourceLanguage, translated: false, weight: .semibold)
                            if hasTranslation { translationText(translation, concealed: concealed) }
                        }
                    } else {
                        HStack(alignment: .top, spacing: 24) {
                            lyricText(original, language: model.sourceLanguage, translated: false, weight: .semibold)
                            // Keep the original in its column while translations arrive.
                            if hasTranslation { translationText(translation, concealed: concealed) }
                            else { Color.clear.frame(maxWidth: .infinity, maxHeight: 1) }
                        }
                        .environment(\.layoutDirection, .leftToRight)
                    }
                }
                .padding(.vertical, 7).padding(.horizontal, 12)
                .frame(minHeight: 44)
                .background(selected ? color.band.opacity(0.5) : .clear, in: RoundedRectangle(cornerRadius: LyricaStyle.rowRadius, style: .continuous))
                .sensoryFeedback(.selection, trigger: selected) { _, isSelected in isSelected }
                .contentShape(Rectangle())
                // A tap highlights the pair; a long press still selects text for Copy, Look Up and Translate.
                .onTapGesture { toggle(line) }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(spokenLabel(original: original, translation: translation, concealed: concealed))
                .accessibilityHint(settings.hideTranslations ? "Reveals and highlights the translation" : "Highlights the original and translation")
                .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
                .accessibilityAction { toggle(line) }
            }
        }
    }

    /// VoiceOver reads each part in its own language rather than the device voice.
    private func spokenLabel(original: String, translation: String, concealed: Bool) -> Text {
        var label = AttributedString(original)
        if let source = model.sourceLanguage { label.languageIdentifier = source }
        var rest: AttributedString
        if translation.isEmpty {
            rest = AttributedString(". Translation pending")
        } else if concealed {
            rest = AttributedString(". Translation hidden")
        } else {
            rest = AttributedString(". " + translation)
            rest.languageIdentifier = model.targetLanguage
        }
        return Text(label + rest)
    }

    private func toggle(_ line: ReaderLine) {
        withAnimation(LyricaStyle.motion(LyricaStyle.spring, reduce: reduceMotion)) {
            if settings.hideTranslations {
                if revealed.contains(line.index) { revealed.remove(line.index) } else { revealed.insert(line.index) }
            }
            model.toggleLine(line.id)
        }
    }

    private func translationText(_ text: String, concealed: Bool) -> some View {
        lyricText(text, language: model.targetLanguage, translated: true)
            .redacted(reason: concealed ? .placeholder : [])
            .accessibilityHidden(concealed)
    }

    private func lyricText(_ text: String, language: String?, translated: Bool, weight: Font.Weight = .regular) -> some View {
        let rtl = language.map { ReaderLanguage(id: $0).isRTL } ?? false
        return Text(text)
            .font(.system(size: scaledSize * settings.fontSize / 18, weight: weight))
            .foregroundStyle(translated ? LyricaStyle.secondary : LyricaStyle.ink)
            .lineSpacing(3)
            .textSelection(.enabled)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
            .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
            .environment(\.locale, Locale(identifier: language ?? Locale.current.identifier))
    }

    /// "Spanish → English": what the song is in, and the language it is read in. The same choice as the home screen's.
    private var languageMenu: some View {
        let target = ReaderLanguage(id: model.targetLanguage).name
        let source = model.sourceLanguage.map { ReaderLanguage(id: $0).name }
        return Menu {
            Picker("Read in", selection: Binding(get: { model.targetLanguage }, set: { model.targetLanguage = $0; settings.defaultLanguage = $0 })) {
                ForEach(languages.including(model.targetLanguage)) { Text($0.name).tag($0.id) }
            }
        } label: {
            (Text(source.map { "\($0) → " } ?? "Translate into ")
                + Text(target).fontWeight(.bold).underline()
                + Text(" \(Image(systemName: "chevron.down"))").font(.caption.weight(.semibold)))
                .foregroundStyle(LyricaStyle.ink)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(source.map { "Translated from \($0) into \(target)" } ?? "Translate into \(target)")
        .accessibilityHint("Changes the language you read in")
    }

    /// Original lines paired with their translations, separated by verse.
    private var copyText: String {
        guard let document = model.document else { return "" }
        let lines = document.lines.enumerated().map { index, line -> String in
            guard !line.isEmpty else { return "" }
            let translation = model.translated.indices.contains(index) ? model.translated[index] : ""
            return translation.isEmpty || translation == line ? line : line + "\n" + translation
        }
        return lines.joined(separator: "\n") + "\n\n" + model.song.title + " · " + model.song.artist
    }

    private var optionsMenu: some View {
        @Bindable var settings = settings
        return Menu {
            ControlGroup {
                Button("Smaller", systemImage: "textformat.size.smaller") { settings.fontSize = max(14, settings.fontSize - 2) }
                Button("Larger", systemImage: "textformat.size.larger") { settings.fontSize = min(30, settings.fontSize + 2) }
            }
            .menuActionDismissBehavior(.disabled)
            Toggle("Hide translation", systemImage: "eye.slash", isOn: $settings.hideTranslations)
            Section {
                if model.document != nil {
                    Button("Copy lyrics", systemImage: "doc.on.doc") { UIPasteboard.general.string = copyText }
                }
                if let url = model.song.appleMusicURL {
                    ShareLink("Share song", item: url, subject: Text(model.song.title), message: Text("\(model.song.title) · \(model.song.artist)"))
                }
            }
            Menu("Something wrong?", systemImage: "exclamationmark.circle") {
                Picker("Song language", selection: $model.sourceOverride) {
                    Text("Automatic").tag("auto")
                    ForEach(languages.including(model.sourceLanguage ?? "es")) { Text($0.name).tag($0.id) }
                }
                .pickerStyle(.menu)
                Button("Paste the right lyrics", systemImage: "text.badge.plus") { showsManual = true }
            }
        } label: {
            Image(systemName: "ellipsis").frame(minWidth: 44, minHeight: 44)
        }
        .accessibilityLabel("Options")
    }
}

private struct TranslationWorker: View {
    let request: TranslationRequest
    let action: (TranslationSession) async -> Void
    var body: some View {
        Color.clear.frame(width: 0, height: 0)
            .translationTask(source: request.source.map { Locale.Language(identifier: $0) }, target: Locale.Language(identifier: request.target)) { session in
                await action(session)
            }
    }
}

struct ManualLyricsView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var text: String
    @State private var confirmsDiscard = false
    @FocusState private var isEditing: Bool
    private let initialText: String
    let save: (String) -> Void

    // Text is an intentional one-time editing seed for this sheet.
    init(initialText: String, save: @escaping (String) -> Void) {
        self.initialText = initialText
        _text = State(initialValue: initialText)
        self.save = save
    }

    private var hasChanges: Bool { text != initialText }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextEditor(text: $text)
                        .font(.body)
                        .frame(minHeight: 240)
                        .focused($isEditing)
                        .accessibilityLabel("Original lyrics")
                } header: {
                    Text("Original lyrics")
                } footer: {
                    Text("Paste lyrics you’re permitted to use. Keep a line break between each lyric and a blank line between verses. They’re saved only if Read offline is on.")
                }
            }
            .tint(LyricaStyle.accent)
            .navigationTitle("Paste lyrics").navigationBarTitleDisplayMode(.inline)
            .interactiveDismissDisabled(hasChanges)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        if hasChanges { confirmsDiscard = true } else { dismiss() }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Use lyrics") { save(text); dismiss() }
                        .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") { isEditing = false }
                }
            }
            .confirmationDialog("Discard your changes?", isPresented: $confirmsDiscard, titleVisibility: .visible) {
                Button("Discard changes", role: .destructive) { dismiss() }
                Button("Keep editing", role: .cancel) { }
            }
        }
    }
}
