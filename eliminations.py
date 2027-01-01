"""Write eliminations.csv: the programs agencies themselves list as proposed for elimination, with the FY 2026 amount
as printed. Long tables are read from the PDF's layout; short ones with wrapped cells were typed from the page.

Lists come from a heading or a sentence that introduces a list ("the following programs ... will be eliminated").
Left out because they repeat a list here: EPA's Budget in Brief and complete justification, NIH's consolidated
overview, and the HHS Budget in Brief.
"""
import csv
import glob
import re
import subprocess

TYPED = [
    ("51c516f84d56", 9, "", "National Institute on Minority Health and Health Disparities (NIMHD)", "538.395"),
    ("51c516f84d56", 9, "", "National Center for Complementary and Integrative Health (NCCIH)", "170.384"),
    ("51c516f84d56", 9, "", "Fogarty International Center (FIC)", "95.162"),
    ("51c516f84d56", 9, "", "Office of the Director, Extramural Construction Grants for Biomedical Research Facilities", "80.000"),
    ("d4d488abb5a2", 251, "", "LIHEAP Block Grants", "4045.000"),
    ("d4d488abb5a2", 251, "", "Preschool Development Grants", "315.000"),
    ("d4d488abb5a2", 252, "", "Community Services Block Grant and Community Services Discretionary Activities", "810.383"),
    ("d4d488abb5a2", 252, "", "Paralysis Resource Center", "10.700"),
    ("d4d488abb5a2", 252, "", "Limb Loss Resource Center", "4.200"),
    ("ead5c3c137bb", 60, "", "Medical Reserve Corps (MRC)", "6.240"),
    ("ead5c3c137bb", 60, "", "Preparedness and Response Innovation (PRI)", "4"),
    ("ead5c3c137bb", 60, "", "Hospital Preparedness Program (HPP)", "240"),
    ("f2d6edc9a6ed", 78, "", "Digital Healthcare Research", ""),
    ("f2d6edc9a6ed", 78, "", "Children\u2019s Interagency Coordination Council (CICC)", ""),
    ("dbc521df9257", 9, "", "Training and Advisory Services", ""),
    ("dbc521df9257", 9, "", "Comprehensive Centers", ""),
    ("dbc521df9257", 9, "", "Native Hawaiian Education", ""),
]


def layout(document, page):
    path = next(p for p in glob.glob("files/**/*.pdf", recursive=True) if document in p)
    return subprocess.run(["pdftotext", "-layout", "-f", str(page), "-l", str(page), path, "-"], capture_output=True, text=True, check=True).stdout.splitlines()


def main():
    rows = []
    for page in (428, 429, 430):
        group = ""
        for line in layout("868afd294fac", page):
            item = re.match(r"\s*(\S.*?)\s{2,}([\d,]+\.\d{3})\s*$", line)
            if item:
                name = "Substance Use Prevention, Treatment, and Recovery Services Block Grant" if item[1].startswith("Substance Use Prevention, Treatment") else item[1].rstrip(";`")
                rows.append(("868afd294fac", page, group, name, item[2].replace(",", "")))
            elif re.match(r"\s*(Primary Care|HIV/AIDS|Maternal and Child Health|Mental and Behavioral Health|Health Workforce|Policy, Research and Oversight):?\s*$", line):
                group = line.strip().rstrip(":")
    # A table that continues on the next page keeps its heading.
    for i, row in enumerate(rows):
        if not row[2]:
            rows[i] = (*row[:2], rows[i - 1][2], *row[3:])
    for line in layout("a5e4dd08e065", 164):
        item = re.match(r"\s*(\S.*?)\s{2,}\$([\d,]+\.\d{3})\s*$", line)
        if item:
            name = "Chronic Fatigue Syndrome (Myalgic encephalomyelitis/ chronic fatigue syndrome (ME/CFS)" if "Chronic Fatigue" in item[1] or "ME/CFS" in item[1] else item[1]
            rows.append(("a5e4dd08e065", 164, "", name, item[2]))
    total, groups = 0, 0
    for page in (130, 131):
        for line in layout("ee6f42d518af", page):
            item = re.match(r"(\s*)(\S.*?)\s{2,}\$([\d,]+)\s+\$0\s*$", line)
            if item and "Total" in item[2]:
                printed = int(item[3].replace(",", ""))
            elif item:
                rows.append(("ee6f42d518af", page, len(item[1]), re.sub(r"\s+", " ", item[2]), int(item[3].replace(",", ""))))
    epa = [r for r in rows if r[0] == "ee6f42d518af"]
    rows = [r for r in rows if r[0] != "ee6f42d518af"]
    group, left = "", 0
    for document, page, _, name, amount in epa:
        if left == 0:  # A heading row carries the sum of the programs under it.
            group, left = name, amount
            groups += amount
        else:
            left -= amount
            total += amount
            rows.append((document, page, group, name, f"{amount / 1000:.3f}"))
    if left or not total == groups == printed:
        raise SystemExit(f"EPA programs add to {total}, headings to {groups}, printed total {printed}")
    rows += TYPED
    with open("eliminations.csv", "w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["document", "page", "group", "program", "enacted_2026_millions"])
        writer.writerows(rows)


if __name__ == "__main__":
    main()
