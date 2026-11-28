/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

int
fib(int n)
{
	if(n < 2)
		return n;
	return fib(n-1) + fib(n-2);
}

int
ack(int m, int n)
{
	if(m == 0)
		return n+1;
	if(n == 0)
		return ack(m-1, 1);
	return ack(m-1, ack(m, n-1));
}

int add(int a, int b) { return a+b; }
int mul(int a, int b) { return a*b; }
int sub(int a, int b) { return a-b; }

int (*ops[3])(int, int) = { add, mul, sub };

int
apply(int (*f)(int, int), int a, int b)
{
	return f(a, b);
}

int
sumall(int n, ...)
{
	va_list arg;
	int s;

	s = 0;
	va_start(arg, n);
	while(n-- > 0)
		s += va_arg(arg, int);
	va_end(arg);
	return s;
}

char*
pick(int n, ...)
{
	va_list arg;
	char *s;

	va_start(arg, n);
	s = nil;
	while(n-- >= 0)
		s = va_arg(arg, char*);
	va_end(arg);
	return s;
}

static int counter;

static int
next(void)
{
	return ++counter;
}

void
hanoi(int n, int from, int to, int via, int *moves)
{
	if(n == 0)
		return;
	hanoi(n-1, from, via, to, moves);
	(*moves)++;
	hanoi(n-1, via, to, from, moves);
}

int
main(void)
{
	int i, moves;
	int (*f)(int, int);

	print("%d %d\n", fib(20), ack(2, 3));
	for(i = 0; i < 3; i++)
		print("%d ", ops[i](7, 3));
	print("\n");
	f = mul;
	print("%d %d\n", apply(f, 6, 7), (*f)(2, 3));
	print("%d\n", sumall(5, 1, 2, 3, 4, 5));
	print("%s\n", pick(2, "a", "b", "c"));
	next(); next();
	print("%d\n", next());
	moves = 0;
	hanoi(10, 1, 3, 2, &moves);
	print("%d\n", moves);
	exits(0);
	return 0;
}
