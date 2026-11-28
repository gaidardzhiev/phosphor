// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[A Kernel of Files in a Browser Tab]
  #v(0.3em)
  _phases 0 to 3: the harness, the kernel, name spaces, processes_
]

= Introduction

The system began as a single page drawing a terminal: a tree of objects,
a table of commands, an editor bolted onto the side. Each command knew the
DOM, the tree and the current directory, which was a global variable. This
paper describes what replaced it: a kernel whose only abstraction is the
file, reached through one protocol, with a private name space for every
process. The terminal, the editor and the shell are now its clients.

= The protocol

Every operation is a 9P2000 message. Inside the page a message is a
JavaScript object carrying the field names of the protocol,
`{type:'Twalk', tag, fid, newfid, wname}`; a server is any object with a
method `rpc(T)` returning a promise of the reply. Errors reject with the
text of an `Rerror`: _file does not exist_, _permission denied_. The same
objects pack into the wire form (little-endian, size-prefixed) and back, so
a server written for the page can be served on a byte stream unchanged. Tests
check round trips and the bytes of a `Tversion` against the specification.

Two kinds of servers cover the system. `Srv` keeps the fid table, tracks
outstanding tags so `Tflush` can cancel them, and supplies defaults; ramfs
extends it with a tree in memory. `Synth` builds a server from a
declarative tree whose files are functions: a `text` file computes its
contents when opened and serves reads by offset; a `ctl` file takes
commands. Most devices are a page of `Synth`.

Blocking is natural: a read on a pipe or on `/dev/cons` is a promise that
resolves when there is data. A `Tflush` aborts it through an `AbortSignal`.

= Channels and name spaces

The kernel names files with channels: a server, a fid, a qid and a path
name. A process's name space is a mount table, as in Plan 9 keyed by the
server and qid path of the mount point. Walking a name checks each element
against the table; a mounted directory is a list of channels, a union. A
walk tries each member in turn; reading the union reads every member and
keeps the first entry of each name; `create` goes to the first member bound
with `MCREATE`. Walks batch up to sixteen names in one `Twalk` and fall
back only when a returned qid is a mount point.

`..` is resolved lexically against the current directory's name, as Plan 9
does. Binds and mounts print as a list of commands (`/proc/n/ns`, `ns`);
running that list in a clean name space rebuilds the original, which the
tests check.

The boot name space is not code but text: `/lib/namespace`, run by `newns`
for the first process.

#raw(block: true, "mount -ac '#s/boot' /root
bind -ac /root /
bind '#c' /dev
bind -c '#e' /env
bind '#p' /proc
bind -a /rc/bin /bin
mount -c '#s/ramfs' /tmp")

The root of the name space is the system image `#/`, compiled into the page,
with the root file server bound after it. User files live on the second,
system files on the first, and a new page brings a new image without
touching the user's files.

= Processes

A process is an async function `(p) => status` and the methods of `p` are
the system calls. `rfork` takes Plan 9's flags and shares or copies the
file descriptor table, the name space and the environment group. `bind` is
an ordinary program because a child shares the shell's name space unless it
asks for a copy; `cd` is built into the shell because the current directory
belongs to each process.

There is no `kill` call. A note is a string posted to a process by writing
`/proc/n/note` or `ctl`. A posted note flushes the request the process is
waiting on and is delivered at the next system call: the default is to die,
`setnotify` catches it. Control-C posts `interrupt` to the window's note
group.

JavaScript cannot preempt a function, so a process gives the browser a
turn only when it waits. The interpreters call `yield` in their loops,
which costs nothing unless eight milliseconds have passed. A loop written in
rc does not freeze the page and can be killed. Process creation is capped;
a fork bomb in rc stops at the cap with _no free processes_.

= Devices

`#c` holds the console, `time` (seconds, nanoseconds, ticks, rate),
`random`, `null`, `zero`, `sysname`, `user`, `pid`, `kmesg`, and `sys/`,
the host's description one datum per file. `#p` is `/proc` in the Plan 9
layout, including `ns`, `fd`, `wait` that blocks, and `trace` that streams a
process's system calls. `#e` is the environment, `#s` the posted channels,
`#d` the open descriptors, `#|` pipes.

The window system is a program, `rio`, serving each window's `cons`,
`consctl`, `frame` and the rest. Programs no longer know about the page: the
editor turns on raw mode with `consctl`, reads keys as Plan 9 runes, and
draws through `/dev/frame`, a text grid driven by lines like
`line 3 text` and `attr 3 0 1 rev`.

= Performance

On the test machine, against the budgets of the mission (300 ms, 150 ms,
2 s, 500 ms): the first prompt appears after about 290 ms, most of it the
browser loading the page (the host probe, which blocks for the WebGL
query, runs after the prompt); `ls` of a directory of 10 000 entries takes
about 46 ms; `grep -r` over 10 000 files about 1.0 s; `cat` of 5 MB to the
window 18 ms, against more than fifteen minutes before, because the window
batches its output per frame and keeps 5000 lines.

Marshalling directory entries was the first hot spot: encoding four
strings per entry through `TextEncoder` cost 14 µs an entry. An ASCII fast
path made it four times faster. The second was walking through unions:
cloning each member before walking it doubled the messages; a walk never
changes its starting channel, so members are now walked directly, which
took `grep -r` from 1.8 s to 1.0 s.

= What is not done

The root file server is still one snapshot in `localStorage`. There is no
network, no draw device, one window. `sh` compatibility, `sed`, `awk` and
the structural editors come later. The kernel runs on one thread; Workers
are not used.
