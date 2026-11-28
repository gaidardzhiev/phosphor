/*
 * Copyright (C) 2026 Ivan Gaydardzhiev
 * Licensed under the GPL-3.0-only
 * SPDX-License-Identifier: GPL-3.0-only
 */

#define print printf
#define fprint dprintf
#define sprint sprintf
#define snprint snprintf
#define vsnprint vsnprintf
static void exits(char *s) { fflush(stdout); exit(s && *s ? 1 : 0); }
static char *strecpy(char *to, char *e, char *from) { if(to >= e) return to; while(to < e-1 && *from) *to++ = *from++; *to = 0; return to; }
#define isNaN(d) isnan(d)
#define isInf(d, s) ((s) == 0 ? isinf(d) != 0 : (s) > 0 ? isinf(d) && (d) > 0 : isinf(d) && (d) < 0)
#define NaN() NAN
#define Inf(s) ((s) >= 0 ? INFINITY : -INFINITY)
