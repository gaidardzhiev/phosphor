/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

enum { Red, Green = 5, Blue, Max = Blue * 2 };
typedef struct Op Op;
struct Op
{
	char	*name;
	int	code;
	int	args[3];
};

int	primes[] = { 2, 3, 5, 7, 11, 13 };
char	greeting[] = "hello";
char	*words[] = { "one", "two", "three", nil };
Op	ops[] = {
	{ "add", 1, { 1, 2 } },
	{ "neg", 2, { 9 } },
	{ .name = "nop", .code = 3 },
};
int	sparse[8] = { [2] = 20, [5] = 50, 60 };
int	*pp = &primes[2];
char	*sp = greeting + 1;
int	zero;
struct { int a; char b; } anon = { 7, 'q' };

int
counter(void)
{
	static int n = 10;

	return n++;
}

int
main(void)
{
	int i, local[5] = { 1, 2 };
	char s[10] = "ab";
	Op o = { "loc", 4, { 4, 5, 6 } };

	print("%d %d %d %d\n", Red, Green, Blue, Max);
	print("%d %d\n", (int)(sizeof primes / sizeof primes[0]), primes[5]);
	print("%s %d\n", greeting, (int)sizeof greeting);
	for(i = 0; words[i]; i++)
		print("%s ", words[i]);
	print("\n");
	for(i = 0; i < 3; i++)
		print("%s %d %d %d %d\n", ops[i].name, ops[i].code, ops[i].args[0], ops[i].args[1], ops[i].args[2]);
	for(i = 0; i < 8; i++)
		print("%d ", sparse[i]);
	print("\n");
	print("%d %s %d\n", *pp, sp, zero);
	print("%d %c\n", anon.a, anon.b);
	counter();
	counter();
	print("%d\n", counter());
	print("%d %d %d %d %d\n", local[0], local[1], local[2], local[3], local[4]);
	print("%s %d %d\n", s, s[2], s[9]);
	print("%s %d %d\n", o.name, o.code, o.args[2]);
	exits(0);
	return 0;
}
