// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, err = P9.err;
const cmd = P9.cmd;
const Proc = K.Proc.prototype;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

P9.netmkaddr = function (addr, net, svc) {
  const a = addr.split('!');
  if (a.length === 1) return (net || 'tab') + '!' + addr + (svc ? '!' + svc : '');
  if (a.length === 2 && svc && a[0] === (net || 'tab')) return addr + '!' + svc;
  return addr;
};

Proc.announce = async function (addr, o) {
  const net = (o && o.netdir) || '/net';
  const cs = await this.open(net + '/cs', P9.ORDWR);
  let ans;
  try { await this.write(cs, P9.utf8(addr)); ans = P9.str(await this.read(cs, 1024)).trim(); }
  finally { await this.close(cs); }
  const sp = ans.indexOf(' ');
  const clone = net + ans.slice(0, sp).replace(/^\/net/, ''), arg = ans.slice(sp + 1);
  const port = arg.split('!').slice(1).join('!') || arg;
  const ctl = await this.open(clone, P9.ORDWR);
  try {
    const n = P9.str(await this.read(ctl, 32)).trim();
    await this.write(ctl, P9.utf8('announce ' + port + '\n'));
    return { ctl, dir: P9.dirname(clone) + '/' + n };
  } catch (e) { await this.close(ctl); throw e; }
};
Proc.listen = async function (dir) {
  const ctl = await this.open(dir + '/listen', P9.ORDWR);
  try {
    const n = P9.str(await this.read(ctl, 32)).trim();
    const ndir = P9.dirname(dir) + '/' + n;
    const data = await this.open(ndir + '/data', P9.ORDWR);
    return { ctl, data, dir: ndir };
  } catch (e) { await this.close(ctl); throw e; }
};

const readline = async function (p, fd) {
  let s = '';
  for (;;) {
    const b = await p.read(fd, 65536);
    if (!b.length) break;
    s += P9.str(b);
    if (s.includes('\n') || s.length > 65536) break;
  }
  return s.split('\n')[0].trim();
};
const absdir = async function (p, name) {
  const path = P9.cleanname(P9.join(p.dot.path, name));
  let d;
  try { d = await p.stat(path); } catch (e) { if (e.fatal) throw e; await p.sysfatal(name + ': ' + P9.errstr(e)); }
  if (!P9.isdir(d)) await p.sysfatal(name + ': ' + P9.E.notdir);
  return path;
};
const serveproc = async function (p, fd, root, o, name) {
  await p.rfork(P9.RFPROC | P9.RFNOWAIT | P9.RFFDG, async cp => {
    cp.text = name || 'exportfs';
    const c = cp.fdchan(fd);
    for (let i = 0; i < cp.fgrp.fd.length; i++) if (i !== fd && cp.fgrp.fd[i]) await cp.close(i);
    await P9.servechan(c, new P9.Export(cp, root, o), cp);
    return '';
  });
};

cmd('exportfs', '[-AR] [-d dom] [-a addr] dir | [-AR] [-d dom] -r root', async function (p) {
  const { f, args } = P9.arg(p, 'ARd:a:r:');
  const o = { auth: !!f.A, readonly: !!f.R, dom: f.d || 'phosphor' };
  if (f.r !== undefined) {
    if (args.length || f.a) throw usage();
    const root = await absdir(p, f.r);
    await P9.servechan(p.fdchan(0), new P9.Export(p, root, o), p, p.fdchan(1));
    return '';
  }
  if (args.length !== 1) throw usage();
  const root = await absdir(p, args[0]);
  const addr = P9.netmkaddr(f.a || '*', 'tab', '9fs');
  let ann;
  try { ann = await p.announce(addr); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  const local = P9.str(await p.readfile(ann.dir + '/local')).trim();
  await p.write(1, 'exportfs: ' + root + ' at ' + local + (o.readonly ? ', read only' : '') + (o.auth ? ', with authentication (dom=' + o.dom + ')' : '') + '\n');
  await p.rfork(P9.RFPROC | P9.RFNOWAIT | P9.RFNOTEG | P9.RFFDG | P9.RFNAMEG, async cp => {
    cp.text = 'exportfs';
    for (let i = 0; i < cp.fgrp.fd.length; i++) if (i !== ann.ctl && cp.fgrp.fd[i]) await cp.close(i);
    for (;;) {
      let call;
      try { call = await cp.listen(ann.dir); } catch (e) { if (e.fatal) throw e; return P9.errstr(e); }
      K.kprint('exportfs: ' + root + ' to ' + P9.str(await cp.readfile(call.dir + '/remote')).trim());
      await serveproc(cp, call.data, root, o, 'exportfs');
      await cp.close(call.data); await cp.close(call.ctl);
    }
  });
  await p.close(ann.ctl);
  return '';
}, `
NAME
     exportfs - serve a name space to another tab or machine

SYNOPSIS
     exportfs [ -AR ] [ -d dom ] [ -a addr ] dir
     exportfs [ -AR ] [ -d dom ] -r root

DESCRIPTION
     Exportfs serves part of its name space with 9P2000, the real
     protocol, byte for byte, so that another system can mount it.

     The first form announces addr (default tab!*!9fs: this tab,
     port 9fs, on the tab network of ip(3)), prints the address,
     and leaves a process exportfs that answers each call by
     serving dir. The name space served is a copy of the one
     exportfs was started in: later binds in the shell do not
     change it. Kill the process (kill exportfs | rc) to stop.

     With -r, as in Plan 9, exportfs serves root on its standard
     input, writing replies to its standard output, and returns
     when the input ends; listen1 and rtc use this form.

     -R refuses every change: opening for writing, create,
     remove and wstat. -A requires authentication with
     factotum's p9hmac in domain dom (default phosphor): only a
     client whose factotum holds the same secret can attach.

     Walks cannot leave dir: .. at dir stays there. Qids of the
     many servers behind dir are renumbered so they stay
     unique, as the protocol requires.

EXAMPLES
     In one tab:
          exportfs /usr/glenda
     In another:
          srv A
          mount /srv/A /n/A
          ls /n/A

SEE ALSO
     srv(4), import(4), listen1(8), rtc(1), factotum(4), ip(3)
`);

cmd('srv', '[-abcnq] system [srvname [mountpoint]]', async function (p) {
  const { f, args } = P9.arg(p, 'abcnq');
  if (args.length < 1 || args.length > 3) throw usage();
  const addr = P9.netmkaddr(args[0], 'tab', '9fs');
  const name = args[1] || addr.split('!')[1];
  if (!name || name.includes('/')) await p.sysfatal('bad srv name: ' + name);
  const sf = '/srv/' + name;
  let fd;
  try { fd = await p.open(sf, P9.ORDWR); } catch (e) { if (e.fatal) throw e; fd = -1; }
  if (fd < 0) {
    let c;
    try { c = await p.dial(addr); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
    try {
      const pf = await p.create(sf, P9.OWRITE | P9.OEXCL, 0o600);
      try { await p.write(pf, String(c.data)); } finally { await p.close(pf); }
    } finally { await p.close(c.ctl); }
    fd = c.data;
    if (!f.q) await p.write(1, 'post ' + sf + ' for ' + addr + '\n');
  }
  try {
    if (args[2]) {
      const flag = (f.a ? P9.MAFTER : f.b ? P9.MBEFORE : P9.MREPL) | (f.c ? P9.MCREATE : 0);
      try { await P9.amount(p, fd, args[2], flag, '', { noauth: f.n }); }
      catch (e) { if (e.fatal) throw e; await p.sysfatal('mount ' + args[2] + ': ' + P9.errstr(e)); }
    }
  } finally { await p.close(fd); }
  return '';
}, `
NAME
     srv - dial a file server and post the connection in /srv

SYNOPSIS
     srv [ -abcnq ] system [ srvname [ mountpoint ]]

DESCRIPTION
     Srv dials system, a dial string whose network defaults to
     tab and whose service defaults to 9fs, so that srv A dials
     tab!A!9fs, the exportfs of the tab named A. The connection
     is posted as /srv/srvname (default: the system's name), for
     anyone to mount. If it is already posted, srv uses it.

     With a mountpoint srv also mounts it there, authenticating
     with factotum(4) when the server asks unless -n is given.
     -a, -b and -c are as for bind(1). -q prints nothing.

EXAMPLES
          srv A
          mount /srv/A /n/A
          srv -c A A /n/A

SEE ALSO
     exportfs(4), import(4), mount(1), ip(3)
`);

P9.rimport = async function (p, f, args) {
  if (args.length < 2 || args.length > 3) throw usage();
  const addr = P9.netmkaddr(args[0], 'tab', '9fs');
  const file = args[1], mtpt = args[2] || args[1];
  let c;
  try { c = await p.dial(addr); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  try {
    const flag = (f.a ? P9.MAFTER : f.b ? P9.MBEFORE : P9.MREPL) | (f.c ? P9.MCREATE : 0);
    await P9.amount(p, c.data, mtpt, flag, file, { noauth: f.n });
  } catch (e) { if (e.fatal) throw e; await p.sysfatal('import ' + file + ': ' + P9.errstr(e)); }
  finally { await p.close(c.data); await p.close(c.ctl); }
  return '';
};
P9.defman(4, 'import', `
NAME
     import - mount part of another system's name space

SYNOPSIS
     import [ -abcn ] system file [ mountpoint ]
     import [ -v ] [ dir ]

DESCRIPTION
     With two or more arguments, import dials system (as srv
     does: A means tab!A!9fs), attaches to file in the name
     space exported there, and mounts it on mountpoint (default:
     file). The remote end must run exportfs; file is taken
     inside the directory it exports. -a, -b and -c are as for
     bind(1); -n skips authentication.

     The other form, with no argument or one, takes files from
     the browser; see import(1).

EXAMPLES
     Use the other tab's network, so web requests go out from it:
          import A /net /net
     Write on the other tab's screen:
          import A /dev /n/adev; echo hello >/n/adev/cons

SEE ALSO
     exportfs(4), srv(4), import(1)
`);

cmd('listen1', '[-v] addr cmd [arg ...]', async function (p) {
  const { f, args } = P9.arg(p, 'v');
  if (args.length < 2) throw usage();
  const parts = args[0].split('!');
  const addr = parts.length === 1 ? 'tab!*!' + args[0] : parts.length === 2 ? 'tab!' + args[0] : args[0];
  let ann;
  try { ann = await p.announce(addr); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  const path = args[1].includes('/') ? args[1] : '/bin/' + args[1];
  for (;;) {
    const call = await p.listen(ann.dir);
    if (f.v) await p.eprint('listen1: call from ' + P9.str(await p.readfile(call.dir + '/remote')).trim() + '\n');
    await p.rfork(P9.RFPROC | P9.RFNOWAIT | P9.RFFDG, async cp => {
      await cp.dup(call.data, 0); await cp.dup(call.data, 1);
      for (let i = 3; i < cp.fgrp.fd.length; i++) if (cp.fgrp.fd[i]) await cp.close(i);
      await cp.exec(path, args.slice(1));
      return '';
    });
    await p.close(call.data); await p.close(call.ctl);
  }
}, `
NAME
     listen1 - answer calls on one address with a command

SYNOPSIS
     listen1 [ -v ] addr cmd [ arg ... ]

DESCRIPTION
     Listen1 announces addr (tab!*!port, or *!port, or port) and,
     for each call, runs cmd with the conversation as standard
     input and output. It runs until killed. -v reports each
     caller on standard error.

EXAMPLES
          listen1 echo cat &          # an echo service at tab!A!echo
          listen1 9fs exportfs -r /tmp &

SEE ALSO
     exportfs(4), ip(3)
`);

cmd('rtc', '[-o] [-s stun] [-x dir] [-AR] [-d dom] [srvname]', async function (p) {
  const { f, args } = P9.arg(p, 'os:x:ARd:');
  if (args.length > 1) throw usage();
  const name = args[0] || 'rtc';
  const root = f.x !== undefined ? await absdir(p, f.x) : null;
  const ctl = await p.open('/net/rtc/clone', P9.ORDWR);
  try {
    const n = P9.str(await p.read(ctl, 32)).trim();
    const dir = '/net/rtc/' + n;
    const say = async s => { await p.write(ctl, P9.utf8(s)); };
    try {
      if (f.s) await say('stun ' + f.s);
      if (f.o) {
        await say('offer');
        await p.write(1, P9.str(await p.readfile(dir + '/signal')));
        await p.eprint('rtc: give that offer to the other machine; paste its answer here.\nanswer: ');
        await say('accept ' + await readline(p, 0));
      } else {
        await p.eprint('rtc: paste the offer from the other machine.\noffer: ');
        await say('answer ' + await readline(p, 0));
        await p.write(1, P9.str(await p.readfile(dir + '/signal')));
        await p.eprint('rtc: give that answer to the other machine.\n');
      }
    } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
    const t0 = P9.clock.mono();
    for (;;) {
      const st = P9.str(await p.readfile(dir + '/status')).trim();
      if (/Established/.test(st)) break;
      if (/Closed/.test(st)) await p.sysfatal(st.replace(/^rtc \d+ /, ''));
      if (P9.clock.mono() - t0 > 60000) await p.sysfatal('no connection after a minute');
      await p.sleep(100);
    }
    const data = await p.open(dir + '/data', P9.ORDWR);
    if (root) {
      await serveproc(p, data, root, { auth: !!f.A, readonly: !!f.R, dom: f.d || 'phosphor' }, 'exportfs');
      await p.eprint('rtc: connected; serving ' + root + ' to the other machine\n');
    } else {
      const pf = await p.create('/srv/' + name, P9.OWRITE | P9.OEXCL, 0o600);
      try { await p.write(pf, String(data)); } finally { await p.close(pf); }
      await p.eprint('rtc: connected; posted /srv/' + name + '\n');
    }
    await p.close(data);
  } finally { await p.close(ctl); }
  return '';
}, `
NAME
     rtc - connect to another machine over WebRTC, by hand

SYNOPSIS
     rtc -o [ -s stun ] [ -x dir [ -AR ] [ -d dom ]] [ srvname ]
     rtc [ -s stun ] [ -x dir [ -AR ] [ -d dom ]] [ srvname ]

DESCRIPTION
     Two browsers can talk directly, but each must first learn
     how to reach the other, and there is no server to tell them.
     Rtc has the user carry the messages. On one machine,
     rtc -o prints an offer, a line starting rtc1:, and waits.
     Copy it to the other machine (mail, chat, a text file) and
     run rtc there: it asks for the offer, then prints an answer.
     Copy the answer back and paste it where the first is
     waiting. Both then say connected.

     The connection is a reliable byte stream. With -x, this end
     serves dir with exportfs over it (-A and -R as there);
     otherwise it is posted as /srv/srvname (default rtc), to be
     mounted with mount(1). Typically one machine exports and
     the other mounts.

     No server is asked for anything unless -s names a STUN
     server (stun:host:port), which tells each browser its
     public address; without one, only machines that reach each
     other directly, as on one local network, connect.

EXAMPLES
     Machine one:
          rtc -o -x /usr/glenda
     Machine two:
          rtc
          mount /srv/rtc /n/one

SEE ALSO
     ip(3), exportfs(4), srv(4)
`);
for (const [n, sec] of [['exportfs', 4], ['srv', 4], ['listen1', 8]]) {
  P9.man[sec + '/' + n] = P9.man['1/' + n];
  delete P9.man['1/' + n];
}
})();
