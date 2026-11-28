// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;
const MAXFID = 8192;

class Mnt extends P9.Srv {
  constructor(c) {
    super('mnt', 'M');
    this.c = c.incref();
    this.pend = new Map();
    this.wq = Promise.resolve();
    this.dead = null;
    this.reading = false;
  }
  start() {
    if (this.reading) return;
    this.reading = true;
    (async () => {
      const ms = new P9.MsgStream();
      let why = E.hungup;
      try {
        for (;;) {
          const b = await K.cread(null, this.c, P9.MSIZE, -1);
          if (!b.length) break;
          for (const raw of ms.push(b)) this.deliver(P9.unpack(raw));
        }
      } catch (e) { why = E.hungup + ': ' + P9.errstr(e); }
      this.hangup(why);
    })();
  }
  deliver(m) {
    const w = this.pend.get(m.tag);
    if (!w) return;
    this.pend.delete(m.tag);
    if (m.type === 'Rerror') return w.rej(err(m.ename));
    if (m.type !== 'R' + w.type.slice(1)) return w.rej(err('mount: reply ' + m.type + ' to ' + w.type));
    if (m.type === 'Rflush') {
      const old = this.pend.get(w.oldtag);
      if (old) { this.pend.delete(w.oldtag); old.rej(err(E.intr)); }
    }
    if (m.type === 'Rversion') {
      if (m.version !== '9P2000' || m.msize < 256) return w.rej(err(E.version || 'version not supported'));
      this.msize = Math.min(this.msize, m.msize);
    }
    w.res(m);
  }
  hangup(why) {
    if (this.dead) return;
    this.dead = why || E.hungup;
    const ws = [...this.pend.values()];
    this.pend.clear();
    for (const w of ws) w.rej(err(this.dead));
    K.cclose(this.c);
  }
  rpc(m) {
    if (this.dead) return Promise.reject(err(this.dead));
    if (m.tag !== P9.NOTAG && this.pend.has(m.tag)) return Promise.reject(err('mount: too many outstanding requests'));
    if (m.type === 'Twrite' && m.data.length > this.msize - 23) m = Object.assign({}, m, { data: m.data.subarray(0, this.msize - 23) });
    if (m.type === 'Tread' && m.count > this.msize - 11) m = Object.assign({}, m, { count: this.msize - 11 });
    let raw;
    try { raw = P9.pack(m); } catch (e) { return Promise.reject(e); }
    this.start();
    return new Promise((res, rej) => {
      this.pend.set(m.tag, { type: m.type, oldtag: m.oldtag, res, rej });
      this.wq = this.wq.then(() => K.cwrite(null, this.c, raw, -1)).catch(e => {
        if (this.pend.get(m.tag)) { this.pend.delete(m.tag); rej(err(E.hungup + ': ' + P9.errstr(e))); }
      });
    });
  }
}
P9.MntClient = Mnt;

class Export extends P9.Srv {
  constructor(p, root, o) {
    super('exportfs', 'E');
    this.p = p;
    this.root = P9.cleanname(root || '/');
    this.o = o || {};
    this.qids = new Map();
    this.nq = 1;
    this.dom = this.o.dom || 'phosphor';
    if (!this.o.auth) this.auth = null;
  }
  ctx(signal) {
    const q = Object.create(this.p);
    q.pending = null;
    if (signal) signal.addEventListener('abort', () => {
      const pe = q.pending;
      if (!pe) return;
      pe.srv.rpc({ type: 'Tflush', tag: K.nexttag(pe.srv), oldtag: pe.tag }).catch(() => { });
      pe.flush(err(E.intr));
    }, { once: true });
    return q;
  }
  mq(c) {
    const k = c.srv.dev + ':' + c.qid.path;
    let n = this.qids.get(k);
    if (n === undefined) { n = this.nq++; this.qids.set(k, n); }
    return { type: c.qid.type, vers: c.qid.vers, path: n };
  }
  mqd(d) {
    const k = d.dev + ':' + d.qid.path;
    let n = this.qids.get(k);
    if (n === undefined) { n = this.nq++; this.qids.set(k, n); }
    d.qid = { type: d.qid.type, vers: d.qid.vers, path: n };
    d.type = 0x45; d.dev = this.dev;
    return d;
  }
  room() { if (this.fids.size >= MAXFID) throw err('exportfs: too many fids'); }
  async dispatch(m, signal) {
    if (m.type === 'Tversion') await this.hangup();
    if (m.type === 'Twalk') return this.twalk(m, signal);
    return super.dispatch(m, signal);
  }
  async hangup() {
    const fs = [...this.fids.values()];
    this.fids.clear();
    for (const f of fs) if (f.c) await K.cclose(f.c);
  }
  async auth(m) {
    if (this.fids.has(m.afid)) throw err(E.dupfid);
    this.room();
    const chal = P9.hex(P9.entropy.fill(new Uint8Array(16)));
    const qid = { type: P9.QTAUTH, vers: 0, path: 0 };
    this.fids.set(m.afid, { fid: m.afid, uname: m.uname || P9.USER, mode: P9.ORDWR, qid, a: { chal, ok: false, out: P9.utf8('p9hmac dom=' + this.dom + ' chal=' + chal + '\n') } });
    return qid;
  }
  async checkauth(m) {
    if (!this.o.auth) return;
    const a = m.afid === P9.NOFID ? null : this.fids.get(m.afid);
    if (!a || !a.a) throw err('authentication required');
    if (!a.a.ok || a.uname !== (m.uname || P9.USER)) throw err('authentication failed');
  }
  async authwrite(f, data) {
    const line = P9.str(data).trim();
    const mm = /^resp=([0-9a-f]{64})$/.exec(line);
    if (!mm) throw err('authentication failed');
    const q = this.ctx();
    const fd = await q.open('/mnt/factotum/rpc', P9.ORDWR);
    try {
      await q.write(fd, P9.utf8('p9hmac role=server dom=' + this.dom + ' chal=' + f.a.chal + ' user=' + f.uname + ' resp=' + mm[1]));
    } catch (e) { if (e.fatal) throw e; throw err('authentication failed'); }
    finally { await q.close(fd); }
    f.a.ok = true;
    return data.length;
  }
  async attach(uname, aname) {
    this.room();
    const path = P9.cleanname(this.root + '/' + P9.cleanname('/' + (aname || '')));
    const c = await K.namec(this.ctx(), path);
    return { c, path, qid: this.mq(c) };
  }
  async twalk(m, signal) {
    const f = this.fid(m.fid);
    if (f.a) throw err(E.perm);
    if (f.mode !== -1) throw err('walk of open fid');
    if (m.newfid !== m.fid && this.fids.has(m.newfid)) throw err(E.dupfid);
    if (m.newfid !== m.fid) this.room();
    const q = this.ctx(signal);
    let cur = f.c, path = f.path, own = false;
    const wq = [];
    for (let i = 0; i < m.wname.length; i++) {
      const name = m.wname[i];
      let bad = null;
      if (!cur.isdir) bad = err(E.walk);
      else if (name === '' || name === '.' || name.includes('/')) bad = err(E.badname);
      else if (name.length > P9.NAMEMAX) bad = err(E.toolong);
      let nx = null, np;
      if (!bad) {
        try {
          if (name === '..') { np = path === this.root ? path : P9.dirname(path); nx = await K.namec(q, np); }
          else { np = P9.join(path, name); nx = await K.walk(q, cur, [name], np); }
        } catch (e) { if (e.fatal) throw e; bad = e; }
      }
      if (bad) {
        if (own) await K.cclose(cur);
        if (i === 0) throw bad;
        return { type: 'Rwalk', tag: m.tag, wqid: wq };
      }
      if (own) await K.cclose(cur);
      cur = nx; own = true; path = np;
      wq.push(this.mq(cur));
    }
    if (!own) cur = await K.cclone(f.c, q);
    if (m.newfid === m.fid) { await K.cclose(f.c); Object.assign(f, { c: cur, path, qid: this.mq(cur) }); }
    else this.fids.set(m.newfid, { fid: m.newfid, uname: f.uname, mode: -1, c: cur, path, qid: this.mq(cur) });
    return { type: 'Rwalk', tag: m.tag, wqid: wq };
  }
  ro(mode) { if (this.o.readonly && ((mode & 3) !== P9.OREAD && (mode & 3) !== P9.OEXEC || (mode & (P9.OTRUNC | P9.ORCLOSE)))) throw err('exportfs: read-only export'); }
  async open(f, mode, signal) {
    if (f.a) throw err(E.perm);
    this.ro(mode);
    f.c = await K.copen(this.ctx(signal), f.c, mode);
    f.qid = this.mq(f.c);
  }
  async create(f, name, perm, mode) {
    if (f.a) throw err(E.perm);
    this.ro(P9.OWRITE);
    const q = this.ctx();
    const path = P9.join(f.path, name);
    const fd = await q._create(path, mode | P9.OEXCL, perm);
    const c = q.fgrp.fd[fd];
    q.fgrp.fd[fd] = null;
    await K.cclose(f.c);
    return { c, path, qid: this.mq(c) };
  }
  async read(f, off, count, signal) {
    if (f.a) return P9.readbytes(f.a.out, off, count);
    const b = await K.cread(this.ctx(signal), f.c, count, off);
    if (!f.c.isdir || !b.length) return b;
    const w = new P9.Buf(b.length + 64);
    for (const d of P9.unpackdirs(b)) P9.packdir(this.mqd(d), w);
    return w.done().slice();
  }
  async write(f, off, data, signal) {
    if (f.a) return this.authwrite(f, data);
    return K.cwrite(this.ctx(signal), f.c, data, off);
  }
  async clunk(f) { if (f.c) await K.cclose(f.c); }
  async remove(f) {
    if (f.a) throw err(E.perm);
    if (this.o.readonly) { await K.cclose(f.c); throw err('exportfs: read-only export'); }
    if (f.path === this.root) { await K.cclose(f.c); throw err(E.perm); }
    const c = f.c;
    try { await K.rpc(c.srv, { type: 'Tremove', fid: c.fid }, this.ctx()); c.closed = true; }
    catch (e) { await K.cclose(c); throw e; }
  }
  async stat(f) {
    if (f.a) return P9.mkdir_({ qid: f.qid, mode: P9.DMAUTH | 0o600, name: '#¡auth' });
    const d = this.mqd(await K.cstat(this.ctx(), f.c));
    d.name = f.path === '/' ? '/' : P9.basename(f.path);
    return d;
  }
  async wstat(f, d) {
    if (f.a) throw err(E.perm);
    if (this.o.readonly) throw err('exportfs: read-only export');
    await K.rpc(f.c.srv, { type: 'Twstat', fid: f.c.fid, stat: d }, this.ctx());
  }
}
P9.Export = Export;

P9.amount = async function (p, fd, old, flag, aname, o) {
  o = o || {};
  let afd = -1;
  if (!o.noauth) {
    try { afd = await p.fauth(fd, aname || ''); }
    catch (e) { if (e.fatal) throw e; if (!/authentication not required/.test(P9.errstr(e))) throw e; }
  }
  try {
    if (afd >= 0) await P9.authproxy(p, afd);
    await p.mount(fd, afd, old, flag, aname || '');
  } finally { if (afd >= 0) await p.close(afd); }
};
P9.authproxy = async function (p, afd) {
  const chal = P9.str(await p.pread(afd, 512, 0)).trim();
  const m = /^p9hmac dom=(\S+) chal=([0-9a-f]{32})$/.exec(chal);
  if (!m) throw err('authentication: unknown protocol: ' + chal.slice(0, 40));
  let fd;
  try { fd = await p.open('/mnt/factotum/rpc', P9.ORDWR); }
  catch (e) { if (e.fatal) throw e; throw err('authentication: no factotum: ' + P9.errstr(e)); }
  let resp;
  try {
    await p.write(fd, P9.utf8('p9hmac role=client dom=' + m[1] + ' chal=' + m[2] + ' user=' + p.user));
    resp = P9.str(await p.pread(fd, 512, 0)).trim();
  } finally { await p.close(fd); }
  await p.pwrite(afd, P9.utf8(resp + '\n'), 0);
};
})();
