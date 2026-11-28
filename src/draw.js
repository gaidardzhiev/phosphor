// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, E = P9.E, err = P9.err, W = P9.W;
const MAXW = 2048, MAXH = 2048, MAXPICS = 16;
const NAMED = {
  black: '#000500', white: '#e0ffe8', green: '#00ff41', dim: '#00aa2b', bright: '#80ffaa',
  red: '#ff4444', yellow: '#ffff80', blue: '#4080ff', cyan: '#80eeff', magenta: '#ff80ff', grey: '#557755', gray: '#557755',
};
function color(s) {
  if (!s) throw err('draw: color what?');
  if (NAMED[s]) return NAMED[s];
  if (/^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$/.test(s)) return s;
  if (/^[0-9a-fA-F]{6}$/.test(s)) return '#' + s;
  throw err('draw: bad color ' + s + ': a name (' + Object.keys(NAMED).join(' ') + '), #rgb or #rrggbb');
}
const num = (s, what) => {
  const n = Number(s);
  if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw err('draw: bad number ' + (s === undefined ? '(missing)' : s) + (what ? ' for ' + what : ''));
  return n;
};

class Pic {
  constructor(w, h) {
    this.c = document.createElement('canvas');
    this.c.className = 'pic';
    this.c.setAttribute('role', 'img');
    this.c.setAttribute('aria-label', 'a picture drawn by a program');
    this.resize(w, h);
  }
  resize(w, h) {
    this.c.width = w; this.c.height = h;
    this.g = this.c.getContext('2d', { willReadFrequently: true });
    this.fg = NAMED.green; this.bg = NAMED.black; this.lw = 1;
    this.g.fillStyle = this.bg; this.g.fillRect(0, 0, w, h);
    this.font = '18px VT323, monospace';
  }
  cmd(line) {
    const a = line.trim().split(/\s+/), g = this.g;
    const xy = i => [num(a[i], 'x'), num(a[i + 1], 'y')];
    g.strokeStyle = this.fg; g.fillStyle = this.fg; g.lineWidth = this.lw;
    switch (a[0]) {
      case 'size': {
        const w = Math.round(num(a[1], 'width')), h = Math.round(num(a[2], 'height'));
        if (w < 1 || h < 1 || w > MAXW || h > MAXH) throw err('draw: size must be 1 to ' + MAXW + ' by 1 to ' + MAXH);
        this.resize(w, h); return;
      }
      case 'color': this.fg = color(a[1]); return;
      case 'background': this.bg = color(a[1]); return;
      case 'width': { const n = num(a[1], 'width'); if (n <= 0 || n > 100) throw err('draw: width 1 to 100'); this.lw = n; return; }
      case 'clear': g.fillStyle = a[1] ? color(a[1]) : this.bg; g.fillRect(0, 0, this.c.width, this.c.height); return;
      case 'point': { const [x, y] = xy(1); g.fillRect(Math.floor(x), Math.floor(y), 1, 1); return; }
      case 'line': {
        const [x0, y0] = xy(1), [x1, y1] = xy(3);
        g.beginPath(); g.moveTo(x0 + 0.5, y0 + 0.5); g.lineTo(x1 + 0.5, y1 + 0.5); g.stroke(); return;
      }
      case 'rect': { const [x0, y0] = xy(1), [x1, y1] = xy(3); g.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0)); return; }
      case 'fill': { const [x0, y0] = xy(1), [x1, y1] = xy(3); g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); return; }
      case 'circle': case 'disc': {
        const [x, y] = xy(1), r = num(a[3], 'radius');
        if (r < 0) throw err('draw: negative radius');
        g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI);
        if (a[0] === 'disc') g.fill(); else g.stroke();
        return;
      }
      case 'text': {
        const [x, y] = xy(1);
        const m = /^\s*text\s+\S+\s+\S+\s?(.*)$/.exec(line);
        g.font = this.font; g.textBaseline = 'top';
        g.fillText(m ? m[1] : '', x, y);
        return;
      }
      case 'row': {
        const [x, y] = xy(1), hex = a[3] || '';
        if (!/^([0-9a-fA-F]{6})*$/.test(hex)) throw err('draw: row needs rrggbb for each pixel');
        const n = hex.length / 6;
        if (!n) return;
        const im = g.createImageData(n, 1), d = im.data;
        for (let i = 0; i < n; i++) {
          d[i * 4] = parseInt(hex.substr(i * 6, 2), 16); d[i * 4 + 1] = parseInt(hex.substr(i * 6 + 2, 2), 16);
          d[i * 4 + 2] = parseInt(hex.substr(i * 6 + 4, 2), 16); d[i * 4 + 3] = 255;
        }
        g.putImageData(im, Math.floor(x), Math.floor(y));
        return;
      }
      case 'flush': return;
    }
    throw err('draw: unknown command ' + a[0] + ' (size color background width clear point line rect fill circle disc text row)');
  }
  image() {
    const w = this.c.width, h = this.c.height;
    const px = this.g.getImageData(0, 0, w, h).data;
    const head = P9.utf8(['r8g8b8', 0, 0, w, h].map(x => String(x).padStart(11)).join(' ') + ' ');
    const out = new Uint8Array(head.length + w * h * 3);
    out.set(head);
    for (let i = 0, o = head.length; i < w * h; i++, o += 3) { out[o] = px[i * 4 + 2]; out[o + 1] = px[i * 4 + 1]; out[o + 2] = px[i * 4]; }
    return out;
  }
}

function pic(w) {
  if (w.pic && w.pic.mark === w.lines.length && w.pic.c.isConnected === !!w.el) return w.pic;
  const T = w.el ? w.el.T : null;
  const avail = Math.max(64, Math.min(640, ((T && T.clientWidth) || 700) - 56));
  const p = new Pic(Math.floor(avail), Math.floor(avail * 9 / 16));
  if (T) {
    w.render();
    T.appendChild(p.c);
    const pics = T.querySelectorAll('canvas.pic');
    for (let i = 0; i < pics.length - MAXPICS; i++) pics[i].remove();
    if (w.autoscroll) T.scrollTop = T.scrollHeight;
  }
  p.mark = w.lines.length;
  w.pic = p;
  return p;
}
W.draw = {
  open(w, f) { f.aux = pic(w); },
  write(w, f, s) {
    const p = f.aux || pic(w);
    for (const l of s.split('\n')) if (l.trim()) p.cmd(l);
    if (w.el && w.autoscroll) w.el.T.scrollTop = w.el.T.scrollHeight;
  },
  size(w, f) { const p = f.aux || w.pic; return p ? p.c.width + ' ' + p.c.height + '\n' : 'none\n'; },
  screen(w) {
    if (!w.pic) throw err('screen: nothing drawn in this window');
    return w.pic.image();
  },
};
})();

window.P9.defman(3, 'draw', `
NAME
     draw, screen - pictures in a window

SYNOPSIS
     /dev/draw
     /dev/screen

DESCRIPTION
     Each window has a draw file. Commands written to it, one per
     line, draw on a picture that appears in the window where its
     output had got to. A program that opens draw after the
     window has printed more text starts a new picture; one that
     keeps draw open goes on drawing on the same picture, which
     is how clock(1) animates. Reading draw gives the picture's
     width and height. Coordinates are pixels from the top left.

          size w h             a new picture, w by h (up to 2048)
          color c              the pen: a name, #rgb or #rrggbb
          background c         the color clear uses
          width n              line width
          clear [c]            fill everything
          point x y
          line x0 y0 x1 y1
          rect x0 y0 x1 y1     outline
          fill x0 y0 x1 y1     filled
          circle x y r         and disc x y r, filled
          text x y string      in the terminal's font
          row x y rrggbb...    a run of pixels, left to right

     Names are black white green dim bright red yellow blue cyan
     magenta grey. A bad command is an error for that write;
     commands before it on the same write are done.

     Screen reads the window's latest picture as an uncompressed
     image(6): a header of five fields, each 11 characters and a
     blank (channel r8g8b8, then min x, min y, max x, max y), then
     the pixels row by row, three bytes each, blue green red.

     Plan 9's /dev/draw is a binary protocol over a directory of
     image connections; this one is a text file, enough for lines,
     shapes, text and pixels. Older pictures scroll away with the
     text; at most 16 are kept.

EXAMPLES
          echo 'line 0 0 200 100' >/dev/draw
          { echo color red; echo disc 100 100 40 } >/dev/draw

SEE ALSO
     clock(1), mandelbrot(1), image(6), cons(3)
`);

window.P9.defman(6, 'image', `
NAME
     image - uncompressed image file format

DESCRIPTION
     An image begins with a header of five fields, each a number
     or word right-justified in 11 characters and followed by a
     blank: the channel descriptor, then the rectangle min x, min
     y, max x, max y. The pixels follow row by row from the top,
     (max x - min x) pixels a row.

     The channel descriptor names the components from the most
     significant bits of a pixel to the least: r8g8b8 is 24 bits,
     8 each of red, green and blue, so the bytes of a pixel, in
     order of increasing address, are blue, green, red. This is
     the only channel /dev/screen produces. The subfonts of
     font(6) use k8: one grey byte a pixel.

SEE ALSO
     draw(3)
`);
