/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

typedef struct Point Point;
struct Point
{
	int	x;
	int	y;
};

typedef struct Rect Rect;
struct Rect
{
	Point	min;
	Point	max;
};

typedef struct Mixed Mixed;
struct Mixed
{
	char	c;
	int	i;
	short	s;
	char	name[5];
};

union U
{
	int	i;
	uchar	b[4];
	short	s;
};

Point
pt(int x, int y)
{
	Point p;

	p.x = x;
	p.y = y;
	return p;
}

Point
addpt(Point a, Point b)
{
	a.x += b.x;
	a.y += b.y;
	return a;
}

int
area(Rect r)
{
	return (r.max.x - r.min.x) * (r.max.y - r.min.y);
}

void
grow(Rect *r, int n)
{
	r->min.x -= n;
	r->min.y -= n;
	r->max.x += n;
	r->max.y += n;
}

struct List
{
	int	v;
	struct List *next;
};

int
main(void)
{
	Point p, q;
	Rect r;
	Mixed m;
	union U u;
	struct List l[4], *lp;
	int i;
	Point ps[3];

	p = pt(3, 4);
	q = addpt(p, pt(10, 20));
	print("%d %d %d %d\n", p.x, p.y, q.x, q.y);
	r.min = p;
	r.max = q;
	print("%d\n", area(r));
	grow(&r, 1);
	print("%d %d %d %d %d\n", r.min.x, r.min.y, r.max.x, r.max.y, area(r));
	print("%d %d %d\n", (int)sizeof(Point), (int)sizeof(Rect), (int)sizeof(Mixed));
	m.c = 'x'; m.i = 1000; m.s = -3;
	strcpy(m.name, "abcd");
	print("%c %d %d %s\n", m.c, m.i, m.s, m.name);
	u.i = 0x01020304;
	print("%d %d %d\n", u.b[0], u.b[3], u.s);
	print("%d\n", (int)sizeof(union U));
	for(i = 0; i < 4; i++){
		l[i].v = i*i;
		l[i].next = i < 3 ? &l[i+1] : nil;
	}
	for(lp = l; lp; lp = lp->next)
		print("%d ", lp->v);
	print("\n");
	for(i = 0; i < 3; i++)
		ps[i] = pt(i, -i);
	q = ps[2];
	print("%d %d\n", q.x, q.y);
	print("%d\n", addpt(ps[1], ps[2]).y);
	exits(0);
	return 0;
}
