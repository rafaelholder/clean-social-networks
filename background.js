// Clean Social Networks: service worker (YouTube features only; LinkedIn
// runs entirely in its content script).
//
// 1. Turns the redirect ruleset (declarativeNetRequest) on and off to match
//    the popup switch:
//      rules/youtube-shorts.json  /shorts/<id>  ->  /watch?v=<id>  (direct load)
// 2. Fetches the dislike count from the public Return YouTube Dislike API.
//    The request is made here, not in the content script, so the YouTube page
//    takes no part in it; only the video ID leaves the browser.
'use strict';

const DEFAULTS = { yt_shorts: true, yt_dislikes: true };
const RULESET_FOR_KEY = { yt_shorts: 'yt_shorts' };
const RYD_URL = 'https://returnyoutubedislikeapi.com/votes?videoId=';
const CACHE_TTL_MS = 5 * 60 * 1000; // short cache: 5 minutes
const FETCH_TIMEOUT_MS = 8000;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

// ---------------------------------------------------------------------------
// Redirect rulesets
// ---------------------------------------------------------------------------

async function syncRulesets() {
  const s = await chrome.storage.sync.get(DEFAULTS);
  const enableRulesetIds = [];
  const disableRulesetIds = [];
  for (const [key, ruleset] of Object.entries(RULESET_FOR_KEY)) {
    (s[key] !== false ? enableRulesetIds : disableRulesetIds).push(ruleset);
  }
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds,
    disableRulesetIds,
  });
}

chrome.runtime.onInstalled.addListener(() => { syncRulesets(); });
chrome.runtime.onStartup.addListener(() => { syncRulesets(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && Object.keys(RULESET_FOR_KEY).some((k) => changes[k])) syncRulesets();
});

// ---------------------------------------------------------------------------
// Dislike count (Return YouTube Dislike)
// ---------------------------------------------------------------------------

const isCount = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;

async function getVotes(videoId) {
  const key = `votes:${videoId}`;
  const now = Date.now();

  // Cache in storage.session: cleared when the browser closes, and survives
  // the service worker being stopped between pages.
  const cached = (await chrome.storage.session.get(key))[key];
  if (cached && now - cached.t < CACHE_TTL_MS) return cached.v;

  const res = await fetch(RYD_URL + encodeURIComponent(videoId), {
    method: 'GET',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data || !isCount(data.dislikes)) throw new Error('unexpected response');

  // Keep only the numbers; nothing else from the response is used.
  const v = { dislikes: data.dislikes, likes: isCount(data.likes) ? data.likes : null };
  await chrome.storage.session.set({ [key]: { t: now, v } });
  pruneCache(now);
  return v;
}

let lastPrune = 0;
async function pruneCache(now) {
  if (now - lastPrune < CACHE_TTL_MS) return;
  lastPrune = now;
  const all = await chrome.storage.session.get(null);
  const old = Object.keys(all).filter(
    (k) => k.startsWith('votes:') && now - all[k].t >= CACHE_TTL_MS
  );
  if (old.length) await chrome.storage.session.remove(old);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'csn-yt-votes') return;
  // Only accept requests from our own content script on YouTube.
  if (sender.id !== chrome.runtime.id || !sender.url || !sender.url.startsWith('https://www.youtube.com/')) {
    sendResponse({ ok: false, error: 'sender rejected' });
    return;
  }
  if (!VIDEO_ID_RE.test(msg.videoId || '')) {
    sendResponse({ ok: false, error: 'invalid ID' });
    return;
  }
  (async () => {
    const s = await chrome.storage.sync.get({ yt_dislikes: DEFAULTS.yt_dislikes });
    if (s.yt_dislikes === false) return { ok: false, error: 'disabled' };
    const v = await getVotes(msg.videoId);
    return { ok: true, dislikes: v.dislikes, likes: v.likes };
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err && err.message) }));
  return true; // async response
});

// Hooks for testing outside the browser (Node). No effect on the extension.
if (typeof globalThis.__CSN_TEST__ === 'object') {
  Object.assign(globalThis.__CSN_TEST__, { syncRulesets, getVotes });
}
