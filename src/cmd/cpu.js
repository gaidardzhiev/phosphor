// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });
P9.cpus = new Set();

cmd('cpu', '[-k] [-t seconds] [-c command]', async function (p) {
  const { f, args } = P9.arg(p, 'kt:c:');
  if (args.length) throw usage();
  if (f.k) {
    const n = P9.cpus.size;
    for (const c of [...P9.cpus]) c.kill('killed by cpu -k');
    await p.write(1, 'cpu: ' + n + ' killed\n');
    return '';
  }
  const limit = f.t === undefined ? 5 : Number(f.t);
  if (!(limit > 0 && limit <= 3600)) throw usage();
  if (location.protocol === 'file:')
    await p.sysfatal('the browser does not start workers from a page opened as a file; serve the page (./try.sh) and open it over http');
  if (typeof Worker === 'undefined' || typeof MessageChannel === 'undefined') await p.sysfatal('this browser has no Web Workers');

  let worker;
  try { worker = new Worker(new URL('src/cpuworker.js', location.href)); }
  catch (e) { await p.sysfatal('cannot start a worker: ' + (e.message || e.name)); }
  const mc = new MessageChannel();
  const home = (P9.str(await p.readfile('/env/home').catch(() => P9.utf8('/usr/' + p.user))).split('\0')[0]) || '/usr/' + p.user;

  const [a, b] = await p.pipe();
  const helper = (name, fn) => p.rfork(P9.RFPROC | P9.RFNOWAIT | P9.RFFDG | P9.RFNOTEG, async cp => {
    cp.text = name;
    return fn(cp);
  });
  await helper('exportfs', async cp => { const c = cp.fdchan(a); await cp.close(b); await P9.servechan(c, new P9.Export(cp, '/'), cp); return ''; });
  let done = null, status = '', alive = true;
  const finished = new Promise(r => { done = r; });
  const st = { kill: why => { if (!alive) return; alive = false; worker.terminate(); status = why; mc.port1.close(); P9.cpus.delete(st); done(); } };
  P9.cpus.add(st);
  await helper('cpupump', async cp => {
    const c = cp.fdchan(b);
    await cp.close(a);
    mc.port1.onmessage = e => { K.cwrite(null, c, new Uint8Array(e.data), -1).catch(() => { }); };
    while (alive) {
      let d;
      try { d = await K.cread(cp, c, P9.MSIZE, -1); } catch (e) { if (e.fatal) throw e; break; }
      if (!d.length) break;
      const x = d.slice();
      mc.port1.postMessage(x.buffer, [x.buffer]);
    }
    await cp.close(b);
    return '';
  });
  await p.close(a); await p.close(b);

  let waiting = 0, timer = null;
  worker.onmessage = e => {
    const m = e.data || {};
    if (m.k === 'exit') { alive = false; status = String(m.status || ''); worker.terminate(); P9.cpus.delete(st); done(); }
    if (m.k === 'noted' || m.k === 'pong') { waiting = 0; clearTimeout(timer); timer = null; }
  };
  worker.onerror = e => { e.preventDefault(); st.kill('cpu: the worker failed: ' + (e.message || 'no reason given')); };
  const forward = note => {
    if (!alive) return;
    worker.postMessage({ k: 'note', note });
    if (!timer) {
      waiting = P9.clock.mono();
      timer = setTimeout(() => { if (waiting) { K.kprint('cpu: no answer to a note in ' + limit + 's; worker stopped'); st.kill('cpu: the cpu server did not answer in ' + limit + 's; stopped it'); } }, limit * 1000);
    }
  };
  p.setnotify(n => { if (n === 'interrupt' || n === 'hangup') { forward(n); return true; } return false; });
  worker.postMessage({ k: 'start', port: mc.port2, user: p.user, home, cmd: f.c === undefined ? null : f.c }, [mc.port2]);

  let over = false;
  finished.then(() => { over = true; });
  while (!over) {
    try { await p.sleep(50); }
    catch (e) { if (e.fatal) { st.kill('killed'); throw e; } }
  }
  clearTimeout(timer);
  if (status && /stopped it|killed|failed/.test(status)) await p.eprint(status + '\n');
  return status;
}, `
NAME
     cpu - run commands in a worker: a CPU server in the browser

SYNOPSIS
     cpu [ -t seconds ] [ -c command ]
     cpu -k

DESCRIPTION
     Cpu starts a second kernel in a Web Worker, a thread of its
     own, and runs rc there: interactive, in this window, or
     command with -c. As with Plan 9's cpu, the terminal exports
     its name space to the CPU server in 9P (over a
     MessageChannel); the worker mounts it on /mnt/term and binds
     the terminal's /dev, /usr and /net over its own, so the
     remote rc reads and writes this window, works in the home
     directory, and dials from this page. Its prompt is cpu%.
     /tmp there is the worker's own, in memory.

     Interrupts (^C) and hangups are passed to the remote
     processes. The worker runs on another thread, so a program
     that never yields there cannot freeze the page: if the
     worker does not acknowledge a note within seconds (default
     5), cpu stops it, the one kind of preemption a page has.
     cpu -k stops every cpu worker of this page at once.

DIAGNOSTICS
     Browsers do not start workers from a page opened as a file
     (file://): there cpu says so. Serve the page, for instance
     with ./try.sh, and open it over http.

     Programs that draw on the page itself (acme, the plumber)
     are not in the worker; vim and the rest are, and use the
     window's files through /mnt/term.

SEE ALSO
     rc(1), exportfs(4), intro(4)
`);
})();
