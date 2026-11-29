// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const devtab = K.devtab;

P9.files = {};
P9.file = function (path, text, mode) { P9.files[path] = { text, mode: mode || 0o444 }; };

function imagetree() {
  const root = S.dir({});
  const mkdirs = (path) => {
    let d = root;
    for (const e of path.split('/').filter(Boolean)) {
      if (!d.kids[e]) d.kids[e] = S.dir({});
      d = d.kids[e];
    }
    return d;
  };
  for (const m of ['bin', 'dev', 'env', 'fd', 'mnt/term', 'mnt/wsys', 'mnt/acme', 'mnt/plumb', 'mnt/factotum', 'mnt/venti', 'mnt/chat', 'n/dump', 'net', 'proc', 'root', 'srv', 'tmp', 'sys/man', 'sys/src', 'rc/bin', 'lib']) mkdirs(m);
  const file = (data, mode) => {
    const b = P9.utf8(data);
    return S.file({ mode, read: (f, off, n) => P9.readbytes(b, off, n), size: b.length });
  };
  const bin = mkdirs('bin');
  for (const name of Object.keys(P9.progs).sort()) {
    const fn = P9.progs[name];
    let lazy = null;
    const get = () => lazy || (lazy = P9.utf8('#!/sys/js ' + name + '\n\n' + fn.toString() + '\n'));
    bin.kids[name] = S.file({ mode: 0o555, read: (f, off, n) => P9.readbytes(get(), off, n), length: () => get().length });
  }
  for (const key of Object.keys(P9.man).sort()) {
    const [sec, name] = key.split('/');
    mkdirs('sys/man/' + sec).kids[name] = file(P9.man[key], 0o444);
  }
  for (const path of Object.keys(P9.files).sort()) {
    const f = P9.files[path];
    mkdirs(P9.dirname(path)).kids[P9.basename(path)] = file(typeof f.text === 'function' ? f.text() : f.text, f.mode);
  }
  return root;
}
let image = null;
devtab['/'] = { name: 'root', srv: () => image || (image = new P9.Synth('root', '/', imagetree(), { uid: 'sys' })) };
K.reimage = () => { image = null; };
K.imagemerge = function () {
  if (!image) return;
  const merge = (old, nw) => {
    for (const [name, kid] of Object.entries(nw.kids)) {
      const have = old.kids[name];
      if (have && have.dir && kid.dir) merge(have, kid);
      else old.kids[name] = kid;
    }
  };
  merge(image.root, imagetree());
};

const sysfile = (name, fn) => S.text(async () => { if (P9.probed) await P9.probed; return String(fn()) + '\n'; });
function hostinfo() {
  const I = P9.INFO || {};
  const kv = {
    os: () => I.os + (I.osver ? ' ' + I.osver : ''),
    arch: () => I.arch,
    model: () => I.model || 'unknown',
    browser: () => I.browser,
    cores: () => I.cores,
    mem: () => I.memEst ? 'unknown' : I.memGB + ' GiB',
    gpu: () => I.gpu || 'unknown',
    screen: () => I.screen + ' ' + I.depth + 'bpp ' + I.dpr + 'x',
    touch: () => I.touch,
    locale: () => I.lang,
    tz: () => I.tz,
    net: () => I.online ? (I.net ? I.net.type + ' ' + I.net.down + 'Mbit/s ' + I.net.rtt + 'ms' : 'online') : 'offline',
    battery: () => I.battery ? I.battery.pct + '% ' + (I.battery.charging ? 'charging' : 'discharging') : 'none',
    storage: () => (I.quota ? I.usage + ' ' + I.quota : 'unknown'),
    ua: () => I.ua,
  };
  const kids = {};
  for (const k of Object.keys(kv)) kids[k] = sysfile(k, kv[k]);
  kids.ctl = S.ctl(() => 'refresh\n', async (f, line) => {
    if (line !== 'refresh') throw err(E.ctl);
    if (P9.probe) Object.assign(P9.INFO, await P9.probe(true));
  });
  return S.dir(kids);
}
function cputime(p) {
  if (!p) return '0 0 0 0 0 0';
  const now = P9.clock.mono();
  const f = x => String(Math.round(x)).padStart(11);
  return [p.cpu + (now - p.slice), 0, now - p.start, p.ccpu, 0, 0].map(f).join(' ');
}
let syscalls = 0;
K.countsys = () => syscalls++;
function constree() {
  const kids = {
    cons: S.file({
      mode: 0o660,
      read: async (f, off, n, signal) => { if (!K.screen || !K.screen.readcons) throw err('console in use by window system'); return K.screen.readcons(n, signal); },
      write: (f, off, data) => { if (K.screen) K.screen.writecons(data); return data.length; },
    }),
    consctl: S.file({ mode: 0o220, write: (f, off, d) => d.length }),
    cputime: S.text(f => cputime(f.proc)),
    drivers: S.text(() => Object.keys(devtab).sort().map(c => '#' + c + ' ' + devtab[c].name).join('\n') + '\n'),
    hostowner: S.text(() => P9.USER),
    kmesg: S.text(() => K.kmesg.join('\n') + (K.kmesg.length ? '\n' : '')),
    null: S.file({ mode: 0o666, read: () => P9.EMPTY, write: (f, o, d) => d.length }),
    zero: S.file({ mode: 0o444, read: (f, o, n) => new Uint8Array(Math.min(n, 8192)) }),
    random: S.file({ mode: 0o444, read: (f, o, n) => P9.entropy.fill(new Uint8Array(Math.min(n, 8192))) }),
    osversion: S.text(() => P9.NAME + ' ' + P9.VERSION),
    pgrpid: S.text(f => f.proc ? String(f.proc.noteid) : '0'),
    pid: S.text(f => f.proc ? String(f.proc.pid) : '0'),
    ppid: S.text(f => f.proc ? String(f.proc.ppid) : '0'),
    reboot: S.file({ mode: 0o220, write: (f, o, d) => { if (P9.str(d).trim() !== 'reboot') throw err(E.ctl); setTimeout(() => K.reboot && K.reboot(), 0); return d.length; } }),
    sysname: S.file({
      mode: 0o664, read: (f, o, n) => P9.readbytes(K.sysname, o, n),
      write: (f, o, d) => { const s = P9.str(d).trim(); if (!s || s.length > 64) throw err(E.badarg); K.sysname = s; return d.length; },
    }),
    sysstat: S.text(() => [0, syscalls, 0, syscalls, 0, 0, 0, Math.min(1000, K.procs.size * 100), 0, 0].map(x => String(x).padStart(11)).join(' ') + '\n'),
    time: S.text(() => {
      const ms = P9.clock.now(), t = Math.round((P9.clock.mono() - K.booted));
      return [Math.floor(ms / 1000), BigInt(Math.floor(ms)) * 1000000n, t, 1000].map(x => String(x).padStart(12)).join(' ');
    }),
    user: S.text(f => f.proc ? f.proc.user : P9.USER),
    config: S.text(() => ['# ' + P9.NAME + ' ' + P9.VERSION + ' kernel configuration', 'dev', ...Object.keys(devtab).sort().map(c => '\t' + devtab[c].name + '\t#' + c), 'ip', '\tweb ws', 'misc', '\tconsole window', ''].join('\n')),
    sys: hostinfo(),
  };
  return S.dir(kids);
}
let cons = null;
devtab.c = { name: 'cons', srv: () => cons || (cons = new P9.Synth('cons', 'c', constree())) };

let rnd = null, tm = null;
devtab.r = { name: 'random', srv: () => rnd || (rnd = new P9.Synth('random', 'r', S.dir({ random: S.file({ mode: 0o444, read: (f, o, n) => P9.entropy.fill(new Uint8Array(Math.min(n, 8192))) }) }))) };
devtab.t = { name: 'time', srv: () => tm || (tm = new P9.Synth('time', 't', S.dir({ time: constree().kids.time }))) };

class EnvSrv extends P9.Srv {
  constructor(eg) { super('env', 'e'); this.eg = eg; this.qp = new Map(); this.np = 1; }
  qpath(name) { let q = this.qp.get(name); if (!q) { q = this.np++; this.qp.set(name, q); } return q; }
  async attach() { return { name: null, qid: P9.qid(P9.QTDIR, 0, 0) }; }
  async walk1(f, name) {
    if (name === '..') return { name: null, qid: P9.qid(P9.QTDIR, 0, 0) };
    if (f.name !== null || !this.eg.vars.has(name)) throw err(E.noent);
    return { name, qid: P9.qid(0, 0, this.qpath(name)) };
  }
  dir(name) {
    const v = name === null ? null : this.eg.vars.get(name);
    return { type: 101, dev: this.dev, qid: name === null ? P9.qid(P9.QTDIR, 0, 0) : P9.qid(0, 0, this.qpath(name)), mode: name === null ? P9.DMDIR | 0o775 : 0o664, atime: P9.sec(), mtime: P9.sec(), length: v ? v.length : 0, name: name === null ? '/' : name, uid: P9.USER, gid: P9.USER, muid: P9.USER };
  }
  async open(f, mode) {
    if (f.name !== null && !this.eg.vars.has(f.name)) throw err(E.noent);
    if (f.name !== null && (mode & P9.OTRUNC)) this.eg.vars.set(f.name, P9.EMPTY);
  }
  async create(f, name, perm, mode) {
    if (f.name !== null) throw err(E.notdir);
    if (perm & P9.DMDIR) throw err(E.perm);
    if (this.eg.vars.size > 2048) throw err(E.nomem);
    this.eg.vars.set(name, P9.EMPTY);
    return { name, qid: P9.qid(0, 0, this.qpath(name)) };
  }
  async read(f, off, n) {
    if (f.name === null) return this.dirread(f, off, n, () => [...this.eg.vars.keys()].map(k => this.dir(k)));
    return P9.readbytes(this.eg.vars.get(f.name) || P9.EMPTY, off, n);
  }
  async write(f, off, data) {
    const old = this.eg.vars.get(f.name);
    if (old === undefined) throw err(E.noent);
    const end = off + data.length;
    if (end > 16 * 1024 * 1024) throw err(E.nomem);
    const nv = new Uint8Array(Math.max(old.length, end));
    nv.set(old); nv.set(data, off);
    this.eg.vars.set(f.name, nv);
    return data.length;
  }
  async remove(f) { if (f.name === null) throw err(E.perm); this.eg.vars.delete(f.name); }
  async stat(f) { return this.dir(f.name); }
  async wstat(f, d) {
    if (d.name && d.name !== f.name && f.name !== null) {
      if (d.name.includes('/') || d.name === '.' || d.name === '..') throw err(E.badname);
      if (this.eg.vars.has(d.name)) throw err(E.exist);
      const v = this.eg.vars.get(f.name); this.eg.vars.delete(f.name); this.eg.vars.set(d.name, v); f.name = d.name;
    }
    if (d.length === 0 && f.name !== null) this.eg.vars.set(f.name, P9.EMPTY);
  }
}
devtab.e = { name: 'env', srv: p => p.egrp.srv || (p.egrp.srv = new EnvSrv(p.egrp)) };

const PIPEMAX = 65536;
class PipeSrv extends P9.Srv {
  constructor() {
    super('pipe', '|');
    this.q = [[], []]; this.n = [0, 0]; this.rd = [[], []]; this.wr = [[], []];
    this.opens = [0, 0]; this.everopen = [false, false]; this.localsrv = [null, null];
  }
  async attach() { return { side: -1, qid: P9.qid(P9.QTDIR, 0, 0) }; }
  async walk1(f, name) {
    if (f.side !== -1) throw err(E.notdir);
    if (name === 'data') return { side: 0, qid: P9.qid(0, 0, 1) };
    if (name === 'data1') return { side: 1, qid: P9.qid(0, 0, 2) };
    if (name === '..') return { side: -1, qid: P9.qid(P9.QTDIR, 0, 0) };
    throw err(E.noent);
  }
  dir(side) { return { type: 124, dev: this.dev, qid: side < 0 ? P9.qid(P9.QTDIR, 0, 0) : P9.qid(0, 0, side + 1), mode: side < 0 ? P9.DMDIR | 0o500 : 0o600, atime: P9.sec(), mtime: P9.sec(), length: side < 0 ? 0 : this.n[side], name: side < 0 ? '.' : side ? 'data1' : 'data', uid: P9.USER, gid: P9.USER, muid: P9.USER }; }
  async stat(f) { return this.dir(f.side); }
  async open(f) { if (f.side >= 0) { this.opens[f.side]++; this.everopen[f.side] = true; } }
  onopen(c) { const f = this.fids.get(c.fid); if (f && f.side >= 0) { c.pipe = this; c.side = f.side; } }
  wake(list) { const l = list.splice(0); for (const r of l) r(); }
  async clunk(f) {
    if (f.side < 0 || f.mode === -1) return;
    this.opens[f.side]--;
    if (!this.opens[f.side]) { this.wake(this.rd[f.side ^ 1]); this.wake(this.wr[f.side ^ 1]); this.wake(this.rd[f.side]); this.wake(this.wr[f.side]); }
  }
  async read(f, off, n, signal) {
    if (f.side < 0) return this.dirread(f, off, n, () => [this.dir(0), this.dir(1)]);
    const s = f.side, q = this.q[s];
    while (!q.length) {
      if (!this.opens[s ^ 1] && this.everopen[s ^ 1]) return P9.EMPTY;
      await this.block(this.rd[s], signal);
    }
    let m = q[0];
    if (m.length > n) { q[0] = m.subarray(n); m = m.subarray(0, n); }
    else q.shift();
    this.n[s] -= m.length;
    this.wake(this.wr[s]);
    return m;
  }
  async write(f, off, data, signal) {
    const s = f.side ^ 1;
    if (!data.length) return 0;
    for (;;) {
      if (!this.opens[s]) {
        if (f.proc) { try { K.postnote(f.proc, 'sys: write on closed pipe'); } catch (e) { } }
        throw err(E.pipe);
      }
      if (this.n[s] < PIPEMAX) break;
      await this.block(this.wr[s], signal);
    }
    this.q[s].push(data.slice());
    this.n[s] += data.length;
    this.wake(this.rd[s]);
    return data.length;
  }
  block(list, signal) {
    return new Promise((res, rej) => {
      if (signal && signal.aborted) return rej(err(E.intr));
      const w = () => { if (signal) signal.removeEventListener('abort', ab); res(); };
      const ab = () => { const i = list.indexOf(w); if (i >= 0) list.splice(i, 1); rej(err(E.intr)); };
      list.push(w);
      if (signal) signal.addEventListener('abort', ab, { once: true });
    });
  }
}
devtab['|'] = { name: 'pipe', srv: () => new PipeSrv() };
P9.PipeSrv = PipeSrv;

class SrvSrv extends P9.Srv {
  constructor() { super('srv', 's'); this.ents = new Map(); this.np = 1; this.isdevsrv = true; }
  async attach() { return { ent: null, qid: P9.qid(P9.QTDIR, 0, 0) }; }
  async walk1(f, name) {
    if (name === '..') return { ent: null, qid: P9.qid(P9.QTDIR, 0, 0) };
    if (f.ent) throw err(E.notdir);
    const e = this.ents.get(name);
    if (!e) throw err(E.noent);
    return { ent: e, qid: P9.qid(0, 0, e.path) };
  }
  dir(e) { return { type: 115, dev: this.dev, qid: e ? P9.qid(0, 0, e.path) : P9.qid(P9.QTDIR, 0, 0), mode: e ? e.mode : P9.DMDIR | 0o777, atime: P9.sec(), mtime: e ? e.mtime : P9.sec(), length: 0, name: e ? e.name : '#s', uid: e ? e.uid : P9.USER, gid: e ? e.uid : P9.USER, muid: e ? e.uid : P9.USER }; }
  async stat(f) { return this.dir(f.ent); }
  async open(f, mode) { if (f.ent && !f.ent.chan && (mode & 3) === P9.OREAD) throw err('srv file not posted'); }
  posted(path) { for (const e of this.ents.values()) if (e.path === path) return e.chan; return null; }
  async create(f, name, perm) {
    if (f.ent) throw err(E.notdir);
    if (this.ents.has(name)) throw err(E.exist);
    if (this.ents.size > 1024) throw err(E.nomem);
    const e = { name, path: this.np++, chan: null, mode: perm & 0o777, uid: f.uname, mtime: P9.sec() };
    this.ents.set(name, e);
    return { ent: e, qid: P9.qid(0, 0, e.path) };
  }
  async write(f, off, data) {
    const e = f.ent;
    if (!e) throw err(E.isdir);
    if (e.chan) throw err('srv file already posted');
    const fd = parseInt(P9.str(data), 10);
    if (!f.proc || isNaN(fd)) throw err(E.badarg);
    const c = f.proc.fdchan(fd);
    e.chan = c.incref();
    if (c.path.startsWith('#|') || c.path.startsWith('/net/')) c.path = '#s/' + e.name;
    return data.length;
  }
  async read(f, off, n) {
    if (!f.ent) return this.dirread(f, off, n, () => [...this.ents.values()].map(e => this.dir(e)));
    throw err(E.perm);
  }
  async remove(f) {
    if (!f.ent) throw err(E.perm);
    this.ents.delete(f.ent.name);
    if (f.ent.chan) K.cclose(f.ent.chan);
  }
  post(name, chan) {
    if (this.ents.has(name)) throw err(E.exist);
    const e = { name, path: this.np++, chan, mode: 0o666, uid: P9.USER, mtime: P9.sec() };
    this.ents.set(name, e);
  }
}
let srvdev = null;
devtab.s = { name: 'srv', srv: () => srvdev || (srvdev = new SrvSrv()) };
K.srvdev = () => devtab.s.srv();

K.postsrv = async function (name, srv) {
  const pipe = new PipeSrv();
  const root = await K.attach(pipe, '', P9.USER, '#|');
  const end = async (wn, q, path) => {
    const fid = K.newfid(pipe);
    await pipe.rpc({ type: 'Twalk', tag: 1, fid: root.fid, newfid: fid, wname: [wn] });
    const c = new K.Chan(pipe, fid, P9.qid(0, 0, q), path);
    return K.copen(null, c, P9.ORDWR);
  };
  const a = await end('data', 1, '#s/' + name), b = await end('data1', 2, '#|/data1');
  await K.cclose(root);
  pipe.localsrv[1] = srv;
  P9.servechan(b, srv);
  K.srvdev().post(name, a);
  return a;
};

const MAXINFLIGHT = 256;
P9.servechan = function (c, srv, p, out) {
  const ms = new P9.MsgStream();
  out = out || c;
  let wq = Promise.resolve(), inflight = 0, room = null;
  const reply = r => { const b = P9.pack(r); wq = wq.then(() => K.cwrite(p || null, out, b, -1)).catch(() => { }); return wq; };
  return (async () => {
    for (;;) {
      let b;
      try { b = await K.cread(p || null, c, P9.MSIZE, -1); } catch (e) { break; }
      if (!b.length) break;
      let msgs;
      try { msgs = ms.push(b); } catch (e) { break; }
      for (const raw of msgs) {
        let m;
        try { m = P9.unpack(raw); } catch (e) { continue; }
        if (!/^T/.test(m.type)) continue;
        while (inflight >= MAXINFLIGHT) await new Promise(r => { room = r; });
        inflight++;
        srv.rpc(m).then(r => r, e => ({ type: 'Rerror', tag: m.tag, ename: P9.errstr(e) }))
          .then(r => { r.tag = m.tag; return reply(r); })
          .catch(() => { })
          .then(() => { inflight--; if (room) { const r = room; room = null; r(); } });
      }
    }
    if (srv.hangup) { try { await srv.hangup(); } catch (e) { } }
  })();
};

class DupSrv extends P9.Srv {
  constructor() { super('dup', 'd'); }
  async attach() { return { n: -1, qid: P9.qid(P9.QTDIR, 0, 0) }; }
  async walk1(f, name) {
    if (name === '..') return { n: -1, qid: P9.qid(P9.QTDIR, 0, 0) };
    const m = /^(\d+)(ctl)?$/.exec(name);
    if (!m || f.n !== -1) throw err(E.noent);
    const n = +m[1];
    const p = f.proc;
    if (!p || !p.fgrp.fd[n]) throw err(E.noent);
    return { n, ctl: !!m[2], qid: P9.qid(0, 0, n * 2 + (m[2] ? 1 : 0) + 1) };
  }
  ents(p) {
    const out = [];
    p.fgrp.fd.forEach((c, i) => {
      if (!c) return;
      const md = [0o400, 0o200, 0o600, 0o500][c.mode & 3] || 0o400;
      out.push({ type: 100, dev: this.dev, qid: P9.qid(0, 0, i * 2 + 1), mode: md, atime: P9.sec(), mtime: P9.sec(), length: 0, name: String(i), uid: p.user, gid: p.user, muid: p.user });
      out.push({ type: 100, dev: this.dev, qid: P9.qid(0, 0, i * 2 + 2), mode: 0o400, atime: P9.sec(), mtime: P9.sec(), length: 0, name: i + 'ctl', uid: p.user, gid: p.user, muid: p.user });
    });
    return out;
  }
  async stat(f) {
    if (f.n < 0) return { type: 100, dev: this.dev, qid: f.qid, mode: P9.DMDIR | 0o555, atime: P9.sec(), mtime: P9.sec(), length: 0, name: '#d', uid: P9.USER, gid: P9.USER, muid: P9.USER };
    return this.ents(f.proc).find(d => d.qid.path === f.qid.path) || (() => { throw err(E.noent); })();
  }
  async open(f, mode) { if (f.n >= 0 && !f.ctl) f.want = mode & 3; }
  ondup(c, p) {
    const f = this.fids.get(c.fid);
    if (!f || f.n < 0 || f.ctl) return null;
    const oc = p.fgrp.fd[f.n];
    if (!oc) throw err(E.badfd);
    if (oc.mode !== P9.ORDWR && f.want !== oc.mode && f.want !== P9.OREAD - 0 + (oc.mode === P9.OEXEC ? 3 : oc.mode)) throw err(E.perm);
    return oc.incref();
  }
  async read(f, off, n) {
    if (f.n < 0) return this.dirread(f, off, n, () => this.ents(f.proc));
    if (!f.ctl) throw err(E.perm);
    const c = f.proc.fgrp.fd[f.n];
    if (!c) throw err(E.badfd);
    return P9.readbytes(K.fdline(f.n, c) + '\n', off, n);
  }
}
let dupdev = null;
devtab.d = { name: 'dup', srv: () => dupdev || (dupdev = new DupSrv()) };
K.fdline = (i, c) => String(i).padStart(3) + ' ' + ('r w rwx'.split(' ')[c.mode] || 'r').padEnd(2) + ' ' + c.srv.devchar + ' ' + String(c.srv.dev).padStart(4) + ' (' + Number(c.qid.path).toString(16).padStart(16, '0') + ' ' + c.qid.vers + ' ' + c.qid.type.toString(16).padStart(2, '0') + ') ' + String(c.iounit).padStart(5) + ' ' + String(c.offset).padStart(8) + ' ' + c.path;

const PFILES = ['args', 'ctl', 'fd', 'note', 'noteid', 'notepg', 'ns', 'segment', 'status', 'text', 'trace', 'wait'];
function getp(pid) { const p = K.procs.get(pid); if (!p) throw err(E.noproc); return p; }
K.statusline = function (p) {
  const now = P9.clock.mono();
  const f = x => String(Math.round(x)).padStart(11);
  return P9.str(p.text).padEnd(27) + ' ' + p.user.padEnd(27) + ' ' + p.state.padEnd(11) + ' ' +
    [p.cpu, 0, now - p.start, p.ccpu, 0, 0, 0, p.pri, p.pri].map(f).join(' ') + '\n';
};
async function procctl(p, line, caller) {
  const a = P9.tokenize(line);
  switch (a[0]) {
    case 'kill': K.postnote(p, 'kill'); return;
    case 'stop': if (!p.stopped) { p.stopped = new Promise(r => { p.stoppedres = r; }); p.state = 'Stopped'; } return;
    case 'start': if (p.stopped) { const r = p.stoppedres; p.stopped = null; p.stoppedres = null; p.state = 'Running'; r(); } return;
    case 'hang': p.hang = true; return;
    case 'nohang': p.hang = false; return;
    case 'pri': { const n = parseInt(a[1], 10); if (isNaN(n) || n < 0 || n > 19) throw err(E.badarg); p.pri = n; return; }
    case 'close': { const n = parseInt(a[1], 10); const c = p.fgrp.fd[n]; if (!c) throw err(E.badfd); p.fgrp.fd[n] = null; await K.cclose(c); return; }
    case 'closefiles': for (let i = 0; i < p.fgrp.fd.length; i++) { const c = p.fgrp.fd[i]; if (c) { p.fgrp.fd[i] = null; await K.cclose(c); } } return;
    case 'trace': if (a[1] === 'off') { p.trace = null; K.wakeup(p.tracew); } else { p.trace = p.trace || []; } return;
    case 'noswap': case 'private': case 'wired': return;
  }
  void caller;
  throw err(E.ctl);
}
function procfile(pid, name) {
  switch (name) {
    case 'args': return S.text(() => getp(pid).args.map(P9.quote).join(' ') + '\n');
    case 'ctl': return S.file({ mode: 0o200, write: async (f, o, d) => { for (const l of P9.str(d).split('\n')) if (l.trim()) await procctl(getp(pid), l.trim(), f.proc); return d.length; } });
    case 'fd': return S.text(() => { const p = getp(pid); return p.dot.path + '\n' + p.fgrp.fd.map((c, i) => c ? K.fdline(i, c) + '\n' : '').join(''); });
    case 'note': return S.file({ mode: 0o600, read: () => P9.EMPTY, write: (f, o, d) => { K.postnote(getp(pid), P9.str(d).replace(/\n$/, '')); return d.length; } });
    case 'notepg': return S.file({ mode: 0o200, write: (f, o, d) => { K.postnotepg(getp(pid).noteid, P9.str(d).replace(/\n$/, '')); return d.length; } });
    case 'noteid': return S.file({
      mode: 0o600, read: (f, o, n) => P9.readbytes(String(getp(pid).noteid), o, n),
      write: (f, o, d) => { const id = parseInt(P9.str(d), 10); if (isNaN(id)) throw err(E.badarg); getp(pid).noteid = id; return d.length; },
    });
    case 'ns': return S.text(() => K.nstext(getp(pid)));
    case 'segment': return S.text(() => {
      const p = getp(pid), fn = P9.progs[p.text];
      if (p.vm) return p.vm.segments();
      const t = fn ? fn.toString().length : 0;
      return 'Stack     defff000 dffff000    1\nText   R  00001000 ' + (0x1000 + t).toString(16).padStart(8, '0') + '    1\n';
    });
    case 'status': return S.text(() => K.statusline(getp(pid)));
    case 'text': return S.text(() => { const p = getp(pid); if (p.vm && p.vm.image) return p.vm.image; const fn = P9.progs[p.text]; return '#!/sys/js ' + p.text + '\n\n' + (fn ? fn.toString() : '') + '\n'; });
    case 'trace': return S.file({
      mode: 0o400,
      read: async (f, o, n, signal) => {
        const p = getp(pid);
        if (!p.trace) return P9.EMPTY;
        while (!p.trace.length) { p.tracew = p.tracew || []; await K.sleepon(p.tracew, signal); if (!p.trace) return P9.EMPTY; }
        const lines = p.trace.splice(0, 64);
        return P9.utf8(lines.join('\n') + '\n').subarray(0, n);
      },
    });
    case 'wait': return S.file({
      mode: 0o400,
      read: async (f, o, n, signal) => {
        const p = getp(pid);
        let w;
        if (p.waitq.length) w = p.waitq.shift();
        else {
          if (!p.nchild) throw err('no living children');
          w = await new Promise((res, rej) => {
            p.waiters.push(res);
            if (signal) signal.addEventListener('abort', () => { const i = p.waiters.indexOf(res); if (i >= 0) p.waiters.splice(i, 1); rej(err(E.intr)); }, { once: true });
          });
        }
        return P9.utf8(w.pid + ' ' + w.time.join(' ') + ' ' + P9.quote(w.msg) + '\n').subarray(0, n);
      },
    });
  }
  return null;
}
K.wakeup = function (list) { if (list) for (const r of list.splice(0)) r(); };
K.sleepon = function (list, signal) {
  return new Promise((res, rej) => {
    if (signal && signal.aborted) return rej(err(E.intr));
    list.push(res);
    if (signal) signal.addEventListener('abort', () => { const i = list.indexOf(res); if (i >= 0) list.splice(i, 1); rej(err(E.intr)); }, { once: true });
  });
};
const otrace = K.Proc.prototype.traceln;
K.Proc.prototype.traceln = function (name, args, e, r) {
  if (this.text === 'cat' && name === 'read' && this.args.some(a => /\/trace$/.test(a))) return;
  otrace.call(this, name, args, e, r);
  if (this.trace.length > 4096) this.trace.splice(0, this.trace.length - 4096);
  K.wakeup(this.tracew);
};

function proctree() {
  const pdir = pid => {
    const kids = {};
    for (const n of PFILES) kids[n] = procfile(pid, n);
    for (const n in kids) kids[n].path = (pid << 5) | (PFILES.indexOf(n) + 1);
    return S.dir(kids, { path: pid << 5, mode: P9.DMDIR | 0o555 });
  };
  return S.dir({}, {
    kids: () => [...K.procs.keys()].sort((a, b) => a - b).map(pid => [String(pid), pdir(pid)]),
    walk: (f, name) => /^\d+$/.test(name) && K.procs.has(+name) ? pdir(+name) : null,
  });
}
let procdev = null;
devtab.p = { name: 'proc', srv: () => procdev || (procdev = new P9.Synth('proc', 'p', proctree())) };
})();

(function (m) {
m(3, 'intro', `
NAME
     intro - introduction to the devices

DESCRIPTION
     Kernel devices are file servers named by # and a letter.
     They appear in the name space where /lib/namespace binds
     them, or wherever a bind puts them:

     #/  root     the system image: /bin, /sys/man, /lib, /rc
     #c  cons     console, time, random, null, sys/ host data
     #d  dup      the open files of the process (/fd)
     #e  env      environment variables (/env)
     #p  proc     processes (/proc)
     #r  random   /dev/random alone
     #s  srv      posted channels (/srv)
     #t  time     /dev/time alone
     #|  pipe     pipes: each attach is a new pipe
     #A  audio    sound, through WebAudio (audio(3))
     #I  ip       the network (ip(3))
     #U  browser  uploads, downloads, tabs, clipboard (upload(3))

     The window system serves each window's files, the console
     among them, and the pictures of draw(3); see cons(3).

     A device is honest about the browser: what a page cannot
     know (process memory, CPU cycles, real hardware) is absent
     or says so, never invented.

SEE ALSO
     cons(3), proc(3), env(3), srv(3), dup(3), pipe(3), root(3),
     audio(3), draw(3), ip(3), upload(3)
`);
m(3, 'root', `
NAME
     root - the system image

DESCRIPTION
     #/ is compiled into the page: the mount points of the name
     space (dev env fd mnt n net proc root srv tmp), /bin (the
     programs; each file starts with #!/sys/js name followed by
     the program's source), /rc/bin (rc scripts), /lib
     (namespace, profile, fortunes), /sys/man. It is read only;
     new versions of the page bring new images, and the user's
     files on the root file server are untouched by them.
`);
m(3, 'proc', `
NAME
     proc - running processes

SYNOPSIS
     /proc/n/args ctl fd note noteid notepg ns segment status
              text trace wait

DESCRIPTION
     args     the command line, quoted for rc
     ctl      write: kill (unconditional), stop, start, hang,
              nohang, pri n, close n, closefiles, trace, trace off
     fd       the current directory, then one line per open file:
              fd mode type dev (qid) iounit offset name
     note     write a note to the process (interrupt, alarm, ...)
     notepg   write a note to its whole note group
     noteid   its note group; write to join another
     ns       its name space as bind and mount commands
     segment  the segments: for a j program (j(6)) Stack, Text,
              Data and Bss as they are in its memory; a JavaScript
              program has no address space to show, so its Text is
              the length of its source
     status   name user state utime stime rtime cutime cstime
              crtime mem basepri pri; names padded to 27, numbers
              to 11. Times in milliseconds, user time is wall time
              between system calls; mem is not measured (0).
     text     the program: a j binary, or #!/sys/js name and the
              source of a JavaScript one
     trace    after trace on ctl, reading returns the system calls
              of the process as they happen, one per line
     wait     reading blocks until a child exits: pid utime stime
              rtime 'msg'

SEE ALSO
     ps(1), kill(1), intro(2)
`);
m(3, 'env', `
NAME
     env - environment variables

DESCRIPTION
     #e, bound at /env, holds one file per variable; the file's
     contents are the value. Rc stores lists with each element
     followed by a NUL, and functions as /env/fn#name. A process
     shares its parent's environment unless it rforks with
     RFENVG (a copy) or RFCENVG (empty). Rc reads /env when it
     starts and writes changed variables before running a
     command.
`);
m(3, 'srv', `
NAME
     srv - posted channels

DESCRIPTION
     #s, bound at /srv, is a directory where any process can
     post an open channel: create /srv/name, write the number of
     an open file descriptor into it. Opening /srv/name yields
     that very channel. File servers post the client end of
     their 9P connection, and others mount it:

          mount /srv/ramfs /n/x

     At boot: boot (the root file server), ramfs (/tmp), cons
     (the console device), fscons (the root file server's text
     console), rio.$user (the window system).
`);
m(3, 'dup', `
NAME
     dup - open files as files

DESCRIPTION
     #d, bound at /fd, lists the open file descriptors of the
     process reading it: n and nctl for each. Opening /fd/n is
     dup(n); reading nctl gives the line /proc/n/fd shows for it.
     Rc's <{cmd} substitutes such a name.
`);
m(3, 'pipe', `
NAME
     pipe - two-way interprocess channels

DESCRIPTION
     Each attach of #| makes a pipe, a directory with data and
     data1: what is written on one is read on the other, with
     write boundaries kept. A read blocks until there is data or
     the other end is closed (then it returns end of file).
     Writing when the other end is closed fails with 'write on
     closed pipe' and posts the note 'sys: write on closed pipe'
     to the writer. Each direction buffers 64K; writers wait.
     pipe(2) is a call on #|.
`);
m(3, 'sys', `
NAME
     sys - host information

SYNOPSIS
     /dev/sys/arch battery browser cores ctl gpu locale mem model
              net os screen storage touch tz ua

DESCRIPTION
     One datum per file, read from the browser when the page
     starts and kept in the page; nothing is sent anywhere.
     Browsers round or hide some values: mem is bucketed and
     capped at 8 GiB, and unknown in Firefox and Safari; model
     and the OS version need user agent client hints. storage
     is usage and quota in bytes. Writing refresh to ctl reads
     them again.
`);
m(1, 'intro', `
NAME
     intro - introduction to the system

DESCRIPTION
     This is a small Plan 9 from Bell Labs, running in a browser
     tab. As there, everything is a file: devices (/dev), the
     processes (/proc), the environment (/env), servers (/srv),
     the window you type in. Programs reach all of them through
     one protocol, 9P (intro(5)).

     Each process has its own name space, built with bind and
     mount (bind(1)); ns(1) prints it. Union directories are
     how /bin holds programs from several places.

     The shell is rc(1). Variables are lists; $status is a
     string, empty for success.

     The files under /usr/$user live on the root file server,
     saved in this browser, with a copy of each day in /n/dump.
     /tmp is in memory. Other tabs and machines can mount any
     part of a name space (exportfs(4)).

     Begin with help or tour, then man rc, man bind, man proc,
     man cons. The manual's sections: 1 programs, 2 system calls,
     3 devices, 4 file servers, 5 the protocol, 6 file formats,
     7 conventions, 8 daemons.

SEE ALSO
     intro(2), intro(3), intro(4), intro(5), intro(6), intro(7)
`);
})(window.P9.defman);
