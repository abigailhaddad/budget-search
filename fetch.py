"""Download one fiscal year's PDFs for the chosen agencies from the dataset and write their text, one page per list item.

python fetch.py REVISION
"""
import csv
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from huggingface_hub import hf_hub_download

DATASET = "abigailhaddad/budget-justifications"
YEAR = "2027"
AGENCIES = ["012", "014", "036", "068", "070", "075", "080", "086", "091", "1601"]


def text_of(row):
    path = hf_hub_download(DATASET, row["file"], repo_type="dataset", revision=sys.argv[1], local_dir="files")
    out = subprocess.run(["pdftotext", "-enc", "UTF-8", path, "-"], capture_output=True, check=True).stdout.decode("utf-8")
    pages = out.split("\f")[:-1]
    target = Path("text") / f"{row['sha256'][:12]}.json"
    target.write_text(json.dumps({"row": row, "pages": pages}))
    return len(pages)


def main():
    listing = hf_hub_download(DATASET, "documents.csv", repo_type="dataset", revision=sys.argv[1], local_dir="files")
    with open(listing, newline="") as handle:
        rows = [r for r in csv.DictReader(handle) if r["agency_code"] in AGENCIES and r["fiscal_year"] == YEAR and r["sha256"]]
    pdfs = [r for r in rows if r["file"].lower().endswith(".pdf")]
    Path("text").mkdir(exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        counts = list(pool.map(text_of, pdfs))
    print(f"{len(rows)} files, {len(pdfs)} PDFs, {len({r['sha256'] for r in pdfs})} different PDFs, {sum(counts)} pages")
    for r in rows:
        if r not in pdfs:
            print("not a PDF:", r["agency"], r["title"], r["source_url"])


if __name__ == "__main__":
    main()
