# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Regression: files written in the home directory survive a reload."""


def test_home_file_survives_reload(sys):
    sys.out('cd; echo keep me > note.txt; mkdir -p proj; echo x > proj/y')
    sys.page.wait_for_timeout(600)
    sys.reload()
    assert sys.out('cd; cat note.txt') == 'keep me\n'
    assert sys.out('cd; cat proj/y') == 'x\n'


def test_removed_file_stays_removed(sys):
    sys.out('cd; echo a > gone.txt')
    sys.page.wait_for_timeout(600)
    sys.reload()
    sys.out('cd; rm gone.txt')
    sys.page.wait_for_timeout(600)
    sys.reload()
    assert sys.run('cd; cat gone.txt')['status'] != ''


def test_migration_from_old_sh_fs(page):
    """Files of the old single-file shell move to the home directory once;
    the old key is kept until migrate -c."""
    import json
    from conftest import FILE_URL, Sys
    old = {'v': 1, 'content': {
        'root': {'type': 'd', 'perm': 'drwx------', 'own': 'root root', 'size': 4096, 'mtime': 'Jan  1 00:00', 'content': {
            'notes.txt': {'type': 'f', 'perm': '-rw-r--r--', 'own': 'root root', 'size': 6, 'mtime': 'Nov 20 10:00', 'content': 'hello\n'},
            '.bashrc': {'type': 'f', 'perm': '-rw-r--r--', 'own': 'root root', 'size': 3, 'mtime': 'Jan  1 00:00', 'content': 'x\n'},
            'proj': {'type': 'd', 'perm': 'drwxr-xr-x', 'own': 'root root', 'size': 4096, 'mtime': 'Nov 20 10:00', 'content': {
                'a.c': {'type': 'f', 'perm': '-rw-r--r--', 'own': 'root root', 'size': 4, 'mtime': 'Nov 21 09:00', 'content': 'int\n'}}}}},
        'etc': {'type': 'd', 'perm': 'drwxr-xr-x', 'own': 'root root', 'size': 4096, 'mtime': 'Jan  1 00:00', 'content': {
            'passwd': {'type': 'f', 'perm': '-rw-r--r--', 'own': 'root root', 'size': 5, 'mtime': 'Jan  1 00:00', 'content': 'base\n'},
            'mine': {'type': 'f', 'perm': '-rw-r--r--', 'own': 'root root', 'size': 3, 'mtime': 'Nov 22 08:00', 'content': 'me\n'}}}}}
    page.add_init_script('''(() => { if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1'); localStorage.setItem('sh_fs', %s); } })()''' % json.dumps(json.dumps(old)))
    s = Sys(page, page._errors).boot()
    assert s.out('cat /usr/glenda/notes.txt') == 'hello\n'
    assert s.out('cat /usr/glenda/proj/a.c') == 'int\n'
    assert s.out('cat /usr/glenda/oldroot/etc/mine') == 'me\n'
    assert s.run('cat /usr/glenda/.bashrc')['status'] != ''
    assert s.run('cat /usr/glenda/oldroot/etc/passwd')['status'] != ''
    assert 'still kept' in s.out('migrate')
    page.wait_for_timeout(500)
    s.reload()
    assert s.out('cat /usr/glenda/notes.txt') == 'hello\n'
    assert 'removed' in s.out('migrate -c')
    assert page.evaluate('localStorage.getItem("sh_fs")') is None
