/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

vlong big[] = {
	(1LL<<60) + (1LL<<36) + 1, (1LL<<60) + (1LL<<36), (1LL<<60) + (1LL<<36) - 1, -((1LL<<60) + (1LL<<36) + 1),
	0x7fffffffffffffffLL, (1LL<<53) + 1, 16777217, -16777217, (1LL<<54) + (1LL<<30) + 1, 0,
};
uvlong ubig[] = { 0xffffffffffffffffULL, 0x8000008000000001ULL, 0x8000008000000000ULL, (1ULL<<63) + (1ULL<<39) + 1 };

float fc[] = {
	1.00000005960464477539062500001f, 1.000000059604644775390625f, 1.0000000596046447753906249f,
	0.1f, 3.4028235e38f, 1.4e-45f, 7.0e-46f, 7.1e-46f, 1e-50f, 16777217.0f, 0.f, 1e10f, 123456789e-30f,
	2.5e-1f, .5f, 1.f, 33554433.0f,
};

#define nelem(x) (sizeof(x)/sizeof((x)[0]))

void
main(void)
{
	int i;
	float f;
	vlong v;
	uvlong w;
	double d;

	for(i = 0; i < nelem(big); i++){
		v = big[i];
		f = v;
		d = (float)v;
		print("v%d %lld %.9g %.9g %.9g\n", i, v, f, d, (float)big[i]);
	}
	for(i = 0; i < nelem(ubig); i++){
		w = ubig[i];
		f = w;
		print("u%d %llu %.9g\n", i, w, f);
	}
	f = (float)((1LL<<60) + (1LL<<36) + 1);
	print("const %.9g %.9g\n", f, (float)0x8000008000000001ULL);
	for(i = 0; i < nelem(fc); i++)
		print("c%d %.9g\n", i, fc[i]);
	f = 0;
	f += (1LL<<60) + (1LL<<36) + 1;
	print("%.9g\n", f);
	exits(nil);
}
