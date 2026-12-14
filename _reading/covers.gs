/**
 * Books menu for the kindle_books sheet.
 *
 * Fills blank COVER_URL cells with a cover image link from Google Books,
 * the same lookup Obsidian's Book Search plugin uses. Rows with no match
 * get "none" so they aren't searched again; paste a URL over "none" (or
 * over a wrong cover) to fix it by hand.
 *
 * Setup: Extensions > Apps Script, paste this file, save, reload the sheet.
 * Optional: add a GOOGLE_BOOKS_KEY script property (Project Settings >
 * Script properties) if Google starts refusing anonymous requests.
 */

const SHEET_NAME = 'kindle_books.csv';
const BATCH = 20;                        // requests sent at once with fetchAll
const TIME_LIMIT_MS = 4.5 * 60 * 1000;   // Apps Script stops a run at 6 minutes

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Books')
    .addItem('Fill missing covers', 'fillMissingCovers')
    .addItem('Search again for "none" covers', 'retryNoneCovers')
    .addToUi();
}

function fillMissingCovers() { run_(v => v === ''); }
function retryNoneCovers() { run_(v => v === 'none'); }

function run_(needsCover) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  const values = sheet.getDataRange().getValues();
  const head = values[0];
  const col = name => {
    const i = head.indexOf(name);
    if (i < 0) throw new Error(`The sheet has no ${name} column.`);
    return i;
  };
  const T = col('TITLE'), A = col('AUTHOR(S)'), C = col('COVER_URL');
  const key = PropertiesService.getScriptProperties().getProperty('GOOGLE_BOOKS_KEY') || '';

  const todo = [];
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][T]).trim() && needsCover(String(values[r][C]).trim())) todo.push(r);
  }

  const started = Date.now();
  let found = 0, none = 0, refused = false;
  for (let i = 0; i < todo.length; i += BATCH) {
    if (Date.now() - started > TIME_LIMIT_MS) break;
    const rows = todo.slice(i, i + BATCH);
    const urls = lookup_(rows.map(r => [values[r][T], values[r][A]]), key);
    if (!urls) { refused = true; break; }
    urls.forEach((url, j) => {
      if (url === undefined) return;               // request failed: leave blank, try next run
      sheet.getRange(rows[j] + 1, C + 1).setValue(url || 'none');
      url ? found++ : none++;
    });
    SpreadsheetApp.flush();
  }

  const left = todo.length - found - none;
  let msg = `Covers found: ${found}. No match: ${none}.`;
  if (left) {
    msg += refused
      ? ` ${left} still to do. Google Books refused more requests; try again later.`
      : ` ${left} still to do. Run it again to continue.`;
  }
  SpreadsheetApp.getActive().toast(msg, 'Books', 15);
}

/**
 * Looks up covers for [title, author] pairs.
 * Returns one entry per pair: a URL, '' for no match, or undefined if that
 * request failed. Returns null when Google refuses the batch (quota).
 */
function lookup_(pairs, key) {
  const k = key ? '&key=' + encodeURIComponent(key) : '';
  const api = 'https://www.googleapis.com/books/v1/volumes';

  const search = UrlFetchApp.fetchAll(pairs.map(([title, author]) => ({
    url: api + '?q=' + encodeURIComponent(`intitle:"${mainTitle_(title)}" inauthor:${lastName_(author)}`) +
      '&maxResults=5&printType=books&fields=' + encodeURIComponent('items(id,volumeInfo/imageLinks/thumbnail)') + k,
    muteHttpExceptions: true,
  })));
  if (search.some(refused_)) return null;

  const hits = search.map(res => {
    if (res.getResponseCode() !== 200) return undefined;
    const items = JSON.parse(res.getContentText()).items || [];
    return items.find(it => it.volumeInfo && it.volumeInfo.imageLinks) || '';
  });

  // The search only carries a ~128px thumbnail. The volume itself lists larger sizes.
  const wanted = hits.map((hit, i) => [hit, i]).filter(([hit]) => hit);
  const detail = UrlFetchApp.fetchAll(wanted.map(([hit]) => ({
    url: api + '/' + encodeURIComponent(hit.id) + '?fields=' + encodeURIComponent('volumeInfo/imageLinks') + k,
    muteHttpExceptions: true,
  })));
  if (detail.some(refused_)) return null;

  const out = hits.map(hit => (hit ? '' : hit));
  wanted.forEach(([hit, i], j) => {
    let links = {};
    if (detail[j].getResponseCode() === 200) {
      links = (JSON.parse(detail[j].getContentText()).volumeInfo || {}).imageLinks || {};
    }
    out[i] = clean_(links.medium || links.small || links.thumbnail || hit.volumeInfo.imageLinks.thumbnail);
  });
  return out;
}

const refused_ = res => res.getResponseCode() === 429 || res.getResponseCode() === 403;
const mainTitle_ = t => String(t).split(/[:(]/)[0].trim().replace(/"/g, '');
const lastName_ = a => String(a).split(/[,;]/)[0].trim();
const clean_ = u => u.replace(/^http:/, 'https:').replace('&edge=curl', '');
