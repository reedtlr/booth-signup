'use strict';
// Runs the bundled backend/dist/Code.gs against a fake Google Sheet, so the
// Sheet adapter (reading, writing, menus, email) is exercised before deploy.
// The fake copies the Sheets behaviors that matter here: cells not formatted
// as text turn "2027-01-30" into a Date and "10:00" into an 1899 time, ranges
// past the last row throw, and a leading apostrophe forces text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const CODE = path.join(__dirname, '..', 'backend', 'dist', 'Code.gs');

function coerce(v, fmt) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  if (fmt === '@' || v === '') return v;
  let m;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v))) return new Date(+m[1], +m[2] - 1, +m[3]);
  if ((m = /^(\d{1,2}):(\d{2})$/.exec(v))) return new Date(1899, 11, 30, +m[1], +m[2]);
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  if (/^[=+\-]/.test(v)) return '#ERROR!';
  return v;
}

class FakeSheet {
  constructor(name) { this.name = name; this.cells = new Map(); this.formats = []; this.maxRows = 1000; this.maxCols = 26; }
  getName() { return this.name; }
  fmtAt(r, c) { let f = ''; this.formats.forEach((x) => { if (r >= x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2) f = x.fmt; }); return f; }
  get(r, c) { const v = this.cells.get(r + ':' + c); return v === undefined ? '' : v; }
  set(r, c, v) { const s = coerce(v, this.fmtAt(r, c)); if (s === '' || s === null) this.cells.delete(r + ':' + c); else this.cells.set(r + ':' + c, s); }
  getLastRow() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(':')[0]); return m; }
  getLastColumn() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(':')[1]); return m; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  getRange(r, c, nr, nc) { return new FakeRange(this, r, c, nr || 1, nc || 1); }
  getDataRange() { FakeSheet.reads++; return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  setFrozenRows() {}
  insertRowsAfter(after, n) {
    const moved = new Map();
    for (const [k, v] of this.cells) { const [r, c] = k.split(':').map(Number); moved.set((r > after ? r + n : r) + ':' + c, v); }
    this.cells = moved;
    this.maxRows += n;
  }
  // What a person sees in the cell, as text.
  text(r, c) { const v = this.get(r, c); return v instanceof Date ? 'DATE(' + v.toISOString() + ')' : String(v); }
  rows() {
    const out = [];
    for (let r = 1; r <= this.getLastRow(); r++) { const row = []; for (let c = 1; c <= this.getLastColumn(); c++) row.push(this.get(r, c)); out.push(row); }
    return out;
  }
}

FakeSheet.reads = 0;

// Google's script cache: strings only, at most 100 KB per entry.
function makeCache() {
  const store = new Map();
  const check = (k, v) => {
    if (typeof v !== 'string') throw new Error('Cache values must be strings.');
    if (Buffer.byteLength(v, 'utf8') > 100 * 1024) throw new Error('Argument too large: value');
    if (k.length > 250) throw new Error('Argument too large: key');
  };
  return {
    store,
    get: (k) => (store.has(k) ? store.get(k) : null),
    getAll: (keys) => { const o = {}; keys.forEach((k) => { if (store.has(k)) o[k] = store.get(k); }); return o; },
    put: (k, v) => { check(k, v); store.set(k, v); },
    putAll: (o) => { Object.keys(o).forEach((k) => check(k, o[k])); Object.keys(o).forEach((k) => store.set(k, o[k])); },
    remove: (k) => { store.delete(k); },
    removeAll: (keys) => { keys.forEach((k) => store.delete(k)); }
  };
}

class FakeRange {
  constructor(sheet, r, c, nr, nc) {
    if (r < 1 || c < 1 || r + nr - 1 > sheet.maxRows || c + nc - 1 > sheet.maxCols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    Object.assign(this, { sheet, r, c, nr, nc });
  }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sheet.get(this.r + i, this.c + j)); out.push(row); } return out; }
  setValues(vals) {
    if (vals.length !== this.nr || vals.some((row) => row.length !== this.nc)) throw new Error('The number of rows or columns in the data does not match the range.');
    vals.forEach((row, i) => row.forEach((v, j) => this.sheet.set(this.r + i, this.c + j, v)));
    return this;
  }
  setValue(v) { this.sheet.set(this.r, this.c, v); return this; }
  setNumberFormat(fmt) { this.sheet.formats.push({ r1: this.r, c1: this.c, r2: this.r + this.nr - 1, c2: this.c + this.nc - 1, fmt }); return this; }
  setFontWeight() { return this; }
}

function pad(n) { return String(n).padStart(2, '0'); }

const TEST_PASSCODE = '135790';

function makeGoogle() {
  const sheets = [new FakeSheet('Sheet1')];
  const ss = {
    getSheetByName: (n) => sheets.find((s) => s.name === n) || null,
    insertSheet: (n) => { const s = new FakeSheet(n); sheets.push(s); return s; },
    getSheets: () => sheets.slice(),
    deleteSheet: (s) => { sheets.splice(sheets.indexOf(s), 1); },
    getSpreadsheetTimeZone: () => 'America/New_York',
    toast: () => {}
  };
  const ui = {
    answers: [], alerts: [],
    Button: { OK: 'OK', CANCEL: 'CANCEL' }, ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL' },
    prompt() { const a = ui.answers.shift(); return { getSelectedButton: () => (a === null ? 'CANCEL' : 'OK'), getResponseText: () => a || '' }; },
    alert(title, msg) { ui.alerts.push({ title, msg }); },
    createMenu() { const m = { addItem: () => m, addSeparator: () => m, addToUi: () => {} }; return m; }
  };
  const sent = [];
  const cache = makeCache();
  const sandbox = {
    CacheService: { getScriptCache: () => cache },
    console: { log() {}, warn() {}, error() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush: () => {}, getUi: () => ui },
    ScriptApp: (() => {
      const triggers = [];
      const builder = (fn) => { const b = { timeBased: () => b, everyDays: () => b, atHour: (h) => { b.hour = h; return b; }, inTimezone: () => b, create: () => { triggers.push({ fn, hour: b.hour, getHandlerFunction: () => fn }); } }; return b; };
      return { triggers, newTrigger: builder, getProjectTriggers: () => triggers.slice(), deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1) };
    })(),
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType() { return this; }, getContent: () => s }) },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: (to, subject, body, opts) => sent.push({ to, subject, body, opts }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      // Like Apps Script, returns signed bytes (-128 to 127).
      computeDigest: (alg, text) => [...crypto.createHash('sha256').update(text, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d, tz, pattern) => pattern.replace(/'([^']*)'|yyyy|MM|dd|HH|mm/g, (t, lit) => {
        if (lit !== undefined) return lit;
        return { yyyy: String(d.getFullYear()), MM: pad(d.getMonth() + 1), dd: pad(d.getDate()), HH: pad(d.getHours()), mm: pad(d.getMinutes()) }[t];
      })
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CODE, 'utf8'), sandbox, { filename: 'Code.gs' });
  // Every leader gets the same known passcode in tests, and requests send it
  // unless a test gives its own. The real maker is kept for its own test.
  const realNewPasscode = sandbox.newPasscode_;
  sandbox.newPasscode_ = () => TEST_PASSCODE;
  const withPasscode = (body) => (typeof body === 'object' && body && body.passcode === undefined ? { ...body, passcode: TEST_PASSCODE } : body);
  const post = (body) => JSON.parse(sandbox.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(withPasscode(body)) } }).getContent());
  return { g: sandbox, ss, ui, sent, post, cache, realNewPasscode, sheet: (n) => ss.getSheetByName(n) };
}

function rowsAsObjects(sheet) {
  const [header, ...rest] = sheet.rows();
  return rest.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

function futureSaturday(weeks) {
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7) + 7 * (weeks || 0));
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

test('the bundle is current with core.js and sheet.js', () => {
  const root = path.join(__dirname, '..', 'backend');
  const bundle = fs.readFileSync(CODE, 'utf8');
  const core = fs.readFileSync(path.join(root, 'core.js'), 'utf8').replace(/\r\n/g, '\n');
  const sheet = fs.readFileSync(path.join(root, 'sheet.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(bundle.includes(core) && bundle.includes(sheet), 'run: node tools/build-gas.js');
});

test('full round trip through a fake Google Sheet', () => {
  const t = makeGoogle();

  // Set up: every tab, header and setting.
  t.g.setup();
  assert.equal(t.sheet('Sheet1'), null, 'the empty starter tab is removed');
  for (const name of ['Settings', 'Troops', 'Leaders', 'Families', 'Scouts', 'Adults', 'Booths', 'Shifts', 'Needs', 'Signups', 'Log']) {
    assert.ok(t.sheet(name), name + ' tab exists');
  }
  const settings = t.sheet('Settings');
  const before = settings.getLastRow();
  t.g.setup();
  assert.equal(settings.getLastRow(), before, 'running setup again adds nothing');
  const urlRow = rowsAsObjects(settings).findIndex((r) => r.key === 'site_url') + 2;
  settings.getRange(urlRow, 2).setValue('https://example.github.io/booths/');

  // Add two troops from the menu, the way a leader would.
  t.ui.answers.push('Troop 1111', 'Sam Rivera', 'tcc.1111@example.com');
  t.g.menuAddTroop();
  t.ui.answers.push('Troop 2222', 'Jordan Lee', 'tcc.2222@example.com');
  t.g.menuAddTroop();
  assert.equal(t.ui.alerts.length, 2);
  assert.match(t.ui.alerts[0].msg, /https:\/\/example\.github\.io\/booths\/#k=[0-9a-f]{64}/);
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  assert.match(t.ui.alerts[2].msg, /already in the list/, 'menu errors show as an alert');
  t.ui.answers.push(null);
  t.g.menuAddTroop();
  assert.equal(t.ui.alerts.length, 3, 'cancel does nothing');

  const leaders = rowsAsObjects(t.sheet('Leaders'));
  const troops = rowsAsObjects(t.sheet('Troops'));
  const A = leaders[0].token, B = leaders[1].token;
  const B_ID = troops[1].troop_id;
  t.g.menuShowLeaderLinks();
  assert.match(t.ui.alerts[3].msg, /Troop 2222, Jordan Lee/);

  // Families, through the web API.
  const fam = t.post({ action: 'admin.family.save', token: A, data: {
    contact_name: '-Rivera+', email: 'rivera@example.com', phone: '+1 555 0101',
    scouts: [{ first_name: 'Maya', last_initial: 'R', grade_level: 'Brownie' }],
    adults: [{ first_name: 'Sam', last_name: 'Rivera', phone: '0555' }]
  } });
  assert.equal(fam.ok, true, fam.error);
  const famB = t.post({ action: 'admin.family.save', token: B, data: {
    contact_name: 'Jordan Lee', email: 'lee@example.com',
    scouts: [{ first_name: 'Nora', last_initial: 'L', grade_level: 'Junior' }],
    adults: [{ first_name: 'Jordan', last_name: 'Lee' }]
  } });
  assert.equal(famB.ok, true, famB.error);
  const fRow = rowsAsObjects(t.sheet('Families'))[0];
  assert.equal(fRow.contact_name, '-Rivera+', 'text that looks like a formula is stored as plain text');
  assert.equal(fRow.phone, '+1 555 0101');
  assert.equal(rowsAsObjects(t.sheet('Adults'))[0].phone, '0555', 'leading zeros survive');

  // A joint booth.
  const date = futureSaturday(1);
  const booth = t.post({ action: 'admin.booth.save', token: A, data: {
    place_name: 'Sample Grocery', address: '1 Main St', date, start: '10:00', end: '14:00', status: 'confirmed', partner_troop_ids: [B_ID]
  } });
  assert.equal(booth.ok, true, booth.error);
  const bRow = rowsAsObjects(t.sheet('Booths'))[0];
  assert.equal(bRow.date, date, 'dates stay text');
  assert.equal(bRow.start, '10:00', 'times stay text');
  assert.equal(rowsAsObjects(t.sheet('Shifts')).length, 2);
  assert.equal(rowsAsObjects(t.sheet('Needs')).length, 4, 'two shifts times two troops');

  // Each family signs up on the first shift.
  const famBoard = t.post({ action: 'board', token: fam.data.token });
  assert.equal(famBoard.ok, true, famBoard.error);
  const shift = famBoard.data.booths[0].shifts[0];
  const su = t.post({ action: 'signup', token: fam.data.token, data: { shift_id: shift.shift_id, scout_ids: famBoard.data.me.scouts.map((s) => s.id), adult_ids: famBoard.data.me.adults.map((a) => a.id) } });
  assert.equal(su.ok, true, su.error);
  const leeBoard = t.post({ action: 'board', token: famB.data.token }).data;
  const su2 = t.post({ action: 'signup', token: famB.data.token, data: { shift_id: shift.shift_id, scout_ids: leeBoard.me.scouts.map((s) => s.id) } });
  assert.equal(su2.ok, true, su2.error);
  assert.equal(t.sent.length, 2, 'two confirmation emails');
  assert.equal(t.sent[0].to, 'rivera@example.com');
  assert.equal(t.sent[0].opts.replyTo, 'tcc.1111@example.com');
  assert.equal(t.sent[1].opts.replyTo, 'tcc.2222@example.com');

  // The leader sees both troops on the shared shift.
  const lead = t.post({ action: 'board', token: A }).data;
  const s0 = lead.booths[0].shifts[0];
  assert.deepEqual(s0.troops.map((x) => x.scouts.length), [1, 1]);
  assert.equal(s0.troops[0].adults[0].phone, '0555');

  // Drop: an update to an existing row by row number.
  const mine = su.data.booths[0].shifts[0].troops[0].scouts[0];
  const dropped = t.post({ action: 'drop', token: fam.data.token, data: { signup_id: mine.signup_id } });
  assert.equal(dropped.ok, true, dropped.error);
  const signups = rowsAsObjects(t.sheet('Signups'));
  assert.equal(signups.find((x) => x.signup_id === mine.signup_id).status, 'dropped');
  assert.equal(signups.filter((x) => x.status === 'signed').length, 2);
  assert.ok(t.sent.some((m) => /Shift dropped/.test(m.subject) && m.to === 'tcc.1111@example.com'));

  // The Log tab is written but never read back.
  assert.ok(rowsAsObjects(t.sheet('Log')).length >= 6);
});

test('cells typed by hand as dates, times and checkboxes are read correctly', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  const booths = t.sheet('Booths');
  // A leader types a row straight into the Booths tab after clearing the text format.
  booths.formats = [];
  const header = booths.rows()[0];
  const row = { booth_id: 'bo_hand', host_troop_id: rowsAsObjects(t.sheet('Troops'))[0].troop_id, place_name: 'Typed Store', address: '2 Elm', date: futureSaturday(2), start: '9:30', end: '11:30', shift_minutes: '120', status: 'confirmed' };
  booths.getRange(2, 1, 1, header.length).setValues([header.map((h) => row[h] || '')]);
  assert.ok(booths.get(2, header.indexOf('date') + 1) instanceof Date, 'the fake turned the date into a Date');
  assert.equal(t.sheet('Troops').get(2, 5), 'yes');
  t.sheet('Troops').getRange(2, 5).setValue(true);
  t.sheet('Troops').formats = [];
  t.sheet('Troops').getRange(2, 5).setValue('TRUE');
  const db = t.g.readDb_();
  assert.equal(db.booths[0].date, row.date);
  assert.equal(db.booths[0].start, '09:30');
  assert.equal(db.troops[0].active, 'yes');
});

test('bad requests get a friendly answer, and bugs do not leak details', () => {
  const t = makeGoogle();
  t.g.setup();
  assert.equal(t.post('not json').ok, false);
  const bad = t.post({ action: 'board', token: 'x'.repeat(64) });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /link isn.t working/);
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  const token = rowsAsObjects(t.sheet('Leaders'))[0].token;
  t.ss.deleteSheet(t.sheet('Shifts'));
  assert.equal(t.post({ action: 'board', token }).ok, true, 'the quick copy still answers');
  t.g.cacheClear_(); // the copy expires
  const broken = t.post({ action: 'board', token });
  assert.equal(broken.ok, false);
  assert.equal(broken.error, 'Something went wrong on our side. Try again in a minute.');
  assert.equal(JSON.parse(t.g.doGet().getContent()).ok, true);
});

test('many inserts grow the sheet past its starting size', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  const token = rowsAsObjects(t.sheet('Leaders'))[0].token;
  t.sheet('Log').maxRows = 5;
  for (let i = 0; i < 8; i++) {
    const out = t.post({ action: 'admin.family.save', token, data: { contact_name: 'Family ' + i, scouts: [], adults: [] } });
    assert.equal(out.ok, true, out.error);
  }
  assert.equal(rowsAsObjects(t.sheet('Log')).length, 8);
});

test('daily reminders: the menu installs one trigger, and the trigger emails once', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', 'tcc.1111@example.com');
  t.g.menuAddTroop();
  t.g.menuRemindersOn();
  t.g.menuRemindersOn();
  assert.equal(t.g.ScriptApp.triggers.length, 1, 'turning it on twice still leaves one trigger');
  assert.equal(t.g.ScriptApp.triggers[0].hour, 17);
  const token = rowsAsObjects(t.sheet('Leaders'))[0].token;
  const fam = t.post({ action: 'admin.family.save', token, data: { contact_name: 'Kim Tran', email: 'tran@example.com', scouts: [{ first_name: 'Ella', last_initial: 'T' }], adults: [] } });
  // A booth tomorrow, starting late enough that it has not started yet.
  const d = new Date(); d.setDate(d.getDate() + 1);
  const tomorrow = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const booth = t.post({ action: 'admin.booth.save', token, data: { place_name: 'Sample Grocery', address: '1 Main St', date: tomorrow, start: '22:00', end: '23:00', status: 'confirmed' } });
  assert.equal(booth.ok, true, booth.error);
  const board = t.post({ action: 'board', token: fam.data.token }).data;
  const su = t.post({ action: 'signup', token: fam.data.token, data: { shift_id: board.booths[0].shifts[0].shift_id, scout_ids: board.me.scouts.map((s) => s.id) } });
  assert.equal(su.ok, true, su.error);
  const before = t.sent.length;
  assert.equal(t.g.sendDailyReminders(), 1);
  assert.equal(t.sent.length, before + 1);
  assert.match(t.sent[t.sent.length - 1].subject, /^Reminder: cookie booth/);
  assert.ok(rowsAsObjects(t.sheet('Signups'))[0].reminded_at, 'the sign-up is marked');
  assert.equal(t.g.sendDailyReminders(), 0, 'a second run sends nothing');
  t.g.menuRemindersOff();
  assert.equal(t.g.ScriptApp.triggers.length, 0);
});

test('the quick copy: reads skip the Sheet, changes always read it', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  const A = rowsAsObjects(t.sheet('Leaders'))[0].token;

  FakeSheet.reads = 0;
  assert.equal(t.post({ action: 'board', token: A }).ok, true);
  assert.equal(t.post({ action: 'admin.families', token: A }).ok, true);
  assert.equal(FakeSheet.reads, 0, 'the menu action left a fresh copy, so reads never touch the Sheet');

  // A change reads the Sheet once and refreshes the copy.
  const fam = t.post({ action: 'admin.family.save', token: A, data: {
    contact_name: 'Tran', email: 'tran@example.com',
    scouts: [{ first_name: 'Ella', last_initial: 'T', grade_level: 'Junior' }],
    adults: [{ first_name: 'Kim', last_name: 'Tran', phone: '9105550102' }]
  } });
  assert.equal(fam.ok, true, fam.error);
  assert.equal(FakeSheet.reads, 10, 'one full read of the ten tabs for the change');
  const fams = t.post({ action: 'admin.families', token: A });
  assert.equal(FakeSheet.reads, 10, 'the next read comes from the refreshed copy');
  assert.equal(JSON.stringify(fams.data).includes('Ella'), true, 'and it includes the change');

  // A hand edit in the Sheet throws the copy away; the next read takes it from the Sheet.
  const troops = t.sheet('Troops');
  const labelCol = troops.rows()[0].indexOf('label') + 1;
  troops.getRange(2, labelCol).setValue('Troop 1111 Seahawks');
  t.g.onEdit();
  const b = t.post({ action: 'board', token: A });
  assert.equal(FakeSheet.reads, 20);
  assert.equal(JSON.stringify(b.data).includes('Seahawks'), true);
  t.post({ action: 'board', token: A });
  assert.equal(FakeSheet.reads, 20, 'and saved a new copy');
  assert.equal([...t.cache.store.keys()].filter((k) => k !== 'db.head').length, 1, 'old copies are removed');
});

test('a stale copy can never overfill a shift', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  const A = rowsAsObjects(t.sheet('Leaders'))[0].token;
  const save = (name) => t.post({ action: 'admin.family.save', token: A, data: {
    contact_name: name, email: name.toLowerCase() + '@example.com',
    scouts: [{ first_name: name + 'kid', last_initial: name[0], grade_level: 'Junior' }], adults: []
  } });
  assert.equal(save('Ames').ok, true);
  assert.equal(save('Bell').ok, true);
  const booth = t.post({ action: 'admin.booth.save', token: A, data: {
    place_name: 'Tiny Store', address: '1 Main St', date: futureSaturday(2), start: '10:00', end: '12:00', status: 'confirmed', source: 'troop'
  } });
  assert.equal(booth.ok, true, booth.error);
  const shiftRow = rowsAsObjects(t.sheet('Needs'))[0];
  assert.equal(t.post({ action: 'admin.needs.save', token: A, data: { shift_id: shiftRow.shift_id, scouts_max: 1, adults_min: 0, adults_max: 0 } }).ok, true);

  const fams = rowsAsObjects(t.sheet('Families'));
  const scouts = rowsAsObjects(t.sheet('Scouts'));
  const stale = t.cache.store.get('db.head');
  const staleParts = new Map([...t.cache.store].filter(([k]) => k !== 'db.head'));

  const first = t.post({ action: 'signup', token: fams[0].token, data: { shift_id: shiftRow.shift_id, scout_ids: [scouts[0].scout_id], adult_ids: [] } });
  assert.equal(first.ok, true, first.error);

  // Put back the copy from before that sign-up, as if it were stale.
  staleParts.forEach((v, k) => t.cache.store.set(k, v));
  t.cache.store.set('db.head', stale);
  const board = t.post({ action: 'board', token: fams[1].token });
  assert.equal(board.ok, true);
  const second = t.post({ action: 'signup', token: fams[1].token, data: { shift_id: shiftRow.shift_id, scout_ids: [scouts[1].scout_id], adult_ids: [] } });
  assert.equal(second.ok, false, 'the sign-up read the Sheet and saw the shift was full');
  assert.equal(rowsAsObjects(t.sheet('Signups')).length, 1);
});

test('the quick copy is split into parts under the 100 KB limit', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  const A = rowsAsObjects(t.sheet('Leaders'))[0].token;
  // 600 families with accented names: far more than a real season.
  const families = t.sheet('Families');
  const header = families.rows()[0];
  const troopId = rowsAsObjects(t.sheet('Troops'))[0].troop_id;
  const rows = [];
  for (let i = 0; i < 600; i++) {
    const r = { household_id: 'hh_' + i, troop_id: troopId, contact_name: 'Zoë Núñez-Ångström ' + i, email: 'family' + i + '@example.com', phone: '9105550' + String(100 + i), token: crypto.randomBytes(32).toString('hex'), active: 'yes', created_at: '2027-01-01T10:00', contact_pref: 'email' };
    rows.push(header.map((h) => r[h] || ''));
  }
  families.getRange(2, 1, rows.length, header.length).setValues(rows);
  t.g.cacheClear_();
  const f1 = t.post({ action: 'admin.families', token: A });
  assert.equal(f1.ok, true, f1.error);
  const parts = [...t.cache.store.keys()].filter((k) => k !== 'db.head').length;
  assert.ok(parts >= 2, 'split into ' + parts + ' parts');
  FakeSheet.reads = 0;
  const f2 = t.post({ action: 'admin.families', token: A });
  assert.equal(FakeSheet.reads, 0, 'served from the parts');
  assert.deepEqual(f2.data, f1.data, 'accented names come back the same');
});

test('adding a troop before site_url is set explains what to do, and shows no raw code', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  const msg = t.ui.alerts[0].msg;
  assert.match(msg, /No link yet: put the website address in site_url/);
  assert.doesNotMatch(msg, /[0-9a-f]{64}/, 'the bare link code is not shown');
  assert.match(msg, /Leader passcode: \d{6}/);
  assert.match(msg, /Send the link and the passcode separately/);
  // After setting site_url, Show leader links gives a working link.
  const settings = t.sheet('Settings');
  const row = rowsAsObjects(settings).findIndex((r) => r.key === 'site_url') + 2;
  settings.getRange(row, 2).setValue('https://example.github.io/booth-signup/');
  t.g.onEdit();
  t.g.menuShowLeaderLinks();
  assert.match(t.ui.alerts[1].msg, /Troop 1111, Sam Rivera:\nhttps:\/\/example\.github\.io\/booth-signup\/#k=[0-9a-f]{64}/);
});

test('leader passcodes: stored only as a hash, wrong tries counted, then locked, a new one unlocks', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  assert.match(t.ui.alerts[0].msg, new RegExp('Leader passcode: ' + TEST_PASSCODE));
  const leader = () => rowsAsObjects(t.sheet('Leaders'))[0];
  const token = leader().token;
  assert.match(leader().passcode_hash, /^[0-9a-f]{16}\$[0-9a-f]{64}$/, 'a salted hash');
  assert.ok(!JSON.stringify(t.sheet('Leaders').rows()).includes(TEST_PASSCODE), 'the passcode itself is not on the Sheet');

  assert.equal(t.post({ action: 'board', token, passcode: '' }).code, 'passcode_needed');
  assert.equal(t.post({ action: 'board', token }).ok, true, 'the right passcode works');
  t.post({ action: 'board', token }); // fills the quick copy
  const wrong = t.post({ action: 'board', token, passcode: '000000' });
  assert.equal(wrong.code, 'passcode_wrong');
  assert.match(wrong.error, /9 tries left/);
  assert.equal(String(leader().passcode_tries), '1', 'a wrong try on a read is still counted on the Sheet');
  for (let i = 0; i < 8; i++) t.post({ action: 'board', token, passcode: '000000' });
  assert.match(t.post({ action: 'board', token, passcode: '000000' }).error, /now locked/);
  assert.equal(t.post({ action: 'board', token }).code, 'passcode_locked', 'locked even with the right passcode');
  assert.equal(t.post({ action: 'admin.families', token }).code, 'passcode_locked');

  // The owner makes a new passcode from the menu: unlocked, old one stops working.
  t.g.newPasscode_ = () => '424242';
  t.ui.answers.push('troop 1111', 'sam rivera');
  t.g.menuNewPasscode();
  assert.match(t.ui.alerts.at(-1).msg, /New passcode for Sam Rivera \(Troop 1111\): 424242/);
  assert.equal(t.post({ action: 'board', token }).code, 'passcode_wrong', 'the old passcode stops working');
  assert.equal(t.post({ action: 'board', token, passcode: '424242' }).ok, true, 'the new one works, and the link is unlocked');
  assert.equal(t.post({ action: 'board', token, passcode: ' 424 242 ' }).ok, true, 'spaces are ignored');
  t.ui.answers.push('Troop 1111', 'Nobody');
  t.g.menuNewPasscode();
  assert.match(t.ui.alerts.at(-1).msg, /No leader by that name/);
});

test('leader passcodes: an older Sheet gets the new columns, and the switch turns them off', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', '');
  t.g.menuAddTroop();
  // Make the Leaders tab look like it did before passcodes.
  const sh = t.sheet('Leaders');
  const header = sh.rows()[0];
  for (const col of ['passcode_hash', 'passcode_tries']) {
    const c = header.indexOf(col) + 1;
    for (let r = 1; r <= sh.getLastRow(); r++) sh.cells.delete(r + ':' + c);
  }
  t.g.cacheClear_();
  const token = rowsAsObjects(sh)[0].token;
  const unset = t.post({ action: 'board', token });
  assert.equal(unset.code, 'passcode_unset');
  assert.match(unset.error, /New leader passcode/);
  t.ui.answers.push('Troop 1111', 'Sam Rivera');
  t.g.menuNewPasscode();
  assert.ok(sh.rows()[0].includes('passcode_hash'), 'the column is added back');
  assert.equal(t.post({ action: 'board', token }).ok, true);

  // leader_passcodes = no: the link alone works again.
  const settings = t.sheet('Settings');
  const row = rowsAsObjects(settings).findIndex((r) => r.key === 'leader_passcodes') + 2;
  assert.ok(row > 1, 'the setting is on the Settings tab');
  settings.getRange(row, 2).setValue('no');
  t.g.onEdit();
  assert.equal(t.post({ action: 'board', token, passcode: '' }).ok, true);
});

test('the real passcode maker and hash', () => {
  const t = makeGoogle();
  const seen = new Set();
  for (let i = 0; i < 200; i++) { const p = t.realNewPasscode(); assert.match(p, /^\d{6}$/); seen.add(p); }
  assert.ok(seen.size > 190, 'passcodes vary');
  assert.equal(t.g.sha256Hex_('abc'), crypto.createHash('sha256').update('abc').digest('hex'));
  assert.equal(t.g.sha256Hex_('é'), crypto.createHash('sha256').update('é', 'utf8').digest('hex'));
});

test('family-added adults: an older Sheet gets the notify_all column on the first save', () => {
  const t = makeGoogle();
  t.g.setup();
  t.ui.answers.push('Troop 1111', 'Sam Rivera', 'tcc@example.com');
  t.g.menuAddTroop();
  const token = rowsAsObjects(t.sheet('Leaders'))[0].token;
  const fam = t.post({ action: 'admin.family.save', token, data: { contact_name: 'Kim Tran', email: 'tran@example.com', scouts: [{ first_name: 'Ella', last_initial: 'T' }], adults: [{ first_name: 'Kim', last_name: 'Tran' }] } });
  assert.equal(fam.ok, true, fam.error);
  // Make the Adults tab look like it did before this column existed.
  const sh = t.sheet('Adults');
  const c = sh.rows()[0].indexOf('notify_all') + 1;
  assert.ok(c > 0);
  for (let r = 1; r <= sh.getLastRow(); r++) sh.cells.delete(r + ':' + c);
  t.g.cacheClear_();
  assert.ok(!sh.rows()[0].includes('notify_all'));

  const sentBefore = t.sent.length;
  const add = t.post({ action: 'family.adult.save', token: fam.data.token, data: { first_name: 'Dana', last_name: 'Tran', email: 'dana@example.com', notify_all: true } });
  assert.equal(add.ok, true, add.error);
  assert.ok(sh.rows()[0].includes('notify_all'), 'the column is added back');
  const dana = rowsAsObjects(sh).find((a) => a.first_name === 'Dana');
  assert.equal(dana.notify_all, 'yes');
  assert.equal(dana.email, 'dana@example.com');
  assert.equal(t.sent.length, sentBefore + 1, 'the troop contact got one email');
  assert.match(t.sent[t.sent.length - 1].subject, /^Adult added: Dana Tran/);
  const board = t.post({ action: 'board', token: fam.data.token }).data;
  assert.equal(board.me.adults.find((a) => a.first_name === 'Dana').notify_all, true, 'read back from the Sheet');
});
