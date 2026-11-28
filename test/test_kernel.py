# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Kernel: the file protocol, name spaces, processes and notes.
The name space demonstrations of the mission are here as tests."""
import time


def lines(s):
    return [l for l in s.split('\n') if l]


def test_9p_wire_roundtrip(sys):
    r = sys.page.evaluate('''() => {
      const msgs = [
        {type:'Tversion', tag:65535, msize:8216, version:'9P2000'},
        {type:'Twalk', tag:1, fid:1, newfid:2, wname:['usr','glenda','ünïcode']},
        {type:'Rwalk', tag:1, wqid:[{type:0x80, vers:3, path:2**40+5}]},
        {type:'Twrite', tag:2, fid:3, offset:2**33, data:new Uint8Array([0,1,2,255])},
        {type:'Rerror', tag:4, ename:'file does not exist'},
        {type:'Rstat', tag:5, stat:{type:77, dev:1, qid:{type:0,vers:1,path:9}, mode:0o644, atime:1, mtime:2, length:12, name:'x', uid:'glenda', gid:'glenda', muid:'glenda'}},
      ];
      return msgs.map(m => { const b = P9.pack(m); const u = P9.unpack(b);
        return JSON.stringify(u, (k, v) => v instanceof Uint8Array ? Array.from(v) : v) === JSON.stringify(m, (k, v) => v instanceof Uint8Array ? Array.from(v) : v); });
    }''')
    assert all(r), r


def test_9p_known_bytes(sys):
    b = sys.page.evaluate("Array.from(P9.pack({type:'Tversion', tag:0xffff, msize:8192, version:'9P2000'}))")
    assert b == [19, 0, 0, 0, 100, 255, 255, 0, 32, 0, 0, 6, 0] + list(b'9P2000')


def test_9p_rejects_garbage(sys):
    r = sys.page.evaluate('''() => { const out = [];
      for (const b of [[1,2,3], [7,0,0,0,200,0,0], [9,0,0,0,110,0,0,0,0]]) {
        try { P9.unpack(new Uint8Array(b)); out.push('ok'); } catch (e) { out.push(e.name); } }
      return out; }''')
    assert r == ['P9Error', 'P9Error', 'P9Error']


def test_errors_are_plan9_strings(sys):
    assert 'file does not exist' in sys.run('cat /nope')['err']
    assert 'not a directory' in sys.run('cd /dev/time')['err']
    assert 'file is a directory' in sys.run('echo x > /tmp')['err']


def test_bind_union_and_unmount(sys):
    sys.out('mkdir -p /usr/bin; echo "#!/bin/rc" > /usr/bin/hello')
    before = sys.out('ls /bin')
    assert '/bin/hello' not in before.split()
    sys.out('bind -a /usr/bin /bin')
    both = sys.out('ls /bin')
    assert '/bin/hello' in both.split() and '/bin/ls' in both.split()
    sys.out('unmount /usr/bin /bin')
    assert sys.out('ls /bin') == before


def test_bind_before_shadows(sys):
    sys.out('mkdir -p /tmp/b; echo mine > /tmp/b/ls; chmod 755 /tmp/b/ls')
    sys.out('bind -b /tmp/b /bin')
    assert sys.out('cat /bin/ls') == 'mine\n'
    sys.out('unmount /tmp/b /bin')
    assert sys.out('cat /bin/ls').startswith('#!/sys/js ls')


def test_private_namespace_in_subshell(sys):
    sys.out('mkdir -p /tmp/x; echo secret > /tmp/x/only')
    inner = sys.out('@{rfork n; bind /tmp/x /lib; ls /lib}')
    assert '/lib/only' in inner
    assert '/lib/only' not in sys.out('ls /lib')
    assert '/lib/namespace' in sys.out('ls /lib')


def test_shared_namespace_without_rfork(sys):
    sys.out('mkdir -p /tmp/y; touch /tmp/y/z')
    sys.out('bind /tmp/y /n')
    assert '/n/z' in sys.out('ls /n')


def test_device_binds(sys):
    sys.out("mkdir -p /tmp/c; bind '#c' /tmp/c")
    assert '/tmp/c/time' in sys.out('ls /tmp/c')
    assert sys.out('cat /tmp/c/sysname').strip() != ''
    assert sys.out("cat '#c/user'") == sys.out('cat /dev/user')
    assert "#s/boot" in sys.out("ls '#s'")


def test_union_create(sys):
    sys.out('mkdir -p /tmp/u1 /tmp/u2 /tmp/m')
    sys.out('bind /tmp/u1 /tmp/m; bind -ac /tmp/u2 /tmp/m')
    sys.out('touch /tmp/m/new')
    assert sys.out('ls /tmp/u2') == '/tmp/u2/new\n'
    assert sys.out('ls /tmp/u1') == ''
    sys.out('unmount /tmp/m')
    sys.out('bind /tmp/u1 /tmp/m; bind -a /tmp/u2 /tmp/m')
    r = sys.run('touch /tmp/m/other')
    assert 'mounted directory forbids creation' in r['err']


def test_union_dedups_first_wins(sys):
    sys.out('mkdir -p /tmp/d1 /tmp/d2 /tmp/dm; echo one > /tmp/d1/f; echo two > /tmp/d2/f; echo only2 > /tmp/d2/g')
    sys.out('bind /tmp/d1 /tmp/dm; bind -a /tmp/d2 /tmp/dm')
    assert sys.out('ls /tmp/dm') == '/tmp/dm/f\n/tmp/dm/g\n'
    assert sys.out('cat /tmp/dm/f') == 'one\n'
    assert sys.out('cat /tmp/dm/g') == 'only2\n'


def test_proc_ns_of_another_process(sys):
    sys.out('sleep 5 &')
    apid = sys.out('echo $apid').strip()
    ns = sys.out('cat /proc/' + apid + '/ns')
    assert "bind '#c' /dev" in ns and 'cd ' in ns
    sys.out('echo kill > /proc/' + apid + '/ctl')


def test_ns_is_replayable(sys):
    sys.out('mkdir -p /tmp/r; bind -a /tmp/r /n')
    ns = sys.out('ns')
    sys.page.evaluate('t => window.__t.fs.write("/tmp/ns.rc", t)', ns)
    replayed = sys.out("@{ifs='\n' { src=`{cat /tmp/ns.rc} }; rfork N; for(l in $src) eval $l; ns}")
    def norm(t):
        return sorted(l for l in t.split('\n') if l and not l.startswith('cd '))
    assert norm(replayed) == norm(ns)


def test_cd_is_per_process(sys):
    sys.out('cd /tmp')
    assert sys.out('@{cd /dev; pwd}') == '/dev\n'
    assert sys.out('pwd') == '/tmp\n'


def test_dotdot_is_lexical(sys):
    sys.out('cd /dev/sys')
    assert sys.out('cd ..; pwd') == '/dev\n'


def test_dev_files(sys):
    t = sys.out('cat /dev/time').split()
    assert len(t) == 4 and int(t[0]) > 1700000000
    assert sys.out('cat /dev/user') == 'glenda'
    assert int(sys.out('cat /dev/zero | xd -b | head -n 1').split()[1], 16) == 0
    assert sys.out('cat /dev/null') == ''
    assert sys.out('ls /dev/sys').count('\n') > 8
    assert sys.out('cat /dev/sys/cores').strip().isdigit()


def test_env_is_a_directory(sys):
    sys.out('x=(a b c); true')
    raw = sys.page.evaluate("__t.fs.read('/env/x')")
    assert raw == 'a\x00b\x00c\x00'
    assert sys.out('rc -c \'echo $#x $x(2)\'') == '3 b\n'
    sys.out('echo -n hi > /env/fromfile')
    assert sys.out('rc -c \'echo $fromfile\'') == 'hi\n'


def test_srv_post_and_open(sys):
    assert '/srv/boot' in sys.out('ls /srv') and '/srv/ramfs' in sys.out('ls /srv')
    sys.out('ramfs -S scratch')
    sys.out('mkdir -p /n/s; mount -c /srv/scratch /n/s')
    sys.out('echo in ram > /n/s/f')
    assert sys.out('cat /n/s/f') == 'in ram\n'
    assert sys.out('@{rfork n; mkdir -p /tmp/q; mount /srv/scratch /tmp/q; cat /tmp/q/f}') == 'in ram\n'


def test_fd_device(sys):
    sys.out('echo hello > /tmp/fdt')
    assert sys.out('cat /fd/0 < /tmp/fdt') == 'hello\n'
    assert '/tmp/fdt' in sys.out('cat /fd/0ctl < /tmp/fdt')


def test_pipes_and_closed_pipe(sys):
    assert sys.out('seq 100000 | head -n 2') == '1\n2\n'
    assert sys.out('seq 3 | wc -l').split() == ['3']


def test_background_ps_kill_wait(sys):
    sys.out('sleep 100 &')
    apid = sys.out('echo $apid').strip()
    assert 'sleep' in sys.out('ps')
    assert 'Sleep' in sys.out('cat /proc/' + apid + '/status')
    t0 = time.time()
    sys.out('echo kill > /proc/' + apid + '/ctl; wait')
    assert time.time() - t0 < 5
    assert apid not in sys.out('ls /proc').split('\n')


def test_proc_files(sys):
    sys.out('sleep 50 &')
    apid = sys.out('echo $apid').strip()
    files = sys.out('ls -p /proc/' + apid).split()
    for f in ['args', 'ctl', 'fd', 'note', 'noteid', 'notepg', 'ns', 'status', 'text', 'wait']:
        assert f in files
    assert sys.out('cat /proc/' + apid + '/args') == 'sleep 50\n'
    st = sys.out('cat /proc/' + apid + '/status')
    assert st.split()[0] == 'sleep' and st.split()[1] == 'glenda'
    assert sys.out('cat /proc/' + apid + '/text').startswith('#!/sys/js sleep')
    sys.out('echo kill > /proc/' + apid + '/ctl')


def test_infinite_loop_is_interruptible_and_ui_lives(sys):
    sys.out('{while(~ a a) x=1} &')
    apid = sys.out('echo $apid').strip()
    t0 = time.time()
    for _ in range(5):
        sys.page.evaluate('1+1')
    assert time.time() - t0 < 2, 'UI froze'
    sys.out('echo kill > /proc/' + apid + '/ctl')
    time.sleep(0.2)
    assert apid not in sys.out('ls /proc').split('\n')


def test_note_interrupt(sys):
    sys.out('sleep 100 &')
    apid = sys.out('echo $apid').strip()
    sys.out('echo interrupt > /proc/' + apid + '/note')
    time.sleep(0.2)
    assert apid not in sys.out('ls /proc')


def test_ctrl_c_interrupts_foreground(sys):
    sys.line('sleep 100')
    time.sleep(0.3)
    assert 'sleep' in sys.out('ps')
    sys.page.keyboard.press('Control+c')
    time.sleep(0.3)
    assert 'sleep' not in sys.out('ps')
    sys.line('echo alive > /tmp/alive')
    time.sleep(0.3)
    assert sys.out('cat /tmp/alive') == 'alive\n'


def test_fork_bomb_is_capped(sys):
    r = sys.run('fn b { b & b & }; b')
    time.sleep(1)
    n = len(sys.page.evaluate('__t.procs()'))
    assert n <= 512
    sys.page.evaluate('''() => { for (const p of P9.K.procs.values()) if (p.text === 'rc' && p.pid > 5) try { P9.K.postnote(p, 'kill'); } catch (e) {} }''')
    time.sleep(0.5)


def test_trace(sys):
    sys.out('sleep 100 &')
    apid = sys.out('echo $apid').strip()
    sys.out('echo trace > /proc/' + apid + '/ctl')
    sys.out('echo kill > /proc/' + apid + '/ctl')
    sys.out('echo trace > /proc/$pid/ctl; ls /dev > /dev/null; echo trace off > /proc/$pid/ctl')


def test_rc_script_from_file(sys):
    sys.page.evaluate('''__t.fs.write('/usr/glenda/bin/rc/greet', '#!/bin/rc\\necho hello $1\\n')''')
    sys.out('chmod 755 /usr/glenda/bin/rc/greet')
    assert sys.out('greet world') == 'hello world\n'
    assert sys.out('file /usr/glenda/bin/rc/greet').endswith('rc executable file\n')


def test_create_keeps_execute_bits(sys):
    """as in Plan 9, a new file's permissions are perm & (~0666 | dir's
    0666): the directory can take away read and write, never execute"""
    sys.out('mkdir -p /tmp/perm')
    sys.page.evaluate('__t.call("await p.writefile(\'/tmp/perm/x\', \'#!/bin/rc\\\\necho ran\\\\n\', 0o775); await p.writefile(\'/tmp/perm/y\', \'z\', 0o666)")')
    assert sys.out("ls -l /tmp/perm/x | awk '{print $1}'") == '--rwxrwxr-x\n'
    assert sys.out("ls -l /tmp/perm/y | awk '{print $1}'") == '--rw-rw-rw-\n'
    assert sys.out('/tmp/perm/x') == 'ran\n'
