// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;

class SamFile {
  constructor(name, text) {
    this.name = name || ''; this.text = text || '';
    this.dot = [0, 0]; this.mark = [0, 0];
    this.dirty = false; this.undo = []; this.edits = null;
  }
}
P9.SamFile = SamFile;

class Needmore extends Error { }
function parser(src) {
  let i = 0;
  const fail = m => { throw err(m); };
  const ws = () => { while (src[i] === ' ' || src[i] === '\t') i++; };
  const delim = d => {
    let s = '';
    while (i < src.length && src[i] !== d && src[i] !== '\n') {
      if (src[i] === '\\' && i + 1 < src.length) {
        if (src[i + 1] === d) { s += d; i += 2; continue; }
        s += src[i] + src[i + 1]; i += 2; continue;
      }
      s += src[i++];
    }
    if (src[i] === d) i++;
    return s;
  };
  const re = d => { const s = delim(d); return s; };
  const number = () => { let s = ''; while (src[i] >= '0' && src[i] <= '9') s += src[i++]; return s; };
  function simple() {
    ws();
    const c = src[i];
    if (c === '#') { i++; const n = number(); return { t: '#', n: n === '' ? 1 : +n }; }
    if (c >= '0' && c <= '9') return { t: 'line', n: +number() };
    if (c === '/' || c === '?') { i++; return { t: c, re: re(c) }; }
    if (c === '$') { i++; return { t: '$' }; }
    if (c === '.') { i++; return { t: '.' }; }
    if (c === "'") { i++; return { t: "'" }; }
    if (c === '"') { i++; return { t: '"', re: re('"') }; }
    return null;
  }
  const starts = c => c !== undefined && (c === '#' || (c >= '0' && c <= '9') || c === '/' || c === '?' || c === '$' || c === '.' || c === "'");
  function rel() {
    let a = simple();
    for (;;) {
      ws();
      const c = src[i];
      if (c === '+' || c === '-') {
        i++;
        ws();
        let b = starts(src[i]) && src[i] !== '.' && src[i] !== '$' && src[i] !== "'" ? simple() : null;
        if (!b) b = { t: 'line', n: 1 };
        a = { t: c, l: a || { t: '.' }, r: b };
      } else if (a && starts(c) && c !== '.' && c !== '$' && c !== "'") {
        a = { t: '+', l: a, r: simple() };
      } else return a;
    }
  }
  function addr() {
    let a = rel();
    ws();
    while (src[i] === ',' || src[i] === ';') {
      const op = src[i++];
      const b = rel();
      a = { t: op, l: a || { t: 'line', n: 0 }, r: b || { t: '$' } };
      ws();
    }
    return a;
  }
  function text() {
    ws();
    const c = src[i];
    if (c === '\n' || c === undefined) {
      if (c === '\n') i++;
      const lines = [];
      for (;;) {
        if (i >= src.length) throw new Needmore();
        let e = src.indexOf('\n', i);
        if (e < 0) throw new Needmore();
        const l = src.slice(i, e);
        i = e + 1;
        if (l === '.') return lines.map(x => x + '\n').join('');
        lines.push(l);
      }
    }
    i++;
    const s = delim(c);
    return s.replace(/\\(.)/g, (m, x) => x === 'n' ? '\n' : x === 't' ? '\t' : x === '\\' ? '\\' : '\\' + x);
  }
  const rest = () => { const e = src.indexOf('\n', i); const s = src.slice(i, e < 0 ? src.length : e); i = e < 0 ? src.length : e + 1; return s.trim(); };
  function cmd() {
    while (i < src.length && /[\s;]/.test(src[i])) i++;
    if (i >= src.length) return null;
    const c = { a: addr() };
    ws();
    let op = src[i];
    if (op === undefined || op === '\n') { i++; return Object.assign(c, { op: c.a ? 'addr' : 'nop' }); }
    i++;
    c.op = op;
    switch (op) {
      case 'a': case 'c': case 'i': c.text = text(); break;
      case 's': {
        let n = number();
        c.n = n === '' ? 1 : +n;
        ws();
        const d = src[i++];
        if (!d || /[\sa-zA-Z0-9]/.test(d)) fail('bad delimiter for s');
        c.re = re(d);
        c.rep = delim(d);
        c.g = false;
        if (src[i] === 'g') { c.g = true; i++; }
        break;
      }
      case 'm': case 't': c.to = addr(); if (!c.to) fail('address expected after ' + op); break;
      case 'x': case 'y': case 'g': case 'v': case 'X': case 'Y': {
        ws();
        const d = src[i];
        if (d === undefined || /[\sa-zA-Z0-9{]/.test(d)) { if (op === 'x' || op === 'y') { c.re = null; } else fail('regexp expected after ' + op); }
        else { i++; c.re = re(d); }
        ws();
        c.body = src[i] === undefined || src[i] === '\n' ? { op: 'p', a: null } : cmd();
        break;
      }
      case '{': {
        c.body = [];
        for (;;) {
          while (i < src.length && /[\s;]/.test(src[i])) i++;
          if (i >= src.length) throw new Needmore();
          if (src[i] === '}') { i++; break; }
          c.body.push(cmd());
        }
        break;
      }
      case '}': fail('unmatched }'); break;
      case '|': case '<': case '>': case '!': c.arg = rest(); break;
      case 'w': case 'e': case 'r': case 'f': case 'b': case 'B': case 'D': c.arg = rest(); break;
      case 'p': case 'd': case '=': case 'k': case 'u': case 'q': case 'Q': case 'n': case 'P':
        if (op === '=' && src[i] === '#') { i++; c.chars = true; }
        if (op === 'u') { const n = number(); c.n = n === '' ? 1 : +n; }
        break;
      default: fail('unknown command `' + op + "'");
    }
    return c;
  }
  const cmds = [];
  for (;;) { const c = cmd(); if (!c) break; cmds.push(c); }
  return cmds;
}

function lineaddr(t, l, a, sign) {
  let p, n;
  const q = [a[0], a[1]];
  if (sign >= 0) {
    if (l === 0) {
      if (sign === 0 || q[1] === 0) return [0, 0];
      q[0] = q[1]; p = q[1] - 1;
    } else {
      if (sign === 0 || q[1] === 0) { p = 0; n = 1; }
      else { p = q[1] - 1; n = t[p++] === '\n' ? 1 : 0; }
      while (n < l) { if (p >= t.length) throw err('address out of range'); if (t[p++] === '\n') n++; }
      q[0] = p;
    }
    while (p < t.length && t[p++] !== '\n');
    q[1] = p;
  } else {
    p = q[0];
    if (l === 0) q[1] = q[0];
    else {
      for (n = 0; n < l;) {
        if (p === 0) throw err('address out of range');
        const c = t[p - 1];
        if (c !== '\n' || ++n !== l) p--;
      }
      q[1] = p;
      if (p > 0) p--;
    }
    while (p > 0 && t[p - 1] !== '\n') p--;
    q[0] = p;
  }
  return q;
}

class Sam {
  constructor(io) { this.io = io; this.files = []; this.cur = null; this.lastre = null; }
  regexp(s) {
    if (s === '' || s === undefined || s === null) { if (!this.lastre) throw err('no previous regular expression'); return this.lastre; }
    return (this.lastre = new P9.Regexp(s));
  }
  file() { if (!this.cur) throw err('no current file'); return this.cur; }
  search(f, re, from, back) {
    const t = f.text;
    if (back) {
      let m = re.last(t, from);
      if (!m || (m[1] === from && m[0] === from)) { const m2 = re.last(t, from > 0 ? from - 1 : 0); if (m2 && m2[1] <= from && !(m2[0] === from)) m = m2; }
      if (!m) m = re.last(t, t.length);
      if (!m) throw err('no match for ' + re.source);
      return [m[0], m[1]];
    }
    let m = re.exec(t, from);
    if (m && m[0] === m[1] && m[0] === from && from < t.length) m = re.exec(t, from + 1);
    if (!m) m = re.exec(t, 0);
    if (!m) throw err('no match for ' + re.source);
    return [m[0], m[1]];
  }
  resolve(f, a, dot) {
    if (!a) return dot;
    const t = f.text;
    switch (a.t) {
      case '#': if (a.n > t.length) throw err('address out of range'); return [a.n, a.n];
      case 'line': return lineaddr(t, a.n, [0, 0], 0);
      case '$': return [t.length, t.length];
      case '.': return dot;
      case "'": return f.mark;
      case '/': return this.search(f, this.regexp(a.re), dot[1], false);
      case '?': return this.search(f, this.regexp(a.re), dot[0], true);
      case '+': case '-': {
        const l = this.resolve(f, a.l, dot);
        const r = a.r;
        if (r.t === 'line') return lineaddr(t, r.n, l, a.t === '+' ? 1 : -1);
        if (r.t === '#') { const q = a.t === '+' ? l[1] + r.n : l[0] - r.n; if (q < 0 || q > t.length) throw err('address out of range'); return [q, q]; }
        if (r.t === '/' || r.t === '?') return this.search(f, this.regexp(r.re), a.t === '+' ? (r.t === '/' ? l[1] : l[0]) : l[0], a.t === '-' || r.t === '?');
        return this.resolve(f, r, l);
      }
      case ',': case ';': {
        const l = this.resolve(f, a.l, dot);
        const r = this.resolve(f, a.r, a.t === ';' ? l : dot);
        if (l[0] > r[1]) throw err('addresses out of order');
        return [l[0], r[1]];
      }
    }
    throw err('bad address');
  }

  change(f, q0, q1, s) { f.edits.push([q0, q1, s]); }
  commit(f) {
    const ed = f.edits;
    f.edits = null;
    if (!ed.length) return false;
    ed.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let k = 1; k < ed.length; k++) if (ed[k][0] < ed[k - 1][1]) throw err('changes not in sequence');
    f.undo.push({ text: f.text, dot: f.dot.slice() });
    if (f.undo.length > 100) f.undo.shift();
    let out = '', p = 0, delta = 0, first = null, last = null;
    for (const [q0, q1, s] of ed) {
      out += f.text.slice(p, q0) + s;
      p = q1;
      const n0 = q0 + delta;
      if (first === null) first = n0;
      last = n0 + s.length;
      delta += s.length - (q1 - q0);
    }
    out += f.text.slice(p);
    f.text = out; f.dirty = true;
    f.dot = [first, last];
    if (f.mark[1] > out.length) f.mark = [out.length, out.length];
    return true;
  }

  async run(src, more) {
    let cmds;
    try { cmds = parser(src); }
    catch (e) { if (e instanceof Needmore) { if (more) return 'more'; throw err('unexpected end of command'); } throw e; }
    for (const c of cmds) {
      if (c.op === 'nop') continue;
      const f = this.cur;
      const top = ['u', 'q', 'Q', 'e', 'b', 'B', 'D', 'n', 'f', 'w', 'r'].includes(c.op) ? null : this.file();
      if (top) top.edits = [];
      try {
        const r = await this.cmd(c, top || f, top ? top.dot : f && f.dot);
        if (r === 'quit') return 'quit';
        if (top) {
          if (!this.commit(top) && r) top.dot = r;
        }
      } finally { if (top) top.edits = null; }
    }
    return '';
  }
  async cmd(c, f, dot) {
    const io = this.io;
    const at = () => this.resolve(f, c.a, dot);
    switch (c.op) {
      case 'addr': { const q = at(); await io.print(f.text.slice(q[0], q[1])); return q; }
      case 'p': { const q = at(); await io.print(f.text.slice(q[0], q[1])); return q; }
      case '=': {
        const q = at();
        if (c.chars) await io.print('#' + q[0] + (q[1] !== q[0] ? ',#' + q[1] : '') + '\n');
        else {
          const l0 = f.text.slice(0, q[0]).split('\n').length;
          const l1 = f.text.slice(0, Math.max(q[0], q[1] - 1)).split('\n').length;
          await io.print((q[1] > q[0] && l1 !== l0 ? l0 + ',' + l1 : String(l0)) + '; #' + q[0] + (q[1] !== q[0] ? ',#' + q[1] : '') + '\n');
        }
        return q;
      }
      case 'a': { const q = at(); this.change(f, q[1], q[1], c.text); return [q[1], q[1] + c.text.length]; }
      case 'i': { const q = at(); this.change(f, q[0], q[0], c.text); return [q[0], q[0] + c.text.length]; }
      case 'c': { const q = at(); this.change(f, q[0], q[1], c.text); return [q[0], q[0] + c.text.length]; }
      case 'd': { const q = at(); this.change(f, q[0], q[1], ''); return [q[0], q[0]]; }
      case 's': {
        const q = at(), re = this.regexp(c.re), t = f.text;
        let k = q[0], n = 0, any = false;
        while (k <= q[1]) {
          const m = re.exec(t, k, q[1]);
          if (!m) break;
          n++;
          if (n >= c.n && (c.g || n === c.n)) { this.change(f, m[0], m[1], P9.regsub(c.rep, t, m)); any = true; if (!c.g) break; }
          k = m[1] > m[0] ? m[1] : m[0] + 1;
        }
        if (!any) throw err('no substitution');
        return q;
      }
      case 'm': case 't': {
        const q = at(), to = this.resolve(f, c.to, dot), s = f.text.slice(q[0], q[1]);
        if (c.op === 'm' && to[1] > q[0] && to[1] < q[1]) throw err('move overlaps itself');
        this.change(f, to[1], to[1], s);
        if (c.op === 'm') this.change(f, q[0], q[1], '');
        return q;
      }
      case 'k': f.mark = at(); return null;
      case 'x': case 'y': {
        const q = at(), t = f.text;
        const re = c.re === null ? new P9.Regexp('.*\\n') : this.regexp(c.re);
        const ranges = [];
        let k = q[0], prev = q[0];
        while (k <= q[1]) {
          const m = re.exec(t, k, q[1]);
          if (!m) break;
          if (c.op === 'x') ranges.push([m[0], m[1]]);
          else ranges.push([prev, m[0]]);
          prev = m[1];
          k = m[1] > m[0] ? m[1] : m[0] + 1;
        }
        if (c.op === 'y') ranges.push([prev, q[1]]);
        let last = q;
        for (const r of ranges) {
          await (this.io.yield ? this.io.yield() : null);
          const rr = await this.cmd(c.body, f, r);
          if (rr) last = rr;
        }
        return last;
      }
      case 'g': case 'v': {
        const q = at();
        const m = this.regexp(c.re).exec(f.text, q[0], q[1], true, true);
        if (!!m === (c.op === 'g')) return this.cmd(c.body, f, q);
        return q;
      }
      case '{': {
        const q = at();
        let r = q;
        for (const b of c.body) { const x = await this.cmd(b, f, q); if (x) r = x; }
        return r;
      }
      case '|': case '<': case '>': case '!': {
        const q = c.op === '!' ? dot : at();
        const input = c.op === '<' || c.op === '!' ? '' : f.text.slice(q[0], q[1]);
        const out = await io.shell(c.arg, input);
        if (c.op === '>' || c.op === '!') { await io.print(out); if (c.op === '!') await io.print('!\n'); return q; }
        this.change(f, q[0], q[1], out);
        return [q[0], q[0] + out.length];
      }
      case 'u': {
        f = this.file();
        for (let k = 0; k < c.n; k++) {
          const u = f.undo.pop();
          if (!u) throw err('nothing to undo');
          f.text = u.text; f.dot = u.dot; f.dirty = true;
        }
        return null;
      }
      case 'w': {
        f = this.file();
        const name = c.arg || f.name;
        if (!name) throw err('no file name');
        const q = c.a ? this.resolve(f, c.a, f.dot) : [0, f.text.length];
        const s = f.text.slice(q[0], q[1]);
        await io.write(name, s);
        if (!c.a && (!f.name || name === f.name)) { f.name = name; f.dirty = false; }
        await io.print(name + ': #' + s.length + '\n');
        return null;
      }
      case 'e': case 'B': {
        const name = c.arg || (this.cur && this.cur.name);
        if (!name) throw err('no file name');
        if (c.op === 'e' && this.cur && this.cur.dirty && !this.cur.warned) { this.cur.warned = true; throw err('file ' + this.cur.name + ' is modified; e again discards'); }
        let text = '';
        try { text = await io.read(name); } catch (e) { if (e.fatal) throw e; if (c.op === 'e') throw e; }
        if (c.op === 'e' && this.cur) { this.cur.text = text; this.cur.name = name; this.cur.dot = [0, 0]; this.cur.dirty = false; this.cur.undo = []; this.cur.warned = false; }
        else this.add(name, text);
        return null;
      }
      case 'r': {
        f = this.file();
        const q = c.a ? this.resolve(f, c.a, f.dot) : f.dot;
        const text = await io.read(c.arg);
        f.edits = [];
        this.change(f, q[0], q[1], text);
        this.commit(f);
        return null;
      }
      case 'f': { f = this.file(); if (c.arg) f.name = c.arg; await io.print(this.fline(f)); return null; }
      case 'b': {
        const g = this.files.find(x => x.name === c.arg);
        if (!g) throw err('no such file `' + c.arg + "'");
        this.cur = g; await io.print(this.fline(g)); return null;
      }
      case 'D': {
        const g = c.arg ? this.files.find(x => x.name === c.arg) : this.cur;
        if (!g) throw err('no such file');
        this.files = this.files.filter(x => x !== g);
        if (this.cur === g) this.cur = this.files[0] || null;
        return null;
      }
      case 'n': for (const g of this.files) await io.print(this.fline(g)); return null;
      case 'q': {
        const d = this.files.find(g => g.dirty && !g.qwarned);
        if (d) { d.qwarned = true; throw err('changed file `' + d.name + "'"); }
        return 'quit';
      }
      case 'Q': return 'quit';
    }
    throw err('unknown command');
  }
  addrof(f, s, dot) {
    let cmds;
    try { cmds = parser(s + '\n'); } catch (e) { throw err('bad address ' + s); }
    if (cmds.length !== 1 || cmds[0].op !== 'addr') throw err('bad address ' + s);
    return this.resolve(f, cmds[0].a, dot || f.dot);
  }
  fline(g) { return (g.dirty ? "'" : ' ') + '-' + (g === this.cur ? '.' : ' ') + ' ' + g.name + '\n'; }
  add(name, text) { const g = new SamFile(name, text); this.files.push(g); this.cur = g; return g; }
}
P9.Sam = Sam;

P9.shellpipe = async function (p, line, input, o) {
  const [ia, ib] = await p.pipe();
  const [oa, ob] = await p.pipe();
  const pid = await p.rfork(P9.RFPROC | P9.RFFDG | (o && o.env ? P9.RFENVG : 0), async cp => {
    await cp.dup(ib, 0); await cp.dup(ob, 1);
    if (o && o.err) await cp.dup(ob, 2);
    if (o && o.env) for (const [k, v] of Object.entries(o.env)) await cp.writefile('/env/' + k, v + '\0');
    for (const x of [ia, ib, oa, ob]) await cp.close(x);
    await cp.exec('/bin/rc', ['rc', '-c', line]);
  });
  await p.close(ib); await p.close(ob);
  await p.rfork(P9.RFPROC | P9.RFFDG, async cp => {
    for (const x of [oa]) await cp.close(x);
    const b = P9.utf8(input);
    if (b.length) await cp.write(ia, b).catch(() => { });
    await cp.close(ia);
    return '';
  });
  await p.close(ia);
  const bufs = []; let n = 0;
  for (;;) { const b = await p.read(oa, 65536); if (!b.length) break; bufs.push(b); n += b.length; }
  await p.close(oa);
  for (let k = 0; k < 2; k++) { const w = await p.wait(); void w; }
  void pid;
  return P9.str(P9.concat(bufs, n));
};
function procio(p) {
  return {
    print: s => p.write(1, s),
    shell: (line, input) => P9.shellpipe(p, line, input),
    read: async name => P9.str(await p.readfile(name)),
    write: (name, s) => p.writefile(name, s),
    yield: () => p.yield(),
  };
}

P9.cmd('sam', '[-d] [file ...]', async function (p) {
  const { args } = P9.arg(p, 'de:');
  const sam = new Sam(procio(p));
  for (const a of args) {
    let text = '';
    try { text = P9.str(await p.readfile(a)); } catch (e) { if (e.fatal) throw e; await p.warn(a + ': ' + P9.errstr(e)); }
    sam.add(a, text);
  }
  if (sam.files.length > 1) await p.write(1, sam.files.map(g => sam.fline(g)).join(''));
  if (!sam.files.length) sam.add('', '');
  sam.cur = sam.files[0];
  let pending = '';
  for await (const line of p.lines(0)) {
    pending += line + '\n';
    try {
      const r = await sam.run(pending, true);
      if (r === 'more') continue;
      pending = '';
      if (r === 'quit') break;
    } catch (e) {
      if (e.fatal) throw e;
      pending = '';
      await p.write(1, '?' + P9.errstr(e) + '\n');
    }
  }
  return '';
}, `
NAME
     sam, ssam - structural regular expression editor

SYNOPSIS
     sam [ -d ] [ file ... ]
     ssam [ -n ] [ -f script ] [ script ] [ file ... ]

DESCRIPTION
     Sam edits files by commands read from standard input, as
     sam -d does in Plan 9; the window is acme(1). Errors are
     reported as ?message.

     Addresses select ranges of characters: #n (after n
     characters), n (line n), /re/ and ?re? (the next or previous
     match, wrapping), $, ., ' (the mark), a1+a2 and a1-a2 (a2
     counted from a1, lines by default), a1,a2 and a1;a2 (from
     a1 to a2; ; makes a1 dot first). 0 is the start, , all.

          a/text/  i/text/  c/text/   append, insert, change; or
                                      the text on the lines that
                                      follow, ended by .
          d  p  =  =#                 delete, print, line, chars
          s/re/rep/[g]  sN/re/rep/    substitute (& \\1..\\9)
          m a  t a                    move, copy after a
          x/re/ cmd                   run cmd for each match in dot
          y/re/ cmd                   ... for each text between
          g/re/ cmd  v/re/ cmd        run cmd if dot does (not) match
          { cmd ... }                 group: each sees the same dot
          | cmd  < cmd  > cmd  ! cmd  pipe dot through, replace dot
                                      by, send dot to, run, with rc
          k  u[n]                     mark, undo
          e f  r f  w f  f n  b f  B f  D  n  q  Q   files

     The changes of one command are made together at its end, to
     the text as it was before it; overlapping changes are an
     error. x with no expression loops over lines.

     Ssam applies a script to the files (or standard input) and
     writes the result to standard output: the stream editor's
     use of sam. -n prints only what the script prints.

EXAMPLES
          ssam 'x/fish/ c/cat/' /tmp/f
          ssam ',x/[a-z]+/ g/^the$/ c/THE/' notes
          echo ',x/ +/ c/ /' | sam -d file    (then w, q)

SEE ALSO
     ed(1), sed(1), acme(1), regexp(6)
`);

P9.cmd('ssam', '[-n] [-f script] [script] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'nf:');
  let script, files = args;
  if (f.f) script = P9.str(await p.readfile(f.f));
  else { if (!files.length) throw Object.assign(new P9.P9Error('usage'), { usage: '' }); script = files[0]; files = files.slice(1); }
  let text = '';
  for await (const { fd } of p.inputs(files)) text += await p.readtext(fd);
  const out = [];
  const io = procio(p);
  io.print = s => { out.push(s); };
  const sam = new Sam(io);
  sam.add('', text).dot = [0, text.length];
  try { await sam.run(script + '\n', false); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  await p.write(1, out.join('') + (f.n ? '' : sam.cur.text));
  return '';
}, null);
P9.man['1/ssam'] = P9.man['1/sam'];
})();
