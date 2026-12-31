// Runs the active demo profile. The floating widget and options page only send commands;
// state lives in storage.local and is mirrored to the optional phone server (phone/server.mjs).
const DEFAULT_PHONE = 'http://localhost:8787';
const newStamp = () => String(Date.now()).slice(-6);

let overrides = {}; // { [profileId]: { [appKey]: url } }
let progressByProfile = {}; // { [profileId]: { idx, done, stamp, arrived } }

function activeProfile(id) {
  const p = DemoPilot.getProfile(id);
  if (!p) throw new Error('No demo profiles registered.');
  return p;
}

function resolvedApps(profile) {
  const profOverrides = overrides[profile.id] || {};
  const out = {};
  for (const [key, cfg] of Object.entries(profile.apps || {})) {
    const raw = Object.prototype.hasOwnProperty.call(profOverrides, key) ? profOverrides[key] : cfg.url;
    out[key] = {
      label: cfg.label || key,
      url: String(raw || '').trim(),
      defaultUrl: String(cfg.url || '').trim(),
      navSelectors: Array.isArray(cfg.navSelectors) ? cfg.navSelectors : [],
      navGroupSelectors: Array.isArray(cfg.navGroupSelectors) ? cfg.navGroupSelectors : [],
    };
  }
  return out;
}

function stepAppKey(profile, step) {
  const apps = profile.apps || {};
  if (step && step.app && Object.prototype.hasOwnProperty.call(apps, step.app)) return step.app;
  return DemoPilot.defaultAppKey(profile);
}

function makeFreshProgress() {
  return { idx: 0, done: [], stamp: newStamp(), arrived: null };
}

let state = {
  profileId: '',
  profileName: '',
  apps: {},
  phone: DEFAULT_PHONE,
  idx: 0,
  done: [],
  stamp: newStamp(),
  arrived: null,
  busy: false,
  status: '',
  err: false,
  view: null,
  steps: [],
};

function buildView(profile, apps) {
  const steps = profile.steps || [];
  const s = steps[state.idx];
  const appKey = stepAppKey(profile, s);
  const appCfg = apps[appKey] || { label: appKey };
  return {
    idx: state.idx,
    total: steps.length,
    done: state.done.filter(Boolean).length,
    title: s ? s.title : 'Completed',
    say: s ? (s.say || '') : 'All demo steps have completed.',
    page: s ? (s.page || '') : '',
    app: appKey,
    appLabel: appCfg.label,
  };
}

function buildStepsSummary(profile) {
  return (profile.steps || []).map((s, i) => ({
    idx: i,
    page: s.page || '',
    title: s.title || `Step ${i + 1}`,
    app: stepAppKey(profile, s),
  }));
}

function syncProfileMeta() {
  const profile = activeProfile(state.profileId);
  const apps = resolvedApps(profile);
  state.profileId = profile.id;
  state.profileName = profile.name || profile.id;
  state.apps = {};
  for (const [k, v] of Object.entries(apps)) {
    state.apps[k] = { label: v.label, url: v.url };
  }
  state.view = buildView(profile, apps);
  state.steps = buildStepsSummary(profile);
  progressByProfile[profile.id] = {
    idx: state.idx,
    done: state.done,
    stamp: state.stamp,
    arrived: state.arrived,
  };
}

async function save() {
  syncProfileMeta();
  await browser.storage.local.set({ state, overrides, progressByProfile });
  if (state.phone) {
    fetch(state.phone.replace(/\/+$/, '') + '/api/state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        profileId: state.profileId,
        profileName: state.profileName,
        idx: state.idx,
        done: state.done,
        stamp: state.stamp,
        status: state.status,
        err: state.err,
        busy: state.busy,
      }),
    }).catch(() => {}); // phone server is optional
  }
}

const ready = (async () => {
  await DemoPilot.loadProfiles();
  const r = await browser.storage.local.get(['state', 'overrides', 'progressByProfile']);
  overrides = (r && r.overrides && typeof r.overrides === 'object') ? r.overrides : {};
  progressByProfile = (r && r.progressByProfile && typeof r.progressByProfile === 'object') ? r.progressByProfile : {};
  const saved = (r && r.state) || {};
  const profile = activeProfile(saved.profileId);
  const prog = progressByProfile[profile.id] || {
    idx: Number(saved.idx) || 0,
    done: Array.isArray(saved.done) ? saved.done : [],
    stamp: saved.stamp || newStamp(),
    arrived: saved.arrived ?? null,
  };
  state = {
    ...state,
    profileId: profile.id,
    phone: typeof saved.phone === 'string' ? saved.phone : DEFAULT_PHONE,
    idx: Math.max(0, Math.min(Number(prog.idx) || 0, (profile.steps || []).length)),
    done: Array.isArray(prog.done) ? prog.done : [],
    stamp: prog.stamp || newStamp(),
    arrived: prog.arrived ?? null,
    busy: false, // a busy flag left over from a dead run is stale
    status: saved.status || '',
    err: !!saved.err,
  };
  return save();
})();

function setStatus(text, err) {
  state.status = text;
  state.err = !!err;
  save();
}

function waitLoaded(tabId, ms = 20000) {
  return new Promise(resolve => {
    const done = () => { browser.tabs.onUpdated.removeListener(listener); resolve(); };
    const listener = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    browser.tabs.onUpdated.addListener(listener);
    setTimeout(done, ms);
  });
}

async function send(tabId, msg) {
  // the content script may not be injected yet right after a reload
  for (let i = 0; i < 20; i++) {
    try { return await browser.tabs.sendMessage(tabId, msg); }
    catch (e) { await new Promise(r => setTimeout(r, 300)); }
  }
  try {
    if (browser.scripting) {
      await browser.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    } else {
      await browser.tabs.executeScript(tabId, { file: 'content.js' });
    }
    return await browser.tabs.sendMessage(tabId, msg);
  } catch (e) {
    throw new Error('Page unreachable: ' + e.message);
  }
}

// The tab already showing this app, activated; or a new tab when none is open.
async function tabFor(base, path, win) {
  const origin = new URL(base).origin;
  const match = tabs => tabs.find(t => t.url && t.url.startsWith(origin + '/'));
  const found = match(win ? await browser.tabs.query({ windowId: win }) : []) || match(await browser.tabs.query({}));
  if (found) {
    if (found.active) return { tab: found, switched: false };
    await browser.tabs.update(found.id, { active: true });
    await browser.windows.update(found.windowId, { focused: true });
    return { tab: found, switched: true };
  }
  const tab = await browser.tabs.create({ url: base + (path || '/'), active: true, ...(win ? { windowId: win } : {}) });
  await waitLoaded(tab.id);
  await new Promise(r => setTimeout(r, 1200));
  return { tab, switched: true };
}

// true = actions ran, 'nav' = only moved (tab or page) so it can be explained first, false = failed
async function runStep(i, win) {
  const profile = activeProfile(state.profileId);
  const step = (profile.steps || [])[i];
  if (!step) return false;

  const apps = resolvedApps(profile);
  const appKey = stepAppKey(profile, step);
  const appCfg = apps[appKey];
  const base = (appCfg && appCfg.url ? appCfg.url : '').replace(/\/+$/, '');
  if (!base) {
    setStatus(`Set the ${appCfg ? appCfg.label : appKey} URL first (extension options).`, true);
    return false;
  }

  setStatus('Running…');
  const { tab, switched } = await tabFor(base, step.path, win);
  if (switched) {
    // stop after switching app so the switch itself can be explained
    setStatus(`Switched to ${appCfg.label}. Press Next for: ${step.title}`);
    return 'nav';
  }

  // `arrived`: this step's page was opened already (the app may redirect, e.g. to login when signed in)
  if (step.path && state.arrived !== i) {
    const here = await send(tab.id, { type: 'ping' }).catch(() => null);
    if (!here || here.path !== step.path) {
      // open the page through the app navigation; fall back to URL navigation when that fails
      const viaMenu = here
        ? await send(tab.id, {
            type: 'nav',
            path: step.path,
            nav: { selectors: appCfg.navSelectors, groupSelectors: appCfg.navGroupSelectors },
          }).catch(() => null)
        : null;
      if (!viaMenu || !viaMenu.ok) {
        await browser.tabs.update(tab.id, { url: base + step.path });
        await waitLoaded(tab.id);
        await new Promise(r => setTimeout(r, 1200)); // let SPA render
      }
      state.arrived = i;
      // stop on the page so it can be explained; the next Next runs the step's actions
      setStatus(`Opened ${step.page}. Press Next for: ${step.title}`);
      return 'nav';
    }
  }

  const msg = {
    type: 'run',
    actions: step.act || [],
    vars: { stamp: state.stamp },
    selectors: profile.selectors || {},
  };
  // `reload`: the step's last click reloads the page (e.g. logout), which drops the reply; that is success.
  // No retry here, or the actions would run again on the reloaded page.
  const res = step.reload
    ? await browser.tabs.sendMessage(tab.id, msg).catch(() => null).then(async r => {
        if (!r || (r.log || []).some(l => l.startsWith('click'))) {
          await waitLoaded(tab.id, 6000);
          await new Promise(ok => setTimeout(ok, 1500));
        }
        return r || { ok: true, log: ['page reloaded'] };
      })
    : await send(tab.id, msg);

  if (!res || !res.ok) {
    setStatus(`Failed: ${res ? res.error : 'no response'}. Complete manually or press Next to retry.`, true);
    return false;
  }
  setStatus((res.log || []).slice(-3).join(' | '));
  return true;
}

async function exec(win) {
  if (state.busy) return;
  state.busy = true;
  await save();
  try {
    if ((await runStep(state.idx, win)) === true) {
      state.done[state.idx] = true;
      state.idx++;
      state.arrived = null;
    }
  } catch (e) {
    setStatus(String(e.message || e), true);
  }
  state.busy = false;
  await save();
}

function listProfilesForOptions() {
  return DemoPilot.listProfiles().map(p => ({
    id: p.id,
    name: p.name || p.id,
    stepCount: (p.steps || []).length,
    apps: Object.fromEntries(
      Object.entries(p.apps || {}).map(([k, v]) => [k, { label: v.label || k, url: v.url || '' }])
    ),
  }));
}

async function handle(msg, sender) {
  await ready;
  const win = sender && sender.tab ? sender.tab.windowId : undefined;
  const profile = activeProfile(state.profileId);
  const total = (profile.steps || []).length;

  switch (msg.cmd) {
    case 'get':
      return state;
    case 'getOptions':
      return {
        state,
        profiles: listProfilesForOptions(),
        overrides,
        version: browser.runtime.getManifest().version,
      };
    case 'next':
      return exec(win);
    case 'prev':
      if (!state.busy && state.idx > 0) {
        state.idx--;
        state.arrived = null;
        setStatus('');
      }
      break;
    case 'skip':
      if (!state.busy && state.idx < total) {
        state.idx++;
        state.arrived = null;
        setStatus('');
      }
      break;
    case 'goto':
      if (!state.busy) {
        const target = Number(msg.idx);
        if (Number.isInteger(target) && target >= 0 && target <= total) {
          state.idx = target;
          state.arrived = null;
          setStatus('');
        }
      }
      break;
    case 'reset':
      if (!state.busy) {
        const fresh = makeFreshProgress();
        state = {
          ...state,
          ...fresh,
          status: 'Progress reset (new run ID).',
          err: false,
        };
      }
      break;
    case 'setProfile':
      if (!state.busy && msg.profileId) {
        const nextProfile = activeProfile(msg.profileId);
        // persist current profile progress before switching
        progressByProfile[state.profileId] = {
          idx: state.idx,
          done: state.done,
          stamp: state.stamp,
          arrived: state.arrived,
        };
        const loaded = progressByProfile[nextProfile.id] || makeFreshProgress();
        state = {
          ...state,
          profileId: nextProfile.id,
          idx: Math.max(0, Math.min(Number(loaded.idx) || 0, (nextProfile.steps || []).length)),
          done: Array.isArray(loaded.done) ? loaded.done : [],
          stamp: loaded.stamp || newStamp(),
          arrived: loaded.arrived ?? null,
          status: '',
          err: false,
        };
      }
      break;
    case 'settings': {
      const targetProfileId = msg.profileId || state.profileId;
      if (msg.urls && typeof msg.urls === 'object') {
        overrides[targetProfileId] = { ...(overrides[targetProfileId] || {}) };
        for (const [appKey, url] of Object.entries(msg.urls)) {
          overrides[targetProfileId][appKey] = String(url || '').trim();
        }
      }
      if (typeof msg.phone === 'string') {
        state.phone = msg.phone.trim();
      }
      break;
    }
    case 'options':
      return browser.runtime.openOptionsPage();
  }
  await save();
  return state;
}

browser.runtime.onMessage.addListener((msg, sender, respond) => {
  handle(msg, sender).then(respond, error => {
    console.error('Demo Pilot', error);
    respond(null);
  });
  return true;
});
(browser.action || browser.browserAction).onClicked.addListener(() => browser.runtime.openOptionsPage());
