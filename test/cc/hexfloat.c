/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

double t[] = {
	0x1p0, 0x1.8p3, 0x.8p1, 0xAp-2, 0x1.fffffffffffffp1023, 0x1p-1074, 0x1p-1075, 0x1.0000000000001p-1074,
	0x1.00000000000008p0, 0x1.00000000000018p0, 0x1.000000000000081p0, 0X1P+4, 0xff.ffp-8, 0x123456789abcdef0123p-60,
	0x3p-1076,
};
float u[] = { 0x1.000001p0f, 0x1.000003p0f, 0x1.0000011p0f, 0x1p-149f, 0x1p-150f, 0x1.8p-150f, 0x1.fffffep127f };

#define nelem(x) (sizeof(x)/sizeof((x)[0]))

void
main(void)
{
	int i;

	for(i = 0; i < nelem(t); i++)
		print("%d %.17g\n", i, t[i]);
	for(i = 0; i < nelem(u); i++)
		print("f%d %.9g\n", i, u[i]);
	print("%.17g %.17g %.17g\n", 0x1.8p1 * 2, -0x1p-3, 0x1.921fb54442d18p1);
	print("%d %d\n", 0x1p4 == 16.0, (int)0x1.ffp5);
	exits(nil);
}
