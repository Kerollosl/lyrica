"""Shared deterministic Playwright support for the static Lyrica companion."""
from pathlib import Path
from playwright.sync_api import expect
import os
import shutil

BASE_URL = os.environ.get("LYRICA_BASE_URL", "http://127.0.0.1:4173").rstrip("/")
DEMO_TITLE = "Donde empieza el día"
DEMO_FIRST_TRANSLATION = "I open the window to the day"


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
    link = page.locator(f'[data-nav="{destination}"]')
    # Phones hide the tab bar while reading, so leave the reader first.
    if not link.is_visible():
        page.locator('[data-action="back"]').click()
    link.click()
    # Hash navigation refreshes IndexedDB before rendering. Waiting for any h1
    # can observe the page we are leaving and send keys to a stale screen.
    expect(link).to_have_attribute("aria-current", "page")
    heading = {"search": "Lyrics, translated", "library": "Library", "settings": "Settings"}[destination]
    expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()


def reader_options(page):
    """Open Options, and its "Fix lyrics or translation" group, before using a control."""
    details = page.locator("details.reader-options")
    for disclosure in [details, page.locator("details.more-options")]:
        if disclosure.get_attribute("open") is None:
            disclosure.locator("> summary").click()
    return details


def clear_data(page):
    """Destructive actions sit behind their own disclosure in Settings."""
    details = page.locator('details[data-keep="clear-data"]')
    if details.get_attribute("open") is None:
        details.locator("summary").click()
    return details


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
    page.get_by_role("button", name="Open example").click()
    page.get_by_text(DEMO_FIRST_TRANSLATION, exact=True).wait_for()


def save_permitted_demo(page):
    """Populate history through the real UI, using only the app's original demo."""
    open_demo(page)
    page.get_by_role("button", name="Favorite", exact=True).click()
    page.get_by_role("button", name="Save permitted lyrics").click()
    page.locator("dialog").wait_for(state="hidden")


def screenshot(page, output, name):
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    page.evaluate("document.fonts.ready")
    page.mouse.move(0, 0)
    page.screenshot(path=str(output / name), full_page=page.viewport_size["width"] >= 600, animations="disabled")
