# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Regression: the vim-like editor, driven through the real keyboard."""
import pytest


def edit(sys, name, *keys):
    sys.line('vim /tmp/' + name)
    sys.page.wait_for_timeout(150)
    sys.keys(*keys)
    sys.page.wait_for_timeout(150)
    return sys.run('cat /tmp/' + name)['out']


def test_insert_and_write_quit(sys):
    assert edit(sys, 'a', 'i', 'hello', '<Escape>', ':wq', '<Enter>') == 'hello\n'


def test_open_existing_and_append(sys):
    sys.out('cd /tmp; echo one > b')
    assert edit(sys, 'b', 'A', ' two', '<Escape>', 'o', 'three', '<Escape>', ':x', '<Enter>') == 'one two\nthree\n'


def test_dd_p_u(sys):
    sys.out('cd /tmp; echo 1 > c; echo 2 >> c; echo 3 >> c')
    assert edit(sys, 'c', 'dd', 'p', ':wq', '<Enter>') == '2\n1\n3\n'


def test_undo_redo(sys):
    sys.out('cd /tmp; echo abc > d')
    assert edit(sys, 'd', 'x', 'x', 'u', ':wq', '<Enter>') == 'bc\n'
    assert edit(sys, 'd', 'x', 'u', '<Control+r>', ':wq', '<Enter>') == 'c\n'


def test_counts_and_motions(sys):
    sys.out('cd /tmp; echo one two three four > e')
    assert edit(sys, 'e', '2dw', ':wq', '<Enter>') == 'three four\n'
    assert edit(sys, 'e', 'w', 'D', ':wq', '<Enter>') == 'three \n'


def test_change_word_and_replace(sys):
    sys.out('cd /tmp; echo foo bar > f')
    assert edit(sys, 'f', 'cw', 'baz', '<Escape>', 'w', 'rX', ':wq', '<Enter>') == 'baz Xar\n'


def test_yank_put_and_join(sys):
    sys.out('cd /tmp; echo a > g; echo b >> g')
    assert edit(sys, 'g', 'yy', 'G', 'p', 'gg', 'J', ':wq', '<Enter>') == 'a b\na\n'


def test_search(sys):
    sys.out('cd /tmp; echo x > h; echo target >> h; echo y >> h')
    assert edit(sys, 'h', '/targ', '<Enter>', 'D', ':wq', '<Enter>') == 'x\n\ny\n'


def test_substitute(sys):
    sys.out('cd /tmp; echo aaa > i; echo aba >> i')
    assert edit(sys, 'i', ':%s/a/z/g', '<Enter>', ':wq', '<Enter>') == 'zzz\nzbz\n'
    assert edit(sys, 'i', ':s/z/q/', '<Enter>', ':wq', '<Enter>') == 'qzz\nzbz\n'


def test_tilde_and_X(sys):
    sys.out('cd /tmp; echo abc > j')
    assert edit(sys, 'j', '~', '$', 'X', ':wq', '<Enter>') == 'Ac\n'


def test_quit_refuses_when_dirty(sys):
    sys.out('cd /tmp; echo keep > k')
    sys.line('vim /tmp/k')
    sys.page.wait_for_timeout(150)
    sys.keys('x', ':q', '<Enter>')
    assert 'E37' in sys.page.inner_text('#vim')
    sys.keys(':q!', '<Enter>')
    sys.page.wait_for_timeout(150)
    assert sys.out('cat /tmp/k') == 'keep\n'


def test_ZZ_and_autoindent(sys):
    assert edit(sys, 'l', 'i', '  a', '<Enter>', 'b', '<Escape>', 'ZZ') == '  a\n  b\n'


def test_set_number(sys):
    sys.out('cd /tmp; echo a > m')
    sys.line('vim /tmp/m')
    sys.page.wait_for_timeout(150)
    sys.keys(':set nu', '<Enter>')
    assert '1 a' in sys.page.inner_text('#vim')
    sys.keys(':q', '<Enter>')


def test_returns_to_shell(sys):
    edit(sys, 'n', 'i', 'z', '<Escape>', ':wq', '<Enter>')
    sys.line('echo back > /tmp/o')
    sys.page.wait_for_timeout(200)
    assert sys.out('cat /tmp/o') == 'back\n'
