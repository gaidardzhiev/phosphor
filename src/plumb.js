// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const HOME = () => '/usr/' + P9.USER;

function packattr(a) { return a.map(([k, v]) => k + '=' + (/[\s'=]/.test(v) || v === '' ? "'" + v.replace(/'/g, "''") + "'" : v)).join(' '); }
function unpackattr(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (i >= s.length) break;
    let k = '';
    while (i < s.length && s[i] !== '=' && s[i] !== ' ') k += s[i++];
    let v = '';
    if (s[i] === '=') {
      i++;
      if (s[i] === "'") { i++; for (;;) { if (i >= s.length) break; if (s[i] === "'") { if (s[i + 1] === "'") { v += "'"; i += 2; continue; } i++; break; } v += s[i++]; } }
      else while (i < s.length && s[i] !== ' ') v += s[i++];
    }
    if (k) out.push([k, v]);
  }
  return out;
}
P9.plumbpack = m => {
  const data = P9.utf8(m.data);
  return P9.concat([P9.utf8([m.src || '', m.dst || '', m.wdir || '', m.type || 'text', packattr(m.attr || []), data.length].join('\n') + '\n'), data]);
};
P9.plumbunpack = function (b) {
  let i = 0;
  const line = () => { const j = b.indexOf(10, i); if (j < 0) throw err('plumb: malformed message'); const s = P9.str(b.subarray(i, j)); i = j + 1; return s; };
  const src = line(), dst = line(), wdir = line(), type = line(), attr = unpackattr(line()), n = parseInt(line(), 10);
  if (isNaN(n) || n < 0 || i + n > b.length) throw err('plumb: bad data count');
  return { m: { src, dst, wdir, type, attr, data: P9.str(b.subarray(i, i + n)) }, used: i + n };
};

function words(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (i >= s.length) break;
    let w = '', quoted = false;
    while (i < s.length && s[i] !== ' ' && s[i] !== '\t') {
      if (s[i] === "'") { quoted = true; i++; for (;;) { if (i >= s.length) throw err("missing '"); if (s[i] === "'") { if (s[i + 1] === "'") { w += "'"; i += 2; continue; } i++; break; } w += s[i++]; } }
      else w += s[i++];
    }
    out.push({ w, quoted });
  }
  return out;
}
const OBJECTS = new Set(['src', 'dst', 'wdir', 'type', 'data', 'attr', 'arg', 'plumb']);
const VERBS = new Set(['is', "isn't", 'matches', 'set', 'add', 'delete', 'isfile', 'isdir', 'to', 'start', 'client']);
async function parserules(text, readinc, depth) {
  const vars = new Map(), sets = [];
  let cur = null;
  const lines = text.split('\n');
  for (let n = 0; n < lines.length; n++) {
    let l = lines[n];
    while (l.endsWith('\\') && n + 1 < lines.length) l = l.slice(0, -1) + lines[++n];
    if (/^\s*#/.test(l)) continue;
    if (/^\s*$/.test(l)) { cur = null; continue; }
    const dm = /^\s*([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*)$/.exec(l);
    if (dm && !/^\s*(src|dst|wdir|type|data|attr|arg|plumb)\s/.test(l)) {
      const w = words(dm[2]).map(x => x.w).join(' ');
      vars.set(dm[1], w.replace(/\$([A-Za-z_][A-Za-z_0-9]*)/g, (m, v) => vars.has(v) ? vars.get(v) : m));
      continue;
    }
    const inc = /^\s*include\s+(\S+)/.exec(l);
    if (inc) {
      if ((depth || 0) > 8) throw err('plumb: include nested too deeply');
      const r = await parserules(await readinc(inc[1]), readinc, (depth || 0) + 1);
      for (const [k, v] of r.vars) vars.set(k, v);
      sets.push(...r.sets);
      cur = null;
      continue;
    }
    const w = words(l);
    if (w.length < 2) throw err('plumb: line ' + (n + 1) + ': malformed rule');
    const obj = w[0].w, verb = w[1].w, arg = w.slice(2).map(x => x.w).join(' ');
    if (!OBJECTS.has(obj)) throw err('plumb: line ' + (n + 1) + ': unknown object ' + obj);
    if (!VERBS.has(verb)) throw err('plumb: line ' + (n + 1) + ': unknown verb ' + verb);
    if (obj === 'plumb' && !['to', 'start', 'client'].includes(verb)) throw err('plumb: line ' + (n + 1) + ': plumb ' + verb + '?');
    if (!cur) { cur = { rules: [], line: n + 1 }; sets.push(cur); }
    cur.rules.push({ obj, verb, arg, line: n + 1 });
  }
  return { vars, sets };
}

class Plumber {
  constructor() {
    this.ports = new Map();
    this.rules = null; this.text = ''; this.rulesfrom = ''; this.vers = null;
    this.log = [];
  }
  proc() { return K.init; }
  async readinc(name) {
    const p = this.proc();
    for (const path of [name.startsWith('/') ? name : '/lib/plumb/' + name, HOME() + '/lib/' + name]) {
      try { return P9.str(await p.readfile(path)); } catch (e) { if (e.fatal) throw e; }
    }
    throw err('plumb: cannot include ' + name);
  }
  async load() {
    const p = this.proc(), file = HOME() + '/lib/plumbing';
    if (this.rulesfrom === 'written') return;
    let d = null;
    try { d = await p.stat(file); } catch (e) { if (e.fatal) throw e; }
    const v = d ? d.qid.path + '.' + d.qid.vers + '.' + d.mtime : 'basic';
    if (this.rules && v === this.vers) return;
    const text = d ? P9.str(await p.readfile(file)) : P9.files['/lib/plumb/basic'].text;
    try { this.rules = await parserules(text, n => this.readinc(n)); this.text = text; this.vers = v; this.rulesfrom = d ? file : '/lib/plumb/basic'; }
    catch (e) {
      if (!this.rules) { this.rules = await parserules(P9.files['/lib/plumb/basic'].text, n => this.readinc(n)); this.text = P9.files['/lib/plumb/basic'].text; }
      this.vers = v;
      K.kprint('plumber: ' + file + ': ' + P9.errstr(e) + '; keeping the previous rules');
    }
  }
  portnames() {
    const s = new Set(['edit', 'web']);
    if (this.rules) for (const set of this.rules.sets) for (const r of set.rules) if (r.obj === 'plumb' && r.verb === 'to') s.add(r.arg);
    for (const k of this.ports.keys()) s.add(k);
    return [...s].sort();
  }
  expand(s, env) {
    return s.replace(/\$([0-9]|[A-Za-z_][A-Za-z_0-9]*)/g, (m, v) => {
      if (env.has(v)) return env.get(v);
      if (this.rules.vars.has(v)) return this.rules.vars.get(v);
      return '';
    });
  }
  async route(m) {
    await this.load();
    const p = this.proc();
    for (const set of this.rules.sets) {
      const env = new Map([['src', m.src], ['dst', m.dst], ['wdir', m.wdir], ['type', m.type], ['data', m.data]]);
      const msg = { src: m.src, dst: m.dst, wdir: m.wdir, type: m.type, attr: m.attr.slice(), data: m.data };
      let ok = true, to = null, start = null;
      for (const r of set.rules) {
        const field = r.obj === 'attr' ? packattr(msg.attr) : r.obj === 'arg' ? null : msg[r.obj];
        const a = this.expand(r.arg, env);
        switch (r.verb) {
          case 'is': ok = field === a; break;
          case "isn't": ok = field !== a; break;
          case 'matches': {
            const re = new P9.Regexp(a);
            const x = re.exec(field, 0);
            ok = !!(x && x[0] === 0 && x[1] === field.length);
            if (ok) for (let k = 0; k <= 9; k++) env.set(String(k), x[2 * k] >= 0 ? field.slice(x[2 * k], x[2 * k + 1]) : '');
            break;
          }
          case 'isfile': case 'isdir': {
            const path = a.startsWith('/') || !msg.wdir ? a : msg.wdir + '/' + a;
            let d = null;
            try { d = a ? await p.stat(P9.cleanname(path)) : null; } catch (e) { if (e.fatal) throw e; }
            ok = !!d && !!(d.mode & P9.DMDIR) === (r.verb === 'isdir');
            if (ok) env.set(r.verb === 'isfile' ? 'file' : 'dir', P9.cleanname(path));
            break;
          }
          case 'set':
            if (r.obj === 'attr') msg.attr = unpackattr(a); else msg[r.obj] = a;
            env.set(r.obj, a); break;
          case 'add': for (const kv of unpackattr(a)) { msg.attr = msg.attr.filter(([k]) => k !== kv[0]); msg.attr.push(kv); } break;
          case 'delete': msg.attr = msg.attr.filter(([k]) => k !== a); break;
          case 'to': to = a; break;
          case 'start': case 'client': start = a; break;
        }
        if (!ok) break;
      }
      if (!ok) continue;
      if (msg.dst && to && msg.dst !== to) continue;
      if (to && !msg.dst) msg.dst = to;
      const readers = to ? this.ports.get(to) : null;
      if (readers && readers.size) { this.deliver(to, msg); return to; }
      if (start) { await this.start(start, msg); return 'start ' + start; }
      if (to) throw err('plumb: no reader on port ' + to);
    }
    if (m.dst) {
      const readers = this.ports.get(m.dst);
      if (readers && readers.size) { this.deliver(m.dst, m); return m.dst; }
      throw err('plumb: no reader on port ' + m.dst);
    }
    throw err('plumb: no matching plumb rule');
  }
  deliver(port, m) {
    const b = P9.plumbpack(m);
    for (const r of this.ports.get(port)) { r.q.push(b); if (r.q.length > 64) r.q.shift(); K.wakeup(r.wait); }
    this.log.push(port + ' ' + m.data);
    if (this.log.length > 50) this.log.shift();
  }
  async start(cmd, m) {
    const init = this.proc();
    await init.rfork(P9.RFPROC | P9.RFFDG | P9.RFNOWAIT | P9.RFNOTEG, async cp => {
      cp.text = 'plumb';
      if (m.wdir) await cp.chdir(m.wdir).catch(() => { });
      await cp.exec('/bin/rc', ['rc', '-c', cmd]);
    });
  }
}

let plumber = null;
P9.plumber = () => plumber || (plumber = new Plumber());
function tree() {
  const pl = P9.plumber();
  const port = name => S.file({
    mode: 0o440,
    open: f => { f.aux = { q: [], wait: [] }; let s = pl.ports.get(name); if (!s) pl.ports.set(name, s = new Set()); s.add(f.aux); },
    read: async (f, off, n, signal) => {
      const r = f.aux;
      while (!r.q.length) await K.sleepon(r.wait, signal);
      const b = r.q[0];
      if (b.length <= n) { r.q.shift(); return b; }
      r.q[0] = b.subarray(n);
      return b.subarray(0, n);
    },
    clunk: f => { const s = pl.ports.get(name); if (s) { s.delete(f.aux); if (!s.size) pl.ports.delete(name); } },
  });
  return S.dir(async () => {
    await pl.load().catch(() => { });
    return [
    ['send', S.file({
      mode: 0o220,
      open: f => { f.aux = { buf: P9.EMPTY }; },
      write: async (f, off, d) => {
        f.aux.buf = P9.concat([f.aux.buf, d]);
        for (;;) {
          let r;
          try { r = P9.plumbunpack(f.aux.buf); } catch (e) { if (/bad data count|malformed/.test(e.message) && f.aux.buf.length < 1 << 20) return d.length; throw e; }
          f.aux.buf = f.aux.buf.subarray(r.used);
          await pl.route(r.m);
          if (!f.aux.buf.length) return d.length;
        }
      },
    })],
    ['rules', S.file({
      mode: 0o660,
      open: async f => { await pl.load(); f.aux = { out: P9.utf8(pl.text), in: [] }; },
      read: (f, off, n) => P9.readbytes(f.aux.out, off, n),
      write: (f, off, d) => { f.aux.in.push(d.slice()); return d.length; },
      clunk: async f => {
        if (!f.aux.in.length) return;
        const text = P9.str(P9.concat(f.aux.in));
        try { pl.rules = await parserules(text, n => pl.readinc(n)); pl.text = text; pl.rulesfrom = 'written'; }
        catch (e) { K.kprint('plumber: rules not changed: ' + P9.errstr(e)); }
      },
    })],
    ...pl.portnames().map(n => [n, port(n)]),
  ];
  });
}
P9.plumbsrv = () => new P9.Synth('plumb', 'M', tree());

P9.file('/lib/plumb/basic', `# the plumber's default rules; copy to $home/lib/plumbing and edit.
# Each rule set is a block of lines; the first that matches decides.

addrelem='((#?[0-9]+)|(/[A-Za-z0-9_^]+/?)|[.$])'
addr=:($addrelem([,.]$addrelem)?)

# urls go to the web port, or open in a browser tab
type is text
data matches '(https?|ftp|mailto)://[a-zA-Z0-9_@.:\\-]+(/[a-zA-Z0-9_?,%#~&/.:=+\\-]*)?'
plumb to web
plumb start web $0

# file names, with an optional address: file:12, file:/regexp/
type is text
data matches '([.a-zA-Z0-9_/\\-]*[a-zA-Z0-9_/\\-])('$addr')?'
arg isfile $1
data set $file
attr add addr=$3
plumb to edit

# directories
type is text
data matches '([.a-zA-Z0-9_/\\-]+)'
arg isdir $1
data set $dir
plumb to edit
`, 0o444);
})();

window.P9.defman(4, 'plumber', `
NAME
     plumber - file system for interprocess messaging

SYNOPSIS
     mount '#s/plumb' /mnt/plumb

     /mnt/plumb/send
     /mnt/plumb/rules
     /mnt/plumb/port ...

DESCRIPTION
     The plumber routes messages between programs. A message
     written to send is matched against the rules; the first
     rule set that matches delivers it to a port, a file that
     programs (acme opens edit) read to receive messages, or
     starts a command when nobody reads the port.

     A message is text, as in Plan 9: lines src, dst, wdir, type,
     attr (name=value pairs) and the byte count of the data,
     then the data.

     The rules are read from $home/lib/plumbing, and read again
     whenever that file changes; without it, from
     /lib/plumb/basic. Writing rules to /mnt/plumb/rules replaces
     them until the next boot; reading it shows the rules in use.
     A broken rules file is reported in /dev/kmesg and the
     previous rules are kept.

RULES
     A rule set is a block of lines object verb argument:

          type is text            src, dst, wdir, type, data, attr
          data matches 're'       must match the whole object;
                                  sets $0 ... $9
          arg isfile $1           sets $file (relative to wdir)
          arg isdir $1            sets $dir
          data set $file          change the message
          attr add addr=$3        add an attribute; delete removes
          plumb to edit           deliver to a port
          plumb start cmd         run cmd with rc if nobody reads

     Lines name=value define variables, include file reads
     another rules file. Arguments may be quoted as in rc.

BUGS
     Commands started by rules run in the boot name space, not
     the sender's, and without a window.

SEE ALSO
     plumb(1), acme(1)
`);

window.P9.cmd('plumb', '[-s src] [-d dst] [-w wdir] [-t type] [-a attr] [-i] data ...', async function (p) {
  const { f, args } = P9.arg(p, 's:d:w:t:a:i');
  let wdir = f.w;
  if (!wdir) { const fd = await p.open('.', P9.OREAD); try { wdir = await p.fd2path(fd); } finally { await p.close(fd); } }
  const datas = f.i ? [await p.readtext(0)] : args;
  if (!datas.length) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  let st = '';
  for (const data of datas) {
    const attr = (f.a || '').split(/\s+/).filter(Boolean).map(x => { const i = x.indexOf('='); return i < 0 ? [x, ''] : [x.slice(0, i), x.slice(i + 1)]; });
    const msg = window.P9.plumbpack({ src: f.s || 'plumb', dst: f.d || '', wdir, type: f.t || 'text', attr, data });
    try {
      const fd = await p.open('/mnt/plumb/send', P9.OWRITE);
      try { await p.write(fd, msg); }
      finally { await p.close(fd); }
    } catch (e) { if (e.fatal) throw e; await p.warn(data + ': ' + P9.errstr(e)); st = P9.errstr(e); }
  }
  return st;
}, `
NAME
     plumb - send a message to the plumber

SYNOPSIS
     plumb [ -s src ] [ -d dst ] [ -w wdir ] [ -t type ]
           [ -a attr ] [ -i ] data ...

DESCRIPTION
     Plumb sends each data argument (or, with -i, standard input)
     as a message to the plumber through /mnt/plumb/send. The
     working directory is the current one unless -w says
     otherwise; src defaults to plumb, type to text, and -d names
     a destination port. The plumber's rules decide where it
     goes: a file name opens in the editor, a URL in the browser.

          plumb notes.txt:12
          plumb https://9p.io/

SEE ALSO
     plumber(4), acme(1)
`);

window.P9.cmd('web', 'url', async function (p) {
  if (p.args.length !== 2) throw Object.assign(new P9.P9Error('usage'), { usage: '' });
  await p.writeto('/dev/open', p.args[1]);
  return '';
}, `
NAME
     web - open a URL in a browser tab

SYNOPSIS
     web url

DESCRIPTION
     Web writes url to /dev/open, which asks the browser to open
     it in a new tab. Browsers allow that only just after a key
     press or a click, so it works when typed at the prompt or
     plumbed from acme, and fails, saying so, from a script long
     after.

SEE ALSO
     plumb(1), upload(3)
`);
