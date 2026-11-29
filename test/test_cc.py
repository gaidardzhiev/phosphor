# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 12: C on the j machine. jc and jl compile and link C into j
binaries, which the kernel's interpreter runs as real processes: their
output matches gcc's on a corpus, every system call works and fails as
Plan 9's do, hostile pointers kill only the program, notes and Control-C
reach it between instructions, and nothing it does stops the page."""
import pathlib
import random
import re
import time

import pytest

from conftest import wait_until

CC = pathlib.Path(__file__).resolve().parent / 'cc'
CORPUS = sorted(p.stem for p in CC.glob('*.c'))


def put(sys, path, text):
    sys.page.evaluate('([p, t]) => __t.fs.write(p, t)', [path, text])


def build(sys, name, src, d='/tmp/c'):
    """compile and link src as d/name; returns the run result of the build"""
    sys.out('mkdir -p ' + d)
    put(sys, d + '/' + name + '.c', src)
    return sys.run('cd %s; jc %s.c && jl -o %s %s.j' % (d, name, name, name))


@pytest.mark.parametrize('prog', CORPUS)
def test_corpus_matches_gcc(sys, prog):
    """each program prints what gcc -m32 made of it (test/cc/mkout), on
    both backends: wasm, the default, and the interpreter"""
    sys.page.set_default_timeout(60000)
    r = build(sys, prog, (CC / (prog + '.c')).read_text())
    assert r['status'] == '' and r['err'] == '', r
    want = (CC / (prog + '.out')).read_text()
    for vm in ['wasm', 'interp']:
        r = sys.run('jvm=%s /tmp/c/%s' % (vm, prog))
        assert r['err'] == '' and r['status'] == '', (vm, r)
        assert r['out'] == want, vm
    assert not sys.page.evaluate('P9.K.kmesg.filter(l => l.includes("wasm"))'), 'the wasm backend fell back'


HELLO = r'''#include <u.h>
#include <libc.h>

void
main(int argc, char *argv[])
{
	print("hello, world\n");
	if(argc > 1)
		sleep(atoi(argv[1]));
	exits(nil);
}
'''


def test_hello_size_segments_and_text(sys):
    assert build(sys, 'hello', HELLO)['status'] == ''
    assert sys.out('/tmp/c/hello') == 'hello, world\n'
    size = int(sys.out("ls -l /tmp/c/hello | awk '{print $6}'"))
    assert size < 24000, size
    sys.out('/tmp/c/hello 2000 >/dev/null &')
    pid = sys.out('echo $apid').strip()
    seg = sys.out('cat /proc/%s/segment' % pid)
    names = [l.split()[0] for l in seg.splitlines()]
    assert names == ['Stack', 'Text', 'Data', 'Bss'], seg
    text = seg.splitlines()[1].split()
    assert text[1] == 'R' and text[2] == '00041000', seg
    assert sys.out('xd -c /proc/%s/text | sed 1q' % pid).split()[1:5] == ['\\0', '\\0', '0d', '+'], 'magic 0x00000d2b'
    sys.out('echo kill >/proc/%s/ctl' % pid)
    build(sys, 'ret', '#include <u.h>\n#include <libc.h>\nvoid main(void){ print("x\\n"); }\n')
    assert sys.run('/tmp/c/ret')['status'] == 'main'


@pytest.mark.parametrize('src,msg', [
    ('int main(void) { return x; }\n', 'bad.c:1: undeclared x'),
    ('int f(void)\n{\n\tint a\n\treturn a;\n}\n', 'bad.c:4: expected ; before return'),
    ('double d;\nint *p = &d;\nint f(void) { int *q; q = d; return 0; }\n', 'bad.c:3: cannot convert double to int*'),
    ('struct S { int a : 40; };\n', 'bad.c:1: bad bit field width 40'),
    ('struct S { int a : 3; } s;\nint *p = &s.a;\n', 'bad.c:2: taking the address of a bit field'),
    ('double d = 0x1.8;\n', 'bad.c:1: a hexadecimal floating constant needs an exponent: 0x1.8'),
    ('int f(a, b);\n', 'bad.c:1: a parameter list of names outside a function definition'),
    ('int f(a)\nint b;\n{ return a; }\n', 'bad.c:2: b is not in the parameter list'),
    ('int f(a)\nint a;\nchar *a;\n{ return 0; }\n', 'bad.c:3: parameter a declared twice'),
    ('int f(a)\nstatic int a;\n{ return a; }\n', 'bad.c:2: storage class static on a parameter'),
    ('int f(int, int);\nint f(a)\n{ return a; }\n', 'bad.c:2: f does not match its prototype: 1 parameter here, 2 there'),
    ('int f(char*);\nint f(a)\nint a;\n{ return a; }\n', 'bad.c:2: parameter a of f does not match its prototype'),
    ('struct S;\nint f(void) { (struct S){ 0 }; return 0; }\n', 'bad.c:2: a compound literal of incomplete type struct S'),
    ('int *p = (int[2]){ 1, 2, 3 };\n', 'bad.c:1: too many initializers'),
    ('unsigned int *p = L"a\\qb";\n', 'bad.c:1: unknown escape \\q in wide string'),
    ('unsigned int *p = L"\\ud800";\n', 'bad.c:1: bad universal character name \\ud800'),
    ('char c[] = L"abc";\n', 'bad.c:1: a wide string cannot initialize a char[]'),
    ('unsigned short *p = u"x";\n', 'bad.c:1: 16-bit strings and characters are not supported'),
    ('double d;\nint f(void) { return d % 2; }\n', 'bad.c:2: bad operands for %: double and int'),
    ('#include "nothere.h"\n', 'bad.c:1: cannot find include file nothere.h'),
    ('struct S { int a; };\nint f(struct S s) { return s.b; }\n', 'bad.c:2: no member b in struct S'),
    ('int f(int a, int b) { return a; }\nint g(void) { return f(1); }\n', 'bad.c:2: wrong number of arguments: 1 for 2'),
    ('void f(void) { break; }\n', 'bad.c:1: break outside a loop or switch'),
    ('int f(void) { return 1 +; }\nint g(void) { return y; }\n', 'bad.c:1: unexpected ;'),
    ('#define F(a, b) a\nint x = F(1);\n', 'bad.c:2: macro F takes 2 arguments, not 1'),
    ('char *s = "unterminated;\n', 'bad.c:1: unterminated string'),
    ('int x;\nint y = x;\n', 'bad.c:2: initializer is not constant'),
    ('struct S { int a; } s = { 1 };\nchar c = 2;\nstruct S t = 3;\n', 'bad.c:3: a struct needs a braced initializer'),
    ('char s[2] = "abc";\n', 'bad.c:1: string too long for its array'),
    ('int x = 1;\n\nint x = 2;\n', 'bad.c:3: x defined twice'),
    ('struct T;\nstatic struct T t;\n', 'bad.c:2: incomplete type for t'),
    ('static int f(void);\nint g(void) { return f(); }\n', 'bad.c:1: static function f is used but not defined'),
    ('char c = 1;\nshort h = (int)&c;\n', 'bad.c:2: an address in a field smaller than a word'),
    ('struct S { int a; } s = { .a[1] = 2 };\n', 'bad.c:1: a designator into int'),
    ('int a[2] = { [0].x = 1 };\n', 'bad.c:1: a designator into int'),
    ('int a[2] = { .x = 1 };\n', 'bad.c:1: a member designator .x for an array'),
])
def test_compile_errors(sys, src, msg):
    """errors read file:line: message, and the first stops the compilation"""
    sys.out('mkdir -p /tmp/e')
    put(sys, '/tmp/e/bad.c', src)
    r = sys.run('cd /tmp/e; jc bad.c')
    assert r['status'] == msg, r
    assert r['err'] == 'jc: ' + msg + '\n'
    assert 'bad.j' not in sys.out('ls /tmp/e')


WIDE = r'''#include <u.h>
#include <libc.h>

Rune g[] = L"gl\u00f6bal \U0001F600";
Rune h[10] = L"abc";
char n8[] = u8"na\u00efve";

void
main(void)
{
	Rune l[] = L"héllo, 世界";

	print("%d %d %d\n", (int)sizeof g, (int)sizeof h, (int)sizeof l);
	print("%S|%S|%S\n", g, h, l);
	print("[%8S] [%-6S] [%.3S] %S\n", L"ab", L"cd", l, (Rune*)nil);
	print("%C %s %d\n", L'世', n8, (int)sizeof n8);
	print("%S\n", (Rune[]){ 'o', 'k', 0 });
	exits(nil);
}
'''


def test_wide_strings_are_runes(sys):
    """L"..." is an array of Rune, as in Plan 9, initializes Rune arrays,
    and prints with %S; u8"..." is UTF-8 (gcc refuses a Rune array from
    its long wchar_t, so these are not in the corpus)"""
    assert build(sys, 'wide2', WIDE)['status'] == ''
    want = '36 40 40\nglöbal 😀|abc|héllo, 世界\n[      ab] [cd    ] [hél] <nil>\n世 naïve 7\nok\n'
    for vm in ['wasm', 'interp']:
        assert sys.out('jvm=%s /tmp/c/wide2' % vm) == want, vm


HOSTILEDIR = r'''#include <u.h>
#include <libc.h>

void
main(void)
{
	uchar b[256];
	Dir *d, *st;
	int fd, n, k;

	fd = create("/tmp/hostiledir", ORDWR, 0666);
	st = dirfstat(fd);
	n = convD2M(st, b, sizeof b);
	memset(b + n, 0, 49);
	b[n] = 47;
	b[n + 41] = 200;
	write(fd, b, n + 49);
	seek(fd, 0, 0);
	k = dirread(fd, &d);
	print("%d %s %s\n", k, d[0].name, d[0].uid);
	seek(fd, 0, 0);
	write(fd, b + n, 49);
	seek(fd, 0, 0);
	print("%ld\n", dirread(fd, &d));
	exits(nil);
}
'''


def test_dirread_stops_at_a_malformed_entry(sys):
    """a stat entry whose strings run past its end, as a hostile server or
    file can send, ends dirread there instead of faulting the program"""
    assert build(sys, 'hd', HOSTILEDIR)['status'] == ''
    r = sys.run('/tmp/c/hd')
    assert r['status'] == '' and r['out'].split('\n')[1] == '0', r
    assert r['out'].startswith('1 hostiledir '), r


LIMITS = r'''#include <u.h>
#include <libc.h>

void
main(void)
{
	Dir d;
	char *a, *b;
	int fd;

	fd = create("/env/lx", OWRITE, 0666);
	close(fd);
	fd = create("/env/ly", OWRITE, 0666);
	close(fd);
	nulldir(&d);
	d.name = "a/b";
	print("%d ", dirwstat("/env/lx", &d));
	d.name = "..";
	print("%d ", dirwstat("/env/lx", &d));
	d.name = "ly";
	print("%d ", dirwstat("/env/lx", &d));
	d.name = "lz";
	print("%d ", dirwstat("/env/lx", &d));
	print("%d\n", dirstat("/env/lz") == nil);
	a = sbrk(0);
	b = sbrk(0xfffff000);
	print("%d ", b == (char*)-1);
	b = sbrk(0xffffffff);
	print("%d %ld\n", b == (char*)-1, (long)((char*)sbrk(0) - a));
	print("%d\n", malloc(100) != nil);
	exits(nil);
}
'''


def test_env_names_and_sbrk_limits(sys):
    """/env refuses a rename to a name with a slash, to . or .., or onto
    another variable; sbrk refuses a size that would wrap the address
    space, and the heap is left as it was"""
    assert build(sys, 'lim', LIMITS)['status'] == ''
    for vm in ['wasm', 'interp']:
        r = sys.run('jvm=%s /tmp/c/lim' % vm)
        assert r['status'] == '' and r['out'] == '-1 -1 -1 0 0\n1 1 0\n1\n', (vm, r)
        sys.out('rm -f /env/ly /env/lz')


SYSCALLS = r'''#include <u.h>
#include <libc.h>

char buf[256];

void
check(char *what, long r)
{
	char e[ERRMAX];

	if(r < 0){
		rerrstr(e, sizeof e);
		print("%s: -1 %s\n", what, e);
	}else
		print("%s: %ld\n", what, r);
}

void
main(void)
{
	int fd, p[2], n, pid;
	Dir *d;
	Waitmsg *w;
	char *argv[2];

	check("open missing", open("/tmp/sc/nonexistent", OREAD));
	fd = create("/tmp/sc/f", OWRITE, 0664);
	check("create", fd > 2 ? 0 : -1);
	check("pwrite", pwrite(fd, "hello world\n", 12, 0));
	check("pwrite at 6", pwrite(fd, "WORLD", 5, 6));
	check("close", close(fd));
	fd = open("/tmp/sc/f", ORDWR);
	check("seek end", seek(fd, 0, 2));
	check("seek set", seek(fd, 6, 0));
	n = read(fd, buf, sizeof buf - 1);
	buf[n] = 0;
	print("read %d %s", n, buf);
	check("pread", pread(fd, buf, 5, 0));
	buf[5] = 0;
	print("%s\n", buf);
	d = dirfstat(fd);
	print("fstat %s %lld %luo\n", d->name, d->length, d->mode & 0777);
	free(d);
	close(fd);
	check("close bad", close(99));
	d = dirstat("/tmp/sc/f");
	print("stat %s %lld %d\n", d->name, d->length, (d->qid.type & QTDIR) != 0);
	free(d);
	d = dirstat("/tmp/sc");
	print("stat dir %d\n", (d->qid.type & QTDIR) != 0);
	free(d);
	d = malloc(sizeof(Dir));
	nulldir(d);
	d->name = "g";
	check("dirwstat", dirwstat("/tmp/sc/f", d));
	free(d);
	check("stat old name", dirstat("/tmp/sc/f") != nil ? 0 : -1);
	check("chdir", chdir("/tmp/sc"));
	fd = open("g", OREAD);
	check("open relative", fd > 2 ? 0 : -1);
	check("fd2path", fd2path(fd, buf, sizeof buf));
	print("%s\n", buf);
	close(fd);
	check("pipe", pipe(p));
	check("write pipe", write(p[1], "through\n", 8));
	n = read(p[0], buf, sizeof buf - 1);
	buf[n] = 0;
	print("pipe read %s", buf);
	check("dup", dup(p[1], 9));
	write(9, "dup'd\n", 6);
	n = read(p[0], buf, sizeof buf - 1);
	buf[n] = 0;
	print("pipe read %s", buf);
	close(p[0]); close(p[1]); close(9);
	check("mkdir d", fd = create("/tmp/sc/d", OREAD, DMDIR|0775));
	close(fd);
	check("mkdir e", fd = create("/tmp/sc/e", OREAD, DMDIR|0775));
	close(fd);
	close(create("/tmp/sc/d/x", OWRITE, 0664));
	check("bind", bind("/tmp/sc/d", "/tmp/sc/e", MREPL));
	fd = open("/tmp/sc/e/x", OREAD);
	check("open through bind", fd > 2 ? 0 : -1);
	close(fd);
	check("unmount", unmount("/tmp/sc/d", "/tmp/sc/e"));
	check("open after unmount", open("/tmp/sc/e/x", OREAD));
	fd = open("/srv/ramfs", ORDWR);
	check("mount", mount(fd, -1, "/tmp/sc/e", MREPL, ""));
	fd = open("/tmp/sc/e/sc/g", OREAD);
	check("open through mount", fd > 2 ? 0 : -1);
	close(fd);
	check("unmount mount", unmount(nil, "/tmp/sc/e"));
	check("remove", remove("/tmp/sc/g"));
	check("remove again", remove("/tmp/sc/g"));
	pid = fork();
	if(pid == 0){
		print("child\n");
		exits("child status");
	}
	w = wait();
	print("wait %d %d\n", w->pid == pid, strstr(w->msg, ": child status") != nil);
	free(w);
	pid = fork();
	if(pid == 0)
		exits(nil);
	w = wait();
	print("wait [%s]\n", w->msg);
	check("wait none", wait() != nil ? 0 : -1);
	pid = fork();
	if(pid == 0){
		execl("/bin/echo", "echo", "from", "exec", nil);
		exits("exec failed");
	}
	free(wait());
	argv[0] = "x";
	argv[1] = nil;
	check("exec missing", exec("/bin/nonexistent", argv));
	check("sleep", sleep(10));
	werrstr("my error %d", 7);
	rerrstr(buf, sizeof buf);
	print("%s\n", buf);
	check("brk huge", brk((void*)0x7ffffff0));
	check("sbrk", sbrk(1<<20) != (void*)-1 ? 0 : -1);
	check("rfork mem", rfork(RFPROC|RFMEM));
	check("rfork names", rfork(RFNAMEG));
	exits(nil);
}
'''

SYSCALLS_OUT = '''open missing: -1 file does not exist
create: 0
pwrite: 12
pwrite at 6: 5
close: 0
seek end: 12
seek set: 6
read 6 WORLD
pread: 5
hello
fstat f 12 664
close bad: -1 fd out of range or not open
stat f 12 0
stat dir 1
dirwstat: 0
stat old name: -1 file does not exist
chdir: 0
open relative: 0
fd2path: 0
/tmp/sc/g
pipe: 0
write pipe: 8
pipe read through
dup: 9
pipe read dup'd
mkdir d: 3
mkdir e: 3
bind: 0
open through bind: 0
unmount: 0
open after unmount: -1 file does not exist
mount: 0
open through mount: 0
unmount mount: 0
remove: 0
remove again: -1 file does not exist
child
wait 1 1
wait []
wait none: -1 no living children
from exec
exec missing: -1 file does not exist
sleep: 0
my error 7
brk huge: -1 brk: no more memory (the limit is 64 MB)
sbrk: 0
rfork mem: -1 rfork: RFMEM: j processes do not share memory
rfork names: 0
'''


def test_each_system_call(sys):
    sys.out('mkdir -p /tmp/sc')
    assert build(sys, 'sc', SYSCALLS)['status'] == ''
    r = sys.run('/tmp/c/sc')
    assert r['err'] == '' and r['status'] == '', r
    want = SYSCALLS_OUT.splitlines()
    got = r['out'].splitlines()
    assert got == want, '\n'.join(a + '  |  ' + b for a, b in zip(got, want) if a != b)


@pytest.mark.parametrize('body,status', [
    ('read(0, (void*)16, 10);', r'sys: bad address in syscall pc=0x[0-9a-f]+'),
    ('char b[8]; write(1, b, 1<<30);', r'sys: bad address in syscall'),
    ('write(1, (void*)0x7ffffff0, 100);', r'sys: bad address in syscall'),
    ('open((char*)0x50000000, OREAD);', r'sys: bad address in syscall'),
    ('char b[8]; read(0, b, -5);', r'sys: bad address in syscall'),
    ('*(int*)0 = 1;', r'sys: trap: fault write addr=0x0 pc=0x[0-9a-f]+'),
    ('print("%d", *(int*)0x7fff0000);', r'sys: trap: fault read addr=0x7fff0000'),
    ('void (*f)(void); f = (void(*)(void))0x1234; f();', r'sys: trap: fault read addr=0x1234'),
    ('*(char*)main = 0;', r'sys: trap: fault write addr=0x4'),
    ('void (*f)(void); f = (void(*)(void))((char*)main + 1); f();', r'sys: trap: '),
    ('int z; z = 0; print("%d", 1/z);', r'sys: trap: divide error'),
    ('rec(1);', r'sys: trap: stack overflow'),
    ('char *p; p = malloc(100<<20); print("%d\\n", p == nil); exits(nil);', r''),
])
def test_hostile_pointers_kill_only_the_program(sys, body, status):
    src = '#include <u.h>\n#include <libc.h>\nint rec(int n) { int a[64]; a[0] = n; return rec(n+1) + a[0]; }\nvoid main(void)\n{\n\t%s\n\texits("survived");\n}\n' % body
    assert build(sys, 'h', src)['status'] == ''
    got = []
    for vm in ['wasm', 'interp']:
        r = sys.run('jvm=%s /tmp/c/h' % vm)
        assert (status and re.match(status, r['status'])) or (status == '' and r['status'] == '' and r['out'] == '1\n'), (vm, r)
        got.append(r['status'])
    assert got[0] == got[1], 'the backends disagree: %r' % got
    assert sys.out('echo still here') == 'still here\n'
    if status.startswith('sys: trap'):
        assert sys.page.evaluate('P9.K.kmesg.some(l => l.includes("sys: trap"))')


def test_infinite_loop_is_preempted_and_killed_by_control_c(sys):
    assert build(sys, 'loop', '#include <u.h>\n#include <libc.h>\nvoid main(void) { int i; for(i = 0;; i++) ; }\n')['status'] == ''
    sys.line('/tmp/c/loop')
    wait_until(lambda: 'loop' in sys.out('ps'))
    t0 = time.time()
    for _ in range(10):
        sys.page.evaluate('1+1')
        assert sys.out('echo x') == 'x\n'
    assert time.time() - t0 < 3, 'the page froze'
    sys.page.keyboard.press('Control+c')
    wait_until(lambda: 'loop' not in sys.out('ps'))


NOTES = r'''#include <u.h>
#include <libc.h>

int count;

void
handler(void *u, char *msg)
{
	USED(u);
	count++;
	fprint(2, "note %d: %s\n", count, msg);
	if(count < 3)
		noted(NCONT);
	noted(NDFLT);
}

void
main(void)
{
	long r;
	int seen;

	notify(handler);
	r = sleep(100000);
	fprint(2, "sleep %ld %r\n", r);
	seen = count;
	for(;;)
		if(count != seen){
			fprint(2, "continued after note %d\n", count);
			seen = count;
		}
}
'''


def test_notes_reach_the_handler_between_instructions(sys):
    assert build(sys, 'notes', NOTES)['status'] == ''
    sys.out('/tmp/c/notes >[2]/tmp/c/notes.out &')
    pid = sys.out('echo $apid').strip()
    time.sleep(0.3)
    sys.out('echo hello >/proc/%s/note' % pid)
    wait_until(lambda: 'sleep -1' in sys.out('cat /tmp/c/notes.out'))
    sys.out('echo again >/proc/%s/note' % pid)
    wait_until(lambda: 'continued after note 2' in sys.out('cat /tmp/c/notes.out'))
    sys.out('echo third >/proc/%s/note' % pid)
    wait_until(lambda: pid not in sys.out('ls /proc').split('\n') and True or False)
    assert sys.out('cat /tmp/c/notes.out') == 'note 1: hello\nsleep -1 interrupted\nnote 2: again\ncontinued after note 2\nnote 3: third\n'


def test_fork_bomb_is_capped(sys):
    src = r'''#include <u.h>
#include <libc.h>
void
main(void)
{
	int i;

	for(i = 0; i < 12; i++)
		if(fork() < 0)
			break;
	sleep(300);
	exits(nil);
}
'''
    assert build(sys, 'bomb', src)['status'] == ''
    before = len(sys.out('ls /proc').split())
    sys.run('/tmp/c/bomb')
    t0 = time.time()
    assert sys.out('echo alive') == 'alive\n'
    assert time.time() - t0 < 5
    wait_until(lambda: len(sys.out('ls /proc').split()) <= before + 2, timeout=30)
    wait_until(lambda: sys.page.evaluate('P9.J.inuse') < (2 << 20), timeout=30)


def test_c_reads_devices_and_dials_another_tab(tabs):
    a, b = tabs
    a.out('mkdir -p /tmp/srv; echo served by A >/tmp/srv/hello')
    a.out('exportfs -R /tmp/srv')
    src = r'''#include <u.h>
#include <libc.h>

void
main(void)
{
	char buf[64], dir[64];
	int fd, n;

	fd = open("/dev/sys/cores", OREAD);
	n = read(fd, buf, sizeof buf - 1);
	buf[n] = 0;
	print("cores %s", buf);
	close(fd);
	fd = dial("tab!A!9fs", nil, dir, nil);
	if(fd < 0)
		sysfatal("dial: %r");
	print("dialled %s\n", dir);
	if(mount(fd, -1, "/n/a", MREPL, "") < 0)
		sysfatal("mount: %r");
	fd = open("/n/a/hello", OREAD);
	n = read(fd, buf, sizeof buf - 1);
	buf[n] = 0;
	print("%s", buf);
	exits(nil);
}
'''
    b.out('mkdir -p /n/a')
    assert build(b, 'dialer', src)['status'] == ''
    r = b.run('/tmp/c/dialer')
    cores = b.out('cat /dev/sys/cores')
    assert r['status'] == '', r
    assert r['out'].splitlines()[0] == 'cores ' + cores.strip()
    assert re.match(r'dialled /net/tab/\d+$', r['out'].splitlines()[1])
    assert r['out'].splitlines()[2] == 'served by A'


def test_mk_builds_the_c_programs(sys):
    """the edit-build-run cycle, all in the page: mk in /sys/src/cmd"""
    sys.page.set_default_timeout(60000)
    assert sys.run('mkdir -p $home/src; cp -r /sys/src/cmd $home/src/cmd')['err'] == ''
    r = sys.run('cd $home/src/cmd; mk')
    assert r['status'] == '', r
    for t in ['cat', 'echo', 'grep', 'ls', 'wc']:
        assert 'jc %s.c' % t in r['out'] and 'jl -o j.%s %s.j' % (t, t) in r['out']
    r = sys.run('cd $home/src/cmd; mk')
    assert r['status'] == '' and 'jc' not in r['out'] and 'jl' not in r['out'], r
    assert sys.run('cd $home/src/cmd; mk install')['status'] == ''
    assert sys.out('ls /j/bin') == '/j/bin/cat\n/j/bin/echo\n/j/bin/grep\n/j/bin/ls\n/j/bin/wc\n'
    assert sys.out('/j/bin/echo hello  from C') == 'hello from C\n'
    assert sys.out('/j/bin/echo -n x') == 'x'
    assert sys.out('/j/bin/cat /lib/namespace | /j/bin/grep -c bind') == sys.out('grep -c bind /lib/namespace')
    assert sys.out('/j/bin/wc /lib/namespace').split()[:3] == sys.out('wc /lib/namespace').split()[:3]
    assert sys.out('cd $home/src/cmd; /j/bin/ls mkfile cat.c') == 'mkfile\ncat.c\n'
    assert '-rw-rw-r--' in sys.out('cd $home/src/cmd; /j/bin/ls -l mkfile')
    assert sys.out('cd $home/src/cmd; /j/bin/ls | /j/bin/grep -n "^w"').startswith(sys.out('ls $home/src/cmd | grep -n "/w"')[:2])
    time.sleep(1.1)
    put(sys, '/usr/glenda/src/cmd/echo.c', sys.out('cat $home/src/cmd/echo.c').replace('if(!nflag)', 'write(1, "C: ", 3);\n\tif(!nflag)'))
    r = sys.run('cd $home/src/cmd; mk install')
    assert 'jc echo.c' in r['out'] and 'jc cat.c' not in r['out'], r
    assert sys.out('echo hi | /j/bin/cat; /j/bin/echo again') == 'hi\nC: again\n'
    assert sys.out('ns | grep /j/bin') == "bind -a /j/bin /bin\n"


def test_c_cat_in_a_pipe_with_rc_programs(sys):
    src = (pathlib.Path(__file__).resolve().parent / 'cc').joinpath('..', '..', 'src', 'jlibc.js').resolve().read_text()
    m = re.search(r"C\('cat\.c', String\.raw`\n(.*?)`\);", src, re.S)
    assert build(sys, 'cat', m.group(1))['status'] == ''
    sys.out('seq 1 2000 >/tmp/c/n')
    assert sys.out('/tmp/c/cat /tmp/c/n | grep 7 | wc -l').strip() == sys.out('grep 7 /tmp/c/n | wc -l').strip()
    assert sys.out('seq 1 5 | /tmp/c/cat | sed 2q') == '1\n2\n'
    assert sys.out('/tmp/c/cat /tmp/c/n /tmp/c/n | wc -c').strip() == str(2 * len(''.join('%d\n' % i for i in range(1, 2001))))
    r = sys.run('/tmp/c/cat /tmp/c/missing')
    assert r['status'] == "can't open /tmp/c/missing: file does not exist", r
    assert r['err'] == "cat: can't open /tmp/c/missing: file does not exist\n"


def test_library_is_compiled_once_and_kept(sys):
    assert build(sys, 'hello', HELLO)['status'] == ''
    assert sys.page.evaluate('P9.jlibctime') > 0
    sys.page.evaluate('P9.jlibctime = 0')
    assert sys.run('cd /tmp/c; jl -o hello2 hello.j')['status'] == ''
    assert sys.page.evaluate('P9.jlibctime') == 0, 'compiled again'
    assert sys.out('ls /j/lib') == '/j/lib/libc.a\n'
    assert sys.out('/tmp/c/hello2') == 'hello, world\n'
    sys.out('echo junk >/j/lib/libc.a')
    assert sys.run('cd /tmp/c; jl -o hello3 hello.j')['status'] == ''
    assert sys.page.evaluate('P9.jlibctime') > 0
    assert sys.out('/tmp/c/hello3') == 'hello, world\n'


def test_fuzz_exec_and_jc(sys):
    """random bytes as binaries, damaged binaries, random source: errors
    and traps, never a page error, and the system goes on"""
    sys.page.set_default_timeout(60000)
    assert build(sys, 'hello', HELLO)['status'] == ''
    rng = random.Random(12)
    sys.page.evaluate('''async (seed) => {
        let s = seed;
        const r = () => (s = (s * 1103515245 + 12345) >>> 0) >>> 8;
        for (let k = 0; k < 40; k++) {
            const n = 32 + r() % 2000, b = new Uint8Array(n);
            for (let i = 0; i < n; i++) b[i] = r() & 0xff;
            if (k % 2 === 0) { b[0] = 0; b[1] = 0; b[2] = 0x0d; b[3] = 0x2b; }
            if (k % 4 === 0) { const v = new DataView(b.buffer); v.setUint32(4, r() % 4000, false); v.setUint32(8, r() % 100, false); v.setUint32(20, 0x41000 + r() % 100, false); }
            await __t.fs.write('/tmp/c/rand' + k, b);
        }
    }''', rng.randrange(1 << 30))
    sys.out('chmod +x /tmp/c/rand*')
    for k in range(40):
        r = sys.run('/tmp/c/rand%d' % k)
        assert r['status'] != '', r
    hello = sys.page.evaluate('''async () => Array.from(await __t.call("return await p.readfile('/tmp/c/hello')"))''')
    for k in range(30):
        b = bytearray(hello)
        for _ in range(1 + k % 5):
            i = rng.randrange(32, len(b))
            b[i] = rng.randrange(256)
        sys.page.evaluate('([p, b]) => __t.fs.write(p, new Uint8Array(b))', ['/tmp/c/mut%d' % k, list(b)])
        sys.out('chmod +x /tmp/c/mut%d' % k)
        sys.run('/tmp/c/mut%d >/dev/null >[2=1] & pid=$apid; sleep 0.05; echo kill >/proc/$pid/ctl' % k)
    toks = ['int', 'char', 'x', 'y', '(', ')', '{', '}', ';', '=', '+', '*', '[', ']', '1', '0x7fffffff', '"s"', "'c'", ',', 'if', 'while', 'return', 'struct', 'S', '->', '.', '#define', '#if', '\n', 'f', '&', '!', '?', ':', 'sizeof', 'typedef', 'void', '...', '##', '#']
    for k in range(60):
        src = ' '.join(rng.choice(toks) for _ in range(rng.randrange(1, 80)))
        put(sys, '/tmp/c/fz.c', src)
        r = sys.run('cd /tmp/c; jc fz.c')
        assert r['status'] == '' or re.match(r'fz\.c:\d+: |/tmp/c/fz\.c|fz\.c: ', r['status']), (src, r)
    wait_until(lambda: not [l for l in sys.out('ps').splitlines() if 'mut' in l or 'rand' in l], timeout=20)
    assert sys.out('echo fine') == 'fine\n'
    assert not sys.page._errors, sys.page._errors


def test_c_binary_from_another_tab(tabs):
    """a binary is a file: tab B runs one it reads from tab A over 9P"""
    a, b = tabs
    assert build(a, 'hello', HELLO, d='/usr/glenda/c')['status'] == ''
    a.out('exportfs -R /usr/glenda/c')
    b.out('srv A; mkdir -p /n/A; mount /srv/A /n/A')
    r = b.run('/n/A/hello')
    assert r == {'out': 'hello, world\n', 'err': '', 'status': ''}, r
    assert b.run('/n/A/hello | wc -l')['out'].strip() == '1'


def test_c_under_cpu(page, http_url):
    """the same binary runs in the cpu worker, a second kernel with the
    machine: the terminal's /dev and home are its own"""
    from conftest import Sys
    s = Sys(page, page._errors).boot(http_url)
    page.set_default_timeout(60000)
    assert build(s, 'hello', HELLO, d='/usr/glenda/c')['status'] == ''
    s.line("cpu -c 'echo $cputype; $home/c/hello; echo end-of-cpu'")
    wait_until(lambda: '\nend-of-cpu\n' in s.screen(), timeout=15)
    scr = s.screen()
    assert '\nworker\nhello, world\nend-of-cpu\n' in scr, scr
    wait_until(lambda: 'cpu' not in s.out('ps'))


def test_a_long_program_moves_to_wasm(sys):
    """by default a program starts interpreted; one that runs long is
    translated in the background and finishes in wasm, with the same
    answer as the interpreter gives"""
    src = r'''#include <u.h>
#include <libc.h>
void
main(int argc, char *argv[])
{
	int i, j, s;

	s = 0;
	for(i = 0; i < atoi(argv[1]); i++)
		for(j = 0; j < 1000; j++)
			s += i ^ j;
	print("%d\n", s);
	exits(nil);
}
'''
    assert build(sys, 'long', src)['status'] == ''
    sys.page.evaluate('P9.J.wcache.clear()')
    assert sys.out('/tmp/c/long 10') == sys.out('jvm=interp /tmp/c/long 10')
    assert sys.page.evaluate('P9.J.wcache.size') == 0, 'a short run was translated'
    want = sys.out('jvm=interp /tmp/c/long 3000')
    assert sys.out('/tmp/c/long 3000') == want
    assert sys.page.evaluate('P9.J.wcache.size') == 1
    assert sys.out('jvm=wasm /tmp/c/long 3000') == want


UREG = r'''#include <u.h>
#include <libc.h>
#include <ureg.h>

int zero;

void
recover(void)
{
	print("recovered\n");
	exits("recovered");
}

void
handler(void *v, char *msg)
{
	Ureg *u;

	u = v;
	print("note: %s\n", msg);
	print("pc %d sp %d\n", u->pc > 0x41000, u->sp > 0x1000 && u->sp < 0x41000);
	if(strncmp(msg, "sys: trap: divide error", 23) == 0){
		u->pc = (ulong)recover;
		noted(NCONT);
	}
	noted(NDFLT);
}

void
main(void)
{
	notify(handler);
	print("%d\n", 1 / zero);
	print("not reached\n");
	exits(nil);
}
'''


def test_traps_reach_the_handler_with_a_ureg(sys):
    """as in Plan 9, a trap is a note: the handler gets the registers as a
    Ureg, and noted(NCONT) goes on with whatever they then say"""
    assert build(sys, 'ureg', UREG)['status'] == ''
    for vm in ['wasm', 'interp']:
        r = sys.run('jvm=%s /tmp/c/ureg' % vm)
        assert r['status'] == 'recovered', (vm, r)
        out = r['out'].splitlines()
        assert out[0].startswith('note: sys: trap: divide error pc=0x') and out[1:] == ['pc 1 sp 1', 'recovered'], (vm, r)
    src = UREG.replace('print("note: %s\\n", msg);', 'print("note: %s\\n", msg); *(int*)0 = 1;')
    assert build(sys, 'ureg2', src)['status'] == ''
    assert sys.run('/tmp/c/ureg2')['status'].startswith('sys: trap: fault write addr=0x0')


def test_offsets_and_lengths_have_64_bits(sys):
    src = r'''#include <u.h>
#include <libc.h>
void
main(void)
{
	int fd;
	char buf[8];
	Dir *d;


	fd = create("/tmp/c/big", ORDWR, 0664);
	write(fd, "abc", 3);
	print("%lld\n", seek(fd, 1LL << 33, 0));
	print("%lld\n", seek(fd, -(1LL << 33) + 1, 1));
	print("%ld\n", pread(fd, buf, 8, 1LL << 40));
	print("%ld", pread(fd, buf, 1, 2));
	print(" %c\n", buf[0]);
	d = dirfstat(fd);
	print("%lld %d\n", d->length, d->qid.path != 0);
	exits(nil);
}
'''
    assert build(sys, 'seek', src)['status'] == ''
    assert sys.out('/tmp/c/seek') == '8589934592\n1\n0\n1 c\n3 1\n'


def test_mathematics(sys):
    src = r'''#include <u.h>
#include <libc.h>
void
main(void)
{
	double x;
	int e;

	x = 0.75;
	print("%.12f %.12f %.12f\n", exp(log(x)), sin(x)*sin(x) + cos(x)*cos(x), atan2(1, 1) * 4);
	print("%.12f %.12f %.12f\n", tan(x) - sin(x)/cos(x), asin(sin(x)), sinh(x) - (exp(x) - exp(-x))/2);
	print("%g %g %g %g\n", hypot(3, 4), log10(1000), ldexp(0.5, 4), frexp(48, &e));
	print("%d %g\n", e, modf(-3.75, &x));
	print("%g %d %d %d %d\n", x, isNaN(NaN()), isInf(Inf(1), 1), isInf(Inf(-1), 1), isNaN(sqrt(-1)));
	print("%f %f %e %g\n", Inf(1), Inf(-1), NaN(), -0.0);
	exits(nil);
}
'''
    assert build(sys, 'm', src)['status'] == ''
    assert sys.out('/tmp/c/m') == ('0.750000000000 1.000000000000 3.141592653590\n0.000000000000 0.750000000000 0.000000000000\n'
                                   '5 3 8 0.75\n6 -0.75\n-3 1 1 0 1\n+Inf -Inf NaN -0\n')
