// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[A File Server in 40 Lines]
]

In this system everything is a file, so writing a service means writing a
file server. This note shows that a whole one fits on a page. The server
is `hellofs`; its source below is taken from `src/cmd/fs.js` when this
document is compiled, so it is the code that runs. The test suite runs the
session at the end, and checks that the program is no longer than forty
lines.

= The code

#let src = read("../src/cmd/fs.js")
#let start = src.position("P9.cmd('hellofs'")
#let stop = src.position("}, `\nNAME\n     hellofs")
#raw(block: true, lang: "js", src.slice(start, stop) + "});")

= How it works

A server answers 9P messages: attach, walk, open, read, write, stat,
clunk. `P9.Synth` answers them for a tree described by plain objects, so
a server is only the tree:

- `S.text(f)` is a file whose contents are `f()`, computed when the file is
  opened and read by offset, so `cat` sees a consistent snapshot.
- `S.ctl(status, cmd)` is a control file: reading gives `status()`,
  each line written is passed to `cmd`. An exception becomes an error
  that the writing program sees, as `Rerror` text.
- `S.dir(obj)` is a directory; `S.dir(f)` with a function is computed at
  each walk and read, which is how `letters` changes with the greeting.
- `S.file({read, write, open, clunk})` is the general case, for blocking
  reads or files with per-open state.

`P9.postmountsrv` starts a process that serves the tree, posts it in
`/srv/hellofs` and mounts it. Nothing else knows the server exists: other
processes reach it by name, through `/n/hello` or by mounting
`/srv/hellofs` themselves.

For trees of real files subclass `P9.RamFs` (as `tarfs` does, in about thirty lines)
or `P9.Srv` (as `kvfs` does, a hundred, storing values in IndexedDB).

= Using it

```session
% hellofs
% ls /n/hello
/n/hello/count
/n/hello/ctl
/n/hello/hello
/n/hello/letters
% cat /n/hello/hello
hello, world
% echo greeting bonjour >/n/hello/ctl
% cat /n/hello/hello /n/hello/ctl
bonjour
greeting bonjour
% ls /n/hello/letters | wc -l
      7
% cat /n/hello/letters/0 /n/hello/count /n/hello/count
b
1
2
```
