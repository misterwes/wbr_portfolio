# Reading page

The page at `/reading/` shows a book I've finished (a different one on each visit), the one I'm reading now, and the one I've lined up next, from my Kindle library. The data comes from a Google Sheet that I keep up by hand.

Jekyll skips folders that start with an underscore, so nothing in `_reading/` is published.

## How it works

```
Google Sheet ──(published as CSV)──> GitHub Action, hourly ──> reading/data/books.json ──> Pages rebuild
     │
     └─ Books → Pick covers (Apps Script): I choose each cover; it's written to COVER_URL
```

- **`reading/index.html`** is the whole page. It has no front matter, so Jekyll copies it as is.
- **`_reading/covers.gs`** and **`_reading/Picker.html`** run inside the sheet. *Books → Pick covers* opens a dialog that shows each book with a blank `COVER_URL` next to candidate covers from Google Books and Open Library. A number key picks one, N marks `none`, S skips, B goes back, or paste a link. Books the page can show (reading, next, READ ticked) come first and are labeled; the picker tells you when you reach the unread ones, which only need a cover once they're next.
- **`_reading/build_data.py`** reads the published CSV and writes `reading/data/books.json`. It only rewrites the file when a book changed. If a column goes missing it fails and leaves the old data in place.
- **`.github/workflows/reading-data.yml`** runs the script hourly, on demand, and when anything in `_reading/` changes. It commits data changes, then asks Pages to rebuild. Commits pushed by the workflow don't start a Pages build on their own, so that last step is needed.

## Setup (once)

1. **Publish the sheet tab.** In the sheet: *File → Share → Publish to web*, choose the `kindle_books.csv` tab and *Comma-separated values (.csv)*, then *Publish*. Copy the link. Anyone with it can read the whole tab, the NOTE column included.
2. **Give the repo the link.** *Settings → Secrets and variables → Actions → Variables → New repository variable*: name `SHEET_CSV_URL`, value the link.
3. **Add the cover picker.** In the sheet: *Extensions → Apps Script*. Replace everything in `Code.gs` with `_reading/covers.gs`. Add an HTML file (*+ → HTML*) named `Picker` and paste in `_reading/Picker.html`. Save, reload the sheet, run *Books → Pick covers* and approve the permissions. Stop whenever you like; the next session picks up where you left off.
4. **First update.** *Actions → Update reading page → Run workflow*.

## Keeping it up to date

| Column | What to put there | What the page does with it |
|---|---|---|
| `READ`, `DNF` | Check when finished or abandoned | Finished shows a random book with READ ticked on each visit; DNF shows "Didn't finish" on it. Both feed the unread count. |
| `STATUS` | `reading` or `next`, one book each | Currently reading and Next up |
| `REVIEW_URL` | Link to the review post | "Read my review" under Finished; nothing when blank |
| `COVER_URL` | Chosen with *Books → Pick covers*; clear a cell to pick that one again | Cover image; `none` or blank shows a drawn cover |

Changes show up within the hour, or a few minutes after *Run workflow* (it's in the GitHub mobile app too).

## Things to know

- The workflow commits to `main` whenever the sheet changes. Pull before pushing other site changes, or the push will be rejected.
- GitHub turns off scheduled workflows in a public repo after 60 days with no activity. *Run workflow* turns it back on.
- The picker searches by title and the author's last name. When nothing fits, paste an image link (from Amazon, a publisher, Goodreads) into the box at the bottom.
- Google Books often refuses anonymous requests from Apps Script. A free API key fixes that: create one in Google Cloud Console with the Books API enabled, then add it in Apps Script under *Project Settings → Script properties* as `GOOGLE_BOOKS_KEY`. Open Library results show either way.
