// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

cmd('clock', '[-o] [-s size]', async function (p) {
  const { f } = P9.arg(p, 'os:');
  const n = f.s ? parseInt(f.s, 10) : 240;
  if (!(n >= 64 && n <= 1024)) throw usage();
  let fd;
  try { fd = await p.open('/dev/draw', P9.OWRITE); } catch (e) { if (e.fatal) throw e; await p.sysfatal('cannot draw: ' + P9.errstr(e)); }
  const c = n / 2, r = n / 2 - 8;
  const hand = (frac, len, w, col) => {
    const a = frac * 2 * Math.PI - Math.PI / 2;
    return 'width ' + w + '\ncolor ' + col + '\nline ' + c + ' ' + c + ' ' + Math.round(c + len * r * Math.cos(a)) + ' ' + Math.round(c + len * r * Math.sin(a)) + '\n';
  };
  try {
    await p.write(fd, P9.utf8('size ' + n + ' ' + n + '\n'));
    for (;;) {
      const d = new Date(P9.clock.now());
      const s = d.getSeconds(), m = d.getMinutes() + s / 60, h = (d.getHours() % 12) + m / 60;
      let out = 'clear\nwidth 2\ncolor dim\ncircle ' + c + ' ' + c + ' ' + r + '\n';
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * 2 * Math.PI;
        out += 'disc ' + Math.round(c + (r - 8) * Math.cos(a)) + ' ' + Math.round(c + (r - 8) * Math.sin(a)) + ' ' + (i % 3 ? 2 : 4) + '\n';
      }
      out += hand(h / 12, 0.5, 5, 'green') + hand(m / 60, 0.78, 3, 'green') + hand(s / 60, 0.88, 1, 'bright') + 'color green\ndisc ' + c + ' ' + c + ' 4\n';
      await p.write(fd, P9.utf8(out));
      if (f.o) break;
      await p.sleep(1000 - (P9.clock.now() % 1000));
    }
  } finally { await p.close(fd); }
  return '';
}, `
NAME
     clock - a clock in a window

SYNOPSIS
     clock [ -o ] [ -s size ]

DESCRIPTION
     Clock draws a round clock face on /dev/draw and moves its
     hands every second until it is interrupted. -o draws it once
     and exits; -s sets the size in pixels (64 to 1024, default
     240).

SEE ALSO
     draw(3), date(1)
`);

cmd('mandelbrot', '[-w width] [-i iter] [x y span]', async function (p) {
  const { f, args } = P9.arg(p, 'w:i:');
  if (args.length && args.length !== 3) throw usage();
  const W = f.w ? parseInt(f.w, 10) : 0, iter = f.i ? parseInt(f.i, 10) : 64;
  const [cx, cy, span] = args.length ? args.map(Number) : [-0.6, 0, 3];
  if (!(iter >= 1 && iter <= 10000) || [cx, cy, span].some(x => !Number.isFinite(x)) || !(span > 0)) throw usage();
  let fd;
  try { fd = await p.open('/dev/draw', P9.ORDWR); } catch (e) { if (e.fatal) throw e; await p.sysfatal('cannot draw: ' + P9.errstr(e)); }
  try {
    let w = W;
    if (!w) w = parseInt(P9.str(await p.pread(fd, 64, 0)).split(' ')[0], 10) || 480;
    w = Math.max(16, Math.min(2048, w));
    const h = Math.round(w * 2 / 3);
    await p.write(fd, P9.utf8('size ' + w + ' ' + h + '\n'));
    const pal = [];
    for (let i = 0; i < iter; i++) {
      const t = Math.sqrt(i / iter);
      pal.push([Math.round(t * t * 160), Math.round(40 + t * 215), Math.round(t * t * t * 120)].map(x => x.toString(16).padStart(2, '0')).join(''));
    }
    const scale = span / w;
    let out = '';
    for (let y = 0; y < h; y++) {
      let row = '';
      const ci = cy + (y - h / 2) * scale;
      for (let x = 0; x < w; x++) {
        const cr = cx + (x - w / 2) * scale;
        let zr = 0, zi = 0, k = 0;
        while (k < iter && zr * zr + zi * zi <= 4) { const t = zr * zr - zi * zi + cr; zi = 2 * zr * zi + ci; zr = t; k++; }
        row += k === iter ? '000500' : pal[k];
      }
      out += 'row 0 ' + y + ' ' + row + '\n';
      if (out.length > 60000 || y === h - 1) { await p.write(fd, P9.utf8(out)); out = ''; }
      await p.yield();
    }
  } finally { await p.close(fd); }
  return '';
}, `
NAME
     mandelbrot - draw the Mandelbrot set

SYNOPSIS
     mandelbrot [ -w width ] [ -i iter ] [ x y span ]

DESCRIPTION
     Mandelbrot draws the set on /dev/draw, a row of pixels at a
     time, centred on the point x + yi and span wide (default
     -0.6 0 3), with at most iter iterations a point (default
     64). The picture is width pixels wide (default: as wide as
     the window allows) and two thirds as high.

EXAMPLES
          mandelbrot -i 200 -0.745 0.11 0.02

SEE ALSO
     draw(3), clock(1)
`);

cmd('fortune', '[file]', async function (p) {
  const { args } = P9.arg(p, '');
  if (args.length > 1) throw usage();
  const file = args[0] || '/lib/fortunes';
  let text;
  try { text = P9.str(await p.readfile(file)); } catch (e) { if (e.fatal) throw e; await p.sysfatal(file + ': ' + P9.errstr(e)); }
  const lines = text.split('\n').filter(l => l.trim() !== '');
  if (!lines.length) return 'empty';
  await p.write(1, lines[P9.rand(lines.length)] + '\n');
  return '';
}, `
NAME
     fortune - sample lines from a file

SYNOPSIS
     fortune [ file ]

DESCRIPTION
     Fortune prints one line of file, default /lib/fortunes,
     chosen at random.

FILES
     /lib/fortunes
`);

P9.file('/lib/fortunes', `Everything is a file, and a file is a conversation with a server.
If it is not a file, make it one.
Name spaces are a honking great idea.
There is no kill system call. Write to /proc/N/ctl.
bind is the new ln.
A name space is a view, not a rule.
If you can cat it, you can understand it.
The best interface is one you already know how to use: open, read, write, close.
Errors are text. Read them.
Simplicity is prerequisite for reliability.
Programs should do one thing and do it well.
A small program that works is better than a large one that almost does.
Make it work, make it right, make it fast, in that order.
When in doubt, use brute force.
Data dominates. Choose the right data structures and the algorithms will be self-evident.
Premature optimization is the root of much evil.
Clear is better than clever.
The cheapest, fastest and most reliable components are those that are not there.
Write programs that read text and write text, because that is a universal interface.
There is no search path: /bin is a union, and you build it.
To add a command, bind a directory.
To sandbox a program, give it less to see.
cat /dev/time: the clock is a file too.
ls /proc: every process is a directory.
echo kill >/proc/$pid/ctl is the only way to kill, and the only one needed.
Yesterday's files are in /n/dump. Today's mistakes can wait until tomorrow.
The network is a directory: ls /net.
Mount another tab's files and they are yours: srv A; mount /srv/A /n/A.
A file server fits on a page; see "a file server in 40 lines".
Text in any window is a command: point at it with the middle button.
The plumber knows what you mean, if you tell it in $home/lib/plumbing.
Every rule has an exception, and every exception should be a clear error message.
Do not guess what the user meant. Tell them what happened.
The shell is rc: variables are lists, and nothing is split behind your back.
Quoting in rc is one character: the single quote.
A pipe is a file with two ends.
Small tools, joined by pipes, outlive large ones.
If it is not tested, it does not work.
Measure. Then optimize what you measured.
Read the manual: man intro.
A browser tab is a computer. Treat it with respect.
Nothing leaves this page unless you dial out.
There is always one more bug.
The only thing worse than no documentation is wrong documentation.
Hard things are made of easy things done carefully.
`);

P9.file('/rc/bin/tour', `#!/bin/rc
# tour: a first look at the system, as an rc script you can read.
# Each step says what it shows, runs a command, and waits for Enter.
# Read this file with: cat /rc/bin/tour

fn pause {
	echo -n '	[Enter for more, q to stop] '
	ans=\`{read}
	if(~ $ans q) exit
	echo
}
fn step {
	# show a command, then run it
	echo '	% '^$"*
	eval $"*
}

echo 'This is a small Plan 9 in a browser tab. Everything is a file.'
echo 'Devices are files: the console, the clock, the system.'
step cat /dev/sysname
step cat /dev/time
step ls /dev/sys
pause

echo 'Processes are directories in /proc. This is the tour itself:'
step cat /proc/$pid/status
step cat /proc/$pid/args
pause

echo 'Each process has a name space: what names mean, built by bind and mount.'
echo 'ns prints it, as commands that would build it again:'
step 'ns | sed 6q'
echo 'Plan 9 has no search path. /bin is a union of directories:'
step 'mkdir -p /tmp/tour; echo ''#!/bin/rc'' >/tmp/tour/hi; echo ''echo hello from a union'' >>/tmp/tour/hi; chmod +x /tmp/tour/hi'
step '@{rfork n; bind -a /tmp/tour /bin; hi}'
echo 'The bind was in a subshell with its own name space (rfork n), so it is gone:'
step 'hi >[2]/dev/null || echo no hi here'
pause

echo 'Services are posted in /srv and mounted where you want them:'
step ls /srv
step 'ramfs -S tour; mkdir -p /n/tour; mount -c /srv/tour /n/tour; echo kept >/n/tour/note; cat /n/tour/note'
pause

echo 'The network is a directory too. Nothing is sent until you ask.'
step ls /net
echo 'Your files are kept in this browser, with a copy of each day in /n/dump:'
step 'ls /n/dump | sed 3q'
pause

echo 'Windows can draw. /dev/draw takes commands as text:'
step 'clock -o -s 160'
pause

echo 'To go on: help, man intro, man rc, acme, and the papers in doc/.'
step fortune
`, 0o555);
P9.defman(1, 'tour', `
NAME
     tour - a first look at the system

SYNOPSIS
     tour

DESCRIPTION
     Tour shows the main ideas of the system, a step at a time:
     devices, processes and name spaces as files, unions instead
     of a search path, /srv, the network, the dump and drawing.
     Each step prints the command it runs. Press Enter for the
     next, or q and Enter to stop.

     Tour is an rc script meant to be read as well as run:
     cat /rc/bin/tour.

SEE ALSO
     help(1), intro(1), rc(1)
`);

P9.defman(1, 'true', `
NAME
     true, false - do nothing, successfully or not

SYNOPSIS
     true
     false

DESCRIPTION
     True exits with an empty status, which rc counts as success;
     false exits with the status false.

SEE ALSO
     rc(1)
`);
P9.defman(1, 'rev', `
NAME
     rev - reverse lines

SYNOPSIS
     rev [ file ... ]

DESCRIPTION
     Rev copies its files, or standard input, to standard output
     with the characters of each line in reverse order.
`);

P9.defman(4, 'intro', `
NAME
     intro - introduction to file servers

DESCRIPTION
     A file server is a program that answers 9P (see intro(5)).
     The kernel's devices are servers too (intro(3)); the ones in
     this section run as processes, posted in /srv and mounted
     where they are wanted:

          boot (rootfs)  the root file server, kept in the browser
          dump(4)        yesterday's root, read only, at /n/dump
          ramfs(4)       files in memory; /tmp is one
          plumber(4)     message routing, at /mnt/plumb
          factotum(4)    keys and authentication, /mnt/factotum
          exportfs(4)    a name space served to another tab
          srv(4), import(4)
                         the client side of exportfs
          acme(1)        windows as files, at /mnt/acme
          rio(1)         windows as files, at /mnt/wsys
          tarfs(1), zipfs(1), kvfs(1), httpfs(1), hellofs(1)
                         small servers, examples of the kind

     A server is written by subclassing Srv or describing a tree
     to Synth; see the paper "A File Server in 40 Lines".

SEE ALSO
     intro(3), intro(5)
`);
P9.defman(6, 'intro', `
NAME
     intro - introduction to file formats

DESCRIPTION
     Files are text where they can be. The formats in this
     section are those programs read and write:

          image(6)       pictures from /dev/screen
          regexp(6)      regular expressions, for grep, sed, sam,
                         acme, the plumber
          namespace(6)   /lib/namespace and ns(1) output
          plumb(6)       the rules of $home/lib/plumbing

     Archives are tar (ustar), compressed with gzip; see tar(1).
     The block store is described in the paper on storage.

SEE ALSO
     intro(7)
`);
P9.defman(6, 'namespace', `
NAME
     namespace - name space files

DESCRIPTION
     A name space file is a list of commands, one per line, run
     to build a name space: bind, mount, unmount and cd with the
     arguments of bind(1), with # comments. /lib/namespace builds
     the name space of the first process at boot; if it fails,
     a compiled-in copy is used and the error is logged.

     The output of ns(1), and /proc/n/ns, is in the same form, so
     a name space can be printed, saved, and built again.

          mount -ac '#s/boot' /root
          bind -ac /root /
          bind '#c' /dev

SEE ALSO
     ns(1), bind(1), intro(4)
`);
P9.defman(6, 'plumb', `
NAME
     plumb - format of plumbing messages and rules

DESCRIPTION
     A message is text: lines src, dst, wdir, type, attr, ndata,
     then ndata bytes of data. Plumb(1) writes them to
     /mnt/plumb/send.

     Rules, in $home/lib/plumbing, are sets of lines separated by
     blank lines. Each line is object verb argument:

          type is text
          data matches '([a-zA-Z0-9_./-]+):([0-9]+)'
          arg isfile $1
          data set $file
          attr add addr=$2
          plumb to edit
          plumb start rc -c 'echo $data'

     The first set whose every pattern line holds decides where
     the message goes. include file reads rules from
     /lib/plumb/file. The file is read again whenever it
     changes.

SEE ALSO
     plumber(4), plumb(1), regexp(6)
`);
P9.defman(7, 'intro', `
NAME
     intro - conventions

DESCRIPTION
     Control and status. A thing that can be controlled has a
     ctl file that takes text commands, a line each; a thing
     with state has a status file of text. Things that happen
     are files to read that block until they do (/dev/mouse,
     /mnt/acme/n/event, a plumber port).

     Errors are text, the same strings as Plan 9 where there is
     one: file does not exist, permission denied, i/o on hungup
     channel. Programs print them prefixed with their name; a
     command's exit status is its error string, empty for
     success.

     Names. Services are found by name, never by a library: a
     program opens /net/cs, /srv/name, /mnt/plumb/send. Mount
     points: /n for other file trees, /mnt for servers of this
     system. Kernel devices are named #c, #p, #e and so on (see
     intro(3)).

     Dial strings are network!address!service: web!https://host/,
     tab!A!9fs; cs(3) under ip(3) translates them.

     Users and permissions. There is one user, glenda, whose
     home is /usr/glenda. Permissions are checked as in Plan 9,
     but the boundary that matters is the name space: a program
     cannot touch what it cannot name.

     Text is UTF-8 everywhere. Lines end with newline. Times are
     seconds since 1970 in files, local time when printed.

     The browser. What a page may not do fails with a message
     that says so: raw sockets, sound before a key press, the
     clipboard without permission. Nothing is sent from the page
     unless a command the user ran dials out.

SEE ALSO
     intro(1), intro(2), intro(3), intro(4), intro(5), intro(6)
`);
})();
