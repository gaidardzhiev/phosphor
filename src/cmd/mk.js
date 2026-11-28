// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, err = P9.err;

function words(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /[ \t]/.test(s[i])) i++;
    if (i >= s.length) break;
    let w = '';
    while (i < s.length && !/[ \t]/.test(s[i])) {
      if (s[i] === "'") {
        i++;
        for (;;) {
          if (i >= s.length) throw err('mk: missing closing quote');
          if (s[i] === "'") { if (s[i + 1] === "'") { w += "'"; i += 2; continue; } i++; break; }
          w += s[i++];
        }
      } else w += s[i++];
    }
    out.push(w);
  }
  return out;
}
function patre(pat) {
  const i = pat.search(/[%&]/);
  if (i < 0) return null;
  const pre = pat.slice(0, i), post = pat.slice(i + 1), amp = pat[i] === '&';
  return s => {
    if (!s.startsWith(pre) || !s.endsWith(post) || s.length < pre.length + post.length) return null;
    const stem = s.slice(pre.length, s.length - post.length);
    if (amp && /[\/.]/.test(stem)) return null;
    return stem;
  };
}
const subst = (pat, stem) => pat.replace(/[%&]/, stem);

class Mk {
  constructor(p, o) {
    this.p = p; this.o = o;
    this.vars = new Map();
    this.fixed = new Set();
    this.rules = [];
    this.state = new Map();
    this.out = s => p.write(1, s);
  }
  expand(s, line) {
    return s.replace(/\$(\{([^}]*)\}|[A-Za-z_][A-Za-z_0-9]*)/g, (m, x, br) => {
      if (br === undefined) return (this.vars.get(x) || []).join(' ');
      const sm = /^([A-Za-z_][A-Za-z_0-9]*):(.*)=(.*)$/.exec(br);
      if (sm) {
        const a = this.expand(sm[2], line), c = this.expand(sm[3], line);
        const from = patre(a) || (s => s.endsWith(a) ? s.slice(0, s.length - a.length) : null);
        return (this.vars.get(sm[1]) || []).map(w => { const st = from(w); return st === null ? w : /[%&]/.test(c) ? subst(c, st) : st + c; }).join(' ');
      }
      if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(br)) throw err('mk: bad variable reference ${' + br + '} at line ' + line);
      return (this.vars.get(br) || []).join(' ');
    });
  }
  async parse(text, name) {
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      let l = lines[i];
      const ln = i + 1;
      while (l.endsWith('\\') && i + 1 < lines.length) l = l.slice(0, -1) + ' ' + lines[++i];
      if (/^\s*(#|$)/.test(l)) continue;
      if (/^[ \t]/.test(l)) throw err('mk: ' + name + ':' + ln + ': recipe without a rule');
      l = l.replace(/[ \t]#.*$/, '');
      if (l.startsWith('<|')) { const out = await P9.shellpipe(this.p, this.expand(l.slice(2).trim(), ln), ''); await this.parse(out, l); continue; }
      if (l.startsWith('<')) {
        const f = this.expand(l.slice(1).trim(), ln);
        await this.parse(P9.str(await this.p.readfile(f)), f);
        continue;
      }
      const am = /^([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*)$/.exec(l);
      const colon = l.indexOf(':');
      if (am && (colon < 0 || colon > l.indexOf('='))) {
        if (!this.fixed.has(am[1])) this.vars.set(am[1], words(this.expand(am[2], ln)));
        continue;
      }
      if (colon < 0) throw err('mk: ' + name + ':' + ln + ': expected a rule or an assignment');
      const parts = l.split(':');
      let targets, attrs = '', prereqs;
      if (parts.length >= 3) { targets = parts[0]; attrs = parts[1].trim(); prereqs = parts.slice(2).join(':'); }
      else { targets = parts[0]; prereqs = parts[1]; }
      const recipe = [];
      while (i + 1 < lines.length && (/^[ \t]/.test(lines[i + 1]) || (lines[i + 1] === '' && i + 2 < lines.length && /^[ \t]/.test(lines[i + 2])))) {
        const r = lines[++i];
        recipe.push(r.replace(/^[ \t]/, ''));
      }
      const t = words(this.expand(targets, ln)), pr = words(this.expand(prereqs, ln));
      if (!t.length) throw err('mk: ' + name + ':' + ln + ': rule without a target');
      for (const a of attrs) if (!'VQENP'.includes(a)) throw err('mk: ' + name + ':' + ln + ': unknown attribute ' + a);
      this.rules.push({ targets: t, prereqs: pr, attrs, recipe: recipe.length ? recipe.join('\n') + '\n' : null, meta: t.some(x => /[%&]/.test(x)), line: ln });
    }
  }
  async plan(target, seen) {
    const ex = this.rules.filter(r => !r.meta && r.targets.includes(target));
    if (ex.length) {
      const withrec = ex.filter(r => r.recipe !== null);
      if (withrec.length > 1) throw err('mk: multiple recipes for ' + target);
      const prereqs = [];
      for (const r of ex) for (const x of r.prereqs) if (!prereqs.includes(x)) prereqs.push(x);
      const r = withrec[0] || ex[0];
      if (!withrec.length) { const m = await this.meta(target, seen); if (m) return { rule: m.rule, prereqs: prereqs.concat(m.prereqs.filter(x => !prereqs.includes(x))), stem: m.stem, attrs: ex.map(e => e.attrs).join('') + m.rule.attrs }; }
      return { rule: withrec[0] || null, prereqs, stem: '', attrs: ex.map(e => e.attrs).join('') || r.attrs };
    }
    const m = await this.meta(target, seen);
    return m ? { rule: m.rule, prereqs: m.prereqs, stem: m.stem, attrs: m.rule.attrs } : null;
  }
  async meta(target, seen) {
    for (const r of this.rules) {
      if (!r.meta || r.recipe === null) continue;
      for (const tp of r.targets) {
        const m = patre(tp);
        const stem = m && m(target);
        if (stem === null || stem === undefined || stem === '') continue;
        const prereqs = r.prereqs.map(x => subst(x, stem));
        let ok = true;
        for (const x of prereqs) {
          if (seen.has(x)) { ok = false; break; }
          if (await this.p.exists(x)) continue;
          if (this.rules.some(q => !q.meta && q.targets.includes(x))) continue;
          const s2 = new Set(seen); s2.add(target);
          if (await this.meta(x, s2)) continue;
          ok = false; break;
        }
        if (ok) return { rule: r, prereqs, stem };
      }
    }
    return null;
  }
  async build(target, seen) {
    const st = this.state.get(target);
    if (st) return st;
    if (seen.has(target)) throw err('mk: cycle in graph detected at target ' + target);
    seen = new Set(seen); seen.add(target);
    await this.p.yield();
    const pl = await this.plan(target, seen);
    const d = await this.p.exists(target);
    const virtual = pl && pl.attrs.includes('V');
    if (!pl) {
      if (!d) throw err("mk: don't know how to make '" + target + "'");
      const s = { time: d.mtime, made: false };
      this.state.set(target, s);
      return s;
    }
    let newer = [], made = false, latest = 0;
    for (const x of pl.prereqs) {
      const s = await this.build(x, seen);
      if (s.made) made = true;
      latest = Math.max(latest, s.time);
      if (!d || s.made || s.time > d.mtime || s.virtual) newer.push(x);
    }
    const ood = this.o.a || virtual || !d || made || latest > d.mtime;
    if (this.o.e && ood && !virtual) await this.out('mk: ' + target + ' out of date: ' + (!d ? 'it does not exist' : this.o.a ? '-a' : 'newer ' + newer.join(' ')) + '\n');
    let s;
    if (ood && pl.rule && pl.rule.recipe !== null) {
      await this.run(pl, target, newer);
      const d2 = await this.p.exists(target);
      s = { time: d2 ? d2.mtime : P9.sec(), made: true, virtual };
    } else if (ood && !d && !virtual && !pl.attrs.includes('N')) {
      throw err("mk: don't know how to make '" + target + "' (no recipe)");
    } else s = { time: d ? d.mtime : 0, made: ood && (virtual || made), virtual };
    this.state.set(target, s);
    return s;
  }
  async run(pl, target, newer) {
    const r = pl.rule;
    const env = {
      target: [target], prereq: pl.prereqs, newprereq: newer, stem: pl.stem ? [pl.stem] : [], alltarget: r.targets.map(t => /[%&]/.test(t) ? subst(t, pl.stem) : t),
    };
    if (!pl.attrs.includes('Q')) {
      const show = r.recipe.replace(/\$(\{([A-Za-z_][A-Za-z_0-9]*)\}|[A-Za-z_][A-Za-z_0-9]*)/g, (m, x, br) => {
        const v = br || x;
        return env[v] ? env[v].join(' ') : this.vars.has(v) ? this.vars.get(v).join(' ') : m;
      });
      await this.out(show.replace(/\n$/, '') + '\n');
    }
    if (this.o.n) return;
    const p = this.p;
    await p.flush();
    const vars = this.vars;
    await p.rfork(P9.RFPROC | P9.RFENVG | P9.RFFDG, async cp => {
      cp.text = 'rc';
      for (const [k, v] of vars) await cp.writefile('/env/' + k, v.map(x => x + '\0').join(''));
      for (const [k, v] of Object.entries(env)) await cp.writefile('/env/' + k, v.map(x => x + '\0').join(''));
      await cp.exec('/bin/rc', ['rc', '-e', '-c', r.recipe]);
    });
    const w = await p.wait();
    const status = w && (w.msg !== undefined ? w.msg : w.status);
    if (status && !pl.attrs.includes('E')) {
      const e = err('mk: ' + target + ': exit status=' + status);
      e.mkfail = true;
      throw e;
    }
  }
}

P9.cmd('mk', '[-aenk] [-f mkfile] [var=value ...] [target ...]', async function (p) {
  const { f, args } = P9.arg(p, 'aenkf:');
  const mk = new Mk(p, f);
  const cmdvars = [], targets = [];
  for (const a of args) { const m = /^([A-Za-z_][A-Za-z_0-9]*)=(.*)$/.exec(a); if (m) cmdvars.push([m[1], words(m[2])]); else targets.push(a); }
  const file = f.f || 'mkfile';
  let text;
  try { text = P9.str(await p.readfile(file)); }
  catch (e) { if (e.fatal) throw e; await p.sysfatal('cannot open ' + file + ': ' + P9.errstr(e)); }
  for (const [k, v] of cmdvars) { mk.vars.set(k, v); mk.fixed.add(k); }
  try {
    await mk.parse(text, file);
    if (!targets.length) {
      const first = mk.rules.find(r => !r.meta);
      if (!first) await p.sysfatal('nothing to mk');
      targets.push(first.targets[0]);
    }
    let failed = '';
    for (const t of targets) {
      try {
        const s = await mk.build(t, new Set());
        if (!s.made && !f.n) await p.write(1, "mk: '" + t + "' is up to date\n");
      } catch (e) {
        if (e.fatal) throw e;
        if (!f.k) throw e;
        await p.warn(P9.errstr(e).replace(/^mk: /, '')); failed = 'error';
      }
    }
    return failed;
  } catch (e) {
    if (e.fatal) throw e;
    await p.flush();
    await p.eprint(P9.errstr(e) + '\n');
    return 'error';
  }
}, `
NAME
     mk - maintain related files

SYNOPSIS
     mk [ -aenk ] [ -f mkfile ] [ var=value ... ] [ target ... ]

DESCRIPTION
     Mk brings the targets (default: the first target of the
     mkfile) up to date by running the recipes of the rules in
     mkfile. A target is out of date if it does not exist, if a
     prerequisite is newer, or if a prerequisite was remade.

     A mkfile holds assignments (var=value, words split as rc
     does), includes (<file, and <|cmd for a command's output)
     and rules:

          targets:attributes:prerequisites
                  recipe, indented

     The attributes part is optional. V marks a virtual target,
     one that is not a file; Q does not print the recipe; E
     ignores a recipe's failure; N lets a target without a
     recipe be. A target with % (any string) or & (any string
     without / or .) is a metarule: %.o: %.c makes any .o from
     its .c, if that exists or can be made.

     Variables are expanded in rules as $var, \${var} and
     \${var:a%b=c%d}, which rewrites each word. Recipes are run by
     rc -e with the mkfile's variables in the environment, and
     with target, prereq, newprereq (the out-of-date ones),
     stem and alltarget.

     -n prints the recipes without running them, -a remakes
     everything, -e explains why a target is out of date, -k
     goes on after a failure. Command-line assignments override
     the mkfile's.

EXAMPLES
          OBJ=a.o b.o
          prog: $OBJ
                  cat $prereq >$target
          %.o: %.c
                  sed 's/^/compiled: /' $stem.c >$target
          clean:V:
                  rm -f prog *.o

BUGS
     Recipes run one at a time. Times are those of the files, to
     the second, so a file changed in the same second as its
     target counts as up to date. No regular-expression (R) or
     archive rules.

SEE ALSO
     rc(1)
`);
})();
