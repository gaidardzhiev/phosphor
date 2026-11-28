// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const cmd = P9.cmd;
const Proc = K.Proc.prototype;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });

Proc.dial = async function (addr, o) {
  o = o || {};
  const net = o.netdir || '/net';
  const cs = await this.open(net + '/cs', P9.ORDWR);
  let ans;
  try {
    await this.write(cs, P9.utf8(addr));
    ans = P9.str(await this.read(cs, 1024)).trim();
  } finally { await this.close(cs); }
  const sp = ans.indexOf(' ');
  if (sp < 0) throw err('cs: bad answer: ' + ans);
  const clone = net + ans.slice(0, sp).replace(/^\/net/, ''), arg = ans.slice(sp + 1);
  const proto = P9.basename(P9.dirname(clone));
  const ctl = await this.open(clone, P9.ORDWR);
  try {
    const n = P9.str(await this.read(ctl, 32)).trim();
    const dir = P9.dirname(clone) + '/' + n;
    const lines = proto === 'tab' || proto === 'pm' ? ['connect ' + arg] : proto === 'ws' ? ['connect ' + arg + (o.protocols ? ' ' + o.protocols.join(' ') : '')] : [(o.method || 'GET') + ' ' + arg, ...(o.headers || [])];
    await this.write(ctl, P9.utf8(lines.join('\n') + '\n'));
    if (o.binary) await this.write(ctl, P9.utf8('binary\n'));
    const data = await this.open(dir + '/data', P9.ORDWR);
    return { ctl, data, dir };
  } catch (e) { await this.close(ctl); throw e; }
};
Proc.webstatus = async function (dir) {
  const r = P9.str(await this.readfile(dir + '/response'));
  const m = /^HTTP (\d+) ?(.*)/.exec(r);
  return m ? [+m[1], m[2].trim(), r] : [0, '', r];
};

const hget = async function (p) {
  const { f, args } = P9.arg(p, 'vo:m:p:H:+');
  if (args.length !== 1) throw usage();
  const headers = f.H || [];
  const method = f.m || (f.p !== undefined ? 'POST' : 'GET');
  let c;
  try { c = await p.dial(/^[a-z]+!/.test(args[0]) ? args[0] : 'web!' + args[0], { method, headers }); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  try {
    if (f.p !== undefined) await p.write(c.data, P9.utf8(f.p));
    let st;
    try { st = await p.webstatus(c.dir); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
    if (f.v) await p.eprint(st[2]);
    const out = f.o ? await p.create(f.o, P9.OWRITE, 0o664) : 1;
    try {
      for (;;) {
        const b = await p.read(c.data, 65536);
        if (!b.length) break;
        await p.write(out, b);
      }
    } finally { if (f.o) await p.close(out); }
    if (st[0] >= 400) { await p.warn(args[0] + ': ' + st[0] + ' ' + st[1]); return 'http ' + st[0]; }
    return '';
  } finally { await p.close(c.data); await p.close(c.ctl); }
};
const hgetman = `
NAME
     hget, get - fetch a URL

SYNOPSIS
     hget [ -v ] [ -o file ] [ -m method ] [ -H header ]... [ -p body ] url

DESCRIPTION
     Hget fetches url through /net/web (see ip(3)) and writes the
     body to standard output, or to file under -o. -v prints the
     response status and headers on standard error first. -p
     sends body with the request (by default a POST), -m sets the
     method, and each -H adds a header line, as in

          hget -H 'Accept: application/json' https://example.com/api

     url may also be a dial string such as https!example.com.
     Get is the same program.

DIAGNOSTICS
     The status is http and the code when the server answers 400
     or more; the body is still written. Failures to connect say
     what the browser allows to be known (see ip(3)).

SEE ALSO
     ip(3), dial(1), httpfs(4)
`;
cmd('hget', '[-v] [-o file] [-m method] [-H header] [-p body] url', hget, hgetman);
cmd('get', '[-v] [-o file] [-m method] [-H header] [-p body] url', hget, hgetman);

cmd('dial', '[-r] addr', async function (p) {
  const { f, args } = P9.arg(p, 'r');
  if (args.length !== 1) throw usage();
  let c;
  try { c = await p.dial(args[0]); } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  const ws = /\/ws\/\d+$/.test(c.dir), tab = /\/(tab|pm)\/\d+$/.test(c.dir);
  const sender = ws || tab ? await p.rfork(P9.RFPROC, async cp => {
    cp.text = 'dial';
    if (tab) { for (;;) { const b = await cp.read(0, 65536); if (!b.length) break; await cp.write(c.data, b); } return ''; }
    for await (const l of cp.lines(0)) await cp.write(c.data, P9.utf8(l));
    return '';
  }) : 0;
  let st = '';
  try {
    for (;;) {
      const b = await p.read(c.data, 65536);
      if (!b.length) break;
      await p.write(1, b);
      if (ws && !f.r && b[b.length - 1] !== 10) await p.write(1, '\n');
    }
    if (tab) st = '';
    else if (!ws) { const s = await p.webstatus(c.dir); if (s[0] >= 400) st = 'http ' + s[0]; }
    else st = P9.str(await p.readfile(c.dir + '/status')).trim().replace(/^ws \d+ /, '').replace(/^closed 100[05]\b.*/, '');
  } catch (e) { if (e.fatal) throw e; await p.warn(P9.errstr(e)); st = P9.errstr(e); }
  finally {
    if (sender) await p.postnote(sender, 'kill').catch(() => { });
    await p.close(c.data); await p.close(c.ctl);
  }
  return st;
}, `
NAME
     dial - talk to a network address

SYNOPSIS
     dial [ -r ] addr

DESCRIPTION
     Dial connects to addr, a dial string as cs translates it
     (see ip(3)): ws!wss://host/path, web!https://host/path,
     https!host. For a WebSocket each line of standard input is
     sent as a message and each message received is printed,
     followed by a newline unless -r; dial ends when the far end
     closes or on interrupt. For the web it prints the body.

          echo hello | dial ws!wss://echo.example/
          dial tcp!example.com!80
          dial: cannot dial: browser does not allow raw tcp

SEE ALSO
     hget(1), ip(3), dial(2)
`);

const MAXDEPTH = 64, MAXBODY = 16 * 1048576;
function jsontree(v, depth) {
  const leaf = s => { const b = P9.utf8(s); return S.file({ mode: 0o444, read: (f, off, n) => P9.readbytes(b, off, n), size: b.length }); };
  if (v === null || typeof v !== 'object') return leaf((typeof v === 'string' ? v : JSON.stringify(v)) + '\n');
  if (depth >= MAXDEPTH) return leaf(JSON.stringify(v) + '\n');
  const kids = {}, used = new Set();
  const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v);
  for (const [k, x] of entries) {
    let n = k.replace(/\//g, '∕').replace(/\0/g, '');
    if (n === '' || n === '.' || n === '..') n = '_' + n;
    if (P9.utf8(n).length > 255) n = n.slice(0, 120) + '…';
    let m = n, i = 1;
    while (used.has(m)) m = n + '.' + i++;
    used.add(m);
    kids[m] = jsontree(x, depth + 1);
  }
  return S.dir(kids);
}
P9.jsontree = v => jsontree(v, 0);
cmd('httpfs', '[-m mtpt] url', async function (p) {
  const { f, args } = P9.arg(p, 'm:H:+');
  if (args.length !== 1) throw usage();
  const url = args[0];
  let c;
  try { c = await p.dial(/^[a-z]+!/.test(url) ? url : 'web!' + url, { headers: f.H || ['Accept: application/json'] }); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  let body, st;
  try {
    st = await p.webstatus(c.dir);
    const bufs = []; let n = 0;
    for (;;) {
      const b = await p.read(c.data, 65536);
      if (!b.length) break;
      bufs.push(b.slice()); n += b.length;
      if (n > MAXBODY) await p.sysfatal('the document is larger than 16 MB');
    }
    body = P9.concat(bufs, n);
  } catch (e) { if (e.fatal) throw e; await p.sysfatal(P9.errstr(e)); }
  finally { await p.close(c.data); await p.close(c.ctl); }
  if (st[0] >= 400) await p.sysfatal(url + ': ' + st[0] + ' ' + st[1]);
  let v;
  try { v = JSON.parse(P9.str(body)); } catch (e) { await p.sysfatal(url + ': not JSON (' + (e.message || 'parse error') + '); hget fetches it as it is'); }
  let host = 'web';
  try { host = new URL(url.replace(/^web!/, '')).hostname || host; } catch (e) { }
  const mtpt = f.m || '/n/' + host;
  if (!await p.exists(mtpt)) { const fd = await p.create(mtpt, P9.OREAD, P9.DMDIR | 0o775).catch(e => { if (e.fatal) throw e; return null; }); if (fd !== null) await p.close(fd); }
  const root = jsontree(v, 0);
  const tree = root.dir ? root : S.dir({ value: root });
  const srv = new P9.Synth('httpfs', 'M', tree, { uid: P9.USER });
  srv.rootname = '/';
  await P9.postmountsrv(p, srv, null, mtpt, P9.MREPL, 'httpfs');
  return '';
}, `
NAME
     httpfs - a JSON document as a file tree

SYNOPSIS
     httpfs [ -m mtpt ] [ -H header ]... url

DESCRIPTION
     Httpfs fetches url through /net/web, parses it as JSON and
     mounts it, read only, at mtpt (default /n/host). An object
     is a directory of its keys, an array a directory numbered
     from 0, and anything else a file holding the value and a
     newline: strings as they are, numbers, true, false and null
     as JSON.

          httpfs https://api.example.com/users.json
          ls /n/api.example.com
          cat /n/api.example.com/0/name

     A slash in a key becomes U+2215; empty keys, . and .. get a
     leading _, and repeated names a suffix. Below 64 levels a
     value is a file holding its JSON. The document is read once;
     run httpfs again to see it change.

SEE ALSO
     hget(1), ip(3)
`);
})();
