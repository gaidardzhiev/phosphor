// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;

function expfix(s) { return s.replace(/e([+-])(\d)$/, 'e$10$2'); }
function fmtg(x, prec, alt, upper) {
  if (!isFinite(x)) return String(x).replace('Infinity', 'inf').toLowerCase();
  const P = prec === 0 ? 1 : prec;
  if (x === 0) return alt ? (0).toFixed(P - 1) : '0';
  const X = Math.floor(Math.log10(Math.abs(x)));
  let s;
  const e = Number(x.toExponential(P - 1)).toExponential().match(/e([+-]\d+)/);
  const EX = e ? +e[1] : X;
  if (EX < P && EX >= -4) s = x.toFixed(Math.max(0, P - 1 - EX));
  else s = expfix(x.toExponential(P - 1));
  if (!alt) s = s.replace(/(\.\d*?)0+(e|$)/, '$1$2').replace(/\.(e|$)/, '$1');
  return upper ? s.toUpperCase() : s;
}
P9.cfmt = function (fmt, args, tostr, tonum) {
  tostr = tostr || (x => x === undefined ? '' : String(x));
  tonum = tonum || (x => Number(x) || 0);
  let i = 0, out = '';
  for (let k = 0; k < fmt.length; k++) {
    const c = fmt[k];
    if (c !== '%') { out += c; continue; }
    const m = /^%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d+))?([cdiouxXeEfFgGs%])/.exec(fmt.slice(k));
    if (!m) { out += c; continue; }
    k += m[0].length - 1;
    let [, fl, w, pr, v] = m;
    if (v === '%') { out += '%'; continue; }
    if (w === '*') { w = tonum(args[i++]); if (w < 0) { fl += '-'; w = -w; } }
    if (pr === '*') pr = tonum(args[i++]);
    w = w === undefined ? 0 : +w;
    pr = pr === undefined ? undefined : +pr;
    const a = args[i++];
    let s, num = false, neg = false;
    switch (v) {
      case 'c': { const n = typeof a === 'number' ? a : null; s = n !== null ? String.fromCodePoint(n) : [...tostr(a)][0] || ''; break; }
      case 's': s = tostr(a); if (pr !== undefined) s = [...s].slice(0, pr).join(''); break;
      case 'd': case 'i': {
        let n = Math.trunc(tonum(a)); if (!isFinite(n)) n = 0;
        neg = n < 0; s = String(Math.abs(n)); if (pr !== undefined) s = s.padStart(pr, '0'); num = true; break;
      }
      case 'o': case 'x': case 'X': case 'u': {
        let n = Math.trunc(tonum(a)); if (n < 0) n = n >>> 0;
        s = n.toString(v === 'o' ? 8 : v === 'u' ? 10 : 16);
        if (v === 'X') s = s.toUpperCase();
        if (pr !== undefined) s = s.padStart(pr, '0');
        if (fl.includes('#') && n !== 0) s = (v === 'o' ? '0' : v === 'x' ? '0x' : v === 'X' ? '0X' : '') + s;
        num = true; break;
      }
      case 'e': case 'E': case 'f': case 'F': case 'g': case 'G': {
        const n = tonum(a), p = pr === undefined ? 6 : pr;
        neg = n < 0 || Object.is(n, -0); const x = Math.abs(n);
        if (!isFinite(x)) s = isNaN(x) ? 'nan' : 'inf';
        else if (v === 'e' || v === 'E') s = expfix(x.toExponential(p));
        else if (v === 'f' || v === 'F') s = x.toFixed(p);
        else s = fmtg(x, p, fl.includes('#'), v === 'G');
        if (v === 'E') s = s.toUpperCase();
        num = true; break;
      }
    }
    if (num) {
      const sign = neg ? '-' : fl.includes('+') ? '+' : fl.includes(' ') ? ' ' : '';
      if (fl.includes('0') && !fl.includes('-') && !(pr !== undefined && 'diouxX'.includes(v))) s = sign + s.padStart(w - sign.length, '0');
      else s = sign + s;
    }
    if (s.length < w) s = fl.includes('-') ? s.padEnd(w) : s.padStart(w);
    out += s;
  }
  return out;
};
P9.fmtg = fmtg;

const KEYWORDS = new Set(['BEGIN', 'END', 'function', 'func', 'if', 'else', 'while', 'for', 'do', 'break', 'continue', 'next', 'nextfile', 'exit', 'return', 'delete', 'getline', 'print', 'printf', 'in']);
const BUILTINS = new Set(['length', 'substr', 'index', 'split', 'sub', 'gsub', 'match', 'sprintf', 'sin', 'cos', 'atan2', 'exp', 'log', 'sqrt', 'int', 'rand', 'srand', 'tolower', 'toupper', 'system', 'close', 'fflush']);
function lex(src) {
  const toks = [];
  let i = 0, line = 1;
  const push = (t, v) => toks.push({ t, v, line });
  const operand = () => {
    const p = toks[toks.length - 1];
    if (!p) return false;
    return p.t === 'num' || p.t === 'str' || p.t === 'name' || p.t === 'ere' || p.t === 'builtin' && p.v === 'length' || (p.t === 'op' && (p.v === ')' || p.v === ']' || p.v === '$' || p.v === '++' || p.v === '--'));
  };
  const fail = m => { throw err('awk: ' + m + ' near line ' + line); };
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; line++; continue; }
    if (c === '\n') { push('nl'); i++; line++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (/[0-9.]/.test(c) && /[0-9]/.test(src[i + 1] === undefined && c !== '.' ? c : c === '.' ? src[i + 1] || '' : c)) {
      const m = /^(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(src.slice(i));
      push('num', Number(m[0])); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z_0-9]*/.exec(src.slice(i));
      const w = m[0]; i += w.length;
      if (KEYWORDS.has(w)) push('kw', w === 'func' ? 'function' : w);
      else if (BUILTINS.has(w)) push('builtin', w);
      else if (src[i] === '(') push('funcname', w);
      else push('name', w);
      continue;
    }
    if (c === '"') {
      let s = ''; i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\n') fail('newline in string');
        if (src[i] === '\\') {
          const d = src[++i];
          const esc = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', '/': '/', a: '\x07', b: '\b', f: '\f', v: '\v' };
          if (d in esc) { s += esc[d]; i++; }
          else if (/[0-7]/.test(d)) { const m = /^[0-7]{1,3}/.exec(src.slice(i)); s += String.fromCharCode(parseInt(m[0], 8)); i += m[0].length; }
          else { s += '\\' + d; i++; }
          continue;
        }
        s += src[i++];
      }
      if (src[i] !== '"') fail('unterminated string');
      i++; push('str', s); continue;
    }
    if (c === '/' && !operand()) {
      let s = ''; i++;
      let inset = false;
      while (i < src.length && (src[i] !== '/' || inset)) {
        if (src[i] === '\n') fail('newline in regular expression');
        if (src[i] === '\\' && src[i + 1] === '/') { s += '/'; i += 2; continue; }
        if (src[i] === '\\') { s += src[i] + src[i + 1]; i += 2; continue; }
        if (src[i] === '[') inset = true; else if (src[i] === ']') inset = false;
        s += src[i++];
      }
      if (src[i] !== '/') fail('unterminated regular expression');
      i++; push('ere', s); continue;
    }
    const three = src.slice(i, i + 3), two = src.slice(i, i + 2);
    if (three === '**=') { push('op', '^='); i += 3; continue; }
    if (['+=', '-=', '*=', '/=', '%=', '^=', '==', '<=', '>=', '!=', '++', '--', '&&', '||', '>>', '!~', '**'].includes(two)) { push('op', two === '**' ? '^' : two); i += 2; continue; }
    if ('{}()[];,+-*/%^!><|?:~$='.includes(c)) { push('op', c); i++; continue; }
    fail('unexpected character ' + JSON.stringify(c));
  }
  push('eof');
  return toks;
}

function parse(src) {
  const T = lex(src);
  let k = 0;
  const peek = () => T[k], next = () => T[k++];
  const is = (t, v) => T[k].t === t && (v === undefined || T[k].v === v);
  const isop = v => is('op', v);
  const fail = m => { throw err('awk: syntax error: ' + m + ' near line ' + T[k].line); };
  const expect = (t, v) => { if (!is(t, v)) fail('expected ' + (v || t) + ', found ' + (T[k].v !== undefined ? T[k].v : T[k].t)); return next(); };
  const nls = () => { while (is('nl')) k++; };
  const term = () => { let any = false; while (is('nl') || isop(';')) { k++; any = true; } return any; };

  const prog = { begin: [], end: [], rules: [], funcs: {} };

  function lvalue(n) { return n.t === 'var' || n.t === 'index' || n.t === 'field'; }
  function expr(f) { return ternary(f); }
  function ternary(f) {
    const c = or(f);
    if (isop('?')) { k++; nls(); const a = ternary(f); nls(); expect('op', ':'); nls(); const b = ternary(f); return { t: '?:', c, a, b }; }
    if (lvalue(c) && is('op') && ['=', '+=', '-=', '*=', '/=', '%=', '^='].includes(T[k].v)) {
      const op = next().v; nls();
      return { t: 'assign', op, l: c, r: ternary(f) };
    }
    return c;
  }
  function or(f) { let l = and(f); while (isop('||')) { k++; nls(); l = { t: '||', l, r: and(f) }; } return l; }
  function and(f) { let l = inop(f); while (isop('&&')) { k++; nls(); l = { t: '&&', l, r: inop(f) }; } return l; }
  function inop(f) {
    let l = match(f);
    while (!(f && f.noin) && is('kw', 'in')) { k++; const a = expect('name').v; l = { t: 'in', keys: l.t === 'group' && l.list ? l.list : [l], a }; }
    return l;
  }
  function match(f) {
    let l = rel(f);
    while (isop('~') || isop('!~')) { const op = next().v; l = { t: op, l, r: rel(f) }; }
    return l;
  }
  function rel(f) {
    let l = concat(f);
    if (is('op') && ['<', '<=', '!=', '==', '>=', '>'].includes(T[k].v) && !(f && f.nogt && T[k].v === '>')) {
      const op = next().v;
      l = { t: 'cmp', op, l, r: concat(f) };
    }
    return l;
  }
  const startsexpr = () => {
    const t = T[k];
    if (t.t === 'num' || t.t === 'str' || t.t === 'ere' || t.t === 'name' || t.t === 'funcname' || t.t === 'builtin') return true;
    if (t.t === 'op' && ['$', '!', '(', '-', '+', '++', '--'].includes(t.v)) return true;
    return false;
  };
  function concat(f) {
    let l = additive(f);
    for (;;) {
      if (isop('|') && T[k + 1].t === 'kw' && T[k + 1].v === 'getline') {
        k += 2;
        const v = lvalstart() ? primaryNoGetline() : null;
        l = { t: 'getline', from: 'cmd', src: l, v };
        continue;
      }
      if (startsexpr() && !(isop('-') || isop('+')) && !is('kw', 'in')) { l = { t: 'cat', l, r: additive(f) }; continue; }
      return l;
    }
  }
  function additive(f) {
    let l = mult(f);
    while (isop('+') || isop('-')) { const op = next().v; l = { t: 'arith', op, l, r: mult(f) }; }
    return l;
  }
  function mult(f) {
    let l = unary(f);
    while (isop('*') || isop('/') || isop('%')) { const op = next().v; l = { t: 'arith', op, l, r: unary(f) }; }
    return l;
  }
  function unary(f) {
    if (isop('!')) { k++; return { t: '!', e: unary(f) }; }
    if (isop('-')) { k++; return { t: 'neg', e: unary(f) }; }
    if (isop('+')) { k++; return { t: 'pos', e: unary(f) }; }
    return power(f);
  }
  function power(f) {
    const b = postfix(f);
    if (isop('^')) { k++; return { t: 'arith', op: '^', l: b, r: unaryish(f) }; }
    return b;
  }
  function unaryish(f) { if (isop('-')) { k++; return { t: 'neg', e: unaryish(f) }; } if (isop('+')) { k++; return unaryish(f); } if (isop('!')) { k++; return { t: '!', e: unaryish(f) }; } return power(f); }
  function postfix(f) {
    if (isop('++') || isop('--')) { const op = next().v; const e = postfix(f); if (!lvalue(e)) fail(op + ' needs a variable'); return { t: 'pre', op, e }; }
    let e = primary(f);
    if (lvalue(e) && (isop('++') || isop('--'))) { const op = next().v; e = { t: 'post', op, e }; }
    return e;
  }
  const lvalstart = () => is('name') || isop('$');
  function primary(f) {
    const t = next();
    switch (t.t) {
      case 'num': return { t: 'num', v: t.v };
      case 'str': return { t: 'str', v: t.v };
      case 'ere': return { t: 'ere', v: t.v };
      case 'name': {
        if (isop('[')) { k++; const s = exprlist(); expect('op', ']'); return { t: 'index', a: t.v, s }; }
        return { t: 'var', v: t.v };
      }
      case 'funcname': {
        expect('op', '(');
        const args = isop(')') ? [] : exprlist();
        expect('op', ')');
        return { t: 'call', f: t.v, args };
      }
      case 'builtin': {
        let args = [];
        if (isop('(')) { k++; nls(); if (!isop(')')) args = exprlist(); expect('op', ')'); }
        else if (t.v !== 'length') fail(t.v + ' needs (');
        return { t: 'builtin', f: t.v, args };
      }
      case 'kw':
        if (t.v === 'getline') {
          const v = lvalstart() ? primaryNoGetline() : null;
          if (isop('<')) { k++; return { t: 'getline', from: 'file', src: concatNoCmp(), v }; }
          return { t: 'getline', from: 'main', v };
        }
        break;
      case 'op':
        if (t.v === '$') { const e = incdecOrPrimary(f); return { t: 'field', e }; }
        if (t.v === '(') {
          nls();
          const e = expr();
          if (isop(',')) {
            const list = [e];
            while (isop(',')) { k++; nls(); list.push(expr()); }
            expect('op', ')');
            return { t: 'group', e: list[0], list };
          }
          nls();
          expect('op', ')');
          return { t: 'group', e };
        }
        if (t.v === '-') return { t: 'neg', e: primary(f) };
        if (t.v === '!') return { t: '!', e: primary(f) };
        break;
    }
    k--;
    fail('unexpected ' + (t.v !== undefined ? t.v : t.t));
  }
  function incdecOrPrimary(f) {
    if (isop('++') || isop('--')) { const op = next().v; return { t: 'pre', op, e: primary(f) }; }
    if (isop('-')) { k++; return { t: 'neg', e: primary(f) }; }
    return primary(f);
  }
  function primaryNoGetline() { const t = next(); if (t.t === 'name') { if (isop('[')) { k++; const s = exprlist(); expect('op', ']'); return { t: 'index', a: t.v, s }; } return { t: 'var', v: t.v }; } if (t.t === 'op' && t.v === '$') return { t: 'field', e: incdecOrPrimary() }; k--; fail('variable expected'); }
  function concatNoCmp() { return additive({}); }
  function exprlist(f) { const l = [expr(f)]; while (isop(',')) { k++; nls(); l.push(expr(f)); } return l; }

  function simple_print() {
    const op = next().v;
    let args = [];
    if (!(is('nl') || isop(';') || isop('}') || isop('>') || isop('|') || isop('>>') || is('eof'))) {
      if (isop('(')) {
        const save = k;
        k++;
        try {
          const l = exprlist();
          expect('op', ')');
          if (is('nl') || isop(';') || isop('}') || isop('>') || isop('|') || isop('>>') || is('eof')) args = l;
          else { k = save; args = exprlist({ nogt: true }); }
        } catch (e) { k = save; args = exprlist({ nogt: true }); }
      } else args = exprlist({ nogt: true });
    }
    let redir = null;
    if (isop('>') || isop('>>') || isop('|')) { const r = next().v; redir = { op: r, e: concatNoCmp() }; }
    return { t: op, args, redir };
  }
  function simple() {
    if (is('kw', 'print') || is('kw', 'printf')) return simple_print();
    if (is('kw', 'delete')) {
      k++; const a = expect('name').v;
      if (isop('[')) { k++; const s = exprlist(); expect('op', ']'); return { t: 'delete', a, s }; }
      return { t: 'delete', a, s: null };
    }
    return { t: 'expr', e: expr() };
  }
  function block() {
    expect('op', '{');
    const body = [];
    for (;;) {
      term();
      if (isop('}')) { k++; break; }
      if (is('eof')) fail('missing }');
      body.push(stmt());
    }
    return { t: 'block', body };
  }
  function body() { nls(); if (isop(';')) { k++; return { t: 'block', body: [] }; } return stmt(); }
  function stmt() {
    const t = T[k];
    if (isop('{')) { const b = block(); return b; }
    if (t.t === 'kw') {
      switch (t.v) {
        case 'if': {
          k++; expect('op', '('); nls(); const c = expr(); nls(); expect('op', ')');
          const a = body();
          const save = k;
          term();
          if (is('kw', 'else')) { k++; return { t: 'if', c, a, b: body() }; }
          k = save;
          return { t: 'if', c, a, b: null };
        }
        case 'while': {
          k++; expect('op', '('); nls(); const c = expr(); nls(); expect('op', ')');
          if (isop(';')) { k++; return { t: 'while', c, body: { t: 'block', body: [] } }; }
          return { t: 'while', c, body: body() };
        }
        case 'do': {
          k++; const b = body(); term(); if (!is('kw', 'while')) fail('do without while');
          k++; expect('op', '('); const c = expr(); expect('op', ')');
          return { t: 'do', c, body: b };
        }
        case 'for': {
          k++; expect('op', '(');
          if (is('name') && T[k + 1].t === 'kw' && T[k + 1].v === 'in' && T[k + 2].t === 'name' && T[k + 3].t === 'op' && T[k + 3].v === ')') {
            const v = next().v; k++; const a = next().v; k++;
            return { t: 'forin', v, a, body: body() };
          }
          if (isop('(') && T[k + 1].t === 'name' && T[k + 2].v === 'in') {
          }
          const init = isop(';') ? null : simple();
          expect('op', ';'); nls();
          const c = isop(';') ? null : expr();
          expect('op', ';'); nls();
          const inc = isop(')') ? null : simple();
          expect('op', ')');
          if (isop(';')) { k++; return { t: 'for', init, c, inc, body: { t: 'block', body: [] } }; }
          return { t: 'for', init, c, inc, body: body() };
        }
        case 'break': case 'continue': case 'next': case 'nextfile': k++; endsimple(); return { t: t.v };
        case 'exit': { k++; const e = endof() ? null : expr(); endsimple(); return { t: 'exit', e }; }
        case 'return': { k++; const e = endof() ? null : expr(); endsimple(); return { t: 'return', e }; }
      }
    }
    if (isop(';')) { k++; return { t: 'block', body: [] }; }
    const s = simple();
    endsimple();
    return s;
  }
  const endof = () => is('nl') || isop(';') || isop('}') || is('eof');
  const endsimple = () => { if (!(is('nl') || isop(';') || isop('}') || is('eof'))) fail('unexpected ' + (T[k].v !== undefined ? T[k].v : T[k].t)); if (isop(';') || is('nl')) term(); };

  for (;;) {
    term();
    if (is('eof')) break;
    if (is('kw', 'BEGIN')) { k++; nls(); prog.begin.push(block()); continue; }
    if (is('kw', 'END')) { k++; nls(); prog.end.push(block()); continue; }
    if (is('kw', 'function')) {
      k++;
      const name = is('funcname') || is('name') ? next().v : fail('function name expected');
      expect('op', '(');
      const params = [];
      while (!isop(')')) { params.push(expect('name').v); if (isop(',')) { k++; nls(); } }
      k++; nls();
      prog.funcs[name] = { params, body: block() };
      continue;
    }
    let pat = null, pat2 = null;
    if (!isop('{')) {
      pat = expr();
      if (isop(',')) { k++; nls(); pat2 = expr(); }
    }
    const act = isop('{') ? block() : null;
    prog.rules.push({ pat, pat2, act, inrange: false });
  }
  return prog;
}

class SN { constructor(s) { this.s = s; } toString() { return this.s; } }
const NUMRE = /^[ \t\n]*[-+]?(\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?|0[xX][0-9a-fA-F]+)[ \t\n]*$/;
function strtod(s) {
  const m = /^[ \t\n]*([-+]?(\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?))/.exec(s);
  return m ? Number(m[1]) : 0;
}

class Next extends Error { } class NextFile extends Error { } class Exit extends Error { constructor(c) { super('exit'); this.code = c; } }
class Break extends Error { } class Continue extends Error { } class Return extends Error { constructor(v) { super('return'); this.v = v; } }

class Awk {
  constructor(p, prog) {
    this.p = p; this.prog = prog;
    this.G = new Map();
    this.frames = [];
    this.res = new Map();
    this.fields = null; this.rec = ''; this.nf = 0;
    this.out = []; this.outn = 0;
    this.files = new Map();
    this.inputs = new Map();
    this.rand = 0x12345;
    this.depth = 0;
    for (const [k, v] of Object.entries({ FS: ' ', OFS: ' ', ORS: '\n', RS: '\n', NR: 0, NF: 0, FNR: 0, SUBSEP: '\x1c', CONVFMT: '%.6g', OFMT: '%.6g', RSTART: 0, RLENGTH: -1, FILENAME: '' })) this.G.set(k, v);
  }
  re(s) {
    let r = this.res.get(s);
    if (!r) { if (this.res.size > 500) this.res.clear(); r = new P9.Regexp(s); this.res.set(s, r); }
    return r;
  }
  num(v) {
    if (typeof v === 'number') return v;
    if (v === undefined) return 0;
    if (v instanceof SN) return strtod(v.s);
    if (typeof v === 'string') return strtod(v);
    throw err('awk: can\'t use array in scalar context');
  }
  str(v, fmt) {
    if (typeof v === 'string') return v;
    if (v === undefined) return '';
    if (v instanceof SN) return v.s;
    if (typeof v === 'number') {
      if (Number.isInteger(v) && Math.abs(v) < 1e16) return String(v);
      if (isNaN(v)) return 'nan';
      if (!isFinite(v)) return v > 0 ? 'inf' : '-inf';
      return P9.cfmt(fmt || this.G.get('CONVFMT'), [v], null, x => x);
    }
    throw err('awk: can\'t use array in scalar context');
  }
  truth(v) {
    if (typeof v === 'number') return v !== 0;
    if (v === undefined) return false;
    if (v instanceof SN) return NUMRE.test(v.s) ? strtod(v.s) !== 0 : v.s !== '';
    return v !== '';
  }
  numlike(v) { return typeof v === 'number' || v === undefined || (v instanceof SN && NUMRE.test(v.s)); }
  compare(a, b) {
    if (this.numlike(a) && this.numlike(b)) { const x = this.num(a), y = this.num(b); return x < y ? -1 : x > y ? 1 : 0; }
    const x = this.str(a), y = this.str(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  frame() { return this.frames.length ? this.frames[this.frames.length - 1] : null; }
  getvar(name) {
    const f = this.frame();
    if (f && f.has(name)) return f.get(name);
    if (name === 'NF') { this.split(); return this.nf; }
    return this.G.get(name);
  }
  setvar(name, v) {
    const f = this.frame();
    if (f && f.has(name)) { if (f.get(name) instanceof Map) throw err('awk: can\'t assign to array ' + name); f.set(name, v); return v; }
    if (this.G.get(name) instanceof Map) throw err('awk: can\'t assign to array ' + name);
    if (name === 'NF') { this.split(); this.setnf(this.num(v)); return v; }
    this.G.set(name, v);
    return v;
  }
  array(name) {
    const f = this.frame();
    if (f && f.has(name)) {
      let a = f.get(name);
      if (a === undefined) { a = new Map(); f.set(name, a); }
      if (!(a instanceof Map)) throw err('awk: ' + name + ' is not an array');
      return a;
    }
    let a = this.G.get(name);
    if (a === undefined) { a = new Map(); this.G.set(name, a); }
    if (!(a instanceof Map)) throw err('awk: can\'t use scalar ' + name + ' as array');
    return a;
  }
  setrec(s) { this.rec = s; this.fields = null; }
  split() {
    if (this.fields) return;
    this.fields = this.splitstr(this.rec, this.G.get('FS'), true);
    this.nf = this.fields.length;
  }
  splitstr(s, fs, rec) {
    fs = this.str(fs);
    if (fs === ' ') { const t = s.replace(/^[ \t\n]+|[ \t\n]+$/g, ''); return t === '' ? [] : t.split(/[ \t\n]+/); }
    if (s === '') return [];
    if (rec && this.G.get('RS') === '' && fs.length === 1) return s.split(new RegExp('[' + fs.replace(/[\]\\^-]/g, '\\$&') + '\\n]'));
    if (fs.length === 1 && fs !== '\\') return s.split(fs);
    const re = this.re(fs), out = [];
    let i = 0, start = 0;
    while (i <= s.length) {
      const m = re.exec(s, i);
      if (!m || m[1] === m[0] && m[0] >= s.length) break;
      if (m[1] === m[0]) { i = m[0] + 1; continue; }
      out.push(s.slice(start, m[0]));
      start = i = m[1];
    }
    out.push(s.slice(start));
    return out;
  }
  getfield(n) {
    if (n === 0) return new SN(this.rec);
    if (n < 0) throw err('awk: trying to access out of range field ' + n);
    this.split();
    return n <= this.nf ? new SN(this.fields[n - 1]) : undefined;
  }
  setfield(n, v) {
    if (n === 0) { this.setrec(this.str(v)); return; }
    if (n < 0 || n > 100000) throw err('awk: trying to access out of range field ' + n);
    this.split();
    while (this.fields.length < n) this.fields.push('');
    this.fields[n - 1] = this.str(v);
    this.nf = this.fields.length;
    this.rebuild();
  }
  setnf(n) {
    n = Math.max(0, Math.trunc(n));
    this.split();
    while (this.fields.length < n) this.fields.push('');
    this.fields.length = n; this.nf = n;
    this.rebuild();
  }
  rebuild() { this.rec = this.fields.join(this.str(this.G.get('OFS'))); }

  async emit(s, redir) {
    if (!redir) {
      this.out.push(s); this.outn += s.length;
      if (this.outn > 65536) await this.flush();
      return;
    }
    const name = this.str(await this.ev(redir.e));
    let o = this.files.get(name);
    if (!o) {
      if (redir.op === '|') o = { pipe: true, buf: [] };
      else {
        let fd;
        if (name === '/dev/stdout' || name === '-') fd = 1;
        else if (name === '/dev/stderr') fd = 2;
        else if (redir.op === '>>') { try { fd = await this.p.open(name, P9.OWRITE); await this.p.seek(fd, 0, 2); } catch (e) { if (e.fatal) throw e; fd = await this.p.create(name, P9.OWRITE, 0o664); } }
        else fd = await this.p.create(name, P9.OWRITE, 0o664);
        o = { fd };
      }
      if (this.files.size >= 100) throw err('awk: too many open files');
      this.files.set(name, o);
    }
    if (o.pipe) o.buf.push(s);
    else { if (o.fd === 1) { await this.emit(s); return; } await this.p.write(o.fd, P9.utf8(s)); }
  }
  async flush() { if (this.out.length) { await this.p.write(1, this.out.join('')); this.out = []; this.outn = 0; } }
  async closeone(name) {
    const o = this.files.get(name);
    let st = -1;
    if (o) {
      this.files.delete(name);
      if (o.pipe) { await this.flush(); const r = await P9.shellpipe(this.p, name, o.buf.join('')); await this.p.write(1, r); st = 0; }
      else if (o.fd > 2) { await this.p.close(o.fd); st = 0; }
      else st = 0;
    }
    const i = this.inputs.get(name);
    if (i) { this.inputs.delete(name); if (i.fd !== undefined) await this.p.close(i.fd); st = 0; }
    return st;
  }

  async readrec(src) {
    const RS = this.str(this.G.get('RS'));
    for (;;) {
      let idx = -1, len = 1;
      if (RS === '') {
        src.buf = src.buf.replace(/^\n+/, '');
        const m = /\n\n+/.exec(src.buf);
        if (m) { idx = m.index; len = m[0].length; }
      } else if (RS.length === 1) idx = src.buf.indexOf(RS);
      else { const m = this.re(RS).exec(src.buf, 0); if (m && m[1] > m[0]) { idx = m[0]; len = m[1] - m[0]; } }
      if (idx >= 0 && (idx + len < src.buf.length || src.eof || RS.length === 1)) {
        const r = src.buf.slice(0, idx); src.buf = src.buf.slice(idx + len); return r;
      }
      if (src.eof) {
        if (src.buf === '' || (RS === '' && /^\n*$/.test(src.buf))) return null;
        const r = RS === '' ? src.buf.replace(/\n+$/, '') : src.buf; src.buf = ''; return r;
      }
      const b = await this.p.read(src.fd, 65536);
      if (!b.length) { src.eof = true; src.buf += src.dec.end(); }
      else src.buf += src.dec.push(b);
    }
  }
  async nextmain() {
    for (;;) {
      if (this.cur) {
        const r = await this.readrec(this.cur);
        if (r !== null) return r;
        if (this.cur.fd > 0) await this.p.close(this.cur.fd);
        this.cur = null;
      }
      const argv = this.array('ARGV'), argc = this.num(this.G.get('ARGC'));
      let found = false;
      while (this.argi < argc) {
        const a = this.str(argv.get(String(this.argi++)));
        if (a === '') continue;
        const m = /^([A-Za-z_][A-Za-z_0-9]*)=(.*)$/s.exec(a);
        if (m) { this.G.set(m[1], new SN(unesc(m[2]))); continue; }
        let fd;
        if (a === '-') fd = 0;
        else {
          try { fd = await this.p.open(a, P9.OREAD); }
          catch (e) { if (e.fatal) throw e; throw err('awk: can\'t open file ' + a); }
        }
        this.cur = { fd, buf: '', eof: false, dec: new P9.Utf8Stream() };
        this.G.set('FILENAME', a); this.G.set('FNR', 0);
        this.used = true; found = true;
        break;
      }
      if (found) continue;
      if (!this.used) { this.used = true; this.cur = { fd: 0, buf: '', eof: false, dec: new P9.Utf8Stream() }; continue; }
      return null;
    }
  }

  async ev(n) {
    switch (n.t) {
      case 'num': return n.v;
      case 'str': return n.v;
      case 'ere': return this.re(n.v).test(this.rec) ? 1 : 0;
      case 'group': return this.ev(n.e);
      case 'var': return this.getvar(n.v);
      case 'field': return this.getfield(Math.trunc(this.num(await this.ev(n.e))));
      case 'index': { const a = this.array(n.a), k = await this.subscript(n.s); if (!a.has(k)) a.set(k, undefined); return a.get(k); }
      case 'in': {
        const key = n.keys.length > 1 ? (await Promise.all(n.keys.map(x => this.ev(x)))).map(x => this.str(x)).join(this.str(this.G.get('SUBSEP'))) : this.str(await this.ev(n.keys[0]));
        return this.array(n.a).has(key) ? 1 : 0;
      }
      case 'assign': {
        let v = await this.ev(n.r);
        if (v instanceof Map) throw err('awk: can\'t assign an array');
        if (n.op !== '=') {
          const old = this.num(await this.ev(n.l)), r = this.num(v);
          v = this.arith(n.op[0], old, r);
        } else if (v instanceof SN) v = new SN(v.s);
        await this.store(n.l, v);
        return v;
      }
      case 'pre': case 'post': {
        const old = this.num(await this.ev(n.e));
        const nv = old + (n.op === '++' ? 1 : -1);
        await this.store(n.e, nv);
        return n.t === 'pre' ? nv : old;
      }
      case 'arith': return this.arith(n.op, this.num(await this.ev(n.l)), this.num(await this.ev(n.r)));
      case 'neg': return -this.num(await this.ev(n.e));
      case 'pos': return this.num(await this.ev(n.e));
      case '!': return this.truth(await this.ev(n.e)) ? 0 : 1;
      case 'cat': return this.str(await this.ev(n.l)) + this.str(await this.ev(n.r));
      case 'cmp': {
        const c = this.compare(await this.ev(n.l), await this.ev(n.r));
        switch (n.op) { case '<': return +(c < 0); case '<=': return +(c <= 0); case '==': return +(c === 0); case '!=': return +(c !== 0); case '>=': return +(c >= 0); case '>': return +(c > 0); }
        break;
      }
      case '~': case '!~': {
        const s = this.str(await this.ev(n.l));
        const r = n.r.t === 'ere' ? this.re(n.r.v) : this.re(this.str(await this.ev(n.r)));
        return (r.test(s) === (n.t === '~')) ? 1 : 0;
      }
      case '&&': return this.truth(await this.ev(n.l)) && this.truth(await this.ev(n.r)) ? 1 : 0;
      case '||': return this.truth(await this.ev(n.l)) || this.truth(await this.ev(n.r)) ? 1 : 0;
      case '?:': return this.truth(await this.ev(n.c)) ? this.ev(n.a) : this.ev(n.b);
      case 'builtin': return this.builtin(n);
      case 'call': return this.call(n);
      case 'getline': return this.getline(n);
    }
    throw err('awk: cannot evaluate ' + n.t);
  }
  arith(op, a, b) {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': if (b === 0) throw err('awk: division by zero'); return a / b;
      case '%': if (b === 0) throw err('awk: division by zero in %'); return a % b;
      case '^': return Math.pow(a, b);
    }
  }
  async subscript(list) {
    if (list.length === 1) return this.str(await this.ev(list[0]));
    const parts = [];
    for (const x of list) parts.push(this.str(await this.ev(x)));
    return parts.join(this.str(this.G.get('SUBSEP')));
  }
  async store(l, v) {
    if (l.t === 'var') return this.setvar(l.v, v);
    if (l.t === 'index') { this.array(l.a).set(await this.subscript(l.s), v); return; }
    if (l.t === 'field') return this.setfield(Math.trunc(this.num(await this.ev(l.e))), v);
    if (l.t === 'group') return this.store(l.e, v);
    throw err('awk: cannot assign to that');
  }
  async regarg(n) { return n.t === 'ere' ? this.re(n.v) : this.re(this.str(await this.ev(n))); }
  async builtin(n) {
    const a = n.args;
    const S = async i => this.str(await this.ev(a[i]));
    const N = async i => this.num(await this.ev(a[i]));
    switch (n.f) {
      case 'length': {
        if (!a.length) return [...this.rec].length;
        if (a[0].t === 'var') { const v = this.getvar(a[0].v); if (v instanceof Map) return v.size; }
        return [...await S(0)].length;
      }
      case 'substr': {
        const s = [...await S(0)];
        let m = Math.round(await N(1)), len = a.length > 2 ? Math.round(await N(2)) : Infinity;
        if (isNaN(m)) m = 1;
        let start = m, end = len === Infinity ? s.length + 1 : m + len;
        if (start < 1) start = 1;
        if (end > s.length + 1) end = s.length + 1;
        return end <= start ? '' : s.slice(start - 1, end - 1).join('');
      }
      case 'index': { const s = await S(0), t = await S(1); const i = s.indexOf(t); return i < 0 ? 0 : [...s.slice(0, i)].length + 1; }
      case 'split': {
        const s = await S(0);
        if (a[1].t !== 'var') throw err('awk: split needs an array');
        const arr = this.array(a[1].v);
        arr.clear();
        const parts = a.length > 2 ? (a[2].t === 'ere' ? this.splitre(s, this.re(a[2].v)) : this.splitstr(s, await S(2))) : this.splitstr(s, this.G.get('FS'));
        parts.forEach((x, i) => arr.set(String(i + 1), new SN(x)));
        return parts.length;
      }
      case 'sub': case 'gsub': {
        const re = await this.regarg(a[0]);
        const rep = await S(1);
        const target = a[2] || { t: 'field', e: { t: 'num', v: 0 } };
        const s = this.str(await this.ev(target));
        let i = 0, out = '', count = 0;
        while (i <= s.length) {
          const m = re.exec(s, i);
          if (!m) break;
          out += s.slice(i, m[0]);
          let r = '';
          for (let k = 0; k < rep.length; k++) {
            if (rep[k] === '\\' && (rep[k + 1] === '&' || rep[k + 1] === '\\')) { r += rep[++k]; continue; }
            r += rep[k] === '&' ? s.slice(m[0], m[1]) : rep[k];
          }
          out += r; count++;
          if (m[1] === m[0]) { if (m[0] < s.length) out += s[m[0]]; i = m[0] + 1; }
          else i = m[1];
          if (n.f === 'sub') break;
        }
        if (!count) return 0;
        if (i <= s.length) out += s.slice(i);
        await this.store(target, out);
        return count;
      }
      case 'match': {
        const s = await S(0), m = (await this.regarg(a[1])).exec(s, 0);
        if (!m) { this.G.set('RSTART', 0); this.G.set('RLENGTH', -1); return 0; }
        const st = [...s.slice(0, m[0])].length + 1;
        this.G.set('RSTART', st); this.G.set('RLENGTH', [...s.slice(m[0], m[1])].length);
        return st;
      }
      case 'sprintf': {
        if (!a.length) return '';
        const vals = [];
        for (let i = 1; i < a.length; i++) vals.push(await this.ev(a[i]));
        return P9.cfmt(await S(0), vals, x => this.str(x), x => this.num(x));
      }
      case 'sin': return Math.sin(await N(0));
      case 'cos': return Math.cos(await N(0));
      case 'atan2': return Math.atan2(await N(0), await N(1));
      case 'exp': return Math.exp(await N(0));
      case 'log': return Math.log(await N(0));
      case 'sqrt': return Math.sqrt(await N(0));
      case 'int': return Math.trunc(await N(0));
      case 'rand': this.rand = (this.rand * 1103515245 + 12345) % 2147483648; return this.rand / 2147483648;
      case 'srand': { const old = this.seed || 0; this.seed = a.length ? await N(0) : Math.floor(P9.clock.now() / 1000); this.rand = Math.abs(Math.trunc(this.seed)) % 2147483648; return old; }
      case 'tolower': return (await S(0)).toLowerCase();
      case 'toupper': return (await S(0)).toUpperCase();
      case 'system': {
        await this.flush();
        const cmd = await S(0);
        const pid = await this.p.rfork(P9.RFPROC | P9.RFFDG, async cp => { await cp.exec('/bin/rc', ['rc', '-c', cmd]); });
        void pid;
        const w = await this.p.wait();
        return w && w.msg ? 1 : 0;
      }
      case 'close': return this.closeone(await S(0));
      case 'fflush': await this.flush(); return 0;
    }
    throw err('awk: unknown function ' + n.f);
  }
  splitre(s, re) {
    if (s === '') return [];
    const out = [];
    let i = 0, start = 0;
    for (;;) {
      const m = re.exec(s, i);
      if (!m) break;
      if (m[1] === m[0]) { i = m[0] + 1; if (i > s.length) break; continue; }
      out.push(s.slice(start, m[0])); start = i = m[1];
    }
    out.push(s.slice(start));
    return out;
  }
  async call(n) {
    const fn = this.prog.funcs[n.f];
    if (!fn) throw err('awk: calling undefined function ' + n.f);
    if (n.args.length > fn.params.length) throw err('awk: function ' + n.f + ' called with ' + n.args.length + ' args, accepts only ' + fn.params.length);
    if (++this.depth > 1000) throw err('awk: function calls nested too deeply');
    const fr = new Map();
    for (let i = 0; i < fn.params.length; i++) {
      if (i < n.args.length) {
        const x = n.args[i];
        if (x.t === 'var') {
          const v = this.getvar(x.v);
          if (v instanceof Map) { fr.set(fn.params[i], v); continue; }
          if (v === undefined) {
            const f = this.frame();
            fr.set(fn.params[i], undefined);
            fr.lazy = fr.lazy || [];
            fr.lazy.push([fn.params[i], f && f.has(x.v) ? f : null, x.v]);
            continue;
          }
        }
        let v = await this.ev(x);
        if (v instanceof SN) v = new SN(v.s);
        fr.set(fn.params[i], v);
      } else fr.set(fn.params[i], undefined);
    }
    this.frames.push(fr);
    try { await this.run(fn.body); return undefined; }
    catch (e) { if (e instanceof Return) return e.v; throw e; }
    finally {
      this.frames.pop(); this.depth--;
      for (const [param, f, name] of fr.lazy || []) {
        const v = fr.get(param);
        if (v instanceof Map) { if (f) f.set(name, v); else if (this.G.get(name) === undefined) this.G.set(name, v); }
      }
    }
  }
  async getline(n) {
    if (n.from === 'main') {
      const r = await this.nextmain();
      if (r === null) return 0;
      this.G.set('NR', this.num(this.G.get('NR')) + 1); this.G.set('FNR', this.num(this.G.get('FNR')) + 1);
      if (n.v) await this.store(n.v, new SN(r)); else this.setrec(r);
      return 1;
    }
    const name = this.str(await this.ev(n.src));
    let src = this.inputs.get(name);
    if (!src) {
      if (n.from === 'file') {
        let fd;
        try { fd = name === '-' || name === '/dev/stdin' ? 0 : await this.p.open(name, P9.OREAD); } catch (e) { if (e.fatal) throw e; return -1; }
        src = { fd, buf: '', eof: false, dec: new P9.Utf8Stream() };
      } else {
        await this.flush();
        const outp = await P9.shellpipe(this.p, name, '');
        src = { fd: undefined, buf: outp, eof: true, dec: new P9.Utf8Stream() };
      }
      this.inputs.set(name, src);
    }
    const r = await this.readrec(src);
    if (r === null) return 0;
    if (n.v) await this.store(n.v, new SN(r));
    else { this.setrec(r); this.G.set('NR', this.num(this.G.get('NR')) + 1); }
    return 1;
  }
  async print(s) {
    const ORS = this.str(this.G.get('ORS')), OFS = this.str(this.G.get('OFS'));
    let text;
    if (s.t === 'print') {
      if (!s.args.length) text = this.rec;
      else {
        const parts = [];
        for (const a of s.args) { const v = await this.ev(a); parts.push(typeof v === 'number' ? this.str(v, this.str(this.G.get('OFMT'))) : this.str(v)); }
        text = parts.join(OFS);
      }
      text += ORS;
    } else {
      if (!s.args.length) throw err('awk: printf: no format');
      const vals = [];
      for (let i = 1; i < s.args.length; i++) vals.push(await this.ev(s.args[i]));
      text = P9.cfmt(this.str(await this.ev(s.args[0])), vals, x => this.str(x), x => this.num(x));
    }
    await this.emit(text, s.redir);
  }
  async run(s) {
    switch (s.t) {
      case 'block': for (const x of s.body) await this.run(x); return;
      case 'expr': await this.ev(s.e); return;
      case 'print': case 'printf': await this.print(s); return;
      case 'if': if (this.truth(await this.ev(s.c))) await this.run(s.a); else if (s.b) await this.run(s.b); return;
      case 'while':
        while (this.truth(await this.ev(s.c))) {
          await this.p.yield();
          try { await this.run(s.body); } catch (e) { if (e instanceof Break) break; if (e instanceof Continue) continue; throw e; }
        }
        return;
      case 'do':
        do {
          await this.p.yield();
          try { await this.run(s.body); } catch (e) { if (e instanceof Break) break; if (e instanceof Continue) continue; throw e; }
        } while (this.truth(await this.ev(s.c)));
        return;
      case 'for':
        if (s.init) await this.run(s.init);
        while (!s.c || this.truth(await this.ev(s.c))) {
          await this.p.yield();
          try { await this.run(s.body); } catch (e) { if (e instanceof Break) break; if (!(e instanceof Continue)) throw e; }
          if (s.inc) await this.run(s.inc);
        }
        return;
      case 'forin': {
        const arr = this.array(s.a);
        for (const key of [...arr.keys()]) {
          await this.p.yield();
          if (!arr.has(key)) continue;
          await this.store({ t: 'var', v: s.v }, new SN(key));
          try { await this.run(s.body); } catch (e) { if (e instanceof Break) break; if (e instanceof Continue) continue; throw e; }
        }
        return;
      }
      case 'delete': { const arr = this.array(s.a); if (s.s) arr.delete(await this.subscript(s.s)); else arr.clear(); return; }
      case 'break': throw new Break();
      case 'continue': throw new Continue();
      case 'next': throw new Next();
      case 'nextfile': throw new NextFile();
      case 'exit': throw new Exit(s.e ? this.num(await this.ev(s.e)) : undefined);
      case 'return': throw new Return(s.e ? await this.ev(s.e) : undefined);
    }
    throw err('awk: cannot run ' + s.t);
  }
  async main(args) {
    const argv = this.array('ARGV');
    argv.set('0', 'awk');
    args.forEach((a, i) => argv.set(String(i + 1), a));
    this.G.set('ARGC', args.length + 1);
    this.argi = 1; this.cur = null; this.used = false;
    let code = 0;
    const P = this.prog;
    try {
      try { for (const b of P.begin) await this.run(b); }
      catch (e) { if (e instanceof Exit) { code = e.code; throw e; } throw e; }
      if (P.rules.length || P.end.length) {
        let r;
        while ((r = await this.nextmain()) !== null) {
          await this.p.yield();
          this.setrec(r);
          this.G.set('NR', this.num(this.G.get('NR')) + 1);
          this.G.set('FNR', this.num(this.G.get('FNR')) + 1);
          try {
            for (const rule of P.rules) {
              let hit;
              if (!rule.pat) hit = true;
              else if (!rule.pat2) hit = this.truth(await this.ev(rule.pat));
              else if (rule.inrange) { hit = true; if (this.truth(await this.ev(rule.pat2))) rule.inrange = false; }
              else if (this.truth(await this.ev(rule.pat))) { hit = true; rule.inrange = !this.truth(await this.ev(rule.pat2)); }
              else hit = false;
              if (!hit) continue;
              if (rule.act) await this.run(rule.act);
              else await this.emit(this.rec + this.str(this.G.get('ORS')));
            }
          } catch (e) {
            if (e instanceof Next) continue;
            if (e instanceof NextFile) { if (this.cur && this.cur.fd > 0) await this.p.close(this.cur.fd); this.cur = null; continue; }
            throw e;
          }
        }
      }
    } catch (e) {
      if (!(e instanceof Exit)) throw e;
      if (e.code !== undefined) code = e.code;
    }
    try { for (const b of P.end) await this.run(b); }
    catch (e) { if (!(e instanceof Exit)) throw e; if (e.code !== undefined) code = e.code; }
    await this.flush();
    for (const name of [...this.files.keys()]) await this.closeone(name);
    for (const name of [...this.inputs.keys()]) await this.closeone(name);
    return code;
  }
}
function unesc(s) { return s.replace(/\\(n|t|\\|")/g, (m, c) => ({ n: '\n', t: '\t', '\\': '\\', '"': '"' })[c]); }

P9.cmd('awk', "[-F fs] [-v var=value] [-f progfile | 'prog'] [file ...]", async function (p) {
  const { f, args } = P9.arg(p, 'F:v:+f:+');
  let src, files = args;
  if (f.f) { src = ''; for (const x of f.f) src += P9.str(await p.readfile(x)) + '\n'; }
  else { if (!files.length) throw Object.assign(new P9.P9Error('usage'), { usage: '' }); src = files[0]; files = files.slice(1); }
  let prog;
  try { prog = parse(src); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e).replace(/^awk: /, '')); }
  const a = new Awk(p, prog);
  if (f.F !== undefined) a.G.set('FS', f.F === 't' ? '\t' : unesc(f.F));
  for (const v of f.v || []) {
    const m = /^([A-Za-z_][A-Za-z_0-9]*)=(.*)$/s.exec(v);
    if (!m) await p.sysfatal('bad -v ' + v);
    a.G.set(m[1], new SN(unesc(m[2])));
  }
  if (src.includes('ENVIRON')) {
    const env = a.array('ENVIRON');
    for (const d of await p.ls('/env').catch(() => [])) {
      if (d.name.startsWith('fn#')) continue;
      const v = P9.str(await p.readfile('/env/' + d.name).catch(() => P9.EMPTY)).replace(/\0$/, '').split('\0').join(' ');
      env.set(d.name, new SN(v));
    }
  }
  let code;
  try { code = await a.main(files); }
  catch (e) {
    if (e.fatal) throw e;
    await a.flush().catch(() => { });
    await p.sysfatal(P9.errstr(e).replace(/^awk: /, ''));
  }
  return code ? String(code) : '';
}, `
NAME
     awk - pattern-directed scanning and processing language

SYNOPSIS
     awk [ -F fs ] [ -v var=value ] [ -f progfile | 'prog' ] [ file ... ]

DESCRIPTION
     Awk scans each input file for lines that match any of a set
     of patterns and runs the action of each pattern that does.
     A program is a list of

          pattern { action }

     where the pattern is BEGIN, END, an expression, /regexp/
     (see regexp(6)) or a range pattern,pattern; a missing
     pattern matches every line and a missing action prints it.

     Each record (line, or as RS says; RS="" separates by blank
     lines) is $0 and its fields, split by FS (default: runs of
     blanks; one character; or a regexp), are $1 ... $NF.
     Assigning a field or NF rebuilds $0 with OFS.

     Statements: if else, while, do while, for (;;), for (k in
     a), break, continue, next, nextfile, exit, return, delete,
     getline forms (getline, getline var, getline <file, cmd |
     getline), print and printf with > file, >> file and | cmd.
     Functions: function name(params, locals) { ... }; arrays are
     passed by reference.

     Values are numbers or strings; input that looks like a
     number compares as one. Arrays are associative, (i,j)
     subscripts joined by SUBSEP. Variables: NR NF FNR FS OFS
     ORS RS FILENAME SUBSEP RSTART RLENGTH CONVFMT OFMT ARGC
     ARGV ENVIRON.

     Built-in functions: length substr index split sub gsub
     match sprintf sin cos atan2 exp log sqrt int rand srand
     tolower toupper system close fflush.

     Arguments of the form var=value are assignments made when
     reached among the files.

EXAMPLES
          awk '{ print $2, $1 }' file
          awk -F: '$3 > 100 { n++ } END { print n }' /adm/users
          ls -l | awk '{ s += $6 } END { printf "%d bytes\\n", s }'
          awk '{ w[$1]++ } END { for (k in w) print w[k], k }' words

BUGS
     No interval expressions {n,m} in regular expressions, no
     uninitialised-variable warnings. Loops yield to the system,
     so a runaway program can be interrupted.

SEE ALSO
     sed(1), regexp(6)
`);
})();
