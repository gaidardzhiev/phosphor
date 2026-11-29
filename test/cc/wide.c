/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

Rune *gp = L"glöbal \U0001F600";

int
rlen(Rune *s)
{
	int n;

	for(n = 0; s[n]; n++)
		;
	return n;
}

void
dump(Rune *s)
{
	int i;

	for(i = 0; s[i]; i++)
		print("%d ", s[i]);
	print("\n");
}

void
main(void)
{
	Rune *p;
	int c;

	p = L"héllo, 世界";
	print("%d %d\n", rlen(gp), rlen(p));
	dump(gp);
	dump(p);
	dump(L"x" "yz" L"w");
	dump(L"tab\there\x263a\101\0777");
	print("%d %d\n", (int)sizeof L"abc", (int)(sizeof L"héllo" / sizeof L"h"[0]));
	c = L'é';
	print("%d %d %d %d\n", c, L'世', (int)sizeof(L'a'), L'世' - L'一');
	print("%d\n", p[7] == 0x4e16);
	exits(nil);
}
