// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err;

const J = P9.J = {};
J.MAGIC = 4 * 29 * 29 + 7;
J.NULL = 0x1000;
J.STKSIZE = 0x40000;
J.STKTOP = J.NULL + J.STKSIZE;
J.TEXT = J.STKTOP;
J.MEMMAX = 64 << 20;
J.ALLMAX = 256 << 20;
J.inuse = 0;
J.ninstr = 0;
J.SLICEMS = 8;
J.SLICEN = 1 << 22;
J.HDR = 32;

J.OPS = [
  ['ILL', 0], ['CONST', 1], ['LADDR', 1], ['LDL', 1], ['STLP', 1],
  ['LD1', 0], ['LD1U', 0], ['LD2', 0], ['LD2U', 0], ['LD4', 0],
  ['ST1', 0], ['ST2', 0], ['ST4', 0], ['POP', 0], ['DUP', 0], ['SWAP', 0],
  ['ADD', 0], ['SUB', 0], ['MUL', 0], ['DIV', 0], ['DIVU', 0], ['MOD', 0], ['MODU', 0],
  ['AND', 0], ['OR', 0], ['XOR', 0], ['SHL', 0], ['SHR', 0], ['SHRU', 0],
  ['NEG', 0], ['COM', 0], ['NOT', 0],
  ['EQ', 0], ['NE', 0], ['LT', 0], ['LE', 0], ['GT', 0], ['GE', 0], ['LTU', 0], ['LEU', 0], ['GTU', 0], ['GEU', 0],
  ['SX8', 0], ['ZX8', 0], ['SX16', 0], ['ZX16', 0],
  ['ADDI', 1], ['JMP', 1], ['JZ', 1], ['JNZ', 1],
  ['CALL', 1], ['CALLI', 0], ['ENTER', 1], ['RET', 0], ['RESULT', 1],
  ['ARGN', 1], ['COPY', 1], ['ZERO', 1], ['SYSCALL', 1],
  ['LD8', 0], ['ST8', 0], ['DUP8', 0], ['POP8', 0],
  ['ADD8', 0], ['SUB8', 0], ['MUL8', 0], ['DIV8', 0], ['DIVU8', 0], ['MOD8', 0], ['MODU8', 0],
  ['AND8', 0], ['OR8', 0], ['XOR8', 0], ['SHL8', 0], ['SHR8', 0], ['SHRU8', 0],
  ['NEG8', 0], ['COM8', 0], ['NOT8', 0],
  ['EQ8', 0], ['NE8', 0], ['LT8', 0], ['LE8', 0], ['GT8', 0], ['GE8', 0], ['LTU8', 0], ['LEU8', 0], ['GTU8', 0], ['GEU8', 0],
  ['I2V', 0], ['U2V', 0], ['V2I', 0],
  ['LDF', 0], ['STF', 0],
  ['FADD', 0], ['FSUB', 0], ['FMUL', 0], ['FDIV', 0], ['FNEG', 0], ['FROUND', 0],
  ['FEQ', 0], ['FNE', 0], ['FLT', 0], ['FLE', 0], ['FGT', 0], ['FGE', 0],
  ['I2D', 0], ['U2D', 0], ['V2D', 0], ['UV2D', 0], ['D2I', 0], ['D2U', 0], ['D2V', 0], ['D2UV', 0],
  ['RET8', 0], ['RESULT8', 1], ['FCALL', 1], ['V2F', 0], ['UV2F', 0],
];
J.OP = {};
J.OPS.forEach(([n, i], k) => { J.OP[n] = k; });
J.IMM = J.OPS.map(o => o[1]);

J.SYS = {
  BIND: 2, CHDIR: 3, CLOSE: 4, DUP: 5, ALARM: 6, EXEC: 7, EXITS: 8, OPEN: 14, SLEEP: 17,
  RFORK: 19, PIPE: 21, CREATE: 22, FD2PATH: 23, BRK_: 24, REMOVE: 25, NOTIFY: 28, NOTED: 29,
  UNMOUNT: 35, SEEK: 39, ERRSTR: 41, STAT: 42, FSTAT: 43, WSTAT: 44, FWSTAT: 45, MOUNT: 46,
  AWAIT: 47, PREAD: 50, PWRITE: 51,
};
J.SYSNAME = Object.fromEntries(Object.entries(J.SYS).map(([k, v]) => [v, k.toLowerCase().replace(/_$/, '')]));

J.header = function (b) {
  if (b.length < J.HDR) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), h = {};
  ['magic', 'text', 'data', 'bss', 'syms', 'entry', 'spsz', 'pcsz'].forEach((k, i) => { h[k] = v.getUint32(i * 4, false); });
  return h.magic === J.MAGIC ? h : null;
};
J.isjout = b => b.length >= 4 && b[0] === 0 && b[1] === 0 && b[2] === (J.MAGIC >> 8) && b[3] === (J.MAGIC & 0xff);

class Trap { constructor(msg) { this.msg = msg; } }
class Fault { constructor(w, a) { this.w = w; this.a = a; } }
const hex = x => '0x' + (x >>> 0).toString(16);
const SYS = 1, YIELD = 2;

class VM {
  constructor(p) { this.p = p; this.rv2 = 0; this.handler = 0; this.innote = false; this.saved = null; this.notes = []; this.ninstr = 0; }
  load(b, argv) {
    const h = J.header(b);
    if (!h) throw err('exec header invalid');
    const lim = J.MEMMAX - J.TEXT;
    if (h.text === 0 || h.text > lim || h.data > lim || h.bss > lim || h.text + h.data + h.bss > lim) throw err('exec: bad segment sizes');
    if (J.HDR + h.text + h.data + h.syms > b.length) throw err('exec: file too short');
    if (h.entry < J.TEXT || h.entry >= J.TEXT + h.text) throw err('exec: entry point outside text');
    this.h = h;
    this.tlo = J.TEXT; this.thi = J.TEXT + h.text;
    this.dlo = this.thi; this.bend = this.dlo + h.data + h.bss;
    this.brk = (this.bend + 7) & ~7;
    this.alloc(this.brk);
    this.m.set(b.subarray(J.HDR, J.HDR + h.text + h.data), J.TEXT);
    this.decode();
    this.syms = J.syms(b.subarray(J.HDR + h.text + h.data, J.HDR + h.text + h.data + h.syms));
    let sp = J.STKTOP;
    const ptrs = [];
    let total = 0;
    for (const a of argv) total += P9.utf8(a).length + 1;
    if (total > 65536 || argv.length > 4096) throw err('exec: argument list too long');
    for (const a of argv) {
      const s = P9.utf8(a);
      sp -= s.length + 1;
      this.m.set(s, sp); this.m[sp + s.length] = 0;
      ptrs.push(sp);
    }
    sp &= ~3;
    sp -= 4; this.dv.setInt32(sp, 0, true);
    for (let i = ptrs.length - 1; i >= 0; i--) { sp -= 4; this.dv.setInt32(sp, ptrs[i], true); }
    const av = sp;
    sp -= 4; this.dv.setInt32(sp, av, true);
    sp -= 4; this.dv.setInt32(sp, argv.length, true);
    sp -= 4; this.dv.setInt32(sp, 0, true);
    this.pc = h.entry; this.sp = sp; this.fp = 0; this.rv = 0;
  }
  alloc(n) {
    const size = Math.max(n + 4096, J.TEXT + 65536 + 4096) + 4095 & ~4095;
    if (this.usewasm) {
      this.wm = J.newmem(size);
      this.setmem(this.wm.buffer);
      return;
    }
    const nb = new ArrayBuffer(size);
    if (this.m) new Uint8Array(nb).set(this.m.subarray(0, Math.min(this.m.length, size)));
    this.setmem(nb);
  }
  setmem(buf) {
    const d = buf.byteLength - (this.held || 0);
    if (d > 0 && J.inuse + d > J.ALLMAX) throw err('no memory: j processes hold ' + (J.inuse >> 20) + ' MB');
    J.inuse += d; this.held = buf.byteLength;
    this.buf = buf; this.m = new Uint8Array(buf); this.w = new Int32Array(buf); this.dv = new DataView(buf); }
  decode() {
    const n = this.thi - this.tlo, m = this.m, t = this.tlo;
    this.ops = m.slice(t, this.thi);
    const imm = this.imm = new Int32Array(n);
    for (let i = 0; i + 4 < n; i++) imm[i] = m[t + i + 1] | m[t + i + 2] << 8 | m[t + i + 3] << 16 | m[t + i + 4] << 24;
  }
  clone(p) {
    const v = new VM(p);
    Object.assign(v, { h: this.h, tlo: this.tlo, thi: this.thi, dlo: this.dlo, bend: this.bend, brk: this.brk, ops: null, imm: this.imm, syms: this.syms, tier: this.tier, ninstr: 0,
      pc: this.pc, sp: this.sp, fp: this.fp, rv: this.rv, rv2: this.rv2, handler: 0 });
    if (this.wm) {
      v.wm = J.newmem(this.m.length);
      v.setmem(v.wm.buffer);
      v.m.set(this.m);
      v.wmod = this.wmod;
    } else v.setmem(this.buf.slice(0));
    v.ops = this.ops;
    return v;
  }
  sym(pc) {
    let best = null;
    for (const s of this.syms || []) if (s.type === 'T' && s.value <= pc && (!best || s.value > best.value)) best = s;
    return best ? best.name + '+' + hex(pc - best.value) : hex(pc);
  }

  step(budget) {
    let pc = this.pc, sp = this.sp, fp = this.fp, rv = this.rv;
    const m = this.m, w = this.w, dv = this.dv, ops = this.ops, imm = this.imm, tlo = this.tlo, tlen = this.thi - this.tlo, dlo = this.dlo, brk = this.brk;
    const SLO = J.NULL, SSZ = J.STKSIZE, U16 = J.STKTOP - 16, U12 = J.STKTOP - 12;
    let n = 0, a = 0, v = 0, x = 0;
    try {
      for (; n < budget; n++) {
        const i = pc - tlo;
        if (i >>> 0 >= tlen) throw new Fault('read', pc);
        if ((sp - SLO) >>> 0 > SSZ - 8) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack ' + (sp < SLO ? 'overflow' : 'underflow') + ' pc=' + hex(pc)); }
        const op = ops[i];
        switch (op) {
          case 1: sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = imm[i]; pc += 5; break;
          case 2: sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = fp + imm[i]; pc += 5; break;
          case 3: a = fp + imm[i]; if (a < SLO || a + 4 > brk) throw new Fault('read', a); sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = (a & 3) ? dv.getInt32(a, true) : w[a >> 2]; pc += 5; break;
          case 4: a = fp + imm[i]; if (a < SLO || a + 4 > tlo) if (a < SLO || a + 4 > brk || (a + 4 > tlo && a < dlo)) throw new Fault('write', a); v = w[sp >> 2]; sp += 4; if (a & 3) dv.setInt32(a, v, true); else w[a >> 2] = v; pc += 5; break;
          case 5: a = w[sp >> 2]; if (a < SLO || a >= brk) throw new Fault('read', a); w[sp >> 2] = (m[a] << 24) >> 24; pc++; break;
          case 6: a = w[sp >> 2]; if (a < SLO || a >= brk) throw new Fault('read', a); w[sp >> 2] = m[a]; pc++; break;
          case 7: a = w[sp >> 2]; if (a < SLO || a + 2 > brk) throw new Fault('read', a); w[sp >> 2] = dv.getInt16(a, true); pc++; break;
          case 8: a = w[sp >> 2]; if (a < SLO || a + 2 > brk) throw new Fault('read', a); w[sp >> 2] = dv.getUint16(a, true); pc++; break;
          case 9: a = w[sp >> 2]; if (a < SLO || a + 4 > brk) throw new Fault('read', a); w[sp >> 2] = (a & 3) ? dv.getInt32(a, true) : w[a >> 2]; pc++; break;
          case 10: v = w[sp >> 2]; a = w[(sp + 4) >> 2]; if (a < dlo || a >= brk) if (a < SLO || a + 1 > brk || (a + 1 > tlo && a < dlo)) throw new Fault('write', a); m[a] = v; sp += 4; w[sp >> 2] = v; pc++; break;
          case 11: v = w[sp >> 2]; a = w[(sp + 4) >> 2]; if (a < SLO || a + 2 > brk || (a + 2 > tlo && a < dlo)) throw new Fault('write', a); dv.setInt16(a, v, true); sp += 4; w[sp >> 2] = v; pc++; break;
          case 12: v = w[sp >> 2]; a = w[(sp + 4) >> 2]; if (a < dlo || a + 4 > brk) if (a < SLO || a + 4 > brk || (a + 4 > tlo && a < dlo)) throw new Fault('write', a); if (a & 3) dv.setInt32(a, v, true); else w[a >> 2] = v; sp += 4; w[sp >> 2] = v; pc++; break;
          case 13: sp += 4; pc++; break;
          case 14: v = w[sp >> 2]; sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = v; pc++; break;
          case 15: v = w[sp >> 2]; w[sp >> 2] = w[(sp + 4) >> 2]; w[(sp + 4) >> 2] = v; pc++; break;
          case 16: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] + x | 0; pc++; break;
          case 17: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] - x | 0; pc++; break;
          case 18: x = w[sp >> 2]; sp += 4; w[sp >> 2] = Math.imul(w[sp >> 2], x); pc++; break;
          case 19: x = w[sp >> 2]; if (x === 0) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } sp += 4; w[sp >> 2] = (w[sp >> 2] / x) | 0; pc++; break;
          case 20: x = w[sp >> 2] >>> 0; if (x === 0) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } sp += 4; w[sp >> 2] = ((w[sp >> 2] >>> 0) / x) >>> 0; pc++; break;
          case 21: x = w[sp >> 2]; if (x === 0) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } sp += 4; w[sp >> 2] = (w[sp >> 2] % x) | 0; pc++; break;
          case 22: x = w[sp >> 2] >>> 0; if (x === 0) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } sp += 4; w[sp >> 2] = ((w[sp >> 2] >>> 0) % x) | 0; pc++; break;
          case 23: x = w[sp >> 2]; sp += 4; w[sp >> 2] &= x; pc++; break;
          case 24: x = w[sp >> 2]; sp += 4; w[sp >> 2] |= x; pc++; break;
          case 25: x = w[sp >> 2]; sp += 4; w[sp >> 2] ^= x; pc++; break;
          case 26: x = w[sp >> 2]; sp += 4; w[sp >> 2] <<= x; pc++; break;
          case 27: x = w[sp >> 2]; sp += 4; w[sp >> 2] >>= x; pc++; break;
          case 28: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] >>> x; pc++; break;
          case 29: w[sp >> 2] = -w[sp >> 2] | 0; pc++; break;
          case 30: w[sp >> 2] = ~w[sp >> 2]; pc++; break;
          case 31: w[sp >> 2] = w[sp >> 2] === 0 ? 1 : 0; pc++; break;
          case 32: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] === x ? 1 : 0; pc++; break;
          case 33: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] !== x ? 1 : 0; pc++; break;
          case 34: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] < x ? 1 : 0; pc++; break;
          case 35: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] <= x ? 1 : 0; pc++; break;
          case 36: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] > x ? 1 : 0; pc++; break;
          case 37: x = w[sp >> 2]; sp += 4; w[sp >> 2] = w[sp >> 2] >= x ? 1 : 0; pc++; break;
          case 38: x = w[sp >> 2] >>> 0; sp += 4; w[sp >> 2] = (w[sp >> 2] >>> 0) < x ? 1 : 0; pc++; break;
          case 39: x = w[sp >> 2] >>> 0; sp += 4; w[sp >> 2] = (w[sp >> 2] >>> 0) <= x ? 1 : 0; pc++; break;
          case 40: x = w[sp >> 2] >>> 0; sp += 4; w[sp >> 2] = (w[sp >> 2] >>> 0) > x ? 1 : 0; pc++; break;
          case 41: x = w[sp >> 2] >>> 0; sp += 4; w[sp >> 2] = (w[sp >> 2] >>> 0) >= x ? 1 : 0; pc++; break;
          case 42: w[sp >> 2] = (w[sp >> 2] << 24) >> 24; pc++; break;
          case 43: w[sp >> 2] &= 0xff; pc++; break;
          case 44: w[sp >> 2] = (w[sp >> 2] << 16) >> 16; pc++; break;
          case 45: w[sp >> 2] &= 0xffff; pc++; break;
          case 46: w[sp >> 2] = w[sp >> 2] + imm[i] | 0; pc += 5; break;
          case 47: pc += imm[i]; break;
          case 48: v = w[sp >> 2]; sp += 4; pc = v === 0 ? pc + imm[i] : pc + 5; break;
          case 49: v = w[sp >> 2]; sp += 4; pc = v !== 0 ? pc + imm[i] : pc + 5; break;
          case 50: sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = pc + 5; pc = imm[i]; break;
          case 51: v = w[sp >> 2]; w[sp >> 2] = pc + 1; pc = v; break;
          case 52: sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = fp; fp = sp; sp -= imm[i]; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); pc += 5; break;
          case 53:
            rv = w[sp >> 2];
            if ((fp - SLO) >>> 0 >= SSZ - 4 || (fp & 3)) throw new Fault('read', fp);
            sp = fp; fp = w[sp >> 2]; pc = w[(sp + 4) >> 2]; sp += 8; break;
          case 54: sp += imm[i]; if ((sp - SLO) >>> 0 > SSZ) throw new Fault('read', sp); sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = rv; pc += 5; break;
          case 55: {
            const k = imm[i], r4 = (k + 3) & ~3; a = w[sp >> 2]; sp += 4;
            if (k < 0 || k > SSZ) throw new Fault('read', a);
            if (a < SLO || a + k > brk) throw new Fault('read', a); sp -= r4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp);
            m.copyWithin(sp, a, a + k); pc += 5; break;
          }
          case 56: {
            const k = imm[i]; a = w[sp >> 2]; v = w[(sp + 4) >> 2];
            if (k < 0) throw new Fault('read', a);
            if (a < SLO || a + k > brk) throw new Fault('read', a); if (v < SLO || v + k > brk || (v + k > tlo && v < dlo)) throw new Fault('write', v); m.copyWithin(v, a, a + k); sp += 4; w[sp >> 2] = v; pc += 5; break;
          }
          case 57: { const k = imm[i]; a = w[sp >> 2]; sp += 4; if (k < 0) throw new Fault('write', a); if (a < SLO || a + k > brk || (a + k > tlo && a < dlo)) throw new Fault('write', a); m.fill(0, a, a + k); pc += 5; break; }
          case 58: this.pc = pc + 5; this.sp = sp; this.fp = fp; this.rv = rv; this.sysno = imm[i]; this.ninstr += n + 1; return SYS;
          case 59: a = w[sp >> 2]; if (a < SLO || a + 8 > brk) throw new Fault('read', a); sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = dv.getInt32(a, true); w[(sp + 4) >> 2] = dv.getInt32(a + 4, true); pc++; break;
          case 60: if (sp > U12) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack underflow pc=' + hex(pc)); } a = w[(sp + 8) >> 2]; if (a < SLO || a + 8 > brk || (a + 8 > tlo && a < dlo)) throw new Fault('write', a); v = w[sp >> 2]; x = w[(sp + 4) >> 2]; dv.setInt32(a, v, true); dv.setInt32(a + 4, x, true); sp += 4; w[sp >> 2] = v; w[(sp + 4) >> 2] = x; pc++; break;
          case 61: sp -= 8; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = w[(sp + 8) >> 2]; w[(sp + 4) >> 2] = w[(sp + 12) >> 2]; pc++; break;
          case 62: sp += 8; pc++; break;
          case 63: case 64: case 65: case 66: case 67: case 68: case 69: case 70: case 71: case 72: {
            if (sp > U16) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack underflow pc=' + hex(pc)); }
            const B = dv.getBigInt64(sp, true), A = dv.getBigInt64(sp + 8, true);
            let r;
            switch (op) {
              case 63: r = A + B; break;
              case 64: r = A - B; break;
              case 65: r = A * B; break;
              case 66: if (B === 0n) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } r = A / B; break;
              case 67: { const ub = BigInt.asUintN(64, B); if (ub === 0n) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } r = BigInt.asUintN(64, A) / ub; break; }
              case 68: if (B === 0n) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } r = A % B; break;
              case 69: { const ub = BigInt.asUintN(64, B); if (ub === 0n) { this.pc = pc; throw new Trap('sys: trap: divide error pc=' + hex(pc)); } r = BigInt.asUintN(64, A) % ub; break; }
              case 70: r = A & B; break;
              case 71: r = A | B; break;
              default: r = A ^ B; break;
            }
            sp += 8; dv.setBigInt64(sp, BigInt.asIntN(64, r), true); pc++; break;
          }
          case 73: case 74: case 75: {
            if (sp > U12) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack underflow pc=' + hex(pc)); }
            const c = BigInt(w[sp >> 2] & 63), A = dv.getBigInt64(sp + 4, true);
            const r = op === 73 ? A << c : op === 74 ? A >> c : BigInt.asUintN(64, A) >> c;
            sp += 4; dv.setBigInt64(sp, BigInt.asIntN(64, r), true); pc++; break;
          }
          case 76: dv.setBigInt64(sp, BigInt.asIntN(64, -dv.getBigInt64(sp, true)), true); pc++; break;
          case 77: w[sp >> 2] = ~w[sp >> 2]; w[(sp + 4) >> 2] = ~w[(sp + 4) >> 2]; pc++; break;
          case 78: v = (w[sp >> 2] | w[(sp + 4) >> 2]) === 0 ? 1 : 0; sp += 4; w[sp >> 2] = v; pc++; break;
          case 79: case 80: case 81: case 82: case 83: case 84: case 85: case 86: case 87: case 88: {
            if (sp > U16) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack underflow pc=' + hex(pc)); }
            const u = op >= 85;
            const B = u ? dv.getBigUint64(sp, true) : dv.getBigInt64(sp, true), A = u ? dv.getBigUint64(sp + 8, true) : dv.getBigInt64(sp + 8, true);
            const k = u ? op - 85 + 81 : op;
            const r = k === 79 ? A === B : k === 80 ? A !== B : k === 81 ? A < B : k === 82 ? A <= B : k === 83 ? A > B : A >= B;
            sp += 12; w[sp >> 2] = r ? 1 : 0; pc++; break;
          }
          case 89: x = w[sp >> 2]; sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = x; w[(sp + 4) >> 2] = x >> 31; pc++; break;
          case 90: x = w[sp >> 2]; sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = x; w[(sp + 4) >> 2] = 0; pc++; break;
          case 91: x = w[sp >> 2]; sp += 4; w[sp >> 2] = x; pc++; break;
          case 92: a = w[sp >> 2]; if (a < SLO || a + 4 > brk) throw new Fault('read', a); sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); dv.setFloat64(sp, dv.getFloat32(a, true), true); pc++; break;
          case 93: { if (sp > U12) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack underflow pc=' + hex(pc)); } const d = dv.getFloat64(sp, true); a = w[(sp + 8) >> 2]; if (a < SLO || a + 4 > brk || (a + 4 > tlo && a < dlo)) throw new Fault('write', a); dv.setFloat32(a, d, true); sp += 4; dv.setFloat64(sp, Math.fround(d), true); pc++; break; }
          case 94: case 95: case 96: case 97: {
            if (sp > U16) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack underflow pc=' + hex(pc)); }
            const B = dv.getFloat64(sp, true), A = dv.getFloat64(sp + 8, true);
            sp += 8; dv.setFloat64(sp, op === 94 ? A + B : op === 95 ? A - B : op === 96 ? A * B : A / B, true); pc++; break;
          }
          case 98: dv.setFloat64(sp, -dv.getFloat64(sp, true), true); pc++; break;
          case 99: dv.setFloat64(sp, Math.fround(dv.getFloat64(sp, true)), true); pc++; break;
          case 100: case 101: case 102: case 103: case 104: case 105: {
            if (sp > U16) { this.pc = pc; this.sp = sp; throw new Trap('sys: trap: stack underflow pc=' + hex(pc)); }
            const B = dv.getFloat64(sp, true), A = dv.getFloat64(sp + 8, true);
            const r = op === 100 ? A === B : op === 101 ? A !== B : op === 102 ? A < B : op === 103 ? A <= B : op === 104 ? A > B : A >= B;
            sp += 12; w[sp >> 2] = r ? 1 : 0; pc++; break;
          }
          case 106: x = w[sp >> 2]; sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); dv.setFloat64(sp, x, true); pc++; break;
          case 107: x = w[sp >> 2] >>> 0; sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); dv.setFloat64(sp, x, true); pc++; break;
          case 108: dv.setFloat64(sp, Number(dv.getBigInt64(sp, true)), true); pc++; break;
          case 109: dv.setFloat64(sp, Number(dv.getBigUint64(sp, true)), true); pc++; break;
          case 110: { const d = dv.getFloat64(sp, true); sp += 4; w[sp >> 2] = J.d2i(d); pc++; break; }
          case 111: { const d = dv.getFloat64(sp, true); sp += 4; w[sp >> 2] = J.d2u(d); pc++; break; }
          case 112: dv.setBigInt64(sp, J.d2v(dv.getFloat64(sp, true)), true); pc++; break;
          case 113: dv.setBigUint64(sp, J.d2uv(dv.getFloat64(sp, true)), true); pc++; break;
          case 114:
            rv = w[sp >> 2]; this.rv2 = w[(sp + 4) >> 2];
            if ((fp - SLO) >>> 0 >= SSZ - 4 || (fp & 3)) throw new Fault('read', fp);
            sp = fp; fp = w[sp >> 2]; pc = w[(sp + 4) >> 2]; sp += 8; break;
          case 115: sp += imm[i]; if ((sp - SLO) >>> 0 > SSZ) throw new Fault('read', sp); sp -= 8; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = rv; w[(sp + 4) >> 2] = this.rv2; pc += 5; break;
          case 117: dv.setFloat64(sp, J.roundbin(dv.getBigInt64(sp, true), 0, true), true); pc++; break;
          case 118: dv.setFloat64(sp, J.roundbin(dv.getBigUint64(sp, true), 0, true), true); pc++; break;
          case 116: {
            this.pc = pc; this.sp = sp; this.fp = fp;
            const r = this.fcall(imm[i]);
            if (typeof r === 'number') { sp -= 4; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); w[sp >> 2] = r; }
            else { sp -= 8; if ((sp - SLO) >>> 0 >= SSZ) throw new Fault('stack', sp); dv.setFloat64(sp, r.d, true); }
            pc += 5; break;
          }
          default: this.pc = pc; this.sp = sp; this.fp = fp; throw new Trap('sys: trap: illegal instruction pc=' + hex(pc));
        }
      }
    } catch (e) {
      this.ninstr += n;
      if (e instanceof Fault) { this.pc = pc; this.sp = sp; this.fp = fp; throw new Trap(e.w === 'stack' ? 'sys: trap: stack overflow pc=' + hex(pc) : 'sys: trap: fault ' + e.w + ' addr=' + hex(e.a) + ' pc=' + hex(pc)); }
      throw e;
    }
    this.pc = pc; this.sp = sp; this.fp = fp; this.rv = rv; this.ninstr += n;
    return YIELD;
  }

  wstep(budget) {
    const R = J.WR, X = J.WX;
    let code, d;
    for (;;) {
      const dv = this.dv;
      dv.setInt32(R.pc, this.pc, true); dv.setInt32(R.sp, this.sp, true); dv.setInt32(R.fp, this.fp, true); dv.setInt32(R.rv, this.rv, true);
      dv.setInt32(R.brk, this.brk, true); dv.setInt32(R.dlo, this.dlo, true); dv.setInt32(R.budget, budget, true); dv.setInt32(R.rv2, this.rv2 | 0, true);
      code = this.wrun(budget);
      d = this.dv;
      this.pc = d.getInt32(R.pc, true); this.sp = d.getInt32(R.sp, true); this.fp = d.getInt32(R.fp, true); this.rv = d.getInt32(R.rv, true); this.rv2 = d.getInt32(R.rv2, true);
      const left = d.getInt32(R.budget, true);
      this.ninstr += Math.max(0, budget - left);
      if (code !== X.FCALL) break;
      const r = this.fcall(d.getInt32(R.sysno, true));
      if (typeof r === 'number') this.push(r); else { this.sp -= 8; if (this.sp < J.NULL) throw new Trap('sys: trap: stack overflow'); this.dv.setFloat64(this.sp, r.d, true); }
      budget = left;
      if (budget <= 0) return YIELD;
    }
    const at = ' pc=' + hex(this.pc);
    switch (code) {
      case X.SYS: this.sysno = d.getInt32(R.sysno, true); return SYS;
      case X.YIELD: return YIELD;
      case X.RFAULT: throw new Trap('sys: trap: fault read addr=' + hex(d.getInt32(R.addr, true)) + at);
      case X.WFAULT: throw new Trap('sys: trap: fault write addr=' + hex(d.getInt32(R.addr, true)) + at);
      case X.STACK: throw new Trap('sys: trap: stack ' + (this.sp < J.NULL || this.sp > J.STKTOP ? 'overflow' : 'underflow') + at);
      case X.DIV: throw new Trap('sys: trap: divide error' + at);
    }
    if (++this.wmiss > 10000) { this.wrun = null; this.wmod = null; this.tier = 'interp'; }
    return this.stepto();
  }
  stepto() {
    const L = this.wmod ? this.wmod.leaders : null;
    for (let k = 0; k < 65536; k++) {
      const r = this.step(1);
      if (r === SYS) return SYS;
      if (L && L.has(this.pc)) return YIELD;
    }
    return YIELD;
  }
  async wstart(m) {
    try {
      const inst = await WebAssembly.instantiate(m.module, { env: { mem: this.wm } });
      this.wmod = m; this.wrun = inst.exports.run; this.wmiss = 0;
    } catch (e) { K.kprint(this.p.text + ': cannot start wasm (' + (e && e.message) + '): interpreting'); this.wmod = null; this.tier = 'interp'; }
  }
  bad() { throw new Trap('sys: bad address in syscall pc=' + hex(this.pc - 5)); }
  arg(k) { const a = this.fp + 8 + 4 * k; if (a < J.NULL || a + 4 > J.STKTOP) this.bad(); return this.dv.getInt32(a, true); }
  span(a, n, write) {
    if (n < 0 || a < J.NULL || a + n > this.brk || (write && a + n > this.tlo && a < this.dlo)) this.bad();
    return this.m.subarray(a, a + n);
  }
  str(a, max) {
    max = max || 8192;
    if (a < J.NULL || a >= this.brk) this.bad();
    const end = Math.min(this.brk, a + max), m = this.m;
    for (let i = a; i < end; i++) if (m[i] === 0) return P9.str(m.subarray(a, i));
    this.bad();
  }
  put(a, n, bytes) {
    const k = Math.min(n, bytes.length);
    this.span(a, k, true).set(bytes.subarray(0, k));
    return k;
  }
  putstr(a, n, s) {
    if (n <= 0) return;
    const b = P9.utf8(s);
    let k = Math.min(n - 1, b.length);
    while (k > 0 && k < b.length && (b[k] & 0xc0) === 0x80) k--;
    const d = this.span(a, k + 1, true);
    d.set(b.subarray(0, k)); d[k] = 0;
  }

  async syscall(n) {
    const p = this.p, A = k => this.arg(k);
    switch (n) {
      case 41: {
        const a = A(0), len = A(1);
        if (len <= 0) return 0;
        const mine = this.str(a, len);
        this.putstr(a, len, p.errstr || '');
        p.errstr = mine;
        return 0;
      }
      case 2: return p.bind(this.str(A(0)), this.str(A(1)), A(2)).then(() => 0);
      case 3: return p.chdir(this.str(A(0))).then(() => 0);
      case 4: return p.close(A(0)).then(() => 0);
      case 5: return p.dup(A(0), A(1));
      case 6: return p.alarm(A(0));
      case 7: return this.exec(this.str(A(0)), A(1));
      case 8: { const a = A(0); await p._flush(); throw new K.Exit(a ? this.str(a, P9.ERRMAX) : ''); }
      case 14: return p.open(this.str(A(0)), A(1));
      case 17: { const ms = A(0); if (ms <= 0) { await P9.macrotask(); return 0; } return p.sleep(ms).then(() => 0); }
      case 19: return this.rfork(A(0));
      case 21: { const a = A(0); this.span(a, 8, true); const [r, w] = await p.pipe(); this.dv.setInt32(a, r, true); this.dv.setInt32(a + 4, w, true); return 0; }
      case 22: return p.create(this.str(A(0)), A(1), A(2) >>> 0);
      case 23: { const a = A(1), len = A(2); this.span(a, Math.max(0, len), true); this.putstr(a, len, await p.fd2path(A(0))); return 0; }
      case 24: return this.setbrk(A(0) >>> 0);
      case 25: return p.remove(this.str(A(0))).then(() => 0);
      case 28: this.handler = A(0); p.notify = this.handler ? note => { this.notes.push(note); return true; } : null; return 0;
      case 29: return this.noted(A(0));
      case 35: { const a = A(0); return p.unmount(a ? this.str(a) : null, this.str(A(1))).then(() => 0); }
      case 39: return p.seek(A(0), this.off64(1), A(3));
      case 42: case 43: {
        const a = A(1), len = A(2);
        this.span(a, Math.max(0, len), true);
        const d = n === 42 ? await p.stat(this.str(A(0))) : await p.fstat(A(0));
        const b = P9.packdir(d);
        if (len < b.length) { if (len >= 2) { this.m[a] = (b.length - 2) & 0xff; this.m[a + 1] = (b.length - 2) >> 8; return 2; } throw err('stat buffer too small'); }
        return this.put(a, len, b);
      }
      case 44: case 45: {
        const len = A(2);
        if (len < 2 || len > 65536) throw err(E.badarg);
        const b = this.span(A(1), len).slice();
        let d;
        try { d = P9.unpackdir(b); } catch (e) { throw err('bad stat'); }
        return (n === 44 ? p.wstat(this.str(A(0)), d) : p.fwstat(A(0), d)).then(() => 0);
      }
      case 46: { const a = A(4); return p.mount(A(0), A(1), this.str(A(2)), A(3), a ? this.str(a) : '').then(() => 0); }
      case 47: {
        const a = A(0), len = A(1);
        this.span(a, Math.max(0, len), true);
        const w = await p.wait();
        const s = w.pid + ' ' + w.time.join(' ') + ' ' + P9.quote(w.msg || '');
        this.putstr(a, len, s);
        return Math.min(Math.max(0, len - 1), P9.utf8(s).length);
      }
      case 50: {
        const a = A(1), len = A(2);
        this.span(a, Math.max(0, len), true);
        const b = await p.pread(A(0), Math.min(Math.max(0, len), 1 << 20), this.off64(3));
        return this.put(a, len, b);
      }
      case 51: {
        const len = A(2);
        const b = this.span(A(1), Math.max(0, len)).slice();
        const r = await p.pwrite(A(0), b, this.off64(3));
        return typeof r === 'number' ? r : b.length;
      }
    }
    throw new Trap('sys: bad sys call number ' + n + ' pc=' + hex(this.pc - 5));
  }
  setbrk(a) {
    if (a < this.bend) a = this.bend;
    if (a > J.MEMMAX) throw err('brk: no more memory (the limit is ' + (J.MEMMAX >> 20) + ' MB)');
    a = (a + 7) & ~7;
    if (a > this.m.length) {
      let size = this.m.length;
      while (size < a + 4096) size *= 2;
      size = Math.min(size, J.MEMMAX + 4096);
      const old = this.m;
      if (this.wm) { this.wm.grow(Math.ceil(size / 65536) - this.wm.buffer.byteLength / 65536); this.setmem(this.wm.buffer); this.brk = a; return 0; }
      this.setmem(this.buf.transfer ? this.buf.transfer(size) : (() => { const nb = new ArrayBuffer(size); new Uint8Array(nb).set(old); return nb; })());
    } else if (a < this.brk) this.m.fill(0, a, this.brk);
    this.brk = a;
    return 0;
  }
  async exec(name, av) {
    const args = [];
    for (let i = 0; ; i++) {
      if (i > 4096) throw err('exec: argument list too long');
      const pa = this.dv.getInt32(this.span(av + 4 * i, 4).byteOffset, true);
      if (!pa) break;
      args.push(this.str(pa));
    }
    await this.p._flush();
    return this.p.exec(name, args);
  }
  async rfork(flags) {
    const p = this.p;
    if (!(flags & P9.RFPROC)) { await p.rfork(flags); return 0; }
    if (flags & P9.RFMEM) throw err('rfork: RFMEM: j processes do not share memory');
    const v = this.clone(null);
    v.push(0);
    if (this.handler) v.handler = this.handler;
    try {
      return await p.rfork(flags, async c => {
        v.p = c; c.text = p.text; c.args = p.args.slice(); c.vm = v;
        if (v.handler) c.notify = note => { v.notes.push(note); return true; };
        return v.run();
      });
    } catch (e) { J.inuse -= v.held || 0; v.held = 0; throw e; }
  }
  push(x) { this.sp -= 4; if (this.sp < J.NULL) throw new Trap('sys: trap: stack overflow'); this.dv.setInt32(this.sp, x, true); }
  deliver(note) {
    const sp0 = this.sp;
    const b = P9.utf8(note).subarray(0, P9.NOTEMAX - 1);
    let sp = (sp0 - b.length - 1) & ~3;
    const sa = sp;
    sp -= 4 * J.UREG.length;
    if (sp < J.NULL + 64 || sp0 > J.STKTOP) throw new Trap('sys: trap: no stack for the note handler');
    this.m.set(b, sa); this.m[sa + b.length] = 0;
    const regs = { pc: this.pc, sp: sp0, fp: this.fp, rv: this.rv, rv2: this.rv2 | 0 };
    J.UREG.forEach((r, k) => this.dv.setInt32(sp + 4 * k, regs[r], true));
    this.sp = sp;
    this.saved = sp;
    this.innote = true;
    this.push(sa); this.push(sp);
    this.push(0);
    this.pc = this.handler;
  }
  noted(v) {
    if (!this.innote) throw err('noted: not in a note handler');
    const u = this.saved;
    this.innote = false; this.saved = null;
    if (v === 0) {
      const r = {};
      J.UREG.forEach((n, k) => { r[n] = this.dv.getInt32(u + 4 * k, true); });
      this.pc = r.pc; this.sp = r.sp; this.fp = r.fp; this.rv = r.rv; this.rv2 = r.rv2;
      return J.RESUMED;
    }
    throw new K.NoteDeath(this.lastnote || 'noted');
  }
  trap(e) {
    const p = this.p;
    if (this.handler && !this.innote) {
      try { this.lastnote = e.msg; this.deliver(e.msg); return; } catch (x) { if (!(x instanceof Trap)) throw x; }
    }
    K.kprint(p.text + ' ' + p.pid + ': ' + e.msg);
    throw new K.NoteDeath(e.msg);
  }
  push8(v) { this.sp -= 8; if (this.sp < J.NULL) throw new Trap('sys: trap: stack overflow'); this.dv.setBigInt64(this.sp, BigInt.asIntN(64, v), true); }
  off64(k) { const a = this.fp + 8 + 4 * k; if (a < J.NULL || a + 8 > J.STKTOP) this.bad(); return Number(this.dv.getBigInt64(a, true)); }
  argd(k) { const a = this.fp + 8 + 4 * k; if (a < J.NULL || a + 8 > J.STKTOP) this.bad(); return this.dv.getFloat64(a, true); }
  fcall(n) {
    const A = k => this.arg(k), D = k => this.argd(k);
    const F = J.FMATH[n];
    if (F) return { d: F.length === 2 ? F(D(0), D(2)) : F(D(0)) };
    switch (n) {
      case 1: {
        const a = A(0), len = A(1);
        if (len <= 0) return 0;
        const s = J.dtoa(D(2), String.fromCharCode(A(4) & 0x7f), A(5), A(6));
        this.putstr(a, len, s);
        return Math.min(len - 1, s.length);
      }
      case 2: {
        const a = A(0), e = A(1);
        const s = this.str(a, 1024);
        const m = /^[ \t\n]*[+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|inf(?:inity)?|nan)/i.exec(s);
        let d = 0, used = 0;
        if (m) {
          const body = m[0].trim().toLowerCase(), neg = body[0] === '-';
          const b2 = body.replace(/^[+-]/, '');
          d = b2.startsWith('inf') ? Infinity : b2 === 'nan' ? NaN : Number(b2);
          if (neg) d = -d;
          used = P9.utf8(m[0]).length;
        }
        if (e) { this.span(e, 4, true); this.dv.setInt32(e, a + used, true); }
        return { d };
      }
      case 24: return { d: J.ldexp(D(0), A(2)) };
      case 25: {
        const d = D(0), ep = A(2);
        let e = 0, f = d;
        if (d !== 0 && isFinite(d)) { e = Math.floor(Math.log2(Math.abs(d))) + 1; f = J.ldexp(d, -e); if (Math.abs(f) >= 1) { f /= 2; e++; } if (Math.abs(f) < 0.5) { f *= 2; e--; } }
        if (ep) { this.span(ep, 4, true); this.dv.setInt32(ep, e, true); }
        return { d: f };
      }
    }
    throw new Trap('sys: trap: bad FCALL ' + n + ' pc=' + hex(this.pc));
  }
  async run() {
    try { return await this.run1(); }
    finally { J.inuse -= this.held || 0; this.held = 0; J.ninstr += this.ninstr; this.ninstr = 0; }
  }
  async run1() {
    const p = this.p;
    p.vm = this;
    if (this.wmod && !this.wrun) await this.wstart(this.wmod);
    let t0 = P9.clock.mono();
    for (;;) {
      if (p.dying) throw p.dying;
      if (p.notes.length || this.notes.length) {
        if (this.handler) { while (p.notes.length) { const n = p.notes.shift(); if (n === 'kill' || n === 'sys: kill') throw new K.NoteDeath(n); this.notes.push(n); } }
        else { const c = p.check(); if (c) await c; }
        if (this.notes.length && !this.innote) { this.lastnote = this.notes.shift(); this.deliver(this.lastnote); }
      }
      let r;
      try { r = this.wrun ? this.wstep(J.SLICEN) : this.step(J.SLICEN); }
      catch (e) { if (e instanceof Trap) { this.trap(e); continue; } throw e; }
      if (r === SYS) {
        const n = this.sysno;
        let res;
        try { res = await this.syscall(n); }
        catch (e) {
          if (e instanceof Trap) { this.trap(e); continue; }
          if (e && e.fatal) throw e;
          if (!(e instanceof P9.P9Error)) throw e;
          p.errstr = P9.errstr(e);
          res = -1;
        }
        if (res !== J.RESUMED) { if (J.SYS64.has(n)) this.push8(BigInt(Math.trunc(res))); else this.push(typeof res === 'number' ? res | 0 : 0); }
      }
      if (this.tier === 'auto' && !this.wmod && !this.wbusy && this.ninstr > J.TIERN) {
        this.wbusy = true;
        J.wmodule(this.m.slice(this.tlo, this.thi), this.tlo, this.syms).then(m => this.wstart(m), e => { this.tier = 'interp'; K.kprint(p.text + ': wasm: ' + (e && e.message) + ': interpreting'); });
      }
      const now = P9.clock.mono();
      if (r === YIELD || now - t0 > J.SLICEMS) {
        p.cpu += now - p.slice;
        await P9.macrotask();
        p.slice = t0 = P9.clock.mono();
      }
    }
  }
  segments() {
    const f = (n, a, b) => n.padEnd(7) + (n === 'Text' ? 'R ' : '  ') + ' ' + (a >>> 0).toString(16).padStart(8, '0') + ' ' + (b >>> 0).toString(16).padStart(8, '0') + '    1\n';
    return f('Stack', J.NULL, J.STKTOP) + f('Text', this.tlo, this.thi) + f('Data', this.dlo, this.dlo + this.h.data) + f('Bss', this.dlo + this.h.data, this.brk);
  }
}
J.RESUMED = { resumed: true };
J.SYS64 = new Set([39]);
J.UREG = ['pc', 'sp', 'fp', 'rv', 'rv2'];
J.d2i = d => d !== d ? 0 : d >= 2147483647 ? 2147483647 : d <= -2147483648 ? -2147483648 : Math.trunc(d) | 0;
J.d2u = d => d !== d || d <= 0 ? 0 : d >= 4294967295 ? -1 : Math.trunc(d) | 0;
J.d2v = d => d !== d ? 0n : d >= 9223372036854775807 ? 9223372036854775807n : d <= -9223372036854775808 ? -9223372036854775808n : BigInt(Math.trunc(d));
J.roundbin = (m, e, single) => {
  const p = single ? 24 : 53, emin = single ? -149 : -1074;
  const neg = m < 0n;
  if (neg) m = -m;
  if (m === 0n) return neg ? -0 : 0;
  const n = m.toString(2).length;
  if (e + n > 1100) return neg ? -Infinity : Infinity;
  if (e + n < emin - 1) return neg ? -0 : 0;
  const lsb = Math.max(e + n - p, emin), sh = lsb - e;
  if (sh > 0) {
    const s = BigInt(sh), rem = m & ((1n << s) - 1n), half = 1n << (s - 1n);
    m >>= s;
    if (rem > half || (rem === half && (m & 1n))) m++;
  } else m <<= BigInt(-sh);
  let r = Number(m) * 2 ** lsb;
  if (single) r = Math.fround(r);
  return neg ? -r : r;
};
J.ldexp = (y, n) => {
  if (n > 1023) { y *= 2 ** 1023; n -= 1023; if (n > 1023) { y *= 2 ** 1023; n -= 1023; if (n > 1023) n = 1023; } }
  else if (n < -1022) { y *= 2 ** -969; n += 969; if (n < -1022) { y *= 2 ** -969; n += 969; if (n < -1022) n = -1022; } }
  return y * 2 ** n;
};
J.d2uv = d => d !== d || d <= 0 ? 0n : d >= 18446744073709551615 ? 18446744073709551615n : BigInt(Math.trunc(d));
J.FMATH = {
  3: Math.sqrt, 4: Math.floor, 5: Math.ceil, 6: Math.trunc, 7: Math.abs, 8: Math.sin, 9: Math.cos, 10: Math.tan,
  11: Math.asin, 12: Math.acos, 13: Math.atan, 14: Math.exp, 15: Math.log, 16: Math.log10, 17: Math.sinh, 18: Math.cosh, 19: Math.tanh,
  20: (x, y) => Math.pow(x, y), 21: (y, x) => Math.atan2(y, x), 22: (x, y) => x % y, 23: (x, y) => Math.hypot(x, y),
};
J.dtoa = function (d, conv, prec, flags) {
  if (d !== d) return 'NaN';
  if (d === Infinity) return '+Inf';
  if (d === -Infinity) return '-Inf';
  if (prec < 0) prec = 6;
  if (prec > 1100) prec = 1100;
  const alt = flags & 1, up = conv === 'E' || conv === 'G';
  const neg = d < 0 || Object.is(d, -0);
  const x = Math.abs(d);
  const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x);
  const hi = b.getUint32(0), lo = b.getUint32(4), ex = (hi >>> 20) & 0x7ff;
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo), e = ex - 1075;
  if (ex === 0) e = -1074; else m |= 1n << 52n;
  const scaled = p => {
    let num = m, den = 1n;
    if (e >= 0) num <<= BigInt(e); else den <<= BigInt(-e);
    if (p >= 0) num *= 10n ** BigInt(p); else den *= 10n ** BigInt(-p);
    const q = num / den, r2 = 2n * (num % den);
    return r2 > den || (r2 === den && (q & 1n)) ? q + 1n : q;
  };
  const fixed = p => {
    let s = scaled(p).toString();
    if (p > 0) { s = s.padStart(p + 1, '0'); s = s.slice(0, s.length - p) + '.' + s.slice(s.length - p); }
    else if (alt) s += '.';
    return s;
  };
  const expo = p => {
    if (x === 0) return { s: '0'.repeat(p + 1), k: 0 };
    let k = Math.floor(Math.log10(x));
    for (let tries = 0; tries < 4; tries++) {
      const q = scaled(p - k), s = q.toString();
      if (s.length > p + 1) { k++; continue; }
      if (s.length < p + 1) { k--; continue; }
      return { s, k };
    }
    const q = scaled(p - k); return { s: q.toString().slice(0, p + 1), k };
  };
  const efmt = (p, r) => {
    const s = r.s.length > 1 || alt ? r.s[0] + '.' + r.s.slice(1) : r.s;
    const k = Math.abs(r.k);
    return (p === 0 && !alt ? r.s[0] : s) + (up ? 'E' : 'e') + (r.k < 0 ? '-' : '+') + (k < 10 ? '0' : '') + k;
  };
  let out;
  if (conv === 'f' || conv === 'F') out = fixed(prec);
  else if (conv === 'e' || conv === 'E') out = efmt(prec, expo(prec));
  else {
    const P = prec === 0 ? 1 : prec, r = expo(P - 1);
    if (r.k >= -4 && r.k < P) out = fixed(P - 1 - r.k);
    else out = efmt(P - 1, r);
    if (!alt) {
      const i = out.search(/[eE]/), mant = i < 0 ? out : out.slice(0, i), tail = i < 0 ? '' : out.slice(i);
      out = (mant.includes('.') ? mant.replace(/0+$/, '').replace(/\.$/, '') : mant) + tail;
    }
  }
  return (neg ? '-' : '') + out;
};
J.VM = VM;

J.syms = function (b) {
  const out = [];
  let o = 0;
  while (o + 6 <= b.length && out.length < 65536) {
    const value = (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0, type = String.fromCharCode(b[o + 4] & 0x7f);
    let e = o + 5;
    while (e < b.length && b[e]) e++;
    out.push({ value, type, name: P9.str(b.subarray(o + 5, e)) });
    o = e + 1;
  }
  return out;
};

J.newmem = size => new WebAssembly.Memory({ initial: Math.ceil(size / 65536), maximum: Math.ceil((J.MEMMAX + 8192) / 65536) + 1 });
J.TIERN = 1 << 21;
J.backend = async function (p) {
  if (!J.wasm || !J.wmodule) return 'interp';
  let want = '';
  try { want = P9.str(await p.readfile('/env/jvm')).replace(/\0+$/, ''); } catch (e) { if (e.fatal) throw e; }
  return want === 'interp' || want === 'wasm' ? want : 'auto';
};
J.exec = async function (p, b, name, argv) {
  const v = new VM(p);
  v.tier = await J.backend(p);
  v.usewasm = v.tier !== 'interp';
  try { v.load(b, argv); } catch (e) { J.inuse -= v.held || 0; throw e; }
  if (v.tier === 'wasm') {
    try { v.wmod = await J.wmodule(v.m.slice(v.tlo, v.thi), v.tlo, v.syms); }
    catch (e) { K.kprint(P9.basename(name) + ': wasm: ' + (e && e.message) + ': interpreting'); v.wmod = null; }
  }
  p.args = argv.slice();
  p.text = P9.basename(name);
  p.vm = v; v.image = b;
  return v.run();
};
})();

window.P9.defman(6, 'j', `
NAME
     j - the j machine: this system's architecture

SYNOPSIS
     objtype=j
     jc file.c; jl file.j; ./j.out

DESCRIPTION
     J is a virtual machine run by the kernel: a stack machine of
     32-bit words, little-endian, with a linear memory of its own
     for each process. Every load and store is checked; nothing
     outside the process's memory can be named. It is the target
     of jc(1) and jl(1). A process's memory:

          0x00000000  0x00001000   unmapped: any access traps
          0x00001000  0x00041000   the stack, growing down
          0x00041000  ...          text, read only
          ...                      data, then bss
          ...         brk          the heap, grown by brk(2),
                                   at most 64 MB in all; all
                                   j processes together, 256 MB

     /proc/n/segment shows these segments as they are.

     Registers: PC; SP, the top of the stack, which holds both
     the frames and the operands of expressions; FP, the frame
     pointer; RV, the value of the last RET. An instruction is
     an opcode byte, followed for some by a 32-bit immediate i:

          0  ILL        trap
          1  CONST i    push i
          2  LADDR i    push FP+i
          3  LDL i      push the word at FP+i
          4  STLP i     pop a word into FP+i
          5  LD1  6 LD1U  7 LD2  8 LD2U  9 LD4
                        replace an address by the byte, half
                        or word there (signed, or U unsigned)
         10  ST1 11 ST2 12 ST4
                        pop v, pop an address, store v there,
                        push v
         13  POP  14 DUP  15 SWAP
         16  ADD SUB MUL DIV DIVU MOD MODU AND OR XOR SHL SHR
             SHRU (to 28): pop b, pop a, push a op b; U is
             unsigned; division by zero traps
         29  NEG COM NOT (to 31)
         32  EQ NE LT LE GT GE LTU LEU GTU GEU (to 41): push 1
             or 0
         42  SX8 ZX8 SX16 ZX16 (to 45): sign or zero extend
         46  ADDI i     add i to the top
         47  JMP i  48 JZ i  49 JNZ i
                        go to this instruction's address plus
                        i (JZ and JNZ pop and test a word)
         50  CALL i     push the return address, go to i
         51  CALLI      the same, to an address popped
         52  ENTER i    push FP, FP=SP, SP-=i
         53  RET        pop RV, SP=FP, pop FP, pop PC
         54  RESULT i   SP+=i (drop the arguments), push RV
         55  ARGN i     pop an address, push the i bytes there
                        (a structure passed by value)
         56  COPY i     pop src, pop dst, copy i bytes, push dst
         57  ZERO i     pop an address, clear i bytes there
         58  SYSCALL i  system call i (below)

     Eight-byte values, a vlong or a double, take two words on
     the stack, the low one at the lower address, so their
     layout there is their layout in memory. A float is a double
     on the stack, rounded to float precision; computing in
     double and rounding gives exactly float arithmetic.

         59  LD8 ST8 DUP8 POP8
         63  ADD8 SUB8 MUL8 DIV8 DIVU8 MOD8 MODU8 AND8 OR8 XOR8
         73  SHL8 SHR8 SHRU8 (the count, a word, on top)
         76  NEG8 COM8 NOT8 (NOT8 leaves a word)
         79  EQ8 NE8 LT8 LE8 GT8 GE8 LTU8 LEU8 GTU8 GEU8: a word
         89  I2V U2V (a word widened, signed or not)  91 V2I
         92  LDF        replace an address by the float there,
                        as a double
         93  STF        pop a double, pop an address, store it
                        as a float, push it rounded
         94  FADD FSUB FMUL FDIV FNEG FROUND (round to float)
        100  FEQ FNE FLT FLE FGT FGE: a word
        106  I2D U2D V2D UV2D D2I D2U D2V D2UV: conversions;
             from double they truncate, and saturate at the
             limits (NaN gives 0)
        114  RET8       RET of an eight-byte value (RV and RV2)
        115  RESULT8 i  RESULT of one
        116  FCALL i    numeric helper i, with the arguments of
                        the function it is in, as SYSCALL:
                        1 dtoa, 2 strtod, 3 sqrt, 4 floor, 5 ceil,
                        7 fabs, 8-19 sin cos tan asin acos atan
                        exp log log10 sinh cosh tanh, 20 pow, 21
                        atan2, 22 fmod, 23 hypot, 24 ldexp, 25
                        frexp. dtoa is correctly rounded (ties to
                        even), strtod too; the others are the
                        browser's.
        117  V2F UV2F   a vlong (or uvlong) to float, rounded once,
                        left as a double

     Calls: the caller pushes the arguments from the last to
     the first, so the first is at the lowest address, each in a
     word or a multiple of words, and CALLs; the callee ENTERs
     with the size of its locals, finds its arguments at FP+8,
     FP+12, ..., and RETs with its value on the stack. A
     function returning a structure takes a hidden first
     argument, where to put it, and returns that address.

     SYSCALL i takes the arguments of the function it is in
     (FP+8 ...), so a system call stub is a function of one
     instruction, as in libc: int open(char*, int) { return
     _sys(OPEN); }. Its value is pushed: -1 for an error, whose
     text errstr(2) gives. The numbers are Plan 9's (sys.h):

          bind 2  chdir 3  close 4  dup 5  alarm 6  exec 7
          exits 8  open 14  sleep 17  rfork 19  pipe 21
          create 22  fd2path 23  brk_ 24  remove 25  notify 28
          noted 29  unmount 35  seek 39  errstr 41  stat 42
          fstat 43  wstat 44  fwstat 45  mount 46  await 47
          pread 50  pwrite 51

     Every pointer argument is checked against the process's
     memory, its whole length; a bad one kills the process with
     sys: bad address in syscall. Offsets are vlongs: pread and
     pwrite take one as their fourth argument, and seek is
     seek(fd, off, type), returning the new offset, eight bytes.

     A file is a Plan 9 a.out: eight big-endian words, magic
     (0x00000d2b, _MAGIC(0, 29)), the sizes of text, data, bss
     and symbols, the entry point, and two zeros; then the
     text, the data, and the symbols, each value[4] (big
     endian) type[1] name and a 0 byte. Exec loads the text at
     0x41000, the data after it, and starts at the entry point
     with argc, argv on the stack.

     The kernel runs a j process for at most 8 ms, or 4 million
     instructions, before giving the browser a turn, whatever
     the process is doing: a loop that never ends does not stop
     the page, and a note kills it. Notes are delivered between
     instructions, to the function given to notify(2): the
     registers are pushed as a Ureg (ureg.h: pc, sp, fp, rv,
     rv2), then the note's text, and the handler is called with
     both; noted(NCONT) loads the registers from the Ureg as it
     then is, noted(NDFLT) kills the process. Traps (a bad
     address, division by zero, an illegal instruction, the
     stack) are notes too, as in Plan 9, with the faulting pc in
     the Ureg. Without a handler, or in it, a note kills the
     process; a trap's text is then the exit status and goes to
     the kernel's messages.

     The kernel runs j two ways: it interprets each instruction,
     or it translates the binary's text into a WebAssembly module
     (once per text: modules are kept by its digest), with the
     same checks; system calls, notes and the end of a slice
     leave the module and enter it again. By default a program
     starts interpreted, and one that runs past two million
     instructions is translated in the background and goes on in
     wasm. $jvm chooses: interp interprets always, wasm
     translates at exec. The interpreter is the definition of
     the machine: a program counter the translation did not
     foresee, as a jump into the middle of an instruction, is
     interpreted until a block begins.

SEE ALSO
     jc(1), jl(1), intro(2), a.out(6)

BUGS
     Rfork with RFMEM is refused: j processes do not share
     memory. The transcendental functions are the browser's and
     may differ from another system's in the last bit.
`);
