/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

#define	N	10
#define	SQ(x)	((x)*(x))
#define	MAX(a, b)	((a) > (b) ? (a) : (b))
#define	STR(x)	#x
#define	XSTR(x)	STR(x)
#define	CAT(a, b)	a##b
#define	SHOW(fmt, ...)	print(fmt "\n", __VA_ARGS__)
#define	LONG	1 + \
		2 + \
		3

#ifdef N
int haveN = 1;
#else
int haveN = 0;
#endif

#if N > 5 && defined(SQ)
int big = 1;
#elif N > 2
int big = 2;
#else
int big = 3;
#endif

#ifndef UNDEFINED
#define UNDEFINED 42
#endif

#if 0
this is not C
#endif

int
main(void)
{
	int CAT(var, 1) = 7;

	print("%d %d %d\n", N, SQ(N+1), MAX(3, N));
	print("%s %s\n", STR(a + b), XSTR(N));
	print("%d\n", var1);
	SHOW("%d %d", 1, 2);
	print("%d %d %d %d\n", haveN, big, UNDEFINED, LONG);
#undef N
#ifdef N
	print("N still defined\n");
#else
	print("N gone\n");
#endif
	exits(0);
	return 0;
}
