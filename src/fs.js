// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;

class RNode {
  constructor(fs, name, mode, uid, parent) {
    this.name = name; this.mode = mode >>> 0;
    this.uid = this.gid = this.muid = uid;
    this.atime = this.mtime = P9.sec();
    let t = 0;
    if (mode & P9.DMDIR) t |= P9.QTDIR;
    if (mode & P9.DMAPPEND) t |= P9.QTAPPEND;
    if (mode & P9.DMEXCL) t |= P9.QTEXCL;
    if (mode & P9.DMTMP) t |= P9.QTTMP;
    this.qid = { type: t, vers: 0, path: fs.npath++ };
    this.parent = parent || this;
    this.kids = mode & P9.DMDIR ? new Map() : null;
    this.data = mode & P9.DMDIR ? null : P9.EMPTY;
    this.len = 0;
    this.score = null;
    this.slen = 0;
    this.opens = 0;
    this.gone = false;
  }
  get isdir() { return !!this.kids; }
}
P9.RNode = RNode;

class RamFs extends P9.Srv {
  constructor(name, o) {
    super(name || 'ramfs', 'M');
    o = o || {};
    this.npath = 1;
    this.uid = o.uid || P9.USER;
    this.root = new RNode(this, '/', P9.DMDIR | 0o777, this.uid, null);
    this.ro = false;
    this.nfiles = 0;
    this.maxfiles = o.maxfiles || 200000;
    this.bytes = 0;
  }
  changed() { }
  async fill() { }
  stat1(n) {
    return {
      type: this.devchar.charCodeAt(0), dev: this.dev, qid: { type: n.qid.type, vers: n.qid.vers, path: n.qid.path },
      mode: n.mode, atime: n.atime, mtime: n.mtime, length: n.isdir ? 0 : n.len,
      name: n.name, uid: n.uid, gid: n.gid, muid: n.muid,
    };
  }
  async attach(uname, aname) {
    let n = this.root;
    if (aname) {
      for (const e of aname.split('/').filter(Boolean)) { n = n.kids && n.kids.get(e); if (!n) throw err(E.noent); }
    }
    return { node: n, qid: n.qid };
  }
  async walk1(f, name) {
    const n = f.node;
    if (n.gone) throw err(E.noent);
    if (!n.isdir) throw err(E.notdir);
    if (name === '..') return { node: n.parent, qid: n.parent.qid };
    const k = n.kids.get(name);
    if (!k) throw err(E.noent);
    return { node: k, qid: k.qid };
  }
  async open(f, mode) {
    const n = f.node;
    if (n.gone) throw err(E.noent);
    if (!P9.permits(n, f.uname, mode)) throw err(E.perm);
    if ((mode & 3) !== P9.OREAD && (mode & 3) !== P9.OEXEC && this.ro) throw err(E.ro);
    if ((n.mode & P9.DMEXCL) && n.opens) throw err('exclusive use file already open');
    if ((mode & P9.OTRUNC) && !n.isdir && !(n.mode & P9.DMAPPEND)) {
      if (this.ro) throw err(E.ro);
      this.bytes -= n.len;
      n.data = P9.EMPTY; n.len = 0; n.qid.vers++; n.mtime = P9.sec(); n.muid = f.uname;
      this.changed(n, true);
    }
    n.opens++;
    n.atime = P9.sec();
    f.opened = true;
  }
  async create(f, name, perm, mode) {
    const d = f.node;
    if (this.ro) throw err(E.ro);
    if (d.gone) throw err(E.noent);
    if (!P9.permits(d, f.uname, P9.OWRITE)) throw err(E.perm);
    if (d.kids.has(name)) throw err(E.exist);
    if (this.nfiles >= this.maxfiles || this.full) throw err(this.full || E.nospace);
    perm = perm & P9.DMDIR ? (perm & (~0o777 | (d.mode & 0o777))) : (perm & (~0o666 | (d.mode & 0o666)));
    const n = new RNode(this, name, perm, f.uname, d);
    n.gid = d.gid;
    d.kids.set(name, n);
    d.qid.vers++; d.mtime = P9.sec();
    this.nfiles++;
    n.opens++;
    f.opened = true;
    this.changed(n, true);
    return { node: n, qid: n.qid };
  }
  async read(f, off, count) {
    const n = f.node;
    if (n.isdir) {
      if (off === 0) f.list = [...n.kids.values()].map(k => this.stat1(k));
      return this.dirread(f, off, count, () => f.list);
    }
    if (off >= n.len) return P9.EMPTY;
    if (!n.data) await this.fill(n);
    return n.data.slice(off, Math.min(n.len, off + count));
  }
  async write(f, off, data) {
    const n = f.node;
    if (this.ro) throw err(E.ro);
    if (n.gone) throw err(E.noent);
    if (this.full) throw err(this.full);
    if (!n.data) await this.fill(n);
    if (n.mode & P9.DMAPPEND) off = n.len;
    const end = off + data.length;
    if (end > (this.maxfile || 256 * 1048576)) throw err('file too large');
    if (end > n.data.length) {
      let cap = Math.max(64, n.data.length);
      while (cap < end) cap *= 2;
      const nd = new Uint8Array(cap);
      nd.set(n.data.subarray(0, n.len));
      n.data = nd;
    }
    n.data.set(data, off);
    if (end > n.len) { this.bytes += end - n.len; n.len = end; }
    n.qid.vers++; n.mtime = P9.sec(); n.muid = f.uname;
    this.changed(n, true);
    return data.length;
  }
  async clunk(f) { if (f.opened) f.node.opens--; }
  async remove(f) {
    const n = f.node;
    if (f.opened) n.opens--;
    if (this.ro) throw err(E.ro);
    if (n === this.root) throw err(E.perm);
    if (n.gone) throw err(E.noent);
    if (n.isdir && n.kids.size) throw err(E.notempty);
    if (!P9.permits(n.parent, f.uname, P9.OWRITE)) throw err(E.perm);
    n.parent.kids.delete(n.name);
    n.parent.qid.vers++; n.parent.mtime = P9.sec();
    n.gone = true;
    this.nfiles--;
    if (!n.isdir) this.bytes -= n.len;
    this.changed(n.parent, true);
  }
  async stat(f) { if (f.node.gone) throw err(E.noent); return this.stat1(f.node); }
  async wstat(f, d) {
    const n = f.node;
    if (this.ro) throw err(E.ro);
    if (n.gone) throw err(E.noent);
    const owner = f.uname === n.uid;
    let grew = false;
    if (d.name !== '' && d.name !== n.name) {
      if (n === this.root) throw err(E.perm);
      if (d.name.includes('/') || d.name === '.' || d.name === '..') throw err(E.badname);
      if (!P9.permits(n.parent, f.uname, P9.OWRITE)) throw err(E.perm);
      if (n.parent.kids.has(d.name)) throw err(E.exist);
      n.parent.kids.delete(n.name);
      n.name = d.name;
      n.parent.kids.set(n.name, n);
      n.parent.qid.vers++;
    }
    if (d.mode !== 0xffffffff && d.mode !== -1 && (d.mode >>> 0) !== (~0 >>> 0)) {
      if (!owner) throw err(E.perm);
      if (!!(d.mode & P9.DMDIR) !== n.isdir) throw err('can\'t change directory bit');
      n.mode = (n.mode & P9.DMDIR) | (d.mode & ~P9.DMDIR);
      n.qid.type = (n.qid.type & P9.QTDIR) | (n.mode & P9.DMAPPEND ? P9.QTAPPEND : 0) | (n.mode & P9.DMEXCL ? P9.QTEXCL : 0) | (n.mode & P9.DMTMP ? P9.QTTMP : 0);
    }
    if (d.length !== -1 && d.length !== 0xffffffffffff && d.length < 0x7fffffffffff && !n.isdir && d.length !== n.len) {
      if (!P9.permits(n, f.uname, P9.OWRITE)) throw err(E.perm);
      if (!n.data) await this.fill(n);
      grew = true;
      if (d.length < n.len) { this.bytes -= n.len - d.length; n.len = d.length; }
      else { const nd = new Uint8Array(d.length); nd.set(n.data.subarray(0, n.len)); this.bytes += d.length - n.len; n.data = nd; n.len = d.length; }
      n.qid.vers++;
    }
    if (d.mtime !== 0xffffffff && d.mtime !== -1 && (d.mtime >>> 0) !== (~0 >>> 0)) n.mtime = d.mtime;
    if (d.gid && owner) n.gid = d.gid;
    this.changed(n, grew);
  }

  lookup(path) {
    let n = this.root;
    for (const e of path.split('/').filter(Boolean)) { if (!n.kids) return null; n = n.kids.get(e); if (!n) return null; }
    return n;
  }
  mkpath(path, mode, uid) {
    let n = this.root;
    for (const e of path.split('/').filter(Boolean)) {
      let k = n.kids.get(e);
      if (!k) { k = new RNode(this, e, P9.DMDIR | (mode || 0o775), uid || this.uid, n); n.kids.set(e, k); this.nfiles++; this.changed(k, true); }
      n = k;
    }
    return n;
  }
  putfile(path, data, mode, mtime) {
    const d = this.mkpath(P9.dirname(path));
    const name = P9.basename(path);
    let n = d.kids.get(name);
    if (!n) { n = new RNode(this, name, mode || 0o664, this.uid, d); d.kids.set(name, n); this.nfiles++; }
    const b = P9.utf8(data);
    this.bytes += b.length - n.len;
    n.data = b.slice(); n.len = b.length; n.qid.vers++;
    if (mtime) n.mtime = n.atime = mtime;
    this.changed(n, true);
    return n;
  }
}
P9.RamFs = RamFs;

const KEY2 = 'sh_fs2', KEY1 = 'sh_fs', FSVER = 3;
P9.FSVER = FSVER;
function unb64(s) { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; }

class RootFs extends RamFs {
  constructor() {
    super('rootfs');
    this.devchar = 'M';
    this.timer = null; this.warned = ''; this.dirty = false;
    this.saves = 0; this.failures = 0;
    this.store = null; this.venti = null;
    this.sup = null;
    this.dumps = [];
    this.vacs = [];
    this.chain = Promise.resolve();
    this.inflight = null;
    this.full = false;
    this.frozen = '';
    this.lastsave = 0;
  }
  rpc(m) { return this.loading ? this.loading.then(() => super.rpc(m)) : super.rpc(m); }
  changed(n, data) {
    if (data) n.score = null;
    for (let x = n.parent; x.score !== null; x = x.parent) { x.score = null; if (x.parent === x) break; }
    this.dirty = true;
    if (this.suspend || !this.store) return;
    const now = Date.now();
    if (!this.timer) this.since = now;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), Math.max(0, Math.min(250, this.since + 1000 - now)));
  }
  save() {
    clearTimeout(this.timer); this.timer = null;
    const p = this.chain.then(() => this.commit());
    this.chain = p.catch(() => false);
    return p;
  }
  flush() { clearTimeout(this.timer); this.timer = null; if (this.dirty) this.commit(); }

  encode(batch, assigned) {
    const known = this.venti.known;
    const add = b => {
      const s = P9.hex(P9.sha256(b));
      if (!known.has(s) && !batch.has(s)) batch.set(s, b.slice());
      return s;
    };
    const enc = n => {
      if (n.score !== null) return;
      if (n.isdir) {
        const ents = [];
        for (const k of n.kids.values()) {
          enc(k);
          const d = this.stat1(k);
          if (k.isdir) d.length = k.slen;
          ents.push([d, k.score]);
        }
        const b = P9.encents(ents);
        n.slen = b.length;
        n.score = P9.putstream(b, add);
      } else n.score = P9.putstream(n.data.subarray(0, n.len), add);
      assigned.push(n);
    };
    enc(this.root);
    const d = this.stat1(this.root);
    d.length = this.root.slen;
    return { rootent: add(P9.encents([[d, this.root.score]])), add };
  }
  commit() {
    if (!this.store || this.frozen) return Promise.resolve(false);
    if (!this.dirty) return Promise.resolve(true);
    this.dirty = false;
    const batch = new Map(this.inflight || []), assigned = [];
    const { rootent, add } = this.encode(batch, assigned);
    const old = this.sup, now = P9.clock.now();
    if (old && old.root === rootent) return Promise.resolve(true);
    let dumps = this.dumps;
    if (old && P9.dumpday(old.t * 1000) !== P9.dumpday(now) && !dumps.some(x => x.name.startsWith(P9.dumpday(now))))
      dumps = dumps.concat([{ name: P9.dumpname(dumps, now), score: old.root, t: Math.floor(now / 1000) }]);
    if (this.full) return this.sweepwrite(batch, rootent, dumps, add, assigned);
    return this.writesuper(batch, rootent, dumps, add, assigned);
  }
  writesuper(batch, rootent, dumps, add, assigned, dels, vacs) {
    const old = this.sup;
    vacs = vacs || this.vacs;
    let dump = old ? old.dump : null, dumplen = old ? old.dumplen : 0;
    if (dumps !== this.dumps) { const t = P9.utf8(P9.dumptext(dumps)); dump = P9.putstream(t, add); dumplen = t.length; }
    let vac = old ? old.vac || null : null, vaclen = old ? old.vaclen || 0 : 0;
    if (vacs !== this.vacs) { if (vacs.length) { const t = P9.utf8(P9.dumptext(vacs)); vac = P9.putstream(t, add); vaclen = t.length; } else { vac = null; vaclen = 0; } }
    const sup = { v: FSVER, root: rootent, dump, dumplen, npath: this.npath, seq: (old ? old.seq : 0) + 1, t: Math.floor(P9.clock.now() / 1000) };
    if (vac) { sup.vac = vac; sup.vaclen = vaclen; }
    this.inflight = batch;
    return this.store.commit([...batch], sup, dels).then(() => {
      for (const k of batch.keys()) this.venti.known.add(k);
      if (dels) for (const k of dels) this.venti.known.delete(k);
      if (this.inflight === batch) this.inflight = null;
      this.sup = sup; this.dumps = dumps; this.vacs = vacs;
      this.saves++; this.lastsave = sup.t;
      if (this.full) { this.full = false; K.kprint('rootfs: saving again'); }
      this.warned = '';
      return true;
    }, e => {
      if (this.inflight === batch) this.inflight = null;
      for (const n of assigned) n.score = null;
      for (const n of assigned) for (let x = n.parent; x.score !== null; x = x.parent) { x.score = null; if (x.parent === x) break; }
      this.dirty = true; this.failures++;
      const why = e && e.name === 'QuotaExceededError' ? 'the browser\'s storage quota is full' : (e && (e.message || e.name)) || 'error';
      if (e && e.name === 'QuotaExceededError') this.full = E.nospace + ': ' + why + '; remove files to save again';
      if (this.warned !== why) { this.warned = why; K.kprint('rootfs: cannot save (' + why + '); the saved tree is the one from ' + (this.lastsave ? P9.datestr(this.lastsave) : 'before') + ', changes since are only in memory'); }
      clearTimeout(this.timer);
      if (!this.full) this.timer = setTimeout(() => this.save(), 5000);
      return false;
    });
  }

  node(d, score, parent) {
    const n = new RNode(this, d.name, d.mode, d.uid, parent);
    n.qid = { type: d.qid.type, vers: d.qid.vers, path: d.qid.path };
    n.gid = d.gid; n.muid = d.muid; n.atime = d.atime; n.mtime = d.mtime;
    n.score = score;
    if (n.isdir) n.slen = d.length;
    else { n.data = null; n.len = d.length; this.bytes += n.len; }
    this.nfiles++;
    return n;
  }
  async loaddirs(level) {
    while (level.length) {
      const bufs = await Promise.all(level.map(d => this.venti.getstream(d.score, d.slen)));
      const next = [];
      level.forEach((dir, i) => {
        for (const [d, score] of P9.decents(bufs[i])) {
          const k = this.node(d, score, dir);
          dir.kids.set(k.name, k);
          if (k.isdir) next.push(k);
        }
      });
      level = next;
    }
  }
  async readroot(rootent) {
    const [eb] = await this.venti.read([rootent]);
    const [[d, score]] = P9.decents(eb);
    this.nfiles = 0; this.bytes = 0;
    const r = this.node(d, score, null);
    r.parent = r;
    await this.loaddirs([r]);
    return r;
  }
  async load() {
    const pre = await P9.storepre;
    this.store = pre.v.be;
    this.venti = pre.v;
    const sup = pre.sup;
    if (pre.err) this.frozen = 'cannot read the superblock: ' + P9.errstr(pre.err);
    try { return await this.load1(sup); } finally { this.venti.cache = null; }
  }
  async load1(sup) {
    if (sup && sup.v === FSVER) {
      try {
        this.root = await this.readroot(sup.root);
        this.sup = sup;
        this.npath = Math.max(this.npath, sup.npath || 0);
        if (sup.dump) this.dumps = P9.parsedumps(await this.venti.getstream(sup.dump, sup.dumplen));
        if (sup.vac) this.vacs = P9.parsedumps(await this.venti.getstream(sup.vac, sup.vaclen));
        this.lastsave = sup.t;
        return 'loaded';
      } catch (e) {
        this.frozen = 'the saved tree is damaged (' + P9.errstr(e) + ')';
        this.nfiles = 0; this.bytes = 0;
        this.root = new RNode(this, '/', P9.DMDIR | 0o777, this.uid, null);
        K.kprint('rootfs: ' + this.frozen + '; running in memory, nothing will be saved; fsreset -a starts a new store');
        return 'damaged';
      }
    } else if (sup) {
      this.frozen = 'the saved tree has format ' + sup.v + ', newer than this system (' + FSVER + ')';
      K.kprint('rootfs: ' + this.frozen + '; running in memory');
      return 'damaged';
    }
    if (this.frozen) return 'damaged';
    this.dirty = true;
    if (this.migrate2()) return 'migrated2';
    return this.migrate() ? 'migrated' : 'new';
  }
  get backend() { return this.store ? this.store.kind : 'none'; }
  fill(n) {
    if (n.data) return Promise.resolve();
    if (!n.filling) {
      n.filling = this.venti.getstream(n.score, n.len).then(b => {
        n.filling = null;
        if (!n.data) n.data = b;
      }, e => { n.filling = null; throw err('rootfs: cannot read ' + n.name + ': ' + P9.errstr(e)); });
    }
    return n.filling;
  }

  snap() {
    const p = this.chain.then(() => this.snap1());
    this.chain = p.catch(() => false);
    return p;
  }
  snap1() {
    return this.commit().then(async ok => {
      if (!ok || this.dirty || !this.sup) throw err(this.frozen || this.full || this.warned || 'nothing saved yet');
      const now = P9.clock.now();
      const dumps = this.dumps.concat([{ name: P9.dumpname(this.dumps, now), score: this.sup.root, t: Math.floor(now / 1000) }]);
      const batch = new Map();
      const add = b => { const s = P9.hex(P9.sha256(b)); if (!this.venti.known.has(s)) batch.set(s, b.slice()); return s; };
      if (!await this.writesuper(batch, this.sup.root, dumps, add, [])) throw err('snap: ' + (this.full || this.warned));
      return dumps[dumps.length - 1].name;
    });
  }
  putblocks(blocks) {
    const p = this.chain.then(async () => {
      if (!this.store) throw err('venti: no store');
      if (this.frozen) throw err('venti: ' + this.frozen);
      const fresh = blocks.filter(([k]) => !this.venti.known.has(k));
      if (fresh.length) await this.store.commit(fresh, null);
      for (const [k] of fresh) this.venti.known.add(k);
      return fresh.length;
    });
    this.chain = p.catch(() => false);
    return p;
  }
  async vacroot(hex) {
    if (!/^[0-9a-f]{64}$/.test(hex)) throw err('vac: bad score ' + hex.slice(0, 80) + ': want vac: and 64 hex digits');
    let b;
    try { [b] = await this.venti.read([hex]); } catch (e) { throw err('vac: score ' + hex.slice(0, 16) + '... is not in this store'); }
    let ents;
    try { ents = P9.decents(b); } catch (e) { ents = []; }
    if (ents.length !== 1 || !(ents[0][0].mode & P9.DMDIR) || ents[0][0].name !== '/') throw err('vac: score ' + hex.slice(0, 16) + '... is a block, not the root of an archive');
    return ents[0];
  }
  setvacs(fn) {
    const p = this.chain.then(() => this.commit()).then(async ok => {
      if (!ok || this.dirty || !this.sup) throw err(this.frozen || this.full || this.warned || 'nothing saved yet');
      const vacs = fn(this.vacs.slice());
      const batch = new Map();
      const add = b => { const s = P9.hex(P9.sha256(b)); if (!this.venti.known.has(s)) batch.set(s, b.slice()); return s; };
      if (!await this.writesuper(batch, this.sup.root, this.dumps, add, [], null, vacs)) throw err('vac: ' + (this.full || this.warned));
      return vacs;
    });
    this.chain = p.catch(() => false);
    return p;
  }
  async mark(ents, dump, dumplen, vac, vaclen) {
    const live = new Set(), V = this.venti, seen = new Set();
    const walk = async (d, score) => {
      const len = d.length;
      if (seen.has(score + ':' + len)) return;
      seen.add(score + ':' + len);
      await V.streamscores(score, len, live);
      if (d.mode & P9.DMDIR) for (const [kd, ks] of P9.decents(await V.getstream(score, len))) await walk(kd, ks);
    };
    for (const ent of ents) {
      if (seen.has(ent)) continue;
      seen.add(ent); live.add(ent);
      const [[d, score]] = P9.decents((await V.read([ent]))[0]);
      await walk(d, score);
    }
    if (dump) await V.streamscores(dump, dumplen, live);
    if (vac) await V.streamscores(vac, vaclen, live);
    return live;
  }
  async sweepwrite(batch, rootent, dumps, add, assigned) {
    const V = this.venti, old = V.cache;
    let dels = [];
    try {
      V.cache = new Map(batch);
      let dump = this.sup ? this.sup.dump : null, dumplen = this.sup ? this.sup.dumplen : 0;
      if (dumps !== this.dumps) { const t = P9.utf8(P9.dumptext(dumps)); dump = P9.putstream(t, add); dumplen = t.length; for (const [k, v] of batch) V.cache.set(k, v); }
      const sv = this.sup || {};
      const live = await this.mark([rootent, ...dumps.map(x => x.score), ...this.vacs.map(x => x.score)], dump, dumplen, sv.vac, sv.vaclen);
      dels = (await this.store.keys()).filter(k => !live.has(k) && !batch.has(k));
    } catch (e) {
      dels = [];
      K.kprint('rootfs: cannot free space: ' + P9.errstr(e));
    } finally { V.cache = old; }
    return this.writesuper(batch, rootent, dumps, add, assigned, dels);
  }
  gc() {
    const p = this.chain.then(() => this.commit()).then(async () => {
      if (this.frozen) throw err(this.frozen);
      if (!this.sup) return 'gc: nothing saved yet\n';
      const live = await this.mark([this.sup.root, ...this.dumps.map(x => x.score), ...this.vacs.map(x => x.score)], this.sup.dump, this.sup.dumplen, this.sup.vac, this.sup.vaclen);
      const all = await this.store.keys();
      const dead = all.filter(k => !live.has(k));
      if (this.dirty) return 'gc: the tree changed meanwhile; try again\n';
      await this.store.del(dead);
      for (const k of dead) this.venti.known.delete(k);
      return 'gc: ' + all.length + ' blocks, ' + dead.length + ' removed\n';
    });
    this.chain = p.catch(() => false);
    return p;
  }
  reset(all) {
    const p = this.chain.then(async () => {
      let kept = '';
      if (!all) {
        if (this.frozen) throw err(this.frozen + '; use fsreset -a');
        if (this.sup && this.root.kids.size !== 0) kept = await this.snap1();
      }
      this.suspend = true;
      clearTimeout(this.timer);
      const gone = n => { n.gone = true; if (n.kids) for (const k of n.kids.values()) gone(k); };
      for (const k of this.root.kids.values()) gone(k);
      this.root.kids.clear();
      this.root.qid.vers++; this.root.score = null;
      this.nfiles = 0; this.bytes = 0;
      if (all) {
        await this.store.clear();
        this.venti.known.clear();
        this.sup = null; this.dumps = []; this.vacs = []; this.frozen = ''; this.full = false;
      }
      P9.mkhome(this);
      this.suspend = false; this.dirty = true;
      const ok = await this.commit();
      return { ok, kept };
    });
    this.chain = p.catch(() => false);
    return p;
  }

  migrate2() {
    let raw = null;
    try { raw = localStorage.getItem(KEY2); } catch (e) { }
    if (!raw) return false;
    let o;
    try { o = JSON.parse(raw); } catch (e) { return false; }
    if (!o || o.v !== 2 || !Array.isArray(o.root)) return false;
    let nf = 0;
    const deser = (a, parent) => {
      const [name, mode, mtime, uid, payload] = a;
      const n = new RNode(this, name, mode, uid || this.uid, parent);
      n.mtime = n.atime = mtime;
      this.nfiles++; nf++;
      if (n.isdir) { for (const k of payload) { const c = deser(k, n); n.kids.set(c.name, c); } }
      else {
        const b = payload.startsWith('b:') ? unb64(payload.slice(2)) : P9.utf8(payload.slice(2));
        n.data = b; n.len = b.length; this.bytes += b.length;
      }
      return n;
    };
    this.nfiles = 0; this.bytes = 0;
    const r = deser(o.root, null);
    r.parent = r; this.root = r;
    this.migrated = nf - 1;
    return true;
  }
  migrate() {
    let raw = null;
    try { raw = localStorage.getItem(KEY1); } catch (e) { }
    if (!raw) return false;
    let o;
    try { o = JSON.parse(raw); } catch (e) { return false; }
    if (!o || o.v !== 1 || !o.content) return false;
    const home = '/usr/' + P9.USER;
    const BASE = 'Jan  1 00:00';
    const now = new Date(P9.clock.now());
    const mt = s => {
      const m = /^(\w{3}) +(\d+) (\d\d):(\d\d)$/.exec(s || '');
      if (!m) return P9.sec();
      let d = new Date(now.getFullYear(), P9.MON.indexOf(m[1]), +m[2], +m[3], +m[4]);
      if (d > now) d = new Date(now.getFullYear() - 1, P9.MON.indexOf(m[1]), +m[2], +m[3], +m[4]);
      return Math.floor(d / 1000);
    };
    let nf = 0;
    const walk = (node, path) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'd') {
        if (path && node.mtime !== undefined && node.mtime !== BASE) this.mkpath(path.startsWith('/root/') ? home + path.slice(5) : path === '/root' ? home : home + '/oldroot' + path);
        for (const k of Object.keys(node.content || {})) {
          if (path === '' && (k === 'proc' || k === 'dev')) continue;
          walk(node.content[k], path + '/' + k);
        }
        return;
      }
      if (node.mtime === BASE) return;
      const dest = path.startsWith('/root/') ? home + path.slice(5) : home + '/oldroot' + path;
      if (node.type === 'f') { this.putfile(dest, String(node.content || ''), 0o664, mt(node.mtime)); nf++; }
      else if (node.type === 'l') { this.putfile(dest, 'symbolic link to ' + node.link + '\n', 0o664, mt(node.mtime)); nf++; }
    };
    walk({ type: 'd', content: o.content }, '');
    this.migrated = nf;
    return true;
  }
}
P9.RootFs = RootFs;

class DumpFs extends P9.Srv {
  constructor(rootfs) {
    super('dump', 'M');
    this.fs = rootfs;
    this.cache = new Map();
    this.cached = 0;
  }
  async get(score, len, dir) {
    const key = score + ':' + len;
    let e = this.cache.get(key);
    if (e) { this.cache.delete(key); this.cache.set(key, e); return e.v; }
    const b = await this.fs.venti.getstream(score, len);
    e = { v: dir ? P9.decents(b) : b, size: b.length + 64 };
    this.cache.set(key, e); this.cached += e.size;
    while (this.cached > 8 * 1048576 && this.cache.size > 1) {
      const [k0, e0] = this.cache.entries().next().value;
      this.cache.delete(k0); this.cached -= e0.size;
    }
    return e.v;
  }
  top() { return { k: 'top', qid: { type: P9.QTDIR, vers: this.fs.dumps.length, path: 0 } }; }
  years() { return [...new Set(this.fs.dumps.map(x => x.name.slice(0, 4)))]; }
  async kids(n) {
    if (n.k === 'top') return this.years().map(y => ({ k: 'year', y, name: y, qid: { type: P9.QTDIR, vers: 0, path: +y } }));
    if (n.k === 'year') {
      const out = [];
      for (let i = 0; i < this.fs.dumps.length; i++) {
        const x = this.fs.dumps[i];
        if (!x.name.startsWith(n.y + '/')) continue;
        const [[d, score]] = P9.decents((await this.fs.venti.read([x.score]))[0]);
        const dd = Object.assign({}, d, { name: x.name.slice(5), mtime: x.t });
        out.push(this.ent(dd, score, i));
      }
      return out;
    }
    return (await this.get(n.score, n.d.length, true)).map(([d, score]) => this.ent(d, score, n.i));
  }
  ent(d, score, i) {
    return { k: 'ent', d, score, i, name: d.name, qid: { type: d.qid.type, vers: d.qid.vers, path: (i + 1) * 4294967296 + d.qid.path } };
  }
  stat1(n) {
    const t = this.fs.dumps.length ? this.fs.dumps[this.fs.dumps.length - 1].t : P9.sec();
    if (n.k !== 'ent') return { type: 77, dev: this.dev, qid: n.qid, mode: P9.DMDIR | 0o555, atime: t, mtime: t, length: 0, name: n.k === 'top' ? '/' : n.name, uid: P9.USER, gid: P9.USER, muid: P9.USER };
    const d = n.d;
    return {
      type: 77, dev: this.dev, qid: n.qid, mode: d.mode & ~0o222, atime: d.atime, mtime: d.mtime,
      length: d.mode & P9.DMDIR ? 0 : d.length, name: d.name, uid: d.uid, gid: d.gid, muid: d.muid,
    };
  }
  async attach() { const n = this.top(); return { node: n, up: [], qid: n.qid }; }
  async walk1(f, name) {
    if (name === '..') {
      if (!f.up.length) return { node: f.node, up: [], qid: f.node.qid };
      const p = f.up[f.up.length - 1];
      return { node: p, up: f.up.slice(0, -1), qid: p.qid };
    }
    if (f.node.k === 'ent' && !(f.node.d.mode & P9.DMDIR)) throw err(E.notdir);
    for (const k of await this.kids(f.node)) if (k.name === name) return { node: k, up: f.up.concat([f.node]), qid: k.qid };
    throw err(E.noent);
  }
  async open(f, mode) {
    if ((mode & 3) !== P9.OREAD && (mode & 3) !== P9.OEXEC || (mode & (P9.OTRUNC | P9.ORCLOSE))) throw err(E.ro);
    const n = f.node;
    if (n.k === 'ent' && !(n.d.mode & P9.DMDIR)) f.data = await this.get(n.score, n.d.length, false);
  }
  async read(f, off, count) {
    if (f.data) return P9.readbytes(f.data, off, count);
    if (off === 0) f.list = (await this.kids(f.node)).map(k => this.stat1(k));
    return this.dirread(f, off, count, () => f.list);
  }
  async stat(f) { return this.stat1(f.node); }
  async create() { throw err(E.ro); }
  async write() { throw err(E.ro); }
  async remove() { throw err(E.ro); }
  async wstat() { throw err(E.ro); }
}
P9.DumpFs = DumpFs;

P9.ventisrv = function (fs) {
  const S = P9.S;
  const tree = S.dir({
    write: S.file({
      mode: 0o666,
      open: f => { f.aux = { blocks: [], out: null }; },
      write: (f, off, d) => {
        if (d.length > P9.BLOCK) throw err('venti: block larger than ' + P9.BLOCK + ' bytes');
        if (f.aux.out) throw err('venti: scores already read; open write again');
        if (f.aux.blocks.length >= 65536) throw err('venti: too many blocks in one open');
        f.aux.blocks.push([P9.hex(P9.sha256(d)), d.slice()]);
        return d.length;
      },
      read: async (f, off, n) => {
        if (!f.aux.out) {
          await fs.putblocks(f.aux.blocks);
          f.aux.out = P9.utf8(f.aux.blocks.map(([k]) => k + '\n').join(''));
        }
        return P9.readbytes(f.aux.out, off, n);
      },
    }),
    roots: S.ctl(() => fs.vacs.map(x => 'vac:' + x.score + ' ' + x.t + ' ' + x.name + '\n').join(''), async (f, line) => {
      const a = line.split(/\s+/);
      const m = /^(?:vac:)?(.*)$/.exec(a[1] || '');
      if (a[0] === 'add') {
        await fs.vacroot(m[1]);
        const name = (a[2] || 'vac').replace(/[^\x21-\x7e]/g, '_').slice(0, 128);
        await fs.setvacs(v => v.some(x => x.score === m[1]) ? v : v.concat([{ name, score: m[1], t: P9.sec() }]));
        return;
      }
      if (a[0] === 'del') {
        if (!fs.vacs.some(x => x.score === m[1])) throw err('vac: ' + (a[1] || '') + ' is not kept');
        await fs.setvacs(v => v.filter(x => x.score !== m[1]));
        return;
      }
      throw err('venti: roots takes add vac:score name, or del vac:score');
    }),
  });
  return new P9.Synth('venti', 'V', tree);
};

class VacFs extends DumpFs {
  constructor(rootfs, d, score) { super(rootfs); this.rd = d; this.rs = score; }
  top() { return this.ent(Object.assign({}, this.rd, { name: '/' }), this.rs, 0); }
  async kids(n) { return (await this.get(n.score, n.d.length, true)).map(([d, score]) => this.ent(d, score, 0)); }
}
P9.VacFs = VacFs;
})();

window.P9.defman(4, 'ramfs', `
NAME
     ramfs, rootfs - memory file systems

DESCRIPTION
     Ramfs keeps a tree in memory and serves it with 9P: create,
     remove, wstat (rename within a directory, mode, length,
     mtime), append-only and exclusive files, permissions
     checked against the user. /tmp is a ramfs posted at boot as
     /srv/ramfs; ramfs(1) starts more.

     Rootfs is a ramfs whose tree is kept in the browser. It is
     posted as /srv/boot and mounted at /root; /lib/namespace
     binds it after the system image, so the user's files
     (/usr/$user and anything created at /) live there.

     Its store holds 8 Kbyte blocks named by their SHA-256
     (their score), as in Venti: a file is a tree of blocks, a
     directory a stream of entries (a 9P stat and a score), and
     a superblock names the current root and the list of dumps.
     Identical blocks are stored once. A quarter second after a
     change (at most a second after the first unsaved one), and
     when the page is hidden, the changed files are hashed and
     the new blocks and superblock written in one IndexedDB
     transaction: if the tab dies meanwhile, the previous tree is
     what loads next time. Directories are read at boot, file
     contents when first used, and every block read is checked
     against its score.

     The store is IndexedDB (database sh_fs3); without it,
     localStorage (keys sh_fs3 and sh_fs3:score, blocks first and
     the superblock last); without either, memory, with a line
     in the boot log saying so. ?store=ls or ?store=mem in the
     page's address forces one.

     When the browser refuses a commit because the origin's
     quota is full, the saved tree stays the previous one,
     writes and creates return "file system full", and removing
     files lets saving resume. A tree that cannot be read (a lost
     or corrupt block) is left alone: the system runs in memory
     and fsreset -a starts over.

     The console /srv/fscons takes one command per write and
     answers with one read: df, status, sync, snap, dumps, gc
     (remove blocks no tree refers to), reset [all], migrate
     [clean].

FORMATS
     Format 1 was the single-file shell's tree in localStorage
     (sh_fs), format 2 this system's first JSON snapshot (sh_fs2),
     format 3 the block store. A boot without a format 3 store
     moves the newest older one into it, once: from sh_fs2 as it
     was, from sh_fs with /root/x becoming /usr/$user/x and the
     other files the user made going under /usr/$user/oldroot.
     The old keys stay until migrate -c. A store of a newer
     format than the system is not touched.

SEE ALSO
     ramfs(1), fsreset(1), migrate(1)
`);

window.P9.defman(4, 'dump', `
NAME
     dump - the root file server's snapshots

SYNOPSIS
     mount '#s/dump' /n/dump

     /n/dump/YYYY/MMDD[n]/...

DESCRIPTION
     The dump server presents every snapshot of the root file
     server, read only, as in Plan 9: /n/dump/2026/1126 is the root
     of the tree as it was, so

          cat /n/dump/2026/1126/usr/glenda/notes

     prints that day's notes. A snapshot is taken before the first
     change of each day (so the day's dump holds the files as the
     previous day left them) and whenever snap(1) is run; further
     snapshots of the same day are MMDD1, MMDD2 and so on.

     Snapshots share blocks with the current tree and with each
     other, so one costs only what changed. Nothing is removed from
     the dump except by fsreset -a.

SEE ALSO
     snap(1), yesterday(1), diff(1), ramfs(4)
`);
