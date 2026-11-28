/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

typedef struct Node Node;
struct Node
{
	int	v;
	Node	*next;
};

Node*
push(Node *l, int v)
{
	Node *n;

	n = malloc(sizeof *n);
	if(n == nil)
		exits("malloc");
	n->v = v;
	n->next = l;
	return n;
}

Node*
reverse(Node *l)
{
	Node *r, *n;

	r = nil;
	while(l){
		n = l->next;
		l->next = r;
		r = l;
		l = n;
	}
	return r;
}

int
main(void)
{
	Node *l, *n;
	int i, s, round;
	char *bufs[50];
	char *p;

	l = nil;
	for(i = 0; i < 1000; i++)
		l = push(l, i);
	l = reverse(l);
	s = 0;
	for(n = l; n; n = n->next)
		s += n->v;
	print("%d %d\n", l->v, s);
	while(l){
		n = l->next;
		free(l);
		l = n;
	}
	for(round = 0; round < 20; round++){
		for(i = 0; i < 50; i++){
			bufs[i] = malloc(16 + (i*37 + round) % 500);
			memset(bufs[i], i, 16);
		}
		for(i = 0; i < 50; i += 2)
			free(bufs[i]);
		for(i = 1; i < 50; i += 2){
			if(bufs[i][15] != i)
				print("corrupt %d\n", i);
			free(bufs[i]);
		}
	}
	p = malloc(10);
	strcpy(p, "grow");
	p = realloc(p, 10000);
	strcat(p, "n");
	print("%s\n", p);
	free(p);
	print("ok\n");
	exits(0);
	return 0;
}
