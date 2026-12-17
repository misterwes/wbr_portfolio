# Reading page

The page at `/reading/` shows a book I've finished (a different one on each visit), what I'm reading at my desk (for work) and on my nightstand (for me), and the one I've lined up next, from my Kindle library. The data comes from a Google Sheet that I keep up by hand.

Jekyll skips folders that start with an underscore, so nothing in `_reading/` is published.

## How it works

```
Google Sheet ── Books → Update website ──> _reading/sheet.csv ──> GitHub Action ──> reading/data/books.json
     │                                                                    + reading/covers/ ──> Pages rebuild
     └─ Books → Pick covers: I choose each cover; it's written to COVER_URL
```

- **`reading/index.html`** is the whole page. It has no front matter, so Jekyll copies it as is.
- **`reading/shelf/index.html`** is the full list at `/reading/shelf/`: every book as a cover, grouped or filtered by CATEGORY, with a gold corner for READ, a dark DNF corner for DNF, and a Review link when REVIEW_URL is set. It reads the same `books.json`, so it needs no extra step. Filters go in the address (`?genre=History&show=read&sort=added`), so a view can be linked.
- **`_reading/covers.gs`** and **`_reading/Picker.html`** run inside the sheet. *Books → Pick covers* opens a dialog that shows each book with a blank `COVER_URL` next to candidate covers from Google Books and Open Library. A number key picks one, N marks `none`, S skips, B goes back, or paste a link. Books the page can show (reading, next, READ ticked) come first and are labeled; the picker tells you when you reach the unread ones, which only need a cover once they're next.
- *Books → Update website* sends the columns the site uses (everything but NOTE) to `_reading/sheet.csv` in this repo. Its history doubles as a log of every change to the list.
- **`_reading/build_data.py`** reads `_reading/sheet.csv` (or, if that doesn't exist yet, the sheet published as CSV at `SHEET_CSV_URL`) and writes `reading/data/books.json`, saving each cover in `reading/covers/` at 480px wide. It only rewrites the file when a book changed. If a column goes missing it fails and leaves the old data in place.
- **`.github/workflows/reading-data.yml`** runs the script whenever anything in `_reading/` changes (so every *Update website*), plus hourly and on demand. It commits data changes, then asks Pages to rebuild. Commits pushed by the workflow don't start a Pages build on their own, so that last step is needed.

## Setup (once)

1. **Publish the sheet tab.** In the sheet: *File → Share → Publish to web*, choose the `kindle_books.csv` tab and *Comma-separated values (.csv)*, then *Publish*. Copy the link. Anyone with it can read the whole tab, the NOTE column included.
2. **Give the repo the link.** *Settings → Secrets and variables → Actions → Variables → New repository variable*: name `SHEET_CSV_URL`, value the link.
3. **Add the cover picker.** In the sheet: *Extensions → Apps Script*. Replace everything in `Code.gs` with `_reading/covers.gs`. Add an HTML file (*+ → HTML*) named `Picker` and paste in `_reading/Picker.html`. Save, reload the sheet, run *Books → Pick covers* and approve the permissions. Stop whenever you like; the next session picks up where you left off.
4. **Add the Update website token.** On GitHub: your avatar → *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*. Repository access: *Only select repositories → wbr_portfolio*. Permissions: *Contents → Read and write*. Copy the token, then in Apps Script add it under *Project Settings → Script properties* as `GITHUB_TOKEN`. It expires on the date you chose; make a new one then.
5. **First update.** In the sheet, *Books → Update website*.

## Keeping it up to date

| Column | What to put there | What the page does with it |
|---|---|---|
| `READ`, `DNF` | Check when finished or abandoned | Finished shows a random book with READ ticked on each visit; DNF shows "Didn't finish" on it. Both feed the unread count. On the shelf, corner flags. |
| `OMIT` | Check to keep a book off the site | Left out of `sheet.csv`, `books.json`, `/reading/` and the shelf, and skipped by the cover picker. Its saved cover is deleted on the next update. |
| `STATUS` | `reading` on up to two books (one work, one not), `next` on one | At my desk, On my nightstand, and Next up. A `reading` book goes on the desk when its CATEGORY is Writing & Journalism, Technology, Science & Math, Business & Economics or Reference (the `DESK` list in `reading/index.html`), otherwise on the nightstand. An empty desk or nightstand is hidden, not shown blank. |
| `REVIEW_URL` | Link to the review post (a Notebook post, e.g. `/notebook/...`) | "Read my review" under Finished; "Review →" on the shelf, plus the *With a review* filter; nothing when blank |
| `COVER_URL` | Chosen with *Books → Pick covers*; clear a cell to pick that one again | Cover image; `none` or blank shows a drawn cover |

After editing, run *Books → Update website*. The page changes about two minutes later. If nothing changed, it says so and sends nothing.

## Things to know

- The sheet and the workflow both commit to `main`. Pull before pushing other site changes, or the push will be rejected.
- GitHub turns off scheduled workflows in a public repo after 60 days with no activity. *Run workflow* turns it back on.
- The picker searches by title and the author's last name. When nothing fits, paste an image link (from Amazon, a publisher, Goodreads) into the box at the bottom.
- Google Books often refuses anonymous requests from Apps Script. A free API key fixes that: create one in Google Cloud Console with the Books API enabled, then add it in Apps Script under *Project Settings → Script properties* as `GOOGLE_BOOKS_KEY`. Open Library results show either way.
