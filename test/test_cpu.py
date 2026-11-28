# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 11: cpu, an rc in a Web Worker with the terminal's name space
imported over 9P. Workers need an http page."""
from conftest import Sys, wait_until


def boot(page, http_url):
    return Sys(page, page._errors).boot(http_url)


def test_cpu_runs_remotely_on_local_files(page, http_url):
    s = boot(page, http_url)
    s.out('echo from the terminal >/usr/glenda/local')
    s.line("cpu -c 'echo $cputype; cat $home/local; echo written in the worker >$home/remote; ls /mnt/term/dev/cons; echo end-of-cpu'")
    wait_until(lambda: '\nend-of-cpu\n' in s.screen(), timeout=10)
    scr = s.screen()
    assert '\nworker\n' in scr and '\nfrom the terminal\n' in scr and '\n/mnt/term/dev/cons\n' in scr, scr
    assert s.out('cat /usr/glenda/remote') == 'written in the worker\n'
    wait_until(lambda: 'cpu' not in s.out('ps'))
    assert page.evaluate('P9.cpus.size') == 0


def test_cpu_interactive_interrupt_and_freedom(page, http_url):
    s = boot(page, http_url)
    s.line('cpu')
    wait_until(lambda: s.screen().rstrip().endswith('cpu%'), timeout=10)
    s.line('echo $service')
    wait_until(lambda: '\ncpu\n' in s.screen())
    s.line('while(){}')
    page.wait_for_timeout(500)
    t0 = page.evaluate('performance.now()')
    assert s.out('echo the page answers') == 'the page answers\n'
    assert page.evaluate('performance.now()') - t0 < 1000
    page.keyboard.press('Control+c')
    wait_until(lambda: s.screen().rstrip().endswith('cpu%'), timeout=10)
    s.line('exit')
    wait_until(lambda: s.screen().rstrip().endswith('%') and not s.screen().rstrip().endswith('cpu%'), timeout=10)


def test_cpu_stuck_worker_is_stopped(page, http_url):
    s = boot(page, http_url)
    s.line('cpu -t 1')
    wait_until(lambda: s.screen().rstrip().endswith('cpu%'), timeout=10)
    w = page.workers[0]
    w.evaluate('setTimeout(() => { for (;;) ; }, 0)')
    page.wait_for_timeout(200)
    page.keyboard.press('Control+c')
    wait_until(lambda: 'did not answer in 1s' in s.screen(), timeout=10)
    assert page.evaluate('P9.cpus.size') == 0
    assert s.out('echo still here') == 'still here\n'


def test_cpu_k(page, http_url):
    s = boot(page, http_url)
    s.line('cpu')
    wait_until(lambda: s.screen().rstrip().endswith('cpu%'), timeout=10)
    assert s.out('cpu -k') == 'cpu: 1 killed\n'
    wait_until(lambda: 'killed by cpu -k' in s.screen())


def test_cpu_on_a_file_page(sys):
    assert 'serve the page' in sys.run('cpu -c true')['err']
