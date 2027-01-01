"""Write accounts.csv: each discretionary budget account with FY 2026 and FY 2027 budget authority in millions, from the
FY 2027 Public Budget Database, and the page that shows it where one could be confirmed.

    python accounts.py budauth_fy2027.xlsx

A page is linked only if both official amounts come within ROW characters after the account's name, as in a table row. Where the name is used by more than one
bureau at the agency ("Operations and Support"), the bureau's name must also be on the page or be the document's title.
"""
import csv
import re
import sys
from collections import Counter, defaultdict

import openpyxl

import build

ROW = 220

# Read by eye with checks/links.py: a small amount matched something else on the page.
NOT_LINKED = {
    ("Department of Homeland Security", "5088"),
    ("Department of Housing and Urban Development", "0143"),
    ("Department of the Interior", "0415"),
}


def normal(text):
    text = text.lower().replace("&", " and ").replace("'", "").replace("\u2019", "")
    return " " + " ".join(re.sub(r"[^a-z0-9 ]+", " ", text).split()) + " "


def amounts(text):
    """Every amount on the page that could be in dollars, thousands or millions, as whole millions."""
    found = set()
    text = re.sub(r"(?:FY|fiscal year) ?\d{4}|\b20[1-3]\d\b(?!,)", " ", text, flags=re.I)
    for token in re.findall(r"\d[\d,]*(?:\.\d+)?", text):
        digits = token.replace(",", "").rstrip(".")
        value = float(digits)
        groups = token.count(",")
        if groups >= 2 and value >= 1e6:
            found.add(round(value / 1e6))
            found.add(round(value / 1e3))
        elif groups == 1:
            found.add(round(value / 1e3))
            found.add(round(value))
        elif "." in token or value >= 100:
            found.add(round(value))
    return found


def read_accounts(path, agencies):
    rows = list(openpyxl.load_workbook(path, read_only=True).worksheets[0].iter_rows(values_only=True))
    head = {name: i for i, name in enumerate(rows[0])}
    totals = defaultdict(lambda: [0, 0])
    for row in rows[1:]:
        # Six-digit codes are receipts (fees and collections), not accounts that Congress funds.
        if row[head["Agency Name"]] in agencies and row[head["BEA Category"]] == "Discretionary" and len(str(row[head["Account Code"]])) == 4:
            key = (row[head["Agency Name"]], row[head["Bureau Name"]], str(row[head["Account Code"]]), row[head["Account Name"]])
            totals[key][0] += row[head["2026"]] or 0
            totals[key][1] += row[head["2027"]] or 0
    return {key: [round(v / 1000) for v in both] for key, both in totals.items() if any(both)}


def main():
    docs = build.documents()
    accounts = read_accounts(sys.argv[1], {d["agency"] for d in docs})
    shared = Counter((agency, normal(name)) for agency, _, _, name in accounts)
    pages = defaultdict(list)
    for doc in docs:
        for number, text in enumerate(doc["pages"], 1):
            pages[doc["agency"]].append((doc, number, text, normal(text)))
    out = []
    for (agency, bureau, code, name), (enacted, request) in sorted(accounts.items()):
        best = None
        words = re.compile(r"\W+".join(re.escape(w) for w in re.findall(r"[a-z0-9]+", name.lower())), re.I)
        wanted = {abs(v) for v in (enacted, request) if v}
        for doc, number, raw, text in pages[agency]:
            if normal(name) not in text:
                continue
            rows = [m.start() for m in words.finditer(raw) if wanted <= amounts(raw[m.end():m.end() + ROW])]
            if not rows:
                continue
            at = rows[0]
            if shared[agency, normal(name)] > 1 and normal(bureau) not in text and normal(bureau) not in normal(doc["title"]):
                continue
            # Best page: the bureau's own document, then a justification, then the name nearest the top.
            rank = (normal(bureau).strip() not in normal(doc["title"]) and normal(name).strip() not in normal(doc["title"]), doc["type"] != "Justification", at, number)
            if best is None or rank < best[0]:
                best = (rank, doc, number)
        if (agency, code) in NOT_LINKED:
            best = None
        out.append([agency, bureau, code, name, enacted, request, best[1]["id"] if best else "", best[2] if best else ""])
    with open("accounts.csv", "w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["agency", "bureau", "code", "account", "enacted_2026", "request_2027", "document", "page"])
        writer.writerows(out)
    linked = Counter(row[0] for row in out if row[6])
    for agency, count in sorted(Counter(row[0] for row in out).items()):
        print(agency, count, "accounts,", linked[agency], "linked")


if __name__ == "__main__":
    main()
