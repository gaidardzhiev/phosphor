// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, err = P9.err, W = P9.W;
const $ = id => document.getElementById(id);
const PX = W.pix = { on: false, font: null, dirty: true, cv: null, g: null, atlas: null, frame: 0 };
const FIRST = 0x20, LAST = 0x7e, SIZE = 18;
const pad11 = x => String(x).padStart(11) + ' ';

P9.mkfont = function (size) {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  const face = size + 'px VT323, monospace';
  g.font = face;
  const cw = Math.max(1, Math.round(g.measureText('M').width));
  const height = Math.round(size * 1.0), ascent = Math.round(size * 0.78);
  const n = LAST - FIRST + 1;
  c.width = cw * n; c.height = height;
  g.font = face; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  for (let i = 0; i < n; i++) g.fillText(String.fromCharCode(FIRST + i), i * cw, ascent);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const head = P9.utf8(['k8', 0, 0, c.width, c.height].map(pad11).join(''));
  const img = new Uint8Array(c.width * c.height);
  for (let i = 0; i < img.length; i++) img[i] = px[i * 4 + 3];
  const sub = P9.utf8([n, height, ascent].map(pad11).join(''));
  const fc = new Uint8Array((n + 1) * 6);
  for (let i = 0; i <= n; i++) { const x = i * cw; fc[i * 6] = x & 0xff; fc[i * 6 + 1] = x >> 8; fc[i * 6 + 2] = 0; fc[i * 6 + 3] = height; fc[i * 6 + 4] = 0; fc[i * 6 + 5] = cw; }
  const subfont = P9.concat([head, img, sub, fc]);
  const font = P9.utf8(height + ' ' + ascent + '\n0x' + FIRST.toString(16).padStart(4, '0') + ' 0x' + LAST.toString(16).padStart(4, '0') + ' vt323.' + size + '\n');
  return { font, subfont };
};
P9.parsesubfont = function (b) {
  const s = P9.str(b.subarray(0, 60)).trim().split(/\s+/);
  if (s.length !== 5 || s[0] !== 'k8') throw err('font: subfont image is not k8');
  const w = +s[3] - +s[1], h = +s[4] - +s[2];
  if (!(w > 0 && h > 0 && w * h <= 16 << 20)) throw err('font: bad subfont image size');
  const img = b.subarray(60, 60 + w * h);
  const t = P9.str(b.subarray(60 + w * h, 60 + w * h + 36)).trim().split(/\s+/).map(Number);
  const [n, height, ascent] = t;
  const o = 60 + w * h + 36, chars = [];
  if (!(n > 0 && n < 65536) || b.length < o + (n + 1) * 6) throw err('font: bad subfont header');
  for (let i = 0; i <= n; i++) chars.push({ x: b[o + i * 6] | (b[o + i * 6 + 1] << 8), width: b[o + i * 6 + 5] });
  return { img, w, h, n, height, ascent, chars };
};
function register() {
  if (P9.files['/lib/font/vt323/vt323.' + SIZE + '.font']) return;
  const f = P9.mkfont(SIZE);
  P9.file('/lib/font/vt323/vt323.' + SIZE + '.font', f.font);
  P9.file('/lib/font/vt323/vt323.' + SIZE, f.subfont);
  K.imagemerge();
}
async function loadfont() {
  const h = K.helper(K.init);
  try {
    const ff = P9.str(await h.readfile('/lib/font/vt323/vt323.' + SIZE + '.font')).split('\n');
    const [height, ascent] = ff[0].split(/\s+/).map(Number);
    const [lo, hi, name] = ff[1].split(/\s+/);
    const sf = P9.parsesubfont(await h.readfile('/lib/font/vt323/' + name));
    return Object.assign(sf, { lo: parseInt(lo, 16), hi: parseInt(hi, 16), fheight: height, fascent: ascent });
  } finally { K.helperdone(h); }
}
function atlas(F, color) {
  const c = document.createElement('canvas');
  c.width = F.w; c.height = F.h;
  const g = c.getContext('2d'), id = g.createImageData(F.w, F.h);
  const m = /^#(..)(..)(..)$/.exec(color), rgb = m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : [0, 255, 65];
  for (let i = 0; i < F.img.length; i++) { id.data[i * 4] = rgb[0]; id.data[i * 4 + 1] = rgb[1]; id.data[i * 4 + 2] = rgb[2]; id.data[i * 4 + 3] = F.img[i]; }
  g.putImageData(id, 0, 0);
  return c;
}

function text(g, A, F, s, x, y, maxw) {
  const cw = F.chars[0].width;
  for (let i = 0; i < s.length && (i + 1) * cw <= maxw; i++) {
    let c = s.charCodeAt(i);
    if (c < F.lo || c > F.hi) c = 0x3f;
    const k = c - F.lo, ch = F.chars[k];
    if (c !== 0x20) g.drawImage(A, ch.x, 0, ch.width, F.h, x + i * cw, y, ch.width, F.h);
  }
}
function wrap(lines, cols) {
  const out = [];
  for (const l of lines) {
    if (!l.length) { out.push(''); continue; }
    for (let i = 0; i < l.length; i += cols) out.push(l.slice(i, i + cols));
  }
  return out;
}
function draw() {
  PX.req = 0;
  if (!PX.on || !PX.dirty) return;
  PX.dirty = false; PX.frame++;
  const cv = PX.cv, g = PX.g, F = PX.font;
  const W0 = cv.parentNode.clientWidth, H0 = cv.parentNode.clientHeight;
  if (cv.width !== W0 || cv.height !== H0) { cv.width = W0; cv.height = H0; }
  g.fillStyle = '#000500'; g.fillRect(0, 0, W0, H0);
  const cw = F.chars[0].width, lh = F.h + 4;
  const ws = [...W.wins.values()].filter(w => w.box && !w.hidden && w.rect).sort((a, b) => (+a.box.style.zIndex || 0) - (+b.box.style.zIndex || 0));
  for (const w of ws) {
    const [x0, y0, x1, y1] = w.rect, cur = w === W.cur;
    const bright = cur ? PX.bright : PX.dim;
    g.fillStyle = '#000500'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.strokeStyle = cur ? '#00ff41' : '#00aa2b'; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    text(g, bright, F, w.id + ' ' + (w.label || ''), x0 + 6, y0 + 2, x1 - x0 - 12);
    g.fillStyle = cur ? '#00ff41' : '#00aa2b'; g.fillRect(x0, y0 + lh, x1 - x0, 1);
    const cols = Math.max(1, Math.floor((x1 - x0 - 16) / cw));
    const rows = Math.max(1, Math.floor((y1 - y0 - lh - 8) / lh));
    const input = (w.el && w.el.UI ? w.el.UI.value : '');
    const all = wrap(w.lines.slice(-rows * 2).concat([w.partial + input]), cols).slice(-rows);
    for (let r = 0; r < all.length; r++) text(g, PX.green, F, all[r], x0 + 8, y0 + lh + 6 + r * lh, x1 - x0 - 16);
    if (cur) {
      const last = all.length - 1, col = all[last].length;
      g.fillStyle = '#00ff41'; g.fillRect(x0 + 8 + Math.min(col, cols - 1) * cw, y0 + lh + 6 + last * lh, Math.max(2, cw - 1), F.h);
    }
  }
}
PX.redraw = () => { PX.dirty = true; if (PX.on && !PX.req) PX.req = requestAnimationFrame(draw); };

W.pixon = async function () {
  if (PX.on) return false;
  if (!W.desk || !W.desk.on) W.deskon();
  register();
  PX.font = await loadfont();
  PX.green = atlas(PX.font, '#00ff41'); PX.bright = atlas(PX.font, '#80ffaa'); PX.dim = atlas(PX.font, '#00aa2b');
  const st = document.createElement('style');
  st.textContent = '#pix{position:absolute;inset:0;z-index:0;image-rendering:pixelated}#desk.pix .rwin{opacity:0}#desk.pix #rmenu,#desk.pix #rsweep{opacity:1}';
  document.head.appendChild(st);
  const cv = document.createElement('canvas');
  cv.id = 'pix'; cv.setAttribute('aria-hidden', 'true');
  W.desk.el.insertBefore(cv, W.desk.el.firstChild);
  W.desk.el.classList.add('pix');
  PX.cv = cv; PX.g = cv.getContext('2d');
  PX.on = true;
  const old = W.Win.prototype.render;
  W.Win.prototype.render = function () { old.call(this); if (PX.on && this.box) PX.redraw(); };
  document.addEventListener('input', () => PX.redraw(), true);
  document.addEventListener('keydown', () => PX.redraw());
  document.addEventListener('mouseup', () => PX.redraw());
  window.addEventListener('resize', () => PX.redraw());
  W.onplace = () => PX.redraw();
  PX.redraw();
  return true;
};
})();

window.P9.defman(6, 'font', `
NAME
     font, subfont - bitmap fonts

DESCRIPTION
     A font file is text: a line with the font's height and
     ascent in pixels, then lines of a range of characters, from
     and to in hex, and the subfont file that holds them, named
     relative to the font file:

          18 14
          0x0020 0x007e vt323.18

     A subfont is an image(6) of its glyphs side by side, here in
     channel k8 (a grey byte a pixel, the glyph's coverage), then
     three numbers of 11 characters and a blank each: n, the
     number of glyphs, height and ascent; then n+1 Fontchars of
     6 bytes: x[2] (little endian; where the glyph starts in the
     image), top[1], bottom[1], left[1] and width[1]. The last
     Fontchar's x is the image's width.

     /lib/font/vt323/vt323.18.font is made when rio -p first
     runs, from the face the page shows: VT323 when it has
     loaded, the browser's monospace otherwise. Rio -p draws
     every window with it.

SEE ALSO
     image(6), rio(1)
`);
