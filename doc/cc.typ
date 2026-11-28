// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[C on the j Machine]
  #v(0.3em)
  _phase 12_
]

= Why a machine

Until now every program was a JavaScript function, run as a cooperative
task on the page's one thread: a loop that never yields freezes the
page, nothing is preempted, and a program can reach anything a script
can. This phase adds programs written in C that are real processes, and
the way to get them is a machine the kernel owns. `jc` compiles C for
_j_, an architecture of this system's own (`objtype=j`), `jl` links it
into a Plan 9 a.out with a new magic number, and exec runs such a file
in an interpreter inside the kernel instead of as a script. Because the
kernel runs the loop, three things come at once: the loop stops every
eight milliseconds whatever the program is doing, which is preemption;
the program's memory is an `ArrayBuffer` of its own in which every
access is checked, which is isolation; and the program meets the system
at one instruction, which is an exact system call boundary.

= The machine

j is a stack machine of 32-bit words, little endian. Its operand stack
is the process's memory stack: frames, arguments and the temporaries of
expressions are in one place, so a fork copies one buffer, a note saves
four registers (PC, SP, FP and RV, the value of the last return), and
code generation is a walk of the expression tree. A process's memory
has 4 KB unmapped at zero, then 256 KB of stack, then the text, read
only, then data, bss and a heap that `brk` grows to 64 MB; all j
processes together are held to 256 MB, which with the kernel's limit on
processes bounds a fork bomb. There are 59 instructions: constants,
loads and stores of bytes, halves and words, the arithmetic and
comparisons in signed and unsigned forms, extensions, relative jumps,
calls, `ENTER` and `RET`, three block operations for structures, and
`SYSCALL`. j(6) is the manual, a.out format included.

The interpreter decodes the text once (each byte offset's immediate,
into an `Int32Array`) and runs a `switch` over opcodes with local
copies of the registers. Its first version ran 57 million instructions
a second: three small arrow functions that reported faults captured
the registers, which V8 then keeps in a heap context. Throwing a plain
object and turning it into the trap in the `catch` made it 99 million.

= System calls

A system call is a function of one instruction, `SYSCALL n`, whose
arguments are its own: `int open(char *f, int m) { return _sys(14); }`,
where `_sys` is how jc spells that instruction. The interpreter returns
from its loop to the async function that called it, which runs Plan 9's
system call `n` on the process's own calls (`open`, `pread`, `bind`,
`rfork` and so on, the same that rc's programs use) and pushes the
result. So a C program can stop at any `await` with no machinery: no
`Atomics`, no promise integration, no rewriting of the program. The
numbers are Plan 9's, from `sys.h`. Every pointer is copied in or out
after a check over its whole length; a bad one kills the process with
`sys: bad address in syscall`, as Plan 9's `validaddr` does, and an
error returns $-1$ with the text that `errstr` and `%r` give. `rfork`
with `RFPROC` copies the memory; `RFMEM` is refused, since j processes
share nothing. Offsets have 32 bits.

= Notes and preemption

The loop runs a process for at most 8 ms, or four million instructions,
then gives the browser a turn. Notes are looked at between two
instructions: without a handler a note kills the process, so Control-C
ends an endless loop; with one, set by `notify`, the registers are
saved, the note's text is pushed and the handler runs, ending with
`noted(NCONT)`, which restores them, or `NDFLT`. A note that arrives
during a system call makes the call fail with `interrupted` and is then
delivered. Faults, division by zero, a bad instruction and the stack
are traps, not notes: they end the process with Plan 9's text, which
also goes to the kernel's messages.

= The compiler

jc is a preprocessor, a parser that types every expression, and a code
generator. The language is C without floating point and without 64-bit
integers: the integer types, enums, pointers, arrays, structures and
unions (with Plan 9's unnamed members and designated initializers),
typedefs, function pointers, every statement, initializers, and
structures passed, returned and assigned by value. The preprocessor has
`#include`, object-like, function-like and variadic macros with `#` and
`##`, and the conditionals. Code generation produces an intermediate
form, a list of j instructions with symbolic labels; a peephole pass
joins a local's address and load into one instruction and a constant
and an addition into another, constant subexpressions are folded, and
the list is encoded into an object file of text, data, bss, symbols and
relocations. Errors read `file:line: message`, the first stops, every
size is bounded, and the output is bytes, never JavaScript.

= The library

The library is C, in `/sys/src/libc` in the system image, with
Plan 9's `u.h`, `libc.h`, `bio.h` and `ctype.h` in `/sys/include`:
`print` and its family with `%q` and `%r`, `malloc` over `sbrk`, the
string and memory functions, runes, `atoi` and `strtol`, `qsort`, Dir
and its conversions, `dirread`, `wait`, `dial` through `/net/cs`,
`ARGBEGIN`, `sysfatal` and a small Bio. Only the system call stubs are
special. `jl` compiles it with jc the first time it is needed, in a
fifth of a second, and keeps it in `/j/lib/libc.a` with a digest of its
sources as the first member, so a change, or damage, makes it again.
`va_list` is Plan 9's: arguments are words on the stack, the first at
the lowest address, which is the calling convention.

= Building in the page

`/sys/src/cmd` has `cat`, `echo`, `wc`, a small `grep` and a tiny `ls`
over `dirread`, with a mkfile in Plan 9's style; `mk install` puts them
in `/j/bin`, which `/lib/namespace` binds after `/bin`. Copying the
sources home, editing one, and running `mk install` remakes that one.
The binaries work in pipes with rc's programs, from another tab over 9P
(a binary is a file), and on the CPU server, whose worker loads the
machine too. Two older bugs turned up on the way: `create` dropped the
execute bits of a new file, and mk did not expand `$O` inside
`${TARG:%=$O.%}`.

= WebAssembly

The second backend translates a binary's text, jc's intermediate form
encoded, into one WebAssembly function over the process's memory, which
is then a `WebAssembly.Memory`: a loop, a `br_table` on the program
counter over every byte of the text, and a block for each basic block
with the interpreter's checks spelled out. The registers live, between
calls, in the unmapped first page, where the program cannot reach
them; a system call, the end of a slice or a fault leave the function
with a code, and the kernel enters it again at the next block, so this
backend too needs no promise integration. It is not `eval`: the
output is a module the browser validates, whose only import is the
process's memory, and it can do nothing the interpreter could not. The
interpreter remains the definition: a program counter the translation
did not foresee is interpreted until a block begins.

The translation runs 230 to 250 million instructions a second on a
tight loop and 110 to 220 million on the corpus, two to three times the
interpreter, but translating a 17 KB text takes some 30 ms. So by
default a program is interpreted, and one that runs past two million
instructions is translated in the background (modules are kept by the
text's digest) and goes on in wasm at its next block; `$jvm` chooses
`interp` or `wasm` outright.

= Tests

A corpus of thirteen programs, from integer arithmetic to structures
returned by value, the preprocessor and `qsort`, must print what
`gcc -m32` makes of them, through a shim of Plan 9's names; each runs
on both backends. Every system call is exercised with its errors, and
twelve hostile programs (bad pointers, huge lengths, a write to the
text, a call into an instruction, division by zero, endless recursion)
must die with the right text on both backends while the system goes
on. An endless loop leaves the page answering until Control-C; notes
reach a handler; a fork bomb peaks at 511 processes and 165 MB and is
gone a second later; a C program reads `/dev/sys/cores` and dials
another tab; mk builds the programs; and random bytes, damaged
binaries and random source go to exec and jc with no page error.

= Cost

Nothing new is on the boot path: the four scripts load after the
prompt. A hello world is 16 822 bytes, since `print` brings the
formatting, the error string and `malloc`.

= Not done

No floating point, no 64-bit integers (a Dir's length and a qid's path
keep 32 bits), no bit fields, K&R definitions, compound literals or
wide strings. A note handler gets no Ureg. There is no assembler, no
debugger and no `nm`. JavaScript programs are still cooperative: only
j programs are preempted. A translated module is about 24 times the
size of its text.
