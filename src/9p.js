// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E, err = P9.err;

const T = {
  Tversion: 100, Rversion: 101, Tauth: 102, Rauth: 103, Tattach: 104, Rattach: 105,
  Rerror: 107, Tflush: 108, Rflush: 109, Twalk: 110, Rwalk: 111, Topen: 112, Ropen: 113,
  Tcreate: 114, Rcreate: 115, Tread: 116, Rread: 117, Twrite: 118, Rwrite: 119,
  Tclunk: 120, Rclunk: 121, Tremove: 122, Rremove: 123, Tstat: 124, Rstat: 125,
  Twstat: 126, Rwstat: 127,
};
const NAMES = {};
for (const k in T) NAMES[T[k]] = k;
P9.MSG = T;
const NOTAG = 0xffff, NOFID = 0xffffffff;
P9.NOTAG = NOTAG; P9.NOFID = NOFID;

const LAYOUT = {
  Tversion: [['msize', 4], ['version', 's']], Rversion: [['msize', 4], ['version', 's']],
  Tauth: [['afid', 4], ['uname', 's'], ['aname', 's']], Rauth: [['aqid', 'q']],
  Tattach: [['fid', 4], ['afid', 4], ['uname', 's'], ['aname', 's']], Rattach: [['qid', 'q']],
  Rerror: [['ename', 's']],
  Tflush: [['oldtag', 2]], Rflush: [],
  Twalk: [['fid', 4], ['newfid', 4], ['wname', 'W']], Rwalk: [['wqid', 'Q']],
  Topen: [['fid', 4], ['mode', 1]], Ropen: [['qid', 'q'], ['iounit', 4]],
  Tcreate: [['fid', 4], ['name', 's'], ['perm', 4], ['mode', 1]], Rcreate: [['qid', 'q'], ['iounit', 4]],
  Tread: [['fid', 4], ['offset', 8], ['count', 4]], Rread: [['data', 'd']],
  Twrite: [['fid', 4], ['offset', 8], ['data', 'd']], Rwrite: [['count', 4]],
  Tclunk: [['fid', 4]], Rclunk: [], Tremove: [['fid', 4]], Rremove: [],
  Tstat: [['fid', 4]], Rstat: [['stat', 'S']],
  Twstat: [['fid', 4], ['stat', 'S']], Rwstat: [],
};

const enc = new TextEncoder(), dec = new TextDecoder();

class Buf {
  constructor(n) { this.b = new Uint8Array(n || 256); this.v = new DataView(this.b.buffer); this.o = 0; }
  need(n) {
    if (this.o + n <= this.b.length) return;
    let m = this.b.length * 2;
    while (m < this.o + n) m *= 2;
    const nb = new Uint8Array(m); nb.set(this.b); this.b = nb; this.v = new DataView(nb.buffer);
  }
  u8(x) { this.need(1); this.v.setUint8(this.o, x); this.o += 1; }
  u16(x) { this.need(2); this.v.setUint16(this.o, x, true); this.o += 2; }
  u32(x) { this.need(4); this.v.setUint32(this.o, x >>> 0, true); this.o += 4; }
  u64(x) { this.need(8); this.v.setUint32(this.o, x % 4294967296 >>> 0, true); this.v.setUint32(this.o + 4, Math.floor(x / 4294967296) >>> 0, true); this.o += 8; }
  str(s) {
    const n = s.length;
    if (n < 256) {
      let ascii = true;
      for (let i = 0; i < n; i++) if (s.charCodeAt(i) > 0x7f) { ascii = false; break; }
      if (ascii) { this.need(2 + n); this.v.setUint16(this.o, n, true); this.o += 2; for (let i = 0; i < n; i++) this.b[this.o + i] = s.charCodeAt(i); this.o += n; return; }
    }
    const b = enc.encode(s); if (b.length > 0xffff) throw err(E.toolong); this.u16(b.length); this.bytes(b);
  }
  bytes(b) { this.need(b.length); this.b.set(b, this.o); this.o += b.length; }
  qid(q) { this.u8(q.type); this.u32(q.vers); this.u64(q.path); }
  done() { return this.b.subarray(0, this.o); }
}
class Rd {
  constructor(b, o, end) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); this.o = o || 0; this.end = end === undefined ? b.length : end; }
  chk(n) { if (this.o + n > this.end) throw err('short 9P message'); }
  u8() { this.chk(1); return this.v.getUint8(this.o++); }
  u16() { this.chk(2); const x = this.v.getUint16(this.o, true); this.o += 2; return x; }
  u32() { this.chk(4); const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  u64() { this.chk(8); const lo = this.v.getUint32(this.o, true), hi = this.v.getUint32(this.o + 4, true); this.o += 8; return hi * 4294967296 + lo; }
  bytes(n) { this.chk(n); const b = this.b.subarray(this.o, this.o + n); this.o += n; return b; }
  str() {
    const n = this.u16();
    this.chk(n);
    const b = this.b, o = this.o;
    if (n < 64) {
      let ascii = true;
      for (let i = 0; i < n; i++) if (b[o + i] > 0x7f) { ascii = false; break; }
      if (ascii) { this.o += n; return n ? String.fromCharCode.apply(null, b.subarray(o, o + n)) : ''; }
    }
    return dec.decode(this.bytes(n));
  }
  qid() { return { type: this.u8(), vers: this.u32(), path: this.u64() }; }
}

function packdir(d, w) {
  const own = !w;
  w = w || new Buf(64);
  const start = w.o;
  w.u16(0);
  w.u16(d.type & 0xffff); w.u32(d.dev); w.qid(d.qid); w.u32(d.mode); w.u32(d.atime); w.u32(d.mtime);
  w.u64(d.length < 0 ? 0xffffffffffff : d.length);
  w.str(d.name); w.str(d.uid); w.str(d.gid); w.str(d.muid);
  w.v.setUint16(start, w.o - start - 2, true);
  return own ? w.done().slice() : null;
}
function unpackdir(r) {
  const size = r.u16(), end = r.o + size;
  const d = {
    type: r.u16(), dev: r.u32(), qid: r.qid(), mode: r.u32(), atime: r.u32(), mtime: r.u32(),
    length: r.u64(), name: r.str(), uid: r.str(), gid: r.str(), muid: r.str(),
  };
  r.o = end;
  return d;
}
P9.packdir = (d, w) => packdir(d, w);
P9.unpackdirr = r => unpackdir(r);
P9.unpackdirs = function (b) {
  const r = new Rd(b), out = [];
  while (r.o < r.end) out.push(unpackdir(r));
  return out;
};
P9.unpackdir = b => unpackdir(new Rd(b));

P9.pack = function (m) {
  const lay = LAYOUT[m.type];
  if (!lay) throw err(E.badrpc);
  const w = new Buf(m.data ? m.data.length + 32 : 64);
  w.u32(0); w.u8(T[m.type]); w.u16(m.tag === undefined ? NOTAG : m.tag);
  for (const [f, k] of lay) {
    const x = m[f];
    switch (k) {
      case 1: w.u8(x); break;
      case 2: w.u16(x); break;
      case 4: w.u32(x); break;
      case 8: w.u64(x); break;
      case 's': w.str(x || ''); break;
      case 'q': w.qid(x); break;
      case 'd': w.u32(x.length); w.bytes(x); break;
      case 'W': w.u16(x.length); for (const s of x) w.str(s); break;
      case 'Q': w.u16(x.length); for (const q of x) w.qid(q); break;
      case 'S': { const s = w.o; w.u16(0); packdir(x, w); w.v.setUint16(s, w.o - s - 2, true); break; }
    }
  }
  w.v.setUint32(0, w.o, true);
  return w.done().slice();
};
P9.unpack = function (b) {
  const r = new Rd(b);
  const size = r.u32();
  if (size !== b.length) throw err('bad 9P message size');
  const t = NAMES[r.u8()];
  if (!t) throw err(E.badrpc);
  const m = { type: t, tag: r.u16() };
  for (const [f, k] of LAYOUT[t]) {
    switch (k) {
      case 1: m[f] = r.u8(); break;
      case 2: m[f] = r.u16(); break;
      case 4: m[f] = r.u32(); break;
      case 8: m[f] = r.u64(); break;
      case 's': m[f] = r.str(); break;
      case 'q': m[f] = r.qid(); break;
      case 'd': m[f] = r.bytes(r.u32()).slice(); break;
      case 'W': { const n = r.u16(); if (n > 16) throw err('too many names in walk'); m[f] = []; for (let i = 0; i < n; i++) m[f].push(r.str()); break; }
      case 'Q': { const n = r.u16(); if (n > 16) throw err('too many qids in walk'); m[f] = []; for (let i = 0; i < n; i++) m[f].push(r.qid()); break; }
      case 'S': { r.u16(); m[f] = unpackdir(r); break; }
    }
  }
  if (r.o !== r.end) throw err('bad 9P message length');
  return m;
};
P9.MsgStream = class {
  constructor(msize) { this.buf = new Uint8Array(0); this.msize = msize || P9.MSIZE; }
  push(b) {
    const nb = new Uint8Array(this.buf.length + b.length); nb.set(this.buf); nb.set(b, this.buf.length); this.buf = nb;
    const out = [];
    while (this.buf.length >= 4) {
      const n = new DataView(this.buf.buffer, this.buf.byteOffset).getUint32(0, true);
      if (n < 7 || n > this.msize) throw err(E.msize);
      if (this.buf.length < n) break;
      out.push(this.buf.slice(0, n)); this.buf = this.buf.slice(n);
    }
    return out;
  }
};

P9.permits = function (d, uname, omode) {
  const want = [P9.DMREAD, P9.DMWRITE, P9.DMREAD | P9.DMWRITE, P9.DMEXEC][omode & 3] | (omode & P9.OTRUNC ? P9.DMWRITE : 0);
  let have = d.mode & 7;
  if (uname === d.uid) have |= (d.mode >>> 6) & 7;
  if (uname === d.gid || uname === d.uid) have |= (d.mode >>> 3) & 7;
  return (have & want) === want;
};

let devno = 0;
class Srv {
  constructor(name, devchar) {
    this.name = name || 'srv';
    this.devchar = devchar || 'M';
    this.dev = devno++;
    this.fids = new Map();
    this.tags = new Map();
    this.msize = P9.MSIZE;
  }
  fid(n, m) { const f = this.fids.get(n); if (!f) throw err(E.badfid); if (m && m.proc) f.proc = m.proc; return f; }
  async rpc(m) {
    const ac = new AbortController();
    if (m.type !== 'Tflush') this.tags.set(m.tag, ac);
    try { return await this.dispatch(m, ac.signal); }
    finally { if (this.tags.get(m.tag) === ac) this.tags.delete(m.tag); }
  }
  async dispatch(m, signal) {
    let f;
    switch (m.type) {
      case 'Tversion':
        this.fids.clear();
        if (!/^9P2000/.test(m.version)) return { type: 'Rversion', tag: m.tag, msize: m.msize, version: 'unknown' };
        this.msize = Math.min(m.msize, P9.MSIZE);
        return { type: 'Rversion', tag: m.tag, msize: this.msize, version: '9P2000' };
      case 'Tauth':
        if (this.auth) return { type: 'Rauth', tag: m.tag, aqid: await this.auth(m) };
        throw err('authentication not required');
      case 'Tattach': {
        if (this.fids.has(m.fid)) throw err(E.dupfid);
        if (this.checkauth) await this.checkauth(m);
        const r = await this.attach(m.uname || P9.USER, m.aname || '');
        f = Object.assign({ fid: m.fid, uname: m.uname || P9.USER, mode: -1, aux: null, proc: m.proc }, r);
        this.fids.set(m.fid, f);
        return { type: 'Rattach', tag: m.tag, qid: f.qid };
      }
      case 'Tflush': {
        const ac = this.tags.get(m.oldtag);
        if (ac) ac.abort();
        return { type: 'Rflush', tag: m.tag };
      }
      case 'Twalk': {
        f = this.fid(m.fid, m);
        if (f.mode !== -1) throw err('walk of open fid');
        if (m.newfid !== m.fid && this.fids.has(m.newfid)) throw err(E.dupfid);
        const wq = [];
        let cur = f;
        for (let i = 0; i < m.wname.length; i++) {
          if (!(cur.qid.type & P9.QTDIR)) { if (i === 0) throw err(E.walk); break; }
          const name = m.wname[i];
          if (name.length > P9.NAMEMAX) throw err(E.toolong);
          let nx;
          try { nx = await this.walk1(cur, name); }
          catch (e) { if (i === 0) throw e; break; }
          if (!nx) { if (i === 0) throw err(E.noent); break; }
          cur = Object.assign({ fid: m.newfid, uname: f.uname, mode: -1, aux: null, proc: m.proc }, nx);
          wq.push(cur.qid);
        }
        if (wq.length === m.wname.length) {
          if (!m.wname.length) cur = this.clone(f, m.newfid);
          if (m.newfid !== m.fid && this.fids.has(m.newfid)) throw err(E.dupfid);
          this.fids.set(m.newfid, cur);
        }
        return { type: 'Rwalk', tag: m.tag, wqid: wq };
      }
      case 'Topen': {
        f = this.fid(m.fid, m);
        if (f.mode !== -1) throw err(E.isopen);
        if ((f.qid.type & P9.QTDIR) && (m.mode & 3) !== P9.OREAD && (m.mode & 3) !== P9.OEXEC) throw err(E.isdir);
        await this.open(f, m.mode, signal);
        f.mode = m.mode;
        return { type: 'Ropen', tag: m.tag, qid: f.qid, iounit: this.iounit || 0 };
      }
      case 'Tcreate': {
        f = this.fid(m.fid, m);
        if (f.mode !== -1) throw err(E.isopen);
        if (!(f.qid.type & P9.QTDIR)) throw err(E.notdir);
        if (m.name === '.' || m.name === '..' || m.name === '' || m.name.includes('/')) throw err(E.badname);
        if (m.name.length > P9.NAMEMAX) throw err(E.toolong);
        const r = await this.create(f, m.name, m.perm, m.mode);
        Object.assign(f, r);
        f.mode = m.mode;
        return { type: 'Rcreate', tag: m.tag, qid: f.qid, iounit: this.iounit || 0 };
      }
      case 'Tread': {
        f = this.fid(m.fid, m);
        if (f.mode === -1 || (f.mode & 3) === P9.OWRITE) throw err(E.notopen);
        const data = await this.read(f, m.offset, Math.min(m.count, this.msize - 24), signal);
        return { type: 'Rread', tag: m.tag, data: data || P9.EMPTY };
      }
      case 'Twrite': {
        f = this.fid(m.fid, m);
        if (f.mode === -1 || (f.mode & 3) === P9.OREAD || (f.mode & 3) === P9.OEXEC) throw err(E.notopen);
        const n = await this.write(f, m.offset, m.data, signal);
        return { type: 'Rwrite', tag: m.tag, count: n === undefined ? m.data.length : n };
      }
      case 'Tclunk': {
        f = this.fid(m.fid, m);
        this.fids.delete(m.fid);
        if (f.mode !== -1 && (f.mode & P9.ORCLOSE)) { try { await this.remove(f); } catch (e) { } }
        else await this.clunk(f);
        return { type: 'Rclunk', tag: m.tag };
      }
      case 'Tremove': {
        f = this.fid(m.fid, m);
        this.fids.delete(m.fid);
        await this.remove(f);
        return { type: 'Rremove', tag: m.tag };
      }
      case 'Tstat':
        f = this.fid(m.fid, m);
        return { type: 'Rstat', tag: m.tag, stat: await this.stat(f) };
      case 'Twstat':
        f = this.fid(m.fid, m);
        await this.wstat(f, m.stat);
        return { type: 'Rwstat', tag: m.tag };
    }
    throw err(E.badrpc);
  }
  async attach() { throw err(E.perm); }
  clone(f, newfid) { return Object.assign({}, f, { fid: newfid, mode: -1, aux: null }); }
  async walk1() { throw err(E.noent); }
  async open() { }
  async create() { throw err(E.perm); }
  async read() { throw err(E.perm); }
  async write() { throw err(E.perm); }
  async clunk() { }
  async remove() { throw err(E.perm); }
  async stat() { throw err(E.perm); }
  async wstat() { throw err(E.perm); }

  dirread(f, off, count, list) {
    if (off === 0 || !f.dir) { f.dir = { ents: list(), i: 0, off: 0 }; }
    else if (off !== f.dir.off) throw err('bad offset in directory read');
    const D = f.dir, w = new Buf(Math.min(count + 512, 65536 + 512));
    while (D.i < D.ents.length) {
      const s = w.o;
      packdir(D.ents[D.i], w);
      if (w.o > count) { w.o = s; if (s === 0) throw err(E.shortstat); break; }
      D.i++;
    }
    D.off += w.o;
    return w.done().slice();
  }
}
P9.Srv = Srv;
P9.Buf = Buf;
P9.Rd = Rd;

P9.readbytes = function (b, off, count) {
  if (typeof b === 'string') b = P9.utf8(b);
  if (off >= b.length) return P9.EMPTY;
  return b.subarray(off, Math.min(b.length, off + count));
};

const S = {};
S.dir = (kids, o) => Object.assign({ dir: true, kids, mode: P9.DMDIR | 0o555 }, o);
S.file = (o) => Object.assign({ dir: false, mode: (o && o.write ? 0o200 : 0) | (o && o.read ? 0o444 : 0) }, o);
S.text = (fn, o) => Object.assign({
  dir: false, mode: 0o444 | (o && o.write ? 0o220 : 0),
  open: async f => { if ((f.mode & 3) !== P9.OWRITE) f.aux = P9.utf8(await fn(f)); },
  read: (f, off, n) => P9.readbytes(f.aux || P9.EMPTY, off, n),
  length: null,
}, o);
S.ctl = (status, cmd, o) => Object.assign({
  dir: false, mode: 0o664,
  open: async f => { f.aux = { st: status ? P9.utf8(await status(f)) : P9.EMPTY, buf: '' }; },
  read: (f, off, n) => P9.readbytes(f.aux.st, off, n),
  write: async (f, off, data) => {
    const s = P9.str(data);
    for (const line of s.split('\n')) if (line.trim() !== '') await cmd(f, line.trim());
    return data.length;
  },
}, o);
P9.S = S;

class Synth extends Srv {
  constructor(name, devchar, root, o) {
    super(name, devchar);
    this.root = root;
    this.paths = new Map();
    this.npath = 1;
    this.uid = (o && o.uid) || P9.USER;
    this.mtime = P9.sec();
  }
  pathof(key) { let p = this.paths.get(key); if (p === undefined) { p = this.npath++; this.paths.set(key, p); } return p; }
  qidof(node, key) {
    return { type: node.dir ? P9.QTDIR : (node.qtype || 0), vers: node.vers ? node.vers() : 0, path: node.path !== undefined ? node.path : this.pathof(key) };
  }
  async attach(uname, aname) {
    const root = this.root;
    return { node: root, key: '', parents: [], qid: this.qidof(root, '') };
  }
  async kids(f, node) {
    const k = typeof node.kids === 'function' ? await node.kids(f) : node.kids;
    if (Array.isArray(k)) return k;
    return Object.entries(k);
  }
  async walk1(f, name) {
    if (name === '..') {
      if (!f.parents.length) return { node: f.node, key: f.key, parents: [], qid: f.qid };
      const p = f.parents[f.parents.length - 1];
      return { node: p.node, key: p.key, parents: f.parents.slice(0, -1), qid: this.qidof(p.node, p.key) };
    }
    const node = f.node;
    let kid = null;
    if (node.walk) kid = await node.walk(f, name);
    else if (node.kids) {
      if (typeof node.kids === 'object' && !Array.isArray(node.kids)) kid = Object.prototype.hasOwnProperty.call(node.kids, name) ? node.kids[name] : null;
      else { for (const [n, k] of await this.kids(f, node)) if (n === name) { kid = k; break; } }
    }
    if (!kid) throw err(E.noent);
    const key = f.key + '/' + name;
    return { node: kid, key, parents: f.parents.concat([{ node, key: f.key }]), qid: this.qidof(kid, key), name };
  }
  async open(f, mode, signal) {
    const n = f.node;
    const d = this.mkstat(n, f.key, f.name);
    if (!P9.permits(d, f.uname, mode)) throw err(E.perm);
    if (n.dir) return;
    f.mode = mode;
    if (n.open) await n.open(f, mode, signal);
  }
  async create(f, name, perm, mode) {
    const n = f.node;
    if (!n.create) throw err(E.perm);
    const kid = await n.create(f, name, perm, mode);
    const key = f.key + '/' + name;
    return { node: kid, key, parents: f.parents.concat([{ node: n, key: f.key }]), qid: this.qidof(kid, key), name, aux: f.aux };
  }
  async read(f, off, count, signal) {
    const n = f.node;
    if (n.dir) {
      if (off === 0) {
        const ents = [];
        for (const [name, k] of await this.kids(f, n)) ents.push(this.mkstat(k, f.key + '/' + name, name));
        f.list = ents;
      }
      return this.dirread(f, off, count, () => f.list);
    }
    if (!n.read) throw err(E.perm);
    const r = await n.read(f, off, count, signal);
    return typeof r === 'string' ? P9.utf8(r) : r;
  }
  async write(f, off, data, signal) {
    const n = f.node;
    if (!n.write) throw err(E.perm);
    return n.write(f, off, data, signal);
  }
  async clunk(f) { if (f.node.clunk && f.mode !== -1) await f.node.clunk(f); }
  async remove(f) { if (f.node.remove) return f.node.remove(f); throw err(E.perm); }
  async wstat(f, d) { if (f.node.wstat) return f.node.wstat(f, d); throw err(E.perm); }
  mkstat(n, key, name) {
    return {
      type: this.devchar.charCodeAt(0), dev: this.dev, qid: this.qidof(n, key),
      mode: n.mode | (n.dir ? P9.DMDIR : 0), atime: n.atime || this.mtime, mtime: n.mtime ? (typeof n.mtime === 'function' ? n.mtime() : n.mtime) : this.mtime,
      length: n.dir ? 0 : (typeof n.length === 'function' ? n.length() : (n.size || 0)),
      name: name || (key === '' ? (this.rootname || '/') : P9.basename(key)), uid: n.uid || this.uid, gid: n.gid || n.uid || this.uid, muid: n.uid || this.uid,
    };
  }
  async stat(f) { return this.mkstat(f.node, f.key, f.name); }
}
P9.Synth = Synth;
})();

window.P9.defman(5, 'intro', `
NAME
     intro - introduction to the file protocol, 9P

SYNOPSIS
     Tversion msize version          Rversion msize version
     Tauth afid uname aname          Rauth aqid
     Tattach fid afid uname aname    Rattach qid
                                     Rerror ename
     Tflush oldtag                   Rflush
     Twalk fid newfid nwname*wname   Rwalk nwqid*qid
     Topen fid mode                  Ropen qid iounit
     Tcreate fid name perm mode      Rcreate qid iounit
     Tread fid offset count          Rread count data
     Twrite fid offset count data    Rwrite count
     Tclunk fid                      Rclunk
     Tremove fid                     Rremove
     Tstat fid                       Rstat stat
     Twstat fid stat                 Rwstat

DESCRIPTION
     Every file operation is one of these messages, 9P2000 as in
     Plan 9. Inside the page a message is a JavaScript object
     with these field names, passed to a server's rpc method;
     on a byte stream (a pipe, another tab) it is the real wire
     form: size[4] type[1] tag[2] fields, little-endian, strings
     as count[2] UTF-8.

     A qid is type[1] vers[4] path[8]: type bits QTDIR 0x80,
     QTAPPEND 0x40, QTEXCL 0x20, QTMOUNT 0x10, QTAUTH 0x08,
     QTTMP 0x04; vers changes when the file does; path is
     unique on its server.

     A stat (Dir) is size[2] type[2] dev[4] qid[13] mode[4]
     atime[4] mtime[4] length[8] name[s] uid[s] gid[s] muid[s].
     Mode bits DMDIR, DMAPPEND, DMEXCL, DMTMP and rwx for owner,
     group, others. Reading a directory returns whole Dirs.

     Tflush cancels an outstanding request; a read blocked on
     /dev/cons or a pipe is flushed when its process gets a note.

     A file server is any object with rpc(T) -> Promise<R>; Srv
     supplies the fid table and defaults, Synth builds servers
     from declarative trees. See "a file server in 40 lines".

SEE ALSO
     intro(2), intro(4)
`);
