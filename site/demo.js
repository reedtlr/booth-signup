/*
 * Booth sign-up: the demo (#demo).
 *
 * Runs the same rules file as Google (core.js) right here in the browser, on
 * the made-up troops and families from tools/seed.js, and keeps them in this
 * browser's storage. Nothing here calls Google or sends an email or text, and
 * no real family is ever in it. app.js loads this file, after demo/core.js and
 * demo/seed.js, only when someone opens the demo.
 */
(function () {
  'use strict';

  // v2: the made-up leaders got names no made-up parent has (Dec 2026).
  const STORE = 'booth-signup.demo.v2';
  try { localStorage.removeItem('booth-signup.demo.v1'); } catch (e) { /* nothing to clear */ }
  // The demo's booths are dated from the day it starts, so after a week most of
  // them are in the past. Start over with fresh dates then.
  const FRESH_DAYS = 6;

  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));

  // The date and time in the troop's time zone, as "2027-01-30T09:00".
  function nowIn(tz) {
    const parts = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).forEach((p) => { parts[p.type] = p.value; });
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }

  // The demo's passcode is printed on its own page, so this only has to give the
  // same answer every time, not keep a secret. The real sign-up uses SHA-256.
  function hash(text) {
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  }

  const env = {
    nowIn,
    newId: (prefix) => prefix + '_' + hex(random(6)),
    newToken: () => hex(random(32)),
    newPasscode: () => String(new DataView(random(4).buffer).getUint32(0) % 1000000).padStart(6, '0'),
    hash
  };

  let state = null;

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private browsing: the demo lasts for this visit only */ }
  }

  function fresh() {
    const s = window.BoothSeed.seed(env, { siteUrl: location.origin + location.pathname });
    const pass = window.BoothSeed.DEMO_PASSCODE, w = s.who;
    // d marks a demo link. Leaders' links carry the passcode (p), so the demo
    // doesn't stop to ask for it. o keeps the demo page's buttons in order.
    state = {
      created: Date.now(),
      db: s.db,
      links: [
        { k: w.leaderA, p: pass, d: 1, o: 1, label: 'Troop 1111 leader' },
        { k: w.leaderB, p: pass, d: 1, o: 2, label: 'Troop 2222 leader' },
        { k: w.riveraA, d: 1, o: 3, label: 'Rivera family, Troop 1111' },
        { k: w.lee, d: 1, o: 4, label: 'Lee family, Troop 2222' },
        { k: w.riveraB, d: 1, o: 5, label: 'Rivera family, Troop 2222' }
      ]
    };
    save();
  }

  function load() {
    if (state) return;
    try { state = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { state = null; }
    const ok = state && state.db && Array.isArray(state.links) && state.links.length && Date.now() - state.created < FRESH_DAYS * 864e5;
    if (!ok) fresh();
  }

  // Answers a request the way the Google side does. It works on a copy, so a
  // refused request changes nothing.
  function respond(req) {
    load();
    const copy = JSON.parse(JSON.stringify(state.db));
    const out = window.Core.respond(copy, req, env);
    if (out.ok && out.mutations.length) { state.db = copy; save(); }
    if (!out.ok && out.code === 'passcode_wrong' && out.failed_admin) { window.Core.passcodeFailed(state.db, env, out.failed_admin); save(); }
    return out.ok ? { ok: true, data: out.data } : { ok: false, error: out.error, code: out.code };
  }

  window.BoothDemo = {
    links: () => { load(); return state.links; },
    saveLinks: (links) => { load(); state.links = links; save(); },
    respond,
    reset: () => { fresh(); return state.links; }
  };
})();
