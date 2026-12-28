// Pure search helpers: query cleanup, ranking, and artist bookkeeping.
import { artistParts, normalize, similarity, titleParts } from "./core.mjs";

const fold = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Accent- and punctuation-insensitive form used to compare names. */
export const normalizeName = fold;
export const sameArtist = (a, b) => fold(a) === fold(b);

/**
 * Loosen a query that returned too little: drop bracketed notes, "feat." tails,
 * punctuation and filler such as "lyrics", so "Song (Official Video) lyrics" still matches.
 */
export function simplifyQuery(query) {
  return String(query ?? "")
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .replace(/\b(?:feat|ft|featuring)\b\.?.*$/i, " ")
    .replace(/\b(?:official|lyrics?|lyric video|audio|video|letra)\b/gi, " ")
    .replace(/[^\p{L}\p{N}\s'’-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split "Title by Artist" or "Title - Artist" so each side can be ranked separately. */
export function splitQuery(query) {
  const match = String(query ?? "").match(/^(.+?)\s+(?:by|-|–|—)\s+(.+)$/i);
  return match
    ? { title: match[1].trim(), artist: match[2].trim() }
    : { title: "", artist: "" };
}

/** Remove repeated songs (same id), keeping the first occurrence. */
export const uniqueSongs = (songs) => [
  ...new Map(songs.map((song) => [song.id, song])).values(),
];

const COVER =
  /\b(karaoke|tribute|made famous|in the style of|originally performed|lullaby|covers?|renditions?|piano|8 bit|music box|ringtone|kidz bop|workout)\b/;
const VARIANT =
  /\b(instrumental|remix|rmx|mix|live|en vivo|sped up|slowed|nightcore|acoustic|demo|version)\b/;
/** One song however it is titled or credited: used to merge the two catalogs. */
export const songKey = (song) =>
  `${titleParts(song.title).name}|${artistParts(song.artist)[0] || ""}`;

/**
 * Order results. The catalog already ranks by popularity, so its order leads;
 * matching both title and artist, and having lyrics, move a song up, and covers
 * or variants nobody asked for move down. `lyrics` maps a song's key to how
 * many transcriptions exist for it.
 */
export function rankSongs(songs, query, lyrics = new Map()) {
  const { title, artist } = splitQuery(query);
  const text = title && artist ? `${title} ${artist}` : query;
  const whole = normalize(text);
  const tokens = whole.split(" ").filter(Boolean);
  const inLatin = /\p{Script=Latin}/u.test(whole);
  const script = inLatin
    ? /\p{Script=Latin}/u
    : /(?!\p{Script=Latin})\p{L}/u;
  // Several results credited to (nearly) this name: the search is for an artist.
  const isArtist = (song) => similarity(normalize(song.artist), whole) >= 0.8;
  const artistSearch = songs.slice(0, 40).filter(isArtist).length >= 3;
  const score = (song, order) => {
    // Songs only the lyrics catalog has join just below Apple's best matches.
    const index = Number(song.id) < 0 ? 4 : order;
    const parts = titleParts(song.title);
    const name = parts.name.split(" ");
    const by = normalize(song.artist);
    const byWords = by.split(" ");
    const rest = tokens.filter((token) => !name.includes(token));
    let points = index ? -Math.min(index, 60) * 0.7 : 6;
    // Apple finds "Tamally Maak" for "تملي معاك"; letters can't be compared then.
    const comparable = script.test(by + parts.name);
    points += comparable
      ? (30 * tokens.filter((t) => name.includes(t) || byWords.includes(t)).length) /
        Math.max(1, tokens.length)
      : inLatin
        ? 30
        : 48;
    // The whole search reads as "title", "artist", or "title artist".
    if (name.every((word) => tokens.includes(word))) {
      if (!rest.length) points += 15;
      else if (rest.every((word) => byWords.includes(word))) points += 30;
    }
    if (artistSearch && isArtist(song)) points += 45;
    const label = normalize(`${song.title} ${song.album} ${song.artist}`);
    const cover = label.match(COVER)?.[0];
    if (cover && !whole.includes(cover)) points -= 30;
    const variant = normalize(song.title).match(VARIANT)?.[0];
    if (variant && !whole.includes(variant)) points -= 10;
    const known = lyrics.get(songKey(song)) || 0;
    if (known) points += 5 + (Math.min(known, 6) - 1) * 3;
    // Tidy titles before "Artist Song" uploads.
    if (parts.name !== by && parts.name.startsWith(`${by} `)) points -= 12;
    return points;
  };
  return songs
    .map((song, index) => ({ song, index, points: score(song, index) }))
    .sort((a, b) => b.points - a.points || a.index - b.index)
    .map((entry) => entry.song);
}

/** Songs credited to an artist; also matches collaborations like "A & B". */
export function byArtist(songs, name) {
  const want = fold(name);
  if (!want) return songs;
  return songs.filter((song) => {
    const credited = fold(song.artist);
    return (
      credited === want ||
      ` ${credited} `.includes(` ${want} `)
    );
  });
}

/** Distinct artists in a list of songs, most songs first. */
export function artistsOf(songs, limit = 8) {
  const counts = new Map();
  for (const song of songs) {
    const key = fold(song.artist);
    if (!key) continue;
    const entry = counts.get(key) || { name: song.artist, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export const hasArtist = (list, name) =>
  list.some((item) => sameArtist(item, name));

/** Add or remove an artist, matching ignoring case and accents. */
export function toggleArtist(list, name) {
  return hasArtist(list, name)
    ? list.filter((item) => !sameArtist(item, name))
    : [...list, name].sort((a, b) => a.localeCompare(b));
}
