// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[Name Spaces over the Wire]
  #v(0.3em)
  _phase 9_
]

= One protocol, two ends

Everything a program does to a file is already a 9P message to a server
object. This phase puts those messages on byte streams, in the real
9P2000 encoding (size, type and tag, little-endian fields, counted
UTF-8 strings), in both directions.

The *mount driver* turns a stream into a server: each request is packed,
written to the stream and matched with the reply of the same tag, read
back by one reader per connection. Mounting any stream (a pipe, a
conversation in `/net`) gives a directory whose every operation crosses
the stream; files of other kinds are refused, so `mount` cannot write
9P into a stored file. Writes and reads are cut to the negotiated
message size, a reply of the wrong type is an error, and when the
stream ends every waiting request fails with `i/o on hungup channel`.
A `Tflush` is passed on, and its `Rflush` ends the request it names.

*Exportfs* is the other end: a server whose fids hold the kernel's own
channels in the name space of a process, from a root down. Walks use the
kernel's walk, so mounts and unions inside the exported tree work as
they do locally; `..` at the root stays at the root, names with `/` are
refused, and the attach name is cleaned inside the root. The tree behind
one root comes from many servers whose qids may collide, so exportfs
renumbers them, as Plan 9's does. A flushed request is flushed in turn
on the server it is waiting on: killing a remote `cat` of another tab's
console leaves that console's next line to its own shell, and a test
says so.

The wire is hostile. Frames larger than the message size end the
connection; malformed messages are dropped; at most 256 requests run at
once per connection and 8192 fids may exist. A test throws 400 random
well-framed messages at exportfs and then checks it still answers.

To show that the bytes are 9P2000 and not our own dialect, a test
drives `exportfs -r` through a pipe with a 9P client written in Python
from the protocol's layout (version, attach, walk, open, read, stat, a
directory read, errors) and compares a packed `Tversion` with the bytes
the specification gives. No independent 9P implementation was installed
on the test machine; this is the next best thing.

= Transports

*The tab network.* `/net/tab` joins the tabs of one browser and origin
over a `BroadcastChannel`. A tab takes a name, `A`, `B`, ..., when it
first uses the network: the first name whose Web Lock is free, held
while the tab lives, so two tabs never share a name and a closed tab's
name comes free. Conversations are Plan 9's: `connect A!9fs` on a clone
file dials, `announce 9fs` and opens of `listen` answer, `data` is a
byte stream. A call to a name no lock holds fails at once (`no tab named
Q`); one to a port nobody announced is refused. A tab can call itself,
which gives the one-tab tests a real round trip through the encoder.

*WebRTC.* `/net/rtc` makes a data channel to another browser. Two
browsers need an introduction, and with no server to make it the user
carries it: `rtc -o` prints an offer (one line of about 700 characters:
the session description, deflated and in base64), `rtc` on the other
machine takes it and prints an answer, and the answer goes back. No STUN
server is asked unless one is named with `-s`, so by default only
machines that reach each other directly, as on one local network,
connect; the browser encrypts the channel. A test connects two pages
this way, pasting the signals into the console input.

*Pipes.* `exportfs -r root` serves its standard input as in Plan 9, so
`listen1` (which runs any command on each call) and the tests' pipe
need nothing else.

= Programs

`exportfs dir` announces `tab!*!9fs`, prints the address and leaves a
process serving a copy of its name space to each caller; `-R` makes the
export read-only and `-A` requires authentication. `srv A` dials
`tab!A!9fs` and posts the connection as `/srv/A`; `mount /srv/A /n/A`
then works as for any posted server, and `ns` prints it replayably.
`import A /dev /n/adev` dials and mounts one directory of the other
side. Because programs find services by name, anything works on the
imported files: `echo hello >/n/adev/cons` writes on the other tab's
screen, and a shell that binds the other tab's `/net` over its own makes
its web requests from there, which a test checks in both tabs' logs.

= Authentication

A small `factotum` holds keys (`key proto=p9hmac dom=phosphor
!secret=...` on its `ctl`; the secret is never readable) and answers
challenges on `rpc`. With `exportfs -A`, `Tauth` gives an auth file that
offers a random challenge; the client's factotum answers with
HMAC-SHA256 of the secret over the challenge and user, which the
server's factotum checks before `Tattach` is accepted. `mount`, `srv`
and `import` do this when the server asks (`-n` to skip). It keeps out a
tab or machine without the secret and no more: the proof is one-way,
nothing after it is encrypted or signed, every same-origin tab sees the
tab network's messages and could forge one, and the page can read
factotum's memory. The manual says so.

= Two tabs, one store

Tabs of one origin share IndexedDB. Before this phase each kept its own
tree and the later commit won; with two tabs now the normal way to try
the system, that would lose work, and a sweep in one could free blocks
the other still names. The tab that boots first takes a Web Lock on the
root and saves; a second tab loads the same tree but keeps its changes
in memory and says so in its log. When the first tab closes, the second
is told to reload. To share files between tabs, export them.

= Demonstrations

Two tabs (the deliverable, run by `test_dist.py`):

#raw(block: true, "tab A:  mkdir -p /usr/share; echo hello >/usr/share/foo
        exportfs /usr/share           # exportfs: /usr/share at tab!A!9fs
tab B:  srv A; mkdir /n/A; mount /srv/A /n/A
        ls /n/A; cat /n/A/foo
tab A:  echo later >/usr/share/bar
tab B:  cat /n/A/bar")

Two machines on one network, each with the page open:

#raw(block: true, "machine 1:  rtc -o -x /usr/glenda       # prints an offer line, waits
            (send the offer to machine 2: mail, chat, a file)
machine 2:  rtc                        # paste the offer at offer:
            (it prints an answer; send it back)
machine 1:  (paste the answer at answer:; both say connected)
machine 2:  mkdir /n/one; mount /srv/rtc /n/one; ls /n/one")

Add `-s stun:host:port` on both sides to cross routers that allow it;
that is the one way this sends anything to a third party, and only when
asked.

= Measurements

On the development machine, with both ends in one browser: 5 MB read
with `cat` from another tab in 0.19 s (26 MB/s) and over WebRTC in
0.5 s; a `test -e` of a remote file 5 ms against 0.9 ms locally (a walk,
a stat and a clunk, each a round trip). The new code adds about 5 ms to
the first prompt, almost all of it parsing three more scripts; nothing
of it runs at boot but factotum's post and the root lock.

= Not done

The mission's second transport, `postMessage` to an iframe or popup, is
not written: two tabs and two machines are covered without it. There is
no `cpu`: importing a remote `/net` or `/dev` is as far as running
remotely goes. Exportfs serves everything as the user who started it.
The mount driver does no caching. Authentication is one-way and the tab
network is not private; both are documented rather than fixed.
