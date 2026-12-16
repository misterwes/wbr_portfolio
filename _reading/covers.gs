/**
 * Books menu for the kindle_books sheet: a cover picker, and a button that
 * sends the sheet to the website.
 *
 * Books > Pick covers opens a dialog that shows one book at a time with
 * candidate covers from Google Books and Open Library. Press a number (or
 * click) to choose one; it's written to COVER_URL. N marks "none" (the page
 * then draws a cover), S skips for now, B goes back to the previous book.
 * Only rows with a blank COVER_URL come up, so you can stop and resume.
 *
 * Setup: Extensions > Apps Script. Paste this into Code.gs. Add an HTML
 * file named Picker (+ > HTML) and paste Picker.html into it. Save, reload
 * the sheet, and the Books menu appears.
 * Books > Update website sends the columns the site uses (not NOTE), and
 * only the rows with OMIT unticked, to _reading/sheet.csv in the wbr_portfolio repo. That push starts the
 * "Update reading page" workflow, which saves covers and rebuilds the site.
 * Needs a GITHUB_TOKEN script property: a fine-grained token with
 * Contents: Read and write on wbr_portfolio only.
 *
 * Recommended: a GOOGLE_BOOKS_KEY script property (Project Settings > Script
 * properties). Without one, Google Books often refuses requests from Apps Script.
 */

const SHEET_NAME = 'kindle_books.csv';
const GB = 'https://www.googleapis.com/books/v1/volumes';
const enc = encodeURIComponent;

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Books')
    .addItem('Pick covers', 'pickCovers')
    .addItem('Update website', 'updateWebsite')
    .addToUi();
}

function pickCovers() {
  const html = HtmlService.createHtmlOutputFromFile('Picker').setWidth(1000).setHeight(700);
  SpreadsheetApp.getUi().showModalDialog(html, 'Pick covers');
}

/** Books still needing a cover. First the ones the page can show (reading, next, READ ticked), then the unread rest. */
function getQueue() {
  const v = sheet_().getDataRange().getValues();
  const c = cols_(v[0]);
  const omit = v[0].indexOf('OMIT');   // optional column: ticked books never reach the site, so they need no cover
  const out = [];
  for (let r = 1; r < v.length; r++) {
    const title = String(v[r][c.TITLE]).trim();
    if (!title || String(v[r][c.COVER_URL]).trim()) continue;
    if (omit >= 0 && v[r][omit] === true) continue;
    const status = String(v[r][c.STATUS]).trim();
    const done = v[r][c.READ] === true || v[r][c.DNF] === true;
    const fin = v[r][c.FINISHED] instanceof Date ? v[r][c.FINISHED].getTime() : 0;
    out.push({ row: r + 1, title, author: String(v[r][c['AUTHOR(S)']]).trim(), rank: status ? 0 : done ? 1 : 2, fin });
  }
  out.sort((a, b) => a.rank - b.rank || b.fin - a.fin || a.row - b.row);
  return out.map(({ row, title, author, rank }) => ({ row, title, author, onPage: rank < 2 }));
}

/** Candidate covers for one book: up to 6 from Google Books, then Open Library. */
function getCandidates(title, author) {
  const main = mainTitle_(title), last = lastName_(author), k = keyParam_();
  const gUrl = q => GB + '?q=' + enc(q) + '&maxResults=6&printType=books&fields=' +
    enc('items(id,volumeInfo(title,authors,publishedDate,imageLinks/thumbnail))') + k;
  let [g, o] = fetchEach_([
    gUrl(`intitle:"${main}" inauthor:${last}`),
    'https://openlibrary.org/search.json?title=' + enc(main) + '&author=' + enc(last) +
      '&limit=8&fields=' + enc('title,author_name,first_publish_year,cover_i'),
  ]);
  if (g && g.getResponseCode() === 200 && !(JSON.parse(g.getContentText()).items || []).length) {
    g = fetchEach_([gUrl(`${main} ${last}`)])[0];   // looser second try
  }

  const items = [], notes = [];
  const gCode = g ? g.getResponseCode() : 0;
  if (gCode === 200) {
    (JSON.parse(g.getContentText()).items || []).forEach(it => {
      const vi = it.volumeInfo || {}, th = vi.imageLinks && vi.imageLinks.thumbnail;
      if (th) items.push({ src: 'Google', id: it.id, title: vi.title || '', by: (vi.authors || []).join(', '),
                           year: (vi.publishedDate || '').slice(0, 4), thumb: clean_(th) });
    });
  } else {
    const why = g ? googleError_(g) : '';
    notes.push(!g ? "Google Books didn't answer in time."
      : `Google Books refused (${gCode}${why ? ': ' + why : ''}).` +
        (gCode === 429 && !hasKey_() ? ' Add a GOOGLE_BOOKS_KEY script property.' : ''));
  }
  if (o && o.getResponseCode() === 200) {
    const seen = {};
    (JSON.parse(o.getContentText()).docs || []).forEach(d => {
      if (!d.cover_i || seen[d.cover_i]) return;
      seen[d.cover_i] = 1;
      items.push({ src: 'Open Library', id: String(d.cover_i), title: d.title || '',
                   by: (d.author_name || []).slice(0, 2).join(', '),
                   year: d.first_publish_year ? String(d.first_publish_year) : '',
                   thumb: `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` });
    });
  } else {
    notes.push(o ? `Open Library error ${o.getResponseCode()}.` : "Open Library didn't answer in time.");
  }
  return { items: items.slice(0, 9), note: notes.join(' ') };
}

/**
 * Fetches URLs together; if that throws (a timeout or a dead connection), tries them one at a time
 * so one slow service doesn't sink the other. A request that still fails comes back as null.
 */
function fetchEach_(urls) {
  const opts = { muteHttpExceptions: true, timeoutSeconds: 12 };
  try {
    return UrlFetchApp.fetchAll(urls.map(url => Object.assign({ url }, opts)));
  } catch (e) {
    return urls.map(url => { try { return UrlFetchApp.fetch(url, opts); } catch (err) { return null; } });
  }
}

/** Saves a choice: {src, id, thumb} from getCandidates, or {url} (a pasted link or 'none'). */
function saveCover(row, title, choice) {
  let url;
  if (choice.url) {
    url = String(choice.url).trim();
    if (url !== 'none' && !/^https?:\/\//.test(url)) throw new Error('That isn\'t a link.');
  } else if (choice.src === 'Google') {
    url = googleLargest_(choice.id) || choice.thumb;
  } else if (choice.src === 'Open Library') {
    url = `https://covers.openlibrary.org/b/id/${choice.id}-L.jpg`;
  } else {
    throw new Error('Nothing to save.');
  }
  url = url.replace(/^http:/, 'https:');

  const sh = sheet_(), v = sh.getDataRange().getValues(), c = cols_(v[0]);
  let r = row - 1;
  if (!v[r] || String(v[r][c.TITLE]).trim() !== title) {   // the sheet was re-sorted while the dialog was open
    r = v.findIndex((x, i) => i > 0 && String(x[c.TITLE]).trim() === title);
    if (r < 0) throw new Error(`Couldn't find "${title}" in the sheet.`);
  }
  sh.getRange(r + 1, c.COVER_URL + 1).setValue(url);
  return url;
}

// The search only carries a ~128px thumbnail; the volume itself lists the larger sizes it has.
function googleLargest_(id) {
  const res = fetchEach_([GB + '/' + enc(id) + '?fields=' + enc('volumeInfo/imageLinks') + keyParam_()])[0];
  if (!res || res.getResponseCode() !== 200) return '';
  const L = (JSON.parse(res.getContentText()).volumeInfo || {}).imageLinks || {};
  const u = L.medium || L.small || L.thumbnail;
  return u ? clean_(u) : '';
}

const REPO = 'misterwes/wbr_portfolio';
const SNAPSHOT = '_reading/sheet.csv';
const SITE_COLUMNS = ['READ', 'DNF', 'TITLE', 'DATE', 'AUTHOR(S)', 'CATEGORY', 'GENRE',
                      'STATUS', 'FINISHED', 'REVIEW_URL', 'COVER_URL'];   // everything but NOTE

/** Sends the sheet to the website. Does nothing if it hasn't changed since the last update. */
function updateWebsite() {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) {
    SpreadsheetApp.getUi().alert('Update website',
      'Add a GITHUB_TOKEN script property first (Project Settings > Script properties).',
      SpreadsheetApp.getUi().ButtonSet.OK);
    return;
  }
  const csv = sheetCsv_();
  const url = `https://api.github.com/repos/${REPO}/contents/${SNAPSHOT}`;
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };

  const cur = UrlFetchApp.fetch(url + '?ref=main', { headers, muteHttpExceptions: true });
  let sha;
  if (cur.getResponseCode() === 200) {
    const file = JSON.parse(cur.getContentText());
    sha = file.sha;
    const old = Utilities.newBlob(Utilities.base64Decode(file.content.replace(/\n/g, ''))).getDataAsString('UTF-8');
    if (old === csv) { toast_('Nothing has changed since the last update.'); return; }
  } else if (cur.getResponseCode() !== 404) {   // 404 just means this is the first update
    throw new Error(githubError_(cur));
  }

  const res = UrlFetchApp.fetch(url, {
    method: 'put', headers, contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ message: 'Update reading list from the sheet', branch: 'main', sha,
                              content: Utilities.base64Encode(csv, Utilities.Charset.UTF_8) }),
  });
  if (res.getResponseCode() !== 200 && res.getResponseCode() !== 201) throw new Error(githubError_(res));
  toast_('Sent. The reading page updates in about 2 minutes.');
}

/** The site's columns as CSV, exactly as the sheet displays them. Rows with OMIT ticked are left out
 *  here, so they never reach the public repo, books.json or either page. */
function sheetCsv_() {
  const v = sheet_().getDataRange().getDisplayValues();
  const head = v[0];
  const idx = SITE_COLUMNS.map(n => {
    const i = head.indexOf(n);
    if (i < 0) throw new Error(`The sheet has no ${n} column.`);
    return i;
  });
  const t = head.indexOf('TITLE');
  const omit = head.indexOf('OMIT');   // optional: a sheet without the column sends every row
  const cell = s => /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  return v.filter((r, i) => i === 0 || (String(r[t]).trim() && !(omit >= 0 && String(r[omit]).toUpperCase() === 'TRUE')))
          .map(r => idx.map(i => cell(String(r[i]))).join(','))
          .join('\n') + '\n';
}

function githubError_(res) {
  const code = res.getResponseCode();
  let msg = '';
  try { msg = JSON.parse(res.getContentText()).message || ''; } catch (e) {}
  const hint = code === 401 ? ' The GITHUB_TOKEN is wrong or has expired.'
    : code === 403 || code === 404 ? ' The token needs Contents: Read and write on wbr_portfolio.'
    : code === 409 ? ' Someone else changed the file at the same moment; try again.' : '';
  return `GitHub refused the update (${code}${msg ? ': ' + msg : ''}).${hint}`;
}

const toast_ = msg => SpreadsheetApp.getActive().toast(msg, 'Books', 8);

function sheet_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  if (!sh) throw new Error(`No sheet named ${SHEET_NAME}.`);
  return sh;
}
function cols_(head) {
  const c = {};
  ['TITLE', 'AUTHOR(S)', 'COVER_URL', 'STATUS', 'READ', 'DNF', 'FINISHED'].forEach(n => {
    const i = head.indexOf(n);
    if (i < 0) throw new Error(`The sheet has no ${n} column.`);
    c[n] = i;
  });
  return c;
}
// Every Google Books request carries country=US: Google can't tell where Apps Script's servers are
// and otherwise refuses with 403 "Cannot determine user location". The key, if set, rides along.
function keyParam_() {
  const key = PropertiesService.getScriptProperties().getProperty('GOOGLE_BOOKS_KEY');
  return '&country=US' + (key ? '&key=' + enc(key) : '');
}
const hasKey_ = () => !!PropertiesService.getScriptProperties().getProperty('GOOGLE_BOOKS_KEY');

// Google's own explanation of an error, when it sends one.
function googleError_(res) {
  try { return JSON.parse(res.getContentText()).error.message || ''; } catch (e) { return ''; }
}
const mainTitle_ = t => String(t).split(/[:(]/)[0].trim().replace(/"/g, '');
const lastName_ = a => String(a).split(/[,;]/)[0].trim();
const clean_ = u => u.replace(/^http:/, 'https:').replace('&edge=curl', '');
