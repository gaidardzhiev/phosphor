// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9;
const F = (path, text) => P9.file(path, text.replace(/^\n/, ''), 0o444);

F('/sys/include/u.h', String.raw`
#define nil		((void*)0)
typedef	unsigned short	ushort;
typedef	unsigned char	uchar;
typedef	unsigned long	ulong;
typedef	unsigned int	uint;
typedef	signed char	schar;
typedef	long long	vlong;
typedef	unsigned long long	uvlong;
typedef	long		intptr;
typedef	ulong		uintptr;
typedef	uint		Rune;
typedef	char		*va_list;

#define va_start(list, start) list =\
	(sizeof(start) < 4?\
		(char*)((int*)&(start)+1):\
		(char*)(&(start)+1))
#define va_end(list)\
	USED(list)
#define va_arg(list, mode)\
	((sizeof(mode) == 1)?\
		((list += 4), (mode*)list)[-4]:\
	(sizeof(mode) == 2)?\
		((list += 4), (mode*)list)[-2]:\
		((list += sizeof(mode)), (mode*)list)[-1])

#define USED(...)
#define SET(...)
`);

F('/sys/include/libc.h', String.raw`
#pragma lib "libc.a"

enum
{
	UTFmax		= 4,
	Runesync	= 0x80,
	Runeself	= 0x80,
	Runeerror	= 0xFFFD,
	Runemax		= 0x10FFFF,
};

extern	void*	memccpy(void*, void*, int, ulong);
extern	void*	memset(void*, int, ulong);
extern	int	memcmp(void*, void*, ulong);
extern	void*	memcpy(void*, void*, ulong);
extern	void*	memmove(void*, void*, ulong);
extern	void*	memchr(void*, int, ulong);
extern	char*	strcat(char*, char*);
extern	char*	strchr(char*, int);
extern	int	strcmp(char*, char*);
extern	char*	strcpy(char*, char*);
extern	char*	strecpy(char*, char*, char*);
extern	char*	strdup(char*);
extern	char*	strncat(char*, char*, long);
extern	char*	strncpy(char*, char*, long);
extern	int	strncmp(char*, char*, long);
extern	char*	strpbrk(char*, char*);
extern	char*	strrchr(char*, int);
extern	char*	strtok(char*, char*);
extern	long	strlen(char*);
extern	long	strspn(char*, char*);
extern	long	strcspn(char*, char*);
extern	char*	strstr(char*, char*);
extern	int	cistrcmp(char*, char*);
extern	int	cistrncmp(char*, char*, int);
extern	int	tokenize(char*, char**, int);
extern	int	getfields(char*, char**, int, int, char*);

extern	int	runetochar(char*, Rune*);
extern	int	chartorune(Rune*, char*);
extern	int	runelen(long);
extern	int	fullrune(char*, int);
extern	int	utflen(char*);
extern	char*	utfrune(char*, long);
extern	char*	utfrrune(char*, long);

extern	int	print(char*, ...);
extern	int	fprint(int, char*, ...);
extern	int	sprint(char*, char*, ...);
extern	int	snprint(char*, int, char*, ...);
extern	char*	seprint(char*, char*, char*, ...);
extern	char*	smprint(char*, ...);
extern	int	vfprint(int, char*, va_list);
extern	int	vsnprint(char*, int, char*, va_list);
extern	char*	vseprint(char*, char*, char*, va_list);

extern	void*	malloc(ulong);
extern	void*	mallocz(ulong, int);
extern	void	free(void*);
extern	void*	realloc(void*, ulong);
extern	void*	calloc(ulong, ulong);
extern	int	brk(void*);
extern	void*	sbrk(ulong);

extern	int	atoi(char*);
extern	long	atol(char*);
extern	long	strtol(char*, char**, int);
extern	ulong	strtoul(char*, char**, int);
extern	int	abs(int);
extern	void	qsort(void*, long, long, int (*)(void*, void*));
extern	vlong	strtoll(char*, char**, int);
extern	uvlong	strtoull(char*, char**, int);
extern	vlong	atoll(char*);
extern	double	strtod(char*, char**);
extern	double	atof(char*);
extern	int	_dtoa(char*, int, double, int, int, int);

extern	double	sqrt(double);
extern	double	floor(double);
extern	double	ceil(double);
extern	double	fabs(double);
extern	double	fmod(double, double);
extern	double	pow(double, double);
extern	double	exp(double);
extern	double	log(double);
extern	double	log10(double);
extern	double	sin(double);
extern	double	cos(double);
extern	double	tan(double);
extern	double	asin(double);
extern	double	acos(double);
extern	double	atan(double);
extern	double	atan2(double, double);
extern	double	sinh(double);
extern	double	cosh(double);
extern	double	tanh(double);
extern	double	hypot(double, double);
extern	double	ldexp(double, int);
extern	double	frexp(double, int*);
extern	double	modf(double, double*);
extern	double	NaN(void);
extern	double	Inf(int);
extern	int	isNaN(double);
extern	int	isInf(double, int);
#define	PI	3.14159265358979323846

extern	char	*argv0;
extern	void	exits(char*);
extern	void	_exits(char*);
extern	void	abort(void);
extern	int	atexit(void (*)(void));
extern	void	sysfatal(char*, ...);
extern	int	errstr(char*, uint);
extern	void	rerrstr(char*, uint);
extern	void	werrstr(char*, ...);
extern	int	getpid(void);
extern	char*	getenv(char*);
extern	int	putenv(char*, char*);
extern	int	fork(void);
extern	int	execl(char*, ...);

#define	ARGBEGIN	for((argv0||(argv0=*argv)),argv++,argc--;\
			    argv[0] && argv[0][0]=='-' && argv[0][1];\
			    argc--, argv++) {\
				char *_args, *_argt;\
				Rune _argc;\
				_args = &argv[0][1];\
				if(_args[0]=='-' && _args[1]==0){\
					argc--; argv++; break;\
				}\
				_argc = 0;\
				while(*_args && (_args += chartorune(&_argc, _args)))\
				switch(_argc)
#define	ARGEND		SET(_argt);USED(_argt,_argc,_args);}USED(argv, argc);
#define	ARGF()		(_argt=_args, _args="",\
				(*_argt? _argt: argv[1]? (argc--, *++argv): 0))
#define	EARGF(x)	(_argt=_args, _args="",\
				(*_argt? _argt: argv[1]? (argc--, *++argv): ((x), abort(), (char*)0)))
#define	ARGC()		_argc

enum
{
	OREAD	= 0,
	OWRITE	= 1,
	ORDWR	= 2,
	OEXEC	= 3,
	OTRUNC	= 16,
	OCEXEC	= 32,
	ORCLOSE	= 64,
	OEXCL	= 0x1000,

	AEXIST	= 0,
	AEXEC	= 1,
	AWRITE	= 2,
	AREAD	= 4,

	MREPL	= 0x0000,
	MBEFORE	= 0x0001,
	MAFTER	= 0x0002,
	MORDER	= 0x0003,
	MCREATE	= 0x0004,
	MCACHE	= 0x0010,

	RFNAMEG		= (1<<0),
	RFENVG		= (1<<1),
	RFFDG		= (1<<2),
	RFNOTEG		= (1<<3),
	RFPROC		= (1<<4),
	RFMEM		= (1<<5),
	RFNOWAIT	= (1<<6),
	RFCNAMEG	= (1<<10),
	RFCENVG		= (1<<11),
	RFCFDG		= (1<<12),
	RFREND		= (1<<13),
	RFNOMNT		= (1<<14),

	NCONT	= 0,
	NDFLT	= 1,

	ERRMAX	= 128,
	NOTEMAX	= 128,
	STATMAX	= 65535,
};
#define	DMDIR		0x80000000
#define	DMAPPEND	0x40000000
#define	DMEXCL		0x20000000
#define	DMMOUNT		0x10000000
#define	DMAUTH		0x08000000
#define	DMTMP		0x04000000
#define	DMREAD		0x4
#define	DMWRITE		0x2
#define	DMEXEC		0x1
#define	QTDIR		0x80
#define	QTAPPEND	0x40
#define	QTEXCL		0x20
#define	QTMOUNT		0x10
#define	QTAUTH		0x08
#define	QTTMP		0x04
#define	QTFILE		0x00

typedef struct Qid	Qid;
typedef struct Dir	Dir;
typedef struct Waitmsg	Waitmsg;

struct Qid
{
	uvlong	path;
	ulong	vers;
	uchar	type;
};

struct Dir
{
	ushort	type;
	uint	dev;
	Qid	qid;
	ulong	mode;
	ulong	atime;
	ulong	mtime;
	vlong	length;
	char	*name;
	char	*uid;
	char	*gid;
	char	*muid;
};

struct Waitmsg
{
	int	pid;
	ulong	time[3];
	char	*msg;
};

extern	int	bind(char*, char*, int);
extern	int	chdir(char*);
extern	int	close(int);
extern	int	create(char*, int, ulong);
extern	int	dup(int, int);
extern	int	errstr(char*, uint);
extern	int	exec(char*, char*[]);
extern	int	fd2path(int, char*, int);
extern	int	fstat(int, uchar*, int);
extern	int	fwstat(int, uchar*, int);
extern	int	mount(int, int, char*, int, char*);
extern	int	unmount(char*, char*);
extern	int	noted(int);
extern	int	notify(void(*)(void*, char*));
extern	int	open(char*, int);
extern	int	pipe(int*);
extern	long	pread(int, void*, long, vlong);
extern	long	pwrite(int, void*, long, vlong);
extern	long	read(int, void*, long);
extern	long	readn(int, void*, long);
extern	long	write(int, void*, long);
extern	int	remove(char*);
extern	vlong	seek(int, vlong, int);
extern	int	sleep(long);
extern	int	alarm(ulong);
extern	int	stat(char*, uchar*, int);
extern	int	wstat(char*, uchar*, int);
extern	int	rfork(int);
extern	int	await(char*, int);
extern	Waitmsg*	wait(void);
extern	int	waitpid(void);
extern	int	brk_(void*);

extern	Dir*	dirstat(char*);
extern	Dir*	dirfstat(int);
extern	int	dirwstat(char*, Dir*);
extern	int	dirfwstat(int, Dir*);
extern	long	dirread(int, Dir**);
extern	long	dirreadall(int, Dir**);
extern	void	nulldir(Dir*);
extern	uint	convD2M(Dir*, uchar*, uint);
extern	uint	convM2D(uchar*, uint, Dir*, char*);
extern	uint	sizeD2M(Dir*);

extern	int	dial(char*, char*, char*, int*);
extern	char*	netmkaddr(char*, char*, char*);
`);

F('/sys/include/bio.h', String.raw`
#pragma lib "libc.a"

typedef struct Biobuf Biobuf;

enum
{
	Bsize		= 8192,
	Bungetsize	= 4,
	Beof		= -1,
	Bbad		= -2,
};
#define	EOF	(-1)

struct Biobuf
{
	int	fd;
	int	mode;
	int	flag;
	vlong	offset;
	int	rp;
	int	ep;
	int	wp;
	int	rdline;
	int	eof;
	uchar	b[Bungetsize+Bsize];
};

extern	int	Binit(Biobuf*, int, int);
extern	Biobuf*	Bopen(char*, int);
extern	Biobuf*	Bfdopen(int, int);
extern	int	Bterm(Biobuf*);
extern	int	Bflush(Biobuf*);
extern	int	Bgetc(Biobuf*);
extern	int	Bungetc(Biobuf*);
extern	long	Bgetrune(Biobuf*);
extern	char*	Brdline(Biobuf*, int);
extern	char*	Brdstr(Biobuf*, int, int);
extern	int	Blinelen(Biobuf*);
extern	long	Bread(Biobuf*, void*, long);
extern	int	Bputc(Biobuf*, int);
extern	int	Bputrune(Biobuf*, long);
extern	long	Bwrite(Biobuf*, void*, long);
extern	int	Bprint(Biobuf*, char*, ...);
extern	int	Bfildes(Biobuf*);
extern	vlong	Boffset(Biobuf*);
`);

F('/sys/include/ureg.h', String.raw`
typedef struct Ureg Ureg;
struct Ureg
{
	ulong	pc;
	ulong	sp;
	ulong	fp;
	ulong	rv;
	ulong	rv2;
};
`);

F('/sys/include/ctype.h', String.raw`
extern	int	isalpha(int);
extern	int	isdigit(int);
extern	int	isalnum(int);
extern	int	isspace(int);
extern	int	isupper(int);
extern	int	islower(int);
extern	int	isxdigit(int);
extern	int	ispunct(int);
extern	int	isprint(int);
extern	int	iscntrl(int);
extern	int	isascii(int);
extern	int	tolower(int);
extern	int	toupper(int);
`);

const L = (name, text) => F('/sys/src/libc/' + name, text);

L('main9.c', String.raw`
#include <u.h>
#include <libc.h>

char *argv0;
extern void main(int, char**);

void
_main(int argc, char **argv)
{
	argv0 = argv[0];
	main(argc, argv);
	exits("main");
}
`);

L('sys.c', String.raw`
#include <u.h>
#include <libc.h>

int	bind(char *a, char *b, int f) { return _sys(2); }
int	chdir(char *a) { return _sys(3); }
int	close(int fd) { return _sys(4); }
int	dup(int a, int b) { return _sys(5); }
int	alarm(ulong ms) { return _sys(6); }
int	exec(char *f, char *argv[]) { return _sys(7); }
void	_exits(char *s) { _sys(8); }
int	open(char *f, int m) { return _sys(14); }
int	sleep(long ms) { return _sys(17); }
int	rfork(int f) { return _sys(19); }
int	pipe(int *fd) { return _sys(21); }
int	create(char *f, int m, ulong p) { return _sys(22); }
int	fd2path(int fd, char *b, int n) { return _sys(23); }
int	brk_(void *a) { return _sys(24); }
int	remove(char *f) { return _sys(25); }
int	notify(void (*f)(void*, char*)) { return _sys(28); }
int	noted(int v) { return _sys(29); }
int	unmount(char *a, char *b) { return _sys(35); }
vlong	seek(int fd, vlong n, int type) { return _sys(39); }
int	errstr(char *b, uint n) { return _sys(41); }
int	stat(char *f, uchar *b, int n) { return _sys(42); }
int	fstat(int fd, uchar *b, int n) { return _sys(43); }
int	wstat(char *f, uchar *b, int n) { return _sys(44); }
int	fwstat(int fd, uchar *b, int n) { return _sys(45); }
int	mount(int fd, int afd, char *old, int f, char *a) { return _sys(46); }
int	await(char *b, int n) { return _sys(47); }
long	pread(int fd, void *b, long n, vlong off) { return _sys(50); }
long	pwrite(int fd, void *b, long n, vlong off) { return _sys(51); }

long
read(int fd, void *b, long n)
{
	return pread(fd, b, n, -1);
}

long
write(int fd, void *b, long n)
{
	return pwrite(fd, b, n, -1);
}

long
readn(int fd, void *av, long n)
{
	char *a;
	long m, t;

	a = av;
	t = 0;
	while(t < n){
		m = read(fd, a+t, n-t);
		if(m <= 0){
			if(t == 0)
				return m;
			break;
		}
		t += m;
	}
	return t;
}

int
fork(void)
{
	return rfork(RFPROC|RFFDG|RFREND);
}

int
execl(char *f, ...)
{
	return exec(f, &f+1);
}
`);

L('exits.c', String.raw`
#include <u.h>
#include <libc.h>

static void (*onexit[33])(void);

int
atexit(void (*f)(void))
{
	int i;

	for(i=0; i<32; i++)
		if(onexit[i] == nil){
			onexit[i] = f;
			return 1;
		}
	return 0;
}

void
exits(char *s)
{
	int i;
	void (*f)(void);

	for(i=31; i>=0; i--)
		if(onexit[i] != nil){
			f = onexit[i];
			onexit[i] = nil;
			(*f)();
		}
	_exits(s);
}

void
abort(void)
{
	*(int*)0 = 0;
}
`);

L('errstr.c', String.raw`
#include <u.h>
#include <libc.h>

void
rerrstr(char *buf, uint n)
{
	char tmp[ERRMAX];

	tmp[0] = 0;
	errstr(tmp, sizeof tmp);
	if(n > 0){
		strncpy(buf, tmp, n);
		buf[n-1] = 0;
	}
	errstr(tmp, sizeof tmp);
}

void
werrstr(char *fmt, ...)
{
	va_list arg;
	char buf[ERRMAX];

	va_start(arg, fmt);
	vsnprint(buf, sizeof buf, fmt, arg);
	va_end(arg);
	errstr(buf, sizeof buf);
}

void
sysfatal(char *fmt, ...)
{
	va_list arg;
	char buf[256];

	va_start(arg, fmt);
	vsnprint(buf, sizeof buf, fmt, arg);
	va_end(arg);
	fprint(2, "%s: %s\n", argv0 ? argv0 : "<prog>", buf);
	exits(buf);
}
`);

L('mem.c', String.raw`
#include <u.h>
#include <libc.h>

void*
memset(void *ap, int c, ulong n)
{
	char *p;

	p = ap;
	while(n-- > 0)
		*p++ = c;
	return ap;
}

void*
memmove(void *a1, void *a2, ulong n)
{
	char *s1, *s2;

	s1 = a1;
	s2 = a2;
	if(s1 > s2 && s1 < s2+n){
		s1 += n;
		s2 += n;
		while(n-- > 0)
			*--s1 = *--s2;
		return a1;
	}
	while(n-- > 0)
		*s1++ = *s2++;
	return a1;
}

void*
memcpy(void *a1, void *a2, ulong n)
{
	return memmove(a1, a2, n);
}

int
memcmp(void *a1, void *a2, ulong n)
{
	uchar *s1, *s2;

	s1 = a1;
	s2 = a2;
	while(n-- > 0){
		if(*s1 != *s2)
			return *s1 - *s2;
		s1++;
		s2++;
	}
	return 0;
}

void*
memchr(void *ap, int c, ulong n)
{
	uchar *p;

	p = ap;
	c &= 0xff;
	for(; n > 0; n--, p++)
		if(*p == c)
			return p;
	return nil;
}

void*
memccpy(void *a1, void *a2, int c, ulong n)
{
	uchar *s1, *s2;

	s1 = a1;
	s2 = a2;
	c &= 0xff;
	while(n-- > 0)
		if((*s1++ = *s2++) == c)
			return s1;
	return nil;
}
`);

L('str.c', String.raw`
#include <u.h>
#include <libc.h>

long
strlen(char *s)
{
	char *p;

	for(p = s; *p; p++)
		;
	return p - s;
}

int
strcmp(char *s1, char *s2)
{
	uchar c1, c2;

	for(;;){
		c1 = *s1++;
		c2 = *s2++;
		if(c1 != c2)
			return c1 > c2 ? 1 : -1;
		if(c1 == 0)
			return 0;
	}
}

int
strncmp(char *s1, char *s2, long n)
{
	uchar c1, c2;

	while(n > 0){
		c1 = *s1++;
		c2 = *s2++;
		n--;
		if(c1 != c2)
			return c1 > c2 ? 1 : -1;
		if(c1 == 0)
			break;
	}
	return 0;
}

char*
strcpy(char *s1, char *s2)
{
	char *p;

	p = s1;
	while(*p++ = *s2++)
		;
	return s1;
}

char*
strncpy(char *s1, char *s2, long n)
{
	long i;
	char *p;

	p = s1;
	for(i = 0; i < n; i++)
		if((*p++ = *s2++) == 0){
			while(++i < n)
				*p++ = 0;
			return s1;
		}
	return s1;
}

char*
strecpy(char *to, char *e, char *from)
{
	if(to >= e)
		return to;
	while(to < e-1 && *from)
		*to++ = *from++;
	*to = 0;
	return to;
}

char*
strcat(char *s1, char *s2)
{
	strcpy(s1+strlen(s1), s2);
	return s1;
}

char*
strncat(char *s1, char *s2, long n)
{
	char *p;

	p = s1+strlen(s1);
	while(n-- > 0 && *s2)
		*p++ = *s2++;
	*p = 0;
	return s1;
}

char*
strchr(char *s, int c)
{
	char c1;

	if(c == 0)
		return s+strlen(s);
	while(c1 = *s){
		if(c1 == c)
			return s;
		s++;
	}
	return nil;
}

char*
strrchr(char *s, int c)
{
	char *r;

	if(c == 0)
		return strchr(s, 0);
	r = nil;
	while(s = strchr(s, c))
		r = s++;
	return r;
}

char*
strdup(char *s)
{
	char *p;

	p = malloc(strlen(s)+1);
	if(p == nil)
		return nil;
	return strcpy(p, s);
}

long
strspn(char *s, char *b)
{
	long n;

	for(n = 0; s[n] && strchr(b, s[n]); n++)
		;
	return n;
}

long
strcspn(char *s, char *b)
{
	long n;

	for(n = 0; s[n] && !strchr(b, s[n]); n++)
		;
	return n;
}

char*
strpbrk(char *cs, char *cb)
{
	for(; *cs; cs++)
		if(strchr(cb, *cs))
			return cs;
	return nil;
}

char*
strstr(char *s1, char *s2)
{
	long n;

	n = strlen(s2);
	if(n == 0)
		return s1;
	for(; *s1; s1++)
		if(*s1 == *s2 && strncmp(s1, s2, n) == 0)
			return s1;
	return nil;
}

static char *strtokp;

char*
strtok(char *s, char *b)
{
	char *q;

	if(s == nil)
		s = strtokp;
	if(s == nil)
		return nil;
	s += strspn(s, b);
	if(*s == 0){
		strtokp = nil;
		return nil;
	}
	q = s + strcspn(s, b);
	if(*q){
		*q = 0;
		strtokp = q+1;
	}else
		strtokp = nil;
	return s;
}

static int
lower(int c)
{
	if(c >= 'A' && c <= 'Z')
		return c - 'A' + 'a';
	return c;
}

int
cistrncmp(char *s1, char *s2, int n)
{
	int c1, c2;

	while(*s1 && n-- > 0){
		c1 = lower(*(uchar*)s1++);
		c2 = lower(*(uchar*)s2++);
		if(c1 != c2)
			return c1 - c2;
	}
	if(n <= 0)
		return 0;
	return -*s2;
}

int
cistrcmp(char *s1, char *s2)
{
	int c1, c2;

	while(*s1){
		c1 = lower(*(uchar*)s1++);
		c2 = lower(*(uchar*)s2++);
		if(c1 != c2)
			return c1 - c2;
	}
	return -*s2;
}

int
getfields(char *str, char **args, int max, int mflag, char *set)
{
	int nf, intok;
	char *p;

	nf = 0;
	intok = 0;
	for(p = str; *p && nf < max; p++){
		if(strchr(set, *p)){
			*p = 0;
			if(!mflag){
				if(!intok)
					args[nf++] = p;
				intok = 0;
			}else
				intok = 0;
			continue;
		}
		if(!intok){
			args[nf++] = p;
			intok = 1;
		}
	}
	return nf;
}

int
tokenize(char *s, char **args, int max)
{
	int n;
	char *t;

	n = 0;
	while(n < max){
		while(*s == ' ' || *s == '\t' || *s == '\n')
			s++;
		if(*s == 0)
			break;
		args[n++] = s;
		t = s;
		while(*s && *s != ' ' && *s != '\t' && *s != '\n'){
			if(*s == '\''){
				s++;
				for(;;){
					if(*s == 0)
						break;
					if(*s == '\'' && s[1] == '\''){
						*t++ = '\'';
						s += 2;
						continue;
					}
					if(*s == '\''){
						s++;
						break;
					}
					*t++ = *s++;
				}
				continue;
			}
			*t++ = *s++;
		}
		if(*s)
			s++;
		*t = 0;
	}
	return n;
}
`);

L('rune.c', String.raw`
#include <u.h>
#include <libc.h>

int
chartorune(Rune *rune, char *str)
{
	uchar *s;
	int c, c1, c2, c3;

	s = (uchar*)str;
	c = s[0];
	if(c < 0x80){
		*rune = c;
		return 1;
	}
	c1 = s[1] ^ 0x80;
	if(c1 & 0xC0)
		goto bad;
	if(c < 0xE0){
		if(c < 0xC2)
			goto bad;
		*rune = ((c & 0x1F) << 6) | c1;
		return 2;
	}
	c2 = s[2] ^ 0x80;
	if(c2 & 0xC0)
		goto bad;
	if(c < 0xF0){
		c = ((c & 0x0F) << 12) | (c1 << 6) | c2;
		if(c < 0x800)
			goto bad;
		*rune = c;
		return 3;
	}
	c3 = s[3] ^ 0x80;
	if(c3 & 0xC0)
		goto bad;
	if(c < 0xF5){
		c = ((c & 0x07) << 18) | (c1 << 12) | (c2 << 6) | c3;
		if(c < 0x10000 || c > Runemax)
			goto bad;
		*rune = c;
		return 4;
	}
bad:
	*rune = Runeerror;
	return 1;
}

int
runetochar(char *str, Rune *rune)
{
	ulong c;

	c = *rune;
	if(c < 0x80){
		str[0] = c;
		return 1;
	}
	if(c < 0x800){
		str[0] = 0xC0 | (c >> 6);
		str[1] = 0x80 | (c & 0x3F);
		return 2;
	}
	if(c > Runemax)
		c = Runeerror;
	if(c < 0x10000){
		str[0] = 0xE0 | (c >> 12);
		str[1] = 0x80 | ((c >> 6) & 0x3F);
		str[2] = 0x80 | (c & 0x3F);
		return 3;
	}
	str[0] = 0xF0 | (c >> 18);
	str[1] = 0x80 | ((c >> 12) & 0x3F);
	str[2] = 0x80 | ((c >> 6) & 0x3F);
	str[3] = 0x80 | (c & 0x3F);
	return 4;
}

int
runelen(long c)
{
	Rune r;
	char str[UTFmax];

	r = c;
	return runetochar(str, &r);
}

int
fullrune(char *str, int n)
{
	int c;

	if(n <= 0)
		return 0;
	c = *(uchar*)str;
	if(c < 0x80)
		return 1;
	if(c < 0xE0)
		return n >= 2;
	if(c < 0xF0)
		return n >= 3;
	return n >= 4;
}

int
utflen(char *s)
{
	int n;
	Rune r;

	n = 0;
	while(*s){
		s += chartorune(&r, s);
		n++;
	}
	return n;
}

char*
utfrune(char *s, long c)
{
	Rune r;
	int n;

	if(c < Runeself)
		return strchr(s, c);
	while(*s){
		n = chartorune(&r, s);
		if(r == c)
			return s;
		s += n;
	}
	return nil;
}

char*
utfrrune(char *s, long c)
{
	Rune r;
	int n;
	char *last;

	if(c < Runeself)
		return strrchr(s, c);
	last = nil;
	while(*s){
		n = chartorune(&r, s);
		if(r == c)
			last = s;
		s += n;
	}
	return last;
}
`);

L('fmt.c', String.raw`
#include <u.h>
#include <libc.h>

typedef struct Fmt Fmt;
struct Fmt
{
	char	*to;
	char	*stop;
	int	n;
	int	fd;
	char	*start;
};

static void
flush(Fmt *f)
{
	if(f->fd >= 0 && f->to > f->start){
		write(f->fd, f->start, f->to - f->start);
		f->to = f->start;
	}
}

static void
put(Fmt *f, int c)
{
	if(f->to >= f->stop){
		if(f->fd < 0)
			return;
		flush(f);
	}
	*f->to++ = c;
	f->n++;
}

static void
pad(Fmt *f, int n, int c)
{
	while(n-- > 0)
		put(f, c);
}

static void
putstr(Fmt *f, char *s, int width, int prec, int left)
{
	int n, i;
	Rune r;
	char *p;

	if(s == nil)
		s = "<nil>";
	n = 0;
	p = s;
	while(*p && (prec < 0 || n < prec)){
		p += chartorune(&r, p);
		n++;
	}
	if(!left)
		pad(f, width-n, ' ');
	for(i = 0; i < n; i++){
		p = s;
		s += chartorune(&r, s);
		while(p < s)
			put(f, *p++);
	}
	if(left)
		pad(f, width-n, ' ');
}

static int
needquote(char *s)
{
	if(*s == 0)
		return 1;
	for(; *s; s++)
		if(*s == ' ' || *s == '\t' || *s == '\n' || *s == '\'' || *s == '\r')
			return 1;
	return 0;
}

static void
putrunes(Fmt *f, Rune *s, int width, int prec, int left)
{
	int n, i, k, m;
	char buf[UTFmax];

	if(s == nil){
		putstr(f, "<nil>", width, prec, left);
		return;
	}
	n = 0;
	while(s[n] && (prec < 0 || n < prec))
		n++;
	if(!left)
		pad(f, width-n, ' ');
	for(i = 0; i < n; i++){
		m = runetochar(buf, &s[i]);
		for(k = 0; k < m; k++)
			put(f, buf[k]);
	}
	if(left)
		pad(f, width-n, ' ');
}

static void
putquoted(Fmt *f, char *s)
{
	if(s == nil)
		s = "<nil>";
	if(!needquote(s)){
		putstr(f, s, 0, -1, 0);
		return;
	}
	put(f, '\'');
	for(; *s; s++){
		if(*s == '\'')
			put(f, '\'');
		put(f, *s);
	}
	put(f, '\'');
}

static void
putnum(Fmt *f, uvlong uu, int neg, int base, int upper, int width, int prec, int left, int zero, int sign, int alt)
{
	char buf[80], *p;
	char *digits;
	int n, z, len;
	ulong u;

	digits = upper ? "0123456789ABCDEF" : "0123456789abcdef";
	p = buf + sizeof buf;
	n = 0;
	if(uu == 0 && prec != 0){
		*--p = '0';
		n = 1;
	}
	while(uu >> 32){
		*--p = digits[uu % base];
		uu /= base;
		n++;
	}
	u = uu;
	while(u != 0){
		*--p = digits[u % base];
		u /= base;
		n++;
	}
	z = 0;
	if(n < prec)
		z = prec - n;
	if(alt && base == 8 && z == 0 && (n == 0 || *p != '0')){
		*--p = '0';
		n++;
	}
	if(alt && base == 16 && n + z > 0){
		*--p = upper ? 'X' : 'x';
		*--p = '0';
		n += 2;
	}
	len = n + z + (neg || sign ? 1 : 0);
	if(!left && !zero)
		pad(f, width-len, ' ');
	if(neg)
		put(f, '-');
	else if(sign)
		put(f, sign);
	if(!left && zero)
		pad(f, width-len, '0');
	if(alt && base == 16 && n + z > 0){
		put(f, *p++);
		put(f, *p++);
	}
	pad(f, z, '0');
	while(p < buf + sizeof buf)
		put(f, *p++);
	if(left)
		pad(f, width-len, ' ');
}

int
_dtoa(char *buf, int n, double d, int conv, int prec, int flags)
{
	return _fcall(1);
}

static void
putfloat(Fmt *f, double d, int conv, int width, int prec, int left, int zero, int sign, int alt)
{
	char buf[1500], *p;
	int n, len, ez, q;

	ez = 0;
	if(prec > 1100){
		if(conv == 'f' || conv == 'F' || conv == 'e' || conv == 'E' || alt)
			ez = prec - 1100;
		prec = 1100;
	}
	n = _dtoa(buf, sizeof buf, d, conv, prec, alt);
	p = buf;
	if(*p == '-' || *p == '+'){
		sign = *p++;
		n--;
	}
	if(d == d && d - d != 0)
		zero = 0;
	if(d != d){
		sign = 0;
		zero = 0;
	}
	if(d != d || d - d != 0)
		ez = 0;
	for(q = 0; q < n && p[q] != 'e' && p[q] != 'E'; q++)
		;
	len = n + ez + (sign ? 1 : 0);
	if(!left && !zero)
		pad(f, width-len, ' ');
	if(sign)
		put(f, sign);
	if(!left && zero)
		pad(f, width-len, '0');
	while(q-- > 0){
		put(f, *p++);
		n--;
	}
	pad(f, ez, '0');
	while(n-- > 0)
		put(f, *p++);
	if(left)
		pad(f, width-len, ' ');
}

static int
dofmt(Fmt *f, char *fmt, va_list arg)
{
	int c, width, prec, left, zero, sign, alt, uns, base, upper, nl;
	vlong vv;
	char *s, buf[UTFmax+1], err[ERRMAX];
	Rune r;

	for(;;){
		c = *fmt++;
		if(c == 0)
			break;
		if(c != '%'){
			put(f, c);
			continue;
		}
		width = 0;
		prec = -1;
		left = 0;
		zero = 0;
		sign = 0;
		alt = 0;
		uns = 0;
		for(;;){
			c = *fmt++;
			if(c == '-')
				left = 1;
			else if(c == '0')
				zero = 1;
			else if(c == '+')
				sign = '+';
			else if(c == ' '){
				if(!sign)
					sign = ' ';
			}else if(c == '#')
				alt = 1;
			else
				break;
		}
		if(c == '*'){
			width = va_arg(arg, int);
			if(width < 0){
				left = 1;
				width = -width;
			}
			c = *fmt++;
		}else
			while(c >= '0' && c <= '9'){
				width = width*10 + c - '0';
				c = *fmt++;
			}
		if(c == '.'){
			c = *fmt++;
			prec = 0;
			if(c == '*'){
				prec = va_arg(arg, int);
				c = *fmt++;
			}else
				while(c >= '0' && c <= '9'){
					prec = prec*10 + c - '0';
					c = *fmt++;
				}
		}
		nl = 0;
		while(c == 'l' || c == 'h' || (c == 'u' && *fmt && strchr("dixXo", *fmt))){
			if(c == 'u')
				uns = 1;
			if(c == 'l')
				nl++;
			c = *fmt++;
		}
		base = 10;
		upper = 0;
		switch(c){
		case 0:
			return f->n;
		case 'd':
		case 'i':
			if(nl >= 2)
				vv = va_arg(arg, vlong);
			else if(uns)
				vv = va_arg(arg, ulong);
			else
				vv = va_arg(arg, long);
			if(uns)
				putnum(f, vv, 0, 10, 0, width, prec, left, zero, sign, alt);
			else if(vv < 0)
				putnum(f, -(uvlong)vv, 1, 10, 0, width, prec, left, zero, sign, alt);
			else
				putnum(f, vv, 0, 10, 0, width, prec, left, zero, sign, alt);
			break;
		case 'f':
		case 'e':
		case 'g':
		case 'E':
		case 'G':
			putfloat(f, va_arg(arg, double), c, width, prec, left, zero, sign, alt);
			break;
		case 'X':
			upper = 1;
		case 'x':
			base = 16;
			goto num;
		case 'o':
			base = 8;
			goto num;
		case 'p':
			alt = 1;
			base = 16;
			goto num;
		case 'u':
		num:
			if(nl >= 2)
				vv = va_arg(arg, uvlong);
			else
				vv = va_arg(arg, ulong);
			putnum(f, vv, 0, base, upper, width, prec, left, zero, 0, alt);
			break;
		case 'c':
		case 'C':
			r = va_arg(arg, int);
			buf[runetochar(buf, &r)] = 0;
			putstr(f, buf, width, -1, left);
			break;
		case 's':
			s = va_arg(arg, char*);
			putstr(f, s, width, prec, left);
			break;
		case 'S':
			putrunes(f, va_arg(arg, Rune*), width, prec, left);
			break;
		case 'q':
			s = va_arg(arg, char*);
			putquoted(f, s);
			break;
		case 'r':
			rerrstr(err, sizeof err);
			putstr(f, err, width, prec, left);
			break;
		case '%':
			put(f, '%');
			break;
		default:
			put(f, '%');
			put(f, c);
			break;
		}
	}
	return f->n;
}

int
vsnprint(char *buf, int len, char *fmt, va_list arg)
{
	Fmt f;

	if(len <= 0)
		return 0;
	f.start = f.to = buf;
	f.stop = buf + len - 1;
	f.n = 0;
	f.fd = -1;
	dofmt(&f, fmt, arg);
	*f.to = 0;
	return f.to - buf;
}

int
snprint(char *buf, int len, char *fmt, ...)
{
	va_list arg;
	int n;

	va_start(arg, fmt);
	n = vsnprint(buf, len, fmt, arg);
	va_end(arg);
	return n;
}

int
sprint(char *buf, char *fmt, ...)
{
	va_list arg;
	int n;

	va_start(arg, fmt);
	n = vsnprint(buf, 65536, fmt, arg);
	va_end(arg);
	return n;
}

char*
vseprint(char *buf, char *e, char *fmt, va_list arg)
{
	if(e <= buf)
		return buf;
	return buf + vsnprint(buf, e-buf, fmt, arg);
}

char*
seprint(char *buf, char *e, char *fmt, ...)
{
	va_list arg;
	char *p;

	va_start(arg, fmt);
	p = vseprint(buf, e, fmt, arg);
	va_end(arg);
	return p;
}

int
vfprint(int fd, char *fmt, va_list arg)
{
	Fmt f;
	char buf[512];

	f.start = f.to = buf;
	f.stop = buf + sizeof buf;
	f.n = 0;
	f.fd = fd;
	dofmt(&f, fmt, arg);
	flush(&f);
	return f.n;
}

int
fprint(int fd, char *fmt, ...)
{
	va_list arg;
	int n;

	va_start(arg, fmt);
	n = vfprint(fd, fmt, arg);
	va_end(arg);
	return n;
}

int
print(char *fmt, ...)
{
	va_list arg;
	int n;

	va_start(arg, fmt);
	n = vfprint(1, fmt, arg);
	va_end(arg);
	return n;
}

char*
smprint(char *fmt, ...)
{
	va_list arg;
	char *p;
	int n;

	n = 256;
	for(;;){
		p = malloc(n);
		if(p == nil)
			return nil;
		va_start(arg, fmt);
		if(vsnprint(p, n, fmt, arg) < n-1){
			va_end(arg);
			return p;
		}
		va_end(arg);
		free(p);
		n *= 2;
		if(n > 1<<20)
			return nil;
	}
}
`);

L('malloc.c', String.raw`
#include <u.h>
#include <libc.h>

typedef struct Header Header;
struct Header
{
	Header	*next;
	ulong	size;
	ulong	magic;
	ulong	pad;
};
enum { Magic = 0x4d414c43, Free = 0x46524545, Nunits = 512 };

extern char end[];
static char *curbrk;
static Header base;
static Header *freep;

int
brk(void *p)
{
	if(brk_(p) < 0)
		return -1;
	curbrk = p;
	return 0;
}

void*
sbrk(ulong n)
{
	char *p;

	if(curbrk == nil)
		curbrk = (char*)(((ulong)end + 7) & ~7);
	if(n > ~0UL - 7)
		return (void*)-1;
	n = (n + 7) & ~7;
	p = curbrk;
	if(n > ~0UL - (ulong)p)
		return (void*)-1;
	if(brk_(p+n) < 0)
		return (void*)-1;
	curbrk = p+n;
	return p;
}

static Header*
morecore(ulong nu)
{
	char *cp;
	Header *up;

	if(nu < Nunits)
		nu = Nunits;
	cp = sbrk(nu * sizeof(Header));
	if(cp == (char*)-1)
		return nil;
	up = (Header*)cp;
	up->size = nu;
	up->magic = Magic;
	free(up+1);
	return freep;
}

void*
malloc(ulong nbytes)
{
	Header *p, *prev;
	ulong nunits;

	if(nbytes > (64<<20))
		return nil;
	nunits = (nbytes + sizeof(Header) - 1) / sizeof(Header) + 1;
	if((prev = freep) == nil){
		base.next = freep = prev = &base;
		base.size = 0;
	}
	for(p = prev->next; ; prev = p, p = p->next){
		if(p->size >= nunits){
			if(p->size == nunits)
				prev->next = p->next;
			else{
				p->size -= nunits;
				p += p->size;
				p->size = nunits;
			}
			freep = prev;
			p->magic = Magic;
			return memset(p+1, 0, (nunits-1)*sizeof(Header));
		}
		if(p == freep)
			if((p = morecore(nunits)) == nil)
				return nil;
	}
}

void
free(void *ap)
{
	Header *bp, *p;

	if(ap == nil)
		return;
	bp = (Header*)ap - 1;
	if(bp->magic != Magic)
		sysfatal("free: bad block %p (freed twice, or not from malloc)", ap);
	bp->magic = Free;
	for(p = freep; !(bp > p && bp < p->next); p = p->next)
		if(p >= p->next && (bp > p || bp < p->next))
			break;
	if(bp + bp->size == p->next){
		bp->size += p->next->size;
		bp->next = p->next->next;
	}else
		bp->next = p->next;
	if(p + p->size == bp){
		p->size += bp->size;
		p->next = bp->next;
	}else
		p->next = bp;
	freep = p;
}

void*
realloc(void *ap, ulong n)
{
	Header *bp;
	void *np;
	ulong old;

	if(ap == nil)
		return malloc(n);
	bp = (Header*)ap - 1;
	old = (bp->size - 1) * sizeof(Header);
	if(n <= old)
		return ap;
	np = malloc(n);
	if(np == nil)
		return nil;
	memmove(np, ap, old);
	free(ap);
	return np;
}

void*
calloc(ulong n, ulong size)
{
	if(size != 0 && n > (64<<20) / size)
		return nil;
	return malloc(n*size);
}

void*
mallocz(ulong n, int clr)
{
	USED(clr);
	return malloc(n);
}
`);

L('atoi.c', String.raw`
#include <u.h>
#include <libc.h>

static uvlong
strtomag(char *s, char **end, int base, uvlong max, int *negp, int *ovp)
{
	uvlong n;
	int c, neg, d, ov;
	char *s0;

	s0 = s;
	while(*s == ' ' || *s == '\t' || *s == '\n')
		s++;
	neg = 0;
	if(*s == '-'){
		neg = 1;
		s++;
	}else if(*s == '+')
		s++;
	if(base == 0){
		base = 10;
		if(*s == '0'){
			base = 8;
			if(s[1] == 'x' || s[1] == 'X'){
				base = 16;
				s += 2;
			}
		}
	}else if(base == 16 && *s == '0' && (s[1] == 'x' || s[1] == 'X'))
		s += 2;
	n = 0;
	d = 0;
	ov = 0;
	for(;;){
		c = *s;
		if(c >= '0' && c <= '9')
			c -= '0';
		else if(c >= 'a' && c <= 'z')
			c -= 'a' - 10;
		else if(c >= 'A' && c <= 'Z')
			c -= 'A' - 10;
		else
			break;
		if(c >= base)
			break;
		if(n > (max - c) / base)
			ov = 1;
		else
			n = n*base + c;
		s++;
		d++;
	}
	if(end)
		*end = d ? s : s0;
	*negp = neg;
	*ovp = ov;
	return ov ? max : n;
}

ulong
strtoul(char *s, char **end, int base)
{
	uvlong n;
	int neg, ov;

	n = strtomag(s, end, base, 0xffffffffULL, &neg, &ov);
	if(ov)
		return 0xffffffffUL;
	return neg ? -(ulong)n : (ulong)n;
}

long
strtol(char *s, char **end, int base)
{
	uvlong n;
	int neg, ov;

	n = strtomag(s, end, base, 0x80000000ULL, &neg, &ov);
	if(!neg && n > 0x7fffffffULL)
		return 0x7fffffff;
	return neg ? -(ulong)n : (ulong)n;
}

uvlong
strtoull(char *s, char **end, int base)
{
	uvlong n;
	int neg, ov;

	n = strtomag(s, end, base, ~0ULL, &neg, &ov);
	if(ov)
		return n;
	return neg ? -n : n;
}

vlong
strtoll(char *s, char **end, int base)
{
	uvlong n;
	int neg, ov;

	n = strtomag(s, end, base, 1ULL << 63, &neg, &ov);
	if(!neg && n > (1ULL << 63) - 1)
		return (1ULL << 63) - 1;
	return neg ? -n : n;
}

vlong
atoll(char *s)
{
	return strtoll(s, nil, 0);
}

double
strtod(char *s, char **end)
{
	return _fcall(2);
}

double
atof(char *s)
{
	return strtod(s, nil);
}

int
atoi(char *s)
{
	return strtol(s, nil, 0);
}

long
atol(char *s)
{
	return strtol(s, nil, 0);
}

int
abs(int a)
{
	return a < 0 ? -a : a;
}
`);

L('math.c', String.raw`
#include <u.h>
#include <libc.h>

double	sqrt(double x) { return _fcall(3); }
double	floor(double x) { return _fcall(4); }
double	ceil(double x) { return _fcall(5); }
double	fabs(double x) { return _fcall(7); }
double	sin(double x) { return _fcall(8); }
double	cos(double x) { return _fcall(9); }
double	tan(double x) { return _fcall(10); }
double	asin(double x) { return _fcall(11); }
double	acos(double x) { return _fcall(12); }
double	atan(double x) { return _fcall(13); }
double	exp(double x) { return _fcall(14); }
double	log(double x) { return _fcall(15); }
double	log10(double x) { return _fcall(16); }
double	sinh(double x) { return _fcall(17); }
double	cosh(double x) { return _fcall(18); }
double	tanh(double x) { return _fcall(19); }
double	pow(double x, double y) { return _fcall(20); }
double	atan2(double y, double x) { return _fcall(21); }
double	fmod(double x, double y) { return _fcall(22); }
double	hypot(double x, double y) { return _fcall(23); }
double	ldexp(double x, int e) { return _fcall(24); }
double	frexp(double x, int *e) { return _fcall(25); }

double
modf(double d, double *ip)
{
	double i;

	i = d < 0 ? ceil(d) : floor(d);
	if(ip)
		*ip = i;
	return d - i;
}

double
NaN(void)
{
	double z;

	z = 0;
	return z/z;
}

double
Inf(int sign)
{
	double z;

	z = 0;
	return sign >= 0 ? 1/z : -1/z;
}

int
isNaN(double d)
{
	return d != d;
}

int
isInf(double d, int sign)
{
	if(d != d || d - d == 0)
		return 0;
	if(sign == 0)
		return 1;
	return sign > 0 ? d > 0 : d < 0;
}
`);

L('qsort.c', String.raw`
#include <u.h>
#include <libc.h>

static void
swap(char *a, char *b, long n)
{
	char t;

	while(n-- > 0){
		t = *a;
		*a++ = *b;
		*b++ = t;
	}
}

static void
sort(char *a, long n, long es, int (*cmp)(void*, void*))
{
	long i, last;

	while(n > 1){
		if(n < 8){
			for(i = 1; i < n; i++)
				for(last = i; last > 0 && (*cmp)(a+(last-1)*es, a+last*es) > 0; last--)
					swap(a+(last-1)*es, a+last*es, es);
			return;
		}
		swap(a, a+(n/2)*es, es);
		last = 0;
		for(i = 1; i < n; i++)
			if((*cmp)(a+i*es, a) < 0)
				swap(a+(++last)*es, a+i*es, es);
		swap(a, a+last*es, es);
		if(last < n-last-1){
			sort(a, last, es, cmp);
			a += (last+1)*es;
			n -= last+1;
		}else{
			sort(a+(last+1)*es, n-last-1, es, cmp);
			n = last;
		}
	}
}

void
qsort(void *va, long n, long es, int (*cmp)(void*, void*))
{
	sort(va, n, es, cmp);
}
`);

L('ctype.c', String.raw`
#include <u.h>
#include <libc.h>
#include <ctype.h>

int isupper(int c) { return c >= 'A' && c <= 'Z'; }
int islower(int c) { return c >= 'a' && c <= 'z'; }
int isalpha(int c) { return isupper(c) || islower(c); }
int isdigit(int c) { return c >= '0' && c <= '9'; }
int isalnum(int c) { return isalpha(c) || isdigit(c); }
int isspace(int c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\v' || c == '\f'; }
int isxdigit(int c) { return isdigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'); }
int isprint(int c) { return c >= ' ' && c < 0x7f; }
int iscntrl(int c) { return (c >= 0 && c < ' ') || c == 0x7f; }
int ispunct(int c) { return isprint(c) && !isalnum(c) && c != ' '; }
int isascii(int c) { return c >= 0 && c < 0x80; }
int tolower(int c) { return isupper(c) ? c - 'A' + 'a' : c; }
int toupper(int c) { return islower(c) ? c - 'a' + 'A' : c; }
`);

L('dir.c', String.raw`
#include <u.h>
#include <libc.h>

#define	GBIT8(p)	((p)[0])
#define	GBIT16(p)	((p)[0]|((p)[1]<<8))
#define	GBIT32(p)	((ulong)((p)[0]|((p)[1]<<8)|((p)[2]<<16)|((p)[3]<<24)))
#define	GBIT64(p)	((uvlong)GBIT32(p) | ((uvlong)GBIT32((p)+4) << 32))
#define	PBIT8(p,v)	(p)[0]=(v)
#define	PBIT16(p,v)	(p)[0]=(v);(p)[1]=(v)>>8
#define	PBIT32(p,v)	(p)[0]=(v);(p)[1]=(v)>>8;(p)[2]=(v)>>16;(p)[3]=(v)>>24
enum { STATFIXLEN = 2+2+4+13+4+4+4+8+4*2 };

static int
gstring(uchar **pp, uchar *e, char **s, char **strs)
{
	uchar *p;
	int n;

	p = *pp;
	if(p + 2 > e)
		return -1;
	n = GBIT16(p);
	p += 2;
	if(p + n > e)
		return -1;
	memmove(*strs, p, n);
	(*strs)[n] = 0;
	*s = *strs;
	*strs += n+1;
	*pp = p + n;
	return 0;
}

uint
convM2D(uchar *buf, uint nbuf, Dir *d, char *strs)
{
	uchar *p, *e;

	if(nbuf < STATFIXLEN)
		return 0;
	p = buf;
	e = buf + 2 + GBIT16(buf);
	if(e > buf + nbuf)
		return 0;
	p += 2;
	d->type = GBIT16(p); p += 2;
	d->dev = GBIT32(p); p += 4;
	d->qid.type = GBIT8(p); p += 1;
	d->qid.vers = GBIT32(p); p += 4;
	d->qid.path = GBIT64(p); p += 8;
	d->mode = GBIT32(p); p += 4;
	d->atime = GBIT32(p); p += 4;
	d->mtime = GBIT32(p); p += 4;
	d->length = GBIT64(p); p += 8;
	if(gstring(&p, e, &d->name, &strs) < 0
	|| gstring(&p, e, &d->uid, &strs) < 0
	|| gstring(&p, e, &d->gid, &strs) < 0
	|| gstring(&p, e, &d->muid, &strs) < 0)
		return 0;
	return e - buf;
}

void
nulldir(Dir *d)
{
	memset(d, ~0, sizeof(Dir));
	d->name = d->uid = d->gid = d->muid = "";
}

uint
sizeD2M(Dir *d)
{
	return STATFIXLEN + strlen(d->name) + strlen(d->uid) + strlen(d->gid) + strlen(d->muid);
}

static uchar*
pstring(uchar *p, char *s)
{
	int n;

	n = strlen(s);
	PBIT16(p, n);
	memmove(p+2, s, n);
	return p + 2 + n;
}

uint
convD2M(Dir *d, uchar *buf, uint nbuf)
{
	uchar *p;
	uint n;
	ulong hi;

	n = sizeD2M(d);
	if(n > nbuf)
		return 0;
	p = buf;
	PBIT16(p, n-2); p += 2;
	PBIT16(p, d->type); p += 2;
	PBIT32(p, d->dev); p += 4;
	PBIT8(p, d->qid.type); p += 1;
	PBIT32(p, d->qid.vers); p += 4;
	hi = d->qid.path >> 32;
	PBIT32(p, (ulong)d->qid.path); PBIT32(p+4, hi); p += 8;
	PBIT32(p, d->mode); p += 4;
	PBIT32(p, d->atime); p += 4;
	PBIT32(p, d->mtime); p += 4;
	hi = (uvlong)d->length >> 32;
	PBIT32(p, (ulong)d->length); PBIT32(p+4, hi); p += 8;
	p = pstring(p, d->name);
	p = pstring(p, d->uid);
	p = pstring(p, d->gid);
	p = pstring(p, d->muid);
	return p - buf;
}

static Dir*
unpack(uchar *buf, int n)
{
	Dir *d;

	d = malloc(sizeof(Dir) + n);
	if(d == nil)
		return nil;
	if(convM2D(buf, n, d, (char*)&d[1]) == 0){
		free(d);
		werrstr("bad stat");
		return nil;
	}
	return d;
}

static Dir*
dirget(char *name, int fd)
{
	uchar *buf;
	int n, nd, i;
	Dir *d;

	nd = 128;
	for(i = 0; i < 2; i++){
		buf = malloc(nd);
		if(buf == nil)
			return nil;
		if(name)
			n = stat(name, buf, nd);
		else
			n = fstat(fd, buf, nd);
		if(n < 0){
			free(buf);
			return nil;
		}
		if(n == 2 && i == 0){
			nd = GBIT16(buf) + 2;
			free(buf);
			continue;
		}
		d = unpack(buf, n);
		free(buf);
		return d;
	}
	werrstr("stat too large");
	return nil;
}

Dir*
dirstat(char *name)
{
	return dirget(name, -1);
}

Dir*
dirfstat(int fd)
{
	return dirget(nil, fd);
}

int
dirwstat(char *name, Dir *d)
{
	uchar buf[1024];
	uint n;

	n = convD2M(d, buf, sizeof buf);
	if(n == 0){
		werrstr("stat too large");
		return -1;
	}
	return wstat(name, buf, n);
}

int
dirfwstat(int fd, Dir *d)
{
	uchar buf[1024];
	uint n;

	n = convD2M(d, buf, sizeof buf);
	if(n == 0){
		werrstr("stat too large");
		return -1;
	}
	return fwstat(fd, buf, n);
}

static long
dirpack(uchar *buf, long ts, Dir **d)
{
	long n, i, m, k;
	Dir *dp;
	char *s;

	n = 0;
	for(i = 0; i < ts; i += m){
		if(i + 2 > ts)
			break;
		m = GBIT16(buf+i) + 2;
		if(m < STATFIXLEN || i + m > ts)
			break;
		n++;
	}
	dp = malloc(n * sizeof(Dir) + ts);
	if(dp == nil)
		return -1;
	s = (char*)&dp[n];
	m = 0;
	for(i = 0; i < n; i++){
		k = GBIT16(buf+m) + 2;
		if(convM2D(buf+m, k, &dp[i], s) != k)
			break;
		m += k;
		s += k;
	}
	*d = dp;
	return i;
}

long
dirread(int fd, Dir **d)
{
	uchar *buf;
	long ts;

	buf = malloc(8192);
	if(buf == nil)
		return -1;
	ts = read(fd, buf, 8192);
	if(ts > 0)
		ts = dirpack(buf, ts, d);
	free(buf);
	return ts;
}

long
dirreadall(int fd, Dir **d)
{
	uchar *buf, *nbuf;
	long n, ts;

	buf = nil;
	ts = 0;
	for(;;){
		nbuf = realloc(buf, ts+8192);
		if(nbuf == nil){
			free(buf);
			return -1;
		}
		buf = nbuf;
		n = read(fd, buf+ts, 8192);
		if(n <= 0)
			break;
		ts += n;
	}
	if(ts >= 0 && n >= 0)
		ts = dirpack(buf, ts, d);
	else
		ts = -1;
	free(buf);
	return ts;
}
`);

L('proc.c', String.raw`
#include <u.h>
#include <libc.h>

Waitmsg*
wait(void)
{
	char buf[512], *f[5], *p;
	int n, i;
	Waitmsg *w;

	n = await(buf, sizeof buf);
	if(n < 0)
		return nil;
	buf[n] = 0;
	p = buf;
	for(i = 0; i < 4; i++){
		f[i] = p;
		while(*p && *p != ' ')
			p++;
		if(*p)
			*p++ = 0;
	}
	if(tokenize(p, &f[4], 1) != 1)
		f[4] = "";
	w = malloc(sizeof(Waitmsg) + strlen(f[4]) + 1);
	if(w == nil)
		return nil;
	w->pid = atoi(f[0]);
	w->time[0] = atoi(f[1]);
	w->time[1] = atoi(f[2]);
	w->time[2] = atoi(f[3]);
	w->msg = (char*)&w[1];
	strcpy(w->msg, f[4]);
	return w;
}

int
waitpid(void)
{
	Waitmsg *w;
	int pid;

	w = wait();
	if(w == nil)
		return -1;
	pid = w->pid;
	free(w);
	return pid;
}

static int
readint(char *file)
{
	char buf[32];
	int fd, n;

	fd = open(file, OREAD);
	if(fd < 0)
		return -1;
	n = read(fd, buf, sizeof buf - 1);
	close(fd);
	if(n <= 0)
		return -1;
	buf[n] = 0;
	return atoi(buf);
}

int
getpid(void)
{
	return readint("/dev/pid");
}

char*
getenv(char *name)
{
	char file[128], *p;
	int fd, n, i;

	snprint(file, sizeof file, "/env/%s", name);
	fd = open(file, OREAD);
	if(fd < 0)
		return nil;
	p = malloc(8193);
	if(p == nil){
		close(fd);
		return nil;
	}
	n = readn(fd, p, 8192);
	close(fd);
	if(n < 0)
		n = 0;
	p[n] = 0;
	if(n > 0 && p[n-1] == 0)
		n--;
	for(i = 0; i < n; i++)
		if(p[i] == 0)
			p[i] = ' ';
	p[n] = 0;
	return p;
}

int
putenv(char *name, char *val)
{
	char file[128];
	int fd, n;

	snprint(file, sizeof file, "/env/%s", name);
	fd = create(file, OWRITE, 0664);
	if(fd < 0)
		return -1;
	n = strlen(val);
	if(write(fd, val, n) != n){
		close(fd);
		return -1;
	}
	close(fd);
	return 0;
}
`);

L('dial.c', String.raw`
#include <u.h>
#include <libc.h>

char*
netmkaddr(char *addr, char *net, char *svc)
{
	static char buf[256];

	if(strchr(addr, '!'))
		return addr;
	if(net == nil)
		net = "tab";
	if(svc)
		snprint(buf, sizeof buf, "%s!%s!%s", net, addr, svc);
	else
		snprint(buf, sizeof buf, "%s!%s", net, addr);
	return buf;
}

int
dial(char *addr, char *local, char *dir, int *cfdp)
{
	char buf[256], clone[128], *p, conv[64], file[192];
	int fd, cfd, n;

	USED(local);
	fd = open("/net/cs", ORDWR);
	if(fd < 0)
		return -1;
	if(write(fd, addr, strlen(addr)) < 0){
		close(fd);
		return -1;
	}
	n = pread(fd, buf, sizeof buf - 1, 0);
	close(fd);
	if(n <= 0){
		werrstr("cs: no answer for %s", addr);
		return -1;
	}
	buf[n] = 0;
	if(p = strchr(buf, '\n'))
		*p = 0;
	p = strchr(buf, ' ');
	if(p == nil){
		werrstr("cs: bad answer %s", buf);
		return -1;
	}
	*p++ = 0;
	strecpy(clone, clone+sizeof clone, buf);
	cfd = open(clone, ORDWR);
	if(cfd < 0)
		return -1;
	n = read(cfd, conv, sizeof conv - 1);
	if(n <= 0){
		close(cfd);
		return -1;
	}
	conv[n] = 0;
	if(fprint(cfd, "connect %s", p) < 0){
		close(cfd);
		return -1;
	}
	strecpy(file, file+sizeof file, clone);
	p = strrchr(file, '/');
	if(p == nil){
		close(cfd);
		werrstr("bad clone file");
		return -1;
	}
	snprint(p+1, file+sizeof file-(p+1), "%s", conv);
	if(dir)
		strcpy(dir, file);
	n = strlen(file);
	snprint(file+n, sizeof file - n, "/data");
	fd = open(file, ORDWR);
	if(fd < 0){
		close(cfd);
		return -1;
	}
	if(cfdp)
		*cfdp = cfd;
	else
		close(cfd);
	return fd;
}
`);

L('bio.c', String.raw`
#include <u.h>
#include <libc.h>
#include <bio.h>

int
Binit(Biobuf *bp, int fd, int mode)
{
	memset(bp, 0, sizeof(Biobuf));
	bp->fd = fd;
	bp->mode = mode & 3;
	bp->rp = bp->ep = Bungetsize;
	bp->wp = 0;
	return 0;
}

Biobuf*
Bfdopen(int fd, int mode)
{
	Biobuf *bp;

	bp = malloc(sizeof(Biobuf));
	if(bp == nil)
		return nil;
	Binit(bp, fd, mode);
	bp->flag = 1;
	return bp;
}

Biobuf*
Bopen(char *name, int mode)
{
	int fd;
	Biobuf *bp;

	if((mode & 3) == OREAD)
		fd = open(name, mode);
	else
		fd = create(name, mode, 0666);
	if(fd < 0)
		return nil;
	bp = Bfdopen(fd, mode);
	if(bp == nil)
		close(fd);
	return bp;
}

int
Bflush(Biobuf *bp)
{
	int n;

	if(bp->mode == OREAD)
		return 0;
	n = bp->wp;
	bp->wp = 0;
	if(n > 0 && write(bp->fd, bp->b, n) != n)
		return Beof;
	bp->offset += n;
	return 0;
}

int
Bterm(Biobuf *bp)
{
	int r;

	r = Bflush(bp);
	if(bp->flag){
		close(bp->fd);
		free(bp);
	}
	return r;
}

static int
fill(Biobuf *bp)
{
	int n, keep;

	if(bp->eof)
		return 0;
	keep = bp->ep - bp->rp;
	if(bp->rp > Bungetsize){
		memmove(bp->b + Bungetsize, bp->b + bp->rp, keep);
		bp->offset += bp->rp - Bungetsize;
		bp->rp = Bungetsize;
		bp->ep = Bungetsize + keep;
	}
	if(bp->ep >= Bungetsize + Bsize)
		return 0;
	n = read(bp->fd, bp->b + bp->ep, Bungetsize + Bsize - bp->ep);
	if(n <= 0){
		bp->eof = 1;
		return 0;
	}
	bp->ep += n;
	return n;
}

int
Bgetc(Biobuf *bp)
{
	if(bp->rp >= bp->ep && fill(bp) == 0)
		return Beof;
	return bp->b[bp->rp++];
}

int
Bungetc(Biobuf *bp)
{
	if(bp->rp > 0)
		bp->rp--;
	return 1;
}

long
Bgetrune(Biobuf *bp)
{
	int c, i;
	char str[UTFmax];
	Rune r;

	c = Bgetc(bp);
	if(c < Runeself)
		return c;
	str[0] = c;
	for(i = 1; i < UTFmax; i++){
		if(fullrune(str, i))
			break;
		c = Bgetc(bp);
		if(c < 0)
			break;
		str[i] = c;
	}
	chartorune(&r, str);
	return r;
}

char*
Brdline(Biobuf *bp, int delim)
{
	int i;
	char *p;

	i = bp->rp;
	for(;;){
		for(; i < bp->ep; i++)
			if(bp->b[i] == delim){
				p = (char*)bp->b + bp->rp;
				bp->rdline = i + 1 - bp->rp;
				bp->rp = i + 1;
				return p;
			}
		i -= bp->rp;
		if(fill(bp) == 0){
			bp->rdline = bp->ep - bp->rp;
			if(bp->rdline > 0 && (bp->eof || bp->rdline >= Bsize)){
				bp->rp = bp->ep;
				return nil;
			}
			return nil;
		}
		i += bp->rp;
	}
}

int
Blinelen(Biobuf *bp)
{
	return bp->rdline;
}

char*
Brdstr(Biobuf *bp, int delim, int nulldelim)
{
	char *s, *ns;
	int n, c;

	s = nil;
	n = 0;
	for(;;){
		c = Bgetc(bp);
		if(c < 0){
			if(n == 0){
				free(s);
				return nil;
			}
			break;
		}
		if((n & 127) == 0){
			ns = realloc(s, n + 129);
			if(ns == nil){
				free(s);
				return nil;
			}
			s = ns;
		}
		s[n++] = c;
		if(c == delim)
			break;
	}
	if(nulldelim && n > 0 && s[n-1] == delim)
		n--;
	s[n] = 0;
	bp->rdline = n;
	return s;
}

long
Bread(Biobuf *bp, void *ap, long n)
{
	char *a;
	long m, t;

	a = ap;
	t = 0;
	while(t < n){
		if(bp->rp >= bp->ep && fill(bp) == 0)
			break;
		m = bp->ep - bp->rp;
		if(m > n - t)
			m = n - t;
		memmove(a+t, bp->b + bp->rp, m);
		bp->rp += m;
		t += m;
	}
	return t;
}

int
Bputc(Biobuf *bp, int c)
{
	if(bp->wp >= Bsize && Bflush(bp) < 0)
		return Beof;
	bp->b[bp->wp++] = c;
	return 0;
}

int
Bputrune(Biobuf *bp, long c)
{
	Rune r;
	char str[UTFmax];
	int n, i;

	r = c;
	n = runetochar(str, &r);
	for(i = 0; i < n; i++)
		if(Bputc(bp, str[i]) < 0)
			return Beof;
	return n;
}

long
Bwrite(Biobuf *bp, void *ap, long n)
{
	char *a;
	long i;

	a = ap;
	for(i = 0; i < n; i++)
		if(Bputc(bp, a[i]) < 0)
			return Beof;
	return n;
}

int
Bprint(Biobuf *bp, char *fmt, ...)
{
	va_list arg;
	char buf[1024];
	int n;

	va_start(arg, fmt);
	n = vsnprint(buf, sizeof buf, fmt, arg);
	va_end(arg);
	return Bwrite(bp, buf, n);
}

int
Bfildes(Biobuf *bp)
{
	return bp->fd;
}

vlong
Boffset(Biobuf *bp)
{
	if(bp->mode == OREAD)
		return bp->offset + bp->rp - Bungetsize;
	return bp->offset + bp->wp;
}
`);

const C = (name, text) => F('/sys/src/cmd/' + name, text.replace(/@\{/g, '$' + '{'));
C('mkfile', String.raw`
O=j
CC=jc
LD=jl
BIN=/j/bin
TARG=cat echo grep ls wc

all:V: @{TARG:%=$O.%}

$O.%: %.$O
	$LD -o $target $prereq

%.$O: %.c
	$CC $stem.c

install:V: all
	for(i in $TARG) cp $O.$i $BIN/$i

clean:V:
	rm -f *.$O $O.*
`);

C('echo.c', String.raw`
#include <u.h>
#include <libc.h>

void
main(int argc, char *argv[])
{
	int nflag, i, len;
	char *buf, *p;

	nflag = 0;
	if(argc > 1 && strcmp(argv[1], "-n") == 0)
		nflag = 1;
	len = 1;
	for(i = 1+nflag; i < argc; i++)
		len += strlen(argv[i])+1;
	buf = malloc(len);
	if(buf == nil)
		exits("no memory");
	p = buf;
	for(i = 1+nflag; i < argc; i++){
		strcpy(p, argv[i]);
		p += strlen(p);
		if(i < argc-1)
			*p++ = ' ';
	}
	if(!nflag)
		*p++ = '\n';
	if(write(1, buf, p-buf) < 0)
		fprint(2, "echo: write error: %r\n");
	exits(nil);
}
`);

C('cat.c', String.raw`
#include <u.h>
#include <libc.h>

void
cat(int f, char *s)
{
	char buf[8192];
	long n;

	while((n = read(f, buf, (long)sizeof buf)) > 0)
		if(write(1, buf, n) != n)
			sysfatal("write error copying %s: %r", s);
	if(n < 0)
		sysfatal("error reading %s: %r", s);
}

void
main(int argc, char *argv[])
{
	int f, i;

	argv0 = "cat";
	if(argc == 1)
		cat(0, "<stdin>");
	else for(i = 1; i < argc; i++){
		f = open(argv[i], OREAD);
		if(f < 0)
			sysfatal("can't open %s: %r", argv[i]);
		else{
			cat(f, argv[i]);
			close(f);
		}
	}
	exits(0);
}
`);

C('wc.c', String.raw`
#include <u.h>
#include <libc.h>

long	tl, tw, tc;
int	pl, pw, pc;

void
count(int fd, char *name)
{
	char buf[8192];
	long n, l, w, c, i;
	int inword;

	l = w = c = 0;
	inword = 0;
	while((n = read(fd, buf, sizeof buf)) > 0){
		c += n;
		for(i = 0; i < n; i++){
			if(buf[i] == '\n')
				l++;
			if(buf[i] == ' ' || buf[i] == '\t' || buf[i] == '\n')
				inword = 0;
			else if(!inword){
				inword = 1;
				w++;
			}
		}
	}
	if(n < 0)
		sysfatal("read %s: %r", name);
	if(pl)
		print("%7ld ", l);
	if(pw)
		print("%7ld ", w);
	if(pc)
		print("%7ld ", c);
	print("%s\n", name);
	tl += l;
	tw += w;
	tc += c;
}

void
main(int argc, char *argv[])
{
	int i, fd;

	ARGBEGIN{
	case 'l': pl = 1; break;
	case 'w': pw = 1; break;
	case 'c': pc = 1; break;
	default:
		fprint(2, "usage: wc [-lwc] [file ...]\n");
		exits("usage");
	}ARGEND
	if(!pl && !pw && !pc)
		pl = pw = pc = 1;
	if(argc == 0){
		count(0, "");
		exits(nil);
	}
	for(i = 0; i < argc; i++){
		fd = open(argv[i], OREAD);
		if(fd < 0)
			sysfatal("can't open %s: %r", argv[i]);
		count(fd, argv[i]);
		close(fd);
	}
	if(argc > 1){
		if(pl)
			print("%7ld ", tl);
		if(pw)
			print("%7ld ", tw);
		if(pc)
			print("%7ld ", tc);
		print("total\n");
	}
	exits(nil);
}
`);

C('grep.c', String.raw`
#include <u.h>
#include <libc.h>
#include <bio.h>
#include <ctype.h>

int	vflag, nflag, cflag, iflag;
int	matchhere(char*, char*);

int
eq(int a, int b)
{
	if(iflag)
		return tolower(a) == tolower(b);
	return a == b;
}

int
matchstar(int c, char *re, char *text)
{
	do{
		if(matchhere(re, text))
			return 1;
	}while(*text != 0 && (*text++ == c || c == '.' || eq(text[-1], c)));
	return 0;
}

int
matchhere(char *re, char *text)
{
	if(re[0] == 0)
		return 1;
	if(re[1] == '*')
		return matchstar(re[0], re+2, text);
	if(re[0] == '$' && re[1] == 0)
		return *text == 0;
	if(*text != 0 && (re[0] == '.' || eq(re[0], *text)))
		return matchhere(re+1, text+1);
	return 0;
}

int
match(char *re, char *text)
{
	if(re[0] == '^')
		return matchhere(re+1, text);
	do{
		if(matchhere(re, text))
			return 1;
	}while(*text++ != 0);
	return 0;
}

long
grep(char *re, Biobuf *b, char *name, int many)
{
	char *line;
	long n, lineno;
	int len;

	n = 0;
	lineno = 0;
	while((line = Brdstr(b, '\n', 1)) != nil){
		lineno++;
		len = strlen(line);
		USED(len);
		if(match(re, line) != vflag){
			n++;
			if(!cflag){
				if(many)
					print("%s:", name);
				if(nflag)
					print("%ld:", lineno);
				print("%s\n", line);
			}
		}
		free(line);
	}
	if(cflag)
		if(many)
			print("%s:%ld\n", name, n);
		else
			print("%ld\n", n);
	return n;
}

void
main(int argc, char *argv[])
{
	Biobuf b;
	char *re;
	int i, fd;
	long n;

	ARGBEGIN{
	case 'v': vflag = 1; break;
	case 'n': nflag = 1; break;
	case 'c': cflag = 1; break;
	case 'i': iflag = 1; break;
	default:
		fprint(2, "usage: grep [-vnci] pattern [file ...]\n");
		exits("usage");
	}ARGEND
	if(argc < 1){
		fprint(2, "usage: grep [-vnci] pattern [file ...]\n");
		exits("usage");
	}
	re = argv[0];
	n = 0;
	if(argc == 1){
		Binit(&b, 0, OREAD);
		n = grep(re, &b, "<stdin>", 0);
	}else for(i = 1; i < argc; i++){
		fd = open(argv[i], OREAD);
		if(fd < 0){
			fprint(2, "grep: can't open %s: %r\n", argv[i]);
			continue;
		}
		Binit(&b, fd, OREAD);
		n += grep(re, &b, argv[i], argc > 2);
		close(fd);
	}
	exits(n ? nil : "no matches");
}
`);

C('ls.c', String.raw`
#include <u.h>
#include <libc.h>

int	lflag;

int
compar(void *a, void *b)
{
	return strcmp(((Dir*)a)->name, ((Dir*)b)->name);
}

char*
modestr(ulong m)
{
	static char buf[16];
	char *rwx;
	int i;

	rwx = "rwxrwxrwx";
	buf[0] = (m & DMDIR) ? 'd' : (m & DMAPPEND) ? 'a' : '-';
	buf[1] = (m & DMEXCL) ? 'l' : '-';
	for(i = 0; i < 9; i++)
		buf[2+i] = (m & (1<<(8-i))) ? rwx[i] : '-';
	buf[11] = 0;
	return buf;
}

void
show(Dir *d, char *dir)
{
	char path[512];

	if(dir)
		snprint(path, sizeof path, "%s/%s", dir, d->name);
	else
		snprint(path, sizeof path, "%s", d->name);
	if(lflag)
		print("%s %s %s %7lld %s\n", modestr(d->mode), d->uid, d->gid, d->length, path);
	else
		print("%s\n", path);
}

void
ls(char *name)
{
	Dir *d, *ents;
	long n, i;
	int fd;

	d = dirstat(name);
	if(d == nil){
		fprint(2, "ls: %s: %r\n", name);
		return;
	}
	if(!(d->qid.type & QTDIR)){
		d->name = name;
		show(d, nil);
		free(d);
		return;
	}
	free(d);
	fd = open(name, OREAD);
	if(fd < 0){
		fprint(2, "ls: %s: %r\n", name);
		return;
	}
	n = dirreadall(fd, &ents);
	close(fd);
	if(n < 0){
		fprint(2, "ls: %s: %r\n", name);
		return;
	}
	qsort(ents, n, sizeof(Dir), compar);
	for(i = 0; i < n; i++)
		show(&ents[i], strcmp(name, ".") == 0 ? nil : name);
	free(ents);
}

void
main(int argc, char *argv[])
{
	int i;

	ARGBEGIN{
	case 'l': lflag = 1; break;
	default:
		fprint(2, "usage: ls [-l] [file ...]\n");
		exits("usage");
	}ARGEND
	if(argc == 0)
		ls(".");
	for(i = 0; i < argc; i++)
		ls(argv[i]);
	exits(nil);
}
`);

const M = (name, text, also) => { P9.defman(2, name, text); for (const a of also || []) P9.man['2/' + a] = P9.man['2/' + name]; };

M('print', `
NAME
     print, fprint, sprint, snprint, seprint, smprint, vfprint,
     vsnprint, vseprint - formatted output

SYNOPSIS
     #include <u.h>
     #include <libc.h>

     int print(char *fmt, ...)
     int fprint(int fd, char *fmt, ...)
     int sprint(char *s, char *fmt, ...)
     int snprint(char *s, int len, char *fmt, ...)
     char* seprint(char *s, char *e, char *fmt, ...)
     char* smprint(char *fmt, ...)
     int vfprint(int fd, char *fmt, va_list v)
     int vsnprint(char *s, int len, char *fmt, va_list v)
     char* vseprint(char *s, char *e, char *fmt, va_list v)

DESCRIPTION
     Print writes text to standard output, fprint to fd, sprint
     and snprint into s (snprint at most len bytes, with the
     NUL), seprint into s up to e, returning the end; smprint
     into memory from malloc(2). The format is text with
     conversions:

          %d %i  a number, signed (%ud unsigned)
          %u     unsigned
          %x %X  hexadecimal; %#x with 0x
          %o     octal
          %p     a pointer, in hexadecimal
          %f     a double, [-]ddd.dddddd (precision 6)
          %e %E  [-]d.dddddde+dd
          %g %G  %e or %f, whichever is shorter, without
                 trailing zeros (# keeps them)
          %c %C  a rune, as UTF-8
          %s     a string; %.ns at most n runes
          %S     a string of runes (Rune*), as UTF-8, such as
                 L"..."; %.nS at most n runes
          %q     a string quoted as rc quotes it, if it needs it
          %r     the error string, errstr(2)
          %%     a %

     Flags - (left), 0 (zeros), + and blank (signs), # (prefix);
     a width and a precision, either may be *. The modifiers l
     and h change nothing; ll makes a number a vlong: %lld,
     %llux. Floating conversions are correctly rounded, ties to
     even, on the exact binary value, as glibc's are; infinity
     and NaN print as +Inf, -Inf and NaN, as in Plan 9.

SOURCE
     /sys/src/libc/fmt.c

SEE ALSO
     jc(1), bio(2)
`, ['fprint', 'sprint', 'snprint', 'seprint', 'smprint', 'vfprint', 'vsnprint', 'vseprint']);

M('malloc', `
NAME
     malloc, mallocz, free, realloc, calloc, brk, sbrk - memory

SYNOPSIS
     void* malloc(ulong size)
     void* mallocz(ulong size, int clr)
     void free(void *ptr)
     void* realloc(void *ptr, ulong size)
     void* calloc(ulong n, ulong size)
     int brk(void *addr)
     void* sbrk(ulong incr)

DESCRIPTION
     Malloc returns a block of at least size bytes, cleared, or
     nil when there is no more memory; free gives a block back.
     Realloc grows a block, copying it; calloc allocates n
     elements of size. Blocks come from sbrk, which moves the
     end of the process's memory (brk, the system call brk_)
     up from the end of bss. A process may not grow beyond 64
     MB (j(6)).

     Freeing a block twice, or one malloc did not give, is
     fatal: sysfatal reports it.

SOURCE
     /sys/src/libc/malloc.c
`, ['free', 'realloc', 'calloc', 'mallocz', 'brk', 'sbrk']);

M('string', `
NAME
     strcat, strncat, strcmp, strncmp, cistrcmp, cistrncmp,
     strcpy, strncpy, strecpy, strlen, strchr, strrchr, strpbrk,
     strspn, strcspn, strtok, strdup, strstr, tokenize,
     getfields - strings

SYNOPSIS
     char* strcat(char *s1, char *s2)
     int strcmp(char *s1, char *s2)
     char* strcpy(char *s1, char *s2)
     char* strecpy(char *s1, char *es1, char *s2)
     long strlen(char *s)
     char* strchr(char *s, int c)
     char* strstr(char *s1, char *s2)
     char* strdup(char *s)
     int tokenize(char *s, char **args, int maxargs)
     int getfields(char *s, char **args, int max, int mflag, char *delims)
     ...

DESCRIPTION
     As in Plan 9: the functions work on NUL-terminated strings
     of bytes; strcmp compares them as unsigned. Strecpy copies
     at most up to es1, always terminating, and returns the end.
     Tokenize splits s into blank-separated fields in place,
     with rc's quotes; getfields splits at any of delims.

SOURCE
     /sys/src/libc/str.c
`, ['strcat', 'strncat', 'strcmp', 'strncmp', 'strcpy', 'strncpy', 'strecpy', 'strlen', 'strchr', 'strrchr', 'strdup', 'strstr', 'strtok', 'tokenize', 'getfields', 'cistrcmp']);

M('memory', `
NAME
     memset, memmove, memcpy, memcmp, memchr, memccpy - bytes

SYNOPSIS
     void* memset(void *v, int c, ulong n)
     void* memmove(void *s1, void *s2, ulong n)
     void* memcpy(void *s1, void *s2, ulong n)
     int memcmp(void *s1, void *s2, ulong n)
     void* memchr(void *s, int c, ulong n)
     void* memccpy(void *s1, void *s2, int c, ulong n)

DESCRIPTION
     As in Plan 9. Memcpy is memmove: overlapping copies work.

SOURCE
     /sys/src/libc/mem.c
`, ['memset', 'memmove', 'memcpy', 'memcmp', 'memchr', 'memccpy']);

M('rune', `
NAME
     runetochar, chartorune, runelen, fullrune, utflen, utfrune,
     utfrrune - UTF-8

SYNOPSIS
     int runetochar(char *s, Rune *r)
     int chartorune(Rune *r, char *s)
     int runelen(long r)
     int fullrune(char *s, int n)
     int utflen(char *s)
     char* utfrune(char *s, long c)

DESCRIPTION
     A Rune is a Unicode code point, 32 bits. Chartorune reads
     one from s and returns its length in bytes (a bad sequence
     gives Runeerror and 1); runetochar writes one and returns
     its length.

SOURCE
     /sys/src/libc/rune.c
`, ['runetochar', 'chartorune', 'runelen', 'fullrune', 'utflen', 'utfrune', 'utfrrune']);

M('atoi', `
NAME
     atoi, atol, atoll, strtol, strtoul, strtoll, strtoull,
     atof, strtod, abs - numbers from text

SYNOPSIS
     int atoi(char *s)
     long strtol(char *s, char **end, int base)
     ulong strtoul(char *s, char **end, int base)
     vlong strtoll(char *s, char **end, int base)
     uvlong strtoull(char *s, char **end, int base)
     double strtod(char *s, char **end)
     double atof(char *s)

DESCRIPTION
     Leading blanks and a sign are skipped; base 0 takes 0x for
     16 and 0 for 8, as Plan 9's atoi does. End, if not nil,
     gets where the number stopped. A number too large for the
     type gives its largest value of that sign, as in C.
     Strtod reads a decimal
     number with an exponent, inf or nan, correctly rounded.

SOURCE
     /sys/src/libc/atoi.c
`, ['atol', 'atoll', 'strtol', 'strtoul', 'strtoll', 'strtoull', 'atof', 'strtod', 'abs']);

M('math', `
NAME
     sqrt, floor, ceil, fabs, fmod, pow, exp, log, log10, sin,
     cos, tan, asin, acos, atan, atan2, sinh, cosh, tanh, hypot,
     ldexp, frexp, modf, NaN, Inf, isNaN, isInf - mathematics

SYNOPSIS
     double sqrt(double x)
     double pow(double x, double y)
     double frexp(double x, int *e)
     double modf(double x, double *ip)
     double NaN(void)
     double Inf(int sign)
     int isNaN(double x)
     int isInf(double x, int sign)
     ...

DESCRIPTION
     As in Plan 9, where they are in libc.h. Each is a numeric
     helper of the machine (j(6)): sqrt, floor, ceil, fabs and
     fmod are exact; the transcendental functions are the
     browser's, within an ulp or so. Inf(sign) is +Inf for sign
     >= 0, -Inf otherwise; isInf(x, 0) is true for either.
`, ['sqrt', 'floor', 'ceil', 'fabs', 'fmod', 'pow', 'exp', 'log', 'log10', 'sin', 'cos', 'tan', 'atan', 'atan2', 'hypot', 'ldexp', 'frexp', 'modf', 'NaN', 'Inf', 'isNaN', 'isInf']);

M('qsort', `
NAME
     qsort - sort

SYNOPSIS
     void qsort(void *base, long n, long size, int (*cmp)(void*, void*))

DESCRIPTION
     Sorts n elements of size bytes at base, cmp returning <0,
     0 or >0 as in strcmp.

SOURCE
     /sys/src/libc/qsort.c
`);

M('bio', `
NAME
     Binit, Bopen, Bfdopen, Bterm, Bflush, Bgetc, Bungetc,
     Bgetrune, Brdline, Brdstr, Blinelen, Bread, Bputc, Bputrune,
     Bwrite, Bprint, Bfildes, Boffset - buffered input/output

SYNOPSIS
     #include <u.h>
     #include <libc.h>
     #include <bio.h>

     int Binit(Biobuf *bp, int fd, int mode)
     Biobuf* Bopen(char *file, int mode)
     int Bterm(Biobuf *bp)
     int Bgetc(Biobuf *bp)
     char* Brdline(Biobuf *bp, int delim)
     char* Brdstr(Biobuf *bp, int delim, int nulldelim)
     int Bprint(Biobuf *bp, char *fmt, ...)
     ...

DESCRIPTION
     As in Plan 9: a Biobuf buffers a file descriptor, for
     reading (OREAD) or writing (OWRITE), Bsize (8192) bytes at a
     time. Brdline returns the next line, ending at delim, in
     the buffer itself and not terminated (Blinelen is its
     length), or nil at the end or for a line longer than the
     buffer; Brdstr returns a line from malloc, with or without
     delim. Output is written at Bflush and Bterm, which a
     program must call before it exits.

SOURCE
     /sys/src/libc/bio.c
`, ['Binit', 'Bopen', 'Bterm', 'Bgetc', 'Brdline', 'Brdstr', 'Bprint', 'Bputc', 'Bread', 'Bwrite', 'Bflush']);

M('arg', `
NAME
     ARGBEGIN, ARGEND, ARGF, EARGF, ARGC, argv0 - options

SYNOPSIS
     ARGBEGIN { case 'x': ... } ARGEND

DESCRIPTION
     The macros of libc.h, Plan 9's: ARGBEGIN loops over the
     option letters of argv, argv0 holding the program's name;
     ARGF() and EARGF(usage()) take an option's argument. After
     ARGEND, argc and argv are what is left.
`, ['ARGBEGIN', 'argv0']);

M('exits', `
NAME
     exits, _exits, atexit, abort, sysfatal - leaving

SYNOPSIS
     void exits(char *msg)
     void _exits(char *msg)
     int atexit(void (*f)(void))
     void abort(void)
     void sysfatal(char *fmt, ...)

DESCRIPTION
     Exits ends the process with msg as its exit status: nil or
     "" is success. It runs the functions given to atexit, last
     first; _exits does not. Returning from main is exits("main"),
     as in Plan 9. Sysfatal prints argv0: and its message on
     standard error and exits with the message. Abort makes the
     process fault.
`, ['_exits', 'atexit', 'abort', 'sysfatal']);

M('errstr', `
NAME
     errstr, rerrstr, werrstr - the error string

SYNOPSIS
     int errstr(char *err, uint nerr)
     void rerrstr(char *err, uint nerr)
     void werrstr(char *fmt, ...)

DESCRIPTION
     A system call that fails returns -1 and leaves the reason in
     the process's error string, the same text rc shows: file
     does not exist, permission denied. Errstr exchanges the
     string with the contents of err; rerrstr copies it without
     changing it, and werrstr sets it. %r in print(2) prints it.
`, ['rerrstr', 'werrstr']);

M('open', `
NAME
     open, create, close - files

SYNOPSIS
     int open(char *file, int omode)
     int create(char *file, int omode, ulong perm)
     int close(int fd)

DESCRIPTION
     The system calls, as in Plan 9 and as rc's programs use
     them: omode is OREAD, OWRITE, ORDWR or OEXEC, with OTRUNC,
     ORCLOSE, OEXCL; perm the permissions, with DMDIR for a
     directory. They return a file descriptor, or -1.
`, ['create', 'close']);

M('read', `
NAME
     read, readn, write, pread, pwrite, seek - input and output

SYNOPSIS
     long read(int fd, void *buf, long n)
     long readn(int fd, void *buf, long n)
     long write(int fd, void *buf, long n)
     long pread(int fd, void *buf, long n, vlong offset)
     long pwrite(int fd, void *buf, long n, vlong offset)
     vlong seek(int fd, vlong n, int type)

DESCRIPTION
     As in Plan 9. Read and write are pread
     and pwrite at offset -1, the file's current offset. Seek's
     type is 0 (from the start), 1 (from the current offset) or
     2 (from the end); it returns the new offset. Readn reads
     until n bytes or the end.
`, ['readn', 'write', 'pread', 'pwrite', 'seek']);

M('fork', `
NAME
     fork, rfork - make a process

SYNOPSIS
     int fork(void)
     int rfork(int flags)

DESCRIPTION
     With RFPROC, rfork makes a new process, a copy of this one,
     memory and all: it returns the child's pid in the parent
     and 0 in the child. The other flags share or copy the name
     space (RFNAMEG, RFCNAMEG), the environment (RFENVG,
     RFCENVG), the file descriptors (RFFDG, RFCFDG) and the note
     group (RFNOTEG), as in Plan 9; without RFPROC they apply to
     this process. Fork is rfork(RFPROC|RFFDG|RFREND).

DIAGNOSTICS
     RFMEM is refused: j processes do not share memory. The
     number of processes, and the memory of all j processes, are
     limited (j(6)).
`, ['rfork']);

M('exec', `
NAME
     exec, execl - run a program

SYNOPSIS
     int exec(char *name, char *argv[])
     int execl(char *name, ...)

DESCRIPTION
     Exec replaces the program of this process by the one in
     name, a j binary, an rc script or any other program of
     /bin, with the arguments argv, ending with nil. It returns
     only if it fails.
`, ['execl']);

M('wait', `
NAME
     await, wait, waitpid - wait for a child

SYNOPSIS
     int await(char *s, int n)
     Waitmsg* wait(void)
     int waitpid(void)

DESCRIPTION
     Await waits for a child to exit and writes pid, its three
     times and its exit status, quoted, into s. Wait returns the
     same as a Waitmsg from malloc: pid, time[3] and msg, empty
     if the child succeeded.
`, ['await', 'waitpid']);

M('notify', `
NAME
     notify, noted - handle notes

SYNOPSIS
     int notify(void (*f)(void *ureg, char *msg))
     int noted(int v)

DESCRIPTION
     A note (interrupt, from Control-C, or any text written to
     /proc/n/note) kills a process, unless it has a handler,
     given to notify. The handler is called between two
     instructions with the note's text, and ends with noted:
     NCONT resumes the program as the registers in *ureg then
     say, NDFLT kills it with the note. Ureg (#include <ureg.h>)
     holds pc, sp, fp, rv and rv2; a handler may change them, to
     go on elsewhere. A trap (sys: trap: fault read addr=...,
     divide error, stack overflow) is a note too, with the pc of
     the instruction that trapped. A system call that a note
     interrupted returns -1, with the error string interrupted.
     While a handler runs, further notes wait, and a trap in it
     kills the process; kill cannot be handled.
`, ['noted']);

M('sleep', `
NAME
     sleep, alarm - wait

SYNOPSIS
     int sleep(long millisecs)
     int alarm(ulong millisecs)

DESCRIPTION
     Sleep waits; a note ends it early. Alarm posts the note
     alarm after millisecs, 0 cancelling it.
`, ['alarm']);

M('stat', `
NAME
     stat, fstat, wstat, fwstat, dirstat, dirfstat, dirwstat,
     dirfwstat, nulldir - file attributes

SYNOPSIS
     int stat(char *name, uchar *edir, int nedir)
     int fstat(int fd, uchar *edir, int nedir)
     int wstat(char *name, uchar *edir, int nedir)
     Dir* dirstat(char *name)
     Dir* dirfstat(int fd)
     int dirwstat(char *name, Dir *dir)
     void nulldir(Dir *d)

DESCRIPTION
     Stat writes the machine-independent form of a file's
     attributes, stat(5) of 9P, into edir; if nedir is too
     small it writes the size needed in the first two bytes and
     returns 2. Dirstat returns a Dir from malloc, strings
     included: free it whole. To change some attributes, fill a
     Dir from nulldir and set those, then dirwstat.

`, ['fstat', 'wstat', 'fwstat', 'dirstat', 'dirfstat', 'dirwstat', 'dirfwstat', 'nulldir']);

M('dirread', `
NAME
     dirread, dirreadall - read a directory

SYNOPSIS
     long dirread(int fd, Dir **buf)
     long dirreadall(int fd, Dir **buf)

DESCRIPTION
     Dirread reads some entries of an open directory into an
     array of Dir from malloc and returns how many, 0 at the
     end; dirreadall reads them all. Free the array whole.
`, ['dirreadall']);

M('bind', `
NAME
     bind, mount, unmount, chdir, remove, fd2path, pipe, dup -
     the name space and descriptors

SYNOPSIS
     int bind(char *name, char *old, int flag)
     int mount(int fd, int afd, char *old, int flag, char *aname)
     int unmount(char *name, char *old)
     int chdir(char *dir)
     int remove(char *file)
     int fd2path(int fd, char *buf, int nbuf)
     int pipe(int fd[2])
     int dup(int oldfd, int newfd)

DESCRIPTION
     The system calls of Plan 9, onto the same name space rc
     and every other program use: flag is MREPL, MBEFORE or
     MAFTER, with MCREATE. They return -1 on failure, with the
     reason in errstr(2).
`, ['mount', 'unmount', 'chdir', 'remove', 'fd2path', 'pipe', 'dup']);

M('dial', `
NAME
     dial, netmkaddr - make a connection

SYNOPSIS
     int dial(char *addr, char *local, char *dir, int *cfdp)
     char* netmkaddr(char *addr, char *net, char *svc)

DESCRIPTION
     Dial translates addr, network!host!service, through
     /net/cs, opens the clone file it names, connects the
     conversation and returns its data file open; dir, if not
     nil, gets the conversation's directory, and cfdp its ctl
     file. The networks are those of ip(3): tab!A!9fs is the tab
     A. Netmkaddr adds a network and a service to a bare host.
`, ['netmkaddr']);

M('getenv', `
NAME
     getenv, putenv, getpid - the environment

SYNOPSIS
     char* getenv(char *name)
     int putenv(char *name, char *val)
     int getpid(void)

DESCRIPTION
     Getenv reads /env/name, a list's elements joined by blanks,
     into memory from malloc, or returns nil; putenv writes it.
     Getpid reads /dev/pid.
`, ['putenv', 'getpid']);

M('ctype', `
NAME
     isalpha, isdigit, isalnum, isspace, isupper, islower,
     isxdigit, ispunct, isprint, iscntrl, isascii, tolower,
     toupper - ASCII character classes

SYNOPSIS
     #include <ctype.h>

DESCRIPTION
     Functions, not macros, on ASCII; other values are of no
     class.
`, ['isalpha', 'isdigit', 'isspace', 'tolower', 'toupper']);
})();
