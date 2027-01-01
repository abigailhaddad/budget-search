"""Compare the account and elimination tables on each agency's page with the files behind them.

python checks/tables.py FOLDER, with serve.py running. Screenshots go in FOLDER.
"""
import csv
import json
import sys
from collections import defaultdict
from urllib.parse import quote_plus

from playwright.sync_api import sync_playwright

T, SITE = sys.argv[1], "http://127.0.0.1:8765/"
docs = {d["id"]: d for d in json.load(open("site/documents.json"))}
accounts, programs = defaultdict(list), defaultdict(list)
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
        page.goto(f"{SITE}?agency={quote_plus(agency)}#eliminations")
        page.wait_for_selector("#accounts tr")
        got = page.eval_on_selector_all("#accounts tr", ROWS)
        same = sorted((n, amount(v[0]), amount(v[1]), h) for n, v, h in got) == sorted(accounts[agency])
        listed = sorted((n, amount(v[0]), h) for n, v, h in page.eval_on_selector_all("#eliminations tr", ROWS)) == sorted(programs[agency])
        top = page.evaluate("Math.round(document.getElementById('eliminations').getBoundingClientRect().top)")
        print("ok " if same and listed and top < 800 else "BAD", agency, len(got), "accounts,", len(programs[agency]), "programs, heading at", top)
        if agency in ("Environmental Protection Agency", "Department of Health and Human Services"):
            page.screenshot(path=f"{T}/{agency.split()[0]}-elim.png")
            page.evaluate("document.getElementById('accounts').scrollIntoView()")
            page.screenshot(path=f"{T}/{agency.split()[0]}-acct.png")
    page.goto(SITE)
    page.wait_for_selector(".none")
    page.screenshot(path=f"{T}/front.png", full_page=False)
    print(page.inner_text(".none"))
    for width_address in ("", "?agency=Environmental+Protection+Agency"):
        page.set_viewport_size({"width": 390, "height": 900})
        page.goto(SITE + width_address)
        page.wait_for_selector("table")
        print("phone width", page.evaluate("document.documentElement.scrollWidth"))
    page.evaluate("document.getElementById('accounts').scrollIntoView()")
    page.screenshot(path=f"{T}/phone-acct.png")
    print("errors", errors)
