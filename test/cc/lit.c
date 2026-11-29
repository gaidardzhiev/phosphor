/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

typedef struct Pt Pt;
struct Pt { int x, y; };
typedef struct Box Box;
struct Box { Pt min, max; char name[8]; };

int *primes = (int[]){ 2, 3, 5, 7, 11 };
Pt *origin = &(Pt){ 0, 0 };
char *greet = (char[]){ "hi there" };

int
area(Box b)
{
	return (b.max.x - b.min.x) * (b.max.y - b.min.y);
}

Pt
add(Pt a, Pt b)
{
	return (Pt){ a.x + b.x, a.y + b.y };
}

int
sum(int *a, int n)
{
	int i, t;

	t = 0;
	for(i = 0; i < n; i++)
		t += a[i];
	return t;
}

void
move(Pt *p, int dx)
{
	p->x += dx;
}

void
main(void)
{
	int i, n;
	Pt p, *q;
	Box b;
	double *dp;

	p = add((Pt){ 1, 2 }, (Pt){ .y = 10, .x = 20 });
	print("%d %d\n", p.x, p.y);
	print("%d\n", area((Box){ { 1, 1 }, { 4, 5 }, "box" }));
	print("%d %d\n", sum((int[]){ 1, 2, 3, 4 }, 4), sum((int[5]){ [2] = 7, 8 }, 5));
	print("%d %d %s\n", primes[4], origin->x, greet);
	q = &(Pt){ 5, 6 };
	move(q, 10);
	print("%d %d\n", q->x, q->y);
	print("%d\n", (Pt){ 3, 4 }.y);
	print("%d\n", (int[]){ 9, 8, 7 }[1]);
	print("%d %d\n", (int)sizeof (int[]){ 1, 2, 3 }, (int)sizeof (Box){ 0 });
	n = 0;
	for(i = 0; i < 3; i++){
		q = &(Pt){ i, i * i };
		n += q->x + q->y;
		q->x = 100;
	}
	print("%d\n", n);
	b = (Box){ .name = "named", .max = { 2, 3 } };
	print("%s %d %d %d\n", b.name, b.min.x, b.max.x, area(b));
	dp = (double[]){ 1.5, 2.25 };
	print("%.2f %d\n", dp[0] + dp[1], (int){ 42 });
	print("%s\n", (char*){ "pointer" });
	exits(nil);
}
