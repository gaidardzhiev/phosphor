// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;

P9.cmd('ed', '[-] [-p prompt] [file]', async function (p) {
  const { f, args } = P9.arg(p, 'sp:');
  const quiet = f.s || p.args.includes('-');
  let buf = [], dot = 0, fname = args.filter(a => a !== '-')[0] || '', dirty = false, lasterr = '', helpmode = false;
  let lastre = null, lastrep = null, undo = null;
  const marks = {};
  const prompt = f.p || '';
  const out = s => p.write(1, s);
  const fail = m => { throw err(m); };
  const input = p.lines(0);
  const readline = async () => { const r = await input.next(); return r.done ? null : r.value; };

  const load = async (name) => {
    const t = P9.str(await p.readfile(name));
    if (!quiet) await out(P9.utf8(t).length + '\n');
    return P9.splitlines(t);
  };
  if (fname) {
    try { buf = await load(fname); dot = buf.length; }
    catch (e) { if (e.fatal) throw e; await out('?' + fname + '\n'); }
  }
  const save = () => { undo = { buf: buf.slice(), dot }; };

  let cmd = '', ci = 0;
  const ws = () => { while (cmd[ci] === ' ') ci++; };
  const regex = d => {
    let s = '';
    while (ci < cmd.length && cmd[ci] !== d) {
      if (cmd[ci] === '\\' && ci + 1 < cmd.length) { s += cmd[ci + 1] === d ? d : '\\' + cmd[ci + 1]; ci += 2; continue; }
      s += cmd[ci++];
    }
    if (cmd[ci] === d) ci++;
    if (s === '') { if (!lastre) fail('no previous regular expression'); return lastre; }
    return (lastre = new P9.Regexp(s));
  };
  const search = (re, fwd) => {
    const n = buf.length;
    for (let k = 1; k <= n; k++) {
      const l = fwd ? (dot + k - 1) % n + 1 : ((dot - k - 1) % n + n) % n + 1;
      if (re.test(buf[l - 1])) return l;
    }
    fail('no match');
  };
  const num = () => { let s = ''; while (cmd[ci] >= '0' && cmd[ci] <= '9') s += cmd[ci++]; return s; };
  const addr1 = () => {
    ws();
    let a = null;
    const c = cmd[ci];
    if (c === '.') { ci++; a = dot; }
    else if (c === '$') { ci++; a = buf.length; }
    else if (c >= '0' && c <= '9') a = +num();
    else if (c === "'") { ci++; const m = cmd[ci++]; if (marks[m] === undefined) fail('no mark ' + m); a = marks[m]; }
    else if (c === '/' || c === '?') { ci++; a = search(regex(c), c === '/'); }
    for (;;) {
      ws();
      const o = cmd[ci];
      if (o === '+' || o === '-' || o === '^') {
        ci++;
        const n = num();
        a = (a === null ? dot : a) + (o === '+' ? 1 : -1) * (n === '' ? 1 : +n);
      } else if (o >= '0' && o <= '9' && a !== null) a += +num();
      else break;
    }
    return a;
  };
  const addrs = () => {
    let a1 = addr1(), a2 = null, n = a1 === null ? 0 : 1;
    ws();
    while (cmd[ci] === ',' || cmd[ci] === ';') {
      const sep = cmd[ci++];
      if (a1 === null) a1 = sep === ',' ? 1 : dot;
      if (sep === ';') dot = a1;
      a2 = addr1();
      if (a2 === null) a2 = buf.length;
      n = 2;
      ws();
      if (cmd[ci] === ',' || cmd[ci] === ';') { a1 = a2; a2 = null; }
    }
    if (n === 2) return { n, a1, a2 };
    return { n, a1, a2: a1 };
  };
  const check = (a, zero) => { if (a === null || a < (zero ? 0 : 1) || a > buf.length) fail('address out of range'); return a; };

  const text = async () => {
    const lines = [];
    for (;;) {
      const l = await readline();
      if (l === null || l === '.') return lines;
      lines.push(l);
    }
  };
  const list = l => l.replace(/[\\\x00-\x1f\x7f]/g, ch => ch === '\\' ? '\\\\' : ch === '\t' ? '\\t' : '\\' + ch.charCodeAt(0).toString(8).padStart(3, '0')) + '$';
  const show = async (a1, a2, how) => {
    let s = '';
    for (let k = a1; k <= a2; k++) s += (how === 'n' ? k + '\t' : '') + (how === 'l' ? list(buf[k - 1]) : buf[k - 1]) + '\n';
    await out(s);
    dot = a2;
  };
  const subst = (a1, a2, rest) => {
    let re, rep, g = false, nth = 1, pr = '';
    if (rest === '' && lastrep) ({ re, rep } = lastrep);
    else {
      const d = rest[0];
      cmd = rest; ci = 1;
      re = regex(d);
      rep = '';
      while (ci < cmd.length && cmd[ci] !== d) { if (cmd[ci] === '\\' && cmd[ci + 1] === d) { rep += d; ci += 2; continue; } rep += cmd[ci++]; }
      if (cmd[ci] === d) ci++;
      if (rep === '%' && lastrep) rep = lastrep.rep;
      lastrep = { re, rep };
      for (; ci < cmd.length; ci++) {
        const c = cmd[ci];
        if (c === 'g') g = true; else if (c >= '1' && c <= '9') nth = +c; else if ('pnl'.includes(c)) pr = c;
      }
    }
    let any = false;
    for (let k = a1; k <= a2; k++) {
      const s = buf[k - 1];
      let i = 0, n = 0, res = '', hit = false;
      while (i <= s.length) {
        const m = re.exec(s, i);
        if (!m) break;
        n++;
        if (n >= nth && (g || n === nth)) { res += s.slice(i, m[0]) + P9.regsub(rep, s, m); hit = true; }
        else res += s.slice(i, m[1]);
        if (m[1] === m[0]) { if (m[0] < s.length) res += s[m[0]]; i = m[0] + 1; } else i = m[1];
        if (!g && n >= nth) break;
      }
      if (hit) {
        if (i <= s.length) res += s.slice(i);
        const parts = res.split('\n');
        buf.splice(k - 1, 1, ...parts);
        k += parts.length - 1; a2 += parts.length - 1;
        dot = k; any = true;
      }
    }
    if (!any) fail('no match');
    return pr;
  };

  const run = async (line, inglobal) => {
    cmd = line; ci = 0;
    let { n, a1, a2 } = addrs();
    ws();
    const c = cmd[ci++] || '';
    const rest = cmd.slice(ci);
    const def = () => { if (n === 0) { a1 = a2 = dot; } };
    switch (c) {
      case '': {
        if (n === 0) { a1 = a2 = dot + 1; }
        check(a2); await show(a2, a2, 'p'); return;
      }
      case 'p': case 'n': case 'l': def(); check(a1); check(a2); await show(a1, a2, c); return;
      case '=': await out((n ? check(a2, true) : buf.length) + '\n'); return;
      case 'a': case 'i': case 'c': {
        def();
        if (c === 'c') { check(a1); check(a2); } else check(a2, true);
        if (inglobal) fail('a, i and c are not allowed in g');
        save();
        const t = await text();
        if (c === 'a') { buf.splice(a2, 0, ...t); dot = a2 + t.length; }
        else if (c === 'i') { const at = Math.max(a2 - 1, 0); buf.splice(at, 0, ...t); dot = at + t.length; }
        else { buf.splice(a1 - 1, a2 - a1 + 1, ...t); dot = t.length ? a1 - 1 + t.length : Math.min(a1, buf.length); if (!t.length && a1 > buf.length) dot = buf.length; }
        dirty = true; return;
      }
      case 'd': def(); check(a1); check(a2); save(); buf.splice(a1 - 1, a2 - a1 + 1); dot = Math.min(a1, buf.length); dirty = true; return;
      case 'j': {
        if (n === 0) { a1 = dot; a2 = dot + 1; } else if (n === 1) return;
        check(a1); check(a2); save();
        buf.splice(a1 - 1, a2 - a1 + 1, buf.slice(a1 - 1, a2).join('')); dot = a1; dirty = true; return;
      }
      case 'm': case 't': {
        def(); check(a1); check(a2);
        cmd = rest; ci = 0;
        const to = check(addr1() ?? dot, true);
        if (c === 'm' && to >= a1 - 1 && to < a2) { if (to === a2 - 1 || to === a1 - 1) { dot = a2; return; } fail('destination in range'); }
        save();
        const moved = buf.slice(a1 - 1, a2);
        if (c === 'm') {
          buf.splice(a1 - 1, moved.length);
          const at = to > a2 ? to - moved.length : to;
          buf.splice(at, 0, ...moved); dot = at + moved.length;
        } else { buf.splice(to, 0, ...moved); dot = to + moved.length; }
        dirty = true; return;
      }
      case 'k': { def(); check(a2); const m = rest.trim(); if (!/^[a-z]$/.test(m)) fail('bad mark'); marks[m] = a2; return; }
      case 's': {
        def(); check(a1); check(a2); save();
        const pr = subst(a1, a2, rest);
        dirty = true;
        if (pr) await show(dot, dot, pr);
        return;
      }
      case 'g': case 'v': case 'G': case 'V': {
        if (inglobal) fail('g inside g');
        if (n === 0) { a1 = 1; a2 = buf.length; }
        if (buf.length) { check(a1); check(a2); }
        const d = cmd[ci++];
        const re = regex(d);
        let list = cmd.slice(ci);
        while (list.endsWith('\\')) { const l = await readline(); if (l === null) break; list = list.slice(0, -1) + '\n' + l; }
        if (list.trim() === '') list = 'p';
        const want = c === 'g' || c === 'G';
        save();
        const saved = undo;
        buf = buf.map(l => new String(l));
        const hits = [];
        for (let k = a1; k <= a2; k++) if (re.test(buf[k - 1]) === want) hits.push(buf[k - 1]);
        try {
          for (const h of hits) {
            await p.yield();
            const k = buf.indexOf(h);
            if (k < 0) continue;
            dot = k + 1;
            for (const sub of list.split('\n')) await run(sub, true);
          }
        } finally {
          buf = buf.map(l => String(l));
          undo = saved;
        }
        return;
      }
      case 'u': {
        if (!undo) fail('nothing to undo');
        const u = { buf: buf.slice(), dot };
        buf = undo.buf; dot = undo.dot; undo = u; dirty = true; return;
      }
      case 'e': case 'E': case 'r': {
        const name = rest.trim() || fname;
        if (!name) fail('no file name');
        if (c === 'e' && dirty) { dirty = false; fail('buffer modified; e again discards it'); }
        let t;
        try { t = await load(name); } catch (e) { if (e.fatal) throw e; fail(name + ': ' + P9.errstr(e)); }
        if (c === 'r') { save(); const at = n ? check(a2, true) : buf.length; buf.splice(at, 0, ...t); dot = at + t.length; dirty = true; }
        else { buf = t; dot = buf.length; dirty = false; undo = null; if (!fname || c !== 'r') fname = name; }
        if (!fname) fname = name;
        return;
      }
      case 'f': if (rest.trim()) fname = rest.trim(); await out(fname + '\n'); return;
      case 'w': case 'W': {
        let q = false, r = rest;
        if (r[0] === 'q') { q = true; r = r.slice(1); }
        const name = r.trim() || fname;
        if (!name) fail('no file name');
        if (n === 0) { a1 = 1; a2 = buf.length; }
        const lines = buf.slice(a1 - 1, a2);
        const data = P9.utf8(lines.length ? lines.join('\n') + '\n' : '');
        let fd;
        if (c === 'W') { try { fd = await p.open(name, P9.OWRITE); await p.seek(fd, 0, 2); } catch (e) { if (e.fatal) throw e; fd = await p.create(name, P9.OWRITE, 0o664); } }
        else fd = await p.create(name, P9.OWRITE, 0o664);
        try { if (data.length) await p.write(fd, data); } finally { await p.close(fd); }
        if (!fname) fname = name;
        if (n === 0 || (a1 === 1 && a2 === buf.length)) dirty = false;
        if (!quiet) await out(data.length + '\n');
        if (q) throw { edquit: true };
        return;
      }
      case 'q': case 'Q':
        if (c === 'q' && dirty) { dirty = false; fail('buffer modified; q again quits'); }
        throw { edquit: true };
      case 'h': if (lasterr) await out(lasterr + '\n'); return;
      case 'H': helpmode = !helpmode; if (helpmode && lasterr) await out(lasterr + '\n'); return;
      case '!': {
        await p.flush();
        const pid = await p.rfork(P9.RFPROC | P9.RFFDG, async cp => { await cp.exec('/bin/rc', ['rc', '-c', rest]); });
        void pid;
        await p.wait();
        await out('!\n');
        return;
      }
    }
    fail('unknown command ' + c);
  };

  for (;;) {
    if (prompt) { await out(prompt); await p.flush(); }
    const line = await readline();
    if (line === null) break;
    try { await run(line, false); }
    catch (e) {
      if (e && e.edquit) break;
      if (e && e.fatal) throw e;
      lasterr = P9.errstr(e);
      await out('?' + (helpmode ? '\n' + lasterr : '') + '\n');
    }
  }
  return '';
}, `
NAME
     ed - text editor

SYNOPSIS
     ed [ - ] [ -p prompt ] [ file ]

DESCRIPTION
     Ed edits a copy of file in a buffer, by commands read from
     standard input. It answers errors with ?; h explains the
     last, H explains every one from then on. - suppresses the
     byte counts of e, r and w.

     Addresses: . (the current line), $, n, 'x (a mark),
     /regexp/ and ?regexp? (the next or previous matching line,
     wrapping; see regexp(6)), each followed by +n or -n; a1,a2
     or a1;a2 (which sets . to a1 first); , is 1,$ and ; is .,$.

          (.)a  (.)i  (.,.)c     append, insert, change: text
                                 follows, ended by a line .
          (.,.)d (.,.)p (.,.)n (.,.)l   delete, print, numbered,
                                 listed
          (.,.)s/re/rep/[g n p]  substitute; & and \\1..\\9 in rep
          (.,.)m a  (.,.)t a     move, copy after a
          (.,.+1)j               join
          (.)kx                  mark the line x
          (1,$)g/re/cmds  (1,$)v/re/cmds   run cmds on each line
                                 that matches, or does not
          u                      undo the last change
          e file  r file  w file  W file  f file
                                 edit, read, write, append, name
          q  Q  wq               quit (q twice if modified)
          =  !cmd                line count, run cmd with rc

SEE ALSO
     sam(1), sed(1), regexp(6)
`);
})();
