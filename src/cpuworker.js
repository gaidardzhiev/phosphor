// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

self.window = self;
importScripts('lib.js', '9p.js', 'kern.js', 'regexp.js', 'dev.js', 'fs.js', 'mnt.js', 'libc.js', 'rc.js',
  'cmd/files.js', 'cmd/text.js', 'cmd/sys.js', 'cmd/arch.js', 'cmd/net.js', 'cmd/exportfs.js', 'cmd/misc.js',
  'cmd/sh.js', 'cmd/sed.js', 'cmd/ed.js', 'sam.js', 'cmd/awk.js', 'cmd/mk.js', 'cmd/vim.js', 'cmd/fs.js',
  'vm.js', 'jwasm.js', 'cmd/jc.js', 'jlibc.js');
(function () {
'use strict';
const P9 = self.P9, K = P9.K;
let rcnote = 0;
K.kprint = s => { K.kmesg.push(s); };

async function start(m) {
  const init = new K.Proc(null);
  init.text = 'init'; init.args = ['init'];
  init.fgrp = new K.Fgrp(); init.pgrp = new K.Pgrp(); init.egrp = new K.Egrp();
  K.procs.set(init.pid, init);
  const slash = await K.attach(K.devtab['/'].srv(init, ''), '', P9.USER, '/');
  init.pgrp.slash = slash;
  init.dot = slash.incref();
  K.init = init;
  K.booted = P9.clock.mono();
  const set = (k, v) => init.egrp.vars.set(k, P9.utf8(v + '\0'));
  set('user', P9.USER); set('home', m.home); set('cputype', 'worker'); set('service', 'cpu');
  set('prompt', 'cpu% \0\t');
  await K.postsrv('ramfs', new P9.RamFs('ramfs'));

  const [a, b] = await init.pipe();
  const cb = init.fdchan(b), port = m.port;
  port.onmessage = e => { K.cwrite(null, cb, new Uint8Array(e.data), -1).catch(() => { }); };
  (async () => {
    for (;;) {
      let d;
      try { d = await K.cread(null, cb, P9.MSIZE, -1); } catch (e) { break; }
      if (!d.length) break;
      const c = d.slice();
      port.postMessage(c.buffer, [c.buffer]);
    }
  })();

  const pid = await init.rfork(P9.RFPROC | P9.RFFDG | P9.RFNOTEG | P9.RFNAMEG, async p => {
    p.text = 'cpu';
    const bind = (n, o, f) => p.bind(n, o, f);
    await bind('#c', '/dev', P9.MREPL);
    await bind('#d', '/fd', P9.MREPL);
    await bind('#e', '/env', P9.MREPL | P9.MCREATE);
    await bind('#p', '/proc', P9.MREPL);
    await bind('#s', '/srv', P9.MREPL | P9.MCREATE);
    const rfd = await p.open('/srv/ramfs', P9.ORDWR);
    await p.mount(rfd, -1, '/tmp', P9.MREPL | P9.MCREATE, ''); await p.close(rfd);
    await p.mount(a, -1, '/mnt/term', P9.MREPL, '');
    await p.close(a); await p.close(b);
    await bind('/mnt/term/dev', '/dev', P9.MBEFORE);
    await bind('/mnt/term/net', '/net', P9.MREPL);
    await bind('/mnt/term', '/', P9.MAFTER);
    try { await p.chdir(m.home); } catch (e) { if (e.fatal) throw e; }
    try { await bind(m.home + '/bin/rc', '/bin', P9.MAFTER); } catch (e) { if (e.fatal) throw e; }
    try { await bind('/mnt/term/j/bin', '/bin', P9.MAFTER); } catch (e) { if (e.fatal) throw e; }
    for (const fd of [0, 1, 2]) await p.open('/dev/cons', fd === 0 ? P9.OREAD : P9.OWRITE);
    rcnote = p.noteid;
    postMessage({ k: 'ready' });
    await p.exec('/bin/rc', m.cmd !== null && m.cmd !== undefined ? ['rc', '-c', m.cmd] : ['rc', '-i']);
    return '';
  });
  const w = await init.wait();
  void pid;
  postMessage({ k: 'exit', status: w.status || '' });
}

self.onmessage = e => {
  const m = e.data || {};
  switch (m.k) {
    case 'start': start(m).catch(x => postMessage({ k: 'exit', status: 'cpu: ' + P9.errstr(x) })); break;
    case 'note':
      if (rcnote) K.postnotepg(rcnote, String(m.note).slice(0, P9.NOTEMAX));
      postMessage({ k: 'noted' });
      break;
    case 'ping': postMessage({ k: 'pong', n: m.n }); break;
  }
};
})();
