/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

int calls;

int
t(int v)
{
	calls++;
	return v;
}

char*
name(int n)
{
	switch(n){
	case 0:
		return "zero";
	case 1:
	case 2:
		return "small";
	case -1:
		return "minus";
	case 'a':
		return "letter";
	default:
		return "big";
	}
}

int
main(void)
{
	int i, j, n, s;

	for(i = -1; i < 4; i++)
		print("%s ", name(i));
	print("%s\n", name('a'));
	s = 0;
	for(i = 0; i < 10; i++){
		if(i == 3)
			continue;
		if(i == 8)
			break;
		s += i;
	}
	print("%d\n", s);
	n = 0;
	i = 0;
	do{
		n += i;
		i++;
	}while(i < 5);
	print("%d\n", n);
	n = 0;
	for(i = 0; i < 5; i++)
		for(j = 0; j < 5; j++){
			if(j > i)
				break;
			n++;
		}
	print("%d\n", n);
	i = 0;
again:
	i++;
	if(i < 7)
		goto again;
	print("%d\n", i);
	calls = 0;
	n = t(0) && t(1);
	n += t(1) || t(1);
	n += t(1) && t(2);
	print("%d %d\n", n, calls);
	n = 5;
	s = n > 3 ? n > 4 ? 2 : 1 : 0;
	print("%d\n", s);
	s = (n++, n++, n);
	print("%d\n", s);
	s = 0;
	switch(3){
	case 3:
		s += 3;
	case 4:
		s += 4;
		break;
	case 5:
		s += 5;
	}
	print("%d\n", s);
	i = 0;
	while(1){
		if(++i > 100)
			break;
	}
	print("%d\n", i);
	exits(0);
	return 0;
}
