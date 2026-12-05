// Static security and consistency checks on the extension's own files.
// They fail when a change widens permissions, adds remote code or HTML
// injection, leaks a secret, or leaves switches out of sync.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, read } = require('./helpers');

const manifest = JSON.parse(read('manifest.json'));
const SOURCES = ['background.js', 'popup.js', 'youtube/content.js', 'linkedin/content.js'];
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

// Text files of the extension and repo (no node_modules, dist or binaries).
function textFiles(dir = ROOT, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '_metadata', '.git'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) textFiles(full, out);
    else if (/\.(js|json|css|html|md|yml|yaml)$/.test(entry.name) || entry.name === '.gitignore') out.push(full);
  }
  return out;
}

// Strips comments so documentation in them does not trigger the checks.
const code = (rel) => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// --- Manifest ---------------------------------------------------------------

test('manifest: Manifest V3 with exactly the expected permissions', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['declarativeNetRequest', 'storage']);
  assert.deepEqual([...manifest.host_permissions].sort(), [
    'https://returnyoutubedislikeapi.com/*',
    'https://www.youtube.com/*',
  ]);
});

test('manifest: content scripts run only on YouTube and LinkedIn, top frame only', () => {
  const matches = manifest.content_scripts.flatMap((c) => c.matches).sort();
  assert.deepEqual(matches, ['https://www.linkedin.com/*', 'https://www.youtube.com/*']);
  for (const c of manifest.content_scripts) assert.equal(c.all_frames, false);
});

test('manifest: no exposed resources, external messaging or relaxed CSP', () => {
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.externally_connectable, undefined);
  assert.equal(manifest.content_security_policy, undefined);
});

test('manifest: every referenced file exists', () => {
  const refs = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.declarative_net_request.rule_resources.map((r) => r.path),
    ...manifest.content_scripts.flatMap((c) => [...c.js, ...(c.css || [])]),
  ];
  for (const ref of refs) assert.ok(exists(ref), `missing ${ref}`);
});

// --- Code -------------------------------------------------------------------

test('code: no remote code or string evaluation', () => {
  for (const f of SOURCES) {
    const src = code(f);
    assert.doesNotMatch(src, /\beval\s*\(/, `${f}: eval`);
    assert.doesNotMatch(src, /new\s+Function\s*\(/, `${f}: new Function`);
    assert.doesNotMatch(src, /set(Timeout|Interval)\s*\(\s*['"`]/, `${f}: timer with a string`);
    assert.doesNotMatch(src, /import\s*\(|importScripts\s*\(/, `${f}: dynamic import`);
  }
  assert.doesNotMatch(read('popup.html'), /<script[^>]+src=["']https?:/i, 'remote script in popup');
});

test('code: no HTML injection sinks', () => {
  for (const f of SOURCES) {
    const src = code(f);
    assert.doesNotMatch(src, /\.(innerHTML|outerHTML)\s*=/, `${f}: innerHTML/outerHTML`);
    assert.doesNotMatch(src, /insertAdjacentHTML|document\.write/, `${f}: HTML insertion`);
  }
});

test('code: the popup has no inline script (MV3 CSP)', () => {
  const html = read('popup.html');
  const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0);
  for (const [, attrs, body] of scripts) {
    assert.match(attrs, /src=/);
    assert.equal(body.trim(), '');
  }
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'inline event handler');
});

test('code: the only network request goes to Return YouTube Dislike', () => {
  for (const f of SOURCES) {
    const src = code(f);
    const calls = [...src.matchAll(/\bfetch\s*\(/g)];
    if (f !== 'background.js') assert.equal(calls.length, 0, `${f} makes requests`);
    assert.doesNotMatch(src, /XMLHttpRequest|WebSocket|sendBeacon|EventSource/, `${f}: other network APIs`);
  }
  const bg = code('background.js');
  // The one fetch uses the RYD constant; the YouTube URL is only the sender check.
  assert.deepEqual([...bg.matchAll(/\bfetch\s*\(\s*([A-Z_]+)/g)].map((m) => m[1]), ['RYD_URL']);
  assert.match(bg, /const RYD_URL = 'https:\/\/returnyoutubedislikeapi\.com\/votes\?videoId=';/);
  const urls = [...bg.matchAll(/https?:\/\/[^\s'"`]+/g)].map((m) => m[0]).sort();
  assert.deepEqual(urls, ['https://returnyoutubedislikeapi.com/votes?videoId=', 'https://www.youtube.com/']);
});

// --- Repository hygiene -----------------------------------------------------

test('repo: no secrets, private keys or personal paths in text files', () => {
  const patterns = [
    /AKIA[0-9A-Z]{16}/, /ghp_[A-Za-z0-9]{20,}/, /github_pat_/, /xox[bap]-/, /sk-[A-Za-z0-9]{20,}/,
    /AIza[0-9A-Za-z_-]{30,}/, /BEGIN [A-Z ]*PRIVATE KEY/, /C:\\\\Users\\\\/, /\b192\.168\.\d+\.\d+/,
  ];
  for (const file of textFiles()) {
    if (file === __filename) continue; // this file holds the patterns themselves
    const text = fs.readFileSync(file, 'utf8');
    for (const p of patterns) assert.doesNotMatch(text, p, `${path.relative(ROOT, file)} matches ${p}`);
  }
});

test('repo: no emoji in text files (project style)', () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
  for (const file of textFiles()) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), emoji, path.relative(ROOT, file));
  }
});

// --- Switch consistency -----------------------------------------------------

test('switches: popup, content scripts and service worker agree on the keys', () => {
  const popupKeys = [...read('popup.html').matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]).sort();
  const popupDefaults = Object.keys(
    // eslint-disable-next-line no-new-func
    eval(`(${read('popup.js').match(/const DEFAULTS = (\{[\s\S]*?\});/)[1]})`)
  ).sort();
  assert.deepEqual(popupKeys, popupDefaults, 'popup.html switches vs popup.js DEFAULTS');

  const ytFeatures = eval(read('youtube/content.js').match(/const FEATURES = (\[[^\]]*\])/)[1]).map((f) => `yt_${f}`);
  const liBlocks = eval(read('linkedin/content.js').match(/const BLOCKS = (\[[^\]]*\])/)[1]).map((b) => `li_${b}`);
  assert.deepEqual([...ytFeatures, ...liBlocks].sort(), popupKeys, 'content scripts vs popup');

  const bgKeys = Object.keys(eval(`(${read('background.js').match(/const DEFAULTS = (\{[^}]*\})/)[1]})`));
  for (const k of bgKeys) assert.ok(popupKeys.includes(k), `background key ${k} has no switch`);
});
