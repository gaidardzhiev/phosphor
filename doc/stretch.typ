// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[Stretch Goals]
  #v(0.3em)
  _phase 11_
]

= postMessage

Phase 9 joined tabs over a `BroadcastChannel` and machines over WebRTC;
the mission's third transport, `postMessage` to a popup or a frame, is
now `/net/pm`. The tab network's conversations were rewritten once over
a small _net_ object (a name, a send, a test of who exists, the
conversations and announcements), and pm is the same conversations over
another carrier: `pm!w1!9fs` dials the first popup this page opened,
`pm!opener!9fs` the page that opened this one. Writing `popup` or
`frame` to `/net/pm/ctl` starts a copy of the page to talk to. A message
counts only if it comes from a known peer window and this page's origin.
A page opened as a file has no origin to name and cannot look inside its
popup (Chromium raises a SecurityError), so it posts with `'*'`;
`ip(3)` says what that allows. `exportfs`, `srv` and `import` work over
pm unchanged, which is the point of the conversation model.

= vac

`vac` archives a tree into the root file server's block store, the
Venti-like one of phase 6, and prints `vac:` and a score; `vacfs`
mounts it read only. As tools use only files, the store is reachable as
files: `/mnt/venti/write` takes blocks and gives back their scores once
stored, and `/mnt/venti/roots` lists the archives kept. `vac` encodes
as the root file server does (8 KB blocks named by SHA-256, directory
streams of stat and score, a root entry of one entry named `/`), so
identical files, an unchanged second run, and data already in the tree
or its dumps cost nothing. Archives live in the superblock beside the
dump list; mark and sweep start from them, so gc keeps an archive until
`vac -r` releases it. `vacfs` checks a score before mounting it and
says whether it is malformed, not in the store, or a block rather than
a root. The round-trip test found that reading a file changed the
archive, through its access time; vac now records the modification time
in its place. A 5 MB tree is archived in 0.09 s and read back through
`vacfs` in 0.12 s.

= cpu

`cpu` runs rc in a Web Worker: a second kernel, on another thread,
with the kernel, the non-window devices, the mount driver, rc and the
programs, loaded by a worker entry. As in Plan 9 the terminal exports
its name space to the CPU server, here by `exportfs` over a
MessageChannel; the worker mounts it on `/mnt/term`, binds the
terminal's `/dev` and `/net` over its own and its whole tree after its
image, and runs rc, which reads and writes the window, works in the
home directory, and dials from the page. No code had to change to run
there: apart from the window server and the store, nothing touched the
page. Notes cross as messages and flushes as 9P; a worker that does
not acknowledge a note within five seconds is stopped, as is every
worker on `cpu -k`. This is true preemption, the only kind a page has:
a loop that never yields, in the worker, cannot freeze the page, and a
test makes one. Starting `cpu` and running a command takes 0.15 s.

Browsers do not start workers, or load scripts, for a page opened as a
file; `cpu` says so there and works over http. Carrying every script's
text inside the page instead would have been a build step.

= Windows

`rio -w` turns the screen into a desktop of overlapping windows, each
with its own scrollback, command line, console, pictures and shell, the
first of them window 1. The window server's elements, until now the
page's single set, belong to each window. Button 3 on the background
gives rio's menu: New sweeps a rectangle and starts rc in a name space
of its own from `/lib/namespace`; Resize, Move, Delete and Hide take a
window by a click; hidden windows are listed to bring back. Each
window's `wctl` takes the same operations as text, and reads back its
rectangle. Alt-\` goes to the next window; the phone key row follows
the current one. Without `-w` nothing changes, and the old tests are
untouched.

`rio -p` draws the same desktop on one canvas, in pixels, in a bitmap
font: a real font(6) file naming a subfont, which is an image(6) of the
glyphs in channel k8, a header, and a character table. It is made once
from the face the page shows and served at `/lib/font/vt323/`, and the
window server reads it back through the file system. The boxes stay,
invisible, to take the keyboard and the mouse; only drawing changes, and
only when something did. The test reads a window's text back off the
canvas by matching each cell against the font's glyphs.

= The system builds itself

`/sys/src` holds the page and every script it was made from, fetched
from where the page came from when first read, never at boot. Its
mkfile runs an awk program that writes `index.html` with every script
inside it, in the page's order, the late ones included, into one file
that opens by itself, even as a file; `mk download` hands it to the
browser. The test copies the source home, changes a string, runs `mk`
(a 780 KB page in 0.25 s), boots the result alone from an empty
directory, and sees the change. The shipped page still needs no build:
this is a demonstration of the system building itself, not how it is
made. Copying the read-only tree showed that `cp -r` could not copy any
read-only directory; it now fills a directory before setting its mode.

= Chat

`chatfs` serves one append-only file whose reads at the end wait for
the next line; shared with `exportfs`, that is the whole chat system,
and `chat` is a few lines of rc.

= Cost

The returning-visit prompt is 225 ms (the previous tree, 239 ms in the
same run): everything new loads after it. Idle, the page uses 2.1% of a
core with the terminal, 2.2% with `rio -w` and 2.8% with `rio -p`.

= Not done

rc syntax checking in acme (mission §8.8) is not written. The pixel rio
does not draw `/dev/draw` pictures or rio's menu on its canvas. `cpu`
needs http, and the page built by `/sys/src` has no `cpu`, since its
worker is a separate script. A full-screen program covers the whole
desktop rather than its window.
