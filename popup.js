// Clean Social Networks: popup with one tab per site and one switch per feature.
// On = feature active. Preferences live in chrome.storage.sync (keys yt_* and
// li_*); content scripts and the service worker react to them right away.
'use strict';

const DEFAULTS = {
  yt_shorts: true,
  yt_searchhome: true,
  yt_homechips: true,
  yt_homeshorts: true,
  yt_dislikes: true,
  li_news: true,
  li_games: true,
  li_premium: true,
  li_ads: true,
  li_navpremium: true,
  li_business: true,
};
const TABS = ['youtube', 'linkedin'];

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

const tabButtons = document.querySelectorAll('[role="tab"]');

function selectTab(name, focus) {
  for (const btn of tabButtons) {
    const on = btn.dataset.tab === name;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
    if (on && focus) btn.focus();
  }
  for (const panel of document.querySelectorAll('[role="tabpanel"]')) {
    panel.hidden = panel.dataset.panel !== name;
  }
  chrome.storage.local.set({ popupTab: name });
  if (name === 'linkedin') refreshLinkedInStatus();
}

for (const btn of tabButtons) {
  btn.addEventListener('click', () => selectTab(btn.dataset.tab, false));
  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = TABS.indexOf(btn.dataset.tab);
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    selectTab(next, true);
    e.preventDefault();
  });
}

// Opens on the tab of the site in the active browser tab; elsewhere, on the
// last tab used.
function siteOf(url) {
  try {
    const host = new URL(url).hostname;
    if (host === 'www.youtube.com' || host.endsWith('.youtube.com')) return 'youtube';
    if (host === 'www.linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
  } catch (_) {
    // No URL (page we have no access to): fall through.
  }
  return null;
}

let activeTabId = null;

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  activeTabId = tab && tab.id !== undefined ? tab.id : null;
  const site = tab && tab.url ? siteOf(tab.url) : null;
  if (site) return selectTab(site, false);
  chrome.storage.local.get({ popupTab: 'youtube' }, (s) => {
    selectTab(TABS.includes(s.popupTab) ? s.popupTab : 'youtube', false);
  });
});

// ---------------------------------------------------------------------------
// Switches
// ---------------------------------------------------------------------------

const switches = document.querySelectorAll('input[data-key]');

chrome.storage.sync.get(DEFAULTS, (settings) => {
  for (const input of switches) {
    input.checked = settings[input.dataset.key] !== false;
  }
});

for (const input of switches) {
  input.addEventListener('change', () => {
    chrome.storage.sync.set({ [input.dataset.key]: input.checked }, () => {
      if (input.dataset.key.startsWith('li_')) refreshLinkedInStatus();
    });
  });
}

// ---------------------------------------------------------------------------
// LinkedIn: what was found on the active tab
// ---------------------------------------------------------------------------

function refreshLinkedInStatus() {
  const note = document.getElementById('li-note');
  const statuses = document.querySelectorAll('[data-status]');
  const clear = () => {
    note.hidden = false;
    for (const el of statuses) el.textContent = '';
  };
  if (activeTabId === null) return clear();
  chrome.tabs.sendMessage(activeTabId, { type: 'csn-li-status' }, (resp) => {
    if (chrome.runtime.lastError || !resp) return clear();
    note.hidden = true;
    for (const el of statuses) {
      const block = el.dataset.status;
      const n = resp.counts[block] || 0;
      const on = resp.settings[block] !== false;
      if (n === 0) el.textContent = 'Not found on this page.';
      else if (on) el.textContent = `Hidden on this page (${n}).`;
      else el.textContent = `Found on this page (${n}), visible.`;
    }
  });
}
