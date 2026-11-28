// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const KF = 0xF000;
const R = { up: String.fromCharCode(KF | 0x0E), down: String.fromCharCode(0x80), left: String.fromCharCode(KF | 0x11), right: String.fromCharCode(KF | 0x12), home: String.fromCharCode(KF | 0x0D), end: String.fromCharCode(KF | 0x18), pgup: String.fromCharCode(KF | 0x0F), pgdown: String.fromCharCode(KF | 0x13), resize: String.fromCharCode(KF | 0x7E) };
const pad11 = n => String(n).padStart(11) + ' ';
const isword = c => /[\p{L}\p{N}_]/u.test(c);
const isfilec = c => c !== undefined && !/[\s()"'`<>{}\[\]]/.test(c);
const BUILTIN = new Set(['New', 'Del', 'Delete', 'Get', 'Put', 'Putall', 'Undo', 'Redo', 'Snarf', 'Cut', 'Paste', 'Look', 'Edit', 'Exit', 'Kill', 'Tab', 'Zerox']);

class Text {
  constructor(s) { this.s = s || ''; this.q0 = 0; this.q1 = 0; this.org = 0; }
}
class Win {
  constructor(id) {
    this.id = id;
    this.tag = new Text('');
    this.body = new Text('');
    this.addr = [0, 0];
    this.dirty = false; this.isdir = false;
    this.undo = []; this.redo = [];
    this.events = new Set();
    this.files = null;
    this.tabw = 4;
    this.seq = 0;
  }
  get name() { const m = /^\S*/.exec(this.tag.s); return m[0]; }
  get dir() { const n = this.name; if (!n) return null; if (this.isdir) return n.replace(/\/$/, '') || '/'; return n.endsWith('+Errors') ? P9.dirname(n) : P9.dirname(n); }
}

class Acme {
  constructor(p) {
    this.p = p;
    this.wins = [];
    this.nextid = 1;
    this.rowtag = new Text('New Putall Exit ');
    this.focus = { w: null, t: this.rowtag };
    this.snarf = '';
    this.changed = null; this.wake = null;
    this.lock = Promise.resolve();
    this.exiting = false; this.warned = false;
    this.typed = null;
    this.click = { t: 0, q: -1 };
    this.size = { cols: 80, rows: 24, cw: 9, lh: 27, pl: 0, pt: 0 };
    this.map = [];
    this.pids = new Set();
    this.cwd = '/';
  }
  dirty() { if (this.wake) { const w = this.wake; this.wake = null; w(); } else this.pending = true; }
  waitdirty() { if (this.pending) { this.pending = false; return Promise.resolve(); } return new Promise(r => { this.wake = r; }); }
  input(fn) { const r = this.lock.then(fn).catch(e => { if (e && e.fatal) throw e; this.error(null, P9.errstr(e) + '\n'); }); this.lock = r.catch(() => { }); return r; }

  newwin(name, text, isdir) {
    const w = new Win(this.nextid++);
    w.isdir = !!isdir;
    w.tag.s = (name || '') + (isdir ? ' Del Snarf Get | Look ' : ' Del Snarf Undo Put | Look ');
    w.body.s = text || '';
    this.wins.push(w);
    this.focus = { w, t: w.body };
    this.dirty();
    return w;
  }
  win(id) { return this.wins.find(w => w.id === id); }
  byname(name) { return this.wins.find(w => w.name === name); }
  close(w) {
    this.wins = this.wins.filter(x => x !== w);
    for (const r of w.events) { r.closed = true; K.wakeup(r.wait); }
    if (this.focus.w === w) this.focus = this.wins.length ? { w: this.wins[this.wins.length - 1], t: this.wins[this.wins.length - 1].body } : { w: null, t: this.rowtag };
    this.dirty();
  }
  error(dir, s) {
    const name = (dir || this.cwd).replace(/\/$/, '') + '/+Errors';
    let w = this.byname(name);
    if (!w) { w = this.newwin(name, '', false); w.tag.s = name + ' Del Snarf | Look '; }
    this.replace(w, w.body, w.body.s.length, w.body.s.length, s, false);
    w.body.q0 = w.body.q1 = w.body.s.length;
    w.dirty = false;
    this.show(w, w.body.s.length);
  }

  replace(w, t, q0, q1, s, undo) {
    const old = t.s.slice(q0, q1);
    t.s = t.s.slice(0, q0) + s + t.s.slice(q1);
    const d = s.length - (q1 - q0);
    const fix = p => p <= q0 ? p : p >= q1 ? p + d : q0 + s.length;
    t.q0 = fix(t.q0); t.q1 = fix(t.q1);
    if (t.org > q0) t.org = Math.min(fix(t.org), t.s.length);
    if (w && t === w.body) {
      w.addr = [fix(w.addr[0]), fix(w.addr[1])];
      if (undo !== false) {
        const last = w.undo[w.undo.length - 1];
        if (undo === 'type' && last && last.type && last.q0 + last.ins.length === q0 && !old && last.seq === w.seq) last.ins += s;
        else w.undo.push({ q0, del: old, ins: s, seq: w.seq, type: undo === 'type' });
        if (w.undo.length > 1000) w.undo.shift();
        w.redo = [];
      }
      if (!w.isdir && !w.name.endsWith('+Errors')) w.dirty = true;
      if (w.events.size) {
        if (old) this.event(w, 'F', 'D', q0, q0 + old.length, 0, '');
        if (s) this.event(w, 'F', 'I', q0, q0 + s.length, 0, s);
      }
    }
    this.dirty();
  }
  undoone(w, redo) {
    const from = redo ? w.redo : w.undo, to = redo ? w.undo : w.redo;
    const op = from.pop();
    if (!op) return;
    const seq = op.seq;
    const ops = [op];
    while (from.length && from[from.length - 1].seq === seq && !op.type) ops.push(from.pop());
    for (const o of ops) {
      const t = w.body;
      if (!redo) { this.replace(w, t, o.q0, o.q0 + o.ins.length, o.del, false); t.q0 = o.q0; t.q1 = o.q0 + o.del.length; }
      else { this.replace(w, t, o.q0, o.q0 + o.del.length, o.ins, false); t.q0 = o.q0; t.q1 = o.q0 + o.ins.length; }
      to.push(o);
    }
    w.dirty = true;
    this.show(w, w.body.q0);
  }
  type(r) {
    const { w, t } = this.focus;
    const q0 = t.q0, q1 = t.q1;
    if (w) w.seq++;
    if (r === '\b') {
      if (q0 !== q1) this.replace(w, t, q0, q1, '', true);
      else if (q0 > 0) { const n = q0 >= 2 && /[\uDC00-\uDFFF]/.test(t.s[q0 - 1]) ? 2 : 1; this.replace(w, t, q0 - n, q0, '', true); }
      t.q0 = t.q1 = Math.min(q0, t.q0);
      this.typed = null;
    } else if (r === '\x15' || r === '\x17') {
      let a = q0;
      if (r === '\x15') { while (a > 0 && t.s[a - 1] !== '\n') a--; if (a === q0 && a > 0) a--; }
      else { while (a > 0 && !isword(t.s[a - 1])) a--; while (a > 0 && isword(t.s[a - 1])) a--; }
      this.replace(w, t, a, q1, '', true); t.q0 = t.q1 = a; this.typed = null;
    } else {
      if (t !== (w && w.body) && r === '\n') return;
      if (q0 !== q1) { this.replace(w, t, q0, q1, '', true); t.q0 = t.q1 = q0; }
      if (w) w.seq--;
      this.replace(w, t, t.q0, t.q0, r, 'type');
      t.q0 = t.q1 = q0 + r.length;
      if (this.typed && this.typed.t === t && this.typed.q1 === q0) this.typed.q1 += r.length;
      else this.typed = { t, q0, q1: q0 + r.length };
    }
    if (w && t === w.body) this.show(w, t.q0);
  }

  async readfile(p, path) {
    const d = await p.stat(path);
    if (d.mode & P9.DMDIR) {
      const ents = (await p.ls(path)).map(x => x.name + (x.mode & P9.DMDIR ? '/' : '')).sort();
      return { dir: true, text: ents.join('\n') + (ents.length ? '\n' : '') };
    }
    return { dir: false, text: P9.str(await p.readfile(path)) };
  }
  async openfile(p, path, addr) {
    path = P9.cleanname(path);
    let w = this.wins.find(x => x.name === path || (x.isdir && x.name.replace(/\/$/, '') === path));
    if (!w) {
      const f = await this.readfile(p, path);
      w = this.newwin(f.dir ? path.replace(/\/?$/, '/') : path, f.text, f.dir);
    }
    this.focus = { w, t: w.body };
    if (addr) {
      try { const q = this.address(w, addr, [0, 0]); w.body.q0 = q[0]; w.body.q1 = q[1]; }
      catch (e) { this.error(w.dir, P9.errstr(e) + '\n'); }
    }
    this.show(w, w.body.q0);
    return w;
  }
  address(w, a, dot) {
    const sam = new P9.Sam({ print() { }, shell() { throw err('no shell in an address'); } });
    const f = new P9.SamFile(w.name, w.body.s);
    f.dot = dot;
    return sam.addrof(f, a, dot);
  }
  async get(p, w, name) {
    if (name) w.tag.s = name + w.tag.s.replace(/^\S*/, '');
    const f = await this.readfile(p, w.name);
    w.isdir = f.dir;
    this.replace(w, w.body, 0, w.body.s.length, f.text, false);
    w.body.q0 = w.body.q1 = 0; w.body.org = 0;
    w.dirty = false; w.undo = []; w.redo = [];
  }
  async put(p, w, name) {
    if (name) w.tag.s = name + w.tag.s.replace(/^\S*/, '');
    if (!w.name || w.isdir) throw err('Put: no file name');
    await p.writefile(w.name, w.body.s);
    w.dirty = false;
    this.dirty();
  }

  layout() {
    const { rows } = this.size;
    const avail = rows - 1, n = this.wins.length;
    let y = 1;
    const cur = this.focus.w;
    this.wins.forEach((w, i) => {
      let h;
      if (avail >= 2 * n) h = i === n - 1 ? avail - (y - 1) : Math.floor(avail / n);
      else h = w === cur ? Math.max(1, avail - (n - 1)) : 1;
      if (y + h - 1 > rows - 1 + 1) h = Math.max(0, rows - y);
      w.top = y; w.h = h;
      y += h;
    });
  }
  wrap(t, q, tabw) {
    const C = this.size.cols, s = t.s;
    let col = 0, i = q, text = '';
    const cells = [];
    while (i < s.length && s[i] !== '\n') {
      const c = s[i];
      const n = c === '\t' ? tabw - (col % tabw) : 1;
      if (col + n > C && col > 0) break;
      for (let k = 0; k < n; k++) cells.push(i);
      text += c === '\t' ? ' '.repeat(n) : c;
      col += n; i++;
    }
    return { q0: q, q1: i, next: i < s.length && s[i] === '\n' ? i + 1 : i === s.length ? s.length + 1 : i, cells, text };
  }
  show(w, q) {
    this.layout();
    const t = w.body, bh = Math.max(1, (w.h || 2) - 1);
    if (q === t.s.length && q > 0 && t.s[q - 1] === '\n') q--;
    if (q < t.org) { let a = q; while (a > 0 && t.s[a - 1] !== '\n') a--; t.org = a; }
    for (let guard = 0; guard < 10000; guard++) {
      let r = t.org, ok = false;
      for (let k = 0; k < bh; k++) {
        const L = this.wrap(t, r, w.tabw);
        if (q >= L.q0 && (q <= L.q1)) { ok = true; break; }
        if (L.next > t.s.length) { ok = q >= t.s.length; break; }
        r = L.next;
      }
      if (ok) break;
      const L0 = this.wrap(t, t.org, w.tabw);
      if (L0.next > t.s.length) break;
      t.org = L0.next;
    }
    this.dirty();
  }
  scroll(w, n) {
    const t = w.body;
    if (n > 0) for (let k = 0; k < n; k++) { const L = this.wrap(t, t.org, w.tabw); if (L.next > t.s.length) break; t.org = L.next; }
    else for (let k = 0; k < -n && t.org > 0; k++) { let a = t.org - 1; while (a > 0 && t.s[a - 1] !== '\n') a--; t.org = a; }
    this.dirty();
  }
  render() {
    this.layout();
    const { cols, rows } = this.size;
    const lines = [], attrs = [];
    this.map = [];
    const esc = s => s.replace(/\\/g, '\\\\');
    const sel = (r, L, t, focused) => {
      const a = Math.max(t.q0, L.q0), b = Math.min(t.q1, L.q1);
      if (t.q1 > t.q0 && b > a) {
        const c0 = L.cells.indexOf(a), c1 = b >= L.q1 ? L.text.length : L.cells.indexOf(b);
        attrs.push('attr ' + r + ' ' + c0 + ' ' + Math.max(1, c1 - c0) + ' rev');
      } else if (t.q1 > t.q0 && t.q0 <= L.q1 && t.q1 > L.q1 && L.q1 >= L.q0 && t.q0 <= L.q1 && L.text.length === L.cells.length && t.q0 >= L.q0) {
        attrs.push('attr ' + r + ' ' + L.text.length + ' 1 rev');
      } else if (focused && t.q0 === t.q1 && t.q0 >= L.q0 && t.q0 <= L.q1) {
        const c = t.q0 === L.q1 ? L.text.length : L.cells.indexOf(t.q0);
        attrs.push('attr ' + r + ' ' + c + ' 1 bar');
      }
    };
    const tagrow = (r, t, w) => {
      const L = this.wrap(t, 0, 8);
      lines[r] = L.text.slice(0, cols);
      attrs.push('attr ' + r + ' 0 ' + cols + ' ' + (w && w.dirty ? 'tagdirty' : 'tag') + ' row');
      sel(r, L, t, this.focus.t === t);
      this.map[r] = { w, t, L };
    };
    tagrow(0, this.rowtag, null);
    for (const w of this.wins) {
      if (w.h <= 0) continue;
      tagrow(w.top, w.tag, w);
      let q = w.body.org;
      for (let k = 1; k < w.h; k++) {
        const r = w.top + k;
        if (r >= rows) break;
        if (q > w.body.s.length) { lines[r] = ''; this.map[r] = { w, t: w.body, L: { q0: w.body.s.length, q1: w.body.s.length, cells: [], text: '' } }; continue; }
        const L = this.wrap(w.body, q, w.tabw);
        lines[r] = L.text;
        this.map[r] = { w, t: w.body, L };
        sel(r, L, w.body, this.focus.t === w.body);
        q = L.next;
      }
    }
    let out = 'clear\n';
    for (let r = 0; r < rows; r++) if (lines[r]) out += 'line ' + r + ' ' + esc(lines[r]) + '\n';
    return out + attrs.join('\n') + '\n';
  }
  at(row, col) {
    const m = this.map[row];
    if (!m) return null;
    const L = m.L;
    const q = col < L.cells.length ? L.cells[col] : L.q1;
    return { w: m.w, t: m.t, q };
  }

  expand(t, q, look) {
    if (t.q1 > t.q0 && q >= t.q0 && q <= t.q1) return [t.q0, t.q1];
    const s = t.s, ok = look ? isfilec : c => c !== undefined && !/\s/.test(c);
    let a = q, b = q;
    while (a > 0 && ok(s[a - 1])) a--;
    while (b < s.length && ok(s[b])) b++;
    return [a, b];
  }
  wordat(t, q) {
    const s = t.s;
    let a = q, b = q;
    if (q === 0 || s[q - 1] === '\n' || s[q] === '\n' && !isword(s[q - 1])) {
      while (a > 0 && s[a - 1] !== '\n') a--;
      while (b < s.length && s[b] !== '\n') b++;
      if (b < s.length) b++;
      return [a, b];
    }
    while (a > 0 && isword(s[a - 1])) a--;
    while (b < s.length && isword(s[b])) b++;
    return [a, b];
  }

  event(w, c1, c2, q0, q1, flag, text) {
    const n = [...text].length;
    const line = c1 + c2 + q0 + ' ' + q1 + ' ' + flag + ' ' + n + ' ' + text + '\n';
    for (const r of w.events) { r.q.push(line); if (r.q.length > 256) r.q.shift(); K.wakeup(r.wait); }
  }

  async execute(p, w, t, q0, q1, raw) {
    const s = t.s.slice(q0, q1).trim();
    if (!s) return;
    if (w && w.events.size && !raw) {
      const word = s.split(/\s+/)[0];
      this.event(w, 'M', t === w.body ? 'X' : 'x', q0, q1, BUILTIN.has(word) ? 1 : 0, s);
      return;
    }
    await this.run(p, w, s, t === (w && w.body) ? null : w);
  }
  async run(p, w, s, tagw) {
    const sp = s.search(/\s/);
    const word = sp < 0 ? s : s.slice(0, sp), arg = sp < 0 ? '' : s.slice(sp + 1).trim();
    const dir = (w && w.dir) || this.cwd;
    const sel = w ? w.body : null;
    void tagw;
    switch (word) {
      case 'New': if (arg) { for (const f of arg.split(/\s+/)) await this.openfile(p, f.startsWith('/') ? f : dir + '/' + f); } else this.newwin(dir === '/' ? '' : '', '', false); return;
      case 'Del': case 'Delete':
        if (!w) return;
        if (word === 'Del' && w.dirty && !w.warned) { w.warned = true; this.error(w.dir, w.name + ' modified\n'); return; }
        this.close(w); return;
      case 'Get': if (w) { if (w.dirty && !w.warned && !arg) { w.warned = true; this.error(w.dir, w.name + ' modified\n'); return; } w.warned = false; await this.get(p, w, arg); } return;
      case 'Put': if (w) await this.put(p, w, arg); return;
      case 'Putall': for (const x of this.wins) if (x.dirty && x.name && !x.isdir && !x.name.endsWith('+Errors')) await this.put(p, x); return;
      case 'Undo': if (w) this.undoone(w, false); return;
      case 'Redo': if (w) this.undoone(w, true); return;
      case 'Snarf': case 'Cut': {
        if (!sel) return;
        this.snarf = sel.s.slice(sel.q0, sel.q1);
        if (word === 'Cut' && sel.q1 > sel.q0) { w.seq++; this.replace(w, sel, sel.q0, sel.q1, '', true); }
        return;
      }
      case 'Paste': if (sel) { w.seq++; const q0 = sel.q0; this.replace(w, sel, sel.q0, sel.q1, this.snarf, true); sel.q0 = q0; sel.q1 = q0 + this.snarf.length; } return;
      case 'Look': if (w) this.search(w, arg || sel.s.slice(sel.q0, sel.q1)); return;
      case 'Tab': if (w) { const n = parseInt(arg, 10); if (n > 0 && n < 33) w.tabw = n; else this.error(dir, w.name + ': Tab=' + w.tabw + '\n'); this.dirty(); } return;
      case 'Zerox': if (w) { const z = this.newwin(w.name, w.body.s, w.isdir); z.dirty = w.dirty; } return;
      case 'Kill': for (const pid of this.pids) await p.postnote(pid, 'kill').catch(() => { }); this.pids.clear(); return;
      case 'Exit': {
        const d = this.wins.find(x => x.dirty && x.name && !x.name.endsWith('+Errors'));
        if (d && !this.warned) { this.warned = true; this.error(d.dir, d.name + ' modified\n'); return; }
        this.exiting = true; this.dirty(); return;
      }
      case 'Edit': {
        if (!w) return;
        await this.edit(p, w, arg);
        return;
      }
    }
    const op = s[0];
    if ((op === '|' || op === '<' || op === '>') && w) {
      const cmd = s.slice(1).trim();
      const b = w.body, q0 = b.q0, q1 = b.q1;
      const out = await P9.shellpipe(p, cmd, op === '<' ? '' : b.s.slice(q0, q1), { err: op === '>', env: { winid: String(w.id), '%': w.name } });
      if (op === '>') { this.error(dir, out); return; }
      w.seq++;
      this.replace(w, b, q0, q1, out, true);
      b.q0 = q0; b.q1 = q0 + out.length;
      return;
    }
    const env = { winid: w ? String(w.id) : '', '%': w ? w.name : '' };
    const pid = await p.rfork(P9.RFPROC | P9.RFFDG | P9.RFNOWAIT | P9.RFNOTEG, async cp => {
      cp.text = 'acme ' + word;
      await cp.chdir(dir).catch(() => { });
      let out;
      try { out = await P9.shellpipe(cp, s, '', { err: true, env }); }
      catch (e) { if (e.fatal) throw e; out = s + ': ' + P9.errstr(e) + '\n'; }
      this.pids.delete(cp.pid);
      if (out) await this.input(() => this.error(dir, out));
      return '';
    });
    this.pids.add(pid);
  }
  async edit(p, w, cmd) {
    const out = [];
    const sam = new P9.Sam({
      print: s => { out.push(s); },
      shell: (line, input) => P9.shellpipe(p, line, input, { err: true }),
      read: async name => P9.str(await p.readfile(name)),
      write: (name, s) => p.writefile(name, s),
      yield: () => p.yield(),
    });
    const f = sam.add(w.name, w.body.s);
    f.dot = [w.body.q0, w.body.q1];
    f.dirty = w.dirty;
    await sam.run(cmd + '\n', false);
    if (f.text !== w.body.s) {
      const a = w.body.s, b = f.text;
      let i = 0;
      while (i < a.length && i < b.length && a[i] === b[i]) i++;
      let ea = a.length, eb = b.length;
      while (ea > i && eb > i && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
      w.seq++;
      this.replace(w, w.body, i, ea, b.slice(i, eb), true);
    }
    w.body.q0 = Math.min(f.dot[0], w.body.s.length); w.body.q1 = Math.min(f.dot[1], w.body.s.length);
    if (out.length) this.error(w.dir, out.join(''));
    this.show(w, w.body.q0);
  }

  search(w, s) {
    if (!s) return false;
    const b = w.body;
    let i = b.s.indexOf(s, b.q1);
    if (i < 0) i = b.s.indexOf(s);
    if (i < 0) return false;
    b.q0 = i; b.q1 = i + s.length;
    this.focus = { w, t: b };
    this.show(w, i);
    return true;
  }
  async look(p, w, t, q0, q1, raw) {
    const s = t.s.slice(q0, q1);
    if (!s.trim()) return;
    if (w && w.events.size && !raw) { this.event(w, 'M', t === w.body ? 'L' : 'l', q0, q1, 0, s); return; }
    const dir = (w && w.dir) || this.cwd;
    const m = /^(.*?)(?::([^:]+))?$/.exec(s.trim());
    const path = m[1].startsWith('/') ? m[1] : dir + '/' + m[1];
    if (m[1] && await p.exists(path)) { await this.openfile(p, path, m[2]); return; }
    try {
      const fd = await p.open('/mnt/plumb/send', P9.OWRITE);
      try { await p.write(fd, P9.plumbpack({ src: 'acme', dst: '', wdir: dir, type: 'text', attr: [], data: s.trim() })); }
      finally { await p.close(fd); }
      return;
    } catch (e) { if (e.fatal) throw e; }
    if (w && this.search(w, s)) return;
  }

  async key(p, r) {
    const { w, t } = this.focus;
    switch (r) {
      case R.resize: return;
      case R.left: if (t.q0 > 0) t.q0 = t.q1 = (t.q0 === t.q1 ? t.q0 - 1 : t.q0); else t.q1 = t.q0; break;
      case R.right: if (t.q1 < t.s.length) t.q0 = t.q1 = (t.q0 === t.q1 ? t.q1 + 1 : t.q1); else t.q0 = t.q1; break;
      case R.up: case R.down: {
        const s = t.s, q = t.q0;
        let a = q; while (a > 0 && s[a - 1] !== '\n') a--;
        const col = q - a;
        if (r === R.up) { if (a === 0) break; let b = a - 1; let c = b; while (c > 0 && s[c - 1] !== '\n') c--; t.q0 = t.q1 = Math.min(c + col, b); }
        else { let e = q; while (e < s.length && s[e] !== '\n') e++; if (e >= s.length) break; let f = e + 1, g = f; while (g < s.length && s[g] !== '\n') g++; t.q0 = t.q1 = Math.min(f + col, g); }
        break;
      }
      case R.home: if (w) { w.body.org = 0; } break;
      case R.end: if (w) { this.show(w, w.body.s.length); } break;
      case R.pgup: if (w) this.scroll(w, -Math.max(1, w.h - 2)); return;
      case R.pgdown: if (w) this.scroll(w, Math.max(1, w.h - 2)); return;
      case '\x1b': {
        if (this.typed && this.typed.t === t) { t.q0 = this.typed.q0; t.q1 = this.typed.q1; this.typed = null; }
        else if (t.q1 > t.q0) { this.snarf = t.s.slice(t.q0, t.q1); if (w) w.seq++; this.replace(w, t, t.q0, t.q1, '', true); }
        break;
      }
      case '\x05': { const [a, b] = t.q1 > t.q0 ? [t.q0, t.q1] : this.expand(t, t.q0, false); await this.execute(p, w, t, a, b); return; }
      case '\x0c': { const [a, b] = t.q1 > t.q0 ? [t.q0, t.q1] : this.expand(t, t.q0, true); await this.look(p, w, t, a, b); return; }
      case '\x14': if (w) { this.focus = { w, t: t === w.tag ? w.body : w.tag }; } break;
      case '\x0e': if (this.wins.length) { const i = (this.wins.indexOf(w) + 1) % this.wins.length; const n = this.wins[i]; this.focus = { w: n, t: n.body }; } break;
      case '\x13': if (w) await this.put(p, w); break;
      case '\x1a': if (w) this.undoone(w, false); return;
      case '\x19': if (w) this.undoone(w, true); return;
      case '\x03': this.snarf = t.s.slice(t.q0, t.q1); break;
      case '\x18': if (t.q1 > t.q0) { this.snarf = t.s.slice(t.q0, t.q1); if (w) w.seq++; this.replace(w, t, t.q0, t.q1, '', true); } break;
      case '\x16': { if (w) w.seq++; const q0 = t.q0; this.replace(w, t, t.q0, t.q1, this.snarf, true); t.q0 = t.q1 = q0 + this.snarf.length; break; }
      default:
        if (r === '\r') r = '\n';
        if (r.length === 1 && r.charCodeAt(0) < 32 && r !== '\n' && r !== '\t' && r !== '\b' && r !== '\x15' && r !== '\x17') return;
        if (r.length === 1 && r.charCodeAt(0) >= KF) return;
        this.type(r);
        return;
    }
    if (w && t === w.body) this.show(w, t.q0);
    this.dirty();
  }

  async mouse(p, x, y, b, ms) {
    const S = this.size;
    const row = Math.floor((y - S.pt) / S.lh), col = Math.max(0, Math.floor((x - S.pl) / S.cw));
    const prev = this.buttons || 0;
    this.buttons = b;
    if (b === 8 || b === 16) {
      const h = this.at(row, col);
      if (h && h.w) this.scroll(h.w, b === 8 ? -3 : 3);
      this.buttons = 0;
      return;
    }
    const pressed = b & ~prev;
    const h = this.at(row, col);
    if (pressed & 1) {
      if (!h) return;
      this.focus = { w: h.w, t: h.t };
      this.typed = null;
      if (ms - this.click.t < 400 && this.click.q === h.q && this.click.text === h.t) {
        const [a, c] = this.wordat(h.t, h.q);
        h.t.q0 = a; h.t.q1 = c;
        this.click = { t: 0, q: -1 };
      } else {
        h.t.q0 = h.t.q1 = h.q;
        this.click = { t: ms, q: h.q, text: h.t };
      }
      this.drag = { b: 1, t: h.t, q: h.q };
      this.dirty();
      return;
    }
    if (pressed & 2 || pressed & 4) {
      if (!h) return;
      this.drag = { b: pressed & 2 ? 2 : 4, t: h.t, w: h.w, q: h.q, q2: h.q };
      return;
    }
    if (b && this.drag && h && h.t === this.drag.t) {
      if (this.drag.b === 1) { const a = Math.min(this.drag.q, h.q), c = Math.max(this.drag.q, h.q); h.t.q0 = a; h.t.q1 = c; this.dirty(); }
      else this.drag.q2 = h.q;
      return;
    }
    if (!b && this.drag) {
      const d = this.drag;
      this.drag = null;
      if (d.b === 1) return;
      let q0 = Math.min(d.q, d.q2), q1 = Math.max(d.q, d.q2);
      if (q0 === q1) [q0, q1] = this.expand(d.t, q0, d.b === 4);
      if (d.b === 2) await this.execute(p, d.w, d.t, q0, q1);
      else await this.look(p, d.w, d.t, q0, q1);
    }
  }
  async plumbed(p, m) {
    const a = m.attr.find(([k]) => k === 'addr');
    const path = m.data.startsWith('/') ? m.data : (m.wdir || '/') + '/' + m.data;
    await this.openfile(p, path, a && a[1]);
  }

  winfiles(w) {
    if (w.files) return w.files;
    const A = this;
    const live = fn => S.file({ mode: 0o440, open: f => { f.aux = P9.utf8(fn()); }, read: (f, off, n) => P9.readbytes(f.aux, off, n) });
    const ctltext = () => pad11(w.id) + pad11([...w.tag.s].length) + pad11([...w.body.s].length) + pad11(w.isdir ? 1 : 0) + pad11(w.dirty ? 1 : 0) + pad11(this.size.cols) + 'fixed ' + pad11(w.tabw);
    const gone = () => { if (!A.wins.includes(w)) throw err('window deleted'); };
    const ctlcmd = async (line) => {
      gone();
      const [c, ...rest] = line.split(' ');
      const arg = rest.join(' ');
      switch (c) {
        case 'addr=dot': w.addr = [w.body.q0, w.body.q1]; return;
        case 'dot=addr': w.body.q0 = w.addr[0]; w.body.q1 = w.addr[1]; A.dirty(); return;
        case 'clean': w.dirty = false; A.dirty(); return;
        case 'dirty': w.dirty = true; A.dirty(); return;
        case 'cleartag': w.tag.s = w.tag.s.replace(/\|.*$/, '| '); A.dirty(); return;
        case 'name': w.tag.s = arg + w.tag.s.replace(/^\S*/, ''); A.dirty(); return;
        case 'del': if (w.dirty) throw err('window ' + w.id + ' is modified'); A.close(w); return;
        case 'delete': A.close(w); return;
        case 'get': await A.input(() => A.get(A.p, w)); return;
        case 'put': await A.input(() => A.put(A.p, w)); return;
        case 'show': A.focus = { w, t: w.body }; A.show(w, w.body.q0); return;
        case 'mark': case 'nomark': case 'menu': case 'nomenu': return;
        case 'tabw': { const n = parseInt(arg, 10); if (n > 0 && n < 33) { w.tabw = n; A.dirty(); return; } throw err(E.badarg); }
      }
      throw err('bad ctl message ' + c);
    };
    const appender = (t) => S.file({
      mode: 0o660,
      open: f => { if ((f.mode & 3) !== P9.OWRITE) f.aux = P9.utf8(t.s); },
      read: (f, off, n) => P9.readbytes(f.aux || P9.EMPTY, off, n),
      write: (f, off, d) => { gone(); A.replace(w, t, t.s.length, t.s.length, P9.str(d), t === w.body); if (t === w.body) A.show(w, w.body.s.length); return d.length; },
    });
    const data = (x) => S.file({
      mode: 0o660,
      open: f => { f.aux = null; },
      read: (f, off, n) => {
        gone();
        if (!f.aux) f.aux = P9.utf8(x ? w.body.s.slice(w.addr[0], w.addr[1]) : w.body.s.slice(w.addr[0]));
        return P9.readbytes(f.aux, off, n);
      },
      write: (f, off, d) => {
        gone();
        const s = P9.str(d);
        A.replace(w, w.body, w.addr[0], w.addr[1], s, true);
        w.addr = [w.addr[0] + s.length, w.addr[0] + s.length];
        return d.length;
      },
    });
    w.files = {
      addr: S.file({
        mode: 0o660,
        read: (f, off, n) => P9.readbytes(pad11(w.addr[0]) + pad11(w.addr[1]), off, n),
        write: (f, off, d) => { gone(); const s = P9.str(d).replace(/\n$/, ''); w.addr = s === '' ? [0, 0] : A.address(w, s, w.addr); return d.length; },
      }),
      body: appender(w.body),
      ctl: S.file({
        mode: 0o660,
        read: (f, off, n) => P9.readbytes(ctltext(), off, n),
        write: async (f, off, d) => { for (const l of P9.str(d).split('\n')) if (l.trim()) await ctlcmd(l.trim()); return d.length; },
      }),
      data: data(false),
      xdata: data(true),
      errors: S.file({ mode: 0o220, write: (f, off, d) => { A.error(w.dir, P9.str(d)); return d.length; } }),
      event: S.file({
        mode: 0o660,
        open: f => { f.aux = { q: [], wait: [] }; w.events.add(f.aux); },
        read: async (f, off, n, signal) => {
          const r = f.aux;
          while (!r.q.length && !r.closed) await K.sleepon(r.wait, signal);
          if (!r.q.length) return P9.EMPTY;
          const b = P9.utf8(r.q.shift());
          return b.subarray(0, n);
        },
        write: async (f, off, d) => {
          for (const l of P9.str(d).split('\n')) {
            const m = /^(.)(.)(\d+) (\d+)/.exec(l);
            if (!m) continue;
            const t = /[a-z]/.test(m[2]) ? w.tag : w.body;
            const q0 = +m[3], q1 = +m[4];
            if (/[xX]/.test(m[2])) await A.input(() => A.execute(A.p, w, t, q0, q1, true));
            else if (/[lL]/.test(m[2])) await A.input(() => A.look(A.p, w, t, q0, q1, true));
          }
          return d.length;
        },
        clunk: f => { w.events.delete(f.aux); },
      }),
      tag: appender(w.tag),
      label: live(() => w.name),
    };
    return w.files;
  }
  srv() {
    const A = this;
    const windir = w => S.dir(Object.entries(A.winfiles(w)));
    const tree = S.dir(() => [
      ['index', S.text(() => A.wins.map(w => pad11(w.id) + pad11([...w.tag.s].length) + pad11([...w.body.s].length) + pad11(w.isdir ? 1 : 0) + pad11(w.dirty ? 1 : 0) + w.tag.s + '\n').join(''))],
      ['new', S.dir([], { walk: (f, name) => { const w = A.newwin('', '', false); return A.winfiles(w)[name] || null; } })],
      ...A.wins.map(w => [String(w.id), windir(w)]),
    ]);
    return new P9.Synth('acme', 'M', tree);
  }
}
P9.Acme = Acme;

P9.cmd('acme', '[file ...]', async function (p) {
  const { args } = P9.arg(p, '');
  await p.rfork(P9.RFNAMEG);
  p.setnotify(n => n === 'interrupt');
  const A = new Acme(p);
  { const fd = await p.open('.', P9.OREAD); try { A.cwd = await p.fd2path(fd); } finally { await p.close(fd); } }
  const frame = await p.open('/dev/frame', P9.ORDWR);
  const ctl = await p.open('/dev/consctl', P9.OWRITE);
  await p.write(ctl, 'rawon');
  const cons = await p.open('/dev/cons', P9.OREAD);
  const mouse = await p.open('/dev/mouse', P9.OREAD);
  const readsize = async (q) => {
    const f = P9.str(await (q || p).pread(frame, 128, 0)).trim().split(/\s+/).map(Number);
    A.size = { cols: f[0] || 80, rows: f[1] || 24, cw: f[2] || 9, lh: f[3] || 27, pl: f[4] || 0, pt: f[5] || 0 };
  };
  await readsize();
  await P9.postmountsrv(p, A.srv(), 'acme.' + P9.USER, '/mnt/acme', P9.MREPL, 'acmesrv');
  for (const a of args) {
    try { await A.openfile(p, a.startsWith('/') ? a.split(':')[0] : A.cwd + '/' + a.split(':')[0], a.includes(':') ? a.slice(a.indexOf(':') + 1) : null); }
    catch (e) { if (e.fatal) throw e; A.error(A.cwd, a + ': ' + P9.errstr(e) + '\n'); }
  }
  if (!A.wins.length) await A.openfile(p, A.cwd);
  const kids = [];
  const reader = async (name, fn) => kids.push(await p.rfork(P9.RFPROC, async cp => {
    cp.text = name;
    cp.setnotify(n => n === 'interrupt');
    try { await fn(cp); } catch (e) { if (e.fatal) throw e; }
    return '';
  }));
  await reader('acmekbd', async cp => {
    for (;;) {
      const b = await cp.read(cons, 256);
      if (!b.length) break;
      for (const r of P9.str(b)) {
        if (r === String.fromCharCode(KF | 0x7E)) await readsize(cp);
        await A.input(() => A.key(cp, r));
      }
    }
  });
  await reader('acmemouse', async cp => {
    for (;;) {
      const b = P9.str(await cp.read(mouse, 256));
      if (!b) break;
      for (const ev of b.split('m').filter(x => x.trim())) {
        const [x, y, bt, ms] = ev.trim().split(/\s+/).map(Number);
        await A.input(() => A.mouse(cp, x, y, bt, ms));
      }
    }
  });
  await reader('acmeplumb', async cp => {
    let fd;
    try { fd = await cp.open('/mnt/plumb/edit', P9.OREAD); } catch (e) { if (e.fatal) throw e; return; }
    for (;;) {
      const b = await cp.read(fd, 65536);
      if (!b.length) break;
      let m;
      try { m = P9.plumbunpack(b).m; } catch (e) { continue; }
      await A.input(() => A.plumbed(cp, m));
    }
  });
  try {
    while (!A.exiting) {
      await A.lock;
      await p.write(frame, A.render());
      await A.waitdirty();
    }
  } finally {
    for (const k of kids) await p.postnote(k, 'kill').catch(() => { });
    await p.unmount(null, '/mnt/acme').catch(() => { });
    await p.close(mouse); await p.close(cons); await p.close(frame); await p.close(ctl);
  }
  return '';
}, `
NAME
     acme - the editor whose windows are files

SYNOPSIS
     acme [ file[:addr] ... ]

DESCRIPTION
     Acme fills the window with a column of windows, each a tag
     line of commands over a body of text; the line at the top
     is acme's own tag. Any text can be typed anywhere, and any
     text is a command:

          button 1      select; double-click selects a word or line
          button 2      execute the word, or the swept text
          button 3      look: open the file (file:12, file:/re/),
                        else plumb it, else search for it
          wheel         scroll

     Keys: ^E executes and ^L looks at the selection or the word
     at the cursor, ^T moves between tag and body, ^N to the
     next window, ^S puts, ^Z and ^Y undo and redo, ^C ^X ^V
     snarf, cut and paste, Esc selects what was just typed (or
     cuts the selection), arrows move, PgUp and PgDn scroll.

     Built-in commands: New [file], Del, Delete, Get [file], Put
     [file], Putall, Undo, Redo, Snarf, Cut, Paste, Look [text],
     Edit command (sam's language on the body; see sam(1)), Tab
     n, Zerox, Kill, Exit. |cmd, <cmd and >cmd pipe the body's
     selection through, replace it by, or send it to a command.
     Anything else runs with rc in the window's directory, with
     $winid and $% set; its output goes to dir/+Errors.

     Acme reads the plumber's edit port, so plumb file:12 opens
     the file at line 12.

FILES
     Acme posts /srv/acme.$user and mounts it on /mnt/acme:

          index        a line per window: id, tag and body
                       lengths, isdir, dirty, the tag
          new/         opening a file in new makes a window
          n/addr       an address (sam syntax) to set; reads q0 q1
          n/body       the text; writes append
          n/ctl        reads id taglen bodylen isdir dirty width
                       font tabwidth; takes addr=dot, dot=addr,
                       clean, dirty, cleartag, name n, get, put,
                       del, delete, show
          n/data       from addr on; writes replace the addressed
                       text and move addr past it
          n/xdata      the addressed text only
          n/errors     writes go to the +Errors window
          n/event      while open, button 2 and 3 actions and
                       changes to the body come here as
                       c1c2q0 q1 flag n text; writing one back
                       does the default action
          n/tag        the tag; writes append

EXAMPLES
     From a shell, with /srv/acme.$user mounted:

          id=\`{cat /mnt/acme/new/ctl}
          echo name /tmp/notes >/mnt/acme/$id(1)/ctl
          echo get >/mnt/acme/$id(1)/ctl
          echo -n , >/mnt/acme/$id(1)/addr
          echo -n 'new text' >/mnt/acme/$id(1)/data

BUGS
     One column; windows share the height. No mouse chords.

SEE ALSO
     sam(1), plumber(4)
`);
})();
