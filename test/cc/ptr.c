/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

int g[10];
int m[3][4];

void
fill(int *p, int n, int v)
{
	while(n-- > 0)
		*p++ = v++;
}

int
sum(int *p, int n)
{
	int s;

	s = 0;
	while(n-- > 0)
		s += p[n];
	return s;
}

int
main(void)
{
	int a[5], *p, *q, i, j;
	char buf[16], *s;
	int *pp[3];
	int **ppp;

	fill(a, 5, 10);
	print("%d %d\n", a[0], a[4]);
	p = a;
	q = &a[4];
	print("%d %d %d\n", (int)(q - p), *(p+2), p[3]);
	p += 2;
	print("%d %d\n", *p, p[-1]);
	print("%d\n", sum(a, 5));
	for(i = 0; i < 3; i++)
		for(j = 0; j < 4; j++)
			m[i][j] = i*10 + j;
	print("%d %d %d\n", m[1][2], m[2][3], *(*(m+2)+1));
	print("%d %d\n", (int)sizeof m, (int)sizeof m[0]);
	fill(g, 10, 1);
	print("%d\n", sum(g, 10));
	strcpy(buf, "hello");
	s = buf;
	while(*s)
		s++;
	print("%d\n", (int)(s - buf));
	pp[0] = &a[0]; pp[1] = &a[1]; pp[2] = &a[2];
	ppp = pp;
	print("%d %d\n", **ppp, *ppp[2]);
	**ppp = 99;
	print("%d\n", a[0]);
	p = a;
	print("%d\n", *p++);
	print("%d\n", *p);
	print("%d\n", (*p)++);
	print("%d\n", a[1]);
	print("%d\n", p > a);
	print("%d\n", &a[3] - &a[1]);
	exits(0);
	return 0;
}
