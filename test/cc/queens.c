/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

int col[8], d1[15], d2[15];
int count;

void
place(int r)
{
	int c;

	if(r == 8){
		count++;
		return;
	}
	for(c = 0; c < 8; c++){
		if(col[c] || d1[r+c] || d2[r-c+7])
			continue;
		col[c] = d1[r+c] = d2[r-c+7] = 1;
		place(r+1);
		col[c] = d1[r+c] = d2[r-c+7] = 0;
	}
}

int
main(void)
{
	place(0);
	print("%d\n", count);
	exits(0);
	return 0;
}
