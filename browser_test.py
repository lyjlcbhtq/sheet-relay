"""Exercise the served, offline-capable app in isolated headless Chrome contexts."""

import csv
import functools
import http.server
import io
from pathlib import Path
import tempfile
import threading

from playwright.sync_api import expect, sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".mjs": "application/javascript"}

    def log_message(self, *args):
        pass


def post(page, offer, studio, title, width, height, quantity):
    page.locator("#post-offer" if offer else "#post-request").click()
    editor = page.locator("#entry-form")
    for name, value in dict(studio=studio, title=title, width=width, height=height, quantity=quantity).items():
        editor.locator(f'[name="{name}"]').fill(str(value))
    if offer:
        editor.locator('[name="destination"]').select_option("recycling")
    page.locator("#submit-entry").click()
    expect(page.locator("#new-entry")).not_to_be_visible()


def exercise(browser, url):
    context = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    errors = []
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    expect(page.locator("#shelf-total")).to_have_text("17")
    expect(page.locator(".lot")).to_have_count(2)
    page.locator('[data-request="liner"]').click()
    expect(page.locator("#match-list")).to_contain_text("No available lot")
    page.locator("#other-count").click()
    expect(page.locator("#other-list")).to_contain_text("Different sheet size")
    page.locator('[data-request="critique"]').click()
    lot = page.locator('[data-stock="marigold"]')
    lot.locator("input").fill("3")
    lot.locator("button").click()
    expect(page.locator("#hold-total")).to_have_text("3")
    expect(page.locator("#area-total")).to_have_text("0")
    ticket = page.locator(".ticket")
    ticket.locator("input").fill("2")
    ticket.get_by_role("button", name="Collect", exact=True).click()
    expect(page.locator("#area-total")).to_have_text("864")
    ticket.get_by_role("button", name="Return", exact=True).click()
    expect(page.locator("#area-total")).to_have_text("432")
    ticket.get_by_role("button", name="Release hold").click()
    expect(page.locator("#hold-total")).to_have_text("0")
    with page.expect_download() as download:
        page.locator("#export-audit").click()
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "audit.csv"
        download.value.save_as(file)
        rows = list(csv.DictReader(io.StringIO(file.read_text(encoding="utf-8"))))
        assert [row["at_risk_area_delta_mm2"] for row in rows[-4:]] == ["0", "86400", "-43200", "0"]
        assert rows[-1]["running_at_risk_area_mm2"] == "43200"
        assert rows[-1]["sheet_width_mm"] == "180" and rows[-1]["sheet_height_mm"] == "240"
        assert rows[-1]["unclaimed_destination"] == "Recycling"
    page.reload()
    expect(page.locator("#area-total")).to_have_text("432")

    page.locator("#desk").select_option("local")
    expect(page.locator("#shelf-total")).to_have_text("0")
    post(page, True, "Print bench", "Unprinted covers", 130, 190, 2)
    expect(page.locator("#other-list")).to_contain_text("Unprinted covers")
    post(page, False, "Zine studio", "Issue covers", 190, 130, 2)
    expect(page.locator(".lot")).to_contain_text("Quarter-turn match")
    page.reload()
    expect(page.locator("#desk")).to_have_value("local")
    expect(page.locator("#shelf-total")).to_have_text("2")

    # Arm two ordinary form submissions at the same instant on separate tabs.
    # The browser's named lock rechecks the latest saved ledger before appending.
    rival = context.new_page()
    rival.goto(url)
    rival.locator("#desk").select_option("local")
    expect(rival.locator(".lot")).to_have_count(1)
    target_time = page.evaluate("Date.now() + 800")
    for tab in (rival, page):
        tab.evaluate("""t => {
          const form = document.querySelector('.lot');
          setTimeout(() => form.requestSubmit(), t - Date.now());
        }""", target_time)
    for tab in (page, rival):
        expect(tab.locator("#hold-total")).to_have_text("2")
        expect(tab.locator("#shelf-total")).to_have_text("0")
        expect(tab.locator(".ticket")).to_have_count(1)
    for width in (320, 480, 800, 1440):
        page.set_viewport_size({"width": width, "height": 850})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    context.close()

    # Preserve unreadable saved data while offering an explicitly session-only desk.
    bad = browser.new_context()
    page = bad.new_page()
    page.goto(url)
    page.evaluate("localStorage.setItem('sheet-relay-v1:local','broken fixture')")
    page.locator("#desk").select_option("local")
    expect(page.locator("#storage-label")).to_contain_text("Session only")
    post(page, True, "Print desk", "Proof", 90, 120, 1)
    assert page.evaluate("localStorage.getItem('sheet-relay-v1:local')") == "broken fixture"
    bad.close()


if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome", headless=True)
            exercise(browser, f"http://127.0.0.1:{server.server_port}/")
            browser.close()
        print("Passed desktop/mobile, match and transfer actions, audit download, persistence, concurrent tabs and recovery.")
    finally:
        server.shutdown()
