/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

#define f(x) (x + 1)
#define g f
#define ap(m, a) m(a)
#define id(x) x

struct B { unsigned x : 3; int y : 5; int z; unsigned w : 7; } bf = { 1, -3, 7, 100 };
struct B bfs[] = { 7, -16, 1, 127, { 0, 15, 2, 0 } };
int m[2][3] = { 1, 2, 3, 4 };
struct A { int a[2]; int b; } as[] = { 1, 2, 3, 4, 5, 6 };
char names[2][4] = { "ab", "cd" };
struct P { int x, y; };
struct L { struct P a, b; } ln = { 1, 2, 3, 4 };
int q[2][2] = { 1, 2, [1] = 3 };
char big[2000];
struct D { int a; short c[3]; struct P p; int z; } ds = { .c[1] = 9, 10, .p.y = 4, 5 };
struct P dp[3] = { [1].y = 6, [2] = { 7 }, [0].x = 8 };
int *mp = &m[1][1];
char *ap = &names[1][1];
int *sp = &ds.c[2];

#if 0x7fffffff + 1 > 0 && !(-1 < 0u) && 0xffffffff + 1 == 0x100000000 && (1 << 40) > 0
#define WIDEIF 1
#else
#define WIDEIF 0
#endif

void
main(void)
{
	struct B lb = { 5, -1, 9, 3 };
	struct A la[2] = { 7, 8, 9, 10 };
	struct L ll = { { 5, 6 }, 7 };
	int lm[][2] = { 1, 2, 3 };
	char *s;
	int e, self, px, py;
	double fr;

	self = 1;
	px = 10;
	py = 20;
#define self self + 1
#define px (4 + py)
#define py (2 * px)
	print("bf %d %d %d %d\n", bf.x, bf.y, bf.z, bf.w);
	print("bfs %d %d %d %d %d %d %d\n", bfs[0].x, bfs[0].y, bfs[0].z, bfs[0].w, bfs[1].y, bfs[1].z, (int)(sizeof bfs / sizeof bfs[0]));
	print("lb %d %d %d %d\n", lb.x, lb.y, lb.z, lb.w);
	print("m %d %d %d %d\n", m[0][2], m[1][0], m[1][1], m[1][2]);
	print("as %d %d %d %d\n", as[0].b, as[1].a[0], as[1].b, (int)(sizeof as / sizeof as[0]));
	print("names %s %s\n", names[0], names[1]);
	print("ln %d %d %d %d\n", ln.a.x, ln.a.y, ln.b.x, ln.b.y);
	print("q %d %d %d %d\n", q[0][0], q[0][1], q[1][0], q[1][1]);
	print("la %d %d %d %d\n", la[0].a[0], la[0].b, la[1].a[0], la[1].b);
	print("ll %d %d %d %d\n", ll.a.x, ll.a.y, ll.b.x, ll.b.y);
	print("lm %d %d %d %d\n", lm[0][1], lm[1][0], lm[1][1], (int)(sizeof lm / sizeof lm[0]));

	print("des %d %d %d %d %d %d %d\n", ds.a, ds.c[0], ds.c[1], ds.c[2], ds.p.x, ds.p.y, ds.z);
	print("dp %d %d %d %d %d %d\n", dp[0].x, dp[0].y, dp[1].x, dp[1].y, dp[2].x, dp[2].y);
	print("addr %d %c %d %d\n", *mp, *ap, *sp, WIDEIF);
	{
		struct D ld = { .p.x = 3, 4, 5, .c[2] = 6 };
		print("ld %d %d %d %d %d %d\n", ld.a, ld.c[1], ld.c[2], ld.p.x, ld.p.y, ld.z);
	}

	print("chars %d %d %d %d %d %d\n", '\377', '\xff', '\200', '\177', 'a', '\0');
	print("sizes %d %d %d %d %d\n", (int)sizeof(2147483647), (int)sizeof(2147483648), (int)sizeof(4294967295), (int)sizeof(0xffffffff), (int)sizeof(2147483648u));
	print("neg %lld %lld\n", (vlong)-2147483648, (vlong)-4294967295);

	print("macros %d %d %d %d %d\n", g(1), ap(f, 2), id(f)(3), self, px);

	print("strtol %ld %ld %ld %ld\n", strtol("99999999999", nil, 10), strtol("-99999999999", nil, 10), strtol("-2147483648", nil, 10), strtol("7fffffff", nil, 16));
	print("strtoul %lld %lld %lld\n", (vlong)strtoul("99999999999", nil, 10), (vlong)strtoul("-1", nil, 10), (vlong)strtoul("4294967295", nil, 0));
	print("strtoll %lld %lld %lld\n", strtoll("9223372036854775808", nil, 10), strtoll("-9223372036854775809", nil, 10), strtoll("-9223372036854775808", nil, 10));
	print("strtoull %llu %llu\n", strtoull("18446744073709551616", nil, 10), strtoull("0xffffffffffffffff", nil, 0));
	s = nil;
	strtol("123456789012345xyz", &s, 10);
	print("end %s\n", s);

	fr = frexp(1e308, &e);
	print("frexp %.17g %d\n", fr, e);
	fr = frexp(5e-324, &e);
	print("frexp %.17g %d\n", fr, e);
	print("ldexp %.17g %.17g %.17g %.17g\n", ldexp(5e-324, 1100), ldexp(1, -1074), ldexp(1.5, -1074), ldexp(1e-300, 1900));
	print("ldexp %d %g %d\n", isInf(ldexp(1, 1024), 1), ldexp(1e308, -2098), isInf(ldexp(-1, 5000), -1));

	print("[%.100d]\n", 7);
	print("[%.90x] [%#.85o] [%-95.90d]\n", 255, 8, -3);
	print("[%#.0o] [%#o] [%.0d]\n", 0, 0, 0);
	print("%d\n", snprint(big, sizeof big, "%.300f", 1e308));
	snprint(big, sizeof big, "%.300f", -1e308);
	print("%.40s %d\n", big + 290, (int)strlen(big));
	print("%d ", snprint(big, sizeof big, "%.1200f", 5e-324));
	print("%s\n", big + 1170);
	print("%d ", snprint(big, sizeof big, "%.1150e", 1.0 / 3));
	print("%s\n", big + 1120);
	print("%d %d %d\n", snprint(big, sizeof big, "%.450f", 0.5), snprint(big, sizeof big, "%#.1200g", 0.1), snprint(big, sizeof big, "%.1200g", 0.1));
	exits(nil);
}
