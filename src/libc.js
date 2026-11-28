// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;
const Proc = K.Proc.prototype;

P9.arg = function (p, spec, usage) {
  const f = {}, a = p.args.slice(1);
  let i = 0;
  for (; i < a.length; i++) {
    const s = a[i];
    if (s === '--') { i++; break; }
    if (s.length < 2 || s[0] !== '-' || /^-\d/.test(s) && !spec.includes('0')) break;
    for (let j = 1; j < s.length; j++) {
      const c = s[j], k = spec.indexOf(c);
      if (k < 0) { const e = new P9.P9Error('usage'); e.usage = usage || ''; e.flag = c; throw e; }
      if (spec[k + 1] === ':') {
        let v = s.slice(j + 1);
        if (v === '') { v = a[++i]; if (v === undefined) { const e = new P9.P9Error('usage'); e.usage = usage || ''; throw e; } }
        if (spec[k + 2] === '+') (f[c] = f[c] || []).push(v); else f[c] = v;
        break;
      }
      f[c] = true;
    }
  }
  return { f, args: a.slice(i) };
};
P9.cmd = function (name, usage, fn, man) {
  P9.prog(name, async function (p) {
    try { return await fn(p); }
    catch (e) {
      if (e && e.message === 'usage' && e instanceof P9.P9Error && e.usage !== undefined) {
        await p.eprint('usage: ' + name + (usage ? ' ' + usage : '') + '\n');
        return 'usage';
      }
      throw e;
    }
  }, man);
  P9.progs[name].usage = usage;
};

Proc.sysfatal = async function (msg) {
  await this.eprint(this.args[0].replace(/.*\//, '') + ': ' + msg + '\n');
  this.exits(msg);
};
Proc.warn = function (msg) { return this.eprint(this.args[0].replace(/.*\//, '') + ': ' + msg + '\n'); };
Proc.readall = async function (fd) {
  const bufs = []; let n = 0;
  for (;;) {
    const b = await this.read(fd, 65536);
    if (!b.length) break;
    bufs.push(b); n += b.length;
    if (n > 256 * 1048576) throw err('file too large');
  }
  return P9.concat(bufs, n);
};
Proc.readfile = async function (path) {
  const fd = await this.open(path, P9.OREAD);
  try { return await this.readall(fd); } finally { await this.close(fd); }
};
Proc.readstr = async function (path) { return P9.str(await this.readfile(path)); };
Proc.writefile = async function (path, data, perm) {
  const fd = await this.create(path, P9.OWRITE, perm === undefined ? 0o666 : perm);
  try { const b = P9.utf8(data); if (b.length) await this.write(fd, b); } finally { await this.close(fd); }
};
Proc.writeto = async function (path, data) {
  const fd = await this.open(path, P9.OWRITE);
  try { await this.write(fd, P9.utf8(data)); } finally { await this.close(fd); }
};
Proc.dirreadall = async function (fd) {
  const out = [];
  for (;;) {
    const b = await this.read(fd, 65536);
    if (!b.length) break;
    for (const d of P9.unpackdirs(b)) out.push(d);
  }
  return out;
};
Proc.ls = async function (path) {
  const fd = await this.open(path, P9.OREAD);
  try { return await this.dirreadall(fd); } finally { await this.close(fd); }
};
Proc.getenv = async function (name) {
  try { const s = P9.str(await this.readfile('/env/' + name)); return s.replace(/\0$/, '').split('\0').join(' '); }
  catch (e) { if (e.fatal) throw e; return null; }
};
Proc.putenv = async function (name, val) { await this.writefile('/env/' + name, val); };
Proc.exists = async function (path) { try { return await this.stat(path); } catch (e) { if (e.fatal) throw e; return null; } };
Proc.lines = async function* (fd, keepnl) {
  const dec = new P9.Utf8Stream();
  let rest = '';
  for (;;) {
    const b = await this.read(fd, 65536);
    if (!b.length) break;
    const s = rest + dec.push(b);
    const parts = s.split('\n');
    rest = parts.pop();
    for (const l of parts) yield keepnl ? l + '\n' : l;
  }
  rest += dec.end();
  if (rest !== '') yield rest;
};
Proc.inputs = async function* (files) {
  if (!files.length) { yield { name: '', fd: 0 }; return; }
  for (const f of files) {
    let fd;
    try { fd = await this.open(f, P9.OREAD); }
    catch (e) { if (e.fatal) throw e; await this.warn("can't open " + f + ': ' + P9.errstr(e)); this.failed = (this.failed || 0) + 1; continue; }
    try { yield { name: f, fd }; } finally { await this.close(fd); }
  }
};
Proc.readtext = async function (fd) { return P9.str(await this.readall(fd)); };
P9.splitlines = s => { if (s === '') return []; const a = s.split('\n'); if (a[a.length - 1] === '') a.pop(); return a; };

Proc.consolecmd = async function (path, cmd) {
  const fd = await this.open(path, P9.ORDWR);
  try { await this.write(fd, cmd + '\n'); return P9.str(await this.read(fd, 65536)); }
  finally { await this.close(fd); }
};
Proc.postnote = async function (pid, note, group) {
  await this.writeto('/proc/' + pid + '/' + (group ? 'notepg' : 'note'), note);
};
P9.fmtsize = function (n) {
  const u = ['', 'K', 'M', 'G', 'T']; let i = 0, v = n;
  while (v >= 1024 && i < 4) { v /= 1024; i++; }
  return (i && v < 10 ? v.toFixed(1) : Math.round(v)) + u[i];
};
})();
