// The demo (#demo) loads backend/core.js, tools/seed.js and site/demo.js as
// plain browser scripts. These tests load them the same way, in a sandbox with
// a pretend window and browser storage.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const FILES = ['backend/core.js', 'tools/seed.js', 'site/demo.js'];

// A fresh "browser". Pass the storage of an earlier one to act like a reload.
function browser(store) {
  store = store || {};
  const win = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    location: { origin: 'https://example.github.io', pathname: '/booths/' },
    crypto: require('crypto').webcrypto
  };
  win.window = win;
  vm.createContext(win);
  FILES.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), win, { filename: f }));
  return { demo: win.BoothDemo, store };
}

const ask = (demo, link, action, data) => demo.respond({ action, token: link.k, passcode: link.p || '', data: data || {} });

test('the demo runs the real rules in the browser on made-up troops', () => {
  const { demo } = browser();
  const links = demo.links();
  assert.equal(links.length, 5);
  const leader = ask(demo, links[0], 'board');
  assert.equal(leader.ok, true);
  assert.equal(leader.data.role, 'admin');
  assert.equal(leader.data.troop.label, 'Troop 1111');
  assert.ok(leader.data.booths.length >= 2);
  const family = ask(demo, links.find((l) => l.label === 'Lee family, Troop 2222'), 'board');
  assert.equal(family.data.role, 'family');
  assert.equal(family.data.troop.label, 'Troop 2222');
  // Leader links carry the demo passcode; without it the rules still ask for one.
  assert.equal(ask(demo, { k: links[0].k }, 'board').code, 'passcode_needed');
});

test('demo changes stay after a reload, and starting over clears them', () => {
  const first = browser();
  const leader = first.demo.links()[0];
  const saved = ask(first.demo, leader, 'admin.booth.save', {
    place_name: 'Demo Test Market', address: '1 Test St, Sampletown, NC 28000', date: '2027-02-06',
    start: '10:00', end: '18:00', shift_minutes: '480', source: 'troop', status: 'confirmed'
  });
  assert.equal(saved.ok, true, saved.error);
  const names = (demo) => ask(demo, demo.links()[0], 'board', { include_past: true }).data.booths.map((b) => b.place_name);

  const reloaded = browser(first.store);
  assert.ok(names(reloaded.demo).includes('Demo Test Market'));

  reloaded.demo.reset();
  assert.ok(!names(reloaded.demo).includes('Demo Test Market'));
});

test('a refused demo request changes nothing', () => {
  const { demo, store } = browser();
  demo.links();
  const before = store['booth-signup.demo.v1'];
  const out = ask(demo, demo.links()[0], 'admin.booth.save', { place_name: 'No address' });
  assert.equal(out.ok, false);
  assert.equal(store['booth-signup.demo.v1'], before);
});

test('the demo never reaches the network or Google', () => {
  const src = fs.readFileSync(path.join(ROOT, 'site/demo.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|script\.google/.test(src));
  // In the page, api() answers demo requests before any fetch.
  const app = fs.readFileSync(path.join(ROOT, 'site/app.js'), 'utf8');
  const api = app.slice(app.indexOf('async function api('), app.indexOf('// ---------- the demo ----------'));
  assert.ok(api.indexOf('if (S.demo)') > 0 && api.indexOf('if (S.demo)') < api.indexOf('fetch('));
});
