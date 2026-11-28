# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 6: the block store, crash safety, the dump, tar, uploads and
downloads, df, fsreset."""
import io
import json
import re
import tarfile
import time

from conftest import FILE_URL, Sys, wait_until

HOME = '/usr/glenda'


def fscons(s, c):
    return s.page.evaluate("c => __t.call('return await p.consolecmd(\"/srv/fscons\", ' + JSON.stringify(c) + ')')", c)


def sync(s):
    r = fscons(s, 'sync')
    assert r == 'saved\n', r


def status(s):
    return dict(l.split(' ', 1) for l in fscons(s, 'status').splitlines())


def test_sha256_matches_webcrypto(sys):
    bad = sys.page.evaluate('''async () => {
        const bad = [];
        for (const n of [0, 1, 55, 56, 63, 64, 65, 127, 8192, 100000]) {
            const b = new Uint8Array(n);
            for (let i = 0; i < n; i++) b[i] = (i * 31 + n) & 255;
            const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b));
            if (P9.hex(d) !== P9.score(b)) bad.push(n);
        }
        return bad; }''')
    assert bad == []


def test_store_is_indexeddb_and_survives_reload(sys):
    st = status(sys)
    assert st['store'].startswith('IndexedDB'), st
    sys.out('cd; mkdir -p a/b/c; echo deep > a/b/c/f; echo top > t; chmod 600 t')
    sync(sys)
    sys.reload()
    assert sys.out('cd; cat a/b/c/f t') == 'deep\ntop\n'
    assert sys.out('cd; ls -l t').startswith('--rw-------')
    assert status(sys)['store'].startswith('IndexedDB')


def test_large_file_and_dedup(sys):
    sys.page.evaluate('''async () => { let s = ''; for (let i = 0; s.length < 3 * 1048576; i++) s += 'line ' + i + ' ' + (i * 2654435761 % 1000003) + '\\n';
        await __t.fs.write('/usr/glenda/big', s); window.bigscore = P9.score(P9.utf8(s)); }''')
    sync(sys)
    blocks = int(re.search(r'blocks (\d+)', fscons(sys, 'df')).group(1))
    sys.out('cd; cp big big2')
    sync(sys)
    blocks2 = int(re.search(r'blocks (\d+)', fscons(sys, 'df')).group(1))
    assert blocks2 - blocks <= 10, (blocks, blocks2)
    want = sys.page.evaluate('bigscore')
    sys.reload()
    got = sys.page.evaluate("__t.call('return P9.score(await p.readfile(\"/usr/glenda/big2\"))')")
    assert got == want
    assert sys.out('cd; cmp big big2') == ''


def test_interrupted_commit_keeps_the_old_root(sys):
    """The commit's transaction dies before it completes, as when the tab
    is killed: after a reload the tree is the last committed one, whole."""
    sys.out('cd; echo one > a; echo one > b')
    sync(sys)
    sys.page.evaluate("P9.storefault = 'crash'")
    sys.out('cd; echo two > a; rm b; echo two > c')
    assert fscons(sys, 'sync').startswith('sync: ')
    sys.reload()
    assert sys.out('cd; cat a b') == 'one\none\n'
    assert sys.run('cd; cat c')['status'] != ''
    assert status(sys)['state'] == 'ok'
    sys.out('cd; echo three > a')
    sync(sys)
    sys.reload()
    assert sys.out('cd; cat a') == 'three\n'


def test_tab_killed_mid_write(page):
    """Kill the renderer while files are being written and saved: the tree
    that loads afterwards is whole and every file is one version or the
    other, never a mixture."""
    s = Sys(page, page._errors).boot()
    s.out('cd; mkdir w; for(i in 0 1 2 3 4 5 6 7 8 9) echo gen0 > w/$i')
    sync(s)
    page.evaluate('''() => { window.gen = 0; (async function loop() {
        for (;;) { gen++;
            for (let i = 0; i < 10; i++) await __t.fs.write('/usr/glenda/w/' + i, ('gen' + gen + '\\n').repeat(2000));
            await new Promise(r => setTimeout(r, 30)); } })(); }''')
    page.wait_for_timeout(1500)
    assert page.evaluate('P9.K.rootfs.saves') > 1
    page.evaluate('P9.K.rootfs.flush = () => {}')
    with page.expect_event('crash', timeout=5000):
        try:
            page.goto('chrome://crash', timeout=3000)
        except Exception:
            pass
    page._errors.clear()
    pg2 = page.context.new_page()
    errs = []
    pg2.on('pageerror', lambda e: errs.append(str(e)))
    s2 = Sys(pg2, errs).boot()
    assert status(s2)['state'] == 'ok'
    files = s2.out('cd; ls w').split()
    assert files == ['w/%d' % i for i in range(10)]
    for f in files:
        lines = set(s2.out('cd; cat ' + f).split())
        assert len(lines) == 1, (f, lines)
    assert errs == []


def test_quota_full_is_an_error_and_keeps_the_old_tree(browser, http_url):
    """A real quota (set through the DevTools protocol): the commit that
    does not fit fails, writes return 'file system full', the saved tree
    stays the old one, and removing files makes saving work again."""
    ctx = browser.new_context()
    ctx.route(lambda u: u.startswith('https:'), lambda r: r.abort())
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    origin = re.match(r'(http://[^/]+)', http_url).group(1)
    cdp = ctx.new_cdp_session(page)
    cdp.send('Storage.overrideQuotaForOrigin', {'origin': origin, 'quotaSize': 2 * 1048576})
    s = Sys(page, errors).boot(url=http_url)
    s.out('cd; echo before > keep')
    sync(s)
    grow = '''n => __t.call('const b = new Uint8Array(' + n + '); for (let i = 0; i < b.length; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536)); const fd = await p.open("/usr/glenda/huge", P9.OWRITE); await p.seek(fd, 0, 2); await p.write(fd, b); await p.close(fd);')'''
    s.out('cd; touch huge')
    page.evaluate(grow, 1500 * 1024)
    sync(s)
    page.evaluate(grow, 2 << 20)
    s.out('cd; echo after > keep')
    r = fscons(s, 'sync')
    assert 'file system full' in r, r
    r = s.run('cd; echo x > other')
    assert 'file system full' in r['err'], r
    assert 'full' in status(s)['full']
    s.out('cd; rm huge')
    sync(s)
    assert status(s)['state'] == 'ok'
    s.reload()
    assert s.out('cd; cat keep') == 'after\n'
    ctx.close()
    assert errors == []


def test_quota_failure_leaves_previous_version(sys):
    sys.out('cd; echo v1 > f')
    sync(sys)
    sys.page.evaluate("P9.storefault = 'quota'")
    sys.out('cd; echo v2 > f')
    assert 'file system full' in fscons(sys, 'sync')
    assert sys.run('cd; echo v3 > g')['status'] != ''
    sys.page.evaluate("P9.K.rootfs.flush = () => {}")
    sys.reload()
    assert sys.out('cd; cat f') == 'v1\n'


def test_dump_recovers_an_overwritten_file(sys):
    sys.out('cd; echo first draft > notes')
    name = sys.out('snap').strip()
    assert re.fullmatch(r'snap: /n/dump/\d{4}/\d{4}', name), name
    dump = name.split(': ')[1]
    sys.out('cd; echo second draft > notes')
    assert sys.out('cat ' + dump + HOME + '/notes') == 'first draft\n'
    assert sys.out('cd; yesterday notes') == dump + HOME + '/notes\n'
    d = sys.run('cd; diff `{yesterday notes} notes')
    assert d['out'] == '1c1\n< first draft\n---\n> second draft\n' and d['status'] == 'some'
    assert sys.run('cd; yesterday -d notes')['out'] == d['out']
    assert 'read only' in sys.run('echo x > ' + dump + HOME + '/notes')['err']
    assert sys.run('rm ' + dump + HOME + '/notes')['status'] != ''
    assert sys.out('snap').strip() == 'snap: ' + dump + '1'
    sys.out('cd; yesterday -c notes')
    assert sys.out('cd; cat notes') == 'first draft\n'
    sync(sys)
    sys.reload()
    assert sys.out('cat ' + dump + HOME + '/notes') == 'first draft\n'
    y = dump.split('/')[3]
    day = dump.split('/')[4]
    assert sys.out('ls -p /n/dump/' + y).split() == [day, day + '1']


def test_daily_dump_before_first_change(sys):
    """The first change of a day keeps the tree as it was in that day's
    dump; yesterday then finds the old version."""
    sys.out('cd; echo monday > diary')
    sync(sys)
    sys.page.evaluate('() => { const n = P9.clock.now; P9.clock.now = () => n() + 86400e3; }')
    sys.out('cd; echo tuesday > diary')
    sync(sys)
    tomorrow = sys.page.evaluate('P9.dumpday(P9.clock.now())')
    assert sys.out('cat /n/dump/' + tomorrow + HOME + '/diary') == 'monday\n'
    assert sys.out('cd; cat `{yesterday diary}') == 'monday\n'
    sys.out('cd; echo tuesday again > diary')
    sync(sys)
    assert fscons(sys, 'dumps').count(tomorrow) == 1


def test_gc_removes_only_unreferenced_blocks(sys):
    sys.page.evaluate('''async () => { let s = ''; for (let i = 0; s.length < 1048576; i++) s += 'x' + i + '\\n';
        await __t.fs.write('/usr/glenda/tmpbig', s); }''')
    sys.out('cd; echo kept > small')
    sync(sys)
    sys.out('snap')
    sys.out('cd; rm tmpbig')
    sync(sys)
    r = fscons(sys, 'gc')
    m = re.match(r'gc: \d+ blocks, (\d+) removed', r)
    assert m and int(m.group(1)) < 16, r
    day = sys.out('ls /n/dump/*').split()[-1]
    assert int(sys.out('wc -c <%s/usr/glenda/tmpbig' % day)) >= 1048576
    sys.page.evaluate("__t.call('const r = P9.K.rootfs; r.dumps = []; r.dirty = true; r.root.score = null; return await r.save()')")
    r = fscons(sys, 'gc')
    m = re.match(r'gc: (\d+) blocks, (\d+) removed', r)
    assert m and int(m.group(2)) >= 128, r
    sys.reload()
    assert sys.out('cd; cat small') == 'kept\n'


def test_tar_round_trip(sys):
    long = 'd' * 60 + '/' + 'e' * 70
    sys.out('mkdir -p /tmp/src/sub /tmp/src/' + long.split('/')[0] + '; cd /tmp/src; echo hello > a; echo deeper > sub/b; '
            'echo long > ' + long + '; chmod 755 a')
    sys.page.evaluate("__t.call('const b = new Uint8Array(3000); for (let i = 0; i < b.length; i++) b[i] = i * 7; const fd = await p.create(\"/tmp/src/bin\", P9.OWRITE, 0o644); await p.write(fd, b); await p.close(fd);')")
    sys.out('cd /tmp; tar cf x.tar src; tar czf x.tgz src')
    names = sys.out('cd /tmp; tar tf x.tar').split()
    assert 'src/a' in names and 'src/sub/b' in names and 'src/' + long in names
    sys.out('mkdir /tmp/out /tmp/outz; cd /tmp/out; tar xf ../x.tar; cd /tmp/outz; tar xf ../x.tgz')
    assert sys.run('diff -r /tmp/src /tmp/out/src')['out'] == ''
    assert sys.run('diff -r /tmp/src /tmp/outz/src')['out'] == ''
    assert sys.out('ls -l /tmp/out/src/a').startswith('--rwxr-xr-x')
    data = sys.page.evaluate("__t.call('return Array.from(await p.readfile(\"/tmp/x.tar\"))')")
    with tarfile.open(fileobj=io.BytesIO(bytes(data))) as t:
        assert t.extractfile('src/a').read() == b'hello\n'
        assert t.extractfile('src/' + long).read() == b'long\n'
        assert t.extractfile('src/bin').read() == bytes((i * 7) & 255 for i in range(3000))


def test_tar_refuses_unsafe_names(sys):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w', format=tarfile.USTAR_FORMAT) as t:
        for name, body in [('ok', b'fine\n'), ('../evil', b'x'), ('/abs', b'y'), ('#c/cons', b'z')]:
            ti = tarfile.TarInfo(name)
            ti.size = len(body)
            t.addfile(ti, io.BytesIO(body))
    sys.page.evaluate('b => __t.call("const fd = await p.create(\'/tmp/bad.tar\', P9.OWRITE, 0o644); await p.write(fd, new Uint8Array(" + JSON.stringify(b) + ")); await p.close(fd);")', list(buf.getvalue()))
    r = sys.run('mkdir /tmp/x; cd /tmp/x; tar xf ../bad.tar')
    assert 'unsafe' in r['err']
    assert sorted(sys.out('cd /tmp/x; ls').split()) == ["'#c'", 'abs', 'ok']
    assert sys.out('cat /tmp/x/abs') == 'y'
    assert sys.run('ls /tmp/evil')['status'] != ''


def test_export_downloads_a_tar(sys):
    sys.out('cd; mkdir -p proj; echo int main > proj/m.c')
    with sys.page.expect_download() as dl:
        r = sys.run('cd; export -o mine.tar proj')
    assert re.fullmatch(r'mine.tar: \d+ bytes\n', r['out']), r
    d = dl.value
    assert d.suggested_filename == 'mine.tar'
    with tarfile.open(d.path()) as t:
        assert t.extractfile('proj/m.c').read() == b'int main\n'
    with sys.page.expect_download() as dl:
        sys.out('cd; cp proj/m.c /dev/download')
    assert dl.value.suggested_filename == 'm.c'
    assert open(dl.value.path(), 'rb').read() == b'int main\n'


def test_import_through_the_file_picker(sys, tmp_path):
    t = tmp_path / 'stuff.tar'
    with tarfile.open(t, 'w') as tf:
        for name, body in [('docs/readme', b'read me\n'), ('top.txt', b'top\n')]:
            ti = tarfile.TarInfo(name)
            ti.size = len(body)
            tf.addfile(ti, io.BytesIO(body))
    plain = tmp_path / 'plain.txt'
    plain.write_bytes(b'just a file\n')
    r = sys.run('cat /dev/upload')
    assert 'no file chosen' in r['err'], r
    sys.out('mkdir /tmp/in')
    with sys.page.expect_file_chooser() as fc:
        sys.line('import /tmp/in')
    fc.value.set_files([str(t), str(plain)])
    wait_until(lambda: sys.run('cat /tmp/in/plain.txt')['status'] == '')
    assert sys.out('cat /tmp/in/docs/readme /tmp/in/top.txt /tmp/in/plain.txt') == 'read me\ntop\njust a file\n'


def test_df_is_honest(sys):
    out = sys.out('df')
    assert re.search(r'^browser\s+\d+\s+\d+\s+\d+', out, re.M), out
    assert re.search(r'^rootfs .*files; \d+ blocks with \d+ dumps in IndexedDB', out, re.M), out


def test_fsreset_ceremony(sys):
    sys.out('cd; echo precious > p')
    sync(sys)
    sys.line('fsreset')
    wait_until(lambda: 'type reset to go on' in sys.screen())
    sys.line('no')
    wait_until(lambda: 'nothing done' in sys.screen())
    assert sys.out('cd; cat p') == 'precious\n'
    sys.line('fsreset')
    wait_until(lambda: sys.screen().count('type reset to go on') == 2)
    sys.line('reset')
    wait_until(lambda: 'the root file server is empty' in sys.screen())
    assert sys.run('cd; cat p')['status'] != ''
    m = re.search(r'the old tree is (/n/dump/[^\s,]+)', sys.screen())
    assert sys.out('cat ' + m.group(1) + HOME + '/p') == 'precious\n'
    assert sys.out('cd; cat lib/profile') != ''
    sys.reload()
    assert sys.run('cd; cat p')['status'] != ''
    sys.line('fsreset -a')
    wait_until(lambda: 'type erase to go on' in sys.screen())
    sys.line('erase')
    wait_until(lambda: 'the store and its dumps are erased' in sys.screen())
    assert sys.out('ls /n/dump') == ''


def test_migration_from_sh_fs2(page):
    """A tree saved by the first version of this system (localStorage,
    format 2) moves into the block store once."""
    s = Sys(page, page._errors).boot()
    old = {'v': 2, 't': 0, 'root': ['/', 0x80000000 | 0o777, 1, 'glenda', [
        ['usr', 0x80000000 | 0o775, 1, 'glenda', [['glenda', 0x80000000 | 0o775, 1, 'glenda', [
            ['plan', 0o664, 1700000000, 'glenda', 's:world domination\n'],
            ['blob', 0o664, 1700000000, 'glenda', 'b:AAEC/w==']]]]]]]}
    page.evaluate('''async s => { const r = P9.K.rootfs; r.commit = () => Promise.resolve(true); r.flush = () => {}; clearTimeout(r.timer);
        r.store.close(); localStorage.clear(); localStorage.setItem('sh_fs2', s);
        await new Promise(res => { const q = indexedDB.deleteDatabase('sh_fs3'); q.onsuccess = q.onerror = q.onblocked = res; }); }''', json.dumps(old))
    s.reload()
    assert s.out('cat /usr/glenda/plan') == 'world domination\n'
    assert s.page.evaluate("__t.call('return Array.from(await p.readfile(\"/usr/glenda/blob\"))')") == [0, 1, 2, 255]
    assert 'still kept' in s.out('migrate')
    sync(s)
    s.reload()
    assert s.out('cat /usr/glenda/plan') == 'world domination\n'
    assert 'removed' in s.out('migrate -c')
    assert page.evaluate('localStorage.getItem("sh_fs2")') is None


def test_localstorage_fallback(page):
    s = Sys(page, page._errors).boot(query='test&store=ls')
    assert status(s)['store'] == 'localStorage'
    s.out('cd; echo in ls > f')
    sync(s)
    s.page.reload()
    s.page.wait_for_function('window.__t && window.__t.ready')
    assert s.out('cd; cat f') == 'in ls\n'
    assert page.evaluate('Object.keys(localStorage).filter(k => k.startsWith("sh_fs3:")).length') > 3
