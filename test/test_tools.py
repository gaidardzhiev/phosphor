# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 8 tools: golden outputs on known inputs."""
import pytest

TEXT = 'one fish\ntwo fish\nred fish\nblue fish\n{braces} here\n'


@pytest.fixture
def t(sys):
    sys.page.evaluate('s => __t.fs.write("/tmp/f", s)', TEXT)
    return sys


@pytest.mark.parametrize('pat,want', [
    ('fish', 5 * [None]),
    ('^t', ['two fish']),
    ('h$', ['one fish', 'two fish', 'red fish', 'blue fish']),
    ('(one|red) ', ['one fish', 'red fish']),
    ('[b-r]l?ue', ['blue fish']),
    ('{braces}', ['{braces} here']),
    ('e+d', ['red fish']),
    ('^[^ot]', ['red fish', 'blue fish', '{braces} here']),
    ('x\\.y', []),
])
def test_grep_regexp(t, pat, want):
    r = t.run("grep '%s' /tmp/f" % pat)
    lines = r['out'].splitlines()
    if want == 5 * [None]:
        assert len(lines) == 4
    else:
        assert lines == want, (pat, r)
    assert (r['status'] == '') == bool(lines)


def test_grep_cannot_be_stalled(t):
    t.page.evaluate('() => __t.fs.write("/tmp/a", "a".repeat(30000) + "\\n")')
    r = t.page.evaluate('async () => { const t0 = performance.now(); const r = await __t.run("grep \'(a*)*b\' /tmp/a"); return [performance.now() - t0, r.status]; }')
    assert r[1] == 'no matches' and r[0] < 2000, r


def test_grep_case_and_leftmost_longest(t):
    assert t.out("grep -i 'ONE' /tmp/f") == 'one fish\n'
    assert t.out("echo abcd | sed 's/(a|ab)(c|bcd)/[\\1,\\2]/'") == '[a,bcd]\n'


@pytest.mark.parametrize('script,want', [
    ("s/fish/cat/", 'one cat\ntwo cat\nred cat\nblue cat\n{braces} here\n'),
    ("-n '2,3p'", 'two fish\nred fish\n'),
    ("-n '/two/,/blue/p'", 'two fish\nred fish\nblue fish\n'),
    ("'/fish/!d'", 'one fish\ntwo fish\nred fish\nblue fish\n'),
    ("'/fish/d'", '{braces} here\n'),
    ("'$d'", 'one fish\ntwo fish\nred fish\nblue fish\n'),
    ("'s/(.*) (.*)/\\2 \\1/'", 'fish one\nfish two\nfish red\nfish blue\nhere {braces}\n'),
    ("'s/i/I/g; 1q'", 'one fIsh\n'),
    ("-n '$='", '5\n'),
    ("'y/abc/xyz/' ", 'one fish\ntwo fish\nred fish\nylue fish\n{yrxzes} here\n'),
    ("'2i\\\ninserted' ", 'one fish\ninserted\ntwo fish\nred fish\nblue fish\n{braces} here\n'),
    ("'1a after one' ", 'one fish\nafter one\ntwo fish\nred fish\nblue fish\n{braces} here\n'),
    ("'2,4c\\\nchanged'", 'one fish\nchanged\n{braces} here\n'),
    ("'$!N;s/\\n/ + /'", 'one fish + two fish\nred fish + blue fish\n{braces} here\n'),
    ("-n 'h;n;G;p'", 'two fish\none fish\nblue fish\nred fish\n'),
    ("':a;s/fish/FISH/;ta'", 'one FISH\ntwo FISH\nred FISH\nblue FISH\n{braces} here\n'),
    ("-n '/red/{s/red/RED/;p}'", 'RED fish\n'),
    ("'s/s/S/2'", 'one fish\ntwo fish\nred fish\nblue fish\n{braces} here\n'),
    ("'s/e/E/2'", 'one fish\ntwo fish\nred fish\nblue fish\n{braces} hEre\n'),
])
def test_sed(t, script, want):
    assert t.out('sed ' + script + ' /tmp/f') == want


def test_sed_files_and_errors(t):
    t.out("sed -n '/blue/w /tmp/w' /tmp/f")
    assert t.out('cat /tmp/w') == 'blue fish\n'
    t.out("echo 's/one/1/' >/tmp/script")
    assert t.out('sed -f /tmp/script /tmp/f | sed 1q') == '1 fish\n'
    r = t.run("sed 'k' /tmp/f")
    assert 'unknown command' in r['err'] and r['status'] != ''
    assert t.out("echo a.b | sed 's/\\./-/'") == 'a-b\n'
    assert t.out("printf 'x\\n' | sed 's/x/a\\/b/'") == 'a/b\n'


def ed(t, cmds, file='/tmp/f'):
    t.page.evaluate('s => __t.fs.write("/tmp/edcmds", s)', cmds)
    return t.run('ed ' + file + ' </tmp/edcmds')


def test_ed_prints_and_addresses(t):
    r = ed(t, '1p\n$p\n/red/p\n?one?p\n2,3n\n=\n.=\n/two/+1p\n')
    assert r['out'] == '51\none fish\n{braces} here\nred fish\none fish\n2\ttwo fish\n3\tred fish\n5\n3\nred fish\n'


def test_ed_edits_and_writes(t):
    r = ed(t, ',s/fish/dog/g\n2d\n$a\nlast line\n.\n1i\nfirst\n.\n/blue/m0\nw /tmp/out\nq\n')
    assert r['err'] == ''
    assert t.out('cat /tmp/out') == 'blue dog\nfirst\none dog\nred dog\n{braces} here\nlast line\n'


def test_ed_global_undo_and_errors(t):
    r = ed(t, 'g/fish/s/ fish//\nw /tmp/out\nu\n,p\nv/fish/d\nw /tmp/out2\nq\nzz\nh\n')
    assert t.out('cat /tmp/out') == 'one\ntwo\nred\nblue\n{braces} here\n'
    assert 'one fish\ntwo fish' in r['out']
    assert t.out('cat /tmp/out2') == 'one fish\ntwo fish\nred fish\nblue fish\n'
    r = ed(t, '1d\nq\nq\n')
    assert '?' in r['out']
    r = ed(t, 'k\nh\nq\n')
    assert '?\n' in r['out'] and 'bad mark' in r['out']


def test_ed_global_with_repeated_lines(t):
    t.page.evaluate('() => __t.fs.write("/tmp/rep", "x\\ny\\nx\\nx\\ny\\n")')
    ed(t, 'g/x/d\nw\nq\n', '/tmp/rep')
    assert t.out('cat /tmp/rep') == 'y\ny\n'
    t.page.evaluate('() => __t.fs.write("/tmp/rep", "x\\ny\\nx\\n")')
    ed(t, 'g/x/t$\nw\nq\n', '/tmp/rep')
    assert t.out('cat /tmp/rep') == 'x\ny\nx\nx\nx\n'


@pytest.mark.parametrize('script,want', [
    ("x/fish/ c/cat/", 'one cat\ntwo cat\nred cat\nblue cat\n{braces} here\n'),
    (",x/[a-z]+/ g/^(one|two)$/ c/N/", 'N fish\nN fish\nred fish\nblue fish\n{braces} here\n'),
    (",x v/fish/ d", 'one fish\ntwo fish\nred fish\nblue fish\n'),
    (",y/fish/ x/[a-z]+/ c/X/", 'X fish\nX fish\nX fish\nX fish\n{X} X\n'),
    ("2,3d", 'one fish\nblue fish\n{braces} here\n'),
    ("/red/,/blue/ s/ fish/!/g", 'one fish\ntwo fish\nred!\nblue fish\n{braces} here\n'),
    ("$-1 i/inserted\\n/", 'one fish\ntwo fish\nred fish\nblue fish\ninserted\n{braces} here\n'),
    ("1m$", 'two fish\nred fish\nblue fish\n{braces} here\none fish\n'),
    ("1t2", 'one fish\ntwo fish\none fish\nred fish\nblue fish\n{braces} here\n'),
    (",x/fish/ { i/[/ a/]/ }", 'one [fish]\ntwo [fish]\nred [fish]\nblue [fish]\n{braces} here\n'),
    ("0 i/top\\n/", 'top\none fish\ntwo fish\nred fish\nblue fish\n{braces} here\n'),
    ("/two/+1 c/RED FISH\\n/", 'one fish\ntwo fish\nRED FISH\nblue fish\n{braces} here\n'),
    (",s/(.)(.)sh/\\2\\1sh/g", 'one ifsh\ntwo ifsh\nred ifsh\nblue ifsh\n{braces} here\n'),
    ("3 | tr a-z A-Z", 'one fish\ntwo fish\nRED FISH\nblue fish\n{braces} here\n'),
])
def test_ssam(t, script, want):
    t.page.evaluate('s => __t.fs.write("/tmp/script", s)', script)
    assert t.out('ssam -f /tmp/script /tmp/f') == want


def test_sam_interactive(t):
    cmds = ',x/fish/ c/cat/\n/red/\n=\n=#\nw /tmp/out\n,p\n2,3 > wc -l\nu\nw /tmp/out2\nzz\n3,1p\nq\n'
    t.page.evaluate('s => __t.fs.write("/tmp/samcmds", s)', cmds)
    r = t.run('sam /tmp/f </tmp/samcmds')
    out = r['out']
    assert 'red' in out and '3; #16,#19\n' in out and '#16,#19\n' in out
    assert t.out('cat /tmp/out') == 'one cat\ntwo cat\nred cat\nblue cat\n{braces} here\n'
    assert '      2\n' in out or '2\n' in out
    assert t.out('cat /tmp/out2') == TEXT
    assert "?unknown command `z'" in out
    assert '?addresses out of order' in out


def test_sam_changes_in_sequence(t):
    r = t.run("ssam ',x/fish/ { c/a/ c/b/ }' /tmp/f")
    assert 'changes not in sequence' in r['err']


DATA = 'ken 10 unix\nrob 20 plan9\ndmr 30 c\nken 5 go\n'


@pytest.fixture
def d(sys):
    sys.page.evaluate('s => __t.fs.write("/tmp/d", s)', DATA)
    return sys


@pytest.mark.parametrize('prog,want', [
    ('{ print $2, $1 }', '10 ken\n20 rob\n30 dmr\n5 ken\n'),
    ('$2 > 9', 'ken 10 unix\nrob 20 plan9\ndmr 30 c\n'),
    ('{ s += $2 } END { print s, NR, s/NR }', '65 4 16.25\n'),
    ('/plan9/,/c$/ { print NR": "$1 }', '2: rob\n3: dmr\n'),
    ('{ n[$1] += $2 } END { print n["ken"], n["rob"], length(n) }', '15 20 3\n'),
    ('BEGIN { printf "%5.2f|%-4s|%03d|%x|%e|%g|%g\\n", 3.14159, "ab", 7, 255, 12345.678, 0.0001, 1e20 }', ' 3.14|ab  |007|ff|1.234568e+04|0.0001|1e+20\n'),
    ('BEGIN { x = "abc"; print length(x), substr(x, 2), substr(x, 0, 2), index(x, "c"), toupper(x) }', '3 bc a 3 ABC\n'),
    ('{ gsub(/[aeiou]/, "_"); print }', 'k_n 10 _n_x\nr_b 20 pl_n9\ndmr 30 c\nk_n 5 g_\n'),
    ('{ sub(/[0-9]+/, "<&>"); print $2 }', '<10>\n<20>\n<30>\n<5>\n'),
    ('NR == 1 { n = split("a:b:c", p, ":"); print n, p[1] p[3] }', '3 ac\n'),
    ('BEGIN { if (match("xxabcx", /ab+c/)) print RSTART, RLENGTH }', '3 3\n'),
    ('{ $2 = $2 * 2; print }', 'ken 20 unix\nrob 40 plan9\ndmr 60 c\nken 10 go\n'),
    ('BEGIN { OFS = "-" } { $1 = $1; print }', 'ken-10-unix\nrob-20-plan9\ndmr-30-c\nken-5-go\n'),
    ('{ NF = 2; print }', 'ken 10\nrob 20\ndmr 30\nken 5\n'),
    ('function fact(n) { return n <= 1 ? 1 : n * fact(n - 1) } BEGIN { print fact(10) }', '3628800\n'),
    ('function fill(a) { a["x"] = 1 } BEGIN { fill(arr); print arr["x"] }', '1\n'),
    ('BEGIN { while (i < 3) { i++; if (i == 2) continue; print i } }', '1\n3\n'),
    ('BEGIN { for (i = 0; i < 10; i++) { if (i == 3) break }; print i }', '3\n'),
    ('BEGIN { a["x"]; delete a["x"]; print ("x" in a), length(a) }', '0 0\n'),
    ('BEGIN { a[1,2] = 3; for (k in a) { split(k, p, SUBSEP); print p[1], p[2] } }', '1 2\n'),
    ('{ print ($2 < 9) ? "small" : "big" }', 'big\nbig\nbig\nsmall\n'),
    ('BEGIN { print 1 == 1.0, "10" < "9", 10 < 9 }', '1 1 0\n'),
    ('$2 < $3', 'ken 10 unix\nrob 20 plan9\ndmr 30 c\nken 5 go\n'),
    ('BEGIN { print 0.1 + 0.2, 1/3, 2^10, 7 % 3, -2^2 }', '0.3 0.333333 1024 1 -4\n'),
    ('NR == 2 { next } { print $1 } NR == 3 { exit } END { print "end" }', 'ken\ndmr\nend\n'),
    ('BEGIN { "echo hi there" | getline x; print x; while (("echo a; echo b" | getline l) > 0) n++; print n }', 'hi there\n2\n'),
    ('BEGIN { while ((getline l < "/tmp/d") > 0) n++; print n }', '4\n'),
    ('{ print > "/tmp/awkout" } END { close("/tmp/awkout"); while ((getline l < "/tmp/awkout") > 0) c++; print c }', '4\n'),
    ('{ print $1 | "sort -u" }', 'dmr\nken\nrob\n'),
    ('BEGIN { printf "%s=%d\\n", "x", "42abc" }', 'x=42\n'),
    ('BEGIN { x["a"]=1; x["b"]=2; n = 0; for (k in x) n += x[k]; print n }', '3\n'),
    ('length($1) == 3 && $3 ~ /^[a-z]+$/ { c++ } END { print c }', '3\n'),
    ('$3 !~ /9/ { print $3 }', 'unix\nc\ngo\n'),
    ('BEGIN { s = sprintf("%c%c", 65, "bc"); print s }', 'Ab\n'),
    ('BEGIN { x[1]; if (x[2] == "") n = 0; if (3 in x) n = 9; for (k in x) n++; print n, length(x) }', '2 2\n'),
])
def test_awk(d, prog, want):
    d.page.evaluate('s => __t.fs.write("/tmp/prog", s)', prog)
    assert d.out('awk -f /tmp/prog /tmp/d') == want


def test_awk_options_and_errors(d):
    assert d.out("echo 'a:b:c' | awk -F: '{ print $2 }'") == 'b\n'
    assert d.out("awk -v x=5 'BEGIN { print x + 1 }'") == '6\n'
    assert d.out("awk '{ print n, $1 }' n=1 /tmp/d n=2 /tmp/d | sed -n '1p;5p'") == '1 ken\n2 ken\n'
    assert d.out("printf 'a b\\n\\nc d\\ne\\n' | awk 'BEGIN { RS = \"\" } { print NR\": \"$1\"/\"$NF }'") == '1: a/b\n2: c/e\n'
    r = d.run("awk '{ print $1 ' /tmp/d")
    assert 'syntax error' in r['err'] and r['status'] != ''
    r = d.run("awk 'BEGIN { print 1/0 }'")
    assert 'division by zero' in r['err']
    assert d.run("awk 'BEGIN { exit 3 }'")['status'] == '3'


def test_awk_runaway_can_be_killed(d):
    d.out("awk 'BEGIN { while (1) n++ }' &")
    d.page.wait_for_timeout(300)
    assert 'awk' in d.out('ps')
    d.out('echo kill >/proc/$apid/ctl')
    d.page.wait_for_timeout(200)
    assert 'awk' not in d.out('ps')


def test_printf_numbers(sys):
    assert sys.out("printf '%e %g %.3f %5d|%-5d|%x\\n' 12345.678 0.00001234 2 42 42 255") == '1.234568e+04 1.234e-05 2.000    42|42   |ff\n'


MKFILE = '''# a tiny project
OBJ=a.o b.o
SRC=${OBJ:%.o=%.c}
prog: $OBJ
	cat $prereq >$target
%.o: %.c
	sed 's/^/compiled: /' $stem.c >$target
srcs:V:
	echo $SRC
clean:V:
	rm -f prog *.o
broken:V: prog
	echo about to fail
	false
	echo not reached
'''


@pytest.fixture
def proj(sys):
    sys.out('mkdir -p /tmp/proj')
    sys.page.evaluate('s => __t.fs.write("/tmp/proj/mkfile", s)', MKFILE)
    sys.out("cd /tmp/proj; echo 'int a;' >a.c; echo 'int b;' >b.c; touch -t 1000 a.c b.c")
    return sys


def test_mk_builds_and_is_up_to_date(proj):
    out = proj.out('cd /tmp/proj; mk')
    assert "sed 's/^/compiled: /' a.c >a.o" in out and 'cat a.o b.o >prog' in out
    assert proj.out('cat /tmp/proj/prog') == 'compiled: int a;\ncompiled: int b;\n'
    assert proj.out('cd /tmp/proj; mk') == "mk: 'prog' is up to date\n"
    assert proj.out('cd /tmp/proj; mk srcs') == 'echo a.c b.c\na.c b.c\n'


def test_mk_rebuilds_what_changed(proj):
    proj.out('cd /tmp/proj; mk; touch -t 1000 a.o b.o prog')
    proj.out("cd /tmp/proj; echo 'int a2;' >a.c; touch -t 2000 a.c")
    out = proj.out('cd /tmp/proj; mk -e')
    assert 'a.c >a.o' in out and 'b.c >b.o' not in out and 'cat a.o b.o >prog' in out
    assert 'a.o out of date: newer a.c' in out
    assert proj.out('sed 1q /tmp/proj/prog') == 'compiled: int a2;\n'


def test_mk_flags_failures_and_unknown(proj):
    out = proj.out('cd /tmp/proj; mk -n')
    assert 'cat a.o b.o >prog' in out
    assert proj.run('ls /tmp/proj/prog')['status'] != ''
    r = proj.run('cd /tmp/proj; mk broken')
    assert 'about to fail' in r['out'].splitlines() and 'not reached' not in r['out'].splitlines()
    assert 'exit status' in r['err'] and r['status'] != ''
    r = proj.run('cd /tmp/proj; mk nothing')
    assert "don't know how to make 'nothing'" in r['err']
    proj.out('cd /tmp/proj; mk; mk clean')
    assert proj.out('cd /tmp/proj; ls').split() == ['a.c', 'b.c', 'mkfile']
    assert proj.out('cd /tmp/proj; mk OBJ=a.o; cat prog') .endswith('compiled: int a;\n')


def test_plumber_routes_files_to_edit(t):
    assert t.out('ls -p /mnt/plumb').split() == ['edit', 'rules', 'send', 'web']
    r = t.run('plumb /tmp/f')
    assert 'no reader on port edit' in r['err']
    t.out('cat /mnt/plumb/edit >/tmp/got &')
    t.page.wait_for_timeout(100)
    t.out('cd /tmp; plumb f:3 f:/red/')
    t.page.wait_for_timeout(100)
    got = t.out('cat /tmp/got')
    assert got == 'plumb\nedit\n/tmp\ntext\naddr=3\n6\n/tmp/fplumb\nedit\n/tmp\ntext\naddr=/red/\n6\n/tmp/f', got
    assert 'no matching plumb rule' in t.run("plumb 'no such thing here'")['err']
    t.out('echo kill >/proc/$apid/ctl')


def test_plumbing_rules_are_live(t):
    rules = "include basic\n\ntype is text\ndata matches 'hello (.*)'\ndata set $1\nplumb to greet\n"
    t.page.evaluate('s => __t.fs.write("/usr/glenda/lib/plumbing", s)', rules)
    t.out('cat /mnt/plumb/greet >/tmp/greet &')
    t.page.wait_for_timeout(100)
    t.out("plumb 'hello world'")
    t.page.wait_for_timeout(100)
    assert t.out('cat /tmp/greet').endswith('\n5\nworld')
    assert 'plumb to greet' in t.out('cat /mnt/plumb/rules')
    t.page.evaluate('() => __t.fs.write("/usr/glenda/lib/plumbing", "type frobs text\\n")')
    t.out("plumb 'hello again'")
    assert 'unknown verb frobs' in t.out('cat /dev/kmesg')
    t.out('echo kill >/proc/$apid/ctl')


def test_plumbed_url_opens_a_tab(t):
    t.page.context.route('https://example.test/**', lambda r: r.fulfill(status=200, body='<p>hi', content_type='text/html'))
    with t.page.context.expect_page() as pg:
        t.out('plumb https://example.test/page')
    assert pg.value.url == 'https://example.test/page'


def putbytes(s, path, data):
    s.page.evaluate('([p, b]) => __t.call("const fd = await p.create(" + JSON.stringify(p) + ", P9.OWRITE, 0o644); await p.write(fd, new Uint8Array(" + JSON.stringify(b) + ")); await p.close(fd);")', [path, list(data)])


def test_tarfs(t):
    t.out('mkdir -p /tmp/src/d; echo a >/tmp/src/a; echo b >/tmp/src/d/b; chmod 755 /tmp/src/a; cd /tmp; tar czf s.tgz src')
    t.out('tarfs /tmp/s.tgz')
    assert t.out('cat /n/tar/src/a /n/tar/src/d/b') == 'a\nb\n'
    assert t.out('ls -l /n/tar/src/a').startswith('--r-xr-xr-x')
    assert t.run('echo x >/n/tar/src/a')['status'] != ''


def test_zipfs(t):
    import io
    import zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr('docs/readme.txt', 'deflated text\n' * 50, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('raw.bin', bytes(range(256)), compress_type=zipfile.ZIP_STORED)
    putbytes(t, '/tmp/x.zip', buf.getvalue())
    t.out('zipfs -m /tmp/z /tmp/x.zip')
    assert t.out('sed 1q /tmp/z/docs/readme.txt') == 'deflated text\n'
    assert t.out('wc -l /tmp/z/docs/readme.txt').split()[0] == '50'
    assert t.out('cmp /tmp/z/raw.bin /tmp/z/raw.bin; ls -l /tmp/z/raw.bin').split()[5] == '256'
    assert 'not a zip file' in t.run('zipfs /tmp/f')['err']


def test_kvfs_persists(sys):
    sys.out('kvfs; echo blue >/n/kv/colour; echo 42 >/n/kv/answer; mv /n/kv/answer /n/kv/reply')
    assert sys.out('ls -p /n/kv').split() == ['colour', 'reply']
    sys.reload()
    sys.out('kvfs')
    assert sys.out('cat /n/kv/colour /n/kv/reply') == 'blue\n42\n'
    sys.out('rm /n/kv/colour')
    sys.reload()
    sys.out('kvfs')
    assert sys.out('ls -p /n/kv').split() == ['reply']
    assert 'no directories' in sys.run('mkdir /n/kv/d')['err']


def test_hellofs_is_forty_lines(sys):
    src = sys.out('cat /bin/hellofs')
    body = src.split('\n', 2)[2]
    assert len(body.strip().split('\n')) <= 40, len(body.strip().split('\n'))
    sys.out('hellofs')
    assert sys.out('cat /n/hello/hello') == 'hello, world\n'
    assert sys.out('cat /n/hello/count; cat /n/hello/count') == '1\n2\n'
    sys.out('echo greeting bonjour >/n/hello/ctl')
    assert sys.out('cat /n/hello/hello /n/hello/ctl') == 'bonjour\ngreeting bonjour\n'
    assert sys.out('ls -p /n/hello/letters').split() == ['0', '1', '2', '3', '4', '5', '6']
    assert sys.out('cat /n/hello/letters/3') == 'j\n'
    assert 'bad command' in sys.run('echo frob >/n/hello/ctl')['err']


def test_winwatch(sys):
    out = sys.out('winwatch')
    assert out.startswith('1 ') and '\n2 ' in out


def test_mk_substitution_names_variables(sys):
    """${TARG:%=$O.%}, the form Plan 9's mkfiles use: the patterns of a
    substitution are expanded too"""
    sys.out('mkdir -p /tmp/sub')
    sys.page.evaluate('s => __t.fs.write("/tmp/sub/mkfile", s)', 'O=j\nTARG=a b\nall:V: ${TARG:%=$O.%}\n\techo $prereq\n$O.%:\n\techo made $target\n')
    assert sys.out('cd /tmp/sub; mk') == 'echo made j.a\nmade j.a\necho made j.b\nmade j.b\necho j.a j.b\nj.a j.b\n'
