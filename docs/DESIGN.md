# Lyrica interface

Lyrica is a lyrics reader. There are two places: home, where a song is found, and the reader, where it is read. Every choice is made once, every state has one main action, and anything rarely needed sits one tap deeper. It should feel like putting a record on: strong flat colour and a record at the top, plain paper under it for reading.

## Typography and layout

The web app uses Rubik, served from `web/fonts/`, because one friendly, heavy family covers Latin, Arabic, Hebrew and Cyrillic; other scripts use the platform font. iPhone uses the rounded system design with standard text styles, SF Symbols, Dynamic Type, and native List/Form layouts. Titles are extra bold.

The home headline is the largest text (76px on wide screens, 36–48px on phones). Song titles in the reader are 40px (26px on phones), section headings 24px, and interface text 15–17px. Interface sizes are written in `rem` so browser and system text-size settings apply; lyrics use the reader’s own adjustable size. The original is semibold and its translation is regular and grey, everywhere, so the two languages separate at a glance.

Home uses a 1080px column so the record fits beside the search; the reader uses 880px so two languages fit side by side; Settings uses 640px. The coloured top runs edge to edge. Gutters are 32px, 20px on phones. Radii: 6–8px (artwork, like a sleeve), 14px (rows, dialog fields), 20px (menus, dialogs, sheets), and full pills (search, buttons, chips). Touch targets are 44px/pt or larger.

A song is two lines, title and artist. Album and length appear only when two recordings share both. A filled heart marks a favorite; nothing else decorates a row. Only menus, sheets, and dialogs cast a shadow.

## Color and surfaces

The web tokens in `web/style.css` are:

| Role | Light | Dark |
| --- | --- | --- |
| Home’s top (`--hero`) | `#FFD02E` | `#43101F` |
| Canvas | `#FFFFFF` | `#151012` |
| Menus, dialogs, search field | `#FFFFFF` | `#261E21` |
| Field | `#F5F1F2` | `#261E21` |
| Primary text | `#1B1214` | `#FBF4F1` |
| Secondary text | `#6A5C61` | `#B9AAB0` |
| Divider | `#ECE5E7` | `#33292D` |
| Accent | `#C4103F` | `#FF8AA8` |
| Filled action (white text) | `#D6124A` | `#D6124A` |
| Vinyl | `#17110F` | `#17110F` |

A song’s page is painted in its own colour. Only the hue and saturation come from the artwork (the strongest colour in it); lightness is fixed at 76% in light and 24% in dark, so text stays readable at every hue. Until artwork loads, or without any, the hue comes from the song’s name and the cover is a drawn record label. On home and song tops, text is the ink colour and links are underlined; the accent is for paper.

Native views use the same hero, accent (`AccentColor` / `AccentInk`) and song colours, with system background and field colours for paper and the `SecondaryInk` asset for secondary text. Use the accent for actions, selection, and meaningful status.

## Motion

Motion is brief and confirms an action: buttons sink to 0.97 when pressed, switches and the favorite heart spring, and pages, menus and dialogs rise about 10px as they arrive. Re-rendering the same page does not replay it. On iPhone, `LyricaStyle.spring` does the same job, and favorites and line selection give haptics. Reduced motion removes travel, scale and springs on both platforms.

The record is the one playful thing. It arrives spinning, turns over when the reading language changes, and can be spun (by dragging on the web, with a tap on iPhone), which shakes a few notes loose. It always comes to rest with its label upright. In the reader, the record in the sleeve turns while lyrics or a translation are being fetched. It is decoration: hidden from screen readers, never in the way of scrolling, and still under reduced motion.

## Screens

- **Home:** one sentence, “Read songs in English”, is both the headline and the language setting; the reader shows and changes the same choice. Below it is one search field that looks up new songs and finds ones already opened. Then the record, and below it Your songs. On a first visit the record has the whole screen; there is no example or introduction. While searching, it leaves room for results. A filter for favorites appears only when some songs are favorites and some aren’t. Searching an artist by name offers to keep that artist here (web). Do not invent recommendations or trending songs.
- **Reader:** Back, Favorite, and Options; the cover with its record part-way out, title and artist; “Spanish → English”, where only the reading language is a menu; then the lyrics. When a translation needs a download there is one button, “Translate to English”, with its cost underneath. If a browser can’t translate into the chosen language but can into English, that is the button. A song already in the reading language shows the original alone.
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

`tests/web/browser.py` exercises reading, storage, search, failure states, keyboard behavior, dialog drafts, focus restoration, long wrapped text, Arabic, both appearances, and responsive layouts. It also covers song URLs, keyboard line navigation, selectable text, copying, study mode, storage safety, Undo, backup, session-only storage, and caret stability. `tests/web/capture.py` records the first visit, reader, options, songs, and Settings at 390, 768, and 1440px in both themes using only the original test song. Phone captures show the viewport; larger captures include full content. See the [comprehensive UI audit](UI_AUDIT.md) for the review findings and limits.

Native CI builds device and simulator paths, runs core and persistence/view-model tests, and captures light/dark Search screens. Debug builds accept `-LyricaOpenExample` to open the original test song for simulator captures; nothing in the app leads to it. A simulator capture does not verify physical-device translation or accessibility. Actual model downloads, translation quality, VoiceOver, and device-specific behavior remain part of the device acceptance checks. Consult the workflow results and `docs/VALIDATION.md` for the status of a particular revision.
