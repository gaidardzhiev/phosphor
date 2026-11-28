# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 11: self-hosting. The system's source is in /sys/src; its mkfile
builds one self-contained page, which boots and shows a change made in
the system itself."""
import pathlib
import tempfile

from conftest import Sys, watch, wait_until


def test_self_hosting(page, http_url, browser):
    s = Sys(page, page._errors).boot(http_url)
    ls = s.out('ls /sys/src /sys/src/src/cmd').split()
    assert '/sys/src/index.html' in ls and '/sys/src/mkfile' in ls and '/sys/src/src/cmd/rc.js' not in ls
    assert '/sys/src/src/cmd/cpu.js' in ls
    head = s.out('sed 1q /sys/src/src/kern.js')
    assert head == pathlib.Path(__file__).resolve().parent.parent.joinpath('src/kern.js').read_text().split('\n')[0] + '\n'
    page.set_default_timeout(60000)
    r = page.evaluate('() => __t.run("cp -r /sys/src $home/src")')
    assert r['err'] == '', r
    s.out("cd $home/src; sed 's/a Plan 9-like system in a browser tab/a Plan 9-like system that built itself/' src/cmd/sys.js >/tmp/sys.js; cp /tmp/sys.js src/cmd/sys.js")
    r = page.evaluate('() => __t.run("cd $home/src; mk")')
    assert r['status'] == '', r
    assert 'page.html' in r['out']
    built = page.evaluate('__t.fs.read("/usr/glenda/src/page.html")')
    assert built.count('<script>') >= 30 and 'src="src/' not in built and 'P9.lateinline = true' in built
    d = pathlib.Path(tempfile.mkdtemp())
    (d / 'phosphor.html').write_text(built)
    ctx = browser.new_context()
    pg2 = ctx.new_page()
    errs = []
    watch(ctx, pg2, errs)
    s2 = Sys(pg2, errs).boot((d / 'phosphor.html').as_uri())
    assert 'a Plan 9-like system that built itself' in s2.out('help')
    assert s2.out('echo $status; ls /bin/awk /bin/vac') == '\n/bin/awk\n/bin/vac\n'
    ctx.close()
    assert not errs, errs
    with page.expect_download() as dl:
        page.evaluate('() => __t.run("cd $home/src; mk download")')
    assert dl.value.suggested_filename == 'phosphor.html'


def test_source_needs_http(sys):
    assert 'serve it' in sys.run('cat /sys/src/index.html')['err']
    assert 'mkfile' in sys.out('ls /sys/src')
