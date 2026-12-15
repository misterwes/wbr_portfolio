"""Turn the published kindle_books sheet (CSV) into reading/data/books.json for /reading/.

Usage, from the repo root:
    SHEET_CSV_URL=https://... python3 _reading/build_data.py
    python3 _reading/build_data.py path/to/export.csv

Standard library only, so the GitHub Action needs no install step.
The file is rewritten only when the books change, so commits mark real edits.
"""

import csv
import io
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "reading", "data", "books.json")
COLUMNS = ["READ", "DNF", "TITLE", "DATE", "AUTHOR(S)", "CATEGORY", "GENRE",
           "STATUS", "FINISHED", "REVIEW_URL", "COVER_URL"]
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
STATUSES = {"", "reading", "next", "read"}


def read_source(src):
    if src.startswith("http"):
        with urllib.request.urlopen(src, timeout=30) as resp:
            return resp.read().decode("utf-8")
    with open(src, encoding="utf-8") as f:
        return f.read()


def warn(msg):
    print(f"::warning::{msg}")  # shows up as an annotation on the Actions run page


def fail(msg):
    print(f"::error::{msg}")
    sys.exit(1)


def to_book(row):
    finished = row["FINISHED"].strip()
    if finished and not DAY.match(finished):
        warn(f"FINISHED for '{row['TITLE'].strip()}' isn't a yyyy-mm-dd date: {finished!r}")
        finished = ""
    cover = row["COVER_URL"].strip()
    cover = cover.replace("http://", "https://", 1) if cover.startswith("http") else ""
    return {
        "title": row["TITLE"].strip(),
        "author": row["AUTHOR(S)"].strip(),
        "category": row["CATEGORY"].strip() or "Uncategorized",
        "genre": row["GENRE"].strip(),
        "added": row["DATE"].strip(),
        "read": row["READ"].strip().upper() == "TRUE",
        "dnf": row["DNF"].strip().upper() == "TRUE",
        "status": row["STATUS"].strip().lower(),
        "finished": finished,
        "review": row["REVIEW_URL"].strip(),
        "cover": cover,
    }


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("SHEET_CSV_URL", "")
    if not src:
        if os.environ.get("GITHUB_ACTIONS") == "true":   # in the workflow, a missing link is a setup error
            fail("SHEET_CSV_URL isn't set in this repo. Add it under Settings > Secrets and variables > Actions, as a variable or a secret.")
        print("SHEET_CSV_URL is not set; keeping the current reading/data/books.json.")
        return

    reader = csv.DictReader(io.StringIO(read_source(src)))
    missing = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        fail(f"The sheet is missing columns {missing}. Left reading/data/books.json alone.")

    books = [to_book(r) for r in reader if r["TITLE"].strip()]
    if not books:
        fail("The sheet came back with no books. Left reading/data/books.json alone.")

    for b in books:
        if b["status"] not in STATUSES:
            warn(f"STATUS for '{b['title']}' is {b['status']!r}; the page only knows reading, next and read")
    for status in ("reading", "next"):
        hits = [b["title"] for b in books if b["status"] == status]
        if len(hits) > 1:
            warn(f"{len(hits)} books are marked {status}; the page uses the first: {hits[0]}")

    try:
        with open(OUT, encoding="utf-8") as f:
            if json.load(f).get("books") == books:
                print(f"No changes ({len(books)} books).")
                return
    except (FileNotFoundError, json.JSONDecodeError, AttributeError):
        pass

    updated = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    lines = ",\n".join(json.dumps(b, ensure_ascii=False, separators=(",", ":")) for b in books)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(f'{{"updated":"{updated}","books":[\n{lines}\n]}}\n')
    print(f"Wrote {len(books)} books.")


if __name__ == "__main__":
    main()
