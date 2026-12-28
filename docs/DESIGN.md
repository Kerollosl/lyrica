# Lyrica interface

Lyrica is a lyrics reader. Search identifies a recording; the reader pairs its original words with a translation. The interface is quiet: one column, one list style, one accent colour, and one main action per state, with system typography so those two tasks stay clear. Anything a reader rarely needs sits one tap deeper.

## Typography and layout

The web app uses the platform font stack: `-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `system-ui`, and sans-serif. It loads no custom font. The Lyrica wordmark uses the same family as the controls. iPhone uses standard SwiftUI text styles, SF Symbols, Dynamic Type, and native List/Form layouts.

Web page titles are 34px bold with tight tracking (32px on phones), song titles in the reader are 26px (22px on phones), section headings 19px, and ordinary interface text is 14–17px. Interface sizes are written in `rem` so browser and system text-size settings apply; lyrics use the reader’s own adjustable size. Side-by-side lyrics use a regular weight; stacked pairs set the original at medium weight so the two languages separate at a glance.

Every web page shares one centred 840px column with 32px gutters (20px on phones), so nothing shifts between pages. Spacing follows a 4/8 rhythm. Radii come from one scale: 10px (artwork, small controls), 14px (fields, buttons), 20px (lists, cards, dialogs, sheets), and full pills (chips, toolbar buttons). Touch actions target 44px/pt.

Songs always appear as one surface with hairlines between two-line rows: title, then artist and album. Filters are a single row of chips that scrolls sideways, so they never push the songs down. Only overlays (menus, sheets, dialogs) cast a shadow. Avoid gradients, glass or blur as decoration, nested cards, and oversized promotional headings.

## Color and surfaces

The web tokens in `web/style.css` are:

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | `#F6F6F9` | `#0B0B0D` |
| Surface | `#FFFFFF` | `#1C1C1E` |
| Field | `#EBEBF0` | `#262628` |
| Primary text | `#1D1D1F` | `#F5F5F7` |
| Secondary text | `#606065` | `#B0B0B5` |
| Divider | `#E3E3E8` | `#323235` |
| Accent | `#0066CC` | `#64A8FF` |
| Selected lyric row | `#EAF3FF` | `#172C47` |
| Filled action (white text) | `#0066CC` | `#0066CC` |
| Selected segment | `#FFFFFF` | `#48484A` |
| Switch off | `#8A8A8E` | `#7C7C80` |

Settings puts one level of surface cards on the canvas, never a panel inside a panel.

Native views use system background, grouped background, and separator colors, the `SecondaryInk` asset for secondary text (the system secondary label is dimmer than the web’s 4.5:1 token), and the `AccentColor` / `AccentInk` assets: the accent supplies the same blue pair as the web app, and filled actions use `AccentInk` for their label so contrast holds in dark mode. Use color for actions, selection, and meaningful status. Artwork supplies the recording’s identity; it is not a reason to tint the interface.

## Motion

Motion is brief and confirms an action: buttons sink to 0.97 when pressed, switches and the favorite heart spring, and pages, menus and dialogs rise about 10px as they arrive. Re-rendering the same page does not replay it. On iPhone, `LyricaStyle.spring` and `PressScaleStyle` do the same job, the Search example card zooms into the Reader, and favorites and line selection give haptics. Reduced motion removes travel, scale and springs on both platforms.

## Screens

- **Search:** a short heading, one search field with its button inside, and recent activity. The introduction and the example card (original fictional lyrics, included translations) are for a first visit; once songs exist, Recently viewed takes their place. Native search remains in the navigation bar and runs when the user presses Return. Do not invent recommendations or trending songs.
- **Reader:** Back, Favorite, and Options; compact recording metadata; source and target language; then aligned lyric rows on a single scrolling surface. On wide screens the language pickers head their lyric columns, share their edges and widths, and stay pinned. Original stays physically left in columns; each text cell controls its own text direction. Selecting a row highlights both versions, but lyric text stays selectable so a phrase can be copied or looked up. Stanza breaks scale with the reading size. Until a translation exists the reader shows the original alone, never placeholder dashes.
- **Reader options:** text size, Hide translations, layout, copy, and share come first. Translation style, Retranslate, and pasting text sit under “Fix lyrics or translation”. On phones the options are a bottom sheet; actions that change the lyrics close it.
- **Study:** Hide translations covers each translation with a quiet field-colored bar until its line is tapped. It is a reading aid, not a separate mode: the same rows, the same highlight.
- **Addresses:** every song has a `#song/<id>` URL. Refresh keeps it open, Back returns to the list position it was opened from, and Share reuses the same address.
- **Adaptive reader:** web stacks below 600px; native automatically stacks below 600pt (every iPhone in portrait) or at accessibility text sizes. Manual stacked layout remains available. Keep the translation legible rather than lowering its contrast for decoration.
- **Library:** Recent and Favorites are the same list with a different filter. “Offline” means lyric content is stored, on both platforms; “Favorite” only ever means the bookmark. On the web, the filled heart in Favorites unfavorites with Undo, and × in Recent removes the song after confirmation. Search and filters appear only when there are songs to filter. Retain empty states and individual removal.
- **Settings:** Reading (language, text size, theme, Hide translations), Your songs (offline storage, backup), and Downloaded languages on the web. Destructive actions sit together under “Clear data”, and rights and privacy text under its own disclosure. On iPhone, “Remember recent searches and songs” turns history off; favorites and offline songs are separate choices. Keep service compatibility, privacy, and rights details accessible without repeating them across the primary screens.

Web navigation is a plain header on larger screens and a tab bar on phones. While reading on a phone, the tab bar hides on both platforms so the lyrics get the whole screen; Back, Favorite and Options stay pinned at the top. On short viewports (landscape, heavy zoom) nothing is pinned. Native unpins the language bar at accessibility text sizes. Rerendering web controls preserves keyboard focus and open disclosures.

## States and accessibility

Keep loading, empty, error, unsupported-language, and model-download states explicit and recoverable: each is one card with one main button. Routine success (“Translated on your device”) is announced to screen readers but not displayed. Browser translator and language-detector checks time out after three seconds instead of freezing the reader. When detection fails, the status offers to choose the language; Arabic, Hebrew, Korean, Japanese, Chinese, and Hindi are recognised from their script. If the browser blocks storage, the app keeps working for the session and says so. Loading placeholders follow the content’s dimensions. Manual translation explains the expected line count and provides an optional expandable original. Protect unsaved manual edits and return focus to the opener after a dialog. A favorite remains a bookmark when offline storage is declined, and the offer is made once; removing a saved song explains that its lyrics and translations will also be deleted, and turning offline storage off asks before deleting anything. Keep transitions short and respect reduced-motion preferences. Preserve keyboard focus, skip navigation, normal browser zoom, wrapped text, independent RTL direction, and native accessibility labels. Lyrics are one Tab stop: arrow keys or J/K move the highlighted line, Space/Enter toggles it, Escape clears it. Typing in Search or Library updates only the results, so the caret and IME composition are never disturbed. Short status messages go through one persistent screen-reader announcer.

Lyrics storage remains opt-in. Cosmetic changes must not change API behavior, local schemas, cache permission, attribution, or rights explanations.

## Verification and captures

`tests/web/browser.py` exercises reading, storage, search, failure states, keyboard behavior, dialog drafts, focus restoration, long wrapped text, Arabic, both appearances, and responsive layouts. It also covers song URLs, keyboard line navigation, selectable text, copying, study mode, storage safety, Undo, backup, session-only storage, and caret stability. `tests/web/capture.py` records Search, Reader, Library, and Settings at 390, 768, and 1440px in both themes using only the original demo. Phone captures show the viewport and fixed navigation; larger captures include full content. See the [comprehensive UI audit](UI_AUDIT.md) for the review findings and limits.

Native CI builds device and simulator paths, runs core and persistence/view-model tests, and captures light/dark Search screens. Debug builds accept `-LyricaOpenExample` to open the example reader for simulator captures. A simulator capture does not verify physical-device translation or accessibility. Actual model downloads, translation quality, VoiceOver, and device-specific behavior remain part of the device acceptance checks. Consult the workflow results and `docs/VALIDATION.md` for the status of a particular revision.
