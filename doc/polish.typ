// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[The Long Tail]
  #v(0.3em)
  _phase 10_
]

= Pictures

Each window has a `draw` file and a `screen` file. Commands written to
`draw`, a line each (`size`, `color`, `line`, `rect`, `fill`, `circle`,
`disc`, `text`, `row` for a run of pixels), draw on a canvas that the
window server places in the scrollback where the output had got to, so
a picture scrolls away with the text around it. A program that keeps
`draw` open goes on drawing on the same picture, which is how `clock`
moves its hands; one that opens it after the window has printed more
gets a new picture. `screen` reads the picture back as a Plan 9 image
(`image(6)`: a 60-byte header, then `r8g8b8` pixels), which is how the
tests check what was drawn. Plan 9's draw device is a binary protocol
over a directory of connections; this one is text, enough for the
mission's `clock` and `mandelbrot` (a 480 by 320 picture in 0.11 s).

= Sound, the bell, the clipboard

`#A` serves `/dev/audio` in Plan 9's format (16-bit stereo at 44.1 kHz,
queued without gaps) and `/dev/volume`. A BEL in a window's output, or
a write to its `bell`, flashes the screen and plays a short tone. The
browser allows sound only after a key press or click; until then
`/dev/audio` says so and the bell only flashes. No `AudioContext` exists
until something is played.

`/dev/snarf` is the windows' own cut buffer and always works.
`/dev/clipboard` is the system's, through `navigator.clipboard`: reading
needs the user's permission and both need focus, and each refusal is an
error naming the cause. A write sets the clipboard at once rather than
when the file is closed, because an error at close would be lost.

= Keyboards, screen readers, phones

The command line has a label; the terminal is a `log` region; and a
hidden live region receives the newest output, a few lines at a time,
for screen readers. On touch screens a row of keys appears under the
command line: Esc, Ctrl, Tab, the arrows and characters phone keyboards
hide. Ctrl is a latch for the next key, from the row or the soft
keyboard, and every key goes through the same handlers as a real one,
so `Ctrl` then `c` interrupts. The row costs nothing on a desktop,
where it is not shown.

= Programs and pages

`fortune` reads `/lib/fortunes`. `tour` is an rc script, meant to be
read as well as run, that shows devices, processes, name spaces, unions,
`/srv`, the network, the dump and drawing a step at a time; the banner
mentions it. `patch` applies unified and normal diffs, finding hunks
near where they say and reporting offsets and failures. `sh`, the
compatibility shell the mission asked for and Phase 4 left out,
translates the old syntax (quotes, variables, `$?`, `~`, redirections
including `2>&1`, `if`, `for`, `while`, functions, `[ ]`) into rc and
runs that; `sh -n` prints the translation, and what it cannot translate
(`case`, here documents, arithmetic) it refuses, naming the rc form.

The manual is complete, and a test keeps it so: every program has a
page (or is named on one), every rc script in `/rc/bin` too, every page
begins with `NAME`, and sections 1 to 7 each have an `intro`. Section 4
lists the file servers, 6 the formats (`image`, `namespace`, `plumb`,
`regexp`), 7 the conventions: ctl and status files, errors as text,
services by name, dial strings, the browser's limits.

= Degraded browsers

A test boots with `deviceMemory`, `userAgentData`, `getBattery`, OPFS,
`BroadcastChannel`, `CompressionStream`, the clipboard, Web Locks and
WebRTC all removed. The system boots without an error; `/dev/sys` says
`unknown` and `none`; the root still saves; and `gzip`, `exportfs`,
`/dev/clipboard` and `/net/rtc` each fail with a sentence naming what
the browser lacks.

= Cost

Idle, the page used 6% of a core at 1000 by 700 and 15% at full HD,
nearly all of it generating a screenful of grain every 120 ms. The
grain is now eight 256-pixel tiles of the same noise, made once and
laid over the screen at a random offset each tick: 2% and 3%, with the
same statistics (mean 128, deviation 74, alpha 12) and no visible
difference. A test holds idle use under 5%.

The first prompt had drifted towards the 300 ms budget as scripts were
added: a trace showed the time going to streaming some thirty-five
files, not to running them, and concatenating them saved 65 ms. The
mission forbids a build step, so instead the thirteen scripts that
nothing needs before the prompt (vim, the archivers, the network
programs, the editors and tools) load just after it, in order. A
program started before they arrive waits for them, and the system image
merges in the programs, pages and files they register, in the same
tree, so open channels see them. The returning-visit prompt went from
268 to 224 ms on the same machine in the same run.

= Tests

The test hooks gain a virtual clock and a seeded entropy source, as the
mission's harness asks. A fuzz test runs 300 random rc fragments and
creates files with Unicode and control characters in their names; no
uncaught error may result. The README's tour is run by a test as
printed, which found that its example script lacked its `#!` line.

= Not done

There is one window per tab; rio's overlapping windows and a pixel
`rio` are a stretch goal left alone, as are `cpu`, a vac archiver and
self-hosting. The draw device has no fonts of its own, no images to
load, and no mouse of its own: a program wanting both reads
`/dev/mouse` and maps coordinates itself.
