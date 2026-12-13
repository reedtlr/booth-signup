// Local test server: serves site/ and answers the API from a JSON file, using
// the same core.js that runs in Apps Script. No Google account needed.
//
//   node tools/dev-server.js            start (creates demo data the first time)
//   node tools/dev-server.js --reset    start over with fresh demo data
//
// Data lives in local/ (ignored by git). Emails are written to local/outbox.txt
// instead of being sent. Set BOOTH_NOW=2027-01-30T09:00 to pretend it is a
// different time.
//
// Options for a second copy (for example to take screenshots), so it never
// touches the main demo data:
//   --port=8793   --now=2027-01-27T09:00   --data=local/screens
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Core = require('../backend/core.js');
const { seed } = require('./seed.js');

const ROOT = path.resolve(__dirname, '..');
const SITE = path.join(ROOT, 'site');
// --name=value from the command line, or '' when not given.
const option = (name) => { const a = process.argv.find((x) => x.startsWith('--' + name + '=')); return a ? a.slice(name.length + 3) : ''; };
const LOCAL = option('data') ? path.resolve(ROOT, option('data')) : path.join(ROOT, 'local');
const DB_FILE = path.join(LOCAL, 'db.json');
const LINKS_FILE = path.join(LOCAL, 'links.json');
const OUTBOX = path.join(LOCAL, 'outbox.txt');
const PORT = Number(option('port') || process.env.PORT) || 8790;
// The demo (#demo) runs these two files in the browser. The deploy copies them
// into site/demo/; here they are served from where they live.
const DEMO_FILES = { '/demo/core.js': path.join(ROOT, 'backend', 'core.js'), '/demo/seed.js': path.join(ROOT, 'tools', 'seed.js') };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

function nowIn(tz) {
  if (option('now') || process.env.BOOTH_NOW) return option('now') || process.env.BOOTH_NOW;
  const parts = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).forEach((p) => { parts[p.type] = p.value; });
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
const env = {
  nowIn,
  newId: (prefix) => prefix + '_' + crypto.randomBytes(6).toString('hex'),
  newToken: () => crypto.randomBytes(32).toString('hex'),
  newPasscode: () => String(crypto.randomInt(0, 1000000)).padStart(6, '0'),
  hash: (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex')
};

fs.mkdirSync(LOCAL, { recursive: true });
let db;
if (!fs.existsSync(DB_FILE) || process.argv.includes('--reset')) {
  const s = seed(env, { siteUrl: `http://localhost:${PORT}/` });
  db = s.db;
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1));
  fs.writeFileSync(LINKS_FILE, JSON.stringify(s.links.map(([label, url]) => ({ label, url })), null, 1));
  fs.writeFileSync(OUTBOX, '');
  console.log('Created demo data in local/');
} else {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

function handleApi(req, res) {
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
  req.on('end', () => {
    let request;
    try { request = JSON.parse(body || '{}'); } catch (e) { return send(res, 200, TYPES['.json'], JSON.stringify({ ok: false, error: 'The request could not be read.' })); }
    // Work on a copy, so a refused request leaves the data untouched.
    const copy = JSON.parse(JSON.stringify(db));
    let out;
    try {
      out = Core.respond(copy, request, env);
    } catch (e) {
      console.error(e);
      return send(res, 200, TYPES['.json'], JSON.stringify({ ok: false, error: 'Something went wrong on our side. Try again in a minute.' }));
    }
    if (out.ok && out.mutations.length) {
      db = copy;
      fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1));
    }
    // Count a wrong leader passcode, as the Google side does.
    if (!out.ok && out.code === 'passcode_wrong' && out.failed_admin) {
      Core.passcodeFailed(db, env, out.failed_admin);
      fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1));
    }
    if (out.ok && out.emails.length) {
      const text = out.emails.map((m) => `To: ${m.to}\nReply-To: ${m.replyTo}\nFrom name: ${m.name}\nSubject: ${m.subject}\n\n${m.body}\n\n----------\n`).join('');
      fs.appendFileSync(OUTBOX, text);
      out.emails.forEach((m) => console.log(`[email] ${m.to}: ${m.subject}`));
    }
    console.log(`[api] ${request.action} ${out.ok ? 'ok' : 'refused: ' + out.error}`);
    send(res, 200, TYPES['.json'], JSON.stringify(out.ok ? { ok: true, data: out.data } : { ok: false, error: out.error, code: out.code }));
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/api') return handleApi(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, TYPES['.txt'], 'Method not allowed');
  if (url.pathname === '/config.js') return send(res, 200, TYPES['.js'], "window.BOOTH_CONFIG = { apiUrl: '/api', dev: true };\n");
  if (url.pathname === '/dev/links') return send(res, 200, TYPES['.json'], fs.existsSync(LINKS_FILE) ? fs.readFileSync(LINKS_FILE) : '[]');
  if (DEMO_FILES[url.pathname]) return send(res, 200, TYPES['.js'], fs.readFileSync(DEMO_FILES[url.pathname]));
  if (url.pathname === '/dev/outbox') return send(res, 200, TYPES['.txt'], fs.existsSync(OUTBOX) ? fs.readFileSync(OUTBOX) : '');
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.resolve(SITE, '.' + rel);
  if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, TYPES['.txt'], 'Not found');
  send(res, 200, TYPES[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Booth sign-up dev server: http://localhost:${PORT}/`);
  if (fs.existsSync(LINKS_FILE)) {
    console.log('Demo links (fake data):');
    JSON.parse(fs.readFileSync(LINKS_FILE, 'utf8')).forEach((l) => console.log(`  ${l.label}\n    ${l.url}`));
  }
  console.log(`Emails go to ${path.relative(ROOT, OUTBOX)} (also at http://localhost:${PORT}/dev/outbox)`);
});
