/*
 * Booth sign-up: the page families and leaders use.
 *
 * One page for everyone. The private link (#k=...) says who you are: a family
 * or a troop leader. Links are saved on this device, so the page opens straight
 * to your sign-up next time. A parent with scouts in two troops (or a leader who
 * is also a parent) can switch between saved links at the top of the page.
 *
 * Everything that came from the Sheet goes through esc() before it becomes
 * HTML, so a name typed as <b>Maya</b> shows as typed instead of running.
 */
(function () {
  'use strict';

  const CFG = window.BOOTH_CONFIG || {};
  const STORE = 'booth-signup.links.v1';
  const GRADES = ['Daisy', 'Brownie', 'Junior', 'Cadette', 'Senior', 'Ambassador'];
  const SOURCES = { troop: 'Troop secured', lottery: 'Council lottery', fcfs: 'First come first serve', other: 'Other' };
  const app = document.getElementById('app');
  // The deploy adds the version to app.js's address (app.js?v=1a2b3c4d). The
  // demo's files get the same version, so phones never mix old and new code.
  const VER = (((document.currentScript && document.currentScript.src) || '').split('?v=')[1] || '').replace(/[^0-9a-f]/g, '');
  const DEMO_ON = 'booth-signup.demo-on';

  const S = {
    links: [], cur: null, troop: null, board: null, meta: null, families: null, demo: false,
    open: {}, onlyOpen: false, showPast: false, newLink: null, lastRoute: '', redraw: null,
    cal: { month: '', day: '' } // the calendar's month (YYYY-MM) and the day picked in it
  };

  // ---------- small helpers ----------

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const firstName = (s) => String(s || '').trim().split(/\s+/)[0] || '';
  const minutes = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const hoursText = (m) => { const h = Math.round(m / 6) / 10; return h + (h === 1 ? ' hour' : ' hours'); };
  // 810 minutes as "1:30 PM" and as "13:30", the two ways the site writes a time.
  const clockText = (m) => { const h = Math.floor(m / 60); return (h % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  // Booth times come from a list on the quarter hour, 6 AM to 10 PM. The
  // browser's own time box fills in the current minute (9:55), which no booth uses.
  function timeOptions(cur) {
    const list = [];
    for (let m = 6 * 60; m <= 22 * 60; m += 15) list.push(m);
    const c = cur ? minutes(cur) : NaN;
    if (c >= 0 && !list.includes(c)) list.push(c); // keeps an odd time saved earlier
    list.sort((a, b) => a - b);
    return '<option value="">Pick a time</option>' + list.map((m) => `<option value="${hhmm(m)}"${m === c ? ' selected' : ''}>${clockText(m)}</option>`).join('');
  }
  function addDays(date, n) { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
  const mapUrl = (address) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address);
  const mapLink = (address) => `<a class="no-print" href="${esc(mapUrl(address))}" target="_blank" rel="noopener noreferrer">Map</a>`;
  const pill = (status) => `<span class="pill ${esc(status.code)}">${esc(status.text)}</span>`;
  const BOOTH_PILLS = { requested: 'Requested', confirmed: 'Confirmed', cancelled: 'Cancelled' };
  const boothPill = (st) => `<span class="pill ${BOOTH_PILLS[st] ? st : 'requested'}">${BOOTH_PILLS[st] || 'Requested'}</span>`;
  const scoutLabel = (s) => s.first_name + (s.last_initial ? ' ' + s.last_initial + '.' : '');
  const telLink = (phone) => `<a href="tel:${esc(String(phone).replace(/[^\d+]/g, ''))}">${esc(phone)}</a>`;
  const familiesText = (n) => n + (n === 1 ? ' family' : ' families');
  const numField = (name, label, v) => `<label class="field">${label}<input type="number" name="${name}" min="0" max="30" inputmode="numeric" value="${esc(v)}"></label>`;
  // Spots left on a shift: a number, or null when the troop set no limit.
  const room = (n) => n === null || n > 0;
  function spotsLine(t) {
    if (t.scout_spots === null && t.adult_spots === null) return 'No limit on scouts or adults.';
    const part = (n, w) => n === null ? `no limit on ${w}s` : `${plural(n, w + ' spot')} open`;
    const s = part(t.scout_spots, 'scout') + ', ' + part(t.adult_spots, 'adult') + '.';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  let toastTimer;
  function toast(msg, bad) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, bad ? 7000 : 4000);
  }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  // ---------- saved links ----------

  function loadLinks() {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) || '[]');
      return Array.isArray(v) ? v.filter((l) => l && typeof l.k === 'string') : [];
    } catch (e) { return []; }
  }
  function saveLinks() {
    if (S.demo) { window.BoothDemo.saveLinks(S.links); return; }
    try { localStorage.setItem(STORE, JSON.stringify(S.links)); } catch (e) { /* private browsing: links last for this visit only */ }
  }
  // The link in use is always first in the list.
  function useLink(link) {
    S.links = [link].concat(S.links.filter((l) => l !== link));
    S.cur = link;
    S.troop = null; S.board = null; S.meta = null; S.families = null; S.open = {}; S.newLink = null; S.cal = { month: '', day: '' };
    saveLinks();
  }
  // Moves a link from the address bar into saved links, then takes it out of
  // the address bar so it doesn't sit in history or get copied by accident.
  function takeLinkFromAddress() {
    const h = location.hash.slice(1);
    if (!/(^|[&/?])k=/.test(h)) return;
    const p = new URLSearchParams(h.replace(/^\/?\??/, ''));
    const k = p.get('k') || '', a = p.get('a') || '';
    history.replaceState(null, '', location.pathname + location.search + '#/');
    if (!/^[A-Za-z0-9]{20,128}$/.test(k)) return;
    if (S.demo || demoWasOn()) endDemo(); // a link from an email or text always opens the real sign-up
    const api = /^[A-Za-z0-9_-]{20,120}$/.test(a) ? a : '';
    const found = S.links.find((l) => l.k === k);
    if (found) { if (api) found.a = api; useLink(found); } else useLink({ k, a: api, label: '' });
  }

  // ---------- talking to the sign-up sheet ----------

  function apiUrl() {
    return S.cur && S.cur.a ? 'https://script.google.com/macros/s/' + S.cur.a + '/exec' : (CFG.apiUrl || '');
  }
  // text/plain keeps the browser from sending a preflight request, which Apps Script can't answer.
  async function api(action, data) {
    const req = { action, token: S.cur.k, passcode: S.cur.p || '', data: data || {} };
    let out;
    if (S.demo) {
      try { out = window.BoothDemo.respond(req); } catch (e) { throw new Error('Something went wrong in the demo. Open the demo menu and tap Start over.'); }
    } else {
      let res;
      try {
        res = await fetch(apiUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req) });
      } catch (e) {
        throw new Error('Couldn’t reach the sign-up. Check your connection and try again.');
      }
      try { out = await res.json(); } catch (e) { throw new Error('The sign-up sent back something unexpected. Try again in a minute.'); }
    }
    if (!out.ok) { const err = new Error(out.error || 'Something went wrong.'); err.code = out.code || ''; throw err; }
    return out.data;
  }

  // ---------- the demo ----------
  // #demo runs the real rules on made-up troops and families inside this
  // browser (site/demo.js). While it is on, api() answers from there and never
  // calls Google, and the page uses the demo's own list of links. It stays on
  // for this browser tab until "Leave the demo" or a real link is opened.

  function demoWasOn() { try { return sessionStorage.getItem(DEMO_ON) === '1'; } catch (e) { return false; } }
  function loadScript(src) {
    return new Promise((done, fail) => {
      const el = document.createElement('script');
      el.src = src + (VER ? '?v=' + VER : '');
      el.onload = done;
      el.onerror = () => { el.remove(); fail(new Error('load')); };
      document.head.appendChild(el);
    });
  }
  let demoFiles = null;
  async function startDemo() {
    if (!window.BoothDemo) {
      // core.js first: seed.js and demo.js use what it sets up.
      if (!demoFiles) demoFiles = (async () => { for (const f of ['demo/core.js', 'demo/seed.js', 'demo.js']) await loadScript(f); })();
      try { await demoFiles; } catch (e) { demoFiles = null; throw e; }
    }
    if (S.demo) return;
    S.demo = true;
    try { sessionStorage.setItem(DEMO_ON, '1'); } catch (e) { /* the demo lasts until this page is reloaded */ }
    S.links = window.BoothDemo.links();
    useLink(S.links[0]);
  }
  function endDemo() {
    S.demo = false;
    try { sessionStorage.removeItem(DEMO_ON); } catch (e) { /* ignore */ }
    S.links = loadLinks();
    S.cur = S.links[0] || null;
    S.troop = null; S.board = null; S.meta = null; S.families = null; S.open = {}; S.newLink = null; S.cal = { month: '', day: '' };
    S.lastRoute = '';
  }

  function noteBoard(b) {
    Object.assign(S.cur, { role: b.role, troop: b.troop.label, label: S.cur.d ? S.cur.label : b.troop.label + (b.role === 'admin' ? ' leader' : ' family') });
    S.troop = b.troop;
    if (b.role === 'admin') S.meta = { settings: b.settings, troops: b.troops, people: b.people, admin: b.admin };
    saveLinks();
    renderChrome();
  }
  async function needMeta() { if (!S.meta) noteBoard(await api('board')); }

  // ---------- page frame ----------

  function parseRoute() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    return { name: parts[0] || '', id: decodeURIComponent(parts[1] || '') };
  }
  const TAB_OF = { '': 'coverage', coverage: 'coverage', booths: 'booths', booth: 'booths', 'booth-new': 'booths', 'booth-edit': 'booths', families: 'families', 'family-new': 'families', 'family-edit': 'families', totals: 'totals' };

  function renderChrome() {
    const demoHome = parseRoute().name === 'demo';
    const troop = !demoHome && S.cur && S.cur.troop;
    const bar = document.getElementById('demo-bar');
    if (bar) {
      bar.hidden = !S.demo;
      bar.innerHTML = S.demo ? `<div class="wrap demo-row"><span><b>Demo:</b> made-up troops and families. Nothing gets sent.</span>
        <span class="demo-acts">${demoHome ? '' : '<a href="#demo">Demo menu</a>'}<button type="button" class="small" data-act="demo-leave">Leave the demo</button></span></div>` : '';
    }
    document.getElementById('brand').innerHTML = troop ? `<span class="troop">${esc(troop)}</span> booth sign-up` : 'Cookie booth sign-up';
    document.title = troop ? troop + ' booth sign-up' : 'Cookie booth sign-up';
    const tabs = document.getElementById('tabs');
    if (!demoHome && S.cur && S.cur.role === 'admin') {
      const cur = TAB_OF[parseRoute().name];
      tabs.innerHTML = [['coverage', 'Coverage'], ['booths', 'Booths'], ['families', 'Families'], ['totals', 'Totals']]
        .map(([k, l]) => `<a href="#/${k}"${cur === k ? ' aria-current="page"' : ''}>${l}</a>`).join('');
      tabs.hidden = false;
    } else {
      tabs.hidden = true;
      tabs.innerHTML = '';
    }
    document.getElementById('switcher').innerHTML = S.links.length > 1
      ? `<label><span class="sr-only">Switch to another saved link</span><select data-change="switch-link">${S.links.map((l, i) => `<option value="${i}"${l === S.cur ? ' selected' : ''}>${esc(l.label || 'Saved link ' + (i + 1))}</option>`).join('')}</select></label>`
      : '';
    document.getElementById('foot').innerHTML = S.cur && !S.demo ? '<p><button type="button" data-act="forget">Forget this link on this device</button></p>' : '';
  }

  let seq = 0;
  async function route() {
    const my = ++seq;
    takeLinkFromAddress();
    const r = parseRoute();
    if (!S.demo && (r.name === 'demo' || demoWasOn())) {
      try { await startDemo(); } catch (e) {
        if (my === seq) { renderChrome(); app.innerHTML = '<div class="form-error">The demo didn’t load. Check your connection and try again.</div><div class="row"><button type="button" data-act="reload">Try again</button></div>'; }
        return;
      }
      if (my !== seq) return;
    }
    const key = (S.cur ? S.cur.k : '') + '|' + r.name + '|' + r.id;
    const changed = key !== S.lastRoute;
    S.lastRoute = key;
    if (changed) { S.open = {}; S.cal.day = ''; window.scrollTo(0, 0); }
    renderChrome();
    if (r.name === 'demo') return renderDemoHome();
    if (!S.cur) return renderWelcome();
    if (!S.demo && !apiUrl()) return renderNotConnected();
    if (changed) app.innerHTML = '<p class="loading">Loading…</p>';
    try {
      const view = await load(r);
      if (my !== seq) return; // a newer page was asked for while this one loaded
      view();
      renderChrome();
      if (changed) app.focus({ preventScroll: true });
    } catch (e) {
      if (my !== seq) return;
      if (e.code === 'link') renderBadLink(); else if (isPasscodeError(e)) renderPasscode(e); else renderProblem(e);
    }
  }

  // Fetches what a page needs, then returns a function that draws it.
  async function load(r) {
    if (!S.cur.role || S.cur.role === 'family') {
      const b = await api('board');
      noteBoard(b);
      if (b.role === 'family') return () => renderFamily(b);
      if (r.name === '' || r.name === 'coverage') return () => renderCoverage(b);
    }
    switch (r.name) {
      case '':
      case 'coverage': { const b = await api('board'); noteBoard(b); return () => renderCoverage(b); }
      case 'booths': { const b = await api('board', { include_past: S.showPast }); noteBoard(b); return () => renderBooths(b); }
      case 'booth': { const b = await api('board', { booth_id: r.id }); noteBoard(b); return () => renderRoster(b); }
      case 'booth-new': { await needMeta(); return () => renderBoothForm(null, false); }
      case 'booth-edit': { const b = await api('board', { booth_id: r.id }); noteBoard(b); return () => renderBoothForm(b.booths[0] || null, true); }
      case 'families': { const f = await api('admin.families'); await needMeta(); S.families = f; return () => renderFamilies(f); }
      case 'family-new': return () => renderFamilyForm(null, false);
      case 'family-edit': {
        const f = await api('admin.families');
        S.families = f;
        return () => renderFamilyForm(f.households.find((h) => h.household_id === r.id) || null, true);
      }
      case 'totals': { const t = await api('admin.totals'); await needMeta(); return () => renderTotals(t); }
      default: return () => { location.hash = '#/'; };
    }
  }

  async function renderWelcome() {
    S.redraw = null;
    app.innerHTML = `<h1>Cookie booth sign-up</h1>
      <p>Open the private link your troop sent you by email or text. It brings you straight to your family’s sign-up. There’s no account or password.</p>
      <p class="muted">Lost your link? Ask your troop cookie coordinator for a new one.</p>
      <p class="muted">Troop leader? <a href="#demo">Try the demo</a> with made-up troops and families.</p>
      <div id="dev-links"></div>`;
    if (!CFG.dev) return;
    try {
      const links = await (await fetch('/dev/links')).json();
      const box = document.getElementById('dev-links');
      if (box && links.length) {
        box.innerHTML = `<div class="card"><h2>Demo links</h2><p class="small muted">Fake data on this computer only.</p>${links.map((l) => `<p><a href="${esc(l.url)}">${esc(l.label)}</a></p>`).join('')}</div>`;
      }
    } catch (e) { /* not the dev server */ }
  }

  function renderDemoHome() {
    S.redraw = null;
    const people = S.links.map((l, i) => ({ l, i })).sort((a, c) => (a.l.o || 0) - (c.l.o || 0));
    const buttons = (leaders) => people.filter(({ l }) => !!l.p === leaders)
      .map(({ l, i }) => `<button type="button" class="${leaders ? 'primary' : ''}" data-act="demo-as" data-i="${i}">${esc(l.label)}</button>`).join('');
    app.innerHTML = `<h1>Booth sign-up demo</h1>
      <p>Two made-up troops, 1111 and 2222, and a few made-up families. Click around as much as you like. Nothing here is real and nothing gets sent.</p>
      <h2>Leaders</h2>
      <p class="small muted">Shift coverage, booths and rosters, families, and season totals.</p>
      <div class="row">${buttons(true)}</div>
      <h2>Families</h2>
      <p class="small muted">What a family sees when they open their link. The Riveras have a scout in each troop.</p>
      <div class="row">${buttons(false)}</div>
      <h2>Things to try</h2>
      <ul>
        <li>Sign up as a family, then switch to their leader with the menu at the top and find them on the roster.</li>
        <li>As the Troop 1111 leader, add a booth and tick Troop 2222 to share it.</li>
        <li>As the Riveras, add a grandparent under Your family, then sign them up for a shift.</li>
        <li>Mark Came or No show on a roster.</li>
        <li>Tap a day on the calendar to see just that day’s booths.</li>
        <li>Cancel a booth.</li>
      </ul>
      <p class="small muted">The real site asks leaders for a passcode once on each phone, and takes a few seconds to save. The demo skips both.</p>
      <div class="card"><p>Your changes stay in this browser.</p>
        <div class="row"><button type="button" data-act="demo-reset">Start over</button><button type="button" data-act="demo-leave">Leave the demo</button></div></div>`;
  }

  function renderNotConnected() {
    app.innerHTML = `<h1>Almost ready</h1><p>This page isn’t connected to a sign-up sheet yet. Whoever set it up needs to paste the Apps Script web app address into <code>site/config.js</code>.</p>`;
  }

  function renderBadLink() {
    closeModal();
    S.redraw = null;
    app.innerHTML = `<h1>This link isn’t working</h1>
      <p>It may have been replaced with a new one. Ask your troop cookie coordinator to send you a new link.</p>
      <div class="row"><button type="button" data-act="forget">Forget this link on this device</button></div>
      ${S.links.length > 1 ? '<p class="muted">Or pick another saved link at the top of the page.</p>' : ''}`;
  }

  function isPasscodeError(e) { return /^passcode_/.test(e.code || ''); }

  // Leader links also need the leader's passcode, asked for once per device and
  // saved with the link. A passcode the sign-up rejects is forgotten at once, so a
  // stale one can't use up tries.
  function renderPasscode(e) {
    closeModal();
    S.redraw = null;
    if (e.code === 'passcode_wrong' && S.cur) { delete S.cur.p; saveLinks(); }
    const canTry = e.code === 'passcode_needed' || e.code === 'passcode_wrong';
    app.innerHTML = `<h1>Leader passcode</h1>
      ${canTry ? `<p>Enter the passcode that came with your leader link. This phone or computer remembers it, so you only do this once here.</p>
      ${e.code === 'passcode_wrong' ? `<div class="form-error">${esc(e.message)}</div>` : ''}
      <form data-form="passcode" autocomplete="off">
        <label class="field">Passcode<span class="hint">Six digits.</span><input name="passcode" type="password" inputmode="numeric" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20" required></label>
        <div class="form-error" hidden></div>
        <div class="row"><button type="submit" class="primary" data-busy="Checking…">Open leader pages</button></div>
      </form>
      <p class="muted">Lost it? Ask the person who runs your sign-up Sheet for a new passcode.</p>`
      : `<div class="form-error">${esc(e.message)}</div><div class="row"><button type="button" data-act="reload">Try again</button></div>`}
      ${S.links.length > 1 ? '<p class="muted">Or pick another saved link at the top of the page.</p>' : ''}`;
    const input = app.querySelector('input[name=passcode]');
    if (input) input.focus();
  }

  function renderProblem(e) {
    app.innerHTML = `<div class="form-error">${esc(e.message)}</div><div class="row"><button type="button" data-act="reload">Try again</button></div>`;
  }

  function contactSentence(troop, verb) {
    const name = troop.contact_name || 'your troop cookie coordinator';
    return `${verb} ${esc(name)}${troop.contact_email ? ` at <a href="mailto:${esc(troop.contact_email)}">${esc(troop.contact_email)}</a>` : ''}`;
  }

  // ---------- families ----------

  function myShifts(b) {
    const out = [];
    b.booths.forEach((booth) => booth.shifts.forEach((shift) => {
      const people = [];
      shift.troops.forEach((t) => t.scouts.concat(t.adults).forEach((p) => { if (p.mine) people.push(p); }));
      if (people.length) out.push({ booth, shift, people });
    }));
    return out;
  }
  const otherTroops = (b, booth) => booth.troops.filter((t) => t.troop_id !== b.troop.troop_id).map((t) => t.label);
  const canJoin = (shift) => { const t = shift.troops.find((x) => x.mine); return !!t && !shift.started && (room(t.scout_spots) || room(t.adult_spots)); };

  function renderFamily(b) {
    S.board = b;
    S.redraw = () => renderFamily(b);
    const me = b.me, mine = myShifts(b);
    let h = `<h1>Hi, ${esc(firstName(me.contact_name))}</h1>
      <p class="sub">Pick cookie booth shifts for your scout and an adult. New booths are added all season.</p>`;
    if (!me.scouts.length && !me.adults.length) h += `<div class="note">Your family doesn’t have any scouts or adults listed yet. ${contactSentence(b.troop, 'Ask')} to add them.</div>`;
    h += '<h2>Your shifts</h2>' + (mine.length ? mine.map((m) => yourShift(b, m)).join('') : '<div class="empty">Nothing yet. Pick a shift below.</div>');
    h += '<h2>Pick a shift</h2>' + calendar(b.now.slice(0, 10), familyDays(b), 'family');
    h += `<label class="check"><input type="checkbox" data-change="only-open"${S.onlyOpen ? ' checked' : ''}> Only show shifts with open spots</label>`;
    h += familyBooths(b);
    h += familyCard(b);
    h += contactCard(b);
    // A leader opening their own family's link doesn't need to be told to email themselves.
    const ownContact = !!me.email && me.email.toLowerCase() === String(b.troop.contact_email || '').toLowerCase();
    if (!ownContact) h += `<p class="small muted">Questions? ${contactSentence(b.troop, 'Contact')}.</p>`;
    app.innerHTML = h;
  }

  function yourShift(b, m) {
    const { booth, shift, people } = m, cancelled = booth.status === 'cancelled', others = otherTroops(b, booth);
    const when = booth.date_text + ', ' + shift.time_text;
    const lateDrop = !cancelled && !shift.started && people.some((p) => p.status === 'signed' && !p.can_drop);
    const rows = people.map((p) => `<li><span class="person">${esc(p.name)}${p.type === 'adult' ? ' <span class="tag">adult</span>' : ''}</span>
      <span class="actions">${p.can_drop && !cancelled ? `<button type="button" class="small danger" data-act="drop" data-id="${esc(p.signup_id)}" data-name="${esc(p.name)}" data-when="${esc(when)}">Drop</button>` : ''}</span></li>`).join('');
    return `<div class="card${cancelled ? ' cancelled' : ''}">
      <div class="card-head"><div>
        <div class="when">${esc(when)}</div>
        <div class="place">${esc(booth.place_name)}</div>
        <div class="addr">${esc(booth.address)} ${mapLink(booth.address)}</div>
      </div>${cancelled ? boothPill('cancelled') : booth.status === 'requested' ? '<span class="pill requested">Not confirmed yet</span>' : ''}</div>
      ${others.length ? `<p class="small muted">Joint booth with ${esc(others.join(' and '))}</p>` : ''}
      ${booth.notes ? `<div class="note">${esc(booth.notes)}</div>` : ''}
      <ul class="names">${rows}</ul>
      ${cancelled ? '<p class="small">This booth was cancelled. You don’t need to do anything.</p>' : ''}
      ${lateDrop ? `<p class="small muted">It’s too close to the shift to drop it here. If you can’t make it, ${contactSentence(b.troop, 'contact')}.</p>` : ''}
      ${!cancelled && !shift.ended ? `<div class="row"><button type="button" class="small" data-act="ics" data-booth="${esc(booth.booth_id)}" data-shift="${esc(shift.shift_id)}">Add to calendar</button>
        <a class="btn small" href="${esc(gcalUrl(b, booth, shift))}" target="_blank" rel="noopener noreferrer">Google Calendar</a></div>` : ''}
    </div>`;
  }

  function familyBooths(b) {
    let h = '', last = '', shown = 0;
    b.booths.forEach((booth) => {
      if (booth.status !== 'confirmed' || (S.cal.day && booth.date !== S.cal.day)) return;
      const shifts = booth.shifts.filter((s) => !s.ended && s.troops.some((t) => t.mine) && (!S.onlyOpen || canJoin(s)));
      if (!shifts.length) return;
      shown++;
      if (booth.date !== last) { h += `<div class="date-head">${esc(booth.date_text)}</div>`; last = booth.date; }
      const others = otherTroops(b, booth);
      h += `<div class="card"><div class="place">${esc(booth.place_name)}</div>
        <div class="addr">${esc(booth.address)} ${mapLink(booth.address)}</div>
        <div class="small muted">${esc(booth.time_text)}${others.length ? ' · Joint booth with ' + esc(others.join(' and ')) : ''}</div>
        ${booth.notes ? `<div class="note">${esc(booth.notes)}</div>` : ''}
        ${shifts.map((s) => familyShift(b, booth, s)).join('')}</div>`;
    });
    if (!shown && S.cal.day) h += '<div class="empty">No open spots that day.</div>';
    else if (!shown) h += `<div class="empty">${S.onlyOpen ? 'No open spots right now.' : 'No booths are open for sign-up right now.'} New booths are added all season, so check back.</div>`;
    return h;
  }

  function familyShift(b, booth, s) {
    const t = s.troops.find((x) => x.mine);
    let action;
    if (s.started) action = '<p class="small muted">This shift has started.</p>';
    else if (!canJoin(s)) action = `<p class="small muted">${booth.joint ? esc(t.label) + '’s spots on this shift are full.' : 'This shift is full.'}</p>`;
    else if (S.open['su:' + s.shift_id]) action = signupForm(b, s, t);
    else action = `<button type="button" class="primary" data-act="open" data-key="su:${esc(s.shift_id)}">Sign up</button>`;
    return `<div class="shift"><div class="row"><span class="shift-time">${esc(s.time_text)}</span>${booth.joint ? '' : pill(t.status)}</div>
      ${s.troops.map((x) => troopLine(x, booth.joint)).join('')}${action}</div>`;
  }

  function troopLine(t, joint) {
    const scouts = t.scouts.map((p) => esc(p.name)).join(', ');
    const adults = t.adults.map((p) => esc(p.name)).join(', ');
    const short = Math.max(0, t.adults_min - t.adults.length);
    const adultNote = short ? short + ' more needed' : t.adult_spots === null ? 'no limit' : t.adult_spots ? 'room for ' + t.adult_spots + ' more' : 'full';
    return `<div class="troop-line">${joint ? `<div><span class="troop-name">${esc(t.label)}</span>${pill(t.status)}</div>` : ''}
      <div class="who">Scouts: ${scouts || '<span class="muted">none yet</span>'} <span class="muted small">(${t.scouts_max === null ? 'no limit' : t.scout_spots + ' of ' + t.scouts_max + ' open'})</span></div>
      <div class="who">Adults: ${adults || '<span class="muted">none yet</span>'} <span class="muted small">(${adultNote})</span></div></div>`;
  }

  function signupForm(b, s, t) {
    const already = new Set(t.scouts.concat(t.adults).filter((p) => p.mine).map((p) => p.person_id));
    const box = (kind, p, spots) => {
      const on = already.has(p.id), off = on || spots === 0;
      return `<label class="check${off ? ' disabled' : ''}"><input type="checkbox" name="${kind}" value="${esc(p.id)}"${off ? ' disabled' : ''}${on ? ' checked' : ''}> ${esc(p.name)}${on ? ' (already on this shift)' : ''}</label>`;
    };
    return `<form class="inline" data-form="signup" data-key="su:${esc(s.shift_id)}" data-shift="${esc(s.shift_id)}">
      <p class="small muted">Who’s coming? ${spotsLine(t)}</p>
      ${b.me.scouts.map((p) => box('scout', p, t.scout_spots)).join('')}
      ${b.me.adults.map((p) => box('adult', p, t.adult_spots)).join('')}
      ${b.settings.families_edit_adults !== false ? '<p class="small muted">Someone else coming? Add them under Your family, below.</p>' : ''}
      <div class="form-error" hidden></div>
      <div class="row"><button type="submit" class="primary">Sign up</button><button type="button" data-act="close" data-key="su:${esc(s.shift_id)}">Cancel</button></div>
    </form>`;
  }

  // The family's own people. Families can add, change and remove adults
  // (a parent, a grandparent) unless the troop turned that off. Scouts are
  // always added by a leader, since they have to be registered.
  function familyCard(b) {
    const me = b.me, canEdit = b.settings.families_edit_adults !== false;
    const adultLine = (a) => {
      const bits = [];
      if (a.email) bits.push(esc(a.email), a.notify_all ? 'Gets emails about every family shift' : 'Gets emails about their own shifts');
      else bits.push('No email of their own');
      if (a.phone) bits.push(esc(a.phone));
      return bits.map((x) => `<span class="small muted block">${x}</span>`).join('');
    };
    const rows = me.adults.map((a) => S.open['adult:' + a.id] ? `<li class="editing">${adultForm(b, a)}</li>` : `<li>
      <span class="person">${esc((a.first_name + ' ' + a.last_name).trim())}${adultLine(a)}</span>
      ${canEdit ? `<span class="actions"><button type="button" class="small" data-act="open" data-key="adult:${esc(a.id)}">Edit</button>
        <button type="button" class="small danger" data-act="remove-adult" data-id="${esc(a.id)}" data-name="${esc(a.first_name)}">Remove</button></span>` : ''}</li>`).join('');
    let h = `<div class="card family-card"><h2>Your family</h2>
      <h3>Scouts</h3>
      <p>${me.scouts.length ? esc(me.scouts.map((s) => s.name).join(', ')) : '<span class="muted">None yet</span>'}</p>
      <p class="small muted">Scouts have to be registered, so ${contactSentence(b.troop, 'ask')} to add or change one.</p>
      <h3>Adults</h3>
      ${rows ? `<ul class="names">${rows}</ul>` : '<p class="muted">None yet</p>'}`;
    if (!canEdit) h += `<p class="small muted">To add or change an adult, ${contactSentence(b.troop, 'contact')}.</p>`;
    else if (S.open['adult:new']) h += adultForm(b, null);
    else h += `<div class="row"><button type="button" class="small" data-act="open" data-key="adult:new">Add an adult</button></div>`;
    return h + '</div>';
  }

  function adultForm(b, a) {
    const key = 'adult:' + (a ? a.id : 'new'), v = a || { first_name: '', last_name: '', email: '', phone: '', notify_all: false };
    return `<form class="inline" data-form="adult" data-key="${esc(key)}" data-id="${esc(a ? a.id : '')}">
      ${a ? '' : '<p class="small">Parents and guardians can work a booth. For anyone else, like a grandparent, check with your troop leader first.</p>'}
      <div class="grid">
        <label class="field">First name<input type="text" name="first_name" required maxlength="40" autocomplete="off" value="${esc(v.first_name)}"></label>
        <label class="field">Last name<input type="text" name="last_name" required maxlength="60" autocomplete="off" value="${esc(v.last_name)}"></label>
      </div>
      <label class="field">Email<span class="hint">Optional. Leave it blank if the family email is enough.</span><input type="email" name="email" maxlength="120" autocomplete="off" value="${esc(v.email)}"></label>
      <fieldset><legend>Which emails?</legend>
        <label class="check"><input type="radio" name="notify" value="own"${v.notify_all ? '' : ' checked'}> Only shifts they’re signed up for</label>
        <label class="check"><input type="radio" name="notify" value="all"${v.notify_all ? ' checked' : ''}> Every shift our family signs up for</label>
      </fieldset>
      <label class="field">Mobile number<span class="hint">Optional. Only your troop leaders see it.</span><input type="tel" name="phone" maxlength="30" autocomplete="off" value="${esc(v.phone)}"></label>
      <div class="form-error" hidden></div>
      <div class="row"><button type="submit" class="primary">${a ? 'Save' : 'Add'}</button><button type="button" data-act="close" data-key="${esc(key)}">Cancel</button></div>
    </form>`;
  }

  function contactCard(b) {
    const me = b.me;
    if (!S.open.contact) {
      return `<div class="card"><h2>How we reach you</h2><p>${me.email ? `Booth confirmations, reminders and changes for all your family’s shifts come by email to ${esc(me.email)}.` : 'We don’t have an email address for your family yet, so you won’t get booth reminders or changes. Add one here.'}</p>
        <button type="button" class="small" data-act="open" data-key="contact">${me.email ? 'Change' : 'Add an email'}</button></div>`;
    }
    return `<div class="card"><h2>How we reach you</h2>
      <form data-form="contact" data-key="contact">
        <label class="field">Email<span class="hint">Booth confirmations, reminders and changes come here.</span><input type="email" name="email" required maxlength="120" autocomplete="email" value="${esc(me.email)}"></label>
        <label class="field">Mobile number<span class="hint">Only your troop leaders see it.</span><input type="tel" name="phone" maxlength="30" autocomplete="tel" value="${esc(me.phone)}"></label>
        <div class="form-error" hidden></div>
        <div class="row"><button type="submit" class="primary">Save</button><button type="button" data-act="close" data-key="contact">Cancel</button></div>
      </form></div>`;
  }

  // Calendar times are written as local times with no zone, so the event
  // lands at the same clock time on the family's phone.
  const calStamp = (date, time) => date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00';
  function gcalUrl(b, booth, shift) {
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('Cookie booth: ' + booth.place_name) +
      '&dates=' + calStamp(booth.date, shift.start) + '/' + calStamp(booth.date, shift.end) +
      (b.settings.timezone ? '&ctz=' + encodeURIComponent(b.settings.timezone) : '') + '&location=' + encodeURIComponent(booth.address);
  }
  function icsText(booth, shift, names) {
    const e = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const fold = (line) => line.length <= 74 ? line : line.match(/.{1,73}/g).join('\r\n ');
    const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//booth-signup//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:' + shift.shift_id + '@booth-signup', 'DTSTAMP:' + now,
      'DTSTART:' + calStamp(booth.date, shift.start), 'DTEND:' + calStamp(booth.date, shift.end),
      'SUMMARY:' + e('Cookie booth: ' + booth.place_name), 'LOCATION:' + e(booth.address),
      'DESCRIPTION:' + e('Signed up: ' + names + (booth.notes ? '\n' + booth.notes : '') + '\nWear Girl Scout gear and arrive a few minutes early.'),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + e('Cookie booth at ' + booth.place_name), 'TRIGGER:-PT2H', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n');
  }

  // ---------- month calendar ----------
  // A month grid above the booth list. A day with booths shows one short word
  // and is a button: tapping it shows only that day's booths in the list below.
  // Phones show the short word (Open), wider screens the long one (Open spots).
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const moveMonth = (ym, n) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
  const word = (long, short) => long === short ? long : `<span class="w-long">${long}</span><span class="w-short">${short}</span>`;
  const keyItem = (chip, text) => `<span class="cal-key-item">${chip} ${text}</span>`;
  const CAL_KEYS = {
    family: keyItem(`<span class="cal-tag open">${word('Open spots', 'Open')}</span>`, 'you can sign up') +
      keyItem('<span class="cal-tag full">Full</span>', 'no spots left') + keyItem('<b class="cal-mine-key">✓</b>', 'your family is signed up'),
    leader: keyItem('<span class="cal-tag need">Needs</span>', 'a shift needs people') +
      keyItem(`<span class="cal-tag ok">${word('Covered', 'OK')}</span>`, 'every shift covered') +
      keyItem(`<span class="cal-tag requested">${word('Requested', 'Req.')}</span>`, 'not confirmed yet')
  };

  // What each day looks like for a family: open spots or full, and whether
  // their own family is on a shift that day.
  function familyDays(b) {
    const days = {}, mine = new Set(myShifts(b).filter((m) => m.booth.status !== 'cancelled').map((m) => m.booth.date));
    b.booths.forEach((booth) => {
      if (booth.status !== 'confirmed') return;
      const shifts = booth.shifts.filter((s) => !s.ended && s.troops.some((t) => t.mine));
      if (!shifts.length) return;
      const d = days[booth.date] || (days[booth.date] = { text: booth.date_text, n: 0, open: false });
      d.n++;
      if (shifts.some(canJoin)) d.open = true;
    });
    Object.keys(days).forEach((k) => {
      const d = days[k];
      Object.assign(d, d.open ? { cls: 'open', long: 'Open spots', short: 'Open' } : { cls: 'full', long: 'Full', short: 'Full' });
      d.mine = mine.has(k);
      d.say = `${d.text}: ${plural(d.n, 'booth')}, ${d.open ? 'open spots' : 'full'}${d.mine ? ', your family is signed up' : ''}`;
    });
    return days;
  }

  // What each day looks like for a leader: whether any of this troop's
  // shifts on a confirmed booth still needs people, else requested or cancelled.
  function leaderDays(b) {
    const days = {}, today = b.now.slice(0, 10);
    b.booths.forEach((bo) => {
      const d = days[bo.date] || (days[bo.date] = { text: bo.date_text, n: 0, need: false, confirmed: false, requested: false });
      d.n++;
      if (bo.status === 'confirmed') d.confirmed = true;
      if (bo.status === 'requested') d.requested = true;
      if (bo.status !== 'confirmed') return;
      bo.shifts.forEach((s) => {
        const t = s.troops.find((x) => x.mine);
        if (t && !s.ended && t.status.code !== 'ok' && t.status.code !== 'off') d.need = true;
      });
    });
    Object.keys(days).forEach((k) => {
      const d = days[k];
      if (k < today) Object.assign(d, { cls: 'past', long: 'Past', short: 'Past', say: 'past' });
      else if (d.need) Object.assign(d, { cls: 'need', long: 'Needs', short: 'Needs', say: 'a shift needs people' });
      else if (d.confirmed) Object.assign(d, { cls: 'ok', long: 'Covered', short: 'OK', say: 'every shift covered' });
      else if (d.requested) Object.assign(d, { cls: 'requested', long: 'Requested', short: 'Req.', say: 'requested, not confirmed yet' });
      else Object.assign(d, { cls: 'cancelled', long: 'Cancelled', short: 'Off', say: 'cancelled' });
      d.say = `${d.text}: ${plural(d.n, 'booth')}, ${d.say}`;
    });
    return days;
  }

  function calendar(today, days, kind) {
    const dates = Object.keys(days).sort(), thisMonth = today.slice(0, 7);
    const first = dates.length && dates[0].slice(0, 7) < thisMonth ? dates[0].slice(0, 7) : thisMonth;
    const lastM = dates.length && dates[dates.length - 1].slice(0, 7) > thisMonth ? dates[dates.length - 1].slice(0, 7) : thisMonth;
    if (!S.cal.month || S.cal.month < first || S.cal.month > lastM) {
      // Start on the month of the next booth, so late in a month it isn't empty.
      const next = dates.find((d) => d >= today);
      S.cal.month = next ? next.slice(0, 7) : thisMonth;
      S.cal.day = '';
    }
    if (S.cal.day && !days[S.cal.day]) S.cal.day = '';
    const ym = S.cal.month, y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    // One entry per square, weeks of 7. A week that is all in the past and
    // has no booths is left out, so this month starts at this week.
    const squares = Array(lead).fill(null);
    for (let n = 1; n <= count; n++) squares.push(ym + '-' + String(n).padStart(2, '0'));
    while (squares.length % 7) squares.push(null);
    let cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cal-dow" aria-hidden="true">${d}</div>`).join('');
    for (let w = 0; w < squares.length; w += 7) {
      const week = squares.slice(w, w + 7);
      if (week.every((date) => !date || (date < today && !days[date]))) continue;
      week.forEach((date) => {
        if (!date) { cells += '<div class="cal-day blank"></div>'; return; }
        const d = days[date], n = +date.slice(8);
        const cls = 'cal-day' + (date < today ? ' past' : '') + (date === today ? ' today' : '');
        if (!d) { cells += `<div class="${cls}"><span class="cal-num">${n}</span></div>`; return; }
        cells += `<button type="button" class="${cls} has" data-act="cal-day" data-date="${date}" aria-pressed="${S.cal.day === date}" aria-label="${esc(d.say)}">` +
          `<span class="cal-num">${n}</span>${d.mine ? '<b class="cal-mine" aria-hidden="true">✓</b>' : ''}<span class="cal-tag ${d.cls}">${word(d.long, d.short)}</span></button>`;
      });
    }
    const pick = S.cal.day ? `<div class="row cal-showing"><b class="spacer">Showing ${esc(days[S.cal.day].text)}</b><button type="button" class="small" data-act="cal-all">Show all dates</button></div>` : '';
    return `<section class="cal" aria-label="Booth calendar">
      <div class="cal-head"><button type="button" class="small" data-act="cal-month" data-n="-1" aria-label="Previous month"${ym <= first ? ' disabled' : ''}>‹</button>
        <h3>${MONTH_NAMES[m - 1]} ${y}</h3>
        <button type="button" class="small" data-act="cal-month" data-n="1" aria-label="Next month"${ym >= lastM ? ' disabled' : ''}>›</button></div>
      <div class="cal-grid">${cells}</div>
      <p class="cal-key small muted">${dates.length ? 'Tap a day to see just its booths.' : 'No booths yet.'}<br>${CAL_KEYS[kind]}</p>
    </section>${pick}`;
  }

  // ---------- leaders: coverage and booths ----------

  function shiftCounts(t) {
    const of = (n, max, w) => max === null ? plural(n, w) : `${n} of ${max} ${w}s`;
    return of(t.scouts.length, t.scouts_max, 'scout') + ', ' + of(t.adults.length, t.adults_max, 'adult');
  }

  function boothCard(b, bo, withShifts) {
    const others = otherTroops(b, bo);
    const joint = bo.joint ? `<span class="pill joint">${bo.host_troop_id === b.troop.troop_id ? 'Joint with ' + esc(others.join(', ')) : 'Hosted by ' + esc(bo.host_label)}</span>` : '';
    let h = `<div class="card${bo.status === 'cancelled' ? ' cancelled' : ''}"><div class="card-head"><div>
      <div class="place"><a href="#/booth/${encodeURIComponent(bo.booth_id)}">${esc(bo.place_name)}</a></div>
      <div class="addr">${esc(bo.address)}</div><div class="small">${esc(bo.date_text)}, ${esc(bo.time_text)}</div></div>
      <div class="row">${boothPill(bo.status)}${joint}</div></div>`;
    if (withShifts && bo.status !== 'cancelled') {
      h += bo.shifts.map((s) => `<div class="shift"><div class="shift-time">${esc(s.time_text)}</div>${s.troops.map((t) =>
        `<div class="troop-line">${bo.joint ? `<span class="troop-name">${esc(t.label)}</span>` : ''}${pill(t.status)} <span class="small muted">${t.status.code === 'off' ? '' : shiftCounts(t)}</span></div>`).join('')}</div>`).join('');
    } else if (!withShifts) {
      const mine = bo.shifts.map((s) => s.troops.find((t) => t.mine)).filter((t) => t && t.status.code !== 'off');
      const covered = mine.filter((t) => t.status.code === 'ok').length;
      h += `<p class="small muted">${esc(SOURCES[bo.source] || 'Other')} · ${covered} of ${plural(mine.length, 'shift')} covered for ${esc(b.troop.label)}</p>`;
    }
    return h + '</div>';
  }

  function renderCoverage(b) {
    S.board = b;
    S.redraw = () => renderCoverage(b);
    const today = b.now.slice(0, 10), days = b.settings.days_ahead_admin, limit = addDays(today, days);
    const span = days % 7 === 0 ? plural(days / 7, 'week') : plural(days, 'day');
    let booths = b.booths.filter((x) => x.date <= limit), later = false;
    // Nothing booked that soon: show the next booth day, however far out it is.
    if (!booths.some((x) => x.status !== 'cancelled')) {
      const next = b.booths.find((x) => x.date > limit && x.status !== 'cancelled');
      if (next) { later = true; booths = booths.concat(b.booths.filter((x) => x.date === next.date)); }
    }
    let need = 0, ok = 0, requested = 0;
    booths.forEach((bo) => {
      if (bo.status === 'requested') requested++;
      if (bo.status === 'cancelled') return;
      bo.shifts.forEach((s) => {
        const t = s.troops.find((x) => x.mine);
        if (!t || s.ended || t.status.code === 'off') return;
        if (t.status.code === 'ok') ok++; else need++;
      });
    });
    let h = `<h1>Coverage</h1><p class="sub">${esc(b.troop.label)}, ${later ? 'the next booth' : 'the next ' + span}.</p>
      <div class="summary"><div class="stat"><b>${need}</b>${need === 1 ? 'shift needs' : 'shifts need'} people</div>
      <div class="stat"><b>${ok}</b>covered</div><div class="stat"><b>${requested}</b>requested, not confirmed</div></div>`;
    if (b.booths.length) h += calendar(today, leaderDays(b), 'leader');
    if (!b.booths.length) h += '<div class="empty">No booths yet. <a href="#/booth-new">Add a booth</a></div>';
    else if (later && !S.cal.day) h += `<p class="small muted">Nothing is booked in the next ${span}, so here’s the next booth.</p>`;
    // A day picked on the calendar shows that day, even past the usual range.
    const list = S.cal.day ? b.booths.filter((x) => x.date === S.cal.day) : booths;
    let last = '';
    list.forEach((bo) => {
      if (bo.date !== last) { h += `<div class="date-head">${esc(bo.date_text)}</div>`; last = bo.date; }
      h += boothCard(b, bo, true);
    });
    app.innerHTML = h;
  }

  function renderBooths(b) {
    S.board = b;
    S.redraw = () => renderBooths(b);
    let h = `<div class="row"><h1 class="spacer">Booths</h1><a class="btn primary" href="#/booth-new">Add a booth</a></div>
      <p class="sub">Every booth ${esc(b.troop.label)} is on, including joint booths. Families see only confirmed booths.</p>
      ${b.booths.length ? calendar(b.now.slice(0, 10), leaderDays(b), 'leader') : ''}
      <label class="check"><input type="checkbox" data-change="show-past"${S.showPast ? ' checked' : ''}> Show past booths</label>`;
    if (!b.booths.length) h += '<div class="empty">No booths yet. Add one when your troop gets a booth from the lottery, first come first serve, or a business that says yes.</div>';
    let last = '';
    b.booths.forEach((bo) => {
      if (S.cal.day && bo.date !== S.cal.day) return;
      if (bo.date !== last) { h += `<div class="date-head">${esc(bo.date_text)}</div>`; last = bo.date; }
      h += boothCard(b, bo, false);
    });
    app.innerHTML = h;
  }

  // ---------- leaders: one booth's roster ----------

  function renderRoster(b) {
    S.board = b;
    S.redraw = () => renderRoster(b);
    const bo = b.booths[0];
    if (!bo) { app.innerHTML = '<p><a href="#/booths">All booths</a></p><div class="empty">That booth isn’t on your troop’s list.</div>'; return; }
    const others = otherTroops(b, bo);
    const joint = bo.joint ? `<span class="pill joint">${bo.can_edit ? 'Joint with ' + esc(others.join(', ')) : 'Hosted by ' + esc(bo.host_label)}</span>` : '';
    let h = `<p class="no-print"><a href="#/booths">All booths</a></p>
      <h1>${esc(bo.place_name)}</h1>
      <div class="addr">${esc(bo.address)} ${mapLink(bo.address)}</div>
      <p class="when">${esc(bo.date_text)}, ${esc(bo.time_text)}</p>
      <div class="row">${boothPill(bo.status)}${joint}<span class="tag">${esc(SOURCES[bo.source] || 'Other')}</span></div>
      ${bo.notes ? `<div class="note">${esc(bo.notes)}</div>` : ''}
      <div class="row no-print"><button type="button" data-act="print">Print roster</button>
      ${bo.can_edit
        ? `<a class="btn" href="#/booth-edit/${encodeURIComponent(bo.booth_id)}">Edit booth</a>${bo.status !== 'cancelled' ? `<button type="button" class="danger" data-act="cancel-booth" data-id="${esc(bo.booth_id)}">Cancel and notify</button>` : ''}`
        : `<span class="small muted">Only ${esc(bo.host_label)} can edit or cancel this booth.</span>`}</div>`;
    if (!bo.shifts.length) h += '<div class="empty">This booth has no shifts.</div>';
    bo.shifts.forEach((s) => { h += `<section class="card"><h2>${esc(s.time_text)}</h2>${s.troops.map((t) => rosterTroop(b, bo, s, t)).join('')}</section>`; });
    h += dividerList(b, bo) + checklist();
    app.innerHTML = h;
  }

  function rosterTroop(b, bo, s, t) {
    const own = t.mine, key = s.shift_id, label = scoutLabeler(b);
    const adultSpots = t.adults_max === null ? t.adults_min + ' or more' : t.adults_min === t.adults_max ? String(t.adults_max) : t.adults_min + ' to ' + t.adults_max;
    const scoutSpots = t.scouts_max === null ? 'any number of scouts' : plural(t.scouts_max, 'scout');
    let h = `<div class="troop-block"><div class="row"><h3>${esc(t.label)}</h3>${pill(t.status)}
      <span class="small muted">Spots: ${scoutSpots}, ${adultSpots} adults</span>
      ${own ? `<button type="button" class="small no-print" data-act="open" data-key="needs:${esc(key)}">Change spots</button>` : ''}</div>`;
    if (own && S.open['needs:' + key]) h += needsForm(s, t);
    if (t.scouts.length || t.adults.length) {
      h += `<ul class="names">${t.scouts.map((p) => personRow(own ? Object.assign({}, p, { name: label(p.person_id, p.name) }) : p, own, false)).join('')}${t.adults.map((p) => personRow(p, own, true)).join('')}</ul>`;
    } else if (t.status.code !== 'off') {
      h += '<p class="small muted">Nobody yet.</p>';
    }
    if (own && bo.status !== 'cancelled') {
      if (S.open['add:' + key]) h += addPeopleForm(s, t);
      else if (room(t.scout_spots) || room(t.adult_spots)) h += `<button type="button" class="small no-print" data-act="open" data-key="add:${esc(key)}">Add people</button>`;
    }
    return h + '</div>';
  }

  function personRow(p, own, adult) {
    const marks = { attended: 'Came', no_show: 'No show' };
    let who = esc(p.name) + (adult ? ' <span class="tag">adult</span>' : '');
    if (adult && p.phone) who += ` <a href="tel:${esc(p.phone.replace(/[^\d+]/g, ''))}">${esc(p.phone)}</a>`;
    if (marks[p.status]) who += ` <span class="tag">${marks[p.status]}</span>`;
    let actions = '';
    if (own) {
      const came = p.status === 'attended', no = p.status === 'no_show';
      actions = `<span class="actions no-print">
        <button type="button" class="small${came ? ' on' : ''}" aria-pressed="${came}" data-act="mark" data-id="${esc(p.signup_id)}" data-status="${came ? 'signed' : 'attended'}">Came</button>
        <button type="button" class="small${no ? ' on-bad' : ''}" aria-pressed="${no}" data-act="mark" data-id="${esc(p.signup_id)}" data-status="${no ? 'signed' : 'no_show'}">No show</button>
        <button type="button" class="small danger" data-act="admin-drop" data-id="${esc(p.signup_id)}" data-name="${esc(p.name)}">Drop</button></span>`;
    }
    return `<li><span class="person">${who}</span>${actions}</li>`;
  }

  function needsForm(s, t) {
    return `<form class="inline" data-form="needs" data-key="needs:${esc(s.shift_id)}" data-shift="${esc(s.shift_id)}">
      <div class="grid">${numField('scouts_max', 'Most scouts', t.scouts_max)}${numField('adults_min', 'Adults needed', t.adults_min)}${numField('adults_max', 'Most adults', t.adults_max)}</div>
      <p class="small muted">Leave Most scouts or Most adults blank for no limit. Adults needed is how many it takes to count as covered. Set all three to 0 if ${esc(t.label)} isn’t working this shift, for example when troops split a joint booth by time.</p>
      <div class="form-error" hidden></div>
      <div class="row"><button type="submit" class="primary">Save spots</button><button type="button" data-act="close" data-key="needs:${esc(s.shift_id)}">Cancel</button></div>
    </form>`;
  }

  function addPeopleForm(s, t) {
    const on = new Set(t.scouts.concat(t.adults).map((p) => p.person_id));
    const people = S.meta.people, label = scoutLabeler({});
    const box = (kind, p) => on.has(p.id) ? '' : `<label class="check"><input type="checkbox" name="${kind}" value="${esc(p.id)}"> ${esc(kind === 'scout' ? label(p.id, p.name) : p.name)}</label>`;
    return `<form class="inline" data-form="add-people" data-key="add:${esc(s.shift_id)}" data-shift="${esc(s.shift_id)}">
      <p class="small muted">${spotsLine(t)}</p>
      <fieldset><legend>Scouts</legend>${people.scouts.map((p) => box('scout', p)).join('') || '<p class="small muted">No scouts listed yet.</p>'}</fieldset>
      <fieldset><legend>Adults</legend>${people.adults.map((p) => box('adult', p)).join('') || '<p class="small muted">No adults listed yet.</p>'}</fieldset>
      <div class="form-error" hidden></div>
      <div class="row"><button type="submit" class="primary">Add</button><button type="button" data-act="close" data-key="add:${esc(s.shift_id)}">Cancel</button></div>
    </form>`;
  }

  function dividerList(b, bo) {
    // Counted per scout, not per name: two girls can share a first name and last initial.
    const came = {}, unmarked = {};
    bo.shifts.forEach((s) => s.troops.filter((t) => t.mine).forEach((t) => t.scouts.forEach((p) => {
      if (p.status === 'attended') {
        came[p.person_id] = came[p.person_id] || { name: p.name, mins: 0 };
        came[p.person_id].mins += minutes(s.end) - minutes(s.start);
      } else if (p.status === 'signed') unmarked[p.person_id] = p.name;
    })));
    const label = scoutLabeler(b);
    const list = Object.keys(came).map((id) => ({ name: label(id, came[id].name), mins: came[id].mins })).sort((x, y) => x.name.localeCompare(y.name));
    const waiting = Object.keys(unmarked).map((id) => label(id, unmarked[id])).sort();
    return `<section class="card"><h2>For the Smart Booth Divider</h2>
      <p class="small muted">${esc(b.troop.label)} scouts marked Came at this booth, for dividing its sales in Smart Cookies.</p>
      ${list.length ? `<ul>${list.map((x) => `<li>${esc(x.name)}: ${hoursText(x.mins)}</li>`).join('')}</ul>` : '<p class="muted">Nobody is marked Came yet.</p>'}
      ${waiting.length ? `<p class="small">Not marked yet: ${waiting.map(esc).join(', ')}</p>` : ''}</section>`;
  }
  // "Ava K." on its own, or "Ava K. (Dana’s family)" when two girls in the troop
  // share that name, so the right girl gets the credit in Smart Cookies.
  function scoutLabeler(b) {
    const people = b.people || (S.meta && S.meta.people) || {}, scouts = people.scouts || [], adults = people.adults || [];
    const count = {};
    scouts.forEach((x) => { count[x.name] = (count[x.name] || 0) + 1; });
    return (id, name) => {
      if ((count[name] || 0) < 2) return name;
      const scout = scouts.find((x) => x.id === id);
      const adult = scout && adults.find((x) => x.household_id === scout.household_id);
      return adult ? `${name} (${adult.name.split(' ')[0]}’s family)` : name;
    };
  }

  function checklist() {
    return `<section class="card"><h2>Booth day checklist</h2>
      <p class="small muted">Golden Ticket items from council cookie training. Check your own council’s booth guide for the current list.</p>
      <ul class="checklist">
        <li>“Interested in joining Girl Scouts” QR code sign shown</li>
        <li>Operation Cookie Drop container, labeled (the only container at the booth)</li>
        <li>Goal chart with the troop goal and troop number</li>
        <li>Correct girl to adult ratio</li>
        <li>Every scout in Girl Scout gear (vest, sash, shirt or any item)</li>
        <li>Safety and booth rules followed, and no online exclusives at the booth</li>
      </ul>
      <h3>After the booth</h3>
      <ul class="checklist">
        <li>Cookie Booth &amp; Walkabout Sales Form: who worked, start and end inventory, cash counted and signed by two adults</li>
        <li>Smart Booth Divider in Smart Cookies, by variety</li>
      </ul></section>`;
  }

  // ---------- leaders: add or edit a booth ----------

  function renderBoothForm(bo, editing) {
    S.redraw = null;
    if (editing && !bo) { app.innerHTML = '<p><a href="#/booths">All booths</a></p><div class="empty">That booth isn’t on your troop’s list.</div>'; return; }
    if (bo && !bo.can_edit) { app.innerHTML = `<p><a href="#/booth/${encodeURIComponent(bo.booth_id)}">Back</a></p><div class="empty">Only ${esc(bo.host_label)} can edit this booth.</div>`; return; }
    const m = S.meta, s = m.settings, isNew = !bo;
    const v = bo || { place_name: '', address: '', date: '', start: '', end: '', shift_minutes: String(s.shift_minutes), source: 'troop', status: 'requested', notes: '' };
    const partners = new Set(bo ? bo.troops.slice(1).map((t) => t.troop_id) : []);
    const others = m.troops.filter((t) => t.troop_id !== S.troop.troop_id);
    const lengths = [60, 90, 120, 150, 180, 240, 300, 360, 480];
    // "Whole booth" is saved as one shift as long as the booth, so editing shows it that way again.
    const span = minutes(v.end) - minutes(v.start), curLen = +v.shift_minutes;
    const shiftPick = bo && span > 0 && curLen >= span ? 'whole' : String(curLen);
    if (shiftPick !== 'whole' && curLen > 0 && !lengths.includes(curLen)) lengths.push(curLen);
    lengths.sort((a, c) => a - c);
    const opt = (val, label, cur) => `<option value="${esc(val)}"${String(cur) === String(val) ? ' selected' : ''}>${esc(label)}</option>`;
    const statuses = [['requested', 'Requested (families can’t see it yet)'], ['confirmed', 'Confirmed (families can sign up)']];
    if (v.status === 'cancelled') statuses.push(['cancelled', 'Cancelled']);
    const back = isNew ? '#/booths' : '#/booth/' + encodeURIComponent(bo.booth_id);
    app.innerHTML = `<p><a href="${back}">Back</a></p><h1>${isNew ? 'Add a booth' : 'Edit booth'}</h1>
      <form data-form="booth" data-id="${esc(bo ? bo.booth_id : '')}">
        <label class="field">Place name<span class="hint">The store or business, as families will see it.</span>
          <input type="text" name="place_name" required maxlength="120" value="${esc(v.place_name)}"></label>
        <label class="field">Full street address<span class="hint">Chain stores have several locations, so include the street and town.</span>
          <input type="text" name="address" required maxlength="200" value="${esc(v.address)}"></label>
        <div class="grid">
          <label class="field">Date<input type="date" name="date" required value="${esc(v.date)}"></label>
          <label class="field">Starts<select name="start" required>${timeOptions(v.start)}</select></label>
          <label class="field">Ends<select name="end" required>${timeOptions(v.end)}</select></label>
        </div>
        <label class="field">Shift length<span class="hint">The booth is split into shifts this long, or kept as one shift. Shorter shifts are easier for younger scouts.</span>
          <select name="shift_minutes">${lengths.map((n) => opt(n, hoursText(n), shiftPick)).join('')}${opt('whole', 'Whole booth, one shift', shiftPick)}</select></label>
        <div class="grid">
          <label class="field">Where it came from<select name="source">${Object.keys(SOURCES).map((k) => opt(k, SOURCES[k], v.source)).join('')}</select></label>
          <label class="field">Status<select name="status">${statuses.map(([k, l]) => opt(k, l, v.status)).join('')}</select></label>
        </div>
        ${others.length ? `<fieldset><legend>Joint booth</legend>
          <p class="small muted">Share this booth with another troop. Each troop gets its own spots on every shift and signs up its own families.</p>
          ${others.map((t) => `<label class="check"><input type="checkbox" name="partner" value="${esc(t.troop_id)}"${partners.has(t.troop_id) ? ' checked' : ''}> ${esc(t.label)}</label>`).join('')}</fieldset>` : ''}
        ${isNew ? `<fieldset><legend>Spots on each shift, for each troop</legend>
          <div class="grid">${numField('scouts_max', 'Most scouts', s.default_scouts_max)}${numField('adults_min', 'Adults needed', s.default_adults_min)}${numField('adults_max', 'Most adults', s.default_adults_max)}</div>
          <p class="small muted">Leave Most scouts or Most adults blank for no limit. Adults needed is how many it takes to count as covered. Check the girl to adult ratio in your council’s Booth Reference Guide. Each troop can change its own spots on the booth page later.</p></fieldset>` : ''}
        <label class="field">Notes for families<span class="hint">Parking, where to set up, anything to bring.</span>
          <textarea name="notes" maxlength="500">${esc(v.notes)}</textarea></label>
        <div class="form-error" hidden></div>
        <div class="row"><button type="submit" class="primary">${isNew ? 'Add booth' : 'Save changes'}</button><a class="btn" href="${back}">Cancel</a></div>
      </form>`;
  }

  // ---------- leaders: families ----------

  function familyLink(token) { return location.origin + location.pathname + '#k=' + token + (S.cur.a ? '&a=' + S.cur.a : ''); }
  function linkEmail(h, link) {
    const body = `Hi ${firstName(h.contact_name)},\n\nHere is your family’s private link for ${S.cur.troop} cookie booth sign-ups:\n\n${link}\n\n` +
      'Open it on your phone to pick booth shifts for your scout and an adult. Please keep it within your family: anyone with the link can sign your family up or drop your shifts.\n\n' +
      `Thanks,\n${S.meta ? S.meta.admin.name : ''}`;
    return 'mailto:' + String(h.email || '').replace(/[?&#\s]/g, '') + '?subject=' + encodeURIComponent(S.cur.troop + ' cookie booth sign-up link') + '&body=' + encodeURIComponent(body);
  }
  function linkButtons(h, small) {
    const link = familyLink(h.token), c = small ? ' small' : '';
    return `<button type="button" class="${c.trim()}" data-act="copy" data-text="${esc(link)}">Copy link</button>` +
      (h.email ? `<a class="btn${c}" href="${esc(linkEmail(h, link))}">Email link</a>` : '');
  }

  function renderFamilies(f) {
    S.redraw = () => renderFamilies(f);
    const active = f.households.filter((h) => h.active);
    const scouts = active.reduce((n, h) => n + h.scouts.filter((s) => s.active).length, 0);
    let h = `<div class="row"><h1 class="spacer">Families</h1><a class="btn primary" href="#/family-new">Add a family</a></div>
      <p class="sub">${active.length} ${active.length === 1 ? 'family' : 'families'}, ${plural(scouts, 'scout')}.</p>
      <p class="small muted">Each family gets a private link. Anyone with a family’s link can sign that family up, so send it only to them.</p>`;
    if (S.newLink) {
      const n = S.newLink;
      h += `<div class="card"><h2>Private link for ${esc(n.contact_name)}</h2><div class="linkbox">${esc(familyLink(n.token))}</div><div class="row">${linkButtons(n, false)}</div></div>`;
      S.newLink = null;
    }
    if (!f.households.length) h += '<div class="empty">No families yet. Add the first one.</div>';
    f.households.forEach((hh) => {
      const scoutsText = hh.scouts.filter((s) => s.active).map((s) => esc(scoutLabel(s)) + (s.grade_level ? ` <span class="tag">${esc(s.grade_level)}</span>` : '')).join(', ');
      const adultsText = hh.adults.filter((a) => a.active).map((a) => esc(a.first_name + ' ' + a.last_name)).join(', ');
      const anyEmail = !!hh.email || hh.adults.some((a) => a.active && a.email);
      h += `<div class="card${hh.active ? '' : ' cancelled'}"><div class="card-head"><div>
          <div class="place">${esc(hh.contact_name)}${hh.active ? '' : ' <span class="tag">inactive</span>'}</div>
          <div class="small muted">${[hh.email, hh.phone].filter(Boolean).map(esc).join(' · ')}</div>
          ${anyEmail ? '' : '<div class="small"><span class="tag">No email</span> Gets no confirmations, reminders or booth changes.</div>'}</div>
          <a class="btn small" href="#/family-edit/${encodeURIComponent(hh.household_id)}">Edit</a></div>
        <p class="small"><b>Scouts:</b> ${scoutsText || '<span class="muted">none</span>'}</p>
        <p class="small"><b>Adults:</b> ${adultsText || '<span class="muted">none</span>'}</p>
        ${hh.active ? `<div class="row">${linkButtons(hh, true)}<button type="button" class="small" data-act="new-link" data-id="${esc(hh.household_id)}" data-name="${esc(hh.contact_name)}">New link</button></div>` : ''}
      </div>`;
    });
    app.innerHTML = h;
  }

  function scoutRow(sc) {
    const grades = GRADES.map((g) => `<option${sc.grade_level === g ? ' selected' : ''}>${g}</option>`).join('');
    return `<fieldset class="person-row" data-person="scout" data-id="${esc(sc.scout_id || '')}"><legend>Scout</legend><div class="grid">
      <label class="field">First name<input type="text" name="first_name" maxlength="40" value="${esc(sc.first_name || '')}"></label>
      <label class="field">Last initial<input type="text" name="last_initial" maxlength="1" value="${esc(sc.last_initial || '')}"></label>
      <label class="field">Grade level<select name="grade_level"><option value="">Pick one</option>${grades}</select></label></div>
      ${sc.scout_id ? `<label class="check"><input type="checkbox" name="active"${sc.active ? ' checked' : ''}> Still in the troop</label>` : ''}</fieldset>`;
  }
  function adultRow(a) {
    return `<fieldset class="person-row" data-person="adult" data-id="${esc(a.adult_id || '')}"><legend>Adult</legend><div class="grid">
      <label class="field">First name<input type="text" name="first_name" maxlength="40" value="${esc(a.first_name || '')}"></label>
      <label class="field">Last name<input type="text" name="last_name" maxlength="60" value="${esc(a.last_name || '')}"></label>
      <label class="field">Email<input type="email" name="email" maxlength="120" value="${esc(a.email || '')}"></label>
      <label class="field">Mobile number<span class="hint">Leaders see it on booth rosters.</span><input type="tel" name="phone" maxlength="30" value="${esc(a.phone || '')}"></label></div>
      <label class="check"><input type="checkbox" name="notify_all"${a.notify_all ? ' checked' : ''}> Email them about every family shift, not just their own</label>
      ${a.adult_id ? `<label class="check"><input type="checkbox" name="active"${a.active ? ' checked' : ''}> Still with the troop</label>` : ''}</fieldset>`;
  }

  function renderFamilyForm(hh, editing) {
    S.redraw = null;
    if (editing && !hh) { app.innerHTML = '<p><a href="#/families">Back to families</a></p><div class="empty">That family isn’t in your troop.</div>'; return; }
    const isNew = !hh;
    const v = hh || { contact_name: '', email: '', phone: '', active: true, scouts: [{}], adults: [{}] };
    app.innerHTML = `<p><a href="#/families">Back to families</a></p><h1>${isNew ? 'Add a family' : 'Edit family'}</h1>
      <form data-form="family" data-id="${esc(hh ? hh.household_id : '')}">
        <fieldset><legend>Family contact</legend>
          <label class="field">Name<input type="text" name="hh_name" required maxlength="80" value="${esc(v.contact_name)}"></label>
          <div class="grid">
            <label class="field">Email<span class="hint">Confirmations, reminders and booth changes go here.</span><input type="email" name="hh_email" maxlength="120" value="${esc(v.email)}"></label>
            <label class="field">Mobile number<span class="hint">For leaders only.</span><input type="tel" name="hh_phone" maxlength="30" value="${esc(v.phone)}"></label>
          </div>
          ${isNew ? '' : `<label class="check"><input type="checkbox" name="hh_active"${v.active ? ' checked' : ''}> Active. Uncheck if the family left the troop; their link stops working.</label>`}
        </fieldset>
        <h2>Scouts</h2><p class="small muted">First name and last initial only.</p>
        <div data-rows="scout">${v.scouts.map(scoutRow).join('')}</div>
        <button type="button" class="small" data-act="add-row" data-kind="scout">Add another scout</button>
        <h2>Adults</h2><p class="small muted">Parents, guardians and other adults who may work a booth.${S.meta && S.meta.settings.families_edit_adults ? ' Families can also add and change their own adults from their link.' : ''}</p>
        <div data-rows="adult">${v.adults.map(adultRow).join('')}</div>
        <button type="button" class="small" data-act="add-row" data-kind="adult">Add another adult</button>
        <div class="form-error" hidden></div>
        <div class="row"><button type="submit" class="primary">${isNew ? 'Add family' : 'Save changes'}</button><a class="btn" href="#/families">Cancel</a></div>
      </form>`;
  }

  function readRows(form, kind) {
    return [...form.querySelectorAll(`[data-person="${kind}"]`)].map((fs) => {
      const o = {};
      fs.querySelectorAll('input, select').forEach((el) => { o[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
      if (fs.dataset.id) o[kind + '_id'] = fs.dataset.id; else o.active = true;
      return o;
    }).filter((o) => o[kind + '_id'] || o.first_name || o.last_name || o.last_initial);
  }

  // ---------- leaders: totals ----------

  function renderTotals(t) {
    S.redraw = null;
    const label = scoutLabeler({});
    let h = `<h1>Season totals</h1><p class="sub">${esc(S.cur.troop)} scouts. Hours count shifts marked Came on booth rosters.</p>`;
    if (!t.rows.length) h += '<div class="empty">No scouts listed yet.</div>';
    else {
      h += `<div class="table-wrap"><table><thead><tr><th>Scout</th><th>Level</th><th class="num">Coming up</th><th class="num">Came</th><th class="num">Hours</th><th class="num">No show</th><th class="num">Not marked</th></tr></thead><tbody>
        ${t.rows.map((r) => `<tr><td>${esc(label(r.scout_id, r.name))}</td><td>${esc(r.grade_level)}</td><td class="num">${r.upcoming}</td><td class="num">${r.attended}</td><td class="num">${r.hours}</td><td class="num">${r.no_shows}</td><td class="num">${r.unmarked}</td></tr>`).join('')}
        </tbody></table></div>`;
    }
    app.innerHTML = h;
  }

  // ---------- pop-up box ----------

  // One <dialog> reused for every pop-up. showModal() dims the page and keeps
  // taps inside the box; Esc or "Keep the booth" closes it without doing anything.
  function modalEl() {
    let d = document.getElementById('modal');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'modal';
      d.className = 'modal';
      d.setAttribute('aria-labelledby', 'modal-title');
      d.addEventListener('close', () => {
        d.innerHTML = '';
        if (S.modalRefresh) { S.modalRefresh = false; route(); }
      });
      document.body.appendChild(d);
    }
    return d;
  }
  function openModal(html) {
    const d = modalEl();
    d.innerHTML = html;
    if (!d.open) d.showModal();
    const f = d.querySelector('[data-autofocus]');
    if (f) f.focus();
  }
  function closeModal() { const d = document.getElementById('modal'); if (d && d.open) d.close(); }

  function cancelBox(p) {
    const yours = p.mine.filter((m) => m.email), missing = p.mine.filter((m) => !m.email);
    let h = `<h2 id="modal-title">Cancel this booth?</h2>
      <p><b>${esc(p.place_name)}</b><br>${esc(p.date_text)}, ${esc(p.time_text)}<br><span class="small muted">${esc(p.address)}</span></p>`;
    if (!p.families) h += '<p>Nobody is signed up, so no emails go out.</p>';
    else {
      h += `<p>${familiesText(p.families)} ${p.families === 1 ? 'is' : 'are'} signed up.${p.emailed ? ` ${p.emailed === p.families ? (p.families === 1 ? 'It gets' : 'Each one gets') : familiesText(p.emailed) + ' get'} an email as soon as you cancel.` : ''}</p>`;
      if (yours.length) h += `<p class="small"><b>Email goes to:</b> ${yours.map((m) => esc(m.contact_name)).join(', ')}</p>`;
      if (missing.length) h += `<div class="note"><b>No email on file.</b> Call or text them yourself: ${missing.map((m) => esc(m.contact_name) + (m.phone ? ' ' + telLink(m.phone) : '')).join(', ')}</div>`;
      p.partners.forEach((t) => { h += `<p class="small"><b>${esc(t.troop)}:</b> ${familiesText(t.families)} signed up. ${esc(t.troop)}’s contact gets an email too.</p>`; });
    }
    h += `<form data-form="cancel-booth" data-id="${esc(p.booth_id)}">
      ${p.families ? `<label class="field">Note (optional)<span class="hint">${p.emailed ? 'Goes in the email, and in a message you can paste in your group chat.' : 'Goes in a message you can paste in your group chat.'} For example: The store asked us not to come today.</span><textarea name="note" maxlength="300" rows="2"></textarea></label>` : ''}
      <div class="form-error" hidden></div>
      <div class="row"><button type="submit" class="danger solid" data-busy="Cancelling…">${p.emailed ? 'Yes, cancel and email ' + familiesText(p.emailed) : 'Yes, cancel the booth'}</button>
        <button type="button" data-act="modal-close" data-autofocus>Keep the booth</button></div>
    </form>`;
    return h;
  }

  function cancelledBox(r) {
    let h = '<h2 id="modal-title">Booth cancelled</h2>';
    if (r.emailed) h += `<p>${S.demo ? 'On the real site, this would email ' + familiesText(r.emailed) + '.' : 'Emailed ' + familiesText(r.emailed) + '.'}</p>`;
    else if (!r.no_email.length) h += '<p>Nobody was signed up, so no emails went out.</p>';
    if (r.no_email.length) h += `<div class="note"><b>Still to reach (no email on file):</b> ${r.no_email.map((m) => esc(m.contact_name) + (m.phone ? ' ' + telLink(m.phone) : '')).join(', ')}</div>`;
    if (r.message && (r.emailed || r.no_email.length)) {
      h += `<h3>For your group chat</h3><p class="small muted">No names or links, so it is safe to paste.</p><div class="linkbox msg">${esc(r.message)}</div>
        <div class="row"><button type="button" class="small" data-act="copy" data-text="${esc(r.message)}">Copy message</button></div>`;
    }
    return h + '<div class="row"><button type="button" class="primary" data-act="modal-close" data-autofocus>Done</button></div>';
  }

  // ---------- clicks, changes and forms ----------

  function focusForm(key) {
    const f = app.querySelector(`form[data-key="${CSS.escape(key)}"]`);
    if (!f) return;
    f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const first = f.querySelector('input:not([disabled]), select, textarea');
    if (first) first.focus({ preventScroll: true });
  }

  const ACTS = {
    reload: () => route(),
    'demo-as': (el) => {
      const l = S.links[+el.dataset.i];
      if (!l) return;
      useLink(l);
      location.hash = '#/';
    },
    'demo-reset': () => {
      if (!confirm('Start over? This clears everything you changed in the demo.')) return;
      S.links = window.BoothDemo.reset();
      useLink(S.links[0]);
      S.lastRoute = '';
      toast('The demo is back to the start.');
      route();
    },
    'demo-leave': () => {
      endDemo();
      if (location.hash !== '#/') location.hash = '#/'; else route();
    },
    forget: () => {
      if (!confirm('Forget this link on this device? You can open it again from the email or text your troop sent.')) return;
      S.links = S.links.filter((l) => l !== S.cur);
      saveLinks();
      if (S.links.length) useLink(S.links[0]); else { S.cur = null; S.meta = null; S.troop = null; }
      S.lastRoute = '';
      if (location.hash !== '#/') location.hash = '#/'; else route();
    },
    open: (el) => { S.open[el.dataset.key] = true; if (S.redraw) S.redraw(); focusForm(el.dataset.key); },
    'cal-month': (el) => { S.cal.month = moveMonth(S.cal.month, +el.dataset.n); S.cal.day = ''; if (S.redraw) S.redraw(); },
    'cal-day': (el) => {
      S.cal.day = S.cal.day === el.dataset.date ? '' : el.dataset.date;
      if (S.redraw) S.redraw();
      const back = app.querySelector(`.cal-day[data-date="${el.dataset.date}"]`);
      if (back) back.focus({ preventScroll: true });
      const showing = app.querySelector('.cal-showing');
      if (showing) showing.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
    'cal-all': () => { S.cal.day = ''; if (S.redraw) S.redraw(); },
    close: (el) => { delete S.open[el.dataset.key]; if (S.redraw) S.redraw(); },
    drop: async (el) => {
      if (!confirm(`Drop ${el.dataset.name} from ${el.dataset.when}?`)) return;
      renderFamily(await api('drop', { signup_id: el.dataset.id }));
      toast('Dropped. Thanks for letting us know.');
    },
    'remove-adult': async (el) => {
      if (!confirm(`Take ${el.dataset.name} off your family’s list? Past shifts stay on the troop’s records.`)) return;
      renderFamily(await api('family.adult.remove', { adult_id: el.dataset.id }));
      toast(`${el.dataset.name} was removed.`);
    },
    ics: (el) => {
      const booth = S.board.booths.find((x) => x.booth_id === el.dataset.booth);
      const shift = booth && booth.shifts.find((x) => x.shift_id === el.dataset.shift);
      if (!shift) return;
      const names = shift.troops.flatMap((t) => t.scouts.concat(t.adults)).filter((p) => p.mine).map((p) => p.name).join(', ');
      download('cookie-booth-' + booth.date + '.ics', icsText(booth, shift, names), 'text/calendar');
    },
    print: () => window.print(),
    // Asks the server who is signed up first, so the box can say exactly who gets an email.
    'cancel-booth': async (el) => { openModal(cancelBox(await api('admin.booth.cancel.preview', { booth_id: el.dataset.id }))); },
    'modal-close': () => closeModal(),
    mark: async (el) => { await api('admin.mark', { signup_id: el.dataset.id, status: el.dataset.status }); await route(); },
    'admin-drop': async (el) => {
      if (!confirm(`Drop ${el.dataset.name} from this shift?`)) return;
      await api('drop', { signup_id: el.dataset.id });
      toast('Dropped.');
      await route();
    },
    copy: async (el) => {
      try {
        await navigator.clipboard.writeText(el.dataset.text);
        // A pop-up covers the toast, so a button inside one says it on itself.
        if (el.closest('dialog')) el.textContent = 'Copied'; else toast('Copied.');
      } catch (e) { window.prompt('Copy this:', el.dataset.text); }
    },
    'new-link': async (el) => {
      if (!confirm(`Make a new link for ${el.dataset.name}? Their old link stops working right away.`)) return;
      const r = await api('admin.family.newlink', { household_id: el.dataset.id });
      const hh = (S.families ? S.families.households : []).find((h) => h.household_id === r.household_id) || { contact_name: el.dataset.name };
      S.newLink = Object.assign({}, hh, { token: r.token });
      await route();
      window.scrollTo(0, 0);
    },
    'add-row': (el) => {
      const box = app.querySelector(`[data-rows="${el.dataset.kind}"]`);
      box.insertAdjacentHTML('beforeend', el.dataset.kind === 'scout' ? scoutRow({}) : adultRow({}));
      const first = box.lastElementChild.querySelector('input');
      if (first) first.focus();
    }
  };

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !ACTS[el.dataset.act]) return;
    e.preventDefault();
    if (el.disabled) return;
    el.disabled = true;
    el.setAttribute('aria-busy', 'true');
    try { await ACTS[el.dataset.act](el); } catch (err) { if (err.code === 'link') renderBadLink(); else if (isPasscodeError(err)) renderPasscode(err); else toast(err.message, true); } finally { el.disabled = false; el.removeAttribute('aria-busy'); }
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change]');
    if (!el) return;
    const what = el.dataset.change;
    if (what === 'only-open') { S.onlyOpen = el.checked; renderFamily(S.board); }
    else if (what === 'show-past') { S.showPast = el.checked; route(); }
    else if (what === 'switch-link') {
      const l = S.links[+el.value];
      if (!l || l === S.cur) return;
      useLink(l);
      if (location.hash !== '#/') location.hash = '#/'; else route();
    }
  });

  const checkedValues = (form, name) => [...form.querySelectorAll(`input[name="${name}"]:checked:not(:disabled)`)].map((i) => i.value);
  const field = (form, name) => { const el = form.elements[name]; return el && 'value' in el ? String(el.value).trim() : ''; };

  const FORMS = {
    'cancel-booth': async (form) => {
      const r = await api('admin.booth.cancel', { booth_id: form.dataset.id, note: field(form, 'note') });
      S.modalRefresh = true;
      openModal(cancelledBox(r));
    },
    // Checks the passcode with a quick read before saving it on this device.
    passcode: async (form) => {
      const p = field(form, 'passcode').replace(/\s+/g, '');
      if (!p) throw new Error('Enter your leader passcode.');
      S.cur.p = p;
      await api('board');
      saveLinks();
      S.lastRoute = '';
      await route();
    },
    signup: async (form) => {
      const data = { shift_id: form.dataset.shift, scout_ids: checkedValues(form, 'scout'), adult_ids: checkedValues(form, 'adult') };
      if (!data.scout_ids.length && !data.adult_ids.length) throw new Error('Pick at least one scout or adult.');
      const b = await api('signup', data);
      delete S.open['su:' + data.shift_id];
      renderFamily(b);
      let when = '';
      b.booths.forEach((bo) => bo.shifts.forEach((s) => { if (s.shift_id === data.shift_id) when = bo.date_text + ', ' + s.time_text; }));
      const email = S.demo ? ' On the real site, you’d get a confirmation email.' : ' A confirmation email is on its way.';
      toast(`You’re signed up for ${when}.` + (b.me.emailed ? email : ''));
    },
    contact: async (form) => {
      const b = await api('family.contact.save', { email: field(form, 'email'), phone: field(form, 'phone') });
      delete S.open.contact;
      renderFamily(b);
      toast('Saved.');
    },
    adult: async (form) => {
      const notify = form.querySelector('input[name="notify"]:checked');
      const data = { adult_id: form.dataset.id, first_name: field(form, 'first_name'), last_name: field(form, 'last_name'),
        email: field(form, 'email'), phone: field(form, 'phone'), notify_all: !!notify && notify.value === 'all' };
      const b = await api('family.adult.save', data);
      delete S.open[form.dataset.key];
      renderFamily(b);
      toast(data.adult_id ? 'Saved.' : `Added ${data.first_name}. You can pick them when you sign up for a shift.`);
    },
    'add-people': async (form) => {
      const data = { shift_id: form.dataset.shift, scout_ids: checkedValues(form, 'scout'), adult_ids: checkedValues(form, 'adult') };
      if (!data.scout_ids.length && !data.adult_ids.length) throw new Error('Pick at least one scout or adult.');
      await api('signup', data);
      delete S.open['add:' + data.shift_id];
      toast('Added.');
      await route();
    },
    needs: async (form) => {
      const shift = form.dataset.shift;
      await api('admin.needs.save', { shift_id: shift, scouts_max: field(form, 'scouts_max'), adults_min: field(form, 'adults_min'), adults_max: field(form, 'adults_max') });
      delete S.open['needs:' + shift];
      toast('Spots saved.');
      await route();
    },
    booth: async (form) => {
      let shiftMinutes = field(form, 'shift_minutes');
      if (shiftMinutes === 'whole') {
        // One shift for the whole booth: send a shift as long as the booth.
        const span = minutes(field(form, 'end')) - minutes(field(form, 'start'));
        if (span > 600) throw new Error('One shift can be up to 10 hours. For a longer booth, pick a shift length.');
        shiftMinutes = span > 0 ? String(span) : '';
      }
      const data = {
        booth_id: form.dataset.id, place_name: field(form, 'place_name'), address: field(form, 'address'), date: field(form, 'date'),
        start: field(form, 'start'), end: field(form, 'end'), shift_minutes: shiftMinutes, source: field(form, 'source'),
        status: field(form, 'status'), notes: field(form, 'notes'), partner_troop_ids: checkedValues(form, 'partner')
      };
      if (form.elements.scouts_max) Object.assign(data, { scouts_max: field(form, 'scouts_max'), adults_min: field(form, 'adults_min'), adults_max: field(form, 'adults_max') });
      const r = await api('admin.booth.save', data);
      toast('Booth saved.');
      location.hash = '#/booth/' + encodeURIComponent(r.booth_id);
    },
    family: async (form) => {
      const data = {
        household_id: form.dataset.id, contact_name: field(form, 'hh_name'), email: field(form, 'hh_email'), phone: field(form, 'hh_phone'),
        scouts: readRows(form, 'scout'), adults: readRows(form, 'adult')
      };
      if (form.elements.hh_active) data.active = form.elements.hh_active.checked;
      const r = await api('admin.family.save', data);
      if (!data.household_id) S.newLink = { contact_name: data.contact_name, email: data.email, phone: data.phone, token: r.token };
      toast(data.household_id ? 'Saved.' : 'Family added. Send them their link below.');
      location.hash = '#/families';
    }
  };

  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form || !FORMS[form.dataset.form]) return;
    e.preventDefault();
    const err = form.querySelector('.form-error'), btn = form.querySelector('[type=submit]');
    if (btn && btn.disabled) return;
    if (err) err.hidden = true;
    // Google takes a few seconds to save, so say so on the button.
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = btn.dataset.busy || 'Saving…'; btn.setAttribute('aria-busy', 'true'); }
    try {
      await FORMS[form.dataset.form](form);
    } catch (x) {
      if (x.code === 'link') renderBadLink();
      else if (isPasscodeError(x)) renderPasscode(x);
      else if (err && form.isConnected) { err.textContent = x.message; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); }
      else toast(x.message, true);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label; btn.removeAttribute('aria-busy'); }
    }
  });

  // ---------- start ----------

  S.links = loadLinks();
  S.cur = S.links[0] || null;
  window.addEventListener('hashchange', route);
  route();
})();
