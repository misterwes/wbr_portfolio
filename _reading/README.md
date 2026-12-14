# Reading page

The page at `/reading/` shows the book I read last, the one I'm reading now, and a random pick for what's next from my Kindle library. The data comes from a Google Sheet that I keep up by hand.

Jekyll skips folders that start with an underscore, so nothing in `_reading/` is published.

## How it works

```
Google Sheet ──(published as CSV)──> GitHub Action, hourly ──> reading/data/books.json ──> Pages rebuild
     │
     └─ Books menu (Apps Script) fills COVER_URL from Google Books
```

- **`reading/index.html`** is the whole page. It has no front matter, so Jekyll copies it as is.
- **`_reading/covers.gs`** runs inside the sheet. *Books → Fill missing covers* looks up each book with a blank `COVER_URL` on Google Books and writes the image link, or `none` when nothing matches.
- **`_reading/build_data.py`** reads the published CSV and writes `reading/data/books.json`. It only rewrites the file when a book changed. If a column goes missing it fails and leaves the old data in place.
- **`.github/workflows/reading-data.yml`** runs the script hourly and on demand, commits data changes, then asks Pages to rebuild. Commits pushed by the workflow don't start a Pages build on their own, so that last step is needed.

## Setup (once)

1. **Publish the sheet tab.** In the sheet: *File → Share → Publish to web*, choose the `kindle_books.csv` tab and *Comma-separated values (.csv)*, then *Publish*. Copy the link. Anyone with it can read the whole tab, the NOTE column included.
2. **Give the repo the link.** *Settings → Secrets and variables → Actions → Variables → New repository variable*: name `SHEET_CSV_URL`, value the link.
3. **Add the cover script.** In the sheet: *Extensions → Apps Script*, replace the contents with `_reading/covers.gs`, save, reload the sheet. Run *Books → Fill missing covers* and approve the permissions. Each run stops after about 4.5 minutes; run it again until the message says nothing is left.
4. **First update.** *Actions → Update reading page → Run workflow*.

## Keeping it up to date

| Column | What to put there | What the page does with it |
|---|---|---|
| `READ`, `DNF` | Check when finished or abandoned | Unread, not-DNF books are the random pool |
| `STATUS` | `reading` on the current book; `next` to pin the next pick | Middle panel; pinned book shows in Next up on every device |
| `FINISHED` | Date finished, or the date you stopped a DNF | Latest date becomes Last read |
| `REVIEW_URL` | Link to the review post | "Read my review" link; otherwise "Review coming soon" |
| `COVER_URL` | Filled by the Books menu; paste over a wrong one | Cover image; `none` or blank shows a drawn cover |
| `CATEGORY` | One of the existing categories | Filter for the random pick |

Changes show up within the hour, or a few minutes after *Run workflow* (it's in the GitHub mobile app too).

## Things to know

- The workflow commits to `main` whenever the sheet changes. Pull before pushing other site changes, or the push will be rejected.
- GitHub turns off scheduled workflows in a public repo after 60 days with no activity. *Run workflow* turns it back on.
- The cover lookup takes Google's best match for the title and the author's last name. Generic titles and Kindle-only bundles sometimes get the wrong cover; paste the right image link into `COVER_URL`.
