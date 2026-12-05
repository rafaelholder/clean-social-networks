// Shared helpers: load the extension's scripts into jsdom with a fake chrome API.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

// jsdom does not navigate; a click the extension lets through would log
// "Not implemented: navigation". That is expected, so it is not printed.
function quietConsole() {
  const vc = new VirtualConsole();
  // jsdom 27+ renamed sendTo(console, { omitJSDOMErrors }) to
  // forwardTo(console, { jsdomErrors: 'none' }); support both.
  if (typeof vc.forwardTo === 'function') vc.forwardTo(console, { jsdomErrors: 'none' });
  else vc.sendTo(console, { omitJSDOMErrors: true });
  vc.on('jsdomError', (e) => {
    if (!/Not implemented: navigation/.test(e.message)) console.error(e);
  });
  return vc;
}

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Loads a content script into a page.
 * - html: body markup; css: stylesheet path to inject (so display can be checked)
 * - stored: values chrome.storage.sync returns
 * - votes: response the fake service worker gives to dislike requests
 * Elements are "visible" (non-zero size) unless they or an ancestor carry
 * data-hidden, because jsdom does no layout.
 */
function loadContentScript({ script, css, url, html, stored = {}, votes, lang = 'en' }) {
  const dom = new JSDOM(`<!doctype html><html lang="${lang}"><head></head><body>${html}</body></html>`, {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: quietConsole(),
  });
  const w = dom.window;
  if (css) {
    const style = w.document.createElement('style');
    style.textContent = read(css);
    w.document.head.appendChild(style);
  }
  w.Element.prototype.getBoundingClientRect = function () {
    const hidden = this.closest('[data-hidden]');
    const s = hidden ? 0 : 100;
    return { x: 0, y: 0, left: 0, top: 0, right: s, bottom: s, width: s, height: s };
  };

  const nav = [];
  const sent = [];
  const changeListeners = [];
  let messageListener = null;
  w.chrome = {
    runtime: {
      lastError: null,
      sendMessage: (msg, cb) => {
        sent.push(msg);
        setTimeout(() => cb(votes || { ok: false }), 5);
      },
      onMessage: { addListener: (f) => { messageListener = f; } },
    },
    storage: {
      sync: { get: (defaults, cb) => setTimeout(() => cb({ ...defaults, ...stored })) },
      onChanged: { addListener: (f) => changeListeners.push(f) },
    },
  };
  w.__CSN_TEST__ = { navigate: (u, replace) => nav.push([u, replace]) };
  w.eval(read(script));

  const shown = (sel) => {
    const el = w.document.querySelector(sel);
    if (!el) throw new Error(`no element for ${sel}`);
    for (let e = el; e; e = e.parentElement) {
      if (w.getComputedStyle(e).display === 'none') return false;
    }
    return true;
  };
  const change = (values) => {
    const changes = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { newValue: v }]));
    changeListeners.forEach((f) => f(changes, 'sync'));
  };
  const ask = (msg) => new Promise((resolve) => messageListener(msg, {}, resolve));
  const click = (sel, opts = {}) => {
    const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true, composed: true, button: 0, ...opts });
    w.document.querySelector(sel).dispatchEvent(ev);
    return ev;
  };

  return { window: w, document: w.document, hooks: w.__CSN_TEST__, nav, sent, shown, change, ask, click };
}

module.exports = { ROOT, read, wait, loadContentScript };
