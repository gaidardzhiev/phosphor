// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

function parse(src) {
  let i = 0;
  const cmds = [], stack = [], labels = {};
  const fail = m => { throw err('sed: ' + m + ' at ' + JSON.stringify(src.slice(Math.max(0, i - 10), i + 10))); };
  const ws = () => { while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++; };
  const delimited = d => {
    let s = '';
    for (;;) {
      if (i >= src.length || src[i] === '\n') fail('unterminated ' + d + d);
      const c = src[i++];
      if (c === d) return s;
      if (c === '\\' && i < src.length) {
        const n = src[i++];
        s += n === d && d !== '\\' ? n : n === 'n' ? '\\n' : '\\' + n;
        continue;
      }
      s += c;
    }
  };
  let lastre = null;
  const regex = s => {
    if (s === '') { if (!lastre) fail('no previous regular expression'); return lastre; }
    return (lastre = new P9.Regexp(s));
  };
  const addr = () => {
    ws();
    const c = src[i];
    if (c >= '0' && c <= '9') { let n = ''; while (src[i] >= '0' && src[i] <= '9') n += src[i++]; return { line: +n }; }
    if (c === '$') { i++; return { last: true }; }
    if (c === '/' || c === '\\') {
      i++;
      const d = c === '\\' ? src[i++] : '/';
      return { re: regex(delimited(d)) };
    }
    return null;
  };
  const text = () => {
    ws();
    if (src[i] === '\\') { i++; if (src[i] === '\n') i++; }
    let s = '';
    while (i < src.length && src[i] !== '\n') {
      if (src[i] === '\\' && i + 1 < src.length) { i++; s += src[i++]; continue; }
      s += src[i++];
    }
    return s;
  };
  const word = () => { ws(); let s = ''; while (i < src.length && !/[\n;}]/.test(src[i])) s += src[i++]; return s.trim(); };
  while (i < src.length) {
    while (i < src.length && /[\s;]/.test(src[i])) i++;
    if (i >= src.length) break;
    const c = { a1: addr(), a2: null, neg: false };
    if (c.a1) { ws(); if (src[i] === ',') { i++; c.a2 = addr(); if (!c.a2) fail('bad address'); } }
    ws();
    if (src[i] === '!') { c.neg = true; i++; ws(); }
    c.op = src[i++];
    switch (c.op) {
      case '{': stack.push(cmds.length); cmds.push(c); continue;
      case '}': {
        if (c.a1) fail('} takes no address');
        if (!stack.length) fail('unmatched }');
        cmds[stack.pop()].end = cmds.length;
        continue;
      }
      case 's': {
        const d = src[i++];
        if (!d || d === '\n' || d === '\\') fail('bad delimiter');
        c.re = regex(delimited(d));
        c.rep = delimited(d);
        c.g = false; c.p = false; c.nth = 1;
        for (;;) {
          const f = src[i];
          if (f === 'g') { c.g = true; i++; }
          else if (f === 'p') { c.p = true; i++; }
          else if (f >= '0' && f <= '9') { let n = ''; while (src[i] >= '0' && src[i] <= '9') n += src[i++]; c.nth = +n; }
          else if (f === 'w') { i++; c.w = word(); break; }
          else break;
        }
        break;
      }
      case 'y': {
        const d = src[i++];
        const a = [...delimited(d).replace(/\\n/g, '\n')], b = [...delimited(d).replace(/\\n/g, '\n')];
        if (a.length !== b.length) fail('y strings differ in length');
        c.map = new Map(a.map((x, k) => [x, b[k]]));
        break;
      }
      case 'a': case 'i': case 'c': c.text = text(); break;
      case ':': { const l = word(); if (!l) fail('missing label'); labels[l] = cmds.length; continue; }
      case 'b': case 't': c.label = word(); break;
      case 'r': case 'w': c.file = word(); if (!c.file) fail('missing file name'); break;
      case 'd': case 'D': case 'p': case 'P': case 'n': case 'N': case 'q': case '=':
      case 'h': case 'H': case 'g': case 'G': case 'x': case 'l': break;
      default: fail('unknown command ' + JSON.stringify(c.op));
    }
    cmds.push(c);
  }
  if (stack.length) fail('unmatched {');
  for (const c of cmds) if ((c.op === 'b' || c.op === 't') && c.label && labels[c.label] === undefined) throw err('sed: undefined label ' + c.label);
  return { cmds, labels };
}

P9.cmd('sed', '[-n] [-e script] [-f sfile] [script] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'ne:+f:+');
  let src = (f.e || []).join('\n');
  for (const sf of f.f || []) src += (src ? '\n' : '') + P9.str(await p.readfile(sf));
  let files = args;
  if (!f.e && !f.f) { if (!files.length) throw usage(); src = files[0]; files = files.slice(1); }
  let prog;
  try { prog = parse(src); } catch (e) { await p.sysfatal(P9.errstr(e).replace(/^sed: /, '')); }
  const { cmds, labels } = prog;

  const gen = (async function* () { for await (const { fd } of p.inputs(files)) for await (const l of p.lines(fd)) yield l; })();
  let ahead = await gen.next();
  const next = async () => { if (ahead.done) return null; const l = ahead.value; ahead = await gen.next(); return l; };
  const islast = () => ahead.done;

  const out = [];
  let outn = 0;
  const emit = async s => { out.push(s); outn += s.length; if (outn > 65536) await flush(); };
  const flush = async () => { if (out.length) { await p.write(1, out.join('')); out.length = 0; outn = 0; } };
  const wfiles = new Map();
  const wfile = async name => {
    if (!wfiles.has(name)) wfiles.set(name, await p.create(name, P9.OWRITE, 0o664));
    return wfiles.get(name);
  };
  for (const c of cmds) if (c.w) await wfile(c.w); else if (c.op === 'w') await wfile(c.file);

  let ps = '', hs = '', lineno = 0, quit = false, subst = false;
  const inrange = new Map();
  const match1 = a => a.line !== undefined ? lineno === a.line : a.last ? islast() : a.re.test(ps);
  const selected = c => {
    if (!c.a1) return true;
    let hit;
    if (!c.a2) hit = match1(c.a1);
    else if (inrange.get(c)) {
      if (c.a2.line !== undefined ? lineno >= c.a2.line : match1(c.a2)) inrange.set(c, false);
      hit = true;
    } else if (match1(c.a1)) {
      hit = true;
      if (!(c.a2.line !== undefined && c.a2.line <= lineno)) inrange.set(c, true);
    } else hit = false;
    return hit !== c.neg;
  };
  let append = [];
  const endcycle = async (print) => {
    if (print && !f.n) await emit(ps + '\n');
    for (const a of append) await emit(a);
    append = [];
  };
  let line;
  cycle: while ((line = await next()) !== null) {
    lineno++; ps = line; subst = false;
    let pc = 0, restart = false;
    while (pc < cmds.length) {
      await p.yield();
      const c = cmds[pc];
      if (c.op === '{') { pc = selected(c) ? pc + 1 : c.end; continue; }
      if (!selected(c)) { pc++; continue; }
      switch (c.op) {
        case 's': {
          let k = 0, n = 0, res = '', hit = false;
          while (k <= ps.length) {
            const m = c.re.exec(ps, k);
            if (!m) break;
            n++;
            if (n >= c.nth && (c.g || n === c.nth)) { res += ps.slice(k, m[0]) + P9.regsub(c.rep, ps, m); hit = true; }
            else res += ps.slice(k, m[1]);
            if (m[1] === m[0]) { if (m[0] < ps.length) res += ps[m[0]]; k = m[0] + 1; }
            else k = m[1];
            if (!c.g && n >= c.nth) break;
          }
          if (hit) {
            if (k <= ps.length) res += ps.slice(k);
            ps = res; subst = true;
            if (c.p) await emit(ps + '\n');
            if (c.w) await p.write(await wfile(c.w), P9.utf8(ps + '\n'));
          }
          break;
        }
        case 'y': ps = [...ps].map(x => c.map.has(x) ? c.map.get(x) : x).join(''); break;
        case 'd': await endcycle(false); continue cycle;
        case 'D': {
          const nl = ps.indexOf('\n');
          if (nl < 0) { await endcycle(false); continue cycle; }
          ps = ps.slice(nl + 1); for (const a of append) await emit(a); append = [];
          pc = 0; restart = true; continue;
        }
        case 'p': await emit(ps + '\n'); break;
        case 'P': await emit(ps.split('\n')[0] + '\n'); break;
        case 'n': {
          if (!f.n) await emit(ps + '\n');
          const l = await next();
          if (l === null) { quit = true; ps = null; break; }
          lineno++; ps = l; break;
        }
        case 'N': {
          const l = await next();
          if (l === null) { await endcycle(true); quit = true; ps = null; break; }
          lineno++; ps += '\n' + l; break;
        }
        case 'a': append.push(c.text + '\n'); break;
        case 'i': await emit(c.text + '\n'); break;
        case 'c': {
          if (!c.a2 || !inrange.get(c)) await emit(c.text + '\n');
          await endcycle(false); continue cycle;
        }
        case '=': await emit(lineno + '\n'); break;
        case 'l': await emit(ps.replace(/[\\\x00-\x1f\x7f]/g, ch => ch === '\\' ? '\\\\' : ch === '\n' ? '\\n' : ch === '\t' ? '\\t' : '\\' + ch.charCodeAt(0).toString(8).padStart(3, '0')) + '$\n'); break;
        case 'q': quit = true; break;
        case 'h': hs = ps; break;
        case 'H': hs += '\n' + ps; break;
        case 'g': ps = hs; break;
        case 'G': ps += '\n' + hs; break;
        case 'x': [ps, hs] = [hs, ps]; break;
        case 'r': try { append.push(P9.str(await p.readfile(c.file))); } catch (e) { if (e.fatal) throw e; } break;
        case 'w': await p.write(await wfile(c.file), P9.utf8(ps + '\n')); break;
        case 'b': pc = c.label ? labels[c.label] : cmds.length; continue;
        case 't': if (subst) { subst = false; pc = c.label ? labels[c.label] : cmds.length; continue; } break;
      }
      if (quit) break;
      pc++;
    }
    void restart;
    if (ps !== null) await endcycle(true);
    if (quit) break;
  }
  await flush();
  for (const fd of wfiles.values()) await p.close(fd);
  return p.failed ? 'open' : '';
}, `
NAME
     sed - stream editor

SYNOPSIS
     sed [ -n ] [ -e script ] [ -f sfile ] [ script ] [ file ... ]

DESCRIPTION
     Sed copies the files (or standard input) to standard output,
     editing each line by the script: commands separated by
     newlines or semicolons, each with up to two addresses.

     Addresses: a line number, $ (the last line), /regexp/ or
     \\cregexpc (see regexp(6); an empty regexp is the previous
     one). Two addresses select from a line matching the first
     to the next matching the second. ! after the addresses
     selects the other lines.

          s/re/rep/flags  substitute: & is the match, \\1..\\9 its
                          parts; flags g (all), n (the nth), p
                          (print), w file
          y/abc/xyz/      transliterate
          d D p P         delete, delete first line, print, print
                          first line
          n N             next line, append next line
          a\\ i\\ c\\ text   append, insert, change (text may
                          follow on the same line)
          = l q           line number, list, quit
          h H g G x       hold space: copy, append, get, get
                          appended, exchange
          r file  w file  read file after the line, write the line
          { ... }         group
          :label b t      label, branch, branch if substituted

     -n prints only what p and friends print.

EXAMPLES
          sed 's/colour/color/g' notes
          sed -n '/^BUGS/,/^SEE/p' /sys/man/1/sed
          sed '$!N; s/\\n/ /' pairs

SEE ALSO
     ed(1), sam(1), regexp(6)
`);
})();
