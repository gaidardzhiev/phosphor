// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[Tools, Editors and the Plumber]
  #v(0.3em)
  _phase 8_
]

= Regular expressions

Every tool that matches text uses one engine. A pattern in the syntax of
regexp(6) compiles to a small program for a Pike VM, which runs every
alternative in step over the text. Matching therefore takes time
proportional to the text times the pattern, whatever the pattern: the
classic `(a*)*b`, which makes a backtracking matcher take exponential
time, runs over 100 000 characters in 35 ms. A JavaScript program cannot
be preempted, so a matcher that can run away would freeze the whole
system; this is why the engine is our own rather than the browser's.
Matches are leftmost-longest as in Plan 9, submatches feed `\1` to `\9`,
braces are ordinary characters, and a negated class never matches a
newline. The engine was checked against an independent oracle on twenty
thousand random patterns.

= The stream tools

`sed` reads lazily, one line ahead for `$`, and has addresses, ranges,
substitution with numbered and global flags, the hold space, branches and
files. `ed` reads its commands from standard input, so it composes with
pipes as it always has; `g` marks lines by identity, so commands that move
lines behave. `awk` is interpreted by a lexer, parser and tree walker of
its own: there is no `eval` anywhere in the system. It has fields, ranges,
associative arrays, user functions, `getline` in its forms, output to
files and pipes, and the strnum rule by which input that looks numeric
compares as a number. Its C-style formatter, which also serves `printf`,
gets `%e` and `%g` right. Loops yield to the system, so an infinite awk
program can be killed. `diff` uses Myers' algorithm, checked for minimal
output against a dynamic-programming solution.

= sam

Sam's command language (addresses over characters, `x`, `y`, `g`, `v`,
`s`, `c`, `a`, `i`, `d`, `m`, `t`, groups, pipes through rc) is one
engine used by `sam` (as `sam -d`, commands on standard input), by
`ssam` for streams, and by acme's `Edit`. As in sam, the changes of a
command are collected against the text as it was and applied, in order,
when the command ends; overlapping changes are an error. Inside `g` and
`v` the ends of dot match `^` and `$`, so `x/[a-z]+/ g/^the$/` selects
whole words.

= mk

`mk` reads assignments, includes, rules with attributes and metarules
with `%` and `&`, decides what is out of date from file times, and runs
recipes with `rc -e` in a child whose environment holds the mkfile's
variables and `target`, `prereq`, `newprereq` and `stem`. Recipes are
echoed with variables expanded, as Plan 9's mk does.

= The plumber

The plumber is a file server started at boot and mounted on
`/mnt/plumb`. A message written to `send` (in Plan 9's text format) is
matched against rule sets, the first match decides, and the message goes
to every reader of a port or starts a command. The rules come from
`$home/lib/plumbing`, which is read again whenever it changes, so editing
the file is enough; a broken file is reported and the old rules are kept.
File names with `:12` or `:/regexp/` go to the `edit` port; URLs open in a
browser tab through `/dev/open`, which the browser allows only just after
a click or key press.

= acme

Acme draws on `/dev/frame`, reads keys from `/dev/cons` and buttons from
`/dev/mouse`, and serves its windows at `/mnt/acme` with the real acme's
files: `index`, `new`, and per window `addr`, `body`, `ctl`, `data`,
`xdata`, `errors`, `event` and `tag`. Button 2 executes, button 3 looks
(opens the file at its address, or plumbs, or searches), and `^E` and
`^L` do the same from the keyboard, with `Esc` to select what was just
typed. Text in any window is a command: built-ins such as `Put` and
`Edit`, or anything for rc, run in the window's directory with its
output in `+Errors`.

The deliverable of this phase is a test: a small project with a mkfile
is opened in acme; `mk` typed in a tag and executed builds it; an rc
script, also run from acme, renames a function in every source file
by writing to `/mnt/acme/new/ctl`, `addr`, `data` and `ctl`; and `mk`
again rebuilds it. The window system got what this needed: the frame
file reports cell sizes, the mouse reports Plan 9 button numbers and the
wheel, and the browser's own uses of the buttons are suppressed while a
program reads them. The terminal gained the same buttons in its
scrollback: button 2 runs text, button 3 plumbs it.

= Small file servers

`tarfs` and `zipfs` mount archives (zip inflated with the browser's
`DecompressionStream`), `kvfs` keeps keys and values in IndexedDB, and
`hellofs` is the forty-line example of the tutorial _A File Server in 40
Lines_, whose code is included from the source when the paper is
compiled. _Namespaces by Example_ is the other tutorial; the sessions in
both are run by the test suite exactly as printed.

= Not done

acme has one column and no mouse chords; the plumber's started commands
run in the boot name space without a window; awk has no `{n,m}`
intervals; mk runs recipes one at a time; `patch` and the `sh`
compatibility shell are not written yet; `srv`, which dials and posts a
connection, waits for 9P over the network in the next phase.
