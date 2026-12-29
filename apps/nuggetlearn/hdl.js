/* Learning versions of Verilog and VHDL: small event-driven hardware simulators written in JavaScript.
   Verilog: modules, reg/wire/integer with widths, assign, initial/always (#delay, @(posedge clk), @(*)),
   blocking and non-blocking (<=) assignments, if/case/for/while/repeat, module instances (named or by order),
   numbers like 4'b1010 and 8'hFF, {concat}, reductions, $display/$write/$monitor/$time/$finish. Unset values show as x.
   VHDL: entity/architecture, signals and variables (std_logic, std_logic_vector, integer, boolean, unsigned),
   processes (sensitivity lists, wait for / wait until / wait), concurrent assignments with when/else,
   entity instances (port map), if/case/for loops, report and assert, rising_edge, to_string, 'image.
   HDL.verilog(code, stdin) / HDL.vhdl(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function Finish() {}
  function Timeout() {}

  /* ---------- 4-state-ish values: { v: BigInt, w: width, x: unknown } ---------- */
  function V(v, w, x) { w = w || 32; var m = (1n << BigInt(w)) - 1n; return { v: BigInt(v) & m, w: w, x: !!x }; }
  function X(w) { return { v: 0n, w: w || 1, x: true }; }
  function signedOf(a) { if (a.signed && (a.v >> BigInt(a.w - 1)) & 1n) return a.v - (1n << BigInt(a.w)); return a.v; }
  function fmtBin(a, w) { if (a.x) return 'x'.repeat(w || a.w); return a.v.toString(2).padStart(w || a.w, '0'); }

  /* ================= VERILOG ================= */
  function vlex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    var OPS = ['<<<', '>>>', '===', '!==', '<=', '>=', '==', '!=', '&&', '||', '<<', '>>', '~&', '~|', '~^', '^~', '**', '+:', '-:', '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '#', '@'];
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { var e = src.indexOf('*/', i + 2); if (e < 0) e = n; for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 2; continue; }
      if (c === '`') { while (i < n && src[i] !== '\n') i++; continue; } // `timescale etc
      var nm = /^(\d+)?\s*'([sS]?)([bBoOdDhH])\s*([0-9a-fA-FxXzZ_?]+)/.exec(src.slice(i));
      if (nm && (/\d/.test(c) || c === "'")) {
        var w = nm[1] ? +nm[1] : 32, base = { b: 2, o: 8, d: 10, h: 16 }[nm[3].toLowerCase()], digits = nm[4].replace(/_/g, '');
        var hasX = /[xXzZ?]/.test(digits), val = 0n;
        if (!hasX) { for (var k = 0; k < digits.length; k++) val = val * BigInt(base) + BigInt(parseInt(digits[k], 16)); }
        toks.push({ k: 'num', v: V(val, w, hasX), sized: !!nm[1], line: line }); i += nm[0].length; continue;
      }
      if (/[0-9]/.test(c)) { var dm = /^\d[\d_]*(\.\d+)?/.exec(src.slice(i)); toks.push({ k: 'num', v: V(BigInt(dm[0].replace(/_/g, '').split('.')[0]), 32), real: dm[1] ? parseFloat(dm[0]) : null, line: line }); i += dm[0].length; var um = /^\s*(ns|ps|us|ms|s)\b/.exec(src.slice(i)); if (um) i += um[0].length; continue; }
      if (/[A-Za-z_$]/.test(c)) { var w2 = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))[0]; toks.push({ k: 'id', v: w2, line: line }); i += w2.length; continue; }
      if (c === '"') { var s = '', j = i + 1; while (j < n && src[j] !== '"') { if (src[j] === '\\') { var d = src[j + 1]; s += d === 'n' ? '\n' : d === 't' ? '\t' : d; j += 2; continue; } if (src[j] === '\n') throw new PErr('missing " at the end of a string', line); s += src[j++]; } toks.push({ k: 'str', v: s, line: line }); i = j + 1; continue; }
      var op = null; for (var o = 0; o < OPS.length; o++) if (src.startsWith(OPS[o], i)) { op = OPS[o]; break; }
      if (!op) throw new PErr('unexpected character \'' + c + '\'', line);
      toks.push({ k: 'op', v: op, line: line }); i += op.length;
    }
    toks.push({ k: 'eof', line: line });
    return toks;
  }
  function vparse(src) {
    var toks = vlex(src), p = 0;
    function peek(o) { return toks[p + (o || 0)]; }
    function next() { return toks[p++]; }
    function isOp(v, o) { var t = peek(o); return t.k === 'op' && t.v === v; }
    function isId(v, o) { var t = peek(o); return t.k === 'id' && t.v === v; }
    function desc(t) { return t.k === 'eof' ? 'end of file' : '"' + t.v + '"'; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg, t.line); }
    function expect(v) { if (!isOp(v)) err('syntax error: expected "' + v + '" but found ' + desc(peek()) + (v === ';' ? ' (missing ; at the end of the line before?)' : '')); return next(); }
    function expectId(v) { if (!isId(v)) err('syntax error: expected "' + v + '" but found ' + desc(peek())); return next(); }
    var LEVELS = [['||'], ['&&'], ['|', '~|'], ['^', '~^', '^~'], ['&', '~&'], ['==', '!=', '===', '!=='], ['<', '>', '<=', '>='], ['<<', '>>', '<<<', '>>>'], ['+', '-'], ['*', '/', '%'], ['**']];
    var modules = Object.create(null), order = [];
    while (peek().k !== 'eof') {
      if (isId('module')) { var m = module(); modules[m.name] = m; order.push(m.name); continue; }
      err('expected "module" but found ' + desc(peek()));
    }
    return { modules: modules, order: order };
    function range() { if (!isOp('[')) return null; next(); var a = expr(); expect(':'); var b = expr(); expect(']'); return { msb: a, lsb: b }; }
    function module() {
      next(); var name = next().v, ports = [], items = [], params = [];
      if (isOp('#')) { next(); expect('('); while (!isOp(')')) { if (isId('parameter')) next(); var pn = next().v; expect('='); params.push({ name: pn, e: expr() }); if (isOp(',')) next(); } next(); }
      if (isOp('(')) {
        next();
        while (!isOp(')')) {
          if (isId('input') || isId('output') || isId('inout')) {
            var dir = next().v, kind = 'wire', signed = false;
            if (isId('reg') || isId('wire') || isId('logic')) kind = next().v === 'reg' ? 'reg' : 'wire';
            if (isId('signed')) { next(); signed = true; }
            var r = range();
            do { if (isOp(',')) { if (isId('input', 1) || isId('output', 1) || isId('inout', 1)) break; next(); } var pnm = next().v; ports.push(pnm); items.push({ t: 'decl', kind: kind, dir: dir, range: r, names: [{ name: pnm }], signed: signed, line: peek().line }); } while (isOp(',') && !(isId('input', 1) || isId('output', 1) || isId('inout', 1)));
            if (isOp(',')) next();
          } else { ports.push(next().v); if (isOp(',')) next(); }
        }
        next();
      }
      expect(';');
      while (!isId('endmodule')) { if (peek().k === 'eof') err('missing endmodule for module ' + name); items.push(item()); }
      next();
      return { name: name, ports: ports, items: items, params: params };
    }
    function item() {
      var t = peek(), line = t.line;
      if (t.k === 'id') {
        switch (t.v) {
          case 'input': case 'output': case 'inout': case 'reg': case 'wire': case 'integer': case 'logic': case 'real': case 'genvar': {
            var dir = null, kind = t.v;
            if (/^(input|output|inout)$/.test(t.v)) { dir = next().v; kind = 'wire'; if (isId('reg') || isId('wire') || isId('logic')) kind = next().v; } else next();
            if (kind === 'logic') kind = 'reg';
            var signed = false; if (isId('signed')) { next(); signed = true; }
            var r = range(), names = [];
            do { if (isOp(',')) next(); var nm = next().v; var arr = range(); var init = null; if (isOp('=')) { next(); init = expr(); } names.push({ name: nm, arr: arr, init: init }); } while (isOp(','));
            expect(';');
            return { t: 'decl', kind: kind, dir: dir, range: r, names: names, signed: signed || kind === 'integer', line: line };
          }
          case 'parameter': case 'localparam': { next(); range(); var ps = []; do { if (isOp(',')) next(); var pn = next().v; expect('='); ps.push({ name: pn, e: expr() }); } while (isOp(',')); expect(';'); return { t: 'param', ps: ps }; }
          case 'assign': { next(); var as = []; do { if (isOp(',')) next(); var l = lvalue(); expect('='); as.push({ l: l, r: expr() }); } while (isOp(',')); expect(';'); return { t: 'assign', list: as, line: line }; }
          case 'initial': next(); return { t: 'initial', body: stmt(), line: line };
          case 'always': case 'always_ff': case 'always_comb': next(); return { t: 'always', body: stmt(), comb: t.v === 'always_comb', line: line };
          case 'function': { next(); if (isId('automatic')) next(); var fr = range(); if (isId('integer')) next(); var fname = next().v; var fins = []; if (isOp('(')) { next(); while (!isOp(')')) { if (isId('input')) next(); var irr = range(); fins.push({ name: next().v, range: irr }); if (isOp(',')) next(); } next(); } expect(';'); var fbody = []; while (!isId('endfunction')) { if (isId('input')) { next(); var ir = range(); do { if (isOp(',')) next(); fins.push({ name: next().v, range: ir }); } while (isOp(',')); expect(';'); continue; } if (isId('reg') || isId('integer')) { fbody.push(item()); continue; } fbody.push(stmt()); } next(); return { t: 'function', name: fname, range: fr, inputs: fins, body: fbody }; }
          case 'generate': case 'endgenerate': next(); return { t: 'nop' };
        }
        // module instance: name [#(...)] inst ( ... );
        if (peek(1).k === 'id' || isOp('#', 1)) {
          var mod = next().v, pover = null;
          if (isOp('#')) { next(); expect('('); pover = []; while (!isOp(')')) { if (isOp('.')) { next(); var pn2 = next().v; expect('('); pover.push({ name: pn2, e: expr() }); expect(')'); } else pover.push({ e: expr() }); if (isOp(',')) next(); } next(); }
          var insts = [];
          do {
            if (isOp(',')) next();
            var iname = next().v; expect('('); var conns = [];
            while (!isOp(')')) { if (isOp('.')) { next(); var port = next().v; expect('('); var ce = isOp(')') ? null : expr(); expect(')'); conns.push({ port: port, e: ce }); } else conns.push({ e: expr() }); if (isOp(',')) next(); }
            next(); insts.push({ name: iname, conns: conns });
          } while (isOp(','));
          expect(';');
          return { t: 'inst', mod: mod, insts: insts, params: pover, line: line };
        }
      }
      err('syntax error near ' + desc(t));
    }
    function stmt() {
      var t = peek(), line = t.line;
      if (isOp('#')) { next(); var d = primary(); if (isOp(';')) { next(); return { t: 'delay', d: d, s: null, line: line }; } return { t: 'delay', d: d, s: stmt(), line: line }; }
      if (isOp('@')) {
        next(); var evs = null;
        if (isOp('*')) { next(); evs = '*'; }
        else if (isOp('(')) { next(); if (isOp('*')) { next(); evs = '*'; } else { evs = []; do { if (isOp(',') || isId('or')) next(); var edge = null; if (isId('posedge') || isId('negedge')) edge = next().v; evs.push({ edge: edge, e: expr() }); } while (isOp(',') || isId('or')); } expect(')'); }
        else { evs = [{ edge: null, e: primary() }]; }
        if (isOp(';')) { next(); return { t: 'event', evs: evs, s: null, line: line }; }
        return { t: 'event', evs: evs, s: stmt(), line: line };
      }
      if (isOp(';')) { next(); return { t: 'nop' }; }
      if (t.k === 'id') {
        switch (t.v) {
          case 'begin': { next(); if (isOp(':')) { next(); next(); } var b = []; while (!isId('end')) { if (peek().k === 'eof') err('missing end for begin'); if (isId('reg') || isId('integer')) { b.push(item()); continue; } b.push(stmt()); } next(); if (isOp(':')) { next(); next(); } return { t: 'block', body: b, line: line }; }
          case 'if': { next(); expect('('); var c = expr(); expect(')'); var a = stmt(), e = null; if (isId('else')) { next(); e = stmt(); } return { t: 'if', c: c, a: a, b: e, line: line }; }
          case 'case': case 'casez': case 'casex': { next(); expect('('); var sv = expr(); expect(')'); var items = []; while (!isId('endcase')) { if (isId('default')) { next(); if (isOp(':')) next(); items.push({ def: true, s: stmt() }); continue; } var vals = [expr()]; while (isOp(',')) { next(); vals.push(expr()); } expect(':'); items.push({ vals: vals, s: stmt() }); } next(); return { t: 'case', v: sv, items: items, line: line }; }
          case 'for': { next(); expect('('); var init = assignStmt(); expect(';'); var fc = expr(); expect(';'); var step = assignStmt(); expect(')'); return { t: 'for', init: init, c: fc, step: step, body: stmt(), line: line }; }
          case 'while': { next(); expect('('); var wc = expr(); expect(')'); return { t: 'while', c: wc, body: stmt(), line: line }; }
          case 'repeat': { next(); expect('('); var rc = expr(); expect(')'); return { t: 'repeat', c: rc, body: stmt(), line: line }; }
          case 'forever': { next(); return { t: 'forever', body: stmt(), line: line }; }
          case 'wait': { next(); expect('('); var wcond = expr(); expect(')'); var ws = isOp(';') ? (next(), null) : stmt(); return { t: 'wait', c: wcond, s: ws, line: line }; }
        }
        if (/^\$/.test(t.v)) { next(); var args = []; if (isOp('(')) { next(); while (!isOp(')')) { args.push(isOp(',') ? null : expr()); if (isOp(',')) next(); } next(); } expect(';'); return { t: 'sys', name: t.v, args: args, line: line }; }
      }
      var s = assignStmt(); expect(';'); return s;
    }
    function assignStmt() {
      var line = peek().line, l = lvalue();
      if (isOp('<=')) { next(); return { t: 'nba', l: l, r: expr(), line: line }; }
      if (isOp('=')) { next(); var d = null; if (isOp('#')) { next(); d = primary(); } return { t: 'ba', l: l, r: expr(), delay: d, line: line }; }
      if (isOp('+') && isOp('+', 1)) { next(); next(); return { t: 'ba', l: l, r: { t: 'bin', op: '+', a: l, b: { t: 'num', v: V(1, 32) } }, line: line }; }
      err('syntax error: expected = or <= after ' + (l.name || 'this'));
    }
    function lvalue() {
      if (isOp('{')) { next(); var parts = []; while (!isOp('}')) { parts.push(lvalue()); if (isOp(',')) next(); } next(); return { t: 'concat', parts: parts }; }
      var t = next(); if (t.k !== 'id') err('expected a signal name but found ' + desc(t), t);
      var lv = { t: 'id', name: t.v, line: t.line };
      while (isOp('[')) { next(); var a = expr(); if (isOp(':')) { next(); var b = expr(); expect(']'); lv = { t: 'slice', base: lv, msb: a, lsb: b }; } else if (isOp('+:')) { next(); var wd = expr(); expect(']'); lv = { t: 'pslice', base: lv, start: a, width: wd }; } else { expect(']'); lv = { t: 'bit', base: lv, i: a }; } }
      return lv;
    }
    function expr() { var c = binary(0); if (isOp('?')) { next(); var a = expr(); expect(':'); return { t: 'tern', c: c, a: a, b: expr() }; } return c; }
    function binary(lv) { if (lv === LEVELS.length) return unary(); var l = binary(lv + 1); while (peek().k === 'op' && LEVELS[lv].indexOf(peek().v) >= 0) { var op = next().v; l = { t: 'bin', op: op, a: l, b: binary(lv + 1) }; } return l; }
    function unary() { var t = peek(); if (t.k === 'op' && /^(!|~|-|\+|&|\||\^|~&|~\||~\^)$/.test(t.v)) { next(); return { t: 'un', op: t.v, e: unary() }; } return postfixE(primary()); }
    function postfixE(e) {
      while (isOp('[')) { next(); var a = expr(); if (isOp(':')) { next(); var b = expr(); expect(']'); e = { t: 'slice', base: e, msb: a, lsb: b }; } else if (isOp('+:')) { next(); var wd = expr(); expect(']'); e = { t: 'pslice', base: e, start: a, width: wd }; } else { expect(']'); e = { t: 'bit', base: e, i: a }; } }
      return e;
    }
    function primary() {
      var t = next();
      if (t.k === 'num') return { t: 'num', v: t.v, sized: t.sized, real: t.real };
      if (t.k === 'str') return { t: 'str', v: t.v };
      if (t.k === 'id') {
        if (/^\$/.test(t.v)) { var args = []; if (isOp('(')) { next(); while (!isOp(')')) { args.push(expr()); if (isOp(',')) next(); } next(); } return { t: 'sysf', name: t.v, args: args }; }
        if (isOp('(')) { next(); var fa = []; while (!isOp(')')) { fa.push(expr()); if (isOp(',')) next(); } next(); return { t: 'fcall', name: t.v, args: fa, line: t.line }; }
        return { t: 'id', name: t.v, line: t.line };
      }
      if (t.k === 'op' && t.v === '(') { var e = expr(); expect(')'); return e; }
      if (t.k === 'op' && t.v === '{') {
        var first = expr();
        if (isOp('{')) { next(); var inner = [expr()]; while (isOp(',')) { next(); inner.push(expr()); } expect('}'); expect('}'); return { t: 'repl', n: first, parts: inner }; }
        var parts = [first]; while (isOp(',')) { next(); parts.push(expr()); } expect('}'); return { t: 'concat', parts: parts };
      }
      err('syntax error: expected a value but found ' + desc(t), t);
    }
  }

  function verilog(code, stdin) {
    var out = '', curLine = 0, steps = 0;
    function write(s) { out += s; if (out.length > 200000) throw new Timeout(); }
    function tick() { if (++steps > 3e6) throw new Timeout(); }
    var design;
    try { design = vparse(code); } catch (e) { return { out: '', err: e instanceof PErr ? 'main.v:' + e.line + ': ' + e.message : String(e.message || e) }; }
    if (!design.order.length) return { out: '', err: 'There is no module. Write module name; ... endmodule' };
    // top = a module that nobody instantiates (the last one if several)
    var used = Object.create(null);
    design.order.forEach(function (n) { design.modules[n].items.forEach(function (it) { if (it.t === 'inst') used[it.mod] = 1; }); });
    var tops = design.order.filter(function (n) { return !used[n]; });
    var top = tops[tops.length - 1] || design.order[design.order.length - 1];

    var signals = Object.create(null); // full name -> { val, w, isReg, arr, signed, watchers }
    var assigns = [], procs = [], funcs = Object.create(null);
    var time = 0n, nba = [], monitors = [], finished = false;
    function err(msg) { throw new PErr(msg, curLine); }

    function constEval(e, scope) { return evalE(e, scope); }
    function elaborate(modName, prefix, paramOver, parentScope) {
      var mod = design.modules[modName];
      if (!mod) err('unknown module "' + modName + '"');
      var scope = { prefix: prefix, params: Object.create(null), mod: mod, funcs: Object.create(null) };
      mod.params.forEach(function (pp, i) { var ov = paramOver && (paramOver.filter(function (x) { return x.name === pp.name; })[0] || (paramOver[i] && !paramOver[i].name ? paramOver[i] : null)); scope.params[pp.name] = ov ? evalE(ov.e, parentScope) : evalE(pp.e, scope); });
      mod.items.forEach(function (it) {
        curLine = it.line || curLine;
        if (it.t === 'param') it.ps.forEach(function (pp) { if (!(paramOver && paramOver.some(function (x) { return x.name === pp.name; }))) scope.params[pp.name] = evalE(pp.e, scope); });
        if (it.t === 'function') scope.funcs[it.name] = it;
        if (it.t === 'decl') {
          var w = it.kind === 'integer' ? 32 : it.range ? Number(evalE(it.range.msb, scope).v) - Number(evalE(it.range.lsb, scope).v) + 1 : 1;
          var lsb = it.range ? Number(evalE(it.range.lsb, scope).v) : 0;
          it.names.forEach(function (nm) {
            var full = prefix + nm.name;
            var ex = signals[full];
            if (ex) { if (it.range) { ex.w = w; ex.lsb = lsb; ex.val = X(w); } if (it.kind === 'reg') ex.isReg = true; if (it.dir) ex.dir = it.dir; return; }
            var sig = { name: nm.name, w: w, lsb: lsb, isReg: it.kind === 'reg' || it.kind === 'integer', signed: it.signed, val: it.kind === 'wire' && !it.dir ? X(w) : X(w), dir: it.dir, watchers: [] };
            if (nm.arr) { var a0 = Number(evalE(nm.arr.msb, scope).v), a1 = Number(evalE(nm.arr.lsb, scope).v); sig.arr = []; for (var k = 0; k <= Math.abs(a1 - a0); k++) sig.arr.push(X(w)); sig.arrBase = Math.min(a0, a1); }
            signals[full] = sig;
            if (nm.init) sig.val = fit(evalE(nm.init, scope), w);
          });
        }
      });
      mod.items.forEach(function (it) {
        curLine = it.line || curLine;
        if (it.t === 'assign') it.list.forEach(function (a) { assigns.push({ l: a.l, r: a.r, scope: scope }); });
        if (it.t === 'initial') procs.push(mkProc(it.body, scope, false));
        if (it.t === 'always') procs.push(mkProc(it.body, scope, true, it.comb));
        if (it.t === 'inst') it.insts.forEach(function (ins) {
          var child = design.modules[it.mod]; if (!child) err('unknown module "' + it.mod + '" (is it spelled right?)');
          var cprefix = prefix + ins.name + '.';
          var cscope = elaborate(it.mod, cprefix, it.params, scope);
          ins.conns.forEach(function (c, i) {
            var port = c.port || child.ports[i]; if (!port) err('too many connections for ' + it.mod);
            if (child.ports.indexOf(port) < 0) err('module ' + it.mod + ' has no port named ' + port);
            var ps = signals[cprefix + port]; if (!c.e) return;
            if (ps.dir === 'input') assigns.push({ l: { t: 'id', name: port }, r: c.e, scope: cscope, srcScope: scope });
            else assigns.push({ l: c.e, r: { t: 'id', name: port }, scope: scope, srcScope: cscope });
          });
        });
      });
      return scope;
    }
    function sig(name, scope) { var s = signals[scope.prefix + name]; if (!s) { if (scope.params[name] !== undefined) return null; err('Unable to bind wire/reg "' + name + '" (it was never declared)'); } return s; }
    function fit(v, w) { if (v.x) return X(w); var m = (1n << BigInt(w)) - 1n; return { v: v.v & m, w: w, x: false }; }
    function bool(v) { return !v.x && v.v !== 0n; }
    function evalE(e, scope) {
      tick();
      switch (e.t) {
        case 'num': return e.v;
        case 'str': { var bits = 0n; for (var i = 0; i < e.v.length; i++) bits = (bits << 8n) | BigInt(e.v.charCodeAt(i)); var r = V(bits, Math.max(8, e.v.length * 8)); r.str = e.v; return r; }
        case 'id': {
          if (scope.locals && scope.locals[e.name] !== undefined) return scope.locals[e.name];
          if (scope.params[e.name] !== undefined) return scope.params[e.name];
          var s = sig(e.name, scope); var v = s.val; if (s.signed) v = Object.assign({}, v, { signed: true }); return v;
        }
        case 'bit': {
          if (e.base.t === 'id') { var s2 = scope.locals && scope.locals[e.base.name] !== undefined ? null : scope.params[e.base.name] !== undefined ? null : sig(e.base.name, scope); if (s2 && s2.arr) { var ai = evalE(e.i, scope); if (ai.x) return X(s2.w); var ix = Number(ai.v) - s2.arrBase; return ix >= 0 && ix < s2.arr.length ? s2.arr[ix] : X(s2.w); } }
          var b = evalE(e.base, scope), bi = evalE(e.i, scope); if (b.x || bi.x) return X(1);
          var off = Number(bi.v) - (e.base.t === 'id' && sigLsb(e.base.name, scope));
          return V((b.v >> BigInt(Math.max(0, off))) & 1n, 1);
        }
        case 'slice': { var sb = evalE(e.base, scope), hi = Number(evalE(e.msb, scope).v), lo = Number(evalE(e.lsb, scope).v); var l0 = e.base.t === 'id' ? sigLsb(e.base.name, scope) : 0; var w = hi - lo + 1; if (sb.x) return X(w); return V(sb.v >> BigInt(lo - l0), w); }
        case 'pslice': { var pb = evalE(e.base, scope), st = Number(evalE(e.start, scope).v), pw = Number(evalE(e.width, scope).v); if (pb.x) return X(pw); return V(pb.v >> BigInt(st), pw); }
        case 'concat': { var res = 0n, tw = 0, anyX = false; e.parts.forEach(function (pe) { var v2 = evalE(pe, scope); if (v2.x) anyX = true; res = (res << BigInt(v2.w)) | v2.v; tw += v2.w; }); return { v: res, w: tw, x: anyX }; }
        case 'repl': { var n = Number(evalE(e.n, scope).v), one = evalE({ t: 'concat', parts: e.parts }, scope), rr = 0n; for (var k = 0; k < n; k++) rr = (rr << BigInt(one.w)) | one.v; return { v: rr, w: one.w * n, x: one.x }; }
        case 'tern': { var c = evalE(e.c, scope); if (c.x) { var ta = evalE(e.a, scope), tb = evalE(e.b, scope); return ta.v === tb.v && !ta.x && !tb.x ? ta : X(Math.max(ta.w, tb.w)); } return bool(c) ? evalE(e.a, scope) : evalE(e.b, scope); }
        case 'un': {
          var u = evalE(e.e, scope);
          switch (e.op) {
            case '!': return u.x ? X(1) : V(u.v === 0n ? 1 : 0, 1);
            case '~': return u.x ? X(u.w) : V(~u.v, u.w);
            case '-': return u.x ? X(u.w) : V(-u.v, u.w);
            case '+': return u;
            case '&': return u.x ? X(1) : V(u.v === (1n << BigInt(u.w)) - 1n ? 1 : 0, 1);
            case '~&': return u.x ? X(1) : V(u.v === (1n << BigInt(u.w)) - 1n ? 0 : 1, 1);
            case '|': return u.x ? X(1) : V(u.v !== 0n ? 1 : 0, 1);
            case '~|': return u.x ? X(1) : V(u.v !== 0n ? 0 : 1, 1);
            case '^': case '~^': { if (u.x) return X(1); var cnt = 0, t = u.v; while (t) { cnt += Number(t & 1n); t >>= 1n; } return V((cnt % 2) ^ (e.op === '~^' ? 1 : 0), 1); }
          }
          break;
        }
        case 'bin': {
          var a = evalE(e.a, scope), bb = evalE(e.b, scope), W = Math.max(a.w, bb.w);
          if (e.op === '&&') return a.x || bb.x ? (bool(a) === false && !a.x || bool(bb) === false && !bb.x ? V(0, 1) : X(1)) : V(bool(a) && bool(bb) ? 1 : 0, 1);
          if (e.op === '||') return (!a.x && bool(a)) || (!bb.x && bool(bb)) ? V(1, 1) : a.x || bb.x ? X(1) : V(0, 1);
          if (e.op === '===') return V(a.x === bb.x && a.v === bb.v ? 1 : 0, 1);
          if (e.op === '!==') return V(a.x === bb.x && a.v === bb.v ? 0 : 1, 1);
          if (a.x || bb.x) return /^(==|!=|<|>|<=|>=)$/.test(e.op) ? X(1) : X(W);
          var sg = a.signed && bb.signed, x = sg ? signedOf(a) : a.v, y = sg ? signedOf(bb) : bb.v;
          var RW = Math.max(W, 32);
          switch (e.op) {
            case '+': return V(x + y, e.a.t === 'num' && !e.a.sized || e.b.t === 'num' && !e.b.sized ? RW : W + 1);
            case '-': return V(x - y, e.a.t === 'num' && !e.a.sized || e.b.t === 'num' && !e.b.sized ? RW : W);
            case '*': return V(x * y, RW);
            case '/': if (y === 0n) return X(W); return V(x / y, W);
            case '%': if (y === 0n) return X(W); return V(x % y, W);
            case '**': return V(x ** y, RW);
            case '&': return V(x & y, W); case '|': return V(x | y, W); case '^': return V(x ^ y, W); case '~^': case '^~': return V(~(x ^ y), W);
            case '<<': case '<<<': return V(a.v << bb.v, a.w);
            case '>>': return V(a.v >> bb.v, a.w);
            case '>>>': return V(a.signed ? signedOf(a) >> bb.v : a.v >> bb.v, a.w);
            case '==': return V(x === y ? 1 : 0, 1); case '!=': return V(x !== y ? 1 : 0, 1);
            case '<': return V(x < y ? 1 : 0, 1); case '>': return V(x > y ? 1 : 0, 1); case '<=': return V(x <= y ? 1 : 0, 1); case '>=': return V(x >= y ? 1 : 0, 1);
          }
          break;
        }
        case 'sysf': {
          if (e.name === '$time' || e.name === '$stime' || e.name === '$realtime') return V(time, 64);
          if (e.name === '$random' || e.name === '$urandom') return V(BigInt(Math.floor(Math.random() * 4294967296)), 32);
          if (e.name === '$signed') { var sv = evalE(e.args[0], scope); return Object.assign({}, sv, { signed: true }); }
          if (e.name === '$unsigned') { var uv = evalE(e.args[0], scope); return Object.assign({}, uv, { signed: false }); }
          if (e.name === '$clog2') { var cv = evalE(e.args[0], scope).v, l = 0n; while ((1n << l) < cv) l++; return V(l, 32); }
          err('unknown system function ' + e.name);
          break;
        }
        case 'fcall': {
          var f = scope.funcs[e.name]; if (!f) err('unknown function ' + e.name);
          var fw = f.range ? Number(evalE(f.range.msb, scope).v) - Number(evalE(f.range.lsb, scope).v) + 1 : 1;
          var loc = Object.create(null); f.inputs.forEach(function (inp, i) { var iw = inp.range ? Number(evalE(inp.range.msb, scope).v) - Number(evalE(inp.range.lsb, scope).v) + 1 : 1; loc[inp.name] = fit(evalE(e.args[i], scope), iw); });
          loc[e.name] = X(fw);
          var fscope = Object.assign({}, scope, { locals: loc, fn: e.name, fw: fw });
          f.body.forEach(function (st) { if (st.t === 'decl') { st.names.forEach(function (nm) { loc[nm.name] = X(st.kind === 'integer' ? 32 : st.range ? Number(evalE(st.range.msb, scope).v) - Number(evalE(st.range.lsb, scope).v) + 1 : 1); }); return; } runSync(st, fscope); });
          return loc[e.name];
        }
      }
      err('can\'t evaluate this expression');
    }
    function sigLsb(name, scope) { var s = signals[scope.prefix + name]; return s ? s.lsb : 0; }
    // synchronous statements inside functions (no delays)
    function runSync(s, scope) { var g = execStmt(s, { scope: scope }); var r = g.next(); if (!r.done) err('functions can\'t wait or use delays'); }
    function setLv(l, v, scope, proc) {
      if (l.t === 'concat') { var total = l.parts.reduce(function (acc, pp) { return acc + lvWidth(pp, scope); }, 0), shift = total; l.parts.forEach(function (pp) { var w = lvWidth(pp, scope); shift -= w; setLv(pp, v.x ? X(w) : V(v.v >> BigInt(shift), w), scope, proc); }); return; }
      if (scope.locals && l.t === 'id' && scope.locals[l.name] !== undefined) { scope.locals[l.name] = fit(v, scope.locals[l.name].w); return; }
      var baseName = l.t === 'id' ? l.name : l.base.name;
      var s = sig(baseName, scope);
      if (!s) err('can\'t assign to parameter ' + baseName);
      if (proc && !s.isReg && !s.arr) err('"' + baseName + '" is a wire, so it can\'t be set inside initial/always (declare it as reg)');
      if (!proc && s.isReg && s.driven === 'proc') { /* ok in testbench */ }
      var old = s.val, nv;
      if (l.t === 'id') nv = fit(v, s.w);
      else if (l.t === 'bit') {
        var iv = evalE(l.i, scope); if (iv.x) return;
        if (s.arr) { var ix = Number(iv.v) - s.arrBase; if (ix < 0 || ix >= s.arr.length) return; var olda = s.arr[ix]; s.arr[ix] = fit(v, s.w); if (olda.v !== s.arr[ix].v || olda.x !== s.arr[ix].x) changed(s, olda, s.val); return; }
        var off = Number(iv.v) - s.lsb, base = old.x ? 0n : old.v;
        if (v.x) nv = X(s.w); else nv = V((base & ~(1n << BigInt(off))) | ((v.v & 1n) << BigInt(off)), s.w);
      } else {
        var hi = Number(evalE(l.t === 'slice' ? l.msb : l.start, scope).v), lo = l.t === 'slice' ? Number(evalE(l.lsb, scope).v) : hi; if (l.t === 'pslice') hi = lo + Number(evalE(l.width, scope).v) - 1;
        var w = hi - lo + 1, o2 = lo - s.lsb, mask = ((1n << BigInt(w)) - 1n) << BigInt(o2), b2 = old.x ? 0n : old.v;
        nv = v.x ? X(s.w) : V((b2 & ~mask) | ((v.v << BigInt(o2)) & mask), s.w);
      }
      if (nv.v !== old.v || nv.x !== old.x) { s.val = nv; changed(s, old, nv); }
    }
    function lvWidth(l, scope) { if (l.t === 'id') return sig(l.name, scope).w; if (l.t === 'bit') return 1; if (l.t === 'slice') return Number(evalE(l.msb, scope).v) - Number(evalE(l.lsb, scope).v) + 1; if (l.t === 'pslice') return Number(evalE(l.width, scope).v); return 1; }
    var dirty = true;
    function changed(s, old, nv) { dirty = true; s.watchers.slice().forEach(function (w) { w(old, nv); }); }
    function settleAssigns() {
      for (var it = 0; it < 200 && dirty; it++) {
        dirty = false;
        assigns.forEach(function (a) { var v = evalE(a.r, a.srcScope || a.scope); var tgt = a.l; setLv(tgt, v, a.scope, false); });
      }
    }
    // ----- processes as generators -----
    function mkProc(body, scope, forever, comb) { return { body: body, scope: scope, forever: forever, comb: comb, gen: null, wakeAt: null, waiting: null }; }
    function* execStmt(s, proc) {
      tick();
      var scope = proc.scope;
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'nop': return;
        case 'block': for (var i = 0; i < s.body.length; i++) { if (s.body[i].t === 'decl') { s.body[i].names.forEach(function (nm) { var full = scope.prefix + nm.name; if (!signals[full]) signals[full] = { name: nm.name, w: s.body[i].kind === 'integer' ? 32 : 1, lsb: 0, isReg: true, signed: s.body[i].kind === 'integer', val: X(32), watchers: [] }; }); continue; } yield* execStmt(s.body[i], proc); } return;
        case 'ba': { if (s.delay) { var dv = evalE(s.delay, scope); var rv0 = evalE(s.r, scope); yield { delay: dv.v }; setLv(s.l, rv0, scope, true); return; } var rv = evalE(s.r, scope); if (scope.fn && s.l.t === 'id' && s.l.name === scope.fn) { scope.locals[scope.fn] = fit(rv, scope.fw); return; } setLv(s.l, rv, scope, !scope.locals); settleAssigns(); return; }
        case 'nba': { var nv = evalE(s.r, scope); var lcopy = s.l; nba.push(function () { setLv(lcopy, nv, scope, true); }); return; }
        case 'if': { var c = evalE(s.c, scope); if (bool(c)) yield* execStmt(s.a, proc); else if (s.b) yield* execStmt(s.b, proc); return; }
        case 'case': {
          var v = evalE(s.v, scope);
          for (var k = 0; k < s.items.length; k++) {
            var item = s.items[k];
            if (item.def || item.vals.some(function (e) { var cv = evalE(e, scope); return !cv.x && !v.x && cv.v === v.v; })) { yield* execStmt(item.s, proc); return; }
          }
          return;
        }
        case 'for': { yield* execStmt(s.init, proc); var guard = 0; while (bool(evalE(s.c, scope))) { if (++guard > 1e6) throw new Timeout(); yield* execStmt(s.body, proc); yield* execStmt(s.step, proc); } return; }
        case 'while': { var g2 = 0; while (bool(evalE(s.c, scope))) { if (++g2 > 1e6) throw new Timeout(); yield* execStmt(s.body, proc); } return; }
        case 'repeat': { var n = Number(evalE(s.c, scope).v); for (var r = 0; r < n; r++) yield* execStmt(s.body, proc); return; }
        case 'forever': { for (var f = 0; ; f++) { if (f > 1e6) throw new Timeout(); yield* execStmt(s.body, proc); } }
        case 'delay': { var d = evalE(s.d, scope); yield { delay: d.v }; if (s.s) yield* execStmt(s.s, proc); return; }
        case 'event': { yield { evs: s.evs }; if (s.s) yield* execStmt(s.s, proc); return; }
        case 'wait': { while (!bool(evalE(s.c, scope))) yield { evs: '*', waitExpr: s.c }; if (s.s) yield* execStmt(s.s, proc); return; }
        case 'sys': yield* sysTask(s, scope); return;
      }
      err('can\'t run this statement');
    }
    function fmtVal(v, spec, width0) {
      if (v.str !== undefined && spec === 's') return v.str;
      switch (spec) {
        case 'd': { if (v.x) return 'x'; var dv = v.signed ? signedOf(v) : v.v; var s = dv.toString(); if (width0) return s; var maxw = (((1n << BigInt(v.w)) - 1n).toString()).length + (v.signed ? 1 : 0); return s.padStart(maxw); }
        case 'b': return width0 && !v.x ? v.v.toString(2) : fmtBin(v);
        case 'h': case 'x': { if (v.x) return 'x'.repeat(Math.ceil(v.w / 4)); var hs = v.v.toString(16); return width0 ? hs : hs.padStart(Math.ceil(v.w / 4), '0'); }
        case 'o': { if (v.x) return 'x'; return v.v.toString(8); }
        case 's': { var bytes = [], t = v.v; while (t > 0n) { bytes.unshift(String.fromCharCode(Number(t & 255n))); t >>= 8n; } return bytes.join(''); }
        case 't': { var ts = v.v.toString(); return width0 ? ts : ts.padStart(20); }
        case 'c': return String.fromCharCode(Number(v.v & 255n));
      }
      return String(v.v);
    }
    function vformat(args, scope, defaultSpec) {
      if (!args.length) return '';
      var res = '', i = 0;
      while (i < args.length) {
        var a = args[i];
        if (a && a.t === 'str') {
          var ai = i + 1;
          res += a.v.replace(/%(0?)(\d*)([dbhxostcm%])/gi, function (m, zero, width, spec) {
            spec = spec.toLowerCase();
            if (spec === '%') return '%';
            if (spec === 'm') return scope.prefix.replace(/\.$/, '') || top;
            var e = args[ai++]; if (!e) return '';
            var v = evalE(e, scope);
            var s = fmtVal(v, spec, zero === '0' && width === '' || width !== '' );
            if (width !== '') s = zero === '0' ? s.padStart(+width, '0') : s.padStart(+width);
            return s;
          });
          i = ai;
        } else if (a) { res += fmtVal(evalE(a, scope), defaultSpec || 'd', false); i++; }
        else { res += ' '; i++; }
      }
      return res;
    }
    function* sysTask(s, scope) {
      switch (s.name) {
        case '$display': case '$displayb': case '$displayh': write(vformat(s.args, scope, s.name === '$displayb' ? 'b' : s.name === '$displayh' ? 'h' : 'd') + '\n'); return;
        case '$write': write(vformat(s.args, scope)); return;
        case '$strobe': { var sargs = s.args; nba.push(function () { postNba.push(function () { write(vformat(sargs, scope) + '\n'); }); }); return; }
        case '$monitor': monitors = [{ args: s.args, scope: scope, last: null }]; return;
        case '$finish': case '$stop': throw new Finish();
        case '$dumpfile': case '$dumpvars': case '$timeformat': case '$monitoron': case '$monitoroff': return;
        case '$error': case '$fatal': case '$warning': case '$info': write((s.name === '$info' ? 'INFO: ' : s.name === '$warning' ? 'WARNING: ' : 'ERROR: ') + vformat(s.args.filter(function (a, i) { return !(s.name === '$fatal' && i === 0 && a.t === 'num'); }), scope) + '\n'); if (s.name === '$fatal') throw new Finish(); return;
      }
      err('unknown system task ' + s.name);
      yield;
    }
    var postNba = [];
    // ----- scheduler -----
    var queue = []; // { t, proc }
    function schedule(proc, t) { queue.push({ t: t, proc: proc }); }
    function resume(proc) {
      proc.waiting = null;
      for (;;) {
        if (!proc.gen) { proc.gen = execStmt(proc.body, proc); }
        var r = proc.gen.next();
        if (r.done) {
          proc.gen = null;
          if (!proc.forever) return;
          if (++proc.loops > 1e6) throw new Timeout();
          continue;
        }
        var y = r.value;
        if (y.delay !== undefined) { schedule(proc, time + y.delay); if (y.delay === 0n) { } return; }
        if (y.evs) { waitOn(proc, y.evs, y.waitExpr); return; }
      }
    }
    function waitOn(proc, evs, waitExpr) {
      var list;
      if (evs === '*') list = readsOf(waitExpr || proc.body, proc.scope).map(function (s) { return { sig: s, edge: null }; });
      else list = evs.map(function (ev) { var names = readsOf(ev.e, proc.scope); return names.map(function (s) { return { sig: s, edge: ev.edge, expr: ev.e }; }); }).reduce(function (a, b) { return a.concat(b); }, []);
      if (!list.length) { return; }
      var fired = false;
      var handlers = [];
      list.forEach(function (w) {
        var h = function (old, nv) {
          if (fired) return;
          if (w.edge === 'posedge' && !((old.x || (old.v & 1n) === 0n) && !nv.x && (nv.v & 1n) === 1n)) return;
          if (w.edge === 'negedge' && !((old.x || (old.v & 1n) === 1n) && !nv.x && (nv.v & 1n) === 0n)) return;
          fired = true;
          handlers.forEach(function (hh) { var i = hh.sig.watchers.indexOf(hh.fn); if (i >= 0) hh.sig.watchers.splice(i, 1); });
          active.push(proc);
        };
        w.sig.watchers.push(h); handlers.push({ sig: w.sig, fn: h });
      });
      proc.waiting = list;
    }
    function readsOf(node, scope) {
      var set = [];
      (function walk(n) {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (n.t === 'id' && signals[scope.prefix + n.name] && set.indexOf(signals[scope.prefix + n.name]) < 0) set.push(signals[scope.prefix + n.name]);
        if (n.t === 'ba' || n.t === 'nba') { walk(n.r); if (n.l.t !== 'id') walk(n.l.i || n.l.msb); return; }
        for (var k in n) if (k !== 'line' && k !== 't' && n[k] && typeof n[k] === 'object') walk(n[k]);
      })(node);
      return set;
    }
    var active = [];
    var errOut = '';
    try {
      elaborate(top, '', null, null);
      procs.forEach(function (p) { p.loops = 0; });
      settleAssigns();
      // time 0: every process starts
      active = procs.filter(function (p) { return p.forever; }).concat(procs.filter(function (p) { return !p.forever; }));
      var guard = 0;
      for (;;) {
        // run all active, then NBAs, until nothing left in this time step
        while (active.length || nba.length || postNba.length) {
          if (++guard > 2e6) throw new Timeout();
          while (active.length) { var pr = active.shift(); resume(pr); settleAssigns(); }
          if (nba.length) { var todo = nba; nba = []; todo.forEach(function (f) { f(); }); settleAssigns(); continue; }
          if (postNba.length) { var pt = postNba; postNba = []; pt.forEach(function (f) { f(); }); }
        }
        // $monitor at end of time step
        monitors.forEach(function (m) { var s = vformat(m.args, m.scope); var key = m.args.slice(1).map(function (a) { var v = evalE(a, m.scope); return v.x + ':' + v.v; }).join('|'); if (key !== m.last) { m.last = key; write(s + '\n'); } });
        if (!queue.length) break;
        queue.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });
        var nt = queue[0].t;
        if (nt > 1000000000n) break;
        time = nt;
        while (queue.length && queue[0].t === nt) active.push(queue.shift().proc);
      }
    } catch (e) {
      if (e instanceof Finish) { /* $finish */ }
      else if (e instanceof PErr) errOut = 'main.v:' + e.line + ': error: ' + e.message;
      else if (e instanceof Timeout) errOut = 'The simulation ran too long. Is there a clock with no $finish, or a loop that never stops? (Add $finish; at the end of your test.)';
      else errOut = String(e && e.message || e);
    }
    return { out: out, err: errOut };
  }

  /* ================= VHDL ================= */
  function hlex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    var OPS = ['<=', '>=', '/=', ':=', '=>', '**', '&', '+', '-', '*', '/', '<', '>', '=', '(', ')', ';', ':', ',', '.', "'", '|'];
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '-' && src[i + 1] === '-') { while (i < n && src[i] !== '\n') i++; continue; }
      var lastT = toks[toks.length - 1];
      if (c === "'" && src[i + 2] === "'" && (!lastT || lastT.k !== 'id' && !(lastT.k === 'op' && lastT.v === ')') || lastT.k === 'id' && /^(when|else|then|and|or|xor|nand|nor|xnor|not|is|return|report|severity|others|until|after|in|to|downto|of|loop)$/.test(lastT.v))) { toks.push({ k: 'char', v: src[i + 1], line: line }); i += 3; continue; }
      if (c === '"') { var s = '', j = i + 1; while (j < n) { if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j += 2; continue; } break; } if (src[j] === '\n') throw new PErr('missing " at the end of a string', line); s += src[j++]; } toks.push({ k: 'str', v: s, line: line }); i = j + 1; continue; }
      var bm = /^([xXbBoO])"([0-9a-fA-F_]*)"/.exec(src.slice(i));
      if (bm) { var base = bm[1].toLowerCase(), digs = bm[2].replace(/_/g, ''), bits = ''; for (var q = 0; q < digs.length; q++) bits += base === 'b' ? digs[q] : parseInt(digs[q], base === 'x' ? 16 : 8).toString(2).padStart(base === 'x' ? 4 : 3, '0'); toks.push({ k: 'str', v: bits, bitstr: true, line: line }); i += bm[0].length; continue; }
      if (/[0-9]/.test(c)) { var m = /^\d[\d_]*(\.\d+)?/.exec(src.slice(i)); toks.push({ k: 'num', v: parseFloat(m[0].replace(/_/g, '')), line: line }); i += m[0].length; continue; }
      if (/[A-Za-z]/.test(c)) { var w = /^[A-Za-z][\w]*/.exec(src.slice(i))[0]; toks.push({ k: 'id', v: w.toLowerCase(), orig: w, line: line }); i += w.length; continue; }
      var op = null; for (var o = 0; o < OPS.length; o++) if (src.startsWith(OPS[o], i)) { op = OPS[o]; break; }
      if (!op) throw new PErr('unexpected character \'' + c + '\'', line);
      toks.push({ k: 'op', v: op, line: line }); i += op.length;
    }
    toks.push({ k: 'eof', line: line });
    return toks;
  }
  function hparse(src) {
    var toks = hlex(src), p = 0;
    function peek(o) { return toks[p + (o || 0)]; }
    function next() { return toks[p++]; }
    function isOp(v, o) { var t = peek(o); return t.k === 'op' && t.v === v; }
    function isId(v, o) { var t = peek(o); return t.k === 'id' && t.v === v; }
    function desc(t) { return t.k === 'eof' ? 'end of file' : '"' + (t.orig || t.v) + '"'; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg, t.line); }
    function expect(v) { if (!isOp(v)) err('expected "' + v + '" but found ' + desc(peek()) + (v === ';' ? ' (missing ; on the line before?)' : '')); return next(); }
    function expectId(v) { if (!isId(v)) err('expected "' + v + '" but found ' + desc(peek())); return next(); }
    var entities = Object.create(null), archs = [];
    while (peek().k !== 'eof') {
      if (isId('library') || isId('use')) { while (!isOp(';')) next(); next(); continue; }
      if (isId('entity')) { var e = entity(); entities[e.name] = e; continue; }
      if (isId('architecture')) { archs.push(architecture()); continue; }
      err('expected "entity" or "architecture" but found ' + desc(peek()));
    }
    return { entities: entities, archs: archs };
    function typeMark() {
      var t = next(), name = t.v, range = null;
      if (isOp('(')) { next(); var a = expr(); var dir = next().v; var b = expr(); expect(')'); range = { a: a, dir: dir, b: b }; }
      if (isId('range')) { next(); var ra = expr(); var rd = next().v; var rb = expr(); range = { a: ra, dir: rd, b: rb, isRange: true }; }
      return { name: name, range: range };
    }
    function entity() {
      next(); var name = next().v; expectId('is'); var ports = [], generics = [];
      if (isId('generic')) { next(); expect('('); while (!isOp(')')) { var gn = [next().v]; while (isOp(',')) { next(); gn.push(next().v); } expect(':'); var gt = typeMark(); var gd = null; if (isOp(':=')) { next(); gd = expr(); } gn.forEach(function (x) { generics.push({ name: x, type: gt, def: gd }); }); if (isOp(';')) next(); } next(); expect(';'); }
      if (isId('port')) { next(); expect('('); while (!isOp(')')) { var names = [next().v]; while (isOp(',')) { next(); names.push(next().v); } expect(':'); var dir = next().v; var ty = typeMark(); var def = null; if (isOp(':=')) { next(); def = expr(); } names.forEach(function (x) { ports.push({ name: x, dir: dir, type: ty, def: def }); }); if (isOp(';')) next(); } next(); expect(';'); }
      expectId('end'); if (isId('entity')) next(); if (peek().k === 'id') next(); expect(';');
      return { name: name, ports: ports, generics: generics };
    }
    function architecture() {
      next(); var aname = next().v; expectId('of'); var ent = next().v; expectId('is');
      var decls = [], stmts = [];
      while (!isId('begin')) decls.push(decl());
      next();
      while (!isId('end')) stmts.push(concurrent());
      next(); if (isId('architecture')) next(); if (peek().k === 'id') next(); expect(';');
      return { name: aname, entity: ent, decls: decls, stmts: stmts };
    }
    function decl() {
      var t = peek(), line = t.line;
      if (isId('signal') || isId('variable') || isId('constant') || isId('shared')) {
        if (isId('shared')) next();
        var kind = next().v; var names = [next().v]; while (isOp(',')) { next(); names.push(next().v); } expect(':'); var ty = typeMark(); var init = null; if (isOp(':=')) { next(); init = expr(); } expect(';');
        return { t: 'decl', kind: kind, names: names, type: ty, init: init, line: line };
      }
      if (isId('type')) { next(); var tn = next().v; expectId('is'); if (isOp('(')) { next(); var vals = []; while (!isOp(')')) { var vt = next(); vals.push(vt.k === 'char' ? "'" + vt.v + "'" : vt.v); if (isOp(',')) next(); } next(); expect(';'); return { t: 'enum', name: tn, vals: vals }; } while (!isOp(';')) next(); next(); return { t: 'nop' }; }
      if (isId('component')) { while (!(isId('end') && isId('component', 1))) next(); next(); next(); if (peek().k === 'id') next(); expect(';'); return { t: 'nop' }; }
      if (isId('function') || isId('procedure')) err('functions and procedures aren\'t in this learning version of VHDL');
      err('expected a signal or constant declaration but found ' + desc(t));
    }
    function concurrent() {
      var t = peek(), line = t.line, label = null;
      if (t.k === 'id' && isOp(':', 1)) { label = t.v; next(); next(); t = peek(); }
      if (isId('process')) {
        next(); var sens = null;
        if (isOp('(')) { next(); sens = []; while (!isOp(')')) { if (isId('all')) { next(); sens = 'all'; continue; } sens.push(next().v); if (isOp(',')) next(); } next(); }
        if (isId('is')) next();
        var decls = []; while (!isId('begin')) decls.push(decl());
        next(); var body = seqList(['end']); next(); expectId('process'); if (peek().k === 'id') next(); expect(';');
        return { t: 'process', sens: sens, decls: decls, body: body, label: label, line: line };
      }
      if (isId('entity') || label && peek().k === 'id' && (isId('port', 1) || isId('generic', 1))) {
        var ename; if (isId('entity')) { next(); ename = next().v; if (isOp('.')) { next(); ename = next().v; } if (isOp('(')) { next(); next(); expect(')'); } } else ename = next().v;
        var gmap = [], pmap = [];
        if (isId('generic')) { next(); expectId('map'); gmap = assocList(); }
        if (isId('port')) { next(); expectId('map'); pmap = assocList(); }
        expect(';');
        return { t: 'inst', entity: ename, label: label, gmap: gmap, pmap: pmap, line: line };
      }
      if (label && peek().k === 'id' && isId('component')) { next(); return concurrent(); }
      // concurrent signal assignment: y <= a and b;  y <= '1' when s = '1' else '0';
      var target = name();
      expect('<=');
      var waves = [];
      for (;;) { var v = expr(); var after = null; if (isId('after')) { next(); after = expr(); } if (isId('when')) { next(); var c = expr(); waves.push({ v: v, c: c, after: after }); expectId('else'); continue; } waves.push({ v: v, c: null, after: after }); break; }
      expect(';');
      return { t: 'cassign', target: target, waves: waves, line: line };
    }
    function assocList() { expect('('); var list = []; while (!isOp(')')) { var e = expr(); if (isOp('=>')) { next(); var a = isId('open') ? (next(), null) : expr(); list.push({ formal: e.name, actual: a }); } else list.push({ actual: e }); if (isOp(',')) next(); } next(); return list; }
    function seqList(enders) { var b = []; while (!enders.some(function (w) { return isId(w); })) { if (peek().k === 'eof') err('missing end'); b.push(seq()); } return b; }
    function seq() {
      var t = peek(), line = t.line;
      if (t.k === 'id' && isOp(':', 1) && (isId('for', 2) || isId('while', 2) || isId('loop', 2))) { next(); next(); t = peek(); }
      if (t.k === 'id') {
        switch (t.v) {
          case 'wait': {
            next();
            if (isOp(';')) { next(); return { t: 'waitforever', line: line }; }
            if (isId('for')) { next(); var d = expr(); expect(';'); return { t: 'waitfor', d: d, line: line }; }
            if (isId('until')) { next(); var c = expr(); var tmo = null; if (isId('for')) { next(); tmo = expr(); } expect(';'); return { t: 'waituntil', c: c, line: line }; }
            if (isId('on')) { next(); var sl = [next().v]; while (isOp(',')) { next(); sl.push(next().v); } expect(';'); return { t: 'waiton', sigs: sl, line: line }; }
            err('expected for, until, on or ; after wait');
            break;
          }
          case 'report': { next(); var m = expr(); var sev = 'note'; if (isId('severity')) { next(); sev = next().v; } expect(';'); return { t: 'report', m: m, sev: sev, line: line }; }
          case 'assert': { next(); var ac = expr(); var am = null, asev = 'error'; if (isId('report')) { next(); am = expr(); } if (isId('severity')) { next(); asev = next().v; } expect(';'); return { t: 'assert', c: ac, m: am, sev: asev, line: line }; }
          case 'if': { next(); var clauses = [], els = null; var ic = expr(); expectId('then'); clauses.push({ c: ic, body: seqList(['elsif', 'else', 'end']) }); while (isId('elsif')) { next(); var ec = expr(); expectId('then'); clauses.push({ c: ec, body: seqList(['elsif', 'else', 'end']) }); } if (isId('else')) { next(); els = seqList(['end']); } expectId('end'); expectId('if'); expect(';'); return { t: 'if', clauses: clauses, els: els, line: line }; }
          case 'case': { next(); var cv = expr(); expectId('is'); var whens = []; while (isId('when')) { next(); var choices = []; do { if (isOp('|')) next(); if (isId('others')) { next(); choices = 'others'; } else choices.push(expr()); } while (isOp('|')); expect('=>'); whens.push({ choices: choices, body: seqList(['when', 'end']) }); } expectId('end'); expectId('case'); expect(';'); return { t: 'case', v: cv, whens: whens, line: line }; }
          case 'for': { next(); var vn = next().v; expectId('in'); var a = expr(); var dir = next().v; var b = expr(); expectId('loop'); var fb = seqList(['end']); next(); expectId('loop'); if (peek().k === 'id') next(); expect(';'); return { t: 'for', v: vn, a: a, dir: dir, b: b, body: fb, line: line }; }
          case 'while': { next(); var wc = expr(); expectId('loop'); var wb = seqList(['end']); next(); expectId('loop'); if (peek().k === 'id') next(); expect(';'); return { t: 'while', c: wc, body: wb, line: line }; }
          case 'loop': { next(); var lb = seqList(['end']); next(); expectId('loop'); if (peek().k === 'id') next(); expect(';'); return { t: 'loop', body: lb, line: line }; }
          case 'exit': { next(); var xc = null; if (peek().k === 'id' && !isId('when')) next(); if (isId('when')) { next(); xc = expr(); } expect(';'); return { t: 'exit', c: xc, line: line }; }
          case 'next': { next(); expect(';'); return { t: 'next', line: line }; }
          case 'null': next(); expect(';'); return { t: 'nop' };
        }
      }
      var target = name();
      if (isOp(':=')) { next(); var v = expr(); expect(';'); return { t: 'varassign', target: target, v: v, line: line }; }
      if (isOp('<=')) { next(); var sv = expr(); var after = null; if (isId('after')) { next(); after = expr(); } expect(';'); return { t: 'sigassign', target: target, v: sv, after: after, line: line }; }
      err('expected := or <= after ' + desc(t));
    }
    function name() {
      var t = next(); if (t.k !== 'id') err('expected a name but found ' + desc(t), t);
      var n = { t: 'name', name: t.v, orig: t.orig, line: t.line };
      while (isOp('(')) { next(); var a = expr(); if (isOp(',')) { var fargs = [a]; while (isOp(',')) { next(); fargs.push(expr()); } expect(')'); n = { t: 'fcall', name: n.name, args: fargs }; continue; } if (isId('downto') || isId('to')) { var dir = next().v; var b = expr(); expect(')'); n = { t: 'slice', base: n, a: a, dir: dir, b: b }; } else { expect(')'); n = { t: 'index', base: n, i: a }; } }
      return n;
    }
    function expr() { return logical(); }
    function logical() { var l = relation(); while (peek().k === 'id' && /^(and|or|xor|nand|nor|xnor)$/.test(peek().v)) { var op = next().v; l = { t: 'bin', op: op, a: l, b: relation() }; } return l; }
    function relation() { var l = shift(); if (peek().k === 'op' && /^(=|\/=|<|<=|>|>=)$/.test(peek().v)) { var op = next().v; return { t: 'bin', op: op, a: l, b: shift() }; } return l; }
    function shift() { var l = adding(); while (peek().k === 'id' && /^(sll|srl|sla|sra|rol|ror)$/.test(peek().v)) { var op = next().v; l = { t: 'bin', op: op, a: l, b: adding() }; } return l; }
    function adding() { var l = term(); while (isOp('+') || isOp('-') || isOp('&')) { var op = next().v; l = { t: 'bin', op: op, a: l, b: term() }; } return l; }
    function term() { var l = factor(); while (isOp('*') || isOp('/') || isId('mod') || isId('rem')) { var op = next().v; l = { t: 'bin', op: op, a: l, b: factor() }; } return l; }
    function factor() { if (isId('not')) { next(); return { t: 'not', e: factor() }; } if (isOp('-')) { next(); return { t: 'neg', e: factor() }; } if (isId('abs')) { next(); return { t: 'abs', e: factor() }; } var b = primary(); if (isOp('**')) { next(); return { t: 'bin', op: '**', a: b, b: primary() }; } return b; }
    function primary() {
      var t = peek();
      if (t.k === 'num') { next(); var unit = null; if (peek().k === 'id' && /^(fs|ps|ns|us|ms|sec|s|min|hr)$/.test(peek().v)) unit = next().v; return { t: 'num', v: t.v, unit: unit }; }
      if (t.k === 'char') { next(); return { t: 'bit', v: t.v }; }
      if (t.k === 'str') { next(); return { t: 'str', v: t.v, bitstr: t.bitstr }; }
      if (isOp('(')) {
        next();
        if (isId('others')) { next(); expect('=>'); var ov = expr(); expect(')'); return { t: 'others', v: ov }; }
        var e = expr();
        if (isOp(',')) { var items = [e]; while (isOp(',')) { next(); items.push(expr()); } expect(')'); return { t: 'agg', items: items }; }
        expect(')'); return e;
      }
      if (t.k === 'id') {
        var n = name();
        if (isOp("'")) { next(); var attr = next().v; if (isOp('(')) { next(); var aa = expr(); expect(')'); return { t: 'attr', base: n, attr: attr, arg: aa }; } return { t: 'attr', base: n, attr: attr }; }
        return n;
      }
      err('expected a value but found ' + desc(t));
    }
  }

  function vhdl(code, stdin) {
    var out = '', curLine = 0, steps = 0;
    function write(s) { out += s; if (out.length > 200000) throw new Timeout(); }
    function tick() { if (++steps > 3e6) throw new Timeout(); }
    function err(msg) { throw new PErr(msg, curLine); }
    var d;
    try { d = hparse(code); } catch (e) { return { out: '', err: e instanceof PErr ? 'main.vhd:' + e.line + ': error: ' + e.message : String(e.message || e) }; }
    if (!d.archs.length) return { out: '', err: 'There is no architecture. Write entity ... and architecture ... of ... is begin ... end;' };
    var used = Object.create(null); d.archs.forEach(function (a) { a.stmts.forEach(function (s) { if (s.t === 'inst') used[s.entity] = 1; }); });
    var topArch = d.archs.filter(function (a) { return !used[a.entity]; }).pop() || d.archs[d.archs.length - 1];
    var archOf = Object.create(null); d.archs.forEach(function (a) { archOf[a.entity] = a; });
    var enums = Object.create(null);
    var signals = [], procs = [], time = 0, pending = [], queue = [];
    // values: std_logic -> '0','1','U','X','Z'; vectors -> string of bits (msb first) with .vec; integers -> number; booleans -> boolean; enum -> string
    function bitsFromInt(n, w) { var s = ''; var v = BigInt.asUintN(w, BigInt(Math.trunc(n))); for (var i = w - 1; i >= 0; i--) s += (v >> BigInt(i)) & 1n ? '1' : '0'; return s; }
    function intFromBits(s, signed) { if (/[^01]/.test(s)) return NaN; var v = BigInt('0b' + (s || '0')); if (signed && s[0] === '1') v -= 1n << BigInt(s.length); return Number(v); }
    function width(type, scope) { if (!type.range) return 1; var a = num(ev(type.range.a, scope)), b = num(ev(type.range.b, scope)); return Math.abs(a - b) + 1; }
    function defaultFor(type, scope) {
      var n = type.name;
      if (n === 'std_logic' || n === 'std_ulogic') return 'U';
      if (n === 'bit') return '0';
      if (/^(std_logic_vector|std_ulogic_vector|unsigned|signed|bit_vector)$/.test(n)) { var w = width(type, scope); var s = (n === 'bit_vector' ? '0' : 'U').repeat(w); return mkVec(s, n, type, scope); }
      if (n === 'integer' || n === 'natural' || n === 'positive') return type.range ? num(ev(type.range.a, scope)) : n === 'positive' ? 1 : n === 'natural' ? 0 : -2147483648;
      if (n === 'boolean') return false;
      if (n === 'time') return 0;
      if (enums[n]) return enums[n].vals[0];
      if (n === 'character') return 'NUL';
      if (n === 'string') return '';
      err('unknown type ' + n);
    }
    function mkVec(s, kind, type, scope) { var v = new String(s); v.vec = kind; if (type && type.range) { v.left = num(ev(type.range.a, scope)); v.dir = type.range.dir; } else { v.left = s.length - 1; v.dir = 'downto'; } return v; }
    function num(v) { if (typeof v === 'number') return v; if (v && v.vec) { var n = intFromBits(String(v), v.vec === 'signed'); if (isNaN(n)) err('can\'t turn "' + v + '" into a number (it has U or X bits)'); return n; } if (typeof v === 'boolean') err('expected a number but got a boolean'); err('expected a number but got \'' + v + '\''); }
    function isTrue(v) { if (typeof v === 'boolean') return v; if (v === '1') return true; if (v === '0') return false; err('a condition must be a boolean (like a = \'1\'), not ' + show(v)); }
    function show(v) { if (typeof v === 'boolean') return v ? 'true' : 'false'; if (typeof v === 'number') return String(v); if (v && v.vec) return String(v); return String(v); }
    function scopeLookup(name, scope) { for (var s = scope; s; s = s.parent) { if (s.vars && s.vars[name] !== undefined) return { kind: 'var', s: s }; if (s.sigs && s.sigs[name]) return { kind: 'sig', sig: s.sigs[name] }; if (s.consts && s.consts[name] !== undefined) return { kind: 'const', v: s.consts[name] }; } return null; }
    function bitOp(op, a, b) {
      var f = function (x, y) {
        var X = x === 'U' || y === 'U' ? 'U' : 'X';
        switch (op) {
          case 'and': return x === '0' || y === '0' ? '0' : x === '1' && y === '1' ? '1' : X;
          case 'or': return x === '1' || y === '1' ? '1' : x === '0' && y === '0' ? '0' : X;
          case 'xor': return /[01]/.test(x) && /[01]/.test(y) ? (x === y ? '0' : '1') : X;
          case 'nand': { var r = f2('and', x, y); return r === '1' ? '0' : r === '0' ? '1' : r; }
          case 'nor': { var r2 = f2('or', x, y); return r2 === '1' ? '0' : r2 === '0' ? '1' : r2; }
          case 'xnor': { var r3 = f2('xor', x, y); return r3 === '1' ? '0' : r3 === '0' ? '1' : r3; }
        }
      };
      var f2 = function (o, x, y) { var save = op; op = o; var r = f(x, y); op = save; return r; };
      if (typeof a === 'boolean' && typeof b === 'boolean') { switch (op) { case 'and': return a && b; case 'or': return a || b; case 'xor': return a !== b; case 'nand': return !(a && b); case 'nor': return !(a || b); case 'xnor': return a === b; } }
      if (a && a.vec) { var sa = String(a), sb = String(b); if (sa.length !== sb.length) err('the two sides of "' + op + '" have different widths (' + sa.length + ' and ' + sb.length + ')'); var r = ''; for (var i = 0; i < sa.length; i++) r += f(sa[i], sb[i]); return mkVec(r, a.vec); }
      if (typeof a === 'string' && typeof b === 'string') return f(a, b);
      err('"' + op + '" needs bits or booleans');
    }
    function ev(e, scope) {
      tick();
      switch (e.t) {
        case 'num': { if (e.unit) { var mult = { fs: 1e-6, ps: 1e-3, ns: 1, us: 1e3, ms: 1e6, sec: 1e9, s: 1e9 }[e.unit] || 1; return e.v * mult; } return e.v; }
        case 'bit': return e.v;
        case 'str': return e.bitstr ? mkVec(e.v, 'std_logic_vector') : (/^[01UXZ]+$/.test(e.v) && e.v.length ? Object.assign(mkVec(e.v, 'std_logic_vector'), { maybeString: true }) : e.v);
        case 'others': return { others: ev(e.v, scope) };
        case 'agg': return mkVec(e.items.map(function (x) { return String(ev(x, scope)); }).join(''), 'std_logic_vector');
        case 'not': { var v = ev(e.e, scope); if (typeof v === 'boolean') return !v; if (v && v.vec) return mkVec(String(v).replace(/[01]/g, function (c) { return c === '0' ? '1' : '0'; }), v.vec); if (v === '0') return '1'; if (v === '1') return '0'; return 'X'; }
        case 'neg': return -num(ev(e.e, scope));
        case 'abs': return Math.abs(num(ev(e.e, scope)));
        case 'name': {
          var r = scopeLookup(e.name, scope);
          if (r) { if (r.kind === 'var') return r.s.vars[e.name]; if (r.kind === 'sig') return r.sig.val; return r.v; }
          if (e.name === 'true') return true; if (e.name === 'false') return false;
          for (var en in enums) if (enums[en].vals.indexOf(e.name) >= 0) return e.name;
          if (e.name === 'now') return time;
          err('"' + (e.orig || e.name) + '" is not declared');
          break;
        }
        case 'fcall': return callFn2(e.name, e.args.map(function (x) { return ev(x, scope); }), scope);
        case 'index': {
          var fn = e.base.t === 'name' ? e.base.name : null;
          if (fn && !scopeLookup(fn, scope)) return callFn(fn, [ev(e.i, scope)], e, scope);
          var b = ev(e.base, scope), i = num(ev(e.i, scope));
          var pos = b.dir === 'to' ? i - b.left : b.left - i;
          var s = String(b); if (pos < 0 || pos >= s.length) err('index ' + i + ' is out of range');
          return s[pos];
        }
        case 'slice': { var sb = ev(e.base, scope), a = num(ev(e.a, scope)), bb = num(ev(e.b, scope)); var s2 = String(sb); var p1 = sb.dir === 'to' ? a - sb.left : sb.left - a, p2 = sb.dir === 'to' ? bb - sb.left : sb.left - bb; return mkVec(s2.slice(Math.min(p1, p2), Math.max(p1, p2) + 1), sb.vec); }
        case 'attr': {
          var at = e.attr;
          if (at === 'image') { var iv = ev(e.arg, scope); return show(iv); }
          if (at === 'event') { var sg = scopeLookup(e.base.name, scope); return !!(sg && sg.sig && sg.sig.lastEvent === time && sg.sig.changedNow); }
          var bv = ev(e.base, scope);
          if (at === 'length') return String(bv).length;
          if (at === 'high') return bv.dir === 'to' ? bv.left + String(bv).length - 1 : bv.left;
          if (at === 'low') return bv.dir === 'to' ? bv.left : bv.left - String(bv).length + 1;
          if (at === 'left') return bv.left;
          if (at === 'right') return bv.dir === 'to' ? bv.left + String(bv).length - 1 : bv.left - String(bv).length + 1;
          err('unknown attribute \'' + at);
          break;
        }
        case 'bin': {
          if (/^(and|or|xor|nand|nor|xnor)$/.test(e.op)) return bitOp(e.op, ev(e.a, scope), ev(e.b, scope));
          var a2 = ev(e.a, scope), b2 = ev(e.b, scope);
          switch (e.op) {
            case '=': return eqv(a2, b2);
            case '/=': return !eqv(a2, b2);
            case '<': return num(a2) < num(b2); case '<=': return num(a2) <= num(b2); case '>': return num(a2) > num(b2); case '>=': return num(a2) >= num(b2);
            case '&': { if (typeof a2 === 'string' && !a2.vec && (typeof b2 === 'string' && !b2.vec || typeof b2 === 'number') && !(a2.length === 1 && /[01UXZ]/.test(a2))) return a2 + show(b2); if ((a2.vec || /^[01UXZ]$/.test(a2)) && (b2.vec || /^[01UXZ]$/.test(b2))) return mkVec(String(a2) + String(b2), a2.vec || b2.vec || 'std_logic_vector'); return show(a2) + show(b2); }
            case '+': case '-': {
              if (a2 && a2.vec) { if (a2.vec === 'std_logic_vector' && !a2.maybeString) err('"+" doesn\'t work on std_logic_vector: use unsigned(x) + 1 (needs ieee.numeric_std)'); var w = String(a2).length; var rr = e.op === '+' ? num(a2) + num(b2) : num(a2) - num(b2); return mkVec(bitsFromInt(rr, w), a2.vec); }
              return e.op === '+' ? num(a2) + num(b2) : num(a2) - num(b2);
            }
            case '*': return num(a2) * num(b2);
            case '/': if (num(b2) === 0) err('division by zero'); return Math.trunc(num(a2) / num(b2));
            case 'mod': { var m = num(b2); if (m === 0) err('division by zero'); return ((num(a2) % m) + m) % m; }
            case 'rem': return num(a2) % num(b2);
            case '**': return Math.pow(num(a2), num(b2));
            case 'sll': case 'srl': { var sv = String(a2), n = num(b2); var res = e.op === 'sll' ? sv.slice(n) + '0'.repeat(Math.min(n, sv.length)) : '0'.repeat(Math.min(n, sv.length)) + sv.slice(0, sv.length - n); return mkVec(res.slice(-sv.length), a2.vec); }
            case 'rol': case 'ror': { var rv = String(a2), k = num(b2) % rv.length; return mkVec(e.op === 'rol' ? rv.slice(k) + rv.slice(0, k) : rv.slice(rv.length - k) + rv.slice(0, rv.length - k), a2.vec); }
          }
          break;
        }
      }
      err('can\'t evaluate this');
    }
    function eqv(a, b) { if (a && a.vec || b && b.vec) return String(a) === String(b); if (typeof a === 'number' || typeof b === 'number') return num(a) === num(b); return a === b; }
    function callFn(fn, args, e, scope) {
      var a = args[0];
      switch (fn) {
        case 'rising_edge': { var r = scopeLookup(e.i.name, scope); return !!(r && r.sig && r.sig.lastEvent === time && r.sig.changedNow && r.sig.val === '1' && r.sig.prev === '0'); }
        case 'falling_edge': { var f = scopeLookup(e.i.name, scope); return !!(f && f.sig && f.sig.lastEvent === time && f.sig.changedNow && f.sig.val === '0' && f.sig.prev === '1'); }
        case 'to_string': return a && a.vec ? String(a) : show(a);
        case 'to_integer': return num(a);
        case 'unsigned': case 'signed': case 'std_logic_vector': return mkVec(String(a), fn);
        case 'integer': return Math.trunc(num(a));
        case 'to_hstring': { var s = String(a); var out2 = ''; while (s.length % 4) s = '0' + s; for (var i = 0; i < s.length; i += 4) out2 += parseInt(s.slice(i, i + 4), 2).toString(16).toUpperCase(); return out2; }
      }
      err('unknown function ' + fn);
    }
    function callFn2(fn, args, scope) {
      if (fn === 'to_unsigned' || fn === 'to_signed') return mkVec(bitsFromInt(num(args[0]), num(args[1])), fn === 'to_unsigned' ? 'unsigned' : 'signed');
      if (fn === 'resize') { var s = String(args[0]), w = num(args[1]); return mkVec(s.length >= w ? s.slice(s.length - w) : (args[0].vec === 'signed' ? s[0] : '0').repeat(w - s.length) + s, args[0].vec); }
      err('unknown function ' + fn);
    }
    // patch: functions with 2 args come through 'index' with an agg-like parse; handle via special parse of name(a, b)
    function fitTo(cur, v, name) {
      if (v && v.others !== undefined) return mkVec(String(v.others).repeat(String(cur).length), cur.vec, null);
      if (cur && cur.vec) {
        if (v && v.vec || typeof v === 'string' && /^[01UXZ-]*$/.test(v)) { var s = String(v); if (s.length !== String(cur).length) err('width mismatch: ' + name + ' is ' + String(cur).length + ' bits but the value has ' + s.length); var nv = mkVec(s, cur.vec); nv.left = cur.left; nv.dir = cur.dir; return nv; }
        if (typeof v === 'number') err('can\'t put the number ' + v + ' into the vector ' + name + ' — use std_logic_vector(to_unsigned(' + v + ', ' + String(cur).length + '))');
      }
      return v;
    }
    // ----- elaboration -----
    function Sig(name, val, type) { this.name = name; this.val = val; this.type = type; this.watchers = []; this.drivers = []; this.lastEvent = -1; this.prev = val; }
    function elaborate(entName, prefix, parent, gmap, portSigs) {
      var arch = archOf[entName], ent = d.entities[entName];
      if (!arch) err('no architecture for entity "' + entName + '"');
      var scope = { sigs: Object.create(null), consts: Object.create(null), parent: null, prefix: prefix };
      if (ent) {
        ent.generics.forEach(function (g) { var m = gmap && gmap.filter(function (x) { return x.formal === g.name; })[0]; scope.consts[g.name] = m ? ev(m.actual, parent) : g.def ? ev(g.def, scope) : 0; });
        ent.ports.forEach(function (pp) { if (portSigs && portSigs[pp.name]) scope.sigs[pp.name] = portSigs[pp.name]; else { var s = new Sig(prefix + pp.name, pp.def ? ev(pp.def, scope) : defaultFor(pp.type, scope), pp.type); scope.sigs[pp.name] = s; signals.push(s); } });
      }
      arch.decls.forEach(function (dc) {
        if (dc.t === 'enum') { enums[dc.name] = dc; return; }
        if (dc.t !== 'decl') return;
        dc.names.forEach(function (nm) {
          var v = defaultFor(dc.type, scope);
          if (dc.init) v = fitTo(v, ev(dc.init, scope), nm);
          if (dc.kind === 'constant') scope.consts[nm] = v;
          else { var s = new Sig(prefix + nm, v, dc.type); scope.sigs[nm] = s; signals.push(s); }
        });
      });
      arch.stmts.forEach(function (st) {
        curLine = st.line || curLine;
        if (st.t === 'process') procs.push({ st: st, scope: scope, gen: null });
        if (st.t === 'cassign') procs.push({ st: { t: 'process', sens: 'all', decls: [], body: [{ t: 'cwave', st: st }], line: st.line }, scope: scope, gen: null, isConc: true });
        if (st.t === 'inst') {
          var cent = d.entities[st.entity]; if (!cent) err('unknown entity "' + st.entity + '"');
          var ps = Object.create(null);
          st.pmap.forEach(function (m, i) {
            var formal = m.formal || (cent.ports[i] && cent.ports[i].name); if (!formal) err('too many port connections for ' + st.entity);
            if (!cent.ports.some(function (pp) { return pp.name === formal; })) err('entity ' + st.entity + ' has no port named ' + formal);
            if (m.actual && m.actual.t === 'name' && scope.sigs[m.actual.name]) ps[formal] = scope.sigs[m.actual.name];
            else if (m.actual) { var tmp = new Sig(prefix + st.label + '.' + formal, ev(m.actual, scope), null); signals.push(tmp); ps[formal] = tmp; }
          });
          elaborate(st.entity, prefix + (st.label || st.entity) + '.', scope, st.gmap, ps);
        }
      });
      return scope;
    }
    // ----- simulation -----
    function* run(proc) {
      var st = proc.st;
      var scope = { vars: Object.create(null), parent: proc.scope };
      st.decls.forEach(function (dc) { if (dc.t === 'decl') dc.names.forEach(function (nm) { var v = defaultFor(dc.type, scope); if (dc.init) v = fitTo(v, ev(dc.init, scope), nm); if (dc.kind === 'constant') { scope.consts = scope.consts || Object.create(null); scope.consts[nm] = v; } else scope.vars[nm] = v; }); });
      for (var loops = 0; ; loops++) {
        if (loops > 1e6) throw new Timeout();
        yield* seqs(st.body, scope, proc);
        if (st.sens) yield { on: st.sens === 'all' ? readsOf(st.body, scope) : st.sens.map(function (n) { var r = scopeLookup(n, scope); if (!r || !r.sig) err('"' + n + '" in the sensitivity list is not a signal'); return r.sig; }) };
      }
    }
    function readsOf(body, scope) { var set = []; (function walk(n) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(walk); return; } if (n.t === 'name') { var r = scopeLookup(n.name, scope); if (r && r.sig && set.indexOf(r.sig) < 0) set.push(r.sig); } for (var k in n) if (k !== 'line' && k !== 'target' && n[k] && typeof n[k] === 'object') walk(n[k]); if (n.target && n.target.t !== 'name') walk(n.target); })(body); return set; }
    var EXIT = { exit: true }, NEXT = { next: true };
    function* seqs(list, scope, proc) { for (var i = 0; i < list.length; i++) { var r = yield* seq(list[i], scope, proc); if (r === EXIT || r === NEXT) return r; } }
    function* seq(s, scope, proc) {
      tick();
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'nop': return;
        case 'cwave': { var c = s.st; for (var i = 0; i < c.waves.length; i++) { var w = c.waves[i]; if (!w.c || isTrue(ev(w.c, scope))) { drive(c.target, ev(w.v, scope), w.after ? ev(w.after, scope) : 0, scope); return; } } return; }
        case 'waitforever': yield { forever: true }; return;
        case 'waitfor': { var dt = ev(s.d, scope); yield { delay: dt }; return; }
        case 'waituntil': { var sigs = readsOf(s.c, scope); do { yield { on: sigs }; } while (!isTrue(ev(s.c, scope))); return; }
        case 'waiton': { yield { on: s.sigs.map(function (n) { return scopeLookup(n, scope).sig; }) }; return; }
        case 'report': write('@' + fmtTime(time) + ':(report ' + s.sev + '): ' + show(ev(s.m, scope)) + '\n'); if (s.sev === 'failure') throw new Finish(); return;
        case 'assert': if (!isTrue(ev(s.c, scope))) { write('@' + fmtTime(time) + ':(assertion ' + s.sev + '): ' + (s.m ? show(ev(s.m, scope)) : 'Assertion violation.') + '\n'); if (s.sev === 'failure') throw new Finish(); } return;
        case 'if': { for (var k = 0; k < s.clauses.length; k++) if (isTrue(ev(s.clauses[k].c, scope))) return yield* seqs(s.clauses[k].body, scope, proc); if (s.els) return yield* seqs(s.els, scope, proc); return; }
        case 'case': { var v = ev(s.v, scope); for (var q = 0; q < s.whens.length; q++) { var wh = s.whens[q]; if (wh.choices === 'others' || wh.choices.some(function (ch) { return eqv(ev(ch, scope), v); })) return yield* seqs(wh.body, scope, proc); } return; }
        case 'for': { var a = num(ev(s.a, scope)), b = num(ev(s.b, scope)), step = s.dir === 'downto' ? -1 : 1; var save = scope.vars[s.v]; for (var x = a; step > 0 ? x <= b : x >= b; x += step) { scope.vars[s.v] = x; var r = yield* seqs(s.body, scope, proc); if (r === EXIT) break; } if (save === undefined) delete scope.vars[s.v]; else scope.vars[s.v] = save; return; }
        case 'while': { var g = 0; while (isTrue(ev(s.c, scope))) { if (++g > 1e6) throw new Timeout(); var r2 = yield* seqs(s.body, scope, proc); if (r2 === EXIT) break; } return; }
        case 'loop': { for (var g2 = 0; ; g2++) { if (g2 > 1e6) throw new Timeout(); var r3 = yield* seqs(s.body, scope, proc); if (r3 === EXIT) break; } return; }
        case 'exit': if (!s.c || isTrue(ev(s.c, scope))) return EXIT; return;
        case 'next': return NEXT;
        case 'varassign': {
          var tg = s.target, val = ev(s.v, scope);
          if (tg.t === 'name') { var lr = scopeLookup(tg.name, scope); if (!lr) err('"' + tg.name + '" is not declared'); if (lr.kind !== 'var') err('"' + tg.name + '" is a signal: use <= for signals, := is only for variables'); lr.s.vars[tg.name] = fitTo(lr.s.vars[tg.name], val, tg.name); return; }
          if (tg.t === 'index') { var lr2 = scopeLookup(tg.base.name, scope); var cur = lr2.s.vars[tg.base.name]; var ix = num(ev(tg.i, scope)); var pos = cur.dir === 'to' ? ix - cur.left : cur.left - ix; var arr = String(cur).split(''); arr[pos] = String(val); var nv = mkVec(arr.join(''), cur.vec); nv.left = cur.left; nv.dir = cur.dir; lr2.s.vars[tg.base.name] = nv; return; }
          err('can\'t assign to this');
          break;
        }
        case 'sigassign': drive(s.target, ev(s.v, scope), s.after ? ev(s.after, scope) : 0, scope); return;
      }
      err('can\'t run this statement');
    }
    function drive(target, val, delay, scope) {
      var name = target.t === 'name' ? target.name : target.base.name;
      var r = scopeLookup(name, scope);
      if (!r) err('"' + name + '" is not declared');
      if (r.kind === 'var') err('"' + name + '" is a variable: use := for variables');
      if (r.kind !== 'sig') err('can\'t assign to constant ' + name);
      var sig = r.sig;
      var compute;
      if (target.t === 'name') { var fv = fitTo(sig.val, val, name); compute = function () { return fv; }; }
      else if (target.t === 'index') { var ix = num(ev(target.i, scope)); compute = function (cur) { var pos = cur.dir === 'to' ? ix - cur.left : cur.left - ix; var a = String(cur).split(''); a[pos] = String(val); var nv = mkVec(a.join(''), cur.vec); nv.left = cur.left; nv.dir = cur.dir; return nv; }; }
      else { var sa = num(ev(target.a, scope)), sb = num(ev(target.b, scope)); compute = function (cur) { var p1 = cur.dir === 'to' ? sa - cur.left : cur.left - sa, p2 = cur.dir === 'to' ? sb - cur.left : cur.left - sb; var lo = Math.min(p1, p2), s = String(cur); var nv = mkVec(s.slice(0, lo) + String(val) + s.slice(lo + String(val).length), cur.vec); nv.left = cur.left; nv.dir = cur.dir; return nv; }; }
      var at = time + delay;
      pending.push({ t: at, sig: sig, compute: compute, delta: delay === 0 });
    }
    function fmtTime(t) { return t + 'ns'; }
    var errOut = '';
    try {
      elaborate(topArch.entity, '', null, null, null);
      var all = procs.map(function (p) { p.gen = run(p); return p; });
      var runnable = all.slice();
      var deltas = 0;
      for (var guard = 0; ; guard++) {
        if (guard > 3e6) throw new Timeout();
        // execute processes
        while (runnable.length) {
          var pr = runnable.shift();
          var r = pr.gen.next();
          if (r.done) continue;
          var y = r.value;
          if (y.forever) { pr.done = true; if (all.every(function (q) { return q.done || q.isConc; })) { throw new Finish(); } continue; }
          if (y.delay !== undefined) { queue.push({ t: time + y.delay, proc: pr }); continue; }
          if (y.on) { pr.waitOn = y.on; y.on.forEach(function (sg) { sg.watchers.push(pr); }); continue; }
        }
        signals.forEach(function (s) { s.changedNow = false; });
        // apply signal updates due now
        var due = pending.filter(function (u) { return u.t <= time; });
        pending = pending.filter(function (u) { return u.t > time; });
        if (due.length) {
          if (++deltas > 10000) err('the design keeps changing forever at time ' + time + 'ns (a combinational loop?)');
          var woken = [];
          due.forEach(function (u) {
            var nv = u.compute(u.sig.val);
            if (String(nv) !== String(u.sig.val) || typeof nv !== typeof u.sig.val) {
              u.sig.prev = u.sig.val; u.sig.val = nv; u.sig.lastEvent = time; u.sig.changedNow = true;
              u.sig.watchers.forEach(function (p) { if (woken.indexOf(p) < 0) woken.push(p); });
            }
          });
          woken.forEach(function (p) { if (p.waitOn) { p.waitOn.forEach(function (sg) { var i = sg.watchers.indexOf(p); if (i >= 0) sg.watchers.splice(i, 1); }); p.waitOn = null; runnable.push(p); } });
          if (runnable.length || pending.some(function (u) { return u.t <= time; })) continue;
        }
        deltas = 0;
        // advance time
        var times = queue.map(function (q) { return q.t; }).concat(pending.map(function (u) { return u.t; }));
        if (!times.length) break;
        var nt = Math.min.apply(null, times);
        if (nt > 1e9) break;
        time = nt;
        queue = queue.filter(function (q) { if (q.t === nt) { runnable.push(q.proc); return false; } return true; });
      }
    } catch (e) {
      if (e instanceof Finish) { /* stop */ }
      else if (e instanceof PErr) errOut = 'main.vhd:' + e.line + ': error: ' + e.message;
      else if (e instanceof Timeout) errOut = 'The simulation ran too long. Does a process loop forever without waiting? (End your test process with wait;)';
      else errOut = String(e && e.message || e);
    }
    void callFn2; void stdin;
    return { out: out, err: errOut };
  }

  G.HDL = { verilog: verilog, vhdl: vhdl };
})();
