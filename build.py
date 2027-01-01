"""Build the search index and the document list from text/. Each PDF page is one search record.

requests.csv is Table S-3 of the FY 2027 Budget, base discretionary funding in billions.
subcommittees.csv follows the House Appropriations Committee's jurisdiction list for the 119th Congress: one row for
each agency and one for each document that goes to a different subcommittee.
accounts.csv, cuts.csv and eliminations.csv come from the scripts of the same names.
names.csv gives a title or type where the agency's link text is missing or unclear, and the files left out, with the reason.
A page that appears word for word in two of an agency's files is indexed once, in the shorter file.
"""
import csv
import gzip
import json
import re
import shutil
import subprocess
import sys
import unicodedata
from html import escape
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SAVED = "https://huggingface.co/datasets/abigailhaddad/budget-justifications/resolve/main/"


def clean_title(title):
    title = re.sub(r"\s*\((?:pdf|PDF)[^)]*\)\s*$", "", title)
    title = re.sub(r"^EPA FY 2027 CJ: Tab \d+ - ", "", title)
    return re.sub(r"^(?:FY ?\d+|2027)\s+(?:[–-]\s*)?", "", title).strip()


def clean_text(page):
    """Ligatures become letters, and the dot leaders of a table of contents go."""
    return " ".join(re.sub(r"(?:\.\s?){4,}", " ", unicodedata.normalize("NFKC", page)).split())


def read(name):
    with open(name, newline="") as handle:
        return list(csv.DictReader(handle))


def add_subcommittees(docs):
    rows = {(row["agency"], row["document"]): row["subcommittee"] for row in read("subcommittees.csv")}
    used = set()
    for doc in docs:
        key = (doc["agency"], doc["title"]) if (doc["agency"], doc["title"]) in rows else (doc["agency"], "")
        doc["subcommittee"] = rows[key]
        used.add(key)
    if set(rows) != used:
        raise SystemExit(f"subcommittees.csv rows that match no document: {sorted(set(rows) - used)}")


def file_date(path):
    """When the PDF was last saved. Agency websites give a date too, but moving a file to a new site resets it."""
    info = subprocess.run(["pdfinfo", "-isodates", path], capture_output=True, text=True, errors="replace", check=True).stdout
    return max(re.findall(r"^(?:CreationDate|ModDate):\s+(\d{4}-\d\d-\d\d)", info, re.M))


def documents():
    names = {row["id"]: row for row in read("names.csv")}
    docs = []
    for path in sorted(Path("text").glob("*.json")):
        saved = json.loads(path.read_text())
        row, name = saved["row"], names.pop(path.stem, {"title": "", "type": ""})
        if name["type"].startswith("skip"):
            print("left out:", row["agency"], row["source_url"], name["type"])
            continue
        title = name["title"] or clean_title(row["title"])
        if len(title) < 4:
            raise SystemExit(f"{path.stem} needs a title in names.csv: {row['source_url']}")
        docs.append({"id": path.stem, "agency": row["agency"], "title": title, "type": name["type"] or "Justification",
                     "url": row["source_url"], "saved": SAVED + row["file"], "file": row["file"], "pages": [clean_text(p) for p in saved["pages"]]})
    if names:
        raise SystemExit(f"names.csv has ids with no file: {sorted(names)}")
    add_subcommittees(docs)
    return docs


def records(docs):
    """(document, page number, text) for every page with text, each text once per agency."""
    seen = set()
    for doc in sorted(docs, key=lambda d: (len(d["pages"]), d["id"])):
        for number, text in enumerate(doc["pages"], 1):
            if len(text) > 20 and (doc["agency"], text) not in seen:
                seen.add((doc["agency"], text))
                yield doc, number, text


def write_index(docs):
    """Write one small HTML file per page for Pagefind to read in bulk, then index them.

    Keeping "&" stops R&D from matching RD, which is Rural Development."""
    shutil.rmtree("html", ignore_errors=True)
    count = 0
    for doc, number, text in records(docs):
        folder = Path("html") / doc["id"]
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{number}.html").write_text(
            f"""<html lang="en"><body data-pagefind-body>"""
            f"""<i data-pagefind-meta="doc[content]" content="{doc['id']}"></i><i data-pagefind-meta="page[content]" content="{number}"></i>"""
            f"""<i data-pagefind-filter="agency[content]" content="{escape(doc['agency'])}"></i>"""
            f"""<i data-pagefind-filter="type[content]" content="{escape(doc['type'])}"></i>"""
            f"<p>{escape(text)}</p></body></html>")
        count += 1
    shutil.rmtree("site/pagefind", ignore_errors=True)
    subprocess.run([sys.executable, "-m", "pagefind", "--site", "html", "--output-path", "site/pagefind",
                    "--include-characters", "&"], check=True)
    return count


def page_labels():
    """Which document and page each indexed record is, so results can be grouped without opening every record."""
    labels = {}
    for path in Path("site/pagefind/fragment").glob("*.pf_fragment"):
        meta = json.loads(gzip.decompress(path.read_bytes()).removeprefix(b"pagefind_dcd"))["meta"]
        labels[path.stem] = [meta["doc"], int(meta["page"])]
    return labels


def main():
    docs = documents()
    count = write_index(docs)
    listing = sorted(({**d, "pages": len(d["pages"])} for d in docs), key=lambda d: (d["agency"], d["title"]))
    numbers = ["enacted_2026", "request_2027", "dollar", "percent"]
    requests = [{**row, **{n: float(row[n]) for n in numbers}} for row in read("requests.csv")]
    if {r["agency"] for r in requests} != {d["agency"] for d in docs}:
        raise SystemExit("requests.csv and the documents do not cover the same agencies")
    accounts = [{**row, "enacted_2026": int(row["enacted_2026"]), "request_2027": int(row["request_2027"]), "page": int(row["page"] or 0)} for row in read("accounts.csv")]
    eliminations = [{**row, "page": int(row["page"])} for row in read("eliminations.csv")]
    ids = {d["id"] for d in docs}
    if not {r["document"] for r in accounts if r["page"]} | {r["document"] for r in eliminations} <= ids:
        raise SystemExit("accounts.csv or eliminations.csv names a document that is not on the site")
    for doc, date in zip(listing, ThreadPoolExecutor(8).map(lambda d: file_date("files/" + d["file"]), listing)):
        doc["date"] = date
        del doc["file"]
    cuts = [{**row, "page": int(row["page"])} for row in read("cuts.csv")]
    if {r["agency"] for r in cuts} != {d["agency"] for d in docs}:
        raise SystemExit("cuts.csv and the documents do not cover the same agencies")
    Path("site/cuts.json").write_text(json.dumps(cuts, ensure_ascii=False))
    Path("site/accounts.json").write_text(json.dumps(accounts))
    Path("site/eliminations.json").write_text(json.dumps(eliminations))
    Path("site/requests.json").write_text(json.dumps(requests))
    Path("site/documents.json").write_text(json.dumps(listing, ensure_ascii=False))
    labels = page_labels()
    if len(labels) != count:
        raise SystemExit(f"{count} pages written but {len(labels)} in the index")
    Path("site/pages.json").write_text(json.dumps(labels, separators=(",", ":")))
    print(f"{len(docs)} documents, {sum(len(d['pages']) for d in docs)} pages, {count} indexed")


if __name__ == "__main__":
    main()
