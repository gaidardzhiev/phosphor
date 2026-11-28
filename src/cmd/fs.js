// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });
const MAX = 256 * 1048576;

function archivefs(name, ents) {
  const fs = new P9.RamFs(name);
  let total = 0;
  for (const e of ents) {
    const path = e.name.split('/').filter(x => x && x !== '.' && x !== '..').join('/');
    if (!path) continue;
    if (e.dir) { fs.mkpath('/' + path, (e.mode & 0o777) || 0o775); continue; }
    total += e.data.length;
    if (total > MAX) throw err(name + ': archive holds more than 256 MB');
    const n = fs.putfile('/' + path, e.data, ((e.mode & 0o777) || 0o664) & ~0o222);
    if (e.mtime) n.mtime = n.atime = e.mtime;
  }
  fs.ro = true;
  return fs;
}
async function mountpoint(p, mtpt) {
  if (!await p.exists(mtpt)) { const fd = await p.create(mtpt, P9.OREAD, P9.DMDIR | 0o775); await p.close(fd); }
}

P9.cmd('tarfs', '[-m mtpt] file', async function (p) {
  const { f, args } = P9.arg(p, 'm:');
  if (args.length !== 1) throw usage();
  let b = await p.readfile(args[0]);
  if (b[0] === 0x1f && b[1] === 0x8b) b = await P9.gz(b, true);
  let fs;
  try { fs = archivefs('tarfs', P9.tar.read(b).filter(e => e.type !== 'other').map(e => ({ name: e.name, dir: e.type === 'dir', mode: e.mode, mtime: e.mtime, data: e.data }))); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal(args[0] + ': ' + P9.errstr(e)); }
  const mtpt = f.m || '/n/tar';
  await mountpoint(p, mtpt);
  await P9.postmountsrv(p, fs, null, mtpt, P9.MREPL, 'tarfs');
  return '';
}, `
NAME
     tarfs, zipfs - mount an archive

SYNOPSIS
     tarfs [ -m mtpt ] file.tar
     zipfs [ -m mtpt ] file.zip

DESCRIPTION
     Tarfs reads a tar archive (gzipped or not) and mounts its
     contents, read only, on mtpt, by default /n/tar. Zipfs does
     the same for a zip file at /n/zip, inflating with the
     browser's DecompressionStream; stored and deflated members
     are understood.

          tarfs /tmp/src.tar; ls /n/tar
          zipfs -m /n/docs docs.zip

     The archive is read whole when mounted.

SEE ALSO
     tar(1), ramfs(4)
`);
P9.man['1/zipfs'] = P9.man['1/tarfs'];

async function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw err('not a zip file');
  const n = v.getUint16(eocd + 10, true);
  let o = v.getUint32(eocd + 16, true);
  const out = [];
  for (let k = 0; k < n; k++) {
    if (o + 46 > b.length || v.getUint32(o, true) !== 0x02014b50) throw err('zip: bad central directory');
    const method = v.getUint16(o + 10, true), dtime = v.getUint16(o + 12, true), ddate = v.getUint16(o + 14, true);
    const csize = v.getUint32(o + 20, true), usize = v.getUint32(o + 24, true);
    const nlen = v.getUint16(o + 28, true), xlen = v.getUint16(o + 30, true), clen = v.getUint16(o + 32, true);
    const xattr = v.getUint32(o + 38, true), lho = v.getUint32(o + 42, true);
    const name = P9.str(b.subarray(o + 46, o + 46 + nlen));
    o += 46 + nlen + xlen + clen;
    if (usize > MAX) throw err('zip: member too large: ' + name);
    const mtime = Math.floor(new Date(1980 + (ddate >> 9), ((ddate >> 5) & 15) - 1, ddate & 31, dtime >> 11, (dtime >> 5) & 63, (dtime & 31) * 2) / 1000);
    const mode = (xattr >>> 16) & 0o777;
    if (name.endsWith('/')) { out.push({ name, dir: true, mode, mtime }); continue; }
    if (lho + 30 > b.length || v.getUint32(lho, true) !== 0x04034b50) throw err('zip: bad local header for ' + name);
    const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true);
    const raw = b.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') throw err('zip: this browser has no DecompressionStream');
      data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    } else throw err('zip: ' + name + ': compression method ' + method + ' not supported');
    if (data.length !== usize) throw err('zip: ' + name + ': wrong size after inflating');
    out.push({ name, dir: false, mode, mtime, data });
  }
  return out;
}
P9.unzip = unzip;
P9.cmd('zipfs', '[-m mtpt] file', async function (p) {
  const { f, args } = P9.arg(p, 'm:');
  if (args.length !== 1) throw usage();
  let fs;
  try { fs = archivefs('zipfs', await unzip(await p.readfile(args[0]))); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal(args[0] + ': ' + P9.errstr(e)); }
  const mtpt = f.m || '/n/zip';
  await mountpoint(p, mtpt);
  await P9.postmountsrv(p, fs, null, mtpt, P9.MREPL, 'zipfs');
  return '';
}, null);

class KvFs extends P9.Srv {
  constructor(db, name) { super('kvfs', 'M'); this.db = db; this.name = name; this.keys = new Map(); this.npath = 1; this.mtime = P9.sec(); }
  static async open(name) {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('kvfs.' + name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const fs = new KvFs(db, name);
    await new Promise((res, rej) => {
      const tx = db.transaction('kv'), cur = tx.objectStore('kv').openCursor();
      cur.onsuccess = () => { const c = cur.result; if (!c) return; fs.keys.set(c.key, { data: new Uint8Array(c.value.data), mtime: c.value.mtime, path: fs.npath++ }); c.continue(); };
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    return fs;
  }
  tx(fn) {
    return new Promise((res, rej) => { const t = this.db.transaction('kv', 'readwrite'); fn(t.objectStore('kv')); t.oncomplete = res; t.onerror = t.onabort = () => rej(err('kvfs: ' + (t.error && t.error.name || 'cannot save'))); });
  }
  dir(k) {
    const v = k === null ? null : this.keys.get(k);
    return { type: 77, dev: this.dev, qid: { type: v ? 0 : P9.QTDIR, vers: 0, path: v ? v.path : 0 }, mode: v ? 0o664 : P9.DMDIR | 0o775, atime: v ? v.mtime : this.mtime, mtime: v ? v.mtime : this.mtime, length: v ? v.data.length : 0, name: k === null ? '/' : k, uid: P9.USER, gid: P9.USER, muid: P9.USER };
  }
  async attach() { return { key: null, qid: this.dir(null).qid }; }
  async walk1(f, name) {
    if (f.key !== null) throw err(E.notdir);
    if (name === '..') return { key: null, qid: this.dir(null).qid };
    if (!this.keys.has(name)) throw err(E.noent);
    return { key: name, qid: this.dir(name).qid };
  }
  async open(f, mode) {
    if (f.key === null) return;
    const v = this.keys.get(f.key);
    if (!v) throw err(E.noent);
    f.buf = mode & P9.OTRUNC ? P9.EMPTY : v.data; f.len = f.buf.length; f.changed = !!(mode & P9.OTRUNC);
  }
  async create(f, name, perm, mode) {
    if (f.key !== null) throw err(E.notdir);
    if (perm & P9.DMDIR) throw err('kvfs: keys only, no directories');
    if (this.keys.has(name)) throw err(E.exist);
    const v = { data: P9.EMPTY, mtime: P9.sec(), path: this.npath++ };
    this.keys.set(name, v);
    await this.tx(st => st.put({ data: v.data, mtime: v.mtime }, name));
    return { key: name, qid: this.dir(name).qid, buf: P9.EMPTY, len: 0, changed: false };
  }
  async read(f, off, count) {
    if (f.key === null) {
      if (off === 0) f.list = [...this.keys.keys()].sort().map(k => this.dir(k));
      return this.dirread(f, off, count, () => f.list);
    }
    return P9.readbytes(f.buf.subarray(0, f.len), off, count);
  }
  async write(f, off, data) {
    if (f.key === null) throw err(E.isdir);
    const end = off + data.length;
    if (end > 16 * 1048576) throw err('kvfs: value larger than 16 MB');
    if (end > f.buf.length) { const nb = new Uint8Array(Math.max(end, f.buf.length * 2)); nb.set(f.buf.subarray(0, f.len)); f.buf = nb; }
    else if (!f.changed) f.buf = f.buf.slice();
    f.buf.set(data, off); f.len = Math.max(f.len, end); f.changed = true;
    return data.length;
  }
  async clunk(f) {
    if (f.key === null || !f.changed || !this.keys.has(f.key)) return;
    const v = this.keys.get(f.key);
    v.data = f.buf.slice(0, f.len); v.mtime = P9.sec();
    await this.tx(st => st.put({ data: v.data, mtime: v.mtime }, f.key));
  }
  async remove(f) {
    if (f.key === null) throw err(E.perm);
    this.keys.delete(f.key);
    await this.tx(st => st.delete(f.key));
  }
  async stat(f) { if (f.key !== null && !this.keys.has(f.key)) throw err(E.noent); return this.dir(f.key); }
  async wstat(f, d) {
    if (f.key === null || !d.name || d.name === f.key) return;
    if (this.keys.has(d.name)) throw err(E.exist);
    const v = this.keys.get(f.key);
    this.keys.delete(f.key); this.keys.set(d.name, v);
    await this.tx(st => { st.delete(f.key); st.put({ data: v.data, mtime: v.mtime }, d.name); });
    f.key = d.name;
  }
}
P9.cmd('kvfs', '[-m mtpt] [name]', async function (p) {
  const { f, args } = P9.arg(p, 'm:');
  const name = args[0] || 'default';
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) await p.sysfatal('bad name ' + name);
  if (!window.indexedDB) await p.sysfatal('no IndexedDB in this browser');
  const fs = await KvFs.open(name);
  const mtpt = f.m || '/n/kv';
  await mountpoint(p, mtpt);
  await P9.postmountsrv(p, fs, 'kvfs.' + name, mtpt, P9.MREPL | P9.MCREATE, 'kvfs');
  return '';
}, `
NAME
     kvfs - keys and values kept in the browser

SYNOPSIS
     kvfs [ -m mtpt ] [ name ]

DESCRIPTION
     Kvfs serves a directory of keys, each a file holding its
     value, kept in the IndexedDB database kvfs.name (default
     name: default) and mounted on mtpt (default /n/kv). It is
     posted as /srv/kvfs.name.

          kvfs; echo blue >/n/kv/colour; cat /n/kv/colour
          ls /n/kv; rm /n/kv/colour

     Creating a file makes a key, closing a written file stores
     its value, removing it deletes the key, renaming renames
     it. There are no subdirectories.

SEE ALSO
     ramfs(4)
`);

P9.cmd('hellofs', '[-m mtpt]', async function (p) {
  const { f } = P9.arg(p, 'm:');
  const S = P9.S;
  let greeting = 'hello, world';
  let count = 0;
  const tree = S.dir({
    hello: S.text(() => greeting + '\n'),
    count: S.text(() => String(++count) + '\n'),
    ctl: S.ctl(() => 'greeting ' + greeting + '\n', (fid, line) => {
      const [cmd, ...rest] = line.split(' ');
      if (cmd === 'greeting') greeting = rest.join(' ');
      else if (cmd === 'reset') count = 0;
      else throw P9.err('bad command ' + cmd);
    }),
    letters: S.dir(() => [...greeting].map((c, i) => [String(i), S.text(() => c + '\n')])),
  });
  const srv = new P9.Synth('hellofs', 'M', tree);
  await mountpoint(p, f.m || '/n/hello');
  await P9.postmountsrv(p, srv, 'hellofs', f.m || '/n/hello', P9.MREPL, 'hellofs');
  return '';
}, `
NAME
     hellofs - a file server in forty lines

SYNOPSIS
     hellofs [ -m mtpt ]

DESCRIPTION
     Hellofs is the example of the tutorial A file server in 40
     lines (doc/fileserver.typ): files hello, count, ctl and a
     directory letters, mounted on /n/hello. cat /bin/hellofs
     shows its source.

          hellofs; cat /n/hello/hello
          echo greeting bonjour >/n/hello/ctl; ls /n/hello/letters

SEE ALSO
     intro(4), ramfs(4)
`);
})();

window.P9.file('/rc/bin/winwatch', `#!/bin/rc
# winwatch: list the windows and their labels
for(w in /mnt/wsys/*)
	if(test -d $w)
		echo \`{basename $w} \`{cat $w/label}
`, 0o555);
window.P9.defman(1, 'winwatch', `
NAME
     winwatch - list the windows

SYNOPSIS
     winwatch

DESCRIPTION
     Winwatch prints each window of the window system, from
     /mnt/wsys, with its label. It is an rc script; Plan 9's
     winwatch is a window of labels to click instead.

SEE ALSO
     cons(3)
`);
