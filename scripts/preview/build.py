#!/usr/bin/env python3
"""Build a self-contained preview of the web app for a sandboxed page host.

The preview is the real app from web/ with its two network modules replaced by
samples.mjs (original fictional songs), and without features a sandbox blocks:
the service worker, downloads, and web share. Example:
  python3 scripts/preview/build.py /tmp/lyrica-preview
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"


def swap(text, pairs):
    for old, new in pairs:
        # Fail loudly when the app changes, rather than publish a half-patched preview.
        if old not in text:
            raise SystemExit(f"Preview patch no longer matches: {old[:80]}")
        text = text.replace(old, new)
    return text


def main(output):
    output.mkdir(parents=True, exist_ok=True)
    for name in ["style.css", "theme-init.js", "icons.mjs", "record.mjs", "core.mjs", "store.mjs", "search.mjs", "translation-models.mjs", "translation-text.mjs"]:
        (output / name).write_text((WEB / name).read_text())
    for folder, pattern in [("fonts", "*"), ("vendor/three", "*")]:
        (output / folder).mkdir(parents=True, exist_ok=True)
        for file in (WEB / folder).glob(pattern):
            (output / folder / file.name).write_bytes(file.read_bytes())
    (output / "samples.mjs").write_text((ROOT / "scripts/preview/samples.mjs").read_text())

    html = (WEB / "index.html").read_text()
    html = re.sub(r"\s*<!--.*?-->\s*<meta\s+http-equiv=.*?/>", "", html, count=1, flags=re.S)
    html = re.sub(r'\s*<link rel="(icon|apple-touch-icon|manifest)"[^>]*>', "", html)
    html = swap(html, [
        (",viewport-fit=cover", ""),
        ('href="#settings"', 'href="#preferences"'),
        ("</title>", '</title>\n    <meta name="claude:search" content="Interactive preview of Lyrica, a web app that shows song lyrics next to a translation. Search sample songs, open one, translate it, change languages and text size, and keep your songs on one home screen. A spinning 3D record shows the reading language, and each song’s page takes its cover’s colour. Built for phones and desktop, in light and dark.">'),
    ])
    (output / "index.html").write_text(html)

    app = (WEB / "app.mjs").read_text()
    app = swap(app, [
        ('from "./services.mjs"', 'from "./samples.mjs"'),
        ('from "./translation.mjs"', 'from "./samples.mjs"'),
        ('song.artworkURL?.startsWith("https://")', '/^(https:|data:image)/.test(song.artworkURL || "")'),
        ('if (!url?.startsWith("https://")) return null;', 'if (!/^(https:|data:image)/.test(url || "")) return null;'),
        # The host may set its own theme; "Automatic" follows it.
        ("const state = {", "const hostTheme = document.documentElement.dataset.theme;\nconst state = {"),
        ("document.documentElement.dataset.theme = state.settings.theme;",
         'document.documentElement.dataset.theme = state.settings.theme === "system" ? hostTheme || "system" : state.settings.theme;'),
        # Page hosts keep only plain #names, and reserve #settings.
        ('"#settings"', '"#preferences"'),
        ("`#song/${", "`#song-${"), ("/^#song\\/(.+)$/", "/^#song-(.+)$/"), ('"#song/"', '"#song-"'),
        ("Check the spelling, or paste a song link from Apple Music.", "This preview only has a few sample songs. Try “costa”, “lune”, or “vega”."),
        ('placeholder="Song, artist or Apple Music link"', 'placeholder="Try “costa”, “lune” or “vega”"'),
        ("Free and private, after one download.", "Sample translation. The real app downloads a language once."),
        ("Lyrics supplied by you. Only use material you’re permitted to read and retain.", "Original sample lyrics, written for this preview."),
        ('<button data-action="share">${icon("share")} Share song</button>', ""),
        ('<button class="action-row" data-action="export-library">Back up songs</button>', ""),
    ])
    app = re.sub(r'if \("serviceWorker" in navigator\).*\Z', "", app, flags=re.S)
    (output / "app.mjs").write_text(app)
    print(f"Built {sum(item.is_file() for item in output.rglob('*'))} files in {output}")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/lyrica-preview"))
