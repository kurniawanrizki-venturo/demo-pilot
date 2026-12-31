// Runs one demo step's actions on the active page, on request from background.js.
(() => {
  if (window.__demoPilotContent) return;
  window.__demoPilotContent = true;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const norm = s => (s || '').replace(/\s+/g, ' ').trim();

  const DEFAULT_SELECTORS = {
    clickable: 'button, a, [role=button], [role=link], label',
    modal: '[role=dialog], dialog[open], .modal.show',
    modalClose: '[aria-label="Close"], .modal .close, button.close',
  };

  function mergeSelectors(custom) {
    return {
      clickable: (custom && custom.clickable) || DEFAULT_SELECTORS.clickable,
      modal: (custom && custom.modal) || DEFAULT_SELECTORS.modal,
      modalClose: (custom && custom.modalClose) || DEFAULT_SELECTORS.modalClose,
    };
  }

  function topModal(sel) {
    const all = [...document.querySelectorAll(sel.modal)].filter(visible);
    return all[all.length - 1] || null;
  }

  function byText(root, matcher, clickOnly, sel) {
    const pool = [...root.querySelectorAll(clickOnly ? sel.clickable : '*')].filter(visible);
    const texts = pool.map(el => norm(el.innerText).toLowerCase());
    const want = typeof matcher === 'string' ? matcher.toLowerCase() : new RegExp(matcher.source, 'i');
    const test = typeof want === 'string' ? t => t === want : t => want.test(t);
    let hit = pool.filter((el, i) => test(texts[i]));
    if (!hit.length && typeof want === 'string') hit = pool.filter((el, i) => texts[i].includes(want));
    // deepest match wins, so we highlight the label, not the whole page
    return hit.filter(el => !hit.some(o => o !== el && el.contains(o)))[0] || null;
  }

  function find(target, { nth = 0, row, clickOnly } = {}, sel = DEFAULT_SELECTORS) {
    let root = document;
    if (row) {
      const label = byText(document, row, false, sel);
      root = (label && label.closest('tr, article, li, .card')) || null;
      if (!root) return null;
    }
    if (target.startsWith('text=') || target.startsWith('re=')) {
      const m = target.startsWith('re=') ? new RegExp(target.slice(3)) : target.slice(5);
      const modal = !row && topModal(sel);
      return (modal && byText(modal, m, clickOnly, sel)) || byText(root, m, clickOnly, sel);
    }
    const modal = !row && topModal(sel);
    const pick = r => [...r.querySelectorAll(target)].filter(el => visible(el) || el.type === 'file')[nth];
    return (modal && pick(modal)) || pick(root) || null;
  }

  async function waitFor(target, opts, timeout = 10000, sel = DEFAULT_SELECTORS) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const el = find(target, opts, sel);
      if (el && !el.disabled) return el;
      await sleep(250);
    }
    return null;
  }

  function setValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ---- fake mouse cursor: glides to each target and shows a click ripple, so viewers can follow along
  let cur = null;
  let curPos = { x: innerWidth / 2, y: innerHeight / 2 };
  function cursorEl() {
    if (cur && cur.isConnected) return cur;
    cur = document.createElement('div');
    cur.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2l15 9.5-6.6 1.4 3.9 7.4-2.9 1.5-3.9-7.4L4.6 19z" ' +
      'fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(cur.style, {
      position: 'fixed', left: '0', top: '0', zIndex: 2147483647, pointerEvents: 'none',
      transform: `translate(${curPos.x}px, ${curPos.y}px)`, transition: 'transform 0ms',
      filter: 'drop-shadow(0 2px 3px rgba(0,0,0,.35))',
    });
    document.documentElement.appendChild(cur);
    return cur;
  }

  // the element itself, or its nearest visible ancestor (hidden file inputs, sr-only fields)
  function pointOf(el) {
    let node = el;
    while (node && node !== document.body) {
      const r = node.getBoundingClientRect();
      if (r.width > 2 && r.height > 2) return { x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 };
      node = node.parentElement;
    }
    return null;
  }

  async function moveTo(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(350);
    const p = pointOf(el);
    if (!p) return;
    const c = cursorEl();
    const ms = Math.min(900, Math.max(350, Math.hypot(p.x - curPos.x, p.y - curPos.y) * 0.9));
    c.style.transition = `transform ${ms}ms cubic-bezier(.25,.8,.3,1)`;
    c.getBoundingClientRect(); // apply the transition before moving
    c.style.transform = `translate(${p.x}px, ${p.y}px)`;
    curPos = p;
    await sleep(ms + 80);
  }

  async function ripple() {
    const r = document.createElement('div');
    Object.assign(r.style, {
      position: 'fixed', left: curPos.x - 18 + 'px', top: curPos.y - 18 + 'px', width: '36px', height: '36px',
      borderRadius: '50%', border: '3px solid #f97316', background: 'rgba(249,115,22,.25)', zIndex: 2147483646,
      pointerEvents: 'none', transform: 'scale(.3)', opacity: '1', transition: 'transform 450ms ease-out, opacity 450ms ease-out',
    });
    document.documentElement.appendChild(r);
    cursorEl().style.transition = 'transform 120ms';
    cursorEl().style.transform = `translate(${curPos.x}px, ${curPos.y}px) scale(.85)`;
    r.getBoundingClientRect();
    r.style.transform = 'scale(1.4)';
    r.style.opacity = '0';
    await sleep(140);
    cursorEl().style.transform = `translate(${curPos.x}px, ${curPos.y}px)`;
    setTimeout(() => r.remove(), 500);
    await sleep(120);
  }

  async function typeSlowly(el, value) {
    // short values are typed key by key; long ones (CSV, paragraphs) appear in a few chunks
    const step = Math.max(1, Math.ceil(value.length / 40));
    for (let i = step; i < value.length; i += step) { setValue(el, value.slice(0, i)); await sleep(35); }
    setValue(el, value);
  }

  let marks = [];
  function clearMarks() { marks.forEach(m => m()); marks = []; }
  function highlight(el, label) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const old = el.style.cssText;
    el.style.outline = '3px solid #f97316';
    el.style.outlineOffset = '4px';
    el.style.borderRadius = el.style.borderRadius || '6px';
    const tag = document.createElement('div');
    tag.textContent = label || '';
    Object.assign(tag.style, {
      position: 'fixed', zIndex: 2147483647, background: '#f97316', color: '#fff',
      font: '600 13px system-ui', padding: '4px 10px', borderRadius: '6px', pointerEvents: 'none',
    });
    const place = () => {
      const r = el.getBoundingClientRect();
      tag.style.top = Math.max(4, r.top - 30) + 'px';
      tag.style.left = Math.max(4, r.left) + 'px';
    };
    if (label) { document.body.appendChild(tag); place(); setTimeout(place, 500); }
    marks.push(() => { el.style.cssText = old; tag.remove(); });
  }

  async function run(actions, vars, customSelectors) {
    clearMarks();
    const sel = mergeSelectors(customSelectors);
    const fill = s => typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : s;
    const log = [];
    for (const a of actions) {
      if (a.do === 'sleep') { await sleep(a.ms); continue; }
      const t = fill(a.t);
      const opts = { nth: a.nth || 0, row: fill(a.row), clickOnly: a.do === 'click' || a.do === 'press' };
      const el = await waitFor(t, opts, a.timeout || (a.optional ? 3000 : 10000), sel);
      if (!el) {
        if (a.optional) { log.push(`skip (optional): ${a.do} ${t}`); continue; }
        return { ok: false, error: `Not found / disabled: ${a.do} ${t}`, log };
      }
      if (a.do === 'wait') continue;
      if (a.do === 'hl') { await moveTo(el); highlight(el, fill(a.label)); continue; }
      await moveTo(el);
      if (a.do !== 'upload') await ripple();
      if (a.do === 'click') el.click();
      // press: full mouse sequence, for widgets that open on mousedown (custom selects/dropdowns)
      else if (a.do === 'press') {
        for (const type of ['mousedown', 'mouseup']) {
          el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        }
        el.click();
      } else if (a.do === 'type') {
        el.focus();
        await typeSlowly(el, fill(a.value));
      } else if (a.do === 'enter') {
        el.focus();
        await typeSlowly(el, fill(a.value));
        for (const type of ['keydown', 'keyup']) {
          el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
        }
      } else if (a.do === 'upload') {
        await ripple();
        const dt = new DataTransfer();
        dt.items.add(new File([fill(a.csv)], a.name || 'data.csv', { type: 'text/csv' }));
        el.files = dt.files;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      log.push(`${a.do} ${t}`);
      await sleep(400);
    }
    return { ok: true, log };
  }

  // Open a page the way a person would: click its link in the app navigation (SPA route, no reload).
  async function nav(path, navCfg) {
    clearMarks();
    if (location.pathname === path) return { ok: true };
    const rawSelectors = navCfg && Array.isArray(navCfg.selectors) && navCfg.selectors.length
      ? navCfg.selectors
      : ['a'];
    const sel = rawSelectors
      .map(s => (s.includes('{path}') ? s.replace(/\{path\}/g, path) : `${s}[href="${path}"]`))
      .join(', ');

    const findLink = async tries => {
      for (let i = 0; i < tries; i++) {
        const l = [...document.querySelectorAll(sel)].find(visible);
        if (l) return l;
        await sleep(250);
      }
      return null;
    };

    // the navigation may still be rendering right after a login or reload: poll up to 10s
    let link = await findLink(40);

    // Optional group-expansion fallback for chained/grouped sidebars configured by the profile
    const groupSelectors = navCfg && Array.isArray(navCfg.groupSelectors) ? navCfg.groupSelectors : [];
    if (!link && groupSelectors.length) {
      const seg = '/' + path.split('/')[1];
      const groupSel = groupSelectors.join(', ');
      const groupLink = [...document.querySelectorAll(groupSel)]
        .find(a => visible(a) && (a.getAttribute('href') || '').startsWith(seg + '/'));
      if (groupLink) {
        await moveTo(groupLink);
        await ripple();
        groupLink.click();
        await sleep(1200);
        link = await findLink(20);
      }
    }

    if (!link) return { ok: false, error: `Navigation link for ${path} not found` };
    await moveTo(link);
    highlight(link, '');
    await sleep(400);
    await ripple();
    clearMarks();
    link.click();
    const end = Date.now() + 10000;
    while (location.pathname !== path && Date.now() < end) await sleep(150);
    if (location.pathname !== path) return { ok: false, error: `Did not navigate to ${path}` };
    await sleep(800);
    window.scrollTo({ top: 0 });
    return { ok: true };
  }

  async function handleMessage(msg) {
    if (msg.type === 'ping') return Promise.resolve({ path: location.pathname, origin: location.origin });
    if (msg.type === 'nav') return nav(msg.path, msg.nav).catch(e => ({ ok: false, error: String(e) }));
    if (msg.type === 'run') return run(msg.actions, msg.vars, msg.selectors).catch(e => ({ ok: false, error: String(e) }));
    if (msg.type === 'clear') { clearMarks(); return Promise.resolve(true); }
  }

  browser.runtime.onMessage.addListener((msg, sender, respond) => {
    handleMessage(msg).then(respond, e => respond({ ok: false, error: String(e) }));
    return true;
  });
})();
