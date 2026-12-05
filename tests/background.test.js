// Service worker (background.js) and the Shorts redirect rule.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, read } = require('./helpers');

// ---------------------------------------------------------------------------
// Redirect rule (rules/youtube-shorts.json)
// ---------------------------------------------------------------------------

test('Shorts rule: redirects /shorts/<id> to /watch?v=<id> and nothing else', () => {
  const [rule] = JSON.parse(read('rules/youtube-shorts.json'));
  const re = new RegExp(rule.condition.regexFilter);
  const sub = (url) => {
    const m = url.match(re);
    return m ? rule.action.redirect.regexSubstitution.split('\\1').join(m[1]) : null;
  };
  assert.equal(sub('https://www.youtube.com/shorts/abcDEF12345'), 'https://www.youtube.com/watch?v=abcDEF12345');
  assert.equal(sub('https://www.youtube.com/shorts/abcDEF12345?feature=share'), 'https://www.youtube.com/watch?v=abcDEF12345');
  assert.equal(sub('https://www.youtube.com/shorts/abc'), null, 'short ID');
  assert.equal(sub('https://www.youtube.com/shorts/abcDEF123456'), null, 'long ID');
  assert.equal(sub('https://www.youtube.com/watch?v=abcDEF12345'), null, 'watch page');
  assert.equal(sub('https://evil.example/shorts/abcDEF12345'), null, 'other host');
  assert.deepEqual(rule.condition.resourceTypes, ['main_frame']);
});

// ---------------------------------------------------------------------------
// Service worker with a fake chrome API and fetch
// ---------------------------------------------------------------------------

const sync = {};
const session = {};
const listeners = {};
let rulesetCall = null;
let fetches = [];
let fetchImpl = null;

globalThis.chrome = {
  runtime: {
    id: 'ext',
    onInstalled: { addListener: (f) => { listeners.installed = f; } },
    onStartup: { addListener: (f) => { listeners.startup = f; } },
    onMessage: { addListener: (f) => { listeners.message = f; } },
  },
  storage: {
    sync: { get: async (d) => ({ ...d, ...sync }) },
    session: {
      get: async (k) => (k === null ? { ...session } : k in session ? { [k]: session[k] } : {}),
      set: async (o) => Object.assign(session, o),
      remove: async (ks) => ks.forEach((k) => delete session[k]),
    },
    onChanged: { addListener: (f) => { listeners.changed = f; } },
  },
  declarativeNetRequest: { updateEnabledRulesets: async (o) => { rulesetCall = o; } },
};
globalThis.fetch = async (url, opts) => {
  fetches.push({ url, opts });
  return fetchImpl(url, opts);
};
globalThis.__CSN_TEST__ = {};
require(path.join(ROOT, 'background.js'));
const hooks = globalThis.__CSN_TEST__;

const YT = { id: 'ext', url: 'https://www.youtube.com/watch?v=abcDEF12345' };
const ask = (msg, sender = YT) =>
  new Promise((resolve) => {
    const keepOpen = listeners.message(msg, sender, resolve);
    if (keepOpen !== true) setTimeout(() => resolve('__no_async_answer__'), 20);
  });
const okApi = (dislikes = 1234) => async () => ({
  ok: true,
  json: async () => ({ id: 'x', likes: 1000, dislikes, rating: 4.5, viewCount: 9 }),
});

test.beforeEach(() => {
  for (const k of Object.keys(sync)) delete sync[k];
  for (const k of Object.keys(session)) delete session[k];
  fetches = [];
  fetchImpl = okApi();
});

test('rulesets follow the Shorts switch', async () => {
  sync.yt_shorts = false;
  await hooks.syncRulesets();
  assert.deepEqual(rulesetCall, { enableRulesetIds: [], disableRulesetIds: ['yt_shorts'] });
  sync.yt_shorts = true;
  await hooks.syncRulesets();
  assert.deepEqual(rulesetCall, { enableRulesetIds: ['yt_shorts'], disableRulesetIds: [] });
});

test('votes: fetches the right URL without cookies or referrer', async () => {
  const r = await ask({ type: 'csn-yt-votes', videoId: 'abcDEF12345' });
  assert.deepEqual(r, { ok: true, dislikes: 1234, likes: 1000 });
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].url, 'https://returnyoutubedislikeapi.com/votes?videoId=abcDEF12345');
  assert.equal(fetches[0].opts.credentials, 'omit');
  assert.equal(fetches[0].opts.referrerPolicy, 'no-referrer');
});

test('votes: second request comes from the cache, which keeps only numbers', async () => {
  await ask({ type: 'csn-yt-votes', videoId: 'abcDEF12345' });
  await ask({ type: 'csn-yt-votes', videoId: 'abcDEF12345' });
  assert.equal(fetches.length, 1);
  assert.deepEqual(session['votes:abcDEF12345'].v, { dislikes: 1234, likes: 1000 });
});

test('votes: invalid video IDs never reach the network', async () => {
  for (const videoId of ['../../etc', 'abc', 'abcDEF12345?x=1', '<script>', '', undefined]) {
    const r = await ask({ type: 'csn-yt-votes', videoId });
    assert.equal(r.ok, false, `accepted ${videoId}`);
  }
  assert.equal(fetches.length, 0);
});

test('votes: requests from other extensions or other sites are refused', async () => {
  assert.equal((await ask({ type: 'csn-yt-votes', videoId: 'abcDEF12345' }, { id: 'other', url: YT.url })).ok, false);
  assert.equal((await ask({ type: 'csn-yt-votes', videoId: 'abcDEF12345' }, { id: 'ext', url: 'https://evil.example/' })).ok, false);
  assert.equal((await ask({ type: 'csn-yt-votes', videoId: 'abcDEF12345' }, { id: 'ext' })).ok, false);
  assert.equal(fetches.length, 0);
});

test('votes: nothing is sent while the dislike switch is off', async () => {
  sync.yt_dislikes = false;
  const r = await ask({ type: 'csn-yt-votes', videoId: 'abcDEF12345' });
  assert.equal(r.ok, false);
  assert.equal(fetches.length, 0);
});

test('votes: non-numeric or malformed answers are rejected', async () => {
  for (const body of [{ dislikes: '<img src=x onerror=alert(1)>' }, { dislikes: -1 }, { dislikes: Infinity }, {}, null]) {
    fetchImpl = async () => ({ ok: true, json: async () => body });
    const r = await ask({ type: 'csn-yt-votes', videoId: 'zzzDEF12345' });
    assert.equal(r.ok, false, `accepted ${JSON.stringify(body)}`);
  }
});

test('votes: HTTP errors are reported, not thrown', async () => {
  fetchImpl = async () => ({ ok: false, status: 429 });
  const r = await ask({ type: 'csn-yt-votes', videoId: 'xxxDEF12345' });
  assert.equal(r.ok, false);
  assert.match(r.error, /429/);
});

test('unrelated messages get no answer', async () => {
  assert.equal(await ask({ type: 'something-else' }), '__no_async_answer__');
});
