"""Write cuts.csv: what the President's FY 2027 Budget names under each department's "Program Cuts and Eliminations".

    python cuts.py budget_fy2027.pdf

Main bullets only, in the budget's words. The amount is the one in the bullet's heading, or the one its text gives for
the whole item (IN_TEXT). VA's section is titled "Program Cuts, Restructuring, and Eliminations" and gives no amounts.
"""
import csv
import re
import sys

import pymupdf

PAGES = {
    "Department of Agriculture": (10, 11, 5),
    "Department of Education": (18, 20, 3),
    "Department of Health and Human Services": (26, 29, 8),
    "Department of Homeland Security": (32, 33, 5),
    "Department of Housing and Urban Development": (36, 38, 8),
    "Department of the Interior": (40, 41, 3),
    "Department of Labor": (48, 49, 5),
    "Department of Veterans Affairs": (63, 64, 5),
    "Environmental Protection Agency": (69, 71, 7),
    "National Aeronautics and Space Administration": (74, 74, 5),
}
IN_TEXT = {
    "Atmospheric Protection Program": "$100 million",
    "State Revolving Funds (SRF)": "over $2.5 billion",
    "Categorical Grants": "over $1 billion",
    "Diesel Emissions Reduction Act (DERA) Grants": "$90 million",
}
# The PDF's text drops the "ffi" letters.
LETTERS = {"Ofce": "Office", "Efciencies": "Efficiencies", "Sufciency": "Sufficiency"}


def main():
    budget = pymupdf.open(sys.argv[1])
    out = []
    for agency, (first, last, expected) in PAGES.items():
        found, started = [], False
        for number in range(first, last + 1):
            text = budget[number - 1].get_text()
            if not started:
                text = text[re.search(r"Program Cuts(, Restructuring,)? and Eliminations", text).start():]
                started = True
            for block in re.split(r"\n\s*\u2022\s*", text)[1:]:
                item = re.match(r"([A-Z\u201c].{2,140}?)(?: \([\u2013-](\$[^)]*)\))?\. (?=[A-Z\u201c])", " ".join(block.split()))
                # Examples under an item are bullets too. They end in ";" or "and", or have no heading sentence.
                if item and "\u021a" not in item[1] and not item[1].startswith("\u201cCoping"):
                    name = item[1]
                    for wrong, right in LETTERS.items():
                        name = name.replace(wrong, right)
                    found.append([agency, name, item[2] or IN_TEXT.get(name, ""), number])
        if len(found) != expected:
            raise SystemExit(f"{agency}: expected {expected} items, found {[f[1] for f in found]}")
        out += found
    with open("cuts.csv", "w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["agency", "name", "amount", "page"])
        writer.writerows(out)
    print(len(out), "items")


if __name__ == "__main__":
    main()
