// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });
const shfail = m => err('sh: ' + m);

const OPS = ['2>&1', '1>&2', '>&2', '2>>', '&&', '||', '>>', '2>', ';;', '<', '>', '|', ';', '&', '(', ')', '\n'];
function lex(src) {
  const toks = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; continue; }
    if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
    const op = OPS.find(o => src.startsWith(o, i) && (!/^[12]/.test(o) || i === 0 || /[\s;|&(]/.test(src[i - 1])));
    if (op) { toks.push({ op }); i += op.length; continue; }
    const parts = [];
    let lit = '';
    const flush = () => { if (lit) { parts.push({ t: 'lit', v: lit }); lit = ''; } };
    while (i < n && !/[\s;|&<>()]/.test(src[i])) {
      const d = src[i];
      if (d === "'") {
        const j = src.indexOf("'", i + 1);
        if (j < 0) throw shfail('unmatched \'');
        flush(); parts.push({ t: 'sq', v: src.slice(i + 1, j) }); i = j + 1;
      } else if (d === '"') {
        flush();
        const inner = [];
        let s = '';
        i++;
        while (i < n && src[i] !== '"') {
          if (src[i] === '\\' && i + 1 < n && '"\\$`'.includes(src[i + 1])) { s += src[i + 1]; i += 2; continue; }
          if (src[i] === '$' || src[i] === '`') {
            const r = dollar(src, i);
            if (r) { if (s) inner.push({ t: 'lit', v: s }); s = ''; inner.push(r.part); i = r.end; continue; }
          }
          s += src[i++];
        }
        if (i >= n) throw shfail('unmatched "');
        i++;
        if (s || !inner.length) inner.push({ t: 'lit', v: s });
        parts.push({ t: 'dq', v: inner });
      } else if (d === '\\') {
        if (i + 1 < n) { flush(); parts.push({ t: 'sq', v: src[i + 1] }); }
        i += 2;
      } else if (d === '$' || d === '`') {
        const r = dollar(src, i);
        if (r) { flush(); parts.push(r.part); i = r.end; } else { lit += d; i++; }
      } else if (d === '~' && !parts.length && !lit && (i + 1 >= n || /[\/\s;|&]/.test(src[i + 1]))) {
        parts.push({ t: 'tilde' }); i++;
      } else { lit += d; i++; }
    }
    flush();
    toks.push({ word: parts });
  }
  return toks;
}
function dollar(src, i) {
  if (src[i] === '`') {
    const j = src.indexOf('`', i + 1);
    if (j < 0) throw shfail('unmatched `');
    return { part: { t: 'cmd', v: src.slice(i + 1, j) }, end: j + 1 };
  }
  const c = src[i + 1];
  if (c === '(') {
    let depth = 1, j = i + 2;
    while (j < src.length && depth) { if (src[j] === '(') depth++; else if (src[j] === ')') depth--; j++; }
    if (depth) throw shfail('unmatched $(');
    return { part: { t: 'cmd', v: src.slice(i + 2, j - 1) }, end: j };
  }
  if (c === '{') {
    const j = src.indexOf('}', i + 2);
    if (j < 0) throw shfail('unmatched ${');
    const name = src.slice(i + 2, j);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$|^[0-9]$/.test(name)) throw shfail('${' + name + '}: only ${name} is understood; rc has its own forms');
    return { part: { t: 'var', v: name }, end: j + 1 };
  }
  if (c === '?' || c === '#' || c === '@' || c === '*' || c === '$' || /[0-9]/.test(c || '')) return { part: { t: 'var', v: c }, end: i + 2 };
  const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i + 1));
  if (!m) return null;
  return { part: { t: 'var', v: m[0] }, end: i + 1 + m[0].length };
}

const rq = s => "'" + s.replace(/'/g, "''") + "'";
const SPECIAL = { '?': '$status', '#': '$#*', '@': '$*', '*': '$*', '$': '$pid', '0': '$0' };
function rcvar(v, joined) {
  if (SPECIAL[v]) return v === '#' ? '$#*' : joined && (v === '@' || v === '*') ? '$"*' : SPECIAL[v];
  if (/^[1-9]$/.test(v)) return '$' + v;
  const name = v === 'HOME' ? 'home' : v === 'PATH' ? 'path' : v;
  return (joined ? '$"' : '$') + name;
}
function rcword(parts) {
  const out = [];
  for (const p of parts) {
    switch (p.t) {
      case 'lit': out.push(/^[A-Za-z0-9_.\/,:%+=@-]+$/.test(p.v) || /[*?\[]/.test(p.v) && /^[A-Za-z0-9_.\/,:%+=@*?\[\]!-]+$/.test(p.v) ? p.v : rq(p.v)); break;
      case 'sq': out.push(rq(p.v)); break;
      case 'tilde': out.push('$home'); break;
      case 'var': out.push(rcvar(p.v, false)); break;
      case 'cmd': out.push('`{' + translate(p.v) + '}'); break;
      case 'dq': {
        const inner = p.v.map(q => q.t === 'lit' ? rq(q.v) : q.t === 'var' ? rcvar(q.v, true) : '`{' + translate(q.v) + '}');
        out.push(inner.join('^'));
        break;
      }
    }
  }
  return out.join('^');
}
const wordtext = w => w.word.map(p => p.t === 'lit' || p.t === 'sq' ? p.v : '\0').join('');

function translate(src) {
  const toks = lex(src);
  let k = 0;
  const peek = () => toks[k];
  const isword = (t, s) => t && t.word && wordtext(t) === s && t.word.every(p => p.t === 'lit');
  const isop = (t, o) => t && t.op === o;
  const skipnl = () => { while (isop(peek(), '\n') || isop(peek(), ';')) k++; };
  const expect = s => { if (!isword(peek(), s)) throw shfail('expected ' + s + (peek() ? '' : ' before the end')); k++; };
  function list(stop) {
    const out = [];
    skipnl();
    while (k < toks.length && !(stop && isword(peek(), stop[0]) || stop && stop.some(s => isword(peek(), s))) && !isop(peek(), ')') && !isop(peek(), ';;')) {
      let s = andor(stop);
      if (isop(peek(), '&')) { s += ' &'; k++; }
      out.push(s);
      while (isop(peek(), ';') || isop(peek(), '\n')) k++;
    }
    return out.join('; ');
  }
  function andor(stop) {
    let s = pipeline(stop);
    while (isop(peek(), '&&') || isop(peek(), '||')) { const o = toks[k++].op; skipnl(); s += ' ' + o + ' ' + pipeline(stop); }
    return s;
  }
  function pipeline(stop) {
    let neg = false;
    if (isword(peek(), '!')) { neg = true; k++; }
    let s = command(stop);
    while (isop(peek(), '|')) { k++; skipnl(); s += ' | ' + command(stop); }
    return neg ? '! ' + s : s;
  }
  function command(stop) {
    const t = peek();
    if (!t) throw shfail('missing command');
    if (isword(t, 'if')) {
      k++;
      const cond = list(['then']); expect('then');
      const body = list(['elif', 'else', 'fi']);
      let s = 'if({' + cond + '}){' + body + '}';
      let tail = '';
      if (isword(peek(), 'elif')) { toks[k] = { word: [{ t: 'lit', v: 'if' }] }; tail = command(stop); return s + '\nif not ' + tail; }
      if (isword(peek(), 'else')) { k++; tail = list(['fi']); s += '\nif not {' + tail + '}'; }
      expect('fi');
      return s;
    }
    if (isword(t, 'while') || isword(t, 'until')) {
      k++;
      const cond = list(['do']); expect('do');
      const body = list(['done']); expect('done');
      return 'while(' + (t.word[0].v === 'until' ? '! ' : '') + '{' + cond + '}){' + body + '}';
    }
    if (isword(t, 'for')) {
      k++;
      const v = peek(); if (!v || !v.word) throw shfail('for what?'); k++;
      let words = '$*';
      skipnl();
      if (isword(peek(), 'in')) {
        k++;
        const ws = [];
        while (peek() && peek().word && !isword(peek(), 'do')) ws.push(rcword(toks[k++].word));
        words = ws.join(' ');
      }
      skipnl(); expect('do');
      const body = list(['done']); expect('done');
      return 'for(' + wordtext(v) + ' in ' + words + '){' + body + '}';
    }
    if (isword(t, 'case')) throw shfail('case is not understood; in rc it is switch(word){case pattern; ...}');
    if (isop(t, '(')) { k++; const b = list(); if (!isop(peek(), ')')) throw shfail('missing )'); k++; return '@{' + b + '}'; }
    if (t.word && wordtext(t) === '{') { k++; const b = list(['}']); expect('}'); return '{' + b + '}'; }
    if (t.word && isop(toks[k + 1], '(') && isop(toks[k + 2], ')')) {
      const name = wordtext(t); k += 3; skipnl();
      if (!(peek() && peek().word && wordtext(peek()) === '{')) throw shfail('function body must be { ... }');
      k++; const b = list(['}']); expect('}');
      return 'fn ' + name + ' {' + b + '}';
    }
    const words = [], redir = [], assigns = [];
    for (;;) {
      const u = peek();
      if (!u) break;
      if (u.op === '>' || u.op === '>>' || u.op === '<' || u.op === '2>' || u.op === '2>>') {
        k++;
        const f = peek();
        if (!f || !f.word) throw shfail('redirection to what?');
        k++;
        const map = { '>': '>', '>>': '>>', '<': '<', '2>': '>[2]', '2>>': '>>[2]' };
        redir.push(map[u.op] + rcword(f.word));
        continue;
      }
      if (u.op === '2>&1') { k++; redir.push('>[2=1]'); continue; }
      if (u.op === '1>&2' || u.op === '>&2') { k++; redir.push('>[1=2]'); continue; }
      if (!u.word) break;
      if (stop && !words.length && stop.some(s => isword(u, s))) break;
      if (!words.length && u.word[0] && u.word[0].t === 'lit' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(u.word[0].v)) {
        const first = u.word[0].v, eq = first.indexOf('=');
        const rest = [{ t: 'lit', v: first.slice(eq + 1) }, ...u.word.slice(1)].filter(p => !(p.t === 'lit' && p.v === ''));
        assigns.push(first.slice(0, eq) + '=' + (rest.length ? rcword(rest) : "''"));
        k++; continue;
      }
      words.push(u); k++;
    }
    let argv = words.map(w => rcword(w.word));
    if (argv[0] === 'export' || argv[0] === 'readonly' || argv[0] === 'local') {
      return words.slice(1).map(w => { const s = wordtext(w), eq = s.indexOf('='); return eq > 0 ? s.slice(0, eq) + '=' + rq(s.slice(eq + 1)) : ''; }).filter(Boolean).join('; ') || 'true';
    }
    if (words.length && wordtext(words[0]) === '[') { if (wordtext(words[words.length - 1]) !== ']') throw shfail('[ without ]'); argv = ['test', ...argv.slice(1, -1)]; }
    if (argv[0] === 'source') argv[0] = '.';
    if (!argv.length) return assigns.join('; ') || 'true';
    return [...assigns, ...argv, ...redir].join(' ');
  }
  const s = list();
  if (k < toks.length) throw shfail('syntax error near ' + (toks[k].op || wordtext(toks[k])));
  return s;
}
P9.sh2rc = translate;

cmd('sh', '[-n] [-c command | file [arg ...]]', async function (p) {
  const { f, args } = P9.arg(p, 'nc:');
  let src, argv = [];
  if (f.c !== undefined) { src = f.c; argv = args; }
  else if (args.length) {
    try { src = P9.str(await p.readfile(args[0])); } catch (e) { if (e.fatal) throw e; await p.sysfatal(args[0] + ': ' + P9.errstr(e)); }
    src = src.replace(/^#!.*\n/, '');
    argv = args.slice(1);
  } else src = P9.str(await p.readfile('/fd/0'));
  let rc;
  try { rc = translate(src); } catch (e) { if (e.fatal) throw e; await p.eprint(P9.errstr(e) + '\n'); return 'syntax'; }
  if (f.n) { await p.write(1, rc + '\n'); return ''; }
  const sh = new P9.Rc(p);
  await sh.importenv();
  sh.vars.set('*', argv);
  sh.vars.set('0', [args[0] || 'sh']);
  await sh.runsrc(rc + '\n');
  return sh.status;
}, `
NAME
     sh - run scripts written for the old shell

SYNOPSIS
     sh [ -n ] [ -c command ]
     sh [ -n ] file [ arg ... ]

DESCRIPTION
     The shell is rc(1). Sh is for scripts and habits from the
     shell this system used to have: it translates their syntax
     into rc and runs that, so rc's builtins, variables and name
     space are the ones in effect. With -c it runs command; with
     a file it runs the file (a #! line is skipped) with the
     arguments as $1...; with neither, standard input. -n prints
     the rc instead of running it.

     Understood: words with '...', "..." and \\ quoting; $name,
     \${name}, $1..$9, $#, $@, $*, $?, $$, $(cmd) and \`cmd\`; ~ for
     $home; globs; pipes; < > >> 2> 2>> 2>&1 and >&2; && || ; &;
     name=value; export; [ ... ] for test; if/then/elif/else/fi,
     while and until, for ... in ... do ... done, ( ... ),
     { ... } and name() { ... }.

BUGS
     rc does not split variables on blanks, so $x unquoted is
     the list it holds, not its words. Case, here documents,
     arithmetic and \${x:-y} forms are refused with a message
     naming the rc form to use.

SEE ALSO
     rc(1)
`);

function parsediff(text) {
  const L = text.split('\n');
  if (L.length && L[L.length - 1] === '') L.pop();
  const files = [];
  let cur = null;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (l.startsWith('--- ') && i + 1 < L.length && L[i + 1].startsWith('+++ ')) {
      cur = { old: l.slice(4).split('\t')[0].trim(), name: L[i + 1].slice(4).split('\t')[0].trim(), hunks: [] };
      files.push(cur); i++; continue;
    }
    let m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (m) {
      if (!cur) { cur = { name: null, hunks: [] }; files.push(cur); }
      const h = { at: +m[1] - (m[2] === '0' ? 0 : 1), old: [], new: [] };
      let no = m[2] === undefined ? 1 : +m[2], nn = m[4] === undefined ? 1 : +m[4];
      while ((no > 0 || nn > 0) && i + 1 < L.length) {
        const t = L[++i];
        if (t.startsWith('\\')) continue;
        const c = t[0], s = t.slice(1);
        if (c === ' ' || t === '') { h.old.push(s); h.new.push(s); no--; nn--; }
        else if (c === '-') { h.old.push(s); no--; }
        else if (c === '+') { h.new.push(s); nn--; }
        else throw err('patch: bad line in hunk: ' + t.slice(0, 40));
      }
      cur.hunks.push(h); continue;
    }
    m = /^(\d+)(?:,(\d+))?([acd])(\d+)(?:,(\d+))?$/.exec(l);
    if (m) {
      if (!cur) { cur = { name: null, hunks: [] }; files.push(cur); }
      const a1 = +m[1], a2 = m[2] ? +m[2] : a1, op = m[3];
      const h = { at: op === 'a' ? a1 : a1 - 1, old: [], new: [] };
      while (i + 1 < L.length && /^(< |> |---$)/.test(L[i + 1])) {
        const t = L[++i];
        if (t.startsWith('< ')) h.old.push(t.slice(2)); else if (t.startsWith('> ')) h.new.push(t.slice(2));
      }
      if (op !== 'a' && h.old.length !== a2 - a1 + 1) throw err('patch: hunk ' + l + ' has the wrong number of lines');
      cur.hunks.push(h); continue;
    }
  }
  return files;
}
function apply(lines, hunks, rev) {
  let off = 0;
  const out = lines.slice();
  const rep = [];
  for (const h0 of hunks) {
    const h = rev ? { at: h0.at, old: h0.new, new: h0.old } : h0;
    const want = h.at + off;
    let pos = -1;
    for (let d = 0; d <= out.length; d++) {
      for (const at of d ? [want - d, want + d] : [want]) {
        if (at < 0 || at + h.old.length > out.length) continue;
        let ok = true;
        for (let j = 0; j < h.old.length; j++) if (out[at + j] !== h.old[j]) { ok = false; break; }
        if (ok) { pos = at; break; }
      }
      if (pos >= 0 || (want - d < 0 && want + d > out.length)) break;
    }
    if (pos < 0) { rep.push('hunk at line ' + (h.at + 1) + ' FAILED'); continue; }
    if (pos !== want) rep.push('hunk at line ' + (h.at + 1) + ' applied at ' + (pos + 1) + ' (offset ' + (pos - want) + ')');
    out.splice(pos, h.old.length, ...h.new);
    off += pos - want + h.new.length - h.old.length;
  }
  return { out, rep };
}
cmd('patch', '[-R] [-n] [-p num] [file]', async function (p) {
  const { f, args } = P9.arg(p, 'Rnp:');
  if (args.length > 1) throw usage();
  const strip = f.p === undefined ? 0 : parseInt(f.p, 10);
  if (!(strip >= 0)) throw usage();
  const files = parsediff(P9.str(await p.readfile('/fd/0')));
  if (!files.length) await p.sysfatal('no diff on standard input');
  let failed = 0;
  for (const fl of files) {
    let name = args[0] || (fl.old && fl.old !== '/dev/null' ? fl.old : fl.name);
    if (!name) await p.sysfatal('which file? name it as an argument');
    if (!args[0] && strip) name = name.split('/').slice(strip).join('/') || name;
    let text = '';
    try { text = P9.str(await p.readfile(name)); } catch (e) { if (e.fatal) throw e; if (!fl.hunks.every(h => (f.R ? h.new : h.old).length === 0)) await p.sysfatal(name + ': ' + P9.errstr(e)); }
    const nl = text === '' || text.endsWith('\n');
    const lines = text === '' ? [] : (nl ? text.slice(0, -1) : text).split('\n');
    const { out, rep } = apply(lines, fl.hunks, f.R);
    for (const r of rep) await p.eprint('patch: ' + name + ': ' + r + '\n');
    failed += rep.filter(r => r.endsWith('FAILED')).length;
    if (!f.n) await p.writefile(name, out.length ? out.join('\n') + (nl ? '\n' : '') : '');
  }
  return failed ? failed + ' hunks failed' : '';
}, `
NAME
     patch - apply a diff

SYNOPSIS
     patch [ -Rn ] [ -p num ] [ file ] <diff

DESCRIPTION
     Patch reads the output of diff(1) on standard input, unified
     (diff -u) or normal, and makes the changes it describes to
     file, or to the files a unified diff names, with num leading
     directories removed under -p. Each hunk is applied where
     the diff says, or as near to it as its old lines are found;
     moved hunks are reported, and hunks whose old lines are not
     found are reported as FAILED and leave the file otherwise
     changed. -R undoes the diff instead; -n changes nothing and
     only reports.

DIAGNOSTICS
     The exit status counts the failed hunks.

SEE ALSO
     diff(1)
`);
})();
