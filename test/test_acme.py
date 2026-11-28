# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 8: the acme-like editor, driven by its files, the mouse and the
keyboard. Acme runs full screen in window 1; the test shell, in its own
window and name space, mounts /srv/acme.glenda to drive it."""
import re

from conftest import wait_until


def frame(s):
    return s.page.evaluate('__t.frame()') or ''


def start(s, cmd):
    s.line(cmd)
    wait_until(lambda: frame(s).startswith('New Putall Exit'))
    s.out('mount /srv/acme.glenda /mnt/acme')


def cell(s, row, col):
    """pixel centre of a frame cell"""
    return s.page.evaluate('''([r, c]) => { const v = document.querySelector('#vtext').getBoundingClientRect();
        const st = getComputedStyle(document.querySelector('#vtext'));
        const lh = parseFloat(st.lineHeight), pl = parseFloat(st.paddingLeft), pt = parseFloat(st.paddingTop);
        const span = document.createElement('span'); span.textContent = 'M'.repeat(100); span.style.visibility = 'hidden';
        document.querySelector('#vtext').appendChild(span); const cw = span.getBoundingClientRect().width / 100; span.remove();
        return [v.left + pl + (c + 0.5) * cw, v.top + pt + (r + 0.5) * lh]; }''', [row, col])


def find(s, text, nth=0):
    rows = frame(s).split('\n')
    hits = [(r, l.index(text)) for r, l in enumerate(rows) if text in l]
    assert len(hits) > nth, (text, rows)
    return hits[nth]


def click(s, text, button='left', nth=0, offset=0):
    r, c = find(s, text, nth)
    x, y = cell(s, r, c + offset)
    s.page.mouse.click(x, y, button=button)
    s.page.wait_for_timeout(150)


def test_acme_files(sys):
    sys.out('mkdir -p /tmp/a; cd /tmp/a; echo hello world >x; echo second line >>x')
    start(sys, 'cd /tmp/a; acme x')
    idx = sys.out('cat /mnt/acme/index')
    assert re.match(r' +1 +\d+ +24 +0 +0 /tmp/a/x Del', idx), idx
    assert sys.out('cat /mnt/acme/1/body') == 'hello world\nsecond line\n'
    wid = sys.out('cat /mnt/acme/new/ctl').split()[0]
    assert wid == '2'
    sys.out('echo name /tmp/a/new >/mnt/acme/2/ctl; echo -n one two three >/mnt/acme/2/body')
    sys.out('echo -n /two/ >/mnt/acme/2/addr')
    assert sys.out('cat /mnt/acme/2/addr').split() == ['4', '7']
    assert sys.out('cat /mnt/acme/2/xdata') == 'two'
    sys.out('echo -n 2 >/mnt/acme/2/data; echo put >/mnt/acme/2/ctl')
    assert sys.out('cat /tmp/a/new') == 'one 2 three'
    assert '/tmp/a/new Del' in frame(sys) and 'one 2 three' in frame(sys)
    sys.out('echo -n , >/mnt/acme/1/addr; echo -n replaced >/mnt/acme/1/data')
    assert sys.out('cat /mnt/acme/1/ctl').split()[4] == '1'
    assert 'modified' in sys.run('echo del >/mnt/acme/1/ctl')['err']
    sys.out('echo put >/mnt/acme/1/ctl')
    assert sys.out('cat /tmp/a/x') == 'replaced'
    sys.out('echo del >/mnt/acme/1/ctl')
    assert sys.out('cat /mnt/acme/index').split()[0] == '2'
    assert sys.run('cat /mnt/acme/1/body')['status'] != ''


def test_acme_mouse_and_keys(sys):
    sys.out('mkdir -p /tmp/m; cd /tmp/m; echo alpha beta >f; echo other >g')
    start(sys, 'cd /tmp/m; acme f')
    click(sys, 'beta')
    sys.page.keyboard.type('new ')
    wait_until(lambda: 'alpha new beta' in frame(sys))
    click(sys, 'Put', button='middle')
    wait_until(lambda: sys.out('cat /tmp/m/f') == 'alpha new beta\n')
    sys.page.keyboard.type('g ')
    click(sys, 'g ', button='right', nth=0)
    wait_until(lambda: '/tmp/m/g Del' in frame(sys))
    assert 'other' in frame(sys)
    click(sys, 'other')
    sys.page.keyboard.press('End')
    sys.page.keyboard.type('\necho made in acme')
    sys.page.keyboard.press('Escape')
    sys.page.keyboard.press('Control+e')
    wait_until(lambda: '/tmp/m/+Errors' in frame(sys))
    wait_until(lambda: 'made in acme' in frame(sys).split('/tmp/m/+Errors')[1])
    click(sys, 'Undo', button='middle', nth=1)
    wait_until(lambda: 'echo made in acme' not in frame(sys))


def test_acme_edit_and_events(sys):
    sys.out('mkdir -p /tmp/e; cd /tmp/e; printf \'one fish\\ntwo fish\\n\' >f')
    start(sys, 'cd /tmp/e; acme f')
    click(sys, 'Look')
    sys.page.keyboard.press('End')
    sys.page.keyboard.type(' Edit ,x/fish/ c/cat/')
    sys.page.keyboard.press('Escape')
    sys.page.keyboard.press('Control+e')
    wait_until(lambda: 'one cat' in frame(sys) and 'two cat' in frame(sys))
    assert sys.out('cat /mnt/acme/1/body') == 'one cat\ntwo cat\n'
    sys.out('{ cat /mnt/acme/1/event >/tmp/e/ev } &')
    sys.page.wait_for_timeout(150)
    click(sys, 'Snarf', button='middle')
    wait_until(lambda: sys.out('cat /tmp/e/ev') != '')
    assert re.match(r'Mx\d+ \d+ 1 5 Snarf\n', sys.out('cat /tmp/e/ev')), sys.out('cat /tmp/e/ev')
    sys.out('echo kill >/proc/$apid/ctl')


def test_acme_plumbing_opens_files(sys):
    sys.out('mkdir -p /tmp/p; cd /tmp/p; seq 1 50 >nums; echo x >other')
    start(sys, 'cd /tmp/p; acme other')
    sys.out('cd /tmp/p; plumb nums:40')
    wait_until(lambda: '/tmp/p/nums Del' in frame(sys))
    sys.out('echo addr=dot >/mnt/acme/2/ctl')
    assert sys.out('cat /mnt/acme/2/xdata') == '40\n'
    assert '40' in frame(sys)


MKFILE = '''# a tiny project, edited in acme
prog: main.o util.o
	cat $prereq >$target
%.o: %.c
	sed 's/^/obj: /' $stem.c >$target
clean:V:
	rm -f prog *.o
'''

RENAME = '''#!/bin/rc
# rename: rename a function in every .c file, editing through acme's files
for(f in *.c){
	id=`{cat /mnt/acme/new/ctl}
	w=/mnt/acme/$id(1)
	echo name `{pwd}^/$f >$w/ctl
	echo get >$w/ctl
	echo -n , >$w/addr
	sed 's/'^$1^'/'^$2^'/g' $w/body >/tmp/rename.$pid
	echo -n , >$w/addr
	cat /tmp/rename.$pid >$w/data
	echo put >$w/ctl
	rm /tmp/rename.$pid
}
echo renamed $1 to $2
'''


def test_acme_deliverable_mk_project(sys):
    """A tiny project built with mk, edited in acme, driven by a shell script
    that edits through /mnt/acme."""
    sys.out('mkdir -p /tmp/proj')
    for name, text in [('mkfile', MKFILE), ('rename', RENAME), ('main.c', 'int main() { return helper(); }\n'), ('util.c', 'int helper() { return 0; }\n')]:
        sys.page.evaluate('([n, t]) => __t.fs.write("/tmp/proj/" + n, t)', [name, text])
    sys.out('chmod +x /tmp/proj/rename; cd /tmp/proj; touch -t 1000 main.c util.c')
    start(sys, 'cd /tmp/proj; acme /tmp/proj')
    assert 'mkfile' in frame(sys) and 'rename' in frame(sys)
    click(sys, 'Look')
    sys.page.keyboard.press('End')
    sys.page.keyboard.type(' mk')
    sys.page.keyboard.press('Escape')
    sys.page.keyboard.press('Control+e')
    wait_until(lambda: sys.run('cat /tmp/proj/prog')['status'] == '', timeout=8)
    assert sys.out('cat /tmp/proj/prog') == 'obj: int main() { return helper(); }\nobj: int helper() { return 0; }\n'
    wait_until(lambda: 'cat main.o util.o >prog' in frame(sys))
    sys.page.keyboard.type(' ./rename helper assist')
    sys.page.keyboard.press('Escape')
    sys.page.keyboard.press('Control+e')
    wait_until(lambda: 'renamed helper to assist' in frame(sys), timeout=8)
    assert sys.out('cat /tmp/proj/main.c') == 'int main() { return assist(); }\n'
    assert sys.out('cat /tmp/proj/util.c') == 'int assist() { return 0; }\n'
    assert '/tmp/proj/main.c Del' in frame(sys) and '/tmp/proj/util.c Del' in frame(sys)
    later = sys.page.evaluate('P9.sec() + 100')
    sys.out('touch -t %d /tmp/proj/main.c /tmp/proj/util.c' % later)
    click(sys, ' mk', button='middle', offset=1)
    wait_until(lambda: 'assist' in sys.out('cat /tmp/proj/prog'), timeout=8)
    assert sys.out('cat /tmp/proj/prog') == 'obj: int main() { return assist(); }\nobj: int assist() { return 0; }\n'
    click(sys, 'Exit', button='middle')
    wait_until(lambda: frame(sys) == '' or not frame(sys).startswith('New Putall Exit'))
