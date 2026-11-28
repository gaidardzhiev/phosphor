// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

async function procs(p) {
  const out = [];
  for (const d of await p.ls('/proc')) {
    if (!/^\d+$/.test(d.name)) continue;
    let st;
    try { st = P9.str(await p.readfile('/proc/' + d.name + '/status')); } catch (e) { if (e.fatal) throw e; continue; }
    const name = st.slice(0, 27).trim(), user = st.slice(28, 55).trim(), state = st.slice(56, 67).trim();
    const n = st.slice(68).trim().split(/\s+/).map(Number);
    out.push({ pid: +d.name, name, user, state, utime: n[0], stime: n[1], rtime: n[2], pri: n[7] });
  }
  return out.sort((a, b) => a.pid - b.pid);
}
P9.procs = procs;
const mmss = ms => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
cmd('ps', '[-a]', async function (p) {
  const { f } = P9.arg(p, 'anr');
  const lines = [];
  for (const x of await procs(p)) {
    let c = x.name;
    if (f.a) { try { c = P9.str(await p.readfile('/proc/' + x.pid + '/args')).trim(); } catch (e) { if (e.fatal) throw e; } }
    lines.push(x.user.padEnd(10) + ' ' + String(x.pid).padStart(8) + ' ' + mmss(x.utime).padStart(7) + ' ' + mmss(x.stime).padStart(6) + ' ' + '-'.padStart(8) + ' ' + x.state.padEnd(8) + ' ' + c + '\n');
  }
  await p.write(1, lines.join(''));
  return '';
}, `
NAME
     ps - process status

SYNOPSIS
     ps [ -a ]

DESCRIPTION
     Ps prints the user, process id, user and system time,
     memory (not measured here: -), state and name of every
     process, read from /proc/N/status. -a prints the arguments
     from /proc/N/args instead of the name. Times are wall time
     spent running between system calls; JavaScript gives no
     better measure.

     States: Running, Wakeme (waiting in a read or write),
     Sleep, Await (waiting for a child), Stopped, Moribund.

SEE ALSO
     proc(3), kill(1)
`);
cmd('kill', 'name|pid ...', async function (p) {
  const a = p.args.slice(1);
  if (!a.length) throw usage();
  const all = await procs(p);
  const out = [];
  for (const x of all) {
    if (x.pid === p.pid) continue;
    if (a.includes(String(x.pid)) || a.includes(x.name)) out.push('echo kill >/proc/' + x.pid + '/ctl # ' + x.name + '\n');
  }
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     kill, slay - print commands to kill processes

SYNOPSIS
     kill name|pid ...
     slay name|pid ...

DESCRIPTION
     There is no kill system call: a process is killed by
     writing kill to its /proc/N/ctl file. Kill prints, for
     each process with the given name or pid, the rc command
     that does that; pipe it to rc to act:

          kill sleep | rc

     Slay does the same with an interrupt note to
     /proc/N/note, which the process may catch.

SEE ALSO
     proc(3), ps(1)
`);
cmd('slay', 'name|pid ...', async function (p) {
  const a = p.args.slice(1);
  const out = [];
  for (const x of await procs(p)) if (x.pid !== p.pid && (a.includes(String(x.pid)) || a.includes(x.name))) out.push('echo interrupt >/proc/' + x.pid + '/note # ' + x.name + '\n');
  await p.write(1, out.join(''));
  return '';
});
cmd('sleep', 'seconds', async function (p) {
  const s = parseFloat(p.args[1] || '0');
  if (isNaN(s)) throw usage();
  await p.sleep(s * 1000);
  return '';
}, `
NAME
     sleep - suspend execution for an interval

SYNOPSIS
     sleep seconds

DESCRIPTION
     Sleep suspends for the given (possibly fractional) number
     of seconds. A note ends it early.
`);
cmd('time', 'command [arg ...]', async function (p) {
  const a = p.args.slice(1);
  if (!a.length) throw usage();
  const t0 = P9.clock.mono();
  const pid = await p.rfork(P9.RFPROC | P9.RFFDG, async cp => {
    const path = a[0].includes('/') ? [''] : (await cp.getenv('path') || '. /bin').split(' ');
    for (const d of path) {
      try { await cp.exec(d ? d + '/' + a[0] : a[0], a); }
      catch (e) { if (e.fatal) throw e; if (P9.errstr(e) !== E.noent) { await cp.eprint(a[0] + ': ' + P9.errstr(e) + '\n'); return P9.errstr(e); } }
    }
    await cp.eprint(a[0] + ': file does not exist\n');
    return E.noent;
  });
  let w;
  for (;;) { w = await p.wait(); if (w.pid === pid) break; }
  const r = (P9.clock.mono() - t0) / 1000;
  await p.eprint((w.time[0] / 1000).toFixed(2) + 'u ' + (w.time[1] / 1000).toFixed(2) + 's ' + r.toFixed(2) + 'r \t ' + a.join(' ') + '\n');
  return w.status;
}, `
NAME
     time - time a command

SYNOPSIS
     time command [ arg ... ]

DESCRIPTION
     Time runs the command and prints its user, system and real
     time on standard error. User time is the time spent between
     system calls; system time is not separated and reads 0.
`);

const mflags = f => (f.b ? P9.MBEFORE : f.a ? P9.MAFTER : P9.MREPL) | (f.c ? P9.MCREATE : 0);
cmd('bind', '[-abcq] new old', async function (p) {
  const { f, args } = P9.arg(p, 'abcqC');
  if (args.length !== 2 || (f.a && f.b)) throw usage();
  try { await p.bind(args[0], args[1], mflags(f)); }
  catch (e) { if (e.fatal) throw e; if (!f.q) await p.warn(P9.errstr(e)); return P9.errstr(e); }
  return '';
}, `
NAME
     bind, mount, unmount - change name space

SYNOPSIS
     bind [ -abcq ] new old
     mount [ -abcnq ] servename old [ spec ]
     unmount [ new ] old

DESCRIPTION
     Bind and mount modify the file name space of the current
     process and the processes that share it (the shell and its
     children, unless one of them did rfork n).

     bind makes the file new also visible as old. With -b the
     directory new is added to the front of the union directory
     old; with -a, to the back. Without either it replaces old.
     -c allows files to be created in the union: create goes to
     the first member bound with -c. -q suppresses errors.

     mount does the same with the root of a file server reached
     through the file servename (usually in /srv), passing spec
     to its attach. A server on the far end of a pipe or of a
     network conversation is spoken to in 9P on the wire; if it
     asks for authentication, mount answers with factotum(4)'s
     help, unless -n is given.

     unmount undoes a bind or mount of new on old, or every one
     on old when new is missing.

     Kernel devices are named with #: #c console, #e
     environment, #p processes, #s posted channels, #d open
     files, #| pipes, #r random, #t time, #/ the system image.

EXAMPLES
          bind -a /usr/glenda/bin/rc /bin
          bind '#c' /n/cons
          mount /srv/ramfs /n/scratch
          unmount /n/scratch

SEE ALSO
     ns(1), intro(3), namespace(4)
`);
cmd('mount', '[-abcnq] servename old [spec]', async function (p) {
  const { f, args } = P9.arg(p, 'abcqCn');
  if (args.length < 2 || args.length > 3) throw usage();
  try {
    const fd = await p.open(args[0], P9.ORDWR);
    try { await P9.amount(p, fd, args[1], mflags(f), args[2] || '', { noauth: f.n }); } finally { await p.close(fd); }
  } catch (e) { if (e.fatal) throw e; if (!f.q) await p.warn(P9.errstr(e)); return P9.errstr(e); }
  return '';
});
cmd('unmount', '[new] old', async function (p) {
  const a = p.args.slice(1);
  if (a.length < 1 || a.length > 2) throw usage();
  try { if (a.length === 2) await p.unmount(a[0], a[1]); else await p.unmount(null, a[0]); }
  catch (e) { if (e.fatal) throw e; await p.warn(P9.errstr(e)); return P9.errstr(e); }
  return '';
});
cmd('ns', '[-r] [pid]', async function (p) {
  const { args } = P9.arg(p, 'r');
  const pid = args[0] || String(p.pid);
  try { await p.write(1, await p.readfile('/proc/' + pid + '/ns')); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal('/proc/' + pid + '/ns: ' + P9.errstr(e)); }
  return '';
}, `
NAME
     ns - display name space

SYNOPSIS
     ns [ pid ]

DESCRIPTION
     Ns prints the name space of process pid (default: its own,
     which it shares with the shell that ran it), read from
     /proc/pid/ns. The output is a list of bind and mount
     commands, followed by a cd: run through rc in a fresh name
     space, it rebuilds this one.
`);
P9.postmountsrv = async function (p, srv, name, mtpt, flag, procname) {
  const [a, b] = await p.pipe();
  const kp = P9.K;
  const far = p.fgrp.fd[b];
  far.pipe.localsrv[far.side] = srv;
  await p.rfork(P9.RFPROC | P9.RFNOWAIT | P9.RFNOTEG | P9.RFFDG, async cp => {
    cp.text = procname || srv.name;
    for (let i = 0; i < cp.fgrp.fd.length; i++) if (i !== b && cp.fgrp.fd[i]) await cp.close(i);
    await P9.servechan(cp.fgrp.fd[b], srv, cp);
    return '';
  });
  await p.close(b);
  if (name) {
    const fd = await p.create('/srv/' + name, P9.OWRITE, 0o600);
    try { await p.write(fd, String(a)); } finally { await p.close(fd); }
  }
  if (mtpt) await p.mount(a, -1, mtpt, flag === undefined ? P9.MREPL | P9.MCREATE : flag, '');
  await p.close(a);
  void kp;
};
cmd('ramfs', '[-i] [-m mountpoint] [-S srvname]', async function (p) {
  const { f } = P9.arg(p, 'im:S:s');
  const srv = new P9.RamFs('ramfs');
  const mtpt = f.m || (f.S || f.s ? null : '/tmp');
  await P9.postmountsrv(p, srv, f.S || null, mtpt, P9.MREPL | P9.MCREATE, 'ramfs');
  return '';
}, `
NAME
     ramfs - memory file system

SYNOPSIS
     ramfs [ -m mountpoint ] [ -S srvname ]

DESCRIPTION
     Ramfs starts a file server holding its files in memory, in
     a process of its own, and mounts it on mountpoint (default
     /tmp) with create permission. -S also posts it as
     /srv/srvname, from where others can mount it.

EXAMPLES
          ramfs -m /n/scratch
          ramfs -S scratch; mount -c /srv/scratch /n/s

SEE ALSO
     ramfs(4), postmountsrv in a file server in 40 lines
`);

cmd('man', '[section ...] title ...', async function (p) {
  const a = p.args.slice(1);
  if (!a.length) throw usage();
  let secs = [];
  while (a.length > 1 && /^\d$/.test(a[0])) secs.push(a.shift());
  if (!secs.length) secs = ['1', '2', '3', '4', '5', '6', '7', '8'];
  let st = '';
  for (const t of a) {
    let found = false;
    for (const s of secs) {
      let text;
      try { text = P9.str(await p.readfile('/sys/man/' + s + '/' + t)); } catch (e) { if (e.fatal) throw e; continue; }
      const h = t.toUpperCase() + '(' + s + ')';
      await p.write(1, '     ' + h + ' '.repeat(Math.max(1, 60 - 2 * h.length)) + h + '\n\n' + text + '\n');
      found = true; break;
    }
    if (!found) { await p.eprint('man: no manual page for ' + t + '\n'); st = 'no manual'; }
  }
  return st;
}, `
NAME
     man, lookman - print the manual

SYNOPSIS
     man [ section ... ] title ...
     lookman word ...

DESCRIPTION
     Man prints the pages of the manual named title, found in
     /sys/man/section/title, looking in sections 1 to 8 unless
     sections are given. The manual is compiled into the system
     image, from the same source files as the programs it
     describes. Lookman prints the pages that mention all the
     words.

     The sections: 1 commands, 2 system calls, 3 devices, 4 file
     servers, 5 the file protocol, 6 file formats, 7
     conventions and tutorials, 8 administration.
`);
cmd('lookman', 'word ...', async function (p) {
  const w = p.args.slice(1).map(x => x.toLowerCase());
  const out = [];
  for (const s of await p.ls('/sys/man')) for (const d of await p.ls('/sys/man/' + s.name)) {
    const t = P9.str(await p.readfile('/sys/man/' + s.name + '/' + d.name)).toLowerCase();
    if (w.every(x => t.includes(x))) out.push('man ' + s.name + ' ' + d.name + ' # ' + (/NAME\s*\n\s*(.*)/.exec(P9.str(await p.readfile('/sys/man/' + s.name + '/' + d.name))) || [, ''])[1] + '\n');
  }
  await p.write(1, out.join(''));
  return out.length ? '' : 'not found';
});

const rd = async (p, f) => { try { return P9.str(await p.readfile(f)).trim(); } catch (e) { if (e.fatal) throw e; return ''; } };
cmd('date', '[-nu] [seconds]', async function (p) {
  const { f, args } = P9.arg(p, 'nut');
  const t = args[0] ? parseInt(args[0], 10) : parseInt((await rd(p, '/dev/time')).split(/\s+/)[0], 10);
  if (f.n) await p.write(1, t + '\n');
  else if (f.t) await p.write(1, new Date(t * 1000).toISOString() + '\n');
  else await p.write(1, P9.datestr(t, f.u) + '\n');
  return '';
}, `
NAME
     date - date and time

SYNOPSIS
     date [ -nut ] [ seconds ]

DESCRIPTION
     Date prints the date, read from /dev/time, in the local
     time zone of the browser. -u uses GMT, -n prints seconds
     since the epoch, -t ISO 8601.
`);
cmd('uname', '[-asnrvm]', async function (p) {
  const { f } = P9.arg(p, 'asnrvmpio');
  const sys = await rd(p, '/dev/sysname'), arch = await rd(p, '/dev/sys/arch');
  const parts = [];
  const all = f.a;
  if (all || f.s || Object.keys(f).length === 0) parts.push(P9.NAME);
  if (all || f.n) parts.push(sys);
  if (all || f.r) parts.push(P9.VERSION);
  if (all || f.v) parts.push(await rd(p, '/dev/osversion'));
  if (all || f.m || f.p || f.i) parts.push(arch);
  await p.write(1, parts.join(' ') + '\n');
  return '';
}, `
NAME
     uname - name of the system

SYNOPSIS
     uname [ -asnrvm ]

DESCRIPTION
     Uname prints the system name (-s), the host name from
     /dev/sysname (-n), the release (-r), the version (-v) and
     the machine architecture reported by the browser (-m), or
     all of them (-a). Kept from the old system.
`);
cmd('whoami', '', async function (p) { await p.write(1, await rd(p, '/dev/user') + '\n'); return ''; }, `
NAME
     whoami, id - print the user name

SYNOPSIS
     whoami
     id

DESCRIPTION
     Whoami prints the contents of /dev/user. Id prints it in
     the old uid=... form. There are no numeric user ids.
`);
cmd('id', '', async function (p) { const u = await rd(p, '/dev/user'); await p.write(1, 'uid=' + u + ' gid=' + u + ' groups=' + u + '\n'); return ''; });
cmd('hostname', '', async function (p) { await p.write(1, await rd(p, '/dev/sysname') + '\n'); return ''; }, `
NAME
     hostname - print the system name

SYNOPSIS
     hostname

DESCRIPTION
     Hostname prints /dev/sysname. To change it, write the new
     name there.
`);
cmd('uptime', '', async function (p) {
  const t = (await rd(p, '/dev/time')).split(/\s+/);
  const s = Math.floor(+t[2] / +t[3]);
  const up = s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') : Math.floor(s / 60) + ' min';
  const n = (await p.ls('/proc')).length;
  await p.write(1, P9.datestr(+t[0]).slice(11, 19) + ' up ' + up + ', ' + n + ' processes\n');
  return '';
}, `
NAME
     uptime - how long the system has been up

SYNOPSIS
     uptime

DESCRIPTION
     Uptime prints the time, the time since the page started,
     from the ticks in /dev/time, and the number of processes.
`);
cmd('free', '[-h]', async function (p) {
  const { f } = P9.arg(p, 'hmk');
  const mem = await rd(p, '/dev/sys/mem');
  const heap = performance.memory ? performance.memory.usedJSHeapSize : null;
  const lim = performance.memory ? performance.memory.jsHeapSizeLimit : null;
  const v = x => x === null ? '-' : f.h ? P9.fmtsize(x) : String(Math.round(x / 1024));
  await p.write(1, [
    'device memory: ' + (mem || 'unknown') + (mem === 'unknown' ? ' (this browser does not tell)' : ' (rounded by the browser)'),
    '               ' + 'used'.padStart(10) + 'limit'.padStart(12),
    'page heap:     ' + v(heap).padStart(10) + v(lim).padStart(12) + (heap === null ? '   (not reported by this browser)' : ''),
    '',
  ].join('\n'));
  return '';
}, `
NAME
     free - memory

SYNOPSIS
     free [ -h ]

DESCRIPTION
     Free prints the device memory the browser reports in
     /dev/sys/mem (rounded, and capped at 8 GiB, by the browser;
     absent in some browsers) and the JavaScript heap used by
     this page where the browser reports it. Nothing else about
     memory is visible to a page. Sizes are in Kbytes, or with
     units under -h.
`);
cmd('df', '[-h]', async function (p) {
  const { f } = P9.arg(p, 'hk');
  const s = (await rd(p, '/dev/sys/storage')).split(/\s+/);
  let root = '';
  try { root = await p.consolecmd('/srv/fscons', 'df'); } catch (e) { if (e.fatal) throw e; }
  const m = /used (\d+) files (\d+) blocks (\S+) dumps (\d+) store (.*)/.exec(root);
  const v = x => x === null || isNaN(x) ? '-' : f.h ? P9.fmtsize(x) : String(Math.round(x / 1024));
  const quota = s.length === 2 ? +s[1] : null, usage = s.length === 2 ? +s[0] : null;
  await p.write(1, [
    'Filesystem'.padEnd(12) + 'Size'.padStart(10) + 'Used'.padStart(10) + 'Avail'.padStart(10) + '  Mounted on',
    'browser'.padEnd(12) + v(quota).padStart(10) + v(usage).padStart(10) + v(quota === null ? null : quota - usage).padStart(10) + '  (this origin\'s quota, as the browser reports it)',
    'rootfs'.padEnd(12) + '-'.padStart(10) + v(m ? +m[1] : null).padStart(10) + '-'.padStart(10) + '  /root' + (m ? ' (' + m[2] + ' files; ' + m[3] + ' blocks with ' + m[4] + ' dumps in ' + m[5].trim() + ')' : ''),
    '',
  ].join('\n'));
  return '';
}, `
NAME
     df - storage

SYNOPSIS
     df [ -h ]

DESCRIPTION
     Df prints the storage quota and usage the browser reports
     for this origin (from /dev/sys/storage: everything the
     origin keeps, the block store included) and, for the root
     file server, the bytes in its current files, the number of
     blocks in the store (shared by the current tree and every
     dump) and where the store is kept. Sizes are in Kbytes, or
     with units under -h. A browser that reports no quota shows
     a dash.

SEE ALSO
     dump(4), ramfs(4)
`);
cmd('dmesg', '', async function (p) { await p.write(1, await p.readfile('/dev/kmesg')); return ''; }, `
NAME
     dmesg - kernel messages

SYNOPSIS
     dmesg

DESCRIPTION
     Dmesg prints /dev/kmesg: the boot log and later messages of
     the kernel.
`);
cmd('clear', '', async function (p) { await p.writeto('/dev/wctl', 'clear'); return ''; }, `
NAME
     clear - clear the window

SYNOPSIS
     clear

DESCRIPTION
     Clear writes clear to /dev/wctl. Control-L does the same.
`);
cmd('history', '', async function (p) {
  const h = P9.splitlines(await rd(p, '/dev/history') + '\n');
  await p.write(1, h.map((l, i) => String(i + 1).padStart(5) + '  ' + l + '\n').join(''));
  return '';
}, `
NAME
     history - commands typed in this window

SYNOPSIS
     history

DESCRIPTION
     History prints /dev/history, the lines typed in the window,
     numbered. Arrow keys step through them at the prompt.
`);
cmd('env', '', async function (p) {
  const out = [];
  for (const d of (await p.ls('/env')).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const v = P9.str(await p.readfile('/env/' + d.name).catch(() => P9.EMPTY));
    if (d.name.startsWith('fn#')) { out.push(v.endsWith('\n') ? v : v + '\n'); continue; }
    const l = v === '' ? [] : v.replace(/\0$/, '').split('\0');
    out.push(d.name + '=' + (l.length === 1 ? P9.quote(l[0]) : '(' + l.map(P9.quote).join(' ') + ')') + '\n');
  }
  await p.write(1, out.join(''));
  return '';
}, `
NAME
     env - print the environment

SYNOPSIS
     env

DESCRIPTION
     Env prints each file in /env as an rc assignment, and each
     exported function as its definition. It is the same as
     looking in /env directly.
`);
cmd('help', '', async function (p) {
  await p.write(1, P9.helptext());
  return '';
}, `
NAME
     help - where to start

SYNOPSIS
     help

DESCRIPTION
     Help prints a short guide to the system. See also intro(1)
     and man(1).
`);
P9.helptext = () => [
  P9.NAME + ': a Plan 9-like system in a browser tab. Everything is a file.',
  '',
  '  ls lc cat cp mv rm mkdir touch     files            man intro     the manual',
  '  grep sed sort uniq wc head tail    text             lookman word  search it',
  '  ps kill sleep time  /proc          processes        ns            your name space',
  '  bind mount unmount ramfs           name spaces      cat /dev/time devices are files',
  '  acme sam ed vim                    editors          rc            the shell',
  '  awk sed mk diff                    tools            plumb file    open by rules',
  '  snap yesterday diff /n/dump        old versions     df            storage',
  '  import export tar                  browser files    man dump      how it is kept',
  '  hget dial httpfs  /net             the network      man ip        what a page may do',
  '  exportfs srv import rtc            other tabs       man exportfs  share name spaces',
  '',
  '  clock mandelbrot  /dev/draw        pictures         tour          a guided look',
  '  sh fortune patch                   the rest         man intro     everything',
  '  cpu vac vacfs chat  rio -w rio -p  stretch          cp -r /sys/src $home/src; mk',
  '  jc jl  /sys/src/cmd /j/bin      C, on j            man jc, man 2 intro, man j',
  '',
  '  try:  cat /dev/sysname; ls /dev/sys; cat /dev/sys/gpu',
  '        bind -a /tmp /bin; ns; ps; cat /proc/$pid/status',
  '        echo hello >/dev/cons; man rc',
  '',
  '  Files under /usr/' + P9.USER + ' are kept in this browser; each day\'s are in /n/dump.',
  '  /tmp is in memory.',
  '',
].join('\n');
cmd('fsreset', '[-af]', async function (p) {
  const { f } = P9.arg(p, 'af');
  const df = await p.consolecmd('/srv/fscons', 'df');
  const m = /used (\d+) files (\d+) blocks (\S+) dumps (\d+)/.exec(df) || [0, 0, 0, '-', 0];
  if (!f.f) {
    const word = f.a ? 'erase' : 'reset';
    await p.write(1, (f.a ?
      'fsreset: this erases the whole store: the root file server (' + m[2] + ' files, ' + P9.fmtsize(+m[1]) + ')\n' +
      'and all ' + m[4] + ' dumps in /n/dump. Nothing can be recovered afterwards.\n' :
      'fsreset: this empties the root file server: ' + m[2] + ' files, ' + P9.fmtsize(+m[1]) + ',\n' +
      'in /usr/' + P9.USER + ' and everywhere else that persists. A dump is taken first,\n' +
      'so the old tree stays readable under /n/dump; fsreset -a erases that too.\n') +
      'type ' + word + ' to go on: ');
    await p.flush();
    const fd = await p.open('/dev/cons', P9.OREAD);
    let a;
    try { a = P9.str(await p.read(fd, 128)).trim(); } finally { await p.close(fd); }
    if (a !== word) { await p.write(1, 'fsreset: nothing done\n'); return 'cancelled'; }
  }
  const r = await p.consolecmd('/srv/fscons', f.a ? 'reset all' : 'reset');
  await p.write(1, r);
  return r.startsWith('reset: the') && !r.includes('saving failed') ? '' : r.trim();
}, `
NAME
     fsreset - empty the root file server

SYNOPSIS
     fsreset [ -af ]

DESCRIPTION
     Fsreset says what it will remove and asks for the word reset
     on /dev/cons. It then takes a dump, so the old tree stays
     readable under /n/dump, empties the root file server and
     recreates the home directory.

     With -a the question is erase and the whole store goes: the
     tree, every dump and every block. This is also the way out
     when the saved tree is damaged and the system runs in
     memory. -f skips the question.

SEE ALSO
     dump(4), snap(1)
`);
cmd('migrate', '[-c]', async function (p) {
  const { f } = P9.arg(p, 'c');
  await p.write(1, await p.consolecmd('/srv/fscons', f.c ? 'migrate clean' : 'migrate'));
  return '';
}, `
NAME
     migrate - files from the old system

SYNOPSIS
     migrate [ -c ]

DESCRIPTION
     On first boot the files of the old single-file shell (the
     sh_fs key of localStorage) are copied to the root file
     server: /root/x goes to $home/x, other files the user made
     to $home/oldroot. The old keys are kept. Migrate reports
     what is left of them; migrate -c deletes them once the new
     store has been saved.
`);
P9.file('/rc/bin/label', '#!/bin/rc\n# label: set the window label\necho -n $* >/dev/label\n', 0o555);
P9.defman(1, 'label', `
NAME
     label - set the window's label

SYNOPSIS
     label word ...

DESCRIPTION
     Label writes its arguments to /dev/label. The label of
     window 1 is the page's title. Label is an rc script.

SEE ALSO
     cons(3)
`);
})();
