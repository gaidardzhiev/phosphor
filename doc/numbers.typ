// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[Finishing C]
  #v(0.3em)
  _phase 13_
]

= What was missing

Phase 12 gave the system C without floating point, without 64-bit
integers and without bit fields, and a note handler that saw no
registers. The first two gaps reached beyond the compiler: a file's
length and an offset had 32 bits, so Dir and `seek` were not Plan 9's.
This phase closes all four.

= Eight bytes on a stack of words

j is a stack machine of 32-bit words whose operand stack is the
process's memory stack. An eight-byte value, a `vlong` or a `double`,
takes two words there, the low one at the lower address, so that its
layout on the stack is its layout in memory: loading one is a copy of
eight bytes, and a `double` and a `vlong` are moved by the same `LD8`,
`ST8`, `DUP8` and `POP8`. Twenty-nine instructions do 64-bit arithmetic,
shifts, comparisons and the conversions to and from words; the return
register gains a high half, `RV2`, for `RET8` and `RESULT8`. The
interpreter computes them with `BigInt` through a `DataView`; the
WebAssembly translation has `i64` and `f64` natively. Eight-byte types
are aligned to 4 in structures, as on the i386, so that layouts match
gcc's `-m32`.

= A float is a double

The machine has no float arithmetic. A float lives on the stack as a
double, and float arithmetic is double arithmetic followed by `FROUND`,
rounding to float precision. This is exact: for addition, subtraction,
multiplication, division and square root, double has more than twice
float's precision plus two bits, so rounding the double result gives
the correctly rounded float result. Only loading (`LDF`) and storing
(`STF`) know the four-byte format. A float argument travels as a
double, and the function makes it a float again in its own slot, so
`&x` of a float parameter is a `float*`. Conversions from double
truncate and saturate at the limits, NaN giving 0, which is what
WebAssembly's `trunc_sat` does, so the two backends agree even where C
leaves the result undefined.

= Text and mathematics

Printing a double correctly is a bignum problem, and so is reading one.
Rather than a bignum library in C, the machine has numeric helpers:
`FCALL n` is called like `SYSCALL n`, with the arguments of the function
it sits in, but runs synchronously and touches no file. `dtoa` formats
`%f`, `%e` and `%g` from the exact binary value with `BigInt`
arithmetic, rounding ties to even, which is what glibc does;
`strtod` is the browser's `Number`, which is correctly rounded; `sqrt`,
`floor`, `ceil`, `fabs` and `fmod` are exact, and the transcendental
functions are `Math`'s. The library's `print` gains `%lld` and the
floating conversions, and libc gains `strtoll`, `atof`, `modf`, and
Plan 9's `NaN`, `Inf`, `isNaN` and `isInf`.

= Bit fields

Fields are laid out as the i386 compilers do: in a unit the size of the
field's type, from the low bit, never across the unit's boundary; a
width of zero closes the unit; named fields give the structure their
type's alignment. A field is read by loading its unit and shifting
(arithmetically for a signed field), and written by reading the unit,
masking and storing it, through a local that holds the unit's address
so that the expression naming it is evaluated once. An unsigned field
narrower than 32 bits has type `int` in expressions, as C's promotions
say.

= Notes with registers

A note handler now gets a Ureg: the registers (pc, sp, fp, rv, rv2) are
pushed below the note's text, and `noted(NCONT)` loads them back from
memory, so a handler may change them and go on elsewhere. Traps became
notes, as in Plan 9: a division by zero delivers `sys: trap: divide
error pc=...` to the handler with the faulting pc in the Ureg; without
a handler, or inside one, a trap still ends the process.

= 64-bit offsets

`seek`, `pread` and `pwrite` take `vlong` offsets, which the kernel
reads from the stack as eight bytes, and `seek` returns one; a Dir's
length and a qid's path have their 64 bits. `ls -l` prints the length
with `%lld`.

= Tests

Three new corpus programs, of 64-bit arithmetic, floating point and bit
fields, must print what `gcc -m32 -msse2 -mfpmath=sse` makes of them,
on both backends: SSE, because the x87 computes floats in extended
precision. Writing them showed two lines that evaluated an increment,
or a call and its output buffer, as arguments of one call, which C
leaves unordered; the corpus sequences them. Other tests catch a
division by zero in a handler and recover through the Ureg, seek to
$2^33$, read a Dir's 64-bit length, and check the mathematics and the
printing of infinities and NaN.

= Cost

A loop of double arithmetic runs at 2 million iterations a second
interpreted and 10 million in WebAssembly; a loop of `vlong`
arithmetic at 3 million and 14 million. A hello world is 18 297 bytes,
since `print` now carries the floating conversions.

= Not done

K&R definitions, compound literals, wide strings and hexadecimal
floating constants. A `vlong` converted to `float` rounds twice,
through `double`. The transcendental functions may differ from another
system's in the last bit.
