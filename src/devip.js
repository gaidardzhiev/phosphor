// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const MAXCONV = 64;

const pageproto = () => { if (P9.testproto) return P9.testproto; try { return location.protocol; } catch (e) { return 'file:'; } };
const origin = () => { try { return location.origin === 'null' || !location.origin ? 'null (' + pageproto() + ' page)' : location.origin; } catch (e) { return 'null'; } };
P9.nonet = proto => 'cannot dial: browser does not allow raw ' + proto;

function checkurl(u, schemes) {
  let url;
  try { url = new URL(u); } catch (e) { throw err('bad url: ' + u); }
  if (!schemes.includes(url.protocol)) throw err('cannot dial: ' + url.protocol.replace(/:$/, '') + ' is not ' + schemes.map(s => s.replace(/:$/, '')).join(' or '));
  if (pageproto() === 'https:' && (url.protocol === 'http:' || url.protocol === 'ws:') && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname))
    throw err('cannot dial: mixed content: an https page may not use ' + url.protocol.replace(/:$/, '') + ' (use ' + (url.protocol === 'http:' ? 'https' : 'wss') + ')');
  return url.href;
}
function fetcherr(e, url) {
  if (e && e.name === 'AbortError') return E.intr;
  return 'cannot fetch ' + url + ': the network failed, or the server does not let this page read it (CORS); the browser does not say which';
}
const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-headers|access-control-request-method|connection|content-length|cookie|cookie2|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;

class Conv {
  constructor(proto, n) { this.proto = proto; this.n = n; this.refs = 0; this.state = 'idle'; this.remote = ''; }
  ref() { this.refs++; }
  unref() { if (--this.refs <= 0) { this.hangup(); proto[this.proto].convs.delete(this.n); } }
}

class WebConv extends Conv {
  constructor(n) {
    super('web', n);
    this.method = 'GET'; this.url = ''; this.headers = [];
    this.body = []; this.bodylen = 0;
    this.started = null; this.resp = null; this.reader = null;
    this.buf = P9.EMPTY; this.eof = false; this.error = '';
    this.ac = new AbortController();
  }
  ctl(line) {
    const a = line.split(/\s+/);
    if (/^[A-Z]+$/.test(a[0]) && a.length >= 2) {
      if (this.started) throw err('request already sent');
      this.method = a[0];
      this.url = checkurl(a[1], ['http:', 'https:']);
      this.state = 'ready'; this.remote = this.url;
      return;
    }
    if (a[0] === 'url' && a.length === 2) return this.ctl('GET ' + a[1]);
    if (a[0] === 'hangup') { this.hangup(); return; }
    const m = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+):\s*(.*)$/.exec(line);
    if (m) {
      if (this.started) throw err('request already sent');
      if (FORBIDDEN.test(m[1])) throw err('header ' + m[1] + ' is set by the browser, not by the page');
      this.headers.push([m[1], m[2]]);
      return;
    }
    throw err(E.ctl);
  }
  start() {
    if (this.started) return this.started;
    if (!this.url) return Promise.reject(err('no request: write a request line, e.g. GET https://example.com/, to ctl'));
    this.state = 'requesting';
    const o = { method: this.method, headers: this.headers, signal: this.ac.signal, credentials: 'omit', redirect: 'follow' };
    if (this.bodylen) o.body = P9.concat(this.body, this.bodylen);
    K.kprint('net: ' + this.method + ' ' + this.url);
    this.started = fetch(this.url, o).then(r => {
      this.resp = r; this.remote = r.url || this.url;
      this.state = r.status + ' ' + (r.statusText || '');
      this.reader = r.body ? r.body.getReader() : null;
      if (!this.reader) this.eof = true;
    }, e => {
      this.error = fetcherr(e, this.url);
      this.state = 'error ' + this.error;
      throw err(this.error);
    });
    return this.started;
  }
  async read(count, signal) {
    await this.start();
    while (!this.buf.length && !this.eof) {
      let r;
      const ab = () => this.ac.abort();
      if (signal) signal.addEventListener('abort', ab);
      try { r = await this.reader.read(); }
      catch (e) { throw err(this.ac.signal.aborted ? E.intr : 'reading ' + this.url + ': ' + (e.message || e.name)); }
      finally { if (signal) signal.removeEventListener('abort', ab); }
      if (r.done) { this.eof = true; this.state = this.state.replace(/^(\d+ .*)$/, '$1 done'); break; }
      this.buf = r.value;
    }
    const out = this.buf.subarray(0, count);
    this.buf = this.buf.subarray(out.length);
    return out;
  }
  write(data) {
    if (this.started) throw err('request already sent');
    if (this.bodylen + data.length > 64 * 1048576) throw err('request body larger than 64 MB');
    this.body.push(data.slice()); this.bodylen += data.length;
    return data.length;
  }
  responsetext() {
    const r = this.resp;
    if (!r) return '';
    const h = [];
    r.headers.forEach((v, k) => h.push(k + ': ' + v));
    return 'HTTP ' + r.status + ' ' + (r.statusText || '') + '\n' + h.join('\n') + (h.length ? '\n' : '');
  }
  requesttext() {
    if (!this.url) return '';
    return this.method + ' ' + this.url + '\n' + this.headers.map(([k, v]) => k + ': ' + v + '\n').join('') + (this.bodylen ? '\n(' + this.bodylen + ' bytes of body)\n' : '');
  }
  hangup() {
    if (!this.ac.signal.aborted) this.ac.abort();
    if (this.reader) this.reader.cancel().catch(() => { });
    this.eof = true;
    if (!/^error/.test(this.state)) this.state = 'closed';
  }
}

class WsConv extends Conv {
  constructor(n) {
    super('ws', n);
    this.ws = null; this.q = []; this.waiters = []; this.binary = false; this.closed = false; this.error = '';
  }
  wake() { const w = this.waiters; this.waiters = []; for (const f of w) f(); }
  wait(signal) {
    return new Promise((res, rej) => {
      const ab = () => rej(err(E.intr));
      if (signal) { if (signal.aborted) return ab(); signal.addEventListener('abort', ab, { once: true }); }
      this.waiters.push(() => { if (signal) signal.removeEventListener('abort', ab); res(); });
    });
  }
  ctl(line) {
    const a = line.split(/\s+/);
    switch (a[0]) {
      case 'connect': {
        if (this.ws) throw err('already connected');
        if (a.length < 2) throw err('usage: connect wss://host/path [protocol ...]');
        const url = checkurl(a[1], ['ws:', 'wss:']);
        K.kprint('net: websocket ' + url);
        try { this.ws = new WebSocket(url, a.slice(2)); } catch (e) { throw err('cannot dial: ' + (e.message || e.name)); }
        this.ws.binaryType = 'arraybuffer';
        this.remote = url; this.state = 'connecting';
        this.ws.onopen = () => { this.state = 'open' + (this.ws.protocol ? ' ' + this.ws.protocol : ''); this.wake(); };
        this.ws.onmessage = e => { this.q.push(typeof e.data === 'string' ? P9.utf8(e.data) : new Uint8Array(e.data)); this.wake(); };
        this.ws.onerror = () => { if (!this.error) this.error = 'connection failed (the browser does not say why)'; };
        this.ws.onclose = e => { this.closed = true; this.state = 'closed ' + e.code + (e.reason ? ' ' + e.reason : '') + (this.error && e.code === 1006 ? ': ' + this.error : ''); this.wake(); };
        return;
      }
      case 'binary': this.binary = true; return;
      case 'text': this.binary = false; return;
      case 'hangup': case 'close': this.hangup(); return;
    }
    throw err(E.ctl);
  }
  async read(count, signal) {
    if (!this.ws) throw err('not connected: write connect wss://... to ctl');
    while (!this.q.length && !this.closed) await this.wait(signal);
    if (!this.q.length) return P9.EMPTY;
    const m = this.q[0];
    if (m.length <= count) { this.q.shift(); return m; }
    this.q[0] = m.subarray(count);
    return m.subarray(0, count);
  }
  async write(data, signal) {
    if (!this.ws) throw err('not connected: write connect wss://... to ctl');
    while (this.ws.readyState === 0) await this.wait(signal);
    if (this.ws.readyState !== 1) throw err(E.hungup + (this.error ? ': ' + this.error : ''));
    this.ws.send(this.binary ? data.slice() : P9.str(data));
    return data.length;
  }
  hangup() {
    if (this.ws && this.ws.readyState < 2) this.ws.close(1000);
    this.closed = true; this.wake();
  }
}

const TAB = { name: null, claiming: null, release: null, bc: null, convs: new Map(), ann: new Map() };
const TABPREFIX = 'phosphor-tab-';
const tabnames = function* () {
  for (let i = 0; i < 26; i++) yield String.fromCharCode(65 + i);
  for (let n = 1; n < 1000; n++) for (let i = 0; i < 26; i++) yield String.fromCharCode(65 + i) + n;
};
const validtab = n => /^[A-Za-z][A-Za-z0-9_.-]{0,31}$/.test(n);
function trylock(name) {
  return new Promise(res => {
    navigator.locks.request(TABPREFIX + name, { ifAvailable: true }, lock => {
      if (!lock) { res(null); return undefined; }
      return new Promise(rel => res(rel));
    }).catch(() => res(null));
  });
}
async function tabclaim(want) {
  if (typeof BroadcastChannel === 'undefined') throw err('cannot dial: this browser has no BroadcastChannel');
  if (!navigator.locks) {
    TAB.name = want || 't' + P9.hex(P9.entropy.fill(new Uint8Array(3)));
    return TAB.name;
  }
  if (want) {
    const rel = await trylock(want);
    if (!rel) throw err('tab name ' + want + ' is taken by another tab');
    if (TAB.release) TAB.release();
    TAB.release = rel; TAB.name = want;
    return want;
  }
  for (const n of tabnames()) {
    const rel = await trylock(n);
    if (rel) { TAB.release = rel; TAB.name = n; return n; }
  }
  throw err('no free tab name');
}
function tabopen() {
  if (TAB.bc) return;
  TAB.bc = new BroadcastChannel('phosphor-tab');
  TAB.bc.onmessage = e => tabrecv(e.data);
  window.addEventListener('pagehide', () => { for (const c of TAB.convs.values()) c.hangup(); });
}
async function tabname() {
  if (TAB.name) { tabopen(); return TAB.name; }
  if (!TAB.claiming) TAB.claiming = tabclaim().then(n => { K.kprint('net: this tab is ' + n + ' on the tab network'); return n; }, e => { TAB.claiming = null; throw e; });
  const n = await TAB.claiming;
  tabopen();
  return n;
}
async function tabexists(name) {
  if (name === TAB.name) return true;
  if (!navigator.locks || !navigator.locks.query) return true;
  const q = await navigator.locks.query();
  return q.held.some(l => l.name === TABPREFIX + name);
}
function tabsend(m) {
  m.v = 1; m.from = TAB.name;
  if (m.to === TAB.name) { queueMicrotask(() => tabrecv(m)); return; }
  TAB.bc.postMessage(m);
}
function tabrecv(m) {
  if (!m || typeof m !== 'object' || m.v !== 1 || m.to !== TAB.name || typeof m.from !== 'string' || !validtab(m.from)) return;
  netrecv(TABNET, m);
}
const TABNET = {
  proto: 'tab', what: 'tab', get name() { return TAB.name; }, convs: TAB.convs, ann: TAB.ann,
  ready: tabname, exists: tabexists, send: tabsend, up: () => !!TAB.bc,
};
function netrecv(net, m) {
  if (m.k === 'call') {
    const a = net.ann.get(String(m.port));
    if (!a || a.closed) { net.send({ k: 'no', to: m.from, toc: m.fromc, why: 'connection refused' }); return; }
    if (a.calls.length >= 16) { net.send({ k: 'no', to: m.from, toc: m.fromc, why: 'too many calls waiting' }); return; }
    a.calls.push({ from: m.from, fromc: String(m.fromc) });
    a.wake();
    return;
  }
  const c = net.convs.get(String(m.toc));
  if (!c) { if (m.k === 'data') net.send({ k: 'hup', to: m.from, toc: m.fromc }); return; }
  if (c.peer && (c.peer.name !== m.from || (c.peer.cid && c.peer.cid !== m.fromc))) return;
  c.recv(m);
}
let tabcid = 0;
class TabConv extends Conv {
  constructor(n, net) {
    super(net ? net.proto : 'tab', n);
    this.net = net || TABNET;
    this.cid = P9.hex(P9.entropy.fill(new Uint8Array(6))) + '.' + (++tabcid);
    this.q = []; this.qn = 0; this.waiters = []; this.closed = false; this.peer = null; this.port = '';
    this.calls = null; this.answer = null;
  }
  wake() { const w = this.waiters; this.waiters = []; for (const f of w) f(); }
  wait(signal, ms) {
    return new Promise((res, rej) => {
      let t = null;
      const ab = () => { clearTimeout(t); rej(err(E.intr)); };
      if (signal) { if (signal.aborted) return ab(); signal.addEventListener('abort', ab, { once: true }); }
      const done = () => { clearTimeout(t); if (signal) signal.removeEventListener('abort', ab); res(); };
      if (ms) t = setTimeout(() => { this.waiters = this.waiters.filter(f => f !== done); done(); }, ms);
      this.waiters.push(done);
    });
  }
  local() { return this.net.proto + '!' + (this.net.name || '?') + '!' + (this.port || this.cid); }
  async ctl(line, signal) {
    const a = line.split(/\s+/);
    switch (a[0]) {
      case 'connect': {
        if (this.state !== 'idle') throw err('already ' + this.state);
        const [name, port] = (a[1] || '').split('!');
        if (!name || !validtab(name)) throw err('usage: connect name[!port]');
        this.port = port || '9fs';
        await this.net.ready();
        if (!(await this.net.exists(name))) throw err('cannot dial: no ' + this.net.what + ' named ' + name);
        this.net.convs.set(this.cid, this);
        this.peer = { name, cid: null };
        this.remote = this.net.proto + '!' + name + '!' + this.port;
        this.state = 'Calling';
        this.net.send({ k: 'call', to: name, fromc: this.cid, port: this.port });
        const t0 = Date.now();
        while (this.state === 'Calling' && Date.now() - t0 < 3000) await this.wait(signal, 3000 - (Date.now() - t0));
        if (this.state === 'Calling') { this.state = 'Closed'; this.closed = true; throw err('cannot dial ' + this.remote + ': no answer'); }
        if (this.state !== 'Established') throw err('cannot dial ' + this.remote + ': ' + (this.why || 'refused'));
        return;
      }
      case 'announce': {
        if (this.state !== 'idle') throw err('already ' + this.state);
        const port = (a[1] || '').replace(/^\*!/, '');
        if (!port || !/^[A-Za-z0-9_.-]{1,32}$/.test(port)) throw err('usage: announce port');
        await this.net.ready();
        if (this.net.ann.has(port)) throw err('announce: address in use: ' + this.net.proto + '!' + this.net.name + '!' + port);
        this.net.ann.set(port, this);
        this.port = port; this.calls = []; this.state = 'Announced';
        return;
      }
      case 'hangup': this.hangup(); return;
    }
    throw err(E.ctl);
  }
  async listen(signal) {
    if (this.state !== 'Announced') throw err('not announced');
    while (!this.calls.length && !this.closed) await this.wait(signal);
    if (this.closed) throw err(E.hungup);
    const call = this.calls.shift();
    const c = newconv(this.proto);
    c.port = this.port;
    c.peer = { name: call.from, cid: call.fromc };
    c.remote = this.net.proto + '!' + call.from + '!' + call.fromc;
    c.state = 'Established';
    this.net.convs.set(c.cid, c);
    this.net.send({ k: 'ok', to: call.from, toc: call.fromc, fromc: c.cid });
    return c;
  }
  recv(m) {
    switch (m.k) {
      case 'ok': if (this.state === 'Calling') { this.peer.cid = String(m.fromc); this.state = 'Established'; } break;
      case 'no': if (this.state === 'Calling') { this.state = 'Closed'; this.why = String(m.why || 'refused').slice(0, 80); this.closed = true; } break;
      case 'data':
        if (this.state !== 'Established' || !(m.d instanceof Uint8Array)) break;
        if (this.qn + m.d.length > 32 * 1048576) { this.why = 'receive queue overflow'; this.hangup(); break; }
        this.q.push(m.d); this.qn += m.d.length;
        break;
      case 'hup': this.closed = true; this.state = 'Closed'; break;
    }
    this.wake();
  }
  async read(count, signal) {
    if (this.state === 'idle' || this.state === 'Announced') throw err('not connected');
    while (!this.q.length && !this.closed) await this.wait(signal);
    if (!this.q.length) return P9.EMPTY;
    const m = this.q[0];
    if (m.length <= count) { this.q.shift(); this.qn -= m.length; return m; }
    this.q[0] = m.subarray(count); this.qn -= count;
    return m.subarray(0, count);
  }
  async write(data) {
    if (this.state !== 'Established' || this.closed) throw err(E.hungup);
    for (let o = 0; o < data.length; o += 65536) this.net.send({ k: 'data', to: this.peer.name, toc: this.peer.cid, fromc: this.cid, d: data.slice(o, o + 65536) });
    return data.length;
  }
  hangup() {
    if (this.state === 'Established' && !this.closed && this.net.up()) this.net.send({ k: 'hup', to: this.peer.name, toc: this.peer.cid, fromc: this.cid });
    if (this.calls) { for (const c of this.calls) this.net.send({ k: 'no', to: c.from, toc: c.fromc, why: 'connection refused' }); this.calls = []; }
    if (this.net.ann.get(this.port) === this) this.net.ann.delete(this.port);
    this.net.convs.delete(this.cid);
    if (this.state !== 'idle') this.state = 'Closed';
    this.closed = true; this.wake();
  }
}

const PM = { peers: new Map(), byWin: new Map(), convs: new Map(), ann: new Map(), np: 0, nf: 0, on: false, frames: [] };
const fileorigin = () => location.protocol === 'file:';
function pmorigin(o) { return fileorigin() ? (o === 'null' || o === 'file://') : o === location.origin; }
function pmadd(name, win, kind) { PM.peers.set(name, { win, kind }); PM.byWin.set(win, name); }
function pmknown(win) {
  let n = PM.byWin.get(win);
  if (n) return n;
  if (win && win === window.opener) { pmadd('opener', win, 'opener'); return 'opener'; }
  if (win && window.parent !== window && win === window.parent) { pmadd('parent', win, 'parent'); return 'parent'; }
  return null;
}
function pmup() {
  if (PM.on) return;
  PM.on = true;
  window.addEventListener('message', e => {
    const m = e.data;
    if (!m || typeof m !== 'object' || m.pm !== 1 || !pmorigin(e.origin)) return;
    const from = pmknown(e.source);
    if (!from) return;
    const ok = { k: String(m.k), port: m.port, fromc: String(m.fromc || ''), toc: String(m.toc || ''), why: m.why, d: m.d, from, to: 'self' };
    netrecv(PMNET, ok);
  });
  window.addEventListener('pagehide', () => { for (const c of PM.convs.values()) c.hangup(); });
  if (window.opener) pmknown(window.opener);
  if (window.parent !== window) pmknown(window.parent);
}
function pmsend(m) {
  const p = PM.peers.get(m.to);
  if (!p || p.win.closed) return;
  const out = { pm: 1, k: m.k, port: m.port, fromc: m.fromc, toc: m.toc, why: m.why, d: m.d };
  try { p.win.postMessage(out, fileorigin() ? '*' : location.origin); } catch (e) { }
}
const PMNET = {
  proto: 'pm', what: 'window', name: 'self', convs: PM.convs, ann: PM.ann,
  ready: async () => { pmup(); return 'self'; },
  exists: async name => { pmup(); const p = PM.peers.get(name); return !!p && !p.win.closed; },
  send: pmsend, up: () => PM.on,
};
function pmctl(line) {
  const a = line.split(/\s+/);
  pmup();
  const url = location.href.split('#')[0];
  switch (a[0]) {
    case 'popup': {
      if (navigator.userActivation && !navigator.userActivation.isActive) throw err('pm: the browser opens a window only just after a key press or click');
      const w = window.open(url, '_blank', 'popup,width=900,height=640');
      if (!w) throw err('pm: the browser blocked the popup');
      const name = 'w' + (++PM.np);
      pmadd(name, w, 'popup');
      K.kprint('net: pm ' + name + ' is a popup of this page');
      return name;
    }
    case 'frame': {
      const f = document.createElement('iframe');
      f.src = url; f.title = 'a copy of this page, for /net/pm';
      f.style.cssText = 'position:absolute;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
      document.body.appendChild(f);
      const name = 'f' + (++PM.nf);
      pmadd(name, f.contentWindow, 'frame');
      PM.frames.push([name, f]);
      return name;
    }
    case 'close': {
      const p = PM.peers.get(a[1] || '');
      if (!p || (p.kind !== 'popup' && p.kind !== 'frame')) throw err('pm: no window ' + (a[1] || '') + ' of ours to close');
      for (const c of [...PM.convs.values()]) if (c.peer && c.peer.name === a[1]) c.hangup();
      if (p.kind === 'popup') p.win.close();
      else { const i = PM.frames.findIndex(x => x[0] === a[1]); if (i >= 0) { PM.frames[i][1].remove(); PM.frames.splice(i, 1); } }
      PM.peers.delete(a[1]); PM.byWin.delete(p.win);
      return '';
    }
  }
  throw err('pm: ctl takes popup, frame or close name');
}

const RTCTAG = 'rtc1:';
async function sigencode(desc) {
  const raw = P9.utf8(JSON.stringify({ t: desc.type, s: desc.sdp }));
  let b = raw, z = 'j';
  if (typeof CompressionStream !== 'undefined') {
    b = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); z = 'z';
  }
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return RTCTAG + z + btoa(s);
}
async function sigdecode(text) {
  text = String(text).replace(/\s+/g, '');
  if (!text.startsWith(RTCTAG) || text.length > 65536) throw err('rtc: not a signal from rtc (it starts ' + RTCTAG + ')');
  const z = text[RTCTAG.length];
  let b;
  try { b = Uint8Array.from(atob(text.slice(RTCTAG.length + 1)), c => c.charCodeAt(0)); } catch (e) { throw err('rtc: the signal is damaged'); }
  if (z === 'z') {
    if (typeof DecompressionStream === 'undefined') throw err('rtc: this browser cannot inflate the signal');
    try { b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
    catch (e) { throw err('rtc: the signal is damaged'); }
  }
  let o;
  try { o = JSON.parse(P9.str(b)); } catch (e) { throw err('rtc: the signal is damaged'); }
  if (!o || (o.t !== 'offer' && o.t !== 'answer') || typeof o.s !== 'string' || o.s.length > 32768) throw err('rtc: the signal is damaged');
  return { type: o.t, sdp: o.s };
}
P9.rtcsig = { encode: sigencode, decode: sigdecode };
class RtcConv extends Conv {
  constructor(n) {
    super('rtc', n);
    this.pc = null; this.dc = null; this.ice = []; this.sig = null; this.why = '';
    this.q = []; this.qn = 0; this.waiters = []; this.closed = false;
  }
  wake() { const w = this.waiters; this.waiters = []; for (const f of w) f(); }
  wait(signal) {
    return new Promise((res, rej) => {
      const ab = () => rej(err(E.intr));
      if (signal) { if (signal.aborted) return ab(); signal.addEventListener('abort', ab, { once: true }); }
      this.waiters.push(() => { if (signal) signal.removeEventListener('abort', ab); res(); });
    });
  }
  local() { return 'rtc!' + this.n; }
  setup() {
    if (typeof RTCPeerConnection === 'undefined') throw err('cannot dial: this browser has no WebRTC');
    if (this.pc) throw err('already ' + this.state);
    K.kprint('net: rtc ' + this.n + (this.ice.length ? ' with ' + this.ice.join(' ') : ' (no stun server: direct peers only)'));
    this.pc = new RTCPeerConnection({ iceServers: this.ice.map(u => ({ urls: u })) });
    this.dc = this.pc.createDataChannel('9p', { negotiated: true, id: 0, ordered: true });
    this.dc.binaryType = 'arraybuffer';
    this.dc.bufferedAmountLowThreshold = 262144;
    this.dc.onopen = () => { this.state = 'Established'; this.wake(); };
    this.dc.onmessage = e => {
      const d = new Uint8Array(e.data);
      if (this.qn + d.length > 32 * 1048576) { this.why = 'receive queue overflow'; this.hangup(); return; }
      this.q.push(d); this.qn += d.length; this.wake();
    };
    this.dc.onclose = () => { this.closed = true; this.state = 'Closed'; this.wake(); };
    this.dc.onbufferedamountlow = () => this.wake();
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      if (s === 'failed') { this.why = 'connection failed: the peers cannot reach each other' + (this.ice.length ? '' : ' (no stun server was given)'); this.hangup(); }
      if (s === 'closed' || s === 'disconnected') { this.closed = true; this.state = 'Closed'; this.wake(); }
    };
  }
  async gathered() {
    const pc = this.pc;
    if (pc.iceGatheringState !== 'complete') {
      await new Promise(res => {
        const t = setTimeout(res, 5000);
        pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
      });
    }
    this.sig = await sigencode(pc.localDescription);
    this.wake();
  }
  async ctl(line) {
    const a = line.split(/\s+/);
    switch (a[0]) {
      case 'stun': {
        if (this.pc) throw err('stun must come before offer or answer');
        if (!/^(stun|turn)s?:[A-Za-z0-9.:\[\]_-]+(\?[a-z=]+)?$/.test(a[1] || '')) throw err('usage: stun stun:host:port');
        this.ice.push(a[1]);
        return;
      }
      case 'offer': {
        this.setup();
        this.state = 'Offering';
        await this.pc.setLocalDescription(await this.pc.createOffer());
        await this.gathered();
        return;
      }
      case 'answer': {
        const d = await sigdecode(line.slice(6));
        if (d.type !== 'offer') throw err('rtc: answer needs an offer');
        this.setup();
        this.state = 'Answering';
        try { await this.pc.setRemoteDescription(d); } catch (e) { throw err('rtc: the offer is not usable: ' + (e.message || e.name)); }
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        this.remote = 'peer of offer';
        await this.gathered();
        this.state = 'Connecting';
        return;
      }
      case 'accept': {
        if (!this.pc || this.state !== 'Offering') throw err('rtc: accept comes after offer');
        const d = await sigdecode(line.slice(6));
        if (d.type !== 'answer') throw err('rtc: accept needs an answer');
        try { await this.pc.setRemoteDescription(d); } catch (e) { throw err('rtc: the answer is not usable: ' + (e.message || e.name)); }
        this.remote = 'peer of answer';
        this.state = 'Connecting';
        return;
      }
      case 'hangup': this.hangup(); return;
    }
    throw err(E.ctl);
  }
  async signal(sig) {
    while (!this.sig && !this.closed) {
      if (!this.pc) throw err('rtc: write offer or answer to ctl first');
      await this.wait(sig);
    }
    if (!this.sig) throw err(E.hungup);
    return this.sig + '\n';
  }
  async read(count, signal) {
    if (!this.pc) throw err('not connected');
    while (!this.q.length && !this.closed) await this.wait(signal);
    if (!this.q.length) return P9.EMPTY;
    const m = this.q[0];
    if (m.length <= count) { this.q.shift(); this.qn -= m.length; return m; }
    this.q[0] = m.subarray(count); this.qn -= count;
    return m.subarray(0, count);
  }
  async write(data, signal) {
    if (!this.pc) throw err('not connected');
    while (this.dc.readyState === 'connecting' && !this.closed) await this.wait(signal);
    if (this.dc.readyState !== 'open') throw err(E.hungup + (this.why ? ': ' + this.why : ''));
    for (let o = 0; o < data.length; o += 16384) {
      while (this.dc.bufferedAmount > 1048576 && !this.closed) await this.wait(signal);
      if (this.closed) throw err(E.hungup);
      this.dc.send(data.slice(o, o + 16384));
    }
    return data.length;
  }
  hangup() {
    if (this.pc) { try { this.pc.close(); } catch (e) { } }
    if (this.state !== 'idle') this.state = 'Closed' + (this.why ? ': ' + this.why : '');
    this.closed = true; this.wake();
  }
}

const proto = {
  web: { convs: new Map(), next: 0, make: n => new WebConv(n) },
  ws: { convs: new Map(), next: 0, make: n => new WsConv(n) },
  tab: { convs: new Map(), next: 0, make: n => new TabConv(n) },
  pm: { convs: new Map(), next: 0, make: n => new TabConv(n, PMNET) },
  rtc: { convs: new Map(), next: 0, make: n => new RtcConv(n) },
};
function newconv(name) {
  const P = proto[name];
  if (P.convs.size >= MAXCONV) throw err('no free conversations (' + MAXCONV + ' open)');
  let n = 0;
  while (P.convs.has(n)) n++;
  const c = P.make(n);
  P.convs.set(n, c);
  return c;
}
async function ctlwrite(c, d, sig) {
  const s = P9.str(d);
  if (c.proto === 'rtc' && /^(answer|accept) /.test(s)) { await c.ctl(s.trim(), sig); return d.length; }
  for (const l of s.split('\n')) if (l.trim()) await c.ctl(l.trim(), sig);
  return d.length;
}
const held = (o, get) => Object.assign({}, o, {
  open: async (f, mode, signal) => { f.aux = get(f); f.aux.ref(); if (o.open) await o.open(f, mode, signal); },
  clunk: f => { if (f.aux) f.aux.unref(); },
});
function convdir(c) {
  if (c.dir) return c.dir;
  const me = () => c;
  const txt = fn => held({ mode: 0o444, read: (f, off, n) => P9.readbytes(f.st || (f.st = P9.utf8(fn())), off, n) }, me);
  c.dir = S.dir({
    ctl: S.file(held({ mode: 0o660, read: (f, off, n) => P9.readbytes(String(c.n), off, n), write: (f, off, d, sig) => ctlwrite(c, d, sig) }, me)),
    data: S.file(held({ mode: 0o660, read: (f, off, n, sig) => c.read(Math.min(n, 65536), sig), write: (f, off, d, sig) => c.write(d, sig) }, me)),
    status: S.file(txt(() => c.proto + ' ' + c.n + ' ' + c.state + '\n')),
    local: S.file(txt(() => (c.local ? c.local() : origin()) + '\n')),
    remote: S.file(txt(() => (c.remote || '') + '\n')),
    ...(c.proto === 'tab' || c.proto === 'pm' ? {
      listen: S.file({
        mode: 0o666,
        open: async (f, mode, sig) => { f.aux = await c.listen(sig); f.aux.ref(); },
        clunk: f => { if (f.aux) f.aux.unref(); },
        read: (f, off, n) => P9.readbytes(String(f.aux.n), off, n),
        write: (f, off, d, sig) => ctlwrite(f.aux, d, sig),
      }),
    } : {}),
    ...(c.proto === 'rtc' ? {
      signal: S.file(held({ mode: 0o444, read: async (f, off, n, sig) => { if (!f.st) f.st = P9.utf8(await c.signal(sig)); return P9.readbytes(f.st, off, n); } }, me)),
    } : {}),
    ...(c.proto === 'web' ? {
      request: S.file(txt(() => c.requesttext())),
      response: S.file(held({ mode: 0o444, read: async (f, off, n) => { if (!f.st) { await c.start(); f.st = P9.utf8(c.responsetext()); } return P9.readbytes(f.st, off, n); } }, me)),
    } : {}),
  });
  return c.dir;
}
function protodir(name) {
  return S.dir(() => [
    ['clone', S.file(held({
      mode: 0o666,
      read: (f, off, n) => P9.readbytes(String(f.aux.n), off, n),
      write: (f, off, d, sig) => ctlwrite(f.aux, d, sig),
    }, () => newconv(name)))],
    ...(name === 'pm' ? [
      ['ctl', S.file({
        mode: 0o666,
        open: f => { f.aux = P9.EMPTY; },
        write: (f, off, d) => { let out = ''; for (const l of P9.str(d).split('\n')) if (l.trim()) { const r = pmctl(l.trim()); if (r) out += r + '\n'; } f.aux = P9.utf8(out); return d.length; },
        read: (f, off, n) => P9.readbytes(f.aux, off, n),
      })],
      ['peers', S.text(() => { pmup(); return [...PM.peers].map(([n, p]) => n + ' ' + p.kind + (p.win.closed ? ' closed' : '') + '\n').join(''); })],
    ] : []),
    ...(name === 'tab' ? [['name', S.file({
      mode: 0o666,
      read: async (f, off, n) => { if (off === 0) f.aux = P9.utf8((await tabname()) + '\n'); return P9.readbytes(f.aux, off, n); },
      write: async (f, off, d) => {
        const want = P9.str(d).trim();
        if (!validtab(want)) throw err('bad tab name: a letter, then letters, digits, _ . or -');
        if (want === TAB.name) return d.length;
        if (TAB.convs.size || TAB.ann.size) throw err('tab name cannot change while conversations are open');
        await (TAB.claiming || Promise.resolve()).catch(() => { });
        await tabclaim(want);
        TAB.claiming = Promise.resolve(want);
        K.kprint('net: this tab is ' + want + ' on the tab network');
        return d.length;
      },
    })]] : []),
    ...[...proto[name].convs.keys()].sort((a, b) => a - b).map(n => [String(n), convdir(proto[name].convs.get(n))]),
  ]);
}
function refuse(name) {
  return S.dir({
    clone: S.file({ mode: 0o666, open: () => { throw err(P9.nonet(name)); } }),
    stats: S.text(() => name + ': not available in a browser: a page cannot open ' + name + ' sockets.\nUse web or ws, or see ip(3).\n'),
  });
}

function translate(addr) {
  const a = addr.trim().split('!');
  const [net] = a;
  const rest = a.slice(1).join('!');
  switch (net) {
    case 'tcp': case 'udp': case 'il': throw err(P9.nonet(net === 'il' ? 'il' : net));
    case 'web': return '/net/web/clone ' + checkurl(rest, ['http:', 'https:']);
    case 'ws': return '/net/ws/clone ' + checkurl(rest, ['ws:', 'wss:']);
    case 'http': case 'https': {
      if (/^\/\//.test(rest)) return '/net/web/clone ' + checkurl(net + ':' + rest, ['http:', 'https:']);
      const [host, port] = rest.split('!');
      if (!host) throw err('bad dial string: ' + addr);
      const def = net === 'https' ? '443' : '80';
      return '/net/web/clone ' + checkurl(net + '://' + host + (port && port !== net && port !== def ? ':' + port : '') + '/', ['http:', 'https:']);
    }
    case 'tab': {
      const host = a[1], port = a[2] || '9fs';
      if (!host) throw err('bad dial string: ' + addr);
      if (host !== '*' && !validtab(host)) throw err('bad tab name in ' + addr);
      return '/net/tab/clone ' + host + '!' + port;
    }
    case 'pm': {
      const host = a[1], port = a[2] || '9fs';
      if (!host || (host !== '*' && !validtab(host))) throw err('bad dial string: ' + addr);
      return '/net/pm/clone ' + host + '!' + port;
    }
    case 'rtc': throw err('cannot dial rtc: a WebRTC connection is made by hand; see rtc(1)');
    case 'net': if (a[2] === 'http' || a[2] === 'https' || a[2] === '80' || a[2] === '443') return translate((a[2] === '443' || a[2] === 'https' ? 'https' : 'http') + '!' + a[1]);
      throw err(P9.nonet('tcp'));
  }
  throw err('unknown network ' + net + ' in ' + addr + ' (web, ws, http, https, tab, pm)');
}
P9.cstranslate = translate;

const tree = S.dir({
  cs: S.file({
    mode: 0o666,
    open: f => { f.aux = { out: P9.EMPTY }; },
    write: (f, off, d) => { f.aux.out = P9.utf8(translate(P9.str(d)) + '\n'); return d.length; },
    read: (f, off, n) => { const b = f.aux.out; f.aux.out = P9.EMPTY; return b.subarray(0, n); },
  }),
  web: protodir('web'),
  ws: protodir('ws'),
  tab: protodir('tab'),
  pm: protodir('pm'),
  rtc: protodir('rtc'),
  tcp: refuse('tcp'),
  udp: refuse('udp'),
});
let dev = null;
K.devtab.I = { name: 'ip', srv: () => dev || (dev = new P9.Synth('ip', 'I', tree)) };
})();

window.P9.defman(3, 'ip', `
NAME
     ip - the network, as far as a browser allows

SYNOPSIS
     bind -a '#I' /net

     /net/cs
     /net/web/clone
     /net/web/n/ctl data status local remote request response
     /net/ws/clone
     /net/ws/n/ctl data status local remote
     /net/tab/clone name
     /net/tab/n/ctl data listen status local remote
     /net/pm/clone ctl peers
     /net/pm/n/ctl data listen status local remote
     /net/rtc/clone
     /net/rtc/n/ctl data signal status local remote
     /net/tcp/clone
     /net/udp/clone

DESCRIPTION
     Opening a clone file makes a new conversation n and opens
     its ctl; reading it gives n. A conversation lives while any
     of its files is open and hangs up when the last is closed.

     Web conversations are HTTP requests made with fetch. Write a
     request line to ctl, then any header lines:

          GET https://example.com/index.html
          Accept: text/html

     Data written to data before it is first read is the request
     body. The first read of data or response sends the request;
     data then reads the body and ends with it. Response holds
     the status line and the headers, status the state (idle,
     ready, requesting, the HTTP status, closed, or error and the
     reason), remote the URL after redirects, local this page's
     origin, request the request as written.

     WebSocket conversations take connect wss://host/path
     [protocol ...] on ctl. Each write of data sends a message,
     as text unless binary was written to ctl; each read returns
     one message, or as much of it as fits. Reads return end of
     file once the socket closes; hangup on ctl closes it.

     Tab conversations join the tabs of this browser and origin
     (over a BroadcastChannel). Each tab has a name, A, B, ...,
     the first free one when it first uses the network, held
     with a Web Lock while the tab is open; /net/tab/name reads
     it and, before any conversation, takes a name written to it.
     connect name[!port] on ctl calls a tab (port 9fs if none
     given); announce port makes this tab answer calls on port,
     and each open of the announced conversation's listen file
     waits for a call and gives the new conversation, its number
     read from it. Data is a byte stream either way.

     Pm conversations go by postMessage between this page and
     windows it is joined to: opener and parent, if it was opened
     by or framed in another copy of itself, and the copies it
     opens: writing popup to /net/pm/ctl opens one in a popup
     window (only just after a key press or click), named w1,
     w2, ...; frame starts one in a hidden frame, f1, f2, ...;
     close name closes it. Reading ctl after a write gives the
     new name; peers lists them all. Connect, announce and
     listen are as for tab, with these names: pm!w1!9fs, and
     pm!*!9fs to announce. Start the server in the other window
     first: a window listens once it has used /net/pm. A message
     counts only if it comes from a peer window and this page's
     origin.

     Rtc conversations are WebRTC data channels to another
     browser, usually on another machine. There is no server to
     introduce the two, so the introduction is carried by hand:
     offer on ctl, then read signal for a line starting rtc1:;
     on the other side answer LINE on ctl and read signal for the
     answer; back on the first, accept LINE. Data then is a
     reliable, ordered byte stream. stun stun:host:port before
     offer or answer asks that STUN server for this machine's
     public address; without one only peers that reach each
     other directly connect. Rtc(1) does all of this.

     Cs translates dial strings: write one, read back the clone
     file and the address to give it.

          web!https://host/path   http!host[!port]   https!host
          ws!wss://host/path      tab!name[!port]    tab!*!port
          pm!name[!port]          pm!*!port
          tcp!host!port (refused)

     Tcp, udp and il exist so that programs find them, and every
     attempt fails with "cannot dial: browser does not allow raw
     tcp" (or udp): a page cannot open sockets. Nothing bridges
     them.

PRIVACY
     Nothing is sent until a program writes a request. Requests
     carry no cookies or credentials of the browser, and each is
     noted in /dev/kmesg. The tab network does not leave the
     browser, but every tab of the origin receives all of its
     messages, and any of them could forge one: it is not
     private between tabs. A page opened as a file has no
     origin to address, so pm posts to its peer windows without
     one: a popup the user has since sent to another site would
     receive the messages. Over http or https, pm posts to this
     page's origin only. Rtc is encrypted by the browser
     (DTLS) and talks to no server unless given a STUN server.

DIAGNOSTICS
     The browser hides why a request failed: a server that does
     not allow other origins to read it (CORS) and a network
     failure give the same error, which says so. Responses show
     only the headers the server exposes to other origins. An
     https page may not use http or ws; that is refused before
     the browser is asked. Some headers (Host, Cookie, Origin and
     others) are the browser's, and setting them is an error.

SEE ALSO
     dial(1), hget(1), httpfs(4), dial(2), rtc(1), exportfs(4),
     srv(4)
`);
