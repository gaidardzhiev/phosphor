// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;
const $ = id => document.getElementById(id);
const T = $('terminal'), IL = $('inputline'), PR = $('prompt'), UI = $('userinput');
const VWRAP = $('vim'), VT = $('vtext'), VKB = $('vkb'), VSTAT = $('vstat');
const W = P9.W = {};

const GR = $('grain'), GC = GR.getContext('2d');
let gseed = (Math.random() * 0xffffffff) >>> 0 || 1, gimg = null;
const GFRAMES = 8, GT = 256;
let gtiles = [], gsize = '';
function drawGrain() {
  if (document.hidden) return;
  const w = window.innerWidth, h = window.innerHeight;
  if (gsize !== w + 'x' + h) { gsize = w + 'x' + h; GR.width = w; GR.height = h; }
  if (gtiles.length < GFRAMES) {
    const c = document.createElement('canvas');
    c.width = GT; c.height = GT;
    const g = c.getContext('2d');
    gimg = gimg || g.createImageData(GT, GT);
    const px = new Uint32Array(gimg.data.buffer);
    let x = gseed;
    for (let i = 0; i < px.length; i++) {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      px[i] = 0x0c000000 | ((x & 0xff) << 8);
    }
    gseed = x >>> 0;
    g.putImageData(gimg, 0, 0);
    gtiles.push(GC.createPattern(c, 'repeat'));
  }
  gseed ^= gseed << 13; gseed ^= gseed >>> 17; gseed ^= gseed << 5; gseed >>>= 0;
  const pat = gtiles[gseed % gtiles.length];
  const dx = (gseed >>> 8) % GT, dy = (gseed >>> 16) % GT;
  GC.clearRect(0, 0, w, h);
  GC.save(); GC.translate(-dx, -dy); GC.fillStyle = pat; GC.fillRect(0, 0, w + GT, h + GT); GC.restore();
}
drawGrain(); setInterval(drawGrain, 120); window.addEventListener('resize', drawGrain);

W.println = function (txt, cls) {
  return new Promise(r => {
    const d = document.createElement('div');
    d.className = 'line nl' + (cls ? ' ' + cls : '');
    d.textContent = txt === undefined ? '' : txt;
    T.appendChild(d); T.scrollTop = T.scrollHeight;
    setTimeout(r, 0);
  });
};
W.typewrite = function (txt, cls, speed) {
  return new Promise(r => {
    const d = document.createElement('div');
    d.className = 'line' + (cls ? ' ' + cls : '');
    T.appendChild(d); T.scrollTop = T.scrollHeight;
    let i = 0;
    (function tick() { if (i < txt.length) { d.textContent = txt.slice(0, ++i); T.scrollTop = T.scrollHeight; setTimeout(tick, speed || 45); } else r(); })();
  });
};
W.clear = () => { T.textContent = ''; };
function charW(el) {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
  probe.textContent = 'M'.repeat(50); el.appendChild(probe);
  const w = probe.getBoundingClientRect().width / 50 || 10;
  el.removeChild(probe); return w;
}
W.charW = charW;

const KF = 0xF000;
const KEYS = {
  ArrowUp: KF | 0x0E, ArrowDown: 0x80, ArrowLeft: KF | 0x11, ArrowRight: KF | 0x12,
  Home: KF | 0x0D, End: KF | 0x18, PageUp: KF | 0x0F, PageDown: KF | 0x13, Insert: KF | 0x14,
  Delete: 0x7F, Escape: 0x1B, Backspace: 0x08, Tab: 0x09, Enter: 0x0A,
};
P9.KEYS = KEYS;
function keyrune(e) {
  const k = e.key;
  if (e.ctrlKey && !e.altKey && k.length === 1) {
    const c = k.toLowerCase().charCodeAt(0);
    if (c >= 0x61 && c <= 0x7a) return String.fromCharCode(c & 0x1f);
    if (k === '[') return '\x1b';
    if (k === ' ') return '\x00';
    return null;
  }
  if (KEYS[k] !== undefined) return String.fromCharCode(KEYS[k]);
  if (/^F\d+$/.test(k)) return String.fromCharCode(KF | +k.slice(1));
  if (k.length === 1 || [...k].length === 1) return k;
  return null;
}

class Win {
  constructor(id) {
    this.id = id;
    this.label = 'rc';
    this.lines = [];
    this.partial = '';
    this.dirty = 0;
    this.scrollback = 5000;
    this.cooked = [];
    this.raw = [];
    this.rawcount = 0;
    this.hold = false;
    this.readers = [];
    this.mouseq = []; this.mousewait = []; this.mouseopen = 0;
    this.kbdq = []; this.kbdwait = []; this.kbdopen = 0;
    this.frame = null;
    this.frameopen = 0;
    this.noteid = 0;
    this.hist = [];
    this.hidx = -1; this.htmp = '';
    this.autoscroll = true;
    this.cursor = 'block';
    this.procs = null;
    this.el = null;
  }
  write(s) {
    s = s.replace(/\r\n/g, '\n');
    if (s.includes('\x07')) { s = s.replace(/\x07/g, ''); W.bell(this); }
    let i;
    while ((i = s.indexOf('\b')) >= 0) {
      const before = s.slice(0, i);
      if (before.length) s = before.slice(0, -1) + s.slice(i + 1);
      else { this.partial = this.partial.slice(0, -1); s = s.slice(1); }
    }
    const parts = s.split('\n');
    if (parts.length === 1) { this.partial += parts[0]; this.schedule(); return; }
    parts[0] = this.partial + parts[0];
    this.partial = parts.pop();
    for (const l of parts) this.lines.push(l);
    this.dirty += parts.length;
    if (this.lines.length > this.scrollback * 2) { this.lines.splice(0, this.lines.length - this.scrollback); }
    this.schedule();
  }
  schedule() {
    if (this.sched) return;
    this.sched = true;
    const go = () => { this.sched = false; this.render(); };
    if (document.hidden || W.testmode) setTimeout(go, 0); else requestAnimationFrame(go);
  }
  render() {
    if (!this.el) return;
    const T = this.el.T, PR = this.el.PR;
    const n = Math.min(this.dirty, this.scrollback, this.lines.length);
    if (n > 0) {
      const frag = document.createDocumentFragment();
      const L = this.lines;
      for (let i = L.length - n; i < L.length; i++) {
        const d = document.createElement('div');
        d.className = 'line nl';
        d.textContent = L[i];
        frag.appendChild(d);
      }
      T.appendChild(frag);
      let extra = T.childElementCount - this.scrollback;
      while (extra-- > 0) T.removeChild(T.firstChild);
    }
    this.dirty = 0;
    PR.textContent = this.partial;
    if (this.partial && W.firstprompt === undefined) { W.firstprompt = performance.now(); if (W.afterprompt) setTimeout(W.afterprompt, 30); }
    if (this.autoscroll) T.scrollTop = T.scrollHeight;
    if (W.live && this === W.cur) W.live(n > 0 ? this.lines.slice(-Math.min(n, 20)).join('\n') : '');
  }
  text() { return this.lines.join('\n') + (this.lines.length ? '\n' : '') + this.partial; }
  wake() { const r = this.readers.splice(0); for (const f of r) f(); }
  typeline(line) {
    this.write(line + '\n');
    if (line.trim() && this.hist[this.hist.length - 1] !== line.trim()) {
      this.hist.push(line.trim());
      if (this.hist.length > 500) this.hist.shift();
      W.savehist(this);
    }
    this.cooked.push(line + '\n');
    if (!this.hold) this.wake();
  }
  eof() { this.cooked.push(null); this.wake(); }
  rawkey(s) {
    if (this.kbdopen) { this.kbdq.push('c ' + s + '\n'); K.wakeup(this.kbdwait); }
    this.raw.push(s); this.wake();
  }
  async readcons(n, signal) {
    for (;;) {
      if (this.rawcount > 0 || this.frameopen) {
        if (this.cooked.length) {
          const l = this.cooked.shift();
          if (l !== null) this.raw.unshift(l);
        }
        if (this.raw.length) {
          let s = this.raw.join(''); this.raw = [];
          let b = P9.utf8(s);
          if (b.length > n) {
            let cut = n; while (cut > 0 && (b[cut] & 0xC0) === 0x80) cut--;
            this.raw.unshift(P9.str(b.subarray(cut))); b = b.subarray(0, cut);
          }
          return b;
        }
      } else if (this.cooked.length && !this.hold) {
        const l = this.cooked[0];
        if (l === null) { this.cooked.shift(); return P9.EMPTY; }
        const b = P9.utf8(l);
        if (b.length <= n) { this.cooked.shift(); return b; }
        let cut = n; while (cut > 0 && (b[cut] & 0xC0) === 0x80) cut--;
        this.cooked[0] = P9.str(b.subarray(cut));
        return b.subarray(0, cut);
      }
      await K.sleepon(this.readers, signal);
    }
  }
  interrupt() {
    this.cooked = []; this.raw = [];
    if (this.noteid) K.postnotepg(this.noteid, 'interrupt');
  }
  size() {
    const box = this.frameopen ? VT : (this.el ? this.el.T : T);
    const cw = charW(box);
    const cs = getComputedStyle(box);
    const lh = parseFloat(cs.lineHeight) || 27;
    const w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    return { cols: Math.max(10, Math.floor(w / cw)), rows: Math.max(1, Math.floor(h / lh)), w: box.clientWidth, h: box.clientHeight, cw, lh, pl: parseFloat(cs.paddingLeft) || 0, pt: parseFloat(cs.paddingTop) || 0 };
  }
}
W.Win = Win;
W.snarf = '';
W.bell = function (w) {
  W.bells = (W.bells || 0) + 1;
  if (w !== W.cur) return;
  const sc = $('screen');
  sc.classList.remove('bell'); void sc.offsetWidth; sc.classList.add('bell');
  setTimeout(() => sc.classList.remove('bell'), 160);
  if (P9.tone) P9.tone(880, 0.07);
};
W.live = function (text) {
  const L = $('live');
  if (!L || !text) return;
  const d = document.createElement('div');
  d.textContent = text;
  L.appendChild(d);
  while (L.childElementCount > 20) L.removeChild(L.firstChild);
};
W.wins = new Map();
W.cur = null;
W.nextid = 1;
W.newwin = function () {
  const w = new Win(W.nextid++);
  W.wins.set(w.id, w);
  if (!W.cur) { W.cur = w; w.el = W.main; }
  try { const h = JSON.parse(localStorage.getItem('sh_hist') || '[]'); if (Array.isArray(h)) w.hist = h.filter(x => typeof x === 'string').slice(-500); } catch (e) { }
  return w;
};
W.savehist = function (w) { if (W.testmode) return; try { localStorage.setItem('sh_hist', JSON.stringify(w.hist.slice(-200))); } catch (e) { } };

function frameopen(w) {
  if (w.frameopen++ === 0) {
    w.frame = { rows: [], attrs: [] };
    const E = w.el || W.main;
    E.IL.style.display = 'none'; E.T.style.visibility = 'hidden';
    VWRAP.style.display = 'flex';
    VSTAT.style.display = 'none';
    $('vcmd').style.display = 'none';
    VKB.value = ''; VKB.focus(); vt0 = performance.now();
    framerender(w);
  }
}
function frameclose(w) {
  if (--w.frameopen > 0) return;
  w.frame = null;
  const E = w.el || W.main;
  VWRAP.style.display = 'none'; E.T.style.visibility = '';
  E.IL.style.display = 'flex'; E.UI.focus();
  E.T.scrollTop = E.T.scrollHeight;
  w.raw = [];
}
function framerender(w) {
  const F = w.frame; if (!F || w !== W.cur) return;
  const { rows } = w.size();
  const frag = document.createDocumentFragment();
  for (let r = 0; r < rows; r++) {
    const d = document.createElement('div'); d.className = 'vl';
    const text = F.rows[r] || '';
    const all = F.attrs[r] || [];
    for (const a of all) if (a.whole) d.className += ' ' + ({ rev: 'vstatrow', tag: 'vtagrow', tagdirty: 'vtagrow vtagdirty' }[a.style] || '');
    const at = all.filter(a => !a.whole).sort((a, b) => a.c - b.c);
    let pos = 0;
    for (const a of at) {
      if (a.c > pos) d.appendChild(document.createTextNode(text.slice(pos, a.c)));
      const s = document.createElement('span');
      s.className = { rev: 'vcur', bar: 'vcur ins', dim: 'vnr', bright: 'bright', tilde: 'vtil' }[a.style] || '';
      const seg = text.slice(Math.max(a.c, pos), a.c + a.n);
      s.textContent = seg.length ? seg : ' ';
      d.appendChild(s);
      pos = Math.max(pos, a.c + a.n);
    }
    if (pos < text.length) d.appendChild(document.createTextNode(text.slice(pos)));
    frag.appendChild(d);
  }
  VT.replaceChildren(frag);
}
function framecmd(w, s) {
  const F = w.frame;
  for (const line of s.split('\n')) {
    if (!line) continue;
    const sp = line.indexOf(' ');
    const op = sp < 0 ? line : line.slice(0, sp), rest = sp < 0 ? '' : line.slice(sp + 1);
    if (op === 'clear') { F.rows = []; F.attrs = []; continue; }
    if (op === 'line') {
      const m = /^(\d+) ?(.*)$/.exec(rest); if (!m) throw err(E.ctl);
      const r = +m[1]; if (r > 1000) throw err(E.badarg);
      F.rows[r] = m[2].replace(/\\(n|\\)/g, (x, c) => c === 'n' ? '\n' : '\\');
      F.attrs[r] = [];
      continue;
    }
    if (op === 'attr') {
      const a = rest.split(' ');
      const r = +a[0], c = +a[1], n = +a[2], st = a[3] || 'rev';
      if ([r, c, n].some(x => isNaN(x) || x < 0 || x > 100000)) throw err(E.badarg);
      (F.attrs[r] = F.attrs[r] || []).push({ c, n, style: st, whole: a[4] === 'row' });
      continue;
    }
    throw err(E.ctl);
  }
  framerender(w);
}

const WFILES = ['bell', 'cons', 'consctl', 'cursor', 'draw', 'frame', 'history', 'kbd', 'label', 'mouse', 'screen', 'snarf', 'text', 'wctl', 'winid', 'winname', 'wsys'];
class WSrv extends P9.Srv {
  constructor() { super('wsys', 'M'); this.isws = true; }
  q(winid, fi, dir) { return P9.qid(dir ? P9.QTDIR : 0, 0, (winid << 8) | fi); }
  async attach(uname, aname) {
    let w = null;
    if (aname === 'new') w = W.newwin();
    else if (/^\d+$/.test(aname)) { w = W.wins.get(+aname); if (!w) throw err('unknown window'); }
    else if (aname !== '') throw err('bad window spec');
    if (w) return { kind: 'win', win: w, file: null, home: w, qid: this.q(w.id, 0, true) };
    return { kind: 'wsys', win: null, file: null, home: null, qid: this.q(0, 1, true) };
  }
  async walk1(f, name) {
    const st = (kind, win, file) => ({ kind, win, file, home: f.home, qid: this.q(win ? win.id : 0, kind === 'wsys' ? 1 : kind === 'win' ? 0 : WFILES.indexOf(file) + 2, kind !== 'file') });
    if (f.kind === 'file') throw err(E.notdir);
    if (name === '..') {
      if (f.kind === 'wsys') return f.home ? st('win', f.home, null) : st('wsys', null, null);
      return f.win === f.home ? st('win', f.win, null) : st('wsys', null, null);
    }
    if (f.kind === 'wsys') {
      const w = /^\d+$/.test(name) && W.wins.get(+name);
      if (!w) throw err(E.noent);
      return st('win', w, null);
    }
    if (name === 'wsys') return st('wsys', null, null);
    if (!WFILES.includes(name)) throw err(E.noent);
    return st('file', f.win, name);
  }
  dir(f, w, file) {
    const isdir = file === null;
    const i = file ? WFILES.indexOf(file) + 2 : (w ? 0 : 1);
    const name = file || (w ? String(w.id) : 'wsys');
    const mode = isdir ? P9.DMDIR | 0o555 : { bell: 0o220, draw: 0o660, screen: 0o440, snarf: 0o660, cons: 0o660, consctl: 0o220, cursor: 0o660, frame: 0o660, history: 0o440, kbd: 0o440, label: 0o660, mouse: 0o660, text: 0o440, wctl: 0o660, winid: 0o440, winname: 0o440 }[file];
    return { type: 77, dev: this.dev, qid: this.q(w ? w.id : 0, i, isdir), mode, atime: P9.sec(), mtime: P9.sec(), length: 0, name, uid: P9.USER, gid: P9.USER, muid: P9.USER };
  }
  async stat(f) { return f.kind === 'wsys' ? this.dir(f, null, null) : this.dir(f, f.win, f.file); }
  async open(f, mode) {
    const w = f.win, fl = f.file;
    if (!fl) return;
    if (fl === 'consctl') { f.raw = 0; }
    if (fl === 'frame') { frameopen(w); f.framed = true; }
    if (fl === 'mouse') { w.mouseopen++; f.counted = true; }
    if (fl === 'kbd') { w.kbdopen++; f.counted = true; }
    if (fl === 'text') f.aux = P9.utf8(w.text());
    if (fl === 'draw') W.draw.open(w, f);
    if (fl === 'screen') f.aux = W.draw.screen(w);
    if (fl === 'snarf') { f.aux = P9.utf8(W.snarf); f.snarfw = []; }
    if (fl === 'history') f.aux = P9.utf8(w.hist.map(l => l + '\n').join(''));
    if (fl === 'wctl') { const s = w.size(); const r = W.desk && W.desk.on && w.rect ? w.rect : [0, 0, s.w, s.h]; f.aux = P9.utf8(r.map(x => String(x).padStart(11)).join(' ') + ' ' + (w === W.cur ? 'current' : 'notcurrent') + ' ' + (w.hidden ? 'hidden' : 'visible') + ' ' + s.cols + ' ' + s.rows + '\n'); }
  }
  async clunk(f) {
    const w = f.win;
    if (f.file === 'consctl' && f.raw) { w.rawcount -= f.raw; if (w.rawcount <= 0) { w.rawcount = 0; } }
    if (f.framed) frameclose(w);
    if (f.counted && f.file === 'mouse') w.mouseopen--;
    if (f.counted && f.file === 'kbd') w.kbdopen--;
    if (f.snarfw && f.snarfw.length) W.snarf = P9.str(P9.concat(f.snarfw));
  }
  async read(f, off, n, signal) {
    const w = f.win;
    if (f.kind === 'wsys') return this.dirread(f, off, n, () => [...W.wins.values()].map(x => this.dir(f, x, null)));
    if (f.kind === 'win') return this.dirread(f, off, n, () => WFILES.map(x => x === 'wsys' ? this.dir(f, null, null) : this.dir(f, w, x)));
    switch (f.file) {
      case 'cons': return w.readcons(n, signal);
      case 'label': return P9.readbytes(w.label, off, n);
      case 'winid': return P9.readbytes(String(w.id).padStart(11) + ' ', off, n);
      case 'winname': return P9.readbytes('window.' + w.id, off, n);
      case 'text': case 'wctl': case 'history': case 'screen': case 'snarf': return P9.readbytes(f.aux, off, n);
      case 'draw': return P9.readbytes(W.draw.size(w, f), off, n);
      case 'cursor': return P9.readbytes(w.cursor + '\n', off, n);
      case 'frame': { const s = w.size(); return P9.readbytes([s.cols, s.rows, s.cw.toFixed(3), s.lh.toFixed(3), s.pl, s.pt].join(' ') + '\n', off, n); }
      case 'mouse': {
        while (!w.mouseq.length) await K.sleepon(w.mousewait, signal);
        return P9.utf8(w.mouseq.shift()).subarray(0, n);
      }
      case 'kbd': {
        while (!w.kbdq.length) await K.sleepon(w.kbdwait, signal);
        return P9.utf8(w.kbdq.shift()).subarray(0, n);
      }
    }
    throw err(E.perm);
  }
  async write(f, off, data) {
    const w = f.win;
    const s = P9.str(data);
    switch (f.file) {
      case 'cons': w.write(s); return data.length;
      case 'bell': W.bell(w); return data.length;
      case 'draw': W.draw.write(w, f, s); return data.length;
      case 'snarf': if (f.snarfw.length > 4096) throw err('snarf: too big'); f.snarfw.push(data.slice()); return data.length;
      case 'label': w.label = s.replace(/\n$/, ''); if (w.id === 1 && !W.testmode) document.title = w.label; if (W.onlabel) W.onlabel(w); return data.length;
      case 'consctl':
        for (const c of s.split(/\s+/).filter(Boolean)) {
          if (c === 'rawon') { f.raw++; w.rawcount++; }
          else if (c === 'rawoff') { if (f.raw) { f.raw--; w.rawcount--; } }
          else if (c === 'holdon') w.hold = true;
          else if (c === 'holdoff') { w.hold = false; w.wake(); }
          else if (/^scrollback=?\d+$/.test(c) || c === 'scrollback') { }
          else throw err(E.ctl);
        }
        { const m = /scrollback[ =](\d+)/.exec(s); if (m) w.scrollback = Math.max(100, Math.min(100000, +m[1])); }
        return data.length;
      case 'cursor': {
        const c = s.trim();
        if (!['block', 'bar', 'underline', 'off'].includes(c)) throw err(E.ctl);
        w.cursor = c; W.setcursor(c); return data.length;
      }
      case 'frame': if (!w.frame) throw err(E.hungup); framecmd(w, s); return data.length;
      case 'wctl': {
        const c = s.trim().split(/\s+/);
        if (c[0] === 'scroll') w.autoscroll = true;
        else if (c[0] === 'noscroll') w.autoscroll = false;
        else if (W.desk && W.desk.on && ['resize', 'move', 'hide', 'unhide', 'top', 'current', 'delete', 'new'].includes(c[0])) W.deskwctl(w, c);
        else if (c[0] === 'current' || c[0] === 'top') { }
        else if (['resize', 'move', 'hide', 'unhide', 'delete', 'new'].includes(c[0])) throw err('wctl: ' + c[0] + ' needs window mode (rio -w)');
        else if (c[0] === 'clear') { w.lines = []; w.dirty = 0; if (w.el) w.el.T.textContent = ''; w.render(); }
        else throw err(E.ctl);
        return data.length;
      }
    }
    throw err(E.perm);
  }
}
W.WSrv = WSrv;

K.screen = {
  writecons(data) { const w = W.cur; if (w) w.write(P9.str(data)); else W.println(P9.str(data).replace(/\n$/, '')); },
};

W.setcursor = function (c) {
  const cur = $('cursor');
  cur.style.display = c === 'off' ? 'none' : '';
  cur.style.width = c === 'bar' ? '2px' : '10px';
  cur.style.height = c === 'underline' ? '3px' : '18px';
};
async function complete(w) {
  const UI = w.el.UI;
  const val = UI.value;
  const m = /(\S*)$/.exec(val.slice(0, UI.selectionStart === null ? val.length : UI.selectionStart));
  const word = m[1];
  const first = !/\S\s/.test(val.slice(0, val.length - word.length) + ' ') || /(^|[|;&{(`]\s*)$/.test(val.slice(0, val.length - word.length));
  const dirpart = word.includes('/') ? word.slice(0, word.lastIndexOf('/') + 1) : '';
  const stem = word.slice(dirpart.length);
  const shell = w.procs && w.procs.rc;
  if (!shell || shell.state === 'Moribund') return;
  const h = K.helper(shell);
  let names = [];
  try {
    const dirs = dirpart ? [dirpart] : first ? ['/bin'] : ['.'];
    for (const d of dirs) {
      let fd;
      try { fd = await h.open(d, P9.OREAD); } catch (e) { continue; }
      try {
        for (;;) {
          const b = await h.read(fd, 65536);
          if (!b.length) break;
          for (const dd of P9.unpackdirs(b)) if (dd.name.startsWith(stem)) names.push(dd.name + (dd.mode & P9.DMDIR ? '/' : ''));
        }
      } finally { await h.close(fd); }
    }
  } finally { K.helperdone(h); }
  names = [...new Set(names)].sort();
  if (!names.length) return;
  let common = names[0];
  for (const n of names) while (!n.startsWith(common)) common = common.slice(0, -1);
  if (names.length === 1 && !common.endsWith('/')) common += ' ';
  if (common.length > stem.length) { UI.value = val.slice(0, val.length - stem.length) + common; return; }
  if (names.length > 1) {
    w.write(w.partial ? '' : '');
    const save = w.partial;
    w.partial = '';
    w.write(save + UI.value + '\n' + names.join('  ') + '\n' + save);
  }
}
function uikey(e) {
  const w = W.byinput(e.target) || W.cur; if (!w || !w.el) return;
  const UI = w.el.UI, T = w.el.T;
  if (w.rawcount > 0 && !w.frameopen) {
    const r = keyrune(e);
    if (r !== null && !e.metaKey) { e.preventDefault(); w.rawkey(r); }
    return;
  }
  if (e.key === 'Tab') { e.preventDefault(); complete(w); return; }
  if (e.key === 'Enter') { e.preventDefault(); const v = UI.value; UI.value = ''; w.hidx = -1; w.htmp = ''; w.typeline(v); return; }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (w.hidx === -1) { w.htmp = UI.value; w.hidx = w.hist.length - 1; } else if (w.hidx > 0) w.hidx--;
    if (w.hist[w.hidx] !== undefined) UI.value = w.hist[w.hidx];
    return;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (w.hidx === -1) return;
    w.hidx++;
    UI.value = w.hidx >= w.hist.length ? w.htmp : w.hist[w.hidx];
    if (w.hidx >= w.hist.length) w.hidx = -1;
    return;
  }
  if (e.ctrlKey && e.key === 'l') { e.preventDefault(); w.lines = []; w.dirty = 0; T.textContent = ''; w.render(); return; }
  if (e.ctrlKey && e.key === 'c') { e.preventDefault(); const v = UI.value; UI.value = ''; w.write(v + '^C\n'); w.interrupt(); return; }
  if (e.ctrlKey && e.key === 'd') { if (UI.value === '') { e.preventDefault(); w.eof(); } return; }
  if (e.ctrlKey && e.key === 'u') { e.preventDefault(); UI.value = ''; return; }
}
let vt0 = 0;
function vkbkey(e) {
  const w = W.cur; if (!w || !w.frameopen) return;
  if (e.key === 'Unidentified' || e.key === 'Process' || e.isComposing) return;
  if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph'].includes(e.key) || e.metaKey) return;
  const r = keyrune(e);
  if (r === null) return;
  e.preventDefault();
  w.rawkey(r);
}
function keyrow() {
  const KR = $('keyrow');
  if (!KR) return;
  let ctrl = false;
  const latch = on => { ctrl = on; const b = KR.querySelector('[data-k=Ctrl]'); if (b) b.classList.toggle('on', on); };
  const target = () => (W.cur && W.cur.frameopen ? VKB : (W.cur && W.cur.el ? W.cur.el.UI : UI));
  const press = (key, ctrlKey) => {
    const t = target();
    const handled = !t.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
    if (handled || key.length !== 1 || ctrlKey) return;
    if (t !== VKB) t.setRangeText(key, t.selectionStart, t.selectionEnd, 'end');
    else if (W.cur) W.cur.rawkey(key);
  };
  W.keyrow = { press, latch, get ctrl() { return ctrl; } };
  KR.addEventListener('pointerdown', e => e.preventDefault());
  KR.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (b.dataset.k === 'Ctrl') { latch(!ctrl); return; }
    const c = ctrl; latch(false);
    press(b.dataset.k || b.dataset.c, c);
    target().focus({ preventScroll: true });
  });
  const typed = e => {
    if (!ctrl || !e.data) return;
    e.preventDefault(); latch(false);
    press(e.data.slice(-1).toLowerCase(), true);
  };
  UI.addEventListener('beforeinput', typed);
  VKB.addEventListener('beforeinput', typed);
}
W.wire = function () {
  if (W.wired) return;
  W.wired = true;
  UI.addEventListener('keydown', uikey);
  VKB.addEventListener('keydown', vkbkey);
  VKB.addEventListener('input', () => {
    const d = VKB.value; VKB.value = '';
    const w = W.cur; if (!w || !w.frameopen || performance.now() - vt0 < 120) return;
    for (const ch of d) w.rawkey(ch === '\n' ? '\n' : ch);
  });
  keyrow();
  const esc = $('vesc');
  if (esc) esc.addEventListener('click', e => { e.preventDefault(); const w = W.cur; if (w) w.rawkey('\x1b'); VKB.focus(); });
  const refocus = () => { const w = W.cur; if (w && w.frameopen) VKB.focus(); else if (!window.getSelection().toString()) (w && w.el ? w.el.UI : UI).focus(); };
  document.addEventListener('click', refocus);
  document.addEventListener('touchend', refocus, { passive: true });
  const mouse = (e, b) => {
    const w = W.cur; if (!w || !w.mouseopen) return;
    const r = (w.frameopen ? VT : T).getBoundingClientRect();
    w.mouseq.push('m' + [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top), b, Math.round(e.timeStamp)].map(x => String(x).padStart(11)).join(' ') + ' ');
    if (w.mouseq.length > 256) w.mouseq.shift();
    K.wakeup(w.mousewait);
  };
  const grabbed = () => { const w = W.cur; return w && w.mouseopen && w.frameopen; };
  const PB = [1, 2, 4];
  const pb = bs => (bs & 1 ? 1 : 0) | (bs & 4 ? 2 : 0) | (bs & 2 ? 4 : 0);
  document.addEventListener('mousedown', e => { if (grabbed()) e.preventDefault(); mouse(e, PB[e.button] || 0); });
  document.addEventListener('mouseup', e => { if (grabbed()) e.preventDefault(); mouse(e, pb(e.buttons)); });
  document.addEventListener('mousemove', e => { if (e.buttons) mouse(e, pb(e.buttons)); });
  document.addEventListener('contextmenu', e => { if (grabbed()) e.preventDefault(); });
  W.wireterm(W.wins.get(1) || { el: W.main });
  document.addEventListener('wheel', e => { if (!grabbed()) return; e.preventDefault(); mouse(e, e.deltaY < 0 ? 8 : 16); mouse(e, 0); }, { passive: false });
  window.addEventListener('resize', () => { const w = W.cur; if (w && w.frameopen) { framerender(w); w.rawkey(String.fromCharCode(KF | 0x7E)); } });
  document.addEventListener('keydown', e => {
    const w = W.cur;
    if (!w || !w.kbdopen || e.repeat) return;
    w.kbdq.push('k ' + e.key + '\n'); K.wakeup(w.kbdwait);
  }, true);
  document.addEventListener('keyup', e => {
    const w = W.cur;
    if (!w || !w.kbdopen) return;
    w.kbdq.push('K ' + e.key + '\n'); K.wakeup(w.kbdwait);
  }, true);
};
W.wireterm = function (win) {
  const T = win.el.T;
  const grabbed = () => { const w = W.cur; return w && w.mouseopen && w.frameopen; };
  const textat = (e, look) => {
    const sel = window.getSelection().toString();
    if (sel.trim() && T.contains(window.getSelection().anchorNode)) return sel.trim();
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    if (!r || !T.contains(r.startContainer) || r.startContainer.nodeType !== 3) return '';
    const s = r.startContainer.textContent, ok = look ? (c => c !== undefined && !/[\s()"'`<>]/.test(c)) : (c => c !== undefined && !/\s/.test(c));
    let a = r.startOffset, b = r.startOffset;
    while (a > 0 && ok(s[a - 1])) a--;
    while (b < s.length && ok(s[b])) b++;
    return s.slice(a, b);
  };
  const owner = () => [...W.wins.values()].find(x => x.el && x.el.T === T) || W.cur;
  T.addEventListener('mousedown', e => { if (e.button === 1 && !grabbed()) e.preventDefault(); });
  T.addEventListener('mouseup', e => {
    const w = owner();
    if (!w || w.frameopen || e.button !== 1) return;
    const t = textat(e, false);
    if (t) { e.preventDefault(); w.el.UI.value = ''; w.typeline(t); }
  });
  T.addEventListener('contextmenu', e => {
    const w = owner();
    if (!w || w.frameopen) return;
    const t = textat(e, true);
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    W.plumb(w, t);
  });
};
W.uikey = e => uikey(e);
W.byinput = el => { for (const w of W.wins.values()) if (w.el && w.el.UI === el) return w; return null; };
W.plumb = async function (w, text) {
  const shell = w.procs && w.procs.rc;
  if (!shell || shell.state === 'Moribund') return;
  const h = K.helper(shell);
  try {
    const fd = await h.open('/mnt/plumb/send', P9.OWRITE);
    try { await h.write(fd, P9.plumbpack({ src: 'rio', dst: '', wdir: shell.dot.path, type: 'text', attr: [], data: text })); }
    finally { await h.close(fd); }
  } catch (e) { w.write('plumb: ' + P9.errstr(e) + '\n'); }
  finally { K.helperdone(h); }
};
W.showinput = function () { IL.style.display = 'flex'; UI.focus(); };
W.UI = UI; W.T = T; W.VKB = VKB;
W.main = { T, IL, PR, UI };
W.markvim = () => { vt0 = performance.now(); };
})();

window.P9.defman(3, 'cons', `
NAME
     bell, cons, consctl, cursor, draw, frame, history, kbd,
     label, mouse, screen, snarf, text, wctl, winid, winname,
     wsys - window files

SYNOPSIS
     bind -b /mnt/wsys/n /dev  (done by rio for its windows)

DESCRIPTION
     Each window of rio(1) is a directory of files, mounted
     before the console device in /dev of the processes in it.

     bell      Writing anything rings the bell, as does a BEL
               (^G) written to cons: see audio(3).
     cons      Reading returns typed input a line at a time
               (cooked), or as typed after rawon (raw: special
               keys arrive as Plan 9 runes, Kup 0xF00E, Kdown
               0x80, Kleft 0xF011, Kright 0xF012, Khome 0xF00D,
               Kend 0xF018, Kpgup 0xF00F, Kpgdown 0xF013, Esc
               0x1B, Del 0x7F, BS 0x08; Control-x as x&0x1F).
               Control-D at an empty line gives end of file.
               Writing shows text; text after the last newline
               is the prompt.
     consctl   Write rawon, rawoff, holdon, holdoff, or
               scrollback n (lines kept, default 5000). Raw
               mode lasts while the file is open.
     frame     See frame(3).
     history   Lines typed in the window.
     kbd       Key events, one per line: k name (down), K name
               (up), c char (character).
     label     The window's label; window 1's is the page title.
     mouse     Events: m x y buttons msec, fields of 11; buttons
               1 2 4 are left, middle, right, 8 and 16 the
               wheel. While a full screen program reads it the
               browser's menu and middle-button paste are off.
     cursor    block, bar, underline or off (text cursors).
     draw, screen
               Pictures in the window; see draw(3).
     snarf     The windows' cut buffer, shared by all of them:
               reading gives it, what is written replaces it
               when the file is closed. The system clipboard is
               /dev/clipboard (upload(3)), which the browser
               guards; snarf always works.
     text      Everything in the window.
     wctl      Reading: minx miny maxx maxy, current, visible,
               then columns and rows. Writing: clear, scroll,
               noscroll.
     winid, winname  The window's number and name.
     wsys      Directory of all windows.

     The kernel console #c/cons is the same screen; it cannot
     be read while rio runs.

     For screen readers, the newest output is also copied into a
     hidden live region; the command line is labelled. On touch
     screens a row of keys (Esc, Ctrl, Tab, arrows and some
     characters phone keyboards hide) appears below the command
     line; Ctrl applies to the next key pressed.

SEE ALSO
     rio(1), frame(3), draw(3), audio(3)
`);
window.P9.defman(3, 'frame', `
NAME
     frame - text grid for full screen programs

SYNOPSIS
     /dev/frame

DESCRIPTION
     While /dev/frame is open the window shows a grid of text
     instead of its scrollback; closing it restores the window.
     Styles: rev (reversed), bar (a cursor before the cell),
     dim, bright, tilde; with row after them, rev, tag and
     tagdirty style the whole row (a status line, an editor's
     tag line).

     This is the small text protocol that takes the place of
     terminal escape sequences.

     Reading returns "cols rows cellwidth cellheight left top",
     the last four in pixels, to turn mouse positions into cells.
     Writing is a list of commands,
     one per line, applied in order; the screen is redrawn after
     each write:

     clear                 empty every row
     line r text           set row r (from 0) to text; \\n and \\\\
                           are escapes for newline and backslash
     attr r c n style [row] style columns c to c+n-1 of row r:
                           rev (reverse video, the cursor), bar
                           (insert cursor), dim, bright, tilde.
                           row makes a reverse bar of the whole row.

     A program wanting keys turns on raw mode with consctl.
     When the window is resized a rune 0xF07E arrives on cons:
     read the size again.

EXAMPLE
     {echo 'line 0 hello'; echo 'attr 0 0 5 rev'; sleep 2} >/dev/frame

SEE ALSO
     cons(3), vim(1)
`);
