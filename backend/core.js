/*
 * Booth sign-up: the rules.
 *
 * This file runs unchanged in two places:
 *   - Google Apps Script (bundled into dist/Code.gs by tools/build-gas.js)
 *   - Node, for the tests and the local dev server
 *
 * Everything here works on an in-memory copy of the Sheet ("db": one array of
 * row objects per tab). Nothing here touches Google, the disk or the network.
 * A write records "mutations" that the caller applies to the Sheet afterward,
 * and "emails" the caller sends. Every check runs before anything is changed,
 * so a refused request changes nothing.
 */
var Core = (function () {
  'use strict';

  // One entry per Sheet tab. The first column is always the row's id.
  var TABLES = {
    settings: { sheet: 'Settings', cols: ['key', 'value', 'notes'] },
    troops: { sheet: 'Troops', cols: ['troop_id', 'label', 'contact_name', 'contact_email', 'active'] },
    admins: { sheet: 'Leaders', cols: ['admin_id', 'troop_id', 'name', 'email', 'token', 'active', 'passcode_hash', 'passcode_tries'] },
    households: { sheet: 'Families', cols: ['household_id', 'troop_id', 'contact_name', 'email', 'phone', 'token', 'active', 'created_at'] },
    scouts: { sheet: 'Scouts', cols: ['scout_id', 'household_id', 'troop_id', 'first_name', 'last_initial', 'grade_level', 'active'] },
    adults: { sheet: 'Adults', cols: ['adult_id', 'household_id', 'troop_id', 'first_name', 'last_name', 'email', 'phone', 'active', 'notify_all'] },
    booths: { sheet: 'Booths', cols: ['booth_id', 'host_troop_id', 'partner_troop_ids', 'place_name', 'address', 'date', 'start', 'end', 'shift_minutes', 'source', 'status', 'notes', 'created_at', 'updated_at'] },
    shifts: { sheet: 'Shifts', cols: ['shift_id', 'booth_id', 'start', 'end', 'status'] },
    needs: { sheet: 'Needs', cols: ['need_id', 'shift_id', 'troop_id', 'scouts_max', 'adults_min', 'adults_max'] },
    signups: { sheet: 'Signups', cols: ['signup_id', 'shift_id', 'troop_id', 'household_id', 'person_type', 'person_id', 'status', 'created_at', 'updated_at', 'by', 'reminded_at'] },
    log: { sheet: 'Log', cols: ['log_id', 'at', 'who', 'action', 'details'] }
  };

  // Settings rows created by setup. Ratio numbers are placeholders until the
  // council's 2027 Booth Reference Guide confirms them.
  var DEFAULT_SETTINGS = [
    ['site_title', 'Cookie booth sign-up', 'Shown at the top of every page and as the email sender name.'],
    ['site_url', '', 'The sign-up website address, ending in a slash. Used to build family and leader links.'],
    ['api_id', '', 'Only when this copy uses a website it does not own: this copy\'s Apps Script deployment ID. It goes into every link so the website knows which Sheet to talk to.'],
    ['timezone', 'America/New_York', 'All booth dates and times are in this time zone.'],
    ['shift_minutes', '120', 'Default shift length when a booth is added.'],
    ['default_scouts_max', '6', 'Default most scouts per troop on each shift. Leave blank for no limit. Check the Booth Reference Guide.'],
    ['default_adults_min', '2', 'Default adults each troop needs on a shift for it to count as covered. Check the Booth Reference Guide.'],
    ['default_adults_max', '', 'Default most adults per troop on each shift. Leave blank for no limit.'],
    ['drop_cutoff_hours', '24', 'Families can drop a shift online until this many hours before it starts.'],
    ['fair_share_until', '', 'Optional date (YYYY-MM-DD). Before it, families can hold only fair_share_weekend_max weekend shifts per scout.'],
    ['fair_share_weekend_max', '2', 'Weekend shifts per scout allowed before fair_share_until.'],
    ['require_family_adult', 'no', 'yes: a family signing up a scout must also sign up one of its own adults on that shift.'],
    ['email_confirmations', 'yes', 'yes: email families when they sign up. Cancelling a booth always emails the families signed up for it.'],
    ['email_leaders_on_drop', 'yes', 'yes: email the troop contact when a family drops a shift.'],
    ['email_reminders', 'yes', 'yes: email families a reminder before their shift. Turn it on with Booth sign-up > Turn on daily reminders.'],
    ['families_edit_adults', 'yes', 'yes: families can add, change and remove their own adults from their page. Scouts are always added by leaders.'],
    ['email_leaders_on_new_adult', 'yes', 'yes: email the troop contact when a family adds an adult.'],
    ['reminder_days_before', '1', 'How many days before a shift the reminder email goes out.'],
    ['reminder_hour', '17', 'Hour of the day (0 to 23) the daily reminder emails go out. Run Turn on daily reminders again after changing it.'],
    ['days_ahead_admin', '28', 'How many days ahead the leader Coverage page lists. If nothing is booked that soon, it shows the next booth.'],
    ['leader_passcodes', 'yes', 'yes: a leader link also needs the leader\'s passcode, asked for once on each phone or computer. Make or reset one with Booth sign-up > New leader passcode.']
  ];

  // Wrong passcodes allowed before a leader link locks. A new passcode unlocks it.
  var PASSCODE_TRIES = 10;
  var PASSCODE_UNSET_MSG = 'This leader link needs a passcode, and none is set yet. Ask the person who runs your sign-up Sheet to use Booth sign-up > New leader passcode.';
  var PASSCODE_LOCKED_MSG = 'This leader link is locked after too many wrong passcodes. Ask the person who runs your sign-up Sheet for a new passcode.';

  var GRADE_LEVELS = ['Daisy', 'Brownie', 'Junior', 'Cadette', 'Senior', 'Ambassador'];
  var SOURCES = { troop: 'Troop secured', lottery: 'Council lottery', fcfs: 'Council first come first serve', other: 'Other' };
  var BOOTH_STATUSES = { requested: 'Requested', confirmed: 'Confirmed', cancelled: 'Cancelled' };
  var SIGNUP_STATUSES = { signed: 'Signed up', attended: 'Came', no_show: 'No show', dropped: 'Dropped' };
  var LINK_MSG = 'This link isn’t working. Ask your troop for a new one.';

  class UserError extends Error {
    constructor(message, code) { super(message); this.name = 'UserError'; this.isUserError = true; this.code = code || ''; }
  }
  function fail(message, code) { throw new UserError(message, code); }

  // ---------- small helpers ----------

  function str(v) { return v === null || v === undefined ? '' : String(v).trim(); }
  function int(v, fallback) { var n = parseInt(str(v), 10); return isNaN(n) ? fallback : n; }
  function yes(v) { return v === true || /^(yes|y|true|1|x)$/i.test(str(v)); }
  function isActive(row) { return str(row.active) === '' || yes(row.active); }
  function arr(v) { return Array.isArray(v) ? v : (v === undefined || v === null || v === '' ? [] : [v]); }
  function uniq(list) { var seen = {}, out = []; list.forEach(function (x) { x = str(x); if (x && !seen[x]) { seen[x] = 1; out.push(x); } }); return out; }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function familiesText(n) { return n + (n === 1 ? ' family' : ' families'); }

  // Text typed by people. Trims it, caps its length, and strips characters a
  // spreadsheet would treat as the start of a formula.
  function clean(v, max) {
    var s = str(v).replace(/[\r\n\t]+/g, ' ');
    if (!/^\+[\d\s().-]+$/.test(s)) s = s.replace(/^[=+@\s]+/, ''); // a phone number may keep its leading +
    return s.length > (max || 200) ? s.slice(0, max || 200) : s;
  }

  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var TIME_RE = /^(\d{1,2}):(\d{2})$/;
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function validDate(v) {
    var m = DATE_RE.exec(str(v));
    if (!m) return false;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  function normTime(v) {
    var m = TIME_RE.exec(str(v));
    if (!m || +m[1] > 23 || +m[2] > 59) return '';
    return (m[1].length === 1 ? '0' + m[1] : m[1]) + ':' + m[2];
  }
  function toMinutes(t) { var p = t.split(':'); return +p[0] * 60 + +p[1]; }
  function fromMinutes(m) { var h = Math.floor(m / 60), mm = m % 60; return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm; }
  function stamp(date, time) { return date + 'T' + time; }
  function stampMs(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  }
  function minutesBetween(a, b) { return (stampMs(b) - stampMs(a)) / 60000; }
  function weekday(date) { var m = DATE_RE.exec(date); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay(); }
  function isWeekend(date) { var d = weekday(date); return d === 0 || d === 6; }
  function fmtDate(date) {
    if (!validDate(date)) return date;
    var m = DATE_RE.exec(date);
    return DAYS[weekday(date)] + ', ' + MONTHS[+m[2] - 1] + ' ' + (+m[3]);
  }
  function fmtTime(t) {
    if (!normTime(t)) return t;
    var mins = toMinutes(normTime(t)), h = Math.floor(mins / 60), mm = mins % 60;
    var suffix = h < 12 ? 'AM' : 'PM', h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + suffix;
  }
  function fmtRange(a, b) { return fmtTime(a) + ' to ' + fmtTime(b); }

  // Split a booth's hours into shifts. A leftover under 30 minutes joins the
  // last shift instead of becoming a shift of its own.
  function splitShifts(start, end, len) {
    var s = toMinutes(start), e = toMinutes(end), out = [];
    while (s < e) {
      var next = Math.min(s + len, e);
      if (e - next > 0 && e - next < 30) next = e;
      out.push([fromMinutes(s), fromMinutes(next)]);
      s = next;
    }
    return out;
  }

  function scoutName(s) {
    if (!s) return 'Unknown scout';
    var li = str(s.last_initial).charAt(0).toUpperCase();
    return str(s.first_name) + (li ? ' ' + li + '.' : '');
  }
  function adultShort(a) {
    if (!a) return 'Unknown adult';
    var li = str(a.last_name).charAt(0).toUpperCase();
    return str(a.first_name) + (li ? ' ' + li + '.' : '');
  }
  function adultFull(a) { return a ? (str(a.first_name) + ' ' + str(a.last_name)).trim() : 'Unknown adult'; }
  function firstName(full) { return str(full).split(/\s+/)[0] || ''; }
  function joinNames(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
  function addDays(date, n) { var m = DATE_RE.exec(date); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)).toISOString().slice(0, 10); }

  // Families hear from the sign-up by email only. A family with no email
  // address gets nothing, so leaders see that on the Families page.
  function hasEmail(hh) { return !!hh && EMAIL_RE.test(str(hh.email)); }

  // Who gets an email about some of a family's shifts: the family email, each
  // adult who asked for all of the family's shifts, and each adult who asked
  // for only their own when one of those shifts is theirs (adultIds). Each
  // address once, even if two people share it.
  function familyInbox(ctx, hh, adultIds) {
    var out = [], seen = {}, theirs = {};
    if (!hh) return out;
    arr(adultIds).forEach(function (id) { theirs[str(id)] = 1; });
    function add(email) {
      var e = str(email), k = e.toLowerCase();
      if (EMAIL_RE.test(e) && !seen[k]) { seen[k] = 1; out.push(e); }
    }
    add(hh.email);
    ctx.db.adults.forEach(function (a) {
      if (str(a.household_id) !== str(hh.household_id) || !isActive(a)) return;
      if (yes(a.notify_all) || theirs[str(a.adult_id)]) add(a.email);
    });
    return out;
  }
  function adultIdsOf(signups) { return signups.filter(function (su) { return su.person_type === 'adult'; }).map(function (su) { return str(su.person_id); }); }
  // A family on a booth that someone will hear from by email.
  function reachable(ctx, x) { return familyInbox(ctx, x.hh, adultIdsOf(x.signups)).length > 0; }

  // ---------- db and context ----------

  function emptyDb() {
    var db = {};
    Object.keys(TABLES).forEach(function (k) { db[k] = []; });
    return db;
  }
  function ensureTables(db) { Object.keys(TABLES).forEach(function (k) { if (!Array.isArray(db[k])) db[k] = []; }); }

  function settingsMap(db) {
    var m = {};
    DEFAULT_SETTINGS.forEach(function (d) { m[d[0]] = d[1]; });
    (db.settings || []).forEach(function (r) { var k = str(r.key); if (k) m[k] = str(r.value); });
    return m;
  }

  function makeCtx(db, env) {
    ensureTables(db);
    var settings = settingsMap(db);
    var tz = settings.timezone || 'America/New_York';
    return { db: db, env: env, settings: settings, now: env.nowIn(tz), mutations: [], emails: [] };
  }

  function blankRow(table, values) {
    var row = {};
    TABLES[table].cols.forEach(function (c) { row[c] = ''; });
    Object.keys(values).forEach(function (k) { row[k] = values[k] === undefined || values[k] === null ? '' : String(values[k]); });
    return row;
  }
  function insert(ctx, table, values) {
    var row = blankRow(table, values);
    ctx.db[table].push(row);
    ctx.mutations.push({ table: table, op: 'insert', row: row });
    return row;
  }
  function update(ctx, table, row, changes) {
    Object.keys(changes).forEach(function (k) { row[k] = changes[k] === undefined || changes[k] === null ? '' : String(changes[k]); });
    ctx.mutations.push({ table: table, op: 'update', id: row[TABLES[table].cols[0]], row: row });
  }
  function byId(ctx, table, id) {
    id = str(id);
    if (!id) return null;
    var key = TABLES[table].cols[0], rows = ctx.db[table];
    for (var i = 0; i < rows.length; i++) if (str(rows[i][key]) === id) return rows[i];
    return null;
  }
  function troopLabel(ctx, id) { var t = byId(ctx, 'troops', id); return t ? str(t.label) : 'Another troop'; }

  // ---------- who is asking ----------

  // A leader passcode is stored as "salt$hash" (SHA-256 of salt:passcode), never as
  // the passcode itself. A wrong one is counted by the caller (passcodeFailed),
  // because the check itself may run on a read-only copy of the data.
  function hashPasscode(env, passcode, salt) {
    salt = salt || env.newToken().slice(0, 16);
    return salt + '$' + env.hash(salt + ':' + passcode);
  }
  function checkPasscode(ctx, a, passcode) {
    var stored = str(a.passcode_hash), tries = int(a.passcode_tries, 0);
    if (stored.indexOf('$') < 1) fail(PASSCODE_UNSET_MSG, 'passcode_unset');
    if (tries >= PASSCODE_TRIES) fail(PASSCODE_LOCKED_MSG, 'passcode_locked');
    var p = str(passcode).replace(/\s+/g, '');
    if (!p) fail('Enter your leader passcode.', 'passcode_needed');
    if (hashPasscode(ctx.env, p, stored.split('$')[0]) !== stored) {
      var left = PASSCODE_TRIES - tries - 1;
      var err = new UserError(left > 0
        ? 'That passcode isn’t right. ' + (left === 1 ? '1 try' : left + ' tries') + ' left before this link locks.'
        : 'That passcode isn’t right, and this leader link is now locked. Ask the person who runs your sign-up Sheet for a new passcode.', 'passcode_wrong');
      err.adminId = str(a.admin_id);
      throw err;
    }
  }

  function authenticate(ctx, token, passcode) {
    token = str(token);
    if (token.length < 20) fail(LINK_MSG, 'link');
    var i, troop;
    for (i = 0; i < ctx.db.admins.length; i++) {
      var a = ctx.db.admins[i];
      if (str(a.token) === token && isActive(a)) {
        troop = byId(ctx, 'troops', a.troop_id);
        if (!troop || !isActive(troop)) fail(LINK_MSG, 'link');
        if (yes(ctx.settings.leader_passcodes)) checkPasscode(ctx, a, passcode);
        return { role: 'admin', admin: a, troop: troop, troop_id: str(troop.troop_id), who: str(a.admin_id) };
      }
    }
    for (i = 0; i < ctx.db.households.length; i++) {
      var h = ctx.db.households[i];
      if (str(h.token) === token && isActive(h)) {
        troop = byId(ctx, 'troops', h.troop_id);
        if (!troop || !isActive(troop)) fail(LINK_MSG, 'link');
        return { role: 'family', household: h, troop: troop, troop_id: str(troop.troop_id), who: str(h.household_id) };
      }
    }
    fail(LINK_MSG, 'link');
  }

  // ---------- booths, shifts, coverage ----------

  function boothTroops(b) {
    var ids = [str(b.host_troop_id)];
    str(b.partner_troop_ids).split(',').forEach(function (p) { p = p.trim(); if (p && ids.indexOf(p) < 0) ids.push(p); });
    return ids;
  }
  function shiftsOf(ctx, boothId) {
    return ctx.db.shifts
      .filter(function (s) { return str(s.booth_id) === str(boothId) && str(s.status) !== 'removed'; })
      .sort(function (a, b) { return str(a.start) < str(b.start) ? -1 : 1; });
  }
  function needOf(ctx, shiftId, troopId) {
    var rows = ctx.db.needs;
    for (var i = 0; i < rows.length; i++) if (str(rows[i].shift_id) === str(shiftId) && str(rows[i].troop_id) === str(troopId)) return rows[i];
    return null;
  }
  function isLive(su) { var s = str(su.status); return s === 'signed' || s === 'attended' || s === 'no_show'; }
  function liveSignups(ctx, shiftId, troopId) {
    return ctx.db.signups.filter(function (su) {
      return str(su.shift_id) === str(shiftId) && isLive(su) && (troopId === undefined || str(su.troop_id) === str(troopId));
    });
  }
  function person(ctx, type, id) { return byId(ctx, type === 'scout' ? 'scouts' : 'adults', id); }
  function personLabel(ctx, type, id) { var p = person(ctx, type, id); return type === 'scout' ? scoutName(p) : adultShort(p); }

  // A blank maximum on the Needs tab means no limit (null here). A troop with
  // no Needs row for a shift isn't on it.
  function maxOf(v) { var t = str(v); return t === '' ? null : Math.max(0, int(t, 0)); }
  function capsOf(need) {
    if (!need) return { scoutsMax: 0, adultsMin: 0, adultsMax: 0 };
    var scoutsMax = maxOf(need.scouts_max), adultsMin = Math.max(0, int(need.adults_min, 0)), adultsMax = maxOf(need.adults_max);
    if (adultsMax !== null) adultsMax = Math.max(adultsMin, adultsMax);
    return { scoutsMax: scoutsMax, adultsMin: adultsMin, adultsMax: adultsMax };
  }
  // Spots left, or null when there's no limit.
  function spotsLeft(max, taken) { return max === null ? null : Math.max(0, max - taken); }

  // What one troop has, and still needs, on one shift.
  function troopCoverage(ctx, shift, troopId, need) {
    var sus = liveSignups(ctx, shift.shift_id, troopId);
    var scouts = sus.filter(function (su) { return su.person_type === 'scout'; });
    var adults = sus.filter(function (su) { return su.person_type === 'adult'; });
    var caps = capsOf(need);
    var status;
    if (caps.scoutsMax === 0 && caps.adultsMax === 0) status = { code: 'off', text: 'Not on this shift' };
    else if (!scouts.length && !adults.length) status = { code: 'open', text: 'Open' };
    else if (adults.length < caps.adultsMin) status = { code: 'need', text: 'Needs ' + plural(caps.adultsMin - adults.length, 'more adult') };
    else if (!scouts.length) status = { code: 'need', text: 'Needs scouts' };
    else status = { code: 'ok', text: caps.scoutsMax !== null && scouts.length >= caps.scoutsMax ? 'Full' : 'Covered' };
    return {
      scouts: scouts, adults: adults, caps: caps, status: status,
      scoutSpots: spotsLeft(caps.scoutsMax, scouts.length),
      adultSpots: spotsLeft(caps.adultsMax, adults.length)
    };
  }

  function personView(ctx, viewer, su) {
    var type = su.person_type, p = person(ctx, type, su.person_id);
    var v = { name: type === 'scout' ? scoutName(p) : adultShort(p), status: str(su.status), type: type };
    if (viewer.role === 'family') {
      if (str(su.household_id) === str(viewer.household.household_id)) {
        v.mine = true;
        v.signup_id = str(su.signup_id);
        v.person_id = str(su.person_id);
        v.can_drop = canFamilyDrop(ctx, su);
      }
    } else {
      v.signup_id = str(su.signup_id);
      v.person_id = str(su.person_id);
      v.troop_id = str(su.troop_id);
      v.own = str(su.troop_id) === viewer.troop_id;
      if (type === 'adult') {
        v.name = adultFull(p);
        v.phone = p ? str(p.phone) : '';
      }
    }
    return v;
  }

  function shiftStart(ctx, su) {
    var sh = byId(ctx, 'shifts', su.shift_id), b = sh && byId(ctx, 'booths', sh.booth_id);
    return sh && b ? stamp(str(b.date), str(sh.start)) : '';
  }
  function canFamilyDrop(ctx, su) {
    if (str(su.status) !== 'signed') return false;
    var start = shiftStart(ctx, su);
    if (!start) return false;
    var cutoff = Math.max(0, int(ctx.settings.drop_cutoff_hours, 24)) * 60;
    return minutesBetween(ctx.now, start) >= cutoff;
  }

  function boothView(ctx, viewer, b) {
    var isAdmin = viewer.role === 'admin', troops = boothTroops(b);
    var view = {
      booth_id: str(b.booth_id), place_name: str(b.place_name), address: str(b.address),
      date: str(b.date), date_text: fmtDate(str(b.date)), start: str(b.start), end: str(b.end),
      time_text: fmtRange(str(b.start), str(b.end)), notes: str(b.notes), status: str(b.status) || 'requested',
      joint: troops.length > 1, host_troop_id: troops[0], host_label: troopLabel(ctx, troops[0]),
      troops: troops.map(function (id) { return { troop_id: id, label: troopLabel(ctx, id) }; }),
      shifts: []
    };
    if (isAdmin) {
      view.source = str(b.source);
      view.can_edit = troops[0] === viewer.troop_id;
      view.shift_minutes = str(b.shift_minutes);
    }
    shiftsOf(ctx, b.booth_id).forEach(function (sh) {
      var startStamp = stamp(view.date, str(sh.start)), endStamp = stamp(view.date, str(sh.end));
      var sv = {
        shift_id: str(sh.shift_id), start: str(sh.start), end: str(sh.end), time_text: fmtRange(str(sh.start), str(sh.end)),
        started: startStamp <= ctx.now, ended: endStamp <= ctx.now, troops: []
      };
      troops.forEach(function (tid) {
        var cov = troopCoverage(ctx, sh, tid, needOf(ctx, sh.shift_id, tid));
        if (!isAdmin && cov.status.code === 'off') return;
        sv.troops.push({
          troop_id: tid, label: troopLabel(ctx, tid), mine: tid === viewer.troop_id,
          scouts_max: cov.caps.scoutsMax, adults_min: cov.caps.adultsMin, adults_max: cov.caps.adultsMax,
          scout_spots: cov.scoutSpots, adult_spots: cov.adultSpots, status: cov.status,
          scouts: cov.scouts.map(function (su) { return personView(ctx, viewer, su); }),
          adults: cov.adults.map(function (su) { return personView(ctx, viewer, su); })
        });
      });
      view.shifts.push(sv);
    });
    return view;
  }

  function householdOnBooth(ctx, householdId, boothId) {
    var shiftIds = {};
    ctx.db.shifts.forEach(function (s) { if (str(s.booth_id) === str(boothId)) shiftIds[str(s.shift_id)] = 1; });
    return ctx.db.signups.some(function (su) { return shiftIds[str(su.shift_id)] && str(su.household_id) === str(householdId) && isLive(su); });
  }

  function sortBooths(list) {
    return list.sort(function (a, b) {
      var ka = str(a.date) + str(a.start), kb = str(b.date) + str(b.start);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }

  function visibleBooths(ctx, viewer, opts) {
    var today = ctx.now.slice(0, 10);
    var list = ctx.db.booths.filter(function (b) { return boothTroops(b).indexOf(viewer.troop_id) >= 0; });
    if (viewer.role === 'family') {
      var hid = str(viewer.household.household_id);
      list = list.filter(function (b) { return str(b.status) === 'confirmed' || householdOnBooth(ctx, hid, b.booth_id); });
    }
    if (opts.booth_id) list = list.filter(function (b) { return str(b.booth_id) === str(opts.booth_id); });
    else if (!opts.include_past) list = list.filter(function (b) { return str(b.date) >= today; });
    return sortBooths(list);
  }

  function troopPublic(t) {
    return { troop_id: str(t.troop_id), label: str(t.label), contact_name: str(t.contact_name), contact_email: str(t.contact_email) };
  }

  function familyBoard(ctx, viewer) {
    var hh = viewer.household, hid = str(hh.household_id);
    return {
      role: 'family',
      site_title: ctx.settings.site_title,
      now: ctx.now,
      troop: troopPublic(viewer.troop),
      me: {
        household_id: hid,
        contact_name: str(hh.contact_name),
        emailed: yes(ctx.settings.email_confirmations) && familyInbox(ctx, hh, []).length > 0,
        email: str(hh.email), phone: str(hh.phone),
        scouts: ctx.db.scouts.filter(function (s) { return str(s.household_id) === hid && isActive(s); })
          .map(function (s) { return { id: str(s.scout_id), name: scoutName(s) }; }),
        // The family's own adults, in full, so they can fix names and emails.
        adults: ctx.db.adults.filter(function (a) { return str(a.household_id) === hid && isActive(a); })
          .map(function (a) {
            return { id: str(a.adult_id), name: adultShort(a), first_name: str(a.first_name), last_name: str(a.last_name),
              email: str(a.email), phone: str(a.phone), notify_all: yes(a.notify_all) };
          })
      },
      settings: { drop_cutoff_hours: int(ctx.settings.drop_cutoff_hours, 24), timezone: str(ctx.settings.timezone),
        families_edit_adults: yes(ctx.settings.families_edit_adults) },
      booths: visibleBooths(ctx, viewer, {}).map(function (b) { return boothView(ctx, viewer, b); })
    };
  }

  function adminBoard(ctx, viewer, opts) {
    var tid = viewer.troop_id, s = ctx.settings;
    return {
      role: 'admin',
      site_title: s.site_title,
      now: ctx.now,
      troop: troopPublic(viewer.troop),
      admin: { name: str(viewer.admin.name) },
      settings: {
        shift_minutes: int(s.shift_minutes, 120), default_scouts_max: maxOf(s.default_scouts_max),
        default_adults_min: int(s.default_adults_min, 2), default_adults_max: maxOf(s.default_adults_max),
        days_ahead_admin: int(s.days_ahead_admin, 28), drop_cutoff_hours: int(s.drop_cutoff_hours, 24),
        site_url: str(s.site_url), api_id: str(s.api_id),
        timezone: str(s.timezone), families_edit_adults: yes(s.families_edit_adults)
      },
      troops: ctx.db.troops.filter(isActive).map(function (t) { return { troop_id: str(t.troop_id), label: str(t.label) }; }),
      people: {
        scouts: ctx.db.scouts.filter(function (x) { return str(x.troop_id) === tid && isActive(x); })
          .map(function (x) { return { id: str(x.scout_id), name: scoutName(x), household_id: str(x.household_id) }; })
          .sort(byName),
        adults: ctx.db.adults.filter(function (x) { return str(x.troop_id) === tid && isActive(x); })
          .map(function (x) { return { id: str(x.adult_id), name: adultFull(x), household_id: str(x.household_id) }; })
          .sort(byName)
      },
      booths: visibleBooths(ctx, viewer, opts).map(function (b) { return boothView(ctx, viewer, b); })
    };
  }
  function byName(a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; }

  // ---------- sign up and drop ----------

  function checkPerson(ctx, viewer, type, id) {
    var p = person(ctx, type, id);
    if (!p || !isActive(p)) fail('One of the people you picked is no longer listed. Reload the page and try again.');
    if (viewer.role === 'family' && str(p.household_id) !== str(viewer.household.household_id)) fail('You can only sign up people in your own family.');
    if (viewer.role === 'admin' && str(p.troop_id) !== viewer.troop_id) fail('You can only sign up people in your own troop.');
    return { type: type, id: str(id), name: type === 'scout' ? scoutName(p) : adultShort(p), household_id: str(p.household_id), troop_id: str(p.troop_id) };
  }

  function findClash(ctx, p, date, start, end, shiftId) {
    var s = toMinutes(start), e = toMinutes(end);
    var mine = ctx.db.signups.filter(function (su) {
      return su.person_type === p.type && str(su.person_id) === p.id && isLive(su) && str(su.shift_id) !== str(shiftId);
    });
    for (var i = 0; i < mine.length; i++) {
      var sh = byId(ctx, 'shifts', mine[i].shift_id), b = sh && byId(ctx, 'booths', sh.booth_id);
      if (!sh || !b || str(b.status) === 'cancelled' || str(sh.status) === 'removed' || str(b.date) !== date) continue;
      if (toMinutes(str(sh.start)) < e && s < toMinutes(str(sh.end))) return 'at ' + str(b.place_name) + ', ' + fmtRange(str(sh.start), str(sh.end));
    }
    return '';
  }

  function weekendShiftsBefore(ctx, scoutId, until) {
    return ctx.db.signups.filter(function (su) {
      if (su.person_type !== 'scout' || str(su.person_id) !== scoutId || !isLive(su)) return false;
      var sh = byId(ctx, 'shifts', su.shift_id), b = sh && byId(ctx, 'booths', sh.booth_id);
      return sh && b && str(b.status) !== 'cancelled' && str(sh.status) !== 'removed' && str(b.date) < until && isWeekend(str(b.date));
    }).length;
  }

  function actSignup(ctx, viewer, d) {
    var shift = byId(ctx, 'shifts', d.shift_id);
    if (!shift || str(shift.status) === 'removed') fail('That shift is no longer listed. Reload the page to see the current shifts.');
    var booth = byId(ctx, 'booths', shift.booth_id);
    if (!booth) fail('That booth is no longer listed.');
    var troopId = viewer.troop_id, isFamily = viewer.role === 'family';
    if (boothTroops(booth).indexOf(troopId) < 0) fail('Your troop isn’t on this booth.');
    var st = str(booth.status);
    if (st === 'cancelled') fail('This booth was cancelled.');
    if (isFamily && st !== 'confirmed') fail('This booth isn’t open for sign-ups yet.');
    if (isFamily && stamp(str(booth.date), str(shift.start)) <= ctx.now) fail('This shift has already started.');
    var need = needOf(ctx, shift.shift_id, troopId);
    var cov = troopCoverage(ctx, shift, troopId, need);
    if (cov.status.code === 'off') fail('Your troop isn’t taking this shift.');

    var people = [];
    uniq(arr(d.scout_ids)).forEach(function (id) { people.push(checkPerson(ctx, viewer, 'scout', id)); });
    uniq(arr(d.adult_ids)).forEach(function (id) { people.push(checkPerson(ctx, viewer, 'adult', id)); });
    if (!people.length) fail('Pick at least one scout or adult.');

    var already = {};
    cov.scouts.concat(cov.adults).forEach(function (su) { already[su.person_type + ':' + str(su.person_id)] = 1; });
    people.forEach(function (p) { if (already[p.type + ':' + p.id]) fail(p.name + ' is already on this shift.'); });

    var addScouts = people.filter(function (p) { return p.type === 'scout'; });
    var addAdults = people.filter(function (p) { return p.type === 'adult'; });
    if (cov.scoutSpots !== null && addScouts.length > cov.scoutSpots) fail(cov.scoutSpots === 0 ? 'The scout spots on this shift are full.' : 'Only ' + plural(cov.scoutSpots, 'scout spot') + ' left on this shift.');
    if (cov.adultSpots !== null && addAdults.length > cov.adultSpots) fail(cov.adultSpots === 0 ? 'The adult spots on this shift are full.' : 'Only ' + plural(cov.adultSpots, 'adult spot') + ' left on this shift.');

    people.forEach(function (p) {
      var clash = findClash(ctx, p, str(booth.date), str(shift.start), str(shift.end), shift.shift_id);
      if (clash) fail(p.name + ' is already signed up ' + clash + '.');
    });

    if (isFamily) {
      var until = str(ctx.settings.fair_share_until), max = int(ctx.settings.fair_share_weekend_max, 0);
      if (validDate(until) && max > 0 && str(booth.date) < until && isWeekend(str(booth.date))) {
        addScouts.forEach(function (p) {
          var n = weekendShiftsBefore(ctx, p.id, until);
          if (n + 1 > max) fail(p.name + ' already has ' + plural(n, 'weekend shift') + '. More open up on ' + fmtDate(until) + ', so every scout gets a turn first.');
        });
      }
      if (yes(ctx.settings.require_family_adult) && addScouts.length && !addAdults.length) {
        var hid = str(viewer.household.household_id);
        var familyAdultThere = cov.adults.some(function (su) { return str(su.household_id) === hid; });
        if (!familyAdultThere) fail('Pick an adult from your family to come with your scout.');
      }
    }

    people.forEach(function (p) {
      insert(ctx, 'signups', {
        signup_id: ctx.env.newId('su'), shift_id: str(shift.shift_id), troop_id: troopId, household_id: p.household_id,
        person_type: p.type, person_id: p.id, status: 'signed', created_at: ctx.now, updated_at: ctx.now, by: viewer.who
      });
    });
    queueConfirmations(ctx, booth, shift, people);
    logAction(ctx, viewer, 'signup', 'shift ' + str(shift.shift_id) + ', ' + plural(people.length, 'person'));
    return isFamily ? familyBoard(ctx, viewer) : { ok: true };
  }

  function actDrop(ctx, viewer, d) {
    var su = byId(ctx, 'signups', d.signup_id);
    if (!su || !isLive(su)) fail('That sign-up is already gone. Reload the page to see the current list.');
    var isFamily = viewer.role === 'family';
    if (isFamily && str(su.household_id) !== str(viewer.household.household_id)) fail('You can only change your own family’s sign-ups.');
    if (!isFamily && str(su.troop_id) !== viewer.troop_id) fail('Only ' + troopLabel(ctx, su.troop_id) + '’s leaders can change that sign-up.');
    if (isFamily && !canFamilyDrop(ctx, su)) {
      fail('It’s too close to the shift to drop it here. Please contact ' + (str(viewer.troop.contact_name) || 'your troop cookie coordinator') + ' directly.');
    }
    update(ctx, 'signups', su, { status: 'dropped', updated_at: ctx.now, by: viewer.who });
    if (isFamily) queueDropNotice(ctx, viewer, su);
    logAction(ctx, viewer, 'drop', 'signup ' + str(su.signup_id));
    return isFamily ? familyBoard(ctx, viewer) : { ok: true };
  }

  function actMark(ctx, viewer, d) {
    var su = byId(ctx, 'signups', d.signup_id);
    if (!su || !isLive(su)) fail('That sign-up is no longer active.');
    if (str(su.troop_id) !== viewer.troop_id) fail('Only ' + troopLabel(ctx, su.troop_id) + '’s leaders can mark that sign-up.');
    var status = str(d.status);
    if (['signed', 'attended', 'no_show'].indexOf(status) < 0) fail('Unknown attendance mark.');
    update(ctx, 'signups', su, { status: status, updated_at: ctx.now, by: viewer.who });
    logAction(ctx, viewer, 'mark', 'signup ' + str(su.signup_id) + ' ' + status);
    return { ok: true };
  }

  // ---------- booths (leaders) ----------

  // Spots from a form. A blank maximum means no limit (stored blank); one the
  // form didn't send at all takes the setting.
  function readCaps(ctx, d) {
    var s = ctx.settings;
    function count(v, fallback, blankOk) {
      var t = v === undefined || v === null ? str(fallback) : str(v);
      if (t === '' && blankOk) return '';
      var n = t === '' ? 0 : parseInt(t, 10);
      if (isNaN(n) || n < 0 || n > 30) fail('Spots must be a number from 0 to 30' + (blankOk ? ', or blank for no limit.' : '.'));
      return n;
    }
    var caps = {
      scouts_max: count(d.scouts_max, s.default_scouts_max, true),
      adults_min: count(d.adults_min, str(s.default_adults_min) || '2', false),
      adults_max: count(d.adults_max, s.default_adults_max, true)
    };
    if (caps.adults_max !== '' && caps.adults_max < caps.adults_min) caps.adults_max = caps.adults_min;
    return caps;
  }

  function ensureNeed(ctx, shiftId, troopId, caps) {
    if (needOf(ctx, shiftId, troopId)) return;
    insert(ctx, 'needs', { need_id: ctx.env.newId('nd'), shift_id: shiftId, troop_id: troopId, scouts_max: caps.scouts_max, adults_min: caps.adults_min, adults_max: caps.adults_max });
  }

  function createShifts(ctx, boothId, slots, troops, caps) {
    slots.forEach(function (slot) {
      var sh = insert(ctx, 'shifts', { shift_id: ctx.env.newId('sh'), booth_id: boothId, start: slot[0], end: slot[1], status: 'active' });
      troops.forEach(function (tid) { ensureNeed(ctx, sh.shift_id, tid, caps); });
    });
  }

  function boothHasLiveSignups(ctx, boothId, troopId) {
    var ids = {};
    shiftsOf(ctx, boothId).forEach(function (s) { ids[str(s.shift_id)] = 1; });
    return ctx.db.signups.some(function (su) { return ids[str(su.shift_id)] && isLive(su) && (troopId === undefined || str(su.troop_id) === str(troopId)); });
  }

  function actBoothSave(ctx, viewer, d) {
    var isNew = !str(d.booth_id);
    var booth = isNew ? null : byId(ctx, 'booths', d.booth_id);
    if (!isNew && !booth) fail('That booth no longer exists.');
    if (!isNew && str(booth.host_troop_id) !== viewer.troop_id) fail('Only the host troop (' + troopLabel(ctx, booth.host_troop_id) + ') can change this booth.');

    var f = {
      place_name: clean(d.place_name, 120), address: clean(d.address, 200), date: str(d.date),
      start: normTime(d.start), end: normTime(d.end), notes: clean(d.notes, 500),
      source: SOURCES[str(d.source)] ? str(d.source) : 'troop',
      status: BOOTH_STATUSES[str(d.status)] ? str(d.status) : 'requested'
    };
    if (!f.place_name) fail('Add the place name, for example the store.');
    if (!f.address) fail('Add the full street address. Chain stores have more than one location.');
    if (!validDate(f.date)) fail('Pick a date for the booth.');
    if (!f.start || !f.end) fail('Add start and end times.');
    if (toMinutes(f.end) <= toMinutes(f.start)) fail('The end time has to be after the start time.');
    var shiftMinutes = int(d.shift_minutes, int(ctx.settings.shift_minutes, 120));
    if (shiftMinutes < 30 || shiftMinutes > 600) fail('Shift length must be between 30 and 600 minutes.');
    var partners = uniq(arr(d.partner_troop_ids)).filter(function (id) { return id !== viewer.troop_id; });
    partners.forEach(function (id) { var t = byId(ctx, 'troops', id); if (!t || !isActive(t)) fail('One of the partner troops isn’t in the troop list.'); });
    var caps = readCaps(ctx, d);
    var slots = splitShifts(f.start, f.end, shiftMinutes);
    var fields = Object.assign({}, f, { partner_troop_ids: partners.join(','), shift_minutes: shiftMinutes, updated_at: ctx.now });

    if (isNew) {
      booth = insert(ctx, 'booths', Object.assign({ booth_id: ctx.env.newId('bo'), host_troop_id: viewer.troop_id, created_at: ctx.now }, fields));
      createShifts(ctx, booth.booth_id, slots, [viewer.troop_id].concat(partners), caps);
      logAction(ctx, viewer, 'booth.add', 'booth ' + booth.booth_id);
      return { booth_id: str(booth.booth_id) };
    }

    var before = boothTroops(booth);
    var removed = before.slice(1).filter(function (id) { return partners.indexOf(id) < 0; });
    removed.forEach(function (id) {
      if (boothHasLiveSignups(ctx, booth.booth_id, id)) fail(troopLabel(ctx, id) + ' has people signed up on this booth. They need to be dropped before ' + troopLabel(ctx, id) + ' can come off it.');
    });
    var timeChanged = f.date !== str(booth.date) || f.start !== str(booth.start) || f.end !== str(booth.end) || shiftMinutes !== int(booth.shift_minutes, 0);
    if (timeChanged && boothHasLiveSignups(ctx, booth.booth_id)) {
      fail('This booth already has sign-ups, so its date and times can’t change. Cancel it and add a new booth, or drop the sign-ups first.');
    }
    var oldShifts = shiftsOf(ctx, booth.booth_id);
    update(ctx, 'booths', booth, fields);
    var troops = [viewer.troop_id].concat(partners);
    if (timeChanged) {
      oldShifts.forEach(function (sh) { update(ctx, 'shifts', sh, { status: 'removed' }); });
      createShifts(ctx, booth.booth_id, slots, troops, caps);
    } else {
      oldShifts.forEach(function (sh) { troops.forEach(function (tid) { ensureNeed(ctx, sh.shift_id, tid, caps); }); });
    }
    logAction(ctx, viewer, 'booth.edit', 'booth ' + booth.booth_id);
    return { booth_id: str(booth.booth_id) };
  }

  function hostBooth(ctx, viewer, boothId) {
    var booth = byId(ctx, 'booths', boothId);
    if (!booth) fail('That booth no longer exists.');
    if (str(booth.host_troop_id) !== viewer.troop_id) fail('Only the host troop (' + troopLabel(ctx, booth.host_troop_id) + ') can cancel this booth.');
    return booth;
  }

  // The families signed up for a booth, each with its sign-ups, grouped by troop.
  function cancelReach(ctx, booth) {
    var shifts = {}, byHh = {}, order = [];
    shiftsOf(ctx, booth.booth_id).forEach(function (s) { shifts[str(s.shift_id)] = s; });
    ctx.db.signups.forEach(function (su) {
      if (!shifts[str(su.shift_id)] || str(su.status) !== 'signed') return;
      var hid = str(su.household_id);
      if (!byHh[hid]) { byHh[hid] = []; order.push(hid); }
      byHh[hid].push(su);
    });
    return order.map(function (hid) { return { hh: byId(ctx, 'households', hid), signups: byHh[hid], shifts: shifts }; })
      .filter(function (x) { return x.hh && isActive(x.hh); });
  }

  // A phone number for a family with no email: the family's, or an adult's who signed up.
  function reachPhone(ctx, x) {
    if (str(x.hh.phone)) return str(x.hh.phone);
    for (var i = 0; i < x.signups.length; i++) {
      var su = x.signups[i], a = su.person_type === 'adult' && person(ctx, 'adult', su.person_id);
      if (a && str(a.phone)) return str(a.phone);
    }
    return '';
  }

  // Ready to paste into a troop group chat: no names, no links.
  function cancelMessage(ctx, viewer, booth, note) {
    return str(viewer.troop.label) + ': the cookie booth on ' + fmtDate(str(booth.date)) + ' at ' + str(booth.place_name) +
      ' (' + str(booth.address) + ') is cancelled.' + (note ? ' ' + note + (/[.!?]$/.test(note) ? '' : '.') : '') +
      ' Families who were signed up got an email. You don’t need to do anything.';
  }

  // What cancelling would do, shown before the leader confirms. Changes nothing.
  function actBoothCancelPreview(ctx, viewer, d) {
    var booth = hostBooth(ctx, viewer, d.booth_id), tid = viewer.troop_id;
    if (str(booth.status) === 'cancelled') fail('This booth is already cancelled.');
    var reach = cancelReach(ctx, booth), mine = [], partners = {};
    reach.forEach(function (x) {
      var t = str(x.hh.troop_id);
      var r = reachable(ctx, x);
      if (t === tid) mine.push({ contact_name: str(x.hh.contact_name), email: r, phone: r ? '' : reachPhone(ctx, x) });
      else { partners[t] = partners[t] || { troop: troopLabel(ctx, t), families: 0, emailed: 0 }; partners[t].families++; if (r) partners[t].emailed++; }
    });
    var shifts = shiftsOf(ctx, booth.booth_id);
    return {
      booth_id: str(booth.booth_id), place_name: str(booth.place_name), address: str(booth.address),
      date_text: fmtDate(str(booth.date)),
      time_text: shifts.length ? fmtRange(str(shifts[0].start), str(shifts[shifts.length - 1].end)) : fmtRange(str(booth.start), str(booth.end)),
      families: reach.length,
      emailed: reach.filter(function (x) { return reachable(ctx, x); }).length,
      mine: mine,
      partners: Object.keys(partners).map(function (k) { return partners[k]; })
    };
  }

  function actBoothCancel(ctx, viewer, d) {
    var booth = hostBooth(ctx, viewer, d.booth_id);
    if (str(booth.status) === 'cancelled') return { ok: true, already: true, emailed: 0, no_email: [], message: '' };
    var note = clean(d.note, 300);
    var reach = cancelReach(ctx, booth);
    update(ctx, 'booths', booth, { status: 'cancelled', updated_at: ctx.now });
    var emailed = queueCancelNotices(ctx, viewer, booth, reach, note);
    logAction(ctx, viewer, 'booth.cancel', 'booth ' + booth.booth_id + ', ' + familiesText(emailed) + ' emailed');
    return {
      ok: true, emailed: emailed,
      no_email: reach.filter(function (x) { return str(x.hh.troop_id) === viewer.troop_id && !reachable(ctx, x); })
        .map(function (x) { return { contact_name: str(x.hh.contact_name), phone: reachPhone(ctx, x) }; }),
      message: cancelMessage(ctx, viewer, booth, note)
    };
  }

  function actNeedsSave(ctx, viewer, d) {
    var shift = byId(ctx, 'shifts', d.shift_id);
    if (!shift || str(shift.status) === 'removed') fail('That shift is no longer listed.');
    var booth = byId(ctx, 'booths', shift.booth_id);
    if (!booth || boothTroops(booth).indexOf(viewer.troop_id) < 0) fail('Your troop isn’t on this booth.');
    var caps = readCaps(ctx, d);
    var cov = troopCoverage(ctx, shift, viewer.troop_id, needOf(ctx, shift.shift_id, viewer.troop_id));
    if (caps.scouts_max !== '' && caps.scouts_max < cov.scouts.length) fail(plural(cov.scouts.length, 'scout') + ' already signed up. Drop some before lowering the scout spots.');
    if (caps.adults_max !== '' && caps.adults_max < cov.adults.length) fail(plural(cov.adults.length, 'adult') + ' already signed up. Drop some before lowering the adult spots.');
    var need = needOf(ctx, shift.shift_id, viewer.troop_id);
    if (need) update(ctx, 'needs', need, caps);
    else ensureNeed(ctx, str(shift.shift_id), viewer.troop_id, caps);
    logAction(ctx, viewer, 'needs', 'shift ' + str(shift.shift_id));
    return { ok: true };
  }

  // ---------- families (leaders) ----------

  function actFamilies(ctx, viewer) {
    var tid = viewer.troop_id;
    var list = ctx.db.households.filter(function (h) { return str(h.troop_id) === tid; }).map(function (h) {
      var hid = str(h.household_id);
      return {
        household_id: hid, contact_name: str(h.contact_name), email: str(h.email), phone: str(h.phone),
        active: isActive(h), token: str(h.token),
        scouts: ctx.db.scouts.filter(function (s) { return str(s.household_id) === hid; }).map(function (s) {
          return { scout_id: str(s.scout_id), first_name: str(s.first_name), last_initial: str(s.last_initial), grade_level: str(s.grade_level), active: isActive(s) };
        }),
        adults: ctx.db.adults.filter(function (a) { return str(a.household_id) === hid; }).map(function (a) {
          return { adult_id: str(a.adult_id), first_name: str(a.first_name), last_name: str(a.last_name), email: str(a.email), phone: str(a.phone), active: isActive(a), notify_all: yes(a.notify_all) };
        })
      };
    });
    list.sort(function (a, b) {
      var ka = lastNameKey(a.contact_name), kb = lastNameKey(b.contact_name);
      return (a.active === b.active ? 0 : a.active ? -1 : 1) || (ka < kb ? -1 : ka > kb ? 1 : 0);
    });
    return { households: list, grade_levels: GRADE_LEVELS };
  }

  // Families sort by last name, the way leaders think of them ("the Riveras"):
  // the last word of the contact name, skipping Jr., III or a trailing "family",
  // then the whole name to break ties.
  function lastNameKey(name) {
    var words = str(name).toLowerCase().replace(/[.,]/g, ' ').split(/\s+/).filter(Boolean);
    var full = words.join(' ');
    while (words.length > 1 && /^(jr|sr|ii|iii|iv|family|household)$/.test(words[words.length - 1])) words.pop();
    return (words.length ? words[words.length - 1] : '') + '|' + full;
  }

  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

  function actHouseholdSave(ctx, viewer, d) {
    var tid = viewer.troop_id, isNew = !str(d.household_id);
    var hh = isNew ? null : byId(ctx, 'households', d.household_id);
    if (!isNew && (!hh || str(hh.troop_id) !== tid)) fail('That family isn’t in your troop.');
    var h = { contact_name: clean(d.contact_name, 80), email: clean(d.email, 120), phone: clean(d.phone, 30), active: d.active === false || d.active === 'no' ? 'no' : 'yes' };
    if (!h.contact_name) fail('Add the family contact’s name.');
    if (h.email && !EMAIL_RE.test(h.email)) fail('That email address doesn’t look right.');

    var scouts = arr(d.scouts).map(function (s) {
      var row = {
        scout_id: str(s.scout_id), first_name: clean(s.first_name, 40),
        last_initial: clean(s.last_initial, 5).replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase(),
        grade_level: GRADE_LEVELS.indexOf(str(s.grade_level)) >= 0 ? str(s.grade_level) : '',
        active: s.active === false || s.active === 'no' ? 'no' : 'yes'
      };
      if (!row.first_name) fail('Every scout needs a first name.');
      if (row.scout_id) { var ex = byId(ctx, 'scouts', row.scout_id); if (!ex || isNew || str(ex.household_id) !== str(hh.household_id)) fail('One of the scouts isn’t in this family.'); }
      return row;
    });
    var adults = arr(d.adults).map(function (a) {
      var row = {
        adult_id: str(a.adult_id), first_name: clean(a.first_name, 40), last_name: clean(a.last_name, 60),
        email: clean(a.email, 120), phone: clean(a.phone, 30),
        active: a.active === false || a.active === 'no' ? 'no' : 'yes'
      };
      // Older pages don't send notify_all; leave the family's choice alone then.
      if (a.notify_all !== undefined) row.notify_all = a.notify_all === true || yes(a.notify_all) ? 'yes' : 'no';
      if (!row.first_name) fail('Every adult needs a first name.');
      if (row.email && !EMAIL_RE.test(row.email)) fail('The email for ' + row.first_name + ' doesn’t look right.');
      if (row.adult_id) { var ex = byId(ctx, 'adults', row.adult_id); if (!ex || isNew || str(ex.household_id) !== str(hh.household_id)) fail('One of the adults isn’t in this family.'); }
      return row;
    });

    if (isNew) hh = insert(ctx, 'households', Object.assign({ household_id: ctx.env.newId('hh'), troop_id: tid, token: ctx.env.newToken(), created_at: ctx.now }, h));
    else update(ctx, 'households', hh, h);
    var hid = str(hh.household_id);
    scouts.forEach(function (s) {
      if (s.scout_id) update(ctx, 'scouts', byId(ctx, 'scouts', s.scout_id), s);
      else insert(ctx, 'scouts', Object.assign({}, s, { scout_id: ctx.env.newId('sc'), household_id: hid, troop_id: tid }));
    });
    adults.forEach(function (a) {
      if (a.adult_id) update(ctx, 'adults', byId(ctx, 'adults', a.adult_id), a);
      else insert(ctx, 'adults', Object.assign({}, a, { adult_id: ctx.env.newId('ad'), household_id: hid, troop_id: tid }));
    });
    logAction(ctx, viewer, isNew ? 'family.add' : 'family.edit', 'family ' + hid);
    return { household_id: hid, token: str(hh.token) };
  }

  function actNewLink(ctx, viewer, d) {
    var hh = byId(ctx, 'households', d.household_id);
    if (!hh || str(hh.troop_id) !== viewer.troop_id) fail('That family isn’t in your troop.');
    update(ctx, 'households', hh, { token: ctx.env.newToken() });
    logAction(ctx, viewer, 'family.newlink', 'family ' + str(hh.household_id));
    return { household_id: str(hh.household_id), token: str(hh.token) };
  }

  // ---------- how families hear from us ----------

  function actContactSave(ctx, viewer, d) {
    if (viewer.role !== 'family') fail('Leaders change contact details on the Families page.');
    var hh = viewer.household;
    var email = clean(d.email, 120), phone = clean(d.phone, 30);
    if (!email) fail('Add an email address. Booth reminders and changes come by email.');
    if (!EMAIL_RE.test(email)) fail('That email address doesn’t look right.');
    update(ctx, 'households', hh, { email: email, phone: phone });
    logAction(ctx, viewer, 'family.contact', 'family ' + str(hh.household_id));
    return familyBoard(ctx, viewer);
  }

  // ---------- families manage their own adults (never scouts) ----------

  var MAX_FAMILY_ADULTS = 10;

  function checkFamilyEdits(ctx, viewer) {
    if (viewer.role !== 'family') fail('Leaders change families on the Families page.');
    if (!yes(ctx.settings.families_edit_adults)) fail('To add or change an adult, contact ' + contactLine(viewer.troop) + '.');
  }
  function familyAdult(ctx, viewer, id) {
    var a = byId(ctx, 'adults', id);
    if (!a || str(a.household_id) !== str(viewer.household.household_id) || !isActive(a)) fail('That adult isn’t on your family’s list. Reload the page to see the current list.');
    return a;
  }

  function actFamilyAdultSave(ctx, viewer, d) {
    checkFamilyEdits(ctx, viewer);
    var hh = viewer.household, hid = str(hh.household_id), isNew = !str(d.adult_id);
    var a = isNew ? null : familyAdult(ctx, viewer, d.adult_id);
    var row = {
      first_name: clean(d.first_name, 40), last_name: clean(d.last_name, 60), phone: clean(d.phone, 30), email: clean(d.email, 120),
      notify_all: d.notify_all === true || yes(d.notify_all) ? 'yes' : 'no'
    };
    if (!row.first_name || !row.last_name) fail('Add a first and last name.');
    if (row.email && !EMAIL_RE.test(row.email)) fail('That email address doesn’t look right.');
    var mine = ctx.db.adults.filter(function (x) { return str(x.household_id) === hid && isActive(x) && x !== a; });
    var full = (row.first_name + ' ' + row.last_name).toLowerCase();
    if (mine.some(function (x) { return adultFull(x).toLowerCase() === full; })) fail(row.first_name + ' ' + row.last_name + ' is already on your family’s list.');
    if (isNew) {
      if (mine.length >= MAX_FAMILY_ADULTS) fail('Your family already has ' + MAX_FAMILY_ADULTS + ' adults listed. Remove one first.');
      a = insert(ctx, 'adults', Object.assign({ adult_id: ctx.env.newId('ad'), household_id: hid, troop_id: str(hh.troop_id), active: 'yes' }, row));
      queueNewAdultNotice(ctx, viewer, a);
    } else {
      update(ctx, 'adults', a, row);
    }
    logAction(ctx, viewer, isNew ? 'family.adult.add' : 'family.adult.edit', 'family ' + hid + ', adult ' + str(a.adult_id));
    return familyBoard(ctx, viewer);
  }

  // Takes an adult off the family's list. Past sign-ups stay, for the rosters
  // and totals. Not while they're signed up for a shift that hasn't ended.
  function actFamilyAdultRemove(ctx, viewer, d) {
    checkFamilyEdits(ctx, viewer);
    var a = familyAdult(ctx, viewer, d.adult_id), next = '';
    ctx.db.signups.forEach(function (su) {
      if (su.person_type !== 'adult' || str(su.person_id) !== str(a.adult_id) || str(su.status) !== 'signed') return;
      var sh = byId(ctx, 'shifts', su.shift_id), b = sh && byId(ctx, 'booths', sh.booth_id);
      if (!sh || !b || str(sh.status) === 'removed' || str(b.status) === 'cancelled' || stamp(str(b.date), str(sh.end)) <= ctx.now) return;
      if (!next || str(b.date) < next) next = str(b.date);
    });
    if (next) fail(adultShort(a) + ' is signed up for a shift on ' + fmtDate(next) + '. Drop that shift first.');
    update(ctx, 'adults', a, { active: 'no' });
    logAction(ctx, viewer, 'family.adult.remove', 'family ' + str(a.household_id) + ', adult ' + str(a.adult_id));
    return familyBoard(ctx, viewer);
  }

  // Sign-ups grouped by family and shift, for confirmed shifts from now
  // through reminder_days_before days ahead.
  function remindersDue(ctx, troopId) {
    var days = Math.max(0, int(ctx.settings.reminder_days_before, 1));
    var today = ctx.now.slice(0, 10), last = addDays(today, days), groups = {};
    ctx.db.signups.forEach(function (su) {
      if (str(su.status) !== 'signed' || (troopId && str(su.troop_id) !== troopId)) return;
      var sh = byId(ctx, 'shifts', su.shift_id), b = sh && byId(ctx, 'booths', sh.booth_id);
      if (!sh || !b || str(sh.status) === 'removed' || str(b.status) !== 'confirmed') return;
      var date = str(b.date);
      if (date < today || date > last || stamp(date, str(sh.start)) <= ctx.now) return;
      var key = str(su.household_id) + '|' + str(sh.shift_id);
      if (!groups[key]) groups[key] = { key: key, household_id: str(su.household_id), booth: b, shift: sh, signups: [] };
      groups[key].signups.push(su);
    });
    return Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) {
      var ka = str(a.booth.date) + str(a.shift.start), kb = str(b.booth.date) + str(b.shift.start);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }

  function namesOf(ctx, signups) { return joinNames(signups.map(function (su) { return personLabel(ctx, su.person_type, su.person_id); })); }

  // Run once a day by an Apps Script trigger: emails families about shifts reminder_days_before days from today. Each sign-up is
  // marked, so a second run the same day sends nothing new.
  function dailyReminders(db, env) {
    var ctx = makeCtx(db, env), sent = 0;
    if (!yes(ctx.settings.email_reminders)) return { mutations: [], emails: [], sent: 0 };
    var target = addDays(ctx.now.slice(0, 10), Math.max(0, int(ctx.settings.reminder_days_before, 1)));
    remindersDue(ctx).forEach(function (g) {
      if (str(g.booth.date) !== target) return;
      var pending = g.signups.filter(function (su) { return !str(su.reminded_at); });
      if (!pending.length) return;
      var hh = byId(ctx, 'households', g.household_id);
      var to = hh && isActive(hh) ? familyInbox(ctx, hh, adultIdsOf(g.signups)) : [];
      if (to.length) {
        var troop = byId(ctx, 'troops', hh.troop_id), b = g.booth, sh = g.shift;
        var when = fmtDate(str(b.date)) + ', ' + fmtRange(str(sh.start), str(sh.end));
        sendEach(ctx, troop, to, 'Reminder: cookie booth ' + when, [
          'A reminder about your cookie booth shift.',
          '',
          'When: ' + when,
          'Where: ' + str(b.place_name) + ', ' + str(b.address),
          str(b.notes) ? 'Notes: ' + str(b.notes) : null,
          'From your family: ' + namesOf(ctx, g.signups),
          '',
          'Please have every scout wear Girl Scout gear (vest, sash, or any Girl Scout shirt) and arrive a few minutes early.',
          '',
          'Can\'t make it? Contact ' + contactLine(troop) + ' as soon as you can.'
        ]);
        sent++;
      }
      pending.forEach(function (su) { update(ctx, 'signups', su, { reminded_at: ctx.now }); });
    });
    return { mutations: ctx.mutations, emails: ctx.emails, sent: sent };
  }

  // ---------- season totals (leaders) ----------

  function actTotals(ctx, viewer) {
    var tid = viewer.troop_id;
    var rows = ctx.db.scouts.filter(function (s) { return str(s.troop_id) === tid && isActive(s); }).map(function (s) {
      var r = { scout_id: str(s.scout_id), name: scoutName(s), grade_level: str(s.grade_level), upcoming: 0, attended: 0, minutes: 0, no_shows: 0, unmarked: 0 };
      ctx.db.signups.forEach(function (su) {
        if (su.person_type !== 'scout' || str(su.person_id) !== r.scout_id || !isLive(su)) return;
        var sh = byId(ctx, 'shifts', su.shift_id), b = sh && byId(ctx, 'booths', sh.booth_id);
        if (!sh || !b || str(b.status) === 'cancelled' || str(sh.status) === 'removed') return;
        var ended = stamp(str(b.date), str(sh.end)) <= ctx.now, st = str(su.status);
        if (st === 'attended') { r.attended++; r.minutes += toMinutes(str(sh.end)) - toMinutes(str(sh.start)); }
        else if (st === 'no_show') r.no_shows++;
        else if (ended) r.unmarked++;
        else r.upcoming++;
      });
      r.hours = Math.round(r.minutes / 6) / 10;
      return r;
    });
    rows.sort(byName);
    return { rows: rows };
  }

  // ---------- email ----------

  function siteLink(ctx, token) { return linkFor(ctx.settings, token); }
  function linkFor(settings, token) {
    var u = str(settings.site_url), api = str(settings.api_id);
    if (!u) return '';
    return u + '#k=' + token + (/^[A-Za-z0-9_-]{20,120}$/.test(api) ? '&a=' + api : '');
  }

  function queueEmail(ctx, troop, to, subject, lines) {
    if (!to || !EMAIL_RE.test(to)) return;
    ctx.emails.push({
      to: to, subject: subject, body: lines.filter(function (l) { return l !== null; }).join('\n'),
      name: str(ctx.settings.site_title) || 'Cookie booth sign-up',
      replyTo: troop && EMAIL_RE.test(str(troop.contact_email)) ? str(troop.contact_email) : ''
    });
  }

  // The same email to each address, one at a time, so nobody sees the others.
  function sendEach(ctx, troop, to, subject, lines) { to.forEach(function (addr) { queueEmail(ctx, troop, addr, subject, lines); }); }

  function contactLine(troop) {
    var name = str(troop && troop.contact_name), email = str(troop && troop.contact_email);
    if (!name && !email) return 'your troop cookie coordinator';
    return name + (email ? ' (' + email + ')' : '');
  }

  function queueConfirmations(ctx, booth, shift, people) {
    if (!yes(ctx.settings.email_confirmations)) return;
    var byHousehold = {}, adultsBy = {};
    people.forEach(function (p) {
      (byHousehold[p.household_id] = byHousehold[p.household_id] || []).push(p.name);
      if (p.type === 'adult') (adultsBy[p.household_id] = adultsBy[p.household_id] || []).push(p.id);
    });
    Object.keys(byHousehold).forEach(function (hid) {
      var hh = byId(ctx, 'households', hid), to = familyInbox(ctx, hh, adultsBy[hid]);
      if (!to.length) return;
      var troop = byId(ctx, 'troops', hh.troop_id), when = fmtDate(str(booth.date)) + ', ' + fmtRange(str(shift.start), str(shift.end));
      var partners = boothTroops(booth).filter(function (id) { return id !== str(hh.troop_id); }).map(function (id) { return troopLabel(ctx, id); });
      var link = siteLink(ctx, str(hh.token));
      sendEach(ctx, troop, to, 'Booth shift confirmed: ' + when, [
        'You\'re signed up for a cookie booth shift.',
        '',
        'When: ' + when,
        'Where: ' + str(booth.place_name) + ', ' + str(booth.address),
        str(booth.notes) ? 'Notes: ' + str(booth.notes) : null,
        'From your family: ' + byHousehold[hid].join(', '),
        partners.length ? 'This is a joint booth with ' + partners.join(' and ') + '.' : null,
        '',
        'Please have every scout wear Girl Scout gear (vest, sash, or any Girl Scout shirt) and arrive a few minutes early.',
        '',
        'Need to drop it? Use your sign-up link at least ' + plural(int(ctx.settings.drop_cutoff_hours, 24), 'hour') + ' before the shift. After that, contact ' + contactLine(troop) + '.',
        link ? '' : null,
        link ? 'Your family\'s sign-up link (keep it private): ' + link : null
      ]);
    });
  }

  // Emails every family signed up for a cancelled booth, right away, whatever
  // email_confirmations says: the leader chose "cancel and email". For a joint
  // booth, each partner troop's contact gets a note too. Returns how many
  // families were emailed.
  function queueCancelNotices(ctx, viewer, booth, reach, note) {
    var where = fmtDate(str(booth.date)) + ' at ' + str(booth.place_name), sent = 0, partners = {};
    var from = str(viewer.admin && viewer.admin.name) || str(viewer.troop.label);
    reach.forEach(function (x) {
      var hh = x.hh, troop = byId(ctx, 'troops', hh.troop_id), byShift = {}, order = [];
      var to = familyInbox(ctx, hh, adultIdsOf(x.signups));
      if (str(hh.troop_id) !== viewer.troop_id) {
        var p = partners[str(hh.troop_id)] = partners[str(hh.troop_id)] || { troop: troop, emailed: 0, missing: [] };
        if (to.length) p.emailed++; else p.missing.push(str(hh.contact_name) + (reachPhone(ctx, x) ? ' (' + reachPhone(ctx, x) + ')' : ''));
      }
      if (!to.length) return;
      x.signups.forEach(function (su) {
        var id = str(su.shift_id);
        if (!byShift[id]) { byShift[id] = []; order.push(id); }
        byShift[id].push(personLabel(ctx, su.person_type, su.person_id));
      });
      order.sort(function (a, b) { return str(x.shifts[a].start) < str(x.shifts[b].start) ? -1 : 1; });
      var link = siteLink(ctx, str(hh.token));
      sendEach(ctx, troop, to, 'Booth cancelled: ' + where, [
        'The cookie booth on ' + where + ' (' + str(booth.address) + ') is cancelled.',
        note ? '' : null,
        note ? 'Note from ' + from + ': ' + note : null,
        '',
        'Your family was signed up for:',
        order.map(function (id) { return fmtRange(str(x.shifts[id].start), str(x.shifts[id].end)) + ': ' + byShift[id].join(', '); }).join('\n'),
        '',
        'You don\'t need to do anything. Questions? Contact ' + contactLine(troop) + '.',
        link ? '' : null,
        link ? 'To pick another shift, use your family\'s sign-up link (keep it private): ' + link : null
      ]);
      sent++;
    });
    Object.keys(partners).forEach(function (tid) {
      var p = partners[tid];
      queueEmail(ctx, p.troop, str(p.troop && p.troop.contact_email), 'Joint booth cancelled: ' + where, [
        str(viewer.troop.label) + ' cancelled the joint cookie booth on ' + where + ' (' + str(booth.address) + ').',
        note ? '' : null,
        note ? 'Note from ' + from + ': ' + note : null,
        '',
        familiesText(p.emailed) + ' from ' + str(p.troop.label) + ' who signed up got an email.',
        p.missing.length ? 'These families have no email on file, so please let them know: ' + p.missing.join(', ') + '.' : null
      ]);
    });
    return sent;
  }

  function queueDropNotice(ctx, viewer, su) {
    if (!yes(ctx.settings.email_leaders_on_drop)) return;
    var troop = viewer.troop, sh = byId(ctx, 'shifts', su.shift_id), b = sh && byId(ctx, 'booths', sh.booth_id);
    if (!sh || !b) return;
    var who = personLabel(ctx, su.person_type, su.person_id);
    queueEmail(ctx, troop, str(troop.contact_email), 'Shift dropped: ' + who + ', ' + fmtDate(str(b.date)), [
      who + ' dropped the ' + fmtRange(str(sh.start), str(sh.end)) + ' shift on ' + fmtDate(str(b.date)) + ' at ' + str(b.place_name) + '.',
      '',
      'Check the Coverage page to see whether that shift still has enough people.'
    ]);
  }

  // Tells the troop contact who a family added, so they can check the Booth
  // Guide is signed before that person works a booth.
  function queueNewAdultNotice(ctx, viewer, a) {
    if (!yes(ctx.settings.email_leaders_on_new_adult)) return;
    var troop = viewer.troop, family = str(viewer.household.contact_name) + '’s family';
    queueEmail(ctx, troop, str(troop.contact_email), 'Adult added: ' + adultFull(a) + ' (' + family + ')', [
      family + ' added an adult to the booth sign-up:',
      '',
      adultFull(a),
      str(a.phone) ? 'Mobile: ' + str(a.phone) : null,
      str(a.email) ? 'Email: ' + str(a.email) : null,
      '',
      'Before they work a booth, make sure they have read and signed the Booth Guide for Girls and Caregivers. Parents and guardians can work a booth without being registered volunteers. For anyone else, like a grandparent, check whether they need to be one.',
      '',
      'You can see and change the family on the Families page.'
    ]);
  }

  // ---------- log ----------

  function logAction(ctx, viewer, action, details) {
    insert(ctx, 'log', { log_id: ctx.env.newId('lg'), at: ctx.now, who: viewer.who, action: action, details: details });
  }

  // ---------- setup and owner actions (called from the Sheet menu and seed scripts, never over the web) ----------

  function missingSettings(db) {
    ensureTables(db);
    var have = {};
    db.settings.forEach(function (r) { have[str(r.key)] = 1; });
    return DEFAULT_SETTINGS.filter(function (d) { return !have[d[0]]; }).map(function (d) { return { key: d[0], value: d[1], notes: d[2] }; });
  }

  function addTroop(db, env, d) {
    var ctx = makeCtx(db, env);
    var label = clean(d.label, 60);
    if (!label) fail('Give the troop a name, for example Troop 1234.');
    if (ctx.db.troops.some(function (t) { return str(t.label).toLowerCase() === label.toLowerCase(); })) fail(label + ' is already in the list.');
    var email = clean(d.contact_email || d.admin_email, 120);
    if (email && !EMAIL_RE.test(email)) fail('That email address doesn’t look right.');
    var troop = insert(ctx, 'troops', { troop_id: env.newId('tr'), label: label, contact_name: clean(d.contact_name || d.admin_name, 80), contact_email: email, active: 'yes' });
    var passcode = str(d.passcode) || env.newPasscode();
    var admin = insert(ctx, 'admins', { admin_id: env.newId('ld'), troop_id: troop.troop_id, name: clean(d.admin_name, 80) || 'Leader', email: clean(d.admin_email, 120), token: env.newToken(), active: 'yes', passcode_hash: hashPasscode(env, passcode), passcode_tries: '0' });
    return { troop: troop, admin: admin, passcode: passcode, mutations: ctx.mutations };
  }

  function addAdmin(db, env, d) {
    var ctx = makeCtx(db, env);
    var troop = byId(ctx, 'troops', d.troop_id) || ctx.db.troops.filter(function (t) { return str(t.label).toLowerCase() === str(d.troop_label).toLowerCase(); })[0];
    if (!troop) fail('No troop by that name. Check the Troops tab for the exact name.');
    var name = clean(d.name, 80);
    if (!name) fail('Add the leader’s name.');
    var passcode = str(d.passcode) || env.newPasscode();
    var admin = insert(ctx, 'admins', { admin_id: env.newId('ld'), troop_id: troop.troop_id, name: name, email: clean(d.email, 120), token: env.newToken(), active: 'yes', passcode_hash: hashPasscode(env, passcode), passcode_tries: '0' });
    return { troop: troop, admin: admin, passcode: passcode, mutations: ctx.mutations };
  }

  // Makes a new passcode for a leader (by troop name and leader name), which also unlocks a locked link.
  function newLeaderPasscode(db, env, d) {
    var ctx = makeCtx(db, env);
    var troop = ctx.db.troops.filter(function (t) { return str(t.label).toLowerCase() === str(d.troop_label).toLowerCase(); })[0];
    if (!troop) fail('No troop by that name. Check the Troops tab for the exact name.');
    var name = str(d.name).toLowerCase();
    var matches = ctx.db.admins.filter(function (a) { return str(a.troop_id) === str(troop.troop_id) && str(a.name).toLowerCase() === name; });
    var admin = matches.filter(isActive)[0] || matches[0];
    if (!admin) fail('No leader by that name in ' + str(troop.label) + '. Check the Leaders tab for the exact name.');
    var passcode = str(d.passcode) || env.newPasscode();
    update(ctx, 'admins', admin, { passcode_hash: hashPasscode(env, passcode), passcode_tries: '0' });
    insert(ctx, 'log', { log_id: env.newId('lg'), at: ctx.now, who: 'sheet owner', action: 'leader.passcode', details: 'leader ' + str(admin.admin_id) });
    return { troop: troop, admin: admin, passcode: passcode, mutations: ctx.mutations };
  }

  // Counts one wrong passcode for a leader. Called with fresh data, under the lock.
  function passcodeFailed(db, env, adminId) {
    var ctx = makeCtx(db, env);
    var admin = byId(ctx, 'admins', adminId);
    if (!admin) return { mutations: [] };
    var tries = int(admin.passcode_tries, 0) + 1;
    update(ctx, 'admins', admin, { passcode_tries: String(tries) });
    insert(ctx, 'log', { log_id: env.newId('lg'), at: ctx.now, who: 'unknown', action: tries >= PASSCODE_TRIES ? 'leader.locked' : 'leader.passcode_wrong', details: 'leader ' + str(adminId) + ', try ' + tries });
    return { mutations: ctx.mutations };
  }

  // ---------- the API ----------

  var ACTIONS = {
    'board': { write: false, fn: function (ctx, v, d) { return v.role === 'admin' ? adminBoard(ctx, v, d) : familyBoard(ctx, v); } },
    'signup': { write: true, fn: actSignup },
    'drop': { write: true, fn: actDrop },
    'admin.mark': { write: true, admin: true, fn: actMark },
    'admin.booth.save': { write: true, admin: true, fn: actBoothSave },
    'admin.booth.cancel.preview': { write: false, admin: true, fn: actBoothCancelPreview },
    'admin.booth.cancel': { write: true, admin: true, fn: actBoothCancel },
    'admin.needs.save': { write: true, admin: true, fn: actNeedsSave },
    'admin.families': { write: false, admin: true, fn: actFamilies },
    'admin.family.save': { write: true, admin: true, fn: actHouseholdSave },
    'admin.family.newlink': { write: true, admin: true, fn: actNewLink },
    'admin.totals': { write: false, admin: true, fn: actTotals },
    'family.contact.save': { write: true, fn: actContactSave },
    'family.adult.save': { write: true, fn: actFamilyAdultSave },
    'family.adult.remove': { write: true, fn: actFamilyAdultRemove }
  };

  function isWrite(action) { var a = ACTIONS[str(action)]; return !!(a && a.write); }

  // Returns { ok, data, mutations, emails } or { ok: false, error }.
  // Unexpected errors (bugs) are thrown so the caller can log them.
  function respond(db, req, env) {
    req = req || {};
    try {
      var ctx = makeCtx(db, env);
      var spec = ACTIONS[str(req.action)];
      if (!spec) fail('Unknown request.');
      var viewer = authenticate(ctx, req.token, req.passcode);
      if (spec.admin && viewer.role !== 'admin') fail('Only troop leaders can do that.');
      var data = spec.fn(ctx, viewer, req.data || {});
      return { ok: true, data: data, mutations: ctx.mutations, emails: ctx.emails };
    } catch (e) {
      if (e && e.isUserError) return { ok: false, error: e.message, code: e.code, mutations: [], emails: [], failed_admin: e.adminId || '' };
      throw e;
    }
  }

  return {
    TABLES: TABLES, DEFAULT_SETTINGS: DEFAULT_SETTINGS, GRADE_LEVELS: GRADE_LEVELS, SOURCES: SOURCES,
    respond: respond, isWrite: isWrite, emptyDb: emptyDb, missingSettings: missingSettings,
    addTroop: addTroop, addAdmin: addAdmin, newLeaderPasscode: newLeaderPasscode, passcodeFailed: passcodeFailed, PASSCODE_TRIES: PASSCODE_TRIES, settingsMap: settingsMap, linkFor: linkFor, dailyReminders: dailyReminders,
    // exposed for tests
    _: { splitShifts: splitShifts, fmtDate: fmtDate, fmtTime: fmtTime, clean: clean, scoutName: scoutName, UserError: UserError }
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Core;
