// Stand-ins for services.mjs and translation.mjs in the shareable preview, where
// outside requests are blocked. Songs, lyrics and translations here are original
// and fictional, written for this preview.
import { normalize } from "./core.mjs";
import { translationUnits } from "./translation-text.mjs";
export { models } from "./translation-models.mjs";

const art = (background, shapes) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${background}"/>${shapes}</svg>`)}`;

const SONGS = [
  {
    song: { id: 9001, title: "Amanecer en la costa", artist: "Marisol Vega", album: "Costa", duration: 211 },
    art: art("#f2b88a", '<circle cx="50" cy="56" r="22" fill="#e5603d"/><path d="M0 62h100v38H0z" fill="#23495c"/><path d="M34 70h32M40 78h20M45 86h10" stroke="#e5603d" stroke-width="3" stroke-linecap="round"/>'),
    language: "es",
    lines: [
      ["La mañana llega despacio", "Morning arrives slowly"],
      ["con la sal sobre la piel,", "with salt on my skin,"],
      ["y una barca abre el silencio", "and a small boat opens the silence"],
      ["como quien abre un papel.", "like someone unfolding a letter."],
      null,
      ["No me esperes en la orilla,", "Don’t wait for me on the shore,"],
      ["que ya aprendí a navegar.", "I have learned to sail by now."],
      ["Llevo tu nombre en la vela", "I carry your name on the sail"],
      ["y todo el tiempo del mar.", "and all the time in the sea."],
    ],
  },
  {
    song: { id: 9002, title: "La ciudad despierta", artist: "Marisol Vega", album: "Costa", duration: 187 },
    art: art("#1f2a44", '<path d="M8 100V52h16v48zM30 100V34h18v66zM54 100V46h14v54zM74 100V26h18v74z" fill="#5d78b8"/><path d="M34 42h4v5h-4zM41 54h4v5h-4zM79 36h4v5h-4zM84 52h4v5h-4zM13 62h4v5h-4zM59 56h4v5h-4z" fill="#ffd77a"/>'),
    language: "es",
    lines: [
      ["Se encienden las ventanas una a una,", "The windows light up one by one,"],
      ["el pan perfuma la esquina.", "bread sweetens the corner."],
      ["La ciudad bosteza y canta", "The city yawns and sings"],
      ["detrás de cada cortina.", "behind every curtain."],
      null,
      ["Dame la mano, caminemos,", "Give me your hand, let’s walk,"],
      ["que el día no va a esperar.", "the day is not going to wait."],
    ],
  },
  {
    song: { id: 9003, title: "Lune de papier", artist: "Atelier Nord", album: "Papier", duration: 243 },
    art: art("#33305c", '<circle cx="54" cy="46" r="26" fill="#f4efdf"/><circle cx="64" cy="40" r="22" fill="#33305c"/><circle cx="22" cy="24" r="2" fill="#f4efdf"/><circle cx="80" cy="74" r="2" fill="#f4efdf"/><circle cx="26" cy="78" r="1.6" fill="#f4efdf"/>'),
    language: "fr",
    lines: [
      ["J’ai plié la lune en quatre", "I folded the moon in four"],
      ["pour la glisser sous ta porte.", "to slip it under your door."],
      ["Si la nuit te semble noire,", "If the night seems dark to you,"],
      ["c’est un peu de jour que j’apporte.", "I am bringing you a little daylight."],
      null,
      ["Garde-la près de la fenêtre,", "Keep it near the window,"],
      ["elle connaît le chemin.", "it knows the way."],
    ],
  },
  {
    song: { id: 9004, title: "نور الصباح", artist: "ليلى حداد", album: "حديقة", duration: 224 },
    art: art("#2f6f62", '<circle cx="50" cy="50" r="13" fill="#f3d27a"/><g stroke="#f3d27a" stroke-width="5" stroke-linecap="round"><path d="M50 18v10M50 72v10M18 50h10M72 50h10M28 28l7 7M65 65l7 7M72 28l-7 7M35 65l-7 7"/></g>'),
    language: "ar",
    lines: [
      ["يا نور الصباح، ادخل بيتنا", "O morning light, come into our home"],
      ["واجلس معنا قليلًا.", "and sit with us a while."],
      ["عندنا خبز وحكاية", "We have bread and a story"],
      ["وقلب لا يعرف الرحيل.", "and a heart that does not know how to leave."],
    ],
  },
  {
    song: { id: 9005, title: "Quédate un rato", artist: "Los Faroles", album: "En vivo", duration: 265 },
    art: art("#b5443c", '<path d="M50 14v12" stroke="#f6e3c5" stroke-width="3"/><path d="M34 30h32l-5 40H39z" fill="#f6c667"/><path d="M32 26h36v7H32zM38 70h24v7H38z" fill="#5b1f1f"/>'),
    language: "es",
    lines: [
      ["Quédate un rato, que la luna", "Stay a while, the moon"],
      ["todavía no se va.", "is not leaving yet."],
      ["Hay café, hay una silla", "There is coffee, there is a chair"],
      ["y mil cosas que contar.", "and a thousand things to tell."],
    ],
  },
];
const songs = SONGS.map(({ song, art }) => ({ ...song, artworkURL: art }));
const textOf = (sample) =>
  sample.lines.map((line) => (line ? line[0] : "")).join("\n");
const sampleFor = (text) => SONGS.find((sample) => textOf(sample) === text);
const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Request cancelled", "AbortError"));
    });
  });

export async function songByID(id) {
  return songs.find((song) => song.id === Number(id));
}
export async function searchSongs(query, signal) {
  await wait(250, signal);
  if (/^\d+$/.test(query.split("/").pop()) && query.startsWith("http"))
    return songs.filter((song) => song.id === Number(query.split("/").pop()));
  const words = normalize(query).split(" ").filter(Boolean);
  return songs.filter((song) => {
    const text = normalize(`${song.title} ${song.artist} ${song.album}`);
    return words.length && words.every((word) => text.includes(word));
  });
}
export async function fetchLyrics(song, signal) {
  await wait(350, signal);
  const sample = SONGS.find((item) => item.song.id === song.id);
  return { text: textOf(sample), source: "preview", language: sample.language };
}
export async function detectLanguage() {
  return "";
}
export async function translationStatus(source, target) {
  if (source === target) return "same";
  if (!source) return "source-needed";
  return target === "en" ? "downloadable" : "unavailable";
}
export async function translateLines(text, source, target, { signal, style, onLine }) {
  const sample = sampleFor(text);
  if (!sample) throw new Error("This preview only translates its sample songs.");
  const lines = sample.lines.map(() => "");
  const units = translationUnits(text, style).filter((unit) => unit.text);
  for (const unit of units) {
    await wait(220, signal);
    const count = unit.text.split("\n").length;
    lines[unit.start] = sample.lines
      .slice(unit.start, unit.start + count)
      .map((line) => line[1])
      .join(" ");
    onLine(unit.start, lines[unit.start]);
  }
  return lines;
}
export async function clearTranslationModels() {}
