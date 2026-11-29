// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;

class Incomplete extends Error { constructor() { super('incomplete'); this.incomplete = true; } }
class Syntax extends Error { constructor(m) { super(m); this.syntax = true; } }
const SPECIAL = new Set([' ', '\t', '\r', '\n', ';', '&', '|', '^', '$', "'", '`', '(', ')', '{', '}', '<', '>']);
const KEYWORDS = new Set(['for', 'in', 'while', 'if', 'not', 'switch', 'fn', 'case']);

class Parser {
  constructor(src) { this.s = src; this.i = 0; this.here = []; this.depth = 0; }
  get c() { return this.s[this.i]; }
  at(t) { return this.s.startsWith(t, this.i); }
  eof() { return this.i >= this.s.length; }
  ws() {
    const s = this.s;
    for (;;) {
      const c = s[this.i];
      if (c === ' ' || c === '\t' || c === '\r') { this.i++; continue; }
      if (c === '\\' && s[this.i + 1] === '\n') { this.i += 2; continue; }
      if (c === '#') { while (this.i < s.length && s[this.i] !== '\n') this.i++; continue; }
      break;
    }
  }
  nl() {
    this.i++;
    while (this.here.length) {
      const h = this.here.shift();
      const lines = [];
      for (;;) {
        if (this.eof()) throw new Incomplete();
        let e = this.s.indexOf('\n', this.i);
        if (e < 0) throw new Incomplete();
        const line = this.s.slice(this.i, e);
        this.i = e + 1;
        if (line === h.tag) break;
        lines.push(line);
      }
      h.redir.text = lines.length ? lines.join('\n') + '\n' : '';
    }
  }
  skipnl() { for (;;) { this.ws(); if (this.c === '\n') this.nl(); else if (this.c === ';') this.i++; else break; } }
  expect(ch) {
    this.ws();
    if (this.eof()) throw new Incomplete();
    if (this.c !== ch) throw new Syntax('syntax error near ' + JSON.stringify(this.s.slice(this.i, this.i + 10)));
    this.i++;
  }
  list(top) {
    const items = [];
    if (++this.depth > 200) throw new Syntax('too deeply nested');
    for (;;) {
      if (top) this.ws(); else this.skipnl();
      if (this.eof() || this.c === '}' || this.c === ')') break;
      if (top && this.c === '\n') { this.nl(); break; }
      if (this.c === ';') { this.i++; continue; }
      const cmd = this.andor();
      this.ws();
      let async = false;
      if (this.c === '&' && !this.at('&&')) { async = true; this.i++; }
      else if (this.c === ';') this.i++;
      else if (this.c === '\n') { if (top) { items.push({ cmd, async }); this.nl(); break; } this.nl(); }
      else if (!this.eof() && this.c !== '}' && this.c !== ')') throw new Syntax('syntax error near ' + JSON.stringify(this.s.slice(this.i, this.i + 10)));
      if (cmd) items.push({ cmd, async });
      if (top && (this.eof())) break;
    }
    this.depth--;
    return { t: 'list', items };
  }
  andor() {
    let l = this.pipe();
    for (;;) {
      this.ws();
      if (this.at('&&')) { this.i += 2; this.skipnlonly(); const r = this.pipe(); if (!r) throw new Incomplete(); l = { t: 'and', l, r }; }
      else if (this.at('||')) { this.i += 2; this.skipnlonly(); const r = this.pipe(); if (!r) throw new Incomplete(); l = { t: 'or', l, r }; }
      else return l;
    }
  }
  skipnlonly() { for (;;) { this.ws(); if (this.c === '\n') this.nl(); else break; } if (this.eof()) throw new Incomplete(); }
  pipe() {
    const first = this.cmd();
    if (!first) return null;
    const cmds = [first], fds = [];
    for (;;) {
      this.ws();
      if (this.c === '|' && !this.at('||')) {
        this.i++;
        let l = 1, r = 0;
        if (this.c === '[') {
          const m = /^\[(\d+)(?:=(\d+))?\]/.exec(this.s.slice(this.i));
          if (!m) throw new Syntax('bad pipe descriptor');
          l = +m[1]; r = m[2] === undefined ? 0 : +m[2]; this.i += m[0].length;
        }
        this.skipnlonly();
        const c = this.cmd();
        if (!c) throw new Syntax('missing command after |');
        cmds.push(c); fds.push([l, r]);
      } else break;
    }
    return cmds.length === 1 ? first : { t: 'pipe', cmds, fds };
  }
  bareword() {
    const m = /^[A-Za-z0-9_~!@]+/.exec(this.s.slice(this.i, this.i + 16));
    if (!m) return null;
    const after = this.s[this.i + m[0].length];
    if (after !== undefined && !SPECIAL.has(after) && after !== '#') return null;
    return m[0];
  }
  term() { const c = this.c; return this.eof() || c === '\n' || c === ';' || c === '&' || c === '|' || c === ')' || c === '}'; }
  body() { this.skipnlonly(); const c = this.cmd(); if (!c) throw new Incomplete(); return c; }
  cmd() {
    this.ws();
    if (this.term()) return null;
    const c = this.c;
    if (c === '{') {
      this.i++;
      const body = this.list(false);
      this.expect('}');
      return { t: 'block', body, redirs: this.redirs() };
    }
    if (c === '!' && /[\s{]/.test(this.s[this.i + 1] || ' ')) { this.i++; const x = this.cmd(); if (!x) throw new Incomplete(); return { t: 'not', c: x }; }
    if (c === '@' && /[\s{]/.test(this.s[this.i + 1] || ' ')) { this.i++; const x = this.cmd(); if (!x) throw new Incomplete(); return { t: 'sub', c: x }; }
    if (c === '~' && /\s/.test(this.s[this.i + 1] || ' ')) {
      this.i++;
      this.ws();
      const subj = this.word();
      if (!subj) throw new Syntax('~ needs a subject');
      const pats = [];
      for (;;) { this.ws(); if (this.term()) break; const w = this.word(); if (!w) break; pats.push(w); }
      return { t: 'match', subj, pats };
    }
    const kw = this.bareword();
    if (kw && KEYWORDS.has(kw)) {
      const save = this.i;
      this.i += kw.length;
      switch (kw) {
        case 'if': {
          this.ws();
          if (this.bareword() === 'not') { this.i += 3; return { t: 'ifnot', body: this.body() }; }
          this.expect('(');
          const cond = this.list(false);
          this.expect(')');
          return { t: 'if', cond, body: this.body() };
        }
        case 'while': {
          this.expect('(');
          const cond = this.list(false);
          this.expect(')');
          return { t: 'while', cond, body: this.body() };
        }
        case 'for': {
          this.expect('(');
          this.ws();
          const v = this.word();
          if (!v) throw new Syntax('for needs a variable');
          this.ws();
          let words = null;
          if (this.bareword() === 'in') {
            this.i += 2; words = [];
            for (;;) { this.skipnlonly(); if (this.c === ')') break; const w = this.word(); if (!w) throw new Syntax('syntax error in for'); words.push(w); }
          }
          this.expect(')');
          return { t: 'for', v, words, body: this.body() };
        }
        case 'switch': {
          this.expect('(');
          this.ws();
          const w = this.word();
          this.expect(')');
          this.skipnlonly();
          this.expect('{');
          const body = this.list(false);
          this.expect('}');
          return { t: 'switch', w, body };
        }
        case 'case': {
          const pats = [];
          for (;;) { this.ws(); if (this.term()) break; const w = this.word(); if (!w) break; pats.push(w); }
          return { t: 'case', pats };
        }
        case 'fn': {
          this.ws();
          const names = [];
          while (!this.term() && this.c !== '{') { const w = this.word(); if (!w) break; names.push(w); this.ws(); }
          if (this.c === '{') {
            const start = this.i;
            this.i++;
            const body = this.list(false);
            this.expect('}');
            return { t: 'fn', names, body, src: this.s.slice(start, this.i) };
          }
          return { t: 'fn', names, body: null };
        }
        default: this.i = save;
      }
    }
    return this.simple();
  }
  simple() {
    const assigns = [], words = [], redirs = [];
    for (;;) {
      this.ws();
      if (this.term()) break;
      if (this.c === '{' && !words.length && assigns.length) {
        const b = this.cmd();
        return { t: 'simple', assigns, words: [], redirs, block: b };
      }
      if ((this.c === '<' || this.c === '>') && this.s[this.i + 1] !== '{') { redirs.push(this.redir()); continue; }
      if (!words.length) {
        const m = /^([A-Za-z0-9_*]+)=/.exec(this.s.slice(this.i, this.i + 256));
        if (m) {
          this.i += m[0].length;
          let val = null;
          if (!this.term() && !/[ \t]/.test(this.c)) val = this.word();
          assigns.push({ name: m[1], val });
          continue;
        }
      }
      const w = this.word();
      if (!w) throw new Syntax('syntax error near ' + JSON.stringify(this.s.slice(this.i, this.i + 10)));
      words.push(w);
    }
    if (!words.length && !assigns.length && !redirs.length) return null;
    return { t: 'simple', assigns, words, redirs };
  }
  redirs() {
    const out = [];
    for (;;) {
      this.ws();
      if ((this.c === '<' || this.c === '>') && this.s[this.i + 1] !== '{') out.push(this.redir()); else break;
    }
    return out;
  }
  redir() {
    let op;
    if (this.at('>>')) { op = '>>'; this.i += 2; }
    else if (this.at('<>')) { op = '<>'; this.i += 2; }
    else if (this.at('<<')) { op = '<<'; this.i += 2; }
    else { op = this.c; this.i++; }
    let fd = op === '<' || op === '<>' || op === '<<' ? 0 : 1, fd2;
    if (this.c === '[') {
      const m = /^\[(\d+)(=(\d*))?\]/.exec(this.s.slice(this.i));
      if (!m) throw new Syntax('bad redirection');
      this.i += m[0].length;
      fd = +m[1];
      if (m[2] !== undefined) {
        if (m[3] === '') return { op: 'close', fd };
        return { op: 'dup', fd, fd2: +m[3] };
      }
    }
    this.ws();
    if (op === '<<') {
      const w = this.word();
      if (!w) throw new Syntax('bad here document');
      const quoted = w.parts.some(p => p.t === 'lit' && p.q);
      const tag = w.parts.map(p => p.s || '').join('');
      const r = { op: 'here', fd, text: null, quoted };
      this.here.push({ tag, redir: r });
      return r;
    }
    const w = this.word();
    if (!w) { if (this.eof()) throw new Incomplete(); throw new Syntax('missing file name in redirection'); }
    return { op, fd, w, fd2 };
  }
  word() {
    const parts = [];
    for (;;) {
      const a = this.atom();
      if (!a) break;
      parts.push(a);
      const save = this.i;
      this.ws();
      if (this.c === '^') { this.i++; this.ws(); if (this.eof()) throw new Incomplete(); continue; }
      this.i = save;
      const c = this.c;
      if (this.eof() || SPECIAL.has(c) && c !== '$' && c !== "'" && c !== '`' && c !== '(' && !(c === '<' && this.s[this.i + 1] === '{') && !(c === '>' && this.s[this.i + 1] === '{')) break;
      if (c === '(' && parts.length && parts[parts.length - 1].t !== 'var') { }
    }
    return parts.length ? { t: 'w', parts } : null;
  }
  atom() {
    const s = this.s, c = this.c;
    if (this.eof()) return null;
    if (c === "'") {
      let out = '';
      this.i++;
      for (;;) {
        if (this.eof()) throw new Incomplete();
        if (s[this.i] === "'") { if (s[this.i + 1] === "'") { out += "'"; this.i += 2; continue; } this.i++; break; }
        out += s[this.i++];
      }
      return { t: 'lit', s: out, q: true };
    }
    if (c === '$') {
      this.i++;
      let kind = 'var';
      if (this.c === '#') { kind = 'count'; this.i++; }
      else if (this.c === '"') { kind = 'join'; this.i++; }
      let name;
      if (this.c === '$') { name = this.atom(); }
      else {
        const m = /^[A-Za-z0-9_*]+/.exec(s.slice(this.i, this.i + 256));
        if (!m) { if (this.eof()) throw new Incomplete(); throw new Syntax('bad $ variable name'); }
        name = m[0]; this.i += m[0].length;
      }
      let sub = null;
      if (kind === 'var' && this.c === '(') {
        this.i++;
        sub = [];
        for (;;) { this.skipnlonly(); if (this.c === ')') break; const w = this.word(); if (!w) throw new Syntax('bad subscript'); sub.push(w); }
        this.i++;
      }
      return { t: kind, name, sub };
    }
    if (c === '`') {
      this.i++;
      if (this.c !== '{') throw new Syntax('` must be followed by {');
      this.i++;
      const body = this.list(false);
      this.expect('}');
      return { t: 'cmdsub', body };
    }
    if ((c === '<' || c === '>') && s[this.i + 1] === '{') {
      this.i += 2;
      const body = this.list(false);
      this.expect('}');
      return { t: 'psub', dir: c, body };
    }
    if (c === '(') {
      this.i++;
      const words = [];
      for (;;) { this.skipnlonly(); if (this.c === ')') break; const w = this.word(); if (!w) throw new Syntax('syntax error in list'); words.push(w); }
      this.i++;
      return { t: 'list', words };
    }
    if (SPECIAL.has(c)) return null;
    let j = this.i;
    while (j < s.length && !SPECIAL.has(s[j])) {
      if (s[j] === '\\' && s[j + 1] === '\n') break;
      j++;
    }
    if (j === this.i) return null;
    const out = s.slice(this.i, j);
    this.i = j;
    return { t: 'lit', s: out, q: false };
  }
}
P9.RcParser = Parser;

function parseline(src) {
  const p = new Parser(src);
  const l = p.list(true);
  if (p.here.length) throw new Incomplete();
  if (!p.eof() && (p.c === '}' || p.c === ')') && !l.items.length) throw new Syntax('syntax error near ' + JSON.stringify(p.c));
  return { ast: l, used: p.i };
}

const W = (s, m) => ({ s, m: m || null });
const catm = (a, b) => (a.m || b.m) ? (a.m || '.'.repeat(a.s.length)) + (b.m || '.'.repeat(b.s.length)) : null;
function hasmeta(w) {
  if (!w.m) return false;
  for (let i = 0; i < w.s.length; i++) if (w.m[i] === 'g' && '*?['.includes(w.s[i])) return true;
  return false;
}
function pat2re(w) {
  const s = w.s, m = w.m;
  let re = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], g = m && m[i] === 'g';
    if (g && c === '*') re += '.*';
    else if (g && c === '?') re += '.';
    else if (g && c === '[') {
      let j = i + 1, neg = false, cls = '';
      if (s[j] === '~') { neg = true; j++; }
      while (j < s.length && s[j] !== ']') {
        if (s[j + 1] === '-' && s[j + 2] && s[j + 2] !== ']') { cls += esc(s[j]) + '-' + esc(s[j + 2]); j += 3; }
        else { cls += esc(s[j]); j++; }
      }
      if (j >= s.length) { re += '\\['; continue; }
      re += '[' + (neg ? '^' : '') + cls + ']';
      i = j;
    } else re += esc(c);
  }
  return new RegExp('^' + re + '$', 's');
}
function esc(c) { return /[\\^$.*+?()[\]{}|\/-]/.test(c) ? '\\' + c : c; }
P9.rcmatch = (str, pat) => pat2re(pat).test(str);

const BUILTINS = ['.', 'builtin', 'cd', 'eval', 'exec', 'exit', 'flag', 'rfork', 'shift', 'wait', 'whatis'];
const isok = s => s === '' || /^[0|]*$/.test(s) && !/^\|*$/.test(s) === false || s === '' || /^(0|\|)*$/.test(s);
const truth = s => s === '' || /^[0|]*$/.test(s);
void isok;
class Break { constructor(st) { this.st = st; } }
class Return { constructor(st) { this.st = st; } }

class Rc {
  constructor(p) {
    this.p = p;
    this.vars = new Map();
    this.fns = new Map();
    this.dirty = new Set();
    this.status = '';
    this.lastif = true;
    this.interactive = false;
    this.flags = {};
    this.depth = 0;
    this.waited = new Map();
    this.cleanup = [];
  }
  clone(p) {
    const r = new Rc(p);
    for (const [k, v] of this.vars) r.vars.set(k, v);
    for (const [k, v] of this.fns) r.fns.set(k, v);
    r.dirty = new Set(this.dirty);
    r.status = this.status; r.flags = Object.assign({}, this.flags);
    r.depth = this.depth;
    return r;
  }
  get(name) { return this.vars.get(name) || []; }
  set(name, val) {
    if (name === 'status') { this.status = val.join(' '); }
    this.vars.set(name, val);
    if (name !== '*' && !/^\d+$/.test(name)) this.dirty.add(name);
  }
  getv(name) { if (name === 'status') return [this.status]; if (/^\d+$/.test(name)) { const a = this.get('*'); const n = +name; return n === 0 ? this.get('0') : n <= a.length ? [a[n - 1]] : []; } return this.get(name); }
  async eprint(s) { try { await this.p.eprint(s); } catch (e) { if (e.fatal) throw e; } }
  async prerr(msg) { await this.eprint('rc: ' + msg + '\n'); }

  async importenv() {
    const p = this.p;
    let fd;
    try { fd = await p.open('/env', P9.OREAD); } catch (e) { if (e.fatal) throw e; return; }
    const names = [];
    try {
      for (;;) { const b = await p.read(fd, 65536); if (!b.length) break; for (const d of P9.unpackdirs(b)) names.push(d.name); }
    } finally { await p.close(fd); }
    for (const n of names) {
      let v;
      try { v = await this.readfile('/env/' + n); } catch (e) { if (e.fatal) throw e; continue; }
      if (n.startsWith('fn#')) {
        try { await this.runsrc(P9.str(v)); } catch (e) { if (e.fatal) throw e; }
        continue;
      }
      if (!/^[A-Za-z0-9_*]+$/.test(n)) continue;
      const s = P9.str(v);
      const list = s === '' ? [] : s.endsWith('\0') ? s.slice(0, -1).split('\0') : s.split('\0');
      this.vars.set(n, list);
    }
    this.dirty.clear();
  }
  async readfile(path) {
    const p = this.p, fd = await p.open(path, P9.OREAD), bufs = [];
    try { for (;;) { const b = await p.read(fd, 65536); if (!b.length) break; bufs.push(b); } }
    finally { await p.close(fd); }
    return P9.concat(bufs);
  }
  async updenv() {
    if (!this.dirty.size) return;
    const p = this.p;
    for (const n of this.dirty) {
      if (n === 'status' || n === '*' || n === 'pid' && false) continue;
      const v = n.startsWith('fn#') ? (this.fns.get(n.slice(3)) ? 'fn ' + n.slice(3) + ' ' + this.fns.get(n.slice(3)).src + '\n' : null) : this.vars.get(n);
      try {
        if (v === null || v === undefined || (Array.isArray(v) && !v.length && !this.vars.has(n))) { await p.remove('/env/' + n).catch(e => { if (e.fatal) throw e; }); continue; }
        const data = typeof v === 'string' ? v : v.map(x => x + '\0').join('');
        const fd = await p.create('/env/' + n, P9.OWRITE, 0o664);
        try { if (data.length) await p.write(fd, data); } finally { await p.close(fd); }
      } catch (e) { if (e.fatal) throw e; }
    }
    this.dirty.clear();
  }

  async runsrc(src, opts) {
    opts = opts || {};
    let pos = 0;
    while (pos < src.length) {
      let r;
      try { r = parseline(src.slice(pos)); }
      catch (e) {
        if (e.incomplete) { await this.prerr('unexpected end of file'); this.status = 'syntax error'; return this.status; }
        if (e.syntax) { await this.prerr(e.message); this.status = 'syntax error'; return this.status; }
        throw e;
      }
      if (!r.used) break;
      pos += r.used;
      await this.list(r.ast);
      if (this.flags.e && !truth(this.status)) return this.status;
    }
    return this.status;
  }
  async list(node) {
    for (const it of node.items) {
      await this.p.yield();
      if (it.async) await this.background(it.cmd);
      else await this.cmd(it.cmd);
    }
    return this.status;
  }
  async childrun(cmd) {
    this.p.text = 'rc';
    if (cmd.t === 'simple' && cmd.words.length && !cmd.assigns.length) {
      let argv;
      try { argv = await this.globall(await this.expand(cmd.words)); }
      catch (e) { if (e.fatal) throw e; await this.prerr(P9.errstr(e)); return P9.errstr(e); }
      if (argv.length && !this.fns.has(argv[0]) && !BUILTINS.includes(argv[0])) {
        try { await this.applyredirs(cmd.redirs); } catch (e) { if (e.fatal) throw e; await this.eprint('rc: ' + P9.errstr(e) + '\n'); return P9.errstr(e); }
        return this.execpath(argv);
      }
    }
    return this.cmd(cmd);
  }
  async background(cmd) {
    await this.updenv();
    const parent = this;
    const pid = await this.p.rfork(P9.RFPROC | P9.RFFDG | P9.RFNOTEG, async cp => {
      const r = parent.clone(cp);
      r.interactive = false;
      try { const fd = await cp.open('/dev/null', P9.OREAD); if (fd !== 0) { await cp.dup(fd, 0); await cp.close(fd); } } catch (e) { if (e.fatal) throw e; }
      return r.childrun(cmd);
    });
    this.set('apid', [String(pid)]);
    this.dirty.delete('apid');
    this.status = '';
  }
  async cmd(n) {
    if (!n) return this.status;
    if (this.depth > 300) { await this.prerr('evaluation too deep'); this.status = 'too deep'; return this.status; }
    this.depth++;
    try { this.status = await this.cmd1(n); }
    finally { this.depth--; }
    return this.status;
  }
  async cmd1(n) {
    const p = this.p;
    switch (n.t) {
      case 'list': await this.list(n); return this.status;
      case 'simple': return this.simple(n);
      case 'block': return this.withredirs(n.redirs, () => this.list(n.body));
      case 'and': { const s = await this.cmd(n.l); return truth(s) ? this.cmd(n.r) : s; }
      case 'or': { const s = await this.cmd(n.l); return truth(s) ? s : this.cmd(n.r); }
      case 'not': { const s = await this.cmd(n.c); return truth(s) ? 'false' : ''; }
      case 'pipe': return this.pipeline(n);
      case 'sub': {
        await this.updenv();
        const parent = this;
        const pid = await p.rfork(P9.RFPROC | P9.RFFDG, async cp => { const r = parent.clone(cp); r.interactive = false; cp.text = 'rc'; return r.cmd(n.c); });
        return this.waitfor(pid);
      }
      case 'if': {
        const s = await this.list(n.cond);
        if (truth(s)) { await this.cmd(n.body); this.lastif = true; return this.status; }
        this.lastif = false; return '';
      }
      case 'ifnot': if (!this.lastif) return this.cmd(n.body); return '';
      case 'while': {
        let st = '';
        for (;;) {
          await p.yield();
          const s = await this.list(n.cond);
          if (!truth(s)) break;
          st = await this.cmd(n.body);
        }
        return st;
      }
      case 'for': {
        const v = (await this.expand([n.v]))[0];
        if (!v) throw err('for: bad variable');
        const items = n.words ? await this.globall(await this.expand(n.words)) : this.get('*').slice();
        let st = '';
        for (const it of items) {
          await p.yield();
          this.set(v.s, [it]);
          st = await this.cmd(n.body);
        }
        return st;
      }
      case 'switch': {
        const subj = await this.expand([n.w]);
        const s = subj.map(x => x.s).join(' ');
        const items = n.body.items;
        let i = 0, on = false;
        for (; i < items.length; i++) {
          const c = items[i].cmd;
          if (c && c.t === 'case') {
            if (on) break;
            const pats = await this.expand(c.pats);
            if (pats.some(pt => pat2re(pt).test(s))) on = true;
            continue;
          }
          if (on) { if (items[i].async) await this.background(c); else await this.cmd(c); }
        }
        return this.status;
      }
      case 'case': return '';
      case 'fn': {
        const names = await this.expand(n.names);
        for (const nm of names) {
          if (n.body) this.fns.set(nm.s, { body: n.body, src: n.src });
          else this.fns.delete(nm.s);
          this.dirty.add('fn#' + nm.s);
        }
        return '';
      }
      case 'match': {
        const subj = await this.expand([n.subj]);
        const pats = await this.expand(n.pats);
        for (const s of subj) for (const pt of pats) if (pat2re(pt).test(s.s)) return '';
        if (!subj.length && pats.some(pt => pt.s === '')) return '';
        return 'no match';
      }
    }
    throw err('rc: unknown node ' + n.t);
  }

  async expand(words) {
    const out = [];
    for (const w of words) for (const x of await this.word(w)) out.push(x);
    return out;
  }
  async word(w) {
    let acc = null;
    for (const a of w.parts) {
      const v = await this.atom(a);
      if (acc === null) { acc = v; continue; }
      if (!acc.length || !v.length) {
        if (!acc.length && !v.length) { acc = []; continue; }
        throw err('null list in concatenation');
      }
      if (acc.length === 1) acc = v.map(y => W(acc[0].s + y.s, catm(acc[0], y)));
      else if (v.length === 1) acc = acc.map(x => W(x.s + v[0].s, catm(x, v[0])));
      else if (acc.length === v.length) acc = acc.map((x, i) => W(x.s + v[i].s, catm(x, v[i])));
      else throw err('mismatched list lengths in concatenation');
    }
    return acc || [];
  }
  async atom(a) {
    switch (a.t) {
      case 'lit': return [W(a.s, a.q ? null : 'g'.repeat(a.s.length))];
      case 'var': case 'count': case 'join': {
        let name = a.name;
        if (typeof name !== 'string') { const n = await this.atom(name); if (n.length !== 1) throw err('variable name not singleton'); name = n[0].s; }
        let v = this.getv(name);
        if (a.t === 'count') return [W(String(v.length))];
        if (a.t === 'join') return [W(v.join(' '))];
        if (a.sub) {
          const subs = await this.expand(a.sub);
          const out = [];
          for (const s of subs) {
            const m = /^(\d+)(-(\d*))?$/.exec(s.s);
            if (!m) continue;
            const lo = +m[1], hi = m[2] ? (m[3] === '' ? v.length : +m[3]) : lo;
            for (let i = lo; i <= hi && i <= v.length; i++) if (i >= 1) out.push(v[i - 1]);
          }
          v = out;
        }
        return v.map(x => W(x));
      }
      case 'list': {
        const v = await this.expand(a.words);
        return v;
      }
      case 'cmdsub': {
        const out = await this.backquote(a.body);
        const ifs = this.vars.has('ifs') ? this.get('ifs').join('') : ' \t\n';
        const parts = [];
        let cur = '';
        for (const ch of out) { if (ifs.includes(ch)) { if (cur) parts.push(cur); cur = ''; } else cur += ch; }
        if (cur) parts.push(cur);
        return parts.map(x => W(x));
      }
      case 'psub': return [W(await this.procsub(a))];
    }
    throw err('bad word');
  }
  async backquote(body) {
    const p = this.p;
    await this.updenv();
    const [r, w] = await p.pipe();
    const parent = this;
    let pid;
    try {
      pid = await p.rfork(P9.RFPROC | P9.RFFDG, async cp => {
        await cp.dup(w, 1); await cp.close(w); await cp.close(r);
        const rc = parent.clone(cp); rc.interactive = false;
        await rc.list(body);
        return rc.status;
      });
    } finally { await p.close(w); }
    const bufs = [];
    try { for (;;) { const b = await p.read(r, 65536); if (!b.length) break; bufs.push(b); } }
    finally { await p.close(r); }
    const st = await this.waitfor(pid);
    void st;
    return P9.str(P9.concat(bufs));
  }
  async procsub(a) {
    const p = this.p;
    await this.updenv();
    const [r, w] = await p.pipe();
    const parent = this;
    const mine = a.dir === '<' ? r : w, theirs = a.dir === '<' ? w : r;
    await p.rfork(P9.RFPROC | P9.RFFDG | P9.RFNOWAIT, async cp => {
      await cp.dup(theirs, a.dir === '<' ? 1 : 0); await cp.close(theirs); await cp.close(mine);
      const rc = parent.clone(cp); rc.interactive = false;
      await rc.list(a.body);
      return rc.status;
    });
    await p.close(theirs);
    this.cleanup.push(mine);
    return '/fd/' + mine;
  }
  async globall(list) {
    const out = [];
    for (const w of list) {
      if (!hasmeta(w)) { out.push(w.s); continue; }
      const g = await this.glob(w);
      if (g.length) out.push(...g); else out.push(w.s);
    }
    return out;
  }
  async glob(w) {
    const p = this.p;
    const s = w.s;
    const abs = s.startsWith('/');
    const comps = [];
    let start = abs ? 1 : 0;
    for (let i = start; i <= s.length; i++) {
      if (i === s.length || s[i] === '/') {
        if (i > start) comps.push(W(s.slice(start, i), w.m.slice(start, i)));
        start = i + 1;
      }
    }
    let bases = [abs ? '/' : ''];
    for (let ci = 0; ci < comps.length; ci++) {
      const c = comps[ci], last = ci === comps.length - 1;
      const next = [];
      if (!hasmeta(c)) {
        for (const b of bases) next.push(b + (b && !b.endsWith('/') ? '/' : '') + c.s);
        if (last) {
          const ok = [];
          for (const x of next) { try { await p.stat(x); ok.push(x); } catch (e) { if (e.fatal) throw e; } }
          bases = ok;
        } else bases = next;
        continue;
      }
      const re = pat2re(c);
      for (const b of bases) {
        let fd;
        try { fd = await p.open(b || '.', P9.OREAD); } catch (e) { if (e.fatal) throw e; continue; }
        const names = [];
        try {
          for (;;) {
            const buf = await p.read(fd, 65536);
            if (!buf.length) break;
            for (const d of P9.unpackdirs(buf)) {
              if (!last && !(d.mode & P9.DMDIR)) continue;
              if (d.name[0] === '.' && c.s[0] !== '.') continue;
              if (re.test(d.name)) names.push(d.name);
            }
          }
        } catch (e) { if (e.fatal) throw e; }
        finally { await p.close(fd); }
        names.sort();
        for (const nm of names) next.push(b + (b && !b.endsWith('/') ? '/' : '') + nm);
      }
      bases = next;
      if (!bases.length) break;
    }
    return bases;
  }

  async simple(n) {
    const p = this.p;
    const vals = [];
    for (const a of n.assigns) vals.push({ name: a.name, val: a.val ? (await this.globall(await this.word(a.val))) : [] });
    if (!n.words.length && !n.block) {
      for (const { name, val } of vals) this.set(name, val);
      if (n.redirs.length) return this.withredirs(n.redirs, async () => '');
      return '';
    }
    const saved = vals.map(({ name }) => [name, this.vars.has(name) ? this.vars.get(name) : undefined]);
    for (const { name, val } of vals) this.set(name, val);
    try {
      if (n.block) return await this.cmd(n.block);
      let argv;
      const c0 = this.cleanup.length;
      try {
        argv = await this.globall(await this.expand(n.words));
        if (this.flags.x) await this.eprint(argv.map(P9.quote).join(' ') + '\n');
        if (!argv.length) return this.withredirs(n.redirs, async () => '');
        return await this.run(argv, n.redirs);
      } finally {
        const fds = this.cleanup.splice(c0);
        for (const fd of fds) await p.close(fd).catch(e => { if (e.fatal) throw e; });
      }
    } finally {
      for (const [name, v] of saved) { if (v === undefined) this.vars.delete(name); else this.vars.set(name, v); this.dirty.add(name); }
    }
  }
  async run(argv, redirs) {
    const name = argv[0];
    if (this.fns.has(name)) return this.withredirs(redirs, () => this.callfn(name, argv));
    if (BUILTINS.includes(name)) return this.withredirs(redirs, () => this.builtin(argv));
    return this.external(argv, redirs);
  }
  async callfn(name, argv) {
    const f = this.fns.get(name);
    const old = this.vars.get('*');
    this.vars.set('*', argv.slice(1));
    try {
      await this.list(f.body);
    } catch (e) { if (e instanceof Return) this.status = e.st; else throw e; }
    finally { if (old === undefined) this.vars.delete('*'); else this.vars.set('*', old); }
    return this.status;
  }
  async external(argv, redirs) {
    const p = this.p;
    await this.updenv();
    const parent = this;
    const pid = await p.rfork(P9.RFPROC | P9.RFFDG | P9.RFREND, async cp => {
      const rc = parent.clone(cp);
      cp.text = 'rc';
      try { await rc.applyredirs(redirs); }
      catch (e) { if (e.fatal) throw e; await rc.eprint('rc: ' + P9.errstr(e) + '\n'); return P9.errstr(e); }
      return rc.execpath(argv);
    });
    return this.waitfor(pid);
  }
  async execpath(argv) {
    const p = this.p, name = argv[0];
    const direct = name.includes('/') || name[0] === '#';
    const path = direct ? [''] : (this.vars.has('path') ? this.get('path') : ['.', '/bin']);
    let last = E.noent, tried = null;
    for (const d of path) {
      const full = direct ? name : (d === '' ? name : d.endsWith('/') ? d + name : d + '/' + name);
      try { await p.exec(full, argv); }
      catch (e) {
        if (e.fatal) throw e;
        const m = P9.errstr(e);
        if (m !== E.noent && m !== E.notdir) { await this.eprint(name + ': ' + m + '\n'); return m; }
        last = m; if (!tried || d === '/bin') tried = full;
      }
    }
    await this.eprint(name + ': ' + P9.quote(tried || name) + ' ' + last + '\n');
    return last;
  }
  async waitfor(pid) {
    const p = this.p;
    let interrupted = false;
    for (;;) {
      if (this.waited.has(pid)) { const w = this.waited.get(pid); this.waited.delete(pid); if (interrupted && this.interactive) throw err(E.intr); return w.status; }
      let w;
      try { w = await p.wait(); }
      catch (e) {
        if (e.fatal) throw e;
        if (P9.errstr(e) === E.intr) { interrupted = true; continue; }
        return '';
      }
      if (w.pid === pid) { if (interrupted && this.interactive) throw err(E.intr); return w.status; }
      this.waited.set(w.pid, w);
      if (this.waited.size > 200) this.waited.delete(this.waited.keys().next().value);
    }
  }
  async pipeline(n) {
    const p = this.p;
    await this.updenv();
    const k = n.cmds.length;
    const pids = [];
    let prevr = -1;
    const parent = this;
    for (let i = 0; i < k; i++) {
      let r = -1, w = -1;
      if (i < k - 1) [r, w] = await p.pipe();
      const lfd = i < k - 1 ? n.fds[i][0] : -1, rfd = i > 0 ? n.fds[i - 1][1] : -1;
      const myin = prevr, myout = w, myr = r;
      const cmd = n.cmds[i];
      pids.push(await p.rfork(P9.RFPROC | P9.RFFDG | P9.RFREND, async cp => {
        if (myin >= 0) { await cp.dup(myin, rfd); await cp.close(myin); }
        if (myout >= 0) { await cp.dup(myout, lfd); await cp.close(myout); }
        if (myr >= 0) await cp.close(myr);
        const rc = parent.clone(cp); rc.interactive = false;
        return rc.childrun(cmd);
      }));
      if (prevr >= 0) await p.close(prevr);
      if (w >= 0) await p.close(w);
      prevr = r;
    }
    const sts = [];
    for (const pid of pids) sts.push(await this.waitfor(pid));
    return sts.length > 1 && sts.every(x => x === '') ? '' : sts.join('|');
  }

  async applyredirs(redirs) {
    const p = this.p;
    for (const r of redirs) {
      if (r.op === 'dup') { await p.dup(r.fd2, r.fd); continue; }
      if (r.op === 'close') { try { await p.close(r.fd); } catch (e) { if (e.fatal) throw e; } continue; }
      let fd;
      if (r.op === 'here') fd = await this.heredoc(r);
      else {
        const t = await this.globall(await this.word(r.w));
        if (t.length !== 1) throw err('redirection target not singleton');
        const f = t[0];
        if (r.op === '>') fd = await p.create(f, P9.OWRITE, 0o666);
        else if (r.op === '<') fd = await p.open(f, P9.OREAD);
        else if (r.op === '<>') fd = await p.open(f, P9.ORDWR);
        else if (r.op === '>>') {
          try { fd = await p.open(f, P9.OWRITE); await p.seek(fd, 0, 2); }
          catch (e) { if (e.fatal) throw e; if (P9.errstr(e) !== E.noent) throw e; fd = await p.create(f, P9.OWRITE, 0o666); }
        }
        if (fd === undefined) throw err('bad redirection');
      }
      if (fd !== r.fd) { await p.dup(fd, r.fd); await p.close(fd); }
    }
  }
  async heredoc(r) {
    const p = this.p;
    let text = r.text || '';
    if (!r.quoted) text = await this.substhere(text);
    const [rd, wr] = await p.pipe();
    const data = P9.utf8(text);
    await p.rfork(P9.RFPROC | P9.RFFDG | P9.RFNOWAIT, async cp => {
      await cp.close(rd);
      if (data.length) await cp.write(wr, data);
      return '';
    });
    await p.close(wr);
    return rd;
  }
  async substhere(text) {
    let out = '', i = 0;
    while (i < text.length) {
      const j = text.indexOf('$', i);
      if (j < 0) { out += text.slice(i); break; }
      out += text.slice(i, j);
      const m = /^\$([A-Za-z0-9_*]+)(\^)?/.exec(text.slice(j));
      if (!m) { out += '$'; i = j + 1; continue; }
      out += this.getv(m[1]).join(' ');
      i = j + m[0].length;
    }
    return out;
  }
  async withredirs(redirs, fn) {
    if (!redirs || !redirs.length) return fn();
    const p = this.p;
    const saved = [];
    try {
      for (const r of redirs) {
        const fd = r.fd;
        let keep = -1;
        try { keep = await p.dup(fd, -1); } catch (e) { if (e.fatal) throw e; }
        saved.push([fd, keep]);
      }
      try { await this.applyredirs(redirs); }
      catch (e) { if (e.fatal) throw e; await this.prerr(P9.errstr(e)); return P9.errstr(e); }
      if (redirs.some(r => r.fd === 1)) await p.flush();
      return await fn();
    } finally {
      await p.flush().catch(e => { if (e.fatal) throw e; });
      for (let i = saved.length - 1; i >= 0; i--) {
        const [fd, keep] = saved[i];
        if (keep >= 0) { await p.dup(keep, fd); await p.close(keep); }
        else { try { await p.close(fd); } catch (e) { if (e.fatal) throw e; } }
      }
    }
  }

  async builtin(argv) {
    const p = this.p, name = argv[0];
    switch (name) {
      case 'cd': {
        let dir = argv[1];
        if (argv.length > 2) { await this.eprint('Usage: cd [directory]\n'); return 'usage'; }
        if (dir === undefined) { const h = this.get('home'); if (!h.length) { await this.prerr("can't cd without $home"); return 'no home'; } dir = h[0]; }
        const tries = dir[0] === '/' || dir[0] === '#' || dir.startsWith('./') || dir.startsWith('../') ? [dir] : (this.vars.has('cdpath') ? this.get('cdpath') : ['']).map(d => d === '' || d === '.' ? dir : d + '/' + dir);
        let last;
        for (const d of tries) {
          try { await p.chdir(d); if (d !== dir) await this.eprint(d + '\n'); return ''; }
          catch (e) { if (e.fatal) throw e; last = e; }
        }
        await this.eprint("can't cd " + dir + ': ' + P9.errstr(last) + '\n');
        return "can't cd";
      }
      case 'exit': { await p.flush().catch(() => { }); p.exits(argv.length > 1 ? argv.slice(1).join(' ') : this.status); return ''; }
      case 'exec': {
        if (argv.length < 2) return '';
        await this.updenv();
        const st = await this.execpath(argv.slice(1));
        p.exits(st);
        return st;
      }
      case 'eval': return this.runsrc(argv.slice(1).join(' ') + '\n');
      case '.': {
        let args = argv.slice(1);
        if (args[0] === '-i') args = args.slice(1);
        if (!args.length) { await this.eprint('Usage: . [-i] file [arg ...]\n'); return 'usage'; }
        let src;
        try { src = P9.str(await this.readfile(args[0])); }
        catch (e) { if (e.fatal) throw e; await this.prerr(args[0] + ': ' + P9.errstr(e)); return P9.errstr(e); }
        const old = this.vars.get('*');
        if (args.length > 1) this.vars.set('*', args.slice(1));
        try { return await this.runsrc(src); }
        finally { if (args.length > 1) { if (old === undefined) this.vars.delete('*'); else this.vars.set('*', old); } }
      }
      case 'shift': {
        const n = argv[1] === undefined ? 1 : parseInt(argv[1], 10);
        const a = this.get('*');
        if (isNaN(n) || n > a.length) { await this.prerr("can't shift that much"); return 'shift'; }
        this.vars.set('*', a.slice(n));
        return '';
      }
      case 'wait': {
        if (argv[1]) { const pid = parseInt(argv[1], 10); return this.waitfor(pid); }
        for (;;) {
          let w;
          try { w = await p.wait(); } catch (e) { if (e.fatal) throw e; break; }
          void w;
        }
        this.waited.clear();
        return '';
      }
      case 'rfork': {
        const map = { n: P9.RFNAMEG, N: P9.RFCNAMEG, e: P9.RFENVG, E: P9.RFCENVG, s: P9.RFNOTEG, f: P9.RFFDG, F: P9.RFCFDG, m: P9.RFNOMNT };
        const fl = argv[1] === undefined ? 'ens' : argv[1];
        let f = 0;
        for (const c of fl) { if (!map[c]) { await this.eprint('Usage: rfork [nNeEsfFm]\n'); return 'usage'; } f |= map[c]; }
        await p.rfork(f);
        if (f & (P9.RFENVG | P9.RFCENVG)) { this.dirty = new Set([...this.vars.keys()].filter(k => k !== '*')); for (const k of this.fns.keys()) this.dirty.add('fn#' + k); }
        return '';
      }
      case 'flag': {
        const f = argv[1];
        if (!f) return 'usage';
        if (argv[2] === '+') { this.flags[f] = true; return ''; }
        if (argv[2] === '-') { delete this.flags[f]; return ''; }
        return this.flags[f] ? '' : 'flag not set';
      }
      case 'whatis': {
        let st = '';
        for (const nm of argv.slice(1)) {
          if (this.fns.has(nm)) { await this.p.print('fn ' + P9.quote(nm) + ' ' + this.fns.get(nm).src + '\n'); continue; }
          if (this.vars.has(nm) || nm === 'status') { const v = this.getv(nm); await this.p.print(P9.quote(nm) + '=' + (v.length === 1 ? P9.quote(v[0]) : '(' + v.map(P9.quote).join(' ') + ')') + '\n'); continue; }
          if (BUILTINS.includes(nm)) { await this.p.print('builtin ' + nm + '\n'); continue; }
          let found = null;
          for (const d of this.vars.has('path') ? this.get('path') : ['.', '/bin']) {
            const full = nm.includes('/') ? nm : d + '/' + nm;
            try { const dd = await p.stat(full); if (!(dd.mode & P9.DMDIR)) { found = full; break; } } catch (e) { if (e.fatal) throw e; }
            if (nm.includes('/')) break;
          }
          if (found) await this.p.print(found + '\n');
          else { await this.eprint(nm + ': not found\n'); st = 'not found'; }
        }
        await p.flush();
        return st;
      }
      case 'builtin': {
        if (argv.length < 2) return '';
        if (BUILTINS.includes(argv[1])) return this.builtin(argv.slice(1));
        return this.external(argv.slice(1), []);
      }
    }
    return '';
  }

  async interact() {
    const p = this.p;
    let buf = '';
    const rd = new P9.Utf8Stream();
    let pending = '';
    for (;;) {
      const pr = this.get('prompt');
      await this.p.print(buf === '' ? (pr.length ? pr[0] : '% ') : (pr.length > 1 ? pr[1] : '\t'));
      await p.flush();
      let line = null;
      for (;;) {
        const nl = pending.indexOf('\n');
        if (nl >= 0) { line = pending.slice(0, nl + 1); pending = pending.slice(nl + 1); break; }
        let b;
        try { b = await p.read(0, 8192); }
        catch (e) {
          if (e.fatal) throw e;
          if (P9.errstr(e) === E.intr) { buf = ''; pending = ''; await p.print('\n'); line = ''; break; }
          throw e;
        }
        if (!b.length) { if (pending) { line = pending; pending = ''; break; } return this.status; }
        pending += rd.push(b);
      }
      if (line === '') continue;
      buf += line;
      let r;
      try { r = parseline(buf); }
      catch (e) {
        if (e.incomplete) continue;
        if (e.syntax) { await this.prerr(e.message); buf = ''; this.status = 'syntax error'; continue; }
        throw e;
      }
      buf = buf.slice(r.used);
      if (buf.trim() === '') buf = '';
      try { await this.list(r.ast); }
      catch (e) {
        if (e.fatal) throw e;
        if (e instanceof Break || e instanceof Return) continue;
        const m = P9.errstr(e);
        if (m === E.intr) { this.status = 'interrupted'; await p.flush().catch(() => { }); continue; }
        await this.prerr(m);
        this.status = m;
      }
    }
  }
}
P9.Rc = Rc;

const origcmd = Rc.prototype.cmd;
Rc.prototype.cmd = async function (n) {
  try { return await origcmd.call(this, n); }
  catch (e) {
    if (e.fatal || e instanceof Break || e instanceof Return) throw e;
    const m = P9.errstr(e);
    if (m === E.intr && this.interactive) throw e;
    if (m === E.intr) throw e;
    await this.prerr(m);
    this.status = m;
    return m;
  }
};

P9.prog('rc', async function rc(p) {
  const args = p.args.slice(1);
  const sh = new P9.Rc(p);
  let cmd = null, i = 0, login = false;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { i++; break; }
    if (!/^-[a-z]+$/.test(a)) break;
    for (const f of a.slice(1)) {
      if (f === 'c') { cmd = args[++i]; if (cmd === undefined) { await p.eprint('rc: -c needs an argument\n'); return 'usage'; } }
      else if (f === 'i') sh.interactive = true;
      else if (f === 'l') login = true;
      else if ('exvrsI'.includes(f)) sh.flags[f] = true;
      else { await p.eprint('rc: unknown flag -' + f + '\n'); return 'usage'; }
    }
  }
  const rest = args.slice(i);
  const mark = k => { if (sh.interactive && P9.T0 && !P9.T0[k]) P9.T0[k] = performance.now(); };
  mark('rcstart');
  await sh.importenv();
  mark('rcenv');
  sh.vars.set('pid', [String(p.pid)]);
  if (!sh.vars.has('path')) sh.vars.set('path', ['.', '/bin']);
  if (!sh.vars.has('prompt')) sh.vars.set('prompt', ['% ', '\t']);
  if (!sh.vars.has('ifs')) sh.vars.set('ifs', [' \t\n']);
  sh.vars.set('0', [cmd !== null ? 'rc' : rest.length ? rest[0] : 'rc']);
  if (login) {
    const home = sh.get('home')[0];
    if (home) {
      try { await p.stat(home + '/lib/profile'); await sh.builtin(['.', home + '/lib/profile']); }
      catch (e) { if (e.fatal) throw e; }
    }
  }
  if (cmd !== null) { sh.vars.set('*', rest); return sh.runsrc(cmd + '\n'); }
  if (rest.length) {
    sh.vars.set('*', rest.slice(1));
    let src;
    try { src = P9.str(await sh.readfile(rest[0])); }
    catch (e) { if (e.fatal) throw e; await p.eprint('rc: ' + rest[0] + ': ' + P9.errstr(e) + '\n'); return P9.errstr(e); }
    if (src.startsWith('#!')) src = src.slice(src.indexOf('\n') + 1);
    return sh.runsrc(src.endsWith('\n') ? src : src + '\n');
  }
  mark('rcprofile');
  if (sh.interactive) {
    p.setnotify(note => note === 'interrupt' || note === 'alarm' || note.startsWith('sys: write on closed pipe'));
    return sh.interact();
  }
  const bufs = [];
  for (;;) { const b = await p.read(0, 65536); if (!b.length) break; bufs.push(b); }
  return sh.runsrc(P9.str(P9.concat(bufs)) + '\n');
}, `
NAME
     rc, cd, eval, exec, exit, flag, rfork, shift, wait, whatis, ., ~ - command language

SYNOPSIS
     rc [ -eilvx ] [ -c command ] [ file [ arg ... ] ]

DESCRIPTION
     Rc is the command interpreter. It reads command lines from
     its input (or a file, or -c), and runs them.

     Words are separated by blanks; quote with '...' ('' inside
     is a quote). There is no other quoting and no word
     splitting of variable values.

     Variables hold lists:  a=(x y z)  $a  $#a (count)  $"a (joined
     with spaces)  $a(2) $a(2-) (subscripts)  $* $1 (arguments).
     $status is the exit status of the last command; empty means
     success. A^b concatenates pairwise; adjacent words are
     joined by a free caret: $a.c is $a^.c.

     cmd1 | cmd2, cmd1 |[2] cmd2 (pipe fd 2), cmd & (background,
     $apid is its pid), a && b, a || b, ! cmd, @ cmd (subshell),
     { list }, if(list) cmd, if not cmd, for(i in list) cmd,
     for(i) cmd (over $*), while(list) cmd, switch(word){case
     pattern ...; cmds}, ~ subject pattern ... (match), fn name
     {list} (define), fn name (delete), \`{cmd} (output as a list,
     split on $ifs), <{cmd} and >{cmd} (a /fd file connected to
     cmd).

     Redirections: >file >>file <file <>file >[2]file >[2=1]
     (dup) >[2=] (close) <<EOF (here document; <<'EOF' does no
     $ substitution). Patterns: * ? [abc] [~abc] [a-z].

     Builtins: . file, builtin cmd, cd [dir], eval, exec cmd,
     exit [status], flag f [+-], rfork [nNeEsfFm], shift [n],
     wait [pid], whatis name.

     Variables are exported through /env, lists separated by
     NULs; functions as /env/fn#name. Commands are found by
     $path, a list (default . /bin).

     -c run the command; -i interactive (prompt from $prompt);
     -l login: run $home/lib/profile; -e exit on failure;
     -x print commands before running them.

DIFFERENCES FROM PLAN 9
     Background commands get their own note group, so an
     interrupt typed at the window does not kill them.

SEE ALSO
     sh(1), env(3), proc(3)
`);
})();
