# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 11: vac archives a tree into the block store; vacfs serves it."""
import re

from conftest import wait_until


def vac(sys, args):
    out = sys.out('vac ' + args)
    assert re.match(r'^vac:[0-9a-f]{64}\n$', out), out
    return out.strip()


def nblocks(sys):
    sys.page.evaluate('''__t.call('return await p.consolecmd("/srv/fscons", "sync")')''')
    return int(sys.page.evaluate("__t.call('return await P9.K.rootfs.store.count()')"))


def test_vac_round_trip_and_sharing(sys):
    sys.out('mkdir -p /tmp/t/sub /tmp/t/empty; echo hello >/tmp/t/a; seq 1 20000 >/tmp/t/sub/big; cp /tmp/t/sub/big /tmp/t/copy')
    before = nblocks(sys)
    s = vac(sys, '/tmp/t')
    after = nblocks(sys)
    sys.out('vacfs %s /n/v' % s)
    assert sys.out('ls /n/v') == '/n/v/a\n/n/v/copy\n/n/v/empty\n/n/v/sub\n'
    assert sys.out('cat /n/v/a') == 'hello\n'
    assert sys.out('cmp /n/v/sub/big /tmp/t/sub/big && echo same') == 'same\n'
    assert sys.out('ls -l /n/v/sub/big').split()[5] == sys.out('ls -l /tmp/t/sub/big').split()[5]
    assert sys.run('echo x >/n/v/a')['status'] != ''
    assert sys.run('rm /n/v/a')['status'] != ''
    size = len(sys.out('cat /tmp/t/sub/big'))
    data_blocks = -(-size // 8192)
    assert after - before < 2 * data_blocks, (before, after, data_blocks)
    after = nblocks(sys)
    assert vac(sys, '/tmp/t') == s
    assert nblocks(sys) - after <= 3, (after, nblocks(sys))
    sys.out('echo hullo >/tmp/t/a')
    s2 = vac(sys, '-n second /tmp/t')
    assert s2 != s and nblocks(sys) - after < 12, (after, nblocks(sys))
    roots = sys.out('cat /mnt/venti/roots')
    assert s in roots and s2 + ' ' in roots and 'second' in roots


def test_vac_scores_and_files(sys):
    sys.out('mkdir -p /tmp/u; echo x >/tmp/u/x')
    sys.out('vac -f /tmp/u.vac /tmp/u')
    assert re.match(r'^vac:[0-9a-f]{64}\n$', sys.out('cat /tmp/u.vac'))
    sys.out('vacfs /tmp/u.vac /n/u')
    assert sys.out('cat /n/u/x') == 'x\n'
    assert 'want vac: and 64 hex digits' in sys.run('vacfs vac:1234')['err']
    assert 'is not in this store' in sys.run('vacfs vac:' + '0' * 64)['err']
    blk = sys.page.evaluate("__t.call('return P9.K.rootfs.root.kids.get(\"usr\").score')")
    assert 'not the root of an archive' in sys.run('vacfs vac:' + blk)['err']
    assert 'not a directory' in sys.run('vac /tmp/u/x')['err']
    assert 'is not kept' in sys.run('vac -r vac:' + 'a' * 64)['err']
    assert 'bad score' in sys.run("echo 'add vac:zz' >/mnt/venti/roots")['err']


def test_vac_survives_reload_and_gc(sys):
    sys.out('mkdir -p /tmp/k; seq 1 5000 >/tmp/k/n')
    s = vac(sys, '-n kept /tmp/k')
    sys.out('rm -r /tmp/k')
    gc = sys.page.evaluate('''__t.call('return await p.consolecmd("/srv/fscons", "gc")')''')
    assert gc.startswith('gc:'), gc
    sys.reload()
    assert s in sys.out('cat /mnt/venti/roots')
    sys.out('vacfs %s /n/k' % s)
    assert sys.out('wc -l </n/k/n').strip() == '5000'
    sys.out('unmount /n/k')
    sys.out('vac -r ' + s)
    assert s not in sys.out('cat /mnt/venti/roots')
    n0 = nblocks(sys)
    gc = sys.page.evaluate('''__t.call('return await p.consolecmd("/srv/fscons", "gc")')''')
    assert nblocks(sys) < n0, (gc, n0)
    assert 'is not in this store' in sys.run('vacfs ' + s + ' /n/k2')['err']
