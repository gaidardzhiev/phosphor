phosphor
========

## NAME

phosphor - a miniature Plan 9 from Bell Labs in a browser tab

## SYNOPSIS

```
open index.html
./try.sh                        then http://localhost:8080/
index.html?store=ls|mem
index.html?test
```

Or just go to:
[https://gaidardzhiev.github.io/phosphor/](https://gaidardzhiev.github.io/phosphor/)

## DESCRIPTION

*phosphor* is a small Plan 9 implementation that runs in one browser tab. It gives the visitor *rc*, a name space of their own, and a system in which everything is a file: the devices, the processes, the environment, the network, the windows, and the editors' windows. It speaks 9P2000 across local tabs, WebSockets, and WebRTC, keeps daily snapshots in a content-addressed block store, runs *rio* and *acme*, offloads *cpu* shells to Web Workers, and compiles K&R C into a preempted virtual machine with WebAssembly translation.

```
devices         /dev: the console, the clock, the window, the host
processes       /proc/N: status, ctl, ns, fd, note, wait
environment     /env
services        /srv, mounted with mount
the network     /net: web (fetch), ws, tab (other tabs), pm (postMessage),
                rtc (WebRTC)
windows         /dev/cons, /dev/text, /dev/draw, /mnt/wsys
editors         acme's windows at /mnt/acme; the plumber at /mnt/plumb
C               jc and jl, the library in /sys/src/libc, programs in /j/bin
```

Every one of them is reached through one protocol, 9P2000, the same protocol that goes over the wire when two tabs or two machines share a name space. Each process has its own name space, built with *bind* and *mount*; `/bin` is a union directory and there is no `$PATH` to search. Files under */usr/glenda* are kept in the browser, in a content-addressed block store, and each day's files are kept read only in */n/dump*.

Programs are JavaScript functions, and they can also be written in C. *jc* and *jl* compile and link C in the page, for *j*, a machine of the system's own that the kernel runs: a C program is preempted, holds a memory no other program can touch, and reaches the system only through Plan 9's system calls. See C.

The first visit shows a boot log made from what the page can learn about the host: the browser, the cores, the memory, the GPU, the screen, the locale, the network, the battery and the storage estimate. Any key skips it. A returning visit goes straight to the login. The probe's results are files in */dev/sys*. Nothing is invented: what a page cannot know is absent, or says so.

## BUILDING

There is nothing to build. The page is *index.html* and the classic scripts it loads from *src/*. ES modules are not used, because Chromium and Firefox refuse to load them from a page opened as a file.

The system can build itself. */sys/src* holds the page and every script it is made from, and its *mkfile* writes one self-contained page with every script inside it:

```
cp -r /sys/src $home/src
cd $home/src
mk
mk download
```

*mk* writes *page.html*, about 780 KB, in a quarter of a second; *mk download* hands it to the browser's downloads as *phosphor.html*. The built page opens alone, even as a file. Reading */sys/src* needs the page served over http (see BUGS). This demonstrates the system building itself; it is not how the shipped page is made.

## INSTALLATION

Copy *index.html* and *src/* to any static web server, such as GitHub Pages, or open *index.html* from disk. *try.sh* serves the current directory on port 8080 with busybox *httpd*, or with Python's *http.server* when busybox is missing.

There is nothing else to install. The only external request is for the VT323 font, which is optional; without it the page falls back to the browser's monospace.

## URL PARAMETERS

```
store=ls    Keep the root file server in localStorage instead of
            IndexedDB.
store=mem   Keep it in memory only; nothing survives a reload.
test        Skip the boot log and start the test hooks on
            window.__t, with a second shell in a hidden window
            of its own.  The test suite uses it.
```

Without *store*, the root is kept in IndexedDB. When IndexedDB is missing or refuses, the page falls back to localStorage and then to memory, and the boot log says why.

## THE NAME SPACE

At boot, init reads */lib/namespace* and runs each line, as Plan 9's *newns* does:

```
mount -ac '#s/boot' /root          the root file server
bind -ac /root /                   after the system image
bind '#c' /dev                     the kernel devices
bind '#d' /fd
bind -c '#e' /env
bind '#p' /proc
bind -c '#s' /srv
mount '#s/dump' /n/dump            yesterday's files
mount '#s/plumb' /mnt/plumb        the plumber
mount '#s/factotum' /mnt/factotum  keys
mount '#s/venti' /mnt/venti        the block store, as files
mount '#s/src' /sys/src            the system's source
bind -a '#U' /dev                  the browser's uploads, downloads, clipboard
bind -a '#A' /dev                  sound
bind -a '#I' /net                  the network
bind -a /rc/bin /bin               rc scripts after the programs
mount -c '#s/ramfs' /tmp           /tmp in memory
```

The window system then mounts each window's files before */dev*, and */lib/profile* binds *$home/bin/rc* after */bin*. *ns* prints a process's name space as commands that rebuild it. `rfork n` gives a process a copy of its name space, so a bind made after it is private:

```
@{rfork n; bind -a /tmp/b /bin; hi}
```

runs *hi* from */tmp/b*, and the shell outside it never sees */tmp/b* in */bin*. `..` is resolved on the cleaned name, as in Plan 9. There is one user, *glenda*. Permissions are checked as in Plan 9, but the boundary that matters is the name space: a program cannot touch what it cannot name.

## THE SHELL

*rc* is Plan 9's shell. Variables hold lists, `$status` is a string that is empty on success, and `` `{cmd} `` substitutes a command's output as a list. It also has `<{cmd}` and `>{cmd}`, here documents, `switch`, `~` patterns, functions, `rfork`, and redirections such as `>[2=1]`. Variables are exported through */env*, and functions as */env/fn#name*. A command started with `&` gets a note group of its own, so an interrupt typed at the window does not kill it.

*sh* exists to run old scripts: it translates a Bourne shell script into *rc* and runs the result.

In the window, Tab completes file names in the shell's own name space and the arrow keys step through */dev/history*. Control-C posts `interrupt` to the window's note group, Control-L clears the window, and Control-D at an empty prompt is end of file. Button 2 runs the selected text, or the word under the pointer. Button 3 sends it to the plumber, so a file name printed by *ls* or *grep* opens in *acme*. When the shell in window 1 exits, the system restarts.

## DEVICES

Kernel devices are file servers named by `#` and a letter, as in Plan 9:

```
#/  root     the system image: /bin, /sys/man, /lib, /rc
#c  cons     console, time, random, null, and sys/ for the host
#d  dup      the open files of the process (/fd)
#e  env      environment variables (/env)
#p  proc     processes (/proc)
#r  random   /dev/random alone
#s  srv      posted channels (/srv)
#t  time     /dev/time alone
#|  pipe     pipes: each attach is a new pipe
#A  audio    sound through WebAudio, in Plan 9's PCM format
#I  ip       the network
#U  browser  uploads, downloads, tabs, the clipboard
```

*/proc/N* has *args*, *ctl*, *fd*, *note*, *noteid*, *notepg*, *ns*, *segment*, *status*, *text*, *trace* and *wait*. There is no kill system call: a process is killed by writing `kill` to its *ctl*. */dev/sys* holds what the boot probe found, one file each: *arch*, *battery*, *browser*, *cores*, *gpu*, *locale*, *mem*, *model*, *net*, *os*, *screen*, *storage*, *touch*, *tz* and *ua*.

*/dev/upload* asks the browser for files and reads as a tar archive of them, and a write to */dev/download* saves a file; *import* and *export* wrap the two. */dev/open* opens a URL in a new browser tab. What the browser forbids fails with a message that says so, such as sound before a key press or the clipboard without permission.

## FILE SERVERS

A file server is anything that answers 9P. Besides the devices, these run as processes posted in */srv*:

```
boot        the root file server, kept in the browser
dump        every snapshot of the root, read only, at /n/dump
ramfs       files in memory; /tmp is one
plumber     message routing by rules, at /mnt/plumb
factotum    keys and authentication, at /mnt/factotum
venti       the block store's archives, at /mnt/venti
src         the system's own source, at /sys/src
rio         the windows' files, at /mnt/wsys
acme        the editor's windows, at /mnt/acme
exportfs    a name space served to another tab or machine
```

Small servers, mostly examples of the kind: *tarfs* and *zipfs* serve an archive, *kvfs* a key and value store, *httpfs* a JSON document, *hellofs* one file, *vacfs* an archive made by *vac*, and *chatfs* a chat. In the page a server is written by subclassing `Srv`, or by describing a tree of files to `Synth`. The paper *doc/fileserver.typ* writes one in 40 lines.

## STORAGE

The root file server keeps its tree in memory and commits changes to a block store in IndexedDB. The store is Venti-like: blocks of 8 KB named by their SHA-256, directories as streams of stat and score entries, and a superblock naming the root, the dump list and the archives, all written in one transaction. A snapshot is taken before the first change of each day, and whenever *snap* is run, and is served at */n/dump/YYYY/MMDD*:

```
cat /n/dump/2026/1126/usr/glenda/notes
yesterday notes
```

Snapshots share blocks with the current tree and with each other, so a snapshot costs only what changed. Unreferenced blocks are collected by mark and sweep, starting from the root, the dump list and the archives.

*vac dir* archives a tree into the same store and prints a score of the form `vac:`*hex*; *vacfs* mounts it read only. Identical files, and a second run over an unchanged tree, store nothing new. *vac* writes through */mnt/venti/write*, and the archives kept are listed in */mnt/venti/roots* until `vac -r` releases them.

Only one tab of an origin saves the root, holding a Web Lock while it is open. A second tab runs in memory and says so, and once the first tab closes it says that a reload will save again. *df* shows the store, and *migrate* moves files from the older formats, which it does once by itself.

## THE NETWORK

*/net* is the network, as far as a browser allows. A conversation is a directory: open *clone*, write a request or `connect` to *ctl*, then read and write *data*. Dial strings are *network!address!service*, translated by */net/cs*.

```
web     HTTP requests made with fetch, without cookies
ws      WebSockets
tab     other tabs of this browser and origin, over BroadcastChannel,
        named A, B, ... and held with Web Locks
pm      windows joined by postMessage: popups and frames this page
        opened, its opener and its parent
rtc     another machine, over a WebRTC data channel
tcp     present, and refuses: a browser has no raw sockets
udp     the same
```

*hget* fetches a URL and *dial* connects standard input and output to a conversation. *exportfs* serves part of a name space in 9P2000, byte for byte, and *srv* and *import* mount one. In two tabs of one browser:

```
tab 1:  exportfs /usr/glenda
tab 2:  srv A; mount /srv/A /n/A; ls /n/A
```

The same works over pm (`echo popup >/net/pm/ctl`, then `pm!w1!9fs`) and over rtc. *rtc -o* on one machine and *rtc* on the other carry the WebRTC introduction through copy and paste of one compressed line each way. `exportfs -R` refuses changes. `exportfs -A` requires that the client's *factotum* hold the same secret, which it proves with *p9hmac*, a challenge and response over HMAC. *listen1* answers calls on an address with a command.

## WINDOWS

The window server is the only code that touches the page. It serves each window's files:

```
cons consctl cursor frame history kbd label mouse
text wctl winid winname wsys/
```

*/dev/cons* reads a line at a time, or a key at a time after `rawon` is written to */dev/consctl*. */dev/frame* is a text grid for full-screen programs, which *vim* draws through. */dev/draw* takes drawing commands as text and shows the picture in the scrollback; *mandelbrot* and *clock* use it. */dev/screen* reads the picture back in Plan 9's image format.

By default the screen is one window. `rio -w` turns it into a desktop of overlapping windows, each with its own scrollback, shell and name space. Button 3 on the background gives rio's menu: New (sweep a rectangle), Resize, Move, Delete, Hide, and the hidden windows to bring back. Alt-` goes to the next window. Each window's *wctl* takes the same operations as text, such as `resize -r 10 10 400 300`, `move`, `hide`, `top` and `delete`, and reading it gives the window's rectangle. `rio -p` draws the same desktop on one canvas, in a Plan 9 bitmap font (*font(6)*), which is made from the page's face and served at */lib/font/vt323/*.

## EDITORS

*acme* fills the window with a column of windows, tag lines of commands over bodies of text, where any text is a command: button 2 executes, button 3 opens a file, plumbs, or searches. Its windows are files at */mnt/acme*, as in Plan 9, so a program can drive it through *ctl*, *addr*, *data*, *body*, *tag* and *event*. *sam* is `sam -d`: structural regular expressions, with commands read from standard input; *ssam* runs a script over files, and acme's *Edit* takes the same commands. *ed* is the line editor, and *vim* (also *vi*) is a small vi. The plumber routes `plumb file:12` to acme's edit port by the rules in *$home/lib/plumbing*, which include those in */lib/plumb*.

## PROGRAMS

```
files       ls lc cat cp mv rm mkdir rmdir touch chmod ln du df find
            file basename dirname pwd tee mtime xd strings cmp
text        grep sed awk sort uniq wc head tail cut paste tr rev fmt
            seq diff patch printf echo read p mc
processes   ps kill slay sleep time env history
name spaces bind mount unmount ns ramfs srv exportfs import listen1
archives    tar tarfs zipfs gzip gunzip vac vacfs
network     hget dial httpfs rtc web
system      date clock uptime uname hostname whoami id free dmesg
            readelf snap yesterday fsreset migrate cpu
editors     acme sam ssam ed vim vi
tools       mk sh jc jl
windows     rio label winwatch clear mandelbrot
help        man lookman help tour fortune
other       chat chatfs kvfs hellofs import export get
```

A program is an async JavaScript function in the system image, which reads as `#!/sys/js` followed by its source, so `cat /bin/ls` shows the code. *chat*, *lc*, *label*, *tour* and *winwatch* are rc scripts in */rc/bin*. *readelf*, *free*, *uname*, *dmesg* and the other programs of the old Linux-like shell are kept and say what they actually read.

The manual is in the system: `man intro`, then `man N intro` for each section. The sections are 1 programs, 2 system calls and the C library, 3 devices, 4 file servers, 5 the protocol, 6 file formats, 7 conventions and 8 daemons. *lookman* searches the manual.

## C

*jc* compiles C into object files for *j* (`objtype=j`), and *jl* links them with the library into a Plan 9 a.out, *j.out* unless `-o` names it:

```
jc hello.c
jl hello.j
./j.out
```

The language is C: the integer types up to `long long` (Plan 9's `vlong`, 64 bits), `float` and `double` (IEEE, as gcc's SSE arithmetic gives them), enums, pointers, arrays, structures and unions (with Plan 9's unnamed members, designated initializers, and bit fields laid out as the i386 compilers lay them out), typedefs, function pointers, K&R definitions, every statement, initializers, compound literals, and structures passed, returned and assigned by value. Wide strings `L"..."` are arrays of `Rune`, as in Plan 9, and `print` shows them with `%S`; floating constants may be hexadecimal (`0x1.8p3`), and every conversion to `float`, of a constant or a `vlong`, rounds once. The preprocessor has `#include`, object-like, function-like and variadic `#define` with `#` and `##`, and `#if`, `#ifdef`, `#elif` and `#else`. Errors read `file:line: message`, and the first one stops the compilation. `jc -S` prints the code, one instruction a line.

j is a stack machine of 32-bit words that the kernel runs (*j(6)*). Each process has its own memory, an ArrayBuffer of 4 KB unmapped at zero, 256 KB of stack, the text (read only), data, bss and a heap that `brk` grows up to 64 MB; every load and store is checked. Exec recognises j's magic number and runs the program in the machine instead of as JavaScript. The machine gives the browser a turn every 8 ms, whatever the program is doing, so a loop that never ends does not stop the page, and Control-C kills it. A system call is one instruction, `SYSCALL n`, with Plan 9's numbers and names: open, create, close, pread, pwrite, seek, stat, fstat, wstat, remove, bind, mount, unmount, chdir, pipe, dup, rfork, exec, await, exits, sleep, alarm, notify, noted, errstr, fd2path and brk. Each is the system call that rc's programs make, on the same name space, devices, */net* and 9P; pointer arguments are checked over their whole length, and an error returns -1 with the Plan 9 error string. Offsets are `vlong`s, and a Dir's length and a qid's path have 64 bits. Notes are delivered between instructions to the handler given to *notify*, with the registers as a `Ureg` that the handler may change before `noted(NCONT)`. A fault, a division by zero or a bad address in a system call is a note too, as in Plan 9; without a handler it kills the process with Plan 9's text, and only that process.

The library is C too, in */sys/src/libc*, with Plan 9's *u.h*, *libc.h*, *bio.h* and *ctype.h* in */sys/include*: *print* and its family (with `%q`, `%r`, `%lld`, and `%f`, `%e` and `%g` correctly rounded), *strtod*, the mathematics of *math(2)*, *malloc*, the *str* and *mem* functions, runes, *atoi* and *strtol*, *qsort*, *dirread*, *wait*, *dial*, `ARGBEGIN`, *sysfatal* and a small Bio. Its pages are in section 2: `man 2 intro`, `man print`, `man bio`. *jl* compiles it the first time it is needed, in a fifth of a second, and keeps it in */j/lib/libc.a* until its sources change.

*/sys/src/cmd* has *cat*, *echo*, *wc*, a small *grep* and a small *ls*, with a mkfile. To build them, change them and install them:

```
mkdir -p $home/src; cp -r /sys/src/cmd $home/src
cd $home/src/cmd
mk install
```

*mk install* copies them into */j/bin*, which */lib/namespace* binds after */bin*, so a program of that name in */bin* comes first. A C program works in a pipe with rc's programs, from another tab over 9P (a binary is a file), and under *cpu*.

The kernel runs j two ways. It interprets each instruction, about 100 million a second, or it translates the binary's text into WebAssembly, two to three times faster. A program starts interpreted, and one that runs past two million instructions is translated in the background and goes on in wasm. `jvm=interp` or `jvm=wasm` in the environment chooses one outright:

```
jvm=interp ./j.out
```

## CPU

*cpu* starts a second kernel in a Web Worker, a thread of its own, and runs *rc* there. As with Plan 9's *cpu*, the terminal exports its name space to the CPU server in 9P, here over a MessageChannel. The worker mounts it on */mnt/term* and binds the terminal's */dev* and */net* over its own, so the remote shell reads and writes the window, works in the home directory, and dials from the page. Its prompt is `cpu%`.

```
cpu -c 'echo $cputype; ls $home'
```

Interrupts and hangups reach the remote processes. A worker that does not acknowledge a note within five seconds is stopped, and `cpu -k` stops every worker. A JavaScript program that never yields, run in the worker, cannot freeze the page; a C program cannot freeze it anywhere (see C). C binaries run in the worker too, and the terminal's */j/bin* is in its */bin*.

## PRIVACY

Nothing leaves the page unless a command the user runs dials out: *hget*, *dial*, *httpfs*, *web*, *srv* and *import* to another tab, or *rtc* with a STUN server. Requests carry no cookies. There is no analytics and no background traffic. The host information of the boot log is read locally and kept in */dev/sys*.

## DIAGNOSTICS

Errors are text, with the same strings as Plan 9 where there is one: `file does not exist`, `permission denied`, `i/o on hungup channel`. A program prints them prefixed with its name, and its exit status is the error string, empty for success. A late script that fails to load is reported on the console and in the kernel's messages, which *dmesg* prints.

A capability the browser forbids fails with a message that names it:

```
% dial tcp!example.com!80
dial: cannot dial: browser does not allow raw tcp
% cpu
cpu: the browser does not start workers from a page opened as a file; serve the page (./try.sh) and open it over http
```

## IMPLEMENTATION

```
 programs: rc, ls, cat, vim, sam, acme, ...         async functions in /bin
 ---------------------------------------------------- system calls on a Proc
 kernel: Proc, Fgrp (fds), Pgrp (mount table), Egrp, Chan, notes
 ---------------------------------------------------- 9P2000 messages
 servers: the devices, rootfs, ramfs, dump, mnt (a 9P client on a byte
          stream), exportfs (a 9P server on one), ...
 ---------------------------------------------------- the window server
 win: the DOM.  It draws the CRT, the scrollback and the frames, and
      turns keys and the mouse into reads of the window's files.
```

A 9P message is a plain object with the 9P2000 field names, such as `{type: 'Twalk', tag, fid, newfid, wname}`, and a file server is any object with a method `rpc(T)` that returns a promise of the reply. An error rejects the promise with a `P9Error` carrying the Plan 9 error string. *src/9p.js* converts the same objects to and from the little-endian, size-prefixed wire form, so a server in the page can be put on a byte stream unchanged, and a byte stream can be mounted.

A `Chan` is a fid on a server together with its qid, name, mode and offset. A process's mount table, its `Pgrp`, is a list of mounts keyed by the qid of the mount point. Walking a name checks the table after every element. A union is an ordered list of chans, and reading a union directory merges its members by name.

A process is an async function `(p) => status`, and the methods of `p` are the system calls: `open`, `read`, `write`, `bind`, `mount`, `rfork`, `exec`, `wait`, `exits`, `setnotify` and the rest (*intro(2)*). Every call is 9P to some server. Processes are cooperative tasks on the page's one thread. Long computations call `p.yield()`, which gives the browser a turn every 8 ms through a MessageChannel, and the interpreters (*rc*, *awk*, *sed*, *sam*) do so. A note posted to a process flushes its outstanding request, and the process's next system call throws the note, unless the process catches it with `setnotify`. The number of processes is capped.

A j process is the same Proc running the machine of *src/vm.js* instead of a function. The interpreter loop is synchronous and returns to its async caller at each `SYSCALL`; the caller awaits the Proc's system call and pushes the result, so a C program waits on any 9P request without the machine knowing. The registers are PC, SP, FP and RV, and the machine's operand stack is its memory stack, so a fork copies one buffer. *src/jwasm.js* translates a text block by block into one WebAssembly function with the same checks, and keeps the registers between calls in the unmapped first page; a system call or a fault leaves the module, and the kernel enters it again. *jc* builds a typed tree of each function and emits j instructions with labels, its intermediate form, which a peephole pass shortens and an assembler encodes.

The page's 43 scripts are classic scripts, each an IIFE adding to one global object, `P9`. The 22 that nothing needs before the first prompt, `P9.LATE` in *src/boot.js*, load just after it. A program started before they arrive waits for them, and the system image takes in what they add. Regular expressions are matched by a Pike VM of the system's own, and SHA-256 is computed in JavaScript, checked against WebCrypto by a test, because WebCrypto is asynchronous and absent outside secure contexts, and a commit must be hashed within one task. Manual pages are template strings registered beside the code they describe and served from */sys/man*.

The CRT is CSS plus a grain layer drawn from eight precomputed tiles at random offsets. At idle the grain is the page's only steady work.

## TESTING

```
test/setup                      once: a virtualenv with Playwright
test/run                        the whole suite, about five minutes
test/run test/test_dist.py      one file
test/run -k vac                 the tests whose names match
```

*test/setup* creates a virtualenv in *~/.cache/phosphor-venv* (or *$PHOSPHOR_VENV*) with Playwright and pytest, and fetches a local copy of the font so that the tests make no external request. The browser is the system Chromium. The tests open the page with `?test`, drive it through `window.__t` and real key presses, and fail on any page error or console error.

The 393 tests:

```
test_kernel.py          name spaces, unions, rfork, notes, pipes, /proc,
                        the devices, 9P on the wire
test_rc.py              the shell
test_regress_*.py       everything the old shell did: boot, persistence,
                        the commands, vim
test_store.py           the block store, the dump, gc, a full quota, a tab
                        killed mid-write, tar, migration, localStorage
test_net.py             /net, cs, web and ws conversations, CORS
                        explained, refusals, httpfs
test_dist.py            exportfs, srv and import between tabs, over pm
                        and over WebRTC, factotum, flushes across the
                        wire, hostile input, a 9P codec of the test's
                        own, chat between tabs
test_tools.py           grep, sed, ed, sam, ssam, awk, mk, the plumber,
                        tarfs, zipfs, kvfs, hellofs
test_acme.py            acme, its files, its mouse and keys, plumbing
test_rio.py             running and plumbing text in the scrollback
test_polish.py          pictures, sound, the clipboard, a degraded
                        browser, the manual, rc fuzzed, the idle cost,
                        and the tour from this file
test_tutorial.py        the tutorials' example sessions, as printed
test_vac.py             vac and vacfs across reload and gc
test_cpu.py             cpu, notes, a loop that never yields, -k
test_desk.py            rio -w and rio -p, by mouse and by wctl; the
                        pixel rio's text read back off the canvas
test_selfhost.py        mk of /sys/src, booting the built page alone
test_cc.py              C: a corpus that must print what gcc -m32 makes
                        of it (test/cc), on both backends; every system
                        call and its errors; hostile pointers and traps;
                        64-bit integers, floating point, bit fields,
                        K&R, compound literals, wide strings;
                        notes, traps caught with a Ureg, Control-C, a
                        fork bomb; 64-bit offsets; mk of the C
                        programs; dial, exportfs and cpu; random bytes
                        to exec and random source to jc
test_perf.py            the budgets
```

The budgets are tests too:

```
first prompt, returning visit     under 300 ms (225 ms)
first prompt, empty store         under 500 ms
ls of 10 000 files                under 150 ms
cat of 5 MB                       under 500 ms
grep -r over 10 000 files         under 2 s
an idle page                      under 5% of a core (2.1%; 2.2% with
                                  rio -w, 2.8% with rio -p)
```

Measured, not asserted: the C library compiles in 0.2 s, a hello world is 18 297 bytes, and the machine runs about 100 million instructions a second interpreted and 110 to 250 million in WebAssembly; a loop of double arithmetic runs at 2 million iterations a second interpreted and 10 million in WebAssembly.

*test/bench.py* prints the same measurements without asserting them. The tests of *cpu*, of */sys/src*, and of pm over http run the page from a local http server that the fixtures start.

## EXAMPLES

Type *tour* for a guided version of this, or paste these lines:

```
cat /dev/time /dev/sysname          # devices are files
ls /dev/sys; cat /dev/sys/cores     # so is the host
cat /proc/$pid/status               # so is this shell
ns | sed 5q                         # its name space, as commands

mkdir -p /tmp/b; echo '#!/bin/rc' >/tmp/b/hi; echo 'echo hi from a union' >>/tmp/b/hi
chmod +x /tmp/b/hi
@{rfork n; bind -a /tmp/b /bin; hi} # /bin is a union; no $PATH
hi                                  # the bind was private: gone

ramfs -S scratch; mkdir -p /n/s; mount -c /srv/scratch /n/s; echo kept >/n/s/x
hget https://example.com/ | sed 3q  # the network (this one dials out)

mandelbrot -w 300                   # windows draw: /dev/draw
acme /usr/glenda                    # middle button runs, right opens
ls /n/dump                          # yesterday's files, read only
```

The last *hi* fails with `file does not exist`, because the bind was made in a copy of the name space.

In a second tab of the same browser:

```
tab 1:  exportfs /usr/glenda
tab 2:  srv A; mount /srv/A /n/A; ls /n/A
```

An archive, mounted:

```
mkdir -p /tmp/t; seq 1 1000 >/tmp/t/n
vac -n demo /tmp/t >/tmp/t.vac
vacfs /tmp/t.vac /n/v; wc -l /n/v/n
```

A chat that is one file server, shared with the tab network:

```
tab 1:  chatfs; exportfs -a tab!*!chat /mnt/chat; chat alice
tab 2:  srv tab!A!chat chat /mnt/chat; chat bob
```

C, compiled, built and run in the page:

```
mkdir -p $home/src; cp -r /sys/src/cmd $home/src; cd $home/src/cmd
mk install
seq 1 1000 | /j/bin/grep 7 | /j/bin/wc -l
man 2 intro
```

Served over http, a CPU server and the system building itself:

```
cpu -c 'echo $cputype; ls $home'
cp -r /sys/src $home/src; cd $home/src; mk download
```

## FILES

```
index.html          the page: styles, then the scripts in order
src/lib.js          names, UTF-8, errors, qids, modes
src/9p.js           the message set, the wire form, Srv and Synth
src/kern.js         processes, chans, name spaces, system calls, notes
src/dev.js          the kernel devices (#/ #c #d #e #p #r #s #t #|)
src/devu.js         #U: uploads, downloads, tabs, the clipboard
src/devip.js        #I: the network, cs, web, ws, tab, pm, rtc
src/devaudio.js     #A: sound
src/store.js        the block store in IndexedDB, localStorage or memory
src/fs.js           the root file server, the dump, ramfs, /mnt/venti
src/mnt.js          the mount driver: a 9P client on a byte stream
src/factotum.js     keys and p9hmac
src/libc.js         helpers for programs: arguments, reading, writing
src/regexp.js       regular expressions (regexp(6)), a Pike VM
src/rc.js           the shell
src/win.js          the window server: the only code that touches the DOM
src/draw.js         /dev/draw and /dev/screen
src/desk.js         rio -w: overlapping windows and rio's menu
src/pix.js          rio -p: the windows in pixels, font(6)
src/plumb.js        the plumber
src/acme.js         acme
src/sam.js          sam and ssam
src/cpuworker.js    the kernel of a cpu worker
src/vm.js           the j machine, its loader and its system calls
src/jwasm.js        j translated into WebAssembly
src/cmd/jc.js       jc and jl: the C compiler, the loader, the objects
src/jlibc.js        the C library, its headers, the C programs, section 2
src/boot.js         boot, /lib/namespace, /sys/src, the test hooks
src/cmd/            the programs, a file per family, each with its
                    manual pages
try.sh              serves the directory on port 8080
test/               the Playwright suite, setup and run
test/cc/            the C corpus, its expected output, and mkout,
                    which makes it with gcc -m32
doc/*.typ           a paper for each abstraction, in typst
doc/Makefile        builds them into PDFs with typst
COPYING             the GNU General Public License, version 3
```

The papers build with `make -C doc`, or one with `make -C doc name.pdf`; the Makefile runs `typst compile --root . doc/name.typ`. They are *kernel*, *namespaces* (a tutorial), *fileserver* (a file server in 40 lines), *storage*, *net*, *tools*, *dist*, *polish*, *stretch*, *cc*, *numbers* and *language*.

## SEE ALSO

Rob Pike, Dave Presotto, Sean Dorward, Bob Flandrena, Ken Thompson, Howard Trickey and Phil Winterbottom, "Plan 9 from Bell Labs"; Rob Pike et al., "The Use of Name Spaces in Plan 9"; intro(1) to intro(8) in the system's own manual.

## BUGS

JavaScript programs are run as cooperative tasks on the page's one thread: one that never yields freezes the page, unless it runs under *cpu*. Only C programs, on the j machine, are preempted.

C on j has no 16-bit strings (`u"..."`), and *print* has no `%a`. The transcendental functions are the browser's, and may differ from another system's in the last bit. Rfork with RFMEM is refused. There is no assembler, no debugger and no *nm*. A translated module is about 24 times the size of its text. There is no */386*: the only architecture is j.

There is one user, *glenda*. Authentication is a reduced *factotum* with one protocol, and it is not a security boundary; its manual page says so.

The draw device is a text protocol (*draw(3)*), not Plan 9's binary one, and there is no `#i`. A full-screen program covers the whole screen, or the whole desktop under `rio -w`, rather than its window. `rio -p` does not draw */dev/draw* pictures or rio's menu on its canvas.

The network is what a page may use: fetch, WebSocket, BroadcastChannel, postMessage and WebRTC. There is no tcp, udp or DNS. A page opened as a file has no origin, so pm posts its messages there with `'*'`. Chromium does not let a page opened as a file start a worker or read its own files, so *cpu* and */sys/src* need the page served over http. The page built from */sys/src* has no *cpu*, because the worker is a separate script.

The root file server is not Fossil, and only one tab of an origin saves it.

*acme* has one column. *awk*, *sed* and *mk* are real but reduced, and *sh* only translates to *rc*. *acme* does not check the syntax of *rc* scripts.

## LICENSE

Copyright (C) 2026 Ivan Gaydardzhiev.

*phosphor* is licensed under the GPL-3.0-only (SPDX-License-Identifier: GPL-3.0-only): the GNU General Public License, version 3, and no later version.
