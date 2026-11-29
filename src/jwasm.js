// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, J = P9.J, OP = J.OP;

const X = { SYS: 1, YIELD: 2, RFAULT: 3, WFAULT: 4, STACK: 5, DIV: 6, UNKNOWN: 7, FCALL: 8 };
J.WX = X;
const R = { pc: 0, sp: 4, fp: 8, rv: 12, brk: 16, sysno: 20, addr: 24, budget: 28, dlo: 32, rv2: 36 };
J.WR = R;

const leb = (v, out) => { v >>>= 0; do { let b = v & 0x7f; v >>>= 7; if (v) b |= 0x80; out.push(b); } while (v); };
const sleb = (v, out) => { v |= 0; for (;;) { const b = v & 0x7f; v >>= 7; if ((v === 0 && !(b & 0x40)) || (v === -1 && (b & 0x40))) { out.push(b); return; } out.push(b | 0x80); } };
const vec = (items, out) => { leb(items.length, out); for (const x of items) out.push(...x); };
const section = (id, body, out) => { out.push(id); leb(body.length, out); for (const b of body) out.push(b); };

const L = { budget: 0, pc: 1, sp: 2, fp: 3, rv: 4, a: 5, v: 6, x: 7, brk: 8, dlo: 9, rv2: 10, ja: 11, jb: 12, fa: 13, fb: 14 };
const I = {
  block: 0x02, loop: 0x03, if: 0x04, end: 0x0b, br: 0x0c, br_table: 0x0e, return: 0x0f, call: 0x10, drop: 0x1a,
  get: 0x20, set: 0x21, tee: 0x22, load: 0x28, load8s: 0x2c, load8u: 0x2d, load16s: 0x2e, load16u: 0x2f, store: 0x36, store8: 0x3a, store16: 0x3b,
  const: 0x41, eqz: 0x45, eq: 0x46, ne: 0x47, lts: 0x48, ltu: 0x49, gts: 0x4a, gtu: 0x4b, les: 0x4c, leu: 0x4d, ges: 0x4e, geu: 0x4f,
  add: 0x6a, sub: 0x6b, mul: 0x6c, divs: 0x6d, divu: 0x6e, rems: 0x6f, remu: 0x70, and: 0x71, or: 0x72, xor: 0x73, shl: 0x74, shrs: 0x75, shru: 0x76,
  ext8: 0xc0, ext16: 0xc1, void: 0x40,
  i64load: 0x29, f32load: 0x2a, f64load: 0x2b, i64store: 0x37, f32store: 0x38, f64store: 0x39, i64const: 0x42,
  i64eqz: 0x50, i64eq: 0x51, i64ne: 0x52, i64lts: 0x53, i64ltu: 0x54, i64gts: 0x55, i64gtu: 0x56, i64les: 0x57, i64leu: 0x58, i64ges: 0x59, i64geu: 0x5a,
  f64eq: 0x61, f64ne: 0x62, f64lt: 0x63, f64gt: 0x64, f64le: 0x65, f64ge: 0x66,
  i64add: 0x7c, i64sub: 0x7d, i64mul: 0x7e, i64divs: 0x7f, i64divu: 0x80, i64rems: 0x81, i64remu: 0x82, i64and: 0x83, i64or: 0x84, i64xor: 0x85,
  i64shl: 0x86, i64shrs: 0x87, i64shru: 0x88, f64neg: 0x9a, f64add: 0xa0, f64sub: 0xa1, f64mul: 0xa2, f64div: 0xa3,
  wrap: 0xa7, extends: 0xac, extendu: 0xad, f32i64s: 0xb4, f32i64u: 0xb5, f32demote: 0xb6, f64i32s: 0xb7, f64i32u: 0xb8, f64i64s: 0xb9, f64i64u: 0xba, f64promote: 0xbb,
};

function decode(text, base, syms) {
  const n = text.length, ins = [], at = new Map();
  for (let o = 0; o < n;) {
    const op = text[o], wide = op < J.IMM.length && J.IMM[op];
    if (wide && o + 5 > n) break;
    const imm = wide ? (text[o + 1] | text[o + 2] << 8 | text[o + 3] << 16 | text[o + 4] << 24) : 0;
    const k = { addr: base + o, op: op < J.IMM.length ? op : -1, imm, size: wide ? 5 : 1 };
    at.set(k.addr, ins.length); ins.push(k);
    o += k.size;
  }
  const lead = new Set([ins.length ? ins[0].addr : base]);
  for (const s of syms || []) if (s.type === 'T' || s.type === 't') lead.add(s.value);
  for (const k of ins) {
    const next = k.addr + k.size;
    switch (k.op) {
      case OP.JMP: lead.add(k.addr + k.imm); lead.add(next); break;
      case OP.JZ: case OP.JNZ: lead.add(k.addr + k.imm); lead.add(next); break;
      case OP.CALL: lead.add(k.imm); lead.add(next); break;
      case OP.CALLI: case OP.RET: case OP.SYSCALL: lead.add(next); break;
    }
  }
  const leaders = [...lead].filter(a => at.has(a)).sort((a, b) => a - b);
  return { ins, at, leaders };
}

J.wtranslate = function (text, base, syms, dloKnown) {
  const { ins, at, leaders } = decode(text, base, syms);
  const NL = leaders.length;
  if (NL > 30000) throw new Error('text too large to translate');
  const index = new Map(leaders.map((a, k) => [a, k]));
  const c = [];
  const e = (...b) => { for (const x of b) c.push(x); };
  const k32 = v => { c.push(I.const); sleb(v, c); };
  const get = l => e(I.get, l), set = l => e(I.set, l), tee = l => e(I.tee, l);
  const mem = (op) => e(op, 0, 0);
  let depth = 0;
  let cur = 0;
  const brtop = () => { e(I.br); leb(NL - cur + depth, c); };
  const save = (pc) => { if (pc === null) get(L.pc); else k32(pc); get(L.sp); get(L.fp); get(L.rv); get(L.budget); get(L.rv2); e(I.call, 0); };
  const exit = (code, pc) => { save(pc); k32(code); e(I.return); };
  const iff = (body) => { e(I.if, I.void); depth++; body(); depth--; e(I.end); };
  const faultaddr = l => { k32(R.addr); get(l); mem(I.store); };
  const rdcheck = (l, k, pc) => {
    get(l); k32(J.NULL); e(I.ltu);
    get(l); k32(k); e(I.add); get(L.brk); e(I.gtu); e(I.or);
    get(l); k32(k); e(I.add); get(l); e(I.ltu); e(I.or);
    iff(() => { faultaddr(l); exit(X.RFAULT, pc); });
  };
  const wrcheck = (l, k, pc) => {
    get(l); k32(J.NULL); e(I.ltu);
    get(l); k32(k); e(I.add); get(L.brk); e(I.gtu); e(I.or);
    get(l); k32(k); e(I.add); get(l); e(I.ltu); e(I.or);
    get(l); k32(k); e(I.add); k32(J.TEXT); e(I.gtu); get(l); get(L.dlo); e(I.ltu); e(I.and); e(I.or);
    iff(() => { faultaddr(l); exit(X.WFAULT, pc); });
  };
  const guard = (pc) => {
    get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE - 8); e(I.gtu);
    iff(() => exit(X.STACK, pc));
  };
  const spadd = d => { get(L.sp); k32(d); e(I.add); set(L.sp); };
  const pushv = (pc) => {
    spadd(-4);
    get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE); e(I.geu);
    iff(() => exit(X.STACK, pc));
    get(L.sp); get(L.v); mem(I.store);
  };
  const top = () => { get(L.sp); mem(I.load); };
  const settop = (body) => { get(L.sp); body(); mem(I.store); };
  const binop = (pc, ops) => {
    top(); set(L.x); spadd(4);
    settop(() => { top(); get(L.x); e(...ops); });
  };
  const divop = (pc, op, signed) => {
    top(); set(L.x);
    get(L.x); e(I.eqz); iff(() => exit(X.DIV, pc));
    spadd(4);
    if (signed && (op === I.divs)) {
      get(L.x); k32(-1); e(I.eq);
      e(I.if, 0x7f); settopv(() => { k32(0); top(); e(I.sub); }); e(0x05); settopv(() => { top(); get(L.x); e(op); }); e(I.end); e(I.drop);
      return;
    }
    settop(() => { top(); get(L.x); e(op); });
  };
  const settopv = (body) => { get(L.sp); body(); tee(L.v); mem(I.store); get(L.v); };
  const deep = (pc, d) => { get(L.sp); k32(J.STKTOP - d); e(I.gts); iff(() => exit(X.STACK, pc)); };
  const ld64 = off => { get(L.sp); if (off) { k32(off); e(I.add); } mem(I.i64load); };
  const ldf = off => { get(L.sp); if (off) { k32(off); e(I.add); } mem(I.f64load); };
  const grow4 = (pc) => {
    spadd(-4);
    get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE); e(I.geu);
    iff(() => exit(X.STACK, pc));
  };
  const push8 = (pc, body, store) => {
    spadd(-8);
    get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE); e(I.geu);
    iff(() => exit(X.STACK, pc));
    get(L.sp); body(); mem(store);
  };
  const bin64 = (pc, ops, div) => {
    deep(pc, 16);
    ld64(0); set(L.jb); ld64(8); set(L.ja);
    if (div) {
      get(L.jb); e(I.i64eqz); iff(() => exit(X.DIV, pc));
      if (div === 'signed') {
        get(L.jb); e(I.i64const); sleb(-1, c); e(I.i64eq);
        iff(() => { e(I.i64const); sleb(0, c); get(L.ja); e(I.i64sub); set(L.ja); e(I.i64const); sleb(1, c); set(L.jb); });
      }
    }
    spadd(8); get(L.sp); get(L.ja); get(L.jb); e(...ops); mem(I.i64store);
  };
  const cmp64 = (pc, op) => { deep(pc, 16); ld64(0); set(L.jb); ld64(8); set(L.ja); spadd(12); settop(() => { get(L.ja); get(L.jb); e(op); }); };
  const binf = (pc, op) => { deep(pc, 16); ldf(0); set(L.fb); ldf(8); set(L.fa); spadd(8); get(L.sp); get(L.fa); get(L.fb); e(op); mem(I.f64store); };
  const cmpf = (pc, op) => { deep(pc, 16); ldf(0); set(L.fb); ldf(8); set(L.fa); spadd(12); settop(() => { get(L.fa); get(L.fb); e(op); }); };

  for (const [l, off] of [[L.pc, R.pc], [L.sp, R.sp], [L.fp, R.fp], [L.rv, R.rv], [L.brk, R.brk], [L.dlo, R.dlo], [L.rv2, R.rv2]]) { k32(off); mem(I.load); set(l); }
  e(I.loop, I.void);
  get(L.budget); k32(0); e(I.les); iff(() => exit(X.YIELD, null));
  e(I.block, I.void);
  for (let k = NL - 1; k >= 0; k--) e(I.block, I.void);
  get(L.pc); k32(base); e(I.sub);
  e(I.br_table);
  leb(text.length, c);
  for (let o = 0; o < text.length; o++) { const ix = index.get(base + o); leb(ix === undefined ? NL : ix, c); }
  leb(NL, c);
  for (let k = 0; k < NL; k++) {
    e(I.end);
    cur = k; depth = 0;
    const start = leaders[k], end = k + 1 < NL ? leaders[k + 1] : base + text.length + 1;
    let i = at.get(start);
    let n = 0;
    for (let j = i; j < ins.length && ins[j].addr < end; j++) n++;
    get(L.budget); k32(n); e(I.sub); set(L.budget);
    let ended = false;
    for (; i < ins.length && ins[i].addr < end; i++) {
      const s = ins[i], pc = s.addr, imm = s.imm, next = pc + s.size;
      guard(pc);
      switch (s.op) {
        case OP.CONST: k32(imm); set(L.v); pushv(pc); break;
        case OP.LADDR: get(L.fp); k32(imm); e(I.add); set(L.v); pushv(pc); break;
        case OP.LDL: get(L.fp); k32(imm); e(I.add); set(L.a); rdcheck(L.a, 4, pc); get(L.a); mem(I.load); set(L.v); pushv(pc); break;
        case OP.STLP: get(L.fp); k32(imm); e(I.add); set(L.a); wrcheck(L.a, 4, pc); top(); set(L.v); spadd(4); get(L.a); get(L.v); mem(I.store); break;
        case OP.LD1: case OP.LD1U: case OP.LD2: case OP.LD2U: case OP.LD4: {
          const k = s.op === OP.LD4 ? 4 : s.op <= OP.LD1U ? 1 : 2;
          const ld = { [OP.LD1]: I.load8s, [OP.LD1U]: I.load8u, [OP.LD2]: I.load16s, [OP.LD2U]: I.load16u, [OP.LD4]: I.load }[s.op];
          top(); set(L.a); rdcheck(L.a, k, pc); settop(() => { get(L.a); mem(ld); });
          break;
        }
        case OP.ST1: case OP.ST2: case OP.ST4: {
          const k = s.op === OP.ST1 ? 1 : s.op === OP.ST2 ? 2 : 4, st = k === 1 ? I.store8 : k === 2 ? I.store16 : I.store;
          top(); set(L.v); get(L.sp); k32(4); e(I.add); mem(I.load); set(L.a);
          wrcheck(L.a, k, pc); get(L.a); get(L.v); mem(st); spadd(4); settop(() => get(L.v));
          break;
        }
        case OP.POP: spadd(4); break;
        case OP.DUP: top(); set(L.v); pushv(pc); break;
        case OP.SWAP: top(); set(L.v); settop(() => { get(L.sp); k32(4); e(I.add); mem(I.load); }); get(L.sp); k32(4); e(I.add); get(L.v); mem(I.store); break;
        case OP.ADD: binop(pc, [I.add]); break;
        case OP.SUB: binop(pc, [I.sub]); break;
        case OP.MUL: binop(pc, [I.mul]); break;
        case OP.DIV: divop(pc, I.divs, true); break;
        case OP.DIVU: divop(pc, I.divu, false); break;
        case OP.MOD: divop(pc, I.rems, true); break;
        case OP.MODU: divop(pc, I.remu, false); break;
        case OP.AND: binop(pc, [I.and]); break;
        case OP.OR: binop(pc, [I.or]); break;
        case OP.XOR: binop(pc, [I.xor]); break;
        case OP.SHL: binop(pc, [I.shl]); break;
        case OP.SHR: binop(pc, [I.shrs]); break;
        case OP.SHRU: binop(pc, [I.shru]); break;
        case OP.EQ: binop(pc, [I.eq]); break;
        case OP.NE: binop(pc, [I.ne]); break;
        case OP.LT: binop(pc, [I.lts]); break;
        case OP.LE: binop(pc, [I.les]); break;
        case OP.GT: binop(pc, [I.gts]); break;
        case OP.GE: binop(pc, [I.ges]); break;
        case OP.LTU: binop(pc, [I.ltu]); break;
        case OP.LEU: binop(pc, [I.leu]); break;
        case OP.GTU: binop(pc, [I.gtu]); break;
        case OP.GEU: binop(pc, [I.geu]); break;
        case OP.NEG: settop(() => { k32(0); top(); e(I.sub); }); break;
        case OP.COM: settop(() => { top(); k32(-1); e(I.xor); }); break;
        case OP.NOT: settop(() => { top(); e(I.eqz); }); break;
        case OP.SX8: settop(() => { top(); e(I.ext8); }); break;
        case OP.ZX8: settop(() => { top(); k32(0xff); e(I.and); }); break;
        case OP.SX16: settop(() => { top(); e(I.ext16); }); break;
        case OP.ZX16: settop(() => { top(); k32(0xffff); e(I.and); }); break;
        case OP.ADDI: settop(() => { top(); k32(imm); e(I.add); }); break;
        case OP.JMP: k32(pc + imm); set(L.pc); brtop(); ended = true; break;
        case OP.JZ: case OP.JNZ:
          top(); set(L.v); spadd(4);
          get(L.v); if (s.op === OP.JZ) e(I.eqz);
          iff(() => { k32(pc + imm); set(L.pc); brtop(); });
          break;
        case OP.CALL: k32(next); set(L.v); pushv(pc); k32(imm); set(L.pc); brtop(); ended = true; break;
        case OP.CALLI: top(); set(L.pc); settop(() => k32(next)); brtop(); ended = true; break;
        case OP.ENTER:
          get(L.fp); set(L.v); pushv(pc); get(L.sp); set(L.fp); spadd(-imm);
          get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE); e(I.geu); iff(() => exit(X.STACK, pc));
          break;
        case OP.RET:
          top(); set(L.rv);
          get(L.fp); k32(J.NULL); e(I.sub); k32(J.STKSIZE - 4); e(I.geu); get(L.fp); k32(3); e(I.and); e(I.or);
          iff(() => { faultaddr(L.fp); exit(X.RFAULT, pc); });
          get(L.fp); set(L.sp);
          top(); set(L.fp);
          get(L.sp); k32(4); e(I.add); mem(I.load); set(L.pc);
          spadd(8);
          brtop(); ended = true; break;
        case OP.RESULT:
          spadd(imm);
          get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE); e(I.gtu); iff(() => { faultaddr(L.sp); exit(X.RFAULT, pc); });
          get(L.rv); set(L.v); pushv(pc); break;
        case OP.ARGN: {
          const k = imm, r4 = (k + 3) & ~3;
          if (k < 0 || k > J.STKSIZE) { exit(X.UNKNOWN, pc); ended = true; break; }
          top(); set(L.a); spadd(4); rdcheck(L.a, k, pc);
          spadd(-r4);
          get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE); e(I.geu); iff(() => exit(X.STACK, pc));
          get(L.sp); get(L.a); k32(k); e(0xfc); leb(10, c); e(0, 0);
          break;
        }
        case OP.COPY: {
          if (imm < 0) { exit(X.UNKNOWN, pc); ended = true; break; }
          top(); set(L.a); get(L.sp); k32(4); e(I.add); mem(I.load); set(L.v);
          rdcheck(L.a, imm, pc); wrcheck(L.v, imm, pc);
          get(L.v); get(L.a); k32(imm); e(0xfc); leb(10, c); e(0, 0);
          spadd(4); settop(() => get(L.v));
          break;
        }
        case OP.ZERO:
          if (imm < 0) { exit(X.UNKNOWN, pc); ended = true; break; }
          top(); set(L.a); spadd(4); wrcheck(L.a, imm, pc);
          get(L.a); k32(0); k32(imm); e(0xfc); leb(11, c); e(0);
          break;
        case OP.SYSCALL:
          k32(R.sysno); k32(imm); mem(I.store);
          exit(X.SYS, next); ended = true; break;
        case OP.FCALL:
          k32(R.sysno); k32(imm); mem(I.store);
          exit(X.FCALL, next); ended = true; break;
        case OP.LD8: top(); set(L.a); rdcheck(L.a, 8, pc); get(L.a); mem(I.i64load); set(L.ja); grow4(pc); get(L.sp); get(L.ja); mem(I.i64store); break;
        case OP.ST8:
          deep(pc, 12); ld64(0); set(L.ja); get(L.sp); k32(8); e(I.add); mem(I.load); set(L.a);
          wrcheck(L.a, 8, pc); get(L.a); get(L.ja); mem(I.i64store); spadd(4); get(L.sp); get(L.ja); mem(I.i64store);
          break;
        case OP.DUP8: ld64(0); set(L.ja); push8(pc, () => get(L.ja), I.i64store); break;
        case OP.POP8: spadd(8); break;
        case OP.ADD8: bin64(pc, [I.i64add]); break;
        case OP.SUB8: bin64(pc, [I.i64sub]); break;
        case OP.MUL8: bin64(pc, [I.i64mul]); break;
        case OP.DIV8: bin64(pc, [I.i64divs], 'signed'); break;
        case OP.DIVU8: bin64(pc, [I.i64divu], 'unsigned'); break;
        case OP.MOD8: bin64(pc, [I.i64rems], 'rem'); break;
        case OP.MODU8: bin64(pc, [I.i64remu], 'rem'); break;
        case OP.AND8: bin64(pc, [I.i64and]); break;
        case OP.OR8: bin64(pc, [I.i64or]); break;
        case OP.XOR8: bin64(pc, [I.i64xor]); break;
        case OP.SHL8: case OP.SHR8: case OP.SHRU8: {
          const sh = s.op === OP.SHL8 ? I.i64shl : s.op === OP.SHR8 ? I.i64shrs : I.i64shru;
          deep(pc, 12); top(); set(L.x); ld64(4); set(L.ja); spadd(4);
          get(L.sp); get(L.ja); get(L.x); e(I.extendu); e(sh); mem(I.i64store);
          break;
        }
        case OP.NEG8: get(L.sp); e(I.i64const); sleb(0, c); ld64(0); e(I.i64sub); mem(I.i64store); break;
        case OP.COM8: get(L.sp); ld64(0); e(I.i64const); sleb(-1, c); e(I.i64xor); mem(I.i64store); break;
        case OP.NOT8: ld64(0); set(L.ja); spadd(4); settop(() => { get(L.ja); e(I.i64eqz); }); break;
        case OP.EQ8: cmp64(pc, I.i64eq); break;
        case OP.NE8: cmp64(pc, I.i64ne); break;
        case OP.LT8: cmp64(pc, I.i64lts); break;
        case OP.LE8: cmp64(pc, I.i64les); break;
        case OP.GT8: cmp64(pc, I.i64gts); break;
        case OP.GE8: cmp64(pc, I.i64ges); break;
        case OP.LTU8: cmp64(pc, I.i64ltu); break;
        case OP.LEU8: cmp64(pc, I.i64leu); break;
        case OP.GTU8: cmp64(pc, I.i64gtu); break;
        case OP.GEU8: cmp64(pc, I.i64geu); break;
        case OP.I2V: case OP.U2V: top(); set(L.x); grow4(pc); get(L.sp); get(L.x); e(s.op === OP.I2V ? I.extends : I.extendu); mem(I.i64store); break;
        case OP.V2I: top(); set(L.x); spadd(4); settop(() => get(L.x)); break;
        case OP.LDF: top(); set(L.a); rdcheck(L.a, 4, pc); grow4(pc); get(L.sp); get(L.a); mem(I.f32load); e(I.f64promote); mem(I.f64store); break;
        case OP.STF:
          deep(pc, 12); ldf(0); set(L.fa); get(L.sp); k32(8); e(I.add); mem(I.load); set(L.a);
          wrcheck(L.a, 4, pc); get(L.a); get(L.fa); e(I.f32demote); mem(I.f32store);
          spadd(4); get(L.sp); get(L.fa); e(I.f32demote); e(I.f64promote); mem(I.f64store);
          break;
        case OP.FADD: binf(pc, I.f64add); break;
        case OP.FSUB: binf(pc, I.f64sub); break;
        case OP.FMUL: binf(pc, I.f64mul); break;
        case OP.FDIV: binf(pc, I.f64div); break;
        case OP.FNEG: get(L.sp); ldf(0); e(I.f64neg); mem(I.f64store); break;
        case OP.FROUND: get(L.sp); ldf(0); e(I.f32demote); e(I.f64promote); mem(I.f64store); break;
        case OP.FEQ: cmpf(pc, I.f64eq); break;
        case OP.FNE: cmpf(pc, I.f64ne); break;
        case OP.FLT: cmpf(pc, I.f64lt); break;
        case OP.FLE: cmpf(pc, I.f64le); break;
        case OP.FGT: cmpf(pc, I.f64gt); break;
        case OP.FGE: cmpf(pc, I.f64ge); break;
        case OP.I2D: case OP.U2D: top(); set(L.x); grow4(pc); get(L.sp); get(L.x); e(s.op === OP.I2D ? I.f64i32s : I.f64i32u); mem(I.f64store); break;
        case OP.V2D: get(L.sp); ld64(0); e(I.f64i64s); mem(I.f64store); break;
        case OP.UV2D: get(L.sp); ld64(0); e(I.f64i64u); mem(I.f64store); break;
        case OP.V2F: case OP.UV2F: get(L.sp); ld64(0); e(s.op === OP.V2F ? I.f32i64s : I.f32i64u); e(I.f64promote); mem(I.f64store); break;
        case OP.D2I: case OP.D2U: ldf(0); set(L.fa); spadd(4); settop(() => { get(L.fa); e(0xfc); leb(s.op === OP.D2I ? 2 : 3, c); }); break;
        case OP.D2V: case OP.D2UV: get(L.sp); ldf(0); e(0xfc); leb(s.op === OP.D2V ? 6 : 7, c); mem(I.i64store); break;
        case OP.RET8:
          top(); set(L.rv); get(L.sp); k32(4); e(I.add); mem(I.load); set(L.rv2);
          get(L.fp); k32(J.NULL); e(I.sub); k32(J.STKSIZE - 4); e(I.geu); get(L.fp); k32(3); e(I.and); e(I.or);
          iff(() => { faultaddr(L.fp); exit(X.RFAULT, pc); });
          get(L.fp); set(L.sp);
          top(); set(L.fp);
          get(L.sp); k32(4); e(I.add); mem(I.load); set(L.pc);
          spadd(8);
          brtop(); ended = true; break;
        case OP.RESULT8:
          spadd(imm);
          get(L.sp); k32(J.NULL); e(I.sub); k32(J.STKSIZE); e(I.gtu); iff(() => { faultaddr(L.sp); exit(X.RFAULT, pc); });
          get(L.rv2); set(L.v); pushv(pc); get(L.rv); set(L.v); pushv(pc); break;
        default:
          exit(X.UNKNOWN, pc); ended = true; break;
      }
      if (ended) break;
    }
    if (!ended) { k32(end <= base + text.length ? end : base + text.length); set(L.pc); brtop(); }
  }
  e(I.end);
  exit(X.UNKNOWN, null);
  e(I.end);
  k32(X.UNKNOWN);
  e(I.end);

  const sv = [0];
  for (const [k, off] of [[0, R.pc], [1, R.sp], [2, R.fp], [3, R.rv], [4, R.budget], [5, R.rv2]]) { sv.push(I.const); sleb(off, sv); sv.push(I.get, k); sv.push(I.store, 0, 0); }
  sv.push(I.end);
  const loc = [];
  leb(3, loc); leb(10, loc); loc.push(0x7f); leb(2, loc); loc.push(0x7e); leb(2, loc); loc.push(0x7c);
  const run = new Uint8Array(loc.length + c.length);
  run.set(loc); run.set(c, loc.length);

  const out = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  const types = [];
  vec([[0x60, 6, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0], [0x60, 1, 0x7f, 1, 0x7f]], types);
  section(1, types, out);
  const imp = [];
  const name = s => { const b = [...P9.utf8(s)]; const o = []; leb(b.length, o); return o.concat(b); };
  vec([[...name('env'), ...name('mem'), 0x02, 0x00, 0x01]], imp);
  section(2, imp, out);
  section(3, [2, 0, 1], out);
  const exp = [];
  vec([[...name('run'), 0x00, 1]], exp);
  section(7, exp, out);
  const pre = [2];
  leb(sv.length, pre); for (const b of sv) pre.push(b);
  leb(run.length, pre);
  const cs = [10];
  leb(pre.length + run.length, cs);
  for (const b of pre) cs.push(b);
  const head = new Uint8Array(out.concat(cs));
  return { bytes: P9.concat([head, run]), leaders: new Set(leaders) };
};

const cache = J.wcache = new Map();
J.wmodule = async function (text, base, syms) {
  const key = P9.hex(P9.sha256(text));
  if (cache.has(key)) return cache.get(key);
  const t0 = performance.now();
  const tr = J.wtranslate(text, base, syms);
  const t1 = performance.now();
  const m = { module: await WebAssembly.compile(tr.bytes), leaders: tr.leaders };
  J.wlast = { translate: t1 - t0, compile: performance.now() - t1, bytes: tr.bytes.length };
  if (cache.size > 32) cache.delete(cache.keys().next().value);
  cache.set(key, m);
  return m;
};
J.wasm = typeof WebAssembly === 'object' && typeof WebAssembly.compile === 'function';
})();
