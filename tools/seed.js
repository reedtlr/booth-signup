// Builds a fake demo database through the real API: two troops, families,
// a solo booth, two joint booths, a requested booth, and a few sign-ups.
// Every name, address and email here is made up.
//
// Runs in Node (the tests and the dev server) and in the browser for the demo
// (#demo), where core.js has already set window.Core.
(function (root) {
  'use strict';
  const Core = typeof module !== 'undefined' && module.exports ? require('../backend/core.js') : root.Core;

  // The made-up passcode every demo leader gets. Family links ignore it.
  const DEMO_PASSCODE = '246810';

  function call(db, env, token, action, data) {
    const out = Core.respond(db, { action, token, passcode: DEMO_PASSCODE, data }, env);
    if (!out.ok) throw new Error(action + ': ' + out.error);
    return out.data;
  }

  // The date of the Saturday `weeks` weeks after the next Saturday from `now`.
  function saturday(now, weeks) {
    const [y, m, d] = now.slice(0, 10).split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    const ahead = ((6 - t.getUTCDay()) + 7) % 7 || 7;
    t.setUTCDate(t.getUTCDate() + ahead + weeks * 7);
    return t.toISOString().slice(0, 10);
  }

  function seed(env, opts) {
    opts = opts || {};
    const db = Core.emptyDb();
    db.settings = Core.missingSettings(db);
    const set = (k, v) => { db.settings.find((r) => r.key === k).value = v; };
    set('site_url', opts.siteUrl || 'http://localhost:8790/');
    set('site_title', 'Cookie booth sign-up (demo)');

    const a = Core.addTroop(db, env, { label: 'Troop 1111', admin_name: 'Sam Rivera', admin_email: 'tcc.1111@example.com', passcode: DEMO_PASSCODE });
    const b = Core.addTroop(db, env, { label: 'Troop 2222', admin_name: 'Jordan Lee', admin_email: 'tcc.2222@example.com', passcode: DEMO_PASSCODE });
    const A = a.admin.token, B = b.admin.token;
    const A_ID = a.troop.troop_id, B_ID = b.troop.troop_id;

    const fam = (token, f) => call(db, env, token, 'admin.family.save', f);
    const rivera = fam(A, { contact_name: 'Sam Rivera', email: 'rivera.family@example.com', phone: '555-0101',
      scouts: [{ first_name: 'Maya', last_initial: 'R', grade_level: 'Brownie' }],
      adults: [{ first_name: 'Sam', last_name: 'Rivera', phone: '555-0101', registered_volunteer: true }, { first_name: 'Alex', last_name: 'Rivera', phone: '555-0102' }] });
    const tran = fam(A, { contact_name: 'Kim Tran', email: 'tran.family@example.com',
      scouts: [{ first_name: 'Ella', last_initial: 'T', grade_level: 'Brownie' }],
      adults: [{ first_name: 'Kim', last_name: 'Tran', phone: '555-0103', registered_volunteer: true }] });
    fam(A, { contact_name: 'Pat Kowalski', email: 'kowalski.family@example.com', phone: '(910) 555-0104', contact_pref: 'text',
      scouts: [{ first_name: 'Ava', last_initial: 'K', grade_level: 'Brownie' }, { first_name: 'Zoe', last_initial: 'K', grade_level: 'Daisy' }],
      adults: [{ first_name: 'Pat', last_name: 'Kowalski', phone: '555-0104' }] });
    const lee = fam(B, { contact_name: 'Jordan Lee', email: 'lee.family@example.com', phone: '(910) 555-0201', contact_pref: 'both',
      scouts: [{ first_name: 'Nora', last_initial: 'L', grade_level: 'Junior' }],
      adults: [{ first_name: 'Jordan', last_name: 'Lee', phone: '555-0201', registered_volunteer: true }] });
    fam(B, { contact_name: 'Chris Okafor', email: 'okafor.family@example.com',
      scouts: [{ first_name: 'Ivy', last_initial: 'O', grade_level: 'Junior' }],
      adults: [{ first_name: 'Chris', last_name: 'Okafor', phone: '555-0202', registered_volunteer: true }] });
    // The same parent with an older scout in the sister troop.
    const riveraB = fam(B, { contact_name: 'Sam Rivera', email: 'rivera.family@example.com',
      scouts: [{ first_name: 'Lucia', last_initial: 'R', grade_level: 'Junior' }],
      adults: [{ first_name: 'Sam', last_name: 'Rivera', phone: '555-0101', registered_volunteer: true }] });

    const now = env.nowIn('America/New_York');
    const booth = (token, f) => call(db, env, token, 'admin.booth.save', f).booth_id;
    const b1 = booth(A, { place_name: 'Sample Grocery', address: '100 Main St, Sampletown, NC 28000', date: saturday(now, 0), start: '10:00', end: '14:00', source: 'lottery', status: 'confirmed', notes: 'Set up by the left entrance.' });
    const b2 = booth(A, { place_name: 'Sample Hardware', address: '200 Oak Ave, Sampletown, NC 28000', date: saturday(now, 1), start: '12:00', end: '16:00', source: 'fcfs', status: 'confirmed', partner_troop_ids: [B_ID], scouts_max: 2, adults_min: 2, adults_max: 2 });
    const b3 = booth(B, { place_name: 'Sample Pharmacy', address: '300 Pine Rd, Sampletown, NC 28000', date: saturday(now, 2), start: '10:00', end: '12:00', source: 'troop', status: 'confirmed', partner_troop_ids: [A_ID], scouts_max: 2, adults_min: 1, adults_max: 2 });
    booth(A, { place_name: 'Sample Coffee', address: '400 Elm St, Sampletown, NC 28000', date: saturday(now, 3), start: '09:00', end: '11:00', source: 'troop', status: 'requested' });

    const board = (token) => call(db, env, token, 'board', { include_past: true });
    const shiftsOf = (token, boothId) => board(token).booths.find((x) => x.booth_id === boothId).shifts;
    const peopleOf = (hid) => ({
      scouts: db.scouts.filter((s) => s.household_id === hid).map((s) => s.scout_id),
      adults: db.adults.filter((p) => p.household_id === hid).map((p) => p.adult_id)
    });
    const signup = (adminToken, shiftId, hid, which) => {
      const p = peopleOf(hid);
      call(db, env, adminToken, 'signup', { shift_id: shiftId, scout_ids: which.scouts ? p.scouts.slice(0, which.scouts) : [], adult_ids: which.adults ? p.adults.slice(0, which.adults) : [] });
    };
    signup(A, shiftsOf(A, b1)[0].shift_id, rivera.household_id, { scouts: 1, adults: 1 });
    signup(A, shiftsOf(A, b2)[0].shift_id, tran.household_id, { scouts: 1, adults: 1 });
    signup(B, shiftsOf(B, b2)[0].shift_id, lee.household_id, { scouts: 1, adults: 1 });
    signup(B, shiftsOf(B, b3)[0].shift_id, riveraB.household_id, { scouts: 1, adults: 0 });

    const link = (token) => Core.linkFor(Core.settingsMap(db), token);
    const hh = (id) => db.households.find((h) => h.household_id === id);
    const links = [
      ['Leader, Troop 1111 (host of most booths), passcode ' + DEMO_PASSCODE, link(A)],
      ['Leader, Troop 2222 (sister troop), passcode ' + DEMO_PASSCODE, link(B)],
      ['Family, Troop 1111 (Rivera)', link(hh(rivera.household_id).token)],
      ['Family, Troop 2222 (Rivera, same parent)', link(hh(riveraB.household_id).token)],
      ['Family, Troop 2222 (Lee)', link(hh(lee.household_id).token)]
    ];
    db.settings = db.settings.slice();
    // The link tokens, for the browser demo's own buttons.
    const who = { leaderA: A, leaderB: B, riveraA: hh(rivera.household_id).token, riveraB: hh(riveraB.household_id).token, lee: hh(lee.household_id).token };
    return { db, links, who, ids: { A, B, A_ID, B_ID, b1, b2, b3 } };
  }

  const api = { seed, saturday, DEMO_PASSCODE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BoothSeed = api;
})(typeof window !== 'undefined' ? window : globalThis);
