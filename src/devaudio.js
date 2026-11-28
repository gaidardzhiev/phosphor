// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const RATE = 44100;
const A = { ctx: null, gain: null, vol: 70, at: 0 };

function ctx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw err('audio: this browser has no WebAudio');
  if (!A.ctx) {
    A.ctx = new AC();
    A.gain = A.ctx.createGain();
    A.gain.gain.value = A.vol / 100;
    A.gain.connect(A.ctx.destination);
  }
  if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => { });
  return A.ctx;
}
const userok = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;

P9.tone = function (freq, secs) {
  if (!userok() || A.vol === 0) return;
  let c;
  try { c = ctx(); } catch (e) { return; }
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'square'; o.frequency.value = freq;
  const t = c.currentTime;
  g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + secs);
  o.connect(g); g.connect(A.gain);
  o.start(t); o.stop(t + secs);
};

async function play(f, data, signal) {
  if (!userok()) throw err('audio: the browser allows sound only after a key press or click in this page');
  const c = ctx();
  const b = f.aux.rest.length ? P9.concat([f.aux.rest, data]) : data;
  const n = Math.floor(b.length / 4);
  f.aux.rest = b.slice(n * 4);
  if (!n) return data.length;
  const buf = c.createBuffer(2, n, RATE);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const v = new DataView(b.buffer, b.byteOffset, n * 4);
  for (let i = 0; i < n; i++) { L[i] = v.getInt16(i * 4, true) / 32768; R[i] = v.getInt16(i * 4 + 2, true) / 32768; }
  const src = c.createBufferSource();
  src.buffer = buf; src.connect(A.gain);
  A.at = Math.max(A.at, c.currentTime + 0.05);
  src.start(A.at);
  A.at += n / RATE;
  while (A.at - c.currentTime > 2) {
    if (signal && signal.aborted) throw err(E.intr);
    await new Promise(r => setTimeout(r, 100));
  }
  return data.length;
}

const tree = S.dir({
  audio: S.file({
    mode: 0o220,
    open: f => { f.aux = { rest: P9.EMPTY }; },
    write: (f, off, d, signal) => play(f, d, signal),
  }),
  volume: S.ctl(() => 'audio out ' + A.vol + '\n', (f, line) => {
    const m = /^(?:audio\s+)?(?:out\s+)?(\d+)$/.exec(line);
    if (!m || +m[1] > 100) throw err('volume: audio out 0 to 100');
    A.vol = +m[1];
    if (A.gain) A.gain.gain.value = A.vol / 100;
  }),
});
let dev = null;
K.devtab.A = { name: 'audio', srv: () => dev || (dev = new P9.Synth('audio', 'A', tree)) };
P9.audiostate = () => ({ made: !!A.ctx, state: A.ctx ? A.ctx.state : 'none', queued: A.ctx ? Math.max(0, A.at - A.ctx.currentTime) : 0, vol: A.vol });
})();

window.P9.defman(3, 'audio', `
NAME
     audio, volume - sound

SYNOPSIS
     bind -a '#A' /dev

     /dev/audio
     /dev/volume

DESCRIPTION
     Data written to audio is sound: 16-bit signed little-endian
     samples, two channels interleaved, 44100 a second, as on
     Plan 9. Writes are played one after another without gaps; a
     write waits while more than two seconds are queued. Audio
     cannot be read: there is no recording.

     Volume reads as audio out N and takes the same, N from 0 to
     100.

     Writing a BEL character (^G) to a window's cons, or anything
     to its bell file, rings the bell: the window flashes and, if
     sound is allowed, a short tone plays at the current volume
     (none at volume 0).

DIAGNOSTICS
     Browsers play sound only after the person using the page
     has pressed a key or clicked in it; before that, writes to
     audio fail with a message saying so, and the bell only
     flashes.

SEE ALSO
     cons(3)
`);
