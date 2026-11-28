// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, W = P9.W;
const $ = id => document.getElementById(id);
const D = W.desk = { on: false, z: 10, n: 0, el: null, menu: null, mode: null };
const MINW = 120, MINH = 64;

function css() {
  const st = document.createElement('style');
  st.textContent = `
#desk{position:absolute;inset:0;z-index:19;background:var(--bg)}
.rwin{position:absolute;display:flex;flex-direction:column;border:1px solid var(--gd);background:var(--bg);box-shadow:0 0 10px rgba(0,255,65,.15);min-width:${MINW}px;min-height:${MINH}px}
.rwin.cur{border-color:var(--g);box-shadow:0 0 14px rgba(0,255,65,.35)}
.rwin .rtitle{font-family:'VT323',monospace;font-size:16px;line-height:1.3;padding:0 8px;color:var(--gd);border-bottom:1px solid var(--gd);white-space:pre;overflow:hidden;flex-shrink:0;user-select:none}
.rwin.cur .rtitle{color:var(--g);text-shadow:var(--glow)}
.rwin .rterm{position:relative;flex:1;min-height:0;padding:6px 10px;overflow-y:auto;overflow-x:hidden;font-family:'VT323',monospace;font-size:18px;color:var(--g);text-shadow:var(--glow);line-height:1.5;scrollbar-width:none}
.rwin #terminal{padding:6px 10px}
.rwin .rinput,.rwin #inputline{display:flex;align-items:center;padding:2px 10px 6px;font-family:'VT323',monospace;font-size:18px;color:var(--g);text-shadow:var(--glow)}
.rwin .rinput input{background:transparent;border:none;outline:none;color:var(--g);font-family:'VT323',monospace;font-size:18px;text-shadow:var(--glow);caret-color:var(--g);flex:1;min-width:0}
.rwin .rinput .rprompt{white-space:pre;flex-shrink:0}
#rmenu{position:absolute;z-index:30;background:var(--bg);border:1px solid var(--g);font-family:'VT323',monospace;font-size:18px;color:var(--g);text-shadow:var(--glow);min-width:110px}
#rmenu div{padding:1px 12px;cursor:pointer;white-space:pre}
#rmenu div:hover,#rmenu div.sel{background:var(--g);color:var(--bg);text-shadow:none}
#rsweep{position:absolute;z-index:29;border:1px dashed var(--g);pointer-events:none}
#desk.choosing,#desk.choosing .rwin{cursor:crosshair}`;
  document.head.appendChild(st);
}

function box(w, r) {
  const b = document.createElement('div');
  b.className = 'rwin';
  const t = document.createElement('div');
  t.className = 'rtitle';
  b.appendChild(t);
  w.box = b; w.title = t; w.hidden = false;
  place(w, r);
  b.addEventListener('mousedown', e => { if (!D.mode && e.button === 0) current(w, false); }, true);
  D.el.appendChild(b);
  label(w);
  return b;
}
function label(w) { if (w.title) w.title.textContent = w.id + ' ' + (w.label || ''); }
W.onlabel = label;
function place(w, r) {
  const W0 = D.el.clientWidth || 1000, H0 = D.el.clientHeight || 700;
  let [x0, y0, x1, y1] = r.map(Math.round);
  if (x1 - x0 < MINW) x1 = x0 + MINW;
  if (y1 - y0 < MINH) y1 = y0 + MINH;
  x0 = Math.max(0, Math.min(x0, W0 - MINW)); y0 = Math.max(0, Math.min(y0, H0 - MINH));
  w.rect = [x0, y0, Math.min(x1, Math.max(W0, x0 + MINW)), Math.min(y1, Math.max(H0, y0 + MINH))];
  Object.assign(w.box.style, { left: w.rect[0] + 'px', top: w.rect[1] + 'px', width: (w.rect[2] - w.rect[0]) + 'px', height: (w.rect[3] - w.rect[1]) + 'px' });
  if (w.el) w.el.T.scrollTop = w.el.T.scrollHeight;
  if (W.onplace) W.onplace();
}
function current(w, focus) {
  if (!w || !w.box) return;
  for (const x of W.wins.values()) if (x.box) x.box.classList.toggle('cur', x === w);
  w.box.style.zIndex = ++D.z;
  W.cur = w;
  if (W.onplace) W.onplace();
  if (focus !== false || document.activeElement === document.body) setTimeout(() => w.el && w.el.UI.focus(), 0);
  else if (w.el) w.el.UI.focus();
}
const visible = () => [...W.wins.values()].filter(x => x.box && !x.hidden && x.el);
function cascade() {
  const n = D.n++ % 8;
  return [40 + n * 28, 40 + n * 24, 40 + n * 28 + Math.min(560, (D.el.clientWidth || 900) * 0.6), 40 + n * 24 + Math.min(360, (D.el.clientHeight || 600) * 0.55)];
}

W.deskon = function () {
  if (D.on) return false;
  D.on = true;
  css();
  const scr = $('screen');
  D.el = document.createElement('div');
  D.el.id = 'desk';
  D.el.setAttribute('role', 'application');
  D.el.setAttribute('aria-label', 'windows');
  scr.insertBefore(D.el, $('vim'));
  const w1 = W.wins.get(1);
  const W1 = D.el.clientWidth || 1000, H1 = D.el.clientHeight || 700;
  box(w1, [8, 8, Math.round(W1 * 0.62), Math.round(H1 * 0.62)]);
  w1.box.appendChild(W.main.T); w1.box.appendChild(W.main.IL);
  current(w1);
  D.el.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (D.mode) return;
    if (e.target === D.el) menu(e.clientX, e.clientY);
  });
  D.el.addEventListener('mousedown', e => {
    if (D.menu && !D.menu.contains(e.target)) closemenu();
    if (D.mode) { e.preventDefault(); e.stopPropagation(); D.mode.down(e); }
  }, true);
  window.addEventListener('mousemove', e => { if (D.mode && D.mode.move) D.mode.move(e); });
  window.addEventListener('mouseup', e => { if (D.mode && D.mode.up) { e.preventDefault(); D.mode.up(e); } }, true);
  document.addEventListener('keydown', e => {
    if (e.altKey && e.key === '`') { e.preventDefault(); W.cyclewin(); }
    if (e.key === 'Escape' && (D.menu || D.mode)) { closemenu(); endmode(); }
  }, true);
  K.kprint('rio: windows: button 3 on the background for the menu; Alt-` for the next window');
  return true;
};
W.cyclewin = function () {
  const v = visible();
  if (!v.length) return;
  const i = v.indexOf(W.cur);
  current(v[(i + 1) % v.length]);
};

function closemenu() { if (D.menu) { D.menu.remove(); D.menu = null; } }
function endmode() { D.mode = null; D.el.classList.remove('choosing'); const s = $('rsweep'); if (s) s.remove(); }
function menu(x, y) {
  closemenu();
  const m = document.createElement('div');
  m.id = 'rmenu';
  m.setAttribute('role', 'menu');
  const r = D.el.getBoundingClientRect();
  m.style.left = (x - r.left) + 'px'; m.style.top = (y - r.top) + 'px';
  const items = ['New', 'Resize', 'Move', 'Delete', 'Hide'];
  for (const w of W.wins.values()) if (w.box && w.hidden) items.push(w.id + ' ' + (w.label || ''));
  for (const it of items) {
    const d = document.createElement('div');
    d.textContent = it; d.setAttribute('role', 'menuitem');
    d.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); closemenu(); choose(it); });
    m.appendChild(d);
  }
  D.el.appendChild(m);
  D.menu = m;
}
const at = (e, r) => [e.clientX - r.left, e.clientY - r.top];
const winat = e => { for (const w of W.wins.values()) if (w.box && !w.hidden && w.box.contains(e.target)) return w; return null; };
function sweep(done) {
  D.el.classList.add('choosing');
  const r = D.el.getBoundingClientRect();
  let p0 = null, sw = null;
  D.mode = {
    down: e => {
      p0 = at(e, r);
      sw = document.createElement('div'); sw.id = 'rsweep'; D.el.appendChild(sw);
    },
    move: e => {
      if (!p0) return;
      const p = at(e, r);
      Object.assign(sw.style, { left: Math.min(p0[0], p[0]) + 'px', top: Math.min(p0[1], p[1]) + 'px', width: Math.abs(p[0] - p0[0]) + 'px', height: Math.abs(p[1] - p0[1]) + 'px' });
    },
    up: e => {
      if (!p0) return;
      const p = at(e, r);
      endmode();
      let rr = [Math.min(p0[0], p[0]), Math.min(p0[1], p[1]), Math.max(p0[0], p[0]), Math.max(p0[1], p[1])];
      if (rr[2] - rr[0] < 16 && rr[3] - rr[1] < 16) rr = [p0[0], p0[1], p0[0] + 480, p0[1] + 300];
      done(rr);
    },
  };
}
function pick(done) {
  D.el.classList.add('choosing');
  D.mode = { down: e => { const w = winat(e); endmode(); if (w) done(w, e); } };
}
function choose(it) {
  switch (it) {
    case 'New': sweep(r => W.newdeskwin(r)); return;
    case 'Resize': pick(w => sweep(r => place(w, r))); return;
    case 'Move': pick((w, e) => {
      const r = D.el.getBoundingClientRect(), [x, y] = at(e, r), dx = x - w.rect[0], dy = y - w.rect[1];
      const wd = w.rect[2] - w.rect[0], ht = w.rect[3] - w.rect[1];
      D.el.classList.add('choosing');
      D.mode = {
        down: () => { },
        move: ev => { const [a, b] = at(ev, r); place(w, [a - dx, b - dy, a - dx + wd, b - dy + ht]); },
        up: ev => { const [a, b] = at(ev, r); place(w, [a - dx, b - dy, a - dx + wd, b - dy + ht]); endmode(); },
      };
    }); return;
    case 'Delete': pick(w => W.delwin(w)); return;
    case 'Hide': pick(w => hide(w)); return;
  }
  const id = parseInt(it, 10);
  const w = W.wins.get(id);
  if (w && w.hidden) unhide(w);
}
function hide(w) { if (W.onplace) setTimeout(W.onplace, 0); w.hidden = true; w.box.style.display = 'none'; const v = visible(); if (W.cur === w && v.length) current(v[v.length - 1]); }
function unhide(w) { w.hidden = false; w.box.style.display = ''; current(w); }

function elements(w) {
  const T = document.createElement('div');
  T.className = 'rterm'; T.setAttribute('role', 'log'); T.setAttribute('aria-label', 'window ' + w.id + ' output');
  const IL = document.createElement('div'); IL.className = 'rinput';
  const PR = document.createElement('span'); PR.className = 'rprompt';
  const UI = document.createElement('input');
  Object.assign(UI, { type: 'text', autocomplete: 'off', spellcheck: false });
  UI.setAttribute('aria-label', 'command line of window ' + w.id);
  UI.setAttribute('autocorrect', 'off'); UI.setAttribute('autocapitalize', 'off');
  IL.appendChild(PR); IL.appendChild(UI);
  w.box.appendChild(T); w.box.appendChild(IL);
  w.el = { T, IL, PR, UI };
  UI.addEventListener('keydown', W.uikey);
  W.wireterm(w);
}
W.newdeskwin = async function (r) {
  if (!D.on) throw err('wctl: not in window mode (rio -w)');
  const w = W.newwin();
  box(w, r || cascade());
  elements(w);
  current(w);
  w.render();
  const init = K.init;
  const pid = await init.rfork(P9.RFPROC | P9.RFCNAMEG | P9.RFENVG | P9.RFCFDG | P9.RFNOTEG | P9.RFNOWAIT, async cp => {
    cp.text = 'rio';
    const errs = await P9.newns(cp, P9.files['/lib/namespace'].text, { user: P9.USER, home: '/usr/' + P9.USER });
    for (const e of errs) K.kprint(e);
    const fd = await cp.open('/srv/rio.' + P9.USER, P9.ORDWR);
    await cp.mount(fd, -1, '/dev', P9.MBEFORE, String(w.id));
    await cp.close(fd);
    await cp.open('/dev/cons', P9.OREAD);
    await cp.open('/dev/cons', P9.OWRITE);
    await cp.open('/dev/cons', P9.OWRITE);
    w.noteid = cp.noteid;
    w.procs = { rc: cp };
    await cp.writeto('/dev/label', 'rc');
    try { await cp.exec('/bin/rc', ['rc', '-il']); }
    finally { setTimeout(() => W.delwin(w), 0); }
  });
  w.pid = pid;
  return w;
};
W.delwin = function (w) {
  if (!w.box) return;
  w.box.remove(); w.box = null;
  const el = w.el; w.el = null;
  if (el && el.T === W.main.T) { W.main.T.remove(); }
  if (w.noteid) K.postnotepg(w.noteid, 'hangup');
  w.eof();
  const v = visible();
  if (W.cur === w && v.length) current(v[v.length - 1]);
  if (W.onplace) W.onplace();
};

function num(a, k) { const i = a.indexOf(k); if (i < 0) return undefined; const n = Number(a[i + 1]); if (!Number.isFinite(n)) throw err('wctl: bad number for ' + k); return n; }
W.deskwctl = function (w, c) {
  if (!D.on) throw err('wctl: ' + c[0] + ' needs window mode (rio -w)');
  if (!w.box && c[0] !== 'new') throw err('wctl: window deleted');
  switch (c[0]) {
    case 'resize': {
      let r = w.rect.slice();
      if (c.includes('-r')) { const i = c.indexOf('-r'); r = c.slice(i + 1, i + 5).map(Number); if (r.length !== 4 || r.some(x => !Number.isFinite(x))) throw err('wctl: resize -r minx miny maxx maxy'); }
      const dx = num(c, '-dx'), dy = num(c, '-dy');
      if (dx !== undefined) r[2] = r[0] + dx;
      if (dy !== undefined) r[3] = r[1] + dy;
      place(w, r); return;
    }
    case 'move': {
      const x = num(c, '-minx'), y = num(c, '-miny');
      const r = w.rect.slice(), wd = r[2] - r[0], ht = r[3] - r[1];
      if (x !== undefined) { r[0] = x; r[2] = x + wd; }
      if (y !== undefined) { r[1] = y; r[3] = y + ht; }
      place(w, r); return;
    }
    case 'hide': hide(w); return;
    case 'unhide': unhide(w); return;
    case 'top': case 'current': if (w.hidden) unhide(w); else current(w); return;
    case 'delete': W.delwin(w); return;
    case 'new': W.newdeskwin(); return;
  }
  throw err(E.ctl);
};
W.deskrect = w => w.rect;
})();
