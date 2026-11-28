// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9 = window.P9 || {};
P9.tload = performance.now();

P9.NAME = 'phosphor';
P9.VERSION = '1.0';
P9.USER = 'glenda';

const enc = new TextEncoder(), dec = new TextDecoder('utf-8');
const EMPTY = new Uint8Array(0);
P9.EMPTY = EMPTY;
P9.utf8 = s => typeof s === 'string' ? enc.encode(s) : s instanceof Uint8Array ? s : enc.encode(String(s));
P9.str = b => b == null ? '' : typeof b === 'string' ? b : dec.decode(b);
P9.concat = function (list, total) {
  if (list.length === 1) return list[0];
  if (total === undefined) { total = 0; for (const b of list) total += b.length; }
  const out = new Uint8Array(total);
  let o = 0;
  for (const b of list) { out.set(b, o); o += b.length; }
  return out;
};
P9.Utf8Stream = class { constructor() { this.d = new TextDecoder('utf-8'); } push(b) { return this.d.decode(b, { stream: true }); } end() { return this.d.decode(); } };

class P9Error extends Error {
  constructor(msg) { super(msg); this.name = 'P9Error'; }
}
P9.P9Error = P9Error;
P9.E = {
  noent: 'file does not exist',
  perm: 'permission denied',
  exist: 'file already exists',
  notdir: 'not a directory',
  isdir: 'file is a directory',
  hungup: 'i/o on hungup channel',
  badfd: 'fd out of range or not open',
  inuse: 'file in use',
  notempty: 'directory not empty',
  badarg: 'bad arg in system call',
  intr: 'interrupted',
  ctl: 'bad control message',
  isopen: 'file already open',
  notopen: 'file not open for i/o',
  badmode: 'bad mode',
  nocreate: 'mounted directory forbids creation',
  mount: 'inconsistent mount',
  unmount: 'not mounted',
  ismount: 'not in union',
  badfid: 'unknown fid',
  dupfid: 'fid in use',
  walk: 'walk in non-directory',
  toolong: 'name too long',
  badname: 'bad character in file name',
  nospace: 'file system full',
  readonly: 'file is read only',
  nomem: 'kernel allocate failed',
  noproc: 'process exited',
  procs: 'no free processes',
  pipe: 'write on closed pipe',
  shortstat: 'stat buffer too small',
  notsup: 'operation not supported',
  ro: 'file system read only',
  version: 'unknown 9P version',
  msize: 'message too large',
  badrpc: 'bad rpc',
};
P9.err = function (msg) { return new P9Error(msg); };
P9.errstr = function (e) {
  if (e == null) return 'unknown error';
  if (e instanceof P9Error) return e.message;
  if (typeof e === 'string') return e;
  if (e.note) return e.note;
  if (e.name === 'AbortError') return P9.E.intr;
  if (e.name === 'QuotaExceededError') return P9.E.nospace;
  return 'internal error: ' + (e.message || String(e));
};

Object.assign(P9, {
  QTDIR: 0x80, QTAPPEND: 0x40, QTEXCL: 0x20, QTMOUNT: 0x10, QTAUTH: 0x08, QTTMP: 0x04, QTFILE: 0,
  DMDIR: 0x80000000, DMAPPEND: 0x40000000, DMEXCL: 0x20000000, DMMOUNT: 0x10000000,
  DMAUTH: 0x08000000, DMTMP: 0x04000000, DMREAD: 4, DMWRITE: 2, DMEXEC: 1,
  OREAD: 0, OWRITE: 1, ORDWR: 2, OEXEC: 3, OTRUNC: 0x10, OCEXEC: 0x20, ORCLOSE: 0x40, OEXCL: 0x1000,
  AEXIST: 0, AEXEC: 1, AWRITE: 2, AREAD: 4,
  MREPL: 0, MBEFORE: 1, MAFTER: 2, MORDER: 3, MCREATE: 4, MCACHE: 0x10,
  RFNAMEG: 1 << 0, RFENVG: 1 << 1, RFFDG: 1 << 2, RFNOTEG: 1 << 3, RFPROC: 1 << 4, RFMEM: 1 << 5,
  RFNOWAIT: 1 << 6, RFCNAMEG: 1 << 10, RFCENVG: 1 << 11, RFCFDG: 1 << 12, RFREND: 1 << 13, RFNOMNT: 1 << 14,
  NOTEMAX: 128, ERRMAX: 128, IOUNIT: 65536, MSIZE: 65536 + 24, NAMEMAX: 255,
});
P9.qid = (type, vers, path) => ({ type: type | 0, vers: vers >>> 0, path: path });
P9.qidstr = q => '(' + q.path.toString(16).padStart(16, '0') + ' ' + q.vers + ' ' + q.type.toString(16).padStart(2, '0') + ')';
P9.isdir = d => !!((d.qid ? d.qid.type : d.type) & P9.QTDIR);
P9.nulldir = () => ({ type: ~0 >>> 16, dev: ~0 >>> 0, qid: { type: 0xff, vers: ~0 >>> 0, path: -1 }, mode: ~0 >>> 0, atime: ~0 >>> 0, mtime: ~0 >>> 0, length: -1, name: '', uid: '', gid: '', muid: '' });
P9.mkdir_ = o => Object.assign({ type: 0, dev: 0, qid: P9.qid(0, 0, 0), mode: 0o644, atime: 0, mtime: 0, length: 0, name: '', uid: P9.USER, gid: P9.USER, muid: P9.USER }, o);

P9.modestr = function (m) {
  let s = m & P9.DMDIR ? 'd' : m & P9.DMAPPEND ? 'a' : m & P9.DMEXCL ? 'l' : '-';
  s += m & P9.DMTMP ? 't' : '-';
  for (let sh = 6; sh >= 0; sh -= 3) {
    const b = (m >>> sh) & 7;
    s += (b & 4 ? 'r' : '-') + (b & 2 ? 'w' : '-') + (b & 1 ? 'x' : '-');
  }
  return s;
};

P9.cleanname = function (p) {
  if (p === '') return '.';
  const rooted = p[0] === '/';
  let dev = '';
  if (p[0] === '#') {
    const i = p.indexOf('/');
    dev = i < 0 ? p : p.slice(0, i);
    p = i < 0 ? '' : p.slice(i);
  }
  const out = [];
  for (const e of p.split('/')) {
    if (e === '' || e === '.') continue;
    if (e === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!rooted && !dev) out.push('..');
      continue;
    }
    out.push(e);
  }
  if (dev) return out.length ? dev + '/' + out.join('/') : dev;
  const s = out.join('/');
  return rooted ? '/' + s : s || '.';
};
P9.basename = p => { p = p.replace(/\/+$/, ''); const i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1) || '/'; };
P9.dirname = p => { p = p.replace(/\/+$/, ''); const i = p.lastIndexOf('/'); return i < 0 ? '.' : i === 0 ? '/' : p.slice(0, i); };
P9.join = (a, b) => b[0] === '/' || b[0] === '#' ? b : a === '/' ? '/' + b : a + '/' + b;

P9.clock = {
  now: () => Date.now(),
  mono: () => performance.now(),
};
P9.sec = () => Math.floor(P9.clock.now() / 1000);

P9.entropy = {
  fill(b) { crypto.getRandomValues(b); return b; },
};
P9.rand = n => { const b = P9.entropy.fill(new Uint32Array(1)); return n ? b[0] % n : b[0]; };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
P9.MON = MON; P9.DAY = DAY;
const pad2 = n => String(n).padStart(2, '0');
P9.lsdate = function (secs) {
  const d = new Date(secs * 1000), now = new Date(P9.clock.now());
  const s = MON[d.getMonth()] + ' ' + String(d.getDate()).padStart(2, ' ') + ' ';
  return Math.abs(now - d) < 180 * 86400e3 ? s + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : s + ' ' + d.getFullYear();
};
P9.datestr = function (secs, utc) {
  const d = new Date(secs * 1000);
  if (utc) return DAY[d.getUTCDay()] + ' ' + MON[d.getUTCMonth()] + ' ' + String(d.getUTCDate()).padStart(2, ' ') + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) + ' GMT ' + d.getUTCFullYear();
  let z = '';
  try { z = d.toLocaleTimeString('en-US', { timeZoneName: 'short' }).split(' ').pop(); } catch (e) { z = 'UTC'; }
  return DAY[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + String(d.getDate()).padStart(2, ' ') + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + ' ' + z + ' ' + d.getFullYear();
};

const mc = new MessageChannel(), waiting = [];
mc.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); };
P9.macrotask = () => new Promise(r => { waiting.push(r); mc.port2.postMessage(0); });

P9.man = {};
P9.defman = function (sec, name, text) {
  P9.man[sec + '/' + name] = text.replace(/^\n/, '').replace(/\s+$/, '') + '\n';
};

P9.tokenize = function (s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /[ \t\r\n]/.test(s[i])) i++;
    if (i >= s.length) break;
    let w = '';
    while (i < s.length && !/[ \t\r\n]/.test(s[i])) {
      if (s[i] === "'") {
        i++;
        for (;;) {
          if (i >= s.length) break;
          if (s[i] === "'") { if (s[i + 1] === "'") { w += "'"; i += 2; continue; } i++; break; }
          w += s[i++];
        }
      } else w += s[i++];
    }
    out.push(w);
  }
  return out;
};
P9.quote = function (w) {
  if (w !== '' && !/[\s'`^$#;&|<>(){}=~*?\[\]\\"!]/.test(w) && !/[\x00-\x1f]/.test(w)) return w;
  return "'" + w.replace(/'/g, "''") + "'";
};
})();
