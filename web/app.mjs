import { translationKey, translationUnits } from "./translation-text.mjs";
import { icon } from "./icons.mjs";
import {
  languages,
  rtl,
  escapeHTML as e,
  cleanLyrics,
  alignTranslation,
  storageRecord,
  plural,
  scriptLanguage,
  guessLanguage,
  parseBackup,
  normalize,
  linkIn,
  strongestHue,
} from "./core.mjs";
import { searchSongs, songByID, fetchLyrics } from "./services.mjs";
import { artistsOf, hasArtist, toggleArtist, sameArtist } from "./search.mjs";
import * as db from "./store.mjs";
import { showRecord } from "./record.mjs";
import { models, modelIsCached, supportsModel } from "./translation-models.mjs";
import {
  detectLanguage,
  translationStatus,
  translateLines,
  clearTranslationModels,
} from "./translation.mjs";

// Placeholders until the real pages are hosted. Replace both before the App Store submission (docs/STORE-CHECKLIST.md).
const PRIVACY_URL = "https://example.com/TODO_PRIVACY_URL";
const SUPPORT_URL = "https://example.com/TODO_SUPPORT_URL";
const main = document.querySelector("main");
const dialog = document.querySelector("dialog");
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
const state = {
  page: "search",
  query: "",
  results: [],
  searched: false,
  busy: false,
  error: "",
  songs: [],
  favoriteArtists: [],
  artistSearch: false,
  reader: null,
  favorites: false,
  editing: false,
  showAll: false,
  settings: {
    target: "en",
    font: 21,
    theme: "system",
    cache: false,
    translationStyle: "context",
    study: false,
  },
  source: "",
  target: "en",
  lines: [],
  message: "",
  // Routine outcomes ("Translated on your device.") are announced, not displayed.
  quiet: false,
  status: "",
  translating: false,
  selected: -1,
  revealed: new Set(),
  modelStatus: null,
  stacked: false,
  grouped: false,
};
let searchController,
  lyricsController,
  translationController,
  debounce,
  toastTimer,
  pendingSearch = false,
  returnPoint = null,
  revision = 0;
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
/** Languages are named in the interface's own language, so every sentence reads naturally. */
const languageName = (code) =>
  code ? languageNames.of(code) || languages[code] || code : "";
const languageOptions = Object.keys(languages)
  .map((code) => [code, languageName(code)])
  .sort((a, b) => a[1].localeCompare(b[1]));
const options = (selected) =>
  languageOptions
    .map(
      ([code, name]) =>
        `<option value="${code}" ${code === selected ? "selected" : ""}>${e(name)}</option>`,
    )
    .join("");
/** The one language choice: a native menu laid over the word it changes. */
const languagePicker = (selected, before = "") =>
  `<span class="picker"><span class="picker-value" aria-hidden="true">${before}<b>${e(languageName(selected))}</b></span><select id="target-language" aria-label="Translate into">${options(selected)}</select></span>`;

/* Feedback ---------------------------------------------------------------- */

function hideToast() {
  document.querySelector("#toast").classList.remove("visible", "has-action");
}
/** A short status message, optionally with one action such as Undo. */
function toast(message, action) {
  const element = document.querySelector("#toast");
  const text = document.createElement("span");
  text.textContent = message;
  element.replaceChildren(text);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "toast-action";
    button.textContent = action.label;
    button.addEventListener("click", async () => {
      hideToast();
      try {
        await action.run();
      } catch (error) {
        toast(error.message);
      }
    });
    element.append(button);
  }
  element.classList.toggle("has-action", Boolean(action));
  element.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 8000 : 5000);
}
/** Short screen-reader announcements through one persistent live region. */
function announce(message) {
  const element = document.querySelector("#announcer");
  if (!element) return;
  element.textContent = "";
  requestAnimationFrame(() => (element.textContent = message));
}

/* Settings ---------------------------------------------------------------- */

function updateBrowserTheme() {
  // Both theme-color metas (light and dark OS preference) follow the app's own theme.
  // The browser's own bar continues the colour at the top of the page.
  const paper = getComputedStyle(document.querySelector("#top-colour")).backgroundColor;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
    meta.content = paper;
}
matchMedia("(prefers-color-scheme: dark)").addEventListener(
  "change",
  updateBrowserTheme,
);
function applySettings() {
  document.documentElement.dataset.theme = state.settings.theme;
  updateBrowserTheme();
  document.documentElement.style.setProperty(
    "--lyrics-size",
    `${state.settings.font}px`,
  );
}
async function saveSettings() {
  applySettings();
  try {
    // Mirrored so the chosen theme applies before first paint (see index.html).
    localStorage.setItem("lyrica-theme", state.settings.theme);
  } catch {
    /* Optional. */
  }
  await db.setPreference("settings", state.settings);
}
async function refreshModels() {
  const saved = {};
  for (const code of Object.keys(models)) saved[code] = await modelIsCached(code);
  let persisted = false;
  try {
    persisted = Boolean(await navigator.storage?.persisted?.());
  } catch {
    /* Unknown: treated as not guaranteed. */
  }
  state.modelStatus = { saved, persisted };
}
async function refreshSongs() {
  state.songs = (await db.allSongs()).sort((a, b) => b.viewed - a.viewed);
}

/* Rendering --------------------------------------------------------------- */

/** Every song has a colour of its own, steady between visits, until its artwork gives a better one. */
const HUES = [345, 22, 45, 152, 198, 226, 268, 8];
const hueOf = (song) =>
  [...`${song.artist}${song.title}`].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) >>> 0, 7) % HUES.length;
function cover(song, className = "") {
  return song.artworkURL?.startsWith("https://")
    ? `<img class="cover ${className}" src="${e(song.artworkURL)}" alt="" width="160" height="160" loading="lazy">`
    : `<div class="cover drawn-cover hue-${hueOf(song)} ${className}" aria-hidden="true"></div>`;
}
const artHues = new Map();
/** The strongest colour in a song's artwork, or null when the image can't be read. */
async function artHue(url) {
  if (!url?.startsWith("https://")) return null;
  if (artHues.has(url)) return artHues.get(url);
  const found = await new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onerror = () => resolve(null);
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 24;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(image, 0, 0, 24, 24);
        resolve(strongestHue(context.getImageData(0, 0, 24, 24).data));
      } catch {
        resolve(null);
      }
    };
    image.src = url.replace("600x600bb", "60x60bb");
  });
  artHues.set(url, found);
  return found;
}
/** Colours the reader: the song's own colour at once, its artwork's when that has loaded. */
async function paintReader() {
  const root = document.documentElement.style;
  const song = state.page === "reader" && state.reader?.song;
  if (!song) {
    root.removeProperty("--hue");
    root.removeProperty("--sat");
    return updateBrowserTheme();
  }
  const apply = ({ hue, saturation }) => {
    root.setProperty("--hue", hue);
    root.setProperty("--sat", `${saturation}%`);
    updateBrowserTheme();
  };
  apply(artHues.get(song.artworkURL) || { hue: HUES[hueOf(song)], saturation: 88 });
  const art = await artHue(song.artworkURL);
  if (art && state.page === "reader" && state.reader?.song === song) apply(art);
}
function songRow(song, index, action, { detail = "", mark = "" } = {}) {
  return `<button class="song-row" data-action="${action}" data-index="${e(index)}">${cover(song)}<span class="song-info"><strong>${e(song.title)}</strong><span>${e(song.artist)}</span>${detail ? `<small>${e(detail)}</small>` : ""}</span>${mark}</button>`;
}
const length = (song) =>
  `${Math.floor(song.duration / 60)}:${String(Math.floor(song.duration % 60)).padStart(2, "0")}`;
let renderedPage = null;
function render() {
  const active = document.activeElement;
  const inMain = main.contains(active);
  const focused = inMain ? active.id : null;
  const focusedAction = inMain ? active.dataset.action : null;
  const focusedIndex = active?.dataset.index;
  const focusedRecord = active?.dataset.id;
  const statusFocused = Boolean(active?.closest?.("#translation-status"));
  const summaryFocused = active?.matches(".reader-options > summary");
  // Disclosures stay as the reader left them while the same page re-renders.
  const openDetails =
    renderedPage === state.page
      ? [...main.querySelectorAll("details[data-keep][open]")].map(
          (details) => details.dataset.keep,
        )
      : [];
  document.documentElement.dataset.page = state.page;
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.dataset.nav === state.page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  main.innerHTML =
    state.page === "reader"
      ? readerView()
      : state.page === "settings"
        ? settingsView()
        : homeView();
  // Page changes arrive with a soft rise; re-renders of the same page stay still.
  if (renderedPage !== state.page) main.dataset.enter = "";
  else delete main.dataset.enter;
  renderedPage = state.page;
  paintReader();
  spinRecord();
  const heading = main.querySelector("h1");
  if (heading) {
    heading.id = "page-heading";
    heading.tabIndex = -1;
  }
  for (const name of openDetails) {
    const details = main.querySelector(`details[data-keep="${name}"]`);
    if (details) details.open = true;
  }
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  else if (focusedAction) {
    const candidates = [
      ...main.querySelectorAll(`[data-action="${focusedAction}"]`),
    ];
    const target = candidates.find(
      (element) =>
        element.dataset.index === focusedIndex &&
        element.dataset.id === focusedRecord,
    );
    target?.focus({ preventScroll: true });
  } else if (summaryFocused)
    main
      .querySelector(".reader-options > summary")
      ?.focus({ preventScroll: true });
  // A control that disappeared (such as Cancel once translation ends) hands
  // focus to its status message instead of dropping it on the page body.
  if (statusFocused && !main.contains(document.activeElement))
    document
      .querySelector("#translation-status")
      ?.focus({ preventScroll: true });
}
function focusPageHeading() {
  main.querySelector("h1")?.focus({ preventScroll: true });
}

/* Home: one search field, then the reader's own songs. */

function homeView() {
  return `<div class="hero"><div class="headline"><h1>Read songs in</h1> ${languagePicker(state.settings.target)}</div>
  <form id="search-form" role="search" class="search-box">${icon("search")}<input type="search" id="song-search" name="song" aria-label="Search for a song or artist, or paste an Apple Music link" placeholder="Song, artist or Apple Music link" value="${e(state.query)}" autocomplete="off" spellcheck="false" enterkeyhint="search"><button type="button" class="icon-button search-clear" data-action="clear-search" aria-label="Clear search">${icon("close")}</button></form>
  <div id="deck" class="deck ${state.songs.length ? "tucked" : ""}" aria-hidden="true" ${state.query.trim() ? "hidden" : ""}><div class="record"></div></div></div>
  <div id="search-results">${searchResults()}</div>
  <div id="discover" ${state.query.trim() ? "hidden" : ""}>${state.songs.length ? yourSongs() : ""}${favoriteArtistChips()}</div>`;
}
/** The record's label names the reading language the way its own speakers write it. */
function spinRecord() {
  const deck = document.querySelector("#deck");
  if (!deck || deck.hidden) return;
  const name = languages[state.settings.target] || languageName(state.settings.target);
  showRecord(deck.querySelector(".record"), name);
}
const SHORT_LIST = 10;
function yourSongs() {
  const favorites = state.songs.filter((record) => record.favorite).length;
  if (!favorites) state.favorites = false;
  const filter =
    favorites && favorites < state.songs.length
      ? `<div class="segmented" role="group" aria-label="Show"><button data-action="all-songs" aria-pressed="${!state.favorites}">All</button><button data-action="favorites" aria-pressed="${state.favorites}">${icon("heart", true)} Favorites</button></div>`
      : "";
  const records = state.songs.filter(
    (record) => !state.favorites || record.favorite,
  );
  const shown = state.showAll ? records : records.slice(0, SHORT_LIST);
  return `<section aria-label="Your songs"><div class="section-heading"><h2>Your songs</h2><button class="plain" data-action="edit" aria-label="${state.editing ? "Done removing songs" : "Edit your songs"}">${state.editing ? "Done" : "Edit"}</button></div>${filter}<div id="library-records" class="song-list">${shown.map(savedRow).join("")}</div>${
    shown.length < records.length
      ? `<button class="plain show-all" data-action="show-all">Show all ${records.length}</button>`
      : ""
  }</section>`;
}
function savedRow(record) {
  const { song } = record;
  const unreachable =
    navigator.onLine === false && !record.document;
  const mark = record.favorite && !state.editing
    ? `<span class="row-mark">${icon("heart", true)}<span class="visually-hidden">Favorite</span></span>`
    : "";
  return `<article class="library-item">${songRow(song, record.id, "open-library", { detail: unreachable ? "Needs a connection" : "", mark })}${
    state.editing
      ? `<button class="icon-button remove-song" data-action="remove" data-id="${e(record.id)}" aria-label="Remove ${e(song.title)}">${icon("close")}</button>`
      : ""
  }</article>`;
}
/** Songs already opened that match what is being typed. */
function savedMatches() {
  const query = normalize(state.query);
  if (query.length < 2) return [];
  return state.songs
    .filter(({ song }) =>
      normalize(`${song.title} ${song.artist} ${song.album}`).includes(query),
    )
    .slice(0, 3);
}
function searchResults() {
  if (!state.query.trim()) return "";
  const saved = savedMatches();
  const savedIDs = new Set(saved.map((record) => String(record.id)));
  const found = state.results.filter((song) => !savedIDs.has(String(song.id)));
  const own = saved.length
    ? `<div class="section-heading"><h2>Your songs</h2></div><div class="song-list">${saved.map(savedRow).join("")}</div>`
    : "";
  if (state.busy)
    return `${own}<div class="search-skeleton" role="status" aria-label="Finding your song">${Array.from({ length: 4 }, () => '<div class="skeleton-row"><span class="skeleton skeleton-cover"></span><span class="skeleton-copy"><span class="skeleton skeleton-title"></span><span class="skeleton skeleton-subtitle"></span></span></div>').join("")}</div>`;
  if (state.error)
    return `${own}<div class="notice" role="alert">${e(state.error)} <button class="plain" data-action="retry-search">Try again</button></div>`;
  if (!state.searched) return own;
  if (!found.length)
    return (
      own ||
      `<div class="empty-state"><h2>No songs found</h2><p>Check the spelling, or paste a song link from Apple Music.</p></div>`
    );
  // Only when title and artist repeat do the album and length earn a line.
  const twins = (song) =>
    found.filter(
      (other) =>
        normalize(other.title) === normalize(song.title) &&
        sameArtist(other.artist, song.artist),
    ).length > 1;
  return `${own}${artistHeading(found) || (own ? `<div class="section-heading"><h2>More songs</h2></div>` : "")}<div class="song-list">${found
    .map((song) =>
      songRow(song, state.results.indexOf(song), "open-result", {
        detail: twins(song)
          ? [song.album, song.duration && length(song)].filter(Boolean).join(" · ")
          : "",
      }),
    )
    .join("")}</div>`;
}
/** Searching for an artist by name offers to keep that artist on the home screen. */
function artistHeading(songs) {
  const name = state.artistSearch
    ? state.query
    : artistsOf(songs).find((artist) => sameArtist(artist.name, state.query))
        ?.name;
  if (!name) return "";
  const favorite = hasArtist(state.favoriteArtists, name);
  return `<div class="section-heading"><h2>${e(name)}</h2><button class="plain" data-action="favorite-artist" data-artist="${e(name)}" aria-pressed="${favorite}" aria-label="Favorite artist">${icon("heart", favorite)}${favorite ? "Favorite" : "Add favorite"}</button></div>`;
}
function favoriteArtistChips() {
  if (!state.favoriteArtists.length) return "";
  return `<section class="favorite-artists" aria-label="Favorite artists"><div class="section-heading"><h2>Favorite artists</h2></div><div class="chip-row">${state.favoriteArtists.map((name) => `<button class="chip" data-action="artist-search" data-artist="${e(name)}">${e(name)}</button>`).join("")}</div></section>`;
}
/** Typing updates only the result region, so the caret and IME composition stay intact. */
function updateSearchRegion() {
  const results = document.querySelector("#search-results");
  if (results) results.innerHTML = searchResults();
  const discover = document.querySelector("#discover");
  const searching = Boolean(state.query.trim());
  if (discover) discover.hidden = searching;
  const deck = document.querySelector("#deck");
  if (deck && deck.hidden !== searching) {
    deck.hidden = searching;
    spinRecord();
  }
}

function translatedCell(index) {
  const text = state.lines[index] || "";
  const attributes = `class="translated" lang="${e(state.target)}" dir="${rtl(state.target) ? "rtl" : "auto"}"`;
  if (!text)
    return state.translating
      ? `<span class="translated pending" aria-hidden="true"></span>`
      : `<span class="translated" aria-hidden="true"></span>`;
  if (state.settings.study && !state.revealed.has(index))
    return `<span class="translated concealed" lang="${e(state.target)}" dir="${rtl(state.target) ? "rtl" : "auto"}"><span aria-hidden="true">${e(text)}</span><span class="visually-hidden">Translation hidden</span></span>`;
  return `<span ${attributes}>${e(text)}</span>`;
}
function readerView() {
  const reader = state.reader;
  if (!reader) return "";
  const source = state.source || reader.document?.language || "";
  const hasTranslation = state.lines.some(Boolean);
  const study = state.settings.study;
  const units = reader.document
    ? translationUnits(reader.document.text, state.grouped ? "context" : "lines")
    : [];
  const lyricUnits = units.filter((unit) => unit.text);
  // One Tab stop for the lyrics; arrow keys move between lines.
  const focusIndex = lyricUnits.some((unit) => unit.start === state.selected)
    ? state.selected
    : lyricUnits[0]?.start;
  const panelClasses = [
    state.stacked && "stacked",
    !hasTranslation && !state.translating && "original-only",
    study && "study",
  ]
    .filter(Boolean)
    .join(" ");
  const noText = reader.document ? "" : "disabled";
  const lineByLine = state.settings.translationStyle === "lines";
  const turning = reader.loading || state.translating;
  return `<div class="top-bar"><button class="back-button" data-action="back">${icon("back")} Back</button><div class="reader-actions"><button class="favorite-button" data-action="favorite" aria-label="Favorite" aria-pressed="${Boolean(reader.favorite)}">${icon("heart", reader.favorite)}</button><details class="reader-options" data-keep="reader-options"><summary aria-label="Options">${icon("more")}</summary><div class="options-menu">
    <div class="menu-group"><div class="font-controls"><span>Text size</span><span class="font-stepper"><button class="icon-button" data-action="smaller" aria-label="Smaller lyrics">A</button><output class="visually-hidden" aria-live="polite">${state.settings.font}</output><button class="icon-button" data-action="larger" aria-label="Larger lyrics">A</button></span></div><button data-action="study" aria-pressed="${study}">${icon("eye")} Hide translation<span class="menu-check" aria-hidden="true">${study ? icon("check") : ""}</span></button><button class="layout-option" data-action="layout" aria-label="Switch between columns and stacked layout" aria-pressed="${state.stacked}">${icon("layout")} ${state.stacked ? "Show side by side" : "Show line under line"}</button></div>
    <div class="menu-group"><button data-action="copy-lyrics" ${noText}>${icon("copy")} Copy lyrics</button><button data-action="share">${icon("share")} Share song</button><button data-action="artist-search" data-artist="${e(reader.song.artist)}">${icon("search")} More by ${e(reader.song.artist)}</button></div>
    <details class="menu-group more-options" data-keep="more-options"><summary>${icon("fix")} Something wrong?</summary><div class="menu-select"><label for="source-language">Song language</label><select id="source-language">${source ? "" : `<option value="" selected>Not sure</option>`}${options(source)}</select></div><button data-action="retranslate" ${noText}>Translate again</button><button data-action="line-by-line" aria-pressed="${lineByLine}">Translate line by line<span class="menu-check" aria-hidden="true">${lineByLine ? icon("check") : ""}</span></button><button data-action="manual-translation" ${noText}>Paste a translation</button><button data-action="manual-original">Paste the right lyrics</button></details>
  </div></details></div></div>
  <div class="reader-head"><header class="reader-song"><div class="sleeve ${turning ? "turning" : ""}"><span class="disc" aria-hidden="true"></span>${cover(reader.song)}</div><div><h1>${e(reader.song.title)}</h1><p>${e(reader.song.artist)}</p></div></header>
  <div class="reader-language">${languagePicker(state.target, source ? `${e(languageName(source))} ${icon("arrow")} ` : "Translate into ")}</div></div><div id="translation-status" role="status" tabindex="-1">${translationNotice()}</div>
  ${
    reader.document
      ? `<section class="bilingual-panel ${panelClasses}" aria-label="Bilingual lyrics">${hasTranslation && study ? `<p class="hint reader-guide">Tap a line to see its translation.</p>` : ""}<div id="lyric-lines">${units
          .map(({ text: line, start: index }) =>
            line
              ? `<div class="lyric-row ${state.grouped ? "context-row" : ""}" role="button" tabindex="${index === focusIndex ? 0 : -1}" data-action="highlight" data-index="${index}" aria-pressed="${state.selected === index}"><span lang="${e(source || "und")}" dir="${rtl(source) ? "rtl" : "auto"}">${e(line)}</span>${translatedCell(index)}</div>`
              : '<div class="verse-space" aria-hidden="true"></div>',
          )
          .join("")}</div></section>`
      : reader.loading
        ? `<div class="reader-skeleton" aria-hidden="true">${Array.from({ length: 5 }, () => '<div class="skeleton-row"><span class="skeleton skeleton-title"></span><span class="skeleton skeleton-title"></span></div>').join("")}</div>`
        : ""
  }
  ${reader.document ? `<footer class="lyric-foot"><p>${reader.document?.source === "lrclib" ? 'Lyrics from <a href="https://lrclib.net" target="_blank" rel="noopener">LRCLIB</a>. Rights belong to their respective owners.' : "Lyrics supplied by you. Only use material you’re permitted to read and retain."}</p><p>Translations may miss poetry, idioms, or context. ${reader.song.appleMusicURL?.startsWith("https://") ? `<a href="${e(reader.song.appleMusicURL)}" target="_blank" rel="noopener">View in Apple Music ${icon("external")}</a>` : ""}</p></footer>` : ""}`;
}
function translationNotice() {
  if (state.reader?.loading)
    return '<div class="notice"><span class="spinner"></span><span class="status-text">Finding lyrics…</span></div>';
  if (!state.message) return "";
  const text = `<span class="status-text">${e(state.message)}</span>`;
  if (state.quiet)
    return `<span class="status-text visually-hidden">${e(state.message)}</span>`;
  if (state.translating)
    return `<div class="notice"><span class="spinner"></span>${text}<button class="plain" data-action="cancel-translation">Cancel</button></div>`;
  // Anything the reader has to act on offers one main button.
  const button = (action, label, primary = true) =>
    `<button class="${primary ? "primary" : "plain"}" data-action="${action}">${label}</button>`;
  let actions = "";
  if (!state.reader?.document)
    actions =
      button("retry-lyrics", "Try again") +
      button("manual-original", "Paste lyrics", false);
  else if (state.status === "same") actions = "";
  else if (state.status === "source-needed")
    actions = `<select id="pick-source" class="field-select" aria-label="Song language"><option value="" selected>Choose a language</option>${options("")}</select>`;
  else if (state.status === "unavailable" || state.status === "missing")
    actions =
      state.target !== "en" && supportsModel(state.source, "en")
        ? button("use-english", "Read it in English") +
          button("manual-translation", "Paste a translation", false)
        : button("manual-translation", "Paste a translation");
  else if (!state.lines.length)
    // The button says it all; the cost sits underneath.
    return `<div class="notice action-card">${button("translate", `Translate to ${e(languageName(state.target))}`)}${text}</div>`;
  return `<div class="notice${actions ? " action-card" : ""}">${text}${actions}</div>`;
}
function modelList() {
  const status = state.modelStatus;
  const saved = Object.entries(models).filter(([code]) => status?.saved[code]);
  if (!saved.length) return "";
  return `<section class="setting-section model-list" aria-label="Downloaded languages"><div class="setting-row"><span>Downloaded languages<small>${saved.map(([, model]) => e(model.name)).join(", ")}</small></span><button class="plain" data-action="clear-models">Remove</button></div>${
    status.persisted
      ? ""
      : `<button class="action-row" data-action="keep-models">Ask the browser to keep them</button>`
  }</section>`;
}
function settingsView() {
  const favorites = state.songs.filter((song) => song.favorite).length;
  return `<div class="top-bar"><a class="back-button" href="#search">${icon("back")} Back</a></div><h1 class="page-title">Settings</h1><div class="settings-grid">
  <section class="setting-section" aria-label="Reading"><div class="setting-row"><label for="theme">Appearance</label><select id="theme">${[["system", "Automatic"], ["light", "Light"], ["dark", "Dark"]].map(([value, name]) => `<option value="${value}" ${value === state.settings.theme ? "selected" : ""}>${name}</option>`).join("")}</select></div><div class="setting-row"><label for="font-size">Text size</label><span class="size-range"><span aria-hidden="true">A</span><input id="font-size" type="range" min="15" max="30" value="${state.settings.font}"><span aria-hidden="true">A</span></span></div><p class="size-sample" aria-hidden="true">Abro la ventana al día</p><label class="setting-row switch-row cache-setting" for="cache"><span>Read offline<small>Keeps lyrics you open in this browser. Only keep lyrics you’re allowed to.</small></span><span class="switch-target"><input id="cache" type="checkbox" role="switch" ${state.settings.cache ? "checked" : ""}></span></label></section>
  ${modelList()}
  <section class="setting-section" aria-label="Your songs"><button class="action-row" data-action="export-library">Back up songs</button><button class="action-row" data-action="import-library">Restore a backup</button><input type="file" id="import-file" accept="application/json,.json" hidden><button class="action-row danger" data-action="delete-all">Delete all songs</button></section>
  <p class="storage-summary">${plural(state.songs.length, "song")}, ${plural(favorites, "favorite")}. Kept only in this browser.${db.storage.persistent ? "" : " <strong>This browser is blocking storage, so changes last only until you close this tab.</strong>"}</p>
  <details class="setting-section disclosure" data-keep="about"><summary>About & privacy</summary><div class="about-content"><p>Songs come from Apple’s iTunes API and LRCLIB. Lyrics come from LRCLIB. Availability does not grant copyright or redistribution rights. Only paste or store material you’re authorized to use.</p><p>Spanish, Arabic, and French → English can run privately in your browser using downloadable OPUS-MT translation models. Lyrica asks before downloading a model (about 110–120 MB per language, plus a shared 23 MB engine). Related lines are translated together to preserve meaning. In a song’s options, under Something wrong?, you can translate line by line or translate again. Compact models can still miss idioms, dialect and poetry. Speed and memory use depend on your phone. Models are saved in this browser and reused. Browsers may still clear site data after a long time unused (Safari does so after about a week unless Lyrica is added to your Home Screen); you can remove them in Settings. Supported desktop browsers may use their built-in translator instead. Apple Translation is exclusive to the native iPhone app.</p><p>What you search for goes directly to Apple and LRCLIB, and a song’s title, artist, album and length go to LRCLIB to find its lyrics. Language models download from Hugging Face; your lyric text is processed locally and is not sent there. Lyrica has no analytics, accounts, server, paid API, or cloud sync. Only the application shell is cached automatically; lyric storage is opt-in. Clearing browser data removes your library, so export a backup first. Browser-managed translation models are managed by the browser.</p><p><a href="${PRIVACY_URL}" target="_blank" rel="noopener">Privacy policy</a> · <a href="${SUPPORT_URL}" target="_blank" rel="noopener">Support</a></p><a class="plain" href="https://github.com/Kerollosl/lyrica" target="_blank" rel="noopener">iPhone app and source on GitHub ${icon("external")}</a></div></details></div>`;
}

/* Search ------------------------------------------------------------------ */

async function search() {
  searchController?.abort();
  searchController = new AbortController();
  const controller = searchController;
  state.query =
    document.querySelector("#song-search")?.value.trim() ?? state.query;
  state.results = [];
  state.error = "";
  state.searched = false;
  if (!state.query) {
    state.busy = false;
    updateSearchRegion();
    return;
  }
  state.busy = true;
  updateSearchRegion();
  try {
    const results = await searchSongs(state.query, controller.signal, {
      artist: state.artistSearch,
    });
    if (controller.signal.aborted) return;
    state.results = results;
    state.searched = true;
    // A pasted Apple Music link identifies exactly one recording: open it directly.
    if (linkIn(state.query) && results.length === 1) {
      state.busy = false;
      await openSong(results[0]);
      return;
    }
    announce(
      results.length ? plural(results.length, "result") : "No songs found",
    );
  } catch (error) {
    if (controller.signal.aborted) return;
    state.error = error.message;
  } finally {
    if (!controller.signal.aborted) {
      state.busy = false;
      if (state.page === "search") updateSearchRegion();
    }
  }
}
/* Reader ------------------------------------------------------------------ */

async function persist() {
  if (!state.reader) return;
  await db.putSong(
    storageRecord(state.reader, state.reader.favorite, state.settings.cache),
  );
  await refreshSongs();
}
const songRoute = (id) => `#song/${encodeURIComponent(id)}`;
function routeSongID() {
  const match = location.hash.match(/^#song\/(.+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}
async function openSong(song, saved, { fromRoute = false } = {}) {
  lyricsController?.abort();
  translationController?.abort();
  revision++;
  if (!fromRoute) {
    // Remember where the reader was opened so Back can return to the same place.
    if (state.page !== "reader") {
      const active = document.activeElement;
      returnPoint = {
        page: state.page,
        y: window.scrollY,
        action: main.contains(active) ? active.dataset.action : null,
        index: main.contains(active) ? active.dataset.index : null,
      };
    }
    const route = songRoute(song.id);
    if (location.hash !== route)
      history.pushState({ lyrica: true }, "", route);
  }
  state.page = "reader";
  state.source = "";
  state.target = state.settings.target;
  state.lines = [];
  state.message = "";
  state.quiet = false;
  state.status = "";
  state.selected = -1;
  state.revealed = new Set();
  let existing = saved;
  if (!existing) {
    try {
      existing = await db.getSong(song.id);
    } catch {
      existing = null;
    }
  }
  state.reader = {
    song,
    document: existing?.document || null,
    translations: existing?.translations || {},
    favorite: existing?.favorite || false,
    loading: false,
  };
  render();
  focusPageHeading();
  window.scrollTo(0, 0);
  try {
    await persist();
  } catch (error) {
    // Reading continues even when this browser can't save history.
    toast(error.message);
  }
  if (state.reader.document) await prepare();
  else await loadLyrics();
}
async function openSongByID(id) {
  let saved = null;
  try {
    saved = await db.getSong(id);
  } catch {
    saved = null;
  }
  if (saved) return openSong(saved.song, saved, { fromRoute: true });
  if (/^-?\d+$/.test(id)) {
    // A shared link to a song this browser hasn't opened: look up its details.
    document.documentElement.dataset.page = "reader";
    main.innerHTML = `<div class="notice" role="status"><span class="spinner"></span>Opening song…</div>`;
    try {
      const song = await songByID(id, new AbortController().signal);
      if (song && routeSongID() === id)
        return openSong(song, undefined, { fromRoute: true });
    } catch (error) {
      toast(error.message);
    }
    if (routeSongID() !== id) return;
  } else toast("That song isn’t in this browser’s library.");
  history.replaceState(null, "", "#search");
  return navigate(true);
}
async function loadLyrics() {
  lyricsController?.abort();
  const controller = new AbortController();
  lyricsController = controller;
  const reader = state.reader;
  reader.loading = true;
  state.message = "";
  state.quiet = false;
  render();
  try {
    const document = await fetchLyrics(reader.song, controller.signal);
    if (controller.signal.aborted || state.reader !== reader) return;
    reader.document = document;
    await persist();
  } catch (error) {
    if (!controller.signal.aborted && state.reader === reader)
      state.message = error.message;
  } finally {
    if (!controller.signal.aborted && state.reader === reader) {
      reader.loading = false;
      render();
      if (reader.document) await prepare();
    }
  }
}
async function prepare(userGesture = false, force = false) {
  translationController?.abort();
  const controller = new AbortController();
  translationController = controller;
  const token = ++revision;
  state.lines = [];
  state.translating = false;
  state.grouped = false;
  state.message = "";
  state.quiet = false;
  state.status = "";
  state.revealed = new Set();
  const reader = state.reader;
  if (!reader?.document) return;
  try {
    if (!state.source) {
      const detected =
        reader.document.language ||
        (await detectLanguage(reader.document.text)) ||
        scriptLanguage(reader.document.text) ||
        guessLanguage(reader.document.text) ||
        "";
      if (token !== revision) return;
      state.source = detected;
    }
    if (token !== revision) return;
    const key = translationKey(
      state.source,
      state.target,
      state.settings.translationStyle,
    );
    const legacyKey = `${state.source}:${state.target}`;
    const cachedKey = reader.translations[key] ? key : legacyKey;
    if (!force && reader.translations[cachedKey]) {
      state.grouped =
        cachedKey === key && state.settings.translationStyle === "context";
      state.lines = reader.translations[cachedKey];
      state.message = state.settings.cache
        ? "Saved translation · Offline."
        : "Translation from this session.";
      state.quiet = true;
      render();
      return;
    }
    const status = await translationStatus(state.source, state.target);
    if (token !== revision) return;
    state.status = status;
    if (status === "same") {
      state.message = `This song is already in ${languageName(state.target)}.`;
    } else if (status === "source-needed")
      state.message = "What language is this song in?";
    else if (status === "missing" || status === "unavailable")
      state.message = `This browser can’t translate ${languageName(state.source)} to ${languageName(state.target)}.${
        supportsModel(state.source, "en")
          ? ""
          : " Chrome on a computer knows more languages."
      }`;
    else if (status === "model-download" && !userGesture) {
      state.message = "Free and private, after one 140 MB download.";
    } else if (
      status !== "available" &&
      status !== "model-ready" &&
      !userGesture
    )
      state.message =
        "Free and private, after one download.";
    else {
      state.translating = true;
      state.grouped = state.settings.translationStyle === "context";
      state.selected = -1;
      state.message = "Translating…";
      render();
      const lines = await translateLines(
        reader.document.text,
        state.source,
        state.target,
        {
          signal: controller.signal,
          style: state.settings.translationStyle,
          engine: status.startsWith("model-") ? "model" : "native",
          onLine(index, text) {
            if (token !== revision) return;
            state.lines[index] = text;
            const cell = document.querySelector(
              `.lyric-row[data-index="${index}"] .translated`,
            );
            if (cell) cell.outerHTML = translatedCell(index);
          },
          progress(message) {
            if (token !== revision) return;
            state.message = message;
            // Update only the text so the Cancel button keeps keyboard focus.
            const text = document.querySelector(
              "#translation-status .status-text",
            );
            if (text) text.textContent = message;
            else {
              const el = document.querySelector("#translation-status");
              if (el) el.innerHTML = translationNotice();
            }
          },
        },
      );
      if (token !== revision) return;
      state.lines = lines;
      reader.translations[key] = lines;
      state.message = "Translated on your device.";
      state.quiet = true;
      announce("Translation ready");
      // Ask the browser not to evict downloaded models under storage pressure.
      if (status.startsWith("model-")) navigator.storage?.persist?.().catch(() => {});
      await persist();
    }
  } catch (error) {
    if (token !== revision || controller.signal.aborted) return;
    state.lines = [];
    state.quiet = false;
    state.message = `Translation couldn’t finish. ${error.message}`;
  } finally {
    if (token === revision) {
      state.translating = false;
      if (state.page === "reader") render();
    }
  }
}

/* Lyric rows: highlight, reveal, keyboard movement and copying ------------- */

const lyricRows = () => [...main.querySelectorAll(".lyric-row")];
function refreshRow(index) {
  const row = main.querySelector(`.lyric-row[data-index="${index}"]`);
  if (!row) return;
  row.setAttribute("aria-pressed", String(state.selected === index));
  row.querySelector(".translated").outerHTML = translatedCell(index);
}
function toggleRow(row) {
  const index = Number(row.dataset.index);
  const previous = state.selected;
  const selecting = previous !== index;
  state.selected = selecting ? index : -1;
  if (state.settings.study) {
    if (selecting) state.revealed.add(index);
    else state.revealed.delete(index);
  }
  if (previous >= 0 && previous !== index) refreshRow(previous);
  refreshRow(index);
}
function focusRow(row, select = true) {
  for (const other of lyricRows()) other.tabIndex = other === row ? 0 : -1;
  row.focus();
  if (!select) return;
  const previous = state.selected;
  state.selected = Number(row.dataset.index);
  if (previous >= 0 && previous !== state.selected) refreshRow(previous);
  refreshRow(state.selected);
}
function pairText(row) {
  const original = row.querySelector("span").textContent;
  const translation = state.lines[Number(row.dataset.index)] || "";
  return translation && translation !== original
    ? `${original}\n${translation}`
    : original;
}
function lyricsText() {
  const reader = state.reader;
  const units = translationUnits(
    reader.document.text,
    state.grouped ? "context" : "lines",
  );
  const body = units
    .map(({ text, start }) => {
      if (!text) return "";
      const translation = state.lines[start] || "";
      return translation && translation !== text
        ? `${text}\n${translation}`
        : text;
    })
    .join("\n");
  return `${body}\n\n${reader.song.title} · ${reader.song.artist}`;
}
async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    toast("Copying isn’t available in this browser. Select the text instead.");
  }
}
const songLink = () =>
  new URL(songRoute(state.reader.song.id), location.href).href;

/* Dialogs ------------------------------------------------------------------ */

let dialogInitialText = "";
let dialogPending = false;
function dialogHasDraft() {
  const field = dialog.querySelector("#manual-text");
  return dialog.open && field && field.value !== dialogInitialText;
}
function requestDialogClose() {
  if (dialogPending) return;
  if (dialogHasDraft()) {
    dialog.querySelector(".error").textContent =
      "Your changes haven’t been saved. Keep editing or discard them.";
    dialog.querySelector('[data-action="discard-draft"]').hidden = false;
    return;
  }
  dialog.close();
}
dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  requestDialogClose();
});
window.addEventListener("beforeunload", (event) => {
  if (dialogHasDraft()) {
    event.preventDefault();
    event.returnValue = "";
  }
});
function showDialog(
  title,
  body,
  confirm,
  onConfirm,
  {
    textarea = "",
    confirmLabel = "Continue",
    cancelLabel = "Cancel",
    originalText = "",
    onCancel = null,
  } = {},
) {
  const opener = document.activeElement;
  const openerID = opener?.id;
  const openerAction = opener?.dataset.action;
  let confirmed = false;
  dialogPending = false;
  dialog.innerHTML = `<form id="dialog-form"><h2 id="dialog-title">${e(title)}</h2><p id="dialog-description">${e(body)}</p>${originalText ? `<details class="source-preview"><summary>View original lyrics</summary><pre>${e(originalText)}</pre></details>` : ""}${textarea ? `<label for="manual-text">${e(textarea)}</label><textarea id="manual-text" name="lyrics" spellcheck="false" aria-describedby="dialog-error"></textarea>` : ""}<p id="dialog-error" class="error" role="alert"></p><div class="dialog-actions"><button type="button" class="plain" data-action="close-dialog">${e(cancelLabel)}</button><button type="button" class="plain danger" data-action="discard-draft" hidden>Discard changes</button><button type="submit" class="primary">${e(confirmLabel || confirm)}</button></div></form>`;
  dialog.setAttribute("aria-labelledby", "dialog-title");
  dialog.setAttribute("aria-describedby", "dialog-description");
  dialog.onclose = () => {
    if (!confirmed) onCancel?.();
    queueMicrotask(() => {
      const target = opener?.isConnected
        ? opener
        : openerID
          ? document.getElementById(openerID)
          : openerAction
            ? main.querySelector(`[data-action="${openerAction}"]`)
            : null;
      if (
        target &&
        (target.checkVisibility
          ? target.checkVisibility()
          : target.getClientRects().length &&
            (!target.closest("details") || target.closest("details").open))
      )
        target.focus({ preventScroll: true });
      else
        main
          .querySelector(".reader-options > summary")
          ?.focus({ preventScroll: true });
    });
  };
  dialog.showModal();
  queueMicrotask(() => {
    const field = dialog.querySelector("#manual-text");
    dialogInitialText = field?.value ?? "";
    field?.focus();
  });
  document.querySelector("#dialog-form").onsubmit = async (event) => {
    event.preventDefault();
    if (dialogPending) return;
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    dialogPending = true;
    submit.disabled = true;
    form.setAttribute("aria-busy", "true");
    try {
      await onConfirm(document.querySelector("#manual-text")?.value);
      confirmed = true;
      dialog.close();
    } catch (error) {
      dialog.querySelector(".error").textContent = error.message;
      const field = dialog.querySelector("#manual-text");
      field?.setAttribute("aria-invalid", "true");
      field?.focus();
    } finally {
      dialogPending = false;
      submit.disabled = false;
      form.removeAttribute("aria-busy");
    }
  };
}
/* Navigation ---------------------------------------------------------------- */

async function navigate(focus = false) {
  translationController?.abort();
  lyricsController?.abort();
  searchController?.abort();
  clearTimeout(debounce);
  revision++;
  const fromReader = state.page === "reader";
  state.translating = false;
  state.busy = false;
  state.page = location.hash === "#settings" ? "settings" : "search";
  state.editing = false;
  try {
    await refreshSongs();
    if (state.page === "settings") await refreshModels();
  } catch (error) {
    toast(error.message);
  }
  render();
  if (pendingSearch && state.page === "search") {
    pendingSearch = false;
    search().catch((error) => toast(error.message));
    return;
  }
  if (fromReader && returnPoint?.page === state.page) {
    // Return to the same place in the list the song was opened from.
    const { y, action, index } = returnPoint;
    returnPoint = null;
    window.scrollTo(0, y);
    const target =
      action &&
      [...main.querySelectorAll(`[data-action="${action}"]`)].find(
        (element) => element.dataset.index === index,
      );
    if (target) target.focus({ preventScroll: true });
    else if (focus) focusPageHeading();
    return;
  }
  if (focus) focusPageHeading();
  window.scrollTo(0, 0);
}
async function route(focus = true) {
  const id = routeSongID();
  if (id !== null) {
    if (state.page === "reader" && String(state.reader?.song.id) === id) return;
    return openSongByID(id);
  }
  return navigate(focus);
}
// In-page anchors such as the skip link (#main) are not routes.
const isRoute = (hash) =>
  ["", "#", "#search", "#library", "#settings"].includes(hash) ||
  hash.startsWith("#song/");
window.addEventListener("hashchange", () => {
  if (isRoute(location.hash)) route().catch((error) => toast(error.message));
});

/* Events -------------------------------------------------------------------- */

document.addEventListener("submit", (event) => {
  if (event.target.id === "search-form") {
    event.preventDefault();
    clearTimeout(debounce);
    state.artistSearch = false;
    search().catch((error) => toast(error.message));
  }
});
document.addEventListener("input", (event) => {
  if (event.target.id === "song-search") {
    state.query = event.target.value;
    state.artistSearch = false;
    // Wait for IME composition to finish before searching.
    if (event.isComposing) return;
    updateSearchRegion();
    searchController?.abort();
    clearTimeout(debounce);
    debounce = setTimeout(
      () => search().catch((error) => toast(error.message)),
      450,
    );
  }
  if (event.target.id === "font-size") {
    state.settings.font = Number(event.target.value);
    saveSettings().catch((error) => toast(error.message));
  }
});
document.addEventListener("compositionend", (event) => {
  if (event.target.id === "song-search")
    event.target.dispatchEvent(new Event("input", { bubbles: true }));
});
document.addEventListener("change", async (event) => {
  try {
    const id = event.target.id,
      value = event.target.value;
    if (id === "source-language" || id === "pick-source") {
      closeReaderOptions();
      state.source = value;
      await prepare();
    }
    if (id === "target-language") await readIn(value);
    if (id === "theme") {
      state.settings.theme = value;
      await saveSettings();
    }
    if (id === "cache") {
      if (event.target.checked) {
        state.settings.cache = true;
        await saveSettings();
        toast("Songs you open now can be read offline");
      } else {
        // Turning storage off deletes saved lyrics, so confirm first.
        event.target.checked = true;
        showDialog(
          "Turn off offline reading?",
          "Saved lyrics and translations will be removed from this browser. Favorites and viewing history stay.",
          "Turn off",
          async () => {
            await db.clearContent();
            state.settings.cache = false;
            await saveSettings();
            await refreshSongs();
            render();
            toast("Offline lyrics removed");
          },
          { confirmLabel: "Turn off and remove lyrics", cancelLabel: "Keep offline lyrics" },
        );
      }
    }
    if (id === "import-file") {
      const [file] = event.target.files;
      event.target.value = "";
      if (file) await importLibrary(file);
    }
  } catch (error) {
    toast(error.message);
  }
});

async function exportLibrary() {
  const songs = await db.allSongs();
  const payload = {
    app: "lyrica-web",
    version: 1,
    exportedAt: new Date().toISOString(),
    recent: [],
    favoriteArtists: state.favoriteArtists,
    songs,
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `lyrica-library-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${plural(songs.length, "song")}`);
}
async function importLibrary(file) {
  if (file.size > 20 * 1024 * 1024)
    throw new Error("That file is too large to be a Lyrica backup.");
  const { records, withheld, favoriteArtists } = parseBackup(await file.text(), {
    allowContent: state.settings.cache,
  });
  for (const record of records) {
    const existing = await db.getSong(record.id);
    await db.putSong(
      existing
        ? {
            ...existing,
            favorite: existing.favorite || record.favorite,
            viewed: Math.max(existing.viewed || 0, record.viewed),
            document: existing.document || record.document,
            translations: { ...record.translations, ...existing.translations },
          }
        : record,
    );
  }
  for (const name of favoriteArtists)
    if (!hasArtist(state.favoriteArtists, name))
      state.favoriteArtists = toggleArtist(state.favoriteArtists, name);
  await db.setPreference("favoriteArtists", state.favoriteArtists);
  await refreshSongs();
  render();
  toast(
    `Imported ${plural(records.length, "song")}.${withheld ? " Lyrics weren’t imported because Read offline is off." : ""}`,
  );
}

/** One language to read in, everywhere: the home screen and the reader share it. */
async function readIn(code) {
  state.target = code;
  state.settings.target = code;
  await saveSettings();
  if (state.page === "reader") await prepare();
  render();
}
/** Actions whose result shows in the lyrics close the options that would cover it. */
function closeReaderOptions() {
  const menu = document.querySelector(".reader-options");
  if (!menu?.open) return;
  const focusInside = menu.contains(document.activeElement);
  menu.open = false;
  if (focusInside) menu.querySelector("summary").focus({ preventScroll: true });
}
document.addEventListener("click", async (event) => {
  const nav = event.target.closest('a[href^="#"]');
  if (
    nav &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.button === 0 &&
    ["#search", "#settings"].includes(nav.getAttribute("href")) &&
    location.hash === nav.getAttribute("href")
  ) {
    event.preventDefault();
    await navigate(true).catch((error) => toast(error.message));
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  if (["retranslate", "copy-lyrics", "share", "line-by-line"].includes(action))
    closeReaderOptions();
  try {
    if (action === "open-result")
      await openSong(state.results[Number(button.dataset.index)]);
    if (action === "open-library") {
      const saved = state.songs.find(
        (song) => song.id === button.dataset.index,
      );
      await openSong(saved.song, saved);
    }
    if (action === "back") {
      if (history.state?.lyrica) history.back();
      else location.replace("#search");
    }
    if (action === "favorite-artist") {
      const name = button.dataset.artist;
      state.favoriteArtists = toggleArtist(state.favoriteArtists, name);
      await db.setPreference("favoriteArtists", state.favoriteArtists);
      render();
    }
    if (action === "artist-search") {
      state.query = button.dataset.artist;
      state.artistSearch = true;
      if (state.page === "search") {
        render();
        await search();
      } else {
        pendingSearch = true;
        location.hash = "#search";
      }
    }
    if (action === "clear-search") {
      state.query = "";
      state.artistSearch = false;
      searchController?.abort();
      clearTimeout(debounce);
      state.results = [];
      state.searched = false;
      state.busy = false;
      state.error = "";
      render();
      document.querySelector("#song-search").focus();
    }
    if (action === "retry-search") await search();
    if (action === "retry-lyrics") await loadLyrics();
    if (action === "cancel-translation") {
      translationController?.abort();
      revision++;
      state.translating = false;
      state.lines = [];
      state.message = "Translation stopped.";
      render();
    }
    if (action === "retranslate") await prepare(false, true);
    if (action === "translate") await prepare(true, true);
    if (action === "use-english") await readIn("en");
    if (action === "line-by-line") {
      state.settings.translationStyle =
        state.settings.translationStyle === "lines" ? "context" : "lines";
      await saveSettings();
      const key = translationKey(
        state.source,
        state.target,
        state.settings.translationStyle,
      );
      await prepare(false, !state.reader?.translations[key]);
      render();
    }
    if (action === "favorites" || action === "all-songs") {
      state.favorites = action === "favorites";
      render();
    }
    if (action === "edit") {
      state.editing = !state.editing;
      render();
    }
    if (action === "show-all") {
      state.showAll = true;
      render();
      main.querySelectorAll("#library-records .song-row")[SHORT_LIST]?.focus();
    }
    if (action === "highlight") {
      // Selecting text (to copy a phrase) shouldn't also toggle the highlight.
      const selection = getSelection();
      if (!selection.isCollapsed && button.contains(selection.anchorNode))
        return;
      toggleRow(button);
    }
    if (action === "layout") {
      state.stacked = !state.stacked;
      render();
    }
    if (action === "study") {
      state.settings.study = !state.settings.study;
      state.revealed = new Set();
      await saveSettings();
      render();
    }
    if (action === "smaller" || action === "larger") {
      state.settings.font = Math.max(
        15,
        Math.min(30, state.settings.font + (action === "larger" ? 1 : -1)),
      );
      await saveSettings();
      render();
    }
    if (action === "favorite") {
      state.reader.favorite = !state.reader.favorite;
      await persist();
      render();
      if (state.reader.favorite)
        document.querySelector(".favorite-button")?.classList.add("pop");
      // The filled heart shows the result; screen readers hear it from the button.
    }
    if (action === "share") {
      const url = songLink();
      const { title, artist } = state.reader.song;
      if (navigator.share) {
        try {
          await navigator.share({ title, text: `${title} · ${artist}`, url });
        } catch (error) {
          if (error.name !== "AbortError") await copy(url, "Link copied");
        }
      } else await copy(url, "Link copied");
    }
    if (action === "copy-lyrics")
      await copy(lyricsText(), "Lyrics and translation copied");
    if (action === "close-dialog") requestDialogClose();
    if (action === "discard-draft") dialog.close();
    if (action === "remove") {
      const record = state.songs.find((song) => song.id === button.dataset.id);
      if (!record) return;
      const position = [...main.querySelectorAll(".remove-song")].indexOf(button);
      const show = async () => {
        await refreshSongs();
        if (!state.songs.length) state.editing = false;
        if (state.page === "search") render();
      };
      await db.removeSong(record.id);
      await show();
      const rest = main.querySelectorAll(".remove-song");
      (rest[position] || rest[position - 1] || main.querySelector("h1"))?.focus();
      toast(`Removed “${record.song.title}”`, {
        label: "Undo",
        run: async () => {
          await db.putSong(record);
          await show();
        },
      });
    }
    if (action === "keep-models") {
      let granted = false;
      try {
        granted = Boolean(await navigator.storage?.persist?.());
      } catch {
        /* Falls through to the explanation below. */
      }
      await refreshModels();
      render();
      toast(
        granted
          ? "Your browser will keep downloaded languages"
          : "The browser declined. Adding Lyrica to your Home Screen (or using it more often) helps.",
      );
    }
    if (action === "export-library") await exportLibrary();
    if (action === "import-library") document.querySelector("#import-file")?.click();
    if (action === "clear-models")
      showDialog(
        "Remove downloaded models?",
        "Language models and the shared engine will be removed from this browser. Saved translations stay in your library. A new download is needed to translate more songs.",
        "Remove models",
        async () => {
          await clearTranslationModels();
          await refreshModels();
          render();
          toast("Downloaded models removed.");
        },
        { confirmLabel: "Remove models" },
      );
    if (action === "delete-all")
      showDialog(
        "Delete all songs?",
        "This removes every song, favorite, and saved lyric from this browser. It can’t be undone, so back up first if you might want them later.",
        "Delete all songs",
        async () => {
          await db.clearSongs();
          state.favoriteArtists = [];
          await db.setPreference("favoriteArtists", []);
          await refreshSongs();
          state.reader = null;
          render();
          toast("All songs deleted");
        },
        { confirmLabel: "Delete all" },
      );
    if (action === "manual-original") {
      const reader = state.reader;
      showDialog(
        "Paste original lyrics",
        "Paste lyrics you’re permitted to use. Keep the original line breaks and blank lines between verses.",
        "Use lyrics",
        async (text) => {
          const cleaned = cleanLyrics(text);
          if (!cleaned) throw new Error("Paste some lyrics first.");
          lyricsController?.abort();
          reader.loading = false;
          reader.document = { text: cleaned, source: "manual" };
          reader.translations = {};
          state.selected = -1;
          state.lines = [];
          state.message = "";
          await persist();
          // Show the new lyrics immediately; translation status follows.
          render();
          await prepare();
        },
        { textarea: "Original lyrics", confirmLabel: "Use lyrics" },
      );
      document.querySelector("#manual-text").value =
        reader.document?.text || "";
    }
    if (action === "manual-translation") {
      const reader = state.reader;
      const lineCount = reader.document.text.split("\n").filter(Boolean).length;
      showDialog(
        "Paste a translation",
        `Paste the ${languageName(state.target)} translation with ${plural(lineCount, "line")}, one for each original line. Blank verse breaks will be preserved.`,
        "Use translation",
        async (text) => {
          const lines = alignTranslation(reader.document.text, text);
          translationController?.abort();
          revision++;
          state.translating = false;
          state.lines = lines;
          delete reader.translations[
            translationKey(state.source, state.target, "context")
          ];
          delete reader.translations[
            translationKey(state.source, state.target, "lines")
          ];
          reader.translations[`${state.source}:${state.target}`] = lines;
          state.grouped = false;
          state.message = "Translation supplied by you.";
          state.quiet = true;
          await persist();
          render();
        },
        {
          textarea: "Translated lyrics",
          confirmLabel: "Use translation",
          originalText: reader.document.text,
        },
      );
    }
  } catch (error) {
    toast(error.message);
  }
});

/* Keyboard ---------------------------------------------------------------- */

document.addEventListener("keydown", (event) => {
  const target = document.activeElement;
  const modified = event.ctrlKey || event.metaKey || event.altKey;
  if (
    event.key === "/" &&
    !modified &&
    !dialog.open &&
    !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  ) {
    const input = document.querySelector("#song-search");
    if (input) {
      event.preventDefault();
      input.focus();
    }
  }
  // Lyric rows: one Tab stop, arrow keys move the highlighted line.
  const row = target?.closest?.(".lyric-row");
  if (row && !dialog.open) {
    if ((event.key === " " || event.key === "Enter") && !modified) {
      event.preventDefault();
      toggleRow(row);
      return;
    }
    const rows = lyricRows();
    const index = rows.indexOf(row);
    const next = {
      ArrowDown: rows[index + 1],
      j: rows[index + 1],
      ArrowUp: rows[index - 1],
      k: rows[index - 1],
      Home: rows[0],
      End: rows.at(-1),
    }[event.key];
    if (!modified && event.key in { ArrowDown: 1, ArrowUp: 1, j: 1, k: 1, Home: 1, End: 1 }) {
      event.preventDefault();
      if (next) focusRow(next);
      return;
    }
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === "c" &&
      getSelection().isCollapsed
    ) {
      event.preventDefault();
      copy(pairText(row), "Line copied");
      return;
    }
  }
  // Search results: arrow keys move between the field and recordings.
  if (!modified && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    const results = [...main.querySelectorAll('[data-action="open-result"]')];
    if (target?.id === "song-search" && event.key === "ArrowDown" && results[0]) {
      event.preventDefault();
      results[0].focus();
    } else if (results.includes(target)) {
      event.preventDefault();
      const position = results.indexOf(target) + (event.key === "ArrowDown" ? 1 : -1);
      (results[position] || (position < 0 ? document.querySelector("#song-search") : null))?.focus();
    }
  }
  if (event.key === "Escape") {
    if (document.querySelector(".reader-options")?.open) closeReaderOptions();
    else if (row && state.selected >= 0) {
      const previous = state.selected;
      state.selected = -1;
      refreshRow(previous);
    }
  }
});
document.addEventListener("click", (event) => {
  const menu = document.querySelector(".reader-options");
  // On phones the options are a sheet; its backdrop belongs to the disclosure itself.
  if (menu && (event.target === menu || !menu.contains(event.target)))
    menu.open = false;
});

for (const type of ["online", "offline"])
  window.addEventListener(type, () => {
    if (state.page === "search") render();
  });

/* Start --------------------------------------------------------------------- */

async function boot() {
  try {
    state.settings = {
      ...state.settings,
      ...(await db.preference("settings")),
    };
    state.settings.translationStyle =
      state.settings.translationStyle === "lines" ? "lines" : "context";
    state.settings.font = Math.max(
      15,
      Math.min(30, Number(state.settings.font) || 21),
    );
    // Earlier versions kept recent searches; the songs themselves replace them.
    if ((await db.preference("recent"))?.length)
      await db.setPreference("recent", []);
    state.favoriteArtists = (await db.preference("favoriteArtists")) || [];
    applySettings();
    if (!db.storage.persistent)
      toast(
        "This browser is blocking storage. Lyrica works, but your library lasts only until you close this tab.",
      );
    await route(false);
  } catch (error) {
    render();
    toast(error.message);
  }
}
boot();
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("./sw.js").catch(() => {
    /* Reader still works when installation is unavailable. */
  });
