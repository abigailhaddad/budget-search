"""Compare the account and elimination tables on each agency's page with the files behind them.

python checks/tables.py FOLDER, with serve.py running. Screenshots go in FOLDER.
"""
import csv
import json
import sys
from collections import defaultdict
from datetime import date, timedelta
from urllib.parse import quote_plus

from playwright.sync_api import sync_playwright

T, SITE = sys.argv[1], "http://127.0.0.1:8765/"
docs = {d["id"]: d for d in json.load(open("site/documents.json"))}
accounts, programs, cuts = defaultdict(list), defaultdict(list), defaultdict(list)
for r in csv.DictReader(open("cuts.csv")):
    cuts[r["agency"]].append((r["name"], r["amount"] or "no total given", r["page"]))
for r in csv.DictReader(open("accounts.csv")):
    accounts[r["agency"]].append((r["account"], int(r["enacted_2026"]), int(r["request_2027"]), f"{docs[r['document']]['url']}#page={r['page']}" if r["page"] else ""))
for r in csv.DictReader(open("eliminations.csv")):
    programs[docs[r["document"]]["agency"]].append((r["program"], float(r["enacted_2026_millions"] or -1), f"{docs[r['document']]['url']}#page={r['page']}"))
amount = lambda t: -1.0 if t == "not given" else float(t.replace("$", "").replace(",", "").replace("\u2212", "-").replace("+", ""))
ROWS = "x=>x.filter(r=>r.querySelector('td')).map(r=>[r.querySelector('th').textContent,[...r.querySelectorAll('td')].map(d=>d.textContent),r.querySelector('th a')?.getAttribute('href')||''])"

with sync_playwright() as p:
    page = p.chromium.launch().new_page(viewport={"width": 1280, "height": 1000})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    for agency in sorted(accounts):
        page.goto(f"{SITE}?agency={quote_plus(agency)}#cuts")
        page.wait_for_selector("#accounts tr")
        got = page.eval_on_selector_all("#accounts tr", ROWS)
        same = sorted((n, amount(v[0]), amount(v[1]), h) for n, v, h in got) == sorted(accounts[agency])
        listed = sorted((n, amount(v[0]), h) for n, v, h in page.eval_on_selector_all("#eliminations tr", ROWS)) == sorted(programs[agency])
        top = page.evaluate("Math.round(document.getElementById('cuts').getBoundingClientRect().top)")
        named = [(n, v[0], h.split("#page=")[1]) for n, v, h in page.eval_on_selector_all("#cuts tr", ROWS)] == cuts[agency]
        print("ok " if same and listed and named and top < 800 else "BAD", agency, len(got), "accounts,", len(programs[agency]), "programs,", len(cuts[agency]), "cuts, heading at", top)
        if agency in ("Environmental Protection Agency", "Department of Health and Human Services"):
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=f"{T}/{agency.split()[0]}-top.png")
            page.evaluate("document.getElementById('accounts').scrollIntoView()")
            page.screenshot(path=f"{T}/{agency.split()[0]}-acct.png")
    page.goto(SITE)
    page.wait_for_selector("#newest")
    page.screenshot(path=f"{T}/front.png", full_page=False)
    print(page.inner_text("#newest"))
    # A click on an agency from far down the page must bring the reader back to the top.
    page.evaluate("window.scrollTo(0, 4000)")
    page.evaluate("[...document.querySelectorAll('#agencies button')].find(b=>b.textContent.includes('Education')).click()")
    page.wait_for_selector("#cuts")
    print("after a click: scrolled", page.evaluate("scrollY"), "cuts heading at", page.evaluate("Math.round(document.getElementById('cuts').getBoundingClientRect().top)"))
    page.screenshot(path=f"{T}/education.png")
    for name, days in (("Past 30 days", 30), ("Past 90 days", 90), ("Past 6 months", 183)):
        since = (date.today() - timedelta(days=days)).isoformat()
        want = sorted(d["title"] for d in docs.values() if d["date"] >= since)
        page.goto(f"{SITE}?age={quote_plus(name)}")
        page.wait_for_selector("section")
        print("ok " if sorted(page.eval_on_selector_all(".names a", "x=>x.map(a=>a.textContent)")) == want else "BAD", name, len(want))
    for width_address in ("", "?agency=Environmental+Protection+Agency"):
        page.set_viewport_size({"width": 390, "height": 900})
        page.goto(SITE + width_address)
        page.wait_for_selector("table")
        print("phone width", page.evaluate("document.documentElement.scrollWidth"))
    page.evaluate("document.getElementById('accounts').scrollIntoView()")
    page.screenshot(path=f"{T}/phone-acct.png")
    print("errors", errors)
