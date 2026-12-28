"""Shared deterministic Playwright support for the static Lyrica companion."""
from pathlib import Path
from playwright.sync_api import expect
import json
import os
import shutil

BASE_URL = os.environ.get("LYRICA_BASE_URL", "http://127.0.0.1:4173").rstrip("/")
DEMO_TITLE = "Donde empieza el día"
DEMO_FIRST_TRANSLATION = "I open the window to the day"
# An original song by Lyrica with its translations. The app itself ships no example.
DEMO = json.loads((Path(__file__).parent / "fixture-song.json").read_text())
DEMO_ID = str(DEMO["song"]["id"])


def launch(playwright):
    """Prefer the installed Chromium; allow Playwright's managed browser elsewhere."""
    executable = os.environ.get("LYRICA_CHROMIUM") or shutil.which("chromium")
    return playwright.chromium.launch(
        executable_path=executable or None,
        headless=True,
        args=["--no-sandbox"],
    )


def visit(page, path=""):
    page.goto(f"{BASE_URL}/{path}")
    page.wait_for_load_state("networkidle")
    page.locator("main h1").wait_for()


def navigate(page, destination):
    """Go to "home" or "settings" the way a reader does: Back first, then the gear."""
    home = page.get_by_role("heading", name="Read songs in", exact=True)
    if page.locator("html").get_attribute("data-page") != "search":
        page.locator(".back-button").click()
        # Settings can sit between the reader and home in the history.
        page.wait_for_timeout(100)
        if page.locator("html").get_attribute("data-page") != "search":
            page.locator(".back-button").click()
    expect(home).to_be_visible()
    if destination == "settings":
        page.locator('[data-nav="settings"]').click()
        expect(page.get_by_role("heading", name="Settings", exact=True)).to_be_visible()


def reader_options(page):
    """Open Options, and its "Something wrong?" group, before using a control."""
    details = page.locator("details.reader-options")
    for disclosure in [details, page.locator("details.more-options")]:
        if disclosure.get_attribute("open") is None:
            disclosure.locator("> summary").click()
    return details


def search_for(page, text):
    """Results arrive while typing; Enter skips the short wait."""
    page.get_by_role("searchbox").fill(text)
    page.get_by_role("searchbox").press("Enter")


def original_api_fixtures(page):
    """Mock APIs with authored fixture text; never embed commercial song lyrics."""
    page.route(
        "https://itunes.apple.com/**",
        lambda route: route.fulfill(json={"results": [{
            "kind": "song", "trackId": 123, "trackName": "A test song",
            "artistName": "Test Artist", "collectionName": "Test Album",
            "trackTimeMillis": 180000,
        }]}),
    )
    page.route(
        "https://lrclib.net/api/**",
        lambda route: route.fulfill(json={
            "id": 1, "trackName": "A test song", "artistName": "Test Artist",
            "albumName": "Test Album", "duration": 180, "instrumental": False,
            "plainLyrics": "Hola mundo\n\nBuenos días",
        }),
    )


def assert_no_overflow(page, label):
    metrics = page.evaluate("""() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    })""")
    assert max(metrics["document"], metrics["body"]) <= metrics["viewport"], f"Horizontal overflow on {label}: {metrics}"


def set_theme(page, theme):
    navigate(page, "settings")
    page.locator("#theme").select_option(theme)
    assert page.locator("html").get_attribute("data-theme") == theme


def open_demo(page):
    """Open the fixture song from Your songs, as if it had been read and translated before."""
    page.evaluate("""async (demo) => {
      const db = await import("./store.mjs");
      const saved = await db.getSong(demo.song.id);
      await db.putSong({ favorite: false, viewed: Date.now(), ...saved, ...demo, id: String(demo.song.id) });
      // The skip link leaves #main in the address, which is not a page, so go home by name.
      if (location.hash === "#search") window.dispatchEvent(new HashChangeEvent("hashchange"));
      else location.hash = "#search";
    }""", DEMO)
    page.locator('[data-action="open-library"]', has_text=DEMO_TITLE).click()
    page.get_by_text(DEMO_FIRST_TRANSLATION, exact=True).wait_for()


def allow_offline(page):
    """Turn on Read offline, the only place lyric storage is enabled."""
    navigate(page, "settings")
    page.locator(".cache-setting").click()
    expect(page.locator("#cache")).to_be_checked()
    navigate(page, "home")


def save_permitted_demo(page):
    """Populate saved songs through the real UI, using only the authored fixture song."""
    allow_offline(page)
    open_demo(page)
    favorite = page.get_by_role("button", name="Favorite", exact=True)
    favorite.click()
    expect(favorite).to_have_attribute("aria-pressed", "true")


def screenshot(page, output, name):
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    page.evaluate("document.fonts.ready")
    page.mouse.move(0, 0)
    page.screenshot(path=str(output / name), full_page=page.viewport_size["width"] >= 600, animations="disabled")
