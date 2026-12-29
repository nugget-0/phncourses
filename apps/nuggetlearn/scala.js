/* Learning version of Scala for the lessons: a small Scala interpreter written in JavaScript.
   Supports val/var, Int/Double/String/Char/Boolean, s"" f"" strings, if/match expressions, while, for loops and
   for-yield (with guards and several generators), def with defaults, lambdas and the _ placeholder,
   List/Vector/Array/ArrayBuffer/Map/Set/tuples/Option with the usual methods (map, filter, foldLeft, ...),
   case classes, classes, objects, traits, pattern matching (literals, guards, tuples, case classes, ::, types),
   try/catch/throw and reading input with StdIn.readLine.
   ScalaLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function SThrow(v, line) { this.v = v; this.line = line; }
  function RetSig(v) { this.v = v; }
  function BreakSig() {}
  function Timeout() {}

  /* ---------- values ---------- */
  function Dbl(v) { this.v = v; }
  function Chr(c) { this.c = c; }
  function SList(kind, a) { this.kind = kind; this.a = a; }
  function SMap(kind) { this.kind = kind || 'Map'; this.m = new Map(); }
  function Tuple(a) { this.a = a; }
  function Some(v) { this.v = v; }
  var None = { none: true };
  function Fn(params, body, env, self, name) { this.params = params; this.body = body; this.env = env; this.self = self; this.name = name; }
  function NativeFn(name, fn, arity) { this.name = name; this.fn = fn; this.arity = arity; }
  function SClass(decl) { this.decl = decl; this.name = decl.name; this.parent = null; this.traits = []; this.methods = Object.create(null); this.isCase = !!decl.isCase; this.isObject = false; }
  function SObj(cls) { this.cls = cls; this.f = new Map(); this.id = ++ids; }
  function Exc(type, msg) { this.type = type; this.message = msg; }
  var UNIT = undefined;
  var ids = 0;
  var hashes = ['1b6d3586', '4554617c', '74a14482', '1540e19d', '677327b6', '14ae5a5', '7f31245a', '6d6f6e28'];

  function isNum(v) { return typeof v === 'number' || v instanceof Dbl || v instanceof Chr; }
  function nv(v) { return typeof v === 'number' ? v : v instanceof Dbl ? v.v : v instanceof Chr ? v.c.charCodeAt(0) : NaN; }
  function javaDouble(x) {
    if (Number.isNaN(x)) return 'NaN';
    if (x === Infinity) return 'Infinity';
    if (x === -Infinity) return '-Infinity';
    if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
    var a = Math.abs(x);
    if (a >= 1e-3 && a < 1e7) { var s = String(x); return /[.e]/.test(s) ? s : s + '.0'; }
    var e = x.toExponential().replace('+', ''); var p = e.split('e'); var m = p[0].indexOf('.') < 0 ? p[0] + '.0' : p[0];
    return m + 'E' + p[1];
  }
  function key(v) {
    if (typeof v === 'number') return 'n' + v;
    if (v instanceof Dbl) return 'n' + v.v;
    if (typeof v === 'string') return 's' + v;
    if (v instanceof Chr) return 'c' + v.c;
    if (typeof v === 'boolean') return 'b' + v;
    if (v instanceof Tuple) return 't(' + v.a.map(key).join(',') + ')';
    if (v instanceof SObj && v.cls.isCase) return 'o' + v.cls.name + '(' + Array.from(v.f.values()).map(key).join(',') + ')';
    if (v instanceof SList) return 'l' + v.kind + '(' + v.a.map(key).join(',') + ')';
    if (v === None) return 'None';
    if (v instanceof Some) return 'S(' + key(v.v) + ')';
    return 'x' + (v && v.id || String(v));
  }
  SMap.prototype.get = function (k) { var e = this.m.get(key(k)); return e; };
  SMap.prototype.set = function (k, v) { var kk = key(k), e = this.m.get(kk); if (e) e[1] = v; else this.m.set(kk, [k, v]); };
  SMap.prototype.entries = function () { var es = Array.from(this.m.values()); if (this.kind === 'TreeMap' || this.sorted) es.sort(function (x, y) { return cmp(x[0], y[0]); }); return es; };
  SMap.prototype.copy = function () { var n = new SMap(this.kind); this.m.forEach(function (e, k) { n.m.set(k, [e[0], e[1]]); }); n.mutable = this.mutable; return n; };
  function cmp(a, b) {
    if (isNum(a) && isNum(b)) { var x = nv(a), y = nv(b); return x < y ? -1 : x > y ? 1 : 0; }
    if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
    if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? 1 : -1;
    if (a instanceof Tuple && b instanceof Tuple) { for (var i = 0; i < Math.min(a.a.length, b.a.length); i++) { var c = cmp(a.a[i], b.a[i]); if (c) return c; } return a.a.length - b.a.length; }
    if (a instanceof Chr && b instanceof Chr) return a.c < b.c ? -1 : a.c > b.c ? 1 : 0;
    return 0;
  }
  function eq(a, b) {
    if (a === b) return true;
    if (isNum(a) && isNum(b)) return nv(a) === nv(b);
    if (a instanceof Chr && b instanceof Chr) return a.c === b.c;
    if (a instanceof SList && b instanceof SList) { if (a.kind === 'Array' || b.kind === 'Array') return a === b; return a.a.length === b.a.length && a.a.every(function (x, i) { return eq(x, b.a[i]); }); }
    if (a instanceof Tuple && b instanceof Tuple) return a.a.length === b.a.length && a.a.every(function (x, i) { return eq(x, b.a[i]); });
    if (a instanceof Some && b instanceof Some) return eq(a.v, b.v);
    if (a instanceof SMap && b instanceof SMap) return a.m.size === b.m.size && a.entries().every(function (e) { var o = b.get(e[0]); return o && eq(o[1], e[1]); });
    if (a instanceof SObj && b instanceof SObj && a.cls === b.cls && a.cls.isCase) return Array.from(a.f.keys()).filter(function (k) { return a.cls.ctorNames.indexOf(k) >= 0; }).every(function (k) { return eq(a.f.get(k), b.f.get(k)); });
    return false;
  }

  /* ---------- lexer ---------- */
  var OPS = ['=>', '<-', '->', '::', ':+', '+:', '++', '+=', '-=', '*=', '/=', '%=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '+', '-', '*', '/', '%', '<', '>', '=', '!', '&', '|', '^', '~', '(', ')', '[', ']', '{', '}', ',', ';', '.', ':', '@', '#', '?', '_'];
  var NOSTART = { '.': 1, ')': 1, ']': 1, '}': 1, ',': 1, '=>': 1, '=': 1, ':': 1, '|': 0, '::': 0, '+': 0, '++': 0, '&&': 1, '||': 1, '-': 0, '*': 1, '/': 1, '%': 1, '==': 1, '!=': 1, '<=': 1, '>=': 1, '<-': 1, '->': 1, ':+': 1, '+:': 1, '>': 1, '<': 1 };
  var CONT_AFTER = { '=': 1, '=>': 1, '+': 1, '-': 1, '*': 1, '/': 1, '%': 1, '&&': 1, '||': 1, '==': 1, '!=': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '::': 1, '++': 1, '+:': 1, ':+': 1, ',': 1, '(': 1, '[': 1, '{': 1, '.': 1, '<-': 1, '->': 1, '|': 1, ':': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '@': 1 };
  var CONT_WORDS = { else: 1, yield: 1, match: 1, extends: 1, with: 1, catch: 1, finally: 1 };
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1, depth = [];
    function push(t) { t.line = t.line || line; toks.push(t); }
    function last() { return toks[toks.length - 1]; }
    function escape(j) { var d = src[j + 1]; var map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '0': '\0', '\\': '\\', '"': '"', "'": "'" }; if (d === 'u') return [String.fromCharCode(parseInt(src.substr(j + 2, 4), 16)), j + 6]; return [map[d] !== undefined ? map[d] : d, j + 2]; }
    while (i < n) {
      var c = src[i];
      if (c === '\n') {
        line++; i++;
        if (depth.length && depth[depth.length - 1] !== '{') continue;
        var t = last();
        if (!t || t.k === 'nl') continue;
        if (t.k === 'op' && CONT_AFTER[t.v]) continue;
        var j = i; while (j < n && /[ \t\r\n]/.test(src[j])) j++;
        if (src[j] === '.' && /[A-Za-z_]/.test(src[j + 1] || '')) continue;
        var wm0 = /^[A-Za-z_]\w*/.exec(src.slice(j, j + 12));
        if (wm0 && CONT_WORDS[wm0[0]] && !(wm0[0] === 'else' && false)) { continue; }
        push({ k: 'nl', line: line - 1 });
        continue;
      }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { var e = src.indexOf('*/', i + 2); if (e < 0) e = n; for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 2; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || '') && (!last() || last().k === 'op' && !/[)\]]/.test(last().v)))) {
        var nm = /^(0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)([lLdDfF])?/.exec(src.slice(i));
        var txt = nm[1].replace(/_/g, ''), suf = (nm[2] || '').toLowerCase();
        var v = /^0x/i.test(txt) ? parseInt(txt.slice(2), 16) : parseFloat(txt);
        push({ k: 'num', v: v, dbl: /[.eE]/.test(txt) && !/^0x/i.test(txt) || suf === 'd' || suf === 'f' });
        i += nm[0].length; continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        var wm = /^[A-Za-z_$][\w$]*/.exec(src.slice(i)), w = wm[0];
        if ((w === 's' || w === 'f' || w === 'raw') && src[i + w.length] === '"') {
          i += w.length; var triple = src.startsWith('"""', i), sl = line; i += triple ? 3 : 1;
          var parts = [], lit = '';
          for (;;) {
            if (i >= n) throw new PErr('unclosed string literal', sl);
            var ch = src[i];
            if (triple ? src.startsWith('"""', i) : ch === '"') { i += triple ? 3 : 1; break; }
            if (!triple && ch === '\n') throw new PErr('unclosed string literal', sl);
            if (ch === '\n') line++;
            if (ch === '\\' && w !== 'raw' && !triple) { var r = escape(i); lit += r[0]; i = r[1]; continue; }
            if (ch === '$') {
              if (src[i + 1] === '$') { lit += '$'; i += 2; continue; }
              if (lit) { parts.push(lit); lit = ''; }
              var code, fmt = null;
              if (src[i + 1] === '{') { var d = 0, k = i + 1; for (; k < n; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) break; } } code = src.slice(i + 2, k); i = k + 1; }
              else { var im = /^\$([A-Za-z_]\w*)/.exec(src.slice(i)); if (!im) throw new PErr('invalid string interpolation: `$$`, `$\'id` or `$\'{`expression`}` expected', line); code = im[1]; i += im[0].length; }
              if (w === 'f' && src[i] === '%') { var fm = /^%[-#+ 0,(]*\d*(?:\.\d+)?[a-zA-Z%]/.exec(src.slice(i)); if (fm) { fmt = fm[0]; i += fm[0].length; } }
              parts.push({ code: code, fmt: fmt, line: line });
              continue;
            }
            lit += ch; i++;
          }
          if (lit || !parts.length) parts.push(lit);
          push({ k: 'istr', kind: w, parts: parts, line: sl });
          continue;
        }
        push({ k: 'id', v: w }); i += w.length; continue;
      }
      if (c === '"') {
        var tri = src.startsWith('"""', i), sline = line; i += tri ? 3 : 1;
        var s = '';
        for (;;) {
          if (i >= n) throw new PErr('unclosed string literal', sline);
          var ch2 = src[i];
          if (tri ? src.startsWith('"""', i) : ch2 === '"') { i += tri ? 3 : 1; break; }
          if (!tri && ch2 === '\n') throw new PErr('unclosed string literal', sline);
          if (ch2 === '\n') line++;
          if (ch2 === '\\' && !tri) { var r2 = escape(i); s += r2[0]; i = r2[1]; continue; }
          s += ch2; i++;
        }
        push({ k: 'str', v: s, line: sline }); continue;
      }
      if (c === "'") {
        if (src[i + 1] === '\\' && src[i + 3] === "'") { var r3 = escape(i + 1); push({ k: 'char', v: r3[0] }); i += 4; continue; }
        if (src[i + 2] === "'") { push({ k: 'char', v: src[i + 1] }); i += 3; continue; }
        if (src[i + 1] === '\\' && src[i + 2] === 'u') { var r4 = escape(i + 1); push({ k: 'char', v: r4[0] }); i = r4[1] + 1; continue; }
        var sym = /^'([A-Za-z_]\w*)/.exec(src.slice(i)); if (sym) { push({ k: 'str', v: sym[1] }); i += sym[0].length; continue; }
        throw new PErr('unclosed character literal', line);
      }
      var op = null;
      for (var o = 0; o < OPS.length; o++) if (src.startsWith(OPS[o], i)) { op = OPS[o]; break; }
      if (op === '_' ) { push({ k: 'id', v: '_' }); i++; continue; }
      if (!op) throw new PErr('illegal character \'' + c + '\'', line);
      if (op === '(' || op === '[' || op === '{') depth.push(op);
      if (op === ')' || op === ']' || op === '}') depth.pop();
      if (op === '}' && last() && last().k === 'nl') toks.pop();
      push({ k: 'op', v: op }); i += op.length;
    }
    push({ k: 'nl' });
    push({ k: 'eof' });
    return toks;
  }

  /* ---------- parser ---------- */
  function parse(src, lineOffset) {
    var toks = lex(src), p = 0;
    if (lineOffset) toks.forEach(function (t) { if (t.line) t.line += lineOffset; });
    function peek(o) { return toks[p + (o || 0)]; }
    function next() { return toks[p++]; }
    function isOp(v, o) { var t = peek(o); return t.k === 'op' && t.v === v; }
    function isId(v, o) { var t = peek(o); return t.k === 'id' && t.v === v; }
    function desc(t) { return t.k === 'eof' ? 'end of file' : t.k === 'nl' ? 'end of line' : t.k === 'str' || t.k === 'istr' ? 'string literal' : '\'' + t.v + '\''; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg, t.line); }
    function expect(v) { if (!isOp(v)) err('\'' + v + '\' expected, but ' + desc(peek()) + ' found'); return next(); }
    function skipNL() { while (peek().k === 'nl' || isOp(';')) next(); }
    function nl1() { while (peek().k === 'nl') next(); }
    function endStmt() { if (peek().k === 'nl' || isOp(';')) { next(); return; } if (isOp('}') || isOp(')') || peek().k === 'eof') return; err('\';\' expected but ' + desc(peek()) + ' found (put each statement on its own line)'); }
    function program() { var b = []; skipNL(); while (peek().k !== 'eof') { var s = statement(true); if (s) b.push(s); skipNL(); } return b; }
    function block() { expect('{'); var b = []; skipNL(); while (!isOp('}')) { if (peek().k === 'eof') err('\'}\' expected but end of file found'); var s = statement(false); if (s) b.push(s); skipNL(); } next(); return b; }
    function skipType() {
      // Type, Type[A, B], (A, B) => C, A => B, Array[Int]
      var t = peek();
      if (isOp('(')) { var d = 0; do { var x = next(); if (x.k === 'op' && x.v === '(') d++; else if (x.k === 'op' && x.v === ')') d--; } while (d > 0); }
      else if (t.k === 'id') { next(); while (isOp('.') && peek(1).k === 'id') { next(); next(); } }
      else if (isOp('=>')) { /* by-name */ }
      else err('type expected but ' + desc(t) + ' found');
      if (isOp('[')) { var d2 = 0; do { var y = next(); if (y.k === 'op' && y.v === '[') d2++; else if (y.k === 'op' && y.v === ']') d2--; } while (d2 > 0); }
      if (isOp('*')) next();
      if (isOp('=>')) { next(); skipType(); }
      return t.v;
    }
    function typeParams() { if (isOp('[')) { var d = 0; do { var y = next(); if (y.k === 'op' && y.v === '[') d++; else if (y.k === 'op' && y.v === ']') d--; } while (d > 0); } }
    function mods() { var m = {}; while (peek().k === 'id' && /^(private|protected|override|final|sealed|abstract|implicit|lazy|case|inline|open)$/.test(peek().v) && !(peek().v === 'case' && (isId('class', 1) || isId('object', 1)) && false)) { if (peek().v === 'case' && !(isId('class', 1) || isId('object', 1))) break; m[next().v] = true; if (isOp('[')) typeParams(); } return m; }
    function params() {
      expect('('); var ps = [];
      nl1();
      if (isId('implicit')) next();
      while (!isOp(')')) {
        nl1(); var m = mods(); var isVal = false, isVar = false;
        if (isId('val')) { next(); isVal = true; } else if (isId('var')) { next(); isVar = true; }
        var nm = next(); if (nm.k !== 'id') err('identifier expected but ' + desc(nm) + ' found');
        var type = null; if (isOp(':')) { next(); type = skipType(); }
        var def = null; if (isOp('=')) { next(); def = expr(); }
        ps.push({ name: nm.v, type: type, def: def, isVal: isVal || m.override, isVar: isVar });
        nl1(); if (isOp(',')) { next(); nl1(); }
      }
      next();
      return ps;
    }
    function statement(top) {
      var t = peek(), line = t.line;
      if (t.k === 'op' && t.v === '@') { next(); var ann = next().v; skipNL(); var sd = statement(top); if (sd && ann === 'main') sd.isMain = true; return sd; }
      if (t.k === 'id') {
        if (t.v === 'import' || t.v === 'package') { while (peek().k !== 'nl' && !isOp(';') && peek().k !== 'eof') next(); return null; }
        if (t.v === '@') { next(); next(); return null; }
        var save = p, m = mods();
        var w = peek().v;
        if (peek().k === 'id') {
          if (w === 'val' || w === 'var') {
            next();
            var pat;
            if (isOp('(')) pat = pattern(); else { var nm = next(); if (nm.k !== 'id') err('identifier expected'); pat = { t: 'bind', name: nm.v }; }
            var type = null; if (isOp(':')) { next(); type = skipType(); }
            var init = null; if (isOp('=')) { next(); nl1(); init = expr(); } else if (w === 'val' && !top && !m.abstract) { /* abstract val in trait */ }
            endStmt();
            return { t: 'val', mutable: w === 'var', pat: pat, type: type, init: init, line: line, lazy: !!m.lazy };
          }
          if (w === 'def') {
            next(); var name = next().v; typeParams();
            var plists = []; while (isOp('(')) plists.push(params());
            var rtype = null; if (isOp(':')) { next(); rtype = skipType(); }
            var body = null;
            if (isOp('=')) { next(); nl1(); body = expr(); }
            else if (isOp('{')) body = { t: 'block', body: block() };
            endStmt();
            return { t: 'def', name: name, params: [].concat.apply([], plists), plists: plists, rtype: rtype, body: body, line: line, override: !!m.override };
          }
          if (w === 'class' || w === 'trait' || w === 'object' || (w === 'case' && (isId('class', 1) || isId('object', 1))) || m.case && (w === 'class' || w === 'object')) {
            var isCase = !!m.case; if (w === 'case') { next(); isCase = true; w = peek().v; }
            next(); var cname = next().v; typeParams();
            var cparams = []; if (isOp('(')) cparams = params(); while (isOp('(')) params();
            var ext = null, extArgs = [], withs = [];
            if (isId('extends')) { next(); ext = skipType(); if (isOp('(')) extArgs = callArgs(); while (isId('with')) { next(); withs.push(skipType()); } }
            var body2 = [];
            if (isOp('{')) body2 = block();
            endStmt();
            return { t: 'class', kind: w, isCase: isCase, name: cname, cparams: cparams, ext: ext, extArgs: extArgs, withs: withs, body: body2, line: line };
          }
          if (w === 'type') { while (peek().k !== 'nl' && peek().k !== 'eof') next(); return null; }
          if (w === 'enum') { next(); var en = next().v; expect('{'); skipNL(); var cases = []; while (!isOp('}')) { if (isId('case')) { next(); do { if (isOp(',')) next(); cases.push(next().v); } while (isOp(',')); } skipNL(); } next(); return { t: 'enum', name: en, cases: cases, line: line }; }
        }
        p = save;
      }
      var e = expr(true);
      endStmt();
      return { t: 'expr', e: e, line: line };
    }
    // expressions
    var PREC = function (op) {
      if (/^[A-Za-z]/.test(op)) return 1;
      var c = op[0];
      if (op === '||') return 2; if (op === '&&') return 3;
      if (c === '|') return 2; if (c === '^') return 3; if (c === '&') return 4;
      if (op === '==' || op === '!=') return 5;
      if (c === '<' || c === '>') return 6;
      if (c === ':') return 7;
      if (c === '+' || c === '-') return 8;
      if (c === '*' || c === '/' || c === '%') return 9;
      return 10;
    };
    var INFIX_WORDS = { to: 1, until: 1, by: 1, max: 1, min: 1, contains: 1, mkString: 0, zip: 1, map: 1, filter: 1, foreach: 1, eq: 1, ne: 1, ':': 0 };
    function isInfixOp() {
      var t = peek();
      if (t.k === 'op') return /^(\+|-|\*|\/|%|==|!=|<|>|<=|>=|&&|\|\||::|\+\+|:\+|\+:|&|\||\^|<<|>>|->)$/.test(t.v);
      if (t.k === 'id' && INFIX_WORDS[t.v]) return true;
      return false;
    }
    function expr(stmtLevel) {
      nl1Soft();
      // lambda?
      var lam = tryLambda();
      if (lam) return lam;
      var t = peek();
      if (isId('if')) return ifExpr();
      if (isId('while')) { var line = next().line; expect('('); var c = expr(); expect(')'); nl1(); var b = expr(); return { t: 'while', cond: c, body: b, line: line }; }
      if (isId('do')) { next(); var db = expr(); nl1(); if (!isId('while')) err('\'while\' expected'); next(); expect('('); var dc = expr(); expect(')'); return { t: 'dowhile', body: db, cond: dc }; }
      if (isId('for')) return forExpr();
      if (isId('try')) return tryExpr();
      if (isId('throw')) { next(); return { t: 'throw', e: expr(), line: t.line }; }
      if (isId('return')) { next(); var rv = peek().k === 'nl' || isOp('}') || isOp(';') ? null : expr(); return { t: 'return', e: rv, line: t.line }; }
      var e = infix(0);
      // match
      while (isId('match')) { next(); nl1(); e = { t: 'match', e: e, cases: caseBlock(), line: t.line }; e = postfixOps(e); e = infixRest(e, 0); }
      // assignment
      if (isOp('=') || isOp('+=') || isOp('-=') || isOp('*=') || isOp('/=') || isOp('%=') || (peek().k === 'op' && /^(\+\+=|::=|:\+=)$/.test(peek().v))) {
        var op = next().v; nl1(); var r = expr();
        if (!/^(name|member|apply)$/.test(e.t)) err('can\'t assign to this (left side must be a variable or field)');
        return { t: 'assign', op: op, l: e, r: r, line: t.line };
      }
      if (peek().k === 'op' && peek().v === '+' && isOp('=', 1)) { next(); next(); return { t: 'assign', op: '+=', l: e, r: expr(), line: t.line }; }
      return e;
    }
    function nl1Soft() { }
    function tryLambda() {
      var save = p, t = peek();
      // x => ...   |   (x, y) => ...  |  (x: Int) => ...
      if (t.k === 'id' && isOp('=>', 1) && t.v !== '_') { next(); next(); nl1(); return { t: 'lambda', params: [{ name: t.v }], body: lambdaBody() }; }
      if (isOp('(')) {
        var d = 0, k = p;
        for (; k < toks.length; k++) { var x = toks[k]; if (x.k === 'op' && x.v === '(') d++; else if (x.k === 'op' && x.v === ')') { d--; if (!d) break; } }
        if (toks[k + 1] && toks[k + 1].k === 'op' && toks[k + 1].v === '=>') {
          next(); var ps = [];
          while (!isOp(')')) { var nm = next(); if (nm.k !== 'id') { p = save; return null; } if (isOp(':')) { next(); skipType(); } ps.push({ name: nm.v }); if (isOp(',')) next(); }
          next(); next(); nl1();
          return { t: 'lambda', params: ps, body: lambdaBody() };
        }
      }
      p = save;
      return null;
    }
    function lambdaBody() { return expr(); }
    function ifExpr() {
      var line = next().line; expect('('); nl1(); var c = expr(); nl1(); expect(')'); nl1();
      var a = expr();
      var save = p; skipNLonlyIf();
      if (isId('else')) { next(); nl1(); return { t: 'if', c: c, a: a, b: expr(), line: line }; }
      p = save;
      return { t: 'if', c: c, a: a, b: null, line: line };
    }
    function skipNLonlyIf() { while (peek().k === 'nl' || isOp(';') && isId('else', 1)) next(); }
    function forExpr() {
      var line = next().line;
      var close = isOp('(') ? ')' : '}'; next(); skipNL();
      var gens = [];
      while (!isOp(close)) {
        if (isId('if')) { next(); gens.push({ t: 'guard', e: expr() }); }
        else {
          var pat = pattern();
          if (isOp('<-')) { next(); nl1(); gens.push({ t: 'gen', pat: pat, e: expr() }); }
          else if (isOp('=')) { next(); gens.push({ t: 'let', pat: pat, e: expr() }); }
          else err('\'<-\' expected but ' + desc(peek()) + ' found');
        }
        skipNL();
      }
      next(); nl1();
      if (isId('yield')) { next(); nl1(); return { t: 'for', gens: gens, body: expr(), yield: true, line: line }; }
      return { t: 'for', gens: gens, body: expr(), yield: false, line: line };
    }
    function tryExpr() {
      var line = next().line; nl1(); var body = expr(); var cases = null, fin = null;
      var save = p; skipNL();
      if (isId('catch')) { next(); nl1(); cases = caseBlock(); save = p; skipNL(); } else p = save;
      save = p; skipNL();
      if (isId('finally')) { next(); nl1(); fin = expr(); } else p = save;
      return { t: 'try', body: body, cases: cases, fin: fin, line: line };
    }
    function caseBlock() {
      expect('{'); skipNL(); var cases = [];
      while (!isOp('}')) {
        if (!isId('case')) err('\'case\' expected but ' + desc(peek()) + ' found');
        next(); var pat = pattern(); var guard = null;
        if (isId('if')) { next(); guard = infix(0); }
        expect('=>'); skipNL();
        var body = [];
        while (!isId('case') && !isOp('}')) { var s = statement(false); if (s) body.push(s); skipNL(); }
        cases.push({ pat: pat, guard: guard, body: body });
      }
      next();
      return cases;
    }
    function pattern() {
      var p1 = pattern1();
      if (isOp('|')) { var alts = [p1]; while (isOp('|')) { next(); alts.push(pattern1()); } return { t: 'alt', alts: alts }; }
      return p1;
    }
    function pattern1() {
      var p0 = patternSimple();
      if (isOp('::')) { next(); return { t: 'cons', h: p0, tl: pattern1() }; }
      return p0;
    }
    function patternSimple() {
      var t = next();
      if (t.k === 'num') return { t: 'lit', v: t.dbl ? new Dbl(t.v) : t.v };
      if (t.k === 'op' && t.v === '-' && peek().k === 'num') { var nn = next(); return { t: 'lit', v: nn.dbl ? new Dbl(-nn.v) : -nn.v }; }
      if (t.k === 'str') return { t: 'lit', v: t.v };
      if (t.k === 'char') return { t: 'lit', v: new Chr(t.v) };
      if (t.k === 'op' && t.v === '(') { var items = []; while (!isOp(')')) { items.push(pattern()); if (isOp(',')) next(); } next(); return items.length === 1 ? items[0] : { t: 'tuple', items: items }; }
      if (t.k === 'id') {
        if (t.v === '_') { if (isOp(':')) { next(); return { t: 'typed', name: null, type: skipType() }; } if (isOp('*')) { next(); return { t: 'rest' }; } return { t: 'wild' }; }
        if (t.v === 'true' || t.v === 'false') return { t: 'lit', v: t.v === 'true' };
        if (t.v === 'null') return { t: 'lit', v: null };
        var name = t.v;
        while (isOp('.') && peek(1).k === 'id') { next(); name += '.' + next().v; }
        if (isOp('@')) { next(); return { t: 'at', name: name, p: pattern1() }; }
        if (isOp(':') && /^[a-z]/.test(name)) { next(); return { t: 'typed', name: name, type: skipType() }; }
        if (isOp('(')) { next(); var args = []; while (!isOp(')')) { args.push(pattern()); if (isOp(',')) next(); } next(); return { t: 'extract', name: name, args: args }; }
        if (/^[a-z]/.test(name) && name.indexOf('.') < 0) return { t: 'bind', name: name };
        return { t: 'const', name: name };
      }
      err('pattern expected but ' + desc(t) + ' found', t);
    }
    function infix(minPrec) {
      var l = prefix();
      return infixRest(l, minPrec);
    }
    function infixRest(l, minPrec) {
      for (;;) {
        if (!isInfixOp()) return l;
        var op = peek().v, pr = PREC(op);
        if (pr < minPrec) return l;
        // a word like "map" used infix needs something after it
        var line = next().line; nl1();
        var rightAssoc = op[op.length - 1] === ':';
        var r;
        if (/^[A-Za-z]/.test(op) && !/^(to|until|by)$/.test(op)) { r = prefix(); r = wrapPlaceholder(r); l = { t: 'call', obj: l, name: op, args: [r], line: line }; continue; }
        r = rightAssoc ? infix(pr) : infix(pr + 1);
        l = { t: 'bin', op: op, a: l, b: r, line: line };
      }
    }
    function prefix() {
      if (isOp('-')) { next(); var e = prefix(); return e.t === 'num' ? { t: 'num', v: -e.v, dbl: e.dbl } : { t: 'neg', e: e }; }
      if (isOp('!')) { next(); return { t: 'not', e: prefix() }; }
      if (isOp('+')) { next(); return prefix(); }
      if (isOp('~')) { next(); return { t: 'bnot', e: prefix() }; }
      return postfixOps(primary());
    }
    function callArgs() {
      expect('('); nl1(); var args = [];
      while (!isOp(')')) {
        var a;
        if (peek().k === 'id' && isOp('=', 1) && !isOp('==', 1)) { var nm = next().v; next(); a = expr(); a = wrapPlaceholder(a); a.named = nm; }
        else { a = expr(); a = wrapPlaceholder(a); }
        if (isOp(':') && isOp('_', 1)) { next(); next(); if (isOp('*')) next(); a = { t: 'splat', e: a }; }
        args.push(a);
        nl1();
        if (isOp(',')) { next(); nl1(); } else if (!isOp(')')) err('\')\' expected but ' + desc(peek()) + ' found');
      }
      next();
      return args;
    }
    function hasPlaceholder(e) {
      if (!e || typeof e !== 'object') return false;
      if (e.t === 'ph') return true;
      if (e.t === 'lambda' || e.t === 'block' || e.t === 'match' && false) return false;
      for (var k in e) { if (k === 'args' && e.t === 'call' && e.args.some(function (a) { return a.wrapped; })) continue; var v = e[k]; if (Array.isArray(v)) { if (v.some(hasPlaceholder)) return true; } else if (v && typeof v === 'object' && v.t && hasPlaceholder(v)) return true; }
      return false;
    }
    function wrapPlaceholder(e) {
      if (e.t === 'ph') return e;
      if (!hasPlaceholder(e)) return e;
      var count = 0;
      (function number(x) { if (!x || typeof x !== 'object') return; if (x.t === 'ph') { x.idx = count++; return; } if (x.t === 'lambda' || x.wrapped) return; for (var k in x) { var v = x[k]; if (Array.isArray(v)) v.forEach(number); else if (v && typeof v === 'object' && v.t) number(v); } })(e);
      var ps = []; for (var i = 0; i < count; i++) ps.push({ name: '_$' + i });
      return { t: 'lambda', params: ps, body: e, wrapped: true };
    }
    function postfixOps(e) {
      for (;;) {
        if (isOp('.')) {
          next(); nl1(); var nt = next(); if (nt.k !== 'id') err('identifier expected but ' + desc(nt) + ' found', nt);
          var name = nt.v; typeParams();
          if (isOp('(')) { e = { t: 'call', obj: e, name: name, args: callArgs(), line: nt.line }; }
          else if (isOp('{')) { e = { t: 'call', obj: e, name: name, args: [braceArg()], line: nt.line }; }
          else e = { t: 'member', obj: e, name: name, line: nt.line };
          continue;
        }
        if (isOp('(') && e.t === 'call' && /^(foldLeft|foldRight|scanLeft|fold)$/.test(e.name) && !e.curried) { e.args = e.args.concat(callArgs()); e.curried = true; continue; }
        if (isOp('(')) { e = { t: 'apply', f: e, args: callArgs(), line: peek().line }; continue; }
        if (isOp('[') ) { typeParams(); continue; }
        if (isOp('{') && (e.t === 'apply' || e.t === 'call' || e.t === 'name' && !/^(if|else)$/.test(e.name) && e.allowBrace)) { var ba = braceArg(); if (e.t === 'name') e = { t: 'apply', f: e, args: [ba] }; else e.args = e.args.concat([ba]); continue; }
        return e;
      }
    }
    function braceArg() {
      // { x => ... } / { case ... } / { block }
      var save = p; next(); skipNL();
      if (isId('case')) { p = save; var cs = caseBlock(); return { t: 'lambda', params: [{ name: '_$pf' }], body: { t: 'match', e: { t: 'name', name: '_$pf' }, cases: cs }, pf: true }; }
      var lam = tryLambdaInBraces();
      if (lam) return lam;
      p = save;
      var b = block();
      var be = { t: 'block', body: b };
      if (b.length === 1 && b[0].t === 'expr' && hasPlaceholder(b[0].e)) return wrapPlaceholder(b[0].e);
      return be;
    }
    function tryLambdaInBraces() {
      var save = p;
      var lamStart = tryLambdaHead();
      if (!lamStart) { p = save; return null; }
      var stmts = []; skipNL();
      while (!isOp('}')) { var s = statement(false); if (s) stmts.push(s); skipNL(); }
      next();
      return { t: 'lambda', params: lamStart, body: stmts.length === 1 && stmts[0].t === 'expr' ? stmts[0].e : { t: 'block', body: stmts } };
    }
    function tryLambdaHead() {
      var t = peek();
      if (t.k === 'id' && t.v !== '_' && isOp('=>', 1)) { next(); next(); return [{ name: t.v }]; }
      if (t.k === 'id' && isOp(':', 1)) { var s0 = p; next(); next(); try { skipType(); } catch (e) { p = s0; return null; } if (isOp('=>')) { next(); return [{ name: t.v }]; } p = s0; return null; }
      if (isOp('(')) {
        var d = 0, k = p;
        for (; k < toks.length; k++) { var x = toks[k]; if (x.k === 'op' && x.v === '(') d++; else if (x.k === 'op' && x.v === ')') { d--; if (!d) break; } }
        if (toks[k + 1] && toks[k + 1].k === 'op' && toks[k + 1].v === '=>') {
          next(); var ps = [];
          while (!isOp(')')) { var nm = next(); if (nm.k !== 'id') return null; if (isOp(':')) { next(); skipType(); } ps.push({ name: nm.v }); if (isOp(',')) next(); }
          next(); next(); return ps;
        }
      }
      return null;
    }
    function primary() {
      var t = next();
      switch (t.k) {
        case 'num': return { t: 'num', v: t.v, dbl: t.dbl };
        case 'str': return { t: 'str', v: t.v };
        case 'char': return { t: 'char', v: t.v };
        case 'istr': return { t: 'istr', kind: t.kind, parts: t.parts.map(function (x) { if (typeof x === 'string') return x; var sub = parse(x.code, (x.line || t.line) - 1); var st = sub[0]; return { e: st && st.t === 'expr' ? st.e : { t: 'unit' }, fmt: x.fmt }; }), line: t.line };
        case 'id': {
          switch (t.v) {
            case 'true': return { t: 'lit', v: true };
            case 'false': return { t: 'lit', v: false };
            case 'null': return { t: 'lit', v: null };
            case 'this': return { t: 'this' };
            case 'super': return { t: 'super' };
            case '_': return { t: 'ph' };
            case 'new': {
              var tn = peek().v; skipType();
              var args = isOp('(') ? callArgs() : [];
              var body = null; if (isOp('{')) body = block();
              return { t: 'new', type: tn, args: args, body: body, line: t.line };
            }
          }
          var nameNode = { t: 'name', name: t.v, line: t.line, allowBrace: true };
          return nameNode;
        }
        case 'op':
          if (t.v === '(') {
            nl1();
            if (isOp(')')) { next(); return { t: 'unit' }; }
            var e = expr(); e = wrapPlaceholderInParens(e); nl1();
            if (isOp(',')) { var items = [e]; while (isOp(',')) { next(); nl1(); items.push(expr()); nl1(); } expect(')'); return { t: 'tuple', items: items }; }
            expect(')'); return { t: 'paren', e: e };
          }
          if (t.v === '{') {
            p--;
            var save = p; next(); skipNL();
            if (isId('case')) { p = save; var cs = caseBlock(); return { t: 'lambda', params: [{ name: '_$pf' }], body: { t: 'match', e: { t: 'name', name: '_$pf' }, cases: cs } }; }
            p = save;
            return { t: 'block', body: block() };
          }
          break;
        case 'nl': err('illegal start of simple expression (something is missing at the end of the line)', t); break;
        case 'eof': err('illegal start of simple expression (something is missing at the end)', t); break;
      }
      err('illegal start of simple expression: ' + desc(t), t);
    }
    function wrapPlaceholderInParens(e) { return e; }
    return program();
  }

  /* ---------- interpreter ---------- */
  function run(code, stdin) {
    var out = '', steps = 0, MAX = 2e7, curLine = 0;
    var inLines = (stdin || '').length ? stdin.replace(/\n$/, '').split('\n') : [];
    function tick() { if (++steps > MAX) throw new Timeout(); }
    function write(s) { out += s; if (out.length > 200000) { out = out.slice(0, 200000) + '\n...(too much output, stopped)'; throw new Timeout(); } }
    function rt(type, msg) { throw new SThrow(new Exc(type, msg), curLine); }
    function Env(parent) { this.vars = new Map(); this.parent = parent; }
    Env.prototype.find = function (n) { for (var e = this; e; e = e.parent) if (e.vars.has(n)) return e; return null; };
    var globals = new Env(null);
    var classes = Object.create(null);

    function show(v) {
      if (v === UNIT) return '()';
      if (v === null) return 'null';
      if (typeof v === 'string') return v;
      if (typeof v === 'number') return String(v);
      if (typeof v === 'boolean') return String(v);
      if (v instanceof Dbl) return javaDouble(v.v);
      if (v instanceof Chr) return v.c;
      if (v instanceof SList) { if (v.kind === 'Array') return '[' + (v.a.length && typeof v.a[0] === 'number' ? 'I' : v.a.length && typeof v.a[0] === 'string' ? 'Ljava.lang.String;' : 'Ljava.lang.Object;') + '@' + hashes[(v.id || (v.id = ++ids)) % hashes.length]; if (v.kind === 'Range') return v.desc || 'Range ' + (v.a.length ? v.a[0] + ' to ' + v.a[v.a.length - 1] : '0 until 0'); return (v.kind === 'Set' && v.a.length > 4 ? 'HashSet' : v.kind) + '(' + v.a.map(show).join(', ') + ')'; }
      if (v instanceof SMap) return (v.kind === 'Map' && v.m.size > 4 ? 'HashMap' : v.kind) + '(' + v.entries().map(function (e) { return show(e[0]) + ' -> ' + show(e[1]); }).join(', ') + ')';
      if (v instanceof Tuple) return '(' + v.a.map(show).join(',') + ')';
      if (v instanceof Some) return 'Some(' + show(v.v) + ')';
      if (v === None) return 'None';
      if (v instanceof Fn || v instanceof NativeFn) return '<function' + (v.params ? v.params.length : v.arity || 1) + '>';
      if (v instanceof Exc) return 'java.lang.' + v.type + (v.message !== null ? ': ' + v.message : '');
      if (v instanceof SObj) {
        var ts = findMethod(v.cls, 'toString');
        if (ts) return show(invoke(ts, [], v));
        if (v.cls.isEnumCase) return v.cls.name;
        if (v.cls.isCase) return v.cls.name + (v.cls.isObject ? '' : '(' + v.cls.ctorNames.map(function (k) { return show(v.f.get(k)); }).join(',') + ')');
        if (v.cls.isObject) return v.cls.name + '$@' + hashes[v.id % hashes.length];
        return v.cls.name + '@' + hashes[v.id % hashes.length];
      }
      return String(v);
    }

    // ----- arithmetic -----
    function arith(op, a, b) {
      if (op === '+') {
        if (typeof a === 'string' || typeof b === 'string') { if (typeof a === 'string' || isNum(a) || a === null || typeof a === 'boolean' || a instanceof SObj || a instanceof SList || a instanceof Tuple) return show(a) + show(b); }
      }
      if (op === '*' && typeof a === 'string') return a.repeat(Math.max(0, nv(b)));
      if (op === '++') {
        if (typeof a === 'string') return a + (b instanceof SList ? b.a.map(show).join('') : show(b));
        if (a instanceof SList) return new SList(a.kind === 'Range' ? 'Vector' : a.kind, a.a.concat(iter(b)));
        if (a instanceof SMap) { var m = a.copy(); iter(b).forEach(function (t) { m.set(t.a[0], t.a[1]); }); return m; }
      }
      if (op === '::') { if (!(b instanceof SList)) rt('MatchError', '::  needs a List on the right'); return new SList('List', [a].concat(b.a)); }
      if (op === ':+') { if (a instanceof SList) return new SList(a.kind === 'Range' ? 'Vector' : a.kind, a.a.concat([b])); }
      if (op === '+:') { if (b instanceof SList) return new SList(b.kind === 'Range' ? 'Vector' : b.kind, [a].concat(b.a)); }
      if (op === '+' && a instanceof SMap) { var m2 = a.copy(); if (b instanceof Tuple) m2.set(b.a[0], b.a[1]); return m2; }
      if (op === '+' && a instanceof SList && a.kind === 'Set') { return a.a.some(function (x) { return eq(x, b); }) ? a : new SList('Set', a.a.concat([b])); }
      if (op === '-' && a instanceof SMap) { var m3 = a.copy(); m3.m.delete(key(b)); return m3; }
      if (op === '-' && a instanceof SList && a.kind === 'Set') return new SList('Set', a.a.filter(function (x) { return !eq(x, b); }));
      if (!isNum(a) || !isNum(b)) {
        if (op === '+' && (a === null || b === null)) return show(a) + show(b);
        rt('TypeError', 'value ' + op + ' is not a member of ' + typeName(a) + (isNum(a) ? ' (with a ' + typeName(b) + ')' : ''));
      }
      var isD = a instanceof Dbl || b instanceof Dbl, x = nv(a), y = nv(b);
      switch (op) {
        case '+': return isD ? new Dbl(x + y) : x + y;
        case '-': return isD ? new Dbl(x - y) : wrap32(x - y);
        case '*': return isD ? new Dbl(x * y) : wrap32(Math.imul ? x * y : x * y);
        case '/': if (isD) return new Dbl(x / y); if (y === 0) rt('ArithmeticException', '/ by zero'); return Math.trunc(x / y);
        case '%': if (isD) return new Dbl(x % y); if (y === 0) rt('ArithmeticException', '/ by zero'); return x % y;
        case '&': return x & y; case '|': return x | y; case '^': return x ^ y; case '<<': return x << y; case '>>': return x >> y;
      }
      rt('TypeError', 'unknown operator ' + op);
    }
    function wrap32(v) { if (v > 2147483647 || v < -2147483648) { if (Math.abs(v) < 9.2e18) return v; } return v; }
    function typeName(v) {
      if (v === null) return 'Null'; if (v === UNIT) return 'Unit';
      if (typeof v === 'number') return 'Int'; if (v instanceof Dbl) return 'Double'; if (typeof v === 'string') return 'String'; if (typeof v === 'boolean') return 'Boolean'; if (v instanceof Chr) return 'Char';
      if (v instanceof SList) return v.kind + '[' + (v.a.length ? typeName(v.a[0]) : 'Nothing') + ']';
      if (v instanceof SMap) return 'Map'; if (v instanceof Tuple) return 'Tuple' + v.a.length; if (v instanceof Some) return 'Some'; if (v === None) return 'None';
      if (v instanceof SObj) return v.cls.name; if (v instanceof Fn) return 'Function';
      return 'Any';
    }
    function truthy(v) { if (typeof v !== 'boolean') rt('TypeError', 'type mismatch: found ' + typeName(v) + ', required Boolean'); return v; }
    function iter(v) {
      if (v instanceof SList) return v.a;
      if (v instanceof SMap) return v.entries().map(function (e) { return new Tuple([e[0], e[1]]); });
      if (typeof v === 'string') return v.split('').map(function (c) { return new Chr(c); });
      if (v instanceof Some) return [v.v];
      if (v === None) return [];
      rt('TypeError', 'value of type ' + typeName(v) + ' is not a collection');
    }
    function mkRange(a, b, incl, step) {
      var s = step === undefined ? 1 : nv(step); if (s === 0) rt('IllegalArgumentException', 'step cannot be 0');
      var lo = nv(a), hi = nv(b), arr = [];
      if (Math.abs((hi - lo) / s) > 1e7) rt('OutOfMemoryError', 'range too big');
      if (s > 0) for (var i = lo; incl ? i <= hi : i < hi; i += s) arr.push(i); else for (var j = lo; incl ? j >= hi : j > hi; j += s) arr.push(j);
      var r = new SList('Range', arr);
      r.desc = (lo === nv(a) ? 'Range ' + lo + (incl ? ' to ' : ' until ') + hi : '') + (s !== 1 ? ' by ' + s : '');
      return r;
    }

    // ----- functions -----
    var depth = 0;
    function callFn(f, args) {
      if (f instanceof NativeFn) return f.fn(args);
      if (f instanceof Fn) {
        var env = new Env(f.env);
        var ps = f.params;
        if (ps.length > 1 && args.length === 1 && args[0] instanceof Tuple && args[0].a.length === ps.length) args = args[0].a;
        for (var i = 0; i < ps.length; i++) {
          var a = args[i];
          if (a === undefined) { if (ps[i].def) a = evalExpr(ps[i].def, env, f.self); else if (f.isMethod) rt('TypeError', 'not enough arguments for method ' + f.name + ': missing ' + ps[i].name); else a = UNIT; }
          if (ps[i].type === 'Double' && typeof a === 'number') a = new Dbl(a);
          env.vars.set(ps[i].name, { v: a });
        }
        if (f.isMethod && args.length > ps.length) rt('TypeError', 'too many arguments (found ' + args.length + ', expected ' + ps.length + ') for method ' + f.name);
        depth++; if (depth > 2500) { depth = 0; rt('StackOverflowError', 'too many nested calls (does a function keep calling itself forever?)'); }
        try { var r = evalExpr(f.body, env, f.self); if (f.rtype === 'Double' && typeof r === 'number') r = new Dbl(r); if (f.rtype === 'Unit') r = UNIT; return r; }
        catch (e) { if (e instanceof RetSig && f.isMethod) { var rv = e.v; if (f.rtype === 'Double' && typeof rv === 'number') rv = new Dbl(rv); return rv; } throw e; }
        finally { depth--; }
      }
      if (f instanceof SList) return idx(f, args[0]);
      if (f instanceof SMap) { var e2 = f.get(args[0]); if (!e2) { if (f.defaultVal !== undefined) return f.defaultVal; rt('NoSuchElementException', 'key not found: ' + show(args[0])); } return e2[1]; }
      if (typeof f === 'string') return new Chr(idxStr(f, args[0]));
      if (f instanceof SObj) { var ap = findMethod(f.cls, 'apply'); if (ap) return invoke(ap, args, f); }
      rt('TypeError', typeName(f) + ' does not take parameters');
    }
    function idx(l, i) { var n = nv(i); if (n < 0 || n >= l.a.length || !Number.isInteger(n)) rt('IndexOutOfBoundsException', n + (l.kind === 'Array' ? '' : ' is out of bounds (min 0, max ' + (l.a.length - 1) + ')')); return l.a[n]; }
    function idxStr(s, i) { var n = nv(i); if (n < 0 || n >= s.length) rt('StringIndexOutOfBoundsException', 'index ' + n + ', length ' + s.length); return s[n]; }
    function findMethod(cls, name) { for (var c = cls; c; c = c.parent) { if (c.methods[name] && !c.methods[name].abstract) return c.methods[name]; for (var i = 0; i < c.traits.length; i++) { var m = findMethod(c.traits[i], name); if (m) return m; } } return null; }
    function invoke(m, args, self) { var f = new Fn(m.params, m.body, m.env, self, m.name); f.isMethod = true; f.rtype = m.rtype; return callFn(f, args); }

    // ----- classes -----
    function defineClass(node, env) {
      var cls = new SClass(node);
      cls.ctorNames = node.cparams.map(function (p) { return p.name; });
      cls.env = env;
      cls.isObject = node.kind === 'object';
      cls.isTrait = node.kind === 'trait';
      classes[node.name] = cls;
      node.body.forEach(function (s) { if (s.t === 'def') cls.methods[s.name] = { params: s.params, body: s.body || { t: 'unit' }, env: env, name: s.name, rtype: s.rtype, abstract: !s.body }; });
      var linkParents = function () {
        if (node.ext && classes[node.ext]) { var pc = classes[node.ext]; if (pc.isTrait) cls.traits.push(pc); else cls.parent = pc; }
        node.withs.forEach(function (w) { if (classes[w]) cls.traits.push(classes[w]); });
      };
      linkParents();
      if (cls.isObject) {
        var o = newInstance(cls, []);
        env.vars.set(node.name, { v: o });
        cls.instance = o;
      } else env.vars.set(node.name, { v: { classRef: cls } });
      return cls;
    }
    function newInstance(cls, args, body) {
      var o = new SObj(cls);
      initFields(o, cls, args);
      if (body) { var anon = new SClass({ name: cls.name, cparams: [], body: body, withs: [] }); anon.parent = cls; anon.ctorNames = []; body.forEach(function (s) { if (s.t === 'def') anon.methods[s.name] = { params: s.params, body: s.body, env: globals, name: s.name, rtype: s.rtype }; }); o.cls = anon; anon.methods && body.forEach(function (s) { if (s.t === 'val') runBodyStmt(s, o); }); }
      return o;
    }
    function initFields(o, cls, args) {
      var env = new Env(cls.env);
      if (cls.parent) {
        var pargs = (cls.decl.extArgs || []).map(function (a) { return a; });
        var envForArgs = new Env(cls.env);
        cls.decl.cparams.forEach(function (p, i) { envForArgs.vars.set(p.name, { v: args[i] !== undefined ? args[i] : p.def ? evalExpr(p.def, envForArgs, o) : UNIT }); });
        initFields(o, cls.parent, pargs.map(function (a) { return evalExpr(a, envForArgs, o); }));
      }
      cls.traits.forEach(function (t) { t.decl.body.forEach(function (s) { if (s.t === 'val' && s.init) runBodyStmt(s, o); }); });
      var ps = cls.decl.cparams;
      if (args.length > ps.length) rt('TypeError', 'too many arguments for constructor ' + cls.name + ' (found ' + args.length + ', expected ' + ps.length + ')');
      ps.forEach(function (p, i) {
        var v = args[i];
        if (v === undefined) { if (p.def) v = evalExpr(p.def, env, o); else rt('TypeError', 'not enough arguments for constructor ' + cls.name + ': missing ' + p.name); }
        if (p.type === 'Double' && typeof v === 'number') v = new Dbl(v);
        o.f.set(p.name, v);
        if (!cls.isCase && !p.isVal && !p.isVar) o.priv = (o.priv || {}), o.priv[p.name] = true;
      });
      cls.decl.body.forEach(function (s) { if (s.t !== 'def' && s.t !== 'class') runBodyStmt(s, o); if (s.t === 'class') defineClass(s, globals); });
    }
    function runBodyStmt(s, o) {
      var env = new Env(o.cls.env || globals);
      if (s.t === 'val') { var v = s.init ? evalExpr(s.init, env, o) : UNIT; if (s.type === 'Double' && typeof v === 'number') v = new Dbl(v); if (s.pat.t === 'bind') { o.f.set(s.pat.name, v); if (s.mutable) (o.mut = o.mut || {})[s.pat.name] = true; } return; }
      if (s.t === 'expr') evalExpr(s.e, env, o);
    }

    // ----- name lookup -----
    function lookup(name, env, self) {
      var e = env.find(name);
      if (e) { var cell = e.vars.get(name); if (cell.isDef && cell.v.plists && cell.v.plists.length === 0) return callFn(cell.v, []); if (cell.lazy) { cell.v = evalExpr(cell.lazy, cell.env, cell.self); cell.lazy = null; } return cell.v; }
      if (self) {
        if (self.f.has(name)) return self.f.get(name);
        var m = findMethod(self.cls, name);
        if (m) { if (!m.params.length && !(m.plists && m.plists.length)) return invoke(m, [], self); var bf = new Fn(m.params, m.body, m.env, self, name); bf.isMethod = true; bf.rtype = m.rtype; return bf; }
      }
      var b = builtinName(name);
      if (b !== undefined) return b;
      rt('CompileError', 'Not found: ' + name);
    }
    function builtinName(name) {
      switch (name) {
        case 'None': return None;
        case 'Nil': return new SList('List', []);
        case 'math': case 'Math': return { mathObj: true };
        case 'StdIn': case 'scala': return { stdin: true };
        case 'readLine': return new NativeFn('readLine', function (a) { if (a.length) write(show(a[0])); return inLines.length ? inLines.shift() : null; });
        case 'readInt': return new NativeFn('readInt', function () { return parseIntStrict(readLineOr()); });
        case 'readDouble': return new NativeFn('readDouble', function () { var s = readLineOr(); var d = parseFloat(s); if (isNaN(d)) rt('NumberFormatException', 'For input string: "' + s + '"'); return new Dbl(d); });
        case 'List': case 'Vector': case 'Seq': case 'Array': case 'Set': case 'ArrayBuffer': case 'ListBuffer': case 'IndexedSeq': case 'Map': case 'HashMap': case 'Some': case 'Option': case 'Range': case 'String': case 'Integer': case 'Int': case 'Double': case 'Character': case 'Char': case 'Iterator': case 'mutable': case 'collection': case 'TreeMap': case 'SortedMap':
          return { companion: name };
        case 'println': return new NativeFn('println', function (a) { write((a.length ? show(a[0]) : '') + '\n'); return UNIT; });
        case 'print': return new NativeFn('print', function (a) { write(show(a[0])); return UNIT; });
        case 'printf': return new NativeFn('printf', function (a) { write(jformat(show(a[0]), a.slice(1))); return UNIT; });
        case 'identity': return new NativeFn('identity', function (a) { return a[0]; });
        case 'Thread': return { thread: true };
        case 'System': return { system: true };
        case 'Console': return { console: true };
      }
      return undefined;
    }
    function readLineOr() { if (!inLines.length) rt('EOFException', 'Console has reached end of input'); return inLines.shift(); }
    function parseIntStrict(s) { if (!/^\s*[+-]?\d+\s*$/.test(s)) rt('NumberFormatException', 'For input string: "' + s + '"'); return parseInt(s, 10); }

    // ----- java-style format -----
    function jformat(fmt, args) {
      var ai = 0;
      return fmt.replace(/%([-#+ 0,(]*)(\d+)?(?:\.(\d+))?([sdfnxXbceEgo%])/g, function (m, flg, w, pr, conv) {
        if (conv === '%') return '%';
        if (conv === 'n') return '\n';
        var v = args[ai++], s;
        switch (conv) {
          case 'd': { if (!(typeof v === 'number')) rt('IllegalFormatConversionException', 'd != ' + (v instanceof Dbl ? 'java.lang.Double' : 'java.lang.String')); s = String(Math.abs(v)); if (/,/.test(flg)) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); s = (v < 0 ? '-' : /\+/.test(flg) ? '+' : '') + s; break; }
          case 'f': case 'e': case 'E': { if (!isNum(v) || v instanceof Chr) rt('IllegalFormatConversionException', conv + ' != java.lang.' + (typeof v === 'string' ? 'String' : 'Object')); var x = nv(v); s = conv === 'f' ? Math.abs(x).toFixed(pr === undefined ? 6 : +pr) : Math.abs(x).toExponential(pr === undefined ? 6 : +pr).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); if (/,/.test(flg)) { var pp = s.split('.'); pp[0] = pp[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); s = pp.join('.'); } s = (x < 0 ? '-' : /\+/.test(flg) ? '+' : '') + s; break; }
          case 'x': case 'X': s = (nv(v) >>> 0).toString(16); if (conv === 'X') s = s.toUpperCase(); break;
          case 'o': s = (nv(v) >>> 0).toString(8); break;
          case 'c': s = v instanceof Chr ? v.c : String.fromCharCode(nv(v)); break;
          case 'b': s = String(v === true); break;
          default: s = show(v); if (pr !== undefined) s = s.slice(0, +pr);
        }
        if (w && s.length < +w) s = /-/.test(flg) ? s.padEnd(+w) : /0/.test(flg) ? (s[0] === '-' ? '-' + s.slice(1).padStart(+w - 1, '0') : s.padStart(+w, '0')) : s.padStart(+w);
        return s;
      });
    }

    // ----- built-in methods -----
    function cf(f) { return function () { return callFn(f, Array.prototype.slice.call(arguments)); }; }
    function wrapList(kind, arr) { return new SList(kind === 'Range' ? 'Vector' : kind, arr); }
    function listMethod(l, name, args) {
      var A = l.a, f = args[0], K = l.kind === 'Range' ? 'Vector' : l.kind;
      switch (name) {
        case 'length': case 'size': return A.length;
        case 'isEmpty': return A.length === 0;
        case 'nonEmpty': return A.length > 0;
        case 'head': if (!A.length) rt('NoSuchElementException', 'head of empty list'); return A[0];
        case 'headOption': return A.length ? new Some(A[0]) : None;
        case 'last': if (!A.length) rt('NoSuchElementException', 'last of empty list'); return A[A.length - 1];
        case 'lastOption': return A.length ? new Some(A[A.length - 1]) : None;
        case 'tail': if (!A.length) rt('UnsupportedOperationException', 'tail of empty list'); return new SList(K, A.slice(1));
        case 'init': return new SList(K, A.slice(0, -1));
        case 'apply': return idx(l, f);
        case 'map': return new SList(K === 'Set' ? 'Set' : K, uniqIf(K, A.map(function (x) { tick(); return callFn(f, [x]); })));
        case 'flatMap': return new SList(K, A.reduce(function (acc, x) { return acc.concat(iter(callFn(f, [x]))); }, []));
        case 'flatten': return new SList(K, A.reduce(function (acc, x) { return acc.concat(iter(x)); }, []));
        case 'filter': return new SList(K, A.filter(function (x) { tick(); return truthy(callFn(f, [x])); }));
        case 'filterNot': return new SList(K, A.filter(function (x) { return !truthy(callFn(f, [x])); }));
        case 'foreach': A.slice().forEach(function (x) { tick(); callFn(f, [x]); }); return UNIT;
        case 'find': for (var i = 0; i < A.length; i++) if (truthy(callFn(f, [A[i]]))) return new Some(A[i]); return None;
        case 'exists': return A.some(function (x) { return truthy(callFn(f, [x])); });
        case 'forall': return A.every(function (x) { return truthy(callFn(f, [x])); });
        case 'count': return A.filter(function (x) { return truthy(callFn(f, [x])); }).length;
        case 'contains': return A.some(function (x) { return eq(x, f); });
        case 'indexOf': for (var j = 0; j < A.length; j++) if (eq(A[j], f)) return j; return -1;
        case 'indexWhere': for (var j2 = 0; j2 < A.length; j2++) if (truthy(callFn(f, [A[j2]]))) return j2; return -1;
        case 'sum': return A.reduce(function (s, x) { return arith('+', s, x); }, 0);
        case 'product': return A.reduce(function (s, x) { return arith('*', s, x); }, 1);
        case 'max': if (!A.length) rt('UnsupportedOperationException', 'empty.max'); return A.reduce(function (m, x) { return cmp(x, m) > 0 ? x : m; });
        case 'min': if (!A.length) rt('UnsupportedOperationException', 'empty.min'); return A.reduce(function (m, x) { return cmp(x, m) < 0 ? x : m; });
        case 'maxBy': if (!A.length) rt('UnsupportedOperationException', 'empty.maxBy'); return A.reduce(function (m, x) { return cmp(callFn(f, [x]), callFn(f, [m])) > 0 ? x : m; });
        case 'minBy': if (!A.length) rt('UnsupportedOperationException', 'empty.minBy'); return A.reduce(function (m, x) { return cmp(callFn(f, [x]), callFn(f, [m])) < 0 ? x : m; });
        case 'sorted': return new SList(K, A.slice().sort(cmp));
        case 'sortBy': return new SList(K, A.slice().sort(function (x, y) { return cmp(callFn(f, [x]), callFn(f, [y])); }));
        case 'sortWith': return new SList(K, A.slice().sort(function (x, y) { return callFn(f, [x, y]) ? -1 : callFn(f, [y, x]) ? 1 : 0; }));
        case 'reverse': return new SList(K, A.slice().reverse());
        case 'distinct': return new SList(K, A.filter(function (x, i) { return A.findIndex(function (y) { return eq(x, y); }) === i; }));
        case 'take': return new SList(K, A.slice(0, Math.max(0, nv(f))));
        case 'drop': return new SList(K, A.slice(Math.max(0, nv(f))));
        case 'takeRight': return new SList(K, nv(f) ? A.slice(-nv(f)) : []);
        case 'dropRight': return new SList(K, A.slice(0, Math.max(0, A.length - nv(f))));
        case 'takeWhile': { var r = []; for (var t = 0; t < A.length && truthy(callFn(f, [A[t]])); t++) r.push(A[t]); return new SList(K, r); }
        case 'dropWhile': { var d = 0; while (d < A.length && truthy(callFn(f, [A[d]]))) d++; return new SList(K, A.slice(d)); }
        case 'slice': return new SList(K, A.slice(nv(f), nv(args[1])));
        case 'splitAt': return new Tuple([new SList(K, A.slice(0, nv(f))), new SList(K, A.slice(nv(f)))]);
        case 'partition': { var y = [], n = []; A.forEach(function (x) { (truthy(callFn(f, [x])) ? y : n).push(x); }); return new Tuple([new SList(K, y), new SList(K, n)]); }
        case 'span': { var s1 = 0; while (s1 < A.length && truthy(callFn(f, [A[s1]]))) s1++; return new Tuple([new SList(K, A.slice(0, s1)), new SList(K, A.slice(s1))]); }
        case 'groupBy': { var g = new SMap('HashMap'); A.forEach(function (x) { var k = callFn(f, [x]); var e = g.get(k); if (e) e[1].a.push(x); else g.set(k, new SList(K, [x])); }); g.kind = 'Map'; return g; }
        case 'foldLeft': { var acc = f; var fn = args[1]; A.forEach(function (x) { tick(); acc = callFn(fn, [acc, x]); }); return acc; }
        case 'foldRight': { var acc2 = f; var fn2 = args[1]; A.slice().reverse().forEach(function (x) { acc2 = callFn(fn2, [x, acc2]); }); return acc2; }
        case 'reduce': case 'reduceLeft': { if (!A.length) rt('UnsupportedOperationException', 'empty.reduceLeft'); var a2 = A[0]; for (var q = 1; q < A.length; q++) a2 = callFn(f, [a2, A[q]]); return a2; }
        case 'zip': { var o = iter(f); var z = []; for (var w = 0; w < Math.min(A.length, o.length); w++) z.push(new Tuple([A[w], o[w]])); return new SList(K, z); }
        case 'zipWithIndex': return new SList(K, A.map(function (x, i) { return new Tuple([x, i]); }));
        case 'mkString': { if (args.length === 3) return show(args[0]) + A.map(show).join(show(args[1])) + show(args[2]); return A.map(show).join(args.length ? show(f) : ''); }
        case 'toList': return new SList('List', A.slice());
        case 'toVector': case 'toSeq': case 'toIndexedSeq': return new SList(name === 'toList' ? 'List' : 'Vector', A.slice());
        case 'toArray': return new SList('Array', A.slice());
        case 'toSet': return new SList('Set', A.filter(function (x, i) { return A.findIndex(function (y) { return eq(x, y); }) === i; }));
        case 'toBuffer': return new SList('ArrayBuffer', A.slice());
        case 'toMap': { var m = new SMap('Map'); A.forEach(function (t) { m.set(t.a[0], t.a[1]); }); return m; }
        case 'updated': { var u = A.slice(); u[nv(f)] = args[1]; return new SList(K, u); }
        case 'grouped': { var gs = [], sz = nv(f); for (var gi = 0; gi < A.length; gi += sz) gs.push(new SList(K, A.slice(gi, gi + sz))); return new SList('List', gs); }
        case 'sliding': { var sl = [], sz2 = nv(f); for (var si = 0; si + sz2 <= A.length; si++) sl.push(new SList(K, A.slice(si, si + sz2))); return new SList('List', sl); }
        case 'collect': { var res = []; A.forEach(function (x) { try { res.push(callFn(f, [x])); } catch (e) { if (!(e instanceof SThrow && e.v.type === 'MatchError')) throw e; } }); return new SList(K, res); }
        case 'scanLeft': { var sa = [f], ac = f; A.forEach(function (x) { ac = callFn(args[1], [ac, x]); sa.push(ac); }); return new SList(K, sa); }
        case 'union': case 'concat': return arith('++', l, f);
        case 'intersect': return new SList(K, A.filter(function (x) { return iter(f).some(function (y) { return eq(x, y); }); }));
        case 'diff': return new SList(K, A.filter(function (x) { return !iter(f).some(function (y) { return eq(x, y); }); }));
        case 'appended': return arith(':+', l, f);
        case 'prepended': return arith('+:', f, l);
        case 'iterator': return l;
        case 'equals': return eq(l, f);
        case 'reverseIterator': return new SList(K, A.slice().reverse());
        case 'lift': return nv(f) >= 0 && nv(f) < A.length ? new Some(A[nv(f)]) : None;
        case 'getOrElse': return nv(f) >= 0 && nv(f) < A.length ? A[nv(f)] : args[1];
        case 'indices': return mkRange(0, A.length, false);
        // mutable
        case 'append': case 'addOne': A.push(f); return UNIT;
        case 'prepend': A.unshift(f); return UNIT;
        case 'insert': A.splice(nv(f), 0, args[1]); return UNIT;
        case 'remove': if (nv(f) >= A.length) rt('IndexOutOfBoundsException', nv(f) + ' is out of bounds'); return A.splice(nv(f), 1)[0];
        case 'clear': A.length = 0; return UNIT;
        case 'update': if (nv(f) < 0 || nv(f) >= A.length) rt('ArrayIndexOutOfBoundsException', 'Index ' + nv(f) + ' out of bounds for length ' + A.length); A[nv(f)] = args[1]; return UNIT;
        case 'subsetOf': return A.every(function (x) { return iter(f).some(function (y) { return eq(x, y); }); });
        case 'by': return mkRange(A[0], A[A.length - 1], true, f);
        case 'toString': return show(l);
        case 'hashCode': return A.length;
        case 'sameElements': return eq(new SList('List', A), new SList('List', iter(f)));
        case 'combinations': { var kk = nv(f), outc = []; (function rec(st, cur) { if (cur.length === kk) { outc.push(new SList(K, cur.slice())); return; } for (var ci = st; ci < A.length; ci++) { cur.push(A[ci]); rec(ci + 1, cur); cur.pop(); } })(0, []); return new SList('List', outc); }
        case 'permutations': { var pr = []; (function perm(arr, m) { if (!arr.length) { pr.push(new SList(K, m)); return; } for (var pi = 0; pi < arr.length; pi++) perm(arr.slice(0, pi).concat(arr.slice(pi + 1)), m.concat([arr[pi]])); })(A, []); return new SList('List', pr); }
      }
      return undefined;
    }
    function uniqIf(K, arr) { if (K !== 'Set') return arr; return arr.filter(function (x, i) { return arr.findIndex(function (y) { return eq(x, y); }) === i; }); }
    function mapMethod(m, name, args) {
      var f = args[0];
      var tup = function (e) { return new Tuple([e[0], e[1]]); };
      switch (name) {
        case 'size': return m.m.size;
        case 'isEmpty': return m.m.size === 0;
        case 'nonEmpty': return m.m.size > 0;
        case 'apply': { var e = m.get(f); if (!e) rt('NoSuchElementException', 'key not found: ' + show(f)); return e[1]; }
        case 'get': { var e2 = m.get(f); return e2 ? new Some(e2[1]) : None; }
        case 'getOrElse': { var e3 = m.get(f); return e3 ? e3[1] : args[1]; }
        case 'contains': case 'containsKey': case 'isDefinedAt': return !!m.get(f);
        case 'keys': case 'keySet': return new SList('Set', m.entries().map(function (e) { return e[0]; }));
        case 'values': return new SList('Iterable', m.entries().map(function (e) { return e[1]; }));
        case 'toList': return new SList('List', m.entries().map(tup));
        case 'toSeq': case 'toVector': return new SList('Vector', m.entries().map(tup));
        case 'foreach': m.entries().forEach(function (e) { tick(); callFn(f, [tup(e)]); }); return UNIT;
        case 'map': { var r = m.entries().map(function (e) { return callFn(f, [tup(e)]); }); if (r.every(function (x) { return x instanceof Tuple && x.a.length === 2; })) { var nm = new SMap('Map'); r.forEach(function (t) { nm.set(t.a[0], t.a[1]); }); return nm; } return new SList('List', r); }
        case 'filter': { var fm = new SMap(m.kind); m.entries().forEach(function (e) { if (truthy(callFn(f, [tup(e)]))) fm.set(e[0], e[1]); }); return fm; }
        case 'filterNot': { var fm2 = new SMap(m.kind); m.entries().forEach(function (e) { if (!truthy(callFn(f, [tup(e)]))) fm2.set(e[0], e[1]); }); return fm2; }
        case 'mapValues': case 'view': { if (name === 'view') return m; var mv = new SMap(m.kind); m.entries().forEach(function (e) { mv.set(e[0], callFn(f, [e[1]])); }); return mv; }
        case 'count': return m.entries().filter(function (e) { return truthy(callFn(f, [tup(e)])); }).length;
        case 'exists': return m.entries().some(function (e) { return truthy(callFn(f, [tup(e)])); });
        case 'find': { var es = m.entries(); for (var i = 0; i < es.length; i++) if (truthy(callFn(f, [tup(es[i])]))) return new Some(tup(es[i])); return None; }
        case 'updated': { var u = m.copy(); u.set(f, args[1]); return u; }
        case 'removed': { var rm = m.copy(); rm.m.delete(key(f)); return rm; }
        case 'withDefaultValue': { var wd = m.copy(); wd.defaultVal = f; return wd; }
        case 'mkString': return listMethod(new SList('List', m.entries().map(tup)), 'mkString', args);
        case 'maxBy': case 'minBy': case 'sortBy': case 'foldLeft': case 'toSet': case 'zipWithIndex': case 'sum': case 'groupBy': case 'flatMap': case 'collect': case 'forall': case 'head': case 'partition': case 'sortWith': case 'take': case 'reduce': case 'last':
          return listMethod(new SList('List', m.entries().map(tup)), name, args);
        // mutable
        case 'put': { var old = m.get(f); m.set(f, args[1]); return old ? new Some(old[1]) : None; }
        case 'update': m.set(f, args[1]); return UNIT;
        case 'remove': { var o2 = m.get(f); m.m.delete(key(f)); return o2 ? new Some(o2[1]) : None; }
        case 'getOrElseUpdate': { var g = m.get(f); if (g) return g[1]; var nv2 = callFn(args[1], []); m.set(f, nv2); return nv2; }
        case 'clear': m.m.clear(); return UNIT;
        case 'toMap': { var im = m.copy(); im.mutable = false; im.kind = 'Map'; return im; }
        case 'equals': return eq(m, f);
        case 'toString': return show(m);
      }
      return undefined;
    }
    function strMethod(s, name, args) {
      var f = args[0];
      var chars = function () { return s.split('').map(function (c) { return new Chr(c); }); };
      switch (name) {
        case 'length': case 'size': return s.length;
        case 'toUpperCase': return s.toUpperCase();
        case 'toLowerCase': return s.toLowerCase();
        case 'capitalize': return s.charAt(0).toUpperCase() + s.slice(1);
        case 'reverse': return Array.from(s).reverse().join('');
        case 'trim': case 'strip': return s.trim();
        case 'isEmpty': return s.length === 0;
        case 'nonEmpty': return s.length > 0;
        case 'contains': return s.indexOf(f instanceof Chr ? f.c : show(f)) >= 0;
        case 'startsWith': return s.startsWith(show(f));
        case 'endsWith': return s.endsWith(show(f));
        case 'indexOf': return s.indexOf(f instanceof Chr ? f.c : show(f), args.length > 1 ? nv(args[1]) : 0);
        case 'lastIndexOf': return s.lastIndexOf(f instanceof Chr ? f.c : show(f));
        case 'charAt': case 'apply': return new Chr(idxStr(s, f));
        case 'substring': { var a = nv(f), b = args.length > 1 ? nv(args[1]) : s.length; if (a < 0 || b > s.length || a > b) rt('StringIndexOutOfBoundsException', 'begin ' + a + ', end ' + b + ', length ' + s.length); return s.slice(a, b); }
        case 'replace': return s.split(f instanceof Chr ? f.c : show(f)).join(args[1] instanceof Chr ? args[1].c : show(args[1]));
        case 'replaceAll': return s.replace(new RegExp(show(f), 'g'), show(args[1]));
        case 'split': { var parts = s.split(f instanceof Chr ? f.c : new RegExp(show(f))); while (parts.length && parts[parts.length - 1] === '') parts.pop(); return new SList('Array', parts); }
        case 'toInt': return parseIntStrict(s);
        case 'toIntOption': return /^\s*[+-]?\d+\s*$/.test(s) ? new Some(parseInt(s, 10)) : None;
        case 'toLong': return parseIntStrict(s);
        case 'toDouble': { if (!/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(s)) rt('NumberFormatException', 'For input string: "' + s + '"'); return new Dbl(parseFloat(s)); }
        case 'toDoubleOption': return /^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/.test(s) ? new Some(new Dbl(parseFloat(s))) : None;
        case 'toBoolean': return s.toLowerCase() === 'true';
        case 'toList': return new SList('List', chars());
        case 'toVector': case 'toSeq': return new SList('Vector', chars());
        case 'toArray': case 'toCharArray': return new SList('Array', chars());
        case 'toSet': return listMethod(new SList('List', chars()), 'toSet', []);
        case 'mkString': return s;
        case 'take': return s.slice(0, Math.max(0, nv(f)));
        case 'drop': return s.slice(Math.max(0, nv(f)));
        case 'takeRight': return nv(f) ? s.slice(-nv(f)) : '';
        case 'dropRight': return s.slice(0, Math.max(0, s.length - nv(f)));
        case 'head': if (!s.length) rt('NoSuchElementException', 'next on empty iterator'); return new Chr(s[0]);
        case 'last': return new Chr(s[s.length - 1]);
        case 'tail': return s.slice(1);
        case 'init': return s.slice(0, -1);
        case 'map': { var mm = chars().map(function (c) { return callFn(f, [c]); }); return mm.every(function (x) { return x instanceof Chr; }) ? mm.map(function (x) { return x.c; }).join('') : new SList('Vector', mm); }
        case 'filter': return chars().filter(function (c) { return truthy(callFn(f, [c])); }).map(function (c) { return c.c; }).join('');
        case 'filterNot': return chars().filter(function (c) { return !truthy(callFn(f, [c])); }).map(function (c) { return c.c; }).join('');
        case 'count': return chars().filter(function (c) { return truthy(callFn(f, [c])); }).length;
        case 'exists': return chars().some(function (c) { return truthy(callFn(f, [c])); });
        case 'forall': return chars().every(function (c) { return truthy(callFn(f, [c])); });
        case 'foreach': chars().forEach(function (c) { callFn(f, [c]); }); return UNIT;
        case 'distinct': return Array.from(new Set(s.split(''))).join('');
        case 'sorted': return s.split('').sort().join('');
        case 'zipWithIndex': case 'groupBy': case 'zip': case 'foldLeft': case 'sortBy': case 'flatMap': case 'indices': case 'find': case 'partition': case 'reduce': case 'max': case 'min': case 'sum': case 'headOption': case 'grouped': case 'sliding':
          return listMethod(new SList('List', chars()), name, args);
        case 'format': case 'formatted': return jformat(s, args);
        case 'stripMargin': return s.split('\n').map(function (l) { return l.replace(/^\s*\|/, ''); }).join('\n');
        case 'stripPrefix': return s.startsWith(show(f)) ? s.slice(show(f).length) : s;
        case 'stripSuffix': return s.endsWith(show(f)) ? s.slice(0, -show(f).length) : s;
        case 'equals': return s === f;
        case 'equalsIgnoreCase': return typeof f === 'string' && s.toLowerCase() === f.toLowerCase();
        case 'compareTo': return s < show(f) ? -1 : s > show(f) ? 1 : 0;
        case 'matches': return new RegExp('^(?:' + show(f) + ')$').test(s);
        case 'lines': case 'linesIterator': return new SList('List', s.split('\n'));
        case 'toString': return s;
        case 'hashCode': { var h = 0; for (var k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) | 0; return h; }
        case 'padTo': return s.padEnd(nv(f), args[1] instanceof Chr ? args[1].c : show(args[1]));
        case 'isBlank': return s.trim() === '';
        case 'repeat': return s.repeat(nv(f));
        case 'concat': return s + show(f);
      }
      return undefined;
    }
    function numMethod(v, name, args) {
      var x = nv(v), f = args[0];
      switch (name) {
        case 'toInt': case 'toLong': case 'toShort': case 'toByte': return Math.trunc(x);
        case 'toDouble': case 'toFloat': return new Dbl(x);
        case 'toChar': return new Chr(String.fromCharCode(x));
        case 'toString': return show(v);
        case 'abs': return v instanceof Dbl ? new Dbl(Math.abs(x)) : Math.abs(x);
        case 'max': { var y = nv(f); return v instanceof Dbl || f instanceof Dbl ? new Dbl(Math.max(x, y)) : Math.max(x, y); }
        case 'min': { var z = nv(f); return v instanceof Dbl || f instanceof Dbl ? new Dbl(Math.min(x, z)) : Math.min(x, z); }
        case 'to': return mkRange(v, f, true);
        case 'until': return mkRange(v, f, false);
        case 'round': return Math.round(x);
        case 'floor': return new Dbl(Math.floor(x));
        case 'ceil': return new Dbl(Math.ceil(x));
        case 'isWhole': return Number.isInteger(x);
        case 'sign': case 'signum': return v instanceof Dbl ? new Dbl(Math.sign(x)) : Math.sign(x);
        case 'pow': return new Dbl(Math.pow(x, nv(f)));
        case 'equals': return eq(v, f);
        case 'compare': case 'compareTo': return cmp(v, f);
        case 'hashCode': return Math.trunc(x);
        case 'isNaN': return Number.isNaN(x);
        case 'toHexString': return (x >>> 0).toString(16);
        case 'toBinaryString': return (x >>> 0).toString(2);
      }
      if (v instanceof Chr) {
        var c = v.c;
        switch (name) {
          case 'isDigit': return /^\d$/.test(c); case 'isLetter': return /^\p{L}$/u.test(c); case 'isUpper': return /^\p{Lu}$/u.test(c); case 'isLower': return /^\p{Ll}$/u.test(c);
          case 'isWhitespace': return /^\s$/.test(c); case 'isLetterOrDigit': return /^[\p{L}\d]$/u.test(c);
          case 'toUpper': return new Chr(c.toUpperCase()); case 'toLower': return new Chr(c.toLowerCase());
          case 'asDigit': return parseInt(c, 36);
        }
      }
      return undefined;
    }
    function tupleMethod(t, name, args) {
      var m = /^_(\d+)$/.exec(name);
      if (m) { var i = +m[1] - 1; if (i >= t.a.length) rt('TypeError', 'value ' + name + ' is not a member of a tuple of ' + t.a.length); return t.a[i]; }
      if (name === 'swap') return new Tuple([t.a[1], t.a[0]]);
      if (name === 'toString') return show(t);
      if (name === 'productIterator') return new SList('List', t.a);
      return undefined;
    }
    function optMethod(o, name, args) {
      var some = o instanceof Some, f = args[0];
      switch (name) {
        case 'get': if (!some) rt('NoSuchElementException', 'None.get'); return o.v;
        case 'getOrElse': return some ? o.v : (f instanceof Fn && !f.params.length ? callFn(f, []) : f);
        case 'isDefined': case 'nonEmpty': return some;
        case 'isEmpty': return !some;
        case 'map': return some ? new Some(callFn(f, [o.v])) : None;
        case 'flatMap': return some ? callFn(f, [o.v]) : None;
        case 'filter': return some && truthy(callFn(f, [o.v])) ? o : None;
        case 'foreach': if (some) callFn(f, [o.v]); return UNIT;
        case 'orElse': return some ? o : f;
        case 'contains': return some && eq(o.v, f);
        case 'exists': return some && truthy(callFn(f, [o.v]));
        case 'fold': return some ? callFn(args[1], [o.v]) : (f instanceof Fn ? callFn(f, []) : f);
        case 'toList': return new SList('List', some ? [o.v] : []);
        case 'orNull': return some ? o.v : null;
        case 'toString': return show(o);
      }
      return undefined;
    }
    function companionCall(c, args) {
      switch (c) {
        case 'List': case 'Seq': return new SList('List', args.slice());
        case 'Vector': case 'IndexedSeq': return new SList('Vector', args.slice());
        case 'Array': return new SList('Array', args.slice());
        case 'ArrayBuffer': case 'ListBuffer': return new SList(c, args.slice());
        case 'Set': return new SList('Set', args.filter(function (x, i) { return args.findIndex(function (y) { return eq(x, y); }) === i; }));
        case 'Map': case 'HashMap': case 'TreeMap': case 'SortedMap': { var m = new SMap(c === 'TreeMap' || c === 'SortedMap' ? 'TreeMap' : 'Map'); args.forEach(function (t) { if (!(t instanceof Tuple)) rt('TypeError', 'Map needs pairs like "a" -> 1'); m.set(t.a[0], t.a[1]); }); return m; }
        case 'Some': return new Some(args[0]);
        case 'Option': return args[0] === null ? None : new Some(args[0]);
        case 'Range': return mkRange(args[0], args[1], false, args[2]);
      }
      rt('TypeError', c + ' cannot be called like this');
    }
    function companionMember(c, name, args, hasArgs) {
      if (c === 'List' || c === 'Vector' || c === 'Seq' || c === 'Array' || c === 'ArrayBuffer' || c === 'Set') {
        if (name === 'empty') return new SList(c === 'Seq' ? 'List' : c, []);
        if (name === 'range') { var r = mkRange(args[0], args[1], false, args[2]); return new SList(c === 'Seq' ? 'List' : c, r.a); }
        if (name === 'fill') { var n = nv(args[0]); return { fillThunk: function (g) { var a = []; for (var i = 0; i < n; i++) a.push(g instanceof Fn && !g.params.length ? callFn(g, []) : g); return new SList(c, a); } }; }
        if (name === 'tabulate') { var n2 = nv(args[0]); return { fillThunk: function (g) { var a = []; for (var i = 0; i < n2; i++) a.push(callFn(g, [i])); return new SList(c, a); } }; }
        if (name === 'apply') return companionCall(c, args);
        if (name === 'ofDim') { var a3 = []; for (var k = 0; k < nv(args[0]); k++) a3.push(0); return new SList('Array', a3); }
      }
      if (c === 'Map' && name === 'empty') return new SMap('Map');
      if (c === 'mutable' || c === 'collection') {
        if (name === 'mutable') return { companion: 'mutable' };
        if (name === 'Map' || name === 'HashMap') return { mutableMap: true };
        if (name === 'ArrayBuffer' || name === 'ListBuffer') return { companion: 'ArrayBuffer' };
        if (name === 'Set' || name === 'HashSet') return { companion: 'Set' };
      }
      if (c === 'Integer' && (name === 'parseInt' || name === 'valueOf')) return parseIntStrict(show(args[0]));
      if ((c === 'Int' || c === 'Integer') && name === 'MaxValue' || c === 'Integer' && name === 'MAX_VALUE') return 2147483647;
      if ((c === 'Int' || c === 'Integer') && name === 'MinValue' || c === 'Integer' && name === 'MIN_VALUE') return -2147483648;
      if (c === 'Double' && name === 'MaxValue') return new Dbl(Number.MAX_VALUE);
      if (c === 'String' && name === 'valueOf') return show(args[0]);
      if (c === 'String' && name === 'format') return jformat(show(args[0]), args.slice(1));
      if (c === 'Character' && /^is/.test(name)) return numMethod(args[0], name, []);
      if (c === 'Iterator' && name === 'continually') return { fillThunk: function () { return new SList('List', []); } };
      rt('TypeError', 'value ' + name + ' is not a member of object ' + c);
    }
    function mathCall(name, args) {
      var a = args.length ? nv(args[0]) : 0, b = args.length > 1 ? nv(args[1]) : 0;
      var anyD = args.some(function (x) { return x instanceof Dbl; });
      switch (name) {
        case 'sqrt': return new Dbl(Math.sqrt(a)); case 'pow': return new Dbl(Math.pow(a, b)); case 'cbrt': return new Dbl(Math.cbrt(a));
        case 'abs': return anyD ? new Dbl(Math.abs(a)) : Math.abs(a);
        case 'max': return anyD ? new Dbl(Math.max(a, b)) : Math.max(a, b);
        case 'min': return anyD ? new Dbl(Math.min(a, b)) : Math.min(a, b);
        case 'round': return Math.round(a); case 'floor': return new Dbl(Math.floor(a)); case 'ceil': return new Dbl(Math.ceil(a));
        case 'random': return new Dbl(Math.random()); case 'sin': return new Dbl(Math.sin(a)); case 'cos': return new Dbl(Math.cos(a)); case 'tan': return new Dbl(Math.tan(a));
        case 'log': return new Dbl(Math.log(a)); case 'log10': return new Dbl(Math.log10(a)); case 'exp': return new Dbl(Math.exp(a)); case 'hypot': return new Dbl(Math.hypot(a, b));
        case 'signum': return anyD ? new Dbl(Math.sign(a)) : Math.sign(a); case 'toRadians': return new Dbl(a * Math.PI / 180); case 'toDegrees': return new Dbl(a * 180 / Math.PI);
        case 'floorDiv': return Math.floor(a / b); case 'floorMod': return ((a % b) + b) % b;
        case 'PI': case 'Pi': return new Dbl(Math.PI); case 'E': return new Dbl(Math.E);
      }
      rt('TypeError', 'value ' + name + ' is not a member of object math');
    }
    function callMethod(obj, name, args, node, env, self) {
      if (obj === null) rt('NullPointerException', 'Cannot invoke "' + name + '()" because value is null');
      if (obj === UNIT) rt('TypeError', 'value ' + name + ' is not a member of Unit');
      if (obj && obj.mathObj) return mathCall(name, args);
      if (obj && obj.stdin) { if (name === 'io' || name === 'StdIn') return obj; if (name === 'readLine') { if (args.length) write(show(args[0])); return inLines.length ? inLines.shift() : null; } if (name === 'readInt') return parseIntStrict(readLineOr()); if (name === 'readDouble') return new Dbl(parseFloat(readLineOr())); if (name === 'readBoolean') return readLineOr().trim().toLowerCase() === 'true'; if (name === 'math') return { mathObj: true }; if (name === 'collection') return { companion: 'collection' }; }
      if (obj && obj.thread && name === 'sleep') return UNIT;
      if (obj && obj.system) { if (name === 'currentTimeMillis') return Date.now(); if (name === 'nanoTime') return Math.round(performance.now() * 1e6); if (name === 'exit') throw new Timeout(); }
      if (obj && obj.console && name === 'println') { write(show(args[0]) + '\n'); return UNIT; }
      if (obj && obj.companion) { if (node && node.isApplyOnly) return companionCall(obj.companion, args); return companionMember(obj.companion, name, args); }
      if (obj && obj.mutableMap) { if (name === 'apply' || name === 'empty') { var mm = new SMap('HashMap'); mm.mutable = true; args.forEach(function (t) { mm.set(t.a[0], t.a[1]); }); return mm; } }
      if (obj && obj.fillThunk) return obj.fillThunk(args[0]);
      if (obj && obj.classRef) { if (name === 'apply') return newInstance(obj.classRef, args); var sm = findMethod(obj.classRef, name); if (sm) return invoke(sm, args, null); }
      if (obj instanceof SObj) {
        if (obj.f.has(name) && !findMethod(obj.cls, name)) { if (obj.priv && obj.priv[name] && self !== obj) rt('TypeError', 'value ' + name + ' is not a member of ' + obj.cls.name + ' (add val before it in the class parameters to make it public)'); var fv = obj.f.get(name); if (args.length || node.hasParens) return callFn(fv, args); return fv; }
        var m = findMethod(obj.cls, name);
        if (m) { if (m.abstract) rt('AbstractMethodError', name + ' is not implemented in ' + obj.cls.name); return invoke(m, args, obj); }
        if (obj.cls.isCase) { if (name === 'copy') { var nobj = new SObj(obj.cls); obj.f.forEach(function (v, k) { nobj.f.set(k, v); }); (node && node.namedArgs || []).forEach(function (na) { nobj.f.set(na.name, na.v); }); args.forEach(function (a, i) { if (!(node && node.namedArgs && node.namedArgs.some(function (x) { return x.v === a; }))) nobj.f.set(obj.cls.ctorNames[i], a); }); return nobj; } if (name === 'productArity') return obj.cls.ctorNames.length; }
        if (name === 'toString') return show(obj);
        if (name === 'equals') return eq(obj, args[0]);
        if (name === 'hashCode') return obj.id;
        if (name === 'getClass') return { className: obj.cls.name };
        if (name === 'isInstanceOf' || name === 'asInstanceOf') return obj;
        rt('TypeError', 'value ' + name + ' is not a member of ' + obj.cls.name);
      }
      if (obj instanceof Exc) { if (name === 'getMessage') return obj.message; if (name === 'toString') return show(obj); if (name === 'printStackTrace') { write(show(obj) + '\n'); return UNIT; } }
      if (obj instanceof Fn || obj instanceof NativeFn) { if (name === 'apply') return callFn(obj, args); if (name === 'andThen') { var g = args[0]; return new NativeFn('andThen', function (a) { return callFn(g, [callFn(obj, a)]); }); } if (name === 'compose') { var h = args[0]; return new NativeFn('compose', function (a) { return callFn(obj, [callFn(h, a)]); }); } }
      if (obj && obj.className && name === 'getSimpleName') return obj.className;
      var r;
      if (typeof obj === 'string') r = strMethod(obj, name, args);
      else if (obj instanceof SList) r = listMethod(obj, name, args);
      else if (obj instanceof SMap) r = mapMethod(obj, name, args);
      else if (isNum(obj)) r = numMethod(obj, name, args);
      else if (obj instanceof Tuple) r = tupleMethod(obj, name, args);
      else if (obj instanceof Some || obj === None) r = optMethod(obj, name, args);
      else if (typeof obj === 'boolean') { if (name === 'toString') r = String(obj); }
      if (r !== undefined) return r;
      if (name === 'toString') return show(obj);
      if (name === 'equals') return eq(obj, args[0]);
      if (name === 'isInstanceOf') return true;
      if (name === 'asInstanceOf') return obj;
      if (name === 'getClass') return { className: typeName(obj) };
      if (name === 'hashCode') return 0;
      rt('TypeError', 'value ' + name + ' is not a member of ' + typeName(obj));
    }

    // ----- pattern matching -----
    function matchPat(pat, v, binds) {
      switch (pat.t) {
        case 'wild': return true;
        case 'bind': binds[pat.name] = v; return true;
        case 'lit': return eq(pat.v, v) && (typeof pat.v !== 'string' || typeof v === 'string');
        case 'at': if (matchPat(pat.p, v, binds)) { binds[pat.name] = v; return true; } return false;
        case 'alt': return pat.alts.some(function (a) { return matchPat(a, v, binds); });
        case 'typed': { if (!isType(v, pat.type)) return false; if (pat.name) binds[pat.name] = v; return true; }
        case 'tuple': return v instanceof Tuple && v.a.length === pat.items.length && pat.items.every(function (p, i) { return matchPat(p, v.a[i], binds); });
        case 'cons': return v instanceof SList && v.a.length > 0 && matchPat(pat.h, v.a[0], binds) && matchPat(pat.tl, new SList(v.kind, v.a.slice(1)), binds);
        case 'const': {
          if (pat.name === 'Nil') return v instanceof SList && v.a.length === 0;
          if (pat.name === 'None') return v === None;
          var c = globals.find(pat.name) ? globals.find(pat.name).vars.get(pat.name).v : undefined;
          if (c && c.classRef) return v instanceof SObj && isSub(v.cls, c.classRef);
          if (/\./.test(pat.name)) { var parts = pat.name.split('.'); var base = lookupSafe(parts[0]); var mv = base; for (var i = 1; i < parts.length && mv; i++) mv = mv instanceof SObj ? (mv.f.get(parts[i]) !== undefined ? mv.f.get(parts[i]) : null) : mv.enumCases ? mv.enumCases[parts[i]] : null; return eq(mv, v) || mv === v; }
          if (c !== undefined) return eq(c, v) || c === v;
          return false;
        }
        case 'extract': {
          var n = pat.name;
          if (n === 'Some') return v instanceof Some && matchPat(pat.args[0], v.v, binds);
          if (n === 'List' || n === 'Seq' || n === 'Vector' || n === 'Array') {
            if (!(v instanceof SList)) return false;
            var hasRest = pat.args.length && pat.args[pat.args.length - 1].t === 'rest';
            if (hasRest ? v.a.length < pat.args.length - 1 : v.a.length !== pat.args.length) return false;
            return pat.args.every(function (p, i) { if (p.t === 'rest') return true; return matchPat(p, v.a[i], binds); });
          }
          if (n.indexOf('.') >= 0) n = n.split('.').pop();
          var cls = classes[n];
          if (!cls) return false;
          if (!(v instanceof SObj) || !isSub(v.cls, cls)) return false;
          return pat.args.every(function (p, i) { return matchPat(p, v.f.get(cls.ctorNames[i]), binds); });
        }
      }
      return false;
    }
    function lookupSafe(n) { var e = globals.find(n); return e ? e.vars.get(n).v : builtinName(n); }
    function isSub(c, target) { for (var x = c; x; x = x.parent) { if (x === target) return true; if (x.traits.some(function (t) { return isSub(t, target); })) return true; } return false; }
    function isType(v, t) {
      switch (t) {
        case 'Int': case 'Long': case 'Integer': return typeof v === 'number';
        case 'Double': case 'Float': return v instanceof Dbl;
        case 'String': return typeof v === 'string';
        case 'Boolean': return typeof v === 'boolean';
        case 'Char': return v instanceof Chr;
        case 'List': case 'Seq': return v instanceof SList;
        case 'Map': return v instanceof SMap;
        case 'Any': case 'AnyRef': return true;
        case 'Throwable': case 'Exception': return v instanceof Exc || v instanceof SObj && v.isExc;
      }
      if (v instanceof Exc) return v.type === t || t === 'RuntimeException' && v.type !== 'Exception';
      if (classes[t]) return v instanceof SObj && isSub(v.cls, classes[t]);
      return false;
    }
    function runMatch(v, cases, env, self) {
      for (var i = 0; i < cases.length; i++) {
        var c = cases[i], binds = {};
        if (matchPat(c.pat, v, binds)) {
          var ce = new Env(env); for (var k in binds) ce.vars.set(k, { v: binds[k] });
          if (c.guard && !truthy(evalExpr(c.guard, ce, self))) continue;
          return execBlock(c.body, ce, self);
        }
      }
      rt('MatchError', show(v) + (typeof v === 'string' ? '' : ' (of class ' + typeName(v).replace(/\[.*$/, '') + ')'));
    }

    // ----- evaluation -----
    function execBlock(stmts, env, self) { var last = UNIT; for (var i = 0; i < stmts.length; i++) last = execStmt(stmts[i], env, self); return last; }
    function execStmt(s, env, self) {
      tick();
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'expr': return evalExpr(s.e, env, self);
        case 'val': {
          if (s.lazy) { if (s.pat.t === 'bind') env.vars.set(s.pat.name, { lazy: s.init, env: env, self: self }); return UNIT; }
          var v = s.init ? evalExpr(s.init, env, self) : (s.type === 'Int' ? 0 : null);
          if (s.type === 'Double' && typeof v === 'number') v = new Dbl(v);
          if (s.type === 'Int' && v instanceof Dbl) rt('TypeError', 'type mismatch: found Double, required Int');
          if (s.type === 'String' && v !== null && typeof v !== 'string') rt('TypeError', 'type mismatch: found ' + typeName(v) + ', required String');
          if (s.pat.t === 'bind') { env.vars.set(s.pat.name, { v: v, mutable: s.mutable, type: s.type }); return UNIT; }
          var binds = {}; if (!matchPat(s.pat, v, binds)) rt('MatchError', show(v));
          for (var k in binds) env.vars.set(k, { v: binds[k], mutable: s.mutable });
          return UNIT;
        }
        case 'def': { var f = new Fn(s.params, s.body || { t: 'unit' }, env, self, s.name); f.isMethod = true; f.rtype = s.rtype; f.plists = s.plists; env.vars.set(s.name, { v: f, isDef: true }); return UNIT; }
        case 'class': defineClass(s, env); return UNIT;
        case 'enum': { var cases = {}; var holder = { enumCases: cases, enumName: s.name }; s.cases.forEach(function (cn, i) { var c = new SClass({ name: cn, cparams: [], body: [], withs: [] }); c.isEnumCase = true; c.ctorNames = []; var o = new SObj(c); o.ordinal = i; cases[cn] = o; }); env.vars.set(s.name, { v: holder }); return UNIT; }
      }
      rt('TypeError', 'can\'t run ' + s.t);
    }
    function evalExpr(n, env, self) {
      tick();
      switch (n.t) {
        case 'num': return n.dbl ? new Dbl(n.v) : n.v;
        case 'str': return n.v;
        case 'char': return new Chr(n.v);
        case 'lit': return n.v;
        case 'unit': return UNIT;
        case 'this': return self;
        case 'paren': return evalExpr(n.e, env, self);
        case 'istr': return n.parts.map(function (p) { if (typeof p === 'string') return n.kind === 's' || n.kind === 'f' ? p : p; var v = evalExpr(p.e, env, self); return p.fmt ? jformat(p.fmt, [v]) : show(v); }).join('');
        case 'tuple': return new Tuple(n.items.map(function (x) { return evalExpr(x, env, self); }));
        case 'block': { var be = new Env(env); hoistDefs(n.body, be, self); return execBlock(n.body, be, self); }
        case 'lambda': { var f = new Fn(n.params, n.body, env, self, 'lambda'); return f; }
        case 'ph': rt('TypeError', 'missing parameter type for expanded function (the _ placeholder can only be used inside a function argument)');
        case 'name': { curLine = n.line || curLine; return lookup(n.name, env, self); }
        case 'neg': { var v = evalExpr(n.e, env, self); if (v instanceof Dbl) return new Dbl(-v.v); if (typeof v === 'number') return -v; rt('TypeError', 'value unary_- is not a member of ' + typeName(v)); break; }
        case 'not': { var b = evalExpr(n.e, env, self); return !truthy(b); }
        case 'bnot': return ~nv(evalExpr(n.e, env, self));
        case 'if': { var c = truthy(evalExpr(n.c, env, self)); if (c) return evalExpr(n.a, env, self); return n.b ? evalExpr(n.b, env, self) : UNIT; }
        case 'while': { while (truthy(evalExpr(n.cond, env, self))) { tick(); evalExpr(n.body, env, self); } return UNIT; }
        case 'dowhile': { do { tick(); evalExpr(n.body, env, self); } while (truthy(evalExpr(n.cond, env, self))); return UNIT; }
        case 'for': return evalFor(n, env, self);
        case 'match': { curLine = n.line || curLine; return runMatch(evalExpr(n.e, env, self), n.cases, env, self); }
        case 'try': {
          try { return evalExpr(n.body, env, self); }
          catch (e) {
            if (!(e instanceof SThrow) || !n.cases) throw e;
            var ev = e.v;
            for (var i = 0; i < n.cases.length; i++) { var binds = {}; if (matchPat(n.cases[i].pat, ev, binds)) { var ce = new Env(env); for (var k in binds) ce.vars.set(k, { v: binds[k] }); return execBlock(n.cases[i].body, ce, self); } }
            throw e;
          } finally { if (n.fin) evalExpr(n.fin, env, self); }
        }
        case 'throw': { var tv = evalExpr(n.e, env, self); throw new SThrow(tv, n.line); }
        case 'return': throw new RetSig(n.e ? evalExpr(n.e, env, self) : UNIT);
        case 'new': {
          curLine = n.line || curLine;
          var args = n.args.map(function (a) { return evalExpr(a, env, self); });
          var tn = n.type;
          if (classes[tn]) return newInstance(classes[tn], args, n.body);
          if (/Exception$|^Error$|^Throwable$/.test(tn)) return new Exc(tn, args.length ? show(args[0]) : null);
          if (tn === 'Array') { var a = []; for (var q = 0; q < nv(args[0]); q++) a.push(0); return new SList('Array', a); }
          if (tn === 'ArrayBuffer' || tn === 'ListBuffer') return new SList(tn, []);
          if (tn === 'StringBuilder') return '';
          if (tn === 'Random' || tn === 'scala') return { random: true };
          rt('TypeError', 'not found: type ' + tn);
        }
        case 'assign': return doAssign(n, env, self);
        case 'bin': {
          curLine = n.line || curLine;
          var op = n.op;
          if (op === '&&') return truthy(evalExpr(n.a, env, self)) && truthy(evalExpr(n.b, env, self));
          if (op === '||') return truthy(evalExpr(n.a, env, self)) || truthy(evalExpr(n.b, env, self));
          var x = evalExpr(n.a, env, self), y = evalExpr(n.b, env, self);
          switch (op) {
            case '==': return eq(x, y);
            case '!=': return !eq(x, y);
            case '<': return cmpStrict(x, y) < 0;
            case '>': return cmpStrict(x, y) > 0;
            case '<=': return cmpStrict(x, y) <= 0;
            case '>=': return cmpStrict(x, y) >= 0;
            case 'to': return mkRange(x, y, true);
            case 'until': return mkRange(x, y, false);
            case 'by': { if (!(x instanceof SList)) rt('TypeError', 'by needs a range'); var lo = x.a[0], incl = /to/.test(x.desc || 'to'); var hiv = x.desc ? +x.desc.split(/ to | until /)[1] : x.a[x.a.length - 1]; return mkRange(lo, hiv, incl, y); }
            case '->': return new Tuple([x, y]);
          }
          if (x instanceof SObj) { var om = findMethod(x.cls, op); if (om) return invoke(om, [y], x); }
          if (op === '::' || op === '+:') return arith(op, x, y);
          return arith(op, x, y);
        }
        case 'member': {
          curLine = n.line || curLine;
          var o = evalExpr(n.obj, env, self);
          return memberGet(o, n.name, n, env, self);
        }
        case 'call': {
          curLine = n.line || curLine;
          var obj = n.obj.t === 'super' ? { superOf: self } : evalExpr(n.obj, env, self);
          if (obj && obj.superOf) { var sm = self.cls.parent ? findMethod(self.cls.parent, n.name) : null; if (!sm) { for (var ti = 0; ti < self.cls.traits.length && !sm; ti++) sm = findMethod(self.cls.traits[ti], n.name); } if (sm) return invoke(sm, n.args.map(function (a) { return evalExpr(a, env, self); }), self); if (n.name === 'toString') return self.cls.name + '@' + hashes[self.id % hashes.length]; rt('TypeError', 'super.' + n.name + ' not found'); }
          var named = n.args.filter(function (a) { return a.named; });
          var cargs = [];
          n.args.forEach(function (a) { if (a.t === 'splat') cargs = cargs.concat(iter(evalExpr(a.e, env, self))); else cargs.push(evalExpr(a, env, self)); });
          var info = { hasParens: true, namedArgs: named.map(function (a) { return { name: a.named, v: cargs[n.args.indexOf(a)] }; }) };
          if (obj instanceof SObj && named.length && findMethod(obj.cls, n.name)) cargs = reorderNamed(findMethod(obj.cls, n.name).params, n.args, cargs);
          return callMethod(obj, n.name, cargs, info, env, self);
        }
        case 'apply': {
          curLine = n.line || curLine;
          var fargs = [];
          n.args.forEach(function (a) { if (a.t === 'splat') fargs = fargs.concat(iter(evalExpr(a.e, env, self))); else fargs.push(evalExpr(a, env, self)); });
          if (n.f.t === 'name') {
            var nm = n.f.name;
            // local function / method
            var fe = env.find(nm);
            if (!fe && self) { var mm = findMethod(self.cls, nm); if (mm) { var p2 = n.args.some(function (a) { return a.named; }) ? reorderNamed(mm.params, n.args, fargs) : fargs; return invoke(mm, p2, self); } if (self.f.has(nm)) return callFn(self.f.get(nm), fargs); }
            if (fe) { var fv = fe.vars.get(nm).v; if (fv instanceof Fn && n.args.some(function (a) { return a.named; })) fargs = reorderNamed(fv.params, n.args, fargs); if (fv && fv.classRef) return newInstance(fv.classRef, fargs); if (fv && fv.companion) return companionCall(fv.companion, fargs); if (fv && fv.enumCases) rt('TypeError', nm + ' is an enum'); if (fv instanceof SObj && fv.cls.isObject) { var apm = findMethod(fv.cls, 'apply'); if (apm) return invoke(apm, fargs, fv); } return callFn(fv, fargs); }
            var bn = builtinName(nm);
            if (bn && bn.companion) return companionCall(bn.companion, fargs);
            if (bn instanceof NativeFn) return bn.fn(fargs);
            if (classes[nm]) return newInstance(classes[nm], fargs);
            rt('CompileError', 'Not found: ' + nm);
          }
          var target = evalExpr(n.f, env, self);
          if (target && target.companion) return companionCall(target.companion, fargs);
          if (target && target.mutableMap) return callMethod(target, 'apply', fargs, {}, env, self);
          if (target && target.fillThunk) return target.fillThunk(fargs[0]);
          if (target && target.classRef) return newInstance(target.classRef, fargs);
          return callFn(target, fargs);
        }
      }
      rt('TypeError', 'can\'t evaluate ' + n.t);
    }
    function cmpStrict(x, y) {
      if ((isNum(x) && isNum(y)) || (typeof x === 'string' && typeof y === 'string') || (x instanceof Chr && y instanceof Chr)) return cmp(x, y);
      if (x instanceof SObj) { var cm = findMethod(x.cls, 'compare'); if (cm) return nv(invoke(cm, [y], x)); }
      rt('TypeError', 'value < is not a member of ' + typeName(x) + (isNum(x) || typeof x === 'string' ? ' (can\'t compare it with a ' + typeName(y) + ')' : ''));
    }
    function reorderNamed(params, argNodes, vals) {
      var out = []; var posI = 0;
      argNodes.forEach(function (a, i) { if (!a.named) { out[posI++] = vals[i]; } });
      argNodes.forEach(function (a, i) { if (a.named) { var pi = params.findIndex(function (p) { return p.name === a.named; }); if (pi < 0) rt('TypeError', 'unknown parameter name: ' + a.named); out[pi] = vals[i]; } });
      return out;
    }
    function memberGet(o, name, n, env, self) {
      if (o && o.enumCases) { if (name === 'values') return new SList('Array', Object.keys(o.enumCases).map(function (k) { return o.enumCases[k]; })); if (o.enumCases[name]) return o.enumCases[name]; }
      if (o instanceof SObj && o.cls.isEnumCase && name === 'ordinal') return o.ordinal;
      if (o instanceof SObj) {
        if (o.f.has(name) && !findMethod(o.cls, name)) { if (o.priv && o.priv[name] && self !== o) rt('TypeError', 'value ' + name + ' is not a member of ' + o.cls.name + ' (add val before it in the class parameters to make it public)'); return o.f.get(name); }
      }
      if (o && o.companion && !/^(empty|range|fill|tabulate|MaxValue|MinValue|MAX_VALUE|MIN_VALUE|mutable|Map|HashMap|ArrayBuffer|ListBuffer|Set|HashSet|io|StdIn)$/.test(name)) { /* method value */ }
      if (o && o.mathObj) return mathCall(name, []);
      if (o && o.stdin && (name === 'io' || name === 'StdIn')) return o;
      return callMethod(o, name, [], { hasParens: false }, env, self);
    }
    function doAssign(n, env, self) {
      var op = n.op;
      var val = evalExpr(n.r, env, self);
      if (n.l.t === 'apply') {
        // a(i) = v  /  map(k) = v
        var target = evalExpr(n.l.f, env, self), k = evalExpr(n.l.args[0], env, self);
        if (op !== '=') val = arith(op.slice(0, -1), callFn(target, [k]), val);
        if (target instanceof SList) { if (target.kind !== 'Array' && target.kind !== 'ArrayBuffer' && target.kind !== 'ListBuffer') rt('TypeError', 'value update is not a member of ' + target.kind + ' (Lists can\'t be changed; use an Array or ArrayBuffer)'); listMethod(target, 'update', [k, val]); return UNIT; }
        if (target instanceof SMap) { if (!target.mutable) rt('TypeError', 'value update is not a member of immutable Map (use a mutable.Map, or map + (key -> value))'); target.set(k, val); return UNIT; }
        rt('TypeError', 'value update is not a member of ' + typeName(target));
      }
      var cur;
      if (op !== '=') {
        cur = evalExpr(n.l, env, self);
        if (op === '+=' && (cur instanceof SList && /ArrayBuffer|ListBuffer/.test(cur.kind))) { cur.a.push(val); return UNIT; }
        if (op === '-=' && cur instanceof SList && /ArrayBuffer|ListBuffer/.test(cur.kind)) { var ri = cur.a.findIndex(function (x) { return eq(x, val); }); if (ri >= 0) cur.a.splice(ri, 1); return UNIT; }
        if (op === '++=' && cur instanceof SList && /ArrayBuffer|ListBuffer/.test(cur.kind)) { Array.prototype.push.apply(cur.a, iter(val)); return UNIT; }
        if (op === '+=' && cur instanceof SMap && cur.mutable) { cur.set(val.a[0], val.a[1]); return UNIT; }
        if (op === '-=' && cur instanceof SMap && cur.mutable) { cur.m.delete(key(val)); return UNIT; }
        if (op === '+=' && cur instanceof SList && cur.kind === 'Set' && cur.mutable) { if (!cur.a.some(function (x) { return eq(x, val); })) cur.a.push(val); return UNIT; }
        var bop = op.slice(0, -1);
        val = bop === '::' ? arith('::', val, cur) : arith(bop, cur, val);
      }
      if (n.l.t === 'name') {
        var e = env.find(n.l.name);
        if (e) { var cell = e.vars.get(n.l.name); if (!cell.mutable) rt('TypeError', 'Reassignment to val ' + n.l.name + ' (use var instead of val if it needs to change)'); if (cell.type === 'Double' && typeof val === 'number') val = new Dbl(val); if (cell.type === 'Int' && val instanceof Dbl) rt('TypeError', 'type mismatch: found Double, required Int'); cell.v = val; return UNIT; }
        if (self && self.f.has(n.l.name)) { if (!(self.mut && self.mut[n.l.name]) && !isVarParam(self.cls, n.l.name)) rt('TypeError', 'Reassignment to val ' + n.l.name); self.f.set(n.l.name, val); return UNIT; }
        rt('CompileError', 'Not found: ' + n.l.name);
      }
      if (n.l.t === 'member') {
        var o = evalExpr(n.l.obj, env, self);
        if (o instanceof SObj && o.f.has(n.l.name)) { if (!(o.mut && o.mut[n.l.name]) && !isVarParam(o.cls, n.l.name)) rt('TypeError', 'Reassignment to val ' + n.l.name); o.f.set(n.l.name, val); return UNIT; }
        rt('TypeError', 'value ' + n.l.name + ' can\'t be changed');
      }
      rt('TypeError', 'can\'t assign');
    }
    function isVarParam(cls, name) { for (var c = cls; c; c = c.parent) if (c.decl.cparams && c.decl.cparams.some(function (p) { return p.name === name && p.isVar; })) return true; return false; }
    function evalFor(n, env, self) {
      var results = [], kind = null;
      (function loop(i, e) {
        if (i === n.gens.length) { tick(); var v = evalExpr(n.body, e, self); if (n.yield) results.push(v); return; }
        var g = n.gens[i];
        if (g.t === 'guard') { if (truthy(evalExpr(g.e, e, self))) loop(i + 1, e); return; }
        if (g.t === 'let') { var le = new Env(e); var b0 = {}; matchPat(g.pat, evalExpr(g.e, e, self), b0); for (var k0 in b0) le.vars.set(k0, { v: b0[k0] }); loop(i + 1, le); return; }
        var coll = evalExpr(g.e, e, self);
        if (kind === null) kind = coll instanceof SList ? (coll.kind === 'Range' ? 'Vector' : coll.kind) : coll instanceof SMap ? 'Map' : typeof coll === 'string' ? 'String' : 'List';
        var items = iter(coll);
        for (var j = 0; j < items.length; j++) {
          var binds = {};
          if (!matchPat(g.pat, items[j], binds)) continue;
          var ne = new Env(e); for (var k in binds) ne.vars.set(k, { v: binds[k] });
          loop(i + 1, ne);
        }
      })(0, env);
      if (!n.yield) return UNIT;
      if (kind === 'Map' && results.every(function (x) { return x instanceof Tuple && x.a.length === 2; })) { var m = new SMap('Map'); results.forEach(function (t) { m.set(t.a[0], t.a[1]); }); return m; }
      if (kind === 'String') return results.every(function (x) { return x instanceof Chr; }) ? results.map(function (x) { return x.c; }).join('') : new SList('Vector', results);
      if (kind === 'Map') return new SList('List', results);
      return new SList(kind || 'List', kind === 'Set' ? uniqIf('Set', results) : results);
    }
    function hoistDefs(stmts, env, self) { stmts.forEach(function (s) { if (s.t === 'def') execStmt(s, env, self); if (s.t === 'class' && (s.kind === 'class' || s.kind === 'trait')) defineClass(s, env); }); }

    var errOut = '';
    try {
      var prog = parse(code);
      // classes, traits and defs are known before anything runs
      prog.forEach(function (s) { if (s.t === 'class' && s.kind !== 'object') defineClass(s, globals); });
      prog.forEach(function (s) { if (s.t === 'class') { var c = classes[s.name]; if (c && s.ext && classes[s.ext] && !c.parent && !c.traits.length) { var pc = classes[s.ext]; if (pc.isTrait) c.traits.push(pc); else c.parent = pc; } } });
      prog.forEach(function (s) { if (s.t === 'def') execStmt(s, globals, null); });
      var mainObj = null;
      prog.forEach(function (s) {
        if (s.t === 'class' && s.kind === 'object') { var cls = defineClass(s, globals); if (cls.methods.main || s.ext === 'App') mainObj = cls; return; }
        if (s.t === 'class' && s.kind !== 'object') return;
        if (s.t === 'def') return;
        execStmt(s, globals, null);
      });
      if (mainObj && mainObj.methods.main) invoke(mainObj.methods.main, [new SList('Array', [])], mainObj.instance);
      prog.forEach(function (s) { if (s.t === 'def' && s.isMain) { var mf = globals.vars.get(s.name).v; callFn(mf, s.params.map(function () { return new SList('Array', []); })); } });
    } catch (e) {
      if (e instanceof SThrow) {
        var v = e.v;
        if (v instanceof Exc) {
          if (v.type === 'CompileError' || v.type === 'TypeError') errOut = 'error: line ' + e.line + ': ' + v.message;
          else errOut = 'Exception in thread "main" ' + (/^(MatchError)$/.test(v.type) ? 'scala.' : /^(NoSuchElementException|IndexOutOfBoundsException|ConcurrentModificationException)$/.test(v.type) ? 'java.util.' : 'java.lang.') + v.type + (v.message !== null ? ': ' + v.message : '') + (e.line ? '\n\tat line ' + e.line : '');
        } else errOut = 'Exception in thread "main" ' + show(v);
      }
      else if (e instanceof PErr) errOut = 'error: line ' + e.line + ': ' + e.message;
      else if (e instanceof Timeout) { if (!/too much output/.test(out)) errOut = 'Your program ran for too long (is there a loop that never stops?)'; }
      else if (e instanceof RetSig) { /* return at top level */ }
      else if (e instanceof RangeError) errOut = 'Exception in thread "main" java.lang.StackOverflowError (does a function keep calling itself forever?)';
      else errOut = String(e && e.message || e);
    }
    return { out: out, err: errOut };
  }

  G.ScalaLang = { run: run };
})();
