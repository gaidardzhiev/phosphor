# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 9: name spaces over the wire. Real 9P2000 between a mount driver
and exportfs: within one tab, between two tabs over BroadcastChannel, and
between two pages over a WebRTC data channel."""
import re

from conftest import wait_until


def test_wire_roundtrip_one_tab(sys):
    """exportfs and mount in one tab: the tab calls itself, the bytes
    still go through pack and unpack."""
    sys.out('mkdir -p /tmp/share/sub; echo hello >/tmp/share/greeting; echo deep >/tmp/share/sub/f')
    sys.out('mkdir -p /n/self')
    out = sys.out('exportfs /tmp/share')
    m = re.match(r'exportfs: /tmp/share at tab!([A-Z]\d*)!9fs\n', out)
    assert m, out
    me = m.group(1)
    assert sys.out('cat /net/tab/name') == me + '\n'
    assert sys.out('srv %s self /n/self' % me) == 'post /srv/self for tab!%s!9fs\n' % me
    assert sys.out('ls /n/self') == '/n/self/greeting\n/n/self/sub\n'
    assert "mount '#s/self' /n/self" in sys.out('ns'), sys.out('ns')
    assert sys.out('cat /n/self/greeting /n/self/sub/f') == 'hello\ndeep\n'
    sys.out('echo more >>/n/self/greeting; echo new >/n/self/sub/g; rm /n/self/sub/f')
    assert sys.out('cat /tmp/share/greeting /tmp/share/sub/g') == 'hello\nmore\nnew\n'
    assert sys.run('cat /tmp/share/sub/f')['status'] != ''
    sys.out('mkdir -p /n/x; mount /srv/self /n/x ../../..')
    assert sys.out('ls /n/x') == '/n/x/greeting\n/n/x/sub\n'
    names = sys.page.evaluate('''__t.call(`
        const fd = await p.open('/srv/self', P9.ORDWR);
        const srv = P9.K.mntsrv(p, p.fdchan(fd));
        const root = await P9.K.attach(srv, '', 'glenda', '#M', p);
        const r = await srv.rpc({type: 'Twalk', tag: 77, fid: root.fid, newfid: 900, wname: ['..', '..', 'sub']});
        const a = await srv.rpc({type: 'Twalk', tag: 78, fid: root.fid, newfid: 901, wname: ['sub', 'g']});
        let bad = '';
        try { await srv.rpc({type: 'Twalk', tag: 79, fid: root.fid, newfid: 902, wname: ['a/b']}); } catch (e) { bad = e.message; }
        await p.close(fd);
        return [r.wqid.length, a.wqid.length, bad];`)''')
    assert names == [3, 2, 'bad character in file name'], names
    sys.out('seq 1 30000 >/tmp/share/big')
    assert sys.out('wc -c </n/self/big').strip() == sys.out('wc -c </tmp/share/big').strip()
    assert sys.out('cmp /n/self/big /tmp/share/big') == ''
    assert 'exportfs' in sys.out('ps')


def test_two_tabs(tabs):
    """The mission's demonstration: tab A exports a directory, tab B
    mounts it, and a file A then creates shows up in B."""
    a, b = tabs
    a.out('mkdir -p /usr/share; echo from tab A >/usr/share/foo')
    assert a.out('exportfs /usr/share') == 'exportfs: /usr/share at tab!A!9fs\n'
    assert b.out('srv A') == 'post /srv/A for tab!A!9fs\n'
    b.out('mkdir -p /n/A; mount /srv/A /n/A')
    assert b.out('ls /n/A') == '/n/A/foo\n'
    assert b.out('cat /n/A/foo') == 'from tab A\n'
    a.out('echo made later >/usr/share/bar')
    assert b.out('ls /n/A') == '/n/A/bar\n/n/A/foo\n'
    assert b.out('cat /n/A/bar') == 'made later\n'
    b.out('echo written by B >/n/A/fromb')
    assert a.out('cat /usr/share/fromb') == 'written by B\n'
    assert b.out('cat /net/tab/name') == 'B\n'
    assert 'another tab of this browser is saving' in b.out('cat /dev/kmesg')


def test_tabs_import_devices_and_net(tabs):
    """import puts any part of the other tab's name space here: its
    console, so B writes on A's screen, and its network."""
    a, b = tabs
    a.line('exportfs /')
    wait_until(lambda: 'exportfs: / at tab!A!9fs' in a.screen())
    b.out('mkdir -p /n/adev; import A /dev /n/adev')
    b.out('echo hello from the other tab >/n/adev/cons')
    wait_until(lambda: 'hello from the other tab' in a.screen())
    assert b.out('cat /n/adev/sysname') == a.out('cat /dev/sysname')
    b.out('mkdir -p /n/anet; import A /net /n/anet')
    assert b.out('ls /n/anet/web').startswith('/n/anet/web/clone')
    url = 'http://127.0.0.1:9/hello'
    a.page.context.route(url, lambda r: r.fulfill(status=200, body='served to A\n', content_type='text/plain'))
    assert b.out('@{rfork n; bind /n/anet /net; hget %s}' % url) == 'served to A\n'
    assert 'net: GET ' + url in a.out('cat /dev/kmesg')
    assert 'net: GET' not in b.out('cat /dev/kmesg')


def test_tabs_auth(tabs):
    """exportfs -A lets in only a client whose factotum has the secret."""
    a, b = tabs
    a.out('mkdir -p /tmp/s; echo secret stuff >/tmp/s/x')
    a.out("echo 'key proto=p9hmac dom=phosphor !secret=xyzzy' >/mnt/factotum/ctl")
    assert a.out('cat /mnt/factotum/ctl') == 'key proto=p9hmac dom=phosphor !secret?\n'
    a.out('exportfs -A /tmp/s')
    b.out('srv A; mkdir -p /n/A')
    r = b.run('mount /srv/A /n/A')
    assert 'no key' in r['err'], r
    b.out("echo 'key proto=p9hmac dom=phosphor !secret=wrong' >/mnt/factotum/ctl")
    r = b.run('mount /srv/A /n/A')
    assert 'authentication failed' in r['err'], r
    r = b.run('mount -n /srv/A /n/A')
    assert 'authentication required' in r['err'], r
    b.out("echo 'key proto=p9hmac dom=phosphor !secret=xyzzy' >/mnt/factotum/ctl")
    b.out('mount /srv/A /n/A')
    assert b.out('cat /n/A/x') == 'secret stuff\n'


def test_tabs_readonly_and_hangup(tabs):
    a, b = tabs
    a.out('mkdir -p /tmp/ro; echo keep >/tmp/ro/f')
    a.out('exportfs -R /tmp/ro')
    b.out('mkdir -p /n/A; srv A A /n/A')
    assert b.out('cat /n/A/f') == 'keep\n'
    for c in ['echo x >/n/A/f', 'echo x >/n/A/new', 'rm /n/A/f', 'chmod 777 /n/A/f']:
        assert 'read-only export' in b.run(c)['err'], c
    assert a.out('cat /tmp/ro/f') == 'keep\n'
    a.out('kill exportfs | rc')
    wait_until(lambda: 'hungup' in b.run('cat /n/A/f')['err'])
    assert 'no tab named Q' in b.run('srv Q')['err']
    assert 'connection refused' in b.run('srv tab!A!nothing nothing')['err']


def paste(s, text):
    """paste a line at the console's input, as a user would"""
    s.page.fill('#userinput', text)
    s.page.keyboard.press('Enter')


def test_rtc_two_pages(tabs):
    """WebRTC between two pages, the signals carried by copy and paste.
    No STUN server is given, so nothing leaves the machine."""
    a, b = tabs
    a.out('mkdir -p /tmp/rs; echo over webrtc >/tmp/rs/f')
    a.line('rtc -o -x /tmp/rs >/tmp/offer')
    wait_until(lambda: 'answer:' in a.screen())
    offer = a.page.evaluate('__t.fs.read("/tmp/offer")').strip()
    assert offer.startswith('rtc1:z') and '\n' not in offer and len(offer) < 4000, offer
    b.line('rtc >/tmp/answer')
    wait_until(lambda: 'offer:' in b.screen())
    paste(b, offer)
    wait_until(lambda: (b.page.evaluate('__t.fs.read("/tmp/answer")') or '').startswith('rtc1:'), timeout=10)
    answer = b.page.evaluate('__t.fs.read("/tmp/answer")').strip()
    paste(a, answer)
    wait_until(lambda: 'rtc: connected; serving /tmp/rs' in a.screen(), timeout=15)
    wait_until(lambda: 'rtc: connected; posted /srv/rtc' in b.screen(), timeout=15)
    b.out('mkdir -p /n/r; mount /srv/rtc /n/r')
    assert b.out('cat /n/r/f') == 'over webrtc\n'
    b.out('seq 1 50000 >/n/r/big')
    assert a.out('wc -l </tmp/rs/big').strip() == '50000'
    assert 'no stun server' in a.out('cat /dev/kmesg')


def test_rtc_bad_signals(sys):
    assert 'not a signal from rtc' in sys.run("echo 'answer hello' >/net/rtc/clone")['err']
    assert 'damaged' in sys.run("echo 'answer rtc1:z!!!' >/net/rtc/clone")['err']
    assert 'usage: stun' in sys.run("echo 'stun http://evil' >/net/rtc/clone")['err']
    assert 'made by hand' in sys.run('srv rtc!x')['err']


import struct


def s9(x):
    b = x.encode()
    return struct.pack('<H', len(b)) + b


def msg(typ, tag, body):
    return struct.pack('<IBH', 7 + len(body), typ, tag) + body


class R:
    def __init__(self, b):
        self.b, self.o = b, 0

    def take(self, fmt):
        v = struct.unpack_from('<' + fmt, self.b, self.o)
        self.o += struct.calcsize('<' + fmt)
        return v if len(v) > 1 else v[0]

    def s(self):
        n = self.take('H')
        v = self.b[self.o:self.o + n].decode()
        self.o += n
        return v

    def qid(self):
        return self.take('BIQ')

    def stat(self):
        n = self.take('H')
        end = self.o + n
        typ, dev = self.take('HI')
        qid = self.qid()
        mode, atime, mtime, length = self.take('IIIQ')
        d = dict(type=typ, dev=dev, qid=qid, mode=mode, mtime=mtime, length=length, name=self.s(), uid=self.s(), gid=self.s(), muid=self.s())
        assert self.o == end
        return d


def test_wire_bytes_independent_codec(sys):
    """exportfs -r on a pipe, driven byte by byte by a 9P2000 client written
    in Python from the specification, not from our code."""
    sys.out('mkdir -p /tmp/w/sub; echo -n hello, wire >/tmp/w/sub/f')
    tv = sys.page.evaluate("Array.from(P9.pack({type: 'Tversion', tag: 65535, msize: 8192, version: '9P2000'}))")
    assert bytes(tv) == bytes.fromhex('13000000' '64' 'ffff' '00200000' '0600' + b'9P2000'.hex())
    sys.page.evaluate('''__t.call(`
        const [a, b] = await p.pipe();
        await p.rfork(P9.RFPROC | P9.RFNOWAIT | P9.RFFDG, async c => {
            await c.dup(b, 0); await c.dup(b, 1); await c.close(a); await c.close(b);
            await c.exec('/bin/exportfs', ['exportfs', '-r', '/tmp/w']);
        });
        await p.close(b);
        window.__wire = a;`)''')

    def rpc(m):
        got = sys.page.evaluate('''h => __t.call(`
            const a = window.__wire;
            await p.write(a, P9.unhex('${h}'));
            let b = new Uint8Array(0);
            for (;;) {
                const n = b.length >= 4 ? new DataView(b.buffer).getUint32(0, true) : 0;
                if (n && b.length >= n) break;
                b = P9.concat([b, await p.read(a, 65536)]);
            }
            return P9.hex(b);`)''', m.hex())
        b = bytes.fromhex(got)
        size, typ, tag = struct.unpack_from('<IBH', b)
        assert size == len(b)
        return typ, tag, R(b[7:])

    typ, tag, r = rpc(msg(100, 0xffff, struct.pack('<I', 8192) + s9('9P2000')))
    assert (typ, tag, r.take('I'), r.s()) == (101, 0xffff, 8192, '9P2000')
    typ, tag, r = rpc(msg(104, 1, struct.pack('<II', 1, 0xffffffff) + s9('glenda') + s9('')))
    assert (typ, tag) == (105, 1) and r.qid()[0] == 0x80
    typ, tag, r = rpc(msg(110, 2, struct.pack('<IIH', 1, 2, 2) + s9('sub') + s9('f')))
    assert typ == 111 and r.take('H') == 2
    q1, q2 = r.qid(), r.qid()
    assert q1[0] == 0x80 and q2[0] == 0 and q1[2] != q2[2]
    typ, tag, r = rpc(msg(112, 3, struct.pack('<IB', 2, 0)))
    assert typ == 113 and r.qid() == q2
    typ, tag, r = rpc(msg(116, 4, struct.pack('<IQI', 2, 7, 100)))
    assert typ == 117 and r.take('I') == 4 and r.b[r.o:] == b'wire'
    typ, tag, r = rpc(msg(124, 5, struct.pack('<I', 2)))
    assert typ == 125
    r.take('H')
    d = r.stat()
    assert (d['name'], d['length'], d['qid']) == ('f', 11, q2)
    rpc(msg(110, 6, struct.pack('<IIH', 1, 3, 1) + s9('sub')))
    rpc(msg(112, 7, struct.pack('<IB', 3, 0)))
    typ, tag, r = rpc(msg(116, 8, struct.pack('<IQI', 3, 0, 8000)))
    n = r.take('I')
    ents = []
    while r.o < 4 + n:
        ents.append(r.stat()['name'])
    assert ents == ['f']
    typ, tag, r = rpc(msg(110, 9, struct.pack('<IIH', 1, 4, 1) + s9('nonesuch')))
    assert (typ, tag, r.s()) == (107, 9, 'file does not exist')
    typ, tag, r = rpc(msg(120, 10, struct.pack('<I', 2)))
    assert typ == 121
    typ, tag, r = rpc(msg(116, 11, struct.pack('<IQI', 2, 0, 10)))
    assert (typ, r.s()) == (107, 'unknown fid')


def test_wire_hostile_input(sys):
    """Garbage on the wire: well-framed nonsense gets Rerror or nothing,
    the server keeps serving; a bad frame ends the connection; nothing
    throws in the page."""
    sys.out('mkdir -p /tmp/h; echo x >/tmp/h/f')
    res = sys.page.evaluate('''__t.call(`
        const [a, b] = await p.pipe();
        await p.rfork(P9.RFPROC | P9.RFNOWAIT | P9.RFFDG, async c => {
            await c.dup(b, 0); await c.dup(b, 1); await c.close(a); await c.close(b);
            await c.exec('/bin/exportfs', ['exportfs', '-r', '/tmp/h']);
        });
        await p.close(b);
        const send = m => p.write(a, P9.pack(m));
        await send({type: 'Tversion', tag: 65535, msize: 8192, version: '9P2000'});
        await send({type: 'Tattach', tag: 1, fid: 1, afid: P9.NOFID, uname: 'glenda', aname: ''});
        // fuzz: random types and bodies in correct frames
        let seed = 7;
        const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
        for (let i = 0; i < 400; i++) {
            const n = rnd(40);
            const b = new Uint8Array(7 + n);
            new DataView(b.buffer).setUint32(0, 7 + n, true);
            b[4] = 100 + rnd(28); b[5] = 2; b[6] = 0;
            for (let j = 7; j < b.length; j++) b[j] = rnd(256);
            await p.write(a, b);
        }
        // still serving: a stat with a tag of its own comes back
        await send({type: 'Tstat', tag: 4242, fid: 1});
        let buf = new Uint8Array(0), ok = false;
        const ms = new P9.MsgStream();
        for (let k = 0; k < 2000 && !ok; k++) {
            for (const raw of ms.push(await p.read(a, 65536))) { const m = P9.unpack(raw); if (m.tag === 4242) ok = m.type === 'Rstat'; }
        }
        // a frame larger than msize: the server hangs up
        const big = new Uint8Array(8); new DataView(big.buffer).setUint32(0, 0x7fffffff, true); big[4] = 116;
        await p.write(a, big);
        let eof = false;
        for (let k = 0; k < 2000; k++) { const r = await p.read(a, 65536); if (!r.length) { eof = true; break; } }
        await p.close(a);
        return [ok, eof];`)''')
    assert res == [True, True]


def test_listen1_and_dial(sys):
    """listen1 answers calls with any command; nothing touches the tab
    network until a program uses it."""
    assert 'tab network' not in sys.out('cat /dev/kmesg')
    sys.out('listen1 tab!*!hello echo hello over the tab network &')
    sys.page.wait_for_timeout(100)
    me = sys.out('cat /net/tab/name').strip()
    assert sys.out('dial tab!%s!hello </dev/null' % me) == 'hello over the tab network\n'
    assert 'address in use' in sys.run('listen1 hello echo again')['err']
    assert sys.out('cat /dev/kmesg').count('this tab is ' + me) == 1


def test_flush_across_the_wire(tabs):
    """A read blocked on the other tab's console is flushed, through the
    wire and exportfs, when its reader is killed: the other tab's next
    line goes to its own shell."""
    a, b = tabs
    a.line('exportfs /dev')
    wait_until(lambda: 'exportfs: /dev at tab!A!9fs' in a.screen())
    b.out('mkdir -p /n/adev; import A / /n/adev')
    b.out('cat /n/adev/cons >/tmp/stolen &')
    b.page.wait_for_timeout(300)
    b.out('kill cat | rc')
    b.page.wait_for_timeout(300)
    a.line('echo typed in A')
    wait_until(lambda: a.screen().count('typed in A') == 2)
    assert b.out('cat /tmp/stolen') == ''
    assert b.out('cat /n/adev/sysname') == a.out('cat /dev/sysname')


def test_postmessage_popup(sys):
    """/net/pm: a popup of this page, opened from a key press, talks over
    postMessage; exportfs, srv and import work over it unchanged."""
    ctx = sys.page.context
    with ctx.expect_page() as info:
        sys.line('echo popup >/net/pm/ctl')
    pop = info.value
    from conftest import Sys, watch
    watch(ctx, pop, sys.errors, route=False)
    w = Sys(pop, sys.errors)
    pop.wait_for_function('window.__t && window.__t.ready', timeout=15000)
    wait_until(lambda: 'w1 popup' in sys.out('cat /net/pm/peers'))
    w.out('mkdir -p /tmp/pp; echo in the popup >/tmp/pp/f')
    assert w.out('exportfs -a pm!*!9fs /tmp/pp') == 'exportfs: /tmp/pp at pm!self!9fs\n'
    assert sys.out('srv pm!w1!9fs w1') == 'post /srv/w1 for pm!w1!9fs\n'
    sys.out('mkdir -p /n/w1; mount /srv/w1 /n/w1')
    assert sys.out('cat /n/w1/f') == 'in the popup\n'
    sys.out('echo from the opener >/n/w1/g')
    assert w.out('cat /tmp/pp/g') == 'from the opener\n'
    sys.out('mkdir -p /tmp/op; echo opener file >/tmp/op/x; exportfs -a pm!*!9fs /tmp/op')
    w.out('mkdir -p /n/op; import pm!opener!9fs / /n/op')
    assert w.out('cat /n/op/x') == 'opener file\n'
    assert w.out('cat /net/pm/peers') == 'opener opener\n'
    assert 'no window named w9' in sys.run('srv pm!w9!9fs w9')['err']
    assert 'connection refused' in sys.run('srv pm!w1!nothing x')['err']
    sys.out('echo close w1 >/net/pm/ctl')
    wait_until(lambda: pop.is_closed())


def test_postmessage_frame_and_origin(sys):
    """A frame of this page is a peer too; a message from a window that
    is not a peer, or from another origin, is ignored."""
    sys.out('echo frame >/net/pm/ctl')
    assert sys.out('cat /net/pm/peers') == 'f1 frame\n'
    fr = sys.page.frames[1]
    fr.wait_for_function('window.__t && window.__t.ready', timeout=15000)
    fr.evaluate('__t.run("mkdir -p /tmp/fr; echo framed >/tmp/fr/a; exportfs -a pm!*!9fs /tmp/fr")')
    sys.out('mkdir -p /n/f1; srv pm!f1!9fs f1 /n/f1')
    assert sys.out('cat /n/f1/a') == 'framed\n'
    sys.page.evaluate("window.postMessage({pm: 1, k: 'call', port: '9fs', fromc: 'x'}, '*')")
    sys.page.wait_for_timeout(100)
    assert sys.out('cat /net/pm/peers') == 'f1 frame\n'


def test_postmessage_over_http(page, http_url):
    """Served over http, pm posts to the page's own origin only."""
    from conftest import Sys
    s = Sys(page, page._errors).boot(http_url)
    s.out('echo frame >/net/pm/ctl')
    fr = page.frames[1]
    fr.wait_for_function('window.__t && window.__t.ready', timeout=15000)
    fr.evaluate('__t.run("mkdir -p /tmp/h; echo over http >/tmp/h/a; exportfs -a pm!*!9fs /tmp/h")')
    s.out('mkdir -p /n/f1; srv pm!f1!9fs f1 /n/f1')
    assert s.out('cat /n/f1/a') == 'over http\n'


def test_chat_over_the_tab_network(tabs):
    """The whole chat system is one file server, shared with exportfs.
    Everything is typed at the windows' prompts, in their name spaces."""
    a, b = tabs
    a.line('chatfs; exportfs -a tab!*!chat /mnt/chat')
    wait_until(lambda: 'exportfs: /mnt/chat at tab!A!chat' in a.screen())
    b.line('srv tab!A!chat chat /mnt/chat')
    wait_until(lambda: 'post /srv/chat for tab!A!chat' in b.screen())
    a.line('chat alice')
    b.line('chat bob')
    a.page.wait_for_timeout(300)
    a.line('hello from A')
    wait_until(lambda: 'alice: hello from A' in b.screen())
    b.line('hi from B')
    wait_until(lambda: 'bob: hi from B' in a.screen())
    assert 'alice: hello from A' in a.screen()
    a.line('')
    wait_until(lambda: a.screen().rstrip().endswith('%'))
