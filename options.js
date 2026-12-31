const $ = id => document.getElementById(id);

let profiles = [];
let overrides = {};
let currentState = null;
let toastTimer = 0;

function showToast(text) {
  clearTimeout(toastTimer);
  $('saved').textContent = text;
  toastTimer = setTimeout(() => { $('saved').textContent = ''; }, 1800);
}

function activeProfileObj(id) {
  return profiles.find(p => p.id === id) || profiles[0] || null;
}

function renderApps(profile) {
  const container = $('appsContainer');
  container.innerHTML = '';
  if (!profile) return;

  const profOverrides = overrides[profile.id] || {};
  const entries = Object.entries(profile.apps || {});
  entries.forEach(([appKey, appCfg]) => {
    const field = document.createElement('div');
    field.className = 'field';

    const label = document.createElement('label');
    label.htmlFor = `app-${appKey}`;
    label.textContent = `${appCfg.label} URL`;

    const input = document.createElement('input');
    input.id = `app-${appKey}`;
    input.type = 'url';
    input.dataset.appKey = appKey;
    input.placeholder = appCfg.url || 'http://localhost:3000';
    input.value = Object.prototype.hasOwnProperty.call(profOverrides, appKey)
      ? profOverrides[appKey]
      : (appCfg.url || '');

    input.addEventListener('change', saveUrls);

    field.appendChild(label);
    field.appendChild(input);
    container.appendChild(field);
  });

  $('phoneCmd').textContent = `node phone/server.mjs ${profile.id}`;
  $('profileMeta').textContent = `${profile.stepCount} steps · ${entries.length} app${entries.length === 1 ? '' : 's'}`;
}

function renderProgress(st) {
  if (!st || !st.view) return;
  const v = st.view;
  $('progressMeta').textContent = `Current: Step ${Math.min(v.idx + 1, v.total)} of ${v.total} (${v.done} completed) · run ${st.stamp || '—'}`;
}

async function saveUrls() {
  const profileId = $('profile').value;
  const urls = {};
  document.querySelectorAll('#appsContainer input[data-app-key]').forEach(inp => {
    urls[inp.dataset.appKey] = inp.value.trim();
  });
  overrides[profileId] = { ...(overrides[profileId] || {}), ...urls };
  currentState = await browser.runtime.sendMessage({
    cmd: 'settings',
    profileId,
    urls,
    phone: $('phone').value.trim(),
  });
  renderProgress(currentState);
  showToast('Settings saved');
}

async function load() {
  const data = await browser.runtime.sendMessage({ cmd: 'getOptions' });
  profiles = data.profiles || [];
  overrides = data.overrides || {};
  currentState = data.state;

  $('version').textContent = 'v' + (data.version || '2.0.0');
  const sel = $('profile');
  sel.innerHTML = '';
  profiles.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    sel.appendChild(opt);
  });
  sel.value = currentState.profileId;
  $('phone').value = currentState.phone || '';

  renderApps(activeProfileObj(currentState.profileId));
  renderProgress(currentState);
}

$('profile').addEventListener('change', async () => {
  const profileId = $('profile').value;
  currentState = await browser.runtime.sendMessage({ cmd: 'setProfile', profileId });
  renderApps(activeProfileObj(profileId));
  renderProgress(currentState);
  showToast('Switched profile');
});

$('phone').addEventListener('change', saveUrls);

$('resetBtn').addEventListener('click', async () => {
  currentState = await browser.runtime.sendMessage({ cmd: 'reset' });
  renderProgress(currentState);
  showToast('Progress reset');
});

load();
