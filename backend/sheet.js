/*
 * Booth sign-up: the Google side.
 *
 * Reads and writes the Sheet, sends email, and answers the website. All the
 * rules live in core.js; tools/build-gas.js joins the two into dist/Code.gs,
 * which is the one file pasted into Apps Script.
 *
 * Deploy as a web app: Execute as "Me", Who has access "Anyone". Families never
 * sign in to Google; each request carries a private link token that core.js checks.
 */

var BOOTH_API_VERSION = 1;

// ---------- the website calls these ----------

function doGet() {
  return json_({ ok: true, service: 'booth-signup', version: BOOTH_API_VERSION });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'The request could not be read.' });
  }
  var lock = null, write = Core.isWrite(req.action);
  try {
    if (write) {
      lock = LockService.getScriptLock();
      if (!lock.tryLock(20000)) {
        lock = null;
        return json_({ ok: false, error: 'The sign-up is busy right now. Try again in a moment.' });
      }
    }
    // Changes always read the Sheet itself. Reads use the quick copy.
    var db = write ? readDb_() : (cacheRead_() || readDbAndCache_());
    var out = Core.respond(db, req, env_());
    if (!out.ok && out.code === 'passcode_wrong' && out.failed_admin) recordPasscodeFailure_(out.failed_admin, !!lock);
    if (out.ok && out.mutations.length) {
      if (!write) throw new Error('The read "' + req.action + '" tried to change data.');
      applyMutations_(db, out.mutations);
      SpreadsheetApp.flush();
      cacheWrite_(db);
    }
    if (lock) { lock.releaseLock(); lock = null; }
    if (out.ok) sendEmails_(out.emails);
    return json_(out.ok ? { ok: true, data: out.data } : { ok: false, error: out.error, code: out.code });
  } catch (err) {
    console.error((err && err.stack) || err);
    if (write) cacheClear_();
    return json_({ ok: false, error: 'Something went wrong on our side. Try again in a minute.' });
  } finally {
    if (lock) lock.releaseLock();
  }
}

// ---------- the Sheet menu ----------

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Booth sign-up')
    .addItem('Set up or repair the sheet', 'setup')
    .addItem('Add a troop', 'menuAddTroop')
    .addItem('Add a leader to a troop', 'menuAddLeader')
    .addItem('Show leader links', 'menuShowLeaderLinks')
    .addItem('New leader passcode', 'menuNewPasscode')
    .addSeparator()
    .addItem('Turn on daily reminder emails', 'menuRemindersOn')
    .addItem('Turn off daily reminder emails', 'menuRemindersOff')
    .addToUi();
}

// Creates any missing tabs, columns and settings. Safe to run again at any time.
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(Core.TABLES).forEach(function (key) {
    var t = Core.TABLES[key];
    var sh = ss.getSheetByName(t.sheet) || ss.insertSheet(t.sheet);
    var header = headerOf_(sh);
    if (!header.filter(String).length) {
      sh.getRange(1, 1, 1, t.cols.length).setValues([t.cols]);
      header = t.cols.slice();
    } else {
      t.cols.forEach(function (c) {
        if (header.indexOf(c) < 0) {
          header.push(c);
          sh.getRange(1, header.length).setValue(c);
        }
      });
    }
    sh.setFrozenRows(1);
    // Plain text everywhere, so dates, times and phone numbers stay exactly as typed.
    sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getMaxColumns(), header.length)).setNumberFormat('@');
    sh.getRange(1, 1, 1, header.length).setFontWeight('bold');
  });
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var db = readDb_();
    var missing = Core.missingSettings(db);
    if (missing.length) {
      applyMutations_(db, missing.map(function (row) { return { table: 'settings', op: 'insert', row: row }; }));
    }
  } finally {
    lock.releaseLock();
  }
  var blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  cacheClear_();
  toast_('The sheet is ready.');
  return 'ok';
}

function menuAddTroop() {
  var ui = SpreadsheetApp.getUi();
  var label = ask_(ui, 'Add a troop', 'Troop name as families should see it, for example: Troop 1234');
  if (label === null) return;
  var name = ask_(ui, 'Add a troop', 'Name of the first leader (usually the troop cookie coordinator):');
  if (name === null) return;
  var email = ask_(ui, 'Add a troop', 'That leader\'s email (optional). It becomes the reply-to address on emails to this troop\'s families:');
  if (email === null) return;
  runOwnerAction_(ui, function (db) {
    return Core.addTroop(db, env_(), { label: label, admin_name: name, admin_email: email, contact_name: name, contact_email: email });
  }, function (out, db) {
    return label + ' is added.\n\n' + leaderCard_(db, name, out);
  });
}

function menuAddLeader() {
  var ui = SpreadsheetApp.getUi();
  var troop = ask_(ui, 'Add a leader', 'Troop name exactly as on the Troops tab, for example: Troop 1234');
  if (troop === null) return;
  var name = ask_(ui, 'Add a leader', 'Leader\'s name:');
  if (name === null) return;
  var email = ask_(ui, 'Add a leader', 'Leader\'s email (optional):');
  if (email === null) return;
  runOwnerAction_(ui, function (db) {
    return Core.addAdmin(db, env_(), { troop_label: troop, name: name, email: email });
  }, function (out, db) {
    return name + ' can now manage ' + out.troop.label + '.\n\n' + leaderCard_(db, name, out);
  });
}

function menuNewPasscode() {
  var ui = SpreadsheetApp.getUi();
  var troop = ask_(ui, 'New leader passcode', 'Troop name exactly as on the Troops tab, for example: Troop 1234');
  if (troop === null) return;
  var name = ask_(ui, 'New leader passcode', 'Leader\'s name exactly as on the Leaders tab:');
  if (name === null) return;
  runOwnerAction_(ui, function (db) {
    return Core.newLeaderPasscode(db, env_(), { troop_label: troop, name: name });
  }, function (out) {
    return 'New passcode for ' + out.admin.name + ' (' + out.troop.label + '): ' + out.passcode +
      '\n\nThe old passcode stops working now, and the link is unlocked if it was locked. Their link stays the same. ' +
      'Give them the new passcode by text, phone or in person.';
  });
}

function menuShowLeaderLinks() {
  var ui = SpreadsheetApp.getUi();
  var db = readDb_();
  var troops = {};
  db.troops.forEach(function (t) { troops[t.troop_id] = t.label; });
  var lines = db.admins.filter(function (a) { return String(a.active || 'yes').toLowerCase() !== 'no'; }).map(function (a) {
    return (troops[a.troop_id] || 'Unknown troop') + ', ' + a.name + ':\n' + leaderLink_(db, a.token);
  });
  ui.alert('Leader links', lines.length ? lines.join('\n\n') +
    '\n\nPasscodes aren\'t stored, so they can\'t be shown again. If one is lost, use Booth sign-up > New leader passcode.'
    : 'No leaders yet. Use Booth sign-up > Add a troop.', ui.ButtonSet.OK);
}

// ---------- daily reminder emails ----------

// Called by a daily trigger. Emails families who chose email about tomorrow's
// shifts (or reminder_days_before days ahead). Safe to run more than once a day.
function sendDailyReminders() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var out;
  try {
    var db = readDb_();
    out = Core.dailyReminders(db, env_());
    if (out.mutations.length) {
      applyMutations_(db, out.mutations);
      SpreadsheetApp.flush();
      cacheWrite_(db);
    }
  } finally {
    lock.releaseLock();
  }
  sendEmails_(out.emails);
  return out.sent;
}

function menuRemindersOn() {
  var ui = SpreadsheetApp.getUi();
  removeReminderTriggers_();
  var settings = Core.settingsMap(readDb_());
  var hour = Math.min(23, Math.max(0, parseInt(settings.reminder_hour, 10) || 17));
  ScriptApp.newTrigger('sendDailyReminders').timeBased().everyDays(1).atHour(hour)
    .inTimezone(settings.timezone || 'America/New_York').create();
  ui.alert('Daily reminders are on', 'Every day around ' + hour + ':00, families who chose email get a reminder about their shifts ' +
    (settings.reminder_days_before === '0' ? 'that day' : settings.reminder_days_before + ' day(s) ahead') +
    '.\n\nFamilies who chose text show up on the leaders\' Texts page instead.', ui.ButtonSet.OK);
}

function menuRemindersOff() {
  var n = removeReminderTriggers_();
  SpreadsheetApp.getUi().alert(n ? 'Daily reminder emails are off.' : 'Daily reminder emails were already off.');
}

function removeReminderTriggers_() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendDailyReminders') { ScriptApp.deleteTrigger(t); n++; }
  });
  return n;
}

function runOwnerAction_(ui, action, message) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var db = readDb_();
    var out = action(db);
    applyMutations_(db, out.mutations);
    SpreadsheetApp.flush();
    cacheWrite_(db);
    ui.alert('Done', message(out, db), ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Not done', (err && err.isUserError) ? err.message : String(err), ui.ButtonSet.OK);
  } finally {
    lock.releaseLock();
  }
}

function ask_(ui, title, prompt) {
  var r = ui.prompt(title, prompt, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  return r.getResponseText().trim();
}

function leaderLink_(db, token) {
  var link = Core.linkFor(Core.settingsMap(db), token);
  return link || '(No link yet: put the website address in site_url on the Settings tab, then use Booth sign-up > Show leader links.)';
}

// What the menu shows after adding a leader: the link, the passcode, and how to send them.
function leaderCard_(db, name, out) {
  return 'Private leader link for ' + name + ':\n\n' + leaderLink_(db, out.admin.token) +
    '\n\nLeader passcode: ' + out.passcode +
    '\n\nSend the link and the passcode separately, for example the link by email and the passcode by text or in person. ' +
    'The page asks for the passcode once on each phone or computer. Write it down now: it isn\'t stored, so it can\'t be shown again ' +
    '(Booth sign-up > New leader passcode makes a new one).\n\n' + keyNote_(out.troop.label);
}

function keyNote_(label) {
  return 'Together, the link and passcode open ' + label + '\'s leader pages, including families\' contact details. ' +
    'If the passcode is shared by mistake, make a new one. If the link is, set active to no for that leader on the Leaders tab, then add them again.';
}

function toast_(msg) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Booth sign-up', 5); } catch (e) { /* no UI when run from the editor */ }
}

// ---------- a quick copy of the data, for reads ----------
//
// Reading all ten tabs costs Google about 3 seconds, and most requests only
// read. So a copy of the data is kept in the script cache (CacheService:
// Google's short-term memory for this script) and reads use it.
// * A change made through the site or the menu reads the Sheet, then saves
//   the new copy before letting go of the lock.
// * A read that finds no copy reads the Sheet and saves one, holding the lock
//   so it can't put back a copy older than a change that just finished.
// * Editing the Sheet by hand throws the copy away (onEdit, below).
// * Every copy expires after CACHE_SECONDS anyway, because deleting rows by
//   hand does not fire onEdit.
// Changes never use the copy, so a stale copy can show a spot that just
// filled, but can never overfill a shift.
//
// The cache holds at most 100 KB per entry, so the copy is split into parts.
// Each copy gets its own id ("gen"), and db.head names the current one, so a
// reader never mixes parts of two copies.

var CACHE_SECONDS = 3600;
var CACHE_PART = 90000;

function cacheParts_(head) {
  var p = String(head).split(':'), keys = [];
  for (var i = 0; i < (parseInt(p[1], 10) || 0); i++) keys.push('db.' + p[0] + '.' + i);
  return keys;
}

function cacheRead_() {
  try {
    var cache = CacheService.getScriptCache();
    var head = cache.get('db.head');
    if (!head) return null;
    var keys = cacheParts_(head), parts = cache.getAll(keys), s = '';
    for (var i = 0; i < keys.length; i++) {
      if (typeof parts[keys[i]] !== 'string') return null;
      s += parts[keys[i]];
    }
    return s ? JSON.parse(s) : null;
  } catch (err) {
    console.warn('Could not read the quick copy: ' + err);
    return null;
  }
}

function cacheWrite_(db) {
  try {
    var copy = {};
    Object.keys(Core.TABLES).forEach(function (k) { copy[k] = k === 'log' ? [] : db[k]; });
    // Plain ASCII, so 90,000 characters is 90,000 bytes.
    var s = JSON.stringify(copy).replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
    var cache = CacheService.getScriptCache();
    var old = cache.get('db.head');
    var gen = Utilities.getUuid().replace(/-/g, '').slice(0, 12), parts = {}, n = 0;
    for (var i = 0; i < s.length; i += CACHE_PART) parts['db.' + gen + '.' + (n++)] = s.slice(i, i + CACHE_PART);
    cache.putAll(parts, CACHE_SECONDS);
    cache.put('db.head', gen + ':' + n, CACHE_SECONDS);
    if (old) cache.removeAll(cacheParts_(old));
  } catch (err) {
    console.warn('Could not save the quick copy: ' + err);
    cacheClear_();
  }
}

function cacheClear_() {
  try {
    var cache = CacheService.getScriptCache();
    var head = cache.get('db.head');
    cache.remove('db.head');
    if (head) cache.removeAll(cacheParts_(head));
  } catch (err) {
    console.warn('Could not clear the quick copy: ' + err);
  }
}

// Counts a wrong leader passcode. Reads the Sheet fresh, because the check that
// failed may have run on the quick copy. After PASSCODE_TRIES wrong tries the
// link locks until the owner makes a new passcode.
function recordPasscodeFailure_(adminId, haveLock) {
  var lock = haveLock ? null : LockService.getScriptLock();
  if (lock && !lock.tryLock(10000)) return;
  try {
    var db = readDb_();
    var out = Core.passcodeFailed(db, env_(), adminId);
    if (out.mutations.length) {
      applyMutations_(db, out.mutations);
      SpreadsheetApp.flush();
      cacheWrite_(db);
    }
  } catch (err) {
    console.error('Could not count a wrong passcode: ' + err);
    cacheClear_();
  } finally {
    if (lock) lock.releaseLock();
  }
}

function readDbAndCache_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return readDb_();
  try {
    var db = cacheRead_(); // another request may have just saved one
    if (db) return db;
    db = readDb_();
    cacheWrite_(db);
    return db;
  } finally {
    lock.releaseLock();
  }
}

// Runs by itself whenever someone edits the Sheet by hand.
function onEdit() {
  cacheClear_();
}

// ---------- reading and writing the Sheet ----------

function headerOf_(sh) {
  var lastCol = sh.getLastColumn();
  if (!lastCol) return [];
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
}

// Reads every tab (except Log) into row objects keyed by the header row.
function readDb_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tz = ss.getSpreadsheetTimeZone();
  var db = { _rows: {}, _headers: {} };
  Object.keys(Core.TABLES).forEach(function (key) {
    var t = Core.TABLES[key];
    db[key] = [];
    db._rows[key] = {};
    if (key === 'log') return;
    var sh = ss.getSheetByName(t.sheet);
    if (!sh) throw new Error('Missing tab "' + t.sheet + '". Run Booth sign-up > Set up or repair the sheet.');
    var values = sh.getDataRange().getValues();
    var header = values.length ? values[0].map(function (h) { return String(h).trim(); }) : [];
    db._headers[key] = header;
    var idCol = t.cols[0];
    for (var r = 1; r < values.length; r++) {
      var row = {}, empty = true;
      for (var c = 0; c < header.length; c++) {
        if (!header[c]) continue;
        var v = cellToString_(values[r][c], header[c], tz);
        row[header[c]] = v;
        if (v !== '') empty = false;
      }
      if (empty) continue;
      db[key].push(row);
      if (row[idCol]) db._rows[key][row[idCol]] = r + 1;
    }
  });
  return db;
}

// Cells typed by hand can arrive as dates, numbers or checkboxes. Turn them
// back into the plain strings core.js expects.
function cellToString_(v, col, tz) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    if (Utilities.formatDate(v, tz, 'yyyy') === '1899' || col === 'start' || col === 'end') return Utilities.formatDate(v, tz, 'HH:mm');
    if (Utilities.formatDate(v, tz, 'HH:mm') === '00:00') return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
    return Utilities.formatDate(v, tz, "yyyy-MM-dd'T'HH:mm");
  }
  if (v === true) return 'yes';
  if (v === false) return 'no';
  return String(v).trim();
}

function applyMutations_(db, mutations) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var byTable = {};
  mutations.forEach(function (m) { (byTable[m.table] = byTable[m.table] || []).push(m); });
  Object.keys(byTable).forEach(function (table) {
    var t = Core.TABLES[table];
    var sh = ss.getSheetByName(t.sheet);
    if (!sh) throw new Error('Missing tab "' + t.sheet + '". Run Booth sign-up > Set up or repair the sheet.');
    var header = ((db._headers && db._headers[table] && db._headers[table].length) ? db._headers[table] : headerOf_(sh)).slice();
    // A newer version of the code may add columns. Add any that are missing,
    // so an update works without running setup first.
    byTable[table].forEach(function (m) {
      t.cols.forEach(function (c) {
        if (m.row && m.row[c] !== undefined && header.indexOf(c) < 0) {
          header.push(c);
          if (header.length > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), header.length - sh.getMaxColumns());
          sh.getRange(1, header.length).setValue(c).setFontWeight('bold');
          if (sh.getMaxRows() > 1) sh.getRange(2, header.length, sh.getMaxRows() - 1, 1).setNumberFormat('@');
        }
      });
    });
    if (db._headers) db._headers[table] = header;
    var idCol = t.cols[0];
    var inserts = [], updates = {};
    byTable[table].forEach(function (m) {
      if (m.op === 'insert') inserts.push(m.row);
      else updates[m.id] = m.row;
    });
    // A row inserted and then updated in the same request is written once, by the insert.
    inserts.forEach(function (r) { delete updates[r[idCol]]; });
    Object.keys(updates).forEach(function (id) {
      var rowNum = db._rows && db._rows[table] && db._rows[table][id];
      if (!rowNum) throw new Error('Row ' + id + ' was not found on the ' + t.sheet + ' tab.');
      sh.getRange(rowNum, 1, 1, header.length).setValues([rowValues_(header, updates[id])]);
    });
    if (inserts.length) {
      var start = sh.getLastRow() + 1, need = start + inserts.length - 1;
      if (need > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
      var range = sh.getRange(start, 1, inserts.length, header.length);
      range.setNumberFormat('@');
      range.setValues(inserts.map(function (r) { return rowValues_(header, r); }));
      if (db._rows) {
        db._rows[table] = db._rows[table] || {};
        inserts.forEach(function (r, i) { if (r[idCol]) db._rows[table][r[idCol]] = start + i; });
      }
    }
  });
}

function rowValues_(header, row) {
  return header.map(function (h) {
    if (!h) return '';
    var v = row[h];
    v = v === undefined || v === null ? '' : String(v);
    // A leading quote keeps Sheets from reading the text as a formula.
    return /^[=+\-@]/.test(v) ? "'" + v : v;
  });
}

// ---------- environment for core.js ----------

function env_() {
  return {
    nowIn: function (tz) { return Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm"); },
    newId: function (prefix) { return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); },
    newToken: function () { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); },
    newPasscode: function () { return newPasscode_(); },
    hash: function (text) { return sha256Hex_(text); }
  };
}

// Six random digits, from the random part of a UUID (48 bits, so the remainder is near even).
function newPasscode_() {
  var n = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000;
  return ('00000' + n).slice(-6);
}

function sha256Hex_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function sendEmails_(emails) {
  (emails || []).forEach(function (m) {
    try {
      if (MailApp.getRemainingDailyQuota() < 1) {
        console.warn('Daily email limit reached; one email was not sent.');
        return;
      }
      var opts = { name: m.name };
      if (m.replyTo) opts.replyTo = m.replyTo;
      MailApp.sendEmail(m.to, m.subject, m.body, opts);
    } catch (err) {
      console.error('Email failed: ' + err);
    }
  });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
