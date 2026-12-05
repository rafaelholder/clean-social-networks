/*
 * Clean Social Networks: YouTube content script.
 *
 * Features, each with a switch in the popup (storage keys yt_<feature>):
 *  shorts   - Shorts open as regular videos (/watch?v=<id>) and Shorts
 *             shelves, tabs and shortcuts disappear.
 *  searchhome - On Home (youtube.com/) the feed is replaced by the search bar,
 *             centered in the content area. The top bar and the side menu
 *             (Subscriptions and the rest) stay; other pages are untouched.
 *  homechips - Hides the topic chip bar ("All, Gaming, Music...") on Home.
 *  homeshorts - Hides Shorts shelves and cards on Home, on its own, so it
 *             works even with the shorts switch off.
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

  const FEATURES = ['shorts', 'searchhome', 'homechips', 'homeshorts', 'dislikes'];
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
  // Width taken by the side menu on the left, so the CSS can center the
  // search box in the space to its right. The full menu counts only when it
  // is docked (guide-persistent-and-visible); opened as an overlay it floats
  // over the page and the box should not jump.
  let lastContentLeft = -1;
  function updateContentLeft() {
    const app = document.querySelector('ytd-app');
    const parts = [];
    if (app && app.hasAttribute('guide-persistent-and-visible')) {
      parts.push(document.querySelector('tp-yt-app-drawer#guide #contentContainer'));
    }
    parts.push(document.querySelector('ytd-mini-guide-renderer'));
    let left = 0;
    for (const el of parts) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > 0 && r.left >= -1) left = Math.max(left, r.right);
    }
    left = Math.round(left);
    if (left !== lastContentLeft) {
      lastContentLeft = left;
      root.style.setProperty('--csn-yt-content-left', `${left}px`);
    }
  }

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

  // Shelves titled "Shorts" (Home, Subscriptions, search). The CSS also
  // matches YouTube's Shorts components by name; the title is the fallback
  // for markup changes. Marked always: the CSS decides by switch and page.
  const SHELF_ATTR = `${ATTR}-shelf`;
  const SHELF_SEL =
    'ytd-rich-section-renderer, ytd-reel-shelf-renderer, ytd-rich-shelf-renderer, ' +
    'grid-shelf-view-model, ytd-shelf-renderer';
  const SHELF_TITLE_SEL = 'h2, #title, #title-text, [role="heading"]';

  function isShortsShelf(el) {
    for (const h of el.querySelectorAll(SHELF_TITLE_SEL)) {
      if (norm(h.textContent) === 'shorts') return true;
    }
    return false;
  }

  function markShortsShelves() {
    for (const el of document.querySelectorAll(`[${SHELF_ATTR}]`)) {
      if (!isShortsShelf(el)) el.removeAttribute(SHELF_ATTR); // reused node
    }
    for (const el of document.querySelectorAll(SHELF_SEL)) {
      if (el.hasAttribute(SHELF_ATTR) || el.parentElement.closest(`[${SHELF_ATTR}]`)) continue;
      if (isShortsShelf(el)) el.setAttribute(SHELF_ATTR, 'shorts');
    }
  }

  // Topic chip bar on Home, found by role whatever component YouTube uses:
  // a tab list (or chip selector) outside the top bar and the side menu.
  // The CSS hides it only on Home with the homechips switch on.
  const CHIPBAR_ATTR = `${ATTR}-chipbar`;
  const CHIPBAR_CONTAINER_SEL =
    'ytd-feed-filter-chip-bar-renderer, chip-bar-view-model, yt-chip-cloud-renderer';

  function markHomeChips() {
    for (const list of document.querySelectorAll('[role="tablist"], iron-selector#chips')) {
      if (list.closest(`[${CHIPBAR_ATTR}]`)) continue;
      if (list.closest('ytd-masthead, tp-yt-app-drawer, ytd-mini-guide-renderer, ytd-popup-container')) continue;
      if (list.children.length < 2) continue;
      const bar = list.closest(CHIPBAR_CONTAINER_SEL) || list;
      bar.setAttribute(CHIPBAR_ATTR, '');
    }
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

  // The watch page has more than one dislike button: one in the player's
  // quick actions (hidden most of the time), the one under the video, and
  // hidden copies of it for other layouts. The count goes on the visible one
  // under the video.
  const DISLIKE_BTN_SEL =
    'dislike-button-view-model button, #segmented-dislike-button button, ' +
    'ytd-toggle-button-renderer#dislike-button button';
  const PLAYER_SEL = '#movie_player, yt-player-quick-action-buttons, .html5-video-player';

  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  function findDislikeButton() {
    let candidates = [...document.querySelectorAll(DISLIKE_BTN_SEL)];
    if (!candidates.length) {
      // Fallback by accessible name (Portuguese and English UI).
      candidates = [...document.querySelectorAll('button[aria-label]')].filter((b) =>
        /\b(nao gostei|dislike)\b/.test(norm(b.getAttribute('aria-label')))
      );
    }
    candidates = candidates.filter((b) => !b.closest(PLAYER_SEL));
    return candidates.find(isVisible) || null;
  }

  // The button under the video may still be laid out when the count arrives;
  // retry a few times instead of waiting for the next page change.
  let renderRetries = 0;
  function retryRender() {
    if (renderRetries >= 10) return;
    renderRetries++;
    setTimeout(() => {
      if (currentText !== null) renderDislikes();
    }, 500);
  }

  function removeDislikes() {
    for (const s of document.querySelectorAll(`.${DISLIKE_CLASS}`)) s.remove();
  }

  function renderDislikes() {
    if (currentText === null) return;
    const btn = findDislikeButton();
    if (!btn) return retryRender();
    renderRetries = 0;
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
      renderRetries = 0;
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
    if (settings.shorts || settings.homeshorts) markShortsShelves();
    if (settings.homechips && isHomePath(location.pathname)) markHomeChips();
    if (settings.searchhome && isHomePath(location.pathname)) {
      observeGuide();
      updateContentLeft();
    }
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
  window.addEventListener('resize', () => schedule());

  // Opening or closing the side menu changes attributes on <ytd-app>, not
  // the node tree, so the main observer would not see it.
  const guideObserver = new MutationObserver(() => schedule());
  let guideObserved = false;
  function observeGuide() {
    const app = document.querySelector('ytd-app');
    if (guideObserved || !app) return;
    guideObserver.observe(app, {
      attributes: true,
      attributeFilter: ['guide-persistent-and-visible', 'mini-guide-visible'],
    });
    guideObserved = true;
  }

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
