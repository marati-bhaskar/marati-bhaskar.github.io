#!/usr/bin/env python3
"""Convert the conference-deadline spreadsheet into assets/data/deadlines.js.

Usage (from the repository root):
    python3 tools/build_deadlines.py assets/docs/conference_deadlines_2026-27.xlsx

The page (deadlines.html) reads the generated file and links the same .xlsx
for download, so re-run this whenever the spreadsheet changes. Only the
Python standard library is used.
"""

import datetime as dt
import json
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "assets" / "data" / "deadlines.js"

M = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PR = "{http://schemas.openxmlformats.org/package/2006/relationships}"
DCTERMS = "{http://purl.org/dc/terms/}"

# Header prefix (lower case) -> field name. Columns are found by header, so
# their order in the sheet does not matter.
COLUMNS = {
    "venue": "venue",
    "abstract": "abstract",
    "paper": "paper",
    "result": "results",
    "website": "website",
    "status": "status",
    "notes": "notes",
}
DATE_FIELDS = ("abstract", "paper", "results")


def column_letters(ref):
    return "".join(ch for ch in ref if ch.isalpha())


def excel_date(serial):
    return (dt.date(1899, 12, 30) + dt.timedelta(days=int(float(serial)))).isoformat()


def read_rels(zf, path):
    rels = ET.fromstring(zf.read(path))
    return {r.get("Id"): r.get("Target") for r in rels.iter(PR + "Relationship")}


def main(xlsx_arg):
    xlsx = Path(xlsx_arg).resolve()
    try:
        download_path = xlsx.relative_to(ROOT).as_posix()
    except ValueError:
        sys.exit(f"{xlsx} must be inside the repository so the page can link it.")

    zf = zipfile.ZipFile(xlsx)

    shared = []
    if "xl/sharedStrings.xml" in zf.namelist():
        for si in ET.fromstring(zf.read("xl/sharedStrings.xml")).iter(M + "si"):
            shared.append("".join(t.text or "" for t in si.iter(M + "t")))

    # Italic cells in the abstract column mark venues with no separate
    # abstract deadline (the paper deadline is repeated there).
    styles = ET.fromstring(zf.read("xl/styles.xml"))
    fonts = list(styles.find(M + "fonts"))
    italic_styles = {
        i
        for i, xf in enumerate(styles.find(M + "cellXfs"))
        if fonts[int(xf.get("fontId", 0))].find(M + "i") is not None
    }

    # The first sheet in the workbook holds the table.
    workbook = ET.fromstring(zf.read("xl/workbook.xml"))
    first_sheet = workbook.find(M + "sheets")[0]
    target = read_rels(zf, "xl/_rels/workbook.xml.rels")[first_sheet.get(R + "id")]
    sheet_path = "xl/" + target.removeprefix("/xl/").removeprefix("/")
    sheet = ET.fromstring(zf.read(sheet_path))

    links = {}
    rels_path = sheet_path.replace("worksheets/", "worksheets/_rels/") + ".rels"
    if rels_path in zf.namelist():
        targets = read_rels(zf, rels_path)
        for hl in sheet.iter(M + "hyperlink"):
            links[hl.get("ref")] = targets.get(hl.get(R + "id"))

    def cell_value(c):
        kind = c.get("t")
        if kind == "inlineStr":
            return "".join(t.text or "" for t in c.iter(M + "t"))
        v = c.find(M + "v")
        if v is None or v.text is None:
            return None
        if kind == "s":
            return shared[int(v.text)]
        if kind in ("str", "e", "b"):
            return v.text
        return float(v.text)

    rows = list(sheet.find(M + "sheetData"))
    header = {column_letters(c.get("r")): cell_value(c) for c in rows[0]}
    columns = {}
    for letter, title in header.items():
        for prefix, field in COLUMNS.items():
            if field not in columns.values() and str(title or "").lower().startswith(prefix):
                columns[letter] = field
    missing = set(COLUMNS.values()) - set(columns.values())
    if missing:
        sys.exit(f"Header row is missing columns for: {', '.join(sorted(missing))}")

    entries = []
    for row in rows[1:]:
        entry = {}
        for c in row:
            field = columns.get(column_letters(c.get("r")))
            value = cell_value(c)
            if field is None or value is None:
                continue
            if field in DATE_FIELDS and isinstance(value, float):
                value = excel_date(value)
            elif isinstance(value, float):
                value = f"{value:g}"
            if field == "website":
                value = links.get(c.get("r")) or value
            if field == "abstract" and int(c.get("s", 0)) in italic_styles:
                entry["noAbstract"] = True
            if field == "status" and "estimated" in value.lower():
                entry["estimated"] = True
            if field == "venue" and "\n" in value:
                # Second line of the venue cell is the track / submission type.
                value, _, track = value.strip().partition("\n")
                entry["track"] = " ".join(track.split())
            if field == "notes":
                # One bullet per line in the cell; the "•" markers are optional.
                value = [line.strip().lstrip("•").strip() for line in value.splitlines()]
                entry[field] = [line for line in value if line]
                continue
            entry[field] = value.strip()
        if entry.get("venue"):
            entries.append(entry)

    core = ET.fromstring(zf.read("docProps/core.xml"))
    modified = core.find(DCTERMS + "modified")
    if modified is not None and modified.text:
        updated = modified.text[:10]
    else:
        updated = dt.date.fromtimestamp(xlsx.stat().st_mtime).isoformat()

    data = {"xlsx": download_path, "updated": updated, "rows": entries}
    OUTPUT.write_text(
        f"// Generated by tools/build_deadlines.py from {download_path}. Do not edit by hand.\n"
        f"window.DEADLINES = {json.dumps(data, ensure_ascii=False, indent=2)};\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(entries)} rows to {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
