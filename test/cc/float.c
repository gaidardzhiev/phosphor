/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

double
mean(int n, ...)
{
	va_list arg;
	double s;
	int i;

	s = 0;
	va_start(arg, n);
	for(i = 0; i < n; i++)
		s += va_arg(arg, double);
	va_end(arg);
	return s / n;
}

float
half(float f)
{
	return f / 2;
}

double
newton(double x)
{
	double r;
	int i;

	r = x;
	for(i = 0; i < 30; i++)
		r = (r + x/r) / 2;
	return r;
}

struct P
{
	float	x;
	double	y;
	char	c;
};

double table[] = { 0.1, 2.5, -3.75, 1e10, 1.5e-7 };
float ftable[] = { 0.1f, 1.0f/3 };

int
main(void)
{
	double d, e;
	float f, g;
	int i;
	struct P p;
	vlong v;
	char buf[64];

	d = 0.1 + 0.2;
	print("%.17g %g %f %e\n", d, d, d, d);
	f = 0.1f;
	g = f * 3;
	print("%.9g %.9g %.17g\n", f, g, (double)f);
	print("%.3f %.0f %.0f %.0f %.1f\n", 2.0005, 0.5, 1.5, 2.5, 0.25);
	print("%g %g %g %g %g\n", 100000.0, 1000000.0, 0.0001, 0.00001, 123456789.0);
	print("%#g %#.0f %.3e %E %G\n", 1.0, 3.0, 12345.678, 0.000123, 1e-10);
	print("[%10.3f] [%-10.2e] [%+.2f] [% .1f] [%010.4f]\n", 3.14159, 2718.28, 1.5, 2.25, -1.5);
	for(i = 0; i < 5; i++)
		print("%g ", table[i]);
	print("\n");
	print("%.9g %.9g\n", ftable[0], ftable[1]);
	print("%.15g %.15g\n", newton(2.0), sqrt(2.0));
	print("%g %g %g %g\n", floor(-2.5), ceil(-2.5), fabs(-3.25), fmod(7.5, 2));
	print("%g %g %g\n", pow(2, 10), pow(2, 0.5), pow(10, -2));
	print("%.6f\n", mean(4, 1.0, 2.0, 3.5, 4.25));
	print("%.9g\n", half(3.3f));
	d = 7;
	i = d / 2;
	e = 7 / 2;
	print("%d %g %g\n", i, e, d / 2);
	d = -3.99;
	print("%d %d\n", (int)d, (int)-d);
	v = 1e15;
	print("%lld %g\n", v, (double)(v + 1));
	print("%d %d %d %d\n", 0.1 + 0.2 == 0.3, 0.5 + 0.25 == 0.75, d < -3, f > 0.1);
	p.x = 1.25;
	p.y = -2.5;
	p.c = 'z';
	print("%g %g %c %d\n", p.x, p.y, p.c, (int)sizeof p);
	d = 1;
	for(i = 0; i < 10; i++)
		d *= 1.5;
	print("%.10f\n", d);
	f = 1;
	for(i = 0; i < 30; i++)
		f = f * 1.1f;
	print("%.9g\n", f);
	d = 0;
	for(i = 0; i < 1000; i++)
		d += 0.001;
	print("%.17g\n", d);
	print("%g %g\n", atof("3.25e2"), strtod("  -0.125xyz", nil));
	snprint(buf, sizeof buf, "%.2f|%5.1f", 1.005, 9.96);
	print("%s\n", buf);
	d = 1.0;
	d++;
	++d;
	d--;
	print("%g %g\n", d, -d);
	print("%d %d\n", (int)(unsigned char)300.7, (int)(short)-1.5);
	print("%g %g %g\n", 1e300 * 10, 0.0 / 1 , 5e-324);
	print("%.20f\n", 1.0 / 3);
	exits(0);
	return 0;
}
