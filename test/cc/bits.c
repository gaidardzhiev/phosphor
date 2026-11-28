/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

int
popcount(ulong x)
{
	int n;

	for(n = 0; x; x &= x-1)
		n++;
	return n;
}

ulong
rotl(ulong x, int n)
{
	return (x << n) | (x >> (32 - n));
}

ulong
fnv(char *s)
{
	ulong h;

	h = 2166136261u;
	while(*s){
		h ^= (uchar)*s++;
		h *= 16777619;
	}
	return h;
}

int
main(void)
{
	ulong x;
	int i;
	uchar b;

	print("%d %d %d\n", popcount(0), popcount(0xff), popcount(0xffffffff));
	print("%lx %lx\n", rotl(0x80000001, 1), rotl(0x12345678, 8));
	print("%lx %lx\n", fnv("hello"), fnv(""));
	x = 0;
	for(i = 0; i < 32; i += 3)
		x |= 1 << i;
	print("%lx\n", x);
	b = 0xAB;
	print("%x %x %x\n", b >> 4, b & 0xF, (uchar)(b << 4));
	print("%d %d\n", -8 >> 1, -1 >> 31);
	print("%lu\n", (ulong)-1 / 3);
	print("%ld\n", (long)0x80000000 / -1 == (long)0x80000000);
	exits(0);
	return 0;
}
