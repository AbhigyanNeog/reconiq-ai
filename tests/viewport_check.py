"""Standalone optional Playwright check. Uses an isolated temporary database."""
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

SIZES = [(320, 568), (390, 844), (844, 390), (600, 960), (768, 1024),
         (960, 640), (1024, 768), (1366, 768), (1920, 1080)]


def fits(page, name):
    page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
    issues = page.evaluate("""() => {
      const w=document.documentElement.clientWidth;
      const bad=document.documentElement.scrollWidth>w+1 ? ["page"] : [];
      for (const el of document.querySelectorAll(
        'button, a, input, select, textarea, dialog, .board, .slab, .visual, .cell-value, .score, .sample, .tablewrap, #plot, .nav')) {
        const r=el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.left < -1 || r.right > w+1 || (el.clientWidth && el.scrollWidth>el.clientWidth+2 && !el.matches("input,select,textarea"))) {
          bad.push([el.id || el.className || el.tagName, r.left, r.right, el.clientWidth, el.scrollWidth]);
        }
      }
      return bad;
    }""")
    assert not issues, (name, page.viewport_size, issues[:6])


def check(page, base):
    page.goto(base)
    for width, height in SIZES:
        page.set_viewport_size(dict(width=width, height=height))
        fits(page, "home")
        box=page.locator(".cta").bounding_box()
        assert box["y"]+box["height"] <= height, (width, height, box)
    page.locator(".cta").click()
    page.wait_for_selector("#exceptions [data-payment]")
    for view, ready in [("overview","#plot svg"), ("transactions","#table td"),
                        ("live","#volume"), ("control","#cases button"),
                        ("audit",".audit-row"), ("evaluation","#stress table")]:
        page.locator(f'[data-view="{view}"]').click()
        page.wait_for_selector(ready)
        for width, height in SIZES:
            page.set_viewport_size(dict(width=width, height=height))
            fits(page, view)
        if view=="overview":
            for dialog, trigger in [("detail","#exceptions button"), ("setup","#simulate")]:
                page.locator(trigger).first.click()
                for width, height in SIZES:
                    page.set_viewport_size(dict(width=width, height=height))
                    fits(page, dialog)
                page.locator(f"#{dialog} .close").click()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as pw:
        browser=pw.chromium.launch()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        base=f"http://127.0.0.1:{port}/"
        server=subprocess.Popen([sys.executable,"run.py","--port",str(port)],
                                cwd=Path(__file__).resolve().parents[1],
                                env=dict(os.environ,RECONIQ_DB=str(Path(directory)/"demo.db")))
        try:
            for attempt in range(100):
                try:
                    with urlopen(base+"api/health",timeout=1):
                        break
                except OSError:
                    time.sleep(.1)
            check(browser.new_page(reduced_motion="reduce"),base)
            print("Landing, dashboard, dialogs and all tabs passed",len(SIZES),"viewport sizes")
        finally:
            server.terminate()
            server.wait(timeout=10)
            browser.close()
