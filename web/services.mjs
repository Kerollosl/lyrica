import {
  appleReference,
  linkIn,
  documentFrom,
  matchRecording,
  recordScore,
  titleParts,
} from "./core.mjs";
import {
  rankSongs,
  simplifyQuery,
  byArtist,
  songKey,
  uniqueSongs,
} from "./search.mjs";
const recentRequests = new Map();
const abortError = () => new DOMException("Request cancelled", "AbortError");
// Apple allows roughly 20 calls a minute, so a short burst is free and only
// sustained use is spaced out. LRCLIB publishes no limit; stay polite.
const LIMITS = { "itunes.apple.com": { burst: 12, window: 60000 } };
const POLITE = { burst: 10, window: 10000 };
async function pace(host, signal) {
  const { burst, window } = LIMITS[host] || POLITE;
  while (true) {
    if (signal?.aborted) throw abortError();
    const now = Date.now();
    const recent = (recentRequests.get(host) || []).filter(
      (time) => now - time < window,
    );
    recentRequests.set(host, recent);
    if (recent.length < burst) {
      recent.push(now);
      return;
    }
    // Past the burst, one request every few seconds rather than a long stall.
    const delay = Math.min(recent[0] + window - now, 3100);
    await new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(abortError());
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, delay);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    if (delay === 3100) recent.shift();
  }
}
async function get(url, signal) {
  const host = new URL(url).hostname;
  for (let attempt = 0; attempt < 2; attempt++) {
    await pace(host, signal);
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal?.addEventListener("abort", cancel, { once: true });
    const timeout = setTimeout(
      () =>
        controller.abort(
          new DOMException("The request timed out. Try again.", "TimeoutError"),
        ),
      20000,
    );
    try {
      if (signal?.aborted) throw abortError();
      const response = await fetch(url, {
        signal: controller.signal,
        cache: "no-store",
      });
      // Apple answers 403, not 429, when it is limiting requests.
      if (
        response.status === 429 ||
        (response.status === 403 && host === "itunes.apple.com")
      )
        throw new Error(
          "The service is busy. Wait a minute before trying again.",
        );
      if (response.status === 404) return null;
      if (response.status >= 500 && attempt === 0) continue;
      if (!response.ok)
        throw new Error(
          "The service is temporarily unavailable. Try again shortly.",
        );
      return await response.json();
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (controller.signal.aborted)
        throw new Error("The request timed out. Try again.");
      if (error instanceof TypeError)
        throw new Error(
          "Couldn’t connect. Check your connection, or open a saved song in Library.",
        );
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", cancel);
    }
  }
}
function songFrom(track) {
  return {
    id: track.trackId,
    title: track.trackName,
    artist: track.artistName,
    album: track.collectionName || "",
    duration: (track.trackTimeMillis || 0) / 1000,
    artworkURL: track.artworkUrl100?.replace("100x100bb", "600x600bb"),
    appleMusicURL: track.trackViewUrl,
  };
}
const LRCLIB = "https://lrclib.net/api";
const songsIn = (data) =>
  uniqueSongs(
    (data?.results || []).filter((track) => track.kind === "song").map(songFrom),
  );
const catalog = async (params, signal) =>
  songsIn(
    await get(
      `https://itunes.apple.com/search?${new URLSearchParams(params)}`,
      signal,
    ),
  );
const lookup = async (id, country, signal) => {
  const data = await get(
    `https://itunes.apple.com/lookup?${new URLSearchParams({ id, country, entity: "song", limit: 200 })}`,
    signal,
  );
  return { songs: songsIn(data), first: data?.results?.[0] };
};
const lyricsSearch = async (params, signal) => {
  const records = await get(
    `${LRCLIB}/search?${new URLSearchParams(params)}`,
    signal,
  );
  return Array.isArray(records) ? records : [];
};
/**
 * Songs LRCLIB has words for. Apple's search leaves out some very well-known
 * recordings and limits how often it can be asked, so this is a second catalog.
 * Ids are negative so they can never collide with Apple's.
 */
async function lyricsCatalog(query, signal) {
  const records = await lyricsSearch({ q: query }, signal);
  const songs = new Map();
  const counts = new Map();
  for (const record of records) {
    // Uploads named after a video ("Artist - Song (Official Video) | Album") aren't song titles.
    if (!record.plainLyrics && !record.syncedLyrics) continue;
    if (/\s[-–|]\s/.test(record.trackName) || / - topic$/i.test(record.artistName))
      continue;
    const song = songFromRecord(record);
    const key = songKey(song);
    counts.set(key, (counts.get(key) || 0) + 1);
    if (!songs.has(key)) songs.set(key, song);
  }
  return { songs: [...songs.values()], counts };
}
const songFromRecord = (record) => ({
  id: -record.id,
  title: record.trackName,
  artist: record.artistName,
  album: record.albumName || "",
  duration: record.duration || 0,
});
/** The songs a pasted Apple Music link points to: one song, or an album to pick from. */
async function songsFromLink(link, signal) {
  const reference = appleReference(link);
  // Some songs are listed in only one storefront, so the US one is a second chance.
  for (const country of new Set([reference.country, "US"])) {
    const { songs, first } = await lookup(reference.id, country, signal);
    const exact = songs.filter((song) => song.id === reference.id);
    if (exact.length) return exact;
    if (songs.length) return songs;
    if (first?.trackName && first.artistName)
      return searchSongs(`${first.trackName} ${first.artistName}`, signal);
  }
  if (reference.album) {
    const { songs } = await lookup(reference.album, reference.country, signal);
    if (songs.length) return songs;
  }
  const songs = reference.words
    ? await searchSongs(reference.words, signal)
    : [];
  if (!songs.length)
    throw new Error(
      "Apple doesn\u2019t list this song in its catalog. Try searching by title and artist.",
    );
  return songs;
}
/** One song by the number in a shared Lyrica link. */
export async function songByID(id, signal) {
  if (Number(id) < 0) {
    const record = await get(`${LRCLIB}/get/${-id}`, signal);
    return record && songFromRecord(record);
  }
  return (await lookup(id, "US", signal)).songs[0];
}
/**
 * Search Apple's catalog. With `artist: true` the text is matched against artist
 * names only, so a name returns that artist's songs rather than title matches.
 */
export async function searchSongs(query, signal, { artist = false } = {}) {
  if (linkIn(query)) return songsFromLink(query, signal);
  const base = { entity: "song", media: "music", limit: 200, country: "US" };
  if (artist) {
    const songs = await catalog(
      { ...base, term: query, attribute: "artistTerm" },
      signal,
    );
    const exact = byArtist(songs, query);
    return rankSongs(exact.length ? exact : songs, query);
  }
  const simple = simplifyQuery(query) || query;
  const [apple, words] = await Promise.allSettled([
    catalog({ ...base, term: query }, signal).then(async (songs) =>
      // Too few hits: retry with a cleaned-up query so stray words don't hide the song.
      songs.length < 5 && simple !== query
        ? uniqueSongs([...songs, ...(await catalog({ ...base, term: simple }, signal))])
        : songs,
    ),
    lyricsCatalog(simple, signal),
  ]);
  if (signal?.aborted) throw abortError();
  const { songs: extra, counts } = words.value || { songs: [], counts: new Map() };
  const listed = apple.value || [];
  if (!listed.length && !extra.length && apple.reason) throw apple.reason;
  const known = new Set(listed.map(songKey));
  return rankSongs(
    [...listed, ...extra.filter((song) => !known.has(songKey(song)))],
    query,
    counts,
  );
}
export async function fetchLyrics(song, signal) {
  if (Number(song.id) < 0) {
    const record = await get(`${LRCLIB}/get/${-song.id}`, signal);
    if (record) return documentFrom(record);
  }
  const { display } = titleParts(song.title);
  const title = display || song.title;
  // Credits are written many ways ("A & B", "A feat. B"); the first name finds them all.
  const lead = song.artist.split(/\s*(?:[,;/&،]|\s(?:feat|ft|featuring|with|x)\b\.?)\s*/i)[0] || song.artist;
  const params = new URLSearchParams({
    track_name: song.title,
    artist_name: song.artist,
    album_name: song.album,
  });
  if (song.duration) params.set("duration", Math.round(song.duration));
  const exact = await get(`${LRCLIB}/get?${params}`, signal);
  if (exact && recordScore(exact, song) !== null && !exact.instrumental) {
    try {
      return documentFrom(exact);
    } catch {
      /* A record without words: another copy may have them. */
    }
  }
  // From the narrowest search to the widest; the matcher stays equally strict.
  const searches = [
    { track_name: title, artist_name: lead },
    { q: `${title} ${lead}` },
    { track_name: title },
  ];
  const records = exact ? [exact] : [];
  let failure;
  for (const search of searches) {
    records.push(...(await lyricsSearch(search, signal)));
    const unique = [...new Map(records.map((record) => [record.id, record])).values()];
    try {
      return matchRecording(unique, song);
    } catch (error) {
      // An instrumental or conflicting match says more than "nothing found".
      if (!failure || unique.some((record) => recordScore(record, song) !== null))
        failure = error;
    }
  }
  throw failure;
}
