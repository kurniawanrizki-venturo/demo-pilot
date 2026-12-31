// Floating demo controller shown on active profile app origins.
// Shadow DOM, CSS variables, light/dark theme, draggable, collapsible, step list popover, keyboard shortcuts.
(() => {
  if (window.__demoPilotWidget) return;
  window.__demoPilotWidget = true;

  let state = null;
  let host = null;
  let ui = {};
  let prefs = { x: null, y: null, collapsed: false, sayCollapsed: false, hidden: false };
  let popoverOpen = false;
  let resetArmed = 0;

  const send = cmd => browser.runtime.sendMessage(cmd);
  const originOf = u => { try { return new URL(u).origin; } catch (e) { return ''; } };
  const matches = s => {
    if (!s || !s.apps) return false;
    return Object.values(s.apps).map(a => originOf(a && a.url)).filter(Boolean).includes(location.origin);
  };

  const ICONS = {
    list: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/></svg>',
    gear: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    min: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    max: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    prev: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    next: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
    reset: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
    chevDown: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
    check: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    spin: '<svg class="spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
  };

  const CSS = `
    :host {
      all: initial;
      --dp-bg: #ffffff;
      --dp-head: #f8fafc;
      --dp-surface: #f1f5f9;
      --dp-border: #e2e8f0;
      --dp-text: #0f172a;
      --dp-muted: #64748b;
      --dp-accent: #f97316;
      --dp-accent-hover: #ea580c;
      --dp-accent-soft: #fff7ed;
      --dp-btn: #e2e8f0;
      --dp-btn-hover: #cbd5e1;
      --dp-ok: #16a34a;
      --dp-err-bg: #fef2f2;
      --dp-err-text: #b91c1c;
      --dp-err-border: #fecaca;
      --dp-shadow: 0 12px 32px rgba(15, 23, 42, .16), 0 2px 6px rgba(15, 23, 42, .08);
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --dp-bg: #111827;
        --dp-head: #1f2937;
        --dp-surface: #1e293b;
        --dp-border: #334155;
        --dp-text: #f8fafc;
        --dp-muted: #94a3b8;
        --dp-accent: #f97316;
        --dp-accent-hover: #fb923c;
        --dp-accent-soft: rgba(249, 115, 22, .16);
        --dp-btn: #334155;
        --dp-btn-hover: #475569;
        --dp-ok: #4ade80;
        --dp-err-bg: rgba(185, 28, 28, .22);
        --dp-err-text: #fca5a5;
        --dp-err-border: rgba(248, 113, 113, .35);
        --dp-shadow: 0 14px 36px rgba(0, 0, 0, .48), 0 2px 8px rgba(0, 0, 0, .3);
      }
    }
    * { box-sizing: border-box; }
    .w {
      position: fixed; z-index: 2147483647; width: 304px;
      font: 13px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--dp-bg); color: var(--dp-text);
      border: 1px solid var(--dp-border); border-radius: 14px;
      box-shadow: var(--dp-shadow); overflow: visible;
      transition: opacity .15s ease;
    }
    .w.hidden { display: none; }
    .w.min { width: auto; border-radius: 999px; overflow: hidden; }
    .head {
      display: flex; align-items: center; gap: 6px; padding: 8px 10px;
      cursor: grab; user-select: none; background: var(--dp-head);
      border-bottom: 1px solid var(--dp-border);
      border-radius: 13px 13px 0 0;
    }
    .w.min .head { border-bottom: none; border-radius: 999px; }
    .head:active { cursor: grabbing; }
    .brand {
      display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1;
    }
    .count {
      font-weight: 700; font-size: 12px; color: var(--dp-accent);
      font-variant-numeric: tabular-nums; white-space: nowrap;
    }
    .pname {
      font-size: 11px; color: var(--dp-muted); white-space: nowrap;
      overflow: hidden; text-overflow: ellipsis; max-width: 110px;
    }
    .w.min .pname { display: none; }
    .app {
      font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 999px;
      background: var(--dp-surface); color: var(--dp-text); border: 1px solid var(--dp-border);
      white-space: nowrap;
    }
    .ic {
      all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 24px; border-radius: 7px; color: var(--dp-muted);
      transition: background .12s, color .12s;
    }
    .ic:hover, .ic.active { color: var(--dp-text); background: var(--dp-btn); }
    .bar { height: 3px; background: var(--dp-surface); overflow: hidden; }
    .w.min .bar { display: none; }
    .bar i {
      display: block; height: 100%; background: var(--dp-accent);
      transition: width .3s ease;
    }
    .body { padding: 10px 12px 12px; }
    .w.min .body { display: none; }
    .step-meta {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 11px; color: var(--dp-muted); margin-bottom: 4px;
    }
    .page-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .title { font-weight: 700; font-size: 13.5px; line-height: 1.3; margin: 0 0 6px; }
    .say-wrap { margin-bottom: 8px; }
    .say-toggle {
      all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 4px;
      font-size: 11px; font-weight: 600; color: var(--dp-muted); padding: 2px 0;
    }
    .say-toggle:hover { color: var(--dp-text); }
    .say-toggle svg { transition: transform .15s; }
    .say-wrap.collapsed .say-toggle svg { transform: rotate(-90deg); }
    .say {
      margin: 4px 0 0; font-size: 12px; line-height: 1.45; color: var(--dp-muted);
      background: var(--dp-surface); padding: 6px 8px; border-radius: 8px;
      border: 1px solid var(--dp-border);
    }
    .say-wrap.collapsed .say { display: none; }
    .say-wrap.empty { display: none; }
    .status {
      font-size: 11px; color: var(--dp-muted); margin: 0 0 10px; min-height: 16px;
      word-break: break-word; line-height: 1.35;
    }
    .status.busy { color: var(--dp-accent); font-weight: 600; }
    .status.err {
      background: var(--dp-err-bg); color: var(--dp-err-text);
      border: 1px solid var(--dp-err-border); padding: 6px 8px; border-radius: 8px;
    }
    .row { display: flex; gap: 6px; }
    button.b {
      all: unset; box-sizing: border-box; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 8px 10px; border-radius: 9px;
      background: var(--dp-btn); color: var(--dp-text); font-weight: 600; font-size: 13px;
      transition: background .12s, opacity .12s, transform .08s;
    }
    button.b:hover:not(:disabled) { background: var(--dp-btn-hover); }
    button.b:active:not(:disabled) { transform: scale(.98); }
    button.b:disabled { opacity: .48; cursor: wait; }
    button.next {
      flex: 1; background: var(--dp-accent); color: #fff; font-size: 13.5px;
    }
    button.next:hover:not(:disabled) { background: var(--dp-accent-hover); }
    button.armed { background: #dc2626 !important; color: #fff !important; font-size: 12px; padding: 8px 10px; }
    .spin { animation: dp-spin .85s linear infinite; }
    @keyframes dp-spin { to { transform: rotate(360deg); } }

    /* Step list popover */
    .pop {
      display: none; position: absolute; left: 0; right: 0;
      max-height: 320px; overflow-y: auto;
      background: var(--dp-bg); border: 1px solid var(--dp-border);
      border-radius: 12px; box-shadow: var(--dp-shadow);
      padding: 6px; z-index: 2;
    }
    .pop.open { display: block; }
    .pop.above { bottom: calc(100% + 8px); }
    .pop.below { top: calc(100% + 8px); }
    .pop-head {
      display: flex; align-items: center; justify-content: space-between;
      padding: 4px 6px 6px; font-size: 11px; font-weight: 700;
      color: var(--dp-muted); text-transform: uppercase; letter-spacing: .04em;
      border-bottom: 1px solid var(--dp-border); margin-bottom: 4px;
    }
    .pop-group { margin: 6px 0 4px; }
    .pop-gtitle {
      font-size: 11px; font-weight: 700; color: var(--dp-muted);
      padding: 2px 6px; display: flex; justify-content: space-between;
    }
    .pop-item {
      all: unset; box-sizing: border-box; width: 100%; cursor: pointer;
      display: flex; align-items: center; gap: 7px; padding: 5px 6px; border-radius: 7px;
      font-size: 12px; color: var(--dp-text);
    }
    .pop-item:hover { background: var(--dp-surface); }
    .pop-item.cur { background: var(--dp-accent-soft); font-weight: 600; }
    .pop-item.done .pop-t { color: var(--dp-muted); text-decoration: line-through; }
    .pop-ck {
      flex: 0 0 16px; height: 16px; border-radius: 50%;
      border: 1.5px solid var(--dp-border); display: inline-flex;
      align-items: center; justify-content: center; color: #fff;
    }
    .pop-item.done .pop-ck { background: var(--dp-ok); border-color: var(--dp-ok); }
    .pop-item.cur .pop-ck { border-color: var(--dp-accent); }
    .pop-num { font-size: 11px; color: var(--dp-muted); font-variant-numeric: tabular-nums; }
    .pop-t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `;

  function esc(s) {
    return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function build() {
    host = document.createElement('div');
    // Clicks on the widget must not reach the page: dropdowns/selects close on document mousedown/mouseup
    // outside them, so pressing Next would close a menu a previous step opened.
    for (const type of ['mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
      host.addEventListener(type, e => e.stopPropagation());
    }
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style>
      <div class="w" id="w">
        <div class="pop" id="pop"></div>
        <div class="head" id="head">
          <div class="brand">
            <span class="count" id="count"></span>
            <span class="app" id="app"></span>
            <span class="pname" id="pname"></span>
          </div>
          <button class="ic" id="list" title="All steps">${ICONS.list}</button>
          <button class="ic" id="gear" title="Settings">${ICONS.gear}</button>
          <button class="ic" id="min" title="Collapse">${ICONS.min}</button>
        </div>
        <div class="bar"><i id="bar"></i></div>
        <div class="body">
          <div class="step-meta">
            <span class="page-lbl" id="page"></span>
            <span id="pct"></span>
          </div>
          <div class="title" id="title"></div>
          <div class="say-wrap" id="sayWrap">
            <button class="say-toggle" id="sayToggle">${ICONS.chevDown} <span>Notes</span></button>
            <p class="say" id="say"></p>
          </div>
          <p class="status" id="status"></p>
          <div class="row">
            <button class="b" id="prev" title="Previous step (Alt+Shift+←)">${ICONS.prev}</button>
            <button class="b next" id="next" title="Next step (Alt+Shift+→)"></button>
            <button class="b" id="reset" title="Reset progress">${ICONS.reset}</button>
          </div>
        </div>
      </div>`;

    for (const id of ['w', 'pop', 'head', 'count', 'app', 'pname', 'list', 'gear', 'min', 'bar', 'page', 'pct', 'title', 'sayWrap', 'sayToggle', 'say', 'status', 'prev', 'next', 'reset']) {
      ui[id] = root.getElementById(id);
    }
    document.documentElement.appendChild(host);

    ui.next.onclick = () => send({ cmd: 'next' });
    ui.prev.onclick = () => send({ cmd: 'prev' });
    ui.gear.onclick = () => send({ cmd: 'options' });
    ui.min.onclick = () => {
      prefs.collapsed = !prefs.collapsed;
      if (prefs.collapsed) setPopover(false);
      savePrefs();
      place();
      render();
    };
    ui.sayToggle.onclick = () => {
      prefs.sayCollapsed = !prefs.sayCollapsed;
      savePrefs();
      ui.sayWrap.classList.toggle('collapsed', !!prefs.sayCollapsed);
    };
    ui.list.onclick = () => setPopover(!popoverOpen);
    ui.reset.onclick = () => {
      if (!resetArmed) { // two taps, so a stray click cannot wipe progress
        resetArmed = setTimeout(() => {
          resetArmed = 0;
          ui.reset.classList.remove('armed');
          ui.reset.innerHTML = ICONS.reset;
        }, 3000);
        ui.reset.classList.add('armed');
        ui.reset.textContent = 'Sure?';
        return;
      }
      clearTimeout(resetArmed);
      resetArmed = 0;
      ui.reset.classList.remove('armed');
      ui.reset.innerHTML = ICONS.reset;
      send({ cmd: 'reset' });
    };
    drag();
  }

  function setPopover(open) {
    popoverOpen = !!open;
    if (!ui.pop) return;
    ui.list.classList.toggle('active', popoverOpen);
    ui.pop.classList.toggle('open', popoverOpen);
    if (popoverOpen) {
      renderPopover();
      const r = ui.w.getBoundingClientRect();
      const spaceAbove = r.top;
      const spaceBelow = innerHeight - r.bottom;
      ui.pop.classList.toggle('above', spaceAbove >= spaceBelow);
      ui.pop.classList.toggle('below', spaceBelow > spaceAbove);
      const curEl = ui.pop.querySelector('.pop-item.cur');
      if (curEl) curEl.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderPopover() {
    if (!ui.pop || !state) return;
    const steps = state.steps || [];
    const done = state.done || [];
    const groups = [];
    steps.forEach(s => {
      let g = groups[groups.length - 1];
      if (!g || g.page !== s.page) groups.push(g = { page: s.page || 'Steps', items: [] });
      g.items.push(s);
    });
    const doneCount = done.filter(Boolean).length;
    ui.pop.innerHTML = `<div class="pop-head"><span>Steps (${doneCount}/${steps.length})</span><span>Click to jump</span></div>` +
      groups.map(g => {
        const gDone = g.items.filter(x => done[x.idx]).length;
        return `<div class="pop-group">
          <div class="pop-gtitle"><span>${esc(g.page)}</span><span>${gDone}/${g.items.length}</span></div>
          ${g.items.map(s => {
            const isDone = !!done[s.idx];
            const isCur = s.idx === state.idx;
            return `<button class="pop-item${isDone ? ' done' : ''}${isCur ? ' cur' : ''}" data-idx="${s.idx}">
              <span class="pop-ck">${isDone ? ICONS.check : ''}</span>
              <span class="pop-num">${s.idx + 1}.</span>
              <span class="pop-t">${esc(s.title)}</span>
            </button>`;
          }).join('')}
        </div>`;
      }).join('');
    ui.pop.querySelectorAll('.pop-item').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.idx);
        setPopover(false);
        send({ cmd: 'goto', idx });
      };
    });
  }

  function drag() {
    ui.head.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      const r = ui.w.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      ui.head.setPointerCapture(e.pointerId);
      const move = ev => { prefs.x = ev.clientX - dx; prefs.y = ev.clientY - dy; place(); };
      const up = () => {
        ui.head.removeEventListener('pointermove', move);
        ui.head.removeEventListener('pointerup', up);
        savePrefs();
      };
      ui.head.addEventListener('pointermove', move);
      ui.head.addEventListener('pointerup', up);
    });
  }

  function place() {
    if (!ui.w) return;
    ui.w.classList.toggle('min', !!prefs.collapsed);
    ui.w.classList.toggle('hidden', !!prefs.hidden);
    const r = ui.w.getBoundingClientRect();
    if (prefs.x == null) { // default: bottom-right
      ui.w.style.left = 'auto';
      ui.w.style.top = 'auto';
      ui.w.style.right = '16px';
      ui.w.style.bottom = '16px';
      return;
    }
    const x = Math.min(Math.max(0, prefs.x), innerWidth - Math.min(r.width || 80, 80));
    const y = Math.min(Math.max(0, prefs.y), innerHeight - 40);
    ui.w.style.right = 'auto';
    ui.w.style.bottom = 'auto';
    ui.w.style.left = x + 'px';
    ui.w.style.top = y + 'px';
  }

  const savePrefs = () => browser.storage.local.set({ widgetPrefs: prefs }).catch(() => {});

  function render() {
    if (!state) return;
    if (!document.documentElement) { addEventListener('DOMContentLoaded', render, { once: true }); return; }
    const show = matches(state);
    if (!show) {
      if (host) { host.remove(); host = null; ui = {}; popoverOpen = false; }
      return;
    }
    if (!host) { build(); place(); }
    const v = state.view || { idx: 0, total: 0, done: 0, title: '', say: '', page: '', appLabel: '' };
    const stepDisplay = v.total ? `${Math.min(v.idx + 1, v.total)}/${v.total}` : '0/0';
    ui.count.textContent = stepDisplay;
    ui.app.textContent = v.appLabel || v.app || '';
    ui.app.style.display = ui.app.textContent ? '' : 'none';
    ui.pname.textContent = state.profileName || '';
    ui.pname.title = state.profileName || '';
    const pct = v.total ? Math.round((v.done / v.total) * 100) : 0;
    ui.bar.style.width = pct + '%';
    ui.page.textContent = v.page || '';
    ui.pct.textContent = `${v.done}/${v.total} done`;
    ui.title.textContent = v.title;

    ui.say.textContent = v.say || '';
    ui.sayWrap.classList.toggle('empty', !v.say);
    ui.sayWrap.classList.toggle('collapsed', !!prefs.sayCollapsed);

    ui.status.textContent = state.status || '';
    ui.status.className = 'status' + (state.err ? ' err' : state.busy ? ' busy' : '');

    ui.next.disabled = ui.prev.disabled = ui.reset.disabled = !!state.busy;
    if (state.busy) {
      ui.next.innerHTML = `${ICONS.spin}<span>Running…</span>`;
    } else if (v.idx >= v.total && v.total > 0) {
      ui.next.innerHTML = `${ICONS.check}<span>Completed</span>`;
    } else {
      ui.next.innerHTML = `<span>Next</span>${ICONS.next}`;
    }
    ui.min.innerHTML = prefs.collapsed ? ICONS.max : ICONS.min;
    ui.min.title = prefs.collapsed ? 'Expand' : 'Collapse';
    place();
    if (popoverOpen) renderPopover();
  }

  // Keyboard shortcuts (only when widget is active on this page and focus is not in an editable field)
  function isEditable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = (el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  addEventListener('keydown', e => {
    if (!state || !matches(state)) return;
    if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
    if (isEditable(document.activeElement)) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      send({ cmd: 'next' });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      send({ cmd: 'prev' });
    } else if (e.key.toLowerCase() === 'h' || e.code === 'KeyH') {
      e.preventDefault();
      prefs.hidden = !prefs.hidden;
      if (prefs.hidden) setPopover(false);
      savePrefs();
      place();
    }
  });

  // Load saved widget prefs (also migrate legacy `widgetPos` if present)
  browser.storage.local.get(['widgetPrefs', 'widgetPos']).then(r => {
    if (r && r.widgetPrefs) prefs = { ...prefs, ...r.widgetPrefs };
    else if (r && r.widgetPos) prefs = { ...prefs, ...r.widgetPos };
    if (host) place();
  });

  browser.runtime.sendMessage({ cmd: 'get' }).then(s => { state = s; render(); }).catch(e => console.error('demo-pilot widget', e));
  browser.storage.onChanged.addListener(ch => {
    if (ch.state) { state = ch.state.newValue; render(); }
    if (ch.widgetPrefs) { prefs = { ...prefs, ...(ch.widgetPrefs.newValue || {}) }; if (host) { place(); render(); } }
  });
  addEventListener('resize', () => host && place());
})();
