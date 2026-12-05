// YouTube content script (youtube/content.js) in a fake YouTube page.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript, wait } = require('./helpers');

const SCRIPT = 'youtube/content.js';
const CSS = 'youtube/content.css';

// Shapes taken from YouTube's markup as observed in December 2026.
const PAGE = `
<ytd-app>
  <ytd-masthead><div id="start"><a id="logo" href="/">YouTube</a></div>
    <div id="center"><yt-searchbox><input type="file" class="ytSearchboxComponentHiddenFileInput">
      <input name="search_query" class="yt-searchbox-input" type="text"></yt-searchbox></div>
    <div id="end"><div role="tablist" id="masthead-tabs"><button role="tab">A</button><button role="tab">B</button></div></div>
  </ytd-masthead>
  <ytd-mini-guide-renderer>
    <ytd-mini-guide-entry-renderer id="mg-home"><a href="/" title="Home">Home Home</a></ytd-mini-guide-entry-renderer>
    <ytd-mini-guide-entry-renderer id="mg-shorts"><a href="/shorts/" title="Shorts">Shorts Shorts</a></ytd-mini-guide-entry-renderer>
    <ytd-mini-guide-entry-renderer id="mg-subs"><a href="/feed/subscriptions" title="Subscriptions">Subscriptions</a></ytd-mini-guide-entry-renderer>
  </ytd-mini-guide-renderer>
  <ytd-page-manager>
    <ytd-browse page-subtype="home"><ytd-rich-grid-renderer>
      <div id="header"><ytd-feed-filter-chip-bar-renderer><yt-chip-cloud-renderer>
        <iron-selector id="chips" role="tablist"><yt-chip-cloud-chip-renderer>All</yt-chip-cloud-chip-renderer><yt-chip-cloud-chip-renderer>Gaming</yt-chip-cloud-chip-renderer></iron-selector>
      </yt-chip-cloud-renderer></ytd-feed-filter-chip-bar-renderer></div>
      <div id="contents">
        <ytd-rich-item-renderer id="video"><a id="video-link" href="/watch?v=normal12345">video</a></ytd-rich-item-renderer>
        <ytd-rich-section-renderer id="shelf-shorts"><div><h2>Shorts</h2><div>cards</div></div></ytd-rich-section-renderer>
        <ytd-rich-section-renderer id="shelf-news"><ytd-rich-shelf-renderer><h2>Breaking news</h2></ytd-rich-shelf-renderer></ytd-rich-section-renderer>
        <ytd-rich-item-renderer id="short-card"><a id="short-link" href="/shorts/xyzXYZ12345"><span id="short-inner">a short</span></a></ytd-rich-item-renderer>
      </div>
    </ytd-rich-grid-renderer></ytd-browse>
  </ytd-page-manager>
</ytd-app>`;

const WATCH = `
<ytd-app><ytd-watch-flexy>
  <div id="movie_player"><yt-player-quick-action-buttons>
    <dislike-button-view-model><button id="player-dislike" aria-label="Dislike this video"></button></dislike-button-view-model>
  </yt-player-quick-action-buttons></div>
  <ytd-watch-metadata>
    <like-button-view-model><button aria-label="Like this video">19M</button></like-button-view-model>
    <dislike-button-view-model><button id="visible-dislike" aria-label="Dislike this video"></button></dislike-button-view-model>
    <div data-hidden><dislike-button-view-model><button id="hidden-dislike" aria-label="Dislike this video"></button></dislike-button-view-model></div>
  </ytd-watch-metadata>
</ytd-watch-flexy></ytd-app>`;

const home = (stored) => loadContentScript({ script: SCRIPT, css: CSS, url: 'https://www.youtube.com/', html: PAGE, stored });
const settle = () => wait(60);
const attr = (p, name) => p.document.documentElement.hasAttribute(name);

// --- Shorts ---------------------------------------------------------------

test('Shorts: clicking a Short opens it as a regular video', async () => {
  const p = home();
  await settle();
  const ev = p.click('#short-inner');
  assert.ok(ev.defaultPrevented);
  assert.deepEqual(p.nav.at(-1), ['/watch?v=xyzXYZ12345', false]);
});

test('Shorts: Ctrl+click and normal videos are left to the browser', async () => {
  const p = home();
  await settle();
  assert.equal(p.click('#short-link', { ctrlKey: true }).defaultPrevented, false);
  assert.equal(p.click('#video-link').defaultPrevented, false);
  assert.equal(p.nav.length, 0);
});

test('Shorts: with the switch off, clicks pass through', async () => {
  const p = home({ yt_shorts: false });
  await settle();
  assert.equal(p.click('#short-link').defaultPrevented, false);
});

test('Shorts: a direct load of /shorts/<id> is replaced by the watch page', async () => {
  const p = loadContentScript({ script: SCRIPT, url: 'https://www.youtube.com/shorts/abcDEF12345?feature=share', html: '' });
  await settle();
  assert.deepEqual(p.nav[0], ['/watch?v=abcDEF12345', true]);
});

test('Shorts: in-site navigation to a Short is corrected', async () => {
  const p = loadContentScript({ script: SCRIPT, url: 'https://www.youtube.com/feed/subscriptions', html: PAGE });
  await settle();
  p.window.history.pushState(null, '', '/shorts/qqqDEF12345');
  p.document.dispatchEvent(new p.window.Event('yt-navigate-finish'));
  assert.deepEqual(p.nav.at(-1), ['/watch?v=qqqDEF12345', true]);
});

test('Shorts: the side menu shortcut is marked, the others are not', async () => {
  const p = home();
  await settle();
  assert.equal(p.document.getElementById('mg-shorts').getAttribute('data-csn-yt'), 'shorts');
  assert.equal(p.document.getElementById('mg-home').hasAttribute('data-csn-yt'), false);
  assert.equal(p.document.getElementById('mg-subs').hasAttribute('data-csn-yt'), false);
});

// --- Home -------------------------------------------------------------------

test('Home: page and switch attributes are set only on Home', async () => {
  const p = home();
  await settle();
  for (const a of ['data-csn-yt-page-home', 'data-csn-yt-searchhome', 'data-csn-yt-homechips', 'data-csn-yt-homeshorts']) {
    assert.ok(attr(p, a), a);
  }
  const w = loadContentScript({ script: SCRIPT, url: 'https://www.youtube.com/watch?v=abcDEF12345', html: WATCH });
  await settle();
  assert.equal(attr(w, 'data-csn-yt-page-home'), false);
});

test('Home: search-only Home focuses the text field, not the hidden file input', async () => {
  const p = home();
  await settle();
  assert.equal(p.document.activeElement.getAttribute('name'), 'search_query');
});

test('Home: switching search-only Home off removes its attribute', async () => {
  const p = home();
  await settle();
  p.change({ yt_searchhome: false });
  assert.equal(attr(p, 'data-csn-yt-searchhome'), false);
});

test('Home chips: the chip bar is marked, the top bar tab list is not', async () => {
  const p = home({ yt_searchhome: false });
  await settle();
  assert.ok(p.document.querySelector('yt-chip-cloud-renderer').hasAttribute('data-csn-yt-chipbar'));
  assert.equal(p.document.getElementById('masthead-tabs').hasAttribute('data-csn-yt-chipbar'), false);
});

test('Home chips: hidden on Home, back when the switch is off', async () => {
  const p = home({ yt_searchhome: false });
  await settle();
  assert.equal(p.shown('#chips'), false);
  p.change({ yt_homechips: false });
  assert.equal(p.shown('#chips'), true);
});

test('Home Shorts: a shelf titled "Shorts" is hidden, other shelves stay', async () => {
  const p = home({ yt_searchhome: false, yt_shorts: false });
  await settle();
  assert.equal(p.document.getElementById('shelf-shorts').getAttribute('data-csn-yt-shelf'), 'shorts');
  assert.equal(p.shown('#shelf-shorts'), false);
  assert.equal(p.shown('#shelf-news'), true);
  assert.equal(p.shown('#video'), true);
});

test('Home Shorts: switch off brings the shelf back', async () => {
  const p = home({ yt_searchhome: false, yt_shorts: false });
  await settle();
  p.change({ yt_homeshorts: false });
  assert.equal(p.shown('#shelf-shorts'), true);
});

// --- Dislikes ---------------------------------------------------------------

const watch = (stored, votes = { ok: true, dislikes: 522567, likes: 1 }) =>
  loadContentScript({ script: SCRIPT, css: CSS, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', html: WATCH, stored, votes });

test('Dislikes: asks only for the current video ID', async () => {
  const p = watch();
  await wait(100);
  assert.equal(JSON.stringify(p.sent), JSON.stringify([{ type: 'csn-yt-votes', videoId: 'dQw4w9WgXcQ' }]));
});

test('Dislikes: count goes on the visible button, not the player or hidden copies', async () => {
  const p = watch();
  await wait(100);
  const span = p.document.querySelector('#visible-dislike > .csn-yt-dislikes');
  assert.ok(span, 'no count on the visible button');
  assert.equal(span.textContent, '522.6K');
  assert.match(span.title, /522,567 dislikes/);
  assert.equal(p.document.querySelector('#player-dislike .csn-yt-dislikes'), null);
  assert.equal(p.document.querySelector('#hidden-dislike .csn-yt-dislikes'), null);
});

test('Dislikes: the count is plain text, never parsed as HTML', async () => {
  const p = watch(undefined, { ok: true, dislikes: '<img src=x onerror=alert(1)>', likes: 1 });
  await wait(100);
  assert.equal(p.document.querySelector('img'), null);
});

test('Dislikes: switch off sends nothing and shows nothing', async () => {
  const p = watch({ yt_dislikes: false });
  await wait(100);
  assert.equal(p.sent.length, 0);
  assert.equal(p.document.querySelector('.csn-yt-dislikes'), null);
});

test('Dislikes: a malformed video ID is never sent', async () => {
  const p = loadContentScript({ script: SCRIPT, url: 'https://www.youtube.com/watch?v=../../etc', html: WATCH });
  await wait(100);
  assert.equal(p.sent.length, 0);
});
