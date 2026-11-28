// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const MAX = 256 * 1048576;

const dropped = [];
function pick(signal) {
  return new Promise((res, rej) => {
    if (dropped.length) { res(dropped.splice(0)); return; }
    if (P9.uploadfiles) { const f = P9.uploadfiles; P9.uploadfiles = null; res(f); return; }
    if (navigator.userActivation && !navigator.userActivation.isActive) {
      rej(err('upload: the browser shows its file picker only just after a key press: run the command at the prompt, or drop files on the window first'));
      return;
    }
    const inp = document.createElement('input');
    inp.type = 'file'; inp.multiple = true; inp.style.display = 'none';
    document.body.appendChild(inp);
    let over = false;
    const done = (v, e) => {
      if (over) return;
      over = true; inp.remove();
      if (signal) signal.removeEventListener('abort', ab);
      if (e) rej(e); else res(v);
    };
    const ab = () => done(null, err(E.intr));
    inp.addEventListener('change', () => done([...inp.files]));
    inp.addEventListener('cancel', () => done(null, err('upload: no file chosen')));
    if (signal) signal.addEventListener('abort', ab);
    inp.click();
  });
}
async function uploadtar(signal) {
  const files = await pick(signal);
  if (!files.length) throw err('upload: no file chosen');
  let total = 0;
  const ents = [];
  for (const f of files) {
    total += f.size;
    if (total > MAX) throw err('upload: more than ' + (MAX >> 20) + ' MB');
    const data = f.data || new Uint8Array(await f.arrayBuffer());
    ents.push({ name: f.name.replace(/[\/\0]/g, '_') || 'upload', mode: 0o664, mtime: Math.floor((f.lastModified || P9.clock.now()) / 1000), data });
  }
  K.kprint('upload: ' + ents.map(e => e.name + ' (' + e.data.length + ' bytes)').join(', '));
  return P9.tar.write(ents);
}
P9.dropfiles = function (files) {
  if (!files || !files.length) return;
  dropped.push(...files);
  K.kprint('upload: ' + files.length + ' file' + (files.length > 1 ? 's' : '') + ' dropped; read /dev/upload or run import');
};

const writing = new Map();
function hand(name, data) {
  K.kprint('download: ' + name + ' (' + data.length + ' bytes)');
  if (P9.ondownload) { P9.ondownload(name, data); return; }
  const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function dlfile() {
  return S.file({
    mode: 0o220,
    length: () => 0,
    write: (f, off, data) => {
      const a = f.aux, end = off + data.length;
      if (end > MAX) throw err('download: larger than ' + (MAX >> 20) + ' MB');
      if (end > a.buf.length) { let c = Math.max(4096, a.buf.length); while (c < end) c *= 2; const nb = new Uint8Array(c); nb.set(a.buf.subarray(0, a.len)); a.buf = nb; }
      a.buf.set(data, off);
      if (end > a.len) a.len = end;
      return data.length;
    },
    clunk: f => { writing.delete(f.aux.name); hand(f.aux.name, f.aux.buf.slice(0, f.aux.len)); },
  });
}
function openurl(s) {
  let url;
  try { url = new URL(s.trim()); } catch (e) { throw err('open: bad url ' + s.trim()); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw err('open: only http and https urls');
  if (navigator.userActivation && !navigator.userActivation.isActive)
    throw err('open: the browser opens tabs only just after a key press or click');
  const w = window.open(url.href, '_blank', 'noopener,noreferrer');
  K.kprint('open: ' + url.href);
  void w;
}
async function clipread() {
  if (!navigator.clipboard || !navigator.clipboard.readText) throw err('clipboard: this browser does not let pages read the clipboard (use /dev/snarf)');
  try { return P9.utf8(await navigator.clipboard.readText()); }
  catch (e) { throw err('clipboard: the browser refused to read the clipboard: ' + (e && e.name === 'NotAllowedError' ? 'permission denied, or the page is not focused' : (e && (e.message || e.name)) || 'no reason given')); }
}
async function clipwrite(text) {
  if (!navigator.clipboard || !navigator.clipboard.writeText) throw err('clipboard: this browser does not let pages write the clipboard (use /dev/snarf)');
  try { await navigator.clipboard.writeText(text); }
  catch (e) { throw err('clipboard: the browser refused to write the clipboard: ' + (e && e.name === 'NotAllowedError' ? 'permission denied, or the page is not focused' : (e && (e.message || e.name)) || 'no reason given')); }
}
const tree = S.dir({
  clipboard: S.file({
    mode: 0o660,
    open: async f => { f.aux = { rd: null, w: [] }; if ((f.mode & 3) !== P9.OWRITE && !(f.mode & P9.OTRUNC)) f.aux.rd = await clipread(); },
    read: (f, off, n) => P9.readbytes(f.aux.rd || P9.EMPTY, off, n),
    write: async (f, off, d) => { if (f.aux.w.length > 4096) throw err('clipboard: too big'); f.aux.w.push(d.slice()); await clipwrite(P9.str(P9.concat(f.aux.w))); return d.length; },
  }),
  open: S.file({ mode: 0o220, write: (f, off, d) => { openurl(P9.str(d)); return d.length; } }),
  upload: S.file({
    mode: 0o444,
    open: async (f, mode, signal) => { f.aux = await uploadtar(signal); },
    read: (f, off, n) => P9.readbytes(f.aux || P9.EMPTY, off, n),
  }),
  download: S.dir(() => [...writing.keys()].map(n => [n, dlfile()]), {
    mode: P9.DMDIR | 0o777,
    create: async (f, name, perm, mode) => {
      if (perm & P9.DMDIR) throw err('download: cannot download a directory; tar it first');
      if (writing.has(name)) throw err(E.inuse);
      f.aux = { name, buf: new Uint8Array(0), len: 0 };
      writing.set(name, f.aux);
      return dlfile();
    },
  }),
});
let dev = null;
K.devtab.U = { name: 'browser', srv: () => dev || (dev = new P9.Synth('browser', 'U', tree)) };

window.addEventListener('dragover', e => { e.preventDefault(); });
window.addEventListener('drop', e => {
  e.preventDefault();
  if (e.dataTransfer && e.dataTransfer.files) P9.dropfiles([...e.dataTransfer.files]);
});
})();

window.P9.defman(3, 'upload', `
NAME
     upload, download - files to and from the browser

SYNOPSIS
     bind -a '#U' /dev

     /dev/upload
     /dev/download/
     /dev/open
     /dev/clipboard

DESCRIPTION
     Opening /dev/upload asks the browser for files: the files
     dropped on the window since the last upload, or else the
     browser's file picker. Reading it returns the chosen files
     as one tar archive, so their names come along; tar(1) or
     import(1) unpacks it.

     A file created in /dev/download is handed to the browser as
     a download, under the same name, when it is closed:

          cp notes.txt /dev/download
          tar c lib >/dev/download/lib.tar

     A URL written to /dev/open opens in a new browser tab (http
     and https only); web(1) does that.

     /dev/clipboard is the system clipboard: reading gives its
     text, and what is written replaces it. The browser decides:
     reading needs the user's permission, which it may ask for,
     and both need the page to have the focus; a refusal is an
     error that says so.
     /dev/snarf, the windows' own buffer (see cons(3)), always
     works.

     Uploads and downloads are capped at 256 MB. Nothing is sent
     anywhere: an upload reads a file from the user's disk, a
     download writes one there.

DIAGNOSTICS
     The browser shows its picker only during a short time after
     a key press, so a script that reads /dev/upload long after
     the command was typed gets an error saying so; dropping
     files on the window first always works. Closing the picker
     without choosing gives "no file chosen".

SEE ALSO
     import(1), tar(1)
`);
