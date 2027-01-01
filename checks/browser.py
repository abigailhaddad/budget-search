"""Compare what the page shows with a plain-text search of the same pages, and take screenshots.

python checks/plain_text.py FOLDER/brute.json && python checks/browser.py FOLDER, with serve.py running.
"""
import json
import sys
import time
from urllib.parse import quote

from playwright.sync_api import sync_playwright

T = sys.argv[1]
SITE = "http://127.0.0.1:8765/"
brute = json.load(open(T + "/brute.json"))
ids = {d["url"]: d["id"] for d in json.load(open("site/documents.json"))}
number = lambda text: int(text.split()[0].replace(",", ""))

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(SITE)
    page.wait_for_selector("section")
    page.screenshot(path=T + "/browse.png")
    # The dollar table against the budget's own text, read separately from requests.csv.
    table = page.eval_on_selector_all("table tr", "x=>x.slice(1).map(r=>[r.querySelector('th').firstChild.textContent,...[...r.querySelectorAll('td')].map(d=>d.firstChild.textContent)])")
    print("dollar rows", len(table), table)
    for address, want in (("?subcommittee=Energy+and+Water", 2), ("?subcommittee=Agriculture", 47), ("?agency=Department+of+Labor", 30)):
        page.goto(SITE + address)
        page.wait_for_selector("section")
        shown = page.locator(".names li").count()
        print("ok " if shown == want == number(page.inner_text("#count")) else "BAD", address, shown)
    for q, want in brute.items():
        start = time.time()
        page.goto(SITE + "?q=" + quote(q))
        page.wait_for_function("/ in /.test(document.querySelector('#count').textContent)", timeout=8000)
        total, docs = number(page.inner_text("#count")), number(page.inner_text("#count").split(" in ")[1])
        while (n := page.locator("article").count()) < docs:
            page.wait_for_function("n=>document.querySelectorAll('article').length>n||!document.querySelector('#more').hidden", arg=n)
            if page.is_visible("#more"):
                page.click("#more")
                page.wait_for_function("n=>document.querySelectorAll('article').length>n", arg=n)
        took = time.time() - start
        page.eval_on_selector_all(".rest", "all=>all.forEach(b=>b.click())")
        page.wait_for_function("n=>document.querySelectorAll('.hit').length>=n", arg=total, timeout=15000)
        got = [ids[u] + "/" + n for u, n in (h.split("#page=") for h in page.eval_on_selector_all(".hit a", "x=>x.map(a=>a.getAttribute('href'))"))]
        bars = sum(number(t) for t in page.eval_on_selector_all("#agencies .number", "x=>x.map(a=>a.textContent)"))
        missed, extra = set(want) - set(got), set(got) - set(want)
        good = not missed and len(got) == len(set(got)) == total == bars
        print("ok " if good else "BAD", f"{q}: shown {len(got)}, plain text {len(want)}, missed {len(missed)}, extra {len(extra)}, bars {bars}, {took:.1f}s", flush=True)
    for name, address in (("search", "?q=PFAS"), ("filtered", "?q=wildfire&agency=Department+of+Agriculture")):
        page.goto(SITE + address)
        page.wait_for_selector("article")
        page.screenshot(path=f"{T}/{name}.png")
    page.set_viewport_size({"width": 390, "height": 800})
    page.screenshot(path=T + "/phone.png")
    hidden = page.eval_on_selector_all(".hit span", "x=>x.filter(s=>{const m=s.querySelector('mark');return !m||m.getBoundingClientRect().bottom>s.getBoundingClientRect().bottom+2}).length")
    print("phone excerpts with the match cut off:", hidden)
    print("phone width", page.evaluate("document.documentElement.scrollWidth"), "errors", errors)
    browser.close()
