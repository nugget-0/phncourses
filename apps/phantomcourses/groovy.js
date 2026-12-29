/* Learning version of Groovy for the lessons: a small Groovy interpreter written in JavaScript.
   Supports def/typed variables, GStrings ("${x}"), lists, maps, ranges, closures (it, ->), the Groovy list/map/string
   methods (each, collect, findAll, find, inject, sum, join, sort...), if/else, switch (values, ranges, lists, regex,
   closures), for/for-in/while, methods with default arguments, classes with properties and named-argument
   constructors, ?. and ?:, =~ and ==~, assert, try/catch/finally, println/print/printf and reading input.
   GroovyLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function GThrow(v, line) { this.v = v; this.line = line; }
  function BreakSig() {}
  function ContinueSig() {}
  function RetSig(v) { this.v = v; }
  function Timeout() {}

  /* ---------- values ---------- */
  function Dbl(v) { this.v = v; }
  function Dec(v, scale) { this.v = v; this.scale = scale; }
  function Range(from, to, excl) { this.from = from; this.to = to; this.excl = excl; }
  function Closure(params, body, env, self, src) { this.params = params; this.body = body; this.env = env; this.self = self; this.src = src; }
  function GClass(name, decl) { this.name = name; this.decl = decl; this.fields = []; this.methods = Object.create(null); this.ctors = []; this.statics = new Map(); this.superclass = null; }
  function GObj(cls) { this.cls = cls; this.f = new Map(); this.id = ++objIds; }
  function GMap() { this.m = new Map(); }
  function Matcher(str, re) { this.str = str; this.re = re; this.all = null; }
  function Exc(type, msg) { this.type = type; this.message = msg; }
  function BuiltinFn(name, fn) { this.name = name; this.fn = fn; }
  var objIds = 0;
  GMap.prototype.key = function (k) { if (k instanceof Dec || k instanceof Dbl) return 'n' + k.v; if (typeof k === 'number') return 'n' + k; if (typeof k === 'string') return 's' + k; if (k === null) return 'null'; if (typeof k === 'boolean') return 'b' + k; return 'o' + (k.id || JSON.stringify(k)); };
  GMap.prototype.get = function (k) { var e = this.m.get(this.key(k)); return e ? e[1] : null; };
  GMap.prototype.has = function (k) { return this.m.has(this.key(k)); };
  GMap.prototype.set = function (k, v) { var kk = this.key(k), e = this.m.get(kk); if (e) e[1] = v; else this.m.set(kk, [k, v]); };
  GMap.prototype.del = function (k) { var kk = this.key(k), e = this.m.get(kk); this.m.delete(kk); return e ? e[1] : null; };
  GMap.prototype.entries = function () { return Array.from(this.m.values()); };
  GMap.prototype.size = function () { return this.m.size; };

  function isNum(v) { return typeof v === 'number' || v instanceof Dbl || v instanceof Dec; }
  function numv(v) { return typeof v === 'number' ? v : v instanceof Dbl || v instanceof Dec ? v.v : NaN; }
  function decScale(x) { var s = String(x); if (/e/.test(s)) return 10; var i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; }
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
  function fixDec(v, scale) { return Math.round(v * Math.pow(10, scale)) / Math.pow(10, scale); }
  function mkDec(v, scale) { scale = Math.min(scale, 20); return new Dec(fixDec(v, scale), scale); }
  function str(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    if (typeof v === 'boolean') return String(v);
    if (v instanceof Dbl) return javaDouble(v.v);
    if (v instanceof Dec) return v.scale > 0 ? v.v.toFixed(v.scale) : String(Math.round(v.v));
    if (Array.isArray(v)) return '[' + v.map(inner).join(', ') + ']';
    if (v instanceof Range) return '[' + rangeList(v).map(inner).join(', ') + ']';
    if (v instanceof GMap) return v.size() ? '[' + v.entries().map(function (e) { return inner(e[0]) + ':' + inner(e[1]); }).join(', ') + ']' : '[:]';
    if (v instanceof GObj) { if (findMethod(v.cls, 'toString')) return str(callMethodOn(v, 'toString', [])); return v.cls.name + '@' + (0x1b6d3586 + v.id * 977).toString(16); }
    if (v instanceof Closure) return 'Script1$_run_closure1@' + (0x5e9f23b4).toString(16);
    if (v instanceof GClass) return 'class ' + v.name;
    if (v instanceof Exc) return 'java.lang.' + v.type + (v.message !== null ? ': ' + v.message : '');
    if (v instanceof Matcher) return 'java.util.regex.Matcher[pattern=' + v.re.source + ']';
    return String(v);
  }
  function inner(v) { return str(v); }
  function rangeList(r) {
    var a = r.from, b = r.to, out = [];
    if (typeof a === 'string') { var ca = a.charCodeAt(0), cb = b.charCodeAt(0); if (r.excl) cb += ca <= cb ? -1 : 1; for (var c = ca; ca <= cb ? c <= cb : c >= cb; c += ca <= cb ? 1 : -1) out.push(String.fromCharCode(c)); return out; }
    a = numv(a); b = numv(b);
    if (r.excl) b += a <= b ? -1 : 1;
    if (Math.abs(b - a) > 1e7) throw new GThrow(new Exc('OutOfMemoryError', 'Range too big'));
    if (r.excl && numv(r.from) === numv(r.to)) return out;
    if (a <= b) for (var i = a; i <= b; i++) out.push(i); else for (var j = a; j >= b; j--) out.push(j);
    return out;
  }
  function truthy(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (v instanceof Dbl || v instanceof Dec) return v.v !== 0;
    if (typeof v === 'string') return v.length > 0;
    if (Array.isArray(v)) return v.length > 0;
    if (v instanceof GMap) return v.size() > 0;
    if (v instanceof Matcher) return v.re.test(v.str) && (v.re.lastIndex = 0, true);
    if (v instanceof GObj && findMethod(v.cls, 'asBoolean')) return truthy(callMethodOn(v, 'asBoolean', []));
    return true;
  }
  function typeName(v) {
    if (v === null) return 'null';
    if (typeof v === 'string') return 'java.lang.String';
    if (typeof v === 'number') return 'java.lang.Integer';
    if (typeof v === 'boolean') return 'java.lang.Boolean';
    if (v instanceof Dbl) return 'java.lang.Double';
    if (v instanceof Dec) return 'java.math.BigDecimal';
    if (Array.isArray(v)) return 'java.util.ArrayList';
    if (v instanceof GMap) return 'java.util.LinkedHashMap';
    if (v instanceof Range) return 'groovy.lang.IntRange';
    if (v instanceof Closure) return 'groovy.lang.Closure';
    if (v instanceof GObj) return v.cls.name;
    return 'java.lang.Object';
  }

  /* ---------- lexer ---------- */
  var KEYWORDS = { def: 1, var: 1, if: 1, else: 1, while: 1, for: 1, in: 1, return: 1, break: 1, continue: 1, switch: 1, case: 1, default: 1, true: 1, false: 1, null: 1, new: 1, class: 1, try: 1, catch: 1, finally: 1, throw: 1, assert: 1, instanceof: 1, as: 1, static: 1, final: 1, private: 1, public: 1, protected: 1, extends: 1, implements: 1, interface: 1, this: 1, super: 1, import: 1, package: 1, do: 1, void: 1, enum: 1 };
  var TYPES = { int: 1, long: 1, short: 1, byte: 1, double: 1, float: 1, boolean: 1, char: 1, String: 1, Integer: 1, Long: 1, Double: 1, Float: 1, Boolean: 1, Character: 1, BigDecimal: 1, BigInteger: 1, Object: 1, List: 1, Map: 1, ArrayList: 1, HashMap: 1, LinkedHashMap: 1, Set: 1, HashSet: 1, Number: 1, Closure: 1, def: 1, var: 1, void: 1, GString: 1 };
  var OPS = ['>>>=', '<=>', '==~', '...', '..<', '**=', '?.', '?:', '*.', '.&', '=~', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '<<', '>>', '->', '..', '**', '::', '+', '-', '*', '/', '%', '<', '>', '=', '!', '?', ':', '.', ',', ';', '(', ')', '[', ']', '{', '}', '&', '|', '^', '~', '@'];
  var CONT_AFTER = { '+': 1, '-': 1, '*': 1, '/': 1, '%': 1, '=': 1, '==': 1, '!=': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&&': 1, '||': 1, '?': 1, ':': 1, ',': 1, '(': 1, '[': 1, '{': 1, '.': 1, '?.': 1, '->': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '<<': 1, '?:': 1, '=~': 1, '==~': 1, '**': 1, '..': 1, '..<': 1, '<=>': 1, '&': 1, '|': 1 };
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1, depth = [];
    function push(t) { t.line = t.line || line; toks.push(t); }
    function last() { return toks[toks.length - 1]; }
    function regexAllowed() { var t = last(); if (!t) return true; if (t.k === 'op') return !/^(\)|\]|\}|\+\+|--)$/.test(t.v); if (t.k === 'id') return /^(return|in|case|assert|println|print)$/.test(t.v); return false; }
    function readGString(q, triple, startLine) {
      // returns parts
      var parts = [], lit = '';
      for (;;) {
        if (i >= n) throw new PErr('Unterminated string (a ' + (triple ? q + q + q : q) + ' is missing)', startLine);
        var c = src[i];
        if (triple ? src.startsWith(q + q + q, i) : c === q) { i += triple ? 3 : 1; break; }
        if (!triple && c === '\n') throw new PErr('Unterminated string: the closing ' + q + ' is missing on this line', startLine);
        if (c === '\n') line++;
        if (c === '\\') { var d = src[i + 1]; i += 2; lit += escChar(d); continue; }
        if (q === '"' && c === '$') {
          if (src[i + 1] === '{') {
            var dpt = 0, j = i + 1; for (; j < n; j++) { if (src[j] === '{') dpt++; else if (src[j] === '}') { dpt--; if (!dpt) break; } }
            if (lit) { parts.push(lit); lit = ''; }
            parts.push({ code: src.slice(i + 2, j), line: line });
            i = j + 1; continue;
          }
          var m = /^\$([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)/.exec(src.slice(i));
          if (m) { if (lit) { parts.push(lit); lit = ''; } var path = m[1]; parts.push({ code: path, line: line }); i += m[0].length; continue; }
        }
        lit += c; i++;
      }
      if (lit || !parts.length) parts.push(lit);
      return parts;
    }
    function escChar(d) { return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '0': '\0', s: ' ' }[d] !== undefined ? { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '0': '\0', s: ' ' }[d] : d === '\n' ? '' : d; }
    while (i < n) {
      var c = src[i];
      if (c === '\n') {
        line++; i++;
        if (depth.length && depth[depth.length - 1] !== '{') continue;
        var t = last();
        if (!t || (t.k === 'nl')) continue;
        if (t.k === 'op' && CONT_AFTER[t.v] && t.v !== '{' ) continue;
        if (t.k === 'op' && t.v === '{') continue;
        // a line starting with .method() or ?. continues
        var j = i; while (j < n && /[ \t\r\n]/.test(src[j])) j++;
        if ((src[j] === '.' && src[j + 1] !== '.') || src.startsWith('?.', j) || src.startsWith('?:', j)) continue;
        push({ k: 'nl', v: '\n', line: line - 1 });
        continue;
      }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { var e = src.indexOf('*/', i + 2); if (e < 0) e = n; for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 2; continue; }
      if (c === '#' && src[i + 1] === '!' && i === 0) { while (i < n && src[i] !== '\n') i++; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || '') && last() && last().k === 'op' && last().v !== ')' && last().v !== ']')) {
        var nm = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.(?!\.)\d[\d_]*)?(?:[eE][+-]?\d+)?)([gGlLiIdDfF])?/.exec(src.slice(i));
        var txt = nm[1].replace(/_/g, ''), suf = (nm[2] || '').toLowerCase(), v;
        if (/^0x/i.test(txt)) v = parseInt(txt.slice(2), 16); else if (/^0b/i.test(txt)) v = parseInt(txt.slice(2), 2); else v = parseFloat(txt);
        var kind = /[.eE]/.test(txt) ? (suf === 'd' || suf === 'f' ? 'dbl' : 'dec') : (suf === 'd' || suf === 'f' ? 'dbl' : suf === 'g' ? 'dec' : 'int');
        push({ k: 'num', v: v, kind: kind, scale: kind === 'dec' ? decScale(txt) : 0 }); i += nm[0].length; continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        var wm = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
        push({ k: 'id', v: wm[0] }); i += wm[0].length; continue;
      }
      if (c === '"' || c === "'") {
        var startLine = line, triple = src.startsWith(c + c + c, i);
        i += triple ? 3 : 1;
        if (c === "'") {
          var s = '';
          for (;;) { if (i >= n) throw new PErr('Unterminated string', startLine); var ch = src[i]; if (triple ? src.startsWith("'''", i) : ch === "'") { i += triple ? 3 : 1; break; } if (!triple && ch === '\n') throw new PErr('Unterminated string: the closing \' is missing on this line', startLine); if (ch === '\n') line++; if (ch === '\\') { s += escChar(src[i + 1]); i += 2; continue; } s += ch; i++; }
          push({ k: 'str', v: s, line: startLine }); continue;
        }
        var parts = readGString('"', triple, startLine);
        if (parts.length === 1 && typeof parts[0] === 'string') push({ k: 'str', v: parts[0], line: startLine });
        else push({ k: 'gstr', parts: parts, line: startLine });
        continue;
      }
      if (c === '/' && regexAllowed() && src[i + 1] !== '/' && src[i + 1] !== '=' && src[i + 1] !== ' ') {
        // slashy string
        var j2 = i + 1, rs = '';
        while (j2 < n && src[j2] !== '/') { if (src[j2] === '\n') break; if (src[j2] === '\\' && src[j2 + 1] === '/') { rs += '/'; j2 += 2; continue; } rs += src[j2]; j2++; }
        if (src[j2] === '/') { push({ k: 'str', v: rs, slashy: true }); i = j2 + 1; continue; }
      }
      var op = null;
      for (var k = 0; k < OPS.length; k++) if (src.startsWith(OPS[k], i)) { op = OPS[k]; break; }
      if (!op) throw new PErr('Unexpected character \'' + c + '\'', line);
      if (op === '(' || op === '[' || op === '{') depth.push(op);
      if (op === ')' || op === ']' || op === '}') depth.pop();
      if (op === '}' && last() && last().k === 'nl') toks.pop();
      push({ k: 'op', v: op }); i += op.length;
    }
    push({ k: 'nl', v: '\n' });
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
    function desc(t) { return t.k === 'eof' ? 'end of file' : t.k === 'nl' ? 'end of line' : t.k === 'str' ? 'a string' : t.k === 'gstr' ? 'a string' : '\'' + t.v + '\''; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg || 'Unexpected ' + desc(t), t.line); }
    function expect(v) { if (!isOp(v)) err('Expecting \'' + v + '\' but found ' + desc(peek())); return next(); }
    function skipNL() { while (peek().k === 'nl' || isOp(';')) next(); }
    function endStmt() { var t = peek(); if (t.k === 'nl' || isOp(';')) { next(); return; } if (isOp('}') || t.k === 'eof') return; err('Unexpected ' + desc(t) + ' (did you forget to start a new line, or a bracket?)'); }
    function program() { var body = []; skipNL(); while (peek().k !== 'eof') { body.push(statement()); skipNL(); } return body; }
    function block() {
      expect('{'); var body = []; skipNL();
      while (!isOp('}')) { if (peek().k === 'eof') err('Missing \'}\' at the end of a block'); body.push(statement()); skipNL(); }
      next(); return body;
    }
    function blockOrStmt() { skipNLOnce(); if (isOp('{')) return block(); return [statement(true)]; }
    function skipNLOnce() { while (peek().k === 'nl') next(); }
    function isTypeStart() {
      // Type name followed by identifier then = or newline: a declaration
      var t = peek();
      if (t.k !== 'id') return false;
      if (t.v === 'def' || t.v === 'var') return true;
      var j = 0;
      if (!(TYPES[t.v] || /^[A-Z]/.test(t.v))) return false;
      j = 1;
      // generics
      if (isOp('<', j)) { var d = 0; for (; p + j < toks.length; j++) { var tk = toks[p + j]; if (tk.k === 'op' && tk.v === '<') d++; else if (tk.k === 'op' && tk.v === '>') { d--; if (!d) { j++; break; } } else if (tk.k === 'op' && tk.v === '>>') { d -= 2; if (d <= 0) { j++; break; } } else if (tk.k !== 'id' && !(tk.k === 'op' && (tk.v === ',' || tk.v === '?'))) return false; } }
      while (isOp('[', j) && isOp(']', j + 1)) j += 2;
      var nt = peek(j);
      return nt.k === 'id' && !KEYWORDS[nt.v] && (isOp('=', j + 1) || peek(j + 1).k === 'nl' || isOp(';', j + 1) || isOp(',', j + 1) || isOp('(', j + 1) || isOp('}', j + 1) || peek(j + 1).k === 'eof' || isId('in', j + 1) || isOp(':', j + 1));
    }
    function skipType() {
      var t = next(); var name = t.v;
      if (isOp('<')) { var d = 0; do { var tk = next(); if (tk.k === 'op' && tk.v === '<') d++; else if (tk.k === 'op' && tk.v === '>') d--; else if (tk.k === 'op' && tk.v === '>>') d -= 2; } while (d > 0); }
      while (isOp('[') && isOp(']', 1)) { next(); next(); name += '[]'; }
      return name;
    }
    function modifiers() {
      for (;;) {
        if (peek().k === 'id' && /^(static|final|private|public|protected|synchronized|abstract)$/.test(peek().v)) { next(); continue; }
        if (isOp('@') && peek(1).k === 'id') { next(); next(); if (isOp('(')) { var d = 0; do { var tk = next(); if (tk.k === 'op' && tk.v === '(') d++; else if (tk.k === 'op' && tk.v === ')') d--; } while (d > 0 && peek().k !== 'eof'); } while (peek().k === 'nl') next(); continue; }
        break;
      }
    }
    function statement(single) {
      var t = peek(), line = t.line;
      if (t.k === 'id') {
        switch (t.v) {
          case 'import': case 'package': while (peek().k !== 'nl' && peek().k !== 'eof' && !isOp(';')) next(); return { t: 'empty' };
          case 'if': {
            next(); expect('('); skipNLOnce(); var c = expr(); skipNLOnce(); expect(')');
            var then = blockOrStmt(), els = null;
            var save = p; skipNL();
            if (isId('else')) { next(); skipNLOnce(); if (isId('if')) els = [statement()]; else els = blockOrStmt(); } else p = save;
            return { t: 'if', cond: c, then: then, els: els, line: line };
          }
          case 'while': { next(); expect('('); var wc = expr(); expect(')'); return { t: 'while', cond: wc, body: blockOrStmt(), line: line }; }
          case 'do': { next(); var db = block(); skipNLOnce(); if (!isId('while')) err('Expecting while after do { }'); next(); expect('('); var dc = expr(); expect(')'); return { t: 'dowhile', body: db, cond: dc, line: line }; }
          case 'for': {
            next(); expect('(');
            // for (x in list) / for (Type x in list) / for (x : list) / C-style
            var save2 = p;
            if (peek().k === 'id') {
              var j = 0; if (isTypeStart() || TYPES[peek().v] || /^[A-Z]/.test(peek().v) && peek(1).k === 'id') { var s2 = p; skipType(); j = p - s2; p = s2; }
              var vt = peek(j);
              if (vt.k === 'id' && (isId('in', j + 1) || isOp(':', j + 1))) {
                p += j; var vn = next().v; next(); var coll = expr(); expect(')');
                return { t: 'forin', v: vn, coll: coll, body: blockOrStmt(), line: line };
              }
            }
            p = save2;
            var init = isOp(';') ? null : (isTypeStart() ? declaration() : exprList()); expect(';');
            var cond = isOp(';') ? null : expr(); expect(';');
            var step = isOp(')') ? null : exprList(); expect(')');
            return { t: 'for', init: init, cond: cond, step: step, body: blockOrStmt(), line: line };
          }
          case 'switch': {
            next(); expect('('); var sv = expr(); expect(')'); skipNLOnce(); expect('{'); skipNL();
            var cases = [];
            while (!isOp('}')) {
              if (isId('case')) { next(); var ce = expr(); expect(':'); var body = []; skipNL(); while (!isId('case') && !isId('default') && !isOp('}')) { body.push(statement()); skipNL(); } cases.push({ v: ce, body: body }); continue; }
              if (isId('default')) { next(); expect(':'); var db2 = []; skipNL(); while (!isId('case') && !isId('default') && !isOp('}')) { db2.push(statement()); skipNL(); } cases.push({ def: true, body: db2 }); continue; }
              err('Expecting case or default inside switch');
            }
            next();
            return { t: 'switch', v: sv, cases: cases, line: line };
          }
          case 'return': { next(); var rv = peek().k === 'nl' || isOp(';') || isOp('}') || peek().k === 'eof' ? null : expr(); endStmt(); return { t: 'return', e: rv, line: line }; }
          case 'break': next(); endStmt(); return { t: 'break', line: line };
          case 'continue': next(); endStmt(); return { t: 'continue', line: line };
          case 'throw': { next(); var te = expr(); endStmt(); return { t: 'throw', e: te, line: line }; }
          case 'assert': { next(); var startTok = p; var ae = expr(); var msg = null; if (isOp(':') || isOp(',')) { next(); msg = expr(); } var atext = toks.slice(startTok, p).map(function (x) { return x.k === 'str' ? '\'' + x.v + '\'' : x.k === 'num' ? String(x.v) : x.v; }).join(' ').replace(/ ([.,)\]]) ?/g, '$1').replace(/([(\[]) /g, '$1'); endStmt(); return { t: 'assert', e: ae, msg: msg, text: atext, line: line }; }
          case 'try': {
            next(); var tb = block(), catches = [], fin = null;
            for (;;) {
              var s3 = p; skipNL();
              if (isId('catch')) { next(); expect('('); var types = []; if (peek().k === 'id' && peek(1).k === 'id') { types.push(next().v); while (isOp('|')) { next(); types.push(next().v); } } var cv = next().v; expect(')'); catches.push({ types: types, v: cv, body: block() }); continue; }
              if (isId('finally')) { next(); fin = block(); break; }
              p = s3; break;
            }
            return { t: 'try', body: tb, catches: catches, fin: fin, line: line };
          }
          case 'class': case 'interface': case 'enum': return classDecl();
          case 'static': case 'final': case 'private': case 'public': case 'protected': case 'abstract': case 'synchronized':
            if (!single) { modifiers(); if (isId('class')) return classDecl(); return statement(); }
            break;
        }
        // method definition: def name( / Type name(
        if (isMethodDef()) return methodDef();
        if (isTypeStart()) { var d = declaration(); endStmt(); return d; }
      }
      if (isOp('@') && peek(1).k === 'id') { modifiers(); return statement(single); }
      if (isOp('{') && !single) { /* a closure on its own or a block */ var b = block(); return { t: 'block', body: b, line: line }; }
      var e = expr(true);
      endStmt();
      return { t: 'expr', e: e, line: line };
    }
    function isMethodDef() {
      var save = p;
      try {
        modifiers();
        var t = peek();
        if (t.k !== 'id') return false;
        if (t.v === 'def' || TYPES[t.v] || /^[A-Z]/.test(t.v)) {
          if (t.v === 'def' || t.v === 'void') next(); else skipType();
          if (peek().k === 'id' && !KEYWORDS[peek().v] && isOp('(', 1)) {
            // find matching ) then {
            var q = p + 1, d = 0;
            for (; q < toks.length; q++) { var tk = toks[q]; if (tk.k === 'op' && tk.v === '(') d++; else if (tk.k === 'op' && tk.v === ')') { d--; if (!d) break; } }
            q++; while (toks[q] && toks[q].k === 'nl') q++;
            if (toks[q] && toks[q].k === 'id' && toks[q].v === 'throws') { q++; while (toks[q] && !(toks[q].k === 'op' && toks[q].v === '{')) q++; }
            return toks[q] && toks[q].k === 'op' && toks[q].v === '{';
          }
        }
        return false;
      } finally { p = save; }
    }
    function params() {
      expect('('); var ps = [];
      while (!isOp(')')) {
        skipNLOnce();
        modifiers();
        var type = null;
        if (peek().k === 'id' && (peek(1).k === 'id' || isOp('<', 1) || isOp('[', 1) && isOp(']', 2))) type = skipType();
        var nm = next(); if (nm.k !== 'id') err('Expecting a parameter name');
        var def = null; if (isOp('=')) { next(); def = expr(); }
        ps.push({ name: nm.v, type: type, def: def });
        skipNLOnce();
        if (isOp(',')) next();
      }
      next(); return ps;
    }
    function methodDef() {
      var line = peek().line; modifiers();
      var isStatic = false;
      var rt = peek().v; if (rt === 'def' || rt === 'void') next(); else skipType();
      var name = next().v;
      var ps = params();
      if (isId('throws')) { while (!isOp('{')) next(); }
      skipNLOnce();
      var body = block();
      return { t: 'method', name: name, params: ps, body: body, line: line, isStatic: isStatic, rtype: rt };
    }
    function declaration() {
      var line = peek().line; modifiers();
      var type = peek().v === 'def' || peek().v === 'var' ? (next(), null) : skipType();
      var decls = [];
      do {
        if (isOp(',')) next();
        var nm = next(); if (nm.k !== 'id') err('Expecting a variable name');
        var init = null; if (isOp('=')) { next(); skipNLOnce(); init = expr(); }
        decls.push({ name: nm.v, init: init });
      } while (isOp(','));
      return { t: 'decl', type: type, decls: decls, line: line };
    }
    function classDecl() {
      var kind = next().v, name = next().v, sup = null, line = peek().line;
      if (isId('extends')) { next(); sup = skipType(); }
      if (isId('implements')) { next(); skipType(); while (isOp(',')) { next(); skipType(); } }
      skipNLOnce(); expect('{'); skipNL();
      var fields = [], methods = [], ctors = [], enumVals = [];
      if (kind === 'enum') { while (peek().k === 'id' && !isOp('(', 1) || peek().k === 'id' && /^[A-Z_0-9]+$/.test(peek().v) && !isOp('(', 1)) { enumVals.push(next().v); if (isOp(',')) next(); skipNL(); if (isOp(';')) { next(); break; } } skipNL(); }
      while (!isOp('}')) {
        var save = p; modifiers(); var isStatic = toks.slice(save, p).some(function (t) { return t.v === 'static'; });
        if (peek().k === 'id' && peek().v === name && isOp('(', 1)) { next(); var cps = params(); skipNLOnce(); ctors.push({ params: cps, body: block() }); skipNL(); continue; }
        if (isMethodDef()) { var md = methodDef(); md.isStatic = isStatic; methods.push(md); skipNL(); continue; }
        if (isTypeStart() || peek().k === 'id') { var d = declaration(); d.isStatic = isStatic; fields.push(d); endStmt(); skipNL(); continue; }
        err('Unexpected ' + desc(peek()) + ' inside class ' + name);
      }
      next();
      return { t: 'class', name: name, sup: sup, fields: fields, methods: methods, ctors: ctors, enumVals: enumVals, kind: kind, line: line };
    }
    function exprList() { var l = [expr()]; while (isOp(',')) { next(); l.push(expr()); } return l.length === 1 ? l[0] : { t: 'seq', items: l }; }
    // precedence
    function expr(stmtLevel) { return assignment(stmtLevel); }
    var ASSIGN_OPS = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '**=': 1, '?=': 1 };
    function assignment(stmtLevel) {
      var l = ternary(stmtLevel);
      if (peek().k === 'op' && ASSIGN_OPS[peek().v]) {
        var op = next().v; skipNLOnce(); var r = assignment();
        if (!/^(var|prop|index|safeprop)$/.test(l.t)) err('Can\'t assign to this (only variables, properties and list items can go before =)');
        return { t: 'assign', op: op, l: l, r: r, line: peek().line };
      }
      if (l.t === 'mlassign') return l;
      return l;
    }
    function ternary(sl) {
      var c = elvis(sl);
      if (isOp('?')) { next(); skipNLOnce(); var a = ternary(); skipNLOnce(); expect(':'); skipNLOnce(); var b = ternary(); return { t: 'tern', c: c, a: a, b: b }; }
      return c;
    }
    function elvis(sl) { var l = or(sl); while (isOp('?:')) { next(); skipNLOnce(); l = { t: 'elvis', a: l, b: or() }; } return l; }
    function or(sl) { var l = and(sl); while (isOp('||')) { next(); skipNLOnce(); l = { t: 'or', a: l, b: and() }; } return l; }
    function and(sl) { var l = bitor(sl); while (isOp('&&')) { next(); skipNLOnce(); l = { t: 'and', a: l, b: bitor() }; } return l; }
    function bitor(sl) { var l = equality(sl); while (isOp('|') || isOp('^') || isOp('&')) { var o = next().v; l = { t: 'bin', op: o, a: l, b: equality() }; } return l; }
    function equality(sl) {
      var l = relational(sl);
      while (isOp('==') || isOp('!=') || isOp('<=>') || isOp('=~') || isOp('==~')) { var o = next().v, ln = peek().line; skipNLOnce(); l = { t: 'bin', op: o, a: l, b: relational(), line: ln }; }
      return l;
    }
    function relational(sl) {
      var l = shift(sl);
      for (;;) {
        if (isOp('<') || isOp('>') || isOp('<=') || isOp('>=')) { var o = next().v, ln = peek().line; l = { t: 'bin', op: o, a: l, b: shift(), line: ln }; continue; }
        if (isId('in')) { next(); l = { t: 'in', a: l, b: shift() }; continue; }
        if (isId('instanceof')) { next(); l = { t: 'instanceof', a: l, type: skipType() }; continue; }
        if (isId('as')) { next(); l = { t: 'as', a: l, type: skipType() }; continue; }
        return l;
      }
    }
    function shift(sl) {
      var l = range(sl);
      while (isOp('<<') || isOp('>>')) { var o = next().v, ln = peek().line; skipNLOnce(); l = { t: 'bin', op: o, a: l, b: range(), line: ln }; }
      return l;
    }
    function range(sl) { var l = additive(sl); if (isOp('..') || isOp('..<')) { var ex = next().v === '..<'; return { t: 'range', a: l, b: additive(), excl: ex }; } return l; }
    function additive(sl) { var l = mult(sl); while (isOp('+') || isOp('-')) { var o = next().v, ln = peek().line; skipNLOnce(); l = { t: 'bin', op: o, a: l, b: mult(), line: ln }; } return l; }
    function mult(sl) { var l = unary(sl); while (isOp('*') || isOp('/') || isOp('%')) { var o = next().v, ln = peek().line; skipNLOnce(); l = { t: 'bin', op: o, a: l, b: unary(), line: ln }; } return l; }
    function unary(sl) {
      if (isOp('!')) { next(); return { t: 'not', e: unary() }; }
      if (isOp('-')) { next(); var e = unary(); return e.t === 'num' ? { t: 'num', v: -e.v, kind: e.kind, scale: e.scale } : { t: 'neg', e: e }; }
      if (isOp('+')) { next(); return unary(); }
      if (isOp('~')) { next(); return { t: 'bnot', e: unary() }; }
      if (isOp('++') || isOp('--')) { var o = next().v; return { t: 'preinc', op: o, e: unary() }; }
      if (isOp('(') && peek(1).k === 'id' && (TYPES[peek(1).v] || /^[A-Z]/.test(peek(1).v)) && isOp(')', 2) && !(peek(3).k === 'op' && /^[+\-*\/%.,)\]}=<>!&|?:]$/.test(peek(3).v)) && peek(3).k !== 'nl') {
        next(); var ty = next().v; next(); return { t: 'as', a: unary(), type: ty };
      }
      return power(sl);
    }
    function power(sl) { var b = postfixExpr(sl); if (isOp('**')) { next(); return { t: 'bin', op: '**', a: b, b: unary() }; } return b; }
    function postfixExpr(sl) {
      var e = primary(sl);
      for (;;) {
        if (isOp('.') || isOp('?.') || isOp('*.')) {
          var dot = next().v; skipNLOnce();
          var nt = next(), name;
          if (nt.k === 'id') name = nt.v; else if (nt.k === 'str') name = nt.v; else if (nt.k === 'gstr') name = { gstr: nt }; else err('Expecting a property or method name after \'' + dot + '\'');
          if (typeof name !== 'string') err('Dynamic property names aren\'t supported here');
          if (isOp('(')) { var args = callArgs(); e = { t: 'mcall', obj: e, name: name, args: args, safe: dot === '?.', spread: dot === '*.', line: nt.line }; }
          else if (isOp('{') && !sl === false || isOp('{')) { var cl = closure(); e = { t: 'mcall', obj: e, name: name, args: [cl], safe: dot === '?.', spread: dot === '*.', line: nt.line }; }
          else if (sl && commandArgStart()) { var cargs = commandArgs(); e = { t: 'mcall', obj: e, name: name, args: cargs, safe: dot === '?.', line: nt.line }; }
          else e = { t: dot === '?.' ? 'safeprop' : dot === '*.' ? 'spreadprop' : 'prop', obj: e, name: name, line: nt.line };
          continue;
        }
        if (isOp('.&')) { next(); var mr = next().v; e = { t: 'mref', obj: e, name: mr }; continue; }
        if (isOp('[')) { next(); skipNLOnce(); var ix = exprListOrRange(); skipNLOnce(); expect(']'); e = { t: 'index', obj: e, ix: ix, line: peek().line }; continue; }
        if (isOp('(') && (e.t === 'var' || e.t === 'call' || e.t === 'closure' || e.t === 'index' || e.t === 'prop' || e.t === 'mcall')) { var a2 = callArgs(); if (e.t === 'var') e = { t: 'call', name: e.name, args: a2, line: e.line }; else e = { t: 'callv', f: e, args: a2 }; continue; }
        if (isOp('{') && (e.t === 'call' || e.t === 'mcall') && !e.closed) { var cl2 = closure(); e.args = e.args.concat([cl2]); e.closed = true; continue; }
        if (isOp('++') || isOp('--')) { var o = next().v; e = { t: 'postinc', op: o, e: e }; continue; }
        return e;
      }
    }
    function exprListOrRange() { var a = expr(); if (isOp(',')) { var items = [a]; while (isOp(',')) { next(); items.push(expr()); } return { t: 'list', items: items }; } return a; }
    function callArgs() {
      expect('('); var args = [], named = null;
      skipNLOnce();
      while (!isOp(')')) {
        if ((peek().k === 'id' || peek().k === 'str') && isOp(':', 1)) { var k = next().v; next(); skipNLOnce(); (named = named || []).push({ k: { t: 'str', v: k }, v: expr() }); }
        else args.push(expr());
        skipNLOnce();
        if (isOp(',')) { next(); skipNLOnce(); }
        else if (!isOp(')')) err('Expecting \',\' or \')\' in the argument list but found ' + desc(peek()));
      }
      next();
      if (named) args.unshift({ t: 'map', entries: named });
      if (isOp('{')) { args.push(closure()); }
      return args;
    }
    function commandArgStart() {
      var t = peek();
      if (t.k === 'str' || t.k === 'gstr' || t.k === 'num') return true;
      if (t.k === 'id') return !/^(in|instanceof|as|else|case|default)$/.test(t.v);
      if (t.k === 'op') return t.v === '[' || t.v === '-' && false || t.v === '!' ;
      return false;
    }
    function commandArgs() {
      var args = [], named = null;
      for (;;) {
        if ((peek().k === 'id' || peek().k === 'str') && isOp(':', 1)) { var k = next().v; next(); (named = named || []).push({ k: { t: 'str', v: k }, v: expr() }); }
        else args.push(expr());
        if (isOp(',')) { next(); skipNLOnce(); continue; }
        break;
      }
      if (named) args.unshift({ t: 'map', entries: named });
      return args;
    }
    function closure() {
      var line = peek().line; expect('{'); skipNLOnce();
      var ps = null, save = p;
      // params ->
      var j = 0, ok = false;
      while (true) { var t = peek(j); if (t.k === 'op' && t.v === '->') { ok = true; break; } if (t.k === 'id' || t.k === 'op' && (t.v === ',' || t.v === '<' || t.v === '>' || t.v === '[' || t.v === ']' || t.v === '=') || t.k === 'num' || t.k === 'str') { j++; continue; } break; }
      if (ok) { ps = []; while (!isOp('->')) { var a = next(); var b2 = peek(); var pname = a.v; if (b2.k === 'id' && !isOp('->')) { pname = next().v; } var def = null; if (isOp('=')) { next(); def = expr(); } ps.push({ name: pname, def: def }); if (isOp(',')) next(); } next(); }
      else p = save;
      var body = []; skipNL();
      while (!isOp('}')) { if (peek().k === 'eof') err('Missing \'}\' at the end of a closure'); body.push(statement()); skipNL(); }
      next();
      return { t: 'closure', params: ps, body: body, line: line };
    }
    function primary(sl) {
      var t = next();
      switch (t.k) {
        case 'num': return { t: 'num', v: t.v, kind: t.kind, scale: t.scale };
        case 'str': return { t: 'str', v: t.v };
        case 'gstr': return { t: 'gstr', parts: t.parts.map(function (x) { if (typeof x === 'string') return x; var sub = parse(x.code, (x.line || t.line) - 1); var st = sub[0]; return st && st.t === 'expr' ? st.e : { t: 'str', v: '' }; }), line: t.line };
        case 'id': {
          switch (t.v) {
            case 'true': return { t: 'lit', v: true };
            case 'false': return { t: 'lit', v: false };
            case 'null': return { t: 'lit', v: null };
            case 'this': return { t: 'this' };
            case 'super': return { t: 'super' };
            case 'new': {
              var tn = skipType().replace(/\[\]$/, '');
              if (isOp('[')) { next(); var sz = expr(); expect(']'); return { t: 'newarr', size: sz, type: tn }; }
              var args = isOp('(') ? callArgs() : [];
              if (isOp('{')) { /* anonymous class: ignore body */ var d = 0; do { var tk = next(); if (tk.k === 'op' && tk.v === '{') d++; else if (tk.k === 'op' && tk.v === '}') d--; } while (d > 0); }
              return { t: 'new', type: tn, args: args, line: t.line };
            }
            case 'def': case 'var': err('Unexpected \'' + t.v + '\'');
          }
          // command call: println "hi"
          if (sl && (t.v === 'println' || t.v === 'print' || t.v === 'printf' || t.v === 'sleep') && !isOp('(') && !isOp('.') && !isOp('=')) {
            if (peek().k === 'nl' || isOp(';') || isOp('}') || peek().k === 'eof') return { t: 'call', name: t.v, args: [], line: t.line };
            return { t: 'call', name: t.v, args: commandArgs(), line: t.line };
          }
          if (sl && !isOp('(') && commandArgStart() && peek().k !== 'nl' && !(peek().k === 'id' && /^[A-Z]/.test(t.v)) && !KEYWORDS[t.v]) {
            return { t: 'call', name: t.v, args: commandArgs(), line: t.line };
          }
          if (isOp('{') && sl === 'arg') { /* nothing */ }
          return { t: 'var', name: t.v, line: t.line };
        }
        case 'op':
          if (t.v === '(') { skipNLOnce(); var e = expr(); skipNLOnce(); expect(')'); return { t: 'paren', e: e }; }
          if (t.v === '[') {
            skipNLOnce();
            if (isOp(':') && isOp(']', 1)) { next(); next(); return { t: 'map', entries: [] }; }
            if (isOp(']')) { next(); return { t: 'list', items: [] }; }
            var first = true, isMap = false, items = [], entries = [];
            while (!isOp(']')) {
              skipNLOnce();
              if (first && (peek().k === 'id' || peek().k === 'str' || peek().k === 'num') && isOp(':', 1)) isMap = true;
              if (first && isOp('(') ) { /* (expr): value map key */ var sv = p; var depth = 0; var q = p; for (; q < toks.length; q++) { var tk = toks[q]; if (tk.k === 'op' && tk.v === '(') depth++; else if (tk.k === 'op' && tk.v === ')') { depth--; if (!depth) break; } } if (toks[q + 1] && toks[q + 1].k === 'op' && toks[q + 1].v === ':') isMap = true; p = sv; }
              first = false;
              if (isMap) {
                var kt = peek(), key;
                if ((kt.k === 'id' || kt.k === 'num' || kt.k === 'str') && isOp(':', 1)) { next(); key = kt.k === 'num' ? { t: 'num', v: kt.v, kind: kt.kind, scale: kt.scale } : { t: 'str', v: kt.v }; }
                else key = postfixExpr();
                expect(':'); skipNLOnce(); entries.push({ k: key, v: expr() });
              } else items.push(expr());
              skipNLOnce();
              if (isOp(',')) { next(); skipNLOnce(); } else if (!isOp(']')) err('Expecting \',\' or \']\' but found ' + desc(peek()));
            }
            next();
            return isMap ? { t: 'map', entries: entries } : { t: 'list', items: items };
          }
          if (t.v === '{') { p--; return closure(); }
          break;
        case 'nl': err('Unexpected end of line (something is missing here)', t);
        case 'eof': err('Unexpected end of file (something is missing)', t);
      }
      err('Unexpected ' + desc(t), t);
    }
    return program();
  }

  /* ---------- interpreter ---------- */
  var findMethod, callMethodOn;
  function run(code, stdin) {
    var out = '', steps = 0, MAX = 2e7, curLine = 0;
    var inLines = (stdin || '').length ? stdin.replace(/\n$/, '').split('\n') : [];
    function tick() { if (++steps > MAX) throw new Timeout(); }
    function write(s) { out += s; if (out.length > 200000) { out = out.slice(0, 200000) + '\n...(too much output, stopped)'; throw new Timeout(); } }
    function rt(type, msg) { throw new GThrow(new Exc(type, msg), curLine); }
    function Env(parent) { this.vars = new Map(); this.parent = parent; }
    Env.prototype.find = function (n) { for (var e = this; e; e = e.parent) if (e.vars.has(n)) return e; return null; };
    var globals = new Env(null);
    var methods = Object.create(null), classes = Object.create(null);
    var binding = new Map();

    // numbers
    function toNumber(v, what) {
      if (isNum(v)) return v;
      if (typeof v === 'string' && v.length === 1) return v.charCodeAt(0);
      rt('MissingMethodException', 'No signature of method ' + what + ' is applicable for argument types: (' + typeName(v).replace(/^java\.(lang|util)\./, '') + ')');
    }
    function arith(op, a, b) {
      if (op === '+') {
        if (typeof a === 'string' || a && a.gstr) return str(a) + str(b);
        if (Array.isArray(a)) return a.concat(Array.isArray(b) ? b : b instanceof Range ? rangeList(b) : [b]);
        if (a instanceof GMap) { var m = new GMap(); a.entries().forEach(function (e) { m.set(e[0], e[1]); }); if (b instanceof GMap) b.entries().forEach(function (e) { m.set(e[0], e[1]); }); return m; }
        if (typeof b === 'string' && !isNum(a)) return str(a) + b;
        if (typeof b === 'string' && isNum(a)) return str(a) + b;
      }
      if (op === '-') {
        if (typeof a === 'string') return a.replace(str(b), '');
        if (Array.isArray(a)) { var rem = Array.isArray(b) ? b : [b]; return a.filter(function (x) { return !rem.some(function (y) { return geq(x, y); }); }); }
        if (a instanceof GMap) { var m2 = new GMap(); a.entries().forEach(function (e) { if (!(b instanceof GMap && b.has(e[0]))) m2.set(e[0], e[1]); }); return m2; }
      }
      if (op === '*') {
        if (typeof a === 'string') return a.repeat(Math.max(0, numv(b)));
        if (Array.isArray(a)) { var r = []; for (var i = 0; i < numv(b); i++) r = r.concat(a); return r; }
      }
      if (op === '<<') {
        if (Array.isArray(a)) { a.push(b); return a; }
        if (a instanceof GMap && b instanceof GMap) { b.entries().forEach(function (e) { a.set(e[0], e[1]); }); return a; }
        if (typeof a === 'string') return a + str(b);
      }
      if (a === null || b === null) rt('NullPointerException', 'Cannot execute null' + { '+': '+', '-': '-', '*': '*', '/': '/' }[op] + (b === null ? 'null' : str(b)));
      a = toNumber(a, op); b = toNumber(b, op);
      var x = numv(a), y = numv(b);
      var dbl = a instanceof Dbl || b instanceof Dbl, dec = !dbl && (a instanceof Dec || b instanceof Dec);
      var sa = a instanceof Dec ? a.scale : 0, sb = b instanceof Dec ? b.scale : 0;
      switch (op) {
        case '+': return dbl ? new Dbl(x + y) : dec ? mkDec(x + y, Math.max(sa, sb)) : intRes(x + y);
        case '-': return dbl ? new Dbl(x - y) : dec ? mkDec(x - y, Math.max(sa, sb)) : intRes(x - y);
        case '*': return dbl ? new Dbl(x * y) : dec ? mkDec(x * y, sa + sb) : intRes(x * y);
        case '/':
          if (y === 0 && !dbl) rt('ArithmeticException', 'Division by zero');
          if (dbl) return new Dbl(x / y);
          var q = x / y; var rq = Math.round(q * 1e10) / 1e10;
          var sc = Math.max(sa, decScale(rq)); if (sc > 10) sc = 10;
          var dv = mkDec(rq, sc);
          // strip trailing zeros like Groovy's division
          var s = dv.v.toFixed(dv.scale); if (s.indexOf('.') >= 0) { s = s.replace(/0+$/, '').replace(/\.$/, ''); }
          return new Dec(parseFloat(s), s.indexOf('.') >= 0 ? s.length - s.indexOf('.') - 1 : 0);
        case '%': if (y === 0 && !dbl) rt('ArithmeticException', 'Division by zero'); return dbl ? new Dbl(x % y) : dec ? mkDec(x % y, Math.max(sa, sb)) : x % y;
        case '**': { var pw = Math.pow(x, y); if (dbl || y < 0) return new Dbl(pw); if (dec) return mkDec(pw, sa * y); return intRes(pw); }
        case '<<': return x << y;
        case '>>': return x >> y;
        case '&': return x & y;
        case '|': return x | y;
        case '^': return x ^ y;
      }
    }
    function intRes(v) { return v; }
    function geq(a, b) {
      if (a === b) return true;
      if (a === null || b === null) return false;
      if (isNum(a) && isNum(b)) return numv(a) === numv(b);
      if (typeof a === 'string' && typeof b === 'string') return a === b;
      if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every(function (x, i) { return geq(x, b[i]); });
      if (Array.isArray(a) && b instanceof Range) return geq(a, rangeList(b));
      if (a instanceof Range && Array.isArray(b)) return geq(rangeList(a), b);
      if (a instanceof GMap && b instanceof GMap) return a.size() === b.size() && a.entries().every(function (e) { return b.has(e[0]) && geq(e[1], b.get(e[0])); });
      if (a instanceof GObj && findMethod(a.cls, 'equals')) return truthy(callMethodOn(a, 'equals', [b]));
      if (typeof a === 'string' && b && typeof b === 'object' && b.length === 1) return false;
      return false;
    }
    function gcmp(a, b) {
      if (isNum(a) && isNum(b)) { var x = numv(a), y = numv(b); return x < y ? -1 : x > y ? 1 : 0; }
      if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
      if (a === null) return b === null ? 0 : -1;
      if (b === null) return 1;
      if (a instanceof GObj && findMethod(a.cls, 'compareTo')) return numv(callMethodOn(a, 'compareTo', [b]));
      if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? 1 : -1;
      rt('IllegalArgumentException', 'Cannot compare ' + typeName(a) + ' with value \'' + str(a) + '\' and ' + typeName(b) + ' with value \'' + str(b) + '\'');
    }
    function toRegex(p) { if (p instanceof RegExp) return p; try { return new RegExp(str(p)); } catch (e) { rt('PatternSyntaxException', String(e.message).replace(/^Invalid regular expression: /, '')); } }
    function iter(v) {
      if (Array.isArray(v)) return v;
      if (v instanceof Range) return rangeList(v);
      if (v instanceof GMap) return v.entries().map(function (e) { return mkEntry(e[0], e[1]); });
      if (typeof v === 'string') return v.split('');
      if (v === null) return [];
      if (v instanceof Matcher) return matchesOf(v);
      return [v];
    }
    function mkEntry(k, v) { var m = new GMap(); m.set('key', k); m.set('value', v); m.isEntry = true; return m; }
    function matchesOf(m) { var re = new RegExp(m.re.source, m.re.flags.replace('g', '') + 'g'), res = [], x; while ((x = re.exec(m.str))) { res.push(x.length > 1 ? Array.prototype.slice.call(x) : x[0]); if (!x[0]) re.lastIndex++; } return res; }

    // closures
    function callClosure(c, args) {
      if (c instanceof BuiltinFn) return c.fn(args);
      if (!(c instanceof Closure)) { if (c instanceof GMap) rt('MissingMethodException', 'Can\'t call a map like a function'); rt('MissingMethodException', 'Can\'t call ' + str(c) + ' like a function'); }
      var env = new Env(c.env);
      if (c.params === null) { env.vars.set('it', args.length ? args[0] : null); }
      else {
        // a single map-entry param with 2 declared params: k, v
        if (c.params.length === 2 && args.length === 1 && args[0] instanceof GMap && args[0].isEntry) args = [args[0].get('key'), args[0].get('value')];
        c.params.forEach(function (p, i) { env.vars.set(p.name, i < args.length ? args[i] : p.def ? ev(p.def, env, c.self) : null); });
      }
      depth++; if (depth > 1500) { depth = 0; rt('StackOverflowError', 'too many nested calls (does a method keep calling itself forever?)'); }
      try { return execBody(c.body, env, c.self); }
      catch (e) { if (e instanceof RetSig) return e.v; throw e; }
      finally { depth--; }
    }
    var depth = 0;
    function execBody(stmts, env, self) { var last = null; for (var i = 0; i < stmts.length; i++) last = exec(stmts[i], env, self); return last; }

    // classes and objects
    findMethod = function (cls, name) { for (var c = cls; c; c = c.superclass) if (c.methods[name]) return c.methods[name]; return null; };
    callMethodOn = function (obj, name, args) { var mlist = findMethod(obj.cls, name); return invokeMethod(mlist, args, obj, name); };
    function invokeMethod(mlist, args, self, name) {
      // choose by number of args
      var m = null;
      for (var i = 0; i < mlist.length; i++) { var c = mlist[i]; var req = c.params.filter(function (p) { return !p.def; }).length; if (args.length >= req && args.length <= c.params.length) { m = c; break; } }
      if (!m) rt('MissingMethodException', 'No signature of method: ' + name + '() is applicable for ' + args.length + ' argument' + (args.length === 1 ? '' : 's') + ' (it expects ' + mlist[0].params.length + ')');
      var env = new Env(globals);
      m.params.forEach(function (p, i) { env.vars.set(p.name, i < args.length ? coerce(args[i], p.type, p.name) : p.def ? ev(p.def, env, self) : null); });
      depth++; if (depth > 1500) { depth = 0; rt('StackOverflowError', 'too many nested calls (does a method keep calling itself forever?)'); }
      try { var r = execBody(m.body, env, self); return m.rtype === 'void' ? null : r; }
      catch (e) { if (e instanceof RetSig) return m.rtype === 'void' ? null : coerce(e.v, m.rtype && m.rtype !== 'def' ? m.rtype : null, 'return value'); throw e; }
      finally { depth--; }
    }
    function coerce(v, type, what) {
      if (!type || type === 'def' || type === 'var' || type === 'Object' || v === null) return v;
      switch (type) {
        case 'int': case 'Integer': case 'long': case 'Long': case 'short': case 'byte':
          if (typeof v === 'number') return v;
          if (v instanceof Dbl || v instanceof Dec) return Math.trunc(v.v);
          if (typeof v === 'string' && v.length === 1 && (type === 'int' || type === 'char')) return v.charCodeAt(0);
          rt('GroovyCastException', 'Cannot cast object \'' + str(v) + '\' with class \'' + typeName(v) + '\' to class \'' + (type === 'int' ? 'int' : 'java.lang.Integer') + '\'');
          break;
        case 'double': case 'Double': case 'float': case 'Float': if (isNum(v)) return new Dbl(numv(v)); rt('GroovyCastException', 'Cannot cast object \'' + str(v) + '\' with class \'' + typeName(v) + '\' to class \'double\''); break;
        case 'BigDecimal': if (isNum(v)) return v instanceof Dec ? v : mkDec(numv(v), v instanceof Dbl ? decScale(v.v) : 0); break;
        case 'String': return typeof v === 'string' ? v : str(v);
        case 'boolean': case 'Boolean': return truthy(v);
        case 'char': case 'Character': if (typeof v === 'string') return v[0]; if (typeof v === 'number') return String.fromCharCode(v); break;
        case 'List': case 'ArrayList': if (v instanceof Range) return rangeList(v); return v;
      }
      return v;
    }
    function declareClass(node) {
      var cls = new GClass(node.name, node);
      if (node.sup) { cls.superclass = classes[node.sup] || null; if (!cls.superclass && !/^(Object|Exception|RuntimeException)$/.test(node.sup)) rt('ClassNotFoundException', 'unable to resolve class ' + node.sup); if (/Exception$/.test(node.sup)) cls.isException = true; }
      node.methods.forEach(function (m) { (cls.methods[m.name] = cls.methods[m.name] || []).push(m); });
      cls.ctors = node.ctors;
      cls.fields = node.fields;
      classes[node.name] = cls;
      // static fields
      node.fields.forEach(function (f) { if (f.isStatic) f.decls.forEach(function (d) { cls.statics.set(d.name, d.init ? ev(d.init, globals, null) : null); }); });
      if (node.kind === 'enum') node.enumVals.forEach(function (ev0, i) { var o = new GObj(cls); o.f.set('name', ev0); o.f.set('ordinal', i); o.isEnum = true; cls.statics.set(ev0, o); });
      return cls;
    }
    function instantiate(cls, args) {
      var o = new GObj(cls);
      var chain = []; for (var c = cls; c; c = c.superclass) chain.unshift(c);
      chain.forEach(function (c) { c.fields.forEach(function (f) { if (!f.isStatic) f.decls.forEach(function (d) { o.f.set(d.name, d.init ? coerce(ev(d.init, globals, o), f.type, d.name) : defaultFor(f.type)); o.ftypes = o.ftypes || {}; o.ftypes[d.name] = f.type; }); }); });
      if (cls.isException) { o.f.set('message', args.length ? str(args[0]) : null); }
      if (cls.ctors.length) {
        var ct = null; for (var i = 0; i < cls.ctors.length; i++) if (cls.ctors[i].params.length === args.length) ct = cls.ctors[i];
        if (!ct) rt('GroovyRuntimeException', 'Could not find matching constructor for: ' + cls.name + '(' + args.map(function (a) { return typeName(a).replace(/^java\.(lang|util)\./, ''); }).join(', ') + ')');
        var env = new Env(globals);
        ct.params.forEach(function (p, i) { env.vars.set(p.name, coerce(args[i], p.type, p.name)); });
        try { execBody(ct.body, env, o); } catch (e) { if (!(e instanceof RetSig)) throw e; }
      } else if (args.length === 1 && args[0] instanceof GMap) {
        args[0].entries().forEach(function (e) { var k = str(e[0]); if (!o.f.has(k)) rt('MissingPropertyException', 'No such property: ' + k + ' for class: ' + cls.name); o.f.set(k, coerce(e[1], o.ftypes && o.ftypes[k], k)); });
      } else if (args.length && !cls.isException) {
        // positional (tuple-style) constructor: set fields in order
        var names = []; chain.forEach(function (c) { c.fields.forEach(function (f) { if (!f.isStatic) f.decls.forEach(function (d) { names.push(d.name); }); }); });
        if (args.length > names.length) rt('GroovyRuntimeException', 'Could not find matching constructor for: ' + cls.name + '(' + args.length + ' arguments)');
        args.forEach(function (a, i) { o.f.set(names[i], coerce(a, o.ftypes && o.ftypes[names[i]], names[i])); });
      }
      return o;
    }
    function defaultFor(type) { if (!type) return null; if (/^(int|long|short|byte)$/.test(type)) return 0; if (/^(double|float)$/.test(type)) return new Dbl(0); if (type === 'boolean') return false; return null; }

    // variables
    function lookupVar(name, env, self) {
      var e = env.find(name);
      if (e) return e.vars.get(name);
      if (self instanceof GObj) { if (self.f.has(name)) return self.f.get(name); for (var c = self.cls; c; c = c.superclass) if (c.statics.has(name)) return c.statics.get(name); }
      if (binding.has(name)) return binding.get(name);
      if (classes[name]) return classes[name];
      if (name === 'Math') return { mathObj: true };
      if (/^(System|Integer|Double|String|Character|Boolean|Long|BigDecimal|Collections|Arrays|Thread|Scanner|Float)$/.test(name)) return { staticType: name };
      if (methods[name]) return new BuiltinFn(name, function (args) { return invokeMethod(methods[name], args, null, name); });
      rt('MissingPropertyException', 'No such property: ' + name + ' for class: Script1');
    }
    function setVar(name, v, env, self, declare) {
      if (declare) { env.vars.set(name, v); return; }
      var e = env.find(name);
      if (e) { var t = e.types && e.types[name]; e.vars.set(name, t ? coerce(v, t, name) : v); return; }
      if (self instanceof GObj && self.f.has(name)) { self.f.set(name, coerce(v, self.ftypes && self.ftypes[name], name)); return; }
      if (self instanceof GObj) { for (var c = self.cls; c; c = c.superclass) if (c.statics.has(name)) { c.statics.set(name, v); return; } }
      binding.set(name, v);
    }

    // property access
    function getProp(obj, name, node) {
      if (obj === null) rt('NullPointerException', 'Cannot get property \'' + name + '\' on null object');
      if (obj instanceof GMap) { if (name === 'class') return { className: 'java.util.LinkedHashMap' }; return obj.get(name); }
      if (obj instanceof GObj) {
        var getter = 'get' + name[0].toUpperCase() + name.slice(1);
        if (findMethod(obj.cls, getter)) return callMethodOn(obj, getter, []);
        if (obj.f.has(name)) return obj.f.get(name);
        if (name === 'class') return obj.cls;
        if (obj.isEnum && name === 'name') return obj.f.get('name');
        rt('MissingPropertyException', 'No such property: ' + name + ' for class: ' + obj.cls.name);
      }
      if (obj instanceof GClass) { for (var c = obj; c; c = c.superclass) if (c.statics.has(name)) return c.statics.get(name); if (name === 'name' || name === 'simpleName') return obj.name; rt('MissingPropertyException', 'No such property: ' + name + ' for class: ' + obj.name); }
      if (obj && obj.mathObj) { if (name === 'PI') return new Dbl(Math.PI); if (name === 'E') return new Dbl(Math.E); }
      if (obj && obj.staticType) {
        var st = obj.staticType;
        if (st === 'Integer' && name === 'MAX_VALUE') return 2147483647;
        if (st === 'Integer' && name === 'MIN_VALUE') return -2147483648;
        if (st === 'System' && name === 'in') return { stdin: true };
        if (st === 'System' && name === 'out') return { sysout: true };
      }
      if (obj instanceof Exc) { if (name === 'message') return obj.message; if (name === 'class') return { className: 'java.lang.' + obj.type, simpleName: obj.type }; }
      if (obj && obj.className) { if (name === 'name') return obj.className; if (name === 'simpleName') return obj.simpleName || obj.className.replace(/^.*\./, ''); }
      if (Array.isArray(obj)) {
        if (name === 'size') return obj.length;
        if (name === 'class') return { className: 'java.util.ArrayList' };
        if (name === 'first') return obj[0];
        if (name === 'last') return obj[obj.length - 1];
        if (name === 'empty') return obj.length === 0;
        return obj.map(function (x) { return getProp(x, name, node); });
      }
      if (typeof obj === 'string') { if (name === 'length') rt('MissingPropertyException', 'No such property: length for class: java.lang.String (use .length() or .size())'); if (name === 'class') return { className: 'java.lang.String' }; if (name === 'empty') return obj.length === 0; }
      if (name === 'class') return { className: typeName(obj) };
      if (obj instanceof Range) { if (name === 'from') return obj.from; if (name === 'to') return obj.to; if (name === 'size') return rangeList(obj).length; }
      rt('MissingPropertyException', 'No such property: ' + name + ' for class: ' + typeName(obj));
    }
    function setProp(obj, name, v) {
      if (obj === null) rt('NullPointerException', 'Cannot set property \'' + name + '\' on null object');
      if (obj instanceof GMap) { obj.set(name, v); return; }
      if (obj instanceof GObj) { var setter = 'set' + name[0].toUpperCase() + name.slice(1); if (findMethod(obj.cls, setter)) { callMethodOn(obj, setter, [v]); return; } if (!obj.f.has(name)) rt('MissingPropertyException', 'No such property: ' + name + ' for class: ' + obj.cls.name); obj.f.set(name, coerce(v, obj.ftypes && obj.ftypes[name], name)); return; }
      if (obj instanceof GClass) { obj.statics.set(name, v); return; }
      rt('ReadOnlyPropertyException', 'Cannot set read-only property: ' + name + ' for class: ' + typeName(obj));
    }
    function getIndex(obj, ix) {
      if (obj === null) rt('NullPointerException', 'Cannot invoke method getAt() on null object');
      if (obj instanceof GMap) return obj.get(ix);
      if (obj instanceof Matcher) { var mlist = matchesOf(obj); var mi = numv(ix); if (mi < 0) mi += mlist.length; if (mi >= mlist.length) rt('IndexOutOfBoundsException', 'index is out of range ' + numv(ix)); return mlist[mi]; }
      var seq = typeof obj === 'string' ? obj : obj instanceof Range ? rangeList(obj) : Array.isArray(obj) ? obj : null;
      if (seq === null) { if (obj instanceof GObj && findMethod(obj.cls, 'getAt')) return callMethodOn(obj, 'getAt', [ix]); rt('MissingMethodException', 'No signature of method: ' + typeName(obj) + '.getAt() is applicable'); }
      if (ix instanceof Range || Array.isArray(ix)) {
        var idxs = ix instanceof Range ? (function () { var a = numv(ix.from), b = numv(ix.to); if (a < 0) a += seq.length; if (b < 0) b += seq.length; return rangeList(new Range(a, b, ix.excl)); })() : ix.map(numv);
        var res = idxs.map(function (i) { if (i < 0) i += seq.length; if (i >= seq.length || i < 0) rt('IndexOutOfBoundsException', 'Index: ' + i + ', Size: ' + seq.length); return seq[i]; });
        return typeof obj === 'string' ? res.join('') : res;
      }
      var i = numv(ix);
      if (i < 0) i += seq.length;
      if (typeof obj === 'string') { if (i >= seq.length || i < 0) rt('StringIndexOutOfBoundsException', 'String index out of range: ' + numv(ix)); return seq[i]; }
      if (i >= seq.length || i < 0) { if (Array.isArray(obj)) return null; rt('IndexOutOfBoundsException', 'Index ' + numv(ix) + ' out of bounds'); }
      return seq[i];
    }
    function setIndex(obj, ix, v) {
      if (obj instanceof GMap) { obj.set(ix, v); return; }
      if (Array.isArray(obj)) { var i = numv(ix); if (i < 0) i += obj.length; if (i < 0) rt('ArrayIndexOutOfBoundsException', 'Negative array index [' + numv(ix) + '] too large for array size ' + obj.length); while (obj.length < i) obj.push(null); obj[i] = v; return; }
      rt('MissingMethodException', 'No signature of method: ' + typeName(obj) + '.putAt() is applicable');
    }

    // ----- builtin methods on values -----
    function cl(f) { return function (x) { return callClosure(f, [x]); }; }
    function listMethod(a, name, args) {
      var f = args[0];
      switch (name) {
        case 'size': return a.length;
        case 'isEmpty': return a.length === 0;
        case 'add': if (args.length === 2) { a.splice(numv(args[0]), 0, args[1]); return null; } a.push(args[0]); return true;
        case 'addAll': iter(args[0]).forEach(function (x) { a.push(x); }); return true;
        case 'push': a.push(args[0]); return true;
        case 'pop': if (!a.length) rt('NoSuchElementException', 'Cannot pop() an empty List'); return a.pop();
        case 'remove': { if (typeof f === 'number' && args.length === 1) { if (f >= a.length || f < 0) rt('IndexOutOfBoundsException', 'Index: ' + f + ', Size: ' + a.length); return a.splice(f, 1)[0]; } for (var i = 0; i < a.length; i++) if (geq(a[i], f)) { a.splice(i, 1); return true; } return false; }
        case 'removeAt': return a.splice(numv(f), 1)[0];
        case 'removeIf': { var before = a.length; for (var j = a.length - 1; j >= 0; j--) if (truthy(callClosure(f, [a[j]]))) a.splice(j, 1); return a.length !== before; }
        case 'clear': a.length = 0; return null;
        case 'get': case 'getAt': return getIndex(a, f);
        case 'set': { var old = a[numv(f)]; a[numv(f)] = args[1]; return old; }
        case 'contains': return a.some(function (x) { return geq(x, f); });
        case 'indexOf': for (var k = 0; k < a.length; k++) if (geq(a[k], f)) return k; return -1;
        case 'lastIndexOf': for (var k2 = a.length - 1; k2 >= 0; k2--) if (geq(a[k2], f)) return k2; return -1;
        case 'first': if (!a.length) rt('NoSuchElementException', 'Cannot access first() element from an empty List'); return a[0];
        case 'last': if (!a.length) rt('NoSuchElementException', 'Cannot access last() element from an empty List'); return a[a.length - 1];
        case 'head': return a[0];
        case 'tail': return a.slice(1);
        case 'init': return a.slice(0, -1);
        case 'each': a.slice().forEach(function (x) { tick(); callClosure(f, [x]); }); return a;
        case 'eachWithIndex': a.slice().forEach(function (x, i) { tick(); callClosure(f, [x, i]); }); return a;
        case 'reverseEach': a.slice().reverse().forEach(function (x) { callClosure(f, [x]); }); return a;
        case 'collect': return a.map(function (x) { tick(); return f ? callClosure(f, [x]) : x; });
        case 'collectMany': return a.reduce(function (acc, x) { return acc.concat(iter(callClosure(f, [x]))); }, []);
        case 'withIndex': return a.map(function (x, i) { return [x, i]; });
        case 'collectEntries': { var m = new GMap(); a.forEach(function (x) { var r = f ? callClosure(f, [x]) : x; if (Array.isArray(r)) m.set(r[0], r[1]); else if (r instanceof GMap) r.entries().forEach(function (e) { m.set(e[0], e[1]); }); }); return m; }
        case 'findAll': return a.filter(function (x) { tick(); return truthy(f ? callClosure(f, [x]) : x); });
        case 'find': for (var q = 0; q < a.length; q++) { tick(); if (truthy(callClosure(f, [a[q]]))) return a[q]; } return null;
        case 'findIndexOf': for (var q2 = 0; q2 < a.length; q2++) if (truthy(callClosure(f, [a[q2]]))) return q2; return -1;
        case 'any': return a.some(function (x) { return truthy(f ? callClosure(f, [x]) : x); });
        case 'every': return a.every(function (x) { return truthy(f ? callClosure(f, [x]) : x); });
        case 'count': return f instanceof Closure ? a.filter(function (x) { return truthy(callClosure(f, [x])); }).length : a.filter(function (x) { return geq(x, f); }).length;
        case 'sum': { if (!a.length) return args.length && !(f instanceof Closure) ? f : null; var vals = f instanceof Closure ? a.map(function (x) { return callClosure(f, [x]); }) : a; var s = args.length && !(f instanceof Closure) ? f : vals[0]; for (var z = args.length && !(f instanceof Closure) ? 0 : 1; z < vals.length; z++) s = arith('+', s, vals[z]); return s; }
        case 'max': if (!a.length) return null; return a.reduce(function (m, x) { return f instanceof Closure ? (f.params && f.params.length === 2 ? (numv(callClosure(f, [x, m])) > 0 ? x : m) : (gcmp(callClosure(f, [x]), callClosure(f, [m])) > 0 ? x : m)) : (gcmp(x, m) > 0 ? x : m); });
        case 'min': if (!a.length) return null; return a.reduce(function (m, x) { return f instanceof Closure ? (f.params && f.params.length === 2 ? (numv(callClosure(f, [x, m])) < 0 ? x : m) : (gcmp(callClosure(f, [x]), callClosure(f, [m])) < 0 ? x : m)) : (gcmp(x, m) < 0 ? x : m); });
        case 'average': { if (!a.length) return null; var tot = a.reduce(function (s2, x) { return arith('+', s2, x); }, 0); return arith('/', tot, a.length); }
        case 'sort': {
          var mutate = !(typeof f === 'boolean' && !f);
          var c2 = f instanceof Closure ? f : args[1] instanceof Closure ? args[1] : null;
          var sorted = a.slice().sort(function (x, y) { tick(); if (c2) { if (c2.params && c2.params.length === 2) return numv(callClosure(c2, [x, y])); return gcmp(callClosure(c2, [x]), callClosure(c2, [y])); } return gcmp(x, y); });
          if (mutate) { a.length = 0; Array.prototype.push.apply(a, sorted); return a; }
          return sorted;
        }
        case 'toSorted': return listMethod(a.slice(), 'sort', args);
        case 'reverse': return a.slice().reverse();
        case 'unique': { var u = []; a.forEach(function (x) { var key = f instanceof Closure ? callClosure(f, [x]) : x; if (!u.some(function (y) { return geq(f instanceof Closure ? callClosure(f, [y]) : y, key); })) u.push(x); }); if (!(typeof f === 'boolean' && !f)) { a.length = 0; Array.prototype.push.apply(a, u); return a; } return u; }
        case 'toUnique': return listMethod(a.slice(), 'unique', [false]);
        case 'join': return a.map(str).join(args.length ? str(f) : '');
        case 'take': return a.slice(0, numv(f));
        case 'drop': return a.slice(numv(f));
        case 'takeWhile': { var tw = []; for (var t1 = 0; t1 < a.length && truthy(callClosure(f, [a[t1]])); t1++) tw.push(a[t1]); return tw; }
        case 'dropWhile': { var d1 = 0; while (d1 < a.length && truthy(callClosure(f, [a[d1]]))) d1++; return a.slice(d1); }
        case 'inject': { var acc, start = 0; if (args.length === 2) { acc = args[0]; f = args[1]; } else { acc = a[0]; start = 1; } for (var w = start; w < a.length; w++) { tick(); acc = callClosure(f, [acc, a[w]]); } return acc; }
        case 'groupBy': { var gm = new GMap(); a.forEach(function (x) { var key = callClosure(f, [x]); if (!gm.has(key)) gm.set(key, []); gm.get(key).push(x); }); return gm; }
        case 'countBy': { var cm = new GMap(); a.forEach(function (x) { var key = callClosure(f, [x]); cm.set(key, (cm.get(key) || 0) + 1); }); return cm; }
        case 'split': { var yes = [], no = []; a.forEach(function (x) { (truthy(callClosure(f, [x])) ? yes : no).push(x); }); return [yes, no]; }
        case 'flatten': { var flat = function (arr) { return arr.reduce(function (acc2, x) { return acc2.concat(Array.isArray(x) ? flat(x) : [x]); }, []); }; return flat(a); }
        case 'collate': { var n = numv(f), res = []; for (var c3 = 0; c3 < a.length; c3 += n) res.push(a.slice(c3, c3 + n)); return res; }
        case 'plus': return arith('+', a, f);
        case 'minus': return arith('-', a, f);
        case 'intersect': return a.filter(function (x) { return iter(f).some(function (y) { return geq(x, y); }); });
        case 'disjoint': return !a.some(function (x) { return iter(f).some(function (y) { return geq(x, y); }); });
        case 'subList': return a.slice(numv(f), numv(args[1]));
        case 'shuffle': for (var s3 = a.length - 1; s3 > 0; s3--) { var r3 = Math.floor(Math.random() * (s3 + 1)); var tmp = a[s3]; a[s3] = a[r3]; a[r3] = tmp; } return null;
        case 'shuffled': return listMethod(a.slice(), 'shuffle', []) || null;
        case 'toList': case 'asList': case 'toArray': return a.slice();
        case 'toSet': case 'asImmutable': return a.slice();
        case 'combinations': return [];
        case 'getClass': return { className: 'java.util.ArrayList' };
        case 'equals': return geq(a, f);
        case 'multiply': return arith('*', a, f);
        case 'leftShift': a.push(f); return a;
        case 'stream': return a;
        case 'forEach': return listMethod(a, 'each', args);
        case 'filter': return listMethod(a, 'findAll', args);
        case 'map': return listMethod(a, 'collect', args);
        case 'toString': return str(a);
        case 'hashCode': return a.length;
      }
      return undefined;
    }
    function mapMethod(m, name, args) {
      var f = args[0];
      var call = function (e) { return f.params && f.params.length === 2 ? callClosure(f, [e[0], e[1]]) : callClosure(f, [mkEntry(e[0], e[1])]); };
      switch (name) {
        case 'size': return m.size();
        case 'isEmpty': return m.size() === 0;
        case 'get': return m.has(f) ? m.get(f) : args.length > 1 ? args[1] : null;
        case 'getAt': return m.get(f);
        case 'getOrDefault': return m.has(f) ? m.get(f) : args[1];
        case 'put': { var old = m.get(f); m.set(f, args[1]); return old; }
        case 'putAll': f.entries().forEach(function (e) { m.set(e[0], e[1]); }); return null;
        case 'remove': return m.del(f);
        case 'containsKey': return m.has(f);
        case 'containsValue': return m.entries().some(function (e) { return geq(e[1], f); });
        case 'keySet': return m.entries().map(function (e) { return e[0]; });
        case 'values': return m.entries().map(function (e) { return e[1]; });
        case 'entrySet': return m.entries().map(function (e) { return mkEntry(e[0], e[1]); });
        case 'each': m.entries().forEach(function (e) { tick(); call(e); }); return m;
        case 'eachWithIndex': m.entries().forEach(function (e, i) { callClosure(f, [mkEntry(e[0], e[1]), i]); }); return m;
        case 'collect': return m.entries().map(function (e) { return call(e); });
        case 'collectEntries': { var r = new GMap(); m.entries().forEach(function (e) { var x = call(e); if (Array.isArray(x)) r.set(x[0], x[1]); else if (x instanceof GMap) x.entries().forEach(function (e2) { r.set(e2[0], e2[1]); }); }); return r; }
        case 'findAll': { var r2 = new GMap(); m.entries().forEach(function (e) { if (truthy(call(e))) r2.set(e[0], e[1]); }); return r2; }
        case 'find': { var es = m.entries(); for (var i = 0; i < es.length; i++) if (truthy(call(es[i]))) return mkEntry(es[i][0], es[i][1]); return null; }
        case 'any': return m.entries().some(function (e) { return truthy(call(e)); });
        case 'every': return m.entries().every(function (e) { return truthy(call(e)); });
        case 'count': return m.entries().filter(function (e) { return truthy(call(e)); }).length;
        case 'sort': { var es2 = m.entries().slice(); es2.sort(function (x, y) { if (f instanceof Closure) { if (f.params && f.params.length === 2) return numv(callClosure(f, [mkEntry(x[0], x[1]), mkEntry(y[0], y[1])])); return gcmp(callClosure(f, [mkEntry(x[0], x[1])]), callClosure(f, [mkEntry(y[0], y[1])])); } return gcmp(x[0], y[0]); }); var r3 = new GMap(); es2.forEach(function (e) { r3.set(e[0], e[1]); }); return r3; }
        case 'max': { var es3 = m.entries(); if (!es3.length) return null; var best = es3.reduce(function (b, e) { return gcmp(callClosure(f, [mkEntry(e[0], e[1])]), callClosure(f, [mkEntry(b[0], b[1])])) > 0 ? e : b; }); return mkEntry(best[0], best[1]); }
        case 'min': { var es4 = m.entries(); if (!es4.length) return null; var w = es4.reduce(function (b, e) { return gcmp(callClosure(f, [mkEntry(e[0], e[1])]), callClosure(f, [mkEntry(b[0], b[1])])) < 0 ? e : b; }); return mkEntry(w[0], w[1]); }
        case 'groupBy': { var g = new GMap(); m.entries().forEach(function (e) { var k = call(e); if (!g.has(k)) g.set(k, new GMap()); g.get(k).set(e[0], e[1]); }); return g; }
        case 'inject': { var acc = args[0], fn = args[1]; m.entries().forEach(function (e) { acc = callClosure(fn, [acc, mkEntry(e[0], e[1])]); }); return acc; }
        case 'clear': m.m.clear(); return null;
        case 'subMap': { var sm = new GMap(); iter(f).forEach(function (k) { if (m.has(k)) sm.set(k, m.get(k)); }); return sm; }
        case 'toString': return str(m);
        case 'plus': return arith('+', m, f);
        case 'getKey': if (m.isEntry) return m.get('key'); break;
        case 'getValue': if (m.isEntry) return m.get('value'); break;
        case 'withDefault': { m.defaultFn = f; return m; }
        case 'equals': return geq(m, f);
      }
      return undefined;
    }
    function strMethod(s, name, args) {
      var f = args[0];
      switch (name) {
        case 'size': case 'length': return s.length;
        case 'toUpperCase': return s.toUpperCase();
        case 'toLowerCase': return s.toLowerCase();
        case 'capitalize': return s.charAt(0).toUpperCase() + s.slice(1);
        case 'uncapitalize': return s.charAt(0).toLowerCase() + s.slice(1);
        case 'reverse': return Array.from(s).reverse().join('');
        case 'trim': case 'strip': return s.trim();
        case 'contains': return s.indexOf(str(f)) >= 0;
        case 'startsWith': return s.startsWith(str(f));
        case 'endsWith': return s.endsWith(str(f));
        case 'indexOf': return s.indexOf(str(f), args.length > 1 ? numv(args[1]) : 0);
        case 'lastIndexOf': return s.lastIndexOf(str(f));
        case 'charAt': if (numv(f) >= s.length || numv(f) < 0) rt('StringIndexOutOfBoundsException', 'index ' + numv(f) + ', length ' + s.length); return s[numv(f)];
        case 'substring': { var a = numv(f), b = args.length > 1 ? numv(args[1]) : s.length; if (a < 0 || b > s.length || a > b) rt('StringIndexOutOfBoundsException', 'begin ' + a + ', end ' + b + ', length ' + s.length); return s.slice(a, b); }
        case 'replace': return s.split(str(f)).join(str(args[1]));
        case 'replaceAll': return s.replace(new RegExp(toRegex(f).source, 'g'), str(args[1]).replace(/\$(\d)/g, '$$$1'));
        case 'replaceFirst': return s.replace(toRegex(f), str(args[1]));
        case 'split': return args.length ? s.split(toRegex(f)).filter(function (x, i, arr) { return !(x === '' && i === arr.length - 1); }) : s.trim().split(/\s+/);
        case 'tokenize': return args.length ? s.split(new RegExp('[' + str(f).replace(/[\]\\^-]/g, '\\$&') + ']')).filter(Boolean) : s.trim().split(/\s+/).filter(Boolean);
        case 'toList': case 'toCharArray': case 'chars': return s.split('');
        case 'isEmpty': return s.length === 0;
        case 'isBlank': return s.trim().length === 0;
        case 'toInteger': case 'toLong': case 'parseInt': { if (!/^\s*[+-]?\d+\s*$/.test(s)) rt('NumberFormatException', 'For input string: "' + s + '"'); return parseInt(s, 10); }
        case 'toDouble': case 'toFloat': { if (isNaN(parseFloat(s)) || !/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(s)) rt('NumberFormatException', 'For input string: "' + s + '"'); return new Dbl(parseFloat(s)); }
        case 'toBigDecimal': { if (!/^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/.test(s)) rt('NumberFormatException', 'Character ' + s[0] + ' is neither a decimal digit number, decimal point, nor "e" notation exponential mark.'); return mkDec(parseFloat(s), decScale(s.trim())); }
        case 'isNumber': case 'isBigDecimal': case 'isDouble': return /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(s);
        case 'isInteger': return /^\s*[+-]?\d+\s*$/.test(s);
        case 'padLeft': return s.padStart(numv(f), args.length > 1 ? str(args[1]) : ' ');
        case 'padRight': return s.padEnd(numv(f), args.length > 1 ? str(args[1]) : ' ');
        case 'center': { var w = numv(f), padc = args.length > 1 ? str(args[1]) : ' '; if (s.length >= w) return s; var left = Math.floor((w - s.length) / 2); return padc.repeat(left) + s + padc.repeat(w - s.length - left); }
        case 'multiply': return s.repeat(numv(f));
        case 'count': return s.split(str(f)).length - 1;
        case 'each': s.split('').forEach(function (c) { callClosure(f, [c]); }); return s;
        case 'eachWithIndex': s.split('').forEach(function (c, i) { callClosure(f, [c, i]); }); return s;
        case 'collect': return s.split('').map(function (c) { return callClosure(f, [c]); });
        case 'findAll': if (f instanceof Closure) return s.split('').filter(function (c) { return truthy(callClosure(f, [c])); }); return matchesOf(new Matcher(s, toRegex(f)));
        case 'find': { if (f instanceof Closure) { var cs = s.split(''); for (var i = 0; i < cs.length; i++) if (truthy(callClosure(f, [cs[i]]))) return cs[i]; return null; } var mm = toRegex(f).exec(s); return mm ? mm[0] : null; }
        case 'any': return s.split('').some(function (c) { return truthy(callClosure(f, [c])); });
        case 'every': return s.split('').every(function (c) { return truthy(callClosure(f, [c])); });
        case 'matches': return new RegExp('^(?:' + toRegex(f).source + ')$').test(s);
        case 'equals': return s === f;
        case 'equalsIgnoreCase': return typeof f === 'string' && s.toLowerCase() === f.toLowerCase();
        case 'compareTo': return s < str(f) ? -1 : s > str(f) ? 1 : 0;
        case 'compareToIgnoreCase': { var x = s.toLowerCase(), y = str(f).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
        case 'concat': case 'plus': return s + str(f);
        case 'minus': return s.replace(str(f), '');
        case 'getAt': return getIndex(s, f);
        case 'readLines': return s.split('\n');
        case 'eachLine': s.split('\n').forEach(function (l) { callClosure(f, [l]); }); return null;
        case 'stripIndent': { var ls = s.split('\n'); var ind = Math.min.apply(null, ls.filter(function (l) { return l.trim(); }).map(function (l) { return /^\s*/.exec(l)[0].length; })); return ls.map(function (l) { return l.slice(ind); }).join('\n'); }
        case 'toString': return s;
        case 'format': return javaFormat(s, args);
        case 'hashCode': { var hsh = 0; for (var k = 0; k < s.length; k++) hsh = (hsh * 31 + s.charCodeAt(k)) | 0; return hsh; }
        case 'next': return s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + 1);
        case 'previous': return s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) - 1);
        case 'isUpperCase': return s === s.toUpperCase() && s !== s.toLowerCase();
        case 'isLowerCase': return s === s.toLowerCase() && s !== s.toUpperCase();
        case 'isLetter': return /^\p{L}$/u.test(s);
        case 'isDigit': return /^\d$/.test(s);
        case 'asBoolean': return truthy(s);
        case 'getClass': return { className: 'java.lang.String' };
      }
      return undefined;
    }
    function numMethod(v, name, args) {
      var x = numv(v), f = args[0];
      switch (name) {
        case 'times': for (var i = 0; i < x; i++) { tick(); callClosure(f, [i]); } return null;
        case 'upto': for (var j = x; j <= numv(f); j++) { tick(); callClosure(args[1], [j]); } return null;
        case 'downto': for (var k = x; k >= numv(f); k--) { tick(); callClosure(args[1], [k]); } return null;
        case 'step': for (var s = x; numv(args[1]) > 0 ? s < numv(f) : s > numv(f); s += numv(args[1])) { tick(); callClosure(args[2], [s]); } return null;
        case 'intdiv': if (numv(f) === 0) rt('ArithmeticException', 'Division by zero'); return Math.trunc(x / numv(f));
        case 'abs': return v instanceof Dbl ? new Dbl(Math.abs(x)) : v instanceof Dec ? new Dec(Math.abs(x), v.scale) : Math.abs(x);
        case 'power': return arith('**', v, f);
        case 'mod': { var r = x % numv(f); if (r < 0) r += Math.abs(numv(f)); return r; }
        case 'toInteger': case 'intValue': case 'toLong': case 'longValue': return Math.trunc(x);
        case 'toDouble': case 'doubleValue': case 'toFloat': return new Dbl(x);
        case 'toBigDecimal': return v instanceof Dec ? v : mkDec(x, v instanceof Dbl ? decScale(x) : 0);
        case 'round': if (args.length) { var p = Math.pow(10, numv(f)); var rr = Math.round(x * p) / p; return v instanceof Dbl ? new Dbl(rr) : mkDec(rr, numv(f)); } return Math.round(x);
        case 'setScale': return mkDec(Math.round(x * Math.pow(10, numv(f))) / Math.pow(10, numv(f)), numv(f));
        case 'toString': return str(v);
        case 'compareTo': return gcmp(v, f);
        case 'equals': return geq(v, f);
        case 'plus': return arith('+', v, f);
        case 'minus': return arith('-', v, f);
        case 'multiply': return arith('*', v, f);
        case 'div': return arith('/', v, f);
        case 'isEven': return x % 2 === 0;
        case 'max': return Math.max(x, numv(f));
        case 'min': return Math.min(x, numv(f));
        case 'sqrt': return new Dbl(Math.sqrt(x));
        case 'floor': return Math.floor(x);
        case 'ceil': return Math.ceil(x);
        case 'getClass': return { className: typeName(v) };
        case 'next': return arith('+', v, 1);
        case 'previous': return arith('-', v, 1);
      }
      return undefined;
    }
    function rangeMethod(r, name, args) {
      switch (name) {
        case 'contains': { var x = args[0]; if (!isNum(x) && typeof x !== 'string') return false; var lo = r.from, hi = r.to; return gcmp(x, lo) >= 0 && (r.excl ? gcmp(x, hi) < 0 : gcmp(x, hi) <= 0) || gcmp(x, hi) >= 0 && gcmp(x, lo) <= 0 && gcmp(lo, hi) > 0; }
        case 'getFrom': return r.from;
        case 'getTo': return r.to;
        case 'step': { var lst = rangeList(r), st = numv(args[0]), res = []; for (var i = 0; i < lst.length; i += st) res.push(lst[i]); if (args[1]) { res.forEach(function (v) { callClosure(args[1], [v]); }); return null; } return res; }
      }
      return listMethod(rangeList(r), name, args);
    }
    function javaFormat(fmt, args) {
      var ai = 0;
      return str(fmt).replace(/%([-+ 0#,(]*)(\d+)?(?:\.(\d+))?([sdfnxXbceEgo%])/g, function (m, flg, w, pr, conv) {
        if (conv === '%') return '%';
        if (conv === 'n') return '\n';
        var v = args[ai++], s;
        switch (conv) {
          case 'd': { if (!isNum(v) || v instanceof Dbl || (v instanceof Dec && v.scale)) rt('IllegalFormatConversionException', 'd != ' + typeName(v)); var n = Math.trunc(numv(v)); s = String(Math.abs(n)); if (/,/.test(flg)) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); s = (n < 0 ? '-' : /\+/.test(flg) ? '+' : '') + s; break; }
          case 'f': case 'e': case 'E': { if (!isNum(v)) rt('IllegalFormatConversionException', conv + ' != ' + typeName(v)); var x = numv(v); s = conv === 'f' ? Math.abs(x).toFixed(pr === undefined ? 6 : +pr) : Math.abs(x).toExponential(pr === undefined ? 6 : +pr).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); if (/,/.test(flg)) { var pp = s.split('.'); pp[0] = pp[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); s = pp.join('.'); } s = (x < 0 ? '-' : /\+/.test(flg) ? '+' : '') + s; break; }
          case 'x': case 'X': s = (Math.trunc(numv(v)) >>> 0).toString(16); if (conv === 'X') s = s.toUpperCase(); break;
          case 'o': s = (Math.trunc(numv(v)) >>> 0).toString(8); break;
          case 'c': s = typeof v === 'number' ? String.fromCharCode(v) : str(v); break;
          case 'b': s = String(truthy(v)); break;
          case 'g': s = String(numv(v)); break;
          default: s = str(v); if (pr !== undefined) s = s.slice(0, +pr);
        }
        if (w && s.length < +w) s = /-/.test(flg) ? s.padEnd(+w) : /0/.test(flg) ? (s[0] === '-' ? '-' + s.slice(1).padStart(+w - 1, '0') : s.padStart(+w, '0')) : s.padStart(+w);
        return s;
      });
    }
    function readLine() { return inLines.length ? inLines.shift() : null; }
    function callMethod(obj, name, args, node, env, self) {
      if (obj === null || obj === undefined) {
        if (name === 'toString') return 'null';
        if (name === 'equals') return args[0] === null;
        rt('NullPointerException', 'Cannot invoke method ' + name + '() on null object');
      }
      if (obj instanceof GObj) {
        var ml = findMethod(obj.cls, name);
        if (ml) return invokeMethod(ml, args, obj, name);
        if (obj.f.has(name) && (obj.f.get(name) instanceof Closure)) return callClosure(obj.f.get(name), args);
        if (name === 'toString') return str(obj);
        if (name === 'getClass') return obj.cls;
        if (name === 'equals') return obj === args[0];
        if (name === 'hashCode') return obj.id;
        if (obj.isEnum && name === 'name') return obj.f.get('name');
        if (obj.isEnum && name === 'ordinal') return obj.f.get('ordinal');
        if (/^get[A-Z]/.test(name) && !args.length) { var pn = name[3].toLowerCase() + name.slice(4); if (obj.f.has(pn)) return obj.f.get(pn); }
        if (/^set[A-Z]/.test(name) && args.length === 1) { var pn2 = name[3].toLowerCase() + name.slice(4); if (obj.f.has(pn2)) { obj.f.set(pn2, args[0]); return null; } }
        if (name === 'getMessage' && obj.cls.isException) return obj.f.get('message');
        rt('MissingMethodException', 'No signature of method: ' + obj.cls.name + '.' + name + '() is applicable for argument types: (' + args.map(function (a) { return typeName(a).replace(/^java\.(lang|util|math)\./, ''); }).join(', ') + ')');
      }
      if (obj instanceof GClass) {
        if (name === 'values' && obj.decl.kind === 'enum') return obj.decl.enumVals.map(function (v) { return obj.statics.get(v); });
        if (name === 'valueOf' && obj.decl.kind === 'enum') return obj.statics.get(str(args[0]));
        var sm = findMethod(obj, name);
        if (sm) return invokeMethod(sm, args, null, name);
        if (name === 'newInstance') return instantiate(obj, args);
        rt('MissingMethodException', 'No signature of method: static ' + obj.name + '.' + name + '() is applicable');
      }
      if (obj instanceof Closure || obj instanceof BuiltinFn) { if (name === 'call') return callClosure(obj, args); if (name === 'curry') { var fixed = args; return new BuiltinFn('curried', function (a) { return callClosure(obj, fixed.concat(a)); }); } }
      if (obj && obj.mathObj) {
        var a0 = args.length ? numv(args[0]) : 0, a1 = args.length > 1 ? numv(args[1]) : 0;
        switch (name) {
          case 'sqrt': return new Dbl(Math.sqrt(a0)); case 'pow': return new Dbl(Math.pow(a0, a1)); case 'abs': return args[0] instanceof Dbl ? new Dbl(Math.abs(a0)) : Math.abs(a0);
          case 'max': return isNum(args[0]) && (args[0] instanceof Dbl || args[1] instanceof Dbl) ? new Dbl(Math.max(a0, a1)) : Math.max(a0, a1);
          case 'min': return isNum(args[0]) && (args[0] instanceof Dbl || args[1] instanceof Dbl) ? new Dbl(Math.min(a0, a1)) : Math.min(a0, a1);
          case 'round': return Math.round(a0); case 'floor': return new Dbl(Math.floor(a0)); case 'ceil': return new Dbl(Math.ceil(a0));
          case 'random': return new Dbl(Math.random()); case 'sin': return new Dbl(Math.sin(a0)); case 'cos': return new Dbl(Math.cos(a0)); case 'tan': return new Dbl(Math.tan(a0));
          case 'log': return new Dbl(Math.log(a0)); case 'log10': return new Dbl(Math.log10(a0)); case 'exp': return new Dbl(Math.exp(a0)); case 'cbrt': return new Dbl(Math.cbrt(a0)); case 'hypot': return new Dbl(Math.hypot(a0, a1));
          case 'floorDiv': return Math.floor(a0 / a1); case 'floorMod': return ((a0 % a1) + a1) % a1; case 'signum': return new Dbl(Math.sign(a0)); case 'toRadians': return new Dbl(a0 * Math.PI / 180); case 'toDegrees': return new Dbl(a0 * 180 / Math.PI);
        }
      }
      if (obj && obj.staticType) {
        var st = obj.staticType;
        if (st === 'Integer' || st === 'Long') { if (name === 'parseInt' || name === 'valueOf' || name === 'parseLong') return strMethod(str(args[0]).trim(), 'toInteger', []); if (name === 'max') return Math.max(numv(args[0]), numv(args[1])); if (name === 'min') return Math.min(numv(args[0]), numv(args[1])); if (name === 'toBinaryString') return (numv(args[0]) >>> 0).toString(2); if (name === 'toHexString') return (numv(args[0]) >>> 0).toString(16); if (name === 'sum') return numv(args[0]) + numv(args[1]); }
        if (st === 'Double' || st === 'Float') { if (name === 'parseDouble' || name === 'valueOf' || name === 'parseFloat') return strMethod(str(args[0]), 'toDouble', []); }
        if (st === 'String') { if (name === 'format') return javaFormat(args[0], args.slice(1)); if (name === 'valueOf') return str(args[0]); if (name === 'join') return (args.length === 2 ? iter(args[1]) : args.slice(1)).map(str).join(str(args[0])); }
        if (st === 'System') { if (name === 'currentTimeMillis') return Date.now(); if (name === 'nanoTime') return Math.round(performance.now() * 1e6); if (name === 'exit') throw new Timeout(); if (name === 'lineSeparator') return '\n'; if (name === 'getenv') return null; }
        if (st === 'Character') { if (name === 'isDigit') return /^\d$/.test(str(args[0])); if (name === 'isLetter') return /^\p{L}$/u.test(str(args[0])); if (name === 'isUpperCase') return /^\p{Lu}$/u.test(str(args[0])); if (name === 'isLowerCase') return /^\p{Ll}$/u.test(str(args[0])); if (name === 'toUpperCase') return str(args[0]).toUpperCase(); if (name === 'toLowerCase') return str(args[0]).toLowerCase(); if (name === 'isWhitespace') return /^\s$/.test(str(args[0])); }
        if (st === 'Collections') { if (name === 'sort') return listMethod(args[0], 'sort', args.slice(1)); if (name === 'reverse') { args[0].reverse(); return null; } if (name === 'max') return listMethod(args[0], 'max', []); if (name === 'min') return listMethod(args[0], 'min', []); if (name === 'shuffle') return listMethod(args[0], 'shuffle', []); }
        if (st === 'Arrays') { if (name === 'asList') return args.length === 1 && Array.isArray(args[0]) ? args[0].slice() : args.slice(); if (name === 'toString') return str(args[0]); if (name === 'sort') return listMethod(args[0], 'sort', []); }
        if (st === 'Thread' && name === 'sleep') return null;
        if (st === 'Boolean' && name === 'parseBoolean') return str(args[0]).toLowerCase() === 'true';
      }
      if (obj && obj.stdin) { if (name === 'newReader') return { reader: true }; if (name === 'readLine') return readLine(); }
      if (obj && obj.reader) { if (name === 'readLine') return readLine(); }
      if (obj && obj.sysout) { if (name === 'println') { write((args.length ? str(args[0]) : '') + '\n'); return null; } if (name === 'print') { write(str(args[0])); return null; } if (name === 'printf') { write(javaFormat(args[0], args.slice(1))); return null; } }
      if (obj && obj.scanner) {
        if (name === 'nextLine') { if (obj.buf !== null) { var b = obj.buf; obj.buf = null; return b; } var l = readLine(); if (l === null) rt('NoSuchElementException', 'No line found'); return l; }
        if (name === 'nextInt' || name === 'nextDouble' || name === 'next') { var tokv = scanToken(obj); if (tokv === null) rt('NoSuchElementException', 'No more input'); if (name === 'next') return tokv; if (name === 'nextInt') { if (!/^[+-]?\d+$/.test(tokv)) rt('InputMismatchException', 'For input string: "' + tokv + '"'); return parseInt(tokv, 10); } return new Dbl(parseFloat(tokv)); }
        if (name === 'hasNextLine' || name === 'hasNext') return obj.buf !== null && obj.buf.trim() !== '' || inLines.length > 0;
        if (name === 'hasNextInt') { if ((obj.buf === null || !obj.buf.trim()) && !inLines.length) return false; var peekTok = (obj.buf && obj.buf.trim() ? obj.buf : inLines[0] || '').trim().split(/\s+/)[0]; return /^[+-]?\d+$/.test(peekTok); }
        if (name === 'close') return null;
      }
      if (obj instanceof Exc) { if (name === 'getMessage') return obj.message; if (name === 'toString') return str(obj); if (name === 'printStackTrace') { write(str(obj) + '\n'); return null; } }
      if (obj instanceof Matcher) {
        var all = matchesOf(obj);
        if (name === 'find') { obj.pos = obj.pos || 0; var re = new RegExp(obj.re.source, 'g'); re.lastIndex = obj.pos; var mm = re.exec(obj.str); if (mm) { obj.cur = mm; obj.pos = re.lastIndex + (mm[0] ? 0 : 1); return true; } return false; }
        if (name === 'group') { var cur = obj.cur || obj.re.exec(obj.str); if (!cur) rt('IllegalStateException', 'No match found'); return cur[args.length ? numv(args[0]) : 0] === undefined ? null : cur[args.length ? numv(args[0]) : 0]; }
        if (name === 'matches') return new RegExp('^(?:' + obj.re.source + ')$').test(obj.str);
        if (name === 'getCount' || name === 'size') return all.length;
        if (name === 'getAt') return all[numv(args[0])];
        var lr = listMethod(all, name, args); if (lr !== undefined) return lr;
      }
      if (obj && obj.className) { if (name === 'getName') return obj.className; if (name === 'getSimpleName') return obj.simpleName || obj.className.replace(/^.*\./, ''); }
      var r;
      if (typeof obj === 'string') r = strMethod(obj, name, args);
      else if (Array.isArray(obj)) r = listMethod(obj, name, args);
      else if (obj instanceof GMap) r = mapMethod(obj, name, args);
      else if (obj instanceof Range) r = rangeMethod(obj, name, args);
      else if (isNum(obj)) r = numMethod(obj, name, args);
      else if (typeof obj === 'boolean') { if (name === 'toString') return String(obj); if (name === 'equals') return obj === args[0]; }
      if (r !== undefined) return r;
      if (name === 'toString') return str(obj);
      if (name === 'getClass') return { className: typeName(obj) };
      if (name === 'inspect') return inspect(obj);
      if (name === 'with' && args[0] instanceof Closure) return callClosure(new Closure(args[0].params, args[0].body, args[0].env, obj), [obj]);
      if (name === 'is') return obj === args[0];
      if (name === 'asBoolean') return truthy(obj);
      if (name === 'hashCode') return 0;
      rt('MissingMethodException', 'No signature of method: ' + typeName(obj) + '.' + name + '() is applicable for argument types: (' + args.map(function (a) { return typeName(a).replace(/^java\.(lang|util|math)\./, '').replace(/^groovy\.lang\./, ''); }).join(', ') + ') values: [' + args.map(function (a) { return a instanceof Closure ? 'closure' : str(a); }).join(', ') + ']');
    }
    function scanToken(sc) {
      for (;;) {
        if (sc.buf === null || sc.buf.trim() === '') { var l = readLine(); if (l === null) return null; sc.buf = l; continue; }
        var m = /^\s*(\S+)/.exec(sc.buf); sc.buf = sc.buf.slice(m[0].length); return m[1];
      }
    }
    function inspect(v) { if (typeof v === 'string') return '\'' + v + '\''; if (Array.isArray(v)) return '[' + v.map(inspect).join(', ') + ']'; if (v instanceof GMap) return v.size() ? '[' + v.entries().map(function (e) { return (typeof e[0] === 'string' ? '\'' + e[0] + '\'' : inspect(e[0])) + ':' + inspect(e[1]); }).join(', ') + ']' : '[:]'; return str(v); }

    // ----- global functions -----
    function callGlobal(name, args, node, env, self) {
      // a local closure variable?
      var e = env.find(name);
      if (e) { var cv = e.vars.get(name); if (cv instanceof Closure || cv instanceof BuiltinFn) return callClosure(cv, args); }
      if (self instanceof GObj) {
        var ml = findMethod(self.cls, name);
        if (ml) return invokeMethod(ml, args, self, name);
        if (self.f.has(name) && self.f.get(name) instanceof Closure) return callClosure(self.f.get(name), args);
      }
      if (methods[name]) return invokeMethod(methods[name], args, null, name);
      if (binding.has(name) && (binding.get(name) instanceof Closure || binding.get(name) instanceof BuiltinFn)) return callClosure(binding.get(name), args);
      switch (name) {
        case 'println': write((args.length ? str(args[0]) : '') + '\n'); return null;
        case 'print': write(args.length ? str(args[0]) : ''); return null;
        case 'printf': write(javaFormat(args[0], args.slice(1))); return null;
        case 'sprintf': return javaFormat(args[0], args.slice(1));
        case 'sleep': return null;
        case 'assert': return null;
      }
      if (e) rt('MissingMethodException', 'No signature of method: ' + name + '() — ' + name + ' is a ' + typeName(e.vars.get(name)).replace(/^.*\./, '') + ', not a method');
      rt('MissingMethodException', 'No signature of method: Script1.' + name + '() is applicable for argument types: (' + args.map(function (a) { return typeName(a).replace(/^java\.(lang|util|math)\./, '').replace(/^groovy\.lang\./, ''); }).join(', ') + ')');
    }

    // ----- expressions -----
    function ev(node, env, self) {
      tick();
      switch (node.t) {
        case 'num': return node.kind === 'int' ? node.v : node.kind === 'dbl' ? new Dbl(node.v) : new Dec(node.v, node.scale);
        case 'str': return node.v;
        case 'lit': return node.v;
        case 'gstr': return node.parts.map(function (p) { return typeof p === 'string' ? p : str(ev(p, env, self)); }).join('');
        case 'var': curLine = node.line || curLine; return lookupVar(node.name, env, self);
        case 'this': return self;
        case 'paren': return ev(node.e, env, self);
        case 'list': { var res = []; node.items.forEach(function (it) { if (it.t === 'spread') res = res.concat(iter(ev(it.e, env, self))); else res.push(ev(it, env, self)); }); return res; }
        case 'map': { var m = new GMap(); node.entries.forEach(function (en) { var k = en.k.t === 'paren' ? ev(en.k.e, env, self) : ev(en.k, env, self); m.set(k, ev(en.v, env, self)); }); return m; }
        case 'range': return new Range(ev(node.a, env, self), ev(node.b, env, self), node.excl);
        case 'closure': return new Closure(node.params, node.body, env, self);
        case 'not': return !truthy(ev(node.e, env, self));
        case 'neg': { var nv = ev(node.e, env, self); if (nv instanceof Dbl) return new Dbl(-nv.v); if (nv instanceof Dec) return new Dec(-nv.v, nv.scale); if (typeof nv === 'number') return -nv; if (Array.isArray(nv)) return nv.slice().reverse(); rt('MissingMethodException', 'No signature of method: ' + typeName(nv) + '.negative()'); break; }
        case 'bnot': return ~numv(ev(node.e, env, self));
        case 'and': return truthy(ev(node.a, env, self)) && truthy(ev(node.b, env, self));
        case 'or': return truthy(ev(node.a, env, self)) || truthy(ev(node.b, env, self));
        case 'tern': return truthy(ev(node.c, env, self)) ? ev(node.a, env, self) : ev(node.b, env, self);
        case 'elvis': { var ea = ev(node.a, env, self); return truthy(ea) ? ea : ev(node.b, env, self); }
        case 'in': { var coll = ev(node.b, env, self), x = ev(node.a, env, self); if (coll instanceof GMap) return coll.has(x); if (coll instanceof Range) return truthy(rangeMethod(coll, 'contains', [x])); if (typeof coll === 'string') return coll.indexOf(str(x)) >= 0; return iter(coll).some(function (y) { return geq(x, y); }); }
        case 'instanceof': return isInstance(ev(node.a, env, self), node.type);
        case 'as': return asType(ev(node.a, env, self), node.type);
        case 'bin': {
          curLine = node.line || curLine;
          var a = ev(node.a, env, self), b = ev(node.b, env, self);
          switch (node.op) {
            case '==': return geq(a, b);
            case '!=': return !geq(a, b);
            case '<': return gcmp(a, b) < 0;
            case '>': return gcmp(a, b) > 0;
            case '<=': return gcmp(a, b) <= 0;
            case '>=': return gcmp(a, b) >= 0;
            case '<=>': return gcmp(a, b);
            case '=~': return new Matcher(str(a), toRegex(b));
            case '==~': return new RegExp('^(?:' + toRegex(b).source + ')$').test(str(a));
            default:
              if (a instanceof GObj) { var opm = { '+': 'plus', '-': 'minus', '*': 'multiply', '/': 'div', '%': 'mod', '<<': 'leftShift' }[node.op]; if (opm && findMethod(a.cls, opm)) return callMethodOn(a, opm, [b]); }
              return arith(node.op, a, b);
          }
        }
        case 'prop': {
          var o = ev(node.obj, env, self);
          curLine = node.line || curLine;
          return getProp(o, node.name, node);
        }
        case 'safeprop': { var so = ev(node.obj, env, self); return so === null ? null : getProp(so, node.name, node); }
        case 'spreadprop': { var sp = ev(node.obj, env, self); return iter(sp).map(function (x) { return x === null ? null : getProp(x, node.name, node); }); }
        case 'index': { curLine = node.line || curLine; var io = ev(node.obj, env, self), ix = ev(node.ix, env, self); return getIndex(io, ix); }
        case 'mcall': {
          curLine = node.line || curLine;
          var obj;
          if (node.obj.t === 'super') { var sc = self.cls.superclass; var smt = sc && findMethod(sc, node.name); if (!smt) { if (node.name === 'toString') return self.cls.name + '@' + self.id; rt('MissingMethodException', 'No method ' + node.name + ' in superclass'); } return invokeMethod(smt, node.args.map(function (x) { return ev(x, env, self); }), self, node.name); }
          obj = ev(node.obj, env, self);
          if (node.safe && obj === null) return null;
          var args = node.args.map(function (x) { return ev(x, env, self); });
          if (node.spread) return iter(obj).map(function (x) { return callMethod(x, node.name, args, node, env, self); });
          // a closure stored in a map/property
          if (obj instanceof GMap && obj.has(node.name) && obj.get(node.name) instanceof Closure) return callClosure(obj.get(node.name), args);
          return callMethod(obj, node.name, args, node, env, self);
        }
        case 'call': {
          curLine = node.line || curLine;
          if (node.name === 'super' && self) { var sup = self.cls.superclass; var sargs = node.args.map(function (x) { return ev(x, env, self); }); if (self.cls.isException || !sup) { if (sargs.length) self.f.set('message', str(sargs[0])); return null; } var ct = sup.ctors.filter(function (c) { return c.params.length === sargs.length; })[0]; if (ct) { var cenv = new Env(globals); ct.params.forEach(function (p, i) { cenv.vars.set(p.name, sargs[i]); }); execBody(ct.body, cenv, self); } return null; }
          if (node.name === 'this' && self) { var targs = node.args.map(function (x) { return ev(x, env, self); }); var ct2 = self.cls.ctors.filter(function (c) { return c.params.length === targs.length; })[0]; if (ct2) { var tenv = new Env(globals); ct2.params.forEach(function (p, i) { tenv.vars.set(p.name, targs[i]); }); execBody(ct2.body, tenv, self); } return null; }
          var cargs = node.args.map(function (x) { return ev(x, env, self); });
          return callGlobal(node.name, cargs, node, env, self);
        }
        case 'callv': { var fv = ev(node.f, env, self); return callClosure(fv, node.args.map(function (x) { return ev(x, env, self); })); }
        case 'mref': { var mo = ev(node.obj, env, self); return new BuiltinFn(node.name, function (args) { return callMethod(mo, node.name, args, node, env, self); }); }
        case 'new': {
          curLine = node.line || curLine;
          var nargs = node.args.map(function (x) { return ev(x, env, self); });
          var tn = node.type.replace(/^java\.(util|lang)\./, '');
          if (classes[tn]) return instantiate(classes[tn], nargs);
          if (/^(ArrayList|LinkedList|List|Vector|Stack|HashSet|LinkedHashSet|TreeSet|ArrayDeque)$/.test(tn)) return nargs.length && typeof nargs[0] !== 'number' ? iter(nargs[0]).slice() : [];
          if (/^(HashMap|LinkedHashMap|TreeMap|Map)$/.test(tn)) { var nm = new GMap(); if (nargs[0] instanceof GMap) nargs[0].entries().forEach(function (e) { nm.set(e[0], e[1]); }); return nm; }
          if (tn === 'Scanner') return { scanner: true, buf: null };
          if (tn === 'Random') return { random: true };
          if (tn === 'Date') return new Date().toString();
          if (tn === 'StringBuilder' || tn === 'StringBuffer') return nargs.length ? str(nargs[0]) : '';
          if (tn === 'String') return nargs.length ? str(nargs[0]) : '';
          if (/Exception$|^Error$|^Throwable$/.test(tn)) return new Exc(tn, nargs.length ? str(nargs[0]) : null);
          if (tn === 'Object') return new GObj(new GClass('Object', null));
          if (tn === 'Integer') return numv(nargs[0]);
          if (tn === 'BigDecimal') return strMethod(str(nargs[0]), 'toBigDecimal', []);
          rt('CompilationFailedException', 'unable to resolve class ' + node.type);
        }
        case 'newarr': { var size = numv(ev(node.size, env, self)), arr = []; var dv = defaultFor(node.type); for (var i = 0; i < size; i++) arr.push(dv); return arr; }
        case 'assign': return doAssign(node, env, self);
        case 'preinc': case 'postinc': {
          var cur = ev(node.e, env, self);
          var nvv = typeof cur === 'string' ? strMethod(cur, node.op === '++' ? 'next' : 'previous', []) : arith(node.op === '++' ? '+' : '-', cur === null ? 0 : cur, 1);
          assignTo(node.e, nvv, env, self);
          return node.t === 'preinc' ? nvv : cur;
        }
        case 'seq': { var lv; node.items.forEach(function (it) { lv = ev(it, env, self); }); return lv; }
        case 'super': return self;
      }
      rt('GroovyRuntimeException', 'Can\'t run this yet (' + node.t + ')');
    }
    function isInstance(v, type) {
      switch (type) {
        case 'String': case 'GString': case 'CharSequence': return typeof v === 'string';
        case 'Integer': case 'int': case 'Long': return typeof v === 'number';
        case 'Number': return isNum(v);
        case 'Double': case 'double': case 'Float': return v instanceof Dbl;
        case 'BigDecimal': return v instanceof Dec;
        case 'Boolean': case 'boolean': return typeof v === 'boolean';
        case 'List': case 'ArrayList': case 'Collection': return Array.isArray(v);
        case 'Map': case 'HashMap': case 'LinkedHashMap': return v instanceof GMap;
        case 'Closure': return v instanceof Closure;
        case 'Object': return v !== null;
      }
      if (v instanceof GObj) { for (var c = v.cls; c; c = c.superclass) if (c.name === type) return true; return false; }
      if (v instanceof Exc) return v.type === type || type === 'Exception' || type === 'Throwable' || (type === 'RuntimeException' && v.type !== 'Exception');
      return false;
    }
    function asType(v, type) {
      switch (type) {
        case 'Integer': case 'int': case 'Long': case 'long': if (typeof v === 'string') return strMethod(v.trim(), 'toInteger', []); if (isNum(v)) return Math.trunc(numv(v)); break;
        case 'Double': case 'double': case 'Float': case 'float': if (typeof v === 'string') return strMethod(v, 'toDouble', []); if (isNum(v)) return new Dbl(numv(v)); break;
        case 'BigDecimal': if (typeof v === 'string') return strMethod(v, 'toBigDecimal', []); if (isNum(v)) return numMethod(v, 'toBigDecimal', []); break;
        case 'String': return str(v);
        case 'List': case 'ArrayList': case 'Set': case 'HashSet': case 'LinkedHashSet': { var l = iter(v).slice(); if (/Set/.test(type)) l = listMethod(l, 'unique', [false]); return l; }
        case 'Boolean': case 'boolean': return truthy(v);
        case 'char': case 'Character': return str(v)[0];
        case 'int[]': case 'Integer[]': return iter(v).map(function (x) { return asType(x, 'Integer'); });
        case 'String[]': return iter(v).map(str);
      }
      if (classes[type] && v instanceof GMap) return instantiate(classes[type], [v]);
      if (classes[type] && Array.isArray(v)) return instantiate(classes[type], v);
      return v;
    }
    function doAssign(node, env, self) {
      var v = ev(node.r, env, self);
      if (node.op !== '=') {
        var cur = ev(node.l, env, self);
        if (node.op === '?=') { if (truthy(cur)) return cur; }
        else {
          var op = node.op.slice(0, -1);
          if (op === '+' && Array.isArray(cur) && false) { cur.push(v); return cur; }
          v = cur instanceof GObj && { '+': 'plus', '-': 'minus', '*': 'multiply' }[op] && findMethod(cur.cls, { '+': 'plus', '-': 'minus', '*': 'multiply' }[op]) ? callMethodOn(cur, { '+': 'plus', '-': 'minus', '*': 'multiply' }[op], [v]) : arith(op, cur, v);
        }
      }
      assignTo(node.l, v, env, self);
      return v;
    }
    function assignTo(l, v, env, self) {
      if (l.t === 'var') { setVar(l.name, v, env, self, false); return; }
      if (l.t === 'prop' || l.t === 'safeprop') { var o = ev(l.obj, env, self); if (l.t === 'safeprop' && o === null) return; setProp(o, l.name, v); return; }
      if (l.t === 'index') { var io = ev(l.obj, env, self), ix = ev(l.ix, env, self); setIndex(io, ix, v); return; }
      rt('GroovyRuntimeException', 'Can\'t assign to this');
    }

    // ----- statements -----
    function exec(s, env, self) {
      tick();
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'expr': return ev(s.e, env, self);
        case 'empty': return null;
        case 'decl': {
          var last = null;
          s.decls.forEach(function (d) {
            if (env.vars.has(d.name) && env !== globals) rt('CompilationFailedException', 'The current scope already contains a variable of the name ' + d.name);
            var v = d.init ? ev(d.init, env, self) : defaultFor(s.type);
            if (s.type && d.init) v = coerce(v, s.type, d.name);
            env.vars.set(d.name, v);
            if (s.type && /^(int|Integer|long|double|Double|String|boolean|BigDecimal|float)$/.test(s.type)) { env.types = env.types || {}; env.types[d.name] = s.type; }
            last = v;
          });
          return last;
        }
        case 'method': (methods[s.name] = methods[s.name] || []).push(s); return null;
        case 'class': return null;
        case 'block': return execBody(s.body, new Env(env), self);
        case 'if': {
          if (truthy(ev(s.cond, env, self))) return execBody(s.then, new Env(env), self);
          if (s.els) return execBody(s.els, new Env(env), self);
          return null;
        }
        case 'while': { while (truthy(ev(s.cond, env, self))) { tick(); try { execBody(s.body, new Env(env), self); } catch (e) { if (e instanceof BreakSig) break; if (e instanceof ContinueSig) continue; throw e; } } return null; }
        case 'dowhile': { do { tick(); try { execBody(s.body, new Env(env), self); } catch (e) { if (e instanceof BreakSig) break; if (e instanceof ContinueSig) continue; throw e; } } while (truthy(ev(s.cond, env, self))); return null; }
        case 'for': {
          var fe = new Env(env);
          if (s.init) { if (s.init.t === 'decl') exec(s.init, fe, self); else ev(s.init, fe, self); }
          for (;;) {
            tick();
            if (s.cond && !truthy(ev(s.cond, fe, self))) break;
            try { execBody(s.body, new Env(fe), self); } catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContinueSig)) throw e; }
            if (s.step) ev(s.step, fe, self);
          }
          return null;
        }
        case 'forin': {
          var items = iter(ev(s.coll, env, self));
          for (var i = 0; i < items.length; i++) {
            tick();
            var be = new Env(env); be.vars.set(s.v, items[i]);
            try { execBody(s.body, be, self); } catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContinueSig)) throw e; }
          }
          return null;
        }
        case 'switch': {
          var v = ev(s.v, env, self), matched = false;
          try {
            for (var k = 0; k < s.cases.length; k++) {
              var c = s.cases[k];
              if (!matched) {
                if (c.def) continue;
                var cv = ev(c.v, env, self);
                matched = caseMatch(cv, v);
              }
              if (matched) execBody(c.body, new Env(env), self);
            }
            if (!matched) { var di = -1; for (var q = 0; q < s.cases.length; q++) if (s.cases[q].def) di = q; if (di >= 0) for (var q2 = di; q2 < s.cases.length; q2++) execBody(s.cases[q2].body, new Env(env), self); }
          } catch (e) { if (!(e instanceof BreakSig)) throw e; }
          return null;
        }
        case 'return': throw new RetSig(s.e ? ev(s.e, env, self) : null);
        case 'break': throw new BreakSig();
        case 'continue': throw new ContinueSig();
        case 'throw': { var tv = ev(s.e, env, self); throw new GThrow(tv, s.line); }
        case 'assert': {
          if (!truthy(ev(s.e, env, self))) {
            var msg = s.msg ? str(ev(s.msg, env, self)) : null;
            throw new GThrow(new Exc('AssertionError', msg !== null ? msg + '. Expression: ' + s.text : 'assert ' + s.text), s.line);
          }
          return null;
        }
        case 'try': {
          try { return execBody(s.body, new Env(env), self); }
          catch (e) {
            if (!(e instanceof GThrow)) throw e;
            var ex = e.v;
            for (var j = 0; j < s.catches.length; j++) {
              var cc = s.catches[j];
              if (!cc.types.length || cc.types.some(function (t) { return t === 'Exception' || t === 'Throwable' || t === 'Error' && ex instanceof Exc && /Error$/.test(ex.type) || isInstance(ex, t) || ex instanceof Exc && ex.type === t; }) && !(ex instanceof Exc && /Error$/.test(ex.type) && !cc.types.some(function (t) { return /Error$|Throwable/.test(t); }))) {
                var ce = new Env(env); ce.vars.set(cc.v, ex);
                return execBody(cc.body, ce, self);
              }
            }
            throw e;
          } finally { if (s.fin) execBody(s.fin, new Env(env), self); }
        }
      }
      rt('GroovyRuntimeException', 'Can\'t run this statement (' + s.t + ')');
    }
    function caseMatch(cv, v) {
      if (cv instanceof Range) return truthy(rangeMethod(cv, 'contains', [v]));
      if (Array.isArray(cv)) return cv.some(function (x) { return geq(x, v); });
      if (cv instanceof Closure) return truthy(callClosure(cv, [v]));
      if (cv instanceof GClass) return v instanceof GObj && isInstance(v, cv.name);
      if (cv && cv.staticType) return isInstance(v, cv.staticType);
      if (cv instanceof RegExp) return cv.test(str(v));
      return geq(cv, v);
    }

    var errOut = '';
    try {
      var prog = parse(code);
      // classes and methods are known before the script runs (like Groovy)
      prog.forEach(function (s) { if (s.t === 'class') declareClass(s); });
      prog.forEach(function (s) { if (s.t === 'method') (methods[s.name] = methods[s.name] || []).push(s); });
      prog.forEach(function (s) { if (s.t !== 'method' && s.t !== 'class') exec(s, globals, null); });
    } catch (e) {
      if (e instanceof GThrow) {
        var v = e.v;
        if (v instanceof Exc) errOut = (v.type === 'AssertionError' ? 'Assertion failed: \n\n' + v.message.replace(/^assert /, 'assert ') : 'Caught: ' + (/^(Exception|RuntimeException|IllegalArgumentException|IllegalStateException|ArithmeticException|NullPointerException|NumberFormatException|IndexOutOfBoundsException|StringIndexOutOfBoundsException|ArrayIndexOutOfBoundsException|UnsupportedOperationException|NoSuchElementException)$/.test(v.type) ? 'java.lang.' : /Exception$/.test(v.type) && /^(MissingPropertyException|MissingMethodException|GroovyCastException|GroovyRuntimeException|ReadOnlyPropertyException)$/.test(v.type) ? 'groovy.lang.' : '') + v.type + (v.message !== null ? ': ' + v.message : '')) + (e.line ? '\n\tat line ' + e.line : '');
        else if (v instanceof GObj) errOut = 'Caught: ' + v.cls.name + (v.f.get('message') !== null && v.f.get('message') !== undefined ? ': ' + str(v.f.get('message')) : '') + (e.line ? '\n\tat line ' + e.line : '');
        else errOut = 'Caught: ' + str(v);
      }
      else if (e instanceof PErr) errOut = 'startup failed:\nScript1.groovy: ' + e.line + ': ' + e.message;
      else if (e instanceof Timeout) { if (!/too much output/.test(out)) errOut = 'Your program ran for too long (is there a loop that never stops?)'; }
      else if (e instanceof RetSig) { /* return at top level */ }
      else if (e instanceof BreakSig || e instanceof ContinueSig) errOut = 'startup failed:\nthe break or continue statement is only allowed inside loops or switches';
      else if (e instanceof RangeError) errOut = 'Caught: java.lang.StackOverflowError (does a method keep calling itself forever?)';
      else errOut = String(e && e.message || e);
    }
    return { out: out, err: errOut };
  }

  G.GroovyLang = { run: run };
})();
