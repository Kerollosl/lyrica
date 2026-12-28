import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  cleanLyrics,
  appleReference,
  linkIn,
  matchRecording,
  recordScore,
  titleParts,
  alignTranslation,
  storageRecord,
  escapeHTML,
} from "../../web/core.mjs";
const demo = JSON.parse(
  readFileSync(new URL("fixture-song.json", import.meta.url), "utf8"),
);
test("timestamps and metadata are stripped while verses survive", () =>
  assert.equal(
    cleanLyrics("[ar:Artist]\r\n[00:01.20]Hola\r\n\r\n[01:00]Mundo"),
    "Hola\n\nMundo",
  ));
test("Apple links resolve what they point to, wherever they were pasted", () => {
  assert.deepEqual(
    appleReference("https://music.apple.com/es/album/la-luz-single/123?i=456"),
    { kind: "song", id: 456, album: 123, country: "ES", words: "la luz" },
  );
  const kind = (link) => appleReference(link).kind;
  assert.equal(kind("https://music.apple.com/us/album/a/123"), "album");
  assert.equal(kind("https://music.apple.com/us/artist/a/123"), "artist");
  assert.equal(kind("https://music.apple.com/us/music-video/a/123"), "music-video");
  assert.equal(kind("https://embed.music.apple.com/us/album/a/123?i=4"), "song");
  assert.equal(kind("https://itunes.apple.com/us/album/a/id123?i=4&uo=4"), "song");
  assert.equal(
    appleReference("https://music.apple.com/eg/song/%D8%AA%D9%85%D9%84%D9%8A/123").words,
    "تملي",
  );
  assert.equal(
    linkIn("La luz by Example https://music.apple.com/us/song/123"),
    "https://music.apple.com/us/song/123",
  );
  assert.equal(linkIn("music.apple.com/us/song/123"), "https://music.apple.com/us/song/123");
  assert.equal(linkIn("apple music by example"), "");
});
test("playlists, spoofed hosts and unsafe identifiers are rejected", () => {
  for (const url of [
    "https://music.apple.com/us/playlist/a/pl.123",
    "https://music.apple.com.evil.test/song/12",
    "https://music.apple.com/us/song/a/9999999999999999999999",
  ])
    assert.throws(() => appleReference(url));
});
const song = {
  id: 1,
  title: "Canción",
  artist: "Artist",
  album: "Album",
  duration: 200,
};
const record = {
  trackName: "Cancion",
  artistName: "Artist",
  albumName: "Album",
  duration: 200,
  instrumental: false,
  plainLyrics: "Hola\n\nMundo",
};
test("matches normalized metadata and prefers plain lyrics", () =>
  assert.equal(
    matchRecording([{ ...record, syncedLyrics: "[00:01]wrong" }], song).text,
    "Hola\n\nMundo",
  ));
test("wrong versions, lengths and artists are rejected", () => {
  for (const other of [
    { trackName: "Canción (Live)" },
    { duration: 240 },
    { artistName: "Someone else" },
  ])
    assert.throws(() => matchRecording([{ ...record, ...other }], song));
});
test("transcriptions vote, and only a real disagreement is refused", () => {
  const odd = { ...record, plainLyrics: "Different" };
  assert.throws(() => matchRecording([record, odd], song), /conflicting/);
  const copy = { ...record, plainLyrics: "¡Hola,\nmundo!" };
  assert.equal(matchRecording([odd, record, copy], song).text, "Hola\n\nMundo");
  assert.equal(
    matchRecording([{ ...record, instrumental: true }, record], song).text,
    "Hola\n\nMundo",
  );
});
test("credits, title notes, spellings and alphabets don't hide a song", () => {
  const duet = {
    ...song,
    title: "La luz (feat. Someone) [2011 Remaster]",
    artist: "Artist & Friend",
  };
  const fits = (other, target = duet) =>
    recordScore({ ...record, ...other }, target) !== null;
  assert.ok(fits({ trackName: "La Luz" }));
  assert.ok(fits({ trackName: "Artist - La luz", artistName: "Artist, Friend" }));
  assert.ok(!fits({ trackName: "La luz (Remix)" }));
  const arabic = { ...song, title: "Tamly Maak", artist: "Amr Diab" };
  assert.ok(fits({ trackName: "Tamally Maak", artistName: "Amr Diab" }, arabic));
  assert.ok(!fits({ trackName: "Tamally Maak", artistName: "Amr Diab", duration: 210 }, arabic));
  assert.ok(fits({ trackName: "Tamly Maak", artistName: "عمرو دياب", duration: 201 }, arabic));
  assert.ok(!fits({ trackName: "Tamly Maak", artistName: "عمرو دياب", duration: 206 }, arabic));
  assert.deepEqual(titleParts("Hello - Live at Home").notes, ["live at home"]);
  assert.equal(titleParts("÷").name, "÷");
});
test("manual translations restore blank verses and reject missing lines", () => {
  assert.deepEqual(alignTranslation("Hola\n\nMundo", "Hello\nWorld"), [
    "Hello",
    "",
    "World",
  ]);
  assert.throws(() => alignTranslation("Hola\nMundo", "Hello"));
});
test("metadata bookmarks never retain lyrics or translations without permission", () => {
  const record = storageRecord(demo, true, false);
  assert.equal(record.document, null);
  assert.deepEqual(record.translations, {});
  assert.equal(record.favorite, true);
  assert.equal(
    storageRecord(demo, true, true).document.text,
    demo.document.text,
  );
});
test("external metadata is escaped", () =>
  assert.equal(escapeHTML('<script>"&'), "&lt;script&gt;&quot;&amp;"));
test("artwork gives its strongest colour, and greys a quiet one", async () => {
  const { strongestHue } = await import("../../web/core.mjs");
  const pixels = (...colors) => colors.flatMap((rgb) => [...rgb, 255]);
  const { hue, saturation } = strongestHue(
    pixels([20, 20, 20], [240, 30, 40], [230, 20, 40], [60, 80, 200]),
  );
  assert.ok(hue > 345 || hue < 10, `expected red, got ${hue}`);
  assert.ok(saturation > 50);
  assert.ok(strongestHue(pixels([0, 0, 0], [128, 128, 128], [255, 255, 255])).saturation < 30);
});

test("interface counts use English plural forms", async () => {
  const { plural } = await import("../../web/core.mjs");
  assert.equal(plural(0, "song"), "0 songs");
  assert.equal(plural(1, "song"), "1 song");
  assert.equal(plural(2, "result"), "2 results");
});

test("script detection guesses only unambiguous writing systems", async () => {
  const { scriptLanguage } = await import("../../web/core.mjs");
  assert.equal(scriptLanguage("أفتح النافذة للنهار\nفيأتي الضوء ليجدني"), "ar");
  assert.equal(scriptLanguage("שלום עולם ומה שלומך"), "he");
  assert.equal(scriptLanguage("안녕하세요 여러분"), "ko");
  assert.equal(scriptLanguage("こんにちは世界のみなさん"), "ja");
  // Latin-script languages are left for the reader to choose.
  assert.equal(scriptLanguage("Abro la ventana al día"), "");
  assert.equal(scriptLanguage("ok"), "");
});

test("library backups are validated and respect the storage opt-in", async () => {
  const { parseBackup } = await import("../../web/core.mjs");
  const backup = {
    app: "lyrica-web",
    version: 1,
    recent: ["hola", 4],
    songs: [
      {
        id: "1",
        song: { id: 1, title: "Uno", artist: "A", album: "B", duration: 120, artworkURL: "javascript:alert(1)" },
        favorite: true,
        viewed: 5,
        document: { text: "Hola", source: "manual" },
        translations: { "es:en": ["Hello"], bad: [1] },
      },
      { song: { title: "No id" } },
    ],
  };
  const withheld = parseBackup(JSON.stringify(backup));
  assert.equal(withheld.records.length, 1);
  assert.equal(withheld.withheld, 1);
  assert.equal(withheld.records[0].document, null);
  assert.deepEqual(withheld.records[0].translations, {});
  assert.equal(withheld.records[0].song.artworkURL, undefined);
  assert.deepEqual(withheld.recent, ["hola"]);
  const allowed = parseBackup(backup, { allowContent: true });
  assert.equal(allowed.records[0].document.text, "Hola");
  assert.deepEqual(allowed.records[0].translations, { "es:en": ["Hello"] });
  assert.throws(() => parseBackup("{not json"), /isn’t a Lyrica library backup/);
  assert.throws(() => parseBackup({ app: "other", songs: [] }), /isn’t a Lyrica library backup/);
});

test("word-based guessing recognises common Latin-script languages and abstains when unsure", async () => {
  const { guessLanguage } = await import("../../web/core.mjs");
  assert.equal(guessLanguage("Abro la ventana al día\ny la luz me viene a encontrar.\n\nCada calle guarda una historia"), "es");
  assert.equal(guessLanguage("Je n’en peux plus de faire semblant\nTu me manques plus que je ne le pensais"), "fr");
  assert.equal(guessLanguage("Non so più come vivere senza di te\nperché ogni giorno sei nella mia testa"), "it");
  assert.equal(guessLanguage("Eu não sei mais como viver sem você\nporque todos os dias você está na minha mente"), "pt");
  assert.equal(guessLanguage("Ich weiß nicht mehr wie ich ohne dich leben soll\nweil du jeden Tag in meinem Kopf bist"), "de");
  assert.equal(guessLanguage("I don't know how to live without you\nbecause you are in my head every day"), "en");
  // Too little text, or no clear winner: no guess.
  assert.equal(guessLanguage("Hola mundo"), "");
  assert.equal(guessLanguage("la la la la la la la la la la"), "");
});
