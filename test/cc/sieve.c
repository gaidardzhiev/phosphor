/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

char comp[100001];

int
main(void)
{
	int i, j, n, last;

	n = 0;
	last = 0;
	for(i = 2; i <= 100000; i++){
		if(comp[i])
			continue;
		n++;
		last = i;
		for(j = i+i; j <= 100000; j += i)
			comp[j] = 1;
	}
	print("%d primes up to 100000, the last %d\n", n, last);
	exits(0);
	return 0;
}
