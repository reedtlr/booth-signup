'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../backend/core.js');
const { seed, DEMO_PASSCODE } = require('../tools/seed.js');
const { makeEnv } = require('./helpers.js');

function fresh(now) {
  const env = makeEnv(now);
  const s = seed(env);
  const call = (token, action, data, passcode) => Core.respond(s.db, { action, token, data, passcode: passcode === undefined ? DEMO_PASSCODE : passcode }, env);
  const ok = (token, action, data) => {
    const out = call(token, action, data);
    assert.equal(out.ok, true, action + ' failed: ' + out.error);
    return out.data;
  };
  const familyToken = (troopId, contact) => s.db.households.find((h) => h.troop_id === troopId && h.contact_name === contact).token;
  const hhId = (troopId, contact) => s.db.households.find((h) => h.troop_id === troopId && h.contact_name === contact).household_id;
  const scoutsOf = (hid) => s.db.scouts.filter((x) => x.household_id === hid).map((x) => x.scout_id);
  const adultsOf = (hid) => s.db.adults.filter((x) => x.household_id === hid).map((x) => x.adult_id);
  return { env, s, db: s.db, ids: s.ids, call, ok, familyToken, hhId, scoutsOf, adultsOf };
}

function findBooth(board, place) { return board.booths.find((b) => b.place_name === place); }
function troopOn(shift, troopId) { return shift.troops.find((t) => t.troop_id === troopId); }

test('shift splitting', () => {
  assert.deepEqual(Core._.splitShifts('10:00', '15:00', 120), [['10:00', '12:00'], ['12:00', '14:00'], ['14:00', '15:00']]);
  assert.deepEqual(Core._.splitShifts('10:00', '14:15', 120), [['10:00', '12:00'], ['12:00', '14:15']]);
  assert.deepEqual(Core._.splitShifts('09:00', '11:00', 120), [['09:00', '11:00']]);
});

test('formatting helpers', () => {
  assert.equal(Core._.fmtDate('2027-02-06'), 'Sat, Feb 6');
  assert.equal(Core._.fmtTime('14:30'), '2:30 PM');
  assert.equal(Core._.fmtTime('00:15'), '12:15 AM');
  assert.equal(Core._.clean('=HYPERLINK("x")'), 'HYPERLINK("x")');
});

test('a bad or missing link is refused', () => {
  const t = fresh();
  assert.equal(t.call('nope', 'board').ok, false);
  assert.equal(t.call('', 'board').ok, false);
  assert.equal(t.call('x'.repeat(40), 'board').ok, false);
});

test('families see confirmed booths for their troop, including joint ones', () => {
  const t = fresh();
  const b = t.ok(t.familyToken(t.ids.A_ID, 'Kim Tran'), 'board');
  const places = b.booths.map((x) => x.place_name);
  assert.deepEqual(places, ['Sample Grocery', 'Sample Hardware', 'Sample Pharmacy']);
  assert.ok(!places.includes('Sample Coffee'), 'requested booths stay hidden from families');
  const sister = t.ok(t.familyToken(t.ids.B_ID, 'Chris Okafor'), 'board');
  assert.deepEqual(sister.booths.map((x) => x.place_name), ['Sample Hardware', 'Sample Pharmacy'], 'the sister troop sees only joint booths');
});

test('family board never carries other families’ contact details or tokens', () => {
  const t = fresh();
  const b = t.ok(t.familyToken(t.ids.A_ID, 'Kim Tran'), 'board');
  assert.equal(b.me.email, 'tran.family@example.com', 'a family sees its own email, to change it');
  const text = JSON.stringify(Object.assign({}, b, { me: Object.assign({}, b.me, { email: '', phone: '' }) }));
  assert.ok(!/@example\.com/.test(text.replace(/tcc\.1111@example\.com/, '')), 'only the troop contact email may appear');
  assert.ok(!/555-0/.test(text), 'no phone numbers');
  t.db.households.forEach((h) => assert.ok(!text.includes(h.token), 'no family tokens'));
  t.db.admins.forEach((a) => assert.ok(!text.includes(a.token), 'no leader tokens'));
  const hw = findBooth(b, 'Sample Hardware');
  const theirs = troopOn(hw.shifts[0], t.ids.B_ID);
  assert.deepEqual(theirs.scouts.map((p) => p.name), ['Nora L.']);
  assert.equal(theirs.scouts[0].signup_id, undefined, 'other families’ sign-up ids are not exposed');
  assert.equal(theirs.adults[0].name, 'Jordan L.', 'adults show as first name and last initial to families');
});

test('joint booth: each troop has its own spots', () => {
  const t = fresh();
  const board = t.ok(t.ids.A, 'board');
  const shift = findBooth(board, 'Sample Hardware').shifts[0];
  assert.equal(troopOn(shift, t.ids.A_ID).scout_spots, 1);
  assert.equal(troopOn(shift, t.ids.B_ID).scout_spots, 1);
  // Troop 1111 fills its last scout spot.
  const kw = t.hhId(t.ids.A_ID, 'Pat Kowalski');
  t.ok(t.familyToken(t.ids.A_ID, 'Pat Kowalski'), 'signup', { shift_id: shift.shift_id, scout_ids: [t.scoutsOf(kw)[0]], adult_ids: t.adultsOf(kw) });
  // Troop 1111 is now full, Troop 2222 still has a spot.
  const again = t.call(t.familyToken(t.ids.A_ID, 'Pat Kowalski'), 'signup', { shift_id: shift.shift_id, scout_ids: [t.scoutsOf(kw)[1]] });
  assert.equal(again.ok, false);
  assert.match(again.error, /full/);
  const ok = t.ok(t.familyToken(t.ids.B_ID, 'Chris Okafor'), 'signup', { shift_id: shift.shift_id, scout_ids: t.scoutsOf(t.hhId(t.ids.B_ID, 'Chris Okafor')) });
  const s2 = findBooth(ok, 'Sample Hardware').shifts[0];
  assert.equal(troopOn(s2, t.ids.B_ID).scout_spots, 0);
});

test('coverage status words follow the ratio rules', () => {
  const t = fresh();
  const board = t.ok(t.ids.A, 'board');
  const grocery = findBooth(board, 'Sample Grocery');
  // Rivera: 1 scout and 1 adult, default needs 2 adults.
  assert.equal(troopOn(grocery.shifts[0], t.ids.A_ID).status.text, 'Needs 1 more adult');
  assert.equal(troopOn(grocery.shifts[1], t.ids.A_ID).status.text, 'Open');
  const rv = t.hhId(t.ids.A_ID, 'Sam Rivera');
  t.ok(t.ids.A, 'signup', { shift_id: grocery.shifts[0].shift_id, adult_ids: [t.adultsOf(rv)[1]] });
  const after = findBooth(t.ok(t.ids.A, 'board'), 'Sample Grocery');
  assert.equal(troopOn(after.shifts[0], t.ids.A_ID).status.text, 'Covered');
});

test('any two adults cover a booth: parents and guardians count, no registered volunteer needed', () => {
  const t = fresh();
  // A Sheet set up before this change still has the old setting row. It is ignored.
  t.db.settings.push({ key: 'registered_adults_min', value: '1', notes: '' });
  const board = t.ok(t.ids.A, 'board');
  const shift = findBooth(board, 'Sample Grocery').shifts[1];
  const kw = t.hhId(t.ids.A_ID, 'Pat Kowalski');
  t.ok(t.ids.A, 'signup', { shift_id: shift.shift_id, scout_ids: [t.scoutsOf(kw)[0]], adult_ids: t.adultsOf(kw) });
  const rv = t.hhId(t.ids.A_ID, 'Sam Rivera');
  t.ok(t.ids.A, 'signup', { shift_id: shift.shift_id, adult_ids: [t.adultsOf(rv)[1]] });
  const after = t.ok(t.ids.A, 'board');
  const s = troopOn(findBooth(after, 'Sample Grocery').shifts[1], t.ids.A_ID);
  assert.equal(s.status.text, 'Covered');
  assert.ok(!('registered_adults_min' in after.settings));
  assert.ok(after.people.adults.every((a) => !('registered' in a)));
  assert.ok(!Core.TABLES.adults.cols.includes('registered_volunteer'));
  assert.ok(!Core.DEFAULT_SETTINGS.some((r) => r[0] === 'registered_adults_min'));
});

test('nobody can be in two places at once', () => {
  const t = fresh();
  const board = t.ok(t.ids.A, 'board');
  const hw = findBooth(board, 'Sample Hardware');
  const tran = t.hhId(t.ids.A_ID, 'Kim Tran');
  // Ella is on the first Hardware shift. A different booth at the same time would clash;
  // here we add a second booth on the same day overlapping it.
  const other = t.ok(t.ids.A, 'admin.booth.save', { place_name: 'Sample Bakery', address: '9 Bay St, Sampletown, NC', date: hw.date, start: '13:00', end: '15:00', status: 'confirmed' });
  const ob = t.ok(t.ids.A, 'board', { booth_id: other.booth_id }).booths[0];
  const out = t.call(t.familyToken(t.ids.A_ID, 'Kim Tran'), 'signup', { shift_id: ob.shifts[0].shift_id, scout_ids: t.scoutsOf(tran) });
  assert.equal(out.ok, false);
  assert.match(out.error, /Ella T\. is already signed up at Sample Hardware/);
});

test('fair share limits weekend shifts before the date, for families only', () => {
  const t = fresh();
  t.db.settings.find((r) => r.key === 'fair_share_until').value = '2027-12-31';
  t.db.settings.find((r) => r.key === 'fair_share_weekend_max').value = '1';
  const rv = t.hhId(t.ids.A_ID, 'Sam Rivera');
  const board = t.ok(t.familyToken(t.ids.A_ID, 'Sam Rivera'), 'board');
  const hw = findBooth(board, 'Sample Hardware');
  const out = t.call(t.familyToken(t.ids.A_ID, 'Sam Rivera'), 'signup', { shift_id: hw.shifts[1].shift_id, scout_ids: t.scoutsOf(rv) });
  assert.equal(out.ok, false);
  assert.match(out.error, /Maya R\. already has 1 weekend shift/);
  // A leader can still place her.
  t.ok(t.ids.A, 'signup', { shift_id: hw.shifts[1].shift_id, scout_ids: t.scoutsOf(rv) });
});

test('families drop online only before the cutoff', () => {
  const t = fresh();
  const token = t.familyToken(t.ids.A_ID, 'Sam Rivera');
  const mine = findBooth(t.ok(token, 'board'), 'Sample Grocery').shifts[0];
  const su = troopOn(mine, t.ids.A_ID).scouts.find((p) => p.mine);
  assert.equal(su.can_drop, true);
  // Move the clock to 2 hours before the shift.
  t.env.now = findBooth(t.ok(token, 'board'), 'Sample Grocery').date + 'T08:00';
  const late = t.call(token, 'drop', { signup_id: su.signup_id });
  assert.equal(late.ok, false);
  assert.match(late.error, /too close/);
  t.env.now = '2026-12-20T12:00';
  const board = t.ok(token, 'drop', { signup_id: su.signup_id });
  assert.equal(troopOn(findBooth(board, 'Sample Grocery').shifts[0], t.ids.A_ID).scouts.length, 0);
});

test('families can only touch their own sign-ups and people', () => {
  const t = fresh();
  const tranToken = t.familyToken(t.ids.A_ID, 'Kim Tran');
  const rv = t.hhId(t.ids.A_ID, 'Sam Rivera');
  const board = t.ok(tranToken, 'board');
  const out = t.call(tranToken, 'signup', { shift_id: findBooth(board, 'Sample Grocery').shifts[1].shift_id, scout_ids: t.scoutsOf(rv) });
  assert.equal(out.ok, false);
  assert.match(out.error, /own family/);
  const riveraSignup = t.db.signups.find((x) => x.household_id === rv);
  assert.equal(t.call(tranToken, 'drop', { signup_id: riveraSignup.signup_id }).ok, false);
  assert.equal(t.call(tranToken, 'admin.families').ok, false, 'families cannot call leader actions');
});

test('partner troop leaders manage their own spots but not the host’s booth', () => {
  const t = fresh();
  const board = t.ok(t.ids.B, 'board');
  const hw = findBooth(board, 'Sample Hardware');
  assert.equal(hw.can_edit, false);
  const edit = t.call(t.ids.B, 'admin.booth.save', { booth_id: hw.booth_id, place_name: 'X', address: 'Y', date: hw.date, start: hw.start, end: hw.end });
  assert.equal(edit.ok, false);
  assert.match(edit.error, /host troop/);
  assert.equal(t.call(t.ids.B, 'admin.booth.cancel', { booth_id: hw.booth_id }).ok, false);
  // Troop 2222 sets itself to zero on the second shift (a split booth).
  t.ok(t.ids.B, 'admin.needs.save', { shift_id: hw.shifts[1].shift_id, scouts_max: 0, adults_min: 0, adults_max: 0 });
  const fam = t.ok(t.familyToken(t.ids.B_ID, 'Chris Okafor'), 'board');
  const s2 = findBooth(fam, 'Sample Hardware').shifts[1];
  assert.equal(s2.troops.some((x) => x.troop_id === t.ids.B_ID), false, 'a troop set to zero is hidden from its families on that shift');
  // Troop 2222 cannot mark Troop 1111's people.
  const aSignup = troopOn(hw.shifts[0], t.ids.A_ID).scouts[0];
  assert.equal(t.call(t.ids.B, 'admin.mark', { signup_id: aSignup.signup_id, status: 'attended' }).ok, false);
  // Leaders of both troops see adult phone numbers on a joint booth.
  assert.equal(troopOn(hw.shifts[0], t.ids.A_ID).adults[0].phone, '555-0103');
});

test('booth edits: times locked once people sign up, partners protected', () => {
  const t = fresh();
  const board = t.ok(t.ids.A, 'board');
  const hw = findBooth(board, 'Sample Hardware');
  const base = { booth_id: hw.booth_id, place_name: hw.place_name, address: hw.address, date: hw.date, start: hw.start, end: hw.end, status: 'confirmed', partner_troop_ids: [t.ids.B_ID], shift_minutes: 120 };
  const moved = t.call(t.ids.A, 'admin.booth.save', Object.assign({}, base, { start: '11:00' }));
  assert.equal(moved.ok, false);
  assert.match(moved.error, /can’t change/);
  const dropPartner = t.call(t.ids.A, 'admin.booth.save', Object.assign({}, base, { partner_troop_ids: [] }));
  assert.equal(dropPartner.ok, false);
  assert.match(dropPartner.error, /Troop 2222 has people signed up/);
  t.ok(t.ids.A, 'admin.booth.save', Object.assign({}, base, { notes: 'Bring a table.' }));
  // An empty booth can move, and its shifts are rebuilt.
  const coffee = t.ok(t.ids.A, 'board').booths.find((b) => b.place_name === 'Sample Coffee');
  t.ok(t.ids.A, 'admin.booth.save', { booth_id: coffee.booth_id, place_name: 'Sample Coffee', address: coffee.address, date: coffee.date, start: '09:00', end: '13:00', status: 'confirmed', shift_minutes: 120, partner_troop_ids: [t.ids.B_ID] });
  const moved2 = t.ok(t.ids.A, 'board').booths.find((b) => b.place_name === 'Sample Coffee');
  assert.equal(moved2.shifts.length, 2);
  assert.equal(moved2.joint, true);
});

test('cancelling a booth emails the families on it and keeps it visible to them', () => {
  const t = fresh();
  const hw = findBooth(t.ok(t.ids.A, 'board'), 'Sample Hardware');
  const out = t.call(t.ids.A, 'admin.booth.cancel', { booth_id: hw.booth_id });
  assert.equal(out.ok, true);
  assert.equal(out.emails.length, 2, 'one email to each family signed up (both troops)');
  assert.match(out.emails[0].subject, /Booth cancelled/);
  const fam = t.ok(t.familyToken(t.ids.B_ID, 'Jordan Lee'), 'board');
  assert.equal(findBooth(fam, 'Sample Hardware').status, 'cancelled');
  const signup = t.call(t.familyToken(t.ids.A_ID, 'Pat Kowalski'), 'signup', { shift_id: hw.shifts[1].shift_id, scout_ids: t.scoutsOf(t.hhId(t.ids.A_ID, 'Pat Kowalski')) });
  assert.equal(signup.ok, false);
});

test('sign-up confirmations go to the family, with the troop contact as reply-to', () => {
  const t = fresh();
  const rv = t.hhId(t.ids.A_ID, 'Sam Rivera');
  const shift = findBooth(t.ok(t.ids.A, 'board'), 'Sample Hardware').shifts[1];
  const out = t.call(t.familyToken(t.ids.A_ID, 'Sam Rivera'), 'signup', { shift_id: shift.shift_id, scout_ids: t.scoutsOf(rv), adult_ids: [t.adultsOf(rv)[0]] });
  assert.equal(out.ok, true);
  assert.equal(out.emails.length, 1);
  const m = out.emails[0];
  assert.equal(m.to, 'rivera.family@example.com');
  assert.equal(m.replyTo, 'tcc.1111@example.com');
  assert.match(m.body, /joint booth with Troop 2222/);
  assert.match(m.body, /Maya R\., Sam R\./);
  assert.ok(!/[\u2013\u2014]/.test(m.body + m.subject), 'no en or em dashes in emails');
});

test('leaders add and edit families; new links replace old ones', () => {
  const t = fresh();
  const saved = t.ok(t.ids.A, 'admin.family.save', {
    contact_name: 'Robin Park', email: 'park@example.com',
    scouts: [{ first_name: 'June', last_initial: 'park', grade_level: 'Daisy' }],
    adults: [{ first_name: 'Robin', last_name: 'Park' }]
  });
  const fam = t.ok(saved.token, 'board');
  assert.deepEqual(fam.me.scouts.map((s) => s.name), ['June P.']);
  const list = t.ok(t.ids.A, 'admin.families').households;
  const park = list.find((h) => h.household_id === saved.household_id);
  assert.equal(park.adults[0].first_name, 'Robin');
  // Remove the scout (inactive) and rename the contact.
  t.ok(t.ids.A, 'admin.family.save', { household_id: park.household_id, contact_name: 'Robin Park-Lee', scouts: [Object.assign({}, park.scouts[0], { active: false })], adults: park.adults });
  assert.equal(t.ok(saved.token, 'board').me.scouts.length, 0);
  const fresh2 = t.ok(t.ids.A, 'admin.family.newlink', { household_id: park.household_id });
  assert.notEqual(fresh2.token, saved.token);
  assert.equal(t.call(saved.token, 'board').ok, false, 'the old link stops working');
  // Another troop's leader cannot edit this family.
  assert.equal(t.call(t.ids.B, 'admin.family.save', { household_id: park.household_id, contact_name: 'X' }).ok, false);
  // Formula-looking text is cleaned.
  const sneaky = t.ok(t.ids.A, 'admin.family.save', { contact_name: '=IMPORTXML("x")', scouts: [], adults: [] });
  assert.equal(t.db.households.find((h) => h.household_id === sneaky.household_id).contact_name, 'IMPORTXML("x")');
});

test('a refused request changes nothing', () => {
  const t = fresh();
  const before = JSON.stringify(t.db);
  const out = t.call(t.ids.A, 'admin.family.save', { contact_name: 'Half Done', scouts: [{ first_name: 'Ok', last_initial: 'A' }, { first_name: '' }] });
  assert.equal(out.ok, false);
  assert.equal(out.mutations.length, 0);
  assert.equal(JSON.stringify(t.db), before);
});

test('attendance marks feed season totals', () => {
  const t = fresh();
  const grocery = findBooth(t.ok(t.ids.A, 'board'), 'Sample Grocery');
  const maya = troopOn(grocery.shifts[0], t.ids.A_ID).scouts[0];
  t.ok(t.ids.A, 'admin.mark', { signup_id: maya.signup_id, status: 'attended' });
  const rows = t.ok(t.ids.A, 'admin.totals').rows;
  const m = rows.find((r) => r.name === 'Maya R.');
  assert.equal(m.attended, 1);
  assert.equal(m.hours, 2);
});

test('links carry the Apps Script id only when a copy shares someone else’s website', () => {
  assert.equal(Core.linkFor({ site_url: 'https://x.github.io/booths/' }, 'abc'), 'https://x.github.io/booths/#k=abc');
  const id = 'AKfycbx' + 'a'.repeat(40);
  assert.equal(Core.linkFor({ site_url: 'https://x.github.io/booths/', api_id: id }, 'abc'), 'https://x.github.io/booths/#k=abc&a=' + id);
  assert.equal(Core.linkFor({ site_url: '' }, 'abc'), '');
});

test('families pick email, text or both, and can change it themselves', () => {
  const t = fresh();
  const token = t.familyToken(t.ids.A_ID, 'Kim Tran');
  assert.equal(t.ok(token, 'board').me.contact_pref, 'email', 'email is the default when there is an email address');
  const noPhone = t.call(token, 'family.contact.save', { contact_pref: 'text', email: 'tran.family@example.com', phone: '' });
  assert.equal(noPhone.ok, false);
  assert.match(noPhone.error, /mobile number/);
  const b = t.ok(token, 'family.contact.save', { contact_pref: 'both', email: 'tran.family@example.com', phone: '910 555 0103' });
  assert.equal(b.me.contact_pref, 'both');
  assert.equal(b.me.phone, '910 555 0103');
  assert.equal(t.call(t.ids.A, 'family.contact.save', { contact_pref: 'text' }).ok, false, 'leaders use the Families page');
  // Leaders set it too.
  const kw = t.ok(t.ids.A, 'admin.families').households.find((h) => h.contact_name === 'Pat Kowalski');
  assert.equal(kw.contact_pref, 'text');
});

test('text-only families get no emails; their texts wait on the leader Texts page', () => {
  const t = fresh();
  const kw = t.hhId(t.ids.A_ID, 'Pat Kowalski');
  const grocery = findBooth(t.ok(t.ids.A, 'board'), 'Sample Grocery');
  const out = t.call(t.familyToken(t.ids.A_ID, 'Pat Kowalski'), 'signup', { shift_id: grocery.shifts[1].shift_id, scout_ids: [t.scoutsOf(kw)[0]], adult_ids: t.adultsOf(kw) });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.emails.length, 0, 'no confirmation email for a text-only family');
  assert.equal(t.ok(t.ids.A, 'admin.texts').texts.length, 0, 'nothing to text until the day before');
  t.env.now = addDaysStr(grocery.date, -1) + 'T16:00';
  const texts = t.ok(t.ids.A, 'admin.texts').texts;
  assert.equal(texts.length, 1);
  assert.equal(texts[0].phone, '(910) 555-0104');
  assert.match(texts[0].body, /^Troop 1111: reminder that Ava K\. and Pat K\. are signed up for a cookie booth on Sat, /);
  assert.match(texts[0].body, /Sample Grocery, 100 Main St/);
  assert.equal(t.ok(t.ids.B, 'admin.texts').texts.length, 0, 'each troop texts only its own families');
  // A cancelled booth shows up for texting too.
  t.ok(t.ids.A, 'admin.booth.cancel', { booth_id: grocery.booth_id });
  const after = t.ok(t.ids.A, 'admin.texts').texts;
  assert.deepEqual(after.map((x) => x.kind), ['cancelled']);
  assert.match(after[0].body, /was cancelled/);
  assert.ok(!/[\u2013\u2014]/.test(texts[0].body + after[0].body), 'no en or em dashes in texts');
});

test('daily reminder emails go out once, the day before, to families who chose email', () => {
  const t = fresh();
  const grocery = findBooth(t.ok(t.ids.A, 'board'), 'Sample Grocery');
  t.env.now = addDaysStr(grocery.date, -2) + 'T17:00';
  assert.equal(Core.dailyReminders(t.db, t.env).emails.length, 0, 'two days out: nothing yet');
  t.env.now = addDaysStr(grocery.date, -1) + 'T17:00';
  const first = Core.dailyReminders(t.db, t.env);
  assert.equal(first.emails.length, 1);
  assert.equal(first.emails[0].to, 'rivera.family@example.com');
  assert.match(first.emails[0].subject, /^Reminder: cookie booth Sat, /);
  assert.match(first.emails[0].body, /From your family: Maya R\. and Sam R\./);
  assert.ok(first.mutations.length >= 1);
  assert.equal(Core.dailyReminders(t.db, t.env).emails.length, 0, 'a second run sends nothing new');
  t.db.settings.find((r) => r.key === 'email_reminders').value = 'no';
  assert.equal(Core.dailyReminders(t.db, t.env).mutations.length, 0);
});

function addDaysStr(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

test('leader passcodes: needed for leader links only, counted and locked by the caller, reset by the owner', () => {
  const { db, env, ids, call, familyToken } = fresh();
  assert.equal(call(ids.A, 'board', {}, '').code, 'passcode_needed');
  const wrong = call(ids.A, 'board', {}, '999999');
  assert.equal(wrong.code, 'passcode_wrong');
  assert.ok(wrong.failed_admin, 'says which leader, so the Sheet can count it');
  assert.equal(wrong.mutations.length, 0, 'the check itself changes nothing');
  assert.equal(call(ids.A, 'board').ok, true);
  assert.equal(call(familyToken(ids.A_ID, 'Kim Tran'), 'board', {}, '').ok, true, 'family links need no passcode');
  assert.ok(!JSON.stringify(db.admins).includes(DEMO_PASSCODE), 'only a hash is kept');

  const apply = (out) => out.mutations.forEach((m) => {
    const rows = db[m.table];
    const i = rows.findIndex((r) => r[Core.TABLES[m.table].cols[0]] === m.id);
    if (m.op === 'insert') rows.push(m.row); else rows[i] = m.row;
  });
  for (let i = 0; i < Core.PASSCODE_TRIES; i++) apply(Core.passcodeFailed(db, env, wrong.failed_admin));
  assert.equal(call(ids.A, 'board').code, 'passcode_locked');
  assert.equal(call(ids.B, 'board').ok, true, 'the other troop is not affected');

  const out = Core.newLeaderPasscode(db, env, { troop_label: 'Troop 1111', name: 'Sam Rivera', passcode: '112233' });
  apply(out);
  assert.equal(out.passcode, '112233');
  assert.equal(call(ids.A, 'board').code, 'passcode_wrong');
  assert.equal(call(ids.A, 'board', {}, '112233').ok, true);
  assert.equal(db.log.at(-1).action, 'leader.passcode');
  assert.ok(!JSON.stringify(db.log).includes('112233'), 'the log never holds a passcode');
});

test('leader passcodes can be turned off', () => {
  const { db, ids, call } = fresh();
  db.settings.find((r) => r.key === 'leader_passcodes').value = 'no';
  assert.equal(call(ids.A, 'board', {}, '').ok, true);
});
