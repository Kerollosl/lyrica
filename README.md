# Lyrica

Read any song in your language. Find a song by name or Apple Music link, and Lyrica shows its lyrics next to a translation made on your own device. No account, subscription, API key or server, and no music playback.

<p><img src="docs/web/screenshots/home-light-390.png" width="24%" alt="Home on a first visit: Read songs in English, one search field, and a record" /> <img src="docs/web/screenshots/reader-light-390.png" width="24%" alt="Reader: each lyric line with its translation under it" /> <img src="docs/web/screenshots/songs-dark-390.png" width="24%" alt="Home in dark mode with a song in Your songs" /> <img src="docs/web/screenshots/reader-dark-390.png" width="24%" alt="Reader in dark mode" /></p>

There are two apps in this repository, with the same shape and look:

| | iPhone app | Web app |
| --- | --- | --- |
| Code | [`Lyrica/`](Lyrica) and [`Sources/LyricaCore/`](Sources/LyricaCore) | [`web/`](web/README.md) |
| Built with | SwiftUI, SwiftData, iOS 18+ | Plain JavaScript modules, no build step |
| Translation | Apple Translation, in the languages the iPhone supports | Spanish, Arabic and French to English through downloaded models; other pairs where the browser has its own translator |
| Run it | Xcode 16, on your own iPhone | `python3 -m http.server 4173 --directory web`, then open http://localhost:4173 |

Neither app is published: there is no App Store release and no public website.

## What it does

- **Finds the song.** Type a song, an artist, or both, in any order and with small typos, or paste an Apple Music link: a song, an album, or a message with a link in it. Results come from Apple’s catalog and from LRCLIB’s, so songs Apple’s search misses still turn up. Versions that have lyrics come first.
- **Finds the lyrics.** Lyrics come from [LRCLIB](https://lrclib.net). Matching allows for “feat.” credits, remaster and live labels, other spellings and other alphabets, and checks length and artist so a different song isn’t shown by mistake. If nothing matches, you can paste lyrics.
- **Translates on your device.** Lyrics are never sent anywhere to be translated.
- **Reads comfortably.** Each line sits with its translation, below it on phones and beside it on wide screens. Tap a line to highlight the pair. Text size, light and dark, and right-to-left languages are supported.
- **Helps you study.** Hide translation covers each line until you tap it.
- **Keeps your songs.** Songs you open and favorites are listed on the home screen. Read offline, off by default, also keeps their lyrics. The web app can back up and restore them.
- **Has some fun with it.** The record on the home screen shows the language you read in and turns over when you change it. Give it a spin. Each song’s page takes its colour from its cover.

[Design system](docs/DESIGN.md) · [UI history](docs/UI_AUDIT.md) · [All web screenshots](docs/web/screenshots/) · [Device checklist](docs/DEVICE_TESTING.md) · [Web translation](docs/WEB_TRANSLATION.md)

The screenshots are the web app, showing an original song written for its tests.

## Install and run

You need a Mac with **Xcode 16 or later**, an **iOS 18+ iPhone**, and an Apple ID for personal device signing. The repository includes a complete Xcode project; no project generator, CocoaPods, API key, server, or third-party Swift package is needed.

```sh
git clone https://github.com/Kerollosl/lyrica.git
cd lyrica
open Lyrica.xcodeproj
```

1. Select the **Lyrica** scheme.
2. In **Signing & Capabilities**, choose your development team. If needed, use your own unique bundle identifier.
3. Select your connected iPhone and run.
4. Search for a song, or paste its Apple Music link into the search field.
5. Open it. Lyrica retrieves the lyrics and translates them into the language at the top of the home screen.
6. Accept Apple’s language-model download prompt if required. Switch languages in the reader, highlight a line, or save the song.
7. To read lyrics offline, turn on **Read offline** in Settings, only for material you are permitted to store. First translate each language you want available offline.

A free Apple ID can install a development build on your own device, subject to Apple’s personal-team provisioning restrictions and periodic re-signing (typically every seven days). App Store/TestFlight distribution requires the usual Apple Developer Program membership; Lyrica itself has no recurring service costs.

### Translation and device requirements

Apple Translation is system-provided. **Test actual translation on a physical supported iPhone**; simulator translation/model installation is not a reliable acceptance environment. Language support varies with OS, device, and installed models. The app checks the requested language pair and explains unsupported combinations. A supported but uninstalled pair may require a one-time download and consent through Apple’s UI. After models are installed, translation runs on device. Model downloads need an internet connection and storage.

Short or multilingual lyrics may be detected incorrectly; select the source language manually. Machine translations may lose rhyme, idioms, context, or meaning. Line-by-line translation preserves reading alignment but gives the translator less surrounding context than a whole verse. There is no guarantee that any particular song, language pair, or recording is available.

## Build and test

The pure-Foundation `LyricaCore` package contains networking, link parsing, song and lyrics matching, lyric cleanup, and song colours. The app target contains SwiftUI, SwiftData, and Apple Translation integration.

```sh
# Core logic and mocked networking tests (Swift 6 toolchain / Xcode 16+).
swift test

# Apple SDK compile check without device signing.
xcodebuild build \
  -project Lyrica.xcodeproj \
  -scheme Lyrica \
  -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO

# Native SwiftData tests; substitute an installed simulator name.
xcodebuild test \
  -project Lyrica.xcodeproj \
  -scheme Lyrica \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  CODE_SIGNING_ALLOWED=NO
```

The GitHub Actions workflow runs core tests, compiles the iOS app, and runs native persistence tests on macOS with an available iPhone simulator. Web tests are described in [`web/README.md`](web/README.md#tests).

### Verification

The iPhone app is compiled and tested in GitHub’s macOS CI, and the web app is tested in a real browser at phone, tablet and desktop sizes. See the [workflow results](https://github.com/Kerollosl/lyrica/actions).

Real-device Translation downloads, translation quality, VoiceOver, and device-specific behavior remain part of the [device acceptance checklist](docs/DEVICE_TESTING.md).

## Architecture

```text
Lyrica/
  LyricaApp.swift       App lifecycle and shared environment
  Models/              App preferences, and the test song
  Persistence/         SwiftData models and local repository
  Translation/         System language catalog and detection
  ViewModels/          Search and reader state, cancellation, cache orchestration
  Views/               Home, record, bilingual reader, settings, reusable components
  Assets.xcassets/     Original icon and accent color
Sources/LyricaCore/    Portable domain models, URLSession clients, matching and parsing
Tests/LyricaCoreTests/ Pure logic and mocked HTTP coverage
LyricaTests/           Storage and view-model tests
web/                   The web app
tests/web/             Its unit and browser tests
```

MVVM keeps rendering separate from request/state orchestration. Network clients use `URLSession`, typed errors, bounded requests, and async cancellation. Searches run shortly after typing pauses, and a newer search replaces an older one. A search asks Apple and LRCLIB at the same time and merges the answers; a song only LRCLIB knows has a negative ID, its LRCLIB record number. Requests share a pacer that allows a short burst and spaces them after that. Apple answers 403, not 429, when it is asked too often, and both start a cooldown. Translation work is bound to the SwiftUI Translation session lifecycle; indexed responses preserve alignment even if a batch returns out of order. Local translations are keyed to the source text and source/target languages so editing the lyrics cannot reuse an unrelated result.

The Xcode project uses Xcode 16 filesystem-synchronized groups: adding a Swift file under `Lyrica/` or `LyricaTests/` includes it in the corresponding target automatically. The only package dependency is this repository’s local `LyricaCore` package.

## Lyrics, licensing, and attribution

**Availability is not permission.** LRCLIB is a community lyrics database; its API response does not grant copyright or redistribution rights. Song lyrics, translations, artwork, and metadata may be protected by their respective owners’ rights. Users must comply with the law, the source services’ terms, and rights applicable to their use and location.

Lyrica retrieves lyrics only from the public **[LRCLIB API](https://lrclib.net/docs)**. It does not scrape lyric websites, bypass access restrictions, bundle commercial lyrics, upload pasted text, or publish a lyric database. Manual input is for material you are authorized to use. Automatic translation does not create a license to reproduce or distribute protected lyrics or derivative translations.

Local storage of original lyrics and translations is **off until the user opts in for permitted material**. Metadata history can be kept without storing lyric text. Favorites alone do not imply that every lyric is available offline; offline reading requires an allowed local copy. Settings can clear lyric/translation caches or remove all library/history data. Turning off offline storage removes existing saved lyrics and translations while retaining metadata bookmarks. Saved copies may remain subject to rights restrictions.

Song search and artwork are supplied by the **[iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/)**. Apple and LRCLIB are independent services; Lyrica is not affiliated with or endorsed by them. Their availability, access policies, and rate limits can change. API clients avoid background crawling and surface rate-limit failures so users can retry later.

There is no music playback, lyric-to-audio synchronization, paid AI service, or unlimited-content guarantee.

## Privacy and offline behavior

What you search for is sent directly to Apple and to LRCLIB, along with the song details needed to find lyrics. Those services receive ordinary network connection information, such as the IP address. Artwork is loaded from Apple’s supplied artwork URLs. There is no analytics, advertising SDK, authentication, app-operated server, or cloud sync.

Lyrics translation uses Apple’s system framework. Apple may download translation models with the user’s consent. Preferences and permitted saved content are stored in the app’s local sandbox with SwiftData/UserDefaults. OS-managed backups may include app data according to the user’s system settings. Cache deletion in Lyrica does not manage Apple’s system language-model downloads.

Search and retrieving new lyrics require a connection. Previously saved lyric/translation pairs can be read offline without a network request; metadata-only history needs retrieval again. Removing the app removes its local sandbox, subject to normal OS backup behavior.

## Development notes

- `docs/previews/` (early design sketches) and `docs/ios/` (iPhone captures) show older designs. The iOS workflow uploads current iPhone screens with each run.
- `scripts/generate_previews.py` regenerates the icon and design previews with Python 3, Pillow, and the open-source P052 font available on the authoring system; it is not needed to build the app.
- No signing certificates, provisioning profiles, secrets, or API tokens belong in this repository.
- The repository’s source-code availability does not convey rights in third-party lyrics, translations, album art, or trademarks. No open-source license has been selected on behalf of the repository owner.
