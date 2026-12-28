# Lyrica Web

A complete static browser companion to the native iPhone app. No build, npm install, backend, authentication, API keys, or paid translation service is required.

## Run locally

From the repository root:

```sh
python3 -m http.server 4173 --directory web
```

Open **http://localhost:4173**. Alternatively, `cd web && npm run dev`. Use HTTP/HTTPS, not `file://`, because modules, IndexedDB, and service workers require an appropriate origin. Localhost is a secure context for supported browser APIs.

Click **Open example** to immediately test the aligned reader, Arabic RTL, line highlighting, font size, layout switching, and language selection in any modern browser. The demo is original fictional material with included example translations, clearly labeled in the interface. It is not a live translation result or commercial song.

For real music, search by song/artist/album or paste an Apple Music song URL. Select the recording, retrieve its LRCLIB lyrics, and choose a target language. Paste original lyrics when unavailable. The iTunes storefront defaults to US for text search and respects the URL storefront for links.

## Translation differences from iOS

The web app automatically translates **Spanish → English, Arabic → English, and French → English** on device. It prefers a previously downloaded local model; otherwise it uses the browser's built-in Translator API if the pair is supported. Safari and other browsers without that API use quantized OPUS-MT models in a dedicated WebAssembly worker. Apple Translation remains exclusive to the native app.

Choose the original language if automatic browser language detection is unavailable. On the first use of a language, select **Download & translate** after reviewing the download size. Each language needs approximately 110–120 MB of model/tokenizer files, plus a shared 23 MB runtime. Only the requested language is downloaded. Models are fetched from Hugging Face at pinned revisions; lyric text never leaves the device for translation. The engine is vendored with its notices, so runtime code is not imported from a third-party CDN.

The default **In context** style joins related source lines for translation, pairing the full original group (with its line breaks) beside the English phrase. Reader options offers **Line by line** for separate rows and **Retranslate** for older cached results. Rows appear progressively. Blank verses and source indices remain aligned; repeated phrases reuse a result. Long inputs use actual tokenizer budgets and sentence/clause/word boundaries, with truncation disabled. Existing model downloads are reused. See the [quality review and known failures](../docs/WEB_TRANSLATION_QUALITY.md). Cancellation terminates the worker, including an active model download. Only one language model is retained in memory. Changing languages releases the old worker.

Browser storage reuses downloaded models and the runtime; after a successful download they can work offline while storage is retained. Browser eviction, private mode, quota, and device memory limits can affect this. **Remove downloaded language models** in Settings removes both models and the shared runtime, keeping permitted saved translations. Lyric storage remains separately opt-in. Other language pairs can still use supported browser translation or pasted translations.

This is automatic, progressive translation rather than a guarantee of instant completion. Real OPUS-MT inference, model caching, offline reload, and deletion were verified in Linux Chromium with a phone-size viewport. **Actual iPhone Safari performance, memory limits, and embedded ChatGPT browser behavior remain unverified.** If an embedded browser cannot run the worker, open the Site directly in Safari. See [model details and verification](../docs/WEB_TRANSLATION.md).

Manual translations require one translated line per nonblank original line. Verse breaks are restored automatically. Changing original lyrics invalidates previous translations. Cached languages switch immediately without contacting a translation service.

## Storage and offline reading

IndexedDB stores metadata bookmarks, favorites, recent searches, and preferences on this browser. Original lyrics and translations are saved only after permitted-cache opt-in. The first favorite offers that opt-in once; later favorites are simply bookmarks. Turning caching off asks for confirmation, then clears existing content while retaining metadata. If the browser blocks IndexedDB (some private modes), Lyrica keeps working with session-only storage and says so. The app shell is cached by a service worker after the first online visit; API responses are never cached by the service worker, and API fetches use `cache: no-store`. Reopen saved songs through Library for offline reading. Artwork may be unavailable offline.

The web and iOS libraries are separate. There is no authentication or cloud sync. Browser storage can be cleared or evicted by the browser, so Settings can **export a library backup** (a JSON file) and import it again in any browser. Imports merge with the existing library and only bring in lyric text when offline storage is enabled. Remove individual songs or clear all library/history data in Settings. Browser language models are managed separately by the browser.

Every song has its own address (`#song/<id>`), so refresh keeps it open, browser Back returns to the list it came from, and Share or Copy link gives a link that opens the same recording elsewhere (its details are looked up from Apple; lyrics are retrieved again).

## Tests

```sh
node --test tests/web/*.test.mjs
# With the local server running and Playwright + Chromium installed:
python3 tests/web/browser.py
python3 tests/web/translation-browser.py
python3 tests/web/context-browser.py
# Optional real-model integration check (downloads approximately 350 MB):
python3 tests/web/models.py
```

Domain tests cover URL validation, recording matching/ambiguity, timestamps, line alignment, escaping, opt-in storage, and demo consistency. Browser tests mock external API responses to deterministically exercise search, retrieval, manual translation, highlights, RTL, cached language switching, favorites, persistence, deletion of cached content, dark mode, and mobile overflow. `browser.py` also covers song URLs (refresh, Back/Forward, unknown links), keyboard line navigation, selectable lyric text, copying, Hide translations, the one-time storage offer, confirmation before deleting lyrics, Undo, backup export/import, session-only storage, and caret stability while searching. Real iTunes and LRCLIB endpoints were separately checked for CORS support. Real model downloads are not simulated as proof of translation availability.

## Free hosting

The app can be hosted by any static HTTPS server. For GitHub Pages:

1. In **Settings → Pages**, select **GitHub Actions** as the source.
2. Run **Actions → Publish web app to GitHub Pages → Run workflow** on `main`.
3. Use the URL confirmed by the deployment, normally `https://kerollosl.github.io/lyrica/`.

The connected authoring credential could push code but GitHub returned HTTP 403 when enabling Pages. No live deployment is claimed until the workflow succeeds. Subsequent publications use the same manual workflow; no new PR is needed.

Lyrics and translations remain subject to their owners' rights. API access is not a license to store, publish, or redistribute material. See the repository README for attribution, licensing limitations, and privacy details.

## Interface and visual review

The interface uses system fonts, neutral light/dark surfaces, blue actions, and one list style with hairline separators in a single centred column. Navigation moves from a plain header to a phone tab bar, which hides while reading. Local SVG icons need no external service. The reader retains paired rows, independent RTL direction, keyboard focus, adjustable text, and a manual stacked layout. Lyric text is selectable; clicking a line highlights the pair, arrow keys (or J/K) move between lines, and Ctrl/⌘-C copies the focused pair. **Hide translations** turns the reader into a study aid: translations stay covered until a line is tapped. Reader options lead with text size, Hide translations, layout, copy, and share; translation style, Retranslate, and pasting text sit under **Fix lyrics or translation**. Favorites distinguish permitted offline content from metadata bookmarks.

See the [shared design system](../docs/DESIGN.md), [real screenshot matrix](../docs/web/screenshots/), and [updated MP4](../docs/lyrica-walkthrough.mp4). To regenerate the 24-screen matrix with a local server running:

```sh
python3 tests/web/capture.py --output /tmp/lyrica-redesign
```

Captures cover Search, Reader, Library, and Settings at 390, 768, and 1440px in light/dark appearance, using only original demo material. Mobile captures show the real viewport and fixed navigation.

## Shareable preview

`python3 scripts/preview/build.py <folder>` builds the same app for hosts that block outside requests, such as a sandboxed page. It swaps the two network modules for original fictional sample songs (`scripts/preview/samples.mjs`) and removes what a sandbox refuses. It stops with an error if the app changed in a way its patches no longer match.
