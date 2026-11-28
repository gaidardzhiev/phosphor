// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E;
const cmd = P9.cmd;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const isdir = d => !!(d.mode & P9.DMDIR);

cmd('ls', '[-dlnpqrstFQ] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'adlnpqrstuFQ');
  const names = args.length ? args : ['.'];
  const now = P9.sec();
  void now;
  let st = '';
  const out = [];
  const add = (d, path) => out.push({ d, path });
  const dirs = [];
  for (const n of names) {
    let d;
    try { d = await p.stat(n); }
    catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); st = P9.errstr(e); continue; }
    if (isdir(d) && !f.d) dirs.push(n); else add(d, n);
  }
  for (const n of dirs) {
    let ents;
    try { ents = await p.ls(n); }
    catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); st = P9.errstr(e); continue; }
    const pre = n === '.' && !args.length ? '' : n.endsWith('/') ? n : n + '/';
    for (const d of ents) add(d, pre + d.name);
  }
  if (!f.n) {
    if (f.t) out.sort((a, b) => b.d.mtime - a.d.mtime || cmp(a.path, b.path));
    else if (f.s) out.sort((a, b) => b.d.length - a.d.length || cmp(a.path, b.path));
    else out.sort((a, b) => cmp(a.path, b.path));
    if (f.r) out.reverse();
  }
  let wu = 0, wg = 0, wl = 0, wdev = 0;
  if (f.l) for (const { d } of out) { wu = Math.max(wu, d.uid.length); wg = Math.max(wg, d.gid.length); wl = Math.max(wl, String(d.length).length); wdev = Math.max(wdev, String(d.dev).length); }
  const lines = [];
  for (const { d, path } of out) {
    let name = f.p ? P9.basename(path) : path;
    if (f.Q) { } else if (/[\s'`^$#;&|<>(){}=]/.test(name)) name = P9.quote(name);
    if (f.F) name += isdir(d) ? '/' : (d.mode & 0o111) ? '*' : '';
    let line = '';
    if (f.s) line += String(Math.ceil(d.length / 1024)).padStart(4) + ' ';
    if (f.q) line += '(' + Number(d.qid.path).toString(16).padStart(16, '0') + ' ' + d.qid.vers + ' ' + d.qid.type.toString(16).padStart(2, '0') + ') ';
    if (f.l) {
      line += P9.modestr(d.mode) + ' ' + String.fromCharCode(d.type || 77) + ' ' + String(d.dev).padStart(wdev) + ' ' + d.uid.padEnd(wu) + ' ' + d.gid.padEnd(wg) + ' ' + String(d.length).padStart(wl) + ' ' + P9.lsdate(d.mtime) + ' ';
    }
    lines.push(line + name + '\n');
  }
  if (lines.length) await p.write(1, lines.join(''));
  return st;
}, `
NAME
     ls, lc - list contents of directory

SYNOPSIS
     ls [ -dlnpqrstFQ ] name ...
     lc [ -dlnqrstFQ ] name ...

DESCRIPTION
     For each directory argument, ls lists the contents of the
     directory; for each file argument, ls repeats its name and
     any other information requested. Output is sorted by name,
     one name per line. With no argument, the current directory
     is listed. Names in a listed directory are prefixed by the
     directory name unless it is the default.

     -d   list directories themselves, not their contents
     -l   long form: mode, device type and number, owner,
          group, length in bytes, modification time, name
     -n   do not sort
     -p   print only the final path element of each name
     -q   list the qid (path version type) of each file
     -r   reverse the order of sort
     -s   give size in Kbytes
     -t   sort by time modified, latest first
     -F   add / to directories and * to executables
     -Q   do not quote names containing special characters

     The mode string is the Plan 9 one: d (directory), a
     (append only), l (exclusive) or -, then t (temporary) or -,
     then the rwx bits for owner, group and others. -a is
     accepted and ignored: there are no hidden files.

     Lc lists in columns, using the width of the window.

SEE ALSO
     stat(5), mc(1)
`);

P9.file('/rc/bin/lc', '#!/bin/rc\n# lc: list in columns\nls -pF $* | mc\n', 0o555);
P9.defman(1, 'lc', `
NAME
     lc - list files in columns

SYNOPSIS
     lc [ file ... ]

DESCRIPTION
     Lc lists its files as ls -pF does, in columns as wide as
     the window (mc(1)). Lc is an rc script.

SEE ALSO
     ls(1), mc(1)
`);
cmd('mc', '[-N] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, '0123456789');
  let cols = 0;
  for (const k of Object.keys(f)) if (/\d/.test(k)) cols = cols * 10 + +k;
  let width = 80;
  try { const w = P9.str(await p.readfile('/dev/wctl')).trim().split(/\s+/); if (w[7]) width = +w[7]; } catch (e) { if (e.fatal) throw e; }
  const items = [];
  for await (const { fd } of p.inputs(args)) for await (const l of p.lines(fd)) items.push(l);
  if (!items.length) return '';
  const w = Math.max(...items.map(s => [...s].length)) + 2;
  const per = cols || Math.max(1, Math.floor(width / w));
  const rows = Math.ceil(items.length / per);
  const out = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < per; c++) {
      const i = c * rows + r;
      if (i >= items.length) continue;
      const last = (c + 1) * rows + r >= items.length;
      line += last ? items[i] : items[i].padEnd(w);
    }
    out.push(line.replace(/\s+$/, ''));
  }
  await p.write(1, out.join('\n') + '\n');
  return '';
}, `
NAME
     mc - multicolumn print

SYNOPSIS
     mc [ -N ] [ file ... ]

DESCRIPTION
     Mc splits the input into as many columns as will fit in
     the width of the window, read from /dev/wctl, or N
     columns. Entries are ordered down the columns.
`);

cmd('cat', '[file ...]', async function (p) {
  let st = '';
  const files = p.args.length > 1 ? p.args.slice(1) : ['/fd/0'];
  for (const name of files) {
    let fd;
    if (name === '/fd/0' && p.args.length === 1) fd = 0;
    else {
      try { fd = await p.open(name, P9.OREAD); }
      catch (e) { if (e.fatal) throw e; await p.warn("can't open " + name + ': ' + P9.errstr(e)); st = "can't open"; continue; }
    }
    try {
      for (;;) {
        const b = await p.read(fd, 65536);
        if (!b.length) break;
        await p.write(1, b);
      }
    } catch (e) { if (e.fatal) throw e; await p.warn('error reading ' + name + ': ' + P9.errstr(e)); st = 'read error'; }
    finally { if (fd !== 0) await p.close(fd); }
  }
  return st;
}, `
NAME
     cat - catenate files

SYNOPSIS
     cat [ file ... ]

DESCRIPTION
     Cat reads each file in sequence and writes it on the
     standard output. With no file, it copies the standard
     input. Reads on devices such as /dev/cons block until
     there is data.

EXAMPLES
     cat /dev/time
     cat /proc/$pid/ns
     echo hello >/dev/cons
`);

async function copyfile(p, from, to, d, keep) {
  const ifd = await p.open(from, P9.OREAD);
  try {
    const ofd = await p.create(to, P9.OWRITE, d.mode & 0o777);
    try {
      for (;;) { const b = await p.read(ifd, 65536); if (!b.length) break; await p.write(ofd, b); }
    } finally { await p.close(ofd); }
  } finally { await p.close(ifd); }
  if (keep) { const nd = P9.nulldir(); nd.mtime = d.mtime; nd.mode = -1 >>> 0; nd.length = -1; await p.wstat(to, nd).catch(e => { if (e.fatal) throw e; }); }
}
async function copytree(p, from, to, keep) {
  const d = await p.stat(from);
  if (!isdir(d)) return copyfile(p, from, to, d, keep);
  const mode = d.mode & 0o777;
  try { const fd = await p.create(to, P9.OREAD, P9.DMDIR | mode | 0o700); await p.close(fd); }
  catch (e) { if (e.fatal) throw e; if (P9.errstr(e) !== E.exist) throw e; }
  for (const k of await p.ls(from)) await copytree(p, from + '/' + k.name, to + '/' + k.name, keep);
  if ((mode & 0o700) !== 0o700) { const nd = P9.nulldir(); nd.mode = P9.DMDIR | mode; await p.wstat(to, nd).catch(e => { if (e.fatal) throw e; }); }
}
P9.copytree = copytree;
cmd('cp', '[-gux] [-r] fromfile tofile | fromfile ... todir', async function (p) {
  const { f, args } = P9.arg(p, 'guxrR');
  if (args.length < 2) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  const to = args.pop();
  const td = await p.exists(to);
  if (args.length > 1 && !(td && isdir(td))) await p.sysfatal(to + ' not a directory');
  let st = '';
  for (const from of args) {
    const dest = td && isdir(td) ? to.replace(/\/$/, '') + '/' + P9.basename(from) : to;
    try {
      const d = await p.stat(from);
      if (isdir(d) && !(f.r || f.R)) { await p.warn(from + ' is a directory'); st = 'directory'; continue; }
      await copytree(p, from, dest, f.x);
    } catch (e) { if (e.fatal) throw e; await p.warn("can't copy " + from + ' to ' + dest + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
}, `
NAME
     cp, mv - copy, move files

SYNOPSIS
     cp [ -x ] [ -r ] fromfile tofile
     cp [ -x ] [ -r ] fromfile ... todir
     mv fromfile tofile
     mv fromfile ... todir

DESCRIPTION
     Cp copies the contents of each fromfile to tofile, or into
     todir keeping the final path element. -x keeps the mode and
     modification time. -r copies directories recursively (not
     in Plan 9; there, dircp does it).

     Mv renames a file within its directory with wstat(5) when
     it can, and otherwise copies it and removes the original.
`);
cmd('mv', 'fromfile tofile | fromfile ... todir', async function (p) {
  const args = p.args.slice(1);
  if (args.length < 2) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  const to = args.pop();
  const td = await p.exists(to);
  if (args.length > 1 && !(td && isdir(td))) await p.sysfatal(to + ' not a directory');
  let st = '';
  for (const from of args) {
    const dest = td && isdir(td) ? to.replace(/\/$/, '') + '/' + P9.basename(from) : to;
    try {
      const fd = await p.stat(from);
      void fd;
      const sameDir = P9.cleanname(P9.dirname(from)) === P9.cleanname(P9.dirname(dest));
      if (sameDir) {
        if (await p.exists(dest)) await p.remove(dest);
        const nd = P9.nulldir(); nd.name = P9.basename(dest); nd.mode = -1 >>> 0; nd.mtime = -1 >>> 0; nd.length = -1;
        await p.wstat(from, nd);
      } else {
        await copytree(p, from, dest, true);
        await rmtree(p, from);
      }
    } catch (e) { if (e.fatal) throw e; await p.warn("can't move " + from + ' to ' + dest + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
});
async function rmtree(p, path) {
  const d = await p.stat(path);
  if (isdir(d)) for (const k of await p.ls(path)) await rmtree(p, path + '/' + k.name);
  await p.remove(path);
}
cmd('rm', '[-fr] file ...', async function (p) {
  const { f, args } = P9.arg(p, 'frR');
  let st = '';
  for (const n of args) {
    try {
      if (f.r || f.R) await rmtree(p, n); else await p.remove(n);
    } catch (e) {
      if (e.fatal) throw e;
      if (f.f && P9.errstr(e) === E.noent) continue;
      if (!f.f) await p.warn(n + ': ' + P9.errstr(e));
      st = P9.errstr(e);
    }
  }
  return st;
}, `
NAME
     rm, rmdir - remove files

SYNOPSIS
     rm [ -fr ] file ...
     rmdir dir ...

DESCRIPTION
     Rm removes files or empty directories. -r removes
     directories and their contents. -f suppresses messages
     and the status for files that do not exist.

     Rmdir is the same as rm, for compatibility; it refuses to
     remove anything but directories.
`);
cmd('rmdir', 'dir ...', async function (p) {
  let st = '';
  for (const n of p.args.slice(1)) {
    try { const d = await p.stat(n); if (!isdir(d)) throw P9.err(E.notdir); await p.remove(n); }
    catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
});
cmd('mkdir', '[-p] [-m mode] dir ...', async function (p) {
  const { f, args } = P9.arg(p, 'pm:');
  const mode = f.m ? parseInt(f.m, 8) : 0o777;
  let st = '';
  const mk = async n => { const fd = await p.create(n, P9.OREAD | P9.OEXCL, P9.DMDIR | mode); await p.close(fd); };
  for (const n of args) {
    try {
      if (f.p) {
        const parts = P9.cleanname(n).split('/');
        let cur = n.startsWith('/') ? '' : n.startsWith('#') ? parts.shift() : '';
        for (const e of parts) {
          if (e === '' && cur === '') { continue; }
          cur = cur === '' && n.startsWith('/') ? '/' + e : cur === '' ? e : cur + '/' + e;
          const d = await p.exists(cur);
          if (d) { if (!isdir(d)) throw P9.err(E.notdir); continue; }
          await mk(cur);
        }
      } else await mk(n);
    } catch (e) { if (e.fatal) throw e; await p.warn("can't create " + n + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
}, `
NAME
     mkdir - make a directory

SYNOPSIS
     mkdir [ -p ] [ -m mode ] dirname ...

DESCRIPTION
     Mkdir creates the named directories, with mode 777 (less
     what the parent directory denies) or mode. -p creates
     missing parents and is silent about directories that exist.
`);
cmd('touch', '[-c] [-t time] file ...', async function (p) {
  const { f, args } = P9.arg(p, 'ct:');
  const t = f.t ? parseInt(f.t, 10) : P9.sec();
  let st = '';
  for (const n of args) {
    try {
      if (await p.exists(n)) { const nd = P9.nulldir(); nd.mtime = t; nd.mode = -1 >>> 0; nd.length = -1; await p.wstat(n, nd); }
      else if (!f.c) { const fd = await p.create(n, P9.OREAD | P9.OEXCL, 0o666); await p.close(fd); if (f.t) { const nd = P9.nulldir(); nd.mtime = t; nd.mode = -1 >>> 0; nd.length = -1; await p.wstat(n, nd); } }
    } catch (e) { if (e.fatal) throw e; await p.warn("can't touch " + n + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
}, `
NAME
     touch - set modification date of a file

SYNOPSIS
     touch [ -c ] [ -t time ] file ...

DESCRIPTION
     Touch sets the modification time of the files to now, or to
     time (seconds since the epoch), creating them if they do not
     exist, unless -c is given.
`);
cmd('chmod', 'mode file ...', async function (p) {
  const a = p.args.slice(1);
  if (a.length < 2) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  const spec = a.shift();
  let st = '';
  for (const n of a) {
    try {
      const d = await p.stat(n);
      let m = d.mode;
      if (/^[0-7]+$/.test(spec)) m = (m & ~0o777) | parseInt(spec, 8);
      else {
        const r = /^([ugoa]*)([+\-=])([rwxalt]*)$/.exec(spec);
        if (!r) await p.sysfatal('bad mode ' + spec);
        let who = r[1] || 'a', bits = 0, special = 0;
        for (const c of r[3]) { if (c === 'r') bits |= 4; if (c === 'w') bits |= 2; if (c === 'x') bits |= 1; if (c === 'a') special |= P9.DMAPPEND; if (c === 'l') special |= P9.DMEXCL; if (c === 't') special |= P9.DMTMP; }
        let mask = 0;
        if (/[ua]/.test(who)) mask |= bits << 6;
        if (/[ga]/.test(who)) mask |= bits << 3;
        if (/[oa]/.test(who)) mask |= bits;
        mask |= special;
        if (r[2] === '+') m |= mask; else if (r[2] === '-') m &= ~mask; else m = (m & ~0o777 & ~(P9.DMAPPEND | P9.DMEXCL | P9.DMTMP)) | mask;
      }
      const nd = P9.nulldir(); nd.mode = m >>> 0; nd.length = -1;
      await p.wstat(n, nd);
    } catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
}, `
NAME
     chmod - change mode

SYNOPSIS
     chmod 0777 file ...
     chmod [who][+-=][rwxalt] file ...

DESCRIPTION
     Chmod changes the permission bits of the files, in octal or
     symbolically: who is u, g, o or a; a is append only, l is
     exclusive use, t is temporary.
`);
cmd('pwd', '', async function (p) {
  const fd = await p.open('.', P9.OREAD);
  try { await p.write(1, (await p.fd2path(fd)) + '\n'); } finally { await p.close(fd); }
  return '';
}, `
NAME
     pwd - working directory

SYNOPSIS
     pwd

DESCRIPTION
     Pwd prints the path name of the working directory, as kept
     by the kernel for the open channel (fd2path(2)).
`);
cmd('basename', '[-d] string [suffix]', async function (p) {
  const { f, args } = P9.arg(p, 'd');
  if (!args.length) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  let s = args[0];
  if (f.d) { await p.write(1, P9.dirname(s) + '\n'); return ''; }
  s = P9.basename(s);
  if (args[1] && s.endsWith(args[1]) && s !== args[1]) s = s.slice(0, -args[1].length);
  await p.write(1, s + '\n');
  return '';
}, `
NAME
     basename, dirname - strip file name affixes

SYNOPSIS
     basename [ -d ] string [ suffix ]
     dirname string

DESCRIPTION
     Basename prints string without its directory part and
     without suffix. With -d, or as dirname, it prints the
     directory part.
`);
cmd('dirname', 'string', async function (p) { await p.write(1, P9.dirname(p.args[1] || '.') + '\n'); return ''; });
cmd('ln', '[-s] target name', async function (p) {
  await p.eprint('ln: there are no links in this system; use bind(1):\n\tbind ' + P9.quote(p.args[p.args.length - 2] || 'target') + ' ' + P9.quote(p.args[p.args.length - 1] || 'name') + '\n');
  return 'no links';
}, `
NAME
     ln - there are no links

SYNOPSIS
     ln [ -s ] target name

DESCRIPTION
     Plan 9 has no hard or symbolic links; the name space does
     their work. Ln exists so that the old command still says
     something useful: it prints the bind(1) command that gives
     name the contents of target, and fails.

SEE ALSO
     bind(1)
`);

cmd('find', '[path ...] [-name pattern] [-type d|f]', async function (p) {
  const a = p.args.slice(1);
  const starts = [];
  let name = null, type = null;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '-name') name = a[++i];
    else if (a[i] === '-type') type = a[++i];
    else starts.push(a[i]);
  }
  if (!starts.length) starts.push('.');
  const re = name ? new RegExp('^' + name.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$') : null;
  let st = '';
  const out = [];
  const walk = async (path, d) => {
    await p.yield();
    if ((!re || re.test(d.name === '/' ? path : P9.basename(path))) && (!type || (type === 'd') === isdir(d))) out.push(path + '\n');
    if (out.length > 512) { await p.write(1, out.join('')); out.length = 0; }
    if (isdir(d)) {
      let ents;
      try { ents = await p.ls(path); } catch (e) { if (e.fatal) throw e; await p.warn(path + ': ' + P9.errstr(e)); return; }
      ents.sort((x, y) => cmp(x.name, y.name));
      for (const k of ents) await walk(path === '/' ? '/' + k.name : path + '/' + k.name, k);
    }
  };
  for (const s of starts) {
    try { const d = await p.stat(s); await walk(s, d); }
    catch (e) { if (e.fatal) throw e; await p.warn(s + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  if (out.length) await p.write(1, out.join(''));
  return st;
}, `
NAME
     find - walk a file tree

SYNOPSIS
     find [ path ... ] [ -name pattern ] [ -type d|f ]

DESCRIPTION
     Find prints the names in the trees rooted at each path
     (default .) whose final element matches the shell pattern
     and whose type is d (directory) or f (other). It is kept
     for compatibility; du -a does the same job in Plan 9.
`);
cmd('du', '[-as] [-k] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'askn');
  const names = args.length ? args : ['.'];
  const out = [];
  const walk = async (path, d, top) => {
    await p.yield();
    let total = isdir(d) ? 0 : d.length;
    if (isdir(d)) {
      for (const k of await p.ls(path).catch(e => { if (e.fatal) throw e; return []; })) total += await walk(path + '/' + k.name, k, false);
      if (!f.s || top) out.push(Math.ceil(total / 1024) + '\t' + path + '\n');
    } else if (f.a || top) out.push(Math.ceil(total / 1024) + '\t' + path + '\n');
    return total;
  };
  for (const n of names) {
    try { await walk(n, await p.stat(n), true); } catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); }
  }
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     du - disk usage

SYNOPSIS
     du [ -as ] [ file ... ]

DESCRIPTION
     Du prints the number of Kbytes in each directory tree, one
     line per directory. -a prints every file too; -s only the
     totals for the arguments.
`);
cmd('mtime', 'file ...', async function (p) {
  for (const n of p.args.slice(1)) {
    try { const d = await p.stat(n); await p.write(1, String(d.mtime).padStart(11) + ' ' + n + '\n'); }
    catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); }
  }
  return '';
}, `
NAME
     mtime - print file modification times

SYNOPSIS
     mtime file ...

DESCRIPTION
     Mtime prints the modification time (seconds since the
     epoch) and name of each file.
`);

const utf8strict = new TextDecoder('utf-8', { fatal: true });
async function filetype(p, n) {
  const d = await p.stat(n);
  if (isdir(d)) return 'directory';
  const dc = String.fromCharCode(d.type);
  if (dc !== 'M' && dc !== '/') return 'device file (#' + dc + ')';
  let b;
  try { const fd = await p.open(n, P9.OREAD); try { b = await p.read(fd, 4096); } finally { await p.close(fd); } }
  catch (e) { if (e.fatal) throw e; return 'cannot read: ' + P9.errstr(e); }
  if (!b.length) return 'empty file';
  const s = P9.str(b);
  let m;
  if ((m = /^#!\/sys\/js (\S+)/.exec(s))) return 'executable program (' + m[1] + ', compiled into the kernel image)';
  if (/^#!\/bin\/rc/.test(s)) return 'rc executable file';
  if (/^#!\/bin\/sh/.test(s)) return 'sh executable file';
  if ((m = /^#!(\S+)/.exec(s))) return 'executable script (' + m[1] + ')';
  if (b[0] === 0x1f && b[1] === 0x8b) return 'gzip compressed';
  if (b.length >= 262 && P9.str(b.subarray(257, 262)) === 'ustar') return 'posix tar archive';
  if (b[0] === 0x7f && s.slice(1, 4) === 'ELF') return 'ELF executable';
  if (b[0] === 0x89 && s.slice(1, 4) === 'PNG') return 'PNG image';
  try {
    utf8strict.decode(b.subarray(0, b.length < 4096 ? b.length : 4090));
    if (/^\s*(fn |for\(|if\(|while\()/m.test(s)) return 'rc program';
    if (/^[<]!DOCTYPE html|<html/i.test(s)) return 'HTML file';
    if (/^\s*[{[]/.test(s)) { try { JSON.parse(s); return 'JSON data'; } catch (e) { } }
    return /[^\x00-\x7f]/.test(s) ? 'UTF-8 text' : 'ASCII text';
  } catch (e) { return 'binary data'; }
}
cmd('file', '[-m] file ...', async function (p) {
  const { args } = P9.arg(p, 'm');
  let st = '';
  for (const n of args) {
    try { await p.write(1, n + ': ' + await filetype(p, n) + '\n'); }
    catch (e) { if (e.fatal) throw e; await p.write(1, n + ': cannot open: ' + P9.errstr(e) + '\n'); st = P9.errstr(e); }
  }
  return st;
}, `
NAME
     file - determine file type

SYNOPSIS
     file file ...

DESCRIPTION
     File reads the start of each file and guesses its type:
     directory, device file, program, rc script, archive, text
     or binary data.
`);
cmd('readelf', 'file', async function (p) {
  const n = p.args[1];
  if (!n) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  const b = await p.readfile(n).catch(async e => { if (e.fatal) throw e; await p.sysfatal(n + ': ' + P9.errstr(e)); });
  const s = P9.str(b.subarray(0, 512));
  const m = /^#!\/sys\/js (\S+)/.exec(s);
  if (!m) await p.sysfatal(n + ': not an executable of this system (there is no ELF here)');
  await p.write(1, ['Header:', '  Magic:   #!/sys/js', '  Program: ' + m[1], '  Class:   JavaScript async function (p) => status', '  Size:    ' + b.length + ' bytes of source', '  Entry:   ' + m[1] + '(p)', ''].join('\n'));
  return '';
}, `
NAME
     readelf - show the header of an executable

SYNOPSIS
     readelf file

DESCRIPTION
     Kept from the old system. Programs here are JavaScript
     functions compiled into the page, and an executable's first
     line is #!/sys/js name. Readelf prints that header; there
     are no ELF files.
`);
cmd('xd', '[-c] [-b] [-s] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'cbsx124o');
  let off = 0, pend = new Uint8Array(0);
  const out = [];
  const row16 = async (row, at) => {
    let s = at.toString(16).padStart(7, '0') + ' ';
    if (f.c) s += ' ' + [...row].map(c => c >= 32 && c < 127 ? '  ' + String.fromCharCode(c) : c === 10 ? ' \\n' : c === 9 ? ' \\t' : c === 0 ? ' \\0' : ' ' + c.toString(16).padStart(2, '0')).join('');
    else if (f.b || f['1']) s += ' ' + [...row].map(c => c.toString(16).padStart(2, '0')).join(' ');
    else { for (let j = 0; j < row.length; j += 4) s += ' ' + [...row.subarray(j, j + 4)].map(c => c.toString(16).padStart(2, '0')).join(''); }
    out.push(s + '\n');
    if (out.length > 256) { await p.write(1, out.join('')); out.length = 0; }
  };
  for await (const { fd } of p.inputs(args)) {
    for (;;) {
      const b = await p.read(fd, 65536);
      if (!b.length) break;
      const all = P9.concat([pend, b]);
      let i = 0;
      for (; i + 16 <= all.length; i += 16) await row16(all.subarray(i, i + 16), off + i);
      off += i; pend = all.slice(i);
    }
  }
  if (pend.length) { await row16(pend, off); off += pend.length; }
  out.push(off.toString(16).padStart(7, '0') + '\n');
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     xd - hex dump

SYNOPSIS
     xd [ -bc ] [ file ... ]

DESCRIPTION
     Xd prints the files in hexadecimal, 16 bytes per line after
     the offset: as 4-byte words by default, as bytes with -b,
     as characters (escapes for controls) with -c.
`);
cmd('strings', '[-m min] [file ...]', async function (p) {
  const { f, args } = P9.arg(p, 'm:');
  const min = f.m ? +f.m : 6;
  for await (const { name, fd } of p.inputs(args)) {
    const s = P9.str(await p.readall(fd));
    const out = [];
    const re = new RegExp('[^\\x00-\\x08\\x0e-\\x1f\\x7f\\ufffd]{' + min + ',}', 'g');
    let m;
    while ((m = re.exec(s))) out.push((args.length > 1 ? name + ': ' : '') + m[0] + '\n');
    await p.write(1, out.join(''));
  }
  return '';
}, `
NAME
     strings - extract printable strings

SYNOPSIS
     strings [ -m min ] [ file ... ]

DESCRIPTION
     Strings prints runs of at least min (default 6) printable
     characters.
`);
cmd('cmp', '[-ls] file1 file2', async function (p) {
  const { f, args } = P9.arg(p, 'lsL');
  if (args.length !== 2) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  const a = await p.readfile(args[0]), b = await p.readfile(args[1]);
  let line = 1, diff = false;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      diff = true;
      if (f.s) return 'differ';
      if (!f.l) { await p.write(1, args[0] + ' ' + args[1] + ' differ: char ' + (i + 1) + (f.L ? ' line ' + line : '') + '\n'); return 'differ'; }
      await p.write(1, (i + 1) + ' ' + a[i].toString(16) + ' ' + b[i].toString(16) + '\n');
    }
    if (a[i] === 10) line++;
  }
  if (a.length !== b.length) { if (!f.s) await p.write(1, 'EOF on ' + (a.length < b.length ? args[0] : args[1]) + '\n'); return 'differ'; }
  return diff ? 'differ' : '';
}, `
NAME
     cmp - compare two files

SYNOPSIS
     cmp [ -lLs ] file1 file2

DESCRIPTION
     Cmp compares the files byte by byte and reports the first
     difference; -l lists all differing bytes, -s prints nothing,
     -L adds the line number. The status is empty when the files
     are equal.
`);
cmd('tee', '[-a] [-i] file ...', async function (p) {
  const { f, args } = P9.arg(p, 'ai');
  const fds = [];
  for (const n of args) {
    try {
      if (f.a) { let fd; try { fd = await p.open(n, P9.OWRITE); await p.seek(fd, 0, 2); } catch (e) { if (e.fatal) throw e; fd = await p.create(n, P9.OWRITE, 0o666); } fds.push(fd); }
      else fds.push(await p.create(n, P9.OWRITE, 0o666));
    } catch (e) { if (e.fatal) throw e; await p.warn(n + ': ' + P9.errstr(e)); }
  }
  if (f.i) p.setnotify(n => n === 'interrupt');
  for (;;) {
    const b = await p.read(0, 65536);
    if (!b.length) break;
    await p.write(1, b);
    for (const fd of fds) await p.write(fd, b);
  }
  return '';
}, `
NAME
     tee - pipe fitting

SYNOPSIS
     tee [ -ai ] file ...

DESCRIPTION
     Tee copies standard input to standard output and to each
     file. -a appends; -i ignores interrupts.
`);
})();
