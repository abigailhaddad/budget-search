"""Use the page the way a reader does: filters, Back, search, keyboard, phone. With serve.py running.

python checks/steps.py FOLDER  (screenshots go in FOLDER)
"""
import sys

from playwright.sync_api import sync_playwright

T, SITE = sys.argv[1], "http://127.0.0.1:8765/"
failed = 0


def check(what, good, seen=""):
    global failed
    failed += not good
    print("ok " if good else "BAD", what, seen)


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    pick = lambda text: (page.click(f"#filters button.filter:has-text('{text}')"), page.wait_for_timeout(350))
    chosen = lambda: page.eval_on_selector_all("#filters .filter[aria-pressed=true]", "x=>x.map(b=>b.dataset.name)")
    count = lambda: page.inner_text("#count")

    def search(text):
        page.goto(SITE)
        page.wait_for_selector("#newest")
        page.keyboard.type(text, delay=30)
        page.wait_for_function("!/^254 documents$/.test(document.querySelector('#count').textContent)")
        page.wait_for_timeout(500)

    page.goto(SITE)
    page.wait_for_selector("#newest")
    pick("Housing and Urban")
    page.click(".jump a")
    pick("Department of Labor")
    page.go_back(); page.wait_for_timeout(400)
    check("Back shows HUD again", chosen() == ["Department of Housing and Urban Development"] and "Housing" in page.url, page.url)
    page.go_back(); page.go_back(); page.wait_for_timeout(400)
    check("Back reaches the start", chosen() == [] and count() == "254 documents", count())
    page.go_forward(); page.wait_for_timeout(400)
    check("Forward works", chosen() == ["Department of Housing and Urban Development"])

    search("PFAS")
    check("one Back step for a typed search", "q=PFAS" in page.url, count())
    page.go_back(); page.wait_for_timeout(400)
    check("Back from a search", count() == "254 documents" and page.input_value("#q") == "", count())

    search("Head Start")
    exact = count()
    check("phrase first", exact == "24 pages in 9 documents", exact)
    page.screenshot(path=T + "/headstart.png")
    page.click("#active button:has-text('without the exact phrase')"); page.wait_for_timeout(400)
    check("other pages one click away", count() == "31 pages in 15 documents with every word", count())
    page.go_back(); page.wait_for_timeout(400)
    check("Back to the phrase", count() == exact, count())

    for text, title in (("Housing Counseling", "Housing Counseling Assistance"), ("homeless", "Homeless Assistance Grants"), ("Fair Housing", "Fair Housing Activities")):
        search(text)
        first = page.inner_text("article h2 a >> nth=0")
        check(f"{text}: its own document first", first == title, first)

    search("LIHEAP")
    tables = page.inner_text("#tables")
    check("LIHEAP finds the cut, the program and the account", all(t in tables for t in ("$4 billion", "$4,045", "$4,145")))
    page.screenshot(path=T + "/liheap.png")
    for text in ("zzqqxx", "the", "opioid"):
        search(text)
        print("    tables for", text, page.locator("#tables tr").count(), "|", count())

    page.goto(SITE + "?q=PFAS&agency=Department+of+Labor&since=2026-09-01"); page.wait_for_selector("#active button")
    page.wait_for_timeout(500)
    chips = page.eval_on_selector_all("#active button", "x=>x.map(b=>b.textContent)")
    check("empty result offers ways out", count().startswith("0 pages") and "82 without" in count() and "Clear all" in chips, count())
    page.click("#active button:has-text('Clear all')"); page.wait_for_timeout(500)
    check("Clear all keeps the search", count().startswith("82 pages"), page.url)

    page.goto(SITE + "?subcommittee=Interior+and+Environment"); page.wait_for_selector("section")
    check("only agencies wholly in the subcommittee have dollars", page.eval_on_selector_all("#results table th a", "x=>x.map(a=>a.textContent)") == ["Environmental Protection Agency"])
    page.screenshot(path=T + "/subcommittee.png")
    pick("Environmental Protection")
    check("EPA keeps its tables", page.locator("#cuts").count() == 1 and page.locator("#accounts").count() == 1)
    page.goto(SITE + "?subcommittee=Agriculture&agency=Department+of+Agriculture"); page.wait_for_selector("section")
    check("a split department shows no department totals", page.locator("#results table").count() == 0)

    page.goto(SITE); page.wait_for_selector("#newest")
    page.focus("#agencies button:nth-child(3)")
    page.keyboard.press("Enter"); page.wait_for_timeout(300)
    name = page.evaluate("document.activeElement.dataset.name")
    check("keyboard keeps its place", name == "Department of Health and Human Services", name)
    page.goto(SITE + "?since=2026-09-01"); page.wait_for_selector("section")
    check("newest first in one list", "Presidential" in page.inner_text(".names li >> nth=0"), count())
    page.screenshot(path=T + "/since.png")

    phone = browser.new_page(viewport={"width": 390, "height": 844})
    phone.on("pageerror", lambda e: errors.append(str(e)))
    phone.goto(SITE + "?q=LIHEAP"); phone.wait_for_selector("article")
    check("phone: filters folded", not phone.is_visible("#agencies"))
    phone.screenshot(path=T + "/phone1.png")
    phone.click("#filters > summary"); phone.click("#agencies button >> nth=0"); phone.wait_for_timeout(400)
    check("phone: folds again after a choice", not phone.is_visible("#agencies"), phone.inner_text("#active"))
    check("phone: no sideways scroll", phone.evaluate("document.documentElement.scrollWidth") == 390)
    check("no script errors", not errors, errors)
print("failed", failed)
