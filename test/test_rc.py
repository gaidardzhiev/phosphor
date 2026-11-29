# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""rc conformance, from the examples of the rc manual and paper."""
import pytest

CASES = [
    ("echo hello", "hello\n"),
    ("a=(x y z); echo $a", "x y z\n"),
    ("a=(x y z); echo $#a", "3\n"),
    ("a=(x y z); echo $a(2)", "y\n"),
    ("a=(x y z); echo $a(2-)", "y z\n"),
    ("a=(x y z); echo $\"a", "x y z\n"),
    ("a=(x y z); b=$\"a; echo $#b", "1\n"),
    ("echo (a b)^(1 2)", "a1 b2\n"),
    ("echo (a b)^c", "ac bc\n"),
    ("x=foo; echo $x.c", "foo.c\n"),
    ("x=foo; echo pre$x", "prefoo\n"),
    ("echo 'it''s'", "it's\n"),
    ("echo a ^ b", "ab\n"),
    ("a=(); echo $#a", "0\n"),
    ("if(~ abc a*) echo yes", "yes\n"),
    ("if(~ abc b*) echo yes; if not echo no", "no\n"),
    ("~ x '*'; echo $status", "no match\n"),
    ("for(i in 1 2 3) echo $i", "1\n2\n3\n"),
    ("i=0; while(! ~ $i 3) { echo $i; i=`{echo $i | tr 012 123} }", "0\n1\n2\n"),
    ("switch(foo){case f*\n echo f\ncase *\n echo other\n}", "f\n"),
    ("switch(bar){case f*\n echo f\ncase *\n echo other\n}", "other\n"),
    ("fn greet { echo hi $1 }; greet you", "hi you\n"),
    ("fn n { echo $#* }; n a b c", "3\n"),
    ("echo `{echo a b c}", "a b c\n"),
    ("x=`{echo a b c}; echo $#x", "3\n"),
    ("true && echo y", "y\n"),
    ("false || echo n", "n\n"),
    ("! false && echo neg", "neg\n"),
    ("{ echo a; echo b } | wc -l | tr -d ' '", "2\n"),
    ("echo err >[1=2] | wc -l | tr -d ' '", "0\n"),
    ("x=1 { echo $x }; echo $#x", "1\n0\n"),
    ("cat <<EOF\nline $USER\n  two\nEOF", "line \n  two\n"),
    ("v=val; cat <<EOF\n$v\nEOF", "val\n"),
    ("v=val; cat <<'EOF'\n$v\nEOF", "$v\n"),
    ("cat <{echo from proc}", "from proc\n"),
    ("cmp <{echo a} <{echo a} && echo same", "same\n"),
    ("echo a; # comment\necho b", "a\nb\n"),
    ("echo a \\\n b", "a b\n"),
    ("x=(1 2); x=($x 3); echo $x", "1 2 3\n"),
    ("eval 'echo evaled'", "evaled\n"),
    ("fn f { shift; echo $* }; f a b c", "b c\n"),
    ("echo $#nonexistent", "0\n"),
    ("echo (a b c)(2)", "a2 b2 c2\n"),
    ("whatis cd", "builtin cd\n"),
    ("a=(1 2 3); for(i) echo $i", ""),
    ("echo a\\", "a\n"),
    ("echo a\\\nb", "a b\n"),
    ("echo a\\\n", "a\n"),
]


@pytest.mark.parametrize('src,want', CASES)
def test_rc(sys, src, want):
    r = sys.run(src)
    assert r['out'] == want, (src, r)


def test_status_of_failure(sys):
    r = sys.run('grep zzz /dev/null; echo $status')
    assert r['out'] == 'no matches\n'
    r = sys.run('true; echo $status')
    assert r['out'] == '\n'


def test_pipeline_status(sys):
    r = sys.run('false | true; echo $status')
    assert r['out'].startswith('false|')


def test_syntax_error_is_reported(sys):
    r = sys.run('if(')
    assert 'rc:' in r['err']
    r = sys.run('echo }')
    assert r['err'] != ''


def test_path_is_a_list(sys):
    assert sys.out('echo $path') == '. /bin\n'
    assert sys.out('echo $#path') == '2\n'


def test_redirections(sys):
    sys.out('cd /tmp; echo one > r; echo two >> r')
    assert sys.out('cat < r') == 'one\ntwo\n'
    assert sys.out('cat /nope >[2] /tmp/e; cat /tmp/e').startswith('cat:')
    assert sys.out('{ echo out; echo err >[1=2] } >[2=1] | wc -l').split() == ['2']


def test_exit_status_from_script(sys):
    sys.page.evaluate("__t.fs.write('/tmp/s.rc', 'exit failed\\n')")
    assert sys.out('rc /tmp/s.rc; echo $status') == 'failed\n'


def test_glob_unquoted_only(sys):
    sys.out('cd /tmp; mkdir g; touch g/a1 g/a2')
    assert sys.out('echo g/a*') == 'g/a1 g/a2\n'
    assert sys.out("echo 'g/a*'") == 'g/a*\n'
    assert sys.out("x='g/a*'; echo $x") == 'g/a*\n'
    assert sys.out('echo g/[a]?') == 'g/a1 g/a2\n'
    assert sys.out('echo g/z*') == 'g/z*\n'


def test_deep_recursion_is_bounded(sys):
    r = sys.run('fn f { f }; f')
    assert 'too deep' in r['err']
