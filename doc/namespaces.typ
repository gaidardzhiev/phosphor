// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[Namespaces by Example]
]

Every process has its own name space: the mapping from file names to
files. `bind` and `mount` change it, `rfork n` gives a process a copy of
its own to change, and `ns` prints it. The sessions below are run by the
test suite exactly as printed (`test/test_tutorial.py`); lines after a
`%` are what the system answers.

= Where things come from

The name space of a new process is built at boot from `/lib/namespace`;
each process can read its own in `/proc/$pid/ns`. `/tmp` is a memory file
server posted at boot:

```session
% grep tmp /proc/$pid/ns
mount -c '#s/ramfs' /tmp
```

= Union directories

`bind -a` adds a directory after another, so its files show up in both
places. Plan 9 has no search path for commands: `/bin` is a union, and
adding a directory to it is how you add commands.

```session
% mkdir -p /tmp/bin /tmp/over /tmp/empty
% echo '#!/bin/rc' >/tmp/bin/hi; echo 'echo hello from /tmp/bin' >>/tmp/bin/hi; chmod +x /tmp/bin/hi
% bind -a /tmp/bin /bin
% hi
hello from /tmp/bin
% unmount /tmp/bin /bin
% ls /bin/hi >[2]/dev/null || echo gone
gone
```

= A private change

`bind -b` puts a directory before, so its files win. Done after `rfork n`,
in a subshell, the change belongs to the subshell alone.

```session
% echo '#!/bin/rc' >/tmp/over/date; echo 'echo it is always tea time' >>/tmp/over/date; chmod +x /tmp/over/date
% @{rfork n; bind -b /tmp/over /bin; date}
it is always tea time
% date | grep -c tea
0
```

= Devices are directories

A kernel device is a file server named with `#`, bound wherever it is
wanted. Here the console device appears under a second name.

```session
% bind '#c' /tmp/empty; cat /tmp/empty/sysname; echo; unmount /tmp/empty
phosphor
```

= Hiding things

A sandbox is a name space with less in it. Binding an empty directory
over the home directory hides it from a subshell and its children, while
everyone else still sees it.

```session
% @{rfork n; bind /tmp/empty /usr/glenda; ls /usr/glenda}
% ls /usr/glenda | grep -c lib
1
```

= Servers in /srv

A file server posts a channel in `/srv`; anyone can mount it. `ramfs -S`
starts one without mounting it.

```session
% ramfs -S scratch; mkdir -p /tmp/s; mount -c /srv/scratch /tmp/s
% echo kept >/tmp/s/note; cat /tmp/s/note
kept
% sleep 10 &
% grep scratch /proc/$apid/ns
mount -c '#s/scratch' /tmp/s
```

The last line is the background `sleep`'s name space: a child shares its
parent's unless it asks for a copy, so the mount shows there too.

= Yesterday, by binding

The dump (`/n/dump`, see `dump(4)`) holds old copies of the root file
server. Binding an old home over the current one, in a subshell, runs any
program on yesterday's files without copying them:

#raw(block: true, "@{rfork n; bind /n/dump/2026/1126/usr/glenda /usr/glenda; mk}")

= Another tab's files

A name space can be served to another tab, or another machine, in 9P.
`exportfs` serves a directory and says where; `srv` dials that address
and posts the connection in `/srv`, and from there it mounts like any
server. A tab can call itself, which is how this session runs; from a
second tab of the same browser the commands are the same.

```session
% mkdir -p /tmp/pub /n/pub; echo shared >/tmp/pub/note
% exportfs /tmp/pub
exportfs: /tmp/pub at tab!A!9fs
% srv A pub /n/pub
post /srv/pub for tab!A!9fs
% cat /n/pub/note
shared
% grep pub /proc/$pid/ns
mount '#s/pub' /n/pub
```

= Remote and other trees

The same calls put other trees in the name space: `httpfs` mounts a JSON
document, `tarfs` an archive, acme its windows at `/mnt/acme`, and the
plumber its ports at `/mnt/plumb`. A program finds each by name, so a
script written against `/mnt/acme` works on any acme mounted there.
