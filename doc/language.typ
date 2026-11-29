// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[Finishing the Language]
  #v(0.3em)
  _phase 14_
]

= What was left

Phase 13 ended with a list: no K&R definitions, no compound literals,
no wide strings, no hexadecimal floating constants, and a `vlong` that
became a `float` by two roundings. This phase closes the list, and one
more item found on the way: a decimal constant with the suffix `f` was
rounded twice too. None of it needed the machine to change but for two
instructions; it is the compiler that grew.

= K&R definitions

A definition `int f(a, b) char *a; { ... }` is parsed as Plan 9's
compilers parse it: the declarator gives a list of names, the
declarations before the body give their types, and a name left out is
an `int`. Such a definition has no prototype, so a caller promotes its
arguments, `char` and `short` to `int` and `float` to `double`, and
checks neither their number nor their types. Nothing new was needed in
the callee. On j every argument has a word, or two for an eight-byte
value, and the machine is little endian, so a `char` parameter read
from its slot is the low byte of the promoted `int`; a `float`
parameter already arrived as a `double` and was made a float again in
its slot, which is how prototyped functions have done it since phase
13. So a K&R function keeps its declared types and the layout is the
one a prototype gives.

The decision is what to do when a prototype comes first. gcc warns,
and goes on. jc requires the definition to agree with it after
promotion: the same number of parameters, no `...`, the same return
type, and each parameter's type, promoted, the prototype's promoted.
A disagreement is an error at the definition, and calls go on being
checked against the prototype. A list of names anywhere but in a
definition, a name declared twice or not in the list, a storage class
on a parameter and an initializer are errors, each with its line.

= Compound literals

`(struct Pt){1, 2}` and `(int[]){1, 2, 3}` reuse the initializers: the
braced list is parsed as any declaration's is, flattened over the type
(an array without a size takes it from the list), and given a home.
Inside a function the home is a slot of the frame that belongs to that
literal, and the expression is a new node that, when it is generated,
writes the initializer there and then is that variable: an lvalue, so
`&(Pt){5, 6}` is the slot's address, and `.y` and `[1]` apply to it.
The initializing code is emitted where the expression is evaluated, so
a literal in a loop is made again on each pass, as C says. At file
scope the home is static data with a local name, so its address is a
constant and `int *primes = (int[]){2, 3, 5}` is an ordinary
relocation. The slot is not shared with other blocks; a function with
many literals has a larger frame, which the limit on frames bounds.

= Wide strings

The choice that cannot be taken back, because it is in every object
that uses one, is the type of `L"..."`. gcc with `-m32` makes it an
array of `long`. jc makes it an array of `Rune`, 32 bits and unsigned,
which is what `u.h` calls a character and what Plan 9's compilers have
given wide strings since runes became 32 bits; `L'x'` is a `Rune` too,
and `print`'s new `%S` prints a `Rune*`. The source is UTF-8 and is
decoded when the string is read; `\u` and `\U` name a code point (in
a narrow string they become its UTF-8), `\x` may give any 32-bit value
in a wide string, and a narrow string beside a wide one becomes wide.
`U"..."` is the same as `L"..."`, since C11's `char32_t` is exactly a
`Rune`; `u8"..."` is UTF-8; `u"..."`, 16 bits, is refused, since nothing
in the system has 16-bit characters. A wide literal is aligned to 4 and
ends in four zero bytes.

The cost of the choice is portability to gcc: gcc refuses to initialize
a `Rune` array from its `long` string. The corpus program therefore
uses `Rune` pointers, which gcc accepts with a warning, and prints
code points as numbers; `Rune` arrays and `%S` are tested on jc alone.

= Rounding once

A `vlong` becomes a `float` through two new instructions, `V2F` and
`UV2F`, that round the 64-bit integer to float precision directly; the
old sequence, `V2D` then `FROUND`, rounds at 53 bits and again at 24,
and the second rounding can see a tie the first one made:
$2^60 + 2^36 + 1$ is just above half way between two floats, but at 53
bits it is $2^60 + 2^36$, exactly half way, and goes down to $2^60$.
The WebAssembly translation has `f32.convert_i64_s` and `_u`, which
round once, followed by a promotion; the interpreter has a function
that rounds a binary value $m dot 2^e$, given as a `BigInt` and an
exponent, to float or double precision with ties to even, subnormals
and overflow included. The compiler folds constants with the same
function.

That function is also how floating constants are read. A hexadecimal
constant, `0x1.8p3`, is such a value already: its digits are $m$ and
its exponent, less four for each digit after the point, is $e$, so it
is converted exactly and once, to `float` with the suffix `f` and to
`double` without. A decimal constant with `f` was `Math.fround` of the
nearest double, which rounds twice; it is now divided exactly, with
`BigInt`s, to more bits than a float has plus a sticky bit, and rounded
once. Decimal constants without `f` are still the browser's `Number`,
which is correctly rounded.

= Tests

Five programs join the corpus and must print what `gcc -m32` makes of
them, on both backends: K&R definitions with promotions, structures
and function pointers, mixed with prototypes; compound literals passed
by value and by address, subscripted, at file scope and in a loop;
hexadecimal constants down to the subnormals; `vlong`s and `uvlong`s
chosen so that rounding twice gives another float, and decimal `f`
constants on the edge of a tie; and wide strings as code points. gcc 14
and later refuse a K&R parameter whose type is left out, so `mkout`
now passes `-Wno-error=implicit-int`. Thirteen compile errors are new,
and the phase 13 error for hexadecimal constants is gone. A jc-only
test prints `Rune` arrays with `%S`, its width and precision included.

= Cost

No script was added and none is on the boot path. `print` carries
`%S`, so a hello world is 18 760 bytes, from 18 297.

= Not done

16-bit strings, `u8` character constants and `%a` in `print`. Decimal
constants without the suffix `f` go through the browser's `Number`,
which is correct but not jc's own code. The transcendental functions
may still differ from another system's in the last bit.
