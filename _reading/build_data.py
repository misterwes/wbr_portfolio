"""Turn the published kindle_books sheet (CSV) into reading/data/books.json for /reading/.

Where the sheet comes from, first match wins:
    python3 _reading/build_data.py path/to/export.csv   (a file you name)
    _reading/sheet.csv                                  (sent by Books > Update website in the sheet)
    SHEET_CSV_URL=https://...                           (the sheet published to the web as CSV)

Standard library only, so the GitHub Action needs no install step.
The file is rewritten only when the books change, so commits mark real edits.

Covers: each COVER_URL is downloaded once, shrunk to 480px wide and saved in
reading/covers/, so the page loads them from the site itself instead of from
Google Books or Open Library on every visit. Needs Pillow (pip install pillow);
without it the page keeps loading covers from their original links.
"""

import csv
import hashlib
import io
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone

try:
    from PIL import Image
except ImportError:
    Image = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "reading", "data", "books.json")
SNAPSHOT = os.path.join(ROOT, "_reading", "sheet.csv")
COVERS = os.path.join(ROOT, "reading", "covers")
WIDTH = 480   # twice the widest the page shows a cover, so it stays sharp on high-density screens
COLUMNS = ["READ", "DNF", "TITLE", "DATE", "AUTHOR(S)", "CATEGORY", "GENRE",
           "STATUS", "FINISHED", "REVIEW_URL", "COVER_URL"]
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
STATUSES = {"", "reading", "next"}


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


def local_cover(url, title):
    """Saves a cover in reading/covers/ once and returns its path relative to /reading/.
    Falls back to the original link if it can't be downloaded, and to '' if it's a placeholder."""
    if not Image:
        return url
    name = hashlib.sha1(url.encode()).hexdigest()[:12] + ".jpg"
    path = os.path.join(COVERS, name)
    if not os.path.exists(path):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "wesleyratko.dev reading page"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                img = Image.open(io.BytesIO(resp.read()))
                img.load()
        except Exception as e:
            warn(f"Couldn't download the cover for '{title}' ({e}); the page will load it from {url}")
            return url
        if img.width < 40:   # a 1px "no cover" placeholder, not a cover
            warn(f"The cover link for '{title}' returns a blank placeholder; the page will draw a cover instead")
            return ""
        img = img.convert("RGB")
        if img.width > WIDTH:
            img = img.resize((WIDTH, round(img.height * WIDTH / img.width)), Image.LANCZOS)
        os.makedirs(COVERS, exist_ok=True)
        img.save(path, "JPEG", quality=82, optimize=True, progressive=True)
        print(f"Saved cover: {title}")
    return "covers/" + name


def tidy_covers(books):
    """Deletes saved covers no book points to any more (a replaced or cleared COVER_URL)."""
    if not os.path.isdir(COVERS):
        return
    keep = {b["cover"][len("covers/"):] for b in books if b["cover"].startswith("covers/")}
    for f in os.listdir(COVERS):
        if f.endswith(".jpg") and f not in keep:
            os.remove(os.path.join(COVERS, f))
            print(f"Removed unused cover {f}")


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
    src = (sys.argv[1] if len(sys.argv) > 1
           else SNAPSHOT if os.path.exists(SNAPSHOT)
           else os.environ.get("SHEET_CSV_URL", ""))
    if not src:
        if os.environ.get("GITHUB_ACTIONS") == "true":   # in the workflow, a missing link is a setup error
            fail("No sheet to read: use Books > Update website in the sheet, or set SHEET_CSV_URL under Settings > Secrets and variables > Actions.")
        print("SHEET_CSV_URL is not set; keeping the current reading/data/books.json.")
        return

    reader = csv.DictReader(io.StringIO(read_source(src)))
    missing = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        fail(f"The sheet is missing columns {missing}. Left reading/data/books.json alone.")

    # OMIT is optional. The sheet's Update website already drops ticked rows; this also covers
    # the SHEET_CSV_URL route, which sends the whole tab.
    rows = [r for r in reader if r["TITLE"].strip()]
    omitted = [r for r in rows if (r.get("OMIT") or "").strip().upper() == "TRUE"]
    if omitted:
        print(f"Left out {len(omitted)} books with OMIT ticked.")
    books = [to_book(r) for r in rows if r not in omitted]
    if not books:
        fail("The sheet came back with no books. Left reading/data/books.json alone.")
    if not Image:
        warn("Pillow isn't installed, so covers load from their original links")
    for b in books:
        if b["cover"]:
            b["cover"] = local_cover(b["cover"], b["title"])
    if Image:
        tidy_covers(books)

    for b in books:
        if b["status"] not in STATUSES:
            warn(f"STATUS for '{b['title']}' is {b['status']!r}; the page only knows reading and next")
    # The page shows one "reading" book at the desk and one on the nightstand (sorted by CATEGORY,
    # see DESK in reading/index.html), and one "next".
    for status, room in (("reading", 2), ("next", 1)):
        hits = [b["title"] for b in books if b["status"] == status]
        if len(hits) > room:
            warn(f"{len(hits)} books are marked {status}; the page shows at most {room}: {', '.join(hits)}")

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
