// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, err = P9.err;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });
const MAXDEPTH = 64;

async function score(p, s) {
  let m = /^vac:([0-9a-f]{64})$/.exec(s);
  if (m) return m[1];
  if (/^vac:/.test(s)) throw err('bad score ' + s.slice(0, 80) + ': want vac: and 64 hex digits');
  let t;
  try { t = P9.str(await p.readfile(s)).trim(); } catch (e) { if (e.fatal) throw e; throw err('bad score ' + s.slice(0, 80) + ': want vac: and 64 hex digits, or a file holding one'); }
  m = /^vac:([0-9a-f]{64})$/.exec(t);
  if (!m) throw err(s + ': does not hold a vac score');
  return m[1];
}

cmd('vac', '[-f file] [-n name] dir | -r score', async function (p) {
  const { f, args } = P9.arg(p, 'f:n:r:');
  if (f.r !== undefined) {
    if (args.length) throw usage();
    let h;
    try { h = await score(p, f.r); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
    try { await p.writeto('/mnt/venti/roots', 'del vac:' + h); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
    return '';
  }
  if (args.length !== 1) throw usage();
  const dir = P9.cleanname(P9.join(p.dot.path, args[0]));
  let top;
  try { top = await p.stat(dir); } catch (e) { if (e.fatal) throw e; await p.sysfatal(args[0] + ': ' + P9.errstr(e)); }
  if (!P9.isdir(top)) await p.sysfatal(args[0] + ': ' + P9.E.notdir);
  const fd = await p.open('/mnt/venti/write', P9.ORDWR);
  const sent = new Set();
  let pending = [], nfiles = 0;
  const add = b => {
    const k = P9.hex(P9.sha256(b));
    if (!sent.has(k)) { sent.add(k); pending.push(b.slice()); }
    return k;
  };
  const flush = async () => { const q = pending; pending = []; for (const b of q) await p.write(fd, b); };
  const enc = async (path, depth) => {
    if (depth > MAXDEPTH) throw err(path + ': deeper than ' + MAXDEPTH + ' directories');
    const ents = [];
    const list = P9.unpackdirs(await p.readfile(path)).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const d of list) {
      const kp = P9.join(path, d.name);
      if (P9.isdir(d)) {
        const [s, len] = await enc(kp, depth + 1);
        ents.push([Object.assign({}, d, { length: len, atime: d.mtime }), s]);
      } else {
        const data = await p.readfile(kp);
        ents.push([Object.assign({}, d, { length: data.length, atime: d.mtime }), P9.putstream(data, add)]);
        nfiles++;
      }
      await p.yield();
      if (pending.length > 64) await flush();
    }
    const b = P9.encents(ents);
    return [P9.putstream(b, add), b.length];
  };
  let rootent;
  try {
    const [s, len] = await enc(dir, 0);
    rootent = add(P9.encents([[Object.assign({}, top, { length: len, name: '/', atime: top.mtime }), s]]));
    await flush();
    const parts = [];
    for (let off = 0; ;) { const b = await p.pread(fd, 65536, off); if (!b.length) break; parts.push(b); off += b.length; }
    const back = P9.str(P9.concat(parts)).split('\n').filter(Boolean);
    if (back.length !== sent.size || back.some(k => !sent.has(k))) throw err('venti: stored blocks do not match what was sent');
  } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  finally { await p.close(fd); }
  try { await p.writeto('/mnt/venti/roots', 'add vac:' + rootent + ' ' + (f.n || dir)); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  const out = 'vac:' + rootent + '\n';
  if (f.f) await p.writefile(f.f, out);
  else await p.write(1, out);
  return '';
}, `
NAME
     vac - archive a tree in the block store

SYNOPSIS
     vac [ -f file ] [ -n name ] dir
     vac -r score

DESCRIPTION
     Vac copies the tree under dir into the root file server's
     block store, where blocks are named by the SHA-256 of their
     contents, and prints the archive's score, vac: and 64 hex
     digits (or writes it to file with -f). Identical blocks are
     stored once, whether they come from one archive, several,
     the root file server or its dumps, so archiving a tree
     again costs only what changed: access times are not kept
     (each file's is its modification time), so reading a file
     does not change the archive. Vacfs(4) mounts an archive.

     An archive is kept, safe from gc, until it is released with
     vac -r score (score as printed, or a file holding it). The
     archives kept are listed in /mnt/venti/roots, with the name
     given by -n (default dir) and the time.

     Vac reads dir through the name space, so it can archive a
     mounted tree from another tab. It follows mounts below dir.

FILES
     /mnt/venti/write   blocks in; reading gives their scores
     /mnt/venti/roots   the archives kept

BUGS
     Device files under dir are read like any other: vac /dev
     would wait for the console.

SEE ALSO
     vacfs(4), dump(4)
`);

cmd('vacfs', 'score [mountpoint]', async function (p) {
  const { args } = P9.arg(p, '');
  if (args.length < 1 || args.length > 2) throw usage();
  const mtpt = args[1] || '/n/vac';
  let srv;
  try {
    const h = await score(p, args[0]);
    const fs = K.rootfs;
    const [d, s] = await fs.vacroot(h);
    srv = new P9.VacFs(fs, d, s);
  } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  try { await p.stat(mtpt); } catch (e) { if (e.fatal) throw e; await p.create(mtpt, P9.OREAD, P9.DMDIR | 0o775).then(fd => p.close(fd)); }
  await P9.postmountsrv(p, srv, null, mtpt, P9.MREPL, 'vacfs');
  return '';
}, `
NAME
     vacfs - an archive made by vac, as a file tree

SYNOPSIS
     vacfs score [ mountpoint ]

DESCRIPTION
     Vacfs mounts the archive named by score (vac: and 64 hex
     digits, or a file holding that) on mountpoint, default
     /n/vac, read only. Files are read from the block store as
     they are opened, and every block is checked against its
     score on the way.

     A score that is malformed, not in this store, or not the
     root of an archive is refused with a message saying which.

SEE ALSO
     vac(1), dump(4)
`);
P9.man['4/vacfs'] = P9.man['1/vacfs'];
delete P9.man['1/vacfs'];
})();
