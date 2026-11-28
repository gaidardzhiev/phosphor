# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Regression: the behaviour of the original shell that must survive.
Only syntax valid in both the old sh and in rc is used here."""


def lines(s):
    return [l for l in s.split('\n') if l != '']


def test_echo_redirect_cat(sys):
    sys.out('cd /tmp')
    assert sys.out('echo hello world > a.txt && cat a.txt') == 'hello world\n'
    sys.out('echo second >> a.txt')
    assert lines(sys.out('cat a.txt')) == ['hello world', 'second']


def test_pipes_and_filters(sys):
    sys.out('cd /tmp')
    sys.out('echo b > f; echo a >> f; echo c >> f; echo a >> f')
    assert lines(sys.out('sort f')) == ['a', 'a', 'b', 'c']
    assert lines(sys.out('sort -r f')) == ['c', 'b', 'a', 'a']
    assert lines(sys.out('sort -u f')) == ['a', 'b', 'c']
    assert lines(sys.out('sort f | uniq')) == ['a', 'b', 'c']
    assert sys.out('sort f | uniq -c').split() == ['2', 'a', '1', 'b', '1', 'c']
    assert sys.out('cat f | wc -l').split() == ['4']
    assert sys.out('wc -w f').split()[0] == '4'
    assert lines(sys.out('head -n 2 f')) == ['b', 'a']
    assert lines(sys.out('tail -n 1 f')) == ['a']
    assert lines(sys.out('sort < f | head -n 1')) == ['a']


def test_grep(sys):
    sys.out('cd /tmp')
    sys.out('echo Apple > g; echo banana >> g; echo apple pie >> g')
    assert lines(sys.out('grep apple g')) == ['apple pie']
    assert lines(sys.out('grep -i apple g')) == ['Apple', 'apple pie']
    assert lines(sys.out('grep -v apple g')) == ['Apple', 'banana']
    assert sys.out('grep -c a g').strip() == '2'
    assert lines(sys.out('grep -n banana g')) == ['2:banana']
    r = sys.run('grep nothing g')
    assert r['out'] == '' and r['status'] != ''


def test_and_or_status(sys):
    assert sys.run('cat /nonexistent || echo fallback')['out'].endswith('fallback\n')
    r = sys.run('cat /nonexistent && echo never')
    assert 'never' not in r['out'] and r['status'] != ''
    assert r['err'] != ''
    assert sys.out('echo a; echo b') == 'a\nb\n'


def test_files_and_dirs(sys):
    sys.out('cd /tmp')
    sys.out('mkdir -p d1/d2/d3')
    sys.out('touch d1/d2/d3/x')
    assert 'x' in sys.out('ls d1/d2/d3')
    sys.out('cp d1/d2/d3/x y')
    sys.out('mv y z')
    assert 'z' in sys.out('ls').split()
    assert 'y' not in sys.out('ls').split()
    sys.out('cp -r d1 e1')
    assert 'x' in sys.out('ls e1/d2/d3')
    sys.out('rm -r e1')
    r = sys.run('ls e1')
    assert r['status'] != '' and r['err'] != ''
    sys.out('mkdir empty; rmdir empty')
    assert 'empty' not in sys.out('ls').split()
    r = sys.run('rm nothere')
    assert r['status'] != ''
    assert sys.run('rm -f nothere')['status'] == ''


def test_find_and_glob(sys):
    sys.out('cd /tmp; mkdir -p w/v; touch w/a.txt w/b.txt w/v/c.txt w/v/d.log')
    found = sorted(lines(sys.out('find w -name *.txt')))
    assert found == ['w/a.txt', 'w/b.txt', 'w/v/c.txt']
    assert sorted(lines(sys.out('find w -type d'))) == ['w', 'w/v']
    assert sys.out('echo w/*.txt').split() == ['w/a.txt', 'w/b.txt']


def test_cd_pwd(sys):
    sys.out('cd /tmp')
    assert sys.out('pwd') == '/tmp\n'
    sys.out('mkdir -p q/r; cd q/r')
    assert sys.out('pwd') == '/tmp/q/r\n'
    sys.out('cd ../..')
    assert sys.out('pwd') == '/tmp\n'
    sys.out('cd')
    home = sys.out('pwd').strip()
    assert home not in ('/tmp', '')


def test_documented_commands_exist(sys):
    for c in ['ls', 'cat', 'pwd', 'echo', 'file', 'man', 'ps', 'uname', 'whoami',
              'hostname', 'date', 'uptime', 'free', 'df', 'dmesg', 'help', 'history']:
        r = sys.run(c)
        assert 'not found' not in r['err'], c


def test_man(sys):
    assert 'cat' in sys.out('man cat').lower()


def test_uname_and_host_info(sys):
    assert sys.out('uname').strip() != ''
    assert sys.out('date').strip() != ''
    assert sys.out('df').strip() != ''


def test_unknown_command(sys):
    r = sys.run('definitelynotacommand')
    assert r['status'] != '' and 'definitelynotacommand' in r['err']
    assert 'does not exist' in r['err'] or 'not found' in r['err']


def test_typing_at_prompt(sys):
    sys.line('cd /tmp; echo typed > t.txt')
    sys.page.wait_for_timeout(200)
    assert sys.out('cat /tmp/t.txt') == 'typed\n'
