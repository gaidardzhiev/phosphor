# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""rio's buttons in the scrollback: 2 executes the text, 3 plumbs it."""
from conftest import wait_until

LOCATE = '''t => { const T = document.querySelector('#terminal');
  const it = document.createNodeIterator(T, NodeFilter.SHOW_TEXT); let n, last = null;
  while ((n = it.nextNode())) { const i = n.textContent.indexOf(t); if (i >= 0) last = [n, i]; }
  if (!last) return null;
  const r = document.createRange(); r.setStart(last[0], last[1] + 1); r.setEnd(last[0], last[1] + 2);
  const b = r.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }'''


def at(sys, text):
    wait_until(lambda: sys.page.evaluate(LOCATE, text) is not None)
    return sys.page.evaluate(LOCATE, text)


def test_button2_executes_scrollback_text(sys):
    sys.line('echo whoami')
    x, y = at(sys, 'whoami')
    before = sys.screen().count('glenda')
    sys.page.mouse.click(x, y, button='middle')
    wait_until(lambda: sys.screen().count('glenda') > before)
    assert 'whoami\nglenda' in sys.screen()


def test_button3_plumbs_scrollback_text(sys):
    sys.out('echo hi >/tmp/plumbme; cat /mnt/plumb/edit >/tmp/got &')
    sys.line('cd /tmp; echo plumbme')
    sys.page.wait_for_timeout(150)
    x, y = at(sys, 'plumbme')
    sys.page.mouse.click(x, y, button='right')
    wait_until(lambda: '/tmp/plumbme' in sys.out('cat /tmp/got'))
    assert sys.out('cat /tmp/got').startswith('rio\nedit\n/tmp\ntext\n')
