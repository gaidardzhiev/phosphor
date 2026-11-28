// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;

const CHAR = 1, ANY = 2, CLASS = 3, BOL = 4, EOL = 5, SPLIT = 6, JMP = 7, SAVE = 8, MATCH = 9, ANYNL = 10;
const MAXPROG = 20000;

function parse(pat) {
  let i = 0, nsub = 0;
  const fail = m => { throw err('regexp: ' + m + ' in ' + JSON.stringify(pat)); };
  function alt() {
    let l = cat();
    while (pat[i] === '|') { i++; l = { t: 'alt', l, r: cat() }; }
    return l;
  }
  function cat() {
    let l = null;
    while (i < pat.length && pat[i] !== '|' && pat[i] !== ')') {
      let a = atom();
      while (pat[i] === '*' || pat[i] === '+' || pat[i] === '?') a = { t: pat[i++], a };
      l = l ? { t: 'cat', l, r: a } : a;
    }
    return l || { t: 'empty' };
  }
  function atom() {
    const c = pat[i++];
    switch (c) {
      case '(': {
        const n = nsub < 9 ? ++nsub : 0;
        const a = alt();
        if (pat[i++] !== ')') fail('missing )');
        return n ? { t: 'group', n, a } : a;
      }
      case ')': fail('unmatched )'); break;
      case '*': case '+': case '?': fail('missing operand for ' + c); break;
      case '.': return { t: 'any' };
      case '^': return { t: 'bol' };
      case '$': return { t: 'eol' };
      case '[': return cls();
      case '\\': {
        if (i >= pat.length) fail('trailing \\');
        const d = pat[i++];
        return { t: 'char', c: d === 'n' ? '\n' : d === 't' ? '\t' : d };
      }
    }
    return { t: 'char', c };
  }
  function cls() {
    let neg = false;
    if (pat[i] === '^') { neg = true; i++; }
    const ranges = [];
    let first = true;
    while (i < pat.length && (pat[i] !== ']' || first)) {
      first = false;
      let a = pat[i++];
      if (a === '\\') { a = pat[i++]; if (a === 'n') a = '\n'; else if (a === 't') a = '\t'; }
      let b = a;
      if (pat[i] === '-' && pat[i + 1] !== undefined && pat[i + 1] !== ']') {
        i++;
        b = pat[i++];
        if (b === '\\') { b = pat[i++]; if (b === 'n') b = '\n'; }
      }
      if (b < a) fail('bad range ' + a + '-' + b);
      ranges.push([a.charCodeAt(0), b.charCodeAt(0)]);
    }
    if (pat[i++] !== ']') fail('missing ]');
    return { t: 'class', neg, ranges };
  }
  const tree = alt();
  if (i < pat.length) fail('unmatched )');
  return { tree, nsub };
}

function compile(pat, fold) {
  const { tree, nsub } = parse(pat);
  const prog = [];
  const emit = (op, x, y) => { if (prog.length > MAXPROG) throw err('regexp: too big'); prog.push({ op, x, y }); return prog.length - 1; };
  const lower = c => fold ? c.toLowerCase() : c;
  function gen(n) {
    switch (n.t) {
      case 'empty': return;
      case 'char': emit(CHAR, lower(n.c)); return;
      case 'any': emit(ANY); return;
      case 'bol': emit(BOL); return;
      case 'eol': emit(EOL); return;
      case 'class': {
        let r = n.ranges;
        if (fold) r = r.concat(r.map(([a, b]) => [String.fromCharCode(a).toLowerCase().charCodeAt(0), String.fromCharCode(b).toLowerCase().charCodeAt(0)]));
        emit(CLASS, r, n.neg); return;
      }
      case 'cat': gen(n.l); gen(n.r); return;
      case 'group': emit(SAVE, 2 * n.n); gen(n.a); emit(SAVE, 2 * n.n + 1); return;
      case 'alt': {
        const s = emit(SPLIT); prog[s].x = prog.length; gen(n.l);
        const j = emit(JMP); prog[s].y = prog.length; gen(n.r); prog[j].x = prog.length; return;
      }
      case '*': {
        const s = emit(SPLIT); prog[s].x = prog.length; gen(n.a); emit(JMP, s); prog[s].y = prog.length; return;
      }
      case '+': {
        const top = prog.length; gen(n.a); emit(SPLIT, top, prog.length + 1); return;
      }
      case '?': {
        const s = emit(SPLIT); prog[s].x = prog.length; gen(n.a); prog[s].y = prog.length; return;
      }
    }
  }
  emit(SAVE, 0); gen(tree); emit(SAVE, 1); emit(MATCH);
  const lit = /^[^.*+?[\]()|^$\\]*$/.test(pat) ? pat : null;
  let first = null;
  for (let pc = 1; pc < prog.length; pc++) { const o = prog[pc]; if (o.op === SAVE) continue; if (o.op === CHAR) first = o.x; break; }
  return { prog, nsub, fold, lit: lit !== null && !fold ? lit : null, first: fold ? null : first };
}

function exec(re, s, from, to, bolok, edges) {
  const prog = re.prog, n = prog.length, NS = 2 * (re.nsub + 1);
  if (re.lit !== null) {
    const k = s.indexOf(re.lit, from);
    if (k < 0 || k + re.lit.length > to) return null;
    const m = new Array(NS).fill(-1); m[0] = k; m[1] = k + re.lit.length; return m;
  }
  let clist = [], nlist = [];
  let cmark = new Int32Array(n).fill(-1), nmark = new Int32Array(n).fill(-1);
  let best = null;
  const bol = i => i === 0 ? bolok !== false : (edges && i === from) || s.charCodeAt(i - 1) === 10;
  const eol = i => i === s.length || (edges && i === to) || s.charCodeAt(i) === 10;
  function add(list, mark, pc, caps, i) {
    if (mark[pc] === i) return;
    mark[pc] = i;
    const o = prog[pc];
    switch (o.op) {
      case JMP: add(list, mark, o.x, caps, i); return;
      case SPLIT: add(list, mark, o.x, caps, i); add(list, mark, o.y, caps, i); return;
      case SAVE: { const c = caps.slice(); c[o.x] = i; add(list, mark, pc + 1, c, i); return; }
      case BOL: if (bol(i)) add(list, mark, pc + 1, caps, i); return;
      case EOL: if (eol(i)) add(list, mark, pc + 1, caps, i); return;
    }
    list.push(pc, caps);
  }
  const fold = re.fold, init = new Array(NS).fill(-1);
  for (let i = from; ; i++) {
    if (best === null) {
      if (!clist.length && re.first !== null) {
        const k = s.indexOf(re.first, i);
        if (k < 0 || k >= to) return null;
        i = k;
      }
      add(clist, cmark, 0, init, i);
    }
    if (!clist.length) { if (best !== null || i >= to) break; continue; }
    let ch = i < to ? s[i] : null;
    if (fold && ch !== null) ch = ch.toLowerCase();
    const code = ch === null ? -1 : ch.charCodeAt(0);
    for (let t = 0; t < clist.length; t += 2) {
      const pc = clist[t], caps = clist[t + 1], o = prog[pc];
      switch (o.op) {
        case MATCH:
          if (best === null || caps[0] < best[0] || (caps[0] === best[0] && caps[1] > best[1])) best = caps;
          break;
        case CHAR: if (ch === o.x) add(nlist, nmark, pc + 1, caps, i + 1); break;
        case ANY: if (ch !== null && code !== 10) add(nlist, nmark, pc + 1, caps, i + 1); break;
        case ANYNL: if (ch !== null) add(nlist, nmark, pc + 1, caps, i + 1); break;
        case CLASS: {
          if (ch === null) break;
          let hit = false;
          for (const [a, b] of o.x) if (code >= a && code <= b) { hit = true; break; }
          if (o.y) hit = !hit && code !== 10;
          if (hit) add(nlist, nmark, pc + 1, caps, i + 1);
          break;
        }
      }
    }
    if (i >= to) break;
    [clist, nlist] = [nlist, clist]; nlist.length = 0;
    [cmark, nmark] = [nmark, cmark];
    if (best !== null) {
      const keep = [];
      for (let t = 0; t < clist.length; t += 2) if (clist[t + 1][0] <= best[0]) keep.push(clist[t], clist[t + 1]);
      clist = keep;
    }
  }
  return best;
}

class Regexp {
  constructor(pat, o) {
    this.source = pat;
    Object.assign(this, compile(pat, o && o.fold));
  }
  exec(s, from, to, bolok, edges) { return exec(this, s, from || 0, to === undefined ? s.length : to, bolok, edges); }
  test(s) { return exec(this, s, 0, s.length) !== null; }
  last(s, pos) {
    let best = null, i = 0;
    for (;;) {
      const m = exec(this, s, i, s.length);
      if (!m || m[1] > pos) return best;
      best = m;
      i = m[1] > m[0] ? m[1] : m[0] + 1;
      if (i > s.length) return best;
    }
  }
}
P9.Regexp = Regexp;
P9.regexp = function (pat, flags) { return new Regexp(pat, { fold: (flags || '').includes('i') }); };
P9.regsub = function (rep, s, m, amp) {
  let out = '';
  for (let i = 0; i < rep.length; i++) {
    const c = rep[i];
    if (c === '\\' && i + 1 < rep.length) {
      const d = rep[++i];
      if (d >= '0' && d <= '9') { const k = +d; if (m[2 * k] >= 0) out += s.slice(m[2 * k], m[2 * k + 1]); }
      else out += d === 'n' ? '\n' : d === 't' ? '\t' : d;
    } else if (c === '&' && amp !== false) out += s.slice(m[0], m[1]);
    else out += c;
  }
  return out;
};
})();

window.P9.defman(6, 'regexp', `
NAME
     regexp - regular expression notation

DESCRIPTION
     A regular expression specifies a set of strings. Grep, sed,
     ed, sam and the editors use this notation; awk too, with its
     own escapes in strings.

          c      the character c, other than a special one
          \\c     the character c; \\n is newline, \\t tab
          .      any character but newline
          [set]  any character in set: characters and ranges a-z;
                 ] first stands for itself
          [^set] any character not in set, and not newline
          ^      the start of a line
          $      the end of a line
          (r)    r, as subexpression \\1 ... \\9
          r*     zero or more r
          r+     one or more r
          r?     zero or one r
          r1r2   r1 then r2
          r1|r2  r1 or r2

     Braces are ordinary characters. A match is the leftmost and,
     of those, the longest.

     The matcher runs every alternative at once over the text, so
     its time is proportional to the length of the text times the
     size of the pattern, whatever the pattern: none can stall the
     system.

BUGS
     Characters outside the Basic Multilingual Plane count as two
     for . and classes.
`);
