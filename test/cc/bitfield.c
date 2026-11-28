/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

struct Flags
{
	unsigned	a : 1;
	unsigned	b : 3;
	int		c : 4;
	unsigned	d : 24;
	unsigned	e : 10;
	int		: 0;
	int		f : 5;
};

struct Packed
{
	char	x;
	int	y : 7;
	int	z : 9;
	char	w;
};

struct Hdr
{
	ushort	ver : 4;
	ushort	ihl : 4;
	ushort	tos : 8;
	ushort	len;
};

union U
{
	struct Flags	f;
	uint	w[3];
};

int
main(void)
{
	struct Flags fl;
	struct Packed pk;
	struct Hdr h;
	union U u;
	int i;

	print("%d %d %d\n", (int)sizeof(struct Flags), (int)sizeof(struct Packed), (int)sizeof(struct Hdr));
	memset(&fl, 0, sizeof fl);
	fl.a = 1;
	fl.b = 5;
	fl.c = -3;
	fl.d = 0xabcdef;
	fl.e = 1023;
	fl.f = -16;
	print("%d %d %d %d %d %d\n", fl.a, fl.b, fl.c, fl.d, fl.e, fl.f);
	fl.b = 9;
	fl.c = 7;
	fl.c++;
	print("%d %d\n", fl.b, fl.c);
	fl.e += 2;
	fl.b -= 1;
	print("%d %d\n", fl.e, fl.b);
	memset(&u, 0, sizeof u);
	u.f.a = 1;
	u.f.b = 7;
	u.f.c = -1;
	u.f.d = 1;
	u.f.e = 3;
	u.f.f = 5;
	print("%x %x %x\n", u.w[0], u.w[1], u.w[2]);
	pk.x = 'p';
	pk.y = -64;
	pk.z = 255;
	pk.w = 'q';
	print("%c %d %d %c\n", pk.x, pk.y, pk.z, pk.w);
	h.ver = 4;
	h.ihl = 5;
	h.tos = 0;
	h.len = 1500;
	print("%d %d %d %d %x\n", h.ver, h.ihl, h.tos, h.len, *(ushort*)&h);
	i = fl.b - 5;
	print("%d\n", i);
	for(i = 0; i < 40; i++)
		fl.e = fl.e * 3 + i;
	print("%d\n", fl.e);
	exits(0);
	return 0;
}
