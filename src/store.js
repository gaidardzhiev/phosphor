// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;

const KK = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
const W = new Int32Array(64), H = new Int32Array(8);
function compress(b, o) {
  for (let i = 0; i < 16; i++, o += 4) W[i] = (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
  for (let i = 16; i < 64; i++) {
    const x = W[i - 15], y = W[i - 2];
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const t1 = (h + S1 + ((e & f) ^ (~e & g)) + KK[i] + W[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const t2 = (S0 + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
  }
  H[0] += a; H[1] += bb; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
}
function sha256(data) {
  H.set([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const n = data.length, full = n - (n % 64);
  for (let o = 0; o < full; o += 64) compress(data, o);
  const rem = n - full, tail = new Uint8Array(rem < 56 ? 64 : 128);
  tail.set(data.subarray(full));
  tail[rem] = 0x80;
  const bits = n * 8, hi = Math.floor(bits / 4294967296), lo = bits >>> 0, e = tail.length;
  tail[e - 8] = hi >>> 24; tail[e - 7] = hi >>> 16; tail[e - 6] = hi >>> 8; tail[e - 5] = hi;
  tail[e - 4] = lo >>> 24; tail[e - 3] = lo >>> 16; tail[e - 2] = lo >>> 8; tail[e - 1] = lo;
  for (let o = 0; o < e; o += 64) compress(tail, o);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) { out[4 * i] = H[i] >>> 24; out[4 * i + 1] = H[i] >>> 16; out[4 * i + 2] = H[i] >>> 8; out[4 * i + 3] = H[i]; }
  return out;
}
const HX = []; for (let i = 0; i < 256; i++) HX.push((i < 16 ? '0' : '') + i.toString(16));
function hex(b) { let s = ''; for (let i = 0; i < b.length; i++) s += HX[b[i]]; return s; }
function unhex(s) { const b = new Uint8Array(s.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(s.substr(2 * i, 2), 16); return b; }
P9.rootlock = wait => new Promise(res => {
  if (typeof navigator === 'undefined' || !navigator.locks) { res(true); return; }
  navigator.locks.request('phosphor-rootfs', wait ? {} : { ifAvailable: true }, l => {
    if (!l) { res(false); return undefined; }
    res(true);
    return new Promise(() => { });
  }).catch(() => res(true));
});
P9.sha256 = sha256; P9.hex = hex; P9.unhex = unhex;
P9.score = b => hex(sha256(b));

function quotaerr() { const e = new Error('simulated: quota exceeded'); e.name = 'QuotaExceededError'; return e; }
function crasherr() { const e = new Error('simulated: commit interrupted'); e.name = 'AbortError'; return e; }

class MemStore {
  constructor() { this.kind = 'memory'; this.b = new Map(); this.sup = null; }
  async getsuper() { return this.sup; }
  async get(keys) { return keys.map(k => this.b.get(k)); }
  async commit(blocks, sup, dels) {
    if (P9.storefault === 'quota') throw quotaerr();
    for (const [k, v] of blocks) this.b.set(k, v);
    if (P9.storefault === 'crash') throw crasherr();
    if (sup) this.sup = sup;
    if (dels) for (const k of dels) this.b.delete(k);
  }
  async keys() { return [...this.b.keys()]; }
  async del(keys) { for (const k of keys) this.b.delete(k); }
  async clear() { this.b.clear(); this.sup = null; }
  async count() { return this.b.size; }
}

const LSKEY = 'sh_fs3';
function latin1(b) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return s; }
function unlatin1(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
class LsStore {
  constructor() { this.kind = 'localStorage'; }
  async getsuper() { const s = localStorage.getItem(LSKEY); return s ? JSON.parse(s) : null; }
  async get(keys) { return keys.map(k => { const s = localStorage.getItem(LSKEY + ':' + k); return s === null ? undefined : unlatin1(s); }); }
  async commit(blocks, sup, dels) {
    if (P9.storefault === 'quota') throw quotaerr();
    for (const [k, v] of blocks) localStorage.setItem(LSKEY + ':' + k, latin1(v));
    if (P9.storefault === 'crash') throw crasherr();
    if (sup) localStorage.setItem(LSKEY, JSON.stringify(sup));
    if (dels) for (const k of dels) localStorage.removeItem(LSKEY + ':' + k);
  }
  async keys() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(LSKEY + ':')) out.push(k.slice(LSKEY.length + 1)); }
    return out;
  }
  async del(keys) { for (const k of keys) localStorage.removeItem(LSKEY + ':' + k); }
  async clear() { for (const k of await this.keys()) localStorage.removeItem(LSKEY + ':' + k); localStorage.removeItem(LSKEY); }
  async count() { return (await this.keys()).length; }
}

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function txdone(tx) {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error || crasherr());
  });
}
class IdbStore {
  static open(name) {
    return new Promise((res, rej) => {
      let r;
      try { r = indexedDB.open(name, 1); } catch (e) { rej(e); return; }
      r.onupgradeneeded = () => { const db = r.result; db.createObjectStore('blocks'); db.createObjectStore('meta'); };
      r.onsuccess = () => res(new IdbStore(r.result));
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('blocked by another tab'));
    });
  }
  constructor(db) { this.kind = 'IndexedDB'; this.db = db; db.onversionchange = () => db.close(); }
  async getsuper() { return req(this.db.transaction('meta').objectStore('meta').get('super')); }
  get(keys) {
    const tx = this.db.transaction('blocks'), st = tx.objectStore('blocks'), out = new Array(keys.length);
    keys.forEach((k, i) => { const r = st.get(k); r.onsuccess = () => { out[i] = r.result === undefined ? undefined : new Uint8Array(r.result); }; });
    return txdone(tx).then(() => out);
  }
  commit(blocks, sup, dels) {
    if (dels && dels.length) {
      let t0;
      try { t0 = this.db.transaction('blocks', 'readwrite'); t0.objectStore('blocks').delete('-'); } catch (e) { return Promise.reject(e); }
      return txdone(t0).then(() => this.commit1(blocks, sup, dels));
    }
    return this.commit1(blocks, sup, dels);
  }
  commit1(blocks, sup, dels) {
    let tx;
    try { tx = this.db.transaction(['blocks', 'meta'], 'readwrite'); } catch (e) { return Promise.reject(e); }
    const done = txdone(tx), st = tx.objectStore('blocks');
    if (dels) for (const k of dels) st.delete(k);
    for (const [k, v] of blocks) st.put(v.buffer.byteLength === v.length ? v.buffer : v.slice().buffer, k);
    if (P9.storefault === 'quota') { tx.abort(); return done.catch(() => { throw quotaerr(); }); }
    if (P9.storefault === 'crash') { tx.abort(); return done; }
    if (sup) tx.objectStore('meta').put(sup, 'super');
    return done;
  }
  async keys() { return req(this.db.transaction('blocks').objectStore('blocks').getAllKeys()); }
  del(keys) {
    const tx = this.db.transaction('blocks', 'readwrite'), st = tx.objectStore('blocks');
    for (const k of keys) st.delete(k);
    return txdone(tx);
  }
  clear() {
    const tx = this.db.transaction(['blocks', 'meta'], 'readwrite');
    tx.objectStore('blocks').clear(); tx.objectStore('meta').clear();
    return txdone(tx);
  }
  async count() { return req(this.db.transaction('blocks').objectStore('blocks').count()); }
  close() { this.db.close(); }
}
P9.IdbStore = IdbStore; P9.LsStore = LsStore; P9.MemStore = MemStore;

P9.storewhy = [];
P9.storeopen = (async () => {
  P9.tstore0 = performance.now();
  let want = '';
  try { want = new URLSearchParams(location.search).get('store') || ''; } catch (e) { }
  if (want !== 'ls' && want !== 'mem') {
    if (!window.indexedDB) P9.storewhy.push('no IndexedDB in this browser');
    else {
      try {
        const st = await Promise.race([IdbStore.open(LSKEY), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 4000))]);
        P9.tstore1 = performance.now();
        return st;
      } catch (e) { P9.storewhy.push('IndexedDB: ' + (e && (e.message || e.name) || 'refused')); }
    }
  }
  if (want !== 'mem') {
    try { localStorage.setItem(LSKEY + '.probe', '1'); localStorage.removeItem(LSKEY + '.probe'); return new LsStore(); }
    catch (e) { P9.storewhy.push('localStorage: ' + (e && e.name || 'refused')); }
  }
  return new MemStore();
})();

const BS = 8192, NP = BS / 32;
P9.BLOCK = BS;

function putstream(b, add) {
  if (b.length <= BS) return add(b);
  let sc = [];
  for (let o = 0; o < b.length; o += BS) sc.push(add(b.subarray(o, o + BS)));
  while (sc.length > 1) {
    const up = [];
    for (let i = 0; i < sc.length; i += NP) {
      const n = Math.min(NP, sc.length - i), p = new Uint8Array(32 * n);
      for (let j = 0; j < n; j++) p.set(unhex(sc[i + j]), 32 * j);
      up.push(add(p));
    }
    sc = up;
  }
  return sc[0];
}
P9.putstream = putstream;

class Venti {
  constructor(be) { this.be = be; this.known = new Set(); this.cache = null; }
  async read(scores) {
    const C = this.cache, got = new Map();
    const miss = C ? scores.filter(k => !C.has(k)) : scores;
    for (let i = 0; i < miss.length; i += 512) {
      const part = miss.slice(i, i + 512), bs = await this.be.get(part);
      for (let j = 0; j < part.length; j++) {
        const b = bs[j];
        if (b === undefined) throw err('venti: lost block ' + part[j].slice(0, 16));
        if (hex(sha256(b)) !== part[j]) throw err('venti: block ' + part[j].slice(0, 16) + ' is corrupt');
        this.known.add(part[j]);
        if (C) C.set(part[j], b);
        got.set(part[j], b);
      }
    }
    return scores.map(k => got.has(k) ? got.get(k) : C.get(k));
  }
  async getstream(score, len) {
    if (len <= BS) {
      const [b] = await this.read([score]);
      if (b.length !== len) throw err('venti: bad length in block ' + score.slice(0, 16));
      return b;
    }
    let n = Math.ceil(len / BS), depth = 0;
    while (n > 1) { n = Math.ceil(n / NP); depth++; }
    let level = [score];
    for (let d = 0; d < depth; d++) {
      const next = [];
      for (const b of await this.read(level)) for (let o = 0; o < b.length; o += 32) next.push(hex(b.subarray(o, o + 32)));
      level = next;
    }
    const out = new Uint8Array(len);
    let o = 0;
    for (const b of await this.read(level)) {
      if (o + b.length > len) throw err('venti: stream longer than its length');
      out.set(b, o); o += b.length;
    }
    if (o !== len) throw err('venti: stream shorter than its length');
    return out;
  }
  async streamscores(score, len, into) {
    into.add(score);
    if (len <= BS) return;
    let n = Math.ceil(len / BS), depth = 0;
    while (n > 1) { n = Math.ceil(n / NP); depth++; }
    let level = [score];
    for (let d = 0; d < depth; d++) {
      const next = [];
      for (const b of await this.read(level)) for (let o = 0; o < b.length; o += 32) { const s = hex(b.subarray(o, o + 32)); next.push(s); into.add(s); }
      level = next;
    }
  }
}
P9.Venti = Venti;

P9.storepre = P9.storeopen.then(async be => {
  const v = new Venti(be);
  v.cache = new Map();
  let sup = null;
  try { sup = await be.getsuper(); } catch (e) { return { v, sup: null, err: e }; }
  if (!sup || sup.v !== 3) return { v, sup };
  try {
    let level = P9.decents((await v.read([sup.root]))[0]);
    while (level.length) {
      const dirs = level.filter(([d]) => d.mode & P9.DMDIR);
      const bufs = await Promise.all(dirs.map(([d, s]) => v.getstream(s, d.length)));
      level = [].concat(...bufs.map(P9.decents));
    }
    if (sup.dump) await v.getstream(sup.dump, sup.dumplen);
  } catch (e) { }
  P9.tstore2 = performance.now();
  return { v, sup };
});

P9.encents = function (ents) {
  const w = new P9.Buf(96 * ents.length + 16);
  for (const [d, score] of ents) { P9.packdir(d, w); w.bytes(unhex(score)); }
  return w.done();
};
P9.decents = function (b) {
  const r = new P9.Rd(b), out = [];
  while (r.o < r.end) { const d = P9.unpackdirr(r); out.push([d, hex(r.bytes(32))]); }
  return out;
};

P9.dumpday = function (ms) {
  const d = new Date(ms);
  return d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
};
P9.dumpname = function (dumps, ms) {
  const day = P9.dumpday(ms), n = dumps.filter(x => x.name.startsWith(day)).length;
  return day + (n ? String(n) : '');
};
P9.dumptext = dumps => dumps.map(x => x.name + ' ' + x.score + ' ' + x.t + '\n').join('');
P9.parsedumps = s => P9.str(s).split('\n').filter(Boolean).map(l => { const [name, score, t] = l.split(' '); return { name, score, t: +t }; });
})();
