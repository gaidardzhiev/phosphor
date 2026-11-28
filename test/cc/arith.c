/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

int
main(void)
{
	int a, b, i;
	unsigned u, v;
	char c;
	uchar uc;
	short s;
	ushort us;
	long l;

	a = 17; b = -5;
	print("%d %d %d %d %d\n", a+b, a-b, a*b, a/b, a%b);
	print("%d %d\n", -17/5, -17%5);
	u = 0xfffffff0; v = 7;
	print("%u %u %u %u\n", u/v, u%v, u+v, v-u);
	print("%x %x %x\n", u >> 4, (int)u >> 4, u << 3);
	a = 0x7fffffff;
	print("%d\n", a+1);
	c = 200; uc = 200; s = 40000; us = 40000;
	print("%d %d %d %d\n", c, uc, s, us);
	c = 127; c++;
	print("%d\n", c);
	l = 100000; l = l * l;
	print("%ld\n", l);
	print("%d %d %d %d\n", 3 < 5, -1 < 1, (unsigned)-1 < 1u, 5 >= 5);
	print("%d %d %d\n", ~0, !5, !0);
	print("%d %d %d\n", 6 & 3, 6 | 3, 6 ^ 3);
	b = 0;
	for(i = 0; i < 40; i++)
		b = b*31 + i;
	print("%d\n", b);
	u = 1;
	for(i = 0; i < 31; i++)
		u <<= 1;
	print("%u %d\n", u, (int)u);
	a = -1;
	print("%x %x\n", a >> 28, (unsigned)a >> 28);
	print("%d %d\n", (char)0x1ff, (uchar)0x1ff);
	print("%d %d\n", (short)0x18000, (ushort)0x18000);
	a = 10;
	a += 5; a -= 2; a *= 3; a /= 2; a %= 7; a <<= 3; a >>= 1; a |= 1; a &= 13; a ^= 6;
	print("%d\n", a);
	a = 5;
	b = a++;
	b += ++a;
	print("%d %d\n", a, b);
	exits(0);
	return 0;
}
