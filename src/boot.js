// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, W = P9.W, E = P9.E;
const TEST = /(^|[?&])test(=|&|$)/.test(location.search);
W.testmode = TEST;

const tmo = (p, ms) => Promise.race([Promise.resolve(p), new Promise(r => setTimeout(() => r(null), ms))]).catch(() => null);
function uaArch(u) { if (/arm64|aarch64/i.test(u)) return 'aarch64'; if (/armv8|armv7/i.test(u)) return 'armv8l'; if (/x86_64|Win64|WOW64|x64|amd64/i.test(u)) return 'x86_64'; if (/i686|i386/i.test(u)) return 'i686'; if (/iPhone|iPad/i.test(u)) return 'aarch64'; return 'x86_64'; }
function parseBrowser(u) {
  let m;
  if ((m = u.match(/Edg\/(\d+)/))) return 'Edge ' + m[1];
  if ((m = u.match(/OPR\/(\d+)/))) return 'Opera ' + m[1];
  if ((m = u.match(/Firefox\/(\d+)/))) return 'Firefox ' + m[1];
  if ((m = u.match(/Chrome\/(\d+)/))) return 'Chrome ' + m[1];
  if ((m = u.match(/Version\/(\d+).*Safari/))) return 'Safari ' + m[1];
  return 'Browser';
}
function gpuName() {
  try {
    const c = document.createElement('canvas');
    const g = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!g) return null;
    const e = g.getExtension('WEBGL_debug_renderer_info');
    return String(e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)).slice(0, 80);
  } catch (e) { return null; }
}
P9.probe = async function (again) {
  const n = navigator, ua = n.userAgent, uad = n.userAgentData;
  const I = { ua, cores: Math.min(n.hardwareConcurrency || 4, 64), memGB: n.deviceMemory || null };
  let hi = null;
  if (uad && uad.getHighEntropyValues) hi = await tmo(uad.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion']), 600);
  let os = (uad && uad.platform) || null;
  if (!os) os = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /CrOS/i.test(ua) ? 'ChromeOS' : /Mac/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Unknown';
  let ver = '';
  const pv = hi && hi.platformVersion;
  if (os === 'Windows' && pv) ver = parseInt(pv, 10) >= 13 ? '11' : '10';
  else if (pv && os !== 'Linux') ver = pv.replace(/\.0$/, '');
  else if (os === 'Android') { const m = ua.match(/Android\s([\d.]+)/); ver = m ? m[1] : ''; }
  else if (os === 'iOS') { const m = ua.match(/OS (\d+)[_.](\d+)/); ver = m ? m[1] + '.' + m[2] : ''; }
  I.os = os; I.osver = ver;
  I.model = (hi && hi.model) || '';
  I.browser = parseBrowser(ua);
  I.gpu = again && P9.INFO ? P9.INFO.gpu : gpuName();
  let arch = uaArch(ua);
  if (hi && hi.architecture) {
    if (hi.architecture === 'x86') arch = hi.bitness === '32' ? 'i686' : 'x86_64';
    else if (hi.architecture === 'arm') arch = hi.bitness === '32' ? 'armv8l' : 'aarch64';
  } else if (os === 'macOS' && I.gpu && /Apple (M\d|GPU)/.test(I.gpu)) arch = 'aarch64';
  I.arch = arch;
  const dpr = window.devicePixelRatio || 1;
  I.screen = Math.round(screen.width * dpr) + 'x' + Math.round(screen.height * dpr);
  I.depth = screen.colorDepth || 24; I.dpr = dpr;
  I.touch = n.maxTouchPoints || 0;
  I.lang = n.language || 'en-US';
  try { I.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { I.tz = 'UTC'; }
  I.online = n.onLine !== false;
  const c = n.connection || n.mozConnection || n.webkitConnection;
  I.net = c ? { type: c.effectiveType || '', down: c.downlink || 0, rtt: c.rtt || 0 } : null;
  const [bat, est] = await Promise.all([
    n.getBattery ? tmo(n.getBattery(), 500) : null,
    n.storage && n.storage.estimate ? tmo(n.storage.estimate(), 500) : null,
  ]);
  I.battery = bat ? { pct: Math.round(bat.level * 100), charging: !!bat.charging } : null;
  I.quota = est && est.quota ? est.quota : null; I.usage = est && est.usage ? est.usage : 0;
  I.memEst = !I.memGB;
  I.memKB = (I.memGB || 4) * 1048576;
  return I;
};
const DEFAULTS = { cores: 4, memGB: null, memEst: true, memKB: 4194304, os: 'Unknown', osver: '', model: '', browser: 'Browser', gpu: null, arch: 'x86_64', screen: '1920x1080', depth: 24, dpr: 1, touch: 0, lang: 'en-US', tz: 'UTC', online: true, net: null, battery: null, quota: null, usage: 0, ua: navigator.userAgent };

const HOME = '/usr/' + P9.USER;
P9.file('/lib/namespace', `# the boot name space, read by init through newns.
# each line is a bind, mount, unmount or cd, as in rc.

# the root: the system image (#/) with the root file server after it
mount -ac '#s/boot' /root
bind -ac /root /

# kernel devices
bind '#c' /dev
bind '#d' /fd
bind -c '#e' /env
bind '#p' /proc
bind -c '#s' /srv

# mount points for everyone: the image's, then writable ones on the root
bind -ac /root/n /n
bind -ac /root/mnt /mnt

# yesterday's files, read only; the browser's uploads and downloads
mount '#s/dump' /n/dump
mount '#s/plumb' /mnt/plumb
mount '#s/factotum' /mnt/factotum
mount '#s/venti' /mnt/venti
mount '#s/src' /sys/src
bind -a '#U' /dev
bind -a '#A' /dev

# the network: web and websockets; tcp and udp are there to refuse
bind -a '#I' /net

# programs: compiled ones first, then rc scripts, then C programs for j
bind -a /rc/bin /bin
bind -a /j/bin /bin

# /tmp is in memory, served by the ramfs posted at boot
mount -c '#s/ramfs' /tmp
`);
P9.file('/lib/profile', `# the default profile, copied to $home/lib/profile on first boot
bind -a $home/bin/rc /bin
prompt=('% ' '	')
cd $home
`);

P9.newns = async function (p, text, vars) {
  const errs = [];
  for (let line of text.split('\n')) {
    line = line.replace(/#.*/, m => /^#[a-zA-Z|/]/.test(m) && !/^#\s/.test(m) ? m : '').trim();
    line = line.replace(/(^|\s)#\s.*$/, '').trim();
    if (!line) continue;
    const a = P9.tokenize(line).map(w => w.replace(/\$(\w+)/g, (m, v) => vars[v] !== undefined ? vars[v] : m));
    const cmd = a.shift();
    let flags = '';
    while (a.length && /^-[abcCq]+$/.test(a[0])) flags += a.shift().slice(1);
    const fl = (flags.includes('b') ? P9.MBEFORE : flags.includes('a') ? P9.MAFTER : P9.MREPL) | (flags.includes('c') ? P9.MCREATE : 0);
    try {
      if (cmd === 'bind') await p.bind(a[0], a[1], fl);
      else if (cmd === 'mount') { const fd = await p.open(a[0], P9.ORDWR); try { await p.mount(fd, -1, a[1], fl, a[2] || ''); } finally { await p.close(fd); } }
      else if (cmd === 'unmount') { if (a.length === 2) await p.unmount(a[0], a[1]); else await p.unmount(null, a[0]); }
      else if (cmd === 'cd') await p.chdir(a[0]);
      else if (cmd === 'clear') await p.rfork(P9.RFCNAMEG);
      else errs.push('newns: unknown command ' + cmd);
    } catch (e) { if (e.fatal) throw e; errs.push('newns: ' + line + ': ' + P9.errstr(e)); }
  }
  return errs;
};

function fscons(root) {
  const run = async (line) => {
    const a = line.trim().split(/\s+/);
    switch (a[0]) {
      case 'df': {
        let blocks = '-';
        try { blocks = await root.store.count(); } catch (e) { }
        return 'used ' + root.bytes + ' files ' + root.nfiles + ' blocks ' + blocks + ' dumps ' + root.dumps.length + ' store ' + root.backend + '\n';
      }
      case 'status': return [
        'store ' + root.backend + (P9.storewhy.length ? ' (' + P9.storewhy.join('; ') + ')' : ''),
        'format ' + P9.FSVER,
        'root ' + (root.sup ? root.sup.root : 'none'),
        'seq ' + (root.sup ? root.sup.seq : 0),
        'saved ' + (root.lastsave ? P9.datestr(root.lastsave) : 'never'),
        'commits ' + root.saves + ' failed ' + root.failures,
        'dirty ' + (root.dirty ? 'yes' : 'no'),
        root.full ? 'full ' + root.full : root.frozen ? 'frozen ' + root.frozen : 'state ok',
        '',
      ].join('\n');
      case 'sync': return await root.save() ? 'saved\n' : 'sync: ' + (root.frozen || root.full || root.warned || 'not saved') + '\n';
      case 'snap': try { return 'snap: /n/dump/' + await root.snap() + '\n'; } catch (e) { return 'snap: ' + P9.errstr(e) + '\n'; }
      case 'dumps': return root.dumps.map(x => x.name + ' ' + P9.datestr(x.t) + '\n').join('') || 'no dumps\n';
      case 'gc': try { return await root.gc(); } catch (e) { return 'gc: ' + P9.errstr(e) + '\n'; }
      case 'reset': {
        let r;
        try { r = await root.reset(a[1] === 'all'); } catch (e) { return 'reset: ' + P9.errstr(e) + '\n'; }
        return (a[1] === 'all' ? 'reset: the store and its dumps are erased' : 'reset: the root file server is empty' + (r.kept ? '; the old tree is /n/dump/' + r.kept : '')) +
          ', home directory recreated' + (r.ok ? '' : ', but saving failed') + '\n';
      }
      case 'migrate': {
        let have = false;
        try { have = localStorage.getItem('sh_fs') !== null || localStorage.getItem('sh_fs2') !== null; } catch (e) { }
        if (a[1] === 'clean') {
          if (!have) return 'migrate: nothing to clean\n';
          if (!await root.save() || root.dirty) return 'migrate: the new store is not saved; keeping the old keys\n';
          try { localStorage.removeItem('sh_fs'); localStorage.removeItem('sh_fs2'); localStorage.removeItem('sh_booted'); } catch (e) { return 'migrate: ' + e.name + '\n'; }
          return 'migrate: old sh_fs and sh_fs2 removed\n';
        }
        return have ? 'migrate: the old keys are still kept (' + (root.migrated !== undefined ? 'migrated ' + root.migrated + ' files this boot' : 'already migrated') + '); migrate -c removes it\n' : 'migrate: no old files\n';
      }
      case 'help': case '': return 'commands: df status sync snap dumps gc reset [all] migrate [clean]\n';
    }
    return 'unknown command ' + a[0] + '\n';
  };
  return run;
}
P9.mkhome = function (root) {
  root.mkpath('/n', 0o775);
  root.mkpath('/mnt', 0o775);
  root.mkpath(HOME + '/bin/rc', 0o775);
  root.mkpath(HOME + '/lib', 0o775);
  root.mkpath(HOME + '/tmp', 0o775);
  root.mkpath('/j/bin', 0o775);
  root.mkpath('/j/lib', 0o775);
  if (!root.lookup(HOME + '/lib/profile')) root.putfile(HOME + '/lib/profile', P9.files['/lib/profile'].text, 0o664);
  if (!root.lookup(HOME + '/lib/plumbing')) root.putfile(HOME + '/lib/plumbing', '# plumbing rules: reread whenever this file changes; see plumber(4)\ninclude basic\n', 0o664);
};

K.sysname = P9.NAME;
K.reboot = function () {
  if (K.rootfs) K.rootfs.flush();
  try { localStorage.removeItem('sh_booted'); } catch (e) { }
  location.reload();
};
async function kinit() {
  const init = new K.Proc(null);
  init.text = 'init'; init.args = ['init'];
  init.fgrp = new K.Fgrp(); init.pgrp = new K.Pgrp(); init.egrp = new K.Egrp();
  K.procs.set(init.pid, init);
  const slash = await K.attach(K.devtab['/'].srv(init, ''), '', P9.USER, '/');
  init.pgrp.slash = slash;
  init.dot = slash.incref();
  K.init = init;

  const root = new P9.RootFs();
  K.rootfs = root;
  const owner = P9.rootlock();
  const ready = root.loading = root.load().catch(e => {
    root.frozen = 'cannot load: ' + P9.errstr(e);
    K.kprint('rootfs: ' + root.frozen + '; running in memory');
    return 'damaged';
  }).then(async how => {
    if (how !== 'damaged' && !(await owner)) {
      root.frozen = 'another tab of this browser is saving the root file server; changes in this tab are not saved';
      how = 'shared';
      K.kprint('rootfs: ' + root.frozen);
      P9.rootlock(true).then(() => K.kprint('rootfs: the tab that saved the root has closed; reload this tab to save changes again'));
    }
    if (P9.T0) P9.T0.load = performance.now();
    root.suspend = true;
    P9.mkhome(root);
    root.suspend = false;
    root.how = how;
    root.loading = null;
    if (root.dirty) root.changed(root.root);
    return how;
  });
  window.addEventListener('pagehide', () => root.flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') root.flush(); });
  await K.postsrv('boot', root);
  await K.postsrv('dump', new P9.DumpFs(root));
  await K.postsrv('venti', P9.ventisrv(root));
  await K.postsrv('src', P9.srcsrv());
  await K.postsrv('plumb', P9.plumbsrv());
  await K.postsrv('factotum', P9.factotumsrv());
  const tmp = new P9.RamFs('ramfs');
  await K.postsrv('ramfs', tmp);
  await K.postsrv('cons', K.devtab.c.srv(init, ''));

  {
    const pipe = new P9.PipeSrv();
    const r = await K.attach(pipe, '', P9.USER, '#|');
    const end = async (wn, q, path) => { const fid = K.newfid(pipe); await pipe.rpc({ type: 'Twalk', tag: 1, fid: r.fid, newfid: fid, wname: [wn] }); return K.copen(null, new K.Chan(pipe, fid, P9.qid(0, 0, q), path), P9.ORDWR); };
    const a = await end('data', 1, '#s/fscons'), b = await end('data1', 2, '#|/data1');
    await K.cclose(r);
    const run = fscons(root);
    (async () => {
      for (;;) {
        let buf;
        try { buf = await K.cread(null, b, 8192, -1); } catch (e) { break; }
        if (!buf.length) break;
        let outs = '';
        for (const l of P9.str(buf).split('\n')) if (l.trim() !== '') outs += await run(l);
        await K.cwrite(null, b, P9.utf8(outs), -1).catch(() => { });
      }
    })();
    K.srvdev().post('fscons', a);
  }

  const vars = { user: P9.USER, sysname: K.sysname, home: HOME, cputype: (P9.INFO.arch || 'x86_64'), objtype: 'js', service: 'terminal', terminal: P9.NAME + ' ' + P9.VERSION };
  for (const [k, v] of Object.entries(vars)) init.egrp.vars.set(k, P9.utf8(v + '\0'));
  init.egrp.vars.set('path', P9.utf8('.\0/bin\0'));
  init.egrp.vars.set('prompt', P9.utf8('% \0\t\0'));
  if (P9.T0) P9.T0.ns = performance.now();
  const errs = await P9.newns(init, P9.files['/lib/namespace'].text, vars);
  for (const e of errs) K.kprint(e);
  return { root, ready, errs };
}

const SRCMK = String.raw`page.html:V:
	awk -f mkpage.awk index.html >page.html
	ls -l page.html

download:V: page.html
	cp page.html /dev/download/phosphor.html

clean:V:
	rm -f page.html
`;
const SRCAWK = String.raw`BEGIN {
	while ((getline l < "src/boot.js") > 0) {
		if (l ~ /^P9\.LATE = \[/) on = 1
		if (on) {
			s = l
			while (match(s, /'src\/[^']*'/)) {
				late[n++] = substr(s, RSTART + 1, RLENGTH - 2)
				s = substr(s, RSTART + RLENGTH)
			}
			if (l ~ /\];/) on = 0
		}
	}
	close("src/boot.js")
	if (n == 0) { print "mkpage: no P9.LATE in src/boot.js" > "/fd/2"; exit 1 }
}
function inline(f,	l) {
	print "<script>"
	while ((getline l < f) > 0) {
		gsub(/<\/script/, "<\\/script", l)
		print l
	}
	close(f)
	print "</script>"
}
/<script( defer)? src="[^"]*"><\/script>/ {
	match($0, /src="[^"]*"/)
	f = substr($0, RSTART + 5, RLENGTH - 6)
	if (f == "src/boot.js") {
		for (i = 0; i < n; i++) inline(late[i])
		print "<script>P9.lateinline = true</script>"
	}
	inline(f)
	next
}
{ print }
`;
P9.srcsrv = function () {
  const S = P9.S, cache = new Map();
  const names = () => {
    const set = new Set(['src/cpuworker.js']);
    for (const s of document.querySelectorAll('script[src]')) { const a = s.getAttribute('src'); if (/^src\/[A-Za-z0-9_\/.-]+\.js$/.test(a)) set.add(a); }
    for (const a of P9.LATE) set.add(a);
    return [...set].sort();
  };
  const fetched = async path => {
    if (cache.has(path)) return cache.get(path);
    const err = P9.err;
    if (location.protocol === 'file:') throw err('/sys/src: the browser does not let a page opened as a file read its own files; serve it (./try.sh) and open it over http');
    let r;
    try { r = await fetch(path, { cache: 'no-cache', credentials: 'omit' }); } catch (e) { throw err('/sys/src: cannot read ' + path + ' from where the page came from'); }
    if (!r.ok) throw err('/sys/src: ' + path + ': ' + r.status);
    const b = new Uint8Array(await r.arrayBuffer());
    cache.set(path, b);
    return b;
  };
  const file = path => S.file({ mode: 0o664, length: () => (cache.get(path) || P9.EMPTY).length,
    open: async f => { f.aux = await fetched(path); }, read: (f, off, n) => P9.readbytes(f.aux, off, n) });
  const text = t => S.file({ mode: 0o664, length: () => P9.utf8(t).length, read: (f, off, n) => P9.readbytes(t, off, n) });
  const tree = () => {
    const root = { 'index.html': file('index.html'), mkfile: text(SRCMK), 'mkpage.awk': text(SRCAWK) };
    for (const [path, f] of Object.entries(P9.files)) {
      const m = /^\/sys\/src\/(libc|cmd)\/([^/]+)$/.exec(path);
      if (m) (root[m[1]] = root[m[1]] || {})[m[2]] = text(f.text);
    }
    const sub = {};
    for (const n of names()) {
      const parts = n.split('/');
      let d = sub;
      for (const x of parts.slice(1, -1)) d = d[x] = d[x] || {};
      d[parts[parts.length - 1]] = n;
    }
    const mk = o => S.dir(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? file(v) : mk(v)])), { mode: P9.DMDIR | 0o775 });
    root.src = mk(sub);
    for (const k of ['libc', 'cmd']) if (root[k]) root[k] = S.dir(root[k], { mode: P9.DMDIR | 0o775 });
    return Object.entries(root);
  };
  return new P9.Synth('src', 'M', S.dir(() => tree(), { mode: P9.DMDIR | 0o775 }), { uid: 'sys' });
};

P9.defman(4, 'src', `
NAME
     src - the system's own source

SYNOPSIS
     /sys/src/index.html
     /sys/src/src/...
     /sys/src/mkfile
     /sys/src/mkpage.awk

DESCRIPTION
     /sys/src holds the files this page was made from: the page
     and every script, read from where the page came from when a
     file is first opened, never at boot. It belongs to sys and
     is read only; a copy is the user's:

          cp -r /sys/src $home/src
          cd $home/src
          acme src/cmd/sys.js         # or sam, ed, sed
          mk                          # page.html
          mk download                 # to the browser's downloads

     The mkfile's default target, page.html, is index.html with
     every script inside it, in the page's order, the scripts the
     page loads after the prompt (P9.LATE) included, so the page
     opens by itself with no other file, even as a file. The
     shipped page needs no build; this is the system building
     itself, not how it is made.

DIAGNOSTICS
     A page opened as a file cannot read its own files; the
     error says to serve it (./try.sh) and open it over http. The
     built page has no cpu(1), whose worker is a separate script.

SEE ALSO
     mk(1), awk(1), acme(1)
`);

P9.prog('rio', async function rio(p) {
  if (p.args.includes('-w') || p.args.includes('-p')) {
    if (!W.started) { await p.eprint('rio: -w and -p need the window system running\n'); return 'usage'; }
    if (!W.deskon || !W.pixon) { await P9.loadlate(); }
    if (p.args.includes('-p')) { if (!await W.pixon()) await p.eprint('rio: pixels are on already\n'); return ''; }
    if (!W.deskon()) await p.eprint('rio: windows are on already\n');
    return '';
  }
  if (P9.T0) P9.T0.rio = performance.now();
  const ws = new W.WSrv();
  await P9.postmountsrv(p, ws, 'rio.' + P9.USER, '/mnt/wsys', P9.MREPL, 'rio');
  const win = W.newwin();
  const shellpid = await p.rfork(P9.RFPROC | P9.RFNAMEG | P9.RFENVG | P9.RFFDG | P9.RFNOTEG, async cp => {
    const fd = await cp.open('/srv/rio.' + P9.USER, P9.ORDWR);
    await cp.mount(fd, -1, '/dev', P9.MBEFORE, String(win.id));
    await cp.close(fd);
    for (let i = 0; i < cp.fgrp.fd.length; i++) if (cp.fgrp.fd[i]) await cp.close(i);
    await cp.open('/dev/cons', P9.OREAD);
    await cp.open('/dev/cons', P9.OWRITE);
    await cp.open('/dev/cons', P9.OWRITE);
    win.noteid = cp.noteid;
    win.procs = { rc: cp };
    await cp.writeto('/dev/label', K.sysname);
    await cp.exec('/bin/rc', ['rc', '-il']);
  });
  void shellpid;
  P9.W.started = true;
  for (;;) {
    const w = await p.wait();
    if (w.pid === shellpid && !(W.desk && W.desk.on)) { K.reboot(); return ''; }
  }
}, `
NAME
     rio - window system

SYNOPSIS
     rio [ -w | -p ]

DESCRIPTION
     Rio serves the files of each window, posts itself as
     /srv/rio.$user, mounts its root at /mnt/wsys, and starts
     rc in window 1 with the window's files mounted before the
     console device in /dev:

          cons consctl cursor frame history kbd label mouse
          text wctl winid winname wsys/

     Rio -w, typed once rio runs, turns the screen into a
     desktop of overlapping windows, window 1 among them. Button
     3 on the background gives rio's menu: New (sweep a
     rectangle with the mouse, or click for a default size; the
     window gets rc in a name space of its own, built from
     /lib/namespace), Resize, Move, Delete and Hide (each then
     asks for a window with a click), and the hidden windows, to
     bring one back. A click on a window makes it current, and
     Alt-\` goes to the next; Escape cancels a menu choice. Each
     window's wctl takes the same operations as text: resize -r
     minx miny maxx maxy (or -dx, -dy), move -minx x -miny y,
     hide, unhide, top, current, delete, and new; reading it
     gives the window's rectangle and state. A full-screen
     program covers the whole screen while it runs. Without -w
     these wctl messages fail and say so.

     Rio -p does the same and draws every window on one canvas,
     in pixels, in the bitmap font /lib/font/vt323/vt323.18.font
     (font(6)), made from the page's face when first needed. The
     keyboard, the mouse and the menu work as with -w. Pictures
     from /dev/draw are not drawn on the canvas.

     In the scrollback, button 2 (the middle button) runs the
     selected text, or the word under it, as if typed; button 3
     sends the selection, or the file name under it, to the
     plumber from the shell's directory, so a file name printed
     by ls or grep opens in acme.

     Typing goes to /dev/cons a line at a time (or a key at a
     time after rawon on /dev/consctl). Control-C posts
     interrupt to the window's note group. Tab completes file
     names using the shell's own name space. Arrow keys step
     through /dev/history. Control-L clears; Control-D at an
     empty prompt is end of file.

     There is one window. When its shell exits, the system
     restarts.

SEE ALSO
     cons(3), frame(3)
`);

let bt = 0;
const mktime = () => { bt += P9.rand(380000) / 1e6 + 0.04; return '[' + bt.toFixed(6).padStart(12, ' ') + ']'; };
function bootlog(I, k) {
  bt = 0;
  const km = (s, c) => ({ t: mktime() + ' ' + s, c: c || '', d: 14, k: true });
  const ok = s => ({ t: '         [  OK  ] ' + s + '.', c: 'ok-line', d: 60 });
  const nprog = Object.keys(P9.progs).length, nman = Object.keys(P9.man).length;
  const B = [
    km(P9.NAME + ' ' + P9.VERSION + ': a Plan 9-like kernel in a browser tab', 'bright'),
    km('host: ' + I.os + (I.osver ? ' ' + I.osver : '') + (I.model ? ' / ' + I.model : '') + ', ' + I.browser, 'dim'),
    km('cpu0: ' + I.arch + ', ' + I.cores + ' logical processor' + (I.cores > 1 ? 's' : '') + '; the kernel runs on one JavaScript thread'),
    km('memory: ' + (I.memEst ? 'size hidden by the browser' : I.memGB + 'G reported by the browser (rounded)')),
    km('#/: system image: ' + nprog + ' programs, ' + nman + ' manual pages'),
    km('devices: ' + Object.keys(K.devtab).sort().map(c => '#' + c + ' ' + K.devtab[c].name).join(', '), 'dim'),
  ];
  if (I.gpu) B.push(km('draw: ' + I.gpu));
  B.push(km('screen: ' + I.screen + ' ' + I.depth + 'bpp @' + I.dpr + 'x'));
  if (I.touch) B.push(km('input: touch screen, ' + I.touch + ' contact' + (I.touch > 1 ? 's' : '')));
  B.push(km('clock: time zone ' + I.tz + ', locale ' + I.lang));
  B.push(I.online ? km('net: link up' + (I.net ? ', ' + I.net.type + (I.net.down ? ', ~' + I.net.down + ' Mbit/s' : '') + (I.net.rtt ? ', rtt ' + I.net.rtt + 'ms' : '') : '')) : km('net: link down', 'err'));
  if (I.battery) B.push(km('battery: ' + I.battery.pct + '% (' + (I.battery.charging ? 'charging' : 'discharging') + ')'));
  if (I.quota) B.push(km('storage: ' + Math.round(I.quota / 1048576) + ' MiB quota for this origin'));
  B.push(km('rootfs: ' + ({ loaded: 'loaded', new: 'new and empty', damaged: 'damaged; running in memory', migrated: 'new; migrated ' + (k.root.migrated || 0) + ' files from the old sh_fs', migrated2: 'new; moved ' + (k.root.migrated || 0) + ' files from localStorage (sh_fs2)', shared: 'loaded, but another tab saves it: changes here are not saved' }[k.root.how]) + ', ' + k.root.nfiles + ' files, ' + k.root.dumps.length + ' dumps', /migrated/.test(k.root.how) ? 'bright' : k.root.how === 'damaged' || k.root.how === 'shared' ? 'err' : ''));
  B.push(km('venti: ' + k.root.backend + ', 8K blocks named by SHA-256' + (P9.storewhy.length ? ' (' + P9.storewhy.join('; ') + ')' : ''), k.root.backend === 'IndexedDB' ? 'dim' : 'err'));
  for (const e of k.errs) B.push(km(e, 'err'));
  B.push(
    km('init: name space from /lib/namespace', 'bright'),
    { t: '', c: '', d: 60 },
    ok('Posted /srv/boot, /srv/dump, /srv/plumb, /srv/factotum, /srv/venti, /srv/src, /srv/ramfs, /srv/cons, /srv/fscons'),
    ok('Mounted /root, bound / /dev /env /proc /srv /fd'),
    ok('Mounted /tmp (ramfs)'),
    ok('Started rio'),
    { t: '', c: '', d: 60 },
    { t: '         [  OK  ] Reached the shell.', c: 'bright', d: 80 },
    { t: '', c: '', d: 80 },
  );
  return B;
}

let bootDone = false, ready = false;
async function login(k) {
  bootDone = true;
  if (!TEST) {
    await W.println(K.sysname + ' ' + P9.NAME + ' ' + P9.VERSION + ' (window 1)', 'bright');
    await W.println('');
    await new Promise(r => setTimeout(r, 350));
    await W.typewrite(K.sysname + ' login: ' + P9.USER, '', 55);
    await new Promise(r => setTimeout(r, 950));
    await W.println('');
    for (const l of [P9.NAME + ' ' + P9.VERSION + ' ' + (P9.INFO.arch || '') + ' on ' + P9.INFO.os + (P9.INFO.osver ? ' ' + P9.INFO.osver : '') + ', ' + P9.INFO.browser, '', "Type 'help' to begin, 'tour' for a guided look, 'man intro' to learn more. Your files are kept in this browser.", '']) await W.println(l);
  }
  W.wire();
  W.showinput();
  await K.init.rfork(P9.RFPROC | P9.RFFDG, async p => { p.text = 'rio'; await p.exec('/bin/rio', ['rio']); });
  void k;
}
async function runboot(k) {
  await k.ready;
  const B = bootlog(P9.INFO, k);
  for (const b of B) if (b.k) K.kmesg.push(b.t);
  for (const b of B) {
    if (bootDone) return;
    await W.println(b.t, b.c);
    await new Promise(r => setTimeout(r, b.d + P9.rand(10)));
  }
  if (!bootDone) await login(k);
}
P9.LATE = ['src/cmd/vim.js', 'src/cmd/arch.js', 'src/cmd/net.js', 'src/cmd/exportfs.js', 'src/cmd/misc.js', 'src/cmd/sh.js',
  'src/cmd/sed.js', 'src/cmd/ed.js', 'src/sam.js', 'src/cmd/awk.js', 'src/cmd/mk.js', 'src/acme.js', 'src/cmd/fs.js', 'src/cmd/vac.js', 'src/cmd/cpu.js', 'src/desk.js', 'src/pix.js', 'src/cmd/chat.js',
  'src/vm.js', 'src/jwasm.js', 'src/cmd/jc.js', 'src/jlibc.js'];
P9.loadlate = function () {
  if (P9.late) return P9.late;
  if (P9.lateinline) { P9.lateloaded = true; K.imagemerge(); return (P9.late = Promise.resolve()); }
  P9.late = new Promise(res => {
    let left = P9.LATE.length;
    const one = (src, ok) => {
      if (!ok) K.kprint('boot: cannot load ' + src + '; its programs are missing');
      if (--left === 0) { P9.lateloaded = true; K.imagemerge(); res(); }
    };
    for (const src of P9.LATE) {
      const el = document.createElement('script');
      el.src = src; el.async = false;
      el.onload = () => one(src, true);
      el.onerror = () => one(src, false);
      document.body.appendChild(el);
    }
  });
  return P9.late;
};
(async function main() {
  document.title = P9.NAME;
  const T0 = P9.T0 = { start: performance.now() };
  P9.INFO = Object.assign({}, DEFAULTS);
  let probing = null;
  P9.startprobe = () => probing || (probing = P9.probe().then(I => Object.assign(P9.INFO, I), () => null).then(() => {
    T0.probe = performance.now();
    if (K.init) K.init.egrp.vars.set('cputype', P9.utf8(P9.INFO.arch + '\0'));
  }));
  P9.probed = new Promise(r => { P9.probedres = r; });
  const later = () => { P9.loadlate(); return P9.startprobe().then(P9.probedres); };
  let seen = false;
  try { seen = !!localStorage.getItem('sh_booted'); } catch (e) { }
  if (!TEST && !seen) await later();
  const k = await kinit();
  T0.kinit = performance.now();
  ready = true;
  W.afterprompt = later;
  if (TEST) { await P9.testinit(k); return; }
  document.addEventListener('keydown', e => {
    if (!ready || bootDone || e.target === W.UI || e.target === W.VKB) return;
    bootDone = true; W.clear();
    try { localStorage.setItem('sh_booted', '1'); } catch (x) { }
    login(k);
  });
  if (seen) { await later(); await k.ready; for (const b of bootlog(P9.INFO, k)) if (b.k) K.kmesg.push(b.t); login(k); }
  else runboot(k);
})();

P9.testinit = async function (k) {
  const cap = { out: [], err: [] };
  const S = P9.S;
  const capsrv = new P9.Synth('capture', 'M', S.dir({
    out: S.file({ mode: 0o666, write: (f, o, d) => { cap.out.push(d.slice()); return d.length; } }),
    err: S.file({ mode: 0o666, write: (f, o, d) => { cap.err.push(d.slice()); return d.length; } }),
  }));
  const queue = [];
  let wake = null;
  const call = fn => new Promise((res, rej) => { queue.push({ fn, res, rej }); if (wake) { const w = wake; wake = null; w(); } });
  W.wire();
  W.showinput();
  await K.init.rfork(P9.RFPROC | P9.RFFDG, async p => { p.text = 'rio'; await p.exec('/bin/rio', ['rio']); });
  while (W.firstprompt === undefined) await new Promise(r => setTimeout(r, 5));
  await K.postsrv('capture', capsrv);
  await K.init.rfork(P9.RFPROC | P9.RFNAMEG | P9.RFENVG | P9.RFFDG | P9.RFNOTEG, async p => {
    p.text = 'testsh';
    const fd = await p.open('/srv/rio.' + P9.USER, P9.ORDWR);
    await p.mount(fd, -1, '/dev', P9.MBEFORE, 'new');
    await p.close(fd);
    const c = await p.open('/srv/capture', P9.ORDWR);
    await p.mount(c, -1, '/mnt/term', P9.MREPL, '');
    await p.close(c);
    for (let i = 0; i < p.fgrp.fd.length; i++) if (p.fgrp.fd[i]) await p.close(i);
    await p.open('/dev/null', P9.OREAD);
    await p.open('/mnt/term/out', P9.OWRITE);
    await p.open('/mnt/term/err', P9.OWRITE);
    const sh = new P9.Rc(p);
    await sh.importenv();
    sh.vars.set('pid', [String(p.pid)]);
    await sh.builtin(['.', HOME + '/lib/profile']);
    p.setnotify(n => n === 'interrupt');
    for (;;) {
      if (!queue.length) await new Promise(r => { wake = r; });
      const { fn, res, rej } = queue.shift();
      try { res(await fn(p, sh)); } catch (e) { if (e.fatal) { rej(e); throw e; } rej(new Error(P9.errstr(e))); }
    }
  });
  const dec = b => P9.str(P9.concat(b.splice(0)));
  await P9.loadlate();
  window.__t = {
    ready: true,
    readyAt: performance.now(),
    get promptAt() { return W.firstprompt; },
    k,
    run: cmd => call(async (p, sh) => {
      cap.out = []; cap.err = [];
      await sh.runsrc(cmd + '\n');
      await p.flush();
      await new Promise(r => setTimeout(r, 0));
      return { out: dec(cap.out), err: dec(cap.err), status: sh.status };
    }),
    screen: () => W.wins.get(1).text(),
    frame: () => { const F = W.wins.get(1).frame; return F ? F.rows.map(r => r || '').join('\n') : null; },
    fs: {
      read: path => call(async p => { try { return P9.str(await p.readfile(path)); } catch (e) { if (e.fatal) throw e; return null; } }),
      write: (path, text) => call(async p => { await p.writefile(path, text); return null; }),
    },
    ns: pid => call(async p => P9.str(await p.readfile('/proc/' + pid + '/ns'))),
    call: src => call(async (p, sh) => (new Function('p', 'sh', 'P9', 'return (async () => {' + src + '})()'))(p, sh, P9)),
    procs: () => [...K.procs.values()].map(p => ({ pid: p.pid, text: p.text, state: p.state })),
    clock: ms => { P9.clock.now = ms === null || ms === undefined ? () => Date.now() : () => ms; },
    seed: n => {
      let x = (n >>> 0) || 1;
      P9.entropy.fill = b => { const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength); for (let i = 0; i < u.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; u[i] = x & 0xff; } return b; };
    },
  };
};
})();
