/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

ulong seed = 1;

int
rnd(void)
{
	seed = seed * 1103515245 + 12345;
	return (seed >> 16) & 0x7fff;
}

int
cmp(void *a, void *b)
{
	return *(int*)a - *(int*)b;
}

typedef struct Pair Pair;
struct Pair { char *k; int v; };

int
pcmp(void *a, void *b)
{
	return strcmp(((Pair*)a)->k, ((Pair*)b)->k);
}

void
isort(int *a, int n)
{
	int i, j, t;

	for(i = 1; i < n; i++){
		t = a[i];
		for(j = i; j > 0 && a[j-1] > t; j--)
			a[j] = a[j-1];
		a[j] = t;
	}
}

int a[2000], b[2000];

int
main(void)
{
	int i, ok;
	ulong h;
	Pair p[5];

	for(i = 0; i < 2000; i++)
		a[i] = b[i] = rnd();
	qsort(a, 2000, sizeof a[0], cmp);
	isort(b, 2000);
	ok = 1;
	h = 0;
	for(i = 0; i < 2000; i++){
		if(a[i] != b[i])
			ok = 0;
		if(i > 0 && a[i] < a[i-1])
			ok = 0;
		h = h*33 + a[i];
	}
	print("%d %d %d %lu\n", ok, a[0], a[1999], h);
	p[0].k = "pear"; p[1].k = "apple"; p[2].k = "fig"; p[3].k = "kiwi"; p[4].k = "date";
	for(i = 0; i < 5; i++)
		p[i].v = i;
	qsort(p, 5, sizeof p[0], pcmp);
	for(i = 0; i < 5; i++)
		print("%s=%d ", p[i].k, p[i].v);
	print("\n");
	exits(0);
	return 0;
}
