/*
 * Clean Social Networks: LinkedIn content script.
 *
 * Hides LinkedIn clutter: the "LinkedIn News" module, the "Today's games"
 * module, the Premium upsell card, ad cards in the side columns ("Promoted",
 * "Ad", including ads served in an iframe), and two top bar items: the
 * "Try Premium" link and the "For Business" menu.
 *
 * How it works:
 *  1. LinkedIn changes its class names often, so blocks are found by the text
 *     of their title (Portuguese and English UI), not by class.
 *  2. From the title, the script walks up to the smallest ancestor that also
 *     contains the module's typical content (reader counts, game names, the
 *     Premium trial button). That ancestor is the "card".
 *  3. The card gets data-csn-li="<block>". content.css hides it with
 *     display: none while <html> has data-csn-li-<block>. No node is removed,
 *     so LinkedIn's React tree keeps working.
 *  4. A MutationObserver repeats the search when the feed (an SPA) changes.
 *
 * The strings in RULES are LinkedIn's own UI text, normalized (lower case,
 * no accents), in Portuguese and English. Keep both when editing.
 */
(() => {
  'use strict';

  const ATTR = 'data-csn-li';
  const BLOCKS = ['news', 'games', 'premium', 'ads', 'navpremium', 'business'];
  const storageKey = (block) => `li_${block}`;
  const STORAGE_DEFAULTS = Object.fromEntries(BLOCKS.map((b) => [storageKey(b), true]));
  const root = document.documentElement;

  // Normalize for comparison: no accents, lower case, collapsed spaces.
  const norm = (s) =>
    (s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[‘’ʼ]/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  // ---------------------------------------------------------------------------
  // Block rules
  // ---------------------------------------------------------------------------

  const RULES = {
    news: {
      // Exact module title (the whole text node must match).
      titles: [
        'linkedin noticias',
        'noticias do linkedin',
        'linkedin news',
        'assuntos em alta',
        'top stories',
        'trending now',
      ],
      // The card must contain something typical of the module besides the title.
      marker: /\b(leitores|leitor|readers|reader|exibir mais|ver mais|show more|see more)\b/,
      maxText: 1800,
    },
    games: {
      titles: [
        'jogos de hoje',
        'relaxe com um joguinho', // My Network carousel
        'quebra-cabecas de hoje',
        'jogos',
        "today's puzzles",
        "today's games",
        'puzzles',
        'games',
      ],
      marker: /\b(zip|tango|queens|patches|mini sudoku|pinpoint|crossclimb)\b/,
      maxText: 1500,
    },
    premium: {
      // The Premium upsell has no fixed title; the starting point is any short
      // text that mentions "premium".
      contains: 'premium',
      // The card must have the trial or reactivation button.
      marker:
        /(experiment|teste gratis|testar|reativ|assine|try |try$|reactivate|free trial|gratis|r\$ ?0\b|\$ ?0\b|1 mes\b|1 month\b)/,
      maxText: 320,
    },
    ads: {
      // Ad card in the side columns ("Promoted", with jobs, a company page,
      // etc.). The starting point is the exact label.
      titles: ['promovido', 'promovida', 'patrocinado', 'anuncio', 'publicidade', 'promoted', 'sponsored', 'ad'],
      // Any text works as a marker; what separates the card from the bare
      // label is having enough text plus a link or action button.
      marker: /\S/,
      minText: 40,
      requires: 'a[href], button',
      // Side columns only: sponsored posts inside the feed are left alone.
      sidebarOnly: true,
      maxText: 600,
    },
    // Premium carousels on My Network ("Premium" label over "People hiring
    // for your role", "People interested in services like yours", ...).
    // Shares the Premium upsell switch. Starts from the exact "Premium"
    // label, only on /mynetwork pages, and climbs to the block that also
    // holds the carousel items (enough text and several links or buttons:
    // the header alone has only the arrows and the close button).
    mnpremium: {
      label: 'premium',
      pathPrefix: '/mynetwork',
      marker: /\S/,
      minText: 60,
      minControls: 4,
      maxText: 2500,
    },
    // --- Top bar (global navigation) ---
    navpremium: {
      // "Volte a experimentar o Premium", "Try Premium for $0" and similar.
      contains: 'premium',
      marker:
        /(experiment|testar|reativ|assine|try |try$|reactivate|free trial|gratis|r\$ ?0\b|\$ ?0\b)/,
      navOnly: true,
      maxText: 120,
    },
    business: {
      // The "For Business" menu.
      titles: ['para negocios', 'negocios', 'for business', 'business'],
      marker: /\S/,
      navOnly: true,
      maxText: 60,
    },
  };

  // Exact titles that start a search, split by where they may appear.
  const TITLE_TO_BLOCK = new Map();
  for (const block of ['news', 'games', 'ads']) {
    for (const t of RULES[block].titles) TITLE_TO_BLOCK.set(t, block);
  }
  const NAV_TITLE_TO_BLOCK = new Map(RULES.business.titles.map((t) => [t, 'business']));

  // The global top bar. Only the navpremium and business rules act here.
  const NAV_SEL = 'header, #global-nav, nav';

  // Ads served inside an iframe: the text is out of reach, so the frame is
  // recognized by its attributes.
  const AD_FRAME_RE =
    /tscp-serving|ad-banner|doubleclick|googlesyndication|advert|\bads?\b|an[uú]ncio|publicidade|sponsored|patrocinad/i;

  // Regions where the card rules never act: feed posts, the global header and
  // menu (only the top bar rules act there), text editors and messaging.
  const EXCLUDED =
    'header, nav, #global-nav, [contenteditable="true"], [role="textbox"], ' +
    '[data-urn*="urn:li:activity"], [data-id*="urn:li:activity"], ' +
    '.feed-shared-update-v2, [data-view-name="feed-full-update"], ' +
    '.msg-overlay-container, .msg-overlay-list-bubble, [data-msg-overlay]';

  // Elements that can never be the card (they would be too large).
  const STOP_TAGS = new Set(['HTML', 'BODY', 'MAIN', 'ASIDE']);

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'svg', 'IFRAME']);

  // ---------------------------------------------------------------------------
  // Settings (chrome.storage.sync, keys li_<block>)
  // ---------------------------------------------------------------------------

  function applySettings(settings) {
    for (const b of BLOCKS) {
      if (settings[b] !== false) root.setAttribute(`${ATTR}-${b}`, '');
      else root.removeAttribute(`${ATTR}-${b}`);
    }
  }

  let current = Object.fromEntries(BLOCKS.map((b) => [b, true]));
  // Turn everything on at document_start so modules do not flash on screen;
  // the saved preference arrives right after.
  applySettings(current);

  try {
    chrome.storage.sync.get(STORAGE_DEFAULTS, (stored) => {
      if (chrome.runtime.lastError) return;
      for (const b of BLOCKS) current[b] = stored[storageKey(b)] !== false;
      applySettings(current);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      let touched = false;
      for (const b of BLOCKS) {
        const change = changes[storageKey(b)];
        if (change) {
          current[b] = change.newValue !== false;
          touched = true;
        }
      }
      if (touched) applySettings(current);
    });
  } catch (_) {
    // Extension context invalidated (extension reloaded with the tab open).
  }

  // ---------------------------------------------------------------------------
  // Finding the cards
  // ---------------------------------------------------------------------------

  // Element text with a space between text nodes. React usually renders with
  // no whitespace between tags, and textContent would glue "400 readers" to
  // "Show more" ("readersshow more"), breaking the \b markers.
  // With a limit, gives up (returns null) as soon as the text is too long, so
  // walking up the tree never scans the whole feed.
  function textOf(el, limit = Infinity) {
    const parts = [];
    let size = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (p && SKIP_TAGS.has(p.tagName)) continue;
      parts.push(n.nodeValue);
      size += n.nodeValue.length;
      if (size > limit * 2) return null;
    }
    const t = norm(parts.join(' '));
    return t.length > limit ? null : t;
  }

  // A sibling "counts" if it has text, media or a control; dividers and
  // empty wrappers do not.
  function isMeaningful(el) {
    if (el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName) && el.tagName !== 'IFRAME') return false;
    if (el.tagName === 'IFRAME') return true;
    if (norm(el.textContent).length > 0) return true;
    return !!el.querySelector('iframe, img, video, input, button, a[href]');
  }

  // Walks up through wrappers that only hold the card, so their margins and
  // spacing are hidden too. Stops at <aside>, <main> and <body>.
  function expandWrappers(el) {
    let node = el;
    for (let i = 0; i < 6; i++) {
      const parent = node.parentElement;
      if (!parent || STOP_TAGS.has(parent.tagName)) break;
      if (parent.matches(EXCLUDED)) break;
      let others = 0;
      for (const child of parent.children) {
        if (child !== node && isMeaningful(child)) others++;
      }
      if (others > 0) break;
      node = parent;
    }
    return node;
  }

  // Side column: inside an <aside>, or outside the <main> that holds the feed.
  const inSidebar = (el) => !!el.closest('aside') || !el.closest('main, [role="main"]');

  // Does the element (with its normalized text t) satisfy the block's rule?
  function accepts(rule, el, t, mustContain) {
    if (!rule.marker.test(t)) return false;
    if (mustContain && !t.includes(mustContain)) return false;
    if (rule.minText && t.length < rule.minText) return false;
    if (rule.requires && !el.querySelector(rule.requires)) return false;
    if (rule.minControls && el.querySelectorAll('a[href], button').length < rule.minControls) {
      return false;
    }
    return true;
  }

  // Smallest ancestor (starting at start) that satisfies the rule.
  function findCard(start, rule, mustContain) {
    let node = start;
    for (let i = 0; i < 14 && node; i++) {
      if (STOP_TAGS.has(node.tagName)) return null;
      const t = textOf(node, rule.maxText);
      if (t === null) return null;
      if (accepts(rule, node, t, mustContain)) return node;
      node = node.parentElement;
    }
    return null;
  }

  function mark(el, block) {
    if (!el || el.getAttribute(ATTR) === block) return;
    if (el.closest(`[${ATTR}]`)) return; // already inside a marked card
    // If the new card contains previously marked cards, unmark the inner ones.
    for (const inner of el.querySelectorAll(`[${ATTR}]`)) inner.removeAttribute(ATTR);
    el.setAttribute(ATTR, block);
  }

  // The Premium card often has a headline ("Stand out to recruiters...")
  // next to the button, and the headline does not say "Premium". Climbs from
  // the button's card while the parent only adds a short text, has no heading
  // or form field, and every link in it points to Premium. The profile card
  // around it links to the profile, so the climb stops there.
  function expandPremium(card) {
    let node = card;
    const base = (textOf(card, 1000) || '').length;
    for (let i = 0; i < 3; i++) {
      const parent = node.parentElement;
      if (!parent || STOP_TAGS.has(parent.tagName) || parent.matches(EXCLUDED)) break;
      const t = textOf(parent, RULES.premium.maxText);
      if (t === null || t.length - base > 200) break;
      if (parent.querySelector('h1, h2, h3, h4, h5, h6, input, textarea, select')) break;
      const links = parent.querySelectorAll('a[href]');
      if ([...links].some((a) => !/premium/i.test(a.getAttribute('href')))) break;
      node = parent;
    }
    return node;
  }

  // Top bar item that holds the element: its <li>, or else the link or
  // button, plus wrappers that only hold it.
  function navItem(el) {
    const nav = el.closest(NAV_SEL);
    const li = el.closest('li');
    if (li && nav && nav.contains(li)) return li;
    let node = el.closest('a, button') || el;
    for (let i = 0; i < 4; i++) {
      const parent = node.parentElement;
      if (!parent || parent.matches(`${NAV_SEL}, ul, ol, body`)) break;
      let others = 0;
      for (const child of parent.children) {
        if (child !== node && isMeaningful(child)) others++;
      }
      if (others > 0) break;
      node = parent;
    }
    return node;
  }

  function isAdFrame(frame) {
    const attrs = ['src', 'title', 'name', 'id', 'class', 'aria-label']
      .map((a) => frame.getAttribute(a) || '')
      .join(' ');
    return AD_FRAME_RE.test(attrs);
  }

  const hasAdFrame = (el) => [...el.querySelectorAll('iframe')].some(isAdFrame);

  // Checks that each marked card is still what it was: React may reuse the
  // same node for other content while navigating inside the site.
  function verifyMarked() {
    for (const el of document.querySelectorAll(`[${ATTR}]`)) {
      const block = el.getAttribute(ATTR);
      const rule = RULES[block];
      if (block === 'ads' && inSidebar(el) && hasAdFrame(el)) continue;
      if (block === 'mnpremium' && location.pathname.startsWith(RULES.mnpremium.pathPrefix) &&
          el.querySelector(PREMIUM_BADGE_SEL)) continue;
      const t = rule ? textOf(el, rule.maxText * 1.5) : null;
      let ok = t !== null && accepts(rule, el, t, rule.contains);
      if (ok && rule.titles) ok = rule.titles.some((title) => t.includes(title));
      if (ok && rule.sidebarOnly) ok = inSidebar(el);
      if (ok && rule.navOnly) ok = !!el.closest(NAV_SEL);
      if (ok && rule.label) {
        ok = t.includes(rule.label) && location.pathname.startsWith(rule.pathPrefix);
      }
      if (!ok) el.removeAttribute(ATTR);
    }
  }

  function handleNavText(parent, t) {
    const block = NAV_TITLE_TO_BLOCK.get(t);
    if (block) return mark(navItem(parent), block);
    const rule = RULES.navpremium;
    if (t.length <= rule.maxText && t.includes(rule.contains) && rule.marker.test(t)) {
      mark(navItem(parent), 'navpremium');
    }
  }

  function handleTextNode(textNode) {
    const raw = textNode.nodeValue;
    if (!raw || raw.length < 2 || raw.length > 200) return;
    const t = norm(raw);
    if (!t) return;
    const parent = textNode.parentElement;
    if (!parent) return;

    // Top bar: only the top bar rules apply there.
    if (parent.closest(NAV_SEL)) {
      if (!parent.closest('[contenteditable="true"], [role="textbox"]')) handleNavText(parent, t);
      return;
    }
    if (parent.closest(EXCLUDED)) return;

    // Titles may carry an emoji ("Relaxe com um joguinho" plus a face), so
    // they are also compared with symbols stripped.
    const key = t.replace(/[^\p{L}\p{N}' -]/gu, '').replace(/\s+/g, ' ').trim();

    const mn = RULES.mnpremium;
    if (key === mn.label && location.pathname.startsWith(mn.pathPrefix)) {
      const card = findCard(parent, mn, null);
      if (card) mark(expandWrappers(card), 'mnpremium');
      return;
    }

    const block = TITLE_TO_BLOCK.get(t) || TITLE_TO_BLOCK.get(key);
    if (block) {
      if (RULES[block].sidebarOnly && !inSidebar(parent)) return;
      const card = findCard(parent, RULES[block], null);
      if (card) mark(expandWrappers(card), block);
      return;
    }

    if (t.includes(RULES.premium.contains)) {
      const card = findCard(parent, RULES.premium, RULES.premium.contains);
      if (card) mark(expandWrappers(expandPremium(card)), 'premium');
    }
  }

  // My Network Premium carousels label themselves with a "Premium" badge
  // drawn as an SVG (no text), so they are found by the badge. The small
  // Premium seal next to people's names is a different icon and does not match.
  const PREMIUM_BADGE_SEL = 'svg[id^="premium-badge"], svg[role="img"][aria-label="Premium"]';

  function scanPremiumBadges() {
    const mn = RULES.mnpremium;
    if (!location.pathname.startsWith(mn.pathPrefix)) return;
    for (const badge of document.querySelectorAll(PREMIUM_BADGE_SEL)) {
      if (badge.closest(`[${ATTR}]`) || badge.closest(EXCLUDED)) continue;
      const card = findCard(badge.parentElement, mn, null);
      if (card) mark(expandWrappers(card), 'mnpremium');
    }
  }

  // Ads in an iframe in the side columns: hide the frame's card.
  function scanAdFrames() {
    for (const frame of document.querySelectorAll('iframe')) {
      if (frame.closest(`[${ATTR}]`) || frame.closest(EXCLUDED)) continue;
      if (!inSidebar(frame) || !isAdFrame(frame)) continue;
      mark(expandWrappers(frame), 'ads');
    }
  }

  function scan() {
    if (!document.body) return;
    // Re-assert the <html> attributes in case the site rewrites its own.
    applySettings(current);
    verifyMarked();

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === 1) {
            if (SKIP_TAGS.has(node.tagName) || node.hasAttribute(ATTR)) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_SKIP;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );
    const texts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
    for (const n of texts) handleTextNode(n);
    scanPremiumBadges();
    scanAdFrames();
  }

  // ---------------------------------------------------------------------------
  // Watching the SPA
  // ---------------------------------------------------------------------------

  let timer = null;
  let firstPending = 0;
  function schedule() {
    const now = Date.now();
    if (!firstPending) firstPending = now;
    clearTimeout(timer);
    // Let the DOM settle (150 ms), but never postpone more than 600 ms in a row.
    const wait = now - firstPending > 600 ? 0 : 150;
    timer = setTimeout(() => {
      firstPending = 0;
      scan();
    }, wait);
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'childList' && m.addedNodes.length) return schedule();
      if (m.type === 'characterData') return schedule();
    }
  });

  function start() {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    scan();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }

  // ---------------------------------------------------------------------------
  // Status for the popup
  // ---------------------------------------------------------------------------

  try {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || msg.type !== 'csn-li-status') return;
      const counts = {};
      for (const b of BLOCKS) {
        counts[b] = document.querySelectorAll(`[${ATTR}="${b}"]`).length;
      }
      // My Network Premium carousels share the Premium upsell switch.
      counts.premium += document.querySelectorAll(`[${ATTR}="mnpremium"]`).length;
      sendResponse({ counts, settings: current });
    });
  } catch (_) {
    // No runtime (context invalidated): the popup shows "no answer".
  }

  // Hooks for testing outside the browser (Node + jsdom). No effect on the site.
  if (typeof globalThis.__CSN_TEST__ === 'object') {
    Object.assign(globalThis.__CSN_TEST__, { scan, norm, RULES });
  }
})();
