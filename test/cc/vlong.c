/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

vlong
fact(int n)
{
	return n <= 1 ? 1 : n * fact(n-1);
}

uvlong
fib(int n)
{
	uvlong a, b, t;
	int i;

	a = 0;
	b = 1;
	for(i = 0; i < n; i++){
		t = a + b;
		a = b;
		b = t;
	}
	return a;
}

vlong
sum(int n, ...)
{
	va_list arg;
	vlong s;

	s = 0;
	va_start(arg, n);
	while(n-- > 0)
		s += va_arg(arg, vlong);
	va_end(arg);
	return s;
}

struct Big
{
	char	c;
	vlong	v;
	int	i;
};

vlong big[3] = { 1LL << 40, -5, 0x123456789abcdefLL };

int
main(void)
{
	vlong a, b;
	uvlong u, v;
	int i;
	struct Big s;
	long l;

	print("%lld %lld\n", fact(20), fact(21));
	print("%llu %llx\n", fib(90), fib(93));
	a = 1234567890123LL;
	b = -987654321;
	print("%lld %lld %lld %lld %lld\n", a+b, a-b, a*b, a/b, a%b);
	print("%lld %lld\n", -a/7, -a%7);
	u = 0xffffffffffffffffULL;
	v = 3;
	print("%llu %llu %llx %llx\n", u/v, u%v, u>>4, u<<60);
	print("%lld %lld\n", a >> 3, (-a) >> 3);
	print("%llx %llx %llx\n", a & 0xff00ff00ffLL, a | 1, a ^ -1);
	print("%d %d %d %d\n", a > b, a < b, u > (uvlong)a, (vlong)u < 0);
	i = -7;
	a = i;
	u = (unsigned)i;
	print("%lld %llu\n", a, u);
	a = 0x123456789LL;
	i = a;
	l = a >> 32;
	print("%d %ld\n", i, l);
	print("%lld\n", sum(3, 1LL << 33, (vlong)-1, 7LL));
	print("%d %d\n", (int)sizeof(vlong), (int)sizeof(struct Big));
	s.c = 'x';
	s.v = -1LL << 50;
	s.i = 9;
	print("%c %lld %d\n", s.c, s.v, s.i);
	for(i = 0; i < 3; i++)
		print("%lld ", big[i]);
	print("\n");
	a = 1;
	for(i = 0; i < 70; i += 7)
		print("%lld ", a << i);
	print("\n");
	a = 10;
	a += 5; a *= 1000000000; a -= 1; a /= 3; a %= 1000000007; a <<= 2; a |= 3; a ^= 0x55;
	print("%lld\n", a);
	a = 5;
	b = a++;
	print("%lld %lld", b, a);
	b = ++a;
	print(" %lld %lld\n", b, a);
	switch(1LL << 35){
	case 1LL << 35:
		print("big case\n");
		break;
	default:
		print("default\n");
	}
	print("%lld %llu\n", strtoll("-9000000000000", nil, 10), strtoull("0xffffffffff", nil, 0));
	print("%20lld|%-20lld|%020lld\n", a, a, -a);
	exits(0);
	return 0;
}
