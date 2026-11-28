// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[Blocks, Dumps and the Browser's Disk]
  #v(0.3em)
  _phase 6: a content-addressed root file server_
]

= The problem

The first version of the root file server kept its tree as one JSON
snapshot in `localStorage`. The snapshot was rewritten in full after
every change and limited to a few megabytes. A tab closed halfway
through the write lost whatever the browser had not stored. There was no
history. The browser offers better: IndexedDB stores binary values,
holds far more, and commits transactions atomically.

= Blocks named by their contents

The store holds blocks of at most 8 KiB, each named by the SHA-256 of
its bytes, its _score_, as in Venti. A byte stream longer than a block
is cut into blocks whose scores are packed 256 to a pointer block, level
after level, until a single score names the stream; the stream's length
tells the reader how many levels there are. A directory is the stream of
its entries, each a 9P stat followed by the 32-byte score of the entry's
contents, so the encoder and decoder of the protocol serve the disk too.
A superblock names the root entry, the dump list and a sequence number.

Identical blocks are stored once: copying a 3 MB file adds five blocks,
the directories on the way to the root. A block read from the store is
hashed again and compared with its name, so damage is detected rather
than served.

= Committing

The tree lives in memory as in ramfs. Each node remembers the score of
its saved contents; a change clears it on the node and on every
ancestor. A commit walks the tree, re-encodes only the nodes without a
score, and collects the blocks the store does not already hold. The new
blocks and the new superblock are written in one IndexedDB transaction.
If the tab dies before it completes, the database still holds the
previous superblock and everything it refers to. A test writes files in
a loop, kills the renderer, and checks that the tree that loads
afterwards is whole and that each file is one version or another, never
a mixture.

Commits are a quarter second after the last change and at most a second
after the first unsaved one, so steady writing is saved too; the page
also commits when it is hidden. Encoding runs in a single task with a
synchronous SHA-256 written in JavaScript (about 100 MB/s; a test checks
it against `crypto.subtle`), so the tree needs no copy to stay
consistent, and the commit started by `pagehide` reaches the database
before the page goes.

At boot the directories are read, each level of the tree in parallel,
and file contents later, when they are first used. The database is
opened by the first script on the page and the directories are
prefetched while the other scripts load. The server is posted
immediately and holds requests until its tree is in memory, so opening
the database overlaps with the rest of boot.

= When the disk is full

A commit the browser refuses for lack of quota changes nothing on disk:
the saved tree stays the previous one, the kernel log says so, and
writes and creates then fail with _file system full_. Removing files
alone cannot help, because their blocks belong to the saved root. So
while the store is full, a commit marks what the new root and the dumps
reach and deletes the rest in the same transaction. Chromium refuses
such a transaction after a quota failure until a transaction that only
deletes has run, so one is run first. The test uses a real quota set
through the DevTools protocol, not a simulated failure.

= The dump

The dump list is a small text stream of lines `2026/1127 score time`,
one per snapshot. Before the first change of a day whose last commit was
on an earlier day, the old root joins the list under that day's name, so
`/n/dump/2026/1127` holds the tree as the previous session left it, as
Plan 9's 5 a.m. dump does. `snap` adds one at any time (`11271`,
`11272` the same day). A snapshot costs one line and the blocks it
does not share with the current tree.

The dump server is read-only. It reads directories and files from the
store as they are walked and keeps a few megabytes cached. `yesterday
file` names the dumped copy; `-d` runs `diff` (Myers' algorithm, checked
for minimal output against a dynamic-programming LCS on random inputs),
and `-c` copies it back. `gc` deletes blocks that neither the current
tree nor any dump refers to; `fsreset` dumps the tree before emptying
it, and only `fsreset -a` erases the dump.

= The browser's files

`#U` is the browser's side. Reading `/dev/upload` opens the browser's
file picker, or takes the files dropped on the window, and returns them
as one tar archive so their names come along. A file created in
`/dev/download/` becomes a download of that name when it is closed.
`export` and `import` are a few lines of tar over these files. The picker
opens only just after a key press, which a command typed at the prompt
always is; a script reading `/dev/upload` later is told so. Tar refuses
member names containing `..`. Making that test found a hole in the
kernel: a member `./#c/cons` was cleaned to `#c/cons` and opened the
console. A name is now a device name only if it begins with `#` as
given.

= Measurements

A returning visit reaches the prompt in 190--240 ms. A first visit takes
about 100 ms longer, because Chromium creates the database, and is held
to 500 ms. Saving a new 3 MB file takes about 96 ms, 27 ms of it hashing
on the main thread.

= Not done

Blocks are not compressed. OPFS is not used: IndexedDB is available
wherever OPFS is and has the transactions the commit needs. Without
IndexedDB the same block store runs over `localStorage` (blocks, then
the superblock), and without that in memory, with a line in the boot log
saying so. Two tabs of the same origin first each kept their own copy of
the tree, and the later commit won; since phase 9 the first tab holds a
Web Lock and saves, and a second one works in memory and says so.
