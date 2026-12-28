# Lyrica interface

Lyrica is a lyrics reader. There are two places: home, where a song is found, and the reader, where it is read. Every choice is made once, every state has one main action, and anything rarely needed sits one tap deeper. White space separates things; boxes don’t.

## Typography and layout

The web app uses the platform font stack: `-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `system-ui`, and sans-serif. It loads no custom font. The Lyrica wordmark uses the same family as the controls. iPhone uses standard SwiftUI text styles, SF Symbols, Dynamic Type, and native List/Form layouts.

The home headline is the largest text (44px on wide screens, 28–36px on phones). Song titles in the reader are 30px (24px on phones), section headings 21px, and interface text 15–17px. Interface sizes are written in `rem` so browser and system text-size settings apply; lyrics use the reader’s own adjustable size. The original is semibold and its translation is regular and grey, everywhere, so the two languages separate at a glance.

Home and Settings share one centred 640px column; the reader uses 840px so two languages fit side by side. Gutters are 32px, 20px on phones. Radii: 10px (artwork), 14px (rows, dialog fields), 20px (menus, dialogs, sheets), and full pills (search, buttons, chips). Touch targets are 44px/pt or larger.

A song is two lines, title and artist. Album and length appear only when two recordings share both. A filled heart marks a favorite; nothing else decorates a row. Only menus, sheets, and dialogs cast a shadow.

## Color and surfaces

The web tokens in `web/style.css` are:

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | `#FFFFFF` | `#0B0B0D` |
| Menus, dialogs | `#FFFFFF` | `#1C1C1E` |
| Field | `#F2F2F5` | `#1C1C1E` |
| Primary text | `#1D1D1F` | `#F5F5F7` |
| Secondary text | `#64646A` | `#A6A6AC` |
| Divider | `#E9E9ED` | `#28282B` |
| Accent | `#0066CC` | `#64A8FF` |
| Selected lyric row | `#EDF5FF` | `#14263D` |
| Filled action (white text) | `#0066CC` | `#0066CC` |
| Selected segment | `#FFFFFF` | `#48484A` |
| Switch off | `#8A8A8E` | `#7C7C80` |

Native views use system background, field, and separator colors, the `SecondaryInk` asset for secondary text (the system secondary label is dimmer than the web’s 4.5:1 token), and the `AccentColor` / `AccentInk` assets: the accent supplies the same blue pair as the web app, and filled actions use `AccentInk` for their label so contrast holds in dark mode. Use color for actions, selection, and meaningful status. Artwork supplies the recording’s identity; it is not a reason to tint the interface.

## Motion

Motion is brief and confirms an action: buttons sink to 0.97 when pressed, switches and the favorite heart spring, and pages, menus and dialogs rise about 10px as they arrive. Re-rendering the same page does not replay it. On iPhone, `LyricaStyle.spring` does the same job, and favorites and line selection give haptics. Reduced motion removes travel, scale and springs on both platforms.

## Screens

- **Home:** one sentence, “Read songs in English”, is both the headline and the language setting; the reader shows and changes the same choice. Below it is one search field that looks up new songs and finds ones already opened. Below that, Your songs. A first visit shows two lines of the example with their translation instead of explaining the app. A filter for favorites appears only when some songs are favorites and some aren’t. Searching an artist by name offers to keep that artist here (web). Do not invent recommendations or trending songs.
- **Reader:** Back, Favorite, and Options; title and artist; “Spanish → English”, where only the reading language is a menu; then the lyrics. When a translation needs a download there is one button, “Translate to English”, with its cost underneath. If a browser can’t translate into the chosen language but can into English, that is the button. A song already in the reading language shows the original alone.
- **Options:** text size, Hide translation, copy, share, more by this artist (web). “Something wrong?” holds the song’s language, translating again or line by line (web), and pasting text. On phones the web menu is a bottom sheet; on iPhone it is a native menu.
- **Study:** Hide translation covers each translation until its line is tapped. The same rows, the same highlight.
- **Addresses (web):** every song has a `#song/<id>` URL. Refresh keeps it open, Back returns to the list position it was opened from, and Share reuses the same address. The former `#library` address opens home.
- **Adaptive reader:** below 600px/pt the translation sits under its line; above, beside it. Original stays physically left in columns; each cell controls its own text direction.
- **Settings:** appearance, text size with a live sample, Read offline (its terms are written under the switch), backup (web), and Delete all songs. Privacy, rights, and support sit under About & privacy.

There is no tab bar. Rerendering web controls preserves keyboard focus and open disclosures.

## States and accessibility

Keep loading, empty, error, unsupported-language, and model-download states explicit and recoverable: each has one main button. Routine success (“Translated on your device”) is announced to screen readers but not displayed. Browser translator and language-detector checks time out after three seconds instead of freezing the reader. When detection fails, the status offers to choose the language; Arabic, Hebrew, Korean, Japanese, Chinese, and Hindi are recognised from their script. If the browser blocks storage, the app keeps working for the session and says so. Loading placeholders follow the content’s dimensions. Manual translation explains the expected line count and provides an optional expandable original. Protect unsaved manual edits and return focus to the opener after a dialog. A favorite is one tap and never opens a dialog. Turning Read offline off, and deleting all songs, ask first. Keep transitions short and respect reduced-motion preferences. Preserve keyboard focus, skip navigation, normal browser zoom, wrapped text, independent RTL direction, and native accessibility labels. Lyrics are one Tab stop: arrow keys or J/K move the highlighted line, Space/Enter toggles it, Escape clears it. Typing in the search field updates only the results, so the caret and IME composition are never disturbed. Short status messages go through one persistent screen-reader announcer.

Lyrics storage remains opt-in. Cosmetic changes must not change API behavior, local schemas, cache permission, attribution, or rights explanations.

## Verification and captures

`tests/web/browser.py` exercises reading, storage, search, failure states, keyboard behavior, dialog drafts, focus restoration, long wrapped text, Arabic, both appearances, and responsive layouts. It also covers song URLs, keyboard line navigation, selectable text, copying, study mode, storage safety, Undo, backup, session-only storage, and caret stability. `tests/web/capture.py` records the first visit, reader, options, songs, and Settings at 390, 768, and 1440px in both themes using only the original demo. Phone captures show the viewport; larger captures include full content. See the [comprehensive UI audit](UI_AUDIT.md) for the review findings and limits.

Native CI builds device and simulator paths, runs core and persistence/view-model tests, and captures light/dark Search screens. Debug builds accept `-LyricaOpenExample` to open the example reader for simulator captures. A simulator capture does not verify physical-device translation or accessibility. Actual model downloads, translation quality, VoiceOver, and device-specific behavior remain part of the device acceptance checks. Consult the workflow results and `docs/VALIDATION.md` for the status of a particular revision.
