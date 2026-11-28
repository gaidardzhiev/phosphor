// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E, err = P9.err;
const cmd = P9.cmd;
const isdir = d => !!(d.mode & P9.DMDIR);
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

const enc = new TextEncoder();
function octal(h, off, len, v) {
  const s = v.toString(8).padStart(len - 1, '0') + '\0';
  for (let i = 0; i < len; i++) h[off + i] = s.charCodeAt(i);
}
function put(h, off, len, s) { const b = enc.encode(s); h.set(b.subarray(0, len), off); }
function header(name, type, size, mode, mtime) {
  const h = new Uint8Array(512);
  put(h, 0, 100, name);
  octal(h, 100, 8, mode & 0o7777); octal(h, 108, 8, 0); octal(h, 116, 8, 0);
  octal(h, 124, 12, size); octal(h, 136, 12, Math.max(0, Math.floor(mtime)));
  h.fill(32, 148, 156);
  h[156] = type.charCodeAt(0);
  put(h, 257, 6, 'ustar'); h[262] = 0; put(h, 263, 2, '00');
  put(h, 265, 32, P9.USER); put(h, 297, 32, P9.USER);
  return h;
}
function checksum(h) {
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
  const s = sum.toString(8).padStart(6, '0') + '\0 ';
  for (let i = 0; i < 8; i++) h[148 + i] = s.charCodeAt(i);
  return h;
}
function pad(n) { return (512 - n % 512) % 512; }
P9.tar = {
  write(ents) {
    const parts = [];
    let total = 0;
    const push = b => { parts.push(b); total += b.length; };
    for (const e of ents) {
      let name = e.dir && !e.name.endsWith('/') ? e.name + '/' : e.name;
      const data = e.dir ? P9.EMPTY : e.data;
      if (enc.encode(name).length > 100) {
        let rec = ' path=' + name + '\n', n = enc.encode(rec).length;
        let len = n + String(n).length;
        if (String(len).length !== String(n).length) len = n + String(len).length;
        const body = enc.encode(len + rec);
        push(checksum(header('PaxHeaders/' + name.slice(-80).replace(/^\/+/, ''), 'x', body.length, 0o644, e.mtime)));
        push(body); push(new Uint8Array(pad(body.length)));
        name = name.slice(0, 99);
      }
      push(checksum(header(name, e.dir ? '5' : '0', data.length, e.mode, e.mtime)));
      if (data.length) { push(data); push(new Uint8Array(pad(data.length))); }
      if (total > 256 * 1048576) throw err('tar: archive larger than 256 MB');
    }
    push(new Uint8Array(1024));
    return P9.concat(parts, total);
  },
  read(b) {
    const out = [];
    let o = 0, longname = null;
    const str = (off, len) => { let e = off; while (e < off + len && b[e]) e++; return P9.str(b.subarray(off, e)); };
    const num = (off, len) => {
      if (b[off] & 0x80) { let v = 0; for (let i = 1; i < len; i++) v = v * 256 + b[off + i]; return v; }
      const s = str(off, len).trim();
      return s ? parseInt(s, 8) : 0;
    };
    while (o + 512 <= b.length) {
      const h = b.subarray(o, o + 512);
      if (h.every(x => x === 0)) break;
      let sum = 0;
      for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
      if (sum !== num(o + 148, 8)) throw err('tar: bad header checksum at byte ' + o + ' (not a tar archive?)');
      const size = num(o + 124, 12), type = String.fromCharCode(h[156] || 48);
      let name = str(o, 100);
      if (str(o + 257, 5) === 'ustar') { const pre = str(o + 345, 155); if (pre) name = pre + '/' + name; }
      const data = b.subarray(o + 512, o + 512 + size);
      if (data.length !== size) throw err('tar: archive is truncated');
      o += 512 + size + pad(size);
      if (type === 'x') {
        const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(P9.str(data));
        if (m) longname = m[1];
        continue;
      }
      if (type === 'L') { longname = P9.str(data).replace(/\0.*$/s, ''); continue; }
      if (type === 'g') continue;
      if (longname !== null) { name = longname; longname = null; }
      out.push({ name, type: type === '5' ? 'dir' : type === '0' || type === '7' ? 'file' : 'other', tflag: type, mode: num(o - 512 - size - pad(size) + 100, 8), mtime: num(o - 512 - size - pad(size) + 136, 12), data });
    }
    return out;
  },
};
function safename(name) {
  const parts = name.split('/').filter(x => x !== '' && x !== '.');
  if (!parts.length || parts.some(x => x === '..')) return null;
  return parts.join('/');
}

async function gz(b, un) {
  if (typeof CompressionStream === 'undefined') throw err('this browser has no CompressionStream');
  const s = un ? new DecompressionStream('gzip') : new CompressionStream('gzip');
  try { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer()); }
  catch (e) { throw err(un ? 'not in gzip format' : 'compression failed'); }
}
P9.gz = gz;
const isgz = b => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

async function collect(p, path, name, ents, verbose) {
  const d = await p.stat(path);
  if (isdir(d)) {
    if (name) { ents.push({ name, dir: true, mode: d.mode & 0o777, mtime: d.mtime }); if (verbose) await verbose(name + '/'); }
    for (const k of (await p.ls(path)).sort((a, b) => a.name < b.name ? -1 : 1))
      await collect(p, path + '/' + k.name, name ? name + '/' + k.name : k.name, ents, verbose);
  } else {
    ents.push({ name, mode: d.mode & 0o777, mtime: d.mtime, data: await p.readfile(path) });
    if (verbose) await verbose(name);
  }
}
async function archive(p, files, verbose) {
  const ents = [];
  for (const f of files) {
    const name = P9.cleanname(f).replace(/^\/+/, '').replace(/^\.$/, '');
    await collect(p, f, name, ents, verbose);
  }
  return P9.tar.write(ents);
}
async function mkdirp(p, path) {
  let cur = path.startsWith('/') ? '' : '.';
  for (const e of path.split('/').filter(x => x !== '' && x !== '.')) {
    cur += '/' + e;
    const d = await p.exists(cur);
    if (d) { if (!isdir(d)) throw err(cur + ': ' + E.notdir); continue; }
    const fd = await p.create(cur, P9.OREAD, P9.DMDIR | 0o775); await p.close(fd);
  }
}
async function extract(p, ents, dir, pick, verbose) {
  let st = '';
  for (const e of ents) {
    const rel = safename(e.name);
    if (rel === null) { await p.warn('skipping unsafe name ' + JSON.stringify(e.name)); st = 'unsafe name'; continue; }
    if (pick && !pick.some(x => rel === x || rel.startsWith(x + '/'))) continue;
    const path = (dir || '.') + '/' + rel;
    try {
      if (e.type === 'dir') await mkdirp(p, path);
      else if (e.type === 'file') {
        if (rel.includes('/')) await mkdirp(p, (dir || '.') + '/' + P9.dirname(rel));
        const fd = await p.create(path, P9.OWRITE, (e.mode & 0o777) || 0o664);
        try { if (e.data.length) await p.write(fd, e.data); } finally { await p.close(fd); }
        const nd = P9.nulldir(); nd.length = -1;
        nd.mode = e.mode & 0o777 ? e.mode & 0o777 : -1 >>> 0;
        nd.mtime = e.mtime ? e.mtime : -1 >>> 0;
        await p.wstat(path, nd).catch(x => { if (x.fatal) throw x; });
      } else { await p.warn(rel + ': skipping, not a file or directory (type ' + e.tflag + ')'); continue; }
      if (verbose) await verbose(rel + (e.type === 'dir' ? '/' : ''));
    } catch (x) { if (x.fatal) throw x; await p.warn(path + ': ' + P9.errstr(x)); st = P9.errstr(x); }
  }
  return st;
}

cmd('tar', 'c|t|x[vfz] [archive] [file ...]', async function (p) {
  const a = p.args.slice(1);
  if (!a.length) throw usage();
  const key = a.shift().replace(/^-/, '');
  const op = key[0];
  if (!'ctx'.includes(op) || /[^ctxvfzT]/.test(key)) throw usage();
  const v = key.includes('v'), z = key.includes('z');
  let file = null;
  if (key.includes('f')) { file = a.shift(); if (file === undefined) throw usage(); }
  const say = fd => async s => p.write(fd, s + '\n');
  if (op === 'c') {
    if (!a.length) throw usage();
    let b = await archive(p, a, v ? say(file ? 1 : 2) : null);
    if (z) b = await gz(b);
    if (file) { const fd = await p.create(file, P9.OWRITE, 0o664); try { await p.write(fd, b); } finally { await p.close(fd); } }
    else await p.write(1, b);
    return '';
  }
  let b = file ? await p.readfile(file) : await p.readall(0);
  if (z || isgz(b)) b = await gz(b, true);
  const ents = P9.tar.read(b);
  const pick = a.length ? a.map(x => safename(x) || x) : null;
  if (op === 't') {
    const out = [];
    for (const e of ents) {
      if (pick && !pick.some(x => e.name.replace(/\/$/, '') === x || e.name.startsWith(x + '/'))) continue;
      out.push(v ? P9.modestr((e.type === 'dir' ? P9.DMDIR : 0) | e.mode) + ' ' + String(e.data.length).padStart(8) + ' ' + P9.lsdate(e.mtime) + ' ' + e.name : e.name);
    }
    await p.write(1, out.map(x => x + '\n').join(''));
    return '';
  }
  return extract(p, ents, '.', pick, v ? say(1) : null);
}, `
NAME
     tar - archives

SYNOPSIS
     tar c[vfz] [ archive ] file ...
     tar t[vfz] [ archive ] [ file ... ]
     tar x[vfz] [ archive ] [ file ... ]

DESCRIPTION
     Tar makes (c), lists (t) and unpacks (x) POSIX ustar archives,
     the format other systems' tar reads. With f the archive is the
     next argument, otherwise standard input or output; v names
     each file; z compresses with gzip (reading, a gzipped archive
     is recognised anyway).

     Names are stored relative: a leading / is dropped. Unpacking
     refuses names containing .. and skips links and devices.
     Long names use pax headers.

EXAMPLES
          tar cf /tmp/home.tar $home
          tar tvf /tmp/home.tar
          cd /tmp; tar xf home.tar usr/glenda/lib
          tar cz lib >/dev/download/lib.tgz

SEE ALSO
     import(1), upload(3)
`);

cmd('gzip', '[-d] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'dc');
  const un = f.d || p.args[0].endsWith('gunzip');
  if (!args.length) { await p.write(1, await gz(await p.readall(0), un)); return ''; }
  let st = '';
  for (const n of args) {
    try {
      const out = un ? n.replace(/\.t?gz$/, x => x === '.tgz' ? '.tar' : '') : n + '.gz';
      if (out === n) throw err('name does not end in .gz');
      const b = await gz(await p.readfile(n), un);
      if (f.c) { await p.write(1, b); continue; }
      const fd = await p.create(out, P9.OWRITE, 0o664);
      try { await p.write(fd, b); } finally { await p.close(fd); }
    } catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
}, `
NAME
     gzip, gunzip - compress

SYNOPSIS
     gzip [ -dc ] [ file ... ]
     gunzip [ -c ] [ file ... ]

DESCRIPTION
     Gzip compresses each file into file.gz with the browser's
     CompressionStream; gunzip (or gzip -d) undoes it, writing
     file for file.gz and file.tar for file.tgz. The originals
     are kept. With no files they filter standard input to
     standard output; -c writes to standard output.

BUGS
     A browser without CompressionStream says so.
`);
P9.progs.gunzip = P9.progs.gzip;
P9.man['1/gunzip'] = P9.man['1/gzip'];

cmd('import', '[-v] [dir] | [-abcn] system file [mountpoint]', async function (p) {
  const { f, args } = P9.arg(p, 'vabcn');
  if (args.length >= 2) return P9.rimport(p, f, args);
  if (args.length > 1) throw usage();
  const dir = args[0] || '.';
  const d = await p.stat(dir);
  if (!isdir(d)) await p.sysfatal(dir + ': ' + E.notdir);
  const outer = P9.tar.read(await p.readfile('/dev/upload'));
  let ents = [];
  for (const e of outer) {
    if (e.type === 'file' && !e.name.includes('/') && /\.(tar|tar\.gz|tgz)$/.test(e.name)) {
      const b = isgz(e.data) ? await gz(e.data, true) : e.data;
      ents = ents.concat(P9.tar.read(b));
    } else ents.push(e);
  }
  return extract(p, ents, dir, null, async s => p.write(1, s + '\n'));
}, `
NAME
     import - unpack files from the browser

SYNOPSIS
     import [ dir ]

DESCRIPTION
     Import reads /dev/upload, which asks the browser for files
     (its picker, or the files dropped on the window), and writes
     them into dir, by default the current directory, naming each
     one. A chosen archive (.tar, .tar.gz, .tgz) is unpacked
     instead of copied, so an export from another browser comes
     back as it was:

          cd; import

BUGS
     Import here is not Plan 9's import, which mounts a remote
     name space.

SEE ALSO
     export(1), tar(1), upload(3)
`);

cmd('export', '[-o name] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'o:');
  const files = args.length ? args : ['.'];
  let name = f.o || ((P9.str(await p.readfile('/dev/sysname').catch(() => P9.utf8(P9.NAME))).trim() || P9.NAME) + '-' + P9.dumpday(P9.clock.now()).replace('/', '') + '.tar');
  if (name.includes('/')) await p.sysfatal('the name is a file name, not a path');
  const b = await archive(p, files, null);
  const fd = await p.create('/dev/download/' + name, P9.OWRITE, 0o666);
  try { await p.write(fd, b); } finally { await p.close(fd); }
  await p.write(1, name + ': ' + b.length + ' bytes\n');
  return '';
}, `
NAME
     export - save files from here in the browser's downloads

SYNOPSIS
     export [ -o name ] [ file ... ]

DESCRIPTION
     Export writes the files (default: the current directory) as
     a tar archive to /dev/download, which hands it to the
     browser as a download named name, by default
     sysname-YYYYMMDD.tar. Import(1) in any browser unpacks it.

          cd; export
          export -o lib.tar $home/lib

SEE ALSO
     import(1), tar(1), upload(3)
`);

cmd('snap', '', async function (p) {
  const r = await p.consolecmd('/srv/fscons', 'snap');
  await p.write(1, r);
  return r.startsWith('snap: /n/dump/') ? '' : r.trim();
}, `
NAME
     snap - take a dump now

SYNOPSIS
     snap

DESCRIPTION
     Snap saves the root file server and adds its tree to the
     dump as /n/dump/YYYY/MMDD, or MMDD1, MMDD2 and so on when the
     day already has one. It is echo snap >/srv/fscons. The
     system also takes a dump by itself before the first change
     of each day.

SEE ALSO
     yesterday(1), dump(4)
`);

async function dumplist(p) {
  const out = [];
  for (const y of (await p.ls('/n/dump')).map(d => d.name).sort())
    for (const d of (await p.ls('/n/dump/' + y)).map(d => d.name)) out.push(y + '/' + d);
  return out.sort((a, b) => {
    const da = a.slice(0, 9), db = b.slice(0, 9);
    return da !== db ? (da < db ? -1 : 1) : (+(a.slice(9) || 0)) - (+(b.slice(9) || 0));
  });
}
cmd('yesterday', '[-cd] [-n daysago] file ...', async function (p) {
  const { f, args } = P9.arg(p, 'cdn:');
  if (!args.length) throw usage();
  const dumps = await dumplist(p);
  const back = f.n ? parseInt(f.n, 10) : 0;
  if (isNaN(back) || back < 0) throw usage();
  const t = new Date(P9.clock.now());
  t.setDate(t.getDate() - back);
  const day = P9.dumpday(+t);
  let pick = null;
  for (const x of dumps) if (x.slice(0, 9) <= day && (!pick || x.slice(0, 9) > pick.slice(0, 9))) pick = x;
  if (!pick) await p.sysfatal('no dump on or before ' + day);
  const fd = await p.open('.', P9.OREAD);
  let cwd;
  try { cwd = await p.fd2path(fd); } finally { await p.close(fd); }
  let st = '';
  for (const n of args) {
    const abs = P9.cleanname(n.startsWith('/') ? n : cwd + '/' + n);
    const old = '/n/dump/' + pick + abs;
    if (f.c) {
      try { await p.writefile(n, await p.readfile(old)); await p.write(1, 'cp ' + old + ' ' + n + '\n'); }
      catch (e) { if (e.fatal) throw e; await p.warn(old + ': ' + P9.errstr(e)); st = P9.errstr(e); }
    } else if (f.d) {
      const r = await P9.diffpaths(p, old, n, {});
      if (r && r !== 'some') st = r;
    } else await p.write(1, old + '\n');
  }
  return st;
}, `
NAME
     yesterday - the dumped copy of a file

SYNOPSIS
     yesterday [ -cd ] [ -n daysago ] file ...

DESCRIPTION
     Yesterday prints the name of each file in the dump: the
     first dump taken today, which holds the files as they were
     before today's changes, or the latest dump before today when
     there is none yet. With -n, the dump of daysago days earlier
     (or the latest before it).

     -d runs diff(1) between the dumped and the current file; -c
     copies the dumped file over the current one.

EXAMPLES
          yesterday notes.txt
          cat \`{yesterday notes.txt}
          yesterday -d -n 7 $home/lib/profile

SEE ALSO
     snap(1), dump(4), diff(1)
`);

function hunks(A, B, eq) {
  let lo = 0, ah = A.length, bh = B.length;
  while (lo < ah && lo < bh && eq(A[lo], B[lo])) lo++;
  while (ah > lo && bh > lo && eq(A[ah - 1], B[bh - 1])) { ah--; bh--; }
  const n = ah - lo, m = bh - lo, max = n + m;
  if (n === 0 && m === 0) return [];
  if (n === 0 || m === 0 || max > 0 && (max * Math.min(n, m) > 4e8)) return [[lo, ah, lo, bh]];
  const off = max + 1, V = new Int32Array(2 * max + 3), trace = [];
  let D = -1;
  outer: for (let d = 0; d <= max; d++) {
    trace.push(V.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && V[off + k - 1] < V[off + k + 1]) ? V[off + k + 1] : V[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && eq(A[lo + x], B[lo + y])) { x++; y++; }
      V[off + k] = x;
      if (x >= n && y >= m) { D = d; break outer; }
    }
  }
  const match = [];
  let x = n, y = m;
  for (let d = D; d > 0; d--) {
    const Vd = trace[d], at = k => Vd[k + d + 1];
    const k = x - y;
    const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = at(pk), py = px - pk;
    while (x > px && y > py) { x--; y--; match.push([x, y]); }
    x = px; y = py;
  }
  while (x > 0 && y > 0) { x--; y--; match.push([x, y]); }
  match.reverse();
  const out = [];
  let i = 0, j = 0;
  for (const [mx, my] of match) {
    if (mx > i || my > j) out.push([lo + i, lo + mx, lo + j, lo + my]);
    i = mx + 1; j = my + 1;
  }
  if (i < n || j < m) out.push([lo + i, lo + n, lo + j, lo + m]);
  return out;
}
P9.diffhunks = hunks;
const rng = (s, e) => s === e ? String(s) : s + ',' + e;
function normal(A, B, H) {
  const out = [];
  for (const [a0, a1, b0, b1] of H) {
    if (a0 === a1) out.push(a0 + 'a' + rng(b0 + 1, b1));
    else if (b0 === b1) out.push(rng(a0 + 1, a1) + 'd' + b0);
    else out.push(rng(a0 + 1, a1) + 'c' + rng(b0 + 1, b1));
    for (let i = a0; i < a1; i++) out.push('< ' + A[i]);
    if (a0 < a1 && b0 < b1) out.push('---');
    for (let j = b0; j < b1; j++) out.push('> ' + B[j]);
  }
  return out;
}
function unified(A, B, H, na, nb, C) {
  const out = ['--- ' + na, '+++ ' + nb];
  let g = 0;
  while (g < H.length) {
    let e = g;
    while (e + 1 < H.length && H[e + 1][0] - H[e][1] <= 2 * C) e++;
    const a0 = Math.max(0, H[g][0] - C), a1 = Math.min(A.length, H[e][1] + C);
    const b0 = Math.max(0, H[g][2] - C), b1 = Math.min(B.length, H[e][3] + C);
    out.push('@@ -' + (a1 - a0 === 1 ? a0 + 1 : (a0 + (a1 > a0 ? 1 : 0)) + ',' + (a1 - a0)) + ' +' + (b1 - b0 === 1 ? b0 + 1 : (b0 + (b1 > b0 ? 1 : 0)) + ',' + (b1 - b0)) + ' @@');
    let i = a0;
    for (let h = g; h <= e; h++) {
      for (; i < H[h][0]; i++) out.push(' ' + A[i]);
      for (let k = H[h][0]; k < H[h][1]; k++) out.push('-' + A[k]);
      for (let k = H[h][2]; k < H[h][3]; k++) out.push('+' + B[k]);
      i = H[h][1];
    }
    for (; i < a1; i++) out.push(' ' + A[i]);
    g = e + 1;
  }
  return out;
}
async function difffiles(p, na, nb, o) {
  const a = await p.readfile(na), b = await p.readfile(nb);
  if (a.length === b.length && a.every((x, i) => x === b[i])) return '';
  if (a.includes(0) || b.includes(0)) { await p.write(1, 'binary files ' + na + ' ' + nb + ' differ\n'); return 'some'; }
  const A = P9.splitlines(P9.str(a)), B = P9.splitlines(P9.str(b));
  const norm = o.b ? s => s.replace(/[ \t]+/g, ' ').replace(/ $/, '') : null;
  const eq = norm ? (x, y) => x === y || norm(x) === norm(y) : (x, y) => x === y;
  const H = hunks(A, B, eq);
  if (!H.length) return '';
  const lines = o.u ? unified(A, B, H, na, nb, 3) : o.c ? unified(A, B, H, na, nb, 3) : normal(A, B, H);
  if (o.multi && !o.u) lines.unshift('diff ' + na + ' ' + nb);
  await p.write(1, lines.map(l => l + '\n').join(''));
  return 'some';
}
P9.diffpaths = async function diffpaths(p, na, nb, o) {
  let da, db;
  try { da = await p.stat(na); } catch (e) { if (e.fatal) throw e; await p.warn(na + ': ' + P9.errstr(e)); return P9.errstr(e); }
  try { db = await p.stat(nb); } catch (e) { if (e.fatal) throw e; await p.warn(nb + ': ' + P9.errstr(e)); return P9.errstr(e); }
  if (isdir(da) && !isdir(db)) return diffpaths(p, na + '/' + P9.basename(nb), nb, o);
  if (!isdir(da) && isdir(db)) return diffpaths(p, na, nb + '/' + P9.basename(na), o);
  if (!isdir(da)) return difffiles(p, na, nb, o);
  const la = new Set((await p.ls(na)).map(d => d.name)), lb = new Set((await p.ls(nb)).map(d => d.name));
  let st = '';
  for (const n of [...new Set([...la, ...lb])].sort()) {
    if (!lb.has(n)) { await p.write(1, 'Only in ' + na + ': ' + n + '\n'); st = 'some'; continue; }
    if (!la.has(n)) { await p.write(1, 'Only in ' + nb + ': ' + n + '\n'); st = 'some'; continue; }
    const pa = na + '/' + n, pb = nb + '/' + n;
    const sa = await p.stat(pa), sb = await p.stat(pb);
    if (isdir(sa) !== isdir(sb)) { await p.write(1, pa + ' and ' + pb + ' are not the same kind of file\n'); st = 'some'; continue; }
    if (isdir(sa)) { if (o.r) { const r = await diffpaths(p, pa, pb, o); if (r) st = r; } else await p.write(1, 'Common subdirectories: ' + pa + ' and ' + pb + '\n'); continue; }
    const r = await difffiles(p, pa, pb, Object.assign({}, o, { multi: true }));
    if (r) st = r;
  }
  return st;
};
cmd('diff', '[-bcru] file1 file2', async function (p) {
  const { f, args } = P9.arg(p, 'bcru');
  if (args.length !== 2) throw usage();
  return P9.diffpaths(p, args[0], args[1], f);
}, `
NAME
     diff - differences between files

SYNOPSIS
     diff [ -bcru ] file1 file2

DESCRIPTION
     Diff prints the lines to change to turn file1 into file2, as
     ed-like commands: 3c3, 5a6,7, 8,9d7, followed by the old
     lines (<) and the new (>). With -u (or -c) it prints a
     unified diff with three lines of context instead. -b treats
     runs of blanks as one and ignores blanks at the end of a
     line.

     If one argument is a directory, the file of the same name in
     it is used. If both are, diff compares the files they share
     and names the ones only in one; -r descends into common
     subdirectories.

     The status is empty when there are no differences and some
     when there are.

EXAMPLES
          diff /n/dump/2026/1126/usr/glenda/notes notes
          diff -r /n/dump/2026/1120/usr/glenda $home

SEE ALSO
     cmp(1), yesterday(1)
`);
})();
