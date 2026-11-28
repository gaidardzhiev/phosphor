// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E, err = P9.err;
const K = P9.K = {
  procs: new Map(), nextpid: 1, maxprocs: 512, devtab: {}, kmesg: [], boottime: P9.sec(), booted: P9.clock.mono(),
  mountid: 1, nextnoteid: 1,
};

K.kprint = function (s) {
  K.kmesg.push(s.replace(/\n$/, ''));
  if (K.kmesg.length > 1000) K.kmesg.splice(0, K.kmesg.length - 1000);
  if (K.onkprint) K.onkprint(s);
};

function nexttag(srv) {
  if (srv._tag === undefined) srv._tag = 0;
  srv._tag = (srv._tag + 1) % 0xfffe;
  return srv._tag;
}
function newfid(srv) {
  if (srv._fid === undefined) srv._fid = 1;
  return srv._fid++;
}
async function rpc(srv, m, p) {
  m.tag = nexttag(srv);
  if (p) {
    m.proc = p;
    if (p.dying) throw p.dying;
    let flushed;
    const fl = new Promise((_, rej) => { flushed = rej; });
    fl.catch(() => { });
    p.pending = { srv, tag: m.tag, flush: flushed };
    try { return await Promise.race([srv.rpc(m), fl]); }
    finally { p.pending = null; }
  }
  return srv.rpc(m);
}
K.rpc = rpc;
K.newfid = newfid;
K.nexttag = nexttag;
async function version(srv) {
  if (srv._versioned) return;
  srv._versioned = true;
  const r = await srv.rpc({ type: 'Tversion', tag: P9.NOTAG, msize: P9.MSIZE, version: '9P2000' });
  if (r.version !== '9P2000') { srv._versioned = false; throw err(E.version); }
}
K.version = version;

let chanid = 0;
class Chan {
  constructor(srv, fid, qid, path) {
    this.id = ++chanid;
    this.srv = srv; this.fid = fid; this.qid = qid; this.path = path;
    this.mode = -1; this.offset = 0; this.ref = 1; this.iounit = 0;
    this.umh = null;
    this.ubuf = null;
    this.mflag = 0;
    this.closed = false;
  }
  get key() { return this.srv.dev + ':' + this.qid.path; }
  get isdir() { return !!(this.qid.type & P9.QTDIR); }
  incref() { this.ref++; return this; }
}
K.Chan = Chan;
async function cclose(c) {
  if (!c || c.closed) return;
  if (--c.ref > 0) return;
  c.closed = true;
  if (c.onclose) { try { c.onclose(); } catch (e) { } }
  try { await c.srv.rpc({ type: 'Tclunk', tag: nexttag(c.srv), fid: c.fid }); } catch (e) { }
}
K.cclose = cclose;
async function cclone(c, p) {
  const nf = newfid(c.srv);
  await rpc(c.srv, { type: 'Twalk', fid: c.fid, newfid: nf, wname: [] }, p);
  const n = new Chan(c.srv, nf, c.qid, c.path);
  n.umh = c.umh; n.mflag = c.mflag;
  return n;
}
K.cclone = cclone;
async function attach(srv, aname, uname, path, p, afid) {
  await version(srv);
  const fid = newfid(srv);
  const r = await rpc(srv, { type: 'Tattach', fid, afid: afid === undefined ? P9.NOFID : afid, uname: uname || P9.USER, aname: aname || '' }, p);
  return new Chan(srv, fid, r.qid, path);
}
K.attach = attach;

class Pgrp {
  constructor() { this.mnt = new Map(); this.slash = null; this.noattach = false; this.ref = 1; }
  copy() {
    const n = new Pgrp();
    for (const [k, h] of this.mnt) {
      const nh = { from: h.from.incref(), list: h.list.map(m => ({ to: m.to.incref(), flag: m.flag, id: m.id, src: m.src, spec: m.spec, orig: m.orig, srcmount: m.srcmount })) };
      n.mnt.set(k, nh);
    }
    n.slash = this.slash ? this.slash.incref() : null;
    n.noattach = this.noattach;
    return n;
  }
}
K.Pgrp = Pgrp;
class Fgrp {
  constructor() { this.fd = []; this.ref = 1; }
  copy() { const n = new Fgrp(); n.fd = this.fd.map(c => c ? c.incref() : null); return n; }
  alloc(c, at) {
    if (at === undefined) { at = this.fd.indexOf(null); if (at < 0) at = this.fd.length; }
    if (at > 1000) throw err(E.badfd);
    while (this.fd.length <= at) this.fd.push(null);
    this.fd[at] = c;
    return at;
  }
}
K.Fgrp = Fgrp;
class Egrp {
  constructor() { this.vars = new Map(); this.ref = 1; this.vers = 0; this.srv = null; }
  copy() { const n = new Egrp(); for (const [k, v] of this.vars) n.vars.set(k, v); return n; }
}
K.Egrp = Egrp;

function mhead(p, c) { return p.pgrp.mnt.get(c.key) || null; }

async function domount(p, c, depth) {
  const h = mhead(p, c);
  if (!h || !h.list.length) return c;
  if ((depth || 0) > 8) return c;
  const first = h.list[0].to;
  let u;
  if (first.key === c.key) { u = c; }
  else { u = await cclone(first, p); u = await domount(p, u, (depth || 0) + 1); await cclose(c); }
  if (h.list.length > 1) u.umh = h;
  u.path = c.path; u.mflag = h.list[0].flag;
  return u;
}

async function walk(p, c, names, path, nolast) {
  if (!names.length) { const n = await cclone(c, p); n.path = path; return n; }
  let cur = c, own = false, i = 0, curpath = c.path;
  while (i < names.length) {
    if (cur.umh) {
      let got = null, lasterr = null;
      for (const m of cur.umh.list) {
        const mc = m.to;
        try {
          const nested = mc.key !== cur.umh.from.key && p.pgrp.mnt.has(mc.key);
          const mm = nested ? await domount(p, await cclone(mc, p), 1) : mc;
          try { got = await walk(p, mm, [names[i]], P9.join(curpath, names[i]), nolast && i === names.length - 1); }
          finally { if (nested) await cclose(mm); }
          got.mflag = m.flag;
          break;
        } catch (e) { if (e.fatal) throw e; lasterr = e; }
      }
      if (own) await cclose(cur);
      if (!got) throw lasterr || err(E.noent);
      curpath = P9.join(curpath, names[i]);
      cur = got; own = true; i++;
      continue;
    }
    const batch = names.slice(i, i + 16);
    const nf = newfid(cur.srv);
    const r = await rpc(cur.srv, { type: 'Twalk', fid: cur.fid, newfid: nf, wname: batch }, p);
    const wq = r.wqid;
    let stop = -1;
    for (let j = 0; j < wq.length; j++) if (p.pgrp.mnt.has(cur.srv.dev + ':' + wq[j].path)) { stop = j; break; }
    if (wq.length < batch.length && stop < 0) {
      if (own) await cclose(cur);
      throw err(wq.length === 0 ? E.noent : (wq[wq.length - 1].type & P9.QTDIR) ? E.noent : E.notdir);
    }
    let nc, used;
    if (stop >= 0 && stop < wq.length - 1) {
      if (wq.length === batch.length) await cclose(new Chan(cur.srv, nf, wq[0], ''));
      const nf2 = newfid(cur.srv);
      const r2 = await rpc(cur.srv, { type: 'Twalk', fid: cur.fid, newfid: nf2, wname: batch.slice(0, stop + 1) }, p);
      nc = new Chan(cur.srv, nf2, r2.wqid[stop], ''); used = stop + 1;
    } else if (stop >= 0 && wq.length < batch.length) {
      nc = null;
      const nf2 = newfid(cur.srv);
      const r2 = await rpc(cur.srv, { type: 'Twalk', fid: cur.fid, newfid: nf2, wname: batch.slice(0, stop + 1) }, p);
      nc = new Chan(cur.srv, nf2, r2.wqid[stop], ''); used = stop + 1;
    } else {
      nc = new Chan(cur.srv, nf, wq[wq.length - 1], ''); used = wq.length;
    }
    for (let j = 0; j < used; j++) curpath = P9.join(curpath, batch[j]);
    nc.path = curpath;
    if (own) await cclose(cur);
    cur = nolast && i + used === names.length ? nc : await domount(p, nc);
    own = true; i += used;
  }
  cur.path = path;
  return cur;
}

async function namestart(p, name) {
  if (name[0] === '#') {
    if (p.pgrp.noattach && !/^#[|ecpsd]/.test(name)) throw err(E.perm);
    const sl = name.indexOf('/');
    const head = sl < 0 ? name : name.slice(0, sl);
    const devc = head[1], spec = head.slice(2);
    const dev = K.devtab[devc];
    if (!dev) throw err('unknown device in # filename');
    const srv = await dev.srv(p, spec);
    let c = await attach(srv, dev.aname ? dev.aname(p, spec) : spec, p.user, head, p);
    c = await domount(p, c);
    const rest = sl < 0 ? '' : name.slice(sl + 1);
    return { c, rest, own: true, base: head };
  }
  const c0 = name[0] === '/' ? p.pgrp.slash : p.dot;
  const rest = name[0] === '/' ? name.slice(1) : name, base = name[0] === '/' ? '/' : p.dot.path;
  if (!c0.umh && mhead(p, c0)) {
    const c = await domount(p, await cclone(c0, p));
    c.path = c0.path;
    return { c, rest, own: true, base };
  }
  return { c: c0, rest, own: false, base };
}

async function namec(p, name, opt) {
  opt = opt || {};
  if (name === '') throw err(E.noent);
  if (name.length > 1024) throw err(E.toolong);
  let full = name;
  if (name[0] !== '/' && name[0] !== '#' && /(^|\/)\.\.(\/|$)/.test(name)) full = P9.join(p.dot.path, name);
  full = P9.cleanname(full);
  if (full[0] === '#' && name[0] !== '#') full = './' + full;
  const st = await namestart(p, full);
  const elems = st.rest === '' || st.rest === '.' ? [] : st.rest.split('/').filter(x => x !== '' && x !== '.');
  let lastname = null;
  if (opt.parent) {
    if (!elems.length) throw err(E.exist);
    lastname = elems.pop();
  }
  const path = full[0] === '/' || full[0] === '#'
    ? (elems.length ? P9.cleanname(st.base + '/' + elems.join('/')) : st.base)
    : P9.cleanname(P9.join(p.dot.path, elems.join('/') || '.'));
  let c;
  try {
    if (opt.nomount && !elems.length) {
      const src = full[0] === '/' ? p.pgrp.slash : full[0] === '#' ? st.c : p.dot;
      c = src.umh ? await cclone(src.umh.from, p) : await cclone(src, p);
      c.umh = null; c.path = path;
    } else c = await walk(p, st.c, elems, path, !!opt.nomount);
  } finally { if (st.own) await cclose(st.c); }
  if (opt.parent) return [c, lastname];
  return c;
}
K.namec = namec;
K.walk = walk;
K.domount = domount;

K.nstext = function (p) {
  const ents = [];
  for (const h of p.pgrp.mnt.values()) {
    for (const m of h.list) {
      if (m.orig) continue;
      ents.push({ id: m.id, m, h });
    }
  }
  ents.sort((a, b) => a.id - b.id);
  const q = P9.quote;
  const lines = [];
  for (const { m, h } of ents) {
    let fl = '';
    const pos = h.list.indexOf(m);
    if (m.flag & P9.MAFTER) fl += 'a'; else if (m.flag & P9.MBEFORE) fl += 'b';
    if (m.flag & P9.MCREATE) fl += 'c';
    if (m.srcmount) lines.push('mount ' + (fl ? '-' + fl + ' ' : '') + q(m.src) + ' ' + q(h.from.path) + (m.spec ? ' ' + q(m.spec) : ''));
    else lines.push('bind ' + (fl ? '-' + fl + ' ' : '') + q(m.src) + ' ' + q(h.from.path));
    void pos;
  }
  lines.push('cd ' + q(p.dot.path));
  return lines.join('\n') + '\n';
};

class Exit { constructor(msg) { this.msg = msg; this.fatal = true; } }
class NoteDeath { constructor(note) { this.note = note; this.fatal = true; this.message = note; } }
K.Exit = Exit; K.NoteDeath = NoteDeath;

const IOMAX = 65536;

class Proc {
  constructor(parent) {
    this.pid = K.nextpid++;
    this.parent = parent || null;
    this.ppid = parent ? parent.pid : 0;
    this.user = parent ? parent.user : P9.USER;
    this.args = parent ? parent.args.slice() : ['init'];
    this.text = parent ? parent.text : 'init';
    this.state = 'Running';
    this.notes = [];
    this.notify = null;
    this.dying = null;
    this.pending = null;
    this.waitq = [];
    this.waiters = [];
    this.nchild = 0;
    this.start = P9.clock.mono();
    this.cpu = 0; this.ccpu = 0;
    this.slice = P9.clock.mono();
    this.pri = 10;
    this.trace = null;
    this.out = null;
    this.errstr = '';
    this.noteid = parent ? parent.noteid : K.nextnoteid++;
    this.done = new Promise(r => { this._done = r; });
  }
  check() {
    const now = P9.clock.mono();
    if (this.dying) throw this.dying;
    if (this.stopped) return this.stopped.then(() => this.check());
    if (this.notes.length) {
      const n = this.notes.shift();
      if (n === 'kill' || n === 'sys: kill') { this.dying = new NoteDeath(n); throw this.dying; }
      if (this.notify) {
        let r;
        try { r = this.notify(n); } catch (e) { r = false; }
        if (r) throw err(E.intr);
      }
      this.dying = new NoteDeath(n);
      throw this.dying;
    }
    void now;
  }
  async yield() {
    const now = P9.clock.mono();
    if (now - this.slice > 8) {
      this.cpu += now - this.slice;
      await P9.macrotask();
      this.slice = P9.clock.mono();
    }
    this.check();
  }
  async sys(name, args, fn) {
    const t0 = P9.clock.mono();
    this.cpu += t0 - this.slice;
    const c = this.check(); if (c) await c;
    const st = this.state;
    let r, e = null;
    try { r = await fn(); }
    catch (x) { e = x; }
    this.slice = P9.clock.mono();
    this.state = st === 'Moribund' ? st : 'Running';
    if (this.trace) this.traceln(name, args, e, r);
    if (e) {
      if (e.fatal) throw e;
      if (this.dying) throw this.dying;
      const msg = P9.errstr(e);
      this.errstr = msg;
      if (this.notes.length) { const c2 = this.check(); if (c2) await c2; }
      throw (e instanceof P9.P9Error) ? e : err(msg);
    }
    if (this.notes.length) { const c2 = this.check(); if (c2) await c2; }
    return r;
  }
  traceln(name, args, e, r) {
    const show = x => x instanceof Uint8Array ? x.length + 'b' : typeof x === 'string' ? JSON.stringify(x.length > 40 ? x.slice(0, 40) + '...' : x) : Array.isArray(x) ? '[' + x.map(show).join(' ') + ']' : x === undefined ? '' : typeof x === 'object' && x ? (x.name !== undefined ? '{' + x.name + '}' : '{}') : String(x);
    this.trace.push(this.pid + ' ' + this.text + ' ' + name + '(' + args.map(show).join(', ') + ') = ' + (e ? 'error ' + JSON.stringify(P9.errstr(e)) : show(r)));
  }
  fdchan(fd) {
    const c = this.fgrp.fd[fd];
    if (!c || fd < 0) throw err(E.badfd);
    return c;
  }

  open(name, mode) { return this.sys('open', [name, mode], () => this._open(name, mode)); }
  async _open(name, mode) {
    mode = mode || 0;
    let c;
    if (name[0] === '#' && name[1] === 's' || false) c = await namec(this, name);
    else c = await namec(this, name);
    try { c = await K.copen(this, c, mode); }
    catch (e) { await cclose(c); throw e; }
    return this.fgrp.alloc(c);
  }
  create(name, mode, perm) { return this.sys('create', [name, mode, perm], () => this._create(name, mode, perm)); }
  async _create(name, mode, perm) {
    mode = mode || 0; perm = perm === undefined ? 0o666 : perm;
    if (!(mode & P9.OEXCL)) {
      let c = null;
      try { c = await namec(this, name); } catch (e) { if (e.fatal) throw e; }
      if (c) {
        if (c.isdir && !(perm & P9.DMDIR)) { await cclose(c); throw err(E.isdir); }
        if (c.isdir) { await cclose(c); throw err(E.exist); }
        try { c = await K.copen(this, c, mode | P9.OTRUNC); } catch (e) { await cclose(c); throw e; }
        return this.fgrp.alloc(c);
      }
    }
    const [dir, last] = await namec(this, name, { parent: true });
    let target = dir;
    try {
      if (dir.umh) {
        const m = dir.umh.list.find(x => x.flag & P9.MCREATE);
        if (!m) throw err(E.nocreate);
        target = await cclone(m.to, this);
        target = await domount(this, target, 1);
        if (target.umh) {
          const m2 = target.umh.list.find(x => x.flag & P9.MCREATE) || target.umh.list[0];
          const t2 = await cclone(m2.to, this); await cclose(target); target = t2;
        }
      }
      const c = await cclone(target, this);
      try {
        const r = await rpc(c.srv, { type: 'Tcreate', fid: c.fid, name: last, perm, mode: mode & ~P9.OEXCL }, this);
        c.qid = r.qid; c.mode = mode & 3; c.iounit = r.iounit; c.offset = 0;
        c.path = P9.cleanname(P9.join(dir.path, last));
        c.umh = null;
      } catch (e) { await cclose(c); throw e; }
      return this.fgrp.alloc(c);
    } finally {
      if (target !== dir) await cclose(target);
      await cclose(dir);
    }
  }
  close(fd) {
    return this.sys('close', [fd], async () => {
      const c = this.fdchan(fd);
      if (fd === 1 && this.out) await this.flush();
      this.fgrp.fd[fd] = null;
      await cclose(c);
    });
  }
  read(fd, n) { return this.sys('read', [fd, n], () => this._read(fd, n, -1)); }
  pread(fd, n, off) { return this.sys('pread', [fd, n, off], () => this._read(fd, n, off)); }
  async _read(fd, n, off) {
    if (fd === 0 && this.out && this.out.n) await this._flush();
    const c = this.fdchan(fd);
    return K.cread(this, c, n === undefined ? IOMAX : n, off);
  }
  write(fd, data) { return this.sys('write', [fd, data], () => this._write(fd, data, -1)); }
  pwrite(fd, data, off) { return this.sys('pwrite', [fd, data, off], () => this._write(fd, data, off)); }
  async _write(fd, data, off) {
    if (fd === 2 && this.out && this.out.n) await this._flush();
    const c = this.fdchan(fd);
    return K.cwrite(this, c, P9.utf8(data), off);
  }
  seek(fd, off, type) {
    return this.sys('seek', [fd, off, type], async () => {
      const c = this.fdchan(fd);
      if (c.isdir && !(type === 0 && off === 0)) throw err(E.isdir);
      if (c.pipe) throw err('seek on a stream');
      if (type === 0) c.offset = off;
      else if (type === 1) c.offset += off;
      else if (type === 2) { const d = await K.cstat(this, c); c.offset = d.length + off; }
      if (c.offset < 0) { c.offset = 0; throw err('negative offset'); }
      if (c.isdir) c.ubuf = null;
      return c.offset;
    });
  }
  stat(name) { return this.sys('stat', [name], async () => { const c = await namec(this, name); try { return await K.cstat(this, c); } finally { await cclose(c); } }); }
  fstat(fd) { return this.sys('fstat', [fd], () => K.cstat(this, this.fdchan(fd))); }
  wstat(name, d) { return this.sys('wstat', [name, d], async () => { const c = await namec(this, name); try { await rpc(c.srv, { type: 'Twstat', fid: c.fid, stat: d }, this); } finally { await cclose(c); } }); }
  fwstat(fd, d) { return this.sys('fwstat', [fd, d], async () => { const c = this.fdchan(fd); await rpc(c.srv, { type: 'Twstat', fid: c.fid, stat: d }, this); }); }
  remove(name) {
    return this.sys('remove', [name], async () => {
      const c = await namec(this, name, { nomount: false });
      if (this.pgrp.mnt.has(c.key) || c.umh) { await cclose(c); throw err(E.inuse); }
      try { await rpc(c.srv, { type: 'Tremove', fid: c.fid }, this); }
      finally { c.closed = true; }
    });
  }
  chdir(name) {
    return this.sys('chdir', [name], async () => {
      const c = await namec(this, name);
      if (!c.isdir) { await cclose(c); throw err(E.notdir); }
      const o = this.dot; this.dot = c; await cclose(o);
    });
  }
  fd2path(fd) { return this.sys('fd2path', [fd], async () => this.fdchan(fd).path); }
  dup(ofd, nfd) {
    return this.sys('dup', [ofd, nfd], async () => {
      const c = this.fdchan(ofd);
      if (nfd === undefined || nfd < 0) return this.fgrp.alloc(c.incref());
      if (nfd === ofd) return nfd;
      const old = this.fgrp.fd[nfd];
      if (nfd === 1 && this.out && this.out.n) await this._flush();
      this.fgrp.alloc(c.incref(), nfd);
      if (old) await cclose(old);
      return nfd;
    });
  }
  pipe() {
    return this.sys('pipe', [], async () => {
      const srv = await K.devtab['|'].srv(this, '');
      const root = await attach(srv, '', this.user, '#|', this);
      try {
        const a = await walk(this, root, ['data'], '#|/data');
        const b = await walk(this, root, ['data1'], '#|/data1');
        const ca = await K.copen(this, a, P9.ORDWR), cb = await K.copen(this, b, P9.ORDWR);
        return [this.fgrp.alloc(ca), this.fgrp.alloc(cb)];
      } finally { await cclose(root); }
    });
  }

  bind(nw, old, flag) {
    return this.sys('bind', [nw, old, flag], async () => {
      if (this.pgrp.noattach && nw[0] === '#') throw err(E.perm);
      const c = await namec(this, nw);
      try { await this.cmount(c, old, flag, nw, null, false); }
      finally { await cclose(c); }
    });
  }
  mount(fd, afd, old, flag, aname) {
    return this.sys('mount', [fd, afd, old, flag, aname], async () => {
      if (this.pgrp.noattach) throw err(E.perm);
      const c = this.fdchan(fd);
      const srv = K.mntsrv(this, c);
      let afid;
      if (afd !== undefined && afd >= 0) {
        const ac = this.fdchan(afd);
        if (ac.srv !== srv || !(ac.qid.type & P9.QTAUTH)) throw err('mount: not an authentication file for this connection');
        afid = ac.fid;
      }
      const root = await attach(srv, aname || '', this.user, '#M', this, afid);
      root.path = c.path;
      try { await this.cmount(root, old, flag, c.path, aname || '', true); }
      finally { await cclose(root); }
    });
  }
  fauth(fd, aname) {
    return this.sys('fauth', [fd, aname], async () => {
      if (this.pgrp.noattach) throw err(E.perm);
      const c = this.fdchan(fd);
      const srv = K.mntsrv(this, c);
      await version(srv);
      const afid = newfid(srv);
      const r = await rpc(srv, { type: 'Tauth', afid, uname: this.user, aname: aname || '' }, this);
      const ac = new Chan(srv, afid, r.aqid, '#¡/auth');
      ac.mode = P9.ORDWR;
      return this.fgrp.alloc(ac);
    });
  }
  async cmount(nc, old, flag, src, spec, ismount) {
    const oc = await namec(this, old, { nomount: true });
    try {
      if (!!nc.isdir !== !!oc.isdir) throw err(E.mount);
      const key = oc.key;
      let h = this.pgrp.mnt.get(key);
      const ent = { to: nc.incref(), flag: flag & (P9.MORDER | P9.MCREATE), id: K.mountid++, src, spec, srcmount: ismount };
      if (!h) {
        h = { from: oc.incref(), list: [] };
        this.pgrp.mnt.set(key, h);
        if ((flag & P9.MORDER) !== P9.MREPL) {
          const orig = await cclone(oc, this);
          h.list.push({ to: orig, flag: 0, id: 0, src: oc.path, orig: true });
        }
      }
      h.from.path = oc.path;
      switch (flag & P9.MORDER) {
        case P9.MREPL: for (const m of h.list) await cclose(m.to); h.list = [ent]; break;
        case P9.MBEFORE: h.list.unshift(ent); break;
        case P9.MAFTER: h.list.push(ent); break;
        default: throw err(E.badarg);
      }
      if (!nc.isdir && h.list.length > 1) throw err(E.mount);
    } finally { await cclose(oc); }
  }
  unmount(nw, old) {
    return this.sys('unmount', [nw, old], async () => {
      const oc = await namec(this, old, { nomount: true });
      try {
        const h = this.pgrp.mnt.get(oc.key);
        if (!h) throw err(E.unmount);
        if (nw === null || nw === undefined) {
          for (const m of h.list) await cclose(m.to);
          this.pgrp.mnt.delete(oc.key); await cclose(h.from);
          return;
        }
        const nc = await namec(this, nw).catch(() => null);
        let i = -1;
        if (nc) { i = h.list.findIndex(m => !m.orig && m.to.key === nc.key); await cclose(nc); }
        if (i < 0) { const cn = P9.cleanname(nw[0] === '/' || nw[0] === '#' ? nw : P9.join(this.dot.path, nw)); i = h.list.findIndex(m => !m.orig && m.src === cn); }
        if (i < 0) throw err(E.ismount);
        await cclose(h.list[i].to);
        h.list.splice(i, 1);
        if (!h.list.length || (h.list.length === 1 && h.list[0].orig)) {
          for (const m of h.list) await cclose(m.to);
          this.pgrp.mnt.delete(oc.key); await cclose(h.from);
        }
      } finally { await cclose(oc); }
    });
  }

  rfork(flags, fn) {
    return this.sys('rfork', [flags], async () => {
      if (!(flags & P9.RFPROC)) { this.forkgroups(this, flags); return 0; }
      if (K.procs.size >= K.maxprocs) throw err(E.procs);
      const c = new Proc(this);
      c.fgrp = this.fgrp; this.fgrp.ref++;
      c.pgrp = this.pgrp; this.pgrp.ref++;
      c.egrp = this.egrp; this.egrp.ref++;
      c.dot = this.dot.incref();
      c.notify = null;
      c.out = null;
      this.forkgroups(c, flags);
      if (flags & P9.RFNOTEG) c.noteid = K.nextnoteid++;
      c.nowait = !!(flags & P9.RFNOWAIT);
      if (!c.nowait) this.nchild++;
      K.procs.set(c.pid, c);
      K.run(c, fn);
      return c.pid;
    });
  }
  forkgroups(c, flags) {
    if (flags & (P9.RFFDG | P9.RFCFDG)) {
      const old = c.fgrp;
      c.fgrp = flags & P9.RFCFDG ? new Fgrp() : old.copy();
      K.putfgrp(old);
    }
    if (flags & (P9.RFNAMEG | P9.RFCNAMEG)) {
      const old = c.pgrp;
      if (flags & P9.RFCNAMEG) {
        c.pgrp = new Pgrp();
        c.pgrp.slash = old.slash.incref();
        const d = c.dot; c.dot = old.slash.incref(); K.cclose(d);
      } else c.pgrp = old.copy();
      K.putpgrp(old);
    }
    if (flags & P9.RFNOMNT) c.pgrp.noattach = true;
    if (flags & (P9.RFENVG | P9.RFCENVG)) {
      const old = c.egrp;
      c.egrp = flags & P9.RFCENVG ? new Egrp() : old.copy();
      old.ref--;
    }
    if (flags & P9.RFNOTEG && c === this) this.noteid = K.nextnoteid++;
  }
  exec(name, argv) { return this.sys('exec', [name, argv], () => K.exec(this, name, argv)); }
  exits(msg) { throw new Exit(msg || ''); }
  wait() {
    return this.sys('await', [], async () => {
      if (this.waitq.length) return this.waitq.shift();
      if (!this.nchild) throw err('no living children');
      this.state = 'Await';
      return new Promise((res, rej) => {
        this.waiters.push(res);
        this.pending = { flush: e => { const i = this.waiters.indexOf(res); if (i >= 0) this.waiters.splice(i, 1); rej(e); } };
      }).finally(() => { this.pending = null; });
    });
  }
  sleep(ms) {
    return this.sys('sleep', [ms], () => {
      this.state = 'Sleep';
      return new Promise((res, rej) => {
        const t = setTimeout(res, Math.max(0, ms));
        this.pending = { flush: e => { clearTimeout(t); rej(e); } };
      }).finally(() => { this.pending = null; });
    });
  }
  alarm(ms) {
    return this.sys('alarm', [ms], async () => {
      if (this.alarmt) clearTimeout(this.alarmt);
      this.alarmt = ms > 0 ? setTimeout(() => { this.alarmt = null; K.postnote(this, 'alarm'); }, ms) : null;
      return 0;
    });
  }
  setnotify(fn) { this.notify = fn; }
}
K.Proc = Proc;

K.helper = function (p) {
  const h = Object.create(Proc.prototype);
  Object.assign(h, { pid: 0, user: p.user, text: 'helper', args: [], notes: [], waitq: [], waiters: [], state: 'Running', slice: P9.clock.mono(), cpu: 0, noteid: -1 });
  h.pgrp = p.pgrp; p.pgrp.ref++;
  h.fgrp = new Fgrp(); h.egrp = p.egrp; h.dot = p.dot.incref();
  return h;
};
K.helperdone = function (h) { K.putfgrp(h.fgrp); cclose(h.dot); K.putpgrp(h.pgrp); };

K.putfgrp = function (g) { if (--g.ref === 0) for (const c of g.fd) if (c) cclose(c); };
K.putpgrp = function (g) {
  if (--g.ref > 0) return;
  for (const h of g.mnt.values()) { for (const m of h.list) cclose(m.to); cclose(h.from); }
  g.mnt.clear();
  if (g.slash) cclose(g.slash);
};

K.postnote = function (p, note, force) {
  if (!p || p.state === 'Moribund') throw err(E.noproc);
  note = String(note).slice(0, P9.NOTEMAX);
  if (p.notes.length > 32) return false;
  if (note === 'kill') { p.dying = new NoteDeath('kill'); }
  else p.notes.push(note);
  if (p.stopped && note === 'kill') { const s = p.stoppedres; p.stopped = null; s && s(); }
  if (p.pending) {
    const pe = p.pending;
    if (pe.srv && pe.tag !== undefined) pe.srv.rpc({ type: 'Tflush', tag: nexttag(pe.srv), oldtag: pe.tag }).catch(() => { });
    pe.flush(err(E.intr));
  }
  void force;
  return true;
};
K.postnotepg = function (noteid, note) {
  for (const p of K.procs.values()) if (p.noteid === noteid && p.state !== 'Moribund') { try { K.postnote(p, note); } catch (e) { } }
};

K.run = function (p, fn) {
  (async () => {
    let msg = '';
    await P9.macrotask();
    try {
      p.slice = P9.clock.mono();
      const c = p.check(); if (c) await c;
      const r = await fn(p);
      msg = r === undefined || r === null || r === 0 || r === true ? '' : r === false ? 'false' : String(r);
    } catch (e) {
      if (e instanceof Exit) msg = e.msg;
      else if (e instanceof NoteDeath) msg = e.note;
      else { msg = 'sys: ' + P9.errstr(e); K.kprint(p.text + ' ' + p.pid + ': ' + msg + (e && e.stack && !(e instanceof P9.P9Error) ? '\n' + String(e.stack).split('\n').slice(0, 4).join('\n') : '')); }
    }
    await K.exitproc(p, msg);
  })();
  return p;
};
K.exitproc = async function (p, msg) {
  try { await p._flush(); } catch (e) { }
  p.state = 'Moribund';
  if (p.alarmt) clearTimeout(p.alarmt);
  p.exitmsg = msg;
  const fg = p.fgrp, pg = p.pgrp;
  K.putfgrp(fg);
  if (p.dot) cclose(p.dot);
  K.putpgrp(pg);
  p.egrp.ref--;
  const now = P9.clock.mono();
  p.cpu += Math.max(0, now - p.slice);
  const w = { pid: p.pid, time: [Math.round(p.cpu), 0, Math.round(now - p.start)], msg: msg ? p.text + ' ' + p.pid + ': ' + msg : '' };
  w.status = msg;
  const par = p.parent;
  if (par && !p.nowait && par.state !== 'Moribund') {
    par.nchild--;
    par.ccpu += p.cpu + p.ccpu;
    if (par.waiters.length) par.waiters.shift()(w);
    else { par.waitq.push(w); if (par.waitq.length > 100) par.waitq.shift(); }
  }
  K.procs.delete(p.pid);
  p._done(w);
};

K.copen = async function (p, c, mode) {
  if (c.umh && c.isdir) {
    if ((mode & 3) !== P9.OREAD && (mode & 3) !== P9.OEXEC) throw err(E.isdir);
    c.mode = mode & 3; c.offset = 0;
    return c;
  }
  const r = await rpc(c.srv, { type: 'Topen', fid: c.fid, mode }, p);
  c.qid = r.qid; c.mode = mode & 3; c.iounit = r.iounit; c.offset = 0;
  if (c.srv.onopen) c.srv.onopen(c, p);
  if (c.srv.isdevsrv && !c.isdir) {
    const pc = c.srv.posted(c.qid.path);
    if (pc) { await cclose(c); return pc.incref(); }
  }
  if (c.srv.ondup) { const d = c.srv.ondup(c, p); if (d) { await cclose(c); return d; } }
  return c;
};
async function unionread(p, c) {
  const seen = new Set(), all = [];
  for (const m of c.umh.list) {
    let mc;
    try {
      if (m.to.key !== c.umh.from.key) { mc = await cclone(m.to, p); mc = await domount(p, mc, 1); }
      else mc = await cclone(m.to, p);
      let ents;
      if (mc.umh) { ents = P9.unpackdirs(await unionread(p, mc)); }
      else {
        await rpc(mc.srv, { type: 'Topen', fid: mc.fid, mode: P9.OREAD }, p);
        ents = [];
        let off = 0;
        for (;;) {
          const r = await rpc(mc.srv, { type: 'Tread', fid: mc.fid, offset: off, count: IOMAX }, p);
          if (!r.data.length) break;
          off += r.data.length;
          for (const d of P9.unpackdirs(r.data)) ents.push(d);
        }
      }
      for (const d of ents) if (!seen.has(d.name)) { seen.add(d.name); all.push(d); }
    } catch (e) { if (e.fatal) throw e; }
    finally { if (mc) await cclose(mc); }
  }
  const w = new P9.Buf(all.length * 64 + 16);
  for (const d of all) w.bytes(P9.packdir(d));
  return w.done().slice();
}
K.cread = async function (p, c, n, off) {
  if (c.mode === -1 || c.mode === P9.OWRITE) throw err(E.notopen);
  const o = off >= 0 ? off : c.offset;
  let data;
  if (c.umh && c.isdir) {
    if (o === 0 || !c.ubuf) c.ubuf = await unionread(p, c);
    let end = o, b = c.ubuf;
    while (end < b.length) { const sz = b[end] | (b[end + 1] << 8); if (end + sz + 2 - o > n) break; end += sz + 2; }
    data = b.subarray(o, end);
  } else {
    if (p) p.state = 'Wakeme';
    const r = await rpc(c.srv, { type: 'Tread', fid: c.fid, offset: o, count: Math.min(n, IOMAX) }, p);
    data = r.data;
  }
  if (off < 0) c.offset += data.length;
  return data;
};
K.cwrite = async function (p, c, data, off) {
  if (c.mode === -1 || c.mode === P9.OREAD) throw err(E.notopen);
  let o = off >= 0 ? off : c.offset, done = 0;
  if (p) p.state = 'Wakeme';
  do {
    const chunk = data.subarray(done, done + IOMAX);
    const r = await rpc(c.srv, { type: 'Twrite', fid: c.fid, offset: o + done, data: chunk }, p);
    if (r.count === 0 && chunk.length) break;
    done += r.count;
  } while (done < data.length);
  if (off < 0) c.offset += done;
  return done;
};
K.cstat = async function (p, c) {
  const r = await rpc(c.srv, { type: 'Tstat', fid: c.fid }, p);
  return r.stat;
};

K.mntsrv = function (p, c) {
  if (c.localsrv) return c.localsrv;
  if (c.pipe && c.pipe.localsrv && c.pipe.localsrv[c.side ^ 1]) {
    const srv = c.pipe.localsrv[c.side ^ 1];
    if (!srv._conn) srv._conn = c.incref();
    return srv;
  }
  if (c.mnt) return c.mnt;
  if (!P9.MntClient || c.isdir || !(c.pipe || c.srv.devchar === 'I')) throw err('mount: not a 9P connection');
  c.mnt = new P9.MntClient(c);
  return c.mnt;
};

P9.progs = {};
P9.prog = function (name, fn, man) {
  P9.progs[name] = fn;
  if (man) P9.defman(1, name, man);
};
K.exec = async function (p, name, argv, depth) {
  depth = depth || 0;
  if (P9.late && !P9.lateloaded) await P9.late;
  if (depth > 4) throw err('exec header loop');
  const fd = await p._open(name, P9.OEXEC);
  let head, image = null;
  try {
    head = await K.cread(p, p.fgrp.fd[fd], 512, 0);
    if (P9.J && P9.J.isjout(head)) {
      const bufs = [head];
      let n = head.length;
      for (;;) {
        const b = await K.cread(p, p.fgrp.fd[fd], 65536, n);
        if (!b.length) break;
        bufs.push(b); n += b.length;
        if (n > P9.J.MEMMAX) throw err('exec: file too large');
      }
      image = P9.concat(bufs, n);
    }
  } finally { const c = p.fgrp.fd[fd]; p.fgrp.fd[fd] = null; await cclose(c); }
  if (image) {
    if (p.hang) { p.stopped = new Promise(r => { p.stoppedres = r; }); p.state = 'Stopped'; }
    await P9.J.exec(p, image, name, argv);
    throw new Exit('');
  }
  const s = P9.str(head);
  const nl = s.indexOf('\n');
  const line = nl < 0 ? s : s.slice(0, nl);
  if (!line.startsWith('#!')) throw err('exec header invalid');
  const f = line.slice(2).trim().split(/[ \t]+/);
  if (f[0] === '/sys/js') {
    const fn = P9.progs[f[1]];
    if (!fn) throw err('exec: no such program: ' + f[1]);
    p.args = argv.slice();
    p.text = f[1];
    p.vm = null;
    if (p.hang) { p.stopped = new Promise(r => { p.stoppedres = r; }); p.state = 'Stopped'; }
    const st = await fn(p);
    await p._flush();
    throw new Exit(st === undefined || st === null || st === 0 || st === true ? '' : st === false ? 'false' : String(st));
  }
  const cn = P9.cleanname(name[0] === '/' || name[0] === '#' ? name : P9.join(p.dot.path, name));
  return K.exec(p, f[0], f.concat([cn], argv.slice(1)), depth + 1);
};

Proc.prototype.print = function (s) {
  const b = P9.utf8(s);
  if (!this.out) this.out = { bufs: [], n: 0 };
  this.out.bufs.push(b); this.out.n += b.length;
  if (this.out.n >= 16384) return this.flush();
  return null;
};
Proc.prototype._flush = async function () {
  if (!this.out || !this.out.n) return;
  const d = P9.concat(this.out.bufs, this.out.n);
  this.out = { bufs: [], n: 0 };
  const c = this.fgrp && this.fgrp.fd[1];
  if (!c) return;
  await K.cwrite(this, c, d, -1);
};
Proc.prototype.flush = function () { return this.sys('write', [1, '<bio>'], () => this._flush()); };
Proc.prototype.eprint = async function (s) { await this.flush().catch(() => { }); try { await this.write(2, s); } catch (e) { if (e.fatal) throw e; } };
})();

window.P9.defman(2, 'intro', `
NAME
     intro - introduction to the system calls

SYNOPSIS
     fd = await p.open(name, mode)      p.create(name, mode, perm)
     await p.read(fd, n)  p.write(fd, data)  p.pread  p.pwrite
     await p.seek(fd, off, type)  p.close(fd)  p.dup(old, new)
     await p.stat(name)  p.fstat(fd)  p.wstat(name, dir)  p.remove(name)
     await p.bind(new, old, flag)  p.mount(fd, afd, old, flag, aname)
     await p.unmount(new, old)  p.chdir(name)  p.fd2path(fd)
     [r, w] = await p.pipe()
     pid = await p.rfork(flags, fn)  p.exec(name, argv)  p.exits(msg)
     w = await p.wait()  p.sleep(ms)  p.alarm(ms)  p.setnotify(fn)

DESCRIPTION
     A program is an async JavaScript function (p) => status,
     where p is its process. The methods of p are the system
     calls; there is no other way for a program to reach the
     outside. Every call is a 9P conversation with a file
     server (see intro(5)).

     Errors are thrown as P9Error with the Plan 9 error text:
     'file does not exist', 'permission denied', ... A note
     posted to the process ends a blocked call with
     'interrupted' and, unless caught with setnotify, kills the
     process at its next call. Exits(msg) ends the process;
     an empty message means success.

     Rfork(flags) with RFPROC runs fn(child) in a new process
     sharing or copying groups: RFNAMEG copies the name space,
     RFCNAMEG gives a clean one (just #/), RFENVG and RFCENVG
     the environment, RFFDG and RFCFDG the descriptors,
     RFNOTEG a new note group, RFNOWAIT no wait message,
     RFNOMNT forbids mounts and # names. Without RFPROC it
     changes the calling process.

     There is no kill call: write kill to /proc/n/ctl.

     Long computations call p.yield(), which gives the browser
     a turn every 8ms; the interpreters (rc and others) do so.

     Programs in C, compiled by jc(1) for the j machine (j(6)),
     make the same calls through the C library, with Plan 9's
     names and numbers: open(2), read(2), stat(2), bind(2),
     fork(2), exec(2), wait(2), notify(2), errstr(2) and the
     rest. The library's other pages: print(2), malloc(2),
     string(2), memory(2), rune(2), atoi(2), math(2),
     qsort(2), bio(2), arg(2), exits(2), dirread(2), dial(2),
     getenv(2), ctype(2).
     Its source is /sys/src/libc, its headers /sys/include.

SEE ALSO
     intro(3), intro(5), proc(3), j(6)
`);
