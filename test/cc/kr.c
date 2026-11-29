/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

struct P { int x, y; };

int proto(int, char*);
double half();
long sum();

int
add(a, b)
int a, b;
{
	return a + b;
}

int
proto(n, s)
	char *s;
{
	return n + strlen(s);
}

double
half(x)
	float x;
{
	return x / 2;
}

int
narrow(c, s, f)
	char c;
	short s;
	float f;
{
	return c + s + (int)(f * 4);
}

long
sum(n, p, q)
	struct P q;
	int *p;
{
	int i;
	long t;

	t = q.x * 1000 + q.y;
	for(i = 0; i < n; i++)
		t += p[i];
	return t;
}

int
apply(f, v)
	int (*f)();
{
	return f(v, v);
}

void
main(void)
{
	struct P q;
	int a[3];
	char ch;

	q.x = 3; q.y = 4;
	a[0] = 10; a[1] = 20; a[2] = 30;
	ch = 'A';
	print("%d %d\n", add(2, 3), proto(4, "hello"));
	print("%.3f %.3f\n", half(3.0), half(2.5f));
	print("%d\n", narrow(ch, 300, 1.5));
	print("%ld\n", sum(3, a, q));
	print("%d\n", apply(add, 21));
	exits(nil);
}
