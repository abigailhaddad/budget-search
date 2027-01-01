"""Print the row behind each account link so a person can read it. Run from the folder above."""
import contextlib
import csv
import io
import re
import sys

sys.path.insert(0, ".")
import build
from accounts import ROW, amounts

with contextlib.redirect_stdout(io.StringIO()):
    pages = {doc["id"]: doc["pages"] for doc in build.documents()}

for x in csv.DictReader(open("accounts.csv")):
    if x["page"]:
        page = pages[x["document"]][int(x["page"]) - 1]
        words = re.compile(r"\W+".join(re.findall(r"[a-z0-9]+", x["account"].lower())), re.I)
        wanted = {abs(int(v)) for v in (x["enacted_2026"], x["request_2027"]) if int(v)}
        m = next(m for m in words.finditer(page) if wanted <= amounts(page[m.end():m.end() + ROW]))
        print(x["agency"].replace("Department of ", "")[:6], "|", x["bureau"][:18], "|", x["enacted_2026"], x["request_2027"], "|", x["document"][:4], x["page"], "|", " ".join(page[m.start():m.end() + 130].split())[:150])
