# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 10: drawing, sound, the clipboard, accessibility, phones, the
long tail of programs, the manual, degraded browsers, idle cost."""
import re
import struct

from conftest import wait_until, Sys, watch


def screen_image(sys):
    b = bytes(sys.page.evaluate('''__t.call("return Array.from(await p.readfile('/dev/screen'))")'''))
    head = b[:60].decode().split()
    assert head[0] == 'r8g8b8' and len(b[:60]) == 60, head
    x0, y0, x1, y1 = map(int, head[1:])
    w, h = x1 - x0, y1 - y0
    assert len(b) == 60 + w * h * 3
    px = lambda x, y: tuple(b[60 + (y * w + x) * 3:60 + (y * w + x) * 3 + 3])[::-1]
    return w, h, px


def test_draw_device(sys):
    sys.out("{ echo size 200 100; echo color red; echo fill 10 10 50 50; echo color '#0000ff'; echo line 0 99 199 99; echo text 60 20 hello } >/dev/draw")
    assert sys.out('cat /dev/draw') == '200 100\n'
    w, h, px = screen_image(sys)
    assert (w, h) == (200, 100)
    assert px(20, 20) == (0xff, 0x44, 0x44)
    assert px(100, 99) == (0, 0, 0xff)
    assert px(150, 5) == (0, 5, 0)
    sys.line("echo 'size 50 40' >/dev/draw; echo 'fill 0 0 9 9' >/dev/draw")
    wait_until(lambda: sys.page.evaluate("document.querySelectorAll('#terminal canvas.pic').length") == 1)
    assert sys.page.evaluate("document.querySelector('#terminal canvas.pic').width") == 50
    r = sys.run("echo 'bogus 1 2' >/dev/draw")
    assert 'unknown command bogus' in r['err']
    assert 'bad color' in sys.run("echo 'color nosuch' >/dev/draw")['err']
    assert 'size must be' in sys.run("echo 'size 99999 1' >/dev/draw")['err']
    sys.line('echo between')
    wait_until(lambda: 'between' in sys.screen())
    sys.line("echo 'disc 5 5 3' >/dev/draw")
    wait_until(lambda: sys.page.evaluate("document.querySelectorAll('#terminal canvas.pic').length") == 2)


def test_clock_and_mandelbrot(sys):
    sys.out('clock -o -s 100')
    w, h, px = screen_image(sys)
    assert (w, h) == (100, 100)
    assert px(50, 50) == (0, 0xff, 0x41)
    sys.out('mandelbrot -w 90 -i 40')
    w, h, px = screen_image(sys)
    assert (w, h) == (90, 60)
    assert px(63, 30) == (0, 5, 0)
    assert px(0, 0) != (0, 5, 0)
    sys.line('clock -s 80')
    sys.page.wait_for_timeout(300)
    assert 'clock' in sys.out('ps')
    sys.page.keyboard.press('Control+c')
    wait_until(lambda: 'clock' not in sys.out('ps'))


def test_bell_and_audio(sys):
    assert sys.page.evaluate('P9.audiostate().made') is False
    n = sys.page.evaluate('P9.W.bells || 0')
    sys.line("printf 'ding\\a\\n'; echo >/dev/bell; echo rung")
    wait_until(lambda: '\nrung\n' in sys.screen())
    assert sys.page.evaluate('P9.W.bells') == n + 2
    assert 'ding' in sys.screen() and '\x07' not in sys.screen()
    assert sys.out('cat /dev/volume') == 'audio out 70\n'
    sys.out('echo audio out 30 >/dev/volume')
    assert sys.out('cat /dev/volume') == 'audio out 30\n'
    assert 'audio out 0 to 100' in sys.run('echo audio out 300 >/dev/volume')['err']
    sys.line('seq 1 3000 >/dev/audio; echo played')
    wait_until(lambda: '\nplayed\n' in sys.screen())
    st = sys.page.evaluate('P9.audiostate()')
    assert st['made'] and 'audio:' not in sys.screen(), (st, sys.screen())


def test_bell_and_audio_without_a_gesture(browser):
    ctx = browser.new_context()
    ctx.add_init_script("Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: false, isActive: false } })")
    pg = ctx.new_page()
    errors = []
    watch(ctx, pg, errors)
    s = Sys(pg, errors).boot()
    r = s.run('echo x >/dev/audio')
    assert 'only after a key press or click' in r['err'], r
    ctx.close()
    assert not errors


def test_snarf_and_clipboard(browser):
    ctx = browser.new_context()
    pg = ctx.new_page()
    errors = []
    watch(ctx, pg, errors)
    s = Sys(pg, errors).boot()
    s.out('echo cut me >/dev/snarf')
    assert s.out('cat /dev/snarf') == 'cut me\n'
    r = s.run('cat /dev/clipboard')
    assert 'clipboard: the browser refused' in r['err'], r
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    pg.bring_to_front()
    s.out('echo to the system >/dev/clipboard')
    assert s.out('cat /dev/clipboard') == 'to the system\n'
    assert pg.evaluate('navigator.clipboard.readText()') == 'to the system\n'
    ctx.close()
    assert not errors


def test_live_region_and_labels(sys):
    sys.line('echo said aloud')
    wait_until(lambda: 'said aloud' in sys.page.evaluate("document.getElementById('live').textContent"))
    assert sys.page.evaluate("document.getElementById('live').getAttribute('aria-live')") == 'polite'
    assert sys.page.evaluate("document.getElementById('userinput').getAttribute('aria-label')") == 'command line'
    assert sys.page.evaluate('document.activeElement.id') == 'userinput'
    assert sys.page.evaluate("getComputedStyle(document.getElementById('keyrow')).display") == 'none'


def test_phone_key_row(browser):
    ctx = browser.new_context(viewport={'width': 390, 'height': 760}, has_touch=True, is_mobile=True)
    pg = ctx.new_page()
    errors = []
    watch(ctx, pg, errors)
    s = Sys(pg, errors).boot()
    assert pg.evaluate("getComputedStyle(document.getElementById('keyrow')).display") == 'flex'
    s.line('echo first')
    s.line('sleep 100')
    pg.wait_for_timeout(200)
    pg.tap('#keyrow [data-k=Ctrl]')
    assert 'on' in pg.get_attribute('#keyrow [data-k=Ctrl]', 'class')
    pg.keyboard.insert_text('c')
    wait_until(lambda: 'sleep' not in s.out('ps'))
    assert 'on' not in (pg.get_attribute('#keyrow [data-k=Ctrl]', 'class') or '')
    pg.tap('#keyrow [data-k=ArrowUp]')
    pg.tap('#keyrow [data-k=ArrowUp]')
    assert pg.input_value('#userinput') == 'echo first'
    pg.tap('#keyrow [data-c="|"]')
    assert pg.input_value('#userinput') == 'echo first|'
    ctx.close()
    assert not errors


def test_fortune_and_tour(sys):
    lines = sys.out('cat /lib/fortunes').splitlines()
    assert len(lines) > 30
    assert sys.out('fortune').strip() in lines
    out = sys.out('tour </dev/null')
    for s in ['Everything is a file', '% cat /dev/sysname', 'hello from a union', 'no hi here', 'kept', '% clock -o -s 160']:
        assert s in out, (s, out)
    assert out.strip().splitlines()[-1] in lines
    assert 'pause' in sys.out('cat /rc/bin/tour')


def test_sh_compat(sys):
    sh = lambda src: sys.out("sh -c '%s'" % src.replace("'", "''"))
    assert sh('X="hello  there"; echo "$X"') == 'hello  there\n'
    assert sh('echo ~') == '/usr/glenda\n'
    assert sh('false; echo $?') == 'false\n'
    assert sh('true && echo yes || echo no; false && echo yes || echo no') == 'yes\nno\n'
    assert sh('ls /nonesuch 2>&1 | grep -c exist') == '1\n'
    assert sh('ls /nonesuch 2>/dev/null; echo after') == 'after\n'
    assert sh('for i in a b c; do echo $i; done') == 'a\nb\nc\n'
    assert sh('if [ -d /tmp ]; then echo dir; else echo no; fi') == 'dir\n'
    assert sh('if test -f /nonesuch; then echo 1; elif true; then echo 2; else echo 3; fi') == '2\n'
    assert sh('n=a; while [ $n != aaa ]; do echo $n; n=${n}a; done') == 'a\naa\n'
    assert sh('n=a; until [ $n = aa ]; do n=`echo $n | sed "s/$/a/"`; done; echo $n') == 'aa\n'
    assert sh('greet() { echo "hi $1"; }; greet you') == 'hi you\n'
    assert sh("echo 'single $x' \"$(echo sub)\"") == 'single $x sub\n'
    assert sh('export A=b; echo $A') == 'b\n'
    assert sh('(cd /tmp; pwd); pwd') == '/tmp\n/usr/glenda\n'
    sys.out("echo '#!/bin/sh' >/tmp/s.sh; echo 'echo args: $# $1 $2' >>/tmp/s.sh")
    assert sys.out('sh /tmp/s.sh x y') == 'args: 2 x y\n'
    assert sys.out("sh -n -c 'echo $HOME 2>&1'") == 'echo $home >[2=1]\n'
    r = sys.run("sh -c 'case x in x) echo;; esac'")
    assert 'switch' in r['err'], r


def test_patch(sys):
    sys.out('cd /tmp; seq 1 20 >a; seq 1 20 | sed \'s/^5$/five/; /^12$/d; s/^18$/18\\nnineteen-ish/\' >b')
    sys.out('cd /tmp; diff -u a b >ab.u; diff a b >ab.n; cp a a1; cp a a2')
    assert sys.out('cd /tmp; patch a1 <ab.u; cmp a1 b && echo same') == 'same\n'
    assert sys.out('cd /tmp; patch a2 <ab.n; cmp a2 b && echo same') == 'same\n'
    assert sys.out('cd /tmp; patch -R a1 <ab.u; cmp a1 a && echo back') == 'back\n'
    sys.out("cd /tmp; { echo new top; echo another; cat a } >a3")
    r = sys.run('cd /tmp; patch a3 <ab.u')
    assert 'offset 2' in r['err'] and r['status'] == '', r
    sys.out('cd /tmp; seq 100 120 >a4')
    r = sys.run('cd /tmp; patch a4 <ab.u')
    assert 'FAILED' in r['err'] and 'hunks failed' in r['status'], r
    sys.out('cd /tmp; cp a target; diff -u target b >named')
    assert sys.out('cd /tmp; patch <named; cmp target b && echo named') == 'named\n'


def test_manual_is_complete(sys):
    missing = sys.page.evaluate(r"""() => {
      const names = new Set();
      for (const k of Object.keys(P9.man)) {
        names.add(k.split('/')[1]);
        const m = /NAME\n\s+([^\n]*?) - /.exec(P9.man[k]);
        if (m) for (const n of m[1].split(/,\s*/)) names.add(n.trim());
      }
      return Object.keys(P9.progs).filter(n => !names.has(n)); }""")
    assert missing == [], missing
    for sec in '1234567':
        assert sys.run('man %s intro' % sec)['status'] == '', sec
    for name in sys.out('ls /rc/bin').split():
        assert sys.run('man ' + name.split('/')[-1])['status'] == '', name
    bad = sys.page.evaluate(r"""() => Object.entries(P9.man).filter(([k, t]) => !/^NAME\n/.test(t)).map(([k]) => k)""")
    assert bad == [], bad


DEGRADE = '''
(() => {
  const del = (o, k) => { try { Object.defineProperty(o, k, { value: undefined, configurable: true }); } catch (e) { } };
  del(Navigator.prototype, 'deviceMemory'); del(Navigator.prototype, 'userAgentData');
  del(Navigator.prototype, 'getBattery'); del(Navigator.prototype, 'clipboard');
  del(Navigator.prototype, 'locks');
  if (window.StorageManager) del(StorageManager.prototype, 'getDirectory');
  del(window, 'BroadcastChannel'); del(window, 'CompressionStream'); del(window, 'DecompressionStream');
  del(window, 'RTCPeerConnection');
})();
'''


def test_degraded_browser(browser):
    """A browser without deviceMemory, userAgentData, getBattery, OPFS,
    BroadcastChannel, CompressionStream, the clipboard, Web Locks or
    WebRTC still boots without errors and says what it cannot do."""
    ctx = browser.new_context()
    ctx.add_init_script(DEGRADE)
    pg = ctx.new_page()
    errors = []
    watch(ctx, pg, errors)
    s = Sys(pg, errors).boot()
    assert pg.evaluate('typeof BroadcastChannel') == 'undefined'
    assert s.out('cat /dev/sys/mem /dev/sys/model /dev/sys/battery') == 'unknown\nunknown\nnone\n'
    s.out('echo kept >/usr/glenda/x; cat /usr/glenda/x')
    assert 'no BroadcastChannel' in s.run('exportfs /tmp')['err']
    assert 'does not let pages read' in s.run('cat /dev/clipboard')['err']
    assert 'WebRTC' in s.run('echo offer >/net/rtc/clone')['err']
    assert 'gzip: this browser has no CompressionStream' in s.run('echo hello | gzip >/tmp/x.gz')['err']
    assert 'no BroadcastChannel' in s.run('cat /net/tab/name')['err']
    assert pg.evaluate("__t.call('return P9.K.rootfs.frozen')") == ''
    ctx.close()
    assert not errors, errors


def test_idle_is_cheap(sys):
    """Idle: no busy loops. The grain and the cursor are all that run."""
    cdp = sys.page.context.new_cdp_session(sys.page)
    cdp.send('Performance.enable')
    get = lambda: {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}
    sys.page.wait_for_timeout(500)
    a = get()
    sys.page.wait_for_timeout(3000)
    b = get()
    busy = (b['TaskDuration'] - a['TaskDuration']) / (b['Timestamp'] - a['Timestamp'])
    assert busy < 0.05, busy


def test_fuzz_rc_and_names(sys):
    """Random rc text and file names with Unicode and control characters:
    errors are text, never an uncaught exception."""
    res = sys.page.evaluate(r'''__t.call(`
        let seed = 12345;
        const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
        const alpha = ['a', 'b', ' ', '$', '{', '}', '(', ')', '\\'', '"', '|', '&', ';', '<', '>', '^', '=', '~', '!', '@', '*', '[', ']', '#', '\\n', '\x60', 'é', '世', '\\u0001', 'if', 'for', 'fn', 'echo', 'x'];
        let n = 0;
        for (let i = 0; i < 300; i++) {
            let src = '';
            const len = 1 + rnd(20);
            for (let j = 0; j < len; j++) src += alpha[rnd(alpha.length)];
            const r = new P9.Rc(p);
            try { await Promise.race([r.runsrc('{' + src + '\\n} >/dev/null >[2=1] </dev/null\\n'), new Promise(res => setTimeout(res, 200))]); } catch (e) { if (!(e instanceof P9.P9Error) && !e.fatal) throw e; }
            n++;
        }
        // names with Unicode and control characters
        const names = ['naïve', '日本語', 'tab\\there', 'bell\\u0007', 'nul?', 'emoji😀', 'new\\nline', ' lead', 'x'.repeat(200)];
        await p.writefile('/tmp/fz', '');
        const made = [];
        for (const nm of names) {
            try { await p.writefile('/tmp/' + nm, nm); made.push(nm); } catch (e) { if (!(e instanceof P9.P9Error)) throw e; }
        }
        const ls = P9.unpackdirs(await p.readfile('/tmp')).map(d => d.name);
        return [n, made.every(m => ls.includes(m)), made.length];`)''')
    assert res[0] == 300 and res[1] and res[2] >= 8, res
    out = sys.run('ls /tmp')['out']
    assert '日本語' in out


def test_test_clock_and_entropy(sys):
    """In test mode the clock and the entropy source can be fixed."""
    sys.page.evaluate('__t.clock(86400 * 1000 * 365)')
    assert sys.out('date -n').strip() == str(86400 * 365)
    sys.page.evaluate('__t.seed(42)')
    a = sys.page.evaluate('''__t.call("return P9.hex(await p.pread(await p.open('/dev/random', 0), 16, 0))")''')
    sys.page.evaluate('__t.seed(42)')
    b = sys.page.evaluate('''__t.call("return P9.hex(await p.pread(await p.open('/dev/random', 0), 16, 0))")''')
    assert a == b and a != '0' * 32
    sys.page.evaluate('__t.clock(null)')
    assert abs(int(sys.out('date -n')) - int(sys.page.evaluate('Date.now() / 1000'))) < 5


def test_readme_tour(sys):
    """The README's five-minute tour runs as printed (but for the lines
    that dial out or take over the screen)."""
    import pathlib
    text = pathlib.Path(__file__).resolve().parent.parent.joinpath('readme.md').read_text()
    block = text.split('Type *tour* for a guided version')[1].split('```')[1]
    lines = [re.split(r'\s+# ', l)[0].rstrip() for l in block.splitlines()[1:] if l.strip()]
    ran = 0
    for l in lines:
        if l.startswith(('hget', 'acme')):
            continue
        r = sys.run(l)
        if l == 'hi':
            assert 'does not exist' in r['err'], r
        else:
            assert r['err'] == '', (l, r)
        ran += 1
    assert ran >= 9
    assert sys.out('cat /n/s/x') == 'kept\n'
