# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Benchmarks against the budgets of the mission (section 9.1).
Run: ~/.cache/phosphor-venv/bin/python test/bench.py [url]
Prints one line per measurement. test_perf.py asserts the budgets."""
import sys, time, json
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from conftest import FILE_URL, CHROMIUM
from playwright.sync_api import sync_playwright

TIMED = '''async c => { const t = performance.now(); await window.__t.run(c); return performance.now() - t; }'''


class Report(dict):
    def __setitem__(self, k, v):
        print('%-18s %10.1f' % (k, v), flush=True)
        super().__setitem__(k, v)


def measure(page):
    page.set_default_timeout(120000)
    r = Report()
    page.wait_for_function('window.__t.promptAt !== undefined')
    r['prompt_ms'] = page.evaluate('window.__t.promptAt')
    r['ls_root_ms'] = page.evaluate(TIMED, 'ls /')
    page.evaluate('''async () => { await window.__t.run('mkdir -p /tmp/big');
        for (let i = 0; i < 10000; i++) await window.__t.fs.write('/tmp/big/f' + i, 'line ' + i + ' alpha\\nbeta ' + (i % 7) + '\\n'); }''')
    r['ls_10k_ms'] = page.evaluate(TIMED, 'ls /tmp/big > /dev/null')
    r['grep_r_10k_ms'] = page.evaluate(TIMED, 'grep -r -c beta /tmp/big > /dev/null')
    page.evaluate('''async () => { let s = ''; for (let i = 0; s.length < 5 * 1048576; i++) s += 'line ' + i + ' the quick brown fox jumps over the lazy dog\\n';
        await window.__t.fs.write('/tmp/five', s); }''')
    r['cat_5m_null_ms'] = page.evaluate(TIMED, 'cat /tmp/five > /dev/null')
    r['cat_5m_screen_ms'] = page.evaluate(TIMED, 'cat /tmp/five')
    r['heap_mb'] = page.evaluate('performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1')
    return r


if __name__ == '__main__':
    url = sys.argv[1] if len(sys.argv) > 1 else FILE_URL
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROMIUM)
        pg = b.new_page()
        pg.goto(url + '?test')
        pg.wait_for_function('window.__t && window.__t.ready')
        measure(pg)
        b.close()
