/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#include <u.h>
#include <libc.h>

int
main(void)
{
	char buf[64], *p;
	int n;

	print("[%5d] [%-5d] [%05d] [%+d] [% d]\n", 42, 42, 42, 42, 42);
	print("[%x] [%X] [%#x] [%o] [%#o]\n", 3054, 3054, 3054, 8, 8);
	print("[%c%c%c] [%s] [%.3s] [%8s] [%-8s]\n", 'a', 'b', 'c', "string", "string", "right", "left");
	print("[%u] [%d] [%d]\n", 4000000000u, -2147483647-1, 0);
	print("[%*d] [%.*s]\n", 6, 7, 2, "abcdef");
	print("[%%] [%5.2d]\n", 3);
	n = snprint(buf, sizeof buf, "%s-%d", "key", 99);
	print("%s %d\n", buf, n);
	snprint(buf, 6, "%s", "truncated");
	print("%s\n", buf);
	n = sprint(buf, "%d+%d", 2, 3);
	print("%s %d\n", buf, n);
	p = strecpy(buf, buf+4, "abcdef");
	print("%s %d\n", buf, (int)(p - buf));
	print("%d %d %d\n", (int)strtol("  -123abc", &p, 10), (int)strtol("0x1F", nil, 16), (int)strtol("777", nil, 8));
	print("%s\n", p);
	print("%d %d\n", atoi("42"), atoi("-7"));
	print("%d %d %d\n", strcmp("abc", "abd") < 0, strncmp("abcx", "abcy", 3), strcmp("b", "a") > 0);
	print("%s %s\n", strchr("hello", 'l'), strrchr("hello", 'l'));
	print("%s\n", strstr("finding a needle", "need"));
	print("%d %d\n", (int)strspn("aabbc", "ab"), (int)strcspn("hello, world", ", "));
	strcpy(buf, "0123456789");
	memmove(buf+2, buf, 5);
	print("%s\n", buf);
	memmove(buf, buf+3, 5);
	print("%s\n", buf);
	print("%d\n", memcmp("abc", "abd", 3) < 0);
	exits(0);
	return 0;
}
