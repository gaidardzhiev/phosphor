// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

cmd('echo', '[-n] [arg ...]', async function (p) {
  let a = p.args.slice(1), nl = true;
  if (a[0] === '-n') { nl = false; a = a.slice(1); }
  await p.write(1, a.join(' ') + (nl ? '\n' : ''));
  return '';
}, `
NAME
     echo - print arguments

SYNOPSIS
     echo [ -n ] [ arg ... ]

DESCRIPTION
     Echo writes its arguments separated by blanks and followed
     by a newline (none with -n) on the standard output, in one
     write.
`);
function fmtone(spec, arg) {
  const m = /^%([-+ 0#]*)(\d*)(?:\.(\d+))?([sdiouxXcfeEgq%])$/.exec(spec);
  if (!m) return spec;
  if (P9.cfmt && /[diouxXfeEg]/.test(m[4])) return P9.cfmt(spec, [arg], null, x => Number(x) || 0);
  const [, fl, w, pr, c] = m;
  let s;
  switch (c) {
    case '%': return '%';
    case 's': s = arg === undefined ? '' : arg; if (pr !== undefined) s = s.slice(0, +pr); break;
    case 'q': s = P9.quote(arg === undefined ? '' : arg); break;
    case 'c': s = arg === undefined ? '' : arg[0] || ''; break;
    case 'd': case 'i': case 'u': s = String(Math.trunc(Number(arg || 0)) || 0); if (fl.includes('+') && !s.startsWith('-')) s = '+' + s; break;
    case 'o': s = (Math.trunc(Number(arg || 0)) >>> 0).toString(8); break;
    case 'x': s = (Math.trunc(Number(arg || 0)) >>> 0).toString(16); break;
    case 'X': s = (Math.trunc(Number(arg || 0)) >>> 0).toString(16).toUpperCase(); break;
    case 'f': s = Number(arg || 0).toFixed(pr === undefined ? 6 : +pr); break;
    case 'e': case 'E': s = Number(arg || 0).toExponential(pr === undefined ? 6 : +pr); if (c === 'E') s = s.toUpperCase(); break;
    case 'g': s = String(Number(Number(arg || 0).toPrecision(pr === undefined ? 6 : +pr || 1))); break;
  }
  if (w) s = fl.includes('-') ? s.padEnd(+w) : s.padStart(+w, fl.includes('0') && !/[sqc]/.test(c) ? '0' : ' ');
  return s;
}
P9.fmtone = fmtone;
const unesc = s => s.replace(/\\(n|t|\\|r|a|b|f|v|0[0-7]{0,3}|e)/g, (x, c) => ({ n: '\n', t: '\t', '\\': '\\', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b' })[c] || String.fromCharCode(parseInt(c, 8)));
cmd('printf', 'format [arg ...]', async function (p) {
  const a = p.args.slice(1);
  if (!a.length) throw usage();
  const fmt = unesc(a[0]);
  const args = a.slice(1);
  let i = 0, out = '';
  do {
    out += fmt.replace(/%[-+ 0#]*\d*(?:\.\d+)?[sdiouxXcfeEgq%]/g, sp => sp === '%%' ? '%' : fmtone(sp, args[i++]));
  } while (i < args.length && /%[^%]/.test(fmt));
  await p.write(1, out);
  return '';
}, `
NAME
     printf - formatted print

SYNOPSIS
     printf format [ arg ... ]

DESCRIPTION
     Printf prints its arguments according to format, which
     takes the verbs %s %q %c %d %o %x %X %f %e %g and %%, with
     flags and widths as in C, and the escapes \\n \\t \\\\.
     The format is reused while arguments remain.
`);
cmd('seq', '[-w] [-f format] [first [incr]] last', async function (p) {
  const { f, args } = P9.arg(p, 'wf:');
  const n = args.map(Number);
  if (!n.length || n.some(isNaN)) throw usage();
  const [first, incr, last] = n.length === 1 ? [1, 1, n[0]] : n.length === 2 ? [n[0], 1, n[1]] : n;
  if (!incr) await p.sysfatal('zero increment');
  const w = f.w ? Math.max(String(first).length, String(last).length) : 0;
  const out = [];
  let count = 0;
  for (let x = first; incr > 0 ? x <= last : x >= last; x += incr) {
    out.push((f.f ? fmtone(f.f, String(x)) : String(x).padStart(w, '0')) + '\n');
    if (out.length >= 4096) { await p.write(1, out.join('')); out.length = 0; }
    if (++count > 10000000) break;
  }
  if (out.length) await p.write(1, out.join(''));
  return '';
}, `
NAME
     seq - print sequences of numbers

SYNOPSIS
     seq [ -w ] [ -fformat ] [ first [ incr ] ] last

DESCRIPTION
     Seq prints the numbers from first (default 1) to last by
     incr (default 1), one per line. -w pads with zeros to equal
     width; -f formats each number with printf(1).
`);

cmd('wc', '[-lwrbc] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'lwrbc');
  const all = !f.l && !f.w && !f.r && !f.b && !f.c;
  const tot = [0, 0, 0, 0];
  const row = (c, name) => {
    const cols = [];
    if (all || f.l) cols.push(c[0]);
    if (all || f.w) cols.push(c[1]);
    if (f.r) cols.push(c[2]);
    if (all || f.c || f.b) cols.push(c[3]);
    return cols.map(x => String(x).padStart(7)).join(' ') + (name ? ' ' + name : '') + '\n';
  };
  let n = 0;
  for await (const { name, fd } of p.inputs(args)) {
    const c = [0, 0, 0, 0];
    const dec = new P9.Utf8Stream();
    let inword = false;
    for (;;) {
      const b = await p.read(fd, 65536);
      if (!b.length) break;
      c[3] += b.length;
      const s = dec.push(b);
      for (const ch of s) {
        c[2]++;
        if (ch === '\n') c[0]++;
        const sp = ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\v' || ch === '\f';
        if (sp) inword = false; else if (!inword) { inword = true; c[1]++; }
      }
    }
    for (let i = 0; i < 4; i++) tot[i] += c[i];
    await p.write(1, row(c, name));
    n++;
  }
  if (n > 1) await p.write(1, row(tot, 'total'));
  return p.failed ? 'open failed' : '';
}, `
NAME
     wc - word count

SYNOPSIS
     wc [ -lwrbc ] [ file ... ]

DESCRIPTION
     Wc counts lines, words, runes (with -r) and bytes in the
     files or the standard input. With no flags it prints
     lines, words and bytes. A word is a run of non-blank
     characters.
`);
cmd('sort', '[-fnrub] [-t c] [-k pos] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'fnrubMt:k:+');
  let lines = [];
  for await (const { fd } of p.inputs(args)) for (const l of P9.splitlines(await p.readtext(fd))) lines.push(l);
  const keyof = l => {
    if (!f.k) return f.b ? l.replace(/^\s+/, '') : l;
    const k = f.k[0].split(',');
    const fields = f.t ? l.split(f.t) : l.trim().split(/\s+/);
    const a = parseInt(k[0], 10) - 1, b = k[1] ? parseInt(k[1], 10) : a + 1;
    return fields.slice(a, b).join(f.t || ' ');
  };
  const num = s => { const m = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s); return m ? parseFloat(m[0]) : 0; };
  const keys = lines.map(keyof);
  const idx = lines.map((_, i) => i);
  idx.sort((x, y) => {
    let a = keys[x], b = keys[y], r;
    if (f.n) r = num(a) - num(b);
    else { if (f.f) { a = a.toLowerCase(); b = b.toLowerCase(); } r = a < b ? -1 : a > b ? 1 : 0; }
    return r || (x - y);
  });
  if (f.r) idx.reverse();
  lines = idx.map(i => lines[i]);
  if (f.u) lines = lines.filter((l, i) => i === 0 || (f.f ? l.toLowerCase() !== lines[i - 1].toLowerCase() : l !== lines[i - 1]));
  if (lines.length) await p.write(1, lines.join('\n') + '\n');
  return '';
}, `
NAME
     sort - sort lines

SYNOPSIS
     sort [ -fnrub ] [ -t c ] [ -k pos1[,pos2] ] [ file ... ]

DESCRIPTION
     Sort sorts the lines of the files together. -n compares
     numbers, -f folds case, -r reverses, -u keeps one of equal
     lines, -b ignores leading blanks, -t sets the field
     separator and -k sorts on fields pos1 to pos2 (from 1).
     The sort is stable.
`);
cmd('uniq', '[-cdu] [file]', async function (p) {
  const { f, args } = P9.arg(p, 'cdu');
  const out = [];
  let prev = null, n = 0;
  const flush = () => {
    if (prev === null) return;
    if (f.d && n < 2) return;
    if (f.u && n > 1) return;
    out.push((f.c ? String(n).padStart(4) + ' ' : '') + prev + '\n');
  };
  for await (const { fd } of p.inputs(args.slice(0, 1))) {
    for await (const l of p.lines(fd)) {
      if (l === prev) { n++; continue; }
      flush(); prev = l; n = 1;
    }
  }
  flush();
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     uniq - report repeated lines in a file

SYNOPSIS
     uniq [ -cdu ] [ file ]

DESCRIPTION
     Uniq copies the input, collapsing adjacent identical lines
     to one. -c prefixes each line with its count, -d prints
     only repeated lines, -u only lines that are not repeated.
`);
const nopt = (p, def) => {
  const a = p.args.slice(1);
  let n = def, from = false, files = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === '-n') { n = parseInt(a[++i], 10); continue; }
    let m;
    if ((m = /^-n(\d+)$/.exec(x)) || (m = /^-(\d+)$/.exec(x))) { n = +m[1]; continue; }
    if ((m = /^\+(\d+)$/.exec(x))) { n = +m[1]; from = true; continue; }
    if (x === '-f' || x === '-r' || x === '-c' || x === '-b') continue;
    files.push(x);
  }
  if (isNaN(n)) throw usage();
  return { n, from, files };
};
cmd('head', '[-n N] [-N] [file ...]', async function (p) {
  const { n, files } = nopt(p, 10);
  for await (const { name, fd } of p.inputs(files)) {
    if (files.length > 1) await p.write(1, '==> ' + name + ' <==\n');
    const out = [];
    if (n > 0) for await (const l of p.lines(fd, true)) { out.push(l); if (out.length >= n) break; }
    await p.write(1, out.join(''));
  }
  return '';
}, `
NAME
     head, tail - print the start or end of a file

SYNOPSIS
     head [ -n N ] [ -N ] [ file ... ]
     tail [ -n N ] [ -N ] [ +N ] [ file ... ]

DESCRIPTION
     Head copies the first N lines (default 10); tail the last N,
     or from line N on with +N. Plan 9 uses sed 10q for head;
     both are here for the old scripts.
`);
cmd('tail', '[-n N] [+N] [file ...]', async function (p) {
  const { n, from, files } = nopt(p, 10);
  for await (const { fd } of p.inputs(files)) {
    const l = P9.splitlines(await p.readtext(fd));
    const sel = from ? l.slice(Math.max(0, n - 1)) : n ? l.slice(Math.max(0, l.length - n)) : [];
    if (sel.length) await p.write(1, sel.join('\n') + '\n');
  }
  return '';
});

cmd('grep', '[-chiLlnsvFr] [-e pattern] [-f file] [pattern] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'chiLlnsvFrRbe:+f:');
  let pats = f.e ? f.e.slice() : [];
  if (f.f) pats.push(...P9.splitlines(P9.str(await p.readfile(f.f))));
  let files = args;
  if (!pats.length) { if (!files.length) throw usage(); pats = [files[0]]; files = files.slice(1); }
  const src = pats.map(x => f.F ? x.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') : x).join('|');
  const re = P9.regexp(src, f.i ? 'i' : '');
  let found = false, st = '';
  const names = [];
  if (f.r || f.R) {
    const walk = async (path, d) => {
      if (!d) {
        try { d = await p.stat(path); } catch (e) { if (e.fatal) throw e; if (!f.s) await p.warn(path + ': ' + P9.errstr(e)); st = 'error'; return; }
      }
      if (d.mode & P9.DMDIR) {
        const ents = await p.ls(path);
        ents.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        for (const k of ents) await walk(path === '/' ? '/' + k.name : path + '/' + k.name, k);
      } else names.push(path);
    };
    for (const x of files.length ? files : ['.']) await walk(x);
    files = names;
  }
  const multi = files.length > 1 || f.r || f.R;
  const out = [];
  const flush = async () => { if (out.length) { await p.write(1, out.join('')); out.length = 0; } };
  const scan = async (name, fd) => {
    let n = 0, cnt = 0;
    const text = await p.readtext(fd);
    const lines = P9.splitlines(text);
    for (const l of lines) {
      n++;
      if (re.test(l) !== !!f.v) {
        cnt++; found = true;
        if (f.l || f.L || f.c) { if (f.l) break; continue; }
        out.push((multi && !f.h ? name + ':' : '') + (f.n ? n + ':' : '') + l + '\n');
        if (out.length > 1024) await flush();
      }
    }
    if (f.c) out.push((multi && !f.h ? name + ':' : '') + cnt + '\n');
    if (f.l && cnt) out.push(name + '\n');
    if (f.L && !cnt) out.push(name + '\n');
  };
  if (!files.length && !(f.r || f.R)) await scan('', 0);
  else for (const name of files) {
    await p.yield();
    let fd;
    try { fd = await p.open(name, P9.OREAD); }
    catch (e) { if (e.fatal) throw e; if (!f.s) await p.warn("can't open " + name + ': ' + P9.errstr(e)); st = 'open'; continue; }
    try { await scan(name, fd); } finally { await p.close(fd); }
  }
  await flush();
  if (st && !found) return st;
  return found ? '' : 'no matches';
}, `
NAME
     grep - search a file for a pattern

SYNOPSIS
     grep [ -chiLlnsvF ] [ -r ] [ -e pattern ] [ -f file ]
          [ pattern ] [ file ... ]

DESCRIPTION
     Grep prints the lines of the files (or the standard input)
     that match the regular expression, prefixed by the file
     name when there is more than one file. The expression
     language is that of regexp(6); matching takes time linear
     in the input whatever the pattern.

     -c count matches   -h no file names   -i ignore case
     -l print names of files with matches, -L without
     -n line numbers    -s no error messages
     -v lines that do not match   -F fixed strings
     -e pattern (may repeat)   -f file of patterns
     -r search directories recursively (not in Plan 9)

     The status is empty if something matched, else 'no matches'.
`);

function expandset(s) {
  const out = [];
  const a = [...unesc(s)];
  for (let i = 0; i < a.length; i++) {
    if (a[i + 1] === '-' && a[i + 2] !== undefined) {
      const lo = a[i].codePointAt(0), hi = a[i + 2].codePointAt(0);
      for (let c = lo; c <= hi && out.length < 65536; c++) out.push(String.fromCodePoint(c));
      i += 2;
    } else out.push(a[i]);
  }
  return out;
}
cmd('tr', '[-cds] [string1 [string2]]', async function (p) {
  const { f, args } = P9.arg(p, 'cds');
  let s1 = expandset(args[0] || ''), s2 = expandset(args[1] || '');
  const inset = new Set(s1);
  const map = new Map();
  if (!f.d && !f.c) s1.forEach((c, i) => map.set(c, s2.length ? s2[Math.min(i, s2.length - 1)] : c));
  const sq = new Set(f.d ? s2 : s2.length ? s2 : s1);
  const t = await p.readtext(0);
  let out = '', last = null;
  for (const c of t) {
    const member = f.c ? !inset.has(c) : inset.has(c);
    let o = c;
    if (f.d) { if (member) continue; }
    else if (member) o = f.c ? (s2.length ? s2[s2.length - 1] : c) : map.get(c);
    if (f.s && o === last && sq.has(o)) continue;
    out += o; last = o;
  }
  await p.write(1, out);
  return '';
}, `
NAME
     tr - translate characters

SYNOPSIS
     tr [ -cds ] [ string1 [ string2 ] ]

DESCRIPTION
     Tr copies the standard input, mapping the characters of
     string1 to the corresponding ones of string2 (the last one
     repeated). Ranges a-z and escapes \\n \\t are allowed. -d
     deletes the characters of string1; -c complements string1;
     -s squeezes repeated output characters.
`);
cmd('cut', '[-d c] -f list | -c list [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'd:f:c:s');
  const list = f.f || f.c;
  if (!list) throw usage();
  const ranges = list.split(',').map(r => { const m = /^(\d*)(-?)(\d*)$/.exec(r); if (!m) throw usage(); const a = m[1] ? +m[1] : 1, b = m[2] ? (m[3] ? +m[3] : Infinity) : a; return [a, b]; });
  const pick = n => ranges.some(([a, b]) => n >= a && n <= b);
  const d = f.d || '\t';
  const out = [];
  for await (const { fd } of p.inputs(args)) for await (const l of p.lines(fd)) {
    if (f.c) { out.push([...l].filter((c, i) => pick(i + 1)).join('') + '\n'); continue; }
    if (!l.includes(d)) { if (!f.s) out.push(l + '\n'); continue; }
    out.push(l.split(d).filter((x, i) => pick(i + 1)).join(d) + '\n');
  }
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     cut - select fields or characters of lines

SYNOPSIS
     cut [ -s ] [ -d c ] -f list [ file ... ]
     cut -c list [ file ... ]

DESCRIPTION
     Cut prints the selected fields (separated by tab or c) or
     characters of each line. A list is like 1,3-5,7-.
`);
cmd('paste', '[-s] [-d list] file ...', async function (p) {
  const { f, args } = P9.arg(p, 'sd:');
  const d = [...unesc(f.d || '\t')];
  const cols = [];
  for (const n of args.length ? args : ['-']) cols.push(P9.splitlines(n === '-' ? await p.readtext(0) : P9.str(await p.readfile(n))));
  const out = [];
  if (f.s) for (const c of cols) out.push(c.reduce((acc, x, i) => i ? acc + d[(i - 1) % d.length] + x : x, '') + '\n');
  else {
    const n = Math.max(0, ...cols.map(c => c.length));
    for (let i = 0; i < n; i++) out.push(cols.map(c => c[i] || '').reduce((acc, x, j) => j ? acc + d[(j - 1) % d.length] + x : x, '') + '\n');
  }
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     paste - merge lines of files

SYNOPSIS
     paste [ -s ] [ -d list ] file ...

DESCRIPTION
     Paste joins corresponding lines of the files with tabs (or
     the characters of list, in turn). -s joins all the lines of
     each file instead. A file named - is the standard input.
`);
cmd('fmt', '[-j] [-w width] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'jw:l:i:');
  const width = +(f.w || f.l || 70), ind = ' '.repeat(+(f.i || 0));
  const out = [];
  for await (const { fd } of p.inputs(args)) {
    const paras = (await p.readtext(fd)).split(/\n\s*\n/);
    paras.forEach((para, k) => {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) return;
      let line = '';
      for (const w of words) {
        if (line && (ind + line + ' ' + w).length > width) { out.push(ind + line + '\n'); line = w; }
        else line = line ? line + ' ' + w : w;
      }
      if (line) out.push(ind + line + '\n');
      if (k < paras.length - 1) out.push('\n');
    });
  }
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     fmt - simple text formatter

SYNOPSIS
     fmt [ -w width ] [ -i indent ] [ file ... ]

DESCRIPTION
     Fmt fills the paragraphs of its input (separated by blank
     lines) into lines of at most width (70) characters.
`);

cmd('test', 'expression', async function (p) {
  let a = p.args.slice(1);
  if (p.args[0] === '[') { if (a[a.length - 1] !== ']') return 'missing ]'; a = a.slice(0, -1); }
  let i = 0;
  const stat = async n => { try { return await p.stat(n); } catch (e) { if (e.fatal) throw e; return null; } };
  const prim = async () => {
    const x = a[i++];
    if (x === '!') return !(await prim());
    if (x === '(') { const v = await or(); i++; return v; }
    const unary = { '-e': 1, '-f': 1, '-d': 1, '-r': 1, '-w': 1, '-x': 1, '-s': 1, '-z': 1, '-n': 1, '-a': 0, '-t': 1, '-A': 1, '-L': 1, '-T': 1 };
    if (unary[x] && i < a.length && !['=', '!=', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot'].includes(a[i])) {
      const y = a[i++];
      switch (x) {
        case '-z': return y === '';
        case '-n': return y !== '';
        case '-t': return false;
        default: {
          const d = await stat(y);
          if (!d) return false;
          if (x === '-e') return true;
          if (x === '-f') return !(d.mode & P9.DMDIR);
          if (x === '-d') return !!(d.mode & P9.DMDIR);
          if (x === '-s') return d.length > 0;
          if (x === '-r') return P9.permits(d, p.user, P9.OREAD);
          if (x === '-w') return P9.permits(d, p.user, P9.OWRITE);
          if (x === '-x') return P9.permits(d, p.user, P9.OEXEC);
          if (x === '-A') return !!(d.mode & P9.DMAPPEND);
          if (x === '-L') return !!(d.mode & P9.DMEXCL);
          if (x === '-T') return !!(d.mode & P9.DMTMP);
          return false;
        }
      }
    }
    const op = a[i];
    if (['=', '!=', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-older'].includes(op)) {
      i++;
      const y = a[i++];
      switch (op) {
        case '=': return x === y;
        case '!=': return x !== y;
        case '-eq': return +x === +y; case '-ne': return +x !== +y;
        case '-lt': return +x < +y; case '-le': return +x <= +y;
        case '-gt': return +x > +y; case '-ge': return +x >= +y;
        case '-nt': { const d1 = await stat(x), d2 = await stat(y); return !!(d1 && d2 && d1.mtime > d2.mtime); }
        case '-ot': { const d1 = await stat(x), d2 = await stat(y); return !!(d1 && d2 && d1.mtime < d2.mtime); }
      }
    }
    return x !== undefined && x !== '';
  };
  const and = async () => { let v = await prim(); while (a[i] === '-a') { i++; const w = await prim(); v = v && w; } return v; };
  const or = async () => { let v = await and(); while (a[i] === '-o') { i++; const w = await and(); v = v || w; } return v; };
  if (!a.length) return 'false';
  return (await or()) ? '' : 'false';
}, `
NAME
     test - set status according to condition

SYNOPSIS
     test expr

DESCRIPTION
     Test evaluates expr and sets an empty status if it is true.
     -e -f -d -r -w -x -s file: exists, plain file, directory,
     readable, writable, executable, non-empty. -A -L -T: append
     only, exclusive, temporary. -z -n string: empty, non-empty.
     s1 = s2, s1 != s2, n1 -eq -ne -lt -le -gt -ge n2, f1 -nt
     -ot f2. ! negates, -a and -o combine, ( ) group.
`);
cmd('read', '[-m] [-n nline]', async function (p) {
  const { f } = P9.arg(p, 'mn:');
  const want = f.n ? +f.n : 1;
  let got = 0, out = '';
  while (got < want) {
    let line = '';
    for (;;) {
      const b = await p.read(0, f.m ? 65536 : 1);
      if (!b.length) { if (line === '' && got === 0) { await p.write(1, out); return 'eof'; } got = want; break; }
      const s = P9.str(b);
      line += s;
      if (s.endsWith('\n')) break;
    }
    out += line; got++;
  }
  await p.write(1, out);
  return '';
}, `
NAME
     read - read a line

SYNOPSIS
     read [ -m ] [ -n nline ]

DESCRIPTION
     Read copies one line (or nline lines) from the standard
     input to the standard output, reading a byte at a time so
     that the rest of the input is left for the next reader. At
     end of file the status is eof.

EXAMPLES
     line=\`{read}
`);
cmd('rev', '[file ...]', async function (p) {
  const out = [];
  for await (const { fd } of p.inputs(p.args.slice(1))) for await (const l of p.lines(fd)) out.push([...l].reverse().join('') + '\n');
  await p.write(1, out.join(''));
  return '';
});
cmd('true', '', async () => '');
cmd('false', '', async () => 'false');

cmd('p', '[-number] [file ...]', async function (p) {
  const a = p.args.slice(1);
  let n = 22;
  if (a[0] && /^-\d+$/.test(a[0])) n = +a.shift().slice(1);
  let cons = -1;
  try { cons = await p.open('/dev/cons', P9.OREAD); } catch (e) { if (e.fatal) throw e; }
  let k = 0;
  for await (const { fd } of p.inputs(a)) {
    for await (const l of p.lines(fd, true)) {
      await p.write(1, l);
      if (++k % n === 0 && cons >= 0) {
        const r = P9.str(await p.read(cons, 256)).trim();
        if (r === 'q') return '';
        if (r.startsWith('!')) { }
      }
    }
  }
  return '';
}, `
NAME
     p - paginate

SYNOPSIS
     p [ -number ] [ file ... ]

DESCRIPTION
     P prints its input a page (22 lines, or number) at a time,
     waiting after each for a line from /dev/cons. A line
     reading q quits.
`);
})();
