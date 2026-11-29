// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;
const J = P9.J, OP = J.OP;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

const LIM = { src: 4 << 20, toks: 2000000, incdepth: 32, nest: 200, macroargs: 64, strlen: 1 << 20, data: 16 << 20, text: 16 << 20, syms: 200000 };

const PUNCT3 = ['...', '<<=', '>>='];
const PUNCT2 = ['->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '##'];
const PUNCT1 = '+-*/%&|^~!<>=?:;,.()[]{}#';
class Fail { constructor(msg) { this.msg = msg; } }
const fail = (t, msg) => { throw new Fail((t ? t.file + ':' + t.line + ': ' : '') + msg); };
const ESC = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, '\\': 92, "'": 39, '"': 34, '?': 63 };

function decfloat(txt) {
  const m = /^([0-9]*)\.?([0-9]*)(?:[eE]([+-]?[0-9]+))?$/.exec(txt);
  let M = BigInt((m[1] + m[2]).replace(/^0+(?=.)/, '') || '0'), E = Number(m[3] || 0) - m[2].length;
  if (M === 0n) return 0;
  const digits = M.toString().length;
  if (E + digits > 60) return Infinity;
  if (E + digits < -60) return 0;
  if (E >= 0) return J.roundbin(M * 10n ** BigInt(E), 0, true);
  const D = 10n ** BigInt(-E), k = Math.max(0, D.toString(2).length - M.toString(2).length + 30);
  const q = (M << BigInt(k)) / D, sticky = (M << BigInt(k)) % D !== 0n ? 1n : 0n;
  return J.roundbin(q << 1n | sticky, -k - 1, true);
}
function lex(src, file) {
  if (src.length > LIM.src) throw new Fail(file + ': file too large');
  const toks = [];
  let i = 0, line = 1, sp = true, wide = false, ucn = false;
  const n = src.length;
  const T = (t, v, s) => { const k = { t, v, s, file, line, sp }; toks.push(k); sp = false; if (toks.length > LIM.toks) throw new Fail(file + ':' + line + ': too many tokens'); return k; };
  const escape = (q) => {
    i++;
    const c = src[i];
    if (c === undefined) fail({ file, line }, 'unterminated literal');
    if (c in ESC) { i++; return ESC[c]; }
    if (c === 'u' || c === 'U') {
      const nd = c === 'u' ? 4 : 8, h = /^[0-9a-fA-F]*/.exec(src.slice(i + 1, i + 1 + nd))[0];
      if (!new RegExp('^[0-9a-fA-F]{' + nd + '}$').test(h)) fail({ file, line }, 'bad universal character name \\' + c + h);
      const v = parseInt(h, 16);
      if (v > 0x10ffff || (v >= 0xd800 && v <= 0xdfff) || (v < 0xa0 && v !== 0x24 && v !== 0x40 && v !== 0x60)) fail({ file, line }, 'bad universal character name \\' + c + h);
      i += 1 + nd; ucn = true; return v;
    }
    if (c === 'x') {
      let j = i + 1, v = 0;
      while (j < n && /[0-9a-fA-F]/.test(src[j]) && j - i <= 8) { v = v * 16 + parseInt(src[j], 16); j++; }
      if (j === i + 1) fail({ file, line }, 'bad \\x escape');
      i = j; return v >>> 0;
    }
    if (c >= '0' && c <= '7') {
      let j = i, v = 0;
      while (j < n && j < i + 3 && src[j] >= '0' && src[j] <= '7') { v = v * 8 + (src.charCodeAt(j) - 48); j++; }
      i = j; return wide ? v : v & 0xff;
    }
    fail({ file, line }, 'unknown escape \\' + c + ' in ' + q);
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { T('nl', '\n', '\n'); line++; i++; sp = true; continue; }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; line++; continue; }
    if (c === '\\' && src[i + 1] === '\r' && src[i + 2] === '\n') { i += 3; line++; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; sp = true; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) fail({ file, line }, 'unterminated comment');
      for (let k = i; k < e; k++) if (src.charCodeAt(k) === 10) line++;
      i = e + 2; sp = true; continue;
    }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; sp = true; continue; }
    if (/[A-Za-z_]/.test(c) || c.charCodeAt(0) >= 0x80) {
      let j = i + 1;
      while (j < n && (/[A-Za-z0-9_]/.test(src[j]) || src.charCodeAt(j) >= 0x80)) j++;
      const w = src.slice(i, j);
      if ((w === 'L' || w === 'u' || w === 'U' || w === 'u8') && (src[j] === '"' || src[j] === "'")) {
        if (w === 'u') fail({ file, line }, '16-bit strings and characters are not supported');
        if (w === 'u8' && src[j] === "'") fail({ file, line }, 'u8 character constants are not supported');
        wide = w !== 'u8'; i = j; continue;
      }
      T('id', w, w); i = j; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const rest = src.slice(i, i + 400);
      const hm = /^0[xX]([0-9a-fA-F]*)(?:(\.)([0-9a-fA-F]*))?(?:[pP]([+-]?[0-9]+))?([fFlL]?)/.exec(rest);
      if (hm && (hm[2] || hm[4] !== undefined)) {
        const txt = hm[0], fs = hm[5].toLowerCase();
        if (!hm[1] && !hm[3]) fail({ file, line }, 'bad number ' + txt);
        if (hm[4] === undefined) fail({ file, line }, 'a hexadecimal floating constant needs an exponent: ' + txt);
        if (/[0-9a-zA-Z_.]/.test(src[i + txt.length] || '')) fail({ file, line }, 'bad number ' + src.slice(i, i + txt.length + 1));
        const v = J.roundbin(BigInt('0x0' + hm[1] + (hm[3] || '')), Number(hm[4]) - 4 * (hm[3] || '').length, fs === 'f');
        const k = T('num', v, txt); k.flt = fs === 'f' ? 'float' : 'double';
        i += txt.length; continue;
      }
      const fm = /^0[xX]/.test(rest) ? null : /^(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+(?=[eE]))(?:[eE][+-]?[0-9]+)?([fFlL]?)/.exec(rest);
      if (fm) {
        const txt = fm[0], fs = fm[1].toLowerCase();
        if (/[0-9a-zA-Z_.]/.test(src[i + txt.length] || '')) fail({ file, line }, 'bad number ' + src.slice(i, i + txt.length + 1));
        const v = fs === 'f' ? decfloat(txt.slice(0, -1)) : Number(fs ? txt.slice(0, -1) : txt);
        const k = T('num', v, txt); k.flt = fs === 'f' ? 'float' : 'double';
        i += txt.length; continue;
      }
      const m = /^(0[xX][0-9a-fA-F]+|[0-9]+)([uUlL]*)/.exec(rest);
      const body = m[1], suf = m[2].toLowerCase();
      if (/[0-9a-zA-Z_.]/.test(src[i + m[0].length] || '')) fail({ file, line }, 'bad number ' + src.slice(i, i + m[0].length + 1));
      if (!/^(u?(l|ll)?|(l|ll)u)$/.test(suf)) fail({ file, line }, 'bad suffix on ' + m[0]);
      if (/^0[0-9]+$/.test(body) && !/^0[0-7]*$/.test(body)) fail({ file, line }, 'bad octal number ' + body);
      let v = /^0[xX]/.test(body) ? BigInt(body) : body.length > 1 && body[0] === '0' ? BigInt('0o' + body.slice(1)) : BigInt(body);
      if (v > 0xffffffffffffffffn) fail({ file, line }, 'number too large for 64 bits: ' + body);
      const u = suf.includes('u');
      const dec = !/^0./.test(body);
      if (!suf.includes('ll') && (v <= 0x7fffffffn || v <= 0xffffffffn && (u || !dec))) {
        const k = T('num', Number(v) | 0, m[0]); k.uns = u || v > 0x7fffffffn;
      } else {
        const uns = u || v > 0x7fffffffffffffffn;
        const k = T('num', uns ? v : BigInt.asIntN(64, v), m[0]); k.uns = uns; k.is64 = true;
      }
      i += m[0].length; continue;
    }
    if (c === "'") {
      const q0 = i;
      i++;
      let v;
      if (src[i] === '\\') { const byte = !wide && src[i + 1] !== 'u' && src[i + 1] !== 'U'; v = escape('character constant'); if (byte) v = v << 24 >> 24; }
      else if (src[i] === "'" || src[i] === '\n' || src[i] === undefined) fail({ file, line }, 'empty character constant');
      else { v = src.codePointAt(i); i += v > 0xffff ? 2 : 1; }
      if (src[i] !== "'") fail({ file, line }, 'bad character constant');
      i++;
      const k = T('num', v | 0, (wide ? 'L' : '') + src.slice(q0, i)); k.uns = wide;
      wide = false;
      continue;
    }
    if (c === '"') {
      i++;
      const bytes = [], runes = [];
      let raw = '';
      for (;;) {
        if (i >= n || src[i] === '\n') fail({ file, line }, 'unterminated string');
        if (src[i] === '"') { i++; break; }
        if (src[i] === '\\') {
          const s0 = i; ucn = false; const v = escape(wide ? 'wide string' : 'string'); raw += src.slice(s0, i);
          runes.push(v >>> 0);
          if (!wide) { if (v > 0xff || ucn) for (const b of P9.utf8(String.fromCodePoint(v & 0x1fffff))) bytes.push(b); else bytes.push(v); }
          continue;
        }
        const cp = src.codePointAt(i), ch = String.fromCodePoint(cp);
        raw += ch; runes.push(cp);
        if (!wide) { if (cp < 0x80) bytes.push(cp); else for (const b of P9.utf8(ch)) bytes.push(b); }
        i += ch.length;
        if (bytes.length > LIM.strlen || runes.length > LIM.strlen) fail({ file, line }, 'string too long');
      }
      const k = T('str', bytes, (wide ? 'L"' : '"') + raw + '"'); k.runes = runes; k.wide = wide;
      wide = false;
      continue;
    }
    const s3 = src.slice(i, i + 3), s2 = src.slice(i, i + 2);
    if (PUNCT3.includes(s3)) { T('p', s3, s3); i += 3; continue; }
    if (PUNCT2.includes(s2)) { T('p', s2, s2); i += 2; continue; }
    if (PUNCT1.includes(c)) { T('p', c, c); i++; continue; }
    fail({ file, line }, 'unexpected character ' + JSON.stringify(c));
  }
  T('nl', '\n', '\n');
  return toks;
}

class PP {
  constructor(p, opts) {
    this.p = p; this.opts = opts; this.macros = new Map(); this.out = []; this.depth = 0; this.files = [];
    this.macros.set('__j__', { body: [{ t: 'num', v: 1, s: '1', uns: false }] });
    this.macros.set('__STDC__', { body: [{ t: 'num', v: 1, s: '1', uns: false }] });
    for (const [k, v] of opts.defs || []) this.macros.set(k, { body: lex(v, '<command line>').filter(t => t.t !== 'nl') });
  }
  async readinc(name, sys, from) {
    const dirs = [];
    if (!sys && from) dirs.push(P9.dirname(from));
    dirs.push(...(this.opts.inc || []), '/sys/include');
    if (name[0] === '/') dirs.length = 0, dirs.push('');
    for (const d of dirs) {
      const path = d ? P9.cleanname(d + '/' + name) : name;
      try { const b = await this.p.readfile(path); return [path, P9.str(b)]; } catch (e) { if (e.fatal) throw e; }
    }
    return null;
  }
  async file(path, src) {
    if (++this.depth > LIM.incdepth) throw new Fail(path + ': #include nested too deeply');
    this.files.push(path);
    await this.run(lex(src, path), path);
    this.depth--;
  }
  async run(toks, file) {
    const cond = [];
    let chunk = [];
    const flush = () => { if (chunk.length) { this.expandinto(chunk, this.out); chunk = []; } };
    let i = 0;
    while (i < toks.length) {
      let j = i;
      while (toks[j].t !== 'nl') j++;
      const line = toks.slice(i, j);
      i = j + 1;
      if (!line.length) continue;
      const on = cond.every(c => c.on);
      if (line[0].t === 'p' && line[0].v === '#') { flush(); await this.directive(line, cond, on, file); continue; }
      if (on) for (const t of line) chunk.push(t);
      if (chunk.length > 4096 && !this.pending(chunk)) flush();
    }
    flush();
    if (cond.length) fail(cond[cond.length - 1].t, 'unterminated #' + cond[cond.length - 1].what);
  }
  pending(chunk) {
    let depth = 0;
    for (let k = chunk.length - 1; k >= 0 && k > chunk.length - 200; k--) { const t = chunk[k]; if (t.v === ')') depth--; if (t.v === '(') depth++; }
    return depth > 0;
  }
  async directive(line, cond, on, file) {
    const d = line[1];
    if (!d) return;
    const w = d.v, rest = line.slice(2);
    const top = cond[cond.length - 1];
    switch (w) {
      case 'ifdef': case 'ifndef': {
        if (!rest[0] || rest[0].t !== 'id') fail(d, '#' + w + ' needs a name');
        const v = this.macros.has(rest[0].v) === (w === 'ifdef');
        if (cond.length > LIM.nest) fail(d, '#if nested too deeply');
        cond.push({ on: on && v, seen: !on || v, t: d, what: w });
        return;
      }
      case 'if': {
        if (cond.length > LIM.nest) fail(d, '#if nested too deeply');
        const v = on ? this.ifexpr(rest, d) : false;
        cond.push({ on: on && v, seen: !on || v, t: d, what: w });
        return;
      }
      case 'elif': {
        if (!top) fail(d, '#elif without #if');
        if (top.seen) { top.on = false; return; }
        const outer = cond.slice(0, -1).every(c => c.on);
        const v = outer && this.ifexpr(rest, d);
        top.on = v; top.seen = v; return;
      }
      case 'else':
        if (!top) fail(d, '#else without #if');
        top.on = !top.seen; top.seen = true; return;
      case 'endif':
        if (!top) fail(d, '#endif without #if');
        cond.pop(); return;
    }
    if (!on) return;
    switch (w) {
      case 'define': {
        const nm = rest[0];
        if (!nm || nm.t !== 'id') fail(d, '#define needs a name');
        let body = rest.slice(1), params = null, va = false;
        if (body[0] && body[0].v === '(' && !body[0].sp) {
          params = [];
          let k = 1;
          if (body[k] && body[k].v === ')') k++;
          else for (;;) {
            const t = body[k];
            if (!t) fail(nm, 'bad #define parameters');
            if (t.v === '...') { va = true; params.push('__VA_ARGS__'); k++; }
            else if (t.t === 'id') { params.push(t.v); k++; }
            else fail(t, 'bad #define parameter ' + t.s);
            if (params.length > LIM.macroargs) fail(t, 'too many macro parameters');
            if (body[k] && body[k].v === ',') { k++; continue; }
            if (body[k] && body[k].v === ')') { k++; break; }
            fail(body[k] || nm, 'bad #define parameters');
          }
          body = body.slice(k);
        }
        this.macros.set(nm.v, { params, va, body, t: nm });
        return;
      }
      case 'undef':
        if (!rest[0] || rest[0].t !== 'id') fail(d, '#undef needs a name');
        this.macros.delete(rest[0].v); return;
      case 'include': {
        let name, sys;
        let r = rest;
        if (r[0] && r[0].t === 'id') { const x = []; this.expandinto(r, x); r = x; }
        if (r[0] && r[0].t === 'str') { name = P9.str(new Uint8Array(r[0].v)); sys = false; }
        else if (r[0] && r[0].v === '<') { const e = r.findIndex(t => t.v === '>'); if (e < 0) fail(d, 'bad #include'); name = r.slice(1, e).map(t => t.s).join(''); sys = true; }
        else fail(d, 'bad #include');
        const got = await this.readinc(name, sys, file);
        if (!got) fail(d, 'cannot find include file ' + name);
        await this.file(got[0], got[1]);
        return;
      }
      case 'error': fail(d, '#error ' + rest.map(t => t.s).join(' '));
      case 'pragma': case 'line': case 'warning': return;
      default: fail(d, 'unknown directive #' + w);
    }
  }
  ifexpr(toks, at) {
    const x = [];
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (t.t === 'id' && t.v === 'defined') {
        let nm = toks[k + 1], close = false;
        if (nm && nm.v === '(') { nm = toks[k + 2]; close = true; }
        if (!nm || nm.t !== 'id') fail(t, 'bad defined');
        x.push({ t: 'num', v: this.macros.has(nm.v) ? 1 : 0, s: '', file: t.file, line: t.line });
        k += close ? 3 : 1;
        if (close && (!toks[k] || toks[k].v !== ')')) fail(t, 'bad defined');
      } else x.push(t);
    }
    const y = [];
    this.expandinto(x, y);
    const z = y.map(t => t.t === 'id' ? { t: 'num', v: 0n, s: '0', file: t.file, line: t.line, is64: true } : t.t === 'num' && !t.flt && !t.is64 ? Object.assign({}, t, { v: BigInt(t.uns ? t.v >>> 0 : t.v), is64: true }) : t);
    if (!z.length) fail(at, '#if with no expression');
    const P = new Parser(z.concat([{ t: 'eof', v: '', s: '', file: at.file, line: at.line }]), null);
    const v = P.constexpr();
    if (P.peek().t !== 'eof') fail(P.peek(), 'bad #if expression');
    return truthy(v);
  }
  expandinto(toks, out) {
    const st = [];
    for (let i = toks.length - 1; i >= 0; i--) st.push(toks[i]);
    let steps = 0;
    while (st.length) {
      const t = st.pop();
      if (out.length > LIM.toks || ++steps > 4 * LIM.toks || st.length > LIM.toks) fail(t, 'macro expansion too large');
      const hide = t.hs;
      if (t.t !== 'id' || hide && hide.has(t.v) || t.nox) { out.push(t); continue; }
      if (t.v === '__LINE__') { out.push({ t: 'num', v: t.line, s: String(t.line), file: t.file, line: t.line, uns: false }); continue; }
      if (t.v === '__FILE__') { out.push({ t: 'str', v: [...P9.utf8(t.file)], s: '"' + t.file + '"', file: t.file, line: t.line }); continue; }
      const m = this.macros.get(t.v);
      if (!m) { out.push(t); continue; }
      let args = null;
      if (m.params) {
        const nx = st[st.length - 1];
        if (!nx || nx.v !== '(' || nx.t !== 'p') { out.push(t); continue; }
        st.pop();
        args = [[]];
        let closed = false;
        let depth = 0;
        while (st.length) {
          const a = st.pop();
          if (a.v === '(' && a.t === 'p') depth++;
          else if (a.v === ')' && a.t === 'p') { if (depth === 0) { closed = true; break; } depth--; }
          else if (a.v === ',' && a.t === 'p' && depth === 0 && !(m.va && args.length === m.params.length)) { args.push([]); if (args.length > LIM.macroargs) fail(a, 'too many macro arguments'); continue; }
          args[args.length - 1].push(a);
        }
        if (!closed) fail(t, 'unterminated call of macro ' + t.v);
        if (args.length === 1 && !args[0].length && m.params.length === 0) args = [];
        if (m.va && args.length === m.params.length - 1) args.push([]);
        if (args.length !== m.params.length) fail(t, 'macro ' + t.v + ' takes ' + m.params.length + ' arguments, not ' + args.length);
      }
      const at = (x) => Object.assign({}, x, { file: t.file, line: t.line });
      const body = [];
      const B = m.body;
      for (let k = 0; k < B.length; k++) {
        const b = B[k];
        const pi = args && b.t === 'id' ? m.params.indexOf(b.v) : -1;
        if (args && b.v === '#' && b.t === 'p' && B[k + 1] && m.params.indexOf(B[k + 1].v) >= 0) {
          const a = args[m.params.indexOf(B[k + 1].v)];
          const s = a.map((x, n) => (n && x.sp ? ' ' : '') + x.s).join('');
          body.push({ t: 'str', v: [...P9.utf8(s)], s: JSON.stringify(s), file: t.file, line: t.line });
          k++; continue;
        }
        if (b.v === '##' && b.t === 'p') {
          const l = body.pop(), nb = B[k + 1];
          if (!l || !nb) fail(t, '## at the edge of a macro');
          k++;
          const ni = args && nb.t === 'id' ? m.params.indexOf(nb.v) : -1;
          const rt = ni >= 0 ? args[ni] : [nb];
          const s = (l.s || '') + (rt[0] ? rt[0].s : '');
          const lx = lex(s, t.file).filter(x => x.t !== 'nl');
          for (const x of lx) body.push(at(x));
          for (const x of rt.slice(1)) body.push(at(x));
          continue;
        }
        if (pi >= 0) {
          const raw = B[k + 1] && B[k + 1].v === '##';
          if (raw) { for (const x of args[pi]) body.push(at(x)); }
          else { const ex = []; this.expandinto(args[pi], ex); for (const x of ex) body.push(at(x)); }
          continue;
        }
        body.push(at(b));
      }
      const h2 = new Set(hide); h2.add(t.v);
      for (let k = body.length - 1; k >= 0; k--) {
        const x = body[k];
        if (x.hs && x.hs !== h2) { const u = new Set(x.hs); for (const v of h2) u.add(v); x.hs = u; } else x.hs = h2;
        st.push(x);
      }
    }
  }
}

const INT = (size, uns, name) => ({ k: 'int', size, uns, align: size, name });
const T = {
  char: INT(1, false, 'char'), uchar: INT(1, true, 'uchar'), short: INT(2, false, 'short'), ushort: INT(2, true, 'ushort'),
  int: INT(4, false, 'int'), uint: INT(4, true, 'uint'), long: INT(4, false, 'long'), ulong: INT(4, true, 'ulong'),
  void: { k: 'void', size: 1, align: 1, name: 'void' },
  vlong: { k: 'int', size: 8, uns: false, align: 4, name: 'vlong' }, uvlong: { k: 'int', size: 8, uns: true, align: 4, name: 'uvlong' },
  float: { k: 'flt', size: 4, align: 4, name: 'float' }, double: { k: 'flt', size: 8, align: 4, name: 'double' },
};
const ptr = to => ({ k: 'ptr', to, size: 4, align: 4 });
const arr = (of, n) => ({ k: 'arr', of, n, size: n < 0 ? 0 : of.size * n, align: of.align });
const isint = t => t.k === 'int';
const isptr = t => t.k === 'ptr';
const isscalar = t => t.k === 'int' || t.k === 'ptr' || t.k === 'flt';
const is64 = t => t.k === 'int' && t.size === 8;
const isflt = t => t.k === 'flt';
const isnum = t => t.k === 'int' || t.k === 'flt';
const wide = t => is64(t) || isflt(t);
const isagg = t => t.k === 'struct' || t.k === 'union';
const decay = t => t.k === 'arr' ? ptr(t.of) : t.k === 'fn' ? ptr(t) : t;
const tname = t => t.k === 'int' || t.k === 'flt' ? t.name : t.k === 'void' ? 'void' : t.k === 'ptr' ? tname(t.to) + '*' : t.k === 'arr' ? tname(t.of) + '[' + (t.n < 0 ? '' : t.n) + ']' : t.k === 'fn' ? tname(t.ret) + '()' : t.k + ' ' + (t.tag || '?');
const promote = t => t.k === 'int' && t.size < 4 ? T.int : t;
const arith = (a, b) => {
  a = promote(a); b = promote(b);
  if (isflt(a) || isflt(b)) return a === T.double || b === T.double ? T.double : T.float;
  if (is64(a) || is64(b)) return (is64(a) && a.uns) || (is64(b) && b.uns) ? T.uvlong : T.vlong;
  return a.uns || b.uns ? T.uint : T.int;
};
const argpromote = t => t === T.float ? T.double : promote(t);
const krin = t => !!t && (t.k === 'fn' ? !!t.kr || krin(t.ret) || t.params.some(krin) : t.k === 'ptr' ? krin(t.to) : t.k === 'arr' ? krin(t.of) : false);
const truthy = v => v !== 0 && v !== 0n;
const round = (x, a) => (x + a - 1) & ~(a - 1);

const KW = new Set(['auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'float', 'for', 'goto', 'if', 'int', 'long', 'register', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', 'inline']);
const TYPEKW = new Set(['char', 'const', 'double', 'enum', 'float', 'int', 'long', 'short', 'signed', 'struct', 'union', 'unsigned', 'void', 'volatile', 'auto', 'register', 'static', 'extern', 'typedef', 'inline']);

class Obj {
  constructor() { this.text = []; this.tlen = 0; this.data = new Uint8Array(1024); this.dlen = 0; this.bss = 0; this.syms = new Map(); this.rel = []; this.nstr = 0; }
  sym(name) { let s = this.syms.get(name); if (!s) { s = { name, sec: 'U', off: 0, size: 0, global: true }; this.syms.set(name, s); if (this.syms.size > LIM.syms) throw new Fail('too many symbols'); } return s; }
  dgrow(n) { if (this.dlen + n > LIM.data) throw new Fail('data too large'); while (this.data.length < this.dlen + n) { const d = new Uint8Array(this.data.length * 2); d.set(this.data); this.data = d; } }
  dalign(a) { const n = round(this.dlen, a) - this.dlen; this.dgrow(n); this.dlen += n; }
}

class Parser {
  constructor(toks, obj) {
    this.toks = toks; this.i = 0; this.obj = obj;
    this.scope = { vars: new Map(), tags: new Map(), up: null };
    this.fn = null; this.nlabel = 0; this.nstatic = 0;
  }
  peek(k) { return this.toks[this.i + (k || 0)] || this.toks[this.toks.length - 1]; }
  next() { const t = this.peek(); if (this.i < this.toks.length - 1) this.i++; return t; }
  is(v, k) { const t = this.peek(k); return (t.t === 'p' || t.t === 'id') && t.v === v; }
  accept(v) { if (this.is(v)) { this.next(); return true; } return false; }
  expect(v) { if (!this.accept(v)) fail(this.peek(), 'expected ' + v + (this.peek().t === 'eof' ? ' at end of file' : ' before ' + (this.peek().s || this.peek().v))); }
  ident() { const t = this.next(); if (t.t !== 'id' || KW.has(t.v)) fail(t, 'expected a name' + (t.s ? ' before ' + t.s : '')); return t.v; }
  lookup(n) { for (let s = this.scope; s; s = s.up) { const v = s.vars.get(n); if (v) return v; } return null; }
  tag(n) { for (let s = this.scope; s; s = s.up) { const v = s.tags.get(n); if (v) return v; } return null; }
  push() { this.scope = { vars: new Map(), tags: new Map(), up: this.scope }; }
  pop() { this.scope = this.scope.up; }
  istype(k) {
    const t = this.peek(k);
    if (t.t !== 'id') return false;
    if (TYPEKW.has(t.v)) return true;
    const s = this.lookup(t.v);
    return !!(s && s.k === 'typedef');
  }

  constexpr() {
    const e = this.cond();
    const v = this.fold(e);
    if (v === null) fail(this.peek(), 'expression is not constant');
    return v;
  }
  fold(e) {
    switch (e.op) {
      case 'num': return e.v;
      case 'cast': { const v = this.fold(e.e); if (v === null) return null; return this.cvt(v, decay(e.e.ty), e.ty); }
      case 'neg': { const v = this.fold(e.e); if (v === null) return null; return this.norm(typeof v === 'bigint' ? -v : isflt(e.ty) ? -v : -v | 0, e.ty); }
      case 'scale': { const v = this.fold(e.e); return v === null ? null : Math.imul(v, e.k); }
      case 'unscale': { const v = this.fold(e.e); return v === null ? null : (v / e.k) | 0; }
      case 'com': { const v = this.fold(e.e); return v === null ? null : this.norm(~v, e.ty); }
      case 'not': { const v = this.fold(e.e); return v === null ? null : truthy(v) ? 0 : 1; }
      case 'cond': { const c = this.fold(e.c); if (c === null) return null; return this.fold(truthy(c) ? e.a : e.b); }
      case 'land': { const a = this.fold(e.l); if (a === null) return null; if (!truthy(a)) return 0; const b = this.fold(e.r); return b === null ? null : truthy(b) ? 1 : 0; }
      case 'lor': { const a = this.fold(e.l); if (a === null) return null; if (truthy(a)) return 1; const b = this.fold(e.r); return b === null ? null : truthy(b) ? 1 : 0; }
      case 'bin': {
        const a = this.fold(e.l), b = this.fold(e.r);
        if (a === null || b === null) return null;
        const ct = e.ct || e.ty, C = x => x ? 1 : 0;
        if (isflt(ct)) {
          switch (e.o) {
            case '+': return this.norm(a + b, e.ty); case '-': return this.norm(a - b, e.ty);
            case '*': return this.norm(a * b, e.ty); case '/': return this.norm(a / b, e.ty);
            case '==': return C(a === b); case '!=': return C(a !== b); case '<': return C(a < b);
            case '<=': return C(a <= b); case '>': return C(a > b); case '>=': return C(a >= b);
          }
          return null;
        }
        if (is64(ct)) {
          const u = ct.uns, A = u ? BigInt.asUintN(64, a) : a, B = typeof b === 'bigint' ? (u ? BigInt.asUintN(64, b) : b) : BigInt(b);
          switch (e.o) {
            case '+': return this.norm(A + B, e.ty); case '-': return this.norm(A - B, e.ty); case '*': return this.norm(A * B, e.ty);
            case '/': if (B === 0n) fail(e.t, 'division by zero'); return this.norm(A / B, e.ty);
            case '%': if (B === 0n) fail(e.t, 'division by zero'); return this.norm(A % B, e.ty);
            case '&': return this.norm(A & B, e.ty); case '|': return this.norm(A | B, e.ty); case '^': return this.norm(A ^ B, e.ty);
            case '<<': return this.norm(A << (B & 63n), e.ty); case '>>': return this.norm(A >> (B & 63n), e.ty);
            case '==': return C(A === B); case '!=': return C(A !== B); case '<': return C(A < B);
            case '<=': return C(A <= B); case '>': return C(A > B); case '>=': return C(A >= B);
          }
          return null;
        }
        const u = e.uns;
        switch (e.o) {
          case '+': return a + b | 0; case '-': return a - b | 0; case '*': return Math.imul(a, b);
          case '/': if (!b) fail(e.t, 'division by zero'); return u ? ((a >>> 0) / (b >>> 0)) | 0 : (a / b) | 0;
          case '%': if (!b) fail(e.t, 'division by zero'); return u ? ((a >>> 0) % (b >>> 0)) | 0 : (a % b) | 0;
          case '&': return a & b; case '|': return a | b; case '^': return a ^ b;
          case '<<': return a << b; case '>>': return u ? a >>> b | 0 : a >> b;
          case '==': return a === b ? 1 : 0; case '!=': return a !== b ? 1 : 0;
          case '<': return (u ? (a >>> 0) < (b >>> 0) : a < b) ? 1 : 0;
          case '<=': return (u ? (a >>> 0) <= (b >>> 0) : a <= b) ? 1 : 0;
          case '>': return (u ? (a >>> 0) > (b >>> 0) : a > b) ? 1 : 0;
          case '>=': return (u ? (a >>> 0) >= (b >>> 0) : a >= b) ? 1 : 0;
        }
      }
    }
    return null;
  }
  norm(v, t) {
    if (isflt(t)) return t.size === 4 ? Math.fround(Number(v)) : Number(v);
    if (is64(t)) { const b = typeof v === 'bigint' ? v : BigInt(v); return t.uns ? BigInt.asUintN(64, b) : BigInt.asIntN(64, b); }
    if (typeof v === 'bigint') v = Number(BigInt.asIntN(32, v));
    return this.castval(v, t);
  }
  cvt(v, from, to) {
    if (to.k === 'void') return v;
    if (to.k === 'ptr' || from.k === 'ptr') { if (isflt(from) || isflt(to)) return null; if (typeof v === 'bigint') return to.k === 'ptr' ? Number(BigInt.asIntN(32, v)) : this.norm(BigInt(v >>> 0), to); return isint(to) ? this.norm(is64(to) ? BigInt(v >>> 0) : v, to) : v; }
    if (isflt(from) && isint(to)) return is64(to) ? this.norm(to.uns ? J.d2uv(v) : J.d2v(v), to) : this.castval(to.uns && to.size === 4 ? J.d2u(v) : J.d2i(v), to);
    if (isint(from) && isflt(to)) return typeof v === 'bigint' && to.size === 4 ? J.roundbin(v, 0, true) : this.norm(typeof v === 'bigint' ? Number(v) : from.uns ? v >>> 0 : v, to);
    if (isint(from) && is64(to) && typeof v === 'number') return this.norm(from.uns ? BigInt(v >>> 0) : BigInt(v), to);
    return this.norm(v, to);
  }
  constint(t) {
    const v = this.constexpr();
    if (typeof v === 'number' && !Number.isInteger(v)) fail(t || this.peek(), 'not an integer constant');
    return typeof v === 'bigint' ? Number(BigInt.asIntN(32, v)) : v;
  }
  castval(v, t) {
    if (t.k !== 'int') return v;
    if (t.size === 1) return t.uns ? v & 0xff : (v << 24) >> 24;
    if (t.size === 2) return t.uns ? v & 0xffff : (v << 16) >> 16;
    return v | 0;
  }
  addrconst(e) {
    if (e.op === 'cast') return this.addrconst(e.e);
    if (e.op === 'addr') return this.lvconst(e.e);
    if (e.op === 'str') return { sym: this.strlit(e), off: 0 };
    if (e.op === 'var' && (e.sym.ty.k === 'arr' || e.sym.ty.k === 'fn') && e.sym.label) return { sym: e.sym.label, off: 0 };
    if (e.op === 'var' && e.decayed && e.sym.label) return { sym: e.sym.label, off: 0 };
    if ((e.op === 'deref' || e.op === 'member') && e.ty && e.ty.k === 'arr') return this.lvconst(e);
    if (e.op === 'bin' && (e.o === '+' || e.o === '-')) {
      const a = this.addrconst(e.l), v = this.fold(e.r);
      if (a && v !== null) return { sym: a.sym, off: a.off + (e.o === '+' ? v : -v) };
    }
    if (e.op === 'scale') { const v = this.fold(e.e); return v === null ? null : { num: v * e.k }; }
    return null;
  }
  lvconst(e) {
    if (e.op === 'var' && e.sym.label) return { sym: e.sym.label, off: 0 };
    if (e.op === 'deref') {
      const a = this.addrconst(e.e);
      if (a) return a;
      if (e.e.op === 'bin' && e.e.o === '+') { const b = this.addrconst(e.e.l); const v = this.fold(e.e.r.op === 'scale' ? e.e.r.e : e.e.r); if (b && v !== null) return { sym: b.sym, off: b.off + v * (e.e.r.op === 'scale' ? e.e.r.k : 1) }; }
    }
    if (e.op === 'member') { const b = this.lvconst(e.e); if (b) return { sym: b.sym, off: b.off + e.off }; }
    return null;
  }

  declspec() {
    let sc = null, base = null, sign = null, size = null, nlong = 0, seen = false;
    const at = this.peek();
    for (;;) {
      const t = this.peek();
      if (t.t !== 'id') break;
      const w = t.v;
      if (w === 'typedef' || w === 'static' || w === 'extern' || w === 'auto' || w === 'register') { if (sc && w !== 'register' && w !== 'auto') fail(t, 'more than one storage class'); if (w !== 'register' && w !== 'auto') sc = w; this.next(); seen = true; continue; }
      if (w === 'const' || w === 'volatile' || w === 'inline') { this.next(); seen = true; continue; }
      if (w === 'signed' || w === 'unsigned') { sign = w; this.next(); seen = true; continue; }
      if (w === 'short') { size = 'short'; this.next(); seen = true; continue; }
      if (w === 'long') { nlong++; if (nlong > 2) fail(t, 'too long'); this.next(); seen = true; continue; }
      if (w === 'char' || w === 'int' || w === 'void' || w === 'float' || w === 'double') { if (base) fail(t, 'two types'); base = w; this.next(); seen = true; continue; }
      if (w === 'struct' || w === 'union') { if (base) fail(t, 'two types'); this.next(); base = this.structspec(w); seen = true; continue; }
      if (w === 'enum') { if (base) fail(t, 'two types'); this.next(); base = this.enumspec(); seen = true; continue; }
      if (!base && !sign && !size && !nlong) { const s = this.lookup(w); if (s && s.k === 'typedef') { base = s.ty; this.next(); seen = true; continue; } }
      break;
    }
    if (!seen) return null;
    let ty;
    if (typeof base === 'object' && base) { if (sign || size || nlong) fail(at, 'bad type'); ty = base; }
    else if (base === 'void') ty = T.void;
    else if (base === 'float' || base === 'double') { if (sign || size) fail(at, 'bad type'); ty = base === 'float' && !nlong ? T.float : T.double; }
    else if (nlong === 2) ty = sign === 'unsigned' ? T.uvlong : T.vlong;
    else if (base === 'char') ty = sign === 'unsigned' ? T.uchar : T.char;
    else if (size === 'short') ty = sign === 'unsigned' ? T.ushort : T.short;
    else if (nlong) ty = sign === 'unsigned' ? T.ulong : T.long;
    else ty = sign === 'unsigned' ? T.uint : T.int;
    return { ty, sc };
  }
  structspec(kind) {
    const t0 = this.peek();
    let tag = null;
    if (this.peek().t === 'id' && !KW.has(this.peek().v)) tag = this.next().v;
    let st = null;
    if (tag) {
      if (this.is('{')) { st = this.scope.tags.get(tag); if (st && (st.k !== kind || st.complete)) st = null; }
      else st = this.tag(tag);
      if (st && st.k !== kind) fail(t0, tag + ' is a ' + st.k + ', not a ' + kind);
    }
    if (!st) { st = { k: kind, tag: tag || '?', fields: [], size: 0, align: 1, complete: false }; if (tag) this.scope.tags.set(tag, st); }
    if (!this.accept('{')) return st;
    let bit = 0, size = 0, align = 1;
    const fields = [];
    while (!this.accept('}')) {
      const ds = this.declspec();
      if (!ds) fail(this.peek(), 'expected a member declaration');
      if (this.accept(';')) {
        if (!isagg(ds.ty)) fail(this.peek(), 'declaration of nothing');
        const a = ds.ty.align, off = kind === 'struct' ? round(Math.ceil(bit / 8), a) : 0;
        for (const f of ds.ty.fields) fields.push(Object.assign({}, f, { off: off + f.off }));
        if (kind === 'struct') bit = (off + ds.ty.size) * 8;
        size = Math.max(size, kind === 'struct' ? bit / 8 : ds.ty.size); align = Math.max(align, a);
        continue;
      }
      for (;;) {
        let d;
        if (this.is(':')) d = { name: null, ty: ds.ty, t: this.peek() };
        else d = this.declarator(false)(ds.ty);
        if (this.accept(':')) {
          if (!isint(d.ty) || is64(d.ty)) fail(d.t, 'a bit field must be char, short, int or long');
          const S = d.ty.size, unit = S * 8, w = this.constint(d.t);
          if (w < 0 || w > unit) fail(d.t, 'bad bit field width ' + w);
          if (w === 0 && d.name) fail(d.t, 'a named bit field of width 0');
          if (kind === 'union') {
            if (d.name) fields.push({ name: d.name, ty: d.ty, off: 0, bf: { pos: 0, w, S, uns: d.ty.uns } });
            size = Math.max(size, S); if (d.name) align = Math.max(align, S);
          } else {
            if (w === 0) bit = round(bit, unit);
            else {
              if (Math.floor(bit / unit) !== Math.floor((bit + w - 1) / unit)) bit = round(bit, unit);
              const start = Math.floor(bit / unit) * S;
              if (d.name) fields.push({ name: d.name, ty: d.ty, off: start, bf: { pos: bit - start * 8, w, S, uns: d.ty.uns } });
              bit += w;
              if (d.name) align = Math.max(align, S);
            }
            size = Math.max(size, Math.ceil(bit / 8));
          }
          if (!this.accept(',')) break;
          continue;
        }
        if (!d.name) fail(d.t, 'expected a name');
        if (d.ty.k === 'fn') fail(this.peek(), 'a member cannot be a function');
        if (d.ty.k === 'arr' && d.ty.n < 0) fail(this.peek(), 'a member array needs a size');
        if ((d.ty.k === 'struct' || d.ty.k === 'union') && !d.ty.complete) fail(this.peek(), 'incomplete ' + tname(d.ty));
        const a = d.ty.align;
        if (kind === 'struct') { const off = round(Math.ceil(bit / 8), a); fields.push({ name: d.name, ty: d.ty, off }); bit = (off + d.ty.size) * 8; size = bit / 8; }
        else { fields.push({ name: d.name, ty: d.ty, off: 0 }); size = Math.max(size, d.ty.size); }
        align = Math.max(align, a);
        if (size > 1 << 24) fail(this.peek(), 'structure too large');
        if (!this.accept(',')) break;
      }
      this.expect(';');
    }
    st.fields = fields; st.align = align; st.size = round(size, align); st.complete = true;
    return st;
  }
  enumspec() {
    if (this.peek().t === 'id' && !this.is('{')) this.next();
    if (!this.accept('{')) return T.int;
    let v = 0;
    while (!this.accept('}')) {
      const name = this.ident();
      if (this.accept('=')) v = this.constint();
      this.scope.vars.set(name, { k: 'enum', v, ty: T.int });
      v = v + 1 | 0;
      if (!this.accept(',')) { this.expect('}'); break; }
    }
    return T.int;
  }
  declarator(abstract) {
    let nptr = 0;
    while (this.accept('*')) { nptr++; while (this.accept('const') || this.accept('volatile')); }
    let inner = null, name = null, at = this.peek();
    if (this.is('(') && (this.is('*', 1) || this.is('(', 1) || (this.peek(1).t === 'id' && !this.istype(1) && !KW.has(this.peek(1).v)))) {
      this.next(); inner = this.declarator(abstract); this.expect(')');
    } else if (this.peek().t === 'id' && !KW.has(this.peek().v) && !(abstract && this.istype())) name = this.next().v;
    else if (!abstract) fail(this.peek(), 'expected a name' + (this.peek().s ? ' before ' + this.peek().s : ''));
    const suf = [];
    for (;;) {
      if (this.accept('[')) {
        let n = -1;
        if (!this.is(']')) { n = this.constint(at); if (n < 0 || n > 1 << 24) fail(at, 'bad array size'); }
        this.expect(']'); suf.push({ k: 'arr', n });
      } else if (this.is('(')) { this.next(); suf.push(this.params()); }
      else break;
    }
    return base => {
      let t = base;
      for (let k = 0; k < nptr; k++) t = ptr(t);
      for (let k = suf.length - 1; k >= 0; k--) {
        const s = suf[k];
        if (s.k === 'arr') { if (t.k === 'fn') fail(at, 'array of functions'); if (t.k === 'void') fail(at, 'array of void'); t = arr(t, s.n); }
        else { if (t.k === 'arr' || t.k === 'fn') fail(at, 'a function cannot return an array or a function'); t = { k: 'fn', ret: t, params: s.params, names: s.names, va: s.va, proto: s.proto, kr: s.kr, size: 1, align: 1 }; }
      }
      if (inner) return inner(t);
      return { name, ty: t, t: at };
    };
  }
  params() {
    const params = [], names = [];
    let va = false, proto = true;
    if (this.accept(')')) return { k: 'fn', params, names, va: false, proto: false };
    if (this.is('void') && this.is(')', 1)) { this.next(); this.next(); return { k: 'fn', params, names, va: false, proto: true }; }
    for (;;) {
      if (this.accept('...')) { va = true; break; }
      const ds = this.declspec();
      if (!ds) {
        if (this.peek().t === 'id' && !KW.has(this.peek().v) && !params.length) return this.idlist();
        fail(this.peek(), 'expected a parameter');
      }
      const d = this.declarator(true)(ds.ty);
      let ty = d.ty;
      if (krin(ty)) fail(this.peek(), 'a parameter list of names outside a function definition');
      if (ty.k === 'arr') ty = ptr(ty.of);
      if (ty.k === 'fn') ty = ptr(ty);
      if (ty.k === 'void') fail(this.peek(), 'a parameter of type void');
      params.push(ty); names.push(d.name);
      if (params.length > 64) fail(this.peek(), 'too many parameters');
      if (!this.accept(',')) break;
    }
    this.expect(')');
    return { k: 'fn', params, names, va, proto };
  }
  idlist() {
    const names = [];
    for (;;) {
      const t = this.peek();
      if (t.t !== 'id' || KW.has(t.v) || this.istype()) fail(t, 'expected a parameter name' + (t.s ? ' before ' + t.s : ''));
      this.next();
      if (names.includes(t.v)) fail(t, 'parameter ' + t.v + ' named twice');
      names.push(t.v);
      if (names.length > 64) fail(t, 'too many parameters');
      if (!this.accept(',')) break;
    }
    this.expect(')');
    return { k: 'fn', params: names.map(() => T.int), names, va: false, proto: false, kr: true };
  }
  krdecls(d) {
    const ty = d.ty, got = new Map();
    while (!this.is('{')) {
      const at = this.peek();
      const ds = this.declspec();
      if (!ds) fail(at, 'expected a parameter declaration or {' + (at.s ? ' before ' + at.s : ''));
      if (ds.sc) fail(at, 'storage class ' + ds.sc + ' on a parameter');
      if (this.is(';')) fail(at, 'a parameter declaration that names no parameter');
      for (;;) {
        const p = this.declarator(false)(ds.ty);
        if (!ty.names.includes(p.name)) fail(p.t, p.name + ' is not in the parameter list');
        if (got.has(p.name)) fail(p.t, 'parameter ' + p.name + ' declared twice');
        if (this.is('=')) fail(p.t, 'parameter ' + p.name + ' with an initializer');
        if (krin(p.ty)) fail(p.t, 'a parameter list of names outside a function definition');
        let pt = p.ty;
        if (pt.k === 'arr') pt = ptr(pt.of);
        if (pt.k === 'fn') pt = ptr(pt);
        if (pt.k === 'void') fail(p.t, 'a parameter of type void');
        got.set(p.name, pt);
        if (!this.accept(',')) break;
      }
      this.expect(';');
    }
    d.ty = Object.assign({}, ty, { params: ty.names.map(n => got.get(n) || T.int), kr: false, knr: true });
  }
  typename() {
    const ds = this.declspec();
    if (!ds) fail(this.peek(), 'expected a type');
    if (ds.sc) fail(this.peek(), 'storage class in a type name');
    const ty = this.declarator(true)(ds.ty).ty;
    if (krin(ty)) fail(this.peek(), 'a parameter list of names outside a function definition');
    return ty;
  }

  unit() {
    while (this.peek().t !== 'eof') {
      if (this.accept(';')) continue;
      const at = this.peek();
      const ds = this.declspec();
      if (!ds) fail(at, 'expected a declaration' + (at.s ? ' before ' + at.s : ''));
      if (this.accept(';')) continue;
      for (;;) {
        const d = this.declarator(false)(ds.ty);
        if (d.ty.k === 'fn' && d.ty.kr && !krin(d.ty.ret) && !d.ty.params.some(krin) && !this.is(';') && !this.is(',') && !this.is('=')) { this.krdecls(d); this.funcdef(d, ds.sc); break; }
        if (d.ty.k === 'fn' && this.is('{')) { this.funcdef(d, ds.sc); break; }
        if (krin(d.ty)) fail(d.t, 'a parameter list of names outside a function definition');
        this.globaldecl(d, ds.sc);
        if (this.accept(',')) continue;
        this.expect(';');
        break;
      }
    }
  }
  globaldecl(d, sc) {
    if (sc === 'typedef') { this.scope.vars.set(d.name, { k: 'typedef', ty: d.ty }); return; }
    const old = this.scope.vars.get(d.name);
    if (d.ty.k === 'fn') {
      if (old && old.k !== 'func') fail(d.t, d.name + ' redeclared as a function');
      if (old) { if (d.ty.proto) old.ty = d.ty; return; }
      this.scope.vars.set(d.name, { k: 'func', name: d.name, ty: d.ty, label: sc === 'static' ? this.local(d.name) : d.name, static: sc === 'static', t: d.t });
      return;
    }
    let s = old;
    if (s && s.k !== 'var') fail(d.t, d.name + ' redeclared');
    if (!s) { s = { k: 'var', name: d.name, ty: d.ty, where: 'global', label: sc === 'static' ? this.local(d.name) : d.name, static: sc === 'static', t: d.t }; this.scope.vars.set(d.name, s); }
    else if (s.ty.k === 'arr' && s.ty.n < 0 && d.ty.k === 'arr') s.ty = d.ty;
    if (this.accept('=')) {
      if (sc === 'extern') fail(d.t, 'extern ' + d.name + ' with an initializer');
      if (s.defined) fail(d.t, d.name + ' defined twice');
      this.staticinit(s);
      return;
    }
    if (sc === 'extern') return;
    s.tentative = true;
  }
  finish() {
    for (const s of this.scope.vars.values()) {
      if (s.k === 'var' && s.tentative && !s.defined) {
        if (s.ty.k === 'arr' && s.ty.n < 0) s.ty = arr(s.ty.of, 1);
        if ((isagg(s.ty)) && !s.ty.complete) fail(s.t, 'incomplete type for ' + s.name);
        const y = this.obj.sym(s.label);
        if (s.static) { this.obj.bss = round(this.obj.bss, Math.max(4, s.ty.align)); y.sec = 'B'; y.off = this.obj.bss; y.global = false; this.obj.bss += s.ty.size; }
        else { y.sec = 'C'; y.size = Math.max(y.size, s.ty.size); }
      }
      if (s.k === 'func' && s.static && s.used && !s.defined) fail(s.t, 'static function ' + s.name + ' is used but not defined');
    }
  }
  local(name) { return name + '.' + (++this.nstatic); }

  initlist() {
    if (this.accept('{')) {
      const list = [];
      while (!this.accept('}')) {
        let des = null;
        const path = [];
        for (;;) {
          if (this.is('.') && this.peek(1).t === 'id') { this.next(); path.push({ field: this.ident() }); }
          else if (this.is('[')) { this.next(); path.push({ index: this.constexpr() }); this.expect(']'); }
          else break;
          if (path.length > LIM.nest) fail(this.peek(), 'designator too deep');
        }
        if (path.length) { this.expect('='); des = Object.assign({ rest: path.slice(1) }, path[0]); }
        const x = this.initlist(); x.des = des; list.push(x);
        if (list.length > 1 << 20) fail(this.peek(), 'initializer too long');
        if (!this.accept(',')) { this.expect('}'); break; }
      }
      return { list };
    }
    const t = this.peek();
    return { e: this.assign(), t };
  }
  flatten(ty, init, base, out, bf) {
    if (ty.k === 'arr') {
      const strfor = e => e && e.op === 'str' && ty.of.k === 'int' && ty.of.size === (e.wide ? 4 : 1);
      if (strfor(init.e)) { out.push({ off: base, str: init.e, n: ty.n, t: init.t }); return init.e.bytes.length / (init.e.wide ? 4 : 1) + 1; }
      if (!init.list) fail(init.t, init.e && init.e.op === 'str' ? 'a ' + (init.e.wide ? 'wide ' : '') + 'string cannot initialize a ' + tname(ty) : 'an array needs a braced initializer');
      if (init.list.length === 1 && strfor(init.list[0].e)) return this.flatten(ty, init.list[0], base, out);
      const L = init.list;
      let i = 0, max = 0, k = 0;
      while (k < L.length) {
        const x = L[k];
        if (x.des && x.des.field !== undefined) fail(this.peek(), 'a member designator .' + x.des.field + ' for an array');
        if (x.des) i = Number(x.des.index);
        if (ty.n >= 0 && i >= ty.n) fail(x.t || this.peek(), 'too many initializers');
        if (i < 0 || i > 1 << 24) fail(this.peek(), 'bad array index');
        k = x.des && x.des.rest.length ? this.desinit(ty.of, L, k, base + i * ty.of.size, out, undefined, x.des.rest) : this.subinit(ty.of, L, k, base + i * ty.of.size, out);
        i++; max = Math.max(max, i);
      }
      return max;
    }
    if (isagg(ty)) {
      if (init.e) {
        if (init.e.ty && isagg(init.e.ty)) { out.push({ off: base, ty, e: init.e, t: init.t }); return 0; }
        fail(init.t, 'a ' + ty.k + ' needs a braced initializer');
      }
      const L = init.list;
      let i = 0, k = 0;
      while (k < L.length) {
        const x = L[k];
        if (x.des && x.des.field === undefined) fail(this.peek(), 'an index designator for a ' + ty.k);
        if (x.des) { i = ty.fields.findIndex(f => f.name === x.des.field); if (i < 0) fail(this.peek(), 'no member ' + x.des.field); }
        if (i >= ty.fields.length) fail(this.peek(), 'too many initializers');
        const f = ty.fields[i];
        k = x.des && x.des.rest.length ? this.desinit(f.ty, L, k, base + f.off, out, f.bf, x.des.rest) : this.subinit(f.ty, L, k, base + f.off, out, f.bf);
        if (ty.k === 'union') break;
        i++;
      }
      return 0;
    }
    let x = init;
    while (x.list) { if (x.list.length !== 1) fail(this.peek(), 'too many initializers for a scalar'); x = x.list[0]; }
    out.push({ off: base, ty, e: this.convert(x.e, ty, x.t), bf, t: x.t });
    return 0;
  }
  desinit(ty, L, k, base, out, bf, path) {
    if (!path.length) return this.subinit(ty, L, k, base, out, bf);
    const d = path[0], at = L[k].t || this.peek();
    if (ty.k === 'arr') {
      if (d.index === undefined) fail(at, 'a member designator .' + d.field + ' for an array');
      let i = Number(d.index);
      if (i < 0 || ty.n >= 0 && i >= ty.n || i > 1 << 24) fail(at, 'bad array index');
      k = this.desinit(ty.of, L, k, base + i * ty.of.size, out, undefined, path.slice(1));
      for (i++; i < ty.n && k < L.length && !L[k].des; i++) k = this.subinit(ty.of, L, k, base + i * ty.of.size, out);
      return k;
    }
    if (!isagg(ty)) fail(at, 'a designator into ' + tname(ty));
    if (d.field === undefined) fail(at, 'an index designator for a ' + ty.k);
    let i = ty.fields.findIndex(f => f.name === d.field);
    if (i < 0) fail(at, 'no member ' + d.field);
    const f = ty.fields[i];
    k = this.desinit(f.ty, L, k, base + f.off, out, f.bf, path.slice(1));
    if (ty.k !== 'union') for (i++; i < ty.fields.length && k < L.length && !L[k].des; i++) { const g = ty.fields[i]; k = this.subinit(g.ty, L, k, base + g.off, out, g.bf); }
    return k;
  }
  subinit(ty, L, k, base, out, bf) {
    const x = L[k];
    const whole = x.list || !(ty.k === 'arr' || isagg(ty)) || ty.k === 'arr' && x.e.op === 'str' && ty.of.k === 'int' && ty.of.size === (x.e.wide ? 4 : 1) || isagg(ty) && x.e.ty && isagg(x.e.ty);
    if (whole) { this.flatten(ty, x, base, out, bf); return k + 1; }
    if (ty.k === 'arr') {
      if (ty.n < 0) fail(x.t || this.peek(), 'an array of unknown size needs a braced initializer');
      for (let i = 0; i < ty.n && k < L.length && (i === 0 || !L[k].des); i++) k = this.subinit(ty.of, L, k, base + i * ty.of.size, out);
      return k;
    }
    const n = ty.k === 'union' ? Math.min(1, ty.fields.length) : ty.fields.length;
    for (let i = 0; i < n && k < L.length && (i === 0 || !L[k].des); i++) { const f = ty.fields[i]; k = this.subinit(f.ty, L, k, base + f.off, out, f.bf); }
    return k;
  }
  staticinit(s, init) {
    const at = init && init.t || this.peek();
    if (!init) init = this.initlist();
    const items = [];
    const n = this.flatten(s.ty, init, 0, items);
    if (s.ty.k === 'arr' && s.ty.n < 0) s.ty = arr(s.ty.of, n);
    const o = this.obj;
    o.dalign(Math.max(4, s.ty.align));
    const start = o.dlen;
    o.dgrow(s.ty.size); o.dlen += s.ty.size;
    const y = o.sym(s.label);
    if (y.sec !== 'U' && y.sec !== 'C') fail(at, s.name + ' defined twice');
    y.sec = 'D'; y.off = start; y.global = !s.static; y.size = s.ty.size;
    s.defined = true;
    for (const it of items) this.staticitem(start + it.off, it, it.t || at);
  }
  staticitem(at, it, w) {
    const o = this.obj;
    if (it.str) {
      const b = it.str.bytes, u = it.str.wide ? 4 : 1;
      const n = (it.n < 0 ? b.length / u + 1 : it.n) * u;
      if (b.length > n) fail(w, 'string too long for its array');
      o.data.set(b.subarray(0, Math.min(b.length, n)), at);
      return;
    }
    if (isagg(it.ty)) fail(w, 'a static structure needs a braced initializer');
    const v = this.fold(it.e);
    if (it.bf) {
      if (v === null) fail(w, 'initializer is not constant');
      const f = it.bf, d = o.data, m = this.bfmask(f);
      let u = 0;
      for (let k = 0; k < f.S; k++) u |= d[at + k] << 8 * k;
      u = (u & ~(m << f.pos) | (Number(BigInt.asUintN(32, BigInt(v))) & m) << f.pos) >>> 0;
      for (let k = 0; k < f.S; k++) d[at + k] = u >>> 8 * k & 255;
      return;
    }
    if (v !== null) { this.dput(at, v, it.ty); return; }
    const a = this.addrconst(it.e);
    if (!a || a.num !== undefined && !a.sym) { if (a && a.num !== undefined) { this.dput(at, a.num, it.ty); return; } fail(w, 'initializer is not constant'); }
    if (it.ty.size !== 4) fail(w, 'an address in a field smaller than a word');
    o.rel.push({ sec: 'D', off: at, sym: a.sym, add: a.off });
  }
  dput(at, v, ty) {
    const d = this.obj.data, dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    if (isflt(ty)) { if (ty.size === 4) dv.setFloat32(at, v, true); else dv.setFloat64(at, v, true); return; }
    if (is64(ty)) { dv.setBigUint64(at, BigInt.asUintN(64, BigInt(v)), true); return; }
    if (typeof v === 'bigint') v = Number(BigInt.asIntN(32, v));
    const size = ty.size;
    d[at] = v; if (size > 1) d[at + 1] = v >> 8; if (size > 2) { d[at + 2] = v >> 16; d[at + 3] = v >> 24; }
  }
  strlit(e) {
    if (e.label) return e.label;
    const o = this.obj;
    const name = '.str' + (++o.nstr), u = e.wide ? 4 : 1;
    if (e.wide) o.dalign(4);
    o.dgrow(e.bytes.length + u);
    const y = o.sym(name); y.sec = 'D'; y.off = o.dlen; y.global = false;
    o.data.set(e.bytes, o.dlen); o.data.fill(0, o.dlen + e.bytes.length, o.dlen + e.bytes.length + u); o.dlen += e.bytes.length + u;
    e.label = name;
    return name;
  }

  funcdef(d, sc) {
    let s = this.scope.vars.get(d.name);
    if (s && s.k !== 'func') fail(d.t, d.name + ' redeclared as a function');
    if (s && s.defined) fail(d.t, d.name + ' defined twice');
    if (!s) { s = { k: 'func', name: d.name, ty: d.ty, label: sc === 'static' ? this.local(d.name) : d.name, static: sc === 'static', t: d.t }; this.scope.vars.set(d.name, s); }
    if (d.ty.knr && s.ty && s.ty.k === 'fn' && s.ty.proto) {
      const p = s.ty;
      if (p.va || p.params.length !== d.ty.params.length) fail(d.t, d.name + ' does not match its prototype: ' + d.ty.params.length + ' parameter' + (d.ty.params.length === 1 ? '' : 's') + ' here, ' + p.params.length + (p.va ? ' and ...' : '') + ' there');
      p.params.forEach((pt, k) => { if (tname(argpromote(pt)) !== tname(argpromote(d.ty.params[k]))) fail(d.t, 'parameter ' + d.ty.names[k] + ' of ' + d.name + ' does not match its prototype'); });
      if (tname(p.ret) !== tname(d.ty.ret)) fail(d.t, d.name + ' does not match its prototype: it returns ' + tname(d.ty.ret));
    } else s.ty = d.ty;
    s.defined = true;
    const ty = d.ty;
    if (ty.va && !ty.params.length) fail(d.t, 'a variadic function needs a named parameter');
    const fn = this.fn = { name: d.name, ty, ir: [], frame: 0, labels: new Map(), sret: isagg(ty.ret), brk: [], cont: [], sw: [] };
    if (isagg(ty.ret) && !ty.ret.complete) fail(d.t, 'incomplete return type');
    this.push();
    let off = 8 + (fn.sret ? 4 : 0);
    ty.params.forEach((pt, k) => {
      const nm = ty.names[k];
      if (!nm) fail(d.t, 'a parameter needs a name');
      if (isagg(pt) && !pt.complete) fail(d.t, 'incomplete parameter type');
      this.scope.vars.set(nm, { k: 'var', name: nm, ty: pt, where: 'local', off });
      off += wide(pt) ? 8 : round(pt.size, 4);
    });
    this.emit('ENTER', 0);
    const enter = fn.ir[fn.ir.length - 1];
    for (const nm of ty.names) { const s = this.scope.vars.get(nm); if (s && s.ty === T.float) { this.emit('LADDR', s.off); this.emit('LADDR', s.off); this.emit('LD8'); this.emit('STF'); this.emit('POP8'); } }
    this.compound(false);
    this.pop();
    this.ret0();
    for (const [n, l] of fn.labels) if (!l.defined) fail(l.t, 'label ' + n + ' is not defined');
    enter.imm = round(fn.frame, 4);
    if (enter.imm > J.STKSIZE / 2) fail(d.t, 'stack frame of ' + d.name + ' too large');
    this.emitfn(s.label, !s.static, fn.ir);
    this.fn = null;
  }
  ret0() { if (wide(this.fn.ty.ret)) { this.emit('CONST', 0); this.emit('CONST', 0); this.emit('RET8'); } else { this.emit('CONST', 0); this.emit('RET'); } }
  emit(op, imm, x) { const i = { op, imm: imm || 0 }; if (x) Object.assign(i, x); this.fn.ir.push(i); return i; }
  label() { return ++this.nlabel; }
  place(l) { this.fn.ir.push({ op: 'L', id: l }); }
  jump(op, l) { this.fn.ir.push({ op, L: l }); }
  alloc(ty) {
    const a = Math.max(4, ty.align);
    this.fn.frame = round(this.fn.frame + ty.size, a);
    if (this.fn.frame > J.STKSIZE) fail(this.peek(), 'locals too large');
    return -this.fn.frame;
  }

  compound(scope) {
    this.expect('{');
    if (scope !== false) this.push();
    if (++this.depth > LIM.nest) fail(this.peek(), 'nested too deeply');
    while (!this.accept('}')) {
      if (this.peek().t === 'eof') fail(this.peek(), 'unexpected end of file');
      if (this.istype() && !(this.peek(1).v === ':' && this.peek(1).t === 'p')) this.localdecl();
      else this.stmt();
    }
    this.depth--;
    if (scope !== false) this.pop();
  }
  localdecl() {
    const ds = this.declspec();
    if (this.accept(';')) return;
    for (;;) {
      const d = this.declarator(false)(ds.ty);
      if (krin(d.ty)) fail(d.t, 'a parameter list of names outside a function definition');
      if (ds.sc === 'typedef') this.scope.vars.set(d.name, { k: 'typedef', ty: d.ty });
      else if (d.ty.k === 'fn' || ds.sc === 'extern') {
        const g = this.globalscope();
        let s = g.vars.get(d.name);
        if (!s) { s = d.ty.k === 'fn' ? { k: 'func', name: d.name, ty: d.ty, label: d.name, t: d.t } : { k: 'var', name: d.name, ty: d.ty, where: 'global', label: d.name, t: d.t }; g.vars.set(d.name, s); }
        this.scope.vars.set(d.name, s);
      } else if (ds.sc === 'static') {
        const s = { k: 'var', name: d.name, ty: d.ty, where: 'global', label: this.local(d.name), static: true, t: d.t };
        this.scope.vars.set(d.name, s);
        if (this.accept('=')) this.staticinit(s);
        else { s.tentative = true; this.globalscope().vars.set(s.label, s); }
      } else {
        if (d.ty.k === 'void') fail(d.t, 'a variable of type void');
        let init = null;
        if (this.accept('=')) init = this.initlist();
        if (init && d.ty.k === 'arr' && d.ty.n < 0) { const tmp = []; d.ty = arr(d.ty.of, this.flatten(d.ty, init, 0, tmp)); }
        if (d.ty.k === 'arr' && d.ty.n < 0) fail(d.t, 'array ' + d.name + ' needs a size');
        if (isagg(d.ty) && !d.ty.complete) fail(d.t, 'incomplete type ' + tname(d.ty));
        const s = { k: 'var', name: d.name, ty: d.ty, where: 'local', off: this.alloc(d.ty) };
        this.scope.vars.set(d.name, s);
        if (init) this.localinit(s, init);
      }
      if (!this.accept(',')) break;
    }
    this.expect(';');
  }
  globalscope() { let s = this.scope; while (s.up) s = s.up; return s; }
  localinit(s, init) {
    if (!init.list && (isscalar(s.ty) || (isagg(s.ty) && init.e && init.e.ty && isagg(init.e.ty)))) {
      const e = { op: 'assign', l: { op: 'var', sym: s, ty: s.ty, lv: true }, r: isagg(s.ty) ? init.e : this.convert(init.e, s.ty, init.t), ty: s.ty };
      this.gen(e, true);
      return;
    }
    const items = [];
    this.flatten(s.ty, init, 0, items);
    this.emit('LADDR', s.off); this.emit('ZERO', s.ty.size);
    for (const it of items) {
      if (it.str) {
        const u = it.str.wide ? 4 : 1, len = it.str.bytes.length / u;
        const n = it.n < 0 ? len + 1 : Math.min(it.n, len + 1);
        if (len > (it.n < 0 ? Infinity : it.n)) fail(it.t || this.peek(), 'string too long for its array');
        this.emit('LADDR', s.off + it.off); this.emit('CONST', 0, { sym: this.strlit(it.str) }); this.emit('COPY', n * u); this.emit('POP');
        continue;
      }
      let lv = { op: 'deref', e: { op: 'raw', ir: [['LADDR', s.off + it.off]], ty: ptr(it.ty) }, ty: it.ty, lv: true };
      if (it.bf) lv = { op: 'member', e: lv, off: 0, ty: it.bf.uns && it.bf.w === 32 ? T.uint : T.int, lv: true, bf: it.bf };
      this.gen({ op: 'assign', l: lv, r: it.e, ty: it.ty }, true);
    }
  }
  stmt() {
    const t = this.peek();
    if (t.t === 'id' && !KW.has(t.v) && this.is(':', 1)) {
      this.next(); this.next();
      const l = this.namedlabel(t.v, t);
      if (l.defined) fail(t, 'label ' + t.v + ' defined twice');
      l.defined = true; this.place(l.id);
      if (this.is('}')) return;
      return this.stmt();
    }
    if (t.t === 'p' && t.v === '{') return this.compound();
    if (t.t === 'p' && t.v === ';') { this.next(); return; }
    if (t.t !== 'id' || !KW.has(t.v)) { const e = this.expr(); this.expect(';'); this.gen(e, true); return; }
    this.next();
    switch (t.v) {
      case 'if': {
        this.expect('('); const c = this.expr(); this.expect(')');
        const lelse = this.label(), lend = this.label();
        this.cond2(c, lelse);
        this.stmt();
        if (this.accept('else')) { this.jump('JMP', lend); this.place(lelse); this.stmt(); this.place(lend); }
        else this.place(lelse);
        return;
      }
      case 'while': {
        const ltop = this.label(), lend = this.label();
        this.expect('('); const c = this.expr(); this.expect(')');
        this.place(ltop); this.cond2(c, lend);
        this.loop(lend, ltop);
        this.jump('JMP', ltop); this.place(lend);
        return;
      }
      case 'do': {
        const ltop = this.label(), lcont = this.label(), lend = this.label();
        this.place(ltop);
        this.loop(lend, lcont);
        if (!this.accept('while')) fail(this.peek(), 'expected while');
        this.expect('('); const c = this.expr(); this.expect(')'); this.expect(';');
        this.place(lcont); this.testable(c); this.genb(c); this.jump('JNZ', ltop); this.place(lend);
        return;
      }
      case 'for': {
        this.expect('(');
        this.push();
        if (this.istype()) this.localdecl();
        else { if (!this.is(';')) this.gen(this.expr(), true); this.expect(';'); }
        const c = this.is(';') ? null : this.expr(); this.expect(';');
        const step = this.is(')') ? null : this.expr(); this.expect(')');
        const ltop = this.label(), lcont = this.label(), lend = this.label();
        this.place(ltop);
        if (c) this.cond2(c, lend);
        this.loop(lend, lcont);
        this.place(lcont);
        if (step) this.gen(step, true);
        this.jump('JMP', ltop); this.place(lend);
        this.pop();
        return;
      }
      case 'switch': {
        this.expect('('); const e = this.expr(); this.expect(')');
        if (!isint(e.ty)) fail(t, 'switch on a ' + tname(e.ty));
        const w8 = is64(e.ty);
        const tmp = this.alloc(w8 ? T.vlong : T.int), ltest = this.label(), lend = this.label();
        if (w8) { this.emit('LADDR', tmp); this.gen(e); this.emit('ST8'); this.emit('POP8'); }
        else { this.gen(this.convert(e, promote(e.ty), t)); this.emit('STLP', tmp); }
        this.jump('JMP', ltest);
        const sw = { cases: new Map(), def: null, ty: promote(e.ty) };
        this.fn.sw.push(sw); this.fn.brk.push(lend);
        this.stmt();
        this.fn.sw.pop(); this.fn.brk.pop();
        this.jump('JMP', lend);
        this.place(ltest);
        for (const [v, l] of sw.cases) {
          if (w8) { this.emit('LADDR', tmp); this.emit('LD8'); this.kconst(v, sw.ty); this.emit('EQ8'); }
          else { this.emit('LDL', tmp); this.emit('CONST', v); this.emit('EQ'); }
          this.jump('JNZ', l);
        }
        this.jump('JMP', sw.def || lend);
        this.place(lend);
        return;
      }
      case 'case': {
        const sw = this.fn.sw[this.fn.sw.length - 1];
        if (!sw) fail(t, 'case outside a switch');
        const c0 = this.constexpr();
        if (typeof c0 === 'number' && !Number.isInteger(c0)) fail(t, 'case is not an integer');
        const v = this.norm(c0, sw.ty);
        this.expect(':');
        if (sw.cases.has(v)) fail(t, 'duplicate case ' + v);
        const l = this.label(); sw.cases.set(v, l); this.place(l);
        if (this.is('}')) return;
        return this.stmt();
      }
      case 'default': {
        const sw = this.fn.sw[this.fn.sw.length - 1];
        if (!sw) fail(t, 'default outside a switch');
        this.expect(':');
        if (sw.def) fail(t, 'two defaults');
        sw.def = this.label(); this.place(sw.def);
        if (this.is('}')) return;
        return this.stmt();
      }
      case 'break': { const l = this.fn.brk[this.fn.brk.length - 1]; if (!l) fail(t, 'break outside a loop or switch'); this.expect(';'); this.jump('JMP', l); return; }
      case 'continue': { const l = this.fn.cont[this.fn.cont.length - 1]; if (!l) fail(t, 'continue outside a loop'); this.expect(';'); this.jump('JMP', l); return; }
      case 'goto': { const n = this.ident(); this.expect(';'); this.jump('JMP', this.namedlabel(n, t).id); return; }
      case 'return': {
        const rt = this.fn.ty.ret;
        if (this.accept(';')) { this.ret0(); return; }
        const e = this.expr(); this.expect(';');
        if (rt.k === 'void') { this.gen(e); this.emit('RET'); return; }
        if (this.fn.sret) {
          if (!e.ty || e.ty !== rt) fail(t, 'returning ' + tname(e.ty) + ' from a function returning ' + tname(rt));
          this.emit('LDL', 8); this.genaddr(e); this.emit('COPY', rt.size); this.emit('RET'); return;
        }
        this.gen(this.convert(e, rt, t)); this.emit(wide(rt) ? 'RET8' : 'RET');
        return;
      }
    }
    fail(t, 'unexpected ' + t.v);
  }
  loop(lend, lcont) { this.fn.brk.push(lend); this.fn.cont.push(lcont); this.stmt(); this.fn.brk.pop(); this.fn.cont.pop(); }
  namedlabel(n, t) { let l = this.fn.labels.get(n); if (!l) { l = { id: this.label(), defined: false, t }; this.fn.labels.set(n, l); } return l; }
  cond2(c, lfalse) { this.testable(c); this.genb(c); this.jump('JZ', lfalse); }
  genb(e) {
    this.gen(e);
    const ty = decay(e.ty);
    if (is64(ty)) { this.emit('NOT8'); this.emit('NOT'); }
    else if (isflt(ty)) { this.kconst(0, T.double); this.emit('FNE'); }
  }
  testable(e) { if (!isscalar(decay(e.ty))) fail(e.t, 'a ' + tname(e.ty) + ' used as a condition'); }

  expr() {
    let e = this.assign();
    while (this.is(',')) { const t = this.next(); const r = this.assign(); e = { op: 'comma', l: e, r, ty: r.ty, t }; }
    return e;
  }
  assign() {
    const l = this.cond();
    const t = this.peek();
    if (t.t === 'p' && (t.v === '=' || /^(\+|-|\*|\/|%|&|\||\^|<<|>>)=$/.test(t.v))) {
      this.next();
      const r = this.assign();
      if (!l.lv) fail(t, 'assignment to something that is not a variable');
      if (l.ty.k === 'arr' || l.ty.k === 'fn') fail(t, 'assignment to an array or a function');
      if (t.v === '=') {
        if (isagg(l.ty)) { if (r.ty !== l.ty) fail(t, 'assigning ' + tname(r.ty) + ' to ' + tname(l.ty)); return { op: 'assign', l, r, ty: l.ty, t }; }
        return { op: 'assign', l, r: this.convert(r, l.ty, t), ty: l.ty, t };
      }
      const o = t.v.slice(0, -1), rt = decay(r.ty);
      if (!isscalar(l.ty)) fail(t, 'bad operand for ' + t.v);
      let ct;
      if (isptr(l.ty)) { if (o !== '+' && o !== '-') fail(t, 'bad operand for ' + t.v); if (!isint(rt)) fail(t, 'pointer ' + t.v + ' a ' + tname(r.ty)); ct = T.int; }
      else if (!isnum(rt)) fail(t, 'bad operand for ' + t.v);
      else if (o === '<<' || o === '>>') { if (!isint(l.ty) || !isint(rt)) fail(t, 'bad operand for ' + t.v); ct = promote(l.ty); }
      else { ct = arith(l.ty, rt); if (isflt(ct) && /[%&|^]/.test(o)) fail(t, 'bad operand for ' + t.v); }
      const rc = this.convert(r, o === '<<' || o === '>>' || isptr(l.ty) ? T.int : ct, t);
      return { op: 'opassign', o, l, r: rc, ty: l.ty, ct, t, uns: ct.uns, k: isptr(l.ty) ? this.elsize(l.ty, t) : 1 };
    }
    return l;
  }
  cond() {
    const c = this.binary(0);
    if (!this.is('?')) return c;
    const t = this.next();
    const a = this.expr(); this.expect(':'); const b = this.cond();
    this.testable(c);
    let ty;
    const at = decay(a.ty), bt = decay(b.ty);
    if (isnum(at) && isnum(bt)) ty = arith(at, bt);
    else if (isptr(at)) ty = at;
    else if (isptr(bt)) ty = bt;
    else if (isagg(at) && at === bt) ty = at;
    else if (at.k === 'void' || bt.k === 'void') ty = T.void;
    else fail(t, 'mismatched types in ?:');
    return { op: 'cond', c, a: isscalar(ty) ? this.convert(a, ty, t) : a, b: isscalar(ty) ? this.convert(b, ty, t) : b, ty, t };
  }
  binary(min) {
    const PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
    let l = this.unary();
    for (;;) {
      const t = this.peek();
      const p = t.t === 'p' ? PREC[t.v] : undefined;
      if (!p || p <= min) return l;
      this.next();
      const r = this.binary(p);
      l = this.mkbin(t.v, l, r, t);
    }
  }
  elsize(pt, t) {
    const to = pt.to;
    if (to.k === 'void') return 1;
    if (to.k === 'fn') fail(t, 'arithmetic on a function pointer');
    if (isagg(to) && !to.complete) fail(t, 'arithmetic on a pointer to an incomplete type');
    return to.size;
  }
  mkbin(o, l, r, t) {
    const lt = decay(l.ty), rt = decay(r.ty);
    if (o === '&&' || o === '||') { this.testable(l); this.testable(r); return { op: o === '&&' ? 'land' : 'lor', l, r, ty: T.int, t }; }
    if (['==', '!=', '<', '>', '<=', '>='].includes(o)) {
      if (isnum(lt) && isnum(rt)) { const ct = arith(lt, rt); return { op: 'bin', o, l: this.convert(l, ct, t), r: this.convert(r, ct, t), ty: T.int, ct, uns: !!ct.uns, t }; }
      if ((isptr(lt) || isint(lt)) && (isptr(rt) || isint(rt))) return { op: 'bin', o, l: this.convert(l, isptr(lt) ? lt : T.uint, t), r: this.convert(r, isptr(rt) ? rt : T.uint, t), ty: T.int, uns: true, t };
      fail(t, 'comparing ' + tname(lt) + ' and ' + tname(rt));
    }
    if (o === '+' || o === '-') {
      if (isptr(lt) && isint(rt)) return { op: 'bin', o, l, r: { op: 'scale', e: this.convert(r, T.int, t), k: this.elsize(lt, t), ty: T.int }, ty: lt, t };
      if (o === '+' && isint(lt) && isptr(rt)) return { op: 'bin', o, l: r, r: { op: 'scale', e: this.convert(l, T.int, t), k: this.elsize(rt, t), ty: T.int }, ty: rt, t };
      if (o === '-' && isptr(lt) && isptr(rt)) {
        const k = this.elsize(lt, t);
        return { op: 'unscale', e: { op: 'bin', o: '-', l, r, ty: T.int, t }, k, ty: T.int, t };
      }
    }
    if (['+', '-', '*', '/'].includes(o)) {
      if (!isnum(lt) || !isnum(rt)) fail(t, 'bad operands for ' + o + ': ' + tname(lt) + ' and ' + tname(rt));
    } else if (!isint(lt) || !isint(rt)) fail(t, 'bad operands for ' + o + ': ' + tname(lt) + ' and ' + tname(rt));
    if (o === '<<' || o === '>>') { const ty = promote(lt); return { op: 'bin', o, l: this.convert(l, ty, t), r: this.convert(r, T.int, t), ty, ct: ty, uns: ty.uns, t }; }
    const ty = arith(lt, rt);
    return { op: 'bin', o, l: this.convert(l, ty, t), r: this.convert(r, ty, t), ty, ct: ty, uns: !!ty.uns, t };
  }
  convert(e, ty, t) {
    const from = decay(e.ty);
    if (ty.k === 'void') return e;
    if (isagg(ty) || isagg(from)) { if (from !== ty) fail(t || e.t, 'cannot convert ' + tname(e.ty) + ' to ' + tname(ty)); return e; }
    if (from.k === 'void') fail(t || e.t, 'void value used');
    if ((isptr(ty) && isflt(from)) || (isflt(ty) && isptr(from))) fail(t || e.t, 'cannot convert ' + tname(e.ty) + ' to ' + tname(ty));
    if (isptr(ty) && isint(from) && !(e.op === 'num' && e.v === 0) && from.size < 4) fail(t || e.t, 'converting ' + tname(from) + ' to a pointer');
    if (e.op === 'num' && (isnum(ty) || isptr(ty)) && (isnum(from) || isptr(from))) { const v = this.cvt(e.v, from, ty); if (v !== null) return { op: 'num', v, ty, t: e.t || t }; }
    if ((isnum(ty) || isptr(ty)) && (isnum(from) || isptr(from))) return { op: 'cast', e, ty, t };
    fail(t || e.t, 'cannot convert ' + tname(e.ty) + ' to ' + tname(ty));
  }
  unary() {
    const t = this.peek();
    if (t.t === 'p') {
      switch (t.v) {
        case '-': case '+': case '~': case '!': {
          this.next(); const e = this.unary(); const et = decay(e.ty);
          if (t.v === '!') { this.testable(e); const r = { op: 'not', e, ty: T.int, t }; const v = this.fold(r); return v !== null ? { op: 'num', v, ty: T.int, t } : r; }
          if (t.v === '~' ? !isint(et) : !isnum(et)) fail(t, 'bad operand for unary ' + t.v);
          const ty = promote(et), c = this.convert(e, ty, t);
          if (t.v === '+') return c;
          const r = { op: t.v === '-' ? 'neg' : 'com', e: c, ty, t };
          const v = this.fold(r); return v !== null ? { op: 'num', v, ty, t } : r;
        }
        case '*': {
          this.next(); const e = this.unary(); const et = decay(e.ty);
          if (!isptr(et)) fail(t, 'dereferencing a ' + tname(e.ty));
          if (et.to.k === 'void') fail(t, 'dereferencing a void pointer');
          if (et.to.k === 'fn') return e;
          return { op: 'deref', e, ty: et.to, lv: true, t };
        }
        case '&': {
          this.next(); const e = this.unary();
          if (e.op === 'var' && e.sym.ty.k === 'fn') return { op: 'var', sym: e.sym, ty: ptr(e.sym.ty), decayed: true, t, fnaddr: true };
          if (!e.lv && !(e.op === 'str')) fail(t, 'taking the address of something that is not a variable');
          if (e.bf) fail(t, 'taking the address of a bit field');
          return { op: 'addr', e, ty: ptr(e.ty), t };
        }
        case '++': case '--': {
          this.next(); const e = this.unary();
          this.incable(e, t);
          return { op: 'preinc', e, d: t.v === '++' ? 1 : -1, k: isptr(e.ty) ? this.elsize(e.ty, t) : 1, ty: e.ty, t };
        }
        case '(':
          if (this.istype(1)) {
            this.next(); const ty = this.typename(); this.expect(')');
            if (this.is('{')) return this.postfix(this.clit(ty, t));
            const e = this.unary();
            if (isagg(ty)) fail(t, 'cast to a ' + ty.k);
            if (ty.k === 'void') return { op: 'cast', e, ty, t };
            if (isagg(e.ty)) fail(t, 'cast of a ' + e.ty.k);
            const c = this.convert(e, ty, t);
            return c.op === 'num' || c.op === 'cast' ? Object.assign(c, { ty }) : { op: 'cast', e: c, ty, t };
          }
      }
    }
    if (t.t === 'id' && t.v === 'sizeof') {
      this.next();
      let ty;
      if (this.is('(') && this.istype(1)) {
        this.next(); ty = this.typename(); this.expect(')');
        if (this.is('{')) { const save = this.fn ? this.fn.ir.length : 0; ty = this.postfix(this.clit(ty, t)).ty; if (this.fn) this.fn.ir.length = save; }
      }
      else { const save = this.fn ? this.fn.ir.length : 0; ty = this.unary().ty; if (this.fn) this.fn.ir.length = save; }
      if (ty.k === 'fn' || ty.k === 'void' || (ty.k === 'arr' && ty.n < 0) || (isagg(ty) && !ty.complete)) fail(t, 'sizeof of an incomplete type');
      return { op: 'num', v: ty.size, ty: T.uint, t };
    }
    return this.postfix();
  }
  incable(e, t) { if (!e.lv || !isscalar(e.ty)) fail(t, 'bad operand for ' + t.v); }
  clit(ty, t) {
    if (ty.k === 'fn' || ty.k === 'void') fail(t, 'a compound literal of type ' + tname(ty));
    if (isagg(ty) && !ty.complete) fail(t, 'a compound literal of incomplete type ' + tname(ty));
    const init = this.initlist();
    if (ty.k === 'arr' && ty.n < 0) ty = arr(ty.of, this.flatten(ty, init, 0, []));
    if (!this.fn) {
      const s = { k: 'var', name: '(literal)', ty, where: 'global', label: this.local('.lit'), static: true };
      this.staticinit(s, init);
      return { op: 'var', sym: s, ty: s.ty, lv: true, t };
    }
    const s = { k: 'var', name: '(literal)', ty, where: 'local', off: this.alloc(ty) };
    return { op: 'clit', sym: s, init, ty, lv: true, t };
  }
  postfix(e0) {
    let e = e0 || this.primary();
    for (;;) {
      const t = this.peek();
      if (t.t !== 'p') return e;
      if (t.v === '[') {
        this.next(); const i = this.expr(); this.expect(']');
        const s = this.mkbin('+', e, i, t);
        if (!isptr(s.ty)) fail(t, 'subscript of a ' + tname(e.ty));
        e = { op: 'deref', e: s, ty: s.ty.to, lv: true, t };
        continue;
      }
      if (t.v === '(') { this.next(); e = this.call(e, t); continue; }
      if (t.v === '.' || t.v === '->') {
        this.next();
        const name = this.ident();
        let base = e, st = e.ty;
        if (t.v === '->') { const pt = decay(e.ty); if (!isptr(pt) || !isagg(pt.to)) fail(t, '-> on a ' + tname(e.ty)); st = pt.to; base = { op: 'deref', e, ty: st, lv: true, t }; }
        else if (!isagg(st)) fail(t, '. on a ' + tname(e.ty));
        if (!st.complete) fail(t, 'incomplete ' + tname(st));
        const f = st.fields.find(x => x.name === name);
        if (!f) fail(t, 'no member ' + name + ' in ' + tname(st));
        e = { op: 'member', e: base, off: f.off, ty: f.bf ? (f.bf.uns && f.bf.w === 32 ? T.uint : T.int) : f.ty, lv: base.lv !== false, t, bf: f.bf };
        continue;
      }
      if (t.v === '++' || t.v === '--') { this.next(); this.incable(e, t); e = { op: 'postinc', e, d: t.v === '++' ? 1 : -1, k: isptr(e.ty) ? this.elsize(e.ty, t) : 1, ty: e.ty, t }; continue; }
      return e;
    }
  }
  call(f, t) {
    const args = [];
    if (!this.accept(')')) for (;;) { args.push(this.assign()); if (args.length > 64) fail(t, 'too many arguments'); if (this.accept(')')) break; this.expect(','); }
    if (f.op === 'ident') {
      if (f.name === '_sys' || f.name === '_fcall') {
        if (!this.fn) fail(t, f.name + ' outside a function');
        if (args.length !== 1 || typeof this.fold(args[0]) !== 'number') fail(t, f.name + ' takes a constant');
        const n = this.fold(args[0]);
        if (f.name === '_sys') return { op: 'sys', n, ty: J.SYS64.has(n) ? T.vlong : T.int, t };
        return { op: 'fcall', n, ty: n === 1 ? T.int : T.double, t };
      }
      fail(t, 'undeclared function ' + f.name);
    }
    let ft = decay(f.ty);
    if (isptr(ft) && ft.to.k === 'fn') ft = ft.to;
    if (ft.k !== 'fn') fail(t, 'calling a ' + tname(f.ty));
    if (f.op === 'var') f.sym.used = true;
    if (ft.proto) {
      if (args.length < ft.params.length || (!ft.va && args.length > ft.params.length)) fail(t, 'wrong number of arguments: ' + args.length + ' for ' + ft.params.length);
    }
    const conv = args.map((a, k) => {
      if (ft.proto && k < ft.params.length) return this.convert(a, ft.params[k], t);
      if (a.ty.k === 'void') fail(t, 'void argument');
      return isagg(a.ty) ? a : this.convert(a, argpromote(decay(a.ty)), t);
    });
    if (isagg(ft.ret) && !ft.ret.complete) fail(t, 'incomplete return type');
    return { op: 'call', f, ft, args: conv, ty: ft.ret, t };
  }
  primary() {
    const t = this.next();
    if (t.t === 'num') {
      if (t.flt) return { op: 'num', v: t.v, ty: t.flt === 'float' ? T.float : T.double, t };
      if (t.is64) return { op: 'num', v: t.v, ty: t.uns ? T.uvlong : T.vlong, t };
      return { op: 'num', v: t.v, ty: t.uns ? T.uint : T.int, t };
    }
    if (t.t === 'str') {
      const parts = [t];
      while (this.peek().t === 'str') { parts.push(this.next()); if (parts.reduce((n, p) => n + p.v.length, 0) > LIM.strlen) fail(t, 'string too long'); }
      if (parts.some(p => p.wide)) {
        const runes = [].concat(...parts.map(p => p.runes || Array.from(P9.str(new Uint8Array(p.v)), c => c.codePointAt(0))));
        const bytes = new Uint8Array(runes.length * 4), dv = new DataView(bytes.buffer);
        runes.forEach((r, k) => dv.setUint32(4 * k, r, true));
        return { op: 'str', bytes, wide: true, ty: arr(T.uint, runes.length + 1), t, lv: false };
      }
      let b = t.v.slice();
      for (const p of parts.slice(1)) { b = b.concat(p.v); if (b.length > LIM.strlen) fail(t, 'string too long'); }
      const bytes = new Uint8Array(b);
      return { op: 'str', bytes, ty: arr(T.char, bytes.length + 1), t, lv: false };
    }
    if (t.t === 'p' && t.v === '(') { const e = this.expr(); this.expect(')'); return e; }
    if (t.t === 'id' && !KW.has(t.v)) {
      const s = this.lookup(t.v);
      if (!s) { if (this.is('(')) return { op: 'ident', name: t.v, ty: T.int, t }; fail(t, 'undeclared ' + t.v); }
      if (s.k === 'enum') return { op: 'num', v: s.v, ty: T.int, t };
      if (s.k === 'typedef') fail(t, 'unexpected type name ' + t.v);
      return { op: 'var', sym: s, ty: s.ty, lv: s.ty.k !== 'fn', t };
    }
    fail(t, t.t === 'eof' ? 'unexpected end of file' : 'unexpected ' + (t.s || t.v));
  }

  load(ty) {
    if (ty.k === 'arr' || ty.k === 'fn' || isagg(ty)) return;
    if (wide(ty)) this.emit(ty === T.float ? 'LDF' : 'LD8');
    else if (ty.k === 'int' && ty.size === 1) this.emit(ty.uns ? 'LD1U' : 'LD1');
    else if (ty.k === 'int' && ty.size === 2) this.emit(ty.uns ? 'LD2U' : 'LD2');
    else this.emit('LD4');
  }
  store(ty) { this.emit(ty === T.float ? 'STF' : wide(ty) ? 'ST8' : ty.size === 1 ? 'ST1' : ty.size === 2 ? 'ST2' : 'ST4'); }
  dropv(ty) { this.emit(ty && wide(ty) ? 'POP8' : 'POP'); }
  kconst(v, ty) {
    if (isflt(ty)) { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, Number(v), true); this.emit('CONST', b.getInt32(4, true)); this.emit('CONST', b.getInt32(0, true)); return; }
    if (is64(ty)) { const u = BigInt.asUintN(64, BigInt(v)); this.emit('CONST', Number(u >> 32n) | 0); this.emit('CONST', Number(u & 0xffffffffn) | 0); return; }
    this.emit('CONST', typeof v === 'bigint' ? Number(BigInt.asIntN(32, v)) : v);
  }
  cvtcode(from, to) {
    const E1 = op => this.emit(op);
    if (to.k === 'void' || isagg(to) || isagg(from) || from === to) return;
    const ff = isflt(from), tf = isflt(to), f64 = is64(from), t64 = is64(to);
    if (ff && tf) { if (to.size === 4 && from.size === 8) E1('FROUND'); return; }
    if (ff) { if (t64) E1(to.uns ? 'D2UV' : 'D2V'); else { E1(to.uns && to.size === 4 ? 'D2U' : 'D2I'); if (isint(to) && to.size < 4) this.ext(to); } return; }
    if (tf && f64 && to.size === 4) { E1(from.uns ? 'UV2F' : 'V2F'); return; }
    if (tf) { E1(f64 ? (from.uns ? 'UV2D' : 'V2D') : isint(from) && from.uns ? 'U2D' : 'I2D'); if (to.size === 4) E1('FROUND'); return; }
    if (f64 && t64) return;
    if (f64) { E1('V2I'); if (isint(to) && to.size < 4) this.ext(to); return; }
    if (t64) { E1(isint(from) && !from.uns ? 'I2V' : 'U2V'); return; }
    if (isint(to) && to.size < 4 && !(isint(from) && from.size <= to.size && from.uns === to.uns)) this.ext(to);
  }
  opname(o, ct, uns) {
    if (ct && isflt(ct)) return { '+': 'FADD', '-': 'FSUB', '*': 'FMUL', '/': 'FDIV', '==': 'FEQ', '!=': 'FNE', '<': 'FLT', '<=': 'FLE', '>': 'FGT', '>=': 'FGE' }[o];
    if (ct && is64(ct)) { const u = ct.uns; return { '+': 'ADD8', '-': 'SUB8', '*': 'MUL8', '/': u ? 'DIVU8' : 'DIV8', '%': u ? 'MODU8' : 'MOD8', '&': 'AND8', '|': 'OR8', '^': 'XOR8', '<<': 'SHL8', '>>': u ? 'SHRU8' : 'SHR8', '==': 'EQ8', '!=': 'NE8', '<': u ? 'LTU8' : 'LT8', '<=': u ? 'LEU8' : 'LE8', '>': u ? 'GTU8' : 'GT8', '>=': u ? 'GEU8' : 'GE8' }[o]; }
    const u = uns;
    return { '+': 'ADD', '-': 'SUB', '*': 'MUL', '/': u ? 'DIVU' : 'DIV', '%': u ? 'MODU' : 'MOD', '&': 'AND', '|': 'OR', '^': 'XOR', '<<': 'SHL', '>>': u ? 'SHRU' : 'SHR', '==': 'EQ', '!=': 'NE', '<': u ? 'LTU' : 'LT', '<=': u ? 'LEU' : 'LE', '>': u ? 'GTU' : 'GT', '>=': u ? 'GEU' : 'GE' }[o];
  }
  bfmask(f) { return f.w === 32 ? -1 : (1 << f.w) - 1; }
  bfload(ta, f) {
    this.emit('LDL', ta); this.emit(f.S === 1 ? 'LD1U' : f.S === 2 ? 'LD2U' : 'LD4');
    if (f.uns) { if (f.pos) { this.emit('CONST', f.pos); this.emit('SHRU'); } if (f.w < 32) { this.emit('CONST', this.bfmask(f)); this.emit('AND'); } }
    else { const l = 32 - f.pos - f.w; if (l) { this.emit('CONST', l); this.emit('SHL'); } if (f.w < 32) { this.emit('CONST', 32 - f.w); this.emit('SHR'); } }
  }
  bfstore(ta, f, tv) {
    const m = this.bfmask(f);
    this.emit('LDL', ta); this.emit('LDL', ta); this.emit(f.S === 1 ? 'LD1U' : f.S === 2 ? 'LD2U' : 'LD4');
    this.emit('CONST', ~(m << f.pos)); this.emit('AND');
    this.emit('LDL', tv); this.emit('CONST', m); this.emit('AND');
    if (f.pos) { this.emit('CONST', f.pos); this.emit('SHL'); }
    this.emit('OR'); this.emit(f.S === 1 ? 'ST1' : f.S === 2 ? 'ST2' : 'ST4'); this.emit('POP');
  }
  genbf(e, drop) {
    const l = e.op === 'preinc' || e.op === 'postinc' ? e.e : e.l, f = l.bf;
    const ta = this.alloc(T.int), tv = this.alloc(T.int);
    this.genaddr(l); this.emit('STLP', ta);
    if (e.op === 'assign') { this.gen(this.convert(e.r, T.int, e.t)); this.emit('STLP', tv); }
    else if (e.op === 'opassign') {
      this.bfload(ta, f); this.cvtcode(l.ty, e.ct); this.gen(e.r);
      this.emit(this.opname(e.o, e.ct, e.uns)); if (e.ct === T.float) this.emit('FROUND');
      this.cvtcode(e.ct, T.int); this.emit('STLP', tv);
    } else {
      this.bfload(ta, f);
      if (e.op === 'postinc') { const to = this.alloc(T.int); this.emit('DUP'); this.emit('STLP', to); this.emit('ADDI', e.d); this.emit('STLP', tv); this.bfstore(ta, f, tv); if (!drop) this.emit('LDL', to); return; }
      this.emit('ADDI', e.d); this.emit('STLP', tv);
    }
    this.bfstore(ta, f, tv);
    if (!drop) this.bfload(ta, f);
  }
  ext(ty) { if (ty.k === 'int' && ty.size === 1) this.emit(ty.uns ? 'ZX8' : 'SX8'); else if (ty.k === 'int' && ty.size === 2) this.emit(ty.uns ? 'ZX16' : 'SX16'); }
  genaddr(e) {
    switch (e.op) {
      case 'var':
        if (e.sym.where === 'local') this.emit('LADDR', e.sym.off);
        else { this.emit('CONST', 0, { sym: e.sym.label }); e.sym.used = true; }
        return;
      case 'deref': return this.gen(e.e);
      case 'member': this.genaddr(e.e); if (e.off) this.emit('ADDI', e.off); return;
      case 'str': this.emit('CONST', 0, { sym: this.strlit(e) }); return;
      case 'clit': this.localinit(e.sym, e.init); this.emit('LADDR', e.sym.off); return;
      case 'call': case 'cond': case 'comma': case 'assign':
        if (isagg(e.ty)) return this.gen(e);
    }
    fail(e.t, 'not addressable');
  }
  gen(e, drop) {
    const E1 = (op, imm) => this.emit(op, imm);
    if (e.op !== 'num' && e.ty && isnum(e.ty) && (e.op === 'bin' || e.op === 'scale' || e.op === 'cast' || e.op === 'neg' || e.op === 'com' || e.op === 'cond')) {
      const v = this.fold(e);
      if (v !== null) { if (!drop) this.kconst(v, e.ty); return; }
    }
    if (((e.op === 'assign' || e.op === 'opassign') && e.l.bf) || ((e.op === 'preinc' || e.op === 'postinc') && e.e.bf)) return this.genbf(e, drop);
    switch (e.op) {
      case 'num': if (!drop) this.kconst(e.v, e.ty); return;
      case 'str': this.genaddr(e); break;
      case 'raw': for (const [op, imm] of e.ir) E1(op, imm); break;
      case 'clit': this.localinit(e.sym, e.init); return this.gen({ op: 'var', sym: e.sym, ty: e.ty, lv: true, t: e.t }, drop);
      case 'ident': fail(e.t, 'undeclared ' + e.name);
      case 'var':
        if (e.sym.k === 'func') { this.emit('CONST', 0, { sym: e.sym.label }); e.sym.used = true; break; }
        if (e.sym.where === 'local' && isscalar(e.ty) && !wide(e.ty) && e.ty.size === 4) { if (!drop) E1('LDL', e.sym.off); return; }
        this.genaddr(e); this.load(e.ty); break;
      case 'member':
        if (e.bf) { const ta = this.alloc(T.int); this.genaddr(e); E1('STLP', ta); this.bfload(ta, e.bf); break; }
        this.genaddr(e); this.load(e.ty); break;
      case 'deref': this.genaddr(e); this.load(e.ty); break;
      case 'addr': this.genaddr(e.e); break;
      case 'scale': this.gen(e.e); if (e.k !== 1) { E1('CONST', e.k); E1('MUL'); } break;
      case 'unscale': this.gen(e.e); if (e.k !== 1) { E1('CONST', e.k); E1('DIV'); } break;
      case 'cast': {
        this.gen(e.e, drop && e.ty.k === 'void');
        if (drop && e.ty.k === 'void') return;
        if (e.ty.k === 'void') { this.dropv(decay(e.e.ty)); E1('CONST', 0); break; }
        this.cvtcode(decay(e.e.ty), e.ty);
        break;
      }
      case 'neg': this.gen(e.e); E1(isflt(e.ty) ? 'FNEG' : is64(e.ty) ? 'NEG8' : 'NEG'); break;
      case 'com': this.gen(e.e); E1(is64(e.ty) ? 'COM8' : 'COM'); break;
      case 'not': this.genb(e.e); E1('NOT'); break;
      case 'bin': {
        this.gen(e.l); this.gen(e.r);
        E1(this.opname(e.o, e.ct, e.uns));
        if (e.ty === T.float) E1('FROUND');
        break;
      }
      case 'land': case 'lor': {
        const lf = this.label(), le = this.label();
        const j = e.op === 'land' ? 'JZ' : 'JNZ';
        this.genb(e.l); this.jump(j, lf); this.genb(e.r); this.jump(j, lf);
        E1('CONST', e.op === 'land' ? 1 : 0); this.jump('JMP', le);
        this.place(lf); E1('CONST', e.op === 'land' ? 0 : 1); this.place(le);
        break;
      }
      case 'cond': {
        const lb = this.label(), le = this.label();
        this.genb(e.c); this.jump('JZ', lb);
        this.gen(e.a); this.jump('JMP', le);
        this.place(lb); this.gen(e.b); this.place(le);
        break;
      }
      case 'comma': this.gen(e.l, true); this.gen(e.r, drop); return;
      case 'assign': {
        const l = e.l;
        if (isagg(e.ty)) { this.genaddr(l); this.genaddr(e.r); E1('COPY', e.ty.size); break; }
        if (drop && l.op === 'var' && l.sym.where === 'local' && e.ty.size === 4 && !wide(e.ty)) { this.gen(e.r); E1('STLP', l.sym.off); return; }
        this.genaddr(l); this.gen(e.r); this.store(e.ty);
        if (!drop) this.ext(e.ty);
        break;
      }
      case 'opassign': {
        const l = e.l, ty = e.ty, ct = e.ct;
        if (l.op === 'var' && l.sym.where === 'local' && ty.size === 4 && !wide(ty) && !wide(ct)) {
          E1('LDL', l.sym.off); this.cvtcode(ty, ct); this.gen(e.r);
          if (e.k !== 1) { E1('CONST', e.k); E1('MUL'); }
          E1(this.opname(e.o, ct, e.uns)); this.cvtcode(ct, ty);
          if (!drop) E1('DUP');
          E1('STLP', l.sym.off);
          return;
        }
        this.genaddr(l); E1('DUP'); this.load(ty); this.cvtcode(ty, ct); this.gen(e.r);
        if (e.k !== 1) { E1('CONST', e.k); E1('MUL'); }
        E1(this.opname(e.o, ct, e.uns)); if (ct === T.float) E1('FROUND');
        this.cvtcode(ct, ty); this.store(ty);
        if (!drop) this.ext(ty);
        break;
      }
      case 'preinc': case 'postinc': {
        const l = e.e, ty = e.ty, k = e.d * e.k;
        if (wide(ty)) {
          const add = () => { this.kconst(isflt(ty) ? e.d : BigInt(e.d), ty); E1(isflt(ty) ? 'FADD' : 'ADD8'); if (ty === T.float) E1('FROUND'); };
          if (drop || e.op === 'preinc') { this.genaddr(l); E1('DUP'); this.load(ty); add(); this.store(ty); break; }
          const ta = this.alloc(T.int), tv = this.alloc(T.double);
          this.genaddr(l); E1('STLP', ta);
          E1('LADDR', tv); E1('LDL', ta); this.load(ty); E1('ST8');
          E1('LDL', ta); E1('LADDR', tv); E1('LD8'); add(); this.store(ty); E1('POP8');
          break;
        }
        if (l.op === 'var' && l.sym.where === 'local' && ty.size === 4 && (drop || e.op === 'preinc')) {
          E1('LDL', l.sym.off); E1('ADDI', k);
          if (!drop) E1('DUP');
          E1('STLP', l.sym.off);
          return;
        }
        this.genaddr(l); E1('DUP'); this.load(ty); E1('ADDI', k); this.store(ty);
        if (drop) break;
        if (e.op === 'postinc') E1('ADDI', -k); else this.ext(ty);
        break;
      }
      case 'call': {
        let size = 0;
        for (let k = e.args.length - 1; k >= 0; k--) {
          const a = e.args[k];
          if (isagg(a.ty)) { this.genaddr(a); E1('ARGN', a.ty.size); size += round(a.ty.size, 4); }
          else { this.gen(a); size += wide(a.ty) ? 8 : 4; }
        }
        if (isagg(e.ty)) { const tmp = this.alloc(e.ty); E1('LADDR', tmp); size += 4; }
        if (e.f.op === 'var' && e.f.sym.k === 'func') { this.emit('CALL', 0, { sym: e.f.sym.label }); e.f.sym.used = true; }
        else { this.gen(e.f); E1('CALLI'); }
        E1(wide(e.ty) ? 'RESULT8' : 'RESULT', size);
        if (!drop) this.ext(e.ty);
        break;
      }
      case 'sys': E1('SYSCALL', e.n); break;
      case 'fcall': E1('FCALL', e.n); break;
      default: fail(e.t, 'cannot compile ' + e.op);
    }
    if (drop) this.dropv(e.ty);
  }

  emitfn(label, global, ir) {
    ir = peephole(ir);
    const o = this.obj;
    o.tlen = round(o.tlen, 4);
    while (o.text.length < o.tlen) o.text.push(0);
    const y = o.sym(label);
    if (y.sec !== 'U') throw new Fail(label + ' defined twice');
    y.sec = 'T'; y.off = o.tlen; y.global = global;
    const pos = new Map();
    let pc = o.tlen;
    for (const i of ir) { if (i.op === 'L') pos.set(i.id, pc); else pc += J.IMM[OP[i.L ? i.op : i.op]] ? 5 : 1; }
    if (pc > LIM.text) throw new Fail('text too large');
    pc = o.tlen;
    for (const i of ir) {
      if (i.op === 'L') continue;
      const c = OP[i.op];
      if (c === undefined) throw new Fail('internal: bad op ' + i.op);
      o.text.push(c);
      if (J.IMM[c]) {
        let v = i.imm | 0;
        if (i.L) v = pos.get(i.L) - pc;
        if (i.sym) { o.rel.push({ sec: 'T', off: pc + 1, sym: i.sym, add: v }); o.sym(i.sym); }
        o.text.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
        pc += 5;
      } else pc++;
    }
    o.tlen = pc;
    if (this.listing) this.listing.push(listing(label, ir));
  }
}

function peephole(ir) {
  const out = [];
  for (let k = 0; k < ir.length; k++) {
    const i = ir[k], n = ir[k + 1];
    if (i.op === 'LADDR' && n && n.op === 'LD4') { out.push({ op: 'LDL', imm: i.imm }); k++; continue; }
    if (i.op === 'CONST' && !i.sym && n && (n.op === 'ADD' || n.op === 'SUB')) { out.push({ op: 'ADDI', imm: n.op === 'ADD' ? i.imm : -i.imm | 0 }); k++; continue; }
    if (i.op === 'ADDI' && i.imm === 0) continue;
    if (i.op === 'JMP' && n && n.op === 'L' && n.id === i.L) continue;
    out.push(i);
  }
  return out;
}
function listing(label, ir) {
  const lines = [label + ':'];
  for (const i of ir) {
    if (i.op === 'L') { lines.push('L' + i.id + ':'); continue; }
    const c = OP[i.op];
    lines.push('\t' + i.op + (J.IMM[c] ? '\t' + (i.L ? 'L' + i.L : i.sym ? i.sym + (i.imm ? '+' + i.imm : '') : i.imm) : ''));
  }
  return lines.join('\n') + '\n';
}

const OBJMAGIC = 'j object\n';
function writeobj(o) {
  const syms = [...o.syms.values()];
  const idx = new Map(syms.map((s, k) => [s.name, k]));
  const parts = [P9.utf8(OBJMAGIC)];
  const w = [];
  const u32 = v => { w.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff); };
  u32(o.tlen); u32(o.dlen); u32(o.bss); u32(syms.length); u32(o.rel.length);
  parts.push(new Uint8Array(w)); w.length = 0;
  parts.push(new Uint8Array(o.text)); parts.push(o.data.subarray(0, o.dlen));
  for (const s of syms) {
    const nb = P9.utf8(s.name);
    w.push(s.sec.charCodeAt(0), s.global ? 1 : 0); u32(s.off); u32(s.size || 0); w.push(nb.length & 0xff, nb.length >> 8); for (const b of nb) w.push(b);
  }
  for (const r of o.rel) { w.push(r.sec.charCodeAt(0)); u32(r.off); u32(idx.get(r.sym)); u32(r.add); }
  parts.push(new Uint8Array(w));
  return P9.concat(parts);
}
function readobj(b, name) {
  const bad = why => { throw err(name + ': bad object file: ' + why); };
  const m = P9.utf8(OBJMAGIC);
  if (b.length < m.length + 20) bad('too short');
  for (let k = 0; k < m.length; k++) if (b[k] !== m[k]) bad('not a j object');
  let o = m.length;
  const u32 = () => { if (o + 4 > b.length) bad('truncated'); const v = (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0; o += 4; return v; };
  const tlen = u32(), dlen = u32(), bss = u32(), nsym = u32(), nrel = u32();
  if (tlen > LIM.text || dlen > LIM.data || bss > J.MEMMAX || nsym > LIM.syms || nrel > 4 * LIM.syms) bad('sizes');
  if (o + tlen + dlen > b.length) bad('truncated');
  const text = b.slice(o, o + tlen); o += tlen;
  const data = b.slice(o, o + dlen); o += dlen;
  const syms = [];
  for (let k = 0; k < nsym; k++) {
    if (o + 12 > b.length) bad('truncated');
    const sec = String.fromCharCode(b[o]), global = !!b[o + 1]; o += 2;
    const off = u32(), size = u32();
    if (o + 2 > b.length) bad('truncated');
    const n = b[o] | b[o + 1] << 8; o += 2;
    if (o + n > b.length) bad('truncated');
    const nm = P9.str(b.subarray(o, o + n)); o += n;
    if (!'UTDBC'.includes(sec)) bad('symbol section');
    const lim = sec === 'T' ? tlen : sec === 'D' ? dlen : sec === 'B' ? bss : sec === 'C' ? J.MEMMAX : 0;
    if (sec !== 'U' && sec !== 'C' && off > lim) bad('symbol ' + nm + ' outside its section');
    if (sec === 'C' && size > J.MEMMAX) bad('common too large');
    syms.push({ name: nm, sec, global, off, size });
  }
  const rel = [];
  for (let k = 0; k < nrel; k++) {
    if (o + 13 > b.length) bad('truncated');
    const sec = String.fromCharCode(b[o]); o++;
    const off = u32(), sym = u32(), add = u32() | 0;
    if (sec !== 'T' && sec !== 'D') bad('relocation section');
    if (off + 4 > (sec === 'T' ? tlen : dlen)) bad('relocation outside its section');
    if (sym >= syms.length) bad('relocation symbol');
    rel.push({ sec, off, sym, add });
  }
  return { name, text, data, bss, syms, rel };
}

function writear(members) {
  const parts = [P9.utf8('!<arch>\n')];
  for (const m of members) {
    const nm = (m.name.slice(0, 15) + '/').padEnd(16);
    const hdr = nm + '0'.padEnd(12) + '0'.padEnd(6) + '0'.padEnd(6) + '644'.padEnd(8) + String(m.data.length).padEnd(10) + '`\n';
    parts.push(P9.utf8(hdr), m.data);
    if (m.data.length & 1) parts.push(P9.utf8('\n'));
  }
  return P9.concat(parts);
}
function readar(b, name) {
  const out = [];
  if (P9.str(b.subarray(0, 8)) !== '!<arch>\n') throw err(name + ': not an archive');
  let o = 8;
  while (o + 60 <= b.length) {
    const h = P9.str(b.subarray(o, o + 60));
    if (h.slice(58, 60) !== '`\n') throw err(name + ': bad archive member header');
    const size = parseInt(h.slice(48, 58), 10);
    if (!(size >= 0) || o + 60 + size > b.length) throw err(name + ': truncated archive');
    out.push({ name: h.slice(0, 16).trim().replace(/\/$/, ''), data: b.subarray(o + 60, o + 60 + size) });
    o += 60 + size + (size & 1);
    if (out.length > 10000) throw err(name + ': too many members');
  }
  return out;
}

P9.jcompile = async function (p, path, opts) {
  opts = opts || {};
  try {
    const src = P9.str(await p.readfile(path));
    const pp = new PP(p, opts);
    await pp.file(path, src);
    const toks = pp.out;
    toks.push({ t: 'eof', v: '', s: '', file: path, line: (toks.length ? toks[toks.length - 1].line : 1) });
    const obj = new Obj();
    const P = new Parser(toks, obj);
    P.depth = 0;
    if (opts.S) P.listing = [];
    P.unit();
    P.finish();
    return { obj: writeobj(obj), listing: P.listing ? P.listing.join('') : '' };
  } catch (e) {
    if (e instanceof Fail) throw err(e.msg);
    if (e instanceof RangeError) throw err(path + ': too complex (' + e.message + ')');
    throw e;
  }
};

P9.jlink = function (objs, libs) {
  const defs = new Map(), commons = new Map(), used = [];
  const want = new Set();
  const add = (o) => {
    used.push(o);
    for (const s of o.syms) {
      if (!s.global) continue;
      if (s.sec === 'U') { if (!defs.has(s.name)) want.add(s.name); continue; }
      if (s.sec === 'C') { commons.set(s.name, Math.max(commons.get(s.name) || 0, s.size)); if (!defs.has(s.name)) want.add(s.name); continue; }
      if (defs.has(s.name)) throw err('' + s.name + ' defined in ' + defs.get(s.name).o.name + ' and in ' + o.name);
      defs.set(s.name, { o, s }); want.delete(s.name); commons.delete(s.name);
    }
  };
  for (const o of objs) add(o);
  if (!defs.has('_main')) want.add('_main');
  for (const o of used) for (const s of o.syms) if (s.global && s.sec === 'U' && !defs.has(s.name) && !commons.has(s.name)) want.add(s.name);
  for (let changed = true; changed;) {
    changed = false;
    for (const lib of libs) for (const m of lib) {
      if (m.taken) continue;
      if (m.obj.syms.some(s => s.global && (s.sec === 'T' || s.sec === 'D' || s.sec === 'B') && want.has(s.name))) {
        m.taken = true; add(m.obj); changed = true;
        for (const s of m.obj.syms) if (s.global && s.sec === 'U' && !defs.has(s.name)) want.add(s.name);
      }
    }
    for (const n of [...want]) if (defs.has(n)) want.delete(n);
  }
  let tsize = 0;
  for (const o of used) { o.tbase = tsize; tsize = round(tsize + o.text.length, 4); }
  let dsize = 0;
  for (const o of used) { o.dbase = dsize; dsize = round(dsize + o.data.length, 4); }
  let bsize = 0;
  for (const o of used) { o.bbase = bsize; bsize = round(bsize + o.bss, 4); }
  const T0 = J.TEXT, D0 = T0 + tsize, B0 = D0 + dsize;
  const caddr = new Map();
  for (const [n, size] of commons) { if (defs.has(n)) continue; caddr.set(n, B0 + bsize); bsize = round(bsize + size, 4); }
  if (tsize + dsize + bsize > J.MEMMAX - J.TEXT) throw err('program too large');
  const addr = (o, s) => s.sec === 'T' ? T0 + o.tbase + s.off : s.sec === 'D' ? D0 + o.dbase + s.off : B0 + o.bbase + s.off;
  const special = { etext: T0 + tsize, edata: D0 + dsize, end: B0 + bsize };
  const resolve = (o, s) => {
    if (s.sec !== 'U' && s.sec !== 'C') return addr(o, s);
    const d = defs.get(s.name);
    if (d) return addr(d.o, d.s);
    if (caddr.has(s.name)) return caddr.get(s.name);
    if (s.name in special) return special[s.name];
    throw err('undefined: ' + s.name + ' (used in ' + o.name + ')');
  };
  const text = new Uint8Array(tsize), data = new Uint8Array(dsize);
  for (const o of used) { text.set(o.text, o.tbase); data.set(o.data, o.dbase); }
  for (const o of used) for (const r of o.rel) {
    const v = resolve(o, o.syms[r.sym]) + r.add | 0;
    const buf = r.sec === 'T' ? text : data, at = (r.sec === 'T' ? o.tbase : o.dbase) + r.off;
    buf[at] = v; buf[at + 1] = v >> 8; buf[at + 2] = v >> 16; buf[at + 3] = v >> 24;
  }
  const main = defs.get('_main');
  if (!main) throw err('undefined: _main (no start routine: link with the library)');
  const sy = [];
  const symput = (v, ty, n) => { sy.push(v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff, ty.charCodeAt(0)); for (const b of P9.utf8(n)) sy.push(b); sy.push(0); };
  for (const o of used) for (const s of o.syms) if (s.sec === 'T' || s.sec === 'D' || s.sec === 'B') symput(addr(o, s), s.global ? s.sec : s.sec.toLowerCase(), s.name);
  for (const [n, a] of caddr) symput(a, 'B', n);
  const syms = new Uint8Array(sy);
  const hdr = new Uint8Array(32), hv = new DataView(hdr.buffer);
  [J.MAGIC, tsize, dsize, bsize, syms.length, addr(main.o, main.s), 0, 0].forEach((v, k) => hv.setUint32(k * 4, v >>> 0, false));
  return P9.concat([hdr, text, data, syms]);
};

const LIBC = '/j/lib/libc.a';
async function libdigest(p) {
  const parts = [];
  for (const dir of ['/sys/src/libc', '/sys/include']) {
    const ents = (await p.ls(dir)).filter(d => /\.[ch]$/.test(d.name)).sort((a, b) => a.name < b.name ? -1 : 1);
    for (const d of ents) parts.push(dir + '/' + d.name, P9.str(await p.readfile(dir + '/' + d.name)));
  }
  return P9.hex(P9.sha256(P9.utf8(parts.join('\0')))).slice(0, 32);
}
P9.jlibc = async function (p, force) {
  const dg = await libdigest(p);
  if (!force) {
    try {
      const b = await p.readfile(LIBC);
      const ms = readar(b, LIBC);
      if (ms[0] && ms[0].name === '__.DIGEST' && P9.str(ms[0].data) === dg) return ms.slice(1);
    } catch (e) { if (e.fatal) throw e; }
  }
  const t0 = P9.clock.mono();
  const srcs = (await p.ls('/sys/src/libc')).filter(d => /\.c$/.test(d.name)).map(d => d.name).sort();
  const members = [{ name: '__.DIGEST', data: P9.utf8(dg) }];
  for (const s of srcs) {
    const r = await P9.jcompile(p, '/sys/src/libc/' + s, {});
    members.push({ name: s.replace(/\.c$/, '.j'), data: r.obj });
  }
  const ar = writear(members);
  try { await p.writefile(LIBC, ar, 0o664); } catch (e) { if (e.fatal) throw e; K.kprint('jl: cannot keep ' + LIBC + ': ' + P9.errstr(e)); }
  P9.jlibctime = P9.clock.mono() - t0;
  return readar(ar, LIBC).slice(1);
};

cmd('jc', '[-S] [-I dir] [-D name[=value]] [-o file.j] file.c ...', async function (p) {
  const { f, args } = P9.arg(p, 'SI:+D:+o:');
  if (!args.length) throw usage();
  if (f.o && args.length > 1) throw err('jc: -o with more than one file');
  const opts = { inc: [].concat(f.I || []), defs: [].concat(f.D || []).map(d => { const i = d.indexOf('='); return i < 0 ? [d, '1'] : [d.slice(0, i), d.slice(i + 1)]; }), S: !!f.S };
  for (const a of args) {
    if (!/\.c$/.test(a)) throw err('jc: ' + a + ': not a .c file');
    const r = await P9.jcompile(p, a, opts);
    if (f.S) { p.print(r.listing); continue; }
    const out = f.o || P9.basename(a).replace(/\.c$/, '.j');
    await p.writefile(out, r.obj, 0o664);
  }
  return '';
}, `
NAME
     jc - C compiler for j

SYNOPSIS
     jc [ -S ] [ -I dir ] [ -D name[=value] ] [ -o obj ] file.c ...

DESCRIPTION
     Jc compiles each C file into an object file for the j
     machine (j(6)), named after it with the suffix .j, in the
     current directory, as Plan 9's 8c does; jl(1) links them.
     -o names the object of a single file. -S prints the code
     instead, a line for each instruction. -I adds a directory
     to search for included files, after the file's own and
     before /sys/include; -D defines a macro (as 1 without a
     value).

     The language is C: char, short, int and long (32 bits),
     long long (vlong, 64 bits) and their unsigned forms, float
     and double (IEEE; long double is double), enum, pointers,
     arrays, structures and unions (also unnamed members, which
     Plan 9 C allows, designated initializers, and bit fields,
     laid out as the i386 compilers lay them out), typedef,
     functions, recursion,
     function pointers, K&R definitions, every statement,
     string literals, initializers, compound literals,
     structures passed, returned and assigned by value. The preprocessor has #include, #define (object-like
     and function-like, with # and ## and ...), #undef, #if
     with defined, #ifdef, #ifndef, #elif, #else, #endif and
     #error; #pragma is ignored. char is signed. Character
     constants are UTF-8 aware, as in Plan 9: 'é' is the rune's
     value.

     A wide string L"..." is an array of Rune (32 bits,
     unsigned), as in Plan 9, and L'x' is a Rune; print's %S
     prints one. U"..." is the same, u8"..." is UTF-8, and
     \\u and \\U name a character by its code point. u"..." (16
     bits) is refused.

     A K&R definition, int f(a, b) char *a; {...}, gives its
     parameters their declared types (int if undeclared) and
     no prototype: callers promote the arguments, char and
     short to int and float to double, and the function makes
     them its own types again. If a prototype came first, the
     definition must agree with it after promotion, and calls
     are checked against the prototype.

     A compound literal (T){...} in a function is an object in
     its frame, made again each time the expression is
     evaluated; at file scope it is static data, so its address
     is a constant.

     Eight-byte types and doubles are aligned to 4 in
     structures, as on the i386. A float argument is passed as a
     double and made a float again by the function. Floating
     constants, decimal or hexadecimal (0x1.8p3), are rounded
     once, to double or with the suffix f to float; integer ones u, l, ll. A vlong becomes a
     float by one rounding (V2F in j(6)), not two.

     _sys(n), for a constant n, is the instruction SYSCALL n: it
     makes the function it is in a system call with that
     function's arguments. The library's stubs are written so;
     _fcall(n) is the same for the machine's numeric helpers
     (j(6)), a double but for dtoa.

DIAGNOSTICS
     Errors read file:line: message, and the first stops the
     compilation, with the message as the exit status.

FILES
     /sys/include        u.h, libc.h, bio.h
     /sys/src/libc       the library's source

SEE ALSO
     jl(1), j(6), intro(2), mk(1)

BUGS
     No 16-bit strings, no u8 character
     constants, no %a in print. A macro call cannot span a
     preprocessor directive.
`);

cmd('jl', '[-l] [-o out] file.j ... [lib.a ...]', async function (p) {
  const { f, args } = P9.arg(p, 'lo:');
  if (!args.length) throw usage();
  const objs = [], libs = [];
  for (const a of args) {
    const b = await p.readfile(a);
    if (P9.str(b.subarray(0, 8)) === '!<arch>\n') libs.push(readar(b, a).filter(m => m.name !== '__.DIGEST').map(m => ({ obj: readobj(m.data, a + '(' + m.name + ')') })));
    else objs.push(readobj(b, a));
  }
  if (!f.l) libs.push((await P9.jlibc(p)).map(m => ({ obj: readobj(m.data, 'libc.a(' + m.name + ')') })));
  const out = P9.jlink(objs, libs);
  await p.writefile(f.o || 'j.out', out, 0o775);
  return '';
}, `
NAME
     jl - loader for j

SYNOPSIS
     jl [ -l ] [ -o out ] file.j ... [ lib.a ... ]

DESCRIPTION
     Jl links object files made by jc(1), and the members of
     archives that define something still wanted, into a j
     executable (j(6)), j.out unless -o names it, mode 775. The
     library /j/lib/libc.a comes last unless -l is given.

     The library is compiled by jc from /sys/src/libc the first
     time jl needs it, and again whenever a file there or in
     /sys/include changes; it is kept in /j/lib, on the root
     file server. The program starts at _main, the library's
     start routine, which calls main(argc, argv); returning from
     main exits with the status main, as in Plan 9. The symbols
     etext, edata and end are the ends of text, data and bss.

     The output is a Plan 9 a.out with the symbols of every
     function and variable, as /proc/n/text shows.

DIAGNOSTICS
     jl: undefined: name (used in file); jl: name defined in a
     and in b.

SEE ALSO
     jc(1), j(6), mk(1)
`);
})();
