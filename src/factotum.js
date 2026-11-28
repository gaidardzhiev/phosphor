// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E, err = P9.err, S = P9.S;

function hmac(key, msg) {
  key = P9.utf8(key); msg = P9.utf8(msg);
  if (key.length > 64) key = P9.sha256(key);
  const k = new Uint8Array(64); k.set(key);
  const ip = new Uint8Array(64 + msg.length), op = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) { ip[i] = k[i] ^ 0x36; op[i] = k[i] ^ 0x5c; }
  ip.set(msg, 64);
  op.set(P9.sha256(ip), 64);
  return P9.hex(P9.sha256(op));
}
P9.hmac = hmac;

function attrs(line) {
  const a = {};
  for (const w of P9.tokenize(line)) {
    const i = w.indexOf('=');
    if (i < 0) a[w] = true;
    else a[w.slice(0, i).replace(/^!/, '')] = w.slice(i + 1);
  }
  return a;
}
const same = (a, b) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

P9.factotumsrv = function () {
  const keys = [];
  const find = (proto, dom) => keys.find(k => k.proto === proto && k.dom === dom);
  const ctl = line => {
    const w = line.split(/\s+/)[0];
    const a = attrs(line.slice(w.length));
    switch (w) {
      case 'key': {
        if (a.proto !== 'p9hmac') throw err('factotum: unknown proto ' + (a.proto || '(none)') + ': only p9hmac');
        if (!a.secret) throw err('factotum: key needs !secret=...');
        const dom = a.dom || 'phosphor';
        const old = find(a.proto, dom);
        if (old) keys.splice(keys.indexOf(old), 1);
        keys.push({ proto: a.proto, dom, user: a.user || '', secret: a.secret });
        return;
      }
      case 'delkey': {
        const before = keys.length;
        for (let i = keys.length - 1; i >= 0; i--) if ((!a.dom || keys[i].dom === a.dom) && (!a.proto || keys[i].proto === a.proto)) keys.splice(i, 1);
        if (keys.length === before) throw err('factotum: no key matches');
        return;
      }
    }
    throw err(E.ctl);
  };
  const answer = line => {
    const a = attrs(line);
    if (!a.p9hmac) throw err('factotum: unknown protocol: ' + line.split(/\s+/)[0]);
    const dom = a.dom || 'phosphor';
    const k = find('p9hmac', dom);
    if (!k) throw err('factotum: no key for proto=p9hmac dom=' + dom);
    if (!/^[0-9a-f]{32}$/.test(a.chal || '')) throw err('factotum: bad challenge');
    const user = a.user || P9.USER;
    const want = hmac(k.secret, a.chal + ' ' + user);
    if (a.role === 'client') return 'resp=' + want + '\n';
    if (a.role === 'server') {
      if (!same(a.resp || '', want)) throw err('authentication failed');
      return 'ok\n';
    }
    throw err('factotum: role must be client or server');
  };
  const tree = S.dir({
    ctl: S.ctl(() => keys.map(k => 'key proto=' + k.proto + ' dom=' + k.dom + (k.user ? ' user=' + k.user : '') + ' !secret?\n').join(''), (f, line) => ctl(line), { mode: 0o600 }),
    rpc: S.file({
      mode: 0o666,
      open: f => { f.aux = { out: P9.EMPTY }; },
      write: (f, off, d) => { if (d.length > 1024) throw err(E.toolong); f.aux.out = P9.utf8(answer(P9.str(d).trim())); return d.length; },
      read: (f, off, n) => P9.readbytes(f.aux.out, off, n),
    }),
  });
  return new P9.Synth('factotum', 'f', tree);
};
})();

window.P9.defman(4, 'factotum', `
NAME
     factotum - authentication agent

SYNOPSIS
     echo 'key proto=p9hmac dom=phosphor !secret=xyzzy' >/mnt/factotum/ctl
     cat /mnt/factotum/ctl
     echo 'delkey dom=phosphor' >/mnt/factotum/ctl

DESCRIPTION
     Factotum holds secrets and answers challenges with them, so
     that no other program sees a secret. It is posted at boot as
     /srv/factotum and mounted on /mnt/factotum.

     Its one protocol, p9hmac, proves that both ends of a 9P
     connection hold the same secret. A server started with
     exportfs -A requires it: on the auth file of Tauth it offers

          p9hmac dom=D chal=C

     where C is 16 random bytes in hex; the client asks its
     factotum, by writing to rpc

          p9hmac role=client dom=D chal=C user=U

     and reading back resp=R, R being HMAC-SHA256 of the secret
     over "C U" in hex, which it writes to the auth file. The
     server's factotum checks R (role=server ... resp=R) and only
     then does the server accept Tattach. Mount, srv and import
     do this by themselves when the server asks.

     Reading ctl lists the keys with !secret? in place of each
     secret. Keys live in this page's memory only: they are gone
     when the page is closed or reloaded.

LIMITS
     This keeps out a tab or machine that does not know the
     secret. It is not a security boundary: the 9P that follows
     is neither encrypted nor signed; tabs of one origin all see
     every message of the tab network; the proof is one-way (the
     server does not prove itself to the client); and anything
     running in this page can read factotum's memory. Use a
     secret made for the session.

SEE ALSO
     exportfs(4), srv(4), import(4)
`);
