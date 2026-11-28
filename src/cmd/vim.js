// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9;
const KF = 0xF000;
const RUNES = {
  [KF | 0x0E]: 'ArrowUp', 0x80: 'ArrowDown', [KF | 0x11]: 'ArrowLeft', [KF | 0x12]: 'ArrowRight',
  [KF | 0x0D]: 'Home', [KF | 0x18]: 'End', [KF | 0x0F]: 'PageUp', [KF | 0x13]: 'PageDown',
  [KF | 0x14]: 'Insert', 0x7F: 'Delete', 0x1B: 'Escape', 0x08: 'Backspace', 0x09: 'Tab', 0x0A: 'Enter', 0x0D: 'Enter',
  [KF | 0x7E]: 'Resize',
};
function keyname(ch) {
  const c = ch.codePointAt(0);
  if (RUNES[c]) return RUNES[c];
  if (c === 3) return 'Escape';
  if (c < 0x20) return 'C-' + String.fromCharCode(c + 0x60);
  return ch;
}
const TL = c => { if (!c) return []; const a = c.split('\n'); if (a[a.length - 1] === '') a.pop(); return a; };

P9.prog('vim', async function vim(p) {
  const args = p.args.slice(1).filter(x => x[0] !== '+' && !(x[0] === '-' && x.length > 1));
  const arg = args[0];
  let text = '', exists = false;
  if (arg) {
    const d = await p.exists(arg);
    if (d && (d.mode & P9.DMDIR)) { await p.eprint('vim: ' + arg + ': Is a directory\n'); return 'is a directory'; }
    if (d) {
      const b = await p.readfile(arg).catch(e => { if (e.fatal) throw e; return null; });
      if (b === null) { await p.eprint('vim: ' + arg + ': cannot read\n'); return 'cannot read'; }
      if (/^#!\/sys\/js/.test(P9.str(b.subarray(0, 16)))) { await p.eprint('vim: ' + arg + ': Cannot edit a binary file\n'); return 'binary'; }
      text = P9.str(b); exists = true;
    }
  }
  const ctl = await p.open('/dev/consctl', P9.OWRITE);
  await p.write(ctl, 'rawon');
  const frame = await p.open('/dev/frame', P9.ORDWR);
  const cons = await p.open('/dev/cons', P9.OREAD);
  const lines = TL(text); if (!lines.length) lines.push('');
  const V = {
    on: true, name: arg || '[No Name]', file: arg || null, lines, r: 0, c: 0, top: 0, left: 0, want: 0, mode: 'n', cmd: '', pend: '', count: '', msg: '',
    dirty: false, undo: [], redo: [], reg: { line: false, t: '' }, nu: false, pat: '', sdir: 1, rows: 20, cols: 80,
  };
  V.msg = arg ? (exists ? '"' + arg + '" ' + lines.length + 'L, ' + P9.utf8(text).length + 'C' : '"' + arg + '" [New]') : '';
  const measure = async () => {
    const s = P9.str(await p.pread(frame, 64, 0)).trim().split(/\s+/);
    V.cols = Math.max(10, +s[0] || 80); V.rows = Math.max(1, (+s[1] || 24) - 2);
  };
  await measure();

  const esc = s => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
  async function render() {
    const S = V, L = S.lines;
    const nuW = S.nu ? String(L.length).length + 1 : 0, cols = S.cols - nuW;
    if (S.r < S.top) S.top = S.r;
    if (S.r >= S.top + S.rows) S.top = S.r - S.rows + 1;
    if (S.c < S.left) S.left = S.c;
    if (S.c >= S.left + cols) S.left = S.c - cols + 1;
    const out = ['clear'];
    for (let i = 0; i < S.rows; i++) {
      const ri = S.top + i;
      if (ri >= L.length) { out.push('line ' + i + ' ~', 'attr ' + i + ' 0 1 tilde'); continue; }
      const pre = S.nu ? String(ri + 1).padStart(nuW - 1) + ' ' : '';
      const vis = L[ri].slice(S.left, S.left + cols);
      out.push('line ' + i + ' ' + esc(pre + vis));
      if (S.nu) out.push('attr ' + i + ' 0 ' + pre.length + ' dim');
      if (ri === S.r) out.push('attr ' + i + ' ' + (pre.length + S.c - S.left) + ' 1 ' + (S.mode === 'i' ? 'bar' : 'rev'));
    }
    const pct = L.length <= S.rows ? 'All' : S.top === 0 ? 'Top' : S.top + S.rows >= L.length ? 'Bot' : Math.floor(S.top * 100 / (L.length - S.rows)) + '%';
    const left = ' ' + S.name + (S.dirty ? ' [+]' : ''), right = (S.r + 1) + ',' + (S.c + 1) + '   ' + pct + ' ';
    const stat = left + ' '.repeat(Math.max(1, S.cols - left.length - right.length)) + right;
    out.push('line ' + S.rows + ' ' + esc(stat), 'attr ' + S.rows + ' 0 ' + stat.length + ' rev row');
    const cl = S.mode === 'c' ? ':' + S.cmd : S.mode === '/' ? (S.sdir > 0 ? '/' : '?') + S.cmd : S.msg || (S.mode === 'i' ? '-- INSERT --' : '');
    out.push('line ' + (S.rows + 1) + ' ' + esc(cl));
    await p.write(frame, out.join('\n') + '\n');
  }

  function snap() { V.undo.push({ lines: V.lines.slice(), r: V.r, c: V.c }); if (V.undo.length > 200) V.undo.shift(); V.redo = []; V.dirty = true; }
  const clampCol = () => { const m = Math.max(0, V.lines[V.r].length - 1); if (V.c > m) V.c = m; if (V.c < 0) V.c = 0; };
  const firstNonBlank = () => { const m = V.lines[V.r].match(/^[ \t]*/)[0].length; V.c = Math.min(m, Math.max(0, V.lines[V.r].length - 1)); };
  const wcls = ch => ch === undefined || /\s/.test(ch) ? 0 : /\w/.test(ch) ? 1 : 2;
  function wordFwd(r, c) {
    const L = V.lines; let k = wcls(L[r][c]);
    if (k) while (c < L[r].length && wcls(L[r][c]) === k) c++;
    for (;;) {
      if (c >= L[r].length) { if (r >= L.length - 1) return [r, L[r].length]; r++; c = 0; if (L[r].length === 0) return [r, 0]; continue; }
      if (wcls(L[r][c]) === 0) { c++; continue; }
      return [r, c];
    }
  }
  function wordBack(r, c) {
    const L = V.lines;
    for (;;) { if (c === 0) { if (r === 0) return [0, 0]; r--; c = L[r].length; if (c === 0) return [r, 0]; continue; } c--; if (wcls(L[r][c]) !== 0) break; }
    const k = wcls(L[r][c]); while (c > 0 && wcls(L[r][c - 1]) === k) c--;
    return [r, c];
  }
  function wordEnd(r, c) {
    const L = V.lines; c++;
    for (;;) { if (c >= L[r].length) { if (r >= L.length - 1) return [r, Math.max(0, L[r].length - 1)]; r++; c = 0; continue; } if (wcls(L[r][c]) === 0) { c++; continue; } break; }
    const k = wcls(L[r][c]); while (c + 1 < L[r].length && wcls(L[r][c + 1]) === k) c++;
    return [r, c];
  }
  const rep = (f, n) => { let q = [V.r, V.c]; for (let i = 0; i < n; i++) q = f(q[0], q[1]); return q; };
  async function vimWrite(file) {
    const target = file || V.file;
    if (!target) { V.msg = 'E32: No file name'; return false; }
    const body = V.lines.length === 1 && V.lines[0] === '' ? '' : V.lines.join('\n') + '\n';
    try { await p.writefile(target, body, 0o664); }
    catch (e) { if (e.fatal) throw e; V.msg = "E212: Can't open file for writing (" + P9.errstr(e) + ')'; return false; }
    if (!V.file) { V.file = target; V.name = file; }
    V.dirty = false;
    V.msg = '"' + (file || V.name) + '" ' + V.lines.length + 'L, ' + P9.utf8(body).length + 'C written';
    return true;
  }
  function vimQuit(force) { if (V.dirty && !force) { V.msg = 'E37: No write since last change (add ! to override)'; return; } V.on = false; }
  function vimSearch(pat, dir) {
    if (!pat) { V.msg = 'E35: No previous regular expression'; return; }
    let re; try { re = new RegExp(pat, 'g'); } catch (e) { V.msg = 'E486: Invalid pattern: ' + pat; return; }
    const L = V.lines, n = L.length;
    for (let off = 0; off <= n; off++) {
      const idx = ((V.r + dir * off) % n + n) % n, line = L[idx];
      const ms = []; let m; re.lastIndex = 0;
      while ((m = re.exec(line))) { ms.push(m.index); if (m[0] === '') re.lastIndex++; }
      let hit = null;
      if (dir > 0) { hit = ms.find(x => off === 0 ? x > V.c : true); if (hit === undefined) hit = null; }
      else { for (let i = ms.length - 1; i >= 0; i--) if (off === 0 ? ms[i] < V.c : true) { hit = ms[i]; break; } }
      if (off === n && hit === null) { hit = ms.find(x => dir > 0 ? x <= V.c : x >= V.c); if (hit === undefined) hit = null; }
      if (hit !== null) { V.r = idx; V.c = hit; V.want = hit; return; }
    }
    V.msg = 'E486: Pattern not found: ' + pat;
  }
  function vimSub(cmd, whole) {
    const d = cmd[1]; if (!d || /[\w\s]/.test(d)) { V.msg = 'E486: Not an editor command: ' + cmd; return; }
    const parts = []; let cur = '';
    for (let i = 2; i < cmd.length; i++) { const ch = cmd[i]; if (ch === '\\' && cmd[i + 1] === d) { cur += d; i++; } else if (ch === d) { parts.push(cur); cur = ''; } else cur += ch; }
    parts.push(cur);
    const pat = parts[0], rp = parts[1] === undefined ? '' : parts[1], fl = parts[2] || '';
    let re; try { re = new RegExp(pat, (fl.includes('g') ? 'g' : '') + (fl.includes('i') ? 'i' : '')); } catch (e) { V.msg = 'E486: Invalid pattern: ' + pat; return; }
    const lo = whole ? 0 : V.r, hi = whole ? V.lines.length - 1 : V.r;
    let cnt = 0; snap();
    for (let i = lo; i <= hi; i++) V.lines[i] = V.lines[i].replace(re, (m, ...g) => { cnt++; return rp.replace(/\\(\d)|\\&|&/g, (x, dg) => x === '&' ? m : x === '\\&' ? '&' : (g[dg - 1] === undefined || typeof g[dg - 1] === 'number' ? '' : g[dg - 1])); });
    if (!cnt) { V.undo.pop(); V.msg = 'E486: Pattern not found: ' + pat; return; }
    V.r = hi; clampCol(); V.msg = cnt + ' substitution' + (cnt > 1 ? 's' : '');
  }
  async function vimEx(cmd) {
    cmd = cmd.trim(); if (!cmd) return;
    let m;
    if (/^\d+$/.test(cmd)) { V.r = Math.min(Math.max(parseInt(cmd, 10), 1), V.lines.length) - 1; firstNonBlank(); return; }
    if (cmd === '$') { V.r = V.lines.length - 1; firstNonBlank(); return; }
    if (/^%s/.test(cmd)) { vimSub(cmd.slice(1), true); return; }
    if (/^s[^\w\s]/.test(cmd)) { vimSub(cmd, false); return; }
    if ((m = cmd.match(/^(w|write)(!)?(?:\s+(\S+))?$/))) { await vimWrite(m[3]); return; }
    if ((m = cmd.match(/^(q|quit)(!)?$/))) { vimQuit(!!m[2]); return; }
    if ((m = cmd.match(/^(wq|x|xit|exit)(!)?(?:\s+(\S+))?$/))) { if (await vimWrite(m[3])) V.on = false; return; }
    if ((m = cmd.match(/^set?\s+(.+)$/))) {
      for (const o of m[1].split(/\s+/)) { if (o === 'nu' || o === 'number') V.nu = true; else if (o === 'nonu' || o === 'nonumber') V.nu = false; else V.msg = 'E518: Unknown option: ' + o; }
      return;
    }
    if (cmd === 'noh' || cmd === 'nohlsearch') return;
    V.msg = 'E492: Not an editor command: ' + cmd;
  }
  function vInsert(k) {
    const S = V, L = S.lines, ln = L[S.r];
    const arrows = () => { S.want = S.c; };
    if (k === 'Escape') { S.mode = 'n'; S.c = Math.max(0, S.c - 1); S.want = S.c; return; }
    if (k === 'Enter') { const ind = ln.match(/^[ \t]*/)[0].slice(0, S.c); L[S.r] = ln.slice(0, S.c); L.splice(S.r + 1, 0, ind + ln.slice(S.c)); S.r++; S.c = ind.length; S.dirty = true; return; }
    if (k === 'Backspace') { if (S.c > 0) { L[S.r] = ln.slice(0, S.c - 1) + ln.slice(S.c); S.c--; } else if (S.r > 0) { const pv = L[S.r - 1]; S.c = pv.length; L[S.r - 1] = pv + ln; L.splice(S.r, 1); S.r--; } S.dirty = true; return; }
    if (k === 'Delete') { if (S.c < ln.length) L[S.r] = ln.slice(0, S.c) + ln.slice(S.c + 1); else if (S.r < L.length - 1) { L[S.r] = ln + L[S.r + 1]; L.splice(S.r + 1, 1); } S.dirty = true; return; }
    if (k === 'ArrowLeft') { S.c = Math.max(0, S.c - 1); arrows(); return; }
    if (k === 'ArrowRight') { S.c = Math.min(ln.length, S.c + 1); arrows(); return; }
    if (k === 'ArrowUp') { if (S.r > 0) { S.r--; S.c = Math.min(S.want, L[S.r].length); } return; }
    if (k === 'ArrowDown') { if (S.r < L.length - 1) { S.r++; S.c = Math.min(S.want, L[S.r].length); } return; }
    if (k === 'Home') { S.c = 0; arrows(); return; }
    if (k === 'End') { S.c = ln.length; arrows(); return; }
    const ch = k === 'Tab' ? '\t' : [...k].length === 1 ? k : null;
    if (ch === null) return;
    L[S.r] = ln.slice(0, S.c) + ch + ln.slice(S.c); S.c += ch.length; S.want = S.c; S.dirty = true;
  }
  async function vCmdline(k) {
    const S = V;
    if (k === 'Escape') { S.mode = 'n'; S.cmd = ''; return; }
    if (k === 'Backspace') { if (S.cmd === '') S.mode = 'n'; else S.cmd = S.cmd.slice(0, -1); return; }
    if (k === 'Enter') { const c = S.cmd, was = S.mode; S.cmd = ''; S.mode = 'n'; if (was === 'c') await vimEx(c); else { if (c) S.pat = c; vimSearch(S.pat, S.sdir); } return; }
    if ([...k].length === 1) S.cmd += k;
  }
  function vOperator(op, k, n) {
    const S = V, L = S.lines;
    if (k === op) {
      const end = Math.min(L.length, S.r + n), del = L.slice(S.r, end);
      S.reg = { line: true, t: del };
      if (op === 'y') { if (del.length > 2) S.msg = del.length + ' lines yanked'; return; }
      snap(); L.splice(S.r, end - S.r);
      if (op === 'c') { L.splice(S.r, 0, ''); S.c = 0; S.mode = 'i'; }
      else { if (!L.length) L.push(''); S.r = Math.min(S.r, L.length - 1); firstNonBlank(); }
      return;
    }
    let key = k;
    if (op === 'c' && k === 'w' && wcls(L[S.r][S.c]) !== 0) key = 'e';
    let tgt = null, incl = false, lw = false;
    switch (key) {
      case 'w': tgt = rep(wordFwd, n); if (tgt[0] !== S.r) tgt = [S.r, L[S.r].length]; break;
      case 'e': tgt = rep(wordEnd, n); incl = true; if (tgt[0] !== S.r) tgt = [S.r, Math.max(0, L[S.r].length - 1)]; break;
      case 'b': tgt = rep(wordBack, n); if (tgt[0] !== S.r) tgt = [S.r, 0]; break;
      case '$': tgt = [S.r, L[S.r].length]; break;
      case '0': tgt = [S.r, 0]; break;
      case '^': tgt = [S.r, L[S.r].match(/^[ \t]*/)[0].length]; break;
      case 'h': tgt = [S.r, Math.max(0, S.c - n)]; break;
      case 'l': tgt = [S.r, Math.min(L[S.r].length, S.c + n)]; break;
      case 'j': tgt = [Math.min(L.length - 1, S.r + n), 0]; lw = true; break;
      case 'k': tgt = [Math.max(0, S.r - n), 0]; lw = true; break;
      case 'G': tgt = [L.length - 1, 0]; lw = true; break;
      default: return;
    }
    if (lw) { const r0 = Math.min(S.r, tgt[0]), r1 = Math.max(S.r, tgt[0]); S.r = r0; S.c = 0; vOperator(op, op, r1 - r0 + 1); return; }
    const a = Math.min(S.c, tgt[1]), b = Math.max(S.c, tgt[1]) + (incl ? 1 : 0);
    S.reg = { line: false, t: L[S.r].slice(a, b) };
    if (op === 'y') { S.c = a; return; }
    snap(); L[S.r] = L[S.r].slice(0, a) + L[S.r].slice(b); S.c = a;
    if (op === 'c') S.mode = 'i'; else clampCol();
  }
  const VERT = new Set(['j', 'k', 'ArrowUp', 'ArrowDown']);
  const clampColUnlessInsert = () => { if (V.mode !== 'i') { clampCol(); V.want = V.c; } };
  function vNormalFix(k) {
    clampCol();
    if (k === '$' || k === 'End') V.want = 1e9;
    else if (!VERT.has(k) && !['C-d', 'C-u', 'C-f', 'C-b', 'PageDown', 'PageUp', 'Enter'].includes(k)) V.want = V.c;
  }
  async function vNormal(k) {
    const S = V, L = S.lines;
    if (k === 'Escape') { S.pend = ''; S.count = ''; return; }
    if (S.pend === 'r') {
      S.pend = '';
      if ([...k].length === 1 && S.c < L[S.r].length) { const n = Math.min(S.count === '' ? 1 : parseInt(S.count, 10), L[S.r].length - S.c); snap(); L[S.r] = L[S.r].slice(0, S.c) + k.repeat(n) + L[S.r].slice(S.c + n); S.c += n - 1; }
      S.count = ''; return;
    }
    if (/^[1-9]$/.test(k) || (k === '0' && S.count !== '')) { S.count += k; return; }
    const had = S.count !== '', n = had ? parseInt(S.count, 10) : 1;
    if (S.pend === 'Z') { S.pend = ''; S.count = ''; if (k === 'Z') { if (await vimWrite(null)) S.on = false; } else if (k === 'Q') vimQuit(true); return; }
    if (S.pend === 'g') { S.pend = ''; S.count = ''; if (k === 'g') { S.r = Math.min(had ? n - 1 : 0, L.length - 1); firstNonBlank(); } return; }
    if (S.pend === 'd' || S.pend === 'y' || S.pend === 'c') { const op = S.pend; S.pend = ''; S.count = ''; vOperator(op, k, n); clampColUnlessInsert(); return; }
    const half = Math.max(1, Math.floor(S.rows / 2));
    const vmove = d => { S.r = Math.min(L.length - 1, Math.max(0, S.r + d)); S.c = Math.min(S.want, Math.max(0, L[S.r].length - 1)); };
    switch (k) {
      case 'h': case 'ArrowLeft': case 'Backspace': S.c = Math.max(0, S.c - n); break;
      case 'l': case 'ArrowRight': case ' ': S.c = Math.min(Math.max(0, L[S.r].length - 1), S.c + n); break;
      case 'j': case 'ArrowDown': case 'Enter': vmove(n); break;
      case 'k': case 'ArrowUp': vmove(-n); break;
      case '0': case 'Home': S.c = 0; break;
      case '^': firstNonBlank(); break;
      case '$': case 'End': S.c = Math.max(0, L[S.r].length - 1); break;
      case 'w': { const q = rep(wordFwd, n); S.r = q[0]; S.c = q[1]; break; }
      case 'b': { const q = rep(wordBack, n); S.r = q[0]; S.c = q[1]; break; }
      case 'e': { const q = rep(wordEnd, n); S.r = q[0]; S.c = q[1]; break; }
      case 'G': S.r = had ? Math.min(n, L.length) - 1 : L.length - 1; firstNonBlank(); break;
      case 'g': S.pend = 'g'; return;
      case 'C-d': vmove(half); break;
      case 'C-u': vmove(-half); break;
      case 'C-f': case 'PageDown': vmove(S.rows - 2); break;
      case 'C-b': case 'PageUp': vmove(-(S.rows - 2)); break;
      case 'C-g': S.msg = '"' + S.name + '"' + (S.dirty ? ' [Modified]' : '') + ' ' + L.length + ' lines'; break;
      case 'i': snap(); S.mode = 'i'; break;
      case 'a': snap(); S.mode = 'i'; S.c = Math.min(S.c + 1, L[S.r].length); break;
      case 'I': snap(); S.mode = 'i'; firstNonBlank(); if (L[S.r].match(/^[ \t]*$/)) S.c = L[S.r].length; break;
      case 'A': snap(); S.mode = 'i'; S.c = L[S.r].length; break;
      case 'o': case 'O': { snap(); const ind = L[S.r].match(/^[ \t]*/)[0]; if (k === 'o') S.r++; L.splice(S.r, 0, ind); S.c = ind.length; S.mode = 'i'; break; }
      case 'x': case 's':
        if (L[S.r].length) { snap(); S.reg = { line: false, t: L[S.r].slice(S.c, S.c + n) }; L[S.r] = L[S.r].slice(0, S.c) + L[S.r].slice(S.c + n); }
        if (k === 's') { if (!S.dirty) snap(); S.mode = 'i'; }
        break;
      case 'X': if (S.c > 0) { snap(); const a = Math.max(0, S.c - n); S.reg = { line: false, t: L[S.r].slice(a, S.c) }; L[S.r] = L[S.r].slice(0, a) + L[S.r].slice(S.c); S.c = a; } break;
      case 'D': case 'C': snap(); S.reg = { line: false, t: L[S.r].slice(S.c) }; L[S.r] = L[S.r].slice(0, S.c); if (k === 'C') S.mode = 'i'; break;
      case 'S': vOperator('c', 'c', n); break;
      case 'd': case 'y': case 'c': S.pend = k; return;
      case 'r': S.pend = 'r'; return;
      case 'Z': S.pend = 'Z'; return;
      case 'p': case 'P': {
        if (!S.reg.t.length && !S.reg.line) break;
        snap();
        if (S.reg.line) { const at = k === 'p' ? S.r + 1 : S.r; for (let i = 0; i < n; i++) L.splice(at, 0, ...S.reg.t); S.r = at; firstNonBlank(); }
        else { const at = k === 'p' && L[S.r].length ? S.c + 1 : S.c; L[S.r] = L[S.r].slice(0, at) + S.reg.t.repeat(n) + L[S.r].slice(at); S.c = at + S.reg.t.length * n - 1; }
        break;
      }
      case 'J': {
        const cnt = Math.max(2, n);
        if (S.r < L.length - 1) {
          snap();
          for (let i = 1; i < cnt && S.r < L.length - 1; i++) { const nx = L.splice(S.r + 1, 1)[0].replace(/^\s+/, ''); const cur = L[S.r].replace(/\s+$/, ''); S.c = cur.length; L[S.r] = cur + (cur && nx ? ' ' : '') + nx; }
        }
        break;
      }
      case '~': {
        if (L[S.r].length) { snap(); const seg = L[S.r].slice(S.c, S.c + n); L[S.r] = L[S.r].slice(0, S.c) + seg.replace(/./g, ch => ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()) + L[S.r].slice(S.c + n); S.c = Math.min(S.c + n, L[S.r].length - 1); }
        break;
      }
      case 'u': { const u = S.undo.pop(); if (!u) { S.msg = 'Already at oldest change'; break; } S.redo.push({ lines: S.lines.slice(), r: S.r, c: S.c }); S.lines = u.lines; S.r = u.r; S.c = u.c; S.dirty = true; break; }
      case 'C-r': { const u = S.redo.pop(); if (!u) { S.msg = 'Already at newest change'; break; } S.undo.push({ lines: S.lines.slice(), r: S.r, c: S.c }); S.lines = u.lines; S.r = u.r; S.c = u.c; S.dirty = true; break; }
      case ':': S.mode = 'c'; S.cmd = ''; break;
      case '/': S.mode = '/'; S.sdir = 1; S.cmd = ''; break;
      case '?': S.mode = '/'; S.sdir = -1; S.cmd = ''; break;
      case 'n': vimSearch(S.pat, S.sdir); break;
      case 'N': vimSearch(S.pat, -S.sdir); break;
      default: S.count = ''; return;
    }
    S.count = '';
    if (S.mode !== 'i') vNormalFix(k);
  }
  async function feed(k) {
    if (k === 'Resize') { await measure(); return; }
    V.msg = '';
    if (V.mode === 'i') vInsert(k);
    else if (V.mode === 'c' || V.mode === '/') await vCmdline(k);
    else await vNormal(k);
  }

  try {
    await render();
    const dec = new P9.Utf8Stream();
    while (V.on) {
      const b = await p.read(cons, 256);
      if (!b.length) break;
      for (const ch of dec.push(b)) {
        if (!V.on) break;
        await feed(keyname(ch));
      }
      if (V.on) await render();
    }
  } finally {
    await p.close(frame).catch(() => { });
    await p.close(cons).catch(() => { });
    await p.close(ctl).catch(() => { });
  }
  return '';
}, `
NAME
     vim, vi - modal text editor

SYNOPSIS
     vim [ file ]

DESCRIPTION
     A small vi. It is an ordinary program: it turns on raw
     mode by writing rawon to /dev/consctl, reads keys (Plan 9
     runes for arrows and the like) from /dev/cons and draws
     the screen through /dev/frame (see frame(3)).

     NORMAL: h j k l w b e 0 ^ $ gg G, i a I A o O, x X D C s S
     r J ~, dd yy cc dw d$ cw, p P, u Ctrl-r, / ? n N, counts,
     Ctrl-d Ctrl-u Ctrl-f Ctrl-b, ZZ ZQ. Ctrl-C is Escape.
     EX: :w [file] :q :wq :x :q! :N :$ :s/a/b/g :%s/a/b/g
     :set nu.

SEE ALSO
     frame(3), cons(3), sam(1)
`);
P9.progs.vi = P9.progs.vim;
})();
