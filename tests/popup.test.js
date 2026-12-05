// Popup (popup.html + popup.js) with a fake chrome API.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { read, wait } = require('./helpers');

const HTML = read('popup.html').replace(/<script[^>]*><\/script>/, '');
const JS = read('popup.js');

function popup({ url, stored = {}, local = {}, status }) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const sync = { ...stored };
  const loc = { ...local };
  const sent = [];
  w.chrome = {
    runtime: { lastError: null },
    storage: {
      sync: {
        get: (d, cb) => setTimeout(() => cb({ ...d, ...sync })),
        set: (o, cb) => { Object.assign(sync, o); if (cb) setTimeout(cb); },
      },
      local: {
        get: (d, cb) => setTimeout(() => cb({ ...d, ...loc })),
        set: (o) => Object.assign(loc, o),
      },
    },
    tabs: {
      query: (_q, cb) => setTimeout(() => cb([{ id: 7, url }])),
      sendMessage: (id, msg, cb) => {
        sent.push([id, msg.type]);
        setTimeout(() => {
          w.chrome.runtime.lastError = status ? null : { message: 'no receiver' };
          cb(status);
          w.chrome.runtime.lastError = null;
        });
      },
    },
  };
  w.eval(JS);
  const d = w.document;
  return {
    w, d, sync, loc, sent,
    selected: (name) => d.querySelector(`[data-tab="${name}"]`).getAttribute('aria-selected') === 'true',
    visible: (name) => !d.querySelector(`[data-panel="${name}"]`).hidden,
    status: (block) => d.querySelector(`[data-status="${block}"]`).textContent,
  };
}

const LI_STATUS = {
  counts: { news: 1, games: 1, premium: 0, ads: 2, navpremium: 1, business: 1 },
  settings: { news: true, games: false, premium: true, ads: true, navpremium: true, business: true },
};

test('opens on the tab of the current site', async () => {
  const li = popup({ url: 'https://www.linkedin.com/feed/', status: LI_STATUS });
  const yt = popup({ url: 'https://www.youtube.com/watch?v=abcDEF12345', local: { popupTab: 'linkedin' } });
  await wait(50);
  assert.ok(li.selected('linkedin') && li.visible('linkedin') && !li.visible('youtube'));
  assert.ok(yt.selected('youtube') && yt.visible('youtube'));
});

test('elsewhere, opens on the last tab used, defaulting to YouTube', async () => {
  const last = popup({ url: 'https://example.com/', local: { popupTab: 'linkedin' } });
  const none = popup({ url: undefined });
  await wait(50);
  assert.ok(last.selected('linkedin'));
  assert.ok(none.selected('youtube'));
});

test('tabs switch by click and by arrow keys, and the choice is remembered', async () => {
  const p = popup({ url: 'https://example.com/' });
  await wait(50);
  p.d.querySelector('[data-tab="linkedin"]').click();
  assert.ok(p.selected('linkedin') && !p.visible('youtube'));
  assert.equal(p.loc.popupTab, 'linkedin');
  p.d.querySelector('[data-tab="linkedin"]').dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.ok(p.selected('youtube'));
});

test('every switch starts on and writes its own key', async () => {
  const p = popup({ url: undefined });
  await wait(50);
  const inputs = [...p.d.querySelectorAll('input[data-key]')];
  assert.ok(inputs.length >= 11);
  assert.ok(inputs.every((i) => i.checked));
  for (const input of inputs) {
    input.checked = false;
    input.dispatchEvent(new p.w.Event('change'));
    assert.equal(p.sync[input.dataset.key], false, input.dataset.key);
  }
});

test('saved switches are shown as saved', async () => {
  const p = popup({ url: undefined, stored: { yt_dislikes: false, li_games: false } });
  await wait(50);
  assert.equal(p.d.querySelector('[data-key="yt_dislikes"]').checked, false);
  assert.equal(p.d.querySelector('[data-key="li_games"]').checked, false);
  assert.equal(p.d.querySelector('[data-key="yt_shorts"]').checked, true);
});

test('LinkedIn status lines describe what the page reported', async () => {
  const p = popup({ url: 'https://www.linkedin.com/feed/', status: LI_STATUS });
  await wait(80);
  assert.ok(p.sent.some(([id, type]) => id === 7 && type === 'csn-li-status'));
  assert.equal(p.status('news'), 'Hidden on this page (1).');
  assert.equal(p.status('games'), 'Found on this page (1), visible.');
  assert.equal(p.status('premium'), 'Not found on this page.');
  assert.equal(p.status('ads'), 'Hidden on this page (2).');
});

test('a page that does not answer shows the hint instead of statuses', async () => {
  const p = popup({ url: 'https://example.com/', local: { popupTab: 'linkedin' } });
  await wait(80);
  assert.equal(p.d.getElementById('li-note').hidden, false);
});
