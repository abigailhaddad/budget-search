"""Bring text/ up to date with one fiscal year's PDFs in the dataset: one JSON file for each different PDF, with its
text one page per list item and the date the PDF was last saved. Only PDFs not already in text/ are downloaded.

python fetch.py              # the dataset as it is now
python fetch.py REVISION
"""
import csv
import hashlib
import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from huggingface_hub import HfApi, hf_hub_download

DATASET = "abigailhaddad/budget-justifications"
YEAR = "2027"


def file_date(path):
    """When the PDF was last saved. Agency websites give a date too, but moving a file to a new site resets it."""
    info = subprocess.run(["pdfinfo", "-isodates", path], capture_output=True, text=True, errors="replace", check=True).stdout
    return max(re.findall(r"^(?:CreationDate|ModDate):\s+(\d{4}-\d\d-\d\d)", info, re.M), default="")


def save_text(row, revision, target):
    path = hf_hub_download(DATASET, row["file"], repo_type="dataset", revision=revision, local_dir="files")
    if hashlib.sha256(Path(path).read_bytes()).hexdigest() != row["sha256"]:
        raise ValueError("the file does not match its sha256")
    out = subprocess.run(["pdftotext", "-enc", "UTF-8", path, "-"], capture_output=True, check=True).stdout.decode("utf-8")
    target.write_text(json.dumps({"row": row, "date": file_date(path), "pages": out.split("\f")[:-1]}))


def main():
    revision = sys.argv[1] if len(sys.argv) > 1 else HfApi().dataset_info(DATASET).sha
    listing = hf_hub_download(DATASET, "documents.csv", repo_type="dataset", revision=revision, local_dir="files")
    with open(listing, newline="") as handle:
        rows = [r for r in csv.DictReader(handle) if r["fiscal_year"] == YEAR and r["sha256"] and r["file"]]
    pdfs = {}
    for row in rows:
        if row["file"].lower().endswith(".pdf"):
            pdfs.setdefault(row["sha256"][:12], row)
    folder = Path("text")
    folder.mkdir(exist_ok=True)
    for path in folder.glob("*.json"):
        if path.stem not in pdfs:
            print("no longer in the dataset:", path.stem)
            path.unlink()

    def work(item):
        name, row = item
        target = folder / f"{name}.json"
        try:
            if target.exists():
                saved = json.loads(target.read_text())
                if saved["row"] != row:  # a new title or address for the same file
                    target.write_text(json.dumps({**saved, "row": row}))
                return ""
            save_text(row, revision, target)
            return "new"
        except (subprocess.CalledProcessError, UnicodeDecodeError, ValueError) as problem:
            return f"{name} {row['source_url']}: {problem}"

    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(work, pdfs.items()))
    problems = [r for r in results if r not in ("", "new")]
    print(f"revision {revision}: {len(rows)} files, {len(pdfs)} different PDFs, {results.count('new')} new, {len(problems)} could not be read")
    for problem in problems:
        print("could not read:", problem)
    Path("fetched.json").write_text(json.dumps({"revision": revision, "files": len(rows), "pdfs": len(pdfs), "problems": problems}))


if __name__ == "__main__":
    main()
