// Serves the Demo Pilot companion checklist for a phone on the same WiFi. No dependencies.
// Usage:
//   node phone/server.mjs [profileId]        (PORT=8787 by default, or DEMO_PROFILE=<id>)
// The extension POSTs its progress here; the phone page polls it (view-only).
// The profile JSON is re-read on every /api/steps request so edits appear on refresh.
// Only titles, narration, and talking points are sent to the phone, never step actions.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname);
const ext = path.join(dir, '..');
const profilesDir = path.join(ext, 'profiles');
const indexPath = path.join(profilesDir, 'index.json');
const PORT = Number(process.env.PORT || 8787);

function discoverProfiles() {
  if (fs.existsSync(indexPath)) {
    try {
      const ids = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      if (Array.isArray(ids)) {
        return ids.filter(id => typeof id === 'string' && fs.existsSync(path.join(profilesDir, id, 'profile.json')));
      }
    } catch (e) {
      // fall through to directory scan
    }
  }
  if (!fs.existsSync(profilesDir)) return [];
  return fs.readdirSync(profilesDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map(d => d.name)
    .filter(id => fs.existsSync(path.join(profilesDir, id, 'profile.json')))
    .sort();
}

const available = discoverProfiles();
const requestedId = process.argv[2] || process.env.DEMO_PROFILE || process.env.PROFILE || available[0];

if (!requestedId || !fs.existsSync(path.join(profilesDir, requestedId, 'profile.json'))) {
  console.error(`Profile "${requestedId || ''}" not found. Available profiles: ${available.join(', ') || '(none)'}`);
  process.exit(1);
}

function loadProfile(profileId) {
  const filePath = path.join(profilesDir, profileId, 'profile.json');
  const profile = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!profile || !profile.id) {
    throw new Error(`Profile "${profileId}" is missing an "id" field.`);
  }
  const appKeys = Object.keys(profile.apps || {});
  const defaultApp = appKeys[0] || 'app';
  const apps = {};
  for (const [k, v] of Object.entries(profile.apps || {})) {
    apps[k] = { label: (v && v.label) || k };
  }
  return {
    id: profile.id,
    name: profile.name || profile.id,
    defaultApp,
    apps,
    steps: (profile.steps || []).map(({ page, title, say, app }) => ({
      page: page || '',
      title: title || '',
      say: say || '',
      app: app && apps[app] ? app : defaultApp,
    })),
    guide: profile.guide || {},
    prep: Array.isArray(profile.prep) ? profile.prep : [],
  };
}

// Validate on startup so JSON errors fail fast
const initialProfile = loadProfile(requestedId);

let state = {
  profileId: initialProfile.id,
  profileName: initialProfile.name,
  idx: 0,
  done: [],
  stamp: '',
  status: '',
  err: false,
  busy: false,
  at: 0,
};

const json = (res, code, body) => {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  });
  res.end(JSON.stringify(body));
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET,POST',
    });
    return res.end();
  }
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(fs.readFileSync(path.join(dir, 'index.html')));
  }
  if (req.method === 'GET' && url.pathname === '/api/steps') {
    try { return json(res, 200, loadProfile(requestedId)); }
    catch (e) { return json(res, 500, { error: String(e.message) }); }
  }
  if (req.method === 'GET' && url.pathname === '/api/state') {
    return json(res, 200, state);
  }
  if (req.method === 'POST' && url.pathname === '/api/state') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body);
        state = {
          profileId: String(b.profileId || initialProfile.id),
          profileName: String(b.profileName || initialProfile.name),
          idx: Number(b.idx) || 0,
          done: Array.isArray(b.done) ? b.done.map(Boolean) : [],
          stamp: String(b.stamp || ''),
          status: String(b.status || '').slice(0, 300),
          err: !!b.err,
          busy: !!b.busy,
          at: Date.now(),
        };
        json(res, 200, { ok: true });
      } catch (e) {
        json(res, 400, { error: 'bad json' });
      }
    });
    return;
  }
  json(res, 404, { error: 'not found' });
}).listen(PORT, '0.0.0.0', () => {
  console.log(`Demo Pilot phone checklist [${initialProfile.name} (${initialProfile.id})] running on port ${PORT}.`);
  console.log('Open on your phone (same WiFi):');
  // en0 is WiFi on macOS; other interfaces (docker, vpn bridges) are listed after
  const nets = Object.entries(os.networkInterfaces()).sort(([a], [b]) => (b === 'en0') - (a === 'en0'));
  for (const [name, list] of nets) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) {
        console.log(`  http://${i.address}:${PORT}   (${name}${name === 'en0' ? ', WiFi' : ''})`);
      }
    }
  }
  console.log(`Local: http://localhost:${PORT}`);
});
