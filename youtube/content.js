/*
 * Clean Social Networks: YouTube content script.
 *
 * Three features, each with a switch in the popup (storage keys yt_<feature>):
 *  shorts   - Shorts open as regular videos (/watch?v=<id>) and Shorts
 *             shelves, tabs and shortcuts disappear.
 *  searchhome - Home (youtube.com/) shows only the search bar, centered on an
 *             empty page. Everything else on Home (feed, side menu, logo,
 *             top bar buttons) is hidden; other pages are untouched.
 *  dislikes - Shows the dislike count next to the button, with data from
 *             Return YouTube Dislike (requests are made by background.js).
 *
 * Direct loads of /shorts/ URLs are handled by the declarativeNetRequest
 * rule (rules/youtube-shorts.json). This script handles what happens inside
 * YouTube's SPA, which changes pages without reloading: link clicks, the
 * yt-navigate-* events and a MutationObserver.
 */
(() => {
  'use strict';

  const FEATURES = ['shorts', 'searchhome', 'dislikes'];
  const storageKey = (feature) => `yt_${feature}`;
  const STORAGE_DEFAULTS = Object.fromEntries(FEATURES.map((f) => [storageKey(f), true]));
  const ATTR = 'data-csn-yt';
  const DISLIKE_CLASS = 'csn-yt-dislikes';
  const PAGE_HOME_ATTR = `${ATTR}-page-home`; // on <html> while Home is shown
  // The text field only: yt-searchbox also holds a hidden file input (image
  // search), which must not get the focus.
  const SEARCH_INPUT_SEL =
    'input[name="search_query"], yt-searchbox input.yt-searchbox-input, ytd-searchbox input#search';
  const SHORTS_RE = /^\/shorts\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/;
  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  const root = document.documentElement;
  const TEST = typeof globalThis.__CSN_TEST__ === 'object' ? globalThis.__CSN_TEST__ : null;

  let settings = Object.fromEntries(FEATURES.map((f) => [f, true]));
  let loaded = false;

  const norm = (s) =>
    (s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  // Navigation. In tests, the hook replaces location with a log.
  function go(url, replace) {
    if (TEST && TEST.navigate) return TEST.navigate(url, replace);
    if (replace) location.replace(url);
    else location.assign(url);
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  const isHomePath = (pathname) => pathname === '/';

  // Feature switches, plus whether the current page is Home (the search-only
  // Home CSS needs both).
  function applyAttrs(pathname = location.pathname) {
    for (const f of FEATURES) {
      if (settings[f] !== false) root.setAttribute(`${ATTR}-${f}`, '');
      else root.removeAttribute(`${ATTR}-${f}`);
    }
    if (isHomePath(pathname)) root.setAttribute(PAGE_HOME_ATTR, '');
    else root.removeAttribute(PAGE_HOME_ATTR);
  }

  // Hide Shorts shelves and the Home feed from document_start so they do not
  // flash.
  applyAttrs();

  try {
    chrome.storage.sync.get(STORAGE_DEFAULTS, (stored) => {
      if (chrome.runtime.lastError) return;
      for (const f of FEATURES) settings[f] = stored[storageKey(f)] !== false;
      loaded = true;
      applyAttrs();
      checkLocation();
      tick();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      let touched = false;
      for (const f of FEATURES) {
        const change = changes[storageKey(f)];
        if (change) {
          settings[f] = change.newValue !== false;
          touched = true;
        }
      }
      if (touched) {
        applyAttrs();
        tick();
      }
    });
  } catch (_) {
    // Extension context invalidated (extension reloaded with the tab open).
  }

  // ---------------------------------------------------------------------------
  // Shorts URLs
  // ---------------------------------------------------------------------------

  function shortsToWatch(u) {
    const m = u.pathname.match(SHORTS_RE);
    return m ? `/watch?v=${m[1]}` : null;
  }

  // Checks the current page. Uses replace so that Back does not land again on
  // an address that redirects (which would trap the user).
  function checkLocation() {
    if (!loaded || !settings.shorts) return;
    const w = shortsToWatch(new URL(location.href));
    if (w) go(w, true);
  }

  // ---------------------------------------------------------------------------
  // Search-only Home
  // ---------------------------------------------------------------------------

  // Puts the cursor in the search bar once per arrival on Home, like a search
  // engine start page.
  let focusedThisVisit = false;
  function focusSearchOnHome() {
    if (!settings.searchhome || !isHomePath(location.pathname)) {
      focusedThisVisit = false;
      return;
    }
    if (focusedThisVisit) return;
    const input = document.querySelector(SEARCH_INPUT_SEL);
    if (!input) return; // not rendered yet; the next tick tries again
    const active = document.activeElement;
    if (active && active !== document.body && active !== root) {
      focusedThisVisit = true; // the user is already typing somewhere else
      return;
    }
    input.focus({ preventScroll: true });
    focusedThisVisit = true;
  }

  // Intercepts the click before YouTube does (capture phase on window).
  // Ctrl/Shift/middle clicks stay with the browser: the new tab is a direct
  // load and goes through the declarativeNetRequest rules.
  function onClick(e) {
    if (!loaded || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const a = path.find((n) => n && n.tagName === 'A' && n.hasAttribute && n.hasAttribute('href')) ||
      (e.target && e.target.closest && e.target.closest('a[href]'));
    if (!a) return;
    let u;
    try {
      u = new URL(a.getAttribute('href'), location.href);
    } catch (_) {
      return;
    }
    if (u.origin !== location.origin || !settings.shorts) return;

    const w = shortsToWatch(u);
    if (w) {
      e.preventDefault();
      e.stopImmediatePropagation();
      go(w, false);
    }
  }
  window.addEventListener('click', onClick, true);

  // ---------------------------------------------------------------------------
  // Shorts: entries marked by text (the CSS covers the rest)
  // ---------------------------------------------------------------------------

  const SHORTS_ENTRY_SEL =
    'yt-chip-cloud-chip-renderer, chip-view-model, ytd-guide-entry-renderer, ' +
    'ytd-mini-guide-entry-renderer, yt-tab-shape, tp-yt-paper-tab, ytd-pivot-bar-item-renderer';

  // Side menu entries repeat the label in a tooltip ("Shorts Shorts") and
  // carry it on the inner link, so both the text and the link are checked.
  const SHORTS_LINK_SEL = 'a[title="Shorts"], a[aria-label="Shorts"], a[href="/shorts/"]';

  function isShortsEntry(el) {
    return (
      /^shorts( shorts)*$/.test(norm(el.textContent)) ||
      el.getAttribute('tab-title') === 'Shorts' ||
      el.getAttribute('aria-label') === 'Shorts' ||
      !!el.querySelector(SHORTS_LINK_SEL)
    );
  }

  function markShortsEntries() {
    for (const el of document.querySelectorAll(`[${ATTR}="shorts"]`)) {
      if (!isShortsEntry(el)) el.removeAttribute(ATTR); // reused node
    }
    for (const el of document.querySelectorAll(SHORTS_ENTRY_SEL)) {
      if (!el.hasAttribute(ATTR) && isShortsEntry(el)) el.setAttribute(ATTR, 'shorts');
    }
  }

  // ---------------------------------------------------------------------------
  // Dislike count
  // ---------------------------------------------------------------------------

  let currentVideo = null;
  let currentText = null;
  let currentTitle = '';

  function videoIdFromUrl() {
    if (location.pathname !== '/watch') return null;
    const v = new URLSearchParams(location.search).get('v');
    return v && VIDEO_ID_RE.test(v) ? v : null;
  }

  // Numbers follow the page language (YouTube sets <html lang>).
  const pageLang = () => root.getAttribute('lang') || 'en';

  function formatCount(n) {
    try {
      return new Intl.NumberFormat(pageLang(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
    } catch (_) {
      return String(n);
    }
  }

  function findDislikeButton() {
    const scope = document.querySelector('ytd-watch-metadata, ytd-watch-flexy') || document;
    const direct = scope.querySelector(
      'dislike-button-view-model button, #segmented-dislike-button button, ' +
        'ytd-toggle-button-renderer#dislike-button button'
    );
    if (direct) return direct;
    // Fallback by accessible name (Portuguese and English UI).
    for (const b of scope.querySelectorAll('button[aria-label]')) {
      if (/\b(nao gostei|dislike)\b/.test(norm(b.getAttribute('aria-label')))) return b;
    }
    return null;
  }

  function removeDislikes() {
    for (const s of document.querySelectorAll(`.${DISLIKE_CLASS}`)) s.remove();
  }

  function renderDislikes() {
    const btn = findDislikeButton();
    if (!btn || currentText === null) return;
    // Remove a count left behind on another button (page re-render).
    for (const s of document.querySelectorAll(`.${DISLIKE_CLASS}`)) {
      if (s.parentElement !== btn) s.remove();
    }
    let span = btn.querySelector(`:scope > .${DISLIKE_CLASS}`);
    if (!span) {
      span = document.createElement('span');
      span.className = DISLIKE_CLASS;
      btn.appendChild(span);
    }
    // textContent, never innerHTML: the number comes from a third-party service.
    if (span.textContent !== currentText) span.textContent = currentText;
    if (span.title !== currentTitle) span.title = currentTitle;
  }

  function requestVotes(id) {
    try {
      chrome.runtime.sendMessage({ type: 'csn-yt-votes', videoId: id }, (resp) => {
        if (chrome.runtime.lastError || id !== currentVideo) return;
        if (resp && resp.ok) {
          currentText = formatCount(resp.dislikes);
          currentTitle =
            `${resp.dislikes.toLocaleString(pageLang())} dislikes ` +
            '(estimate from Return YouTube Dislike)';
          renderDislikes();
        }
      });
    } catch (_) {
      // Context invalidated: no count until the tab is reloaded.
    }
  }

  function updateDislikes() {
    const id = settings.dislikes ? videoIdFromUrl() : null;
    if (!id) {
      if (currentVideo !== null || document.querySelector(`.${DISLIKE_CLASS}`)) removeDislikes();
      currentVideo = null;
      currentText = null;
      return;
    }
    if (id !== currentVideo) {
      currentVideo = id;
      currentText = null;
      removeDislikes();
      requestVotes(id);
      return;
    }
    renderDislikes();
  }

  // ---------------------------------------------------------------------------
  // Loop: SPA events and MutationObserver
  // ---------------------------------------------------------------------------

  let lastHref = location.href;

  function tick() {
    if (!loaded) return;
    if (location.href !== lastHref) {
      lastHref = location.href;
      checkLocation();
    }
    applyAttrs();
    if (settings.shorts) markShortsEntries();
    focusSearchOnHome();
    updateDislikes();
  }

  let timer = null;
  let firstPending = 0;
  function schedule() {
    const now = Date.now();
    if (!firstPending) firstPending = now;
    clearTimeout(timer);
    // Batch changes (150 ms), but never postpone more than 500 ms in a row.
    const wait = now - firstPending > 500 ? 0 : 150;
    timer = setTimeout(() => {
      firstPending = 0;
      tick();
    }, wait);
  }

  document.addEventListener('yt-navigate-start', (e) => {
    checkLocation();
    // Heading to Home: switch to the search-only layout before the feed
    // renders, so it does not flash.
    try {
      const url = e && e.detail && e.detail.url;
      if (url && isHomePath(new URL(url, location.href).pathname)) applyAttrs('/');
    } catch (_) {
      // No usable URL in the event: the finish event handles it.
    }
  });
  document.addEventListener('yt-navigate-finish', () => {
    lastHref = location.href;
    checkLocation();
    tick();
  });
  window.addEventListener('popstate', () => schedule());

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.addedNodes.length) return schedule();
    }
  });

  function start() {
    observer.observe(document.documentElement, { childList: true, subtree: true });
    tick();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }

  if (TEST) {
    Object.assign(TEST, {
      tick,
      checkLocation,
      shortsToWatch,
      formatCount,
      get settings() { return settings; },
    });
  }
})();
