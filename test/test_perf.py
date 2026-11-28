# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Performance budgets (mission 9.1). A run fails if the system is slower."""
import statistics
from conftest import FILE_URL
from bench import TIMED


def boot(page):
    page.goto(FILE_URL + '?test')
    page.wait_for_function('window.__t && window.__t.ready && window.__t.promptAt !== undefined', timeout=15000)


def test_time_to_first_prompt(browser):
    """The budget is for a returning visitor: the boot log is skipped and
    the store exists. A first visit also creates the database (~100 ms in
    Chromium) and, outside test mode, plays the boot log; it gets a looser
    bound that catches regressions."""
    first, again = [], []
    for _ in range(3):
        ctx = browser.new_context()
        pg = ctx.new_page()
        boot(pg)
        first.append(pg.evaluate('__t.promptAt'))
        assert pg.evaluate('''__t.call('return await p.consolecmd("/srv/fscons", "sync")')''') == 'saved\n'
        pg.reload()
        pg.wait_for_function('window.__t && window.__t.ready && window.__t.promptAt !== undefined', timeout=15000)
        again.append(pg.evaluate('__t.promptAt'))
        ctx.close()
    assert statistics.median(again) < 300, again
    assert statistics.median(first) < 500, first


def test_big_directory_and_grep(sys):
    pg = sys.page
    pg.set_default_timeout(120000)
    pg.evaluate('''async () => { await __t.run('mkdir -p /tmp/big');
        for (let i = 0; i < 10000; i++) await __t.fs.write('/tmp/big/f' + i, 'line ' + i + ' alpha\\nbeta ' + (i % 7) + '\\n'); }''')
    ls = min(pg.evaluate(TIMED, 'ls /tmp/big > /dev/null') for _ in range(3))
    assert ls < 150, ls
    g = pg.evaluate(TIMED, 'grep -r -c beta /tmp/big > /dev/null')
    assert g < 2000, g


def test_cat_5mb(sys):
    pg = sys.page
    pg.evaluate('''async () => { let s = ''; for (let i = 0; s.length < 5 * 1048576; i++) s += 'line ' + i + ' the quick brown fox jumps over the lazy dog\\n';
        await __t.fs.write('/tmp/five', s); }''')
    t = pg.evaluate(TIMED, 'cat /tmp/five')
    assert t < 500, t
    n = pg.evaluate("document.querySelectorAll('#terminal .line').length")
    assert n <= 5000


def test_idle_cpu(sys):
    pg = sys.page
    cdp = pg.context.new_cdp_session(pg)
    cdp.send('Performance.enable')
    m0 = {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}
    pg.wait_for_timeout(3000)
    m1 = {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}
    busy = (m1['TaskDuration'] - m0['TaskDuration']) / (m1['Timestamp'] - m0['Timestamp'])
    assert busy < 0.15, busy
