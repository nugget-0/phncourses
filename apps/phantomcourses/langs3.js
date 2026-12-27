/* Learning versions of Java, C#, Dart and Go.
   The code is parsed into a tree and turned into JavaScript that runs with a small runtime for each language.
   Covers the beginner-to-intermediate parts: variables and types (whole-number maths stays whole), strings,
   if / switch / loops, methods and functions, arrays and lists, maps, classes (Java, C#, Dart), structs and
   methods (Go), lambdas, exceptions, printing (println, printf, Console.WriteLine, fmt) and reading input.
   Langs3.compile(lang, code) gives { js } or { err }. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  var NAME = { java: 'Java', csharp: 'C#', dart: 'Dart', go: 'Go' };

  /* ---------------- Lexer ---------------- */
  var OPS = ['>>>=', '<<=', '...', '??=', '~/=', '&^', '<-', ':=', '->', '=>', '::', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
    '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '<<', '~/', '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '?', ':', ';', ',', '.',
    '(', ')', '[', ']', '{', '}', '@'];
  var ESC = { n: '\n', t: '\t', r: '\r', '0': '\0', b: '\b', f: '\f', '\\': '\\', '"': '"', "'": "'", '$': '$', '{': '{', '}': '}', a: '\x07', v: '\v' };

  function lex(src, lang) {
    var GO = lang === 'go', D = lang === 'dart', CS = lang === 'csharp';
    var toks = [], i = 0, n = src.length, line = 1;
    var push = function (t) { t.line = line; toks.push(t); };
    var last = function () { return toks[toks.length - 1]; };
    var goSemi = function () {
      var t = last();
      if (!t || t.k === 'op' && t.v === ';') return;
      if (t.k === 'num' || t.k === 'str' || t.k === 'istr' || t.k === 'char' || (t.k === 'id' && (!/^(break|continue|return|fallthrough)$/.test(t.v) ? !GO_KW_NOSEMI[t.v] : true)) ||
        (t.k === 'op' && /^(\)|\]|\}|\+\+|--)$/.test(t.v))) push({ k: 'op', v: ';', auto: true });
    };
    var readEsc = function (j) {
      var c = src[j + 1];
      if (c === 'u') {
        if (src[j + 2] === '{') { var e = src.indexOf('}', j); return [String.fromCodePoint(parseInt(src.slice(j + 3, e), 16)), e + 1]; }
        return [String.fromCharCode(parseInt(src.substr(j + 2, 4), 16)), j + 6];
      }
      if (c === 'x') return [String.fromCharCode(parseInt(src.substr(j + 2, 2), 16)), j + 4];
      return [ESC[c] !== undefined ? ESC[c] : c, j + 2];
    };
    while (i < n) {
      var c = src[i];
      if (c === '\n') { if (GO) goSemi(); line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { var e = src.indexOf('*/', i + 2); var body = e < 0 ? src.slice(i) : src.slice(i, e + 2); var nl = (body.match(/\n/g) || []).length; if (GO && nl) goSemi(); line += nl; i = e < 0 ? n : e + 2; continue; }
      // numbers
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        var j = i, f = false, s;
        if (c === '0' && /[xXbB]/.test(src[i + 1] || '')) { j += 2; while (/[0-9a-fA-F_]/.test(src[j] || '')) j++; s = src.slice(i, j).replace(/_/g, ''); push({ k: 'num', v: Number(s), f: false }); i = j; continue; }
        while (/[0-9_]/.test(src[j] || '')) j++;
        if (src[j] === '.' && /[0-9]/.test(src[j + 1] || '')) { f = true; j++; while (/[0-9_]/.test(src[j] || '')) j++; }
        if (/[eE]/.test(src[j] || '') && /[0-9+-]/.test(src[j + 1] || '')) { f = true; j++; if (/[+-]/.test(src[j])) j++; while (/[0-9]/.test(src[j] || '')) j++; }
        s = src.slice(i, j).replace(/_/g, '');
        if (/[fFdDmM]/.test(src[j] || '') && !/[A-Za-z0-9_]/.test(src[j + 1] || '')) { f = true; j++; }
        else if (/[lL]/.test(src[j] || '') && !/[A-Za-z0-9_]/.test(src[j + 1] || '')) j++;
        push({ k: 'num', v: Number(s), f: f }); i = j; continue;
      }
      // strings
      if (GO && c === '`') { var e2 = src.indexOf('`', i + 1); if (e2 < 0) throw new PErr('This text is missing its closing `.', line); var raw = src.slice(i + 1, e2); line += (raw.match(/\n/g) || []).length; push({ k: 'str', v: raw }); i = e2 + 1; continue; }
      if (c === "'" && !D) {
        var j2 = i + 1, ch;
        if (src[j2] === '\\') { var r = readEsc(j2); ch = r[0]; j2 = r[1]; } else { ch = String.fromCodePoint(src.codePointAt(j2)); j2 += ch.length; }
        if (src[j2] !== "'") throw new PErr(GO ? "A rune goes in single quotes, like 'a'. Text goes in double quotes." : "A char goes in single quotes, like 'a'. Text goes in double quotes.", line);
        push(GO ? { k: 'num', v: ch.codePointAt(0), f: false, rune: true } : { k: 'char', v: ch }); i = j2 + 1; continue;
      }
      if (c === '"' || (D && c === "'") || (CS && (c === '$' || c === '@') && (src[i + 1] === '"' || (src[i + 1] === '@' || src[i + 1] === '$') && src[i + 2] === '"')) || (D && c === 'r' && (src[i + 1] === "'" || src[i + 1] === '"'))) {
        var interp = false, verb = false, rawD = false;
        while (src[i] === '$' || src[i] === '@' || (D && src[i] === 'r')) { if (src[i] === '$') interp = true; else if (src[i] === '@') verb = true; else rawD = true; i++; }
        var q = src[i], triple = D && src.substr(i, 3) === q + q + q;
        if (D && !rawD) interp = true;
        var k = i + (triple ? 3 : 1), parts = [], cur = '';
        for (;;) {
          if (k >= n) throw new PErr('This text is missing its closing ' + q + '.', line);
          var ch2 = src[k];
          if (triple ? src.substr(k, 3) === q + q + q : ch2 === q) {
            if (verb && src[k + 1] === q) { cur += q; k += 2; continue; }
            k += triple ? 3 : 1; break;
          }
          if (ch2 === '\n') { if (!triple && !verb) throw new PErr('This text is missing its closing ' + q + '.', line); line++; }
          if (ch2 === '\\' && !verb && !rawD) { var r2 = readEsc(k); cur += r2[0]; k = r2[1]; continue; }
          if (interp && CS && ch2 === '{') {
            if (src[k + 1] === '{') { cur += '{'; k += 2; continue; }
            var d = 0, m = k;
            for (; m < n; m++) { if (src[m] === '{') d++; else if (src[m] === '}') { d--; if (!d) break; } else if (src[m] === '"') m = src.indexOf('"', m + 1); }
            var inner = src.slice(k + 1, m), fmt = null, ci = -1, depth = 0;
            for (var z = 0; z < inner.length; z++) { var cz = inner[z]; if (cz === '(' || cz === '[') depth++; else if (cz === ')' || cz === ']') depth--; else if ((cz === ':' || cz === ',') && depth === 0 && inner[z - 1] !== '?' && !/\?[^:]*$/.test(inner.slice(0, z))) { ci = z; break; } }
            if (ci >= 0) { fmt = inner.slice(ci); inner = inner.slice(0, ci); }
            parts.push(cur); cur = ''; parts.push({ src: inner, fmt: fmt }); k = m + 1; continue;
          }
          if (interp && CS && ch2 === '}' && src[k + 1] === '}') { cur += '}'; k += 2; continue; }
          if (interp && D && ch2 === '$') {
            if (src[k + 1] === '{') {
              var d2 = 0, m2 = k + 1;
              for (; m2 < n; m2++) { if (src[m2] === '{') d2++; else if (src[m2] === '}') { d2--; if (!d2) break; } }
              parts.push(cur); cur = ''; parts.push({ src: src.slice(k + 2, m2) }); k = m2 + 1; continue;
            }
            var mm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(k + 1));
            if (mm) { parts.push(cur); cur = ''; parts.push({ src: mm[0] }); k += 1 + mm[0].length; continue; }
          }
          cur += ch2; k++;
        }
        parts.push(cur);
        if (parts.length === 1) push({ k: 'str', v: parts[0] }); else push({ k: 'istr', parts: parts });
        // Dart: 'a' 'b' next to each other join up
        i = k; continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        var j3 = i + 1;
        while (j3 < n && /[A-Za-z0-9_$]/.test(src[j3])) j3++;
        push({ k: 'id', v: src.slice(i, j3) }); i = j3; continue;
      }
      var op = null;
      for (var o = 0; o < OPS.length; o++) if (src.startsWith(OPS[o], i)) { op = OPS[o]; break; }
      if (!op) throw new PErr(NAME[lang] + " doesn't use the symbol " + c + ' here.', line);
      push({ k: 'op', v: op }); i += op.length;
    }
    if (GO) goSemi();
    push({ k: 'eof' });
    return toks;
  }
  var GO_KW_NOSEMI = { 'if': 1, 'for': 1, 'func': 1, 'switch': 1, 'case': 1, 'default': 1, 'else': 1, 'var': 1, 'const': 1, 'type': 1, 'struct': 1, 'map': 1, 'range': 1, 'package': 1, 'import': 1, 'go': 1, 'defer': 1, 'select': 1, 'chan': 1, 'interface': 1 };

  /* ---------------- Parser ---------------- */
  var MODS = { 'public': 1, 'private': 1, 'protected': 1, 'static': 1, 'final': 1, 'abstract': 1, 'override': 1, 'virtual': 1, 'readonly': 1, 'const': 1, 'sealed': 1, 'async': 1, 'internal': 1, 'late': 1, 'external': 1, 'synchronized': 1, 'transient': 1, 'volatile': 1, 'default': 0, 'required': 1, 'unsafe': 1, 'new': 0, 'partial': 1 };
  var PRIM = { 'int': 1, 'long': 1, 'short': 1, 'byte': 1, 'double': 1, 'float': 1, 'decimal': 1, 'boolean': 1, 'bool': 1, 'char': 1, 'void': 1, 'string': 1, 'String': 1, 'var': 1, 'dynamic': 1, 'num': 1, 'object': 1, 'Object': 1, 'uint': 1, 'ulong': 1, 'sbyte': 1, 'ushort': 1 };
  var STMT_KW = { 'if': 1, 'for': 1, 'foreach': 1, 'while': 1, 'do': 1, 'switch': 1, 'return': 1, 'break': 1, 'continue': 1, 'try': 1, 'throw': 1, 'else': 1, 'case': 1, 'default': 1, 'new': 1, 'class': 1, 'func': 1, 'go': 1, 'defer': 1, 'range': 1, 'in': 1, 'is': 1, 'as': 1, 'instanceof': 1, 'this': 1, 'super': 1, 'base': 1, 'null': 1, 'nil': 1, 'true': 1, 'false': 1, 'fallthrough': 1 };

  function Parser(toks, lang) {
    this.t = toks; this.p = 0; this.lang = lang;
    this.GO = lang === 'go'; this.J = lang === 'java'; this.CS = lang === 'csharp'; this.D = lang === 'dart';
    this.noBrace = 0;
  }
  var P = Parser.prototype;
  P.peek = function (o) { return this.t[Math.min(this.p + (o || 0), this.t.length - 1)]; };
  P.next = function () { return this.t[this.p++]; };
  P.isOp = function (v, o) { var t = this.peek(o); return t.k === 'op' && t.v === v; };
  P.isId = function (v, o) { var t = this.peek(o); return t.k === 'id' && (v === undefined || t.v === v); };
  P.line = function () { return this.peek().line; };
  P.fail = function (msg) { throw new PErr(msg, this.line()); };
  P.expect = function (v, msg) { if (!this.isOp(v)) this.fail(msg || ('Expected ' + v + (this.peek().v ? ' before ' + this.peek().v : '') + '.')); return this.next(); };
  P.semi = function () {
    if (this.isOp(';')) { this.p++; return; }
    if (this.GO && (this.isOp('}') || this.isOp(')') || this.peek().k === 'eof')) return;
    if (this.D && this.isOp('}')) this.fail('Missing ; at the end of the line.');
    this.fail('Missing ; at the end of the line' + (this.peek().v ? ' (before ' + this.peek().v + ')' : '') + '.');
  };
  P.ident = function (msg) { if (!this.isId()) this.fail(msg || 'Expected a name here.'); return this.next().v; };

  // ---- types ----
  P.tryType = function () {
    var s = this.p;
    try { var ty = this.type(); if (ty) return ty; } catch (e) { if (!(e instanceof PErr)) throw e; }
    this.p = s; return null;
  };
  P.type = function () {
    if (this.GO) return this.goType();
    if (!this.isId() || (STMT_KW[this.peek().v] && this.peek().v !== 'var')) return null;
    var name = this.next().v;
    while (this.isOp('.') && this.isId(undefined, 1) && /^[A-Z]/.test(this.peek(1).v) && this.isOp('<', 2) === false && /^[A-Z]/.test(name)) { this.p++; name += '.' + this.next().v; }
    if (this.isOp('<')) {
      this.p++;
      var args = [];
      if (!this.isOp('>')) for (;;) { var a = this.type(); if (!a) return null; args.push(a); if (this.isOp(',')) { this.p++; continue; } break; }
      if (!this.isOp('>')) return null;
      this.p++;
      name += '<' + args.join(',') + '>';
    }
    if (this.isOp('?')) { var nx = this.peek(1); if (nx.k === 'id' || nx.k === 'op' && (nx.v === '>' || nx.v === ',' || nx.v === ')' || nx.v === '[')) { this.p++; } }
    while (this.isOp('[') && this.isOp(']', 1)) { this.p += 2; name += '[]'; }
    if (this.isOp('?') && (this.isId(undefined, 1) || this.isOp('>', 1))) this.p++;
    return name;
  };
  P.goType = function () {
    if (this.isOp('*')) { this.p++; return this.goType(); }
    if (this.isOp('[')) {
      this.p++;
      if (this.isOp(']')) { this.p++; var e = this.goType(); return e ? '[]' + e : null; }
      if (this.peek().k === 'num' || this.isOp('...')) { var len = this.next().v; this.expect(']'); var e2 = this.goType(); return e2 ? '[' + len + ']' + e2 : null; }
      return null;
    }
    if (this.isId('map') && this.isOp('[', 1)) { this.p += 2; var kt = this.goType(); this.expect(']'); var vt = this.goType(); return 'map[' + kt + ']' + vt; }
    if (this.isId('func')) {
      this.p++; this.expect('(');
      var d = 1; while (d && this.peek().k !== 'eof') { var t = this.next(); if (t.k === 'op' && t.v === '(') d++; else if (t.k === 'op' && t.v === ')') d--; }
      if (this.isId() || this.isOp('[') || this.isOp('*')) this.goType();
      else if (this.isOp('(')) { this.p++; while (!this.isOp(')')) this.p++; this.p++; }
      return 'func';
    }
    if (this.isId('interface') && this.isOp('{', 1)) { this.p += 2; while (!this.isOp('}')) this.p++; this.p++; return 'any'; }
    if (this.isId('struct')) return null;
    if (this.isId() && !STMT_KW[this.peek().v]) { var nm = this.next().v; if (this.isOp('.') && this.isId(undefined, 1)) { this.p++; nm += '.' + this.next().v; } return nm; }
    return null;
  };

  // ---- program ----
  P.program = function () {
    var items = [];
    var self = this;
    while (this.peek().k !== 'eof') {
      if (this.isOp(';')) { this.p++; continue; }
      if (this.GO) { items.push.apply(items, this.goTop()); continue; }
      if (this.isId('import') || this.isId('package') || this.isId('using') && !this.isOp('(', 1) || this.isId('library') || this.isId('part')) {
        if (this.CS && this.isId('using') && this.isOp('(', 1)) break;
        while (!this.isOp(';') && this.peek().k !== 'eof') this.p++; this.p++; continue;
      }
      if (this.CS && this.isId('namespace')) {
        this.p++; while (!this.isOp('{') && !this.isOp(';')) this.p++;
        if (this.isOp(';')) { this.p++; continue; }
        this.p++;
        while (!this.isOp('}') && this.peek().k !== 'eof') { if (this.isOp(';')) { this.p++; continue; } items.push(this.topItem()); }
        this.p++; continue;
      }
      if (this.isOp('@')) { this.p++; this.ident(); if (this.isOp('(')) this.skipParens(); continue; }
      items.push(this.topItem());
    }
    return items;
  };
  P.skipParens = function () { var d = 0; do { var t = this.next(); if (t.k === 'op' && t.v === '(') d++; else if (t.k === 'op' && t.v === ')') d--; } while (d > 0 && this.peek().k !== 'eof'); };
  P.topItem = function () {
    var s = this.p;
    var mods = this.mods();
    if (this.isId('class') || this.isId('record') || this.isId('struct') && !this.GO || this.isId('interface') || this.isId('enum') || this.isId('abstract') || this.isId('mixin')) return this.classDecl(mods);
    if (this.CS || this.D) {
      // a function at the top (Dart), or C# top-level statements
      var q = this.p, ty = this.D ? this.tryType() : null;
      if (this.D) {
        if (this.isId() && this.isOp('(', 1)) { var nm = this.next().v; return this.method(nm, ty || 'dynamic', mods, null); }
        if (ty && this.isOp('(')) { this.p = q; var nm2 = this.next().v; return this.method(nm2, 'dynamic', mods, null); }
        this.p = q;
        if (this.isId('get') && this.isId(undefined, 1)) { /* top-level getter */ }
      }
      this.p = s;
      if (this.CS) {
        // local function at the top: static int Add(int a, int b) { ... }
        var q2 = this.p; this.mods(); var ty2 = this.tryType();
        if (ty2 && this.isId() && this.isOp('(', 1)) { var nm3 = this.next().v; var m = this.method(nm3, ty2, {}, null); return m; }
        this.p = q2;
      }
      var st = this.statement();
      st.top = true;
      return st;
    }
    this.fail(this.J ? 'Java code goes inside a class, like  public class Main { ... }' : "This can't go here.");
  };
  P.mods = function () {
    var m = {};
    for (;;) {
      if (this.isOp('@')) { this.p++; this.ident(); if (this.isOp('(')) this.skipParens(); continue; }
      if (this.isId() && MODS[this.peek().v] && !(this.isOp('(', 1) || this.isOp('=', 1) || this.isOp(';', 1))) {
        if (this.peek().v === 'const' && (this.CS || this.D)) m['const'] = true;
        m[this.next().v] = true; continue;
      }
      return m;
    }
  };
  P.classDecl = function (mods) {
    var line = this.line();
    var kind = this.next().v;
    if (kind === 'abstract') kind = this.next().v;
    var name = this.ident('A class needs a name.');
    if (this.isOp('<')) { var d = 0; do { if (this.isOp('<')) d++; else if (this.isOp('>')) d--; this.p++; } while (d > 0); }
    var sup = null, recParams = null;
    if (this.isOp('(')) { recParams = this.params(); }
    if (kind === 'enum') {
      if (this.isId('implements')) { this.p++; while (!this.isOp('{')) this.p++; }
      this.expect('{');
      var vals = [];
      while (!this.isOp('}') && !this.isOp(';')) { vals.push(this.ident()); if (this.isOp('(')) this.skipParens(); if (this.isOp(',')) this.p++; }
      var em = [];
      if (this.isOp(';')) { this.p++; while (!this.isOp('}')) em.push(this.member(name)); }
      this.p++;
      return { t: 'enum', name: name, vals: vals, members: em, line: line };
    }
    for (;;) {
      if (this.isId('extends') || (this.CS && this.isOp(':'))) { this.p++; sup = this.type(); while (this.isOp(',')) { this.p++; this.type(); } continue; }
      if (this.isId('implements') || this.isId('with') || this.isId('on')) { this.p++; this.type(); while (this.isOp(',')) { this.p++; this.type(); } continue; }
      break;
    }
    if (sup) sup = sup.replace(/<.*$/, '');
    var members = [];
    if (this.isOp(';')) { this.p++; }
    else {
      this.expect('{', 'A class needs { } around what is inside it.');
      while (!this.isOp('}')) { if (this.peek().k === 'eof') this.fail('A class is missing its }.'); if (this.isOp(';')) { this.p++; continue; } members.push(this.member(name)); }
      this.p++;
    }
    if (recParams) {
      members.unshift({ t: 'ctor', params: recParams, body: { t: 'block', body: recParams.map(function (p) { return { t: 'expr', e: { n: 'assign', op: '=', target: { n: 'member', o: { n: 'this' }, name: p.name }, e: { n: 'id', name: p.name } } }; }) }, line: line });
      recParams.forEach(function (p) { members.push({ t: 'field', name: p.name, type: p.type, mods: {} }); });
    }
    return { t: 'class', kind: kind, name: name, sup: sup, members: members, mods: mods, line: line, iface: kind === 'interface' };
  };
  P.member = function (cls) {
    var line = this.line();
    var mods = this.mods();
    if (this.isId('class') || this.isId('enum') || this.isId('record') || this.isId('interface')) { var c = this.classDecl(mods); c.nested = true; return c; }
    // constructor
    if (this.isId(cls) && (this.isOp('(', 1) || this.isOp('.', 1))) {
      this.p++;
      var named = null;
      if (this.isOp('.')) { this.p++; named = this.ident(); }
      var ps = this.params();
      var init = null, sup = null;
      if (this.isOp(':')) {
        this.p++;
        if (this.isId('super') || this.isId('base') || this.isId('this')) { var who = this.next().v; this.expect('('); sup = { who: who, args: this.args(')') }; }
        else { init = []; for (;;) { var nm = this.ident(); if (this.isOp('.')) { this.p++; nm = this.ident(); } this.expect('='); init.push({ name: nm, e: this.expr() }); if (this.isOp(',')) { this.p++; continue; } break; } }
      }
      var body = this.isOp('{') ? this.block() : (this.semi(), { t: 'block', body: [] });
      return { t: 'ctor', params: ps, body: body, sup: sup, init: init, named: named, line: line };
    }
    // Dart getters / setters
    if (this.D) {
      var q = this.p, ty0 = this.tryType();
      if (this.isId('get') && this.isId(undefined, 1) && !this.isOp('(', 1)) {
        this.p++; var gname = this.ident();
        var gbody = this.isOp('=>') ? (this.p++, { t: 'block', body: [{ t: 'return', e: this.expr(), line: line }] }) : this.block();
        if (this.isOp(';')) this.p++;
        return { t: 'getter', name: gname, body: gbody, type: ty0 || 'dynamic', line: line };
      }
      this.p = q;
      if (this.isId() && this.isOp('(', 1)) { var mn = this.next().v; return this.method(mn, 'dynamic', mods, cls); }
    }
    var ty = this.type();
    if (!ty) this.fail('Expected a field or a method here.');
    if (this.isId('operator')) this.fail("Operators aren't in the learning version.");
    var name = this.ident('Expected a name here.');
    if (this.isOp('(') || this.isOp('<')) {
      if (this.isOp('<')) { var dd = 0; do { if (this.isOp('<')) dd++; else if (this.isOp('>')) dd--; this.p++; } while (dd > 0); }
      return this.method(name, ty, mods, cls);
    }
    // C# property: public int Age { get; set; } = 5;
    if (this.CS && this.isOp('{')) {
      var pr = { t: 'field', name: name, type: ty, mods: mods, line: line };
      this.p++;
      var getterBody = null;
      while (!this.isOp('}')) {
        var w = this.next();
        if (w.k === 'id' && w.v === 'get' && this.isOp('=>')) { this.p++; getterBody = { t: 'block', body: [{ t: 'return', e: this.expr(), line: line }] }; this.semi(); }
        else if (w.k === 'id' && w.v === 'get' && this.isOp('{')) getterBody = this.block();
      }
      this.p++;
      if (getterBody) return { t: 'getter', name: name, body: getterBody, type: ty, line: line };
      if (this.isOp('=')) { this.p++; pr.init = this.expr(); this.semi(); }
      return pr;
    }
    if (this.CS && this.isOp('=>')) { this.p++; var gb = { t: 'block', body: [{ t: 'return', e: this.expr(), line: line }] }; this.semi(); return { t: 'getter', name: name, body: gb, type: ty, line: line }; }
    var fields = [];
    for (;;) {
      var f = { t: 'field', name: name, type: ty, mods: mods, line: line };
      if (this.isOp('=')) { this.p++; f.init = this.isOp('{') && this.J ? this.arrayInit(ty) : this.expr(); }
      fields.push(f);
      if (this.isOp(',')) { this.p++; name = this.ident(); continue; }
      break;
    }
    this.semi();
    return fields.length === 1 ? fields[0] : { t: 'fields', list: fields };
  };
  P.params = function () {
    this.expect('(');
    var ps = [], self = this;
    var one = function (opt, named) {
      self.mods();
      if (self.isId('this') && self.isOp('.', 1)) { self.p += 2; var nm = self.ident(); var d = null; if (self.isOp('=')) { self.p++; d = self.expr(); } ps.push({ name: nm, thisField: true, def: d, named: named }); return; }
      var s = self.p, ty = self.type();
      var name;
      if (self.isId() && !self.isOp('(', 1)) name = self.next().v;
      else { self.p = s; name = self.ident(); ty = 'dynamic'; }
      if (self.isOp('...')) self.p++;
      var def = null;
      if (self.isOp('=') || self.isOp(':') && self.D) { self.p++; def = self.expr(); }
      ps.push({ name: name, type: ty, def: def, opt: opt, named: named });
    };
    while (!this.isOp(')')) {
      if (this.isOp('[') && this.D) { this.p++; while (!this.isOp(']')) { one(true); if (this.isOp(',')) this.p++; } this.p++; continue; }
      if (this.isOp('{') && this.D) { this.p++; while (!this.isOp('}')) { one(true, true); if (this.isOp(',')) this.p++; } this.p++; continue; }
      if (this.isId('params') && this.CS) this.p++;
      one(false);
      if (this.isOp(',')) this.p++; else if (!this.isOp(')')) this.fail('Separate the inputs with commas.');
    }
    this.p++;
    return ps;
  };
  P.method = function (name, ty, mods, cls) {
    var line = this.line();
    var ps = this.params();
    if (this.J && this.isId('throws')) { this.p++; this.type(); while (this.isOp(',')) { this.p++; this.type(); } }
    if (this.D && (this.isId('async') || this.isId('sync'))) this.p++;
    var body;
    if (this.isOp('=>')) { this.p++; var e = this.expr(); this.semi(); body = { t: 'block', body: [ty === 'void' ? { t: 'expr', e: e, line: line } : { t: 'return', e: e, line: line }] }; }
    else if (this.isOp(';')) { this.p++; body = null; }
    else body = this.block();
    return { t: 'method', name: name, type: ty, params: ps, body: body, mods: mods, line: line, cls: cls };
  };

  // ---- Go top level ----
  P.goTop = function () {
    var line = this.line();
    if (this.isId('package')) { this.p++; this.ident(); this.semi(); return []; }
    if (this.isId('import')) {
      this.p++;
      if (this.isOp('(')) { this.p++; while (!this.isOp(')')) this.p++; this.p++; } else { if (this.isId()) this.p++; this.p++; }
      this.semi(); return [];
    }
    if (this.isId('func')) {
      this.p++;
      var recv = null;
      if (this.isOp('(')) { this.p++; var rn = this.ident(); var rt = this.goType(); this.expect(')'); recv = { name: rn, type: rt }; }
      var name = this.ident('A func needs a name.');
      var ps = this.goParams();
      var rets = this.goResults();
      var body = this.block();
      this.semi();
      return [{ t: 'method', name: name, type: rets.length ? rets[0].type : 'void', rets: rets, params: ps, body: body, recv: recv, line: line, mods: { 'static': !recv } }];
    }
    if (this.isId('type')) {
      this.p++;
      var tn = this.ident();
      if (this.isId('struct')) {
        this.p++; this.expect('{');
        var fields = [];
        while (!this.isOp('}')) {
          if (this.isOp(';')) { this.p++; continue; }
          var names = [this.ident()];
          while (this.isOp(',')) { this.p++; names.push(this.ident()); }
          var ft = this.goType();
          if (this.peek().k === 'str') this.p++;
          names.forEach(function (nm) { fields.push({ name: nm, type: ft }); });
        }
        this.p++; this.semi();
        return [{ t: 'struct', name: tn, fields: fields, line: line }];
      }
      if (this.isId('interface')) { this.goType(); this.semi(); return [{ t: 'alias', name: tn, line: line }]; }
      var at = this.goType(); this.semi();
      return [{ t: 'alias', name: tn, of: at, line: line }];
    }
    if (this.isId('var') || this.isId('const')) return [this.goVar()];
    this.fail('At the top of a Go file you can only have package, import, func, type, var and const.');
  };
  P.goParams = function () {
    this.expect('(');
    var groups = [], cur = [];
    while (!this.isOp(')')) {
      var name = this.ident();
      if (this.isOp(',') || this.isOp(')')) { cur.push(name); if (this.isOp(',')) this.p++; continue; }
      var variadic = false;
      if (this.isOp('...')) { this.p++; variadic = true; }
      var ty = this.goType();
      cur.push(name);
      groups.push({ names: cur, type: ty, variadic: variadic }); cur = [];
      if (this.isOp(',')) this.p++;
    }
    this.p++;
    var ps = [];
    groups.forEach(function (g) { g.names.forEach(function (n) { ps.push({ name: n, type: g.type, variadic: g.variadic }); }); });
    return ps;
  };
  P.goResults = function () {
    if (this.isOp('{')) return [];
    if (this.isOp('(')) {
      this.p++; var rs = [], pend = [];
      while (!this.isOp(')')) {
        var s = this.p;
        if (this.isId() && !this.isOp(',', 1) && !this.isOp(')', 1) && !this.isOp('.', 1)) { var nm = this.next().v; var ty = this.goType(); pend.push(nm); pend.forEach(function (n) { rs.push({ name: n, type: ty }); }); pend = []; }
        else if (this.isId() && (this.isOp(',', 1)) && rs.length === 0 && this.isId(undefined, 2) && this.isOp(',', 3) === false && false) { pend.push(this.next().v); }
        else { this.p = s; rs.push({ type: this.goType() }); }
        if (this.isOp(',')) this.p++;
      }
      this.p++;
      return rs;
    }
    return [{ type: this.goType() }];
  };
  P.goVar = function () {
    var line = this.line(), isConst = this.next().v === 'const';
    var one = function (self) {
      var names = [self.ident()];
      while (self.isOp(',')) { self.p++; names.push(self.ident()); }
      var ty = null, init = null;
      if (!self.isOp('=') && !self.isOp(';')) ty = self.goType();
      if (self.isOp('=')) { self.p++; init = [self.expr()]; while (self.isOp(',')) { self.p++; init.push(self.expr()); } }
      return { t: 'vardecl', go: true, names: names, type: ty, inits: init, line: line, isConst: isConst };
    };
    if (this.isOp('(')) {
      this.p++; var list = [];
      while (!this.isOp(')')) { if (this.isOp(';')) { this.p++; continue; } list.push(one(this)); this.semi(); }
      this.p++; this.semi();
      return { t: 'seq', body: list };
    }
    var v = one(this); this.semi(); return v;
  };

  // ---- statements ----
  P.block = function () {
    var line = this.line();
    this.expect('{', 'Expected { here.');
    var body = [];
    while (!this.isOp('}')) {
      if (this.peek().k === 'eof') this.fail('A { is missing its }.');
      if (this.isOp(';')) { this.p++; continue; }
      body.push(this.statement());
    }
    this.p++;
    return { t: 'block', body: body, line: line };
  };
  P.body = function () { return this.isOp('{') ? this.block() : this.statement(); };
  P.statement = function () {
    var line = this.line(), t = this.peek(), self = this;
    var mk = function (o) { o.line = line; return o; };
    if (t.k === 'op' && t.v === '{') return this.block();
    if (t.k === 'id') switch (t.v) {
      case 'if': {
        this.p++;
        if (this.GO) {
          this.noBrace++;
          var init = null, cond = this.simple();
          if (this.isOp(';')) { this.p++; init = cond; cond = this.expr(); }
          else cond = cond.t === 'expr' ? cond.e : this.fail('An if needs a condition.');
          this.noBrace--;
          var a = this.block(), b = null;
          if (this.isId('else')) { this.p++; b = this.isId('if') ? this.statement() : this.block(); }
          else this.semi();
          return mk({ t: 'if', init: init, c: cond, a: a, b: b });
        }
        this.expect('(', 'An if needs ( ) around its condition.');
        var c = this.expr(); this.expect(')');
        var a2 = this.body(), b2 = null;
        if (this.isId('else')) { this.p++; b2 = this.body(); }
        return mk({ t: 'if', c: c, a: a2, b: b2 });
      }
      case 'while': {
        this.p++; this.expect('('); var wc = this.expr(); this.expect(')');
        return mk({ t: 'while', c: wc, body: this.body() });
      }
      case 'do': {
        this.p++; var db = this.body();
        if (!this.isId('while')) this.fail('A do loop ends with while (...);');
        this.p++; this.expect('('); var dc = this.expr(); this.expect(')'); this.semi();
        return mk({ t: 'dowhile', c: dc, body: db });
      }
      case 'for': case 'foreach': return this.forStmt();
      case 'switch': return this.switchStmt();
      case 'return': {
        this.p++;
        if (this.isOp(';') || this.isOp('}')) { this.semi(); return mk({ t: 'return', e: null }); }
        var re = [this.expr()];
        while (this.GO && this.isOp(',')) { this.p++; re.push(this.expr()); }
        this.semi();
        return mk({ t: 'return', e: re.length === 1 ? re[0] : null, es: re.length > 1 ? re : null });
      }
      case 'break': case 'continue': case 'fallthrough': this.p++; if (this.isId() && this.GO) this.p++; this.semi(); return mk({ t: t.v });
      case 'throw': this.p++; var te = this.expr(); this.semi(); return mk({ t: 'throw', e: te });
      case 'try': {
        this.p++;
        if (this.isOp('(')) this.fail("try-with-resources isn't in the learning version.");
        var tb = this.block(), catches = [], fin = null;
        while (this.isId('catch') || this.isId('on')) {
          var w = this.next().v, ctype = null, cname = null;
          if (w === 'on') { ctype = this.type(); if (this.isId('catch')) { this.p++; this.expect('('); cname = this.ident(); if (this.isOp(',')) { this.p++; this.ident(); } this.expect(')'); } }
          else if (this.isOp('(')) {
            this.p++;
            if (this.D) { cname = this.ident(); if (this.isOp(',')) { this.p++; this.ident(); } }
            else { ctype = this.type(); while (this.isOp('|')) { this.p++; this.type(); } if (this.isId()) cname = this.next().v; }
            this.expect(')');
          }
          if (this.isId('when')) { this.p++; this.expect('('); this.expr(); this.expect(')'); }
          catches.push({ type: ctype, name: cname, body: this.block() });
        }
        if (this.isId('finally')) { this.p++; fin = this.block(); }
        return mk({ t: 'try', body: tb, catches: catches, fin: fin });
      }
      case 'var': if (this.GO) return this.goVar(); break;
      case 'const': if (this.GO) return this.goVar(); break;
      case 'defer': this.fail("defer isn't in the learning version of Go.");
      case 'go': if (this.GO && this.isId(undefined, 1)) this.fail("Goroutines aren't in the learning version of Go."); break;
      case 'class': case 'record': case 'enum': return this.classDecl({});
      case 'func': if (this.GO && this.isId(undefined, 1)) this.fail('In Go, a func inside a func is written  name := func(...) { ... }');
    }
    if (this.GO) { var s = this.simple(); this.semi(); return s; }
    // local function (C#: int Add(int a, int b) { }  Dart: int add(int a, int b) { }  or  add(a, b) { })
    var q = this.p;
    var mods = this.mods();
    if (this.CS || this.D) {
      var ty = this.tryType();
      if (ty && this.isId() && this.isOp('(', 1)) {
        var k = this.p + 2, d = 1; for (; k < this.t.length && d; k++) { if (this.t[k].k === 'op' && this.t[k].v === '(') d++; else if (this.t[k].k === 'op' && this.t[k].v === ')') d--; }
        var after = this.t[k];
        if (after && after.k === 'op' && (after.v === '{' || after.v === '=>')) { var fname = this.next().v; var m = this.method(fname, ty, mods, null); m.local = true; return m; }
      }
      this.p = q; this.mods();
    }
    // declarations: int x = 5;  var name = "Ava";  final List<String> xs = [];
    var decl = this.tryDecl(mods);
    if (decl) { this.semi(); decl.line = line; return decl; }
    this.p = q;
    var e = this.expr();
    this.semi();
    return mk({ t: 'expr', e: e });
  };
  P.tryDecl = function (mods) {
    var s = this.p, hadMod = !!(mods && (mods['final'] || mods['const'] || mods['late']));
    while (this.isId('final') || this.isId('const') || this.isId('late')) { this.p++; hadMod = true; }
    var ty;
    if (hadMod && this.isId() && (this.isOp('=', 1) || this.isOp(';', 1))) ty = 'var';
    else if (this.isId('var') && this.isId(undefined, 1)) { this.p++; ty = 'var'; }
    else {
      ty = this.tryType();
      if (!ty) {
        if (this.p > s && this.isId() && (this.isOp('=', 1) || this.isOp(';', 1))) ty = 'var';
        else { this.p = s; return null; }
      }
    }
    if (!this.isId() || STMT_KW[this.peek().v]) { this.p = s; return null; }
    var nx = this.peek(1);
    if (!(nx.k === 'op' && (nx.v === '=' || nx.v === ';' || nx.v === ',' || nx.v === ':' || nx.v === ')')) && !(nx.k === 'id' && nx.v === 'in')) { this.p = s; return null; }
    var names = [];
    for (;;) {
      var name = this.ident(), init = null;
      if (this.isOp('=')) { this.p++; init = this.isOp('{') && (this.J || this.CS) ? this.arrayInit(ty) : this.expr(); }
      names.push({ name: name, init: init });
      if (this.isOp(',')) { this.p++; continue; }
      break;
    }
    return { t: 'vardecl', type: ty, names: names };
  };
  P.arrayInit = function (ty) {
    this.expect('{');
    var items = [];
    var et = ty && /\[\]$/.test(ty) ? ty.slice(0, -2) : null;
    while (!this.isOp('}')) { items.push(this.isOp('{') ? this.arrayInit(et) : this.expr()); if (this.isOp(',')) this.p++; }
    this.p++;
    return { n: 'arr', items: items, javaArr: true, etype: et };
  };
  // Go: a statement without keywords (x := 5, a, b = b, a, x++, f())
  P.simple = function () {
    var line = this.line();
    var lhs = [this.expr()];
    while (this.isOp(',')) { this.p++; lhs.push(this.expr()); }
    if (this.isOp(':=') || this.isOp('=') && lhs.length > 1) {
      var op = this.next().v;
      if (this.isId('range')) { this.p++; return { t: 'range', lhs: lhs, e: this.expr(), def: op === ':=', line: line }; }
      var rhs = [this.expr()];
      while (this.isOp(',')) { this.p++; rhs.push(this.expr()); }
      lhs.forEach(function (x) { if (x.n !== 'id' && op === ':=') throw new PErr(':= needs names on its left.', line); });
      if (op === ':=') return { t: 'vardecl', go: true, names: lhs.map(function (x) { return x.name; }), inits: rhs, short: true, line: line };
      return { t: 'massign', targets: lhs, es: rhs, line: line };
    }
    if (lhs.length > 1) throw new PErr('Something is missing here.', line);
    if (this.isOp('++') || this.isOp('--')) { var o = this.next().v; return { t: 'expr', e: { n: 'post', op: o, a: lhs[0] }, line: line }; }
    return { t: 'expr', e: lhs[0], line: line };
  };
  P.forStmt = function () {
    var line = this.line(), kw = this.next().v;
    if (this.GO) {
      this.noBrace++;
      var res;
      if (this.isOp('{')) { this.noBrace--; return { t: 'while', c: { n: 'bool', v: true }, body: this.block(), line: line, go: true }; }
      if (this.isId('range')) { this.p++; var re = this.expr(); this.noBrace--; var rb = this.block(); this.semi(); return { t: 'range', lhs: [], e: re, body: rb, line: line }; }
      var first = this.isOp(';') ? null : this.simple();
      if (first && first.t === 'range') { this.noBrace--; first.body = this.block(); this.semi(); return first; }
      if (this.isOp('{')) {
        this.noBrace--;
        var wb = this.block(); this.semi();
        return { t: 'while', c: first.e, body: wb, line: line };
      }
      this.expect(';');
      var cond = this.isOp(';') ? null : this.expr();
      this.expect(';');
      var post = this.isOp('{') ? null : this.simple();
      this.noBrace--;
      var fb = this.block(); this.semi();
      return { t: 'for', init: first, c: cond, update: post ? [post.e || post] : [], updateStmt: post && !post.e ? post : null, body: fb, line: line };
    }
    this.expect('(');
    // for-each
    var s = this.p;
    this.mods();
    var ty = null;
    if (this.isId('var') || this.isId('final')) { this.p++; if (this.isId('var')) this.p++; ty = 'var'; }
    else ty = this.tryType();
    if (ty && this.isId() && (this.isOp(':', 1) || this.isId('in', 1))) {
      var name = this.next().v; this.p++;
      var col = this.expr(); this.expect(')');
      return { t: 'foreach', name: name, type: ty, e: col, body: this.body(), line: line };
    }
    if (kw === 'foreach') this.fail('Write foreach like this: foreach (var x in list)');
    this.p = s;
    var init = null;
    if (!this.isOp(';')) {
      var d = this.tryDecl({});
      if (d) init = d;
      else { var es = [this.expr()]; while (this.isOp(',')) { this.p++; es.push(this.expr()); } init = { t: 'exprs', es: es }; }
    }
    this.expect(';', 'A for loop has 3 parts separated by ; like  for (int i = 0; i < 5; i++)');
    var c = this.isOp(';') ? null : this.expr();
    this.expect(';', 'A for loop has 3 parts separated by ; like  for (int i = 0; i < 5; i++)');
    var up = [];
    while (!this.isOp(')')) { up.push(this.expr()); if (this.isOp(',')) this.p++; }
    this.p++;
    return { t: 'for', init: init, c: c, update: up, body: this.body(), line: line };
  };
  P.switchStmt = function () {
    var line = this.line(); this.p++;
    var e = null;
    if (this.GO) {
      this.noBrace++;
      if (!this.isOp('{')) { var s = this.simple(); if (this.isOp(';')) { this.p++; this.fail("switch with a starting statement isn't in the learning version."); } e = s.e; }
      this.noBrace--;
    } else { this.expect('('); e = this.expr(); this.expect(')'); }
    this.expect('{');
    var cases = [];
    while (!this.isOp('}')) {
      if (this.isOp(';')) { this.p++; continue; }
      var c = { vals: [], body: [] };
      if (this.isId('default') || this.isOp('_') ) { this.p++; c.def = true; }
      else if (this.isId('case')) {
        this.p++;
        for (;;) {
          if (this.isId('_') && this.D) { this.p++; c.def = true; }
          else c.vals.push(this.expr());
          if (this.isOp(',')) { this.p++; continue; }
          if (this.isId('when')) { this.p++; c.guard = this.expr(); }
          break;
        }
      } else this.fail('Inside a switch, use case ...: and default:');
      if (this.isOp('->')) {
        this.p++;
        c.arrow = true;
        if (this.isOp('{')) c.body = [this.block()];
        else if (this.isId('throw')) c.body = [this.statement()];
        else { var ae = this.expr(); this.semi(); c.body = [{ t: 'expr', e: ae, line: this.line() }]; c.value = ae; }
      } else {
        this.expect(':', 'Put a : after each case.');
        while (!this.isId('case') && !this.isId('default') && !this.isOp('}')) { if (this.isOp(';')) { this.p++; continue; } c.body.push(this.statement()); }
      }
      cases.push(c);
    }
    this.p++;
    if (this.GO) this.semi();
    return { t: 'switch', e: e, cases: cases, line: line, go: this.GO };
  };

  // ---- expressions ----
  var BP = {
    '??': 4, '||': 5, '&&': 6, '|': 7, '^': 8, '&': 9, '&^': 9, '==': 10, '!=': 10, '<': 11, '>': 11, '<=': 11, '>=': 11, 'instanceof': 11, 'is': 11, 'as': 11,
    '<<': 12, '>>': 12, '+': 13, '-': 13, '*': 14, '/': 14, '%': 14, '~/': 14
  };
  var ASSIGN = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '&=': 1, '|=': 1, '^=': 1, '??=': 1, '~/=': 1, '<<=': 1 };
  P.expr = function () {
    var left = this.ternary();
    if (this.peek().k === 'op' && ASSIGN[this.peek().v]) {
      var op = this.next().v;
      return { n: 'assign', op: op, target: left, e: this.expr() };
    }
    return left;
  };
  P.ternary = function () {
    var c = this.binary(0);
    if (this.isOp('?')) {
      this.p++;
      var a = this.expr();
      this.expect(':', 'A ? needs a : too, like  x > 0 ? "yes" : "no"');
      return { n: 'tern', c: c, a: a, b: this.expr() };
    }
    return c;
  };
  P.binary = function (minbp) {
    var left = this.unary();
    for (;;) {
      var t = this.peek(), op = t.k === 'op' ? t.v : t.k === 'id' && (t.v === 'instanceof' || t.v === 'is' || t.v === 'as') ? t.v : null;
      if (op === '>' && this.isOp('>', 1) && !this.peek(1).sp) { op = null; }
      if (!op || !BP[op] || BP[op] < minbp) break;
      this.p++;
      if (op === 'instanceof' || op === 'is' || op === 'as') {
        var neg = false;
        if (op === 'is' && this.isOp('!')) { this.p++; neg = true; }
        if (op === 'is' && this.isId('not')) { this.p++; neg = true; }
        var ty = this.type();
        var bind = null;
        if ((this.J || this.CS) && this.isId() && !BP[this.peek().v]) bind = this.next().v;
        left = { n: op === 'as' ? 'cast' : 'is', e: left, type: ty, neg: neg, bind: bind };
        continue;
      }
      var right = this.binary(BP[op] + 1);
      left = { n: 'bin', op: op, a: left, b: right };
    }
    return left;
  };
  P.unary = function () {
    var t = this.peek();
    if (t.k === 'op' && (t.v === '-' || t.v === '+' || t.v === '!' || t.v === '~' || t.v === '^')) {
      this.p++;
      var a = this.unary();
      if (t.v === '-' && a.n === 'num') return { n: 'num', v: -a.v, f: a.f };
      return t.v === '+' ? a : { n: 'un', op: t.v === '^' ? '~' : t.v, a: a };
    }
    if (t.k === 'op' && (t.v === '++' || t.v === '--')) { this.p++; return { n: 'pre', op: t.v, a: this.unary() }; }
    if (t.k === 'op' && t.v === '&' && this.GO) { this.p++; return { n: 'addr', a: this.unary() }; }
    if (t.k === 'op' && t.v === '*' && this.GO) { this.p++; return this.unary(); }
    if (t.k === 'op' && t.v === '<-') this.fail("Channels aren't in the learning version of Go.");
    if (t.k === 'id' && t.v === 'await') { this.p++; return this.unary(); }
    // casts: (int) x   (double) total / count
    if (t.k === 'op' && t.v === '(' && (this.J || this.CS) && this.isId(undefined, 1) && (PRIM[this.peek(1).v] || /^[A-Z]/.test(this.peek(1).v)) && this.isOp(')', 2)) {
      var nx = this.peek(3);
      if (PRIM[this.peek(1).v] || nx.k === 'id' || nx.k === 'num' || nx.k === 'str' || nx.k === 'op' && nx.v === '(') {
        this.p++; var cty = this.next().v; this.p++;
        return { n: 'cast', type: cty, e: this.unary() };
      }
    }
    return this.postfix(this.primary());
  };
  P.args = function (close) {
    var out = [];
    while (!this.isOp(close)) {
      if (this.isId() && this.isOp(':', 1) && (this.D || this.CS)) { var nm = this.next().v; this.p++; out.push({ n: 'named', name: nm, e: this.expr() }); }
      else if ((this.isId('out') || this.isId('ref')) && this.CS) { this.p++; if (this.isId('var') || this.isId('int') || this.isId('string') || this.isId('double')) this.p++; out.push({ n: 'out', e: this.primary() }); }
      else out.push(this.expr());
      if (this.GO && this.isOp('...')) { this.p++; out[out.length - 1] = { n: 'spread', e: out[out.length - 1] }; }
      if (this.isOp(',')) this.p++; else if (!this.isOp(close)) this.fail('Separate things in brackets with commas.');
    }
    this.p++;
    return out;
  };
  P.postfix = function (e) {
    for (;;) {
      var t = this.peek();
      if (t.k !== 'op') return e;
      if (t.v === '(') { this.p++; e = { n: 'call', f: e, args: this.args(')') }; continue; }
      if (t.v === '[') {
        this.p++;
        if (this.GO && (this.isOp(':'))) { this.p++; var hi0 = this.isOp(']') ? null : this.expr(); this.expect(']'); e = { n: 'slice', o: e, lo: null, hi: hi0 }; continue; }
        var ix = this.expr();
        if (this.GO && this.isOp(':')) { this.p++; var hi = this.isOp(']') ? null : this.expr(); this.expect(']'); e = { n: 'slice', o: e, lo: ix, hi: hi }; continue; }
        this.expect(']'); e = { n: 'index', o: e, i: ix }; continue;
      }
      if (t.v === '.' || t.v === '?.') {
        this.p++;
        if (this.GO && this.isOp('(')) { this.p++; this.type(); this.expect(')'); continue; }
        var name = this.ident('Expected a name after the dot.');
        e = { n: 'member', o: e, name: name, opt: t.v === '?.' }; continue;
      }
      if (t.v === '::' && this.J) { this.p++; var mr = this.isId('new') ? (this.p++, 'new') : this.ident(); e = { n: 'mref', o: e, name: mr }; continue; }
      if ((t.v === '++' || t.v === '--') && !this.GO) { this.p++; e = { n: 'post', op: t.v, a: e }; continue; }
      if (t.v === '!' && (this.D || this.CS) && !(this.peek(1).k === 'id' || this.peek(1).k === 'num' || this.peek(1).k === 'op' && this.peek(1).v === '(')) { this.p++; continue; }
      if (t.v === '{' && this.GO && !this.noBrace && (e.n === 'id' && /^[A-Z]/.test(e.name) || e.n === 'gotype')) { e = this.goComposite(e.n === 'id' ? e.name : e.type); continue; }
      return e;
    }
  };
  P.goComposite = function (type) {
    this.expect('{');
    var items = [], keyed = false;
    var nb = this.noBrace; this.noBrace = 0;
    while (!this.isOp('}')) {
      if (this.isOp(';')) { this.p++; continue; }
      var v = this.isOp('{') ? this.goComposite(/^\[\]/.test(type) ? type.slice(2) : /^map\[/.test(type) ? goMapVal(type) : '') : this.expr();
      if (this.isOp(':')) { this.p++; keyed = true; var val = this.isOp('{') ? this.goComposite(/^map\[/.test(type) ? goMapVal(type) : '') : this.expr(); items.push({ k: v, v: val }); }
      else items.push({ v: v });
      if (this.isOp(',')) this.p++;
      while (this.isOp(';')) this.p++;
    }
    this.p++;
    this.noBrace = nb;
    return { n: 'composite', type: type, items: items, keyed: keyed };
  };
  P.lambdaAhead = function () {
    // ( ... ) followed by -> or => (or { in Dart)
    var k = this.p, d = 0;
    for (; k < this.t.length; k++) { var t = this.t[k]; if (t.k === 'op' && t.v === '(') d++; else if (t.k === 'op' && t.v === ')') { d--; if (!d) break; } else if (t.k === 'eof') return false; }
    var a = this.t[k + 1];
    return a && a.k === 'op' && (a.v === '->' || a.v === '=>' || (this.D && a.v === '{'));
  };
  P.lambdaParams = function () {
    this.expect('(');
    var ps = [];
    while (!this.isOp(')')) {
      var group = [];
      while (!this.isOp(',') && !this.isOp(')')) group.push(this.next());
      var ids = group.filter(function (t) { return t.k === 'id'; });
      if (ids.length) ps.push(ids[ids.length - 1].v);
      if (this.isOp(',')) this.p++;
    }
    this.p++;
    return ps;
  };
  P.lambdaBody = function () {
    if (this.isOp('->') || this.isOp('=>')) { this.p++; return this.isOp('{') ? this.block() : this.expr(); }
    return this.block();
  };
  P.primary = function () {
    var t = this.peek(), self = this;
    if (t.k === 'num') { this.p++; return { n: 'num', v: t.v, f: t.f, rune: t.rune }; }
    if (t.k === 'char') { this.p++; return { n: 'char', v: t.v }; }
    if (t.k === 'str' || t.k === 'istr') {
      this.p++;
      var parts = t.k === 'str' ? [t.v] : t.parts;
      // Dart / C#: "a" "b" next to each other
      while (this.D && (this.peek().k === 'str' || this.peek().k === 'istr')) { var u = this.next(); parts = parts.concat(u.k === 'str' ? [u.v] : u.parts); }
      if (parts.length === 1 && typeof parts[0] === 'string') return { n: 'str', v: parts[0] };
      return { n: 'istr', parts: parts.map(function (x) {
        if (typeof x === 'string') return x;
        var sub = new Parser(lex(x.src, self.lang), self.lang);
        return { e: sub.expr(), fmt: x.fmt };
      }) };
    }
    if (t.k === 'op') {
      switch (t.v) {
        case '(':
          if ((this.J || this.CS || this.D) && this.lambdaAhead()) { var ps = this.lambdaParams(); return { n: 'lambda', params: ps, body: this.lambdaBody() }; }
          this.p++; var e = this.expr();
          if (this.CS && this.isOp(',')) { var items = [e]; while (this.isOp(',')) { this.p++; items.push(this.expr()); } this.expect(')'); return { n: 'arr', items: items, tuple: true }; }
          this.expect(')', 'A ( is missing its ).');
          return { n: 'paren', e: e };
        case '[':
          if (this.GO) { var gt = this.goType(); return { n: 'gotype', type: gt }; }
          this.p++;
          var it = [];
          while (!this.isOp(']')) {
            if (this.isOp('...')) { this.p++; it.push({ n: 'spread', e: this.expr() }); }
            else if (this.D && this.isId('for')) this.fail("Collection for isn't in the learning version.");
            else it.push(this.expr());
            if (this.isOp(',')) this.p++; else if (!this.isOp(']')) this.fail('Separate the items with commas.');
          }
          this.p++;
          return { n: 'arr', items: it, list: true };
        case '{':
          if (this.D) {
            this.p++;
            var ents = [], isSet = false;
            while (!this.isOp('}')) {
              var k = this.expr();
              if (this.isOp(':')) { this.p++; ents.push({ k: k, v: this.expr() }); } else { isSet = true; ents.push({ v: k }); }
              if (this.isOp(',')) this.p++;
            }
            this.p++;
            return isSet ? { n: 'arr', items: ents.map(function (x) { return x.v; }), set: true } : { n: 'map', entries: ents };
          }
          if (this.CS || this.J) return this.arrayInit(null);
          break;
        case '<':
          if (this.D) { this.p++; var tt = this.type(); if (this.isOp(',')) { this.p++; this.type(); } this.expect('>'); return this.primary(); }
          break;
        case '@': if (this.CS) { this.p++; return this.primary(); } break;
        case '_': break;
      }
    }
    if (t.k === 'id') {
      switch (t.v) {
        case 'true': case 'false': this.p++; return { n: 'bool', v: t.v === 'true' };
        case 'null': case 'nil': this.p++; return { n: 'null' };
        case 'this': this.p++; return { n: 'this' };
        case 'super': case 'base': this.p++; return { n: 'super' };
        case 'new': return this.newExpr();
        case 'func':
          if (this.GO) { this.p++; var gps = this.goParams(); this.goResults(); return { n: 'lambda', params: gps.map(function (p) { return p.name; }), body: this.block() }; }
          break;
        case 'map':
          if (this.GO && this.isOp('[', 1)) { var mt = this.goType(); return { n: 'gotype', type: mt }; }
          break;
        case 'switch':
          if (this.J || this.CS || this.D) {
            var sw = this.switchExprOrStmt();
            return sw;
          }
          break;
        case 'default': if (this.CS) { this.p++; if (this.isOp('(')) this.skipParens(); return { n: 'null' }; } break;
        case 'typeof': case 'nameof': if (this.CS) { this.p++; this.expect('('); var tn = this.ident(); this.expect(')'); return { n: 'str', v: tn }; } break;
        case 'const': if (this.D) { this.p++; return this.primary(); } break;
      }
      // Java: x -> ...   C#: x => ...
      if ((this.J && this.isOp('->', 1)) || ((this.CS || this.D) && this.isOp('=>', 1) && !this.D)) { var pn = this.next().v; return { n: 'lambda', params: [pn], body: this.lambdaBody() }; }
      this.p++;
      return { n: 'id', name: t.v, line: t.line };
    }
    if (t.k === 'eof' || t.k === 'op' && (t.v === ';' || t.v === '}' || t.v === ')')) this.fail('Something is missing here.');
    this.fail("'" + t.v + "' can't go here.");
  };
  P.switchExprOrStmt = function () {
    var line = this.line();
    var s = this.switchStmt();
    return { n: 'switchx', s: s, line: line };
  };
  P.newExpr = function () {
    this.p++;
    if (this.CS && this.isOp('(')) { this.p++; var a0 = this.args(')'); return { n: 'new', type: null, args: a0 }; }
    if (this.CS && this.isOp('[')) { this.p++; this.expect(']'); var ai = this.arrayInit(null); return ai; }
    var name = this.ident('new needs a type, like new Dog()');
    if (this.isOp('.')) { while (this.isOp('.')) { this.p++; name += '.' + this.ident(); } }
    var gen = '';
    if (this.isOp('<')) { var s = this.p, d = 0; do { if (this.isOp('<')) d++; else if (this.isOp('>')) d--; this.p++; } while (d > 0 && this.peek().k !== 'eof'); gen = this.t.slice(s, this.p).map(function (t) { return t.v; }).join(''); }
    if (this.isOp('[')) {
      // new int[5]   new int[] {1, 2}   new int[3][4]
      this.p++;
      if (this.isOp(']')) { this.p++; while (this.isOp('[')) { this.p++; this.expect(']'); } var arr = this.arrayInit(name + '[]'); return arr; }
      var dims = [this.expr()]; this.expect(']');
      while (this.isOp('[')) { this.p++; if (this.isOp(']')) { this.p++; continue; } dims.push(this.expr()); this.expect(']'); }
      return { n: 'newarr', etype: name, dims: dims };
    }
    var args = this.isOp('(') ? (this.p++, this.args(')')) : [];
    var init = null;
    if (this.isOp('{')) {
      // C#: new List<int> { 1, 2 }   new Dictionary<string, int> { ["a"] = 1, {"b", 2} }   new Dog { Name = "Rex" }
      this.p++;
      init = [];
      while (!this.isOp('}')) {
        if (this.isOp('[')) { this.p++; var k = this.expr(); this.expect(']'); this.expect('='); init.push({ k: k, v: this.expr() }); }
        else if (this.isOp('{')) { this.p++; var k2 = this.expr(); this.expect(','); var v2 = this.expr(); this.expect('}'); init.push({ k: k2, v: v2 }); }
        else if (this.isId() && this.isOp('=', 1)) { var f = this.next().v; this.p++; init.push({ field: f, v: this.expr() }); }
        else init.push({ v: this.expr() });
        if (this.isOp(',')) this.p++;
      }
      this.p++;
    }
    return { n: 'new', type: name, gen: gen, args: args, init: init };
  };
  function goMapVal(t) { var d = 0; for (var i = 4; i < t.length; i++) { if (t[i] === '[') d++; else if (t[i] === ']') { if (!d) return t.slice(i + 1); d--; } } return ''; }
  function goMapKey(t) { var d = 0; for (var i = 4; i < t.length; i++) { if (t[i] === '[') d++; else if (t[i] === ']') { if (!d) return t.slice(4, i); d--; } } return ''; }

  /* ---------------- Types (to keep whole-number maths whole) ---------------- */
  function norm(ty, lang) {
    if (!ty) return 'other';
    ty = String(ty).replace(/\?$/, '');
    if (/^(int|long|short|byte|Integer|Long|Short|Byte|uint|ulong|sbyte|ushort|int8|int16|int32|int64|uint8|uint16|uint32|uint64|uintptr|rune)$/.test(ty)) return 'int';
    if (/^(double|float|decimal|Double|Float|float64|float32|num)$/.test(ty)) return ty === 'num' ? 'other' : 'double';
    if (/^(String|string)$/.test(ty)) return 'string';
    if (/^(boolean|bool|Boolean)$/.test(ty)) return 'bool';
    if (/^(char|Character)$/.test(ty)) return lang === 'go' ? 'int' : 'char';
    if (/\[\]$/.test(ty)) return 'arr<' + norm(ty.slice(0, -2), lang) + '>';
    if (/^\[\d*\]/.test(ty)) return 'arr<' + norm(ty.replace(/^\[\d*\]/, ''), lang) + '>';
    var m = /^(List|ArrayList|LinkedList|IList|IEnumerable|Iterable|Set|HashSet|ISet|Queue|Stack|Collection)<(.*)>$/.exec(ty);
    if (m) return 'list<' + norm(m[2], lang) + '>';
    m = /^(Map|HashMap|TreeMap|LinkedHashMap|Dictionary|IDictionary|SortedDictionary)<([^,]*),(.*)>$/.exec(ty);
    if (m) return 'map<' + norm(m[2], lang) + ',' + norm(m[3], lang) + '>';
    if (/^map\[/.test(ty)) return 'map<' + norm(goMapKey(ty), lang) + ',' + norm(goMapVal(ty), lang) + '>';
    return ty;
  }
  function elemOf(t) { var m = /^(arr|list)<(.*)>$/.exec(t || ''); return m ? m[2] : 'other'; }
  function mapVal(t) { var m = /^map<([^,]*),(.*)>$/.exec(t || ''); return m ? m[2] : 'other'; }
  var isNum = function (t) { return t === 'int' || t === 'double' || t === 'char'; };

  /* ---------------- Code generation ---------------- */
  var JS_RESERVED = {};
  ('arguments eval function let yield delete typeof void with in of await enum implements package protected interface private public static export import ' +
    'undefined NaN Infinity console prompt Math Array String Number Object JSON Map Set Error Date window self alert').split(' ').forEach(function (w) { JS_RESERVED[w] = 1; });
  function jsName(n) { return JS_RESERVED[n] ? n + '_' : n; }

  function Gen(lang, info) {
    this.lang = lang; this.GO = lang === 'go'; this.J = lang === 'java'; this.CS = lang === 'csharp'; this.D = lang === 'dart';
    this.info = info; this.scopes = []; this.tmp = 0; this.cls = null; this.fn = null;
  }
  var Gp = Gen.prototype;
  Gp.push = function () { this.scopes.push({}); };
  Gp.pop = function () { this.scopes.pop(); };
  Gp.declare = function (name, ty) { this.scopes[this.scopes.length - 1][name] = ty || 'other'; };
  Gp.lookup = function (name) { for (var i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i][name] !== undefined) return this.scopes[i][name]; return undefined; };
  Gp.isLocal = function (name) { return this.lookup(name) !== undefined; };
  Gp.fieldOf = function (name) {
    var c = this.cls;
    while (c) {
      if (c.fields[name]) return { cls: c, f: c.fields[name] };
      if (c.methods[name]) return { cls: c, m: c.methods[name] };
      c = c.sup ? this.info.classes[c.sup] : null;
    }
    return null;
  };

  // static type of an expression
  Gp.typeOf = function (e) {
    var self = this;
    if (!e) return 'other';
    switch (e.n) {
      case 'num': return e.f ? 'double' : 'int';
      case 'str': case 'istr': return 'string';
      case 'char': return 'char';
      case 'bool': return 'bool';
      case 'paren': return this.typeOf(e.e);
      case 'id': {
        var t = this.lookup(e.name);
        if (t !== undefined) return t;
        var f = this.fieldOf(e.name);
        if (f && f.f) return f.f.type;
        if (this.info.globals[e.name]) return this.info.globals[e.name];
        return 'other';
      }
      case 'cast': return norm(e.type, this.lang);
      case 'bin': {
        var a = this.typeOf(e.a), b = this.typeOf(e.b), op = e.op;
        if (op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=' || op === '&&' || op === '||') return 'bool';
        if (op === '+' && (a === 'string' || b === 'string')) return 'string';
        if (op === '~/') return 'int';
        if (op === '/' && this.D) return 'double';
        if (op === '??') return a;
        if (isNum(a) && isNum(b)) return a === 'double' || b === 'double' ? 'double' : 'int';
        if (op === '&' || op === '|' || op === '^') return a === 'bool' ? 'bool' : 'int';
        if (a === 'double' || b === 'double') return 'double';
        return 'other';
      }
      case 'un': return e.op === '!' ? 'bool' : this.typeOf(e.a);
      case 'pre': case 'post': return this.typeOf(e.a);
      case 'assign': return this.typeOf(e.target);
      case 'tern': { var ta = this.typeOf(e.a), tb = this.typeOf(e.b); return ta === tb ? ta : isNum(ta) && isNum(tb) ? 'double' : ta === 'other' ? tb : ta; }
      case 'index': { var to = this.typeOf(e.o); if (to === 'string') return this.GO ? 'int' : this.D ? 'string' : 'char'; if (/^map</.test(to)) return mapVal(to); return elemOf(to); }
      case 'slice': return this.typeOf(e.o);
      case 'arr': return e.items.length ? 'list<' + this.typeOf(e.items[0]) + '>' : 'list<other>';
      case 'newarr': return 'arr<' + norm(e.etype, this.lang) + '>';
      case 'new': return norm((e.type || '') + (e.gen || ''), this.lang);
      case 'composite': return norm(e.type, this.lang);
      case 'gotype': return norm(e.type, this.lang);
      case 'is': return 'bool';
      case 'member': {
        var ot = this.typeOf(e.o), nm = e.name;
        if (/^(length|Length|Count|size)$/.test(nm) && (ot === 'string' || /^(arr|list|map)</.test(ot))) return 'int';
        if (e.o.n === 'id' && !this.isLocal(e.o.name)) {
          var root = e.o.name;
          if (root === 'Math' && (nm === 'PI' || nm === 'E')) return 'double';
          if ((root === 'math') && /^(Pi|E|MaxInt|MinInt)/.test(nm)) return nm === 'Pi' || nm === 'E' ? 'double' : 'int';
          if (/^(Integer|int|Int32|Long|long)$/.test(root)) return 'int';
          if (this.info.classes[root]) { var sf = this.info.classes[root].fields[nm]; if (sf) return sf.type; }
          if (this.info.enums[root]) return root;
        }
        var cl = this.info.classes[ot];
        if (cl) { var fd = this.classField(cl, nm); if (fd) return fd.type; }
        if (/^(first|last)$/.test(nm) && /^(arr|list)</.test(ot)) return elemOf(ot);
        if (nm === 'Key' || nm === 'key') return /^map</.test(ot) ? 'other' : 'other';
        return 'other';
      }
      case 'call': return this.callType(e);
      case 'lambda': return 'func';
      case 'switchx': { var c0 = e.s.cases.find(function (c) { return c.value; }); return c0 ? this.typeOf(c0.value) : 'other'; }
    }
    return 'other';
  };
  Gp.classField = function (cl, nm) { while (cl) { if (cl.fields[nm]) return cl.fields[nm]; cl = cl.sup ? this.info.classes[cl.sup] : null; } return null; };
  Gp.classMethod = function (cl, nm) { while (cl) { if (cl.methods[nm]) return cl.methods[nm]; cl = cl.sup ? this.info.classes[cl.sup] : null; } return null; };
  Gp.callType = function (e) {
    var f = e.f;
    if (f.n === 'id') {
      var nm = f.name;
      if (!this.isLocal(nm)) {
        var fm = this.fieldOf(nm);
        if (fm && fm.m) return fm.m.ret;
        if (this.info.funcs[nm]) return this.info.funcs[nm].ret;
        if (this.GO) {
          if (/^(len|cap|int|int64|int32|rune|byte)$/.test(nm)) return 'int';
          if (/^(float64|float32)$/.test(nm)) return 'double';
          if (nm === 'string') return 'string';
          if (nm === 'append') return this.typeOf(e.args[0]);
          if (nm === 'make') return e.args[0] ? this.typeOf(e.args[0]) : 'other';
          if (nm === 'min' || nm === 'max') return this.typeOf(e.args[0]);
        }
        if (this.D && /^(int|double)$/.test(nm)) return nm;
      }
      return 'other';
    }
    if (f.n === 'member') {
      var o = f.o, nm2 = f.name, ot = this.typeOf(o);
      if (o.n === 'id' && !this.isLocal(o.name)) {
        var root = o.name;
        if (root === 'Math' || root === 'math') {
          if (/^(sqrt|pow|random|Sqrt|Pow|Floor|Ceil|Round|Sin|Cos|Tan|Log|Exp|Inf|Mod|Trunc|sin|cos|tan|log|exp|cbrt|hypot|log10|toRadians|toDegrees|Log10|Hypot|Cbrt|Atan|atan|atan2|Atan2|signum)$/.test(nm2)) return 'double';
          if (/^(floor|ceil)$/.test(nm2)) return this.CS ? 'double' : this.J ? 'double' : 'int';
          if (/^round$/.test(nm2)) return this.J ? 'int' : 'double';
          if (/^(abs|max|min|Abs|Max|Min|Clamp|clamp)$/.test(nm2)) { var ts = e.args.map(this.typeOf, this); return ts.some(function (t) { return t === 'double'; }) ? 'double' : ts.every(isNum) ? 'int' : 'other'; }
        }
        if (/^(Integer|Int32|int|Long|long)$/.test(root) && /^(parseInt|Parse|parse|valueOf|tryParse|parseLong)$/.test(nm2)) return 'int';
        if (/^(Double|double|float|Float)$/.test(root) && /^(parseDouble|Parse|parse|valueOf|tryParse)$/.test(nm2)) return 'double';
        if (root === 'Convert') return /ToInt/.test(nm2) ? 'int' : /ToDouble|ToDecimal|ToSingle/.test(nm2) ? 'double' : /ToString/.test(nm2) ? 'string' : /ToBoolean/.test(nm2) ? 'bool' : 'other';
        if (root === 'strconv') return nm2 === 'Itoa' || nm2 === 'FormatFloat' || nm2 === 'Quote' ? 'string' : nm2 === 'Atoi' ? 'int' : nm2 === 'ParseFloat' ? 'double' : 'other';
        if (root === 'strings') return /^(Contains|HasPrefix|HasSuffix|EqualFold|ContainsAny|ContainsRune)$/.test(nm2) ? 'bool' : /^(Index|Count|LastIndex|Compare|IndexRune)$/.test(nm2) ? 'int' : /^(Split|Fields)$/.test(nm2) ? 'list<string>' : 'string';
        if (root === 'fmt' && /^Sprint/.test(nm2)) return 'string';
        if (root === 'String' || root === 'string') return /^(valueOf|format|join|Join|Format|Concat|Empty)$/.test(nm2) ? 'string' : /^(IsNullOrEmpty|IsNullOrWhiteSpace)$/.test(nm2) ? 'bool' : 'other';
        if (root === 'Character' || root === 'char' || root === 'Char') return /^(is|Is)/.test(nm2) ? 'bool' : /^(to|To)(Upper|Lower)/.test(nm2) ? 'char' : /getNumericValue|GetNumericValue/.test(nm2) ? 'int' : 'other';
        if (root === 'Arrays' && nm2 === 'toString') return 'string';
        if (root === 'Console' && nm2 === 'ReadLine') return 'string';
        if (root === 'stdin' && nm2 === 'readLineSync') return 'string';
        if (this.info.classes[root]) { var sm = this.classMethod(this.info.classes[root], nm2); if (sm) return sm.ret; }
      }
      // methods on values
      if (/^(length|size|indexOf|lastIndexOf|IndexOf|LastIndexOf|compareTo|CompareTo|nextInt|Count|codeUnitAt|charCodeAt|getNumericValue|hashCode|ordinal|nextLong|indexWhere)$/.test(nm2)) return 'int';
      if (/^(nextDouble|toDouble|average|Average)$/.test(nm2)) return 'double';
      if (/^(toString|ToString|toUpperCase|toLowerCase|ToUpper|ToLower|trim|Trim|strip|substring|Substring|replace|Replace|replaceAll|nextLine|next|join|repeat|concat|toStringAsFixed|padLeft|padRight|PadLeft|PadRight|ReadLine|ReadString|toUpper|TrimStart|TrimEnd|name|getKey_s|getMessage|Insert|Remove_s)$/.test(nm2) && !(/^(arr|list)</.test(ot) && /^(replace|Remove_s)$/.test(nm2))) return 'string';
      if (/^(equals|equalsIgnoreCase|contains|Contains|startsWith|endsWith|StartsWith|EndsWith|isEmpty|isBlank|containsKey|ContainsKey|containsValue|hasNext|hasNextLine|hasNextInt|nextBoolean|any|every|Any|All|Equals|matches|add_bool)$/.test(nm2)) return 'bool';
      if (/^(charAt)$/.test(nm2)) return 'char';
      if (nm2 === 'toInt' || nm2 === 'round' && this.D || nm2 === 'floor' && this.D || nm2 === 'ceil' && this.D || nm2 === 'truncate' || nm2 === 'abs' && ot === 'int') return 'int';
      if (/^(get|getOrDefault|remove|elementAt|ElementAt|First|Last|first|last)$/.test(nm2)) { if (/^map</.test(ot)) return mapVal(ot); if (/^(arr|list)</.test(ot)) return elemOf(ot); }
      if (/^(Sum|sum|Max|Min|max|min|reduce|Aggregate)$/.test(nm2) && /^(arr|list)</.test(ot)) return elemOf(ot);
      if (/^(split|Split|toCharArray|ToCharArray)$/.test(nm2)) return /toCharArray|ToCharArray/.test(nm2) ? 'arr<char>' : 'arr<string>';
      if (/^(toList|ToList|ToArray|where|Where|sublist|subList|OrderBy|OrderByDescending|Reverse|sorted|skip|take|Skip|Take|Distinct|toSet)$/.test(nm2)) return ot;
      var cl = this.info.classes[ot];
      if (cl) { var m = this.classMethod(cl, nm2); if (m) return m.ret; }
    }
    return 'other';
  };

  // where a value turns into text (println, "a" + x, $"{x}")
  Gp.str = function (e) {
    var t = this.typeOf(e), js = this.ex(e);
    if (t === 'string') return js;
    return '__str(' + js + ', ' + JSON.stringify(t) + ')';
  };

  Gp.program = function (items) {
    var self = this, out = [];
    this.push();
    var mainCls = null;
    // the class holding main() is flattened into plain functions
    items.forEach(function (it) {
      if (it.t === 'class' && it.members.some(function (m) { return m.t === 'method' && /^(main|Main)$/.test(m.name) && m.mods['static']; })) mainCls = it;
    });
    this.mainCls = mainCls ? mainCls.name : null;
    var topStmts = [];
    var classes = [], funcs = [], enums = [];
    items.forEach(function (it) {
      if (it === mainCls) {
        it.members.forEach(function (m) {
          if (m.t === 'method') funcs.push(m);
          else if (m.t === 'field' || m.t === 'fields') topStmts.push({ t: 'fielddecl', list: m.t === 'fields' ? m.list : [m], line: m.line });
          else if (m.t === 'class') classes.push(m);
          else if (m.t === 'enum') enums.push(m);
        });
      } else if (it.t === 'class') { classes.push(it); it.members.forEach(function (m) { if (m.t === 'class') classes.push(m); if (m.t === 'enum') enums.push(m); }); }
      else if (it.t === 'enum') enums.push(it);
      else if (it.t === 'method') funcs.push(it);
      else if (it.t === 'struct') classes.push({ t: 'class', name: it.name, go: true, fields: it.fields, members: [], line: it.line });
      else if (it.t === 'alias') {}
      else topStmts.push(it);
    });
    // Go methods with receivers attach to their struct
    funcs = funcs.filter(function (f) {
      if (f.recv) { var sn = f.recv.type.replace(/^\*/, ''); var c = classes.find(function (k) { return k.name === sn; }); if (!c) throw new PErr('There is no struct called ' + sn + '.', f.line); c.members.push(f); return false; }
      return true;
    });
    // gather what exists, so types and names can be looked up
    var info = this.info;
    enums.forEach(function (en) { info.enums[en.name] = en; });
    classes.forEach(function (c) {
      var ci = { name: c.name, sup: c.sup, fields: {}, methods: {}, statics: {}, node: c, go: c.go };
      (c.fields || []).forEach(function (f) { ci.fields[f.name] = { type: norm(f.type, self.lang), raw: f.type }; });
      c.members.forEach(function (m) {
        var list = m.t === 'fields' ? m.list : [m];
        list.forEach(function (x) {
          if (x.t === 'field') { ci.fields[x.name] = { type: norm(x.type, self.lang), raw: x.type, isStatic: !!(x.mods && (x.mods['static'] || x.mods['const'])) }; }
          if (x.t === 'getter') ci.fields[x.name] = { type: norm(x.type, self.lang), getter: true };
          if (x.t === 'method') ci.methods[x.name] = { ret: self.GO && x.rets && x.rets.length > 1 ? 'multi' : norm(x.type, self.lang), isStatic: !!(x.mods && x.mods['static']) && !x.recv };
          if (x.t === 'ctor') x.params.forEach(function (p) { if (p.thisField) {} });
        });
      });
      info.classes[c.name] = ci;
    });
    funcs.forEach(function (f) { info.funcs[f.name] = { ret: self.GO && f.rets && f.rets.length > 1 ? 'multi' : norm(f.type, self.lang), node: f }; });
    // globals (top-level declarations)
    topStmts.forEach(function (s) {
      if (s.t === 'fielddecl') s.list.forEach(function (f) { info.globals[f.name] = f.type === 'var' && f.init ? self.typeOf(f.init) : norm(f.type, self.lang); });
      if (s.t === 'vardecl' && !s.go) s.names.forEach(function (x) { info.globals[x.name] = /^(var|final|const|dynamic)$/.test(s.type) ? (x.init ? self.typeOf(x.init) : 'other') : norm(s.type, self.lang); });
      if (s.t === 'vardecl' && s.go) s.names.forEach(function (nm, i) { info.globals[nm] = s.type ? norm(s.type, self.lang) : s.inits && s.inits[i] ? self.typeOf(s.inits[i]) : 'other'; });
      if (s.t === 'seq') s.body.forEach(function (v) { if (v.t === 'vardecl' && v.go) v.names.forEach(function (nm, i) { info.globals[nm] = v.type ? norm(v.type, self.lang) : v.inits && v.inits[i] ? self.typeOf(v.inits[i]) : 'other'; }); });
    });
    // parents before children
    var ordered = [], seen = {};
    var visit = function (c) { if (seen[c.name]) return; seen[c.name] = 1; var par = classes.find(function (k) { return k.name === c.sup; }); if (par) visit(par); ordered.push(c); };
    classes.forEach(visit);
    classes = ordered;

    enums.forEach(function (en) { out.push(self.enumDecl(en)); });
    classes.forEach(function (c) { out.push(self.classDecl(c)); });
    funcs.forEach(function (f) { out.push(self.func(f, 0)); });
    var body = topStmts.map(function (s) {
      if (s.t === 'fielddecl') return s.list.map(function (f) {
        var ty = f.type === 'var' && f.init ? self.typeOf(f.init) : norm(f.type, self.lang);
        info.globals[f.name] = ty; self.declare(f.name, ty);
        return '__L(' + (f.line || 0) + '); var ' + jsName(f.name) + ' = ' + (f.init ? self.exInit(f.init, ty) : self.zero(ty, f.type)) + ';\n';
      }).join('');
      return self.stmt(s, 0);
    }).join('');
    var mainCall = '';
    var mainF = funcs.find(function (f) { return /^(main|Main)$/.test(f.name); });
    if (mainF) mainCall = '__L(' + mainF.line + '); ' + jsName(mainF.name) + '(' + (mainF.params.length ? '[]' : '') + ');\n';
    else if (!topStmts.length && !this.CS) throw new PErr(this.J ? 'Java needs  public static void main(String[] args)  to start.' : this.GO ? 'Go needs  func main() { ... }  to start.' : this.D ? 'Dart needs  void main() { ... }  to start.' : 'Your program needs a Main method or some code at the top.');
    this.pop();
    return out.join('') + body + mainCall;
  };
  Gp.zero = function (ty, raw) {
    var t = ty || 'other';
    if (t === 'int' || t === 'double' || t === 'char' && this.GO) return '0';
    if (t === 'bool') return 'false';
    if (t === 'string' && this.GO) return '""';
    if (t === 'char') return '"\\0"';
    if (this.GO && /^map</.test(t)) return 'null';
    if (this.GO && /^(arr|list)</.test(t)) { var m = /^\[(\d+)\](.*)$/.exec(raw || ''); if (m) return '__newarr([' + m[1] + '], ' + this.zero(norm(m[2], this.lang), m[2]) + ')'; return 'null'; }
    if (this.GO && this.info.classes[raw]) return 'new ' + jsName(raw) + '({})';
    return 'null';
  };
  Gp.exInit = function (e, ty) {
    // an int-typed variable that gets a double: Java won't allow it, but keep it whole like C would after a cast
    var js = this.ex(e);
    if (e.n === 'arr' && e.javaArr) return js;
    if (/^map</.test(ty) && e.n === 'map') return js;
    return js;
  };
  Gp.enumDecl = function (en) {
    var self = this;
    return 'const ' + jsName(en.name) + ' = __enum(' + JSON.stringify(en.name) + ', ' + JSON.stringify(en.vals) + ');\n';
  };
  Gp.classDecl = function (c) {
    var self = this, ci = this.info.classes[c.name];
    var prevCls = this.cls; this.cls = ci;
    var out = 'class ' + jsName(c.name) + (c.sup && this.info.classes[c.sup] ? ' extends ' + jsName(c.sup) : c.sup && /Exception|Error/.test(c.sup) ? ' extends __Exc' : '') + ' {\n';
    var hasSup = c.sup && (this.info.classes[c.sup] || /Exception|Error/.test(c.sup));
    if (c.go) {
      var fl = c.fields.map(function (f) { return f.name; });
      out += '  constructor(o) { super_(); }\n'.replace('super_(); ', '');
      out = 'class ' + jsName(c.name) + ' {\n  constructor(o) {\n' + c.fields.map(function (f) {
        return '    this.' + f.name + ' = o && ' + JSON.stringify(f.name) + ' in o ? o.' + f.name + ' : ' + self.zero(norm(f.type, self.lang), f.type) + ';\n';
      }).join('') + '  }\n';
      out += '  static __fields() { return ' + JSON.stringify(fl) + '; }\n';
      c.members.forEach(function (m) { out += self.method(m, c, 1); });
      out += '}\n';
      this.cls = prevCls;
      return out;
    }
    var fields = [], statics = [];
    c.members.forEach(function (m) {
      var list = m.t === 'fields' ? m.list : m.t === 'field' ? [m] : [];
      list.forEach(function (f) { if (f.mods && (f.mods['static'] || f.mods['const'])) statics.push(f); else fields.push(f); });
    });
    var ctors = c.members.filter(function (m) { return m.t === 'ctor'; });
    // fields are set up before the constructor body runs
    var initFields = function () {
      return fields.map(function (f) { var ty = norm(f.type, self.lang); self.push(); var v = f.init ? self.ex(f.init) : self.zero(ty, f.type); self.pop(); return '    this.' + jsName(f.name) + ' = ' + v + ';\n'; }).join('');
    };
    var userSup = c.sup && this.info.classes[c.sup];
    out += '  constructor(...__a) {\n';
    if (userSup) out += '    super(__SUP);\n'; else if (hasSup) out += '    super();\n';
    out += initFields();
    out += '    if (__a[0] === __SUP) return;\n';
    if (ctors.length) {
      out += '    switch (__a.length) {\n';
      var byLen = {};
      ctors.forEach(function (k) { var req = k.params.filter(function (p) { return !p.def && !p.opt; }).length; for (var nArgs = req; nArgs <= k.params.length; nArgs++) if (!byLen[nArgs]) byLen[nArgs] = k; });
      Object.keys(byLen).forEach(function (len) {
        var k = byLen[len];
        out += '      case ' + len + ': {\n' + self.ctorBody(k, c) + '        break; }\n';
      });
      out += '      default: throw __err(' + JSON.stringify(self.J ? 'error: no constructor of ' + c.name + ' takes ' : self.CS ? "error CS1729: '" + c.name + "' does not have a constructor that takes " : 'Error: ' + c.name + ' takes a different number of arguments than ') + ' + __a.length + ' + JSON.stringify(self.J ? ' arguments' : ' arguments') + ');\n';
      out += '    }\n';
    }
    out += '  }\n';
    statics.forEach(function (f) { self.push(); out += '  static ' + jsName(f.name) + ' = ' + (f.init ? self.ex(f.init) : self.zero(norm(f.type, self.lang), f.type)) + ';\n'; self.pop(); });
    c.members.forEach(function (m) {
      if (m.t === 'method') out += self.method(m, c, 1);
      if (m.t === 'getter') { self.push(); self.fn = { ret: norm(m.type, self.lang) }; out += '  get ' + jsName(m.name) + '() {\n' + self.blockBody(m.body, 2) + '  }\n'; self.pop(); }
    });
    out += '}\n';
    this.cls = prevCls;
    return out;
  };
  Gp.ctorBody = function (k, c) {
    var self = this;
    this.push();
    var prevFn = this.fn; this.fn = { ret: 'void', ctor: true };
    var out = '';
    k.params.forEach(function (p, i) {
      if (p.thisField) out += '        this.' + jsName(p.name) + ' = __a[' + i + '] !== undefined ? __a[' + i + '] : ' + (p.def ? self.ex(p.def) : 'this.' + jsName(p.name)) + ';\n';
      else { self.declare(p.name, norm(p.type, self.lang)); out += '        let ' + jsName(p.name) + ' = __a[' + i + ']' + (p.def ? ' !== undefined ? __a[' + i + '] : ' + self.ex(p.def) : '') + ';\n'; }
    });
    if (k.init) k.init.forEach(function (x) { out += '        this.' + jsName(x.name) + ' = ' + self.ex(x.e) + ';\n'; });
    var body = k.body.body.slice();
    var supCall = k.sup;
    if (!supCall && body.length && body[0].t === 'expr' && body[0].e.n === 'call' && body[0].e.f.n === 'super') { supCall = { who: 'super', args: body[0].e.args }; body.shift(); }
    if (!supCall && body.length && body[0].t === 'expr' && body[0].e.n === 'call' && body[0].e.f.n === 'this') { supCall = { who: 'this', args: body[0].e.args }; body.shift(); }
    if (supCall && supCall.who === 'this') out += '        Object.assign(this, new ' + jsName(c.name) + '(' + supCall.args.map(function (a) { return self.ex(a); }).join(', ') + '));\n';
    else if (supCall && this.info.classes[c.sup]) {
      // run the parent's constructor with these arguments, then keep what it set up
      out += '        Object.assign(this, new ' + jsName(c.sup) + '(' + supCall.args.map(function (a) { return self.ex(a); }).join(', ') + '));\n';
    } else if (supCall) {
      out += '        this.message = ' + (supCall.args[0] ? '__str(' + self.ex(supCall.args[0]) + ')' : '""') + ';\n';
    }
    out += this.stmts(body, 4);
    this.fn = prevFn;
    this.pop();
    return out;
  };
  Gp.method = function (m, c, d) {
    var I = new Array(d + 1).join('  '), self = this;
    if (!m.body) return '';
    this.push();
    var prevFn = this.fn; this.fn = { ret: this.GO && m.rets && m.rets.length > 1 ? 'multi' : norm(m.type, this.lang), node: m };
    var head = (m.mods && m.mods['static'] && !m.recv ? 'static ' : '') + jsName(m.name) + '(' + this.paramList(m.params) + ') {\n';
    var pre = '';
    if (m.recv) { this.declare(m.recv.name, m.recv.type.replace(/^\*/, '')); pre = I + '  const ' + jsName(m.recv.name) + ' = this;\n'; }
    var named = this.goNamedResults(m, I);
    var body = this.blockBody(m.body, d + 1);
    this.fn = prevFn;
    this.pop();
    return I + head + pre + named.decl + I + '  __depth(1); try {\n' + body + named.ret + I + '  } finally { __depth(-1); }\n' + I + '}\n';
  };
  Gp.goNamedResults = function (m, I) {
    if (!this.GO || !m.rets || !m.rets.some(function (r) { return r.name; })) return { decl: '', ret: '' };
    var self = this;
    this.fn.named = m.rets.map(function (r) { return r.name; });
    var decl = I + '  let ' + m.rets.map(function (r) { self.declare(r.name, norm(r.type, self.lang)); return jsName(r.name) + ' = ' + self.zero(norm(r.type, self.lang), r.type); }).join(', ') + ';\n';
    var ret = I + '    return ' + (m.rets.length > 1 ? '__multi([' + m.rets.map(function (r) { return jsName(r.name); }).join(', ') + '])' : jsName(m.rets[0].name)) + ';\n';
    return { decl: decl, ret: ret };
  };
  Gp.paramList = function (ps) {
    var self = this;
    var named = ps.filter(function (p) { return p.named; });
    var list = ps.filter(function (p) { return !p.named; }).map(function (p) {
      self.declare(p.name, norm(p.type, self.lang));
      if (p.variadic) return '...' + jsName(p.name);
      return jsName(p.name) + (p.def ? ' = ' + self.ex(p.def) : p.opt ? ' = null' : '');
    });
    if (named.length) {
      list.push('{' + named.map(function (p) { self.declare(p.name, norm(p.type, self.lang)); return jsName(p.name) + (p.def ? ' = ' + self.ex(p.def) : ' = null'); }).join(', ') + '} = {}');
    }
    return list.join(', ');
  };
  Gp.func = function (f, d) {
    var I = new Array(d + 1).join('  '), self = this;
    if (!f.body) return '';
    this.push();
    var prevFn = this.fn; this.fn = { ret: this.GO && f.rets && f.rets.length > 1 ? 'multi' : norm(f.type, this.lang), node: f };
    var ps = this.paramList(f.params);
    var named = this.goNamedResults(f, I);
    var body = this.blockBody(f.body, d + 1);
    this.fn = prevFn;
    this.pop();
    return I + 'function ' + jsName(f.name) + '(' + ps + ') {\n' + named.decl + I + '  __depth(1); try {\n' + body + named.ret + I + '  } finally { __depth(-1); }\n' + I + '}\n';
  };
  Gp.blockBody = function (b, d) { this.push(); var s = this.stmts(b.t === 'block' ? b.body : [b], d + 1); this.pop(); return s; };
  Gp.stmts = function (list, d) {
    var self = this;
    // hoist local functions (Dart / C#) so they can be used before they appear
    var fns = list.filter(function (s) { return s.t === 'method'; });
    fns.forEach(function (f) { self.info.funcs[f.name] = { ret: norm(f.type, self.lang), node: f, local: true }; });
    return fns.map(function (f) { return self.func(f, d); }).join('') + list.filter(function (s) { return s.t !== 'method'; }).map(function (s) { return self.stmt(s, d); }).join('');
  };
  Gp.stmt = function (s, d) {
    var I = new Array(d + 1).join('  '), self = this, L = s.line ? '__L(' + s.line + '); ' : '';
    switch (s.t) {
      case 'block': return I + '{\n' + this.blockBody(s, d) + I + '}\n';
      case 'seq': return s.body.map(function (x) { return self.stmt(x, d); }).join('');
      case 'expr': return I + L + this.exStmt(s.e) + ';\n';
      case 'exprs': return I + s.es.map(function (e) { return self.ex(e); }).join(', ') + ';\n';
      case 'vardecl': return I + L + this.vardecl(s) + '\n';
      case 'massign': {
        var r = '__r' + (this.tmp++);
        var rhs = s.es.length === 1 ? '__multiOf(' + this.ex(s.es[0]) + ', ' + s.targets.length + ')' : '[' + s.es.map(function (e) { return self.ex(e); }).join(', ') + ']';
        return I + L + '{ const ' + r + ' = ' + rhs + '; ' + s.targets.map(function (t, i) { if (t.n === 'id' && t.name === '_') return ''; return self.assignTo(t, r + '[' + i + ']') + '; '; }).join('') + '}\n';
      }
      case 'if': {
        var o = I + L + (s.init ? '{ ' + this.stmt(s.init, 0).trim() + ' ' : '') + 'if (' + this.cond(s.c) + ') ' + this.asBlock(s.a, d);
        if (s.b) o += ' else ' + (s.b.t === 'if' ? this.stmt(s.b, d).trim() : this.asBlock(s.b, d));
        return o + (s.init ? ' }' : '') + '\n';
      }
      case 'while': return I + L + 'while (' + (s.c.n === 'bool' ? 'true' : this.cond(s.c)) + ') ' + this.asBlock(s.body, d, true) + '\n';
      case 'dowhile': return I + L + 'do ' + this.asBlock(s.body, d, true) + ' while (' + this.cond(s.c) + ');\n';
      case 'for': {
        this.push();
        var init = s.init ? (s.init.t === 'vardecl' && !s.init.go ? 'let ' + this.vardecl(s.init).split(/;\s*/).filter(Boolean).map(function (x) { return x.replace(/^let /, ''); }).join(', ') : s.init.t === 'vardecl' ? this.vardecl(s.init).replace(/;$/, '') : s.init.t === 'exprs' ? s.init.es.map(function (e) { return self.ex(e); }).join(', ') : this.exStmt(s.init.e || s.init)) : '';
        if (s.init && s.init.t === 'vardecl' && s.init.go) init = init.replace(/;$/, '');
        var up = s.updateStmt ? this.stmt(s.updateStmt, 0).replace(/^\s*__L\(\d+\);\s*/, '').replace(/;\s*$/, '').replace(/^\{\s*|\s*\}$/g, '') : s.update.map(function (e) { return self.exStmt(e); }).join(', ');
        var o2 = I + L + 'for (' + init + '; ' + (s.c ? this.cond(s.c) : '') + '; ' + up + ') ' + this.asBlock(s.body, d, true) + '\n';
        this.pop();
        return o2;
      }
      case 'foreach': {
        this.push();
        var ct = this.typeOf(s.e);
        var et = s.type === 'var' ? (/^map</.test(ct) ? 'other' : elemOf(ct) !== 'other' ? elemOf(ct) : ct === 'string' ? (this.D ? 'string' : 'char') : 'other') : norm(s.type, this.lang);
        this.declare(s.name, et);
        var o3 = I + L + 'for (let ' + jsName(s.name) + ' of __iter(' + this.ex(s.e) + ')) ' + this.asBlock(s.body, d, true) + '\n';
        this.pop();
        return o3;
      }
      case 'range': {
        this.push();
        var rt = this.typeOf(s.e), names = s.lhs.map(function (x) { return x.n === 'id' ? x.name : null; });
        var kt = /^map</.test(rt) ? (/^map<([^,]*),/.exec(rt) || [])[1] || 'other' : 'int';
        var vt = /^map</.test(rt) ? mapVal(rt) : rt === 'string' ? 'int' : elemOf(rt);
        if (rt === 'int') vt = 'int';
        var vars = names.map(function (nm, i) { if (!nm || nm === '_') return '__x' + i; if (s.def) self.declare(nm, i === 0 ? kt : vt); return jsName(nm); });
        while (vars.length < 2) vars.push('__x' + vars.length);
        var head = s.def || !names.length ? 'const [' + vars.join(', ') + ']' : '[' + vars.join(', ') + ']';
        var o4 = I + L + 'for (' + head + ' of __range(' + this.ex(s.e) + ')) ' + this.asBlock(s.body, d, true) + '\n';
        this.pop();
        return o4;
      }
      case 'switch': return I + L + this.switchStmt(s, d) + '\n';
      case 'return': {
        if (this.fn && this.fn.named && !s.e && !s.es) return I + 'return ' + (this.fn.named.length > 1 ? '__multi([' + this.fn.named.map(jsName).join(', ') + '])' : jsName(this.fn.named[0])) + ';\n';
        if (s.es) return I + L + 'return __multi([' + s.es.map(function (e) { return self.ex(e); }).join(', ') + ']);\n';
        if (!s.e) return I + 'return;\n';
        var rv = this.ex(s.e);
        if (this.fn && this.fn.ret === 'int' && this.typeOf(s.e) === 'double' && this.GO) rv = 'Math.trunc(' + rv + ')';
        return I + L + 'return ' + rv + ';\n';
      }
      case 'break': return I + 'break;\n';
      case 'continue': return I + 'continue;\n';
      case 'fallthrough': return I + '/* fallthrough */\n';
      case 'throw': return I + L + 'throw ' + this.ex(s.e) + ';\n';
      case 'try': {
        var o5 = I + L + 'try ' + this.asBlock(s.body, d);
        if (s.catches.length) {
          var ev = '__e' + (this.tmp++);
          o5 += ' catch (' + ev + ') { ' + ev + ' = __wrapErr(' + ev + ');\n';
          s.catches.forEach(function (c, i) {
            self.push();
            if (c.name) self.declare(c.name, c.type || 'Exception');
            var test = c.type && !/^(Exception|Throwable|Error|Object|dynamic|RuntimeException|SystemException)$/.test(c.type) ? '__isExc(' + ev + ', ' + JSON.stringify(c.type) + ')' : 'true';
            o5 += I + '  ' + (i ? 'else ' : '') + 'if (' + test + ') {' + (c.name ? ' let ' + jsName(c.name) + ' = ' + ev + ';' : '') + '\n' + self.blockBody(c.body, d + 1) + I + '  }\n';
            self.pop();
          });
          o5 += I + '  else throw ' + ev + ';\n' + I + '}';
        }
        if (s.fin) o5 += ' finally ' + this.asBlock(s.fin, d);
        return o5 + '\n';
      }
      case 'class': return I + this.classDecl(s);
      case 'enum': return I + this.enumDecl(s);
      case 'method': return this.func(s, d);
      case 'fielddecl': return '';
    }
    throw new PErr("The learning version can't do this yet.", s.line);
  };
  Gp.asBlock = function (s, d, loop) {
    var inner = s.t === 'block' ? this.blockBody(s, d) : (this.push(), (function (self) { var r = self.stmt(s, d + 1); self.pop(); return r; })(this));
    return '{\n' + (loop ? new Array(d + 2).join('  ') + '__tick();\n' : '') + inner + new Array(d + 1).join('  ') + '}';
  };
  Gp.cond = function (e) {
    var js = this.ex(e), t = this.typeOf(e);
    if (t === 'bool') return js;
    if ((this.J || this.CS || this.GO || this.D) && (t === 'int' || t === 'double' || t === 'string')) throw new PErr(this.J ? 'error: incompatible types: ' + (t === 'string' ? 'String' : t) + ' cannot be converted to boolean. Use a comparison like  x > 0' : this.CS ? "error CS0029: Cannot implicitly convert type '" + t + "' to 'bool'. Use a comparison like  x > 0" : this.GO ? 'non-boolean condition in if statement. Use a comparison like  x > 0' : "A value of type '" + t + "' can't be used as a condition. Use a comparison like  x > 0", e.line);
    return '__bool(' + js + ')';
  };
  Gp.vardecl = function (s) {
    var self = this;
    if (s.go) {
      var ty = s.type ? norm(s.type, this.lang) : null;
      if (s.inits && s.inits.length === 1 && s.names.length > 1) {
        var r = '__r' + (this.tmp++);
        var rt = s.inits[0].n === 'index' && /^map</.test(this.typeOf(s.inits[0].o)) ? '__mget2(' + this.ex(s.inits[0].o) + ', ' + this.ex(s.inits[0].i) + ', ' + this.zero(mapVal(this.typeOf(s.inits[0].o))) + ')' : '__multiOf(' + this.ex(s.inits[0]) + ', ' + s.names.length + ')';
        var multiT = this.multiTypes(s.inits[0], s.names.length);
        var decl = s.names.map(function (n, i) { if (n === '_') return ''; var already = s.short && self.scopes[self.scopes.length - 1][n] !== undefined; if (!already) self.declare(n, multiT[i]); return (already ? '' : 'let ') + jsName(n) + ' = ' + r + '[' + i + '];'; }).join(' ');
        return 'const ' + r + ' = ' + rt + '; ' + decl;
      }
      return s.names.map(function (n, i) {
        var init = s.inits ? s.inits[i] : null;
        var t = ty || (init ? self.typeOf(init) : 'other');
        if (init && init.n === 'num' && ty === 'double') t = 'double';
        var already = s.short && self.scopes[self.scopes.length - 1][n] !== undefined;
        var v = init ? self.ex(init) : self.zero(t, s.type);
        if (n === '_') return v + ';';
        if (!already) self.declare(n, t);
        return (already ? '' : 'let ') + jsName(n) + ' = ' + v + ';';
      }).join(' ');
    }
    return s.names.map(function (x) {
      var t = s.type === 'var' || s.type === 'final' || s.type === 'const' || s.type === 'dynamic' ? (x.init ? self.typeOf(x.init) : 'other') : norm(s.type, self.lang);
      if (s.type === 'dynamic') t = 'other';
      var v;
      if (!x.init) v = self.D ? 'null' : self.zero(t, s.type) === 'null' && !self.GO ? 'undefined' : self.zero(t, s.type);
      else if (x.init.n === 'arr' && /^map</.test(t)) v = 'new Map()';
      else if (x.init.n === 'map' && /^(list|arr)</.test(t)) v = '[]';
      else v = self.ex(x.init);
      if (t === 'int' && x.init && self.typeOf(x.init) === 'double' && (self.J || self.CS)) throw new PErr(self.J ? 'error: incompatible types: possible lossy conversion from double to int. Use (int) to turn it into a whole number.' : "error CS0266: Cannot implicitly convert type 'double' to 'int'. Use (int) to turn it into a whole number.", s.line);
      if (t === 'int' && x.init && self.typeOf(x.init) === 'double' && self.D) throw new PErr("A value of type 'double' can't be assigned to a variable of type 'int'. Use .toInt() or ~/", s.line);
      if (t === 'string' && x.init && isNum(self.typeOf(x.init)) && (self.J || self.CS || self.D)) throw new PErr(self.J ? 'error: incompatible types: int cannot be converted to String' : self.CS ? "error CS0029: Cannot implicitly convert type 'int' to 'string'" : "A value of type 'int' can't be assigned to a variable of type 'String'.", s.line);
      self.declare(x.name, t);
      return 'let ' + jsName(x.name) + ' = ' + v + ';';
    }).join(' ');
  };
  Gp.multiTypes = function (e, n) {
    var out = [];
    if (e.n === 'call' && e.f.n === 'id' && this.info.funcs[e.f.name]) { var node = this.info.funcs[e.f.name].node; if (node && node.rets) return node.rets.map(function (r) { return norm(r.type, 'go'); }); }
    if (e.n === 'call' && e.f.n === 'member' && e.f.o.n === 'id' && e.f.o.name === 'strconv') return [e.f.name === 'Atoi' ? 'int' : e.f.name === 'ParseFloat' ? 'double' : 'other', 'other'];
    if (e.n === 'call' && e.f.n === 'member' && /ReadString/.test(e.f.name)) return ['string', 'other'];
    if (e.n === 'index') return [mapVal(this.typeOf(e.o)), 'bool'];
    for (var i = 0; i < n; i++) out.push('other');
    return out;
  };
  Gp.switchStmt = function (s, d) {
    var self = this, I = new Array(d + 1).join('  ');
    var sv = '__sw' + (this.tmp++);
    var subj = s.e ? this.ex(s.e) : 'true';
    var out = '{ const ' + sv + ' = ' + subj + ';\n' + I + 'switch (true) {\n';
    var arrowish = s.cases.some(function (c) { return c.arrow; }) || s.go;
    s.cases.forEach(function (c) {
      self.push();
      var test = c.def ? 'default' : 'case ' + c.vals.map(function (v) {
        if (!s.e) return '__bool(' + self.ex(v) + ')';
        if (v.n === 'id' && self.info.enums[self.typeOf(s.e)] && !self.isLocal(v.name)) return '__eq(' + sv + ', ' + jsName(self.typeOf(s.e)) + '.' + v.name + ')';
        return '__eq(' + sv + ', ' + self.ex(v) + ')';
      }).join(' || ') + (c.guard ? ' && ' + self.cond(c.guard) : '');
      var autoBreak = (arrowish || (self.D && c.body.length)) && !(c.body.length && c.body[c.body.length - 1].t === 'fallthrough');
      out += I + '  ' + test + ': {\n' + self.stmts(c.body, d + 2) + (autoBreak ? I + '    break;\n' : '') + I + '  }\n';
      self.pop();
    });
    return out + I + '} }';
  };

  // expression used as a statement (so x++ etc. don't need to give a value)
  Gp.exStmt = function (e) {
    if (e.n === 'post' || e.n === 'pre') return this.incdec(e, true);
    if (e.n === 'assign') return this.assign(e, true);
    return this.ex(e);
  };
  Gp.assignTo = function (t, v) {
    if (t.n === 'id') {
      if (!this.isLocal(t.name)) {
        var f = this.fieldOf(t.name);
        if (f && f.f) return (f.f.isStatic ? jsName(f.cls.name) : 'this') + '.' + jsName(t.name) + ' = ' + v;
      }
      return jsName(t.name) + ' = ' + v;
    }
    if (t.n === 'index') { var tt = this.typeOf(t.o); return '__setix(' + this.ex(t.o) + ', ' + this.ex(t.i) + ', ' + v + (/^map</.test(tt) ? '' : '') + ')'; }
    if (t.n === 'member') return this.memberBase(t) + '.' + jsName(t.name) + ' = ' + v;
    if (t.n === 'paren') return this.assignTo(t.e, v);
    throw new PErr("You can't assign to this.", t.line);
  };
  Gp.assign = function (e, stmt) {
    var t = e.target, op = e.op;
    var tt = this.typeOf(t), vt = this.typeOf(e.e);
    var v = this.ex(e.e);
    if (op !== '=') {
      var bop = op.slice(0, -1);
      v = this.binJs(bop, t, e.e);
      if (tt === 'int' && vt === 'double' && (this.J || this.CS)) v = 'Math.trunc(' + v + ')';
      if (tt === 'char') v = '__chr(' + v + ')';
    } else {
      if (tt === 'int' && vt === 'double' && this.J && t.n === 'id') throw new PErr('error: incompatible types: possible lossy conversion from double to int', e.line);
      if (this.GO && tt === 'double' && vt === 'int' && e.e.n !== 'num') throw new PErr('cannot use an int value as a float64 value. Use float64(x).', e.line);
    }
    if (op === '??=') v = '(' + this.ex(t) + ' ?? ' + this.ex(e.e) + ')';
    var js = this.assignTo(t, v);
    return stmt ? js : '(' + js + ')';
  };
  Gp.incdec = function (e, stmt) {
    var t = e.a, tt = this.typeOf(t), d = e.op === '++' ? 1 : -1;
    if (tt === 'char') return this.assignTo(t, '__chr(__ord(' + this.ex(t) + ') + ' + d + ')');
    if (t.n === 'id' && (this.isLocal(t.name) || !this.fieldOf(t.name))) return stmt ? jsName(t.name) + e.op : (e.n === 'pre' ? e.op + jsName(t.name) : jsName(t.name) + e.op);
    if (t.n === 'member') return this.memberBase(t) + '.' + jsName(t.name) + e.op;
    if (t.n === 'id') { var f = this.fieldOf(t.name); return (f.f.isStatic ? jsName(f.cls.name) : 'this') + '.' + jsName(t.name) + e.op; }
    if (t.n === 'index') {
      var o = this.ex(t.o), i = this.ex(t.i);
      if (stmt) return '__setix(' + o + ', ' + i + ', __ix(' + o + ', ' + i + ') + ' + d + ')';
      return '((__o, __i) => { const __v = __ix(__o, __i); __setix(__o, __i, __v + ' + d + '); return ' + (e.n === 'pre' ? '__v + ' + d : '__v') + '; })(' + o + ', ' + i + ')';
    }
    throw new PErr("You can't use " + e.op + ' here.', e.line);
  };
  Gp.binJs = function (op, a, b) {
    var ta = this.typeOf(a), tb = this.typeOf(b);
    var A = this.ex(a), B = this.ex(b);
    if (op === '+' && (ta === 'string' || tb === 'string')) return '(' + (ta === 'string' ? A : this.str(a)) + ' + ' + (tb === 'string' ? B : this.str(b)) + ')';
    if (ta === 'char' && tb !== 'string') A = '__ord(' + A + ')';
    if (tb === 'char' && ta !== 'string') B = '__ord(' + B + ')';
    var bothInt = (ta === 'int' || ta === 'char') && (tb === 'int' || tb === 'char');
    switch (op) {
      case '/': if (this.D) return '(' + A + ' / ' + B + ')'; return bothInt ? '__idiv(' + A + ', ' + B + ')' : '__fdiv(' + A + ', ' + B + ')';
      case '~/': return '__idiv(' + A + ', ' + B + ')';
      case '%': return bothInt ? '__imod(' + A + ', ' + B + ')' : '(' + A + ' % ' + B + ')';
      case '==': return '__eq(' + A + ', ' + B + ')';
      case '!=': return '!__eq(' + A + ', ' + B + ')';
      case '&&': return '(' + A + ' && ' + B + ')';
      case '||': return '(' + A + ' || ' + B + ')';
      case '??': return '(' + A + ' ?? ' + B + ')';
      case '&^': return '(' + A + ' & ~' + B + ')';
      case '+': if (ta === 'other' || tb === 'other') return '__add(' + A + ', ' + B + ')'; return '(' + A + ' + ' + B + ')';
      case '*': if (this.D && ta === 'string') return '__rep(' + A + ', ' + B + ')'; return bothInt ? '__imul(' + A + ', ' + B + ')' : '(' + A + ' * ' + B + ')';
      case '-': return bothInt ? '__wrap(' + A + ' - ' + B + ')' : '(' + A + ' - ' + B + ')';
    }
    return '(' + A + ' ' + op + ' ' + B + ')';
  };
  Gp.memberBase = function (e) {
    var o = e.o;
    if (o.n === 'this') return 'this';
    if (o.n === 'super') return 'super';
    return this.ex(o);
  };
  Gp.ex = function (e) {
    var self = this;
    switch (e.n) {
      case 'num': return String(e.v);
      case 'str': return JSON.stringify(e.v);
      case 'char': return JSON.stringify(e.v);
      case 'bool': return String(e.v);
      case 'null': return 'null';
      case 'paren': return '(' + this.ex(e.e) + ')';
      case 'this': return 'this';
      case 'super': return 'super';
      case 'istr': return '(' + ['""'].concat(e.parts.filter(function (p) { return p !== ''; }).map(function (p) {
        if (typeof p === 'string') return JSON.stringify(p);
        if (p.fmt) return '__fmtspec(' + self.ex(p.e) + ', ' + JSON.stringify(p.fmt) + ', ' + JSON.stringify(self.typeOf(p.e)) + ')';
        return self.str(p.e);
      })).join(' + ') + ')';
      case 'id': {
        var nm = e.name;
        if (this.isLocal(nm)) return jsName(nm);
        var f = this.fieldOf(nm);
        if (f) {
          if (f.f) return (f.f.isStatic ? jsName(f.cls.name) : 'this') + '.' + jsName(nm);
          if (f.m) return f.m.isStatic ? jsName(f.cls.name) + '.' + jsName(nm) : 'this.' + jsName(nm) + '.bind(this)';
        }
        if (this.info.globals[nm] !== undefined || this.info.funcs[nm] || this.info.classes[nm] || this.info.enums[nm]) return jsName(nm);
        if (this.GO && nm === 'iota') return '0';
        if (BUILTIN_IDS[this.lang] && BUILTIN_IDS[this.lang][nm]) return '__B.' + nm;
        return jsName(nm);
      }
      case 'un': {
        if (e.op === '!') return '!' + this.ex(e.a);
        if (e.op === '-') return '(-' + this.ex(e.a) + ')';
        return '(' + e.op + this.ex(e.a) + ')';
      }
      case 'pre': case 'post': return this.incdec(e, false);
      case 'assign': return this.assign(e, false);
      case 'bin': return this.binJs(e.op, e.a, e.b);
      case 'tern': return '(' + this.cond(e.c) + ' ? ' + this.ex(e.a) + ' : ' + this.ex(e.b) + ')';
      case 'cast': {
        var t = norm(e.type, this.lang), v = this.ex(e.e), from = this.typeOf(e.e);
        if (t === 'int') return from === 'char' ? '__ord(' + v + ')' : 'Math.trunc(' + v + ')';
        if (t === 'double') return from === 'char' ? '__ord(' + v + ')' : '(+' + v + ')';
        if (t === 'char') return '__chr(' + v + ')';
        if (t === 'string') return '__str(' + v + ')';
        return v;
      }
      case 'is': return (e.neg ? '!' : '') + '__is(' + this.ex(e.e) + ', ' + JSON.stringify(e.type) + ')';
      case 'arr': {
        if (e.set) return '__set([' + e.items.map(function (x) { return self.ex(x); }).join(', ') + '])';
        var items = '[' + e.items.map(function (x) { return x.n === 'spread' ? '...__iter(' + self.ex(x.e) + ')' : self.ex(x); }).join(', ') + ']';
        if (e.javaArr) return '__jarr(' + items + ', ' + JSON.stringify(e.etype || '') + ')';
        if (e.tuple) return '__tup(' + items + ')';
        return items;
      }
      case 'map': return 'new Map([' + e.entries.map(function (x) { return '[' + self.ex(x.k) + ', ' + self.ex(x.v) + ']'; }).join(', ') + '])';
      case 'newarr': {
        var et = norm(e.etype, this.lang);
        return '__jarr(__newarr([' + e.dims.map(function (x) { return self.ex(x); }).join(', ') + '], ' + this.zero(et, e.etype) + '), ' + JSON.stringify(e.etype) + ')';
      }
      case 'new': return this.newJs(e);
      case 'lambda': {
        this.push();
        e.params.forEach(function (p) { self.declare(p, 'other'); });
        var prevFn = this.fn; this.fn = { ret: 'other' };
        var body = e.body.t === 'block' ? '{\n' + this.blockBody(e.body, 1) + '}' : '(' + this.ex(e.body) + ')';
        this.fn = prevFn;
        this.pop();
        return '((' + e.params.map(jsName).join(', ') + ') => ' + body + ')';
      }
      case 'mref': {
        if (e.name === 'new') return '((...a) => new ' + this.ex(e.o) + '(...a))';
        var call = { n: 'call', f: { n: 'member', o: e.o, name: e.name }, args: [{ n: 'id', name: '__a0' }] };
        if (e.o.n === 'id' && !this.isLocal(e.o.name) && !this.info.classes[e.o.name] && !/^(System|Math|Integer|String|Double|Character)$/.test(e.o.name)) call = { n: 'call', f: { n: 'member', o: { n: 'id', name: '__a0' }, name: e.name }, args: [] };
        if (e.o.n === 'id' && /^(String|Integer|Double|Character)$/.test(e.o.name) && /^(toUpperCase|toLowerCase|length|trim|isEmpty)$/.test(e.name)) call = { n: 'call', f: { n: 'member', o: { n: 'id', name: '__a0' }, name: e.name }, args: [] };
        this.push(); this.declare('__a0', 'other');
        var js = '((__a0) => ' + this.ex(call) + ')';
        this.pop();
        return js;
      }
      case 'index': {
        var ot = this.typeOf(e.o), base = this.ex(e.o), i = this.ex(e.i);
        if (/^map</.test(ot) && this.GO) return '__mget(' + base + ', ' + i + ', ' + this.zero(mapVal(ot)) + ')';
        return '__ix(' + base + ', ' + i + ')';
      }
      case 'slice': return '__slice(' + this.ex(e.o) + ', ' + (e.lo ? this.ex(e.lo) : '0') + ', ' + (e.hi ? this.ex(e.hi) : 'null') + ')';
      case 'member': return this.memberJs(e);
      case 'call': return this.callJs(e);
      case 'addr': return this.ex(e.a);
      case 'composite': return this.compositeJs(e);
      case 'gotype': return JSON.stringify(e.type);
      case 'named': return this.ex(e.e);
      case 'spread': return '...' + this.ex(e.e);
      case 'switchx': {
        var s = e.s, sv = '__sw' + (this.tmp++);
        return '(() => { const ' + sv + ' = ' + this.ex(s.e) + '; ' + s.cases.map(function (c) {
          var test = c.def ? 'true' : c.vals.map(function (v) {
            if (v.n === 'id' && self.info.enums[self.typeOf(s.e)] && !self.isLocal(v.name)) return '__eq(' + sv + ', ' + jsName(self.typeOf(s.e)) + '.' + v.name + ')';
            return '__eq(' + sv + ', ' + self.ex(v) + ')';
          }).join(' || ');
          var body = c.value ? 'return ' + self.ex(c.value) + ';' : '{' + self.stmts(c.body, 1).replace(/\byield\b/g, 'return') + '}';
          return 'if (' + test + ') { ' + body + ' }';
        }).join(' ') + ' throw __err("No case matched."); })()';
      }
      case 'out': return this.ex(e.e);
    }
    throw new PErr("The learning version can't do this yet.");
  };
  Gp.compositeJs = function (e) {
    var self = this, ty = e.type;
    if (/^map\[/.test(ty)) return 'new Map([' + e.items.map(function (x) { return '[' + self.ex(x.k) + ', ' + self.ex(x.v) + ']'; }).join(', ') + '])';
    if (/^\[/.test(ty)) {
      var arr = '[' + e.items.map(function (x) { return self.ex(x.v); }).join(', ') + ']';
      var m = /^\[(\d+)\](.*)$/.exec(ty);
      if (m) return '__padArr(' + arr + ', ' + m[1] + ', ' + this.zero(norm(m[2], 'go'), m[2]) + ')';
      return arr;
    }
    var ci = this.info.classes[ty];
    if (!ci) throw new PErr('There is no struct called ' + ty + '.');
    var fl = ci.node.fields.map(function (f) { return f.name; });
    if (e.keyed) return 'new ' + jsName(ty) + '({' + e.items.map(function (x) { return x.k.name + ': ' + self.ex(x.v); }).join(', ') + '})';
    if (e.items.length && e.items.length !== fl.length) throw new PErr('too few values in struct literal of type ' + ty + '. It needs ' + fl.length + '.');
    return 'new ' + jsName(ty) + '({' + e.items.map(function (x, i) { return fl[i] + ': ' + self.ex(x.v); }).join(', ') + '})';
  };
  Gp.newJs = function (e) {
    var self = this, ty = e.type;
    var args = e.args.map(function (a) { return self.ex(a); }).join(', ');
    if (!ty) return 'null';
    var base = ty.replace(/<.*$/, '');
    if (/^(ArrayList|List|LinkedList|Stack|HashSet|Set|LinkedHashSet|TreeSet|Queue|ArrayDeque)$/.test(base)) {
      var l = /Set$/.test(base) ? '__set(' + (args || '[]') + ')' : (args && e.args.length && !/^(int|number)$/.test(this.typeOf(e.args[0])) ? '__list(' + args + ')' : '[]');
      if (e.init) l = '[' + e.init.map(function (x) { return self.ex(x.v); }).join(', ') + ']';
      return l;
    }
    if (/^(HashMap|Map|TreeMap|LinkedHashMap|Dictionary|SortedDictionary)$/.test(base)) {
      if (e.init) return 'new Map([' + e.init.map(function (x) { return '[' + self.ex(x.k) + ', ' + self.ex(x.v) + ']'; }).join(', ') + '])';
      return args ? 'new Map(' + args + ')' : (base === 'TreeMap' || base === 'SortedDictionary' ? '__sorted(new Map())' : 'new Map()');
    }
    if (base === 'Scanner') return '__B.__scanner()';
    if (base === 'Random') return '__B.__random()';
    if (base === 'StringBuilder') return '__B.__sb(' + args + ')';
    if (/Exception$|^Error$|^Exception$/.test(base) && !this.info.classes[base]) return '__exc(' + JSON.stringify(base) + ', ' + (args || '""') + ')';
    if (base === 'string' || base === 'String') return '__str(' + args + ')';
    if (base === 'Object' || base === 'object') return '{}';
    if (!this.info.classes[base]) throw new PErr(this.J ? 'error: cannot find symbol: class ' + base : this.CS ? "error CS0246: The type or namespace name '" + base + "' could not be found" : "Error: Couldn't find constructor '" + base + "'.", e.line);
    var js = 'new ' + jsName(base) + '(' + args + ')';
    if (e.init) js = 'Object.assign(' + js + ', {' + e.init.map(function (x) { return jsName(x.field) + ': ' + self.ex(x.v); }).join(', ') + '})';
    return js;
  };
  Gp.memberJs = function (e) {
    var o = e.o, nm = e.name;
    if (o.n === 'id' && !this.isLocal(o.name) && !this.fieldOf(o.name)) {
      var root = o.name;
      if (root === this.mainCls) return this.ex({ n: 'id', name: nm });
      if (this.info.enums[root]) return jsName(root) + '.' + nm;
      if (this.info.classes[root]) return jsName(root) + '.' + jsName(nm);
      if (STATIC_ROOTS[this.lang][root]) return '__B.' + root + '.' + nm;
      if (this.info.globals[root] === undefined && !this.info.funcs[root] && /^[A-Z]/.test(root) && this.lang !== 'go') throw new PErr(this.J ? 'error: cannot find symbol: ' + root : this.CS ? "error CS0103: The name '" + root + "' does not exist in the current context" : "Error: Undefined name '" + root + "'.", o.line);
    }
    if (o.n === 'this') return 'this.' + jsName(nm);
    if (o.n === 'super') return 'super.' + jsName(nm);
    var base = this.ex(o);
    var ot = this.typeOf(o);
    if (this.info.classes[ot] && this.classField(this.info.classes[ot], nm)) return base + (e.opt ? '?.' : '.') + jsName(nm);
    return '__get(' + base + ', ' + JSON.stringify(nm) + (e.opt ? ', true' : '') + ')';
  };
  Gp.callJs = function (e) {
    var self = this, f = e.f;
    var argList = function () { return e.args.map(function (a) { return a.n === 'named' ? null : self.ex(a); }).filter(function (x) { return x !== null; }); };
    var namedObj = function () { var nd = e.args.filter(function (a) { return a.n === 'named'; }); return nd.length ? '{' + nd.map(function (a) { return jsName(a.name) + ': ' + self.ex(a.e); }).join(', ') + '}' : null; };
    var all = function () { var a = argList(), n = namedObj(); if (n) a.push(n); return a.join(', '); };
    if (f.n === 'super') return 'void 0';
    if (f.n === 'id') {
      var nm = f.name;
      if (this.isLocal(nm)) return '__call(' + jsName(nm) + ', [' + all() + '])';
      var fm = this.fieldOf(nm);
      if (fm && fm.m) return (fm.m.isStatic ? jsName(fm.cls.name) : 'this') + '.' + jsName(nm) + '(' + all() + ')';
      if (fm && fm.f) return '__call(this.' + jsName(nm) + ', [' + all() + '])';
      if (this.info.funcs[nm]) {
        var node = this.info.funcs[nm].node, js = jsName(nm) + '(' + all() + ')';
        if (this.GO && node && node.params.some(function (p) { return p.variadic; })) {
          js = jsName(nm) + '(' + e.args.map(function (a) { return self.ex(a); }).join(', ') + ')';
        }
        return js;
      }
      if (this.info.classes[nm]) return 'new ' + jsName(nm) + '(' + all() + ')';
      if (this.info.globals[nm] !== undefined) return '__call(' + jsName(nm) + ', [' + all() + '])';
      // Go built-ins and Dart top-level functions
      if (this.GO) return this.goBuiltin(nm, e);
      if (this.D && /^(print|int|double|identical|max|min)$/.test(nm)) {
        if (nm === 'print') return '__B.print(' + (e.args[0] ? this.str(e.args[0]) : '""') + ')';
        return '__B.' + nm + '(' + all() + ')';
      }
      throw new PErr(this.J ? 'error: cannot find symbol: method ' + nm + '()' : this.CS ? "error CS0103: The name '" + nm + "' does not exist in the current context" : this.D ? "Error: Method not found: '" + nm + "'." : 'undefined: ' + nm, f.line);
    }
    if (f.n === 'member') {
      var o = f.o, m = f.name;
      if (o.n === 'id' && !this.isLocal(o.name) && !this.fieldOf(o.name)) {
        var root = o.name;
        if (root === this.mainCls) return this.callJs({ n: 'call', f: { n: 'id', name: m, line: f.line }, args: e.args });
        if (this.info.classes[root]) return jsName(root) + '.' + jsName(m) + '(' + all() + ')';
        if (this.info.enums[root]) return jsName(root) + '.' + m + '(' + all() + ')';
        if (STATIC_ROOTS[this.lang][root]) {
          var path = '__B.' + root + '.' + m;
          // print-type calls get each value turned into text the right way for its type
          if (PRINTERS[this.lang][root + '.' + m]) return path + '(' + e.args.map(function (a) { return self.str(a); }).join(', ') + ')';
          if (root === 'fmt' && /^(Scan|Scanln|Scanf|Sscan)/.test(m)) return this.goScan(e, m);
          return path + '(' + e.args.map(function (a) { return a.n === 'named' ? self.ex(a.e) : self.ex(a); }).join(', ') + ')';
        }
      }
      if (o.n === 'member' && o.o.n === 'id' && o.o.name === 'System' && (o.name === 'out' || o.name === 'err')) {
        if (m === 'printf' || m === 'format') return '__B.System.out.printf(' + e.args.map(function (a) { return self.ex(a); }).join(', ') + ')';
        return '__B.System.out.' + m + '(' + e.args.map(function (a) { return self.str(a); }).join(', ') + ')';
      }
      if (o.n === 'member' && o.o.n === 'id' && o.o.name === 'stdout') return '__B.stdout.' + m + '(' + e.args.map(function (a) { return self.str(a); }).join(', ') + ')';
      if (o.n === 'super') return 'super.' + jsName(m) + '(' + all() + ')';
      if (o.n === 'this') return 'this.' + jsName(m) + '(' + all() + ')';
      var ot = this.typeOf(o);
      if (this.info.classes[ot]) { var cm = this.classMethod(this.info.classes[ot], m); if (cm) return this.ex(o) + (f.opt ? '?.' : '.') + jsName(m) + '(' + all() + ')'; }
      return '__call(' + this.ex(o) + ', ' + JSON.stringify(m) + ', [' + all() + ']' + (f.opt ? ', true' : '') + ')';
    }
    return '__call(' + this.ex(f) + ', [' + all() + '])';
  };
  Gp.goBuiltin = function (nm, e) {
    var self = this, a = e.args;
    var A = function (i) { return self.ex(a[i]); };
    switch (nm) {
      case 'len': return '__len(' + A(0) + ')';
      case 'cap': return '__len(' + A(0) + ')';
      case 'append': return '__append(' + a.map(function (x) { return self.ex(x); }).join(', ') + ')';
      case 'make': {
        var t = a[0].n === 'gotype' ? a[0].type : '';
        if (/^map\[/.test(t)) return 'new Map()';
        return '__newarr([' + (a[1] ? A(1) : '0') + '], ' + this.zero(norm(t.replace(/^\[\]/, ''), 'go'), t.replace(/^\[\]/, '')) + ')';
      }
      case 'delete': return A(0) + '.delete(' + A(1) + ')';
      case 'panic': return '__panic(' + A(0) + ')';
      case 'int': case 'int64': case 'int32': case 'int8': case 'int16': case 'uint': case 'uint8': case 'byte': return this.typeOf(a[0]) === 'string' ? '__ord(' + A(0) + ')' : 'Math.trunc(' + A(0) + ')';
      case 'rune': return A(0);
      case 'float64': case 'float32': return '(+' + A(0) + ')';
      case 'string': return this.typeOf(a[0]) === 'int' ? '__chr(' + A(0) + ')' : '__goString(' + A(0) + ')';
      case 'min': return 'Math.min(' + a.map(function (x) { return self.ex(x); }).join(', ') + ')';
      case 'max': return 'Math.max(' + a.map(function (x) { return self.ex(x); }).join(', ') + ')';
      case 'copy': return '__copy(' + A(0) + ', ' + A(1) + ')';
      case 'print': case 'println': return '__B.fmt.Print' + (nm === 'println' ? 'ln' : '') + '(' + a.map(function (x) { return self.str(x); }).join(', ') + ')';
      case 'new': return this.zero(norm(a[0].name || '', 'go'), a[0].name);
    }
    throw new PErr('undefined: ' + nm, e.f.line);
  };
  Gp.goScan = function (e, m) {
    var self = this;
    var targets = e.args.filter(function (a) { return a.n === 'addr'; }).map(function (a) { return a.a; });
    var types = targets.map(function (t) { return self.typeOf(t); });
    var r = '__r' + (this.tmp++);
    return '(() => { const ' + r + ' = __B.fmt.' + m + '(' + JSON.stringify(types) + '); ' + targets.map(function (t, i) { return self.assignTo(t, r + '[' + i + ']') + ';'; }).join(' ') + ' return __multi([' + r + '.length, null]); })()';
  };

  var STATIC_ROOTS = {
    java: { System: 1, Math: 1, Integer: 1, Double: 1, String: 1, Arrays: 1, Character: 1, Boolean: 1, Long: 1, List: 1, Map: 1, Collections: 1, Set: 1, Objects: 1, Thread: 1, Float: 1, Collectors: 1 },
    csharp: { Console: 1, Math: 1, Convert: 1, String: 1, string: 1, int: 1, double: 1, Int32: 1, Double: 1, char: 1, Char: 1, Array: 1, Enumerable: 1, Thread: 1, bool: 1, decimal: 1, float: 1, long: 1 },
    dart: { stdout: 1, stdin: 1, int: 1, double: 1, String: 1, List: 1, Map: 1, math: 1, Math: 1, DateTime: 1, num: 1 },
    go: { fmt: 1, strings: 1, strconv: 1, math: 1, sort: 1, os: 1, bufio: 1, time: 1, unicode: 1, slices: 1, rand: 1, errors: 1 }
  };
  var PRINTERS = {
    java: {},
    csharp: { 'Console.WriteLine': 1, 'Console.Write': 1 },
    dart: { 'stdout.write': 1, 'stdout.writeln': 1 },
    go: {}
  };
  var BUILTIN_IDS = { java: {}, csharp: {}, dart: {}, go: {} };

  /* ---------------- Runtime ---------------- */
  function makeRuntime(lang, con, prompt) {
    var J = lang === 'java', CS = lang === 'csharp', D = lang === 'dart', GO = lang === 'go';
    var R = {}, B = {}, pend = '', steps = 0, depth = 0, curLine = 0;
    var write = function (s) { var parts = (pend + s).split('\n'); pend = parts.pop(); parts.forEach(function (p) { con.log(p); }); };
    R.__flush = function () { if (pend) { con.log(pend); pend = ''; } };
    R.__L = function (l) { curLine = l; };
    R.__line = function () { return curLine; };
    R.__tick = function () { if (++steps > 3e7) throw R.__err('Your loop ran too long. Check that it can finish.'); };
    R.__depth = function (d) { depth += d; if (depth > 1500) { depth = 0; throw R.__err(J ? 'Exception in thread "main" java.lang.StackOverflowError' : CS ? 'Stack overflow. A method kept calling itself.' : D ? 'Stack Overflow' : 'runtime: goroutine stack exceeds 1000000000-byte limit\nfatal error: stack overflow'); } };

    // ---- errors and exceptions ----
    function Exc(type, msg) { this.type = type; this.message = msg === undefined || msg === null ? (J ? null : '') : String(msg); }
    Exc.prototype = Object.create(Error.prototype);
    Exc.prototype.toString = function () { return J ? 'java.lang.' + this.type + (this.message !== null ? ': ' + this.message : '') : CS ? 'System.' + this.type + ': ' + this.message : D ? (this.type === 'Exception' ? 'Exception: ' + this.message : this.message) : this.message; };
    R.__Exc = class extends Error { constructor(m) { super(m === undefined ? '' : String(m)); this.type = this.constructor.name; } toString() { return (J ? '' : '') + this.type + (this.message ? ': ' + this.message : ''); } };
    R.__SUP = {};
    R.__exc = function (type, msg) { var e = new Exc(type, msg); return e; };
    R.__err = function (msg) { var e = new Error(msg); e.fromLang = true; return e; };
    var thrown = function (type, msg, full) {
      var e = new Exc(type, msg);
      e.full = full;
      return e;
    };
    R.__wrapErr = function (e) {
      if (e instanceof Exc || e instanceof R.__Exc) return e;
      if (e && e.fromLang) return new Exc(J ? 'RuntimeException' : 'Exception', e.message);
      return new Exc(J ? 'RuntimeException' : 'Exception', e && e.message || String(e));
    };
    R.__isExc = function (e, type) {
      var t = (e.type || (e.constructor && e.constructor.name) || '');
      if (type === t) return true;
      var c = e.constructor;
      while (c && c !== Object) { if (c.name === type) return true; c = Object.getPrototypeOf(c); }
      if (type === 'RuntimeException' && /ArithmeticException|ArrayIndexOutOfBounds|NullPointer|NumberFormat|IndexOutOfBounds|IllegalArgument|IllegalState/.test(t)) return true;
      if (type === 'IndexOutOfBoundsException' && /IndexOutOfBounds/.test(t)) return true;
      if (type === 'SystemException' || type === 'ArgumentException' && /Argument/.test(t)) return true;
      if (type === 'FormatException' && t === 'FormatException') return true;
      return false;
    };
    R.__panic = function (v) { throw thrown('panic', String(v && v.message !== undefined ? v.message : v), 'panic: ' + str(v)); };

    // ---- numbers ----
    R.__idiv = function (a, b) {
      if (b === 0) throw J ? thrown('ArithmeticException', '/ by zero') : CS ? thrown('DivideByZeroException', 'Attempted to divide by zero.') : D ? thrown('IntegerDivisionByZeroException', 'IntegerDivisionByZeroException') : thrown('panic', 'integer divide by zero', 'panic: runtime error: integer divide by zero');
      return Math.trunc(a / b);
    };
    R.__imod = function (a, b) {
      if (b === 0) throw J ? thrown('ArithmeticException', '/ by zero') : CS ? thrown('DivideByZeroException', 'Attempted to divide by zero.') : D ? thrown('IntegerDivisionByZeroException', 'IntegerDivisionByZeroException') : thrown('panic', 'integer divide by zero', 'panic: runtime error: integer divide by zero');
      var r = a % b;
      return D && r < 0 ? r + Math.abs(b) : r;
    };
    R.__fdiv = function (a, b) { return a / b; };
    R.__imul = function (a, b) { var r = a * b; return (J || CS) && Math.abs(r) > 2147483647 && Number.isSafeInteger(r) ? r : r; };
    R.__wrap = function (v) { return v; };
    R.__add = function (a, b) { if (typeof a === 'string' || typeof b === 'string') return str(a) + str(b); return a + b; };
    R.__rep = function (s, n) { return new Array(Math.max(0, n) + 1).join(s); };
    R.__ord = function (c) { return typeof c === 'string' ? c.codePointAt(0) : c; };
    R.__chr = function (n) { return typeof n === 'number' ? String.fromCodePoint(n) : n; };
    R.__bool = function (v) { return !!v; };
    var eq = function (a, b) {
      if (a === b) return true;
      if (a === null || b === null || a === undefined || b === undefined) return (a === null || a === undefined) && (b === null || b === undefined);
      if (typeof a === 'number' && typeof b === 'string' && b.length === 1) return a === b.codePointAt(0);
      if (typeof b === 'number' && typeof a === 'string' && a.length === 1) return b === a.codePointAt(0);
      if (GO && typeof a === 'object' && typeof b === 'object' && a.constructor === b.constructor && a.constructor.__fields) return a.constructor.__fields().every(function (k) { return eq(a[k], b[k]); });
      if (D && a.__tup && b.__tup) return a.length === b.length && a.every(function (x, i) { return eq(x, b[i]); });
      return false;
    };
    R.__eq = eq;
    R.__is = function (v, t) {
      var T = String(t).replace(/<.*$/, '').replace(/\?$/, '');
      if (/^(int|Integer|long|Long)$/.test(T)) return typeof v === 'number' && Number.isInteger(v);
      if (/^(double|Double|num|float)$/.test(T)) return typeof v === 'number';
      if (/^(String|string)$/.test(T)) return typeof v === 'string';
      if (/^(bool|boolean|Boolean)$/.test(T)) return typeof v === 'boolean';
      if (/^(List|ArrayList|IList)$/.test(T)) return Array.isArray(v);
      if (/^(Map|Dictionary|HashMap)$/.test(T)) return v instanceof Map;
      if (/^(Object|object|dynamic)$/.test(T)) return v !== null && v !== undefined;
      var c = v && v.constructor;
      while (c && c !== Object) { if (c.name === T) return true; c = Object.getPrototypeOf(c); }
      return false;
    };
    R.__enum = function (name, vals) {
      var E = {};
      vals.forEach(function (v, i) { var o = { __enum: name, name: v, ordinal: i, toString: function () { return D ? name + '.' + v : v; } }; E[v] = o; });
      E.values = function () { return vals.map(function (v) { return E[v]; }); };
      E.valueOf = function (s) { if (!E[s]) throw thrown('IllegalArgumentException', 'No enum constant ' + name + '.' + s); return E[s]; };
      Object.defineProperty(E, 'values_', { value: vals.map(function (v) { return E[v]; }) });
      return E;
    };

    // ---- showing values as text ----
    var fmtDouble = function (x) {
      if (x === Infinity) return J || D ? 'Infinity' : CS ? '∞' : '+Inf';
      if (x === -Infinity) return J || D ? '-Infinity' : CS ? '-∞' : '-Inf';
      if (x !== x) return 'NaN';
      if (J) {
        var ax = Math.abs(x);
        if (ax !== 0 && (ax >= 1e7 || ax < 1e-3)) { var e = x.toExponential().split('e'); var mant = e[0].indexOf('.') < 0 ? e[0] + '.0' : e[0]; return mant + 'E' + e[1].replace('+', ''); }
        var s = String(x); return /[.e]/.test(s) ? s : s + '.0';
      }
      if (D) { var s2 = String(x); if (/e/.test(s2)) return s2.replace(/e\+?/, 'e+').replace('e+-', 'e-'); return /\./.test(s2) ? s2 : s2 + '.0'; }
      if (GO) { var ax2 = Math.abs(x); if (ax2 !== 0 && (ax2 >= 1e21 || ax2 < 1e-4)) { var e2 = x.toExponential().split('e'); return e2[0] + 'e' + (e2[1][0] === '-' ? '-' : '+') + ('0' + e2[1].replace(/[+-]/, '')).slice(-2); } return String(x); }
      return String(x);
    };
    var typeName = function (v) {
      if (Array.isArray(v)) return v.__jarr ? (v.__et || 'Object') + '[]' : 'List';
      if (v instanceof Map) return 'Map';
      if (v && v.constructor && v.constructor.name) return v.constructor.name;
      return 'Object';
    };
    var hash = function (s) { var h = 0x6d06d69c; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h.toString(16); };
    var str = function (v, t, inner) {
      if (v === null || v === undefined) return GO ? '<nil>' : CS ? '' : 'null';
      if (typeof v === 'boolean') return CS ? (v ? 'True' : 'False') : String(v);
      if (typeof v === 'number') { if (t === 'double') return fmtDouble(v); if (t === 'char') return String.fromCodePoint(v); return Number.isInteger(v) ? String(v) : fmtDouble(v); }
      if (typeof v === 'string') return inner && (D || GO) ? (GO ? v : v) : v;
      if (typeof v === 'function') return J ? 'Main$$Lambda@' + hash('l') : CS ? 'System.Func`2' : D ? "Closure: () => dynamic" : '0x47b2a0';
      if (v instanceof Exc) return v.toString();
      if (v.__enum) return v.toString();
      if (Array.isArray(v)) {
        var et = t && /^(arr|list)<(.*)>$/.exec(t); et = et ? et[2] : null;
        if (v.__tup) return '(' + v.map(function (x) { return str(x, null, true); }).join(', ') + ')';
        if (v.__set) return J ? '[' + v.map(function (x) { return str(x, et, true); }).join(', ') + ']' : D ? '{' + v.map(function (x) { return str(x, et, true); }).join(', ') + '}' : CS ? 'System.Collections.Generic.HashSet`1[System.Object]' : '[' + v.join(' ') + ']';
        if (J && v.__jarr) return '[' + ({ int: 'I', double: 'D', char: 'C', boolean: 'Z', long: 'J' }[v.__et] || 'Ljava.lang.' + (v.__et || 'Object') + ';') + '@' + hash(v.__et || 'x');
        if (CS) return v.__jarr ? 'System.' + ({ int: 'Int32', double: 'Double', string: 'String', char: 'Char', bool: 'Boolean' }[v.__et] || v.__et || 'Object') + '[]' : 'System.Collections.Generic.List`1[System.' + (v.length ? (typeof v[0] === 'number' ? (Number.isInteger(v[0]) ? 'Int32' : 'Double') : typeof v[0] === 'string' ? 'String' : typeof v[0] === 'boolean' ? 'Boolean' : 'Object') : 'Object') + ']';
        if (GO) return '[' + v.map(function (x) { return str(x, et, true); }).join(' ') + ']';
        return '[' + v.map(function (x) { return str(x, et, true); }).join(', ') + ']';
      }
      if (v instanceof Map) {
        var ents = Array.from(v);
        if (GO) { ents.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }); return 'map[' + ents.map(function (kv) { return str(kv[0], null, true) + ':' + str(kv[1], null, true); }).join(' ') + ']'; }
        if (J) return '{' + ents.map(function (kv) { return str(kv[0], null, true) + '=' + str(kv[1], null, true); }).join(', ') + '}';
        if (CS) return 'System.Collections.Generic.Dictionary`2[System.String,System.Int32]';
        return '{' + ents.map(function (kv) { return str(kv[0], null, true) + ': ' + str(kv[1], null, true); }).join(', ') + '}';
      }
      if (v.__sb) return v.s;
      if (v.__kv) return CS ? '[' + str(v.Key) + ', ' + str(v.Value) + ']' : J ? str(v.k) + '=' + str(v.v) : 'MapEntry(' + str(v.key) + ': ' + str(v.value) + ')';
      // user objects
      if (J && typeof v.toString === 'function' && v.toString !== Object.prototype.toString) return String(v.toString());
      if (CS && typeof v.ToString === 'function') return String(v.ToString());
      if (D && typeof v.toString === 'function' && v.toString !== Object.prototype.toString) return String(v.toString());
      if (GO && typeof v.String === 'function') return String(v.String());
      if (GO && v.constructor && v.constructor.__fields) return '{' + v.constructor.__fields().map(function (k) { return str(v[k], null, true); }).join(' ') + '}';
      if (J) return typeName(v) + '@' + hash(typeName(v));
      if (CS) return typeName(v);
      if (D) return "Instance of '" + typeName(v) + "'";
      return String(v);
    };
    R.__str = function (v, t) { return str(v, t); };
    var pad = function (s, w, left, zero) { s = String(s); if (s.length >= w) return s; var p = new Array(w - s.length + 1).join(zero ? '0' : ' '); if (zero) return s[0] === '-' ? '-' + p + s.slice(1) : p + s; return left ? s + p : p + s; };
    var gotype = function (v) {
      if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float64';
      if (typeof v === 'string') return 'string';
      if (typeof v === 'boolean') return 'bool';
      if (Array.isArray(v)) return '[]' + (v.length ? gotype(v[0]) : 'int');
      if (v instanceof Map) { var e = v.entries().next().value; return 'map[' + (e ? gotype(e[0]) : 'string') + ']' + (e ? gotype(e[1]) : 'int'); }
      if (v && v.constructor) return 'main.' + v.constructor.name;
      return 'nil';
    };
    // printf-style: %d %s %f %.2f %5d %-8s %v %T %q %c %x %b %e %n %%
    var cfmt = function (f, args) {
      var i = 0;
      return String(f).replace(/%([-+ 0#]*)(\d+)?(?:\.(\d+))?([dsfvTqcxXbeEgn%tioU]|\+v)/g, function (m, fl, w, p, c) {
        if (c === '%') return '%';
        if (c === 'n') return '\n';
        var v = args[i++], s;
        if (v === undefined) return GO ? '%!' + c + '(MISSING)' : J ? (function () { throw thrown('MissingFormatArgumentException', "Format specifier '" + m + "'"); })() : '';
        switch (c) {
          case 'd': case 'i': if (J && typeof v === 'number' && !Number.isInteger(v)) throw thrown('IllegalFormatConversionException', 'd != java.lang.Double'); s = String(typeof v === 'string' && v.length === 1 ? v.codePointAt(0) : Math.trunc(v)); break;
          case 'f': s = (+v).toFixed(p === undefined ? 6 : +p); break;
          case 'e': case 'E': s = (+v).toExponential(p === undefined ? 6 : +p).replace(/e([+-])(\d)$/, 'e$10$2'); if (c === 'E') s = s.toUpperCase(); break;
          case 'g': s = String(+(+v).toPrecision(p === undefined ? 6 : +p)); break;
          case 's': s = GO ? str(v, null) : str(v); if (p !== undefined) s = s.slice(0, +p); break;
          case 'v': case '+v': s = c === '+v' && v && v.constructor && v.constructor.__fields ? '{' + v.constructor.__fields().map(function (k) { return k + ':' + str(v[k]); }).join(' ') + '}' : str(v); break;
          case 'T': s = gotype(v); break;
          case 'q': s = JSON.stringify(String(v)); break;
          case 'c': s = typeof v === 'number' ? String.fromCodePoint(v) : String(v); break;
          case 'x': case 'X': s = Math.trunc(v).toString(16); if (c === 'X') s = s.toUpperCase(); break;
          case 'b': s = J ? String(!!v) : Math.trunc(v).toString(2); break;
          case 't': s = String(!!v); break;
          case 'o': s = Math.trunc(v).toString(8); break;
          default: s = str(v);
        }
        if (fl.indexOf('+') >= 0 && /^[0-9]/.test(s)) s = '+' + s;
        if (fl.indexOf(',') >= 0) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return w ? pad(s, +w, fl.indexOf('-') >= 0, fl.indexOf('0') >= 0 && c !== 's') : s;
      });
    };
    // C#: "{0} has {1:F2}" and $"{x:F2}"
    var csSpec = function (v, spec) {
      var m = /^([A-Za-z])(\d*)$/.exec(spec || '');
      if (!m) { if (/^[0#.,]+$/.test(spec)) { var dec = (spec.split('.')[1] || '').length; return (+v).toFixed(dec); } return str(v); }
      var k = m[1].toUpperCase(), n = m[2] === '' ? null : +m[2];
      switch (k) {
        case 'F': return (+v).toFixed(n === null ? 2 : n);
        case 'N': return (+v).toFixed(n === null ? 2 : n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        case 'D': return pad(String(Math.trunc(v)), n || 0, false, true);
        case 'C': return '$' + (+v).toFixed(n === null ? 2 : n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        case 'P': return ((+v) * 100).toFixed(n === null ? 2 : n) + ' %';
        case 'X': return Math.trunc(v).toString(16).toUpperCase();
      }
      return str(v);
    };
    R.__fmtspec = function (v, spec, t) {
      if (CS) {
        var align = null, sp = spec;
        if (sp[0] === ',') { var m = /^,(-?\d+)(:(.*))?$/.exec(sp); align = +m[1]; sp = m[3] || ''; } else sp = sp.slice(1);
        var s = sp ? csSpec(v, sp) : str(v, t);
        if (align !== null) s = pad(s, Math.abs(align), align < 0);
        return s;
      }
      return str(v, t);
    };
    var csFormat = function (f, args) {
      return String(f).replace(/\{\{|\}\}|\{(\d+)(,-?\d+)?(?::([^}]*))?\}/g, function (m, i, al, sp) {
        if (m === '{{') return '{'; if (m === '}}') return '}';
        var v = args[+i], s = sp ? csSpec(v, sp) : str(v);
        if (al) { var w = +al.slice(1); s = pad(s, Math.abs(w), w < 0); }
        return s;
      });
    };

    // ---- input ----
    var buf = null, bpos = 0;
    var input = function () { if (buf === null) { var lines = []; for (;;) { var l = prompt(); if (l === null) break; lines.push(l); } buf = lines.join('\n'); } return buf; };
    var readLine = function () {
      var b = input();
      if (bpos >= b.length && !(bpos === b.length && b.length === 0 && false)) return null;
      var e = b.indexOf('\n', bpos);
      var line = e < 0 ? b.slice(bpos) : b.slice(bpos, e);
      bpos = e < 0 ? b.length + 1 : e + 1;
      return line;
    };
    var readToken = function () {
      var b = input();
      while (bpos < b.length && /\s/.test(b[bpos])) bpos++;
      if (bpos >= b.length) return null;
      var s = bpos; while (bpos < b.length && !/\s/.test(b[bpos])) bpos++;
      return b.slice(s, bpos);
    };
    var noInput = function () { return J ? thrown('NoSuchElementException', null) : thrown('Exception', 'There is no more input. Add a line to the Input box.'); };

    // ---- arrays, lists, maps ----
    var isA = Array.isArray;
    R.__jarr = function (a, et) { Object.defineProperty(a, '__jarr', { value: true }); Object.defineProperty(a, '__et', { value: et }); return a; };
    R.__newarr = function (dims, z) {
      var make = function (k) { var n = dims[k]; if (n < 0) throw thrown(J ? 'NegativeArraySizeException' : 'OverflowException', String(n)); var a = []; for (var i = 0; i < n; i++) a.push(k + 1 < dims.length ? make(k + 1) : z); return a; };
      return make(0);
    };
    R.__padArr = function (a, n, z) { while (a.length < n) a.push(z); return a; };
    R.__list = function (x) { return isA(x) ? x.slice() : x instanceof Map ? Array.from(x.keys()) : []; };
    R.__set = function (x) { var out = []; (isA(x) ? x : []).forEach(function (v) { if (!out.some(function (y) { return eq(y, v); })) out.push(v); }); Object.defineProperty(out, '__set', { value: true }); return out; };
    R.__tup = function (a) { a.__tup = true; return a; };
    R.__sorted = function (m) { m.__sorted = true; return m; };
    R.__multi = function (a) { a.__multi = true; return a; };
    R.__multiOf = function (v, n) { if (isA(v) && v.__multi) return v; if (isA(v) && v.__tup) return v; if (n === 1) return [v]; throw R.__err('assignment mismatch: ' + n + ' variables but 1 value'); };
    var oob = function (i, len, s) {
      if (J) return thrown(s ? 'StringIndexOutOfBoundsException' : 'ArrayIndexOutOfBoundsException', (s ? 'index ' + i + ', length ' : 'Index ' + i + ' out of bounds for length ') + len);
      if (CS) return thrown('IndexOutOfRangeException', 'Index was outside the bounds of the array.');
      if (D) return thrown('RangeError', 'RangeError (index): Invalid value: ' + (len ? 'Not in inclusive range 0..' + (len - 1) : 'Valid value range is empty') + ': ' + i);
      return thrown('panic', 'index out of range', 'panic: runtime error: index out of range [' + i + '] with length ' + len);
    };
    var nullErr = function (what) { return J ? thrown('NullPointerException', 'Cannot invoke "' + what + '" because value is null') : CS ? thrown('NullReferenceException', 'Object reference not set to an instance of an object.') : D ? thrown('NoSuchMethodError', "NoSuchMethodError: The method '" + what + "' was called on null.") : thrown('panic', 'nil', 'panic: runtime error: invalid memory address or nil pointer dereference'); };
    R.__ix = function (a, i) {
      if (a === null || a === undefined) throw nullErr('[]');
      if (a instanceof Map) {
        var key = findKey(a, i);
        if (key === undefined) { if (CS) throw thrown('KeyNotFoundException', "The given key '" + str(i) + "' was not present in the dictionary."); return null; }
        return a.get(key);
      }
      if (typeof a === 'string') {
        if (!(i >= 0 && i < a.length)) throw oob(i, a.length, true);
        return GO ? a.charCodeAt(i) : a[i];
      }
      if (!(i >= 0 && i < a.length) || !Number.isInteger(i)) throw oob(i, a.length);
      return a[i];
    };
    R.__setix = function (a, i, v) {
      if (a === null || a === undefined) { if (GO) throw thrown('panic', 'nil map', 'panic: assignment to entry in nil map'); throw nullErr('[]='); }
      if (a instanceof Map) { var key = findKey(a, i); a.set(key === undefined ? i : key, v); return v; }
      if (typeof a === 'string') throw R.__err(J ? 'error: strings can\'t be changed' : CS ? "error CS0200: Property or indexer 'string.this[int]' cannot be assigned to -- it is read only" : D ? "The operator '[]=' isn't defined for the class 'String'." : 'cannot assign to a string index (strings are immutable)');
      if (!(i >= 0 && i < a.length)) throw oob(i, a.length);
      a[i] = v; return v;
    };
    var findKey = function (m, k) { if (m.has(k)) return k; var hit; m.forEach(function (_, key) { if (hit === undefined && eq(key, k)) hit = key; }); return hit; };
    R.__mget = function (m, k, z) { if (!m) return z; var key = findKey(m, k); return key === undefined ? z : m.get(key); };
    R.__mget2 = function (m, k, z) { var key = m ? findKey(m, k) : undefined; return key === undefined ? [z, false] : [m.get(key), true]; };
    R.__slice = function (a, lo, hi) {
      if (hi === null) hi = a.length;
      if (lo < 0 || hi > a.length || lo > hi) throw thrown('panic', 'slice bounds', 'panic: runtime error: slice bounds out of range [' + (hi > a.length ? ':' + hi + '] with capacity ' + a.length : lo + ':' + hi + ']'));
      return a.slice(lo, hi);
    };
    R.__len = function (a) { if (a === null || a === undefined) return 0; if (a instanceof Map) return a.size; if (typeof a === 'string') return new TextEncoder().encode(a).length; return a.length; };
    R.__append = function (a) { var out = a ? a.slice() : []; for (var i = 1; i < arguments.length; i++) out.push(arguments[i]); return out; };
    R.__copy = function (d, s) { var n = Math.min(d.length, s.length); for (var i = 0; i < n; i++) d[i] = s[i]; return n; };
    R.__goString = function (v) { if (isA(v)) return v.map(function (c) { return typeof c === 'number' ? String.fromCodePoint(c) : c; }).join(''); return String(v); };
    R.__iter = function (x) {
      if (x === null || x === undefined) throw nullErr('iterator()');
      if (typeof x === 'string') return Array.from(x);
      if (x instanceof Map) return Array.from(x).map(function (kv) { return entry(kv[0], kv[1]); });
      if (isA(x)) return x.slice();
      if (x && x.__sb) return Array.from(x.s);
      throw R.__err(J ? 'error: for-each not applicable to expression type' : CS ? 'error CS1579: foreach cannot operate on this' : "The type isn't an 'Iterable'.");
    };
    R.__range = function (x) {
      if (typeof x === 'number') { var r = []; for (var i = 0; i < x; i++) r.push([i]); return r; }
      if (typeof x === 'string') { var out = [], bi = 0; Array.from(x).forEach(function (c) { out.push([bi, c.codePointAt(0)]); bi += new TextEncoder().encode(c).length; }); return out; }
      if (x instanceof Map) { var ents = Array.from(x); ents.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }); return ents; }
      if (!x) return [];
      return x.map(function (v, i) { return [i, v]; });
    };
    var entry = function (k, v) {
      if (CS) return { __kv: 1, Key: k, Value: v };
      if (J) return { __kv: 1, k: k, v: v, getKey: function () { return k; }, getValue: function () { return v; } };
      return { __kv: 1, key: k, value: v };
    };
    var sortCmp = function (a, b) { if (typeof a === 'number' && typeof b === 'number') return a - b; a = str(a); b = str(b); return a < b ? -1 : a > b ? 1 : 0; };
    var lambdaCmp = function (f) { return f ? function (a, b) { var r = f(a, b); return typeof r === 'number' ? r : 0; } : sortCmp; };

    // ---- methods on values: x.length(), list.add(...), s.ToUpper() ... ----
    var M = {};
    var strM = {}, listM = {}, mapM = {}, numM = {};
    if (J) {
      Object.assign(strM, {
        length: function (s) { return s.length; }, charAt: function (s, i) { if (!(i >= 0 && i < s.length)) throw oob(i, s.length, true); return s[i]; },
        substring: function (s, a, b) { if (b === undefined) b = s.length; if (a < 0 || b > s.length || a > b) throw thrown('StringIndexOutOfBoundsException', 'begin ' + a + ', end ' + b + ', length ' + s.length); return s.substring(a, b); },
        indexOf: function (s, x, f) { return s.indexOf(String(x), f || 0); }, lastIndexOf: function (s, x) { return s.lastIndexOf(String(x)); },
        toUpperCase: function (s) { return s.toUpperCase(); }, toLowerCase: function (s) { return s.toLowerCase(); },
        equals: function (s, o) { return s === o; }, equalsIgnoreCase: function (s, o) { return o !== null && s.toLowerCase() === String(o).toLowerCase(); },
        contains: function (s, x) { return s.indexOf(str(x)) >= 0; }, startsWith: function (s, x) { return s.startsWith(x); }, endsWith: function (s, x) { return s.endsWith(x); },
        trim: function (s) { return s.trim(); }, strip: function (s) { return s.trim(); }, isEmpty: function (s) { return s.length === 0; }, isBlank: function (s) { return s.trim().length === 0; },
        replace: function (s, a, b) { return s.split(str(a)).join(str(b)); }, replaceAll: function (s, a, b) { return s.replace(new RegExp(a, 'g'), b); },
        split: function (s, re) { var parts = s.split(new RegExp(re)); while (parts.length && parts[parts.length - 1] === '') parts.pop(); return R.__jarr(parts, 'String'); },
        repeat: function (s, n) { return R.__rep(s, n); }, toCharArray: function (s) { return R.__jarr(Array.from(s), 'char'); }, chars: function (s) { return Array.from(s).map(function (c) { return c.codePointAt(0); }); },
        compareTo: function (s, o) { return s < o ? -1 : s > o ? 1 : 0; }, concat: function (s, o) { return s + o; }, matches: function (s, re) { return new RegExp('^(?:' + re + ')$').test(s); },
        hashCode: function (s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }, toString: function (s) { return s; }
      });
      Object.assign(listM, {
        add: function (l, a, b) { if (b !== undefined) { l.splice(a, 0, b); return; } if (l.__set) { if (l.some(function (x) { return eq(x, a); })) return false; } l.push(a); return true; },
        get: function (l, i) { if (!(i >= 0 && i < l.length)) throw thrown('IndexOutOfBoundsException', 'Index ' + i + ' out of bounds for length ' + l.length); return l[i]; },
        set: function (l, i, v) { if (!(i >= 0 && i < l.length)) throw thrown('IndexOutOfBoundsException', 'Index ' + i + ' out of bounds for length ' + l.length); var o = l[i]; l[i] = v; return o; },
        size: function (l) { return l.length; }, isEmpty: function (l) { return !l.length; }, clear: function (l) { l.length = 0; },
        remove: function (l, x) { if (typeof x === 'number' && !l.__set) { if (!(x >= 0 && x < l.length)) throw thrown('IndexOutOfBoundsException', 'Index ' + x + ' out of bounds for length ' + l.length); return l.splice(x, 1)[0]; } var i = l.findIndex(function (y) { return eq(y, x); }); if (i >= 0) l.splice(i, 1); return i >= 0; },
        contains: function (l, x) { return l.some(function (y) { return eq(y, x); }); }, indexOf: function (l, x) { return l.findIndex(function (y) { return eq(y, x); }); },
        addAll: function (l, o) { o.forEach(function (x) { l.push(x); }); return true; }, forEach: function (l, f) { l.forEach(function (x) { f(x); }); },
        sort: function (l, f) { l.sort(lambdaCmp(f)); }, toString: function (l) { return str(l); }, push: function (l, x) { l.push(x); }, pop: function (l) { return l.pop(); }, peek: function (l) { return l[l.length - 1]; },
        stream: function (l) { return l.slice(); }, map: function (l, f) { return l.map(function (x) { return f(x); }); }, filter: function (l, f) { return l.filter(function (x) { return f(x); }); },
        toList: function (l) { return l.slice(); }, collect: function (l, how) { return how && how.__join !== undefined ? l.map(function (x) { return str(x); }).join(how.__join) : l.slice(); }, sum: function (l) { return l.reduce(function (a, b) { return a + b; }, 0); }, count: function (l) { return l.length; },
        mapToInt: function (l, f) { return l.map(function (x) { return f(x); }); }, getFirst: function (l) { return l[0]; }, getLast: function (l) { return l[l.length - 1]; }, removeIf: function (l, f) { for (var i = l.length - 1; i >= 0; i--) if (f(l[i])) l.splice(i, 1); },
        reversed: function (l) { return l.slice().reverse(); }, equals: function (l, o) { return isA(o) && l.length === o.length && l.every(function (x, i) { return eq(x, o[i]); }); }, clone: function (l) { return R.__jarr(l.slice(), l.__et); },
        max: function (l) { return l.reduce(function (a, b) { return a > b ? a : b; }); }, min: function (l) { return l.reduce(function (a, b) { return a < b ? a : b; }); }, average: function (l) { return l.length ? l.reduce(function (a, b) { return a + b; }, 0) / l.length : 0; },
        offer: function (l, x) { l.push(x); return true; }, poll: function (l) { return l.length ? l.shift() : null; }
      });
      Object.assign(mapM, {
        put: function (m, k, v) { var key = findKey(m, k); var old = key === undefined ? null : m.get(key); m.set(key === undefined ? k : key, v); if (m.__sorted) resort(m); return old; },
        get: function (m, k) { var key = findKey(m, k); return key === undefined ? null : m.get(key); },
        getOrDefault: function (m, k, d) { var key = findKey(m, k); return key === undefined ? d : m.get(key); },
        containsKey: function (m, k) { return findKey(m, k) !== undefined; }, containsValue: function (m, v) { return Array.from(m.values()).some(function (x) { return eq(x, v); }); },
        remove: function (m, k) { var key = findKey(m, k); var old = key === undefined ? null : m.get(key); if (key !== undefined) m.delete(key); return old; },
        size: function (m) { return m.size; }, isEmpty: function (m) { return !m.size; }, clear: function (m) { m.clear(); },
        keySet: function (m) { return Array.from(m.keys()); }, values: function (m) { return Array.from(m.values()); },
        entrySet: function (m) { return Array.from(m).map(function (kv) { return entry(kv[0], kv[1]); }); },
        forEach: function (m, f) { m.forEach(function (v, k) { f(k, v); }); }, putIfAbsent: function (m, k, v) { if (findKey(m, k) === undefined) m.set(k, v); },
        merge: function (m, k, v, f) { var key = findKey(m, k); m.set(key === undefined ? k : key, key === undefined ? v : f(m.get(key), v)); }, toString: function (m) { return str(m); }
      });
    } else if (CS) {
      Object.assign(strM, {
        ToUpper: function (s) { return s.toUpperCase(); }, ToLower: function (s) { return s.toLowerCase(); }, Contains: function (s, x) { return s.indexOf(String(x)) >= 0; },
        StartsWith: function (s, x) { return s.startsWith(x); }, EndsWith: function (s, x) { return s.endsWith(x); },
        Substring: function (s, a, n) { if (n === undefined) n = s.length - a; if (a < 0 || a + n > s.length || n < 0) throw thrown('ArgumentOutOfRangeException', 'Index and length must refer to a location within the string.'); return s.substr(a, n); },
        IndexOf: function (s, x, f) { return s.indexOf(String(x), f || 0); }, LastIndexOf: function (s, x) { return s.lastIndexOf(String(x)); }, Replace: function (s, a, b) { return s.split(String(a)).join(String(b)); },
        Split: function (s, d) { return R.__jarr(s.split(d === undefined ? ' ' : String(d)), 'string'); }, Trim: function (s) { return s.trim(); }, TrimStart: function (s) { return s.replace(/^\s+/, ''); }, TrimEnd: function (s) { return s.replace(/\s+$/, ''); },
        Equals: function (s, o) { return s === o; }, PadLeft: function (s, n, c) { return pad(s, n, false).replace(/^ +/, function (m) { return c ? new Array(m.length + 1).join(c) : m; }); }, PadRight: function (s, n, c) { var r = pad(s, n, true); return c ? r.replace(/ +$/, function (m) { return new Array(m.length + 1).join(c); }) : r; },
        ToCharArray: function (s) { return R.__jarr(Array.from(s), 'char'); }, ToString: function (s) { return s; }, CompareTo: function (s, o) { return s < o ? -1 : s > o ? 1 : 0; }, Insert: function (s, i, x) { return s.slice(0, i) + x + s.slice(i); }, Remove: function (s, i, n) { return s.slice(0, i) + (n === undefined ? '' : s.slice(i + n)); }
      });
      Object.assign(listM, {
        Add: function (l, x) { if (l.__set) { if (l.some(function (y) { return eq(y, x); })) return false; } l.push(x); return true; }, AddRange: function (l, o) { o.forEach(function (x) { l.push(x); }); },
        Remove: function (l, x) { var i = l.findIndex(function (y) { return eq(y, x); }); if (i >= 0) l.splice(i, 1); return i >= 0; }, RemoveAt: function (l, i) { if (!(i >= 0 && i < l.length)) throw thrown('ArgumentOutOfRangeException', 'Index was out of range.'); l.splice(i, 1); },
        Contains: function (l, x) { return l.some(function (y) { return eq(y, x); }); }, IndexOf: function (l, x) { return l.findIndex(function (y) { return eq(y, x); }); }, Insert: function (l, i, x) { l.splice(i, 0, x); },
        Clear: function (l) { l.length = 0; }, Sort: function (l, f) { l.sort(lambdaCmp(f)); }, Reverse: function (l) { l.reverse(); }, ToArray: function (l) { return R.__jarr(l.slice(), ''); }, ToList: function (l) { return l.slice(); },
        ForEach: function (l, f) { l.forEach(function (x) { f(x); }); }, Where: function (l, f) { return l.filter(function (x) { return f(x); }); }, Select: function (l, f) { return l.map(function (x, i) { return f(x, i); }); },
        Sum: function (l, f) { return l.reduce(function (a, x) { return a + (f ? f(x) : x); }, 0); }, Max: function (l, f) { return Math.max.apply(null, f ? l.map(f) : l); }, Min: function (l, f) { return Math.min.apply(null, f ? l.map(f) : l); },
        Average: function (l, f) { return l.reduce(function (a, x) { return a + (f ? f(x) : x); }, 0) / l.length; }, Count: function (l, f) { return f ? l.filter(function (x) { return f(x); }).length : l.length; },
        Any: function (l, f) { return f ? l.some(function (x) { return f(x); }) : l.length > 0; }, All: function (l, f) { return l.every(function (x) { return f(x); }); },
        First: function (l, f) { var r = f ? l.filter(function (x) { return f(x); }) : l; if (!r.length) throw thrown('InvalidOperationException', 'Sequence contains no elements'); return r[0]; },
        Last: function (l) { if (!l.length) throw thrown('InvalidOperationException', 'Sequence contains no elements'); return l[l.length - 1]; },
        OrderBy: function (l, f) { return l.slice().sort(function (a, b) { return sortCmp(f(a), f(b)); }); }, OrderByDescending: function (l, f) { return l.slice().sort(function (a, b) { return sortCmp(f(b), f(a)); }); },
        Distinct: function (l) { return R.__set(l).slice(); }, Take: function (l, n) { return l.slice(0, n); }, Skip: function (l, n) { return l.slice(n); }, Push: function (l, x) { l.push(x); }, Pop: function (l) { return l.pop(); }, Peek: function (l) { return l[l.length - 1]; }, Enqueue: function (l, x) { l.push(x); }, Dequeue: function (l) { return l.shift(); },
        ElementAt: function (l, i) { return R.__ix(l, i); }, Aggregate: function (l, f) { return l.reduce(function (a, b) { return f(a, b); }); }, ToString: function (l) { return str(l); }
      });
      Object.assign(mapM, {
        Add: function (m, k, v) { if (findKey(m, k) !== undefined) throw thrown('ArgumentException', 'An item with the same key has already been added. Key: ' + str(k)); m.set(k, v); },
        ContainsKey: function (m, k) { return findKey(m, k) !== undefined; }, ContainsValue: function (m, v) { return Array.from(m.values()).some(function (x) { return eq(x, v); }); },
        Remove: function (m, k) { var key = findKey(m, k); if (key !== undefined) m.delete(key); return key !== undefined; }, Clear: function (m) { m.clear(); },
        TryGetValue: function (m, k) { var key = findKey(m, k); return key !== undefined; }, GetValueOrDefault: function (m, k, d) { var key = findKey(m, k); return key === undefined ? (d === undefined ? null : d) : m.get(key); }
      });
    } else if (D) {
      Object.assign(strM, {
        toUpperCase: function (s) { return s.toUpperCase(); }, toLowerCase: function (s) { return s.toLowerCase(); }, contains: function (s, x) { return s.indexOf(x) >= 0; },
        startsWith: function (s, x) { return s.startsWith(x); }, endsWith: function (s, x) { return s.endsWith(x); },
        substring: function (s, a, b) { if (b === undefined || b === null) b = s.length; if (a < 0 || b > s.length || a > b) throw thrown('RangeError', 'RangeError: Value not in range: ' + b); return s.substring(a, b); },
        indexOf: function (s, x) { return s.indexOf(x); }, split: function (s, d) { return d === '' ? Array.from(s) : s.split(d); }, trim: function (s) { return s.trim(); },
        replaceAll: function (s, a, b) { return s.split(a).join(b); }, replaceFirst: function (s, a, b) { return s.replace(a, b); }, padLeft: function (s, n, c) { c = c === undefined ? ' ' : c; while (s.length < n) s = c + s; return s; }, padRight: function (s, n, c) { c = c === undefined ? ' ' : c; while (s.length < n) s = s + c; return s; },
        codeUnitAt: function (s, i) { return s.charCodeAt(i); }, toString: function (s) { return s; }, compareTo: function (s, o) { return s < o ? -1 : s > o ? 1 : 0; }, trimLeft: function (s) { return s.replace(/^\s+/, ''); }, trimRight: function (s) { return s.replace(/\s+$/, ''); },
        lastIndexOf: function (s, x) { return s.lastIndexOf(x); }
      });
      Object.assign(listM, {
        add: function (l, x) { if (l.__set) { if (l.some(function (y) { return eq(y, x); })) return false; } l.push(x); return true; }, addAll: function (l, o) { R.__iter(o).forEach(function (x) { l.push(x); }); },
        remove: function (l, x) { var i = l.findIndex(function (y) { return eq(y, x); }); if (i >= 0) l.splice(i, 1); return i >= 0; }, removeAt: function (l, i) { if (!(i >= 0 && i < l.length)) throw oob(i, l.length); return l.splice(i, 1)[0]; }, removeLast: function (l) { return l.pop(); },
        insert: function (l, i, x) { l.splice(i, 0, x); }, contains: function (l, x) { return l.some(function (y) { return eq(y, x); }); }, indexOf: function (l, x) { return l.findIndex(function (y) { return eq(y, x); }); }, clear: function (l) { l.length = 0; },
        sort: function (l, f) { l.sort(lambdaCmp(f)); }, map: function (l, f) { return l.map(function (x) { return f(x); }); }, where: function (l, f) { return l.filter(function (x) { return f(x); }); }, toList: function (l) { return l.slice(); }, toSet: function (l) { return R.__set(l); },
        forEach: function (l, f) { l.forEach(function (x) { f(x); }); }, reduce: function (l, f) { if (!l.length) throw thrown('StateError', 'Bad state: No element'); return l.slice(1).reduce(function (a, b) { return f(a, b); }, l[0]); }, fold: function (l, init, f) { return l.reduce(function (a, b) { return f(a, b); }, init); },
        join: function (l, sep) { return l.map(function (x) { return str(x); }).join(sep === undefined ? '' : sep); }, any: function (l, f) { return l.some(function (x) { return f(x); }); }, every: function (l, f) { return l.every(function (x) { return f(x); }); },
        sublist: function (l, a, b) { return l.slice(a, b === undefined ? l.length : b); }, firstWhere: function (l, f, o) { var r = l.find(function (x) { return f(x); }); if (r === undefined) { if (o && o.orElse) return o.orElse(); throw thrown('StateError', 'Bad state: No element'); } return r; }, indexWhere: function (l, f) { return l.findIndex(function (x) { return f(x); }); },
        take: function (l, n) { return l.slice(0, n); }, skip: function (l, n) { return l.slice(n); }, elementAt: function (l, i) { return R.__ix(l, i); }, toString: function (l) { return str(l); }, expand: function (l, f) { return [].concat.apply([], l.map(function (x) { return R.__iter(f(x)); })); }
      });
      Object.assign(mapM, {
        containsKey: function (m, k) { return findKey(m, k) !== undefined; }, containsValue: function (m, v) { return Array.from(m.values()).some(function (x) { return eq(x, v); }); },
        remove: function (m, k) { var key = findKey(m, k); var old = key === undefined ? null : m.get(key); if (key !== undefined) m.delete(key); return old; }, clear: function (m) { m.clear(); },
        forEach: function (m, f) { m.forEach(function (v, k) { f(k, v); }); }, putIfAbsent: function (m, k, f) { var key = findKey(m, k); if (key === undefined) { var v = f(); m.set(k, v); return v; } return m.get(key); },
        update: function (m, k, f, o) { var key = findKey(m, k); if (key === undefined) { if (o && o.ifAbsent) { m.set(k, o.ifAbsent()); return; } throw thrown('ArgumentError', 'Invalid argument (key): Key not in map.: ' + str(k)); } m.set(key, f(m.get(key))); }, toString: function (m) { return str(m); }
      });
      Object.assign(numM, {
        toString: function (n) { return str(n); }, toStringAsFixed: function (n, d) { return (+n).toFixed(d); }, toInt: function (n) { return Math.trunc(n); }, toDouble: function (n) { return n; },
        round: function (n) { return Math.round(n); }, floor: function (n) { return Math.floor(n); }, ceil: function (n) { return Math.ceil(n); }, abs: function (n) { return Math.abs(n); }, truncate: function (n) { return Math.trunc(n); },
        clamp: function (n, a, b) { return Math.max(a, Math.min(b, n)); }, compareTo: function (n, o) { return n < o ? -1 : n > o ? 1 : 0; }, remainder: function (n, o) { return n % o; }
      });
    }
    // Java/C#: numbers have a few methods too
    if (J) Object.assign(numM, { equals: function (a, b) { return a === b; }, toString: function (n) { return str(n); }, compareTo: function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }, intValue: function (n) { return Math.trunc(n); }, doubleValue: function (n) { return n; } });
    if (CS) Object.assign(numM, { ToString: function (n, f) { return f ? csSpec(n, f) : str(n); }, Equals: function (a, b) { return a === b; }, CompareTo: function (a, b) { return a < b ? -1 : a > b ? 1 : 0; } });
    var resort = function (m) { var ents = Array.from(m).sort(function (a, b) { return sortCmp(a[0], b[0]); }); m.clear(); ents.forEach(function (kv) { m.set(kv[0], kv[1]); }); };

    R.__call = function (o, name, args, opt) {
      if (typeof o === 'function' && Array.isArray(name)) return o.apply(null, name);
      if (o === null || o === undefined) { if (opt) return null; throw nullErr(name + '()'); }
      var tbl = typeof o === 'string' ? strM : isA(o) ? listM : o instanceof Map ? mapM : typeof o === 'number' ? numM : null;
      if (tbl && tbl[name]) return tbl[name].apply(null, [o].concat(args));
      if (o.__sb && SB[name]) return SB[name].apply(null, [o].concat(args));
      if (o.__kv && typeof o[name] === 'function') return o[name].apply(o, args);
      if (o instanceof Exc || o instanceof R.__Exc) { if (/^(getMessage|Message|toString)$/.test(name)) return name === 'toString' ? o.toString() : o.message; }
      if (o.__enum) { if (name === 'name' || name === 'toString') return o.name; if (name === 'ordinal') return o.ordinal; }
      if (o.__scanner && SC[name]) return SC[name].apply(null, args);
      if (o.__random && RND[name]) return RND[name].apply(null, args);
      if (typeof o[name] === 'function') return o[name].apply(o, args);
      if (name === 'toString' || name === 'ToString') return str(o);
      if (name === 'equals' || name === 'Equals') return o === args[0];
      if (name === 'hashCode' || name === 'GetHashCode') return 12345;
      var tn = typeof o === 'string' ? (J ? 'String' : CS ? 'string' : 'String') : isA(o) ? (J ? (o.__jarr ? 'array' : 'ArrayList') : CS ? 'List' : 'List') : o instanceof Map ? (J ? 'HashMap' : CS ? 'Dictionary' : 'Map') : typeName(o);
      throw R.__err(J ? 'error: cannot find symbol: method ' + name + '() in ' + tn : CS ? "error CS1061: '" + tn + "' does not contain a definition for '" + name + "'" : D ? "NoSuchMethodError: Class '" + tn + "' has no instance method '" + name + "'." : o + '.' + name + ' undefined');
    };
    R.__get = function (o, name, opt) {
      if (o === null || o === undefined) { if (opt) return null; throw nullErr(name); }
      if (typeof o === 'string') {
        if (name === 'length' && !J || name === 'Length' && CS) return o.length;
        if (D) { if (name === 'isEmpty') return !o.length; if (name === 'isNotEmpty') return o.length > 0; if (name === 'runes' || name === 'codeUnits') return Array.from(o).map(function (c) { return c.codePointAt(0); }); }
      }
      if (isA(o)) {
        if (J && name === 'length' && o.__jarr) return o.length;
        if (CS && (name === 'Length' || name === 'Count')) return o.length;
        if (D) {
          switch (name) {
            case 'length': return o.length; case 'isEmpty': return !o.length; case 'isNotEmpty': return o.length > 0;
            case 'first': if (!o.length) throw thrown('StateError', 'Bad state: No element'); return o[0];
            case 'last': if (!o.length) throw thrown('StateError', 'Bad state: No element'); return o[o.length - 1];
            case 'reversed': return o.slice().reverse();
          }
        }
      }
      if (o instanceof Map) {
        if (CS) { if (name === 'Count') return o.size; if (name === 'Keys') return Array.from(o.keys()); if (name === 'Values') return Array.from(o.values()); }
        if (D) { if (name === 'length') return o.size; if (name === 'keys') return Array.from(o.keys()); if (name === 'values') return Array.from(o.values()); if (name === 'isEmpty') return !o.size; if (name === 'isNotEmpty') return o.size > 0; if (name === 'entries') return Array.from(o).map(function (kv) { return entry(kv[0], kv[1]); }); }
      }
      if (typeof o === 'number' && D) { if (name === 'isEven') return o % 2 === 0; if (name === 'isOdd') return Math.abs(o % 2) === 1; if (name === 'isNegative') return o < 0; }
      if ((o instanceof Exc || o instanceof R.__Exc) && (name === 'Message' || name === 'message')) return o.message;
      if (o.__sb && name === 'Length') return o.s.length;
      if (name in Object(o) && typeof o[name] !== 'function') return o[name];
      if (typeof o === 'object' && name in o) return o[name];
      var tn = typeof o === 'string' ? 'String' : isA(o) ? 'List' : o instanceof Map ? 'Map' : typeName(o);
      throw R.__err(J ? 'error: cannot find symbol: ' + name + (typeof o === 'string' && name === 'length' ? ' (for text use .length())' : isA(o) && name === 'length' && !o.__jarr ? ' (for a list use .size())' : '') : CS ? "error CS1061: '" + tn + "' does not contain a definition for '" + name + "'" + (isA(o) && name === 'Length' ? ' (for a List use .Count)' : '') : D ? "NoSuchMethodError: Class '" + tn + "' has no instance getter '" + name + "'." : 'undefined field ' + name);
    };

    // ---- StringBuilder, Scanner, Random ----
    var SB = {
      append: function (b, x) { b.s += str(x); return b; }, Append: function (b, x) { b.s += str(x); return b; }, AppendLine: function (b, x) { b.s += (x === undefined ? '' : str(x)) + '\n'; return b; },
      toString: function (b) { return b.s; }, ToString: function (b) { return b.s; }, length: function (b) { return b.s.length; }, reverse: function (b) { b.s = Array.from(b.s).reverse().join(''); return b; },
      insert: function (b, i, x) { b.s = b.s.slice(0, i) + str(x) + b.s.slice(i); return b; }, charAt: function (b, i) { return b.s[i]; }, deleteCharAt: function (b, i) { b.s = b.s.slice(0, i) + b.s.slice(i + 1); return b; }, setLength: function (b, n) { b.s = b.s.slice(0, n); }
    };
    B.__sb = function (s) { return { __sb: 1, s: s === undefined ? '' : str(s) }; };
    var SC = {
      nextLine: function () { var l = readLine(); if (l === null) throw noInput(); return l; },
      next: function () { var t = readToken(); if (t === null) throw noInput(); return t; },
      nextInt: function () { var t = readToken(); if (t === null) throw noInput(); if (!/^[-+]?\d+$/.test(t)) throw thrown('InputMismatchException', 'For input string: "' + t + '"'); return parseInt(t, 10); },
      nextDouble: function () { var t = readToken(); if (t === null) throw noInput(); var v = Number(t); if (isNaN(v)) throw thrown('InputMismatchException', 'For input string: "' + t + '"'); return v; },
      nextLong: function () { return SC.nextInt(); },
      nextBoolean: function () { var t = readToken(); return /^true$/i.test(t || ''); },
      hasNextLine: function () { return bpos < input().length; }, hasNext: function () { var b = input(); var k = bpos; while (k < b.length && /\s/.test(b[k])) k++; return k < b.length; },
      hasNextInt: function () { var save = bpos; var t = readToken(); bpos = save; return t !== null && /^[-+]?\d+$/.test(t); }, close: function () {}
    };
    B.__scanner = function () { return { __scanner: 1 }; };
    var RND = {
      nextInt: function (a, b) { if (b !== undefined) return a + Math.floor(Math.random() * (b - a)); return a === undefined ? Math.floor(Math.random() * 4294967296) - 2147483648 : Math.floor(Math.random() * a); },
      Next: function (a, b) { if (b !== undefined) return a + Math.floor(Math.random() * (b - a)); return Math.floor(Math.random() * (a === undefined ? 2147483647 : a)); },
      nextDouble: function () { return Math.random(); }, NextDouble: function () { return Math.random(); }, nextBool: function () { return Math.random() < 0.5; }, nextBoolean: function () { return Math.random() < 0.5; }
    };
    B.__random = function () { return { __random: 1 }; };

    var parseIntStrict = function (s, who) {
      var t = String(s === null || s === undefined ? '' : s).trim();
      if (!/^[-+]?\d+$/.test(J ? String(s) : t)) {
        if (J) throw thrown('NumberFormatException', 'For input string: "' + s + '"');
        if (CS) throw thrown('FormatException', "The input string '" + s + "' was not in a correct format.");
        if (D) throw thrown('FormatException', 'FormatException: Invalid radix-10 number (at character 1)\n' + s);
      }
      return parseInt(t, 10);
    };
    var parseFloatStrict = function (s) {
      var t = String(s === null || s === undefined ? '' : s).trim(), v = Number(t);
      if (t === '' || isNaN(v)) { if (J) throw thrown('NumberFormatException', 'For input string: "' + s + '"'); if (CS) throw thrown('FormatException', "The input string '" + s + "' was not in a correct format."); throw thrown('FormatException', 'FormatException: Invalid double\n' + s); }
      return v;
    };
    var mathCommon = function (up) {
      var f = function (n) { return up ? n[0].toUpperCase() + n.slice(1) : n; };
      var o = {};
      o[f('abs')] = Math.abs; o[f('sqrt')] = Math.sqrt; o[f('pow')] = Math.pow; o[f('floor')] = Math.floor; o[f('ceil')] = Math.ceil;
      o[f('max')] = function (a, b) { return Math.max(a, b); }; o[f('min')] = function (a, b) { return Math.min(a, b); };
      o[f('sin')] = Math.sin; o[f('cos')] = Math.cos; o[f('tan')] = Math.tan; o[f('log')] = Math.log; o[f('exp')] = Math.exp; o[f('log10')] = Math.log10; o[f('cbrt')] = Math.cbrt; o[f('hypot')] = Math.hypot;
      o[f('atan')] = Math.atan; o[f('atan2')] = Math.atan2; o[f('round')] = function (x, d) { if (d !== undefined) { var p = Math.pow(10, d); return Math.round(x * p) / p; } return up ? (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x)) : Math.round(x); };
      o.PI = Math.PI; o.E = Math.E;
      return o;
    };

    if (J) {
      var printf = function (f) { write(cfmt(f, Array.prototype.slice.call(arguments, 1))); };
      B.System = { out: { println: function (x) { write((x === undefined ? '' : x) + '\n'); }, print: function (x) { write(String(x)); }, printf: printf, format: printf }, exit: function () { throw { __exit: true }; }, currentTimeMillis: function () { return Date.now(); }, nanoTime: function () { return Date.now() * 1e6; }, lineSeparator: function () { return '\n'; } };
      B.System.err = B.System.out;
      B.Math = mathCommon(false);
      B.Math.random = Math.random; B.Math.round = function (x) { return Math.floor(x + 0.5); }; B.Math.signum = Math.sign; B.Math.toRadians = function (d) { return d * Math.PI / 180; };
      B.Math.floorDiv = function (a, b) { return Math.floor(a / b); }; B.Math.floorMod = function (a, b) { return ((a % b) + b) % b; };
      B.Integer = { parseInt: parseIntStrict, valueOf: parseIntStrict, MAX_VALUE: 2147483647, MIN_VALUE: -2147483648, toString: function (n) { return String(n); }, max: Math.max, min: Math.min, sum: function (a, b) { return a + b; }, toBinaryString: function (n) { return (n >>> 0).toString(2); } };
      B.Long = { parseLong: parseIntStrict, MAX_VALUE: 9223372036854775807 };
      B.Double = { parseDouble: parseFloatStrict, valueOf: parseFloatStrict, MAX_VALUE: Number.MAX_VALUE, toString: function (d) { return fmtDouble(d); }, isNaN: isNaN };
      B.Float = B.Double;
      B.Boolean = { parseBoolean: function (s) { return /^true$/i.test(s); } };
      B.String = { valueOf: function (x) { return str(x); }, format: function (f) { return cfmt(f, Array.prototype.slice.call(arguments, 1)); }, join: function (sep, items) { var a = isA(items) ? items : Array.prototype.slice.call(arguments, 1); return a.map(function (x) { return str(x); }).join(sep); } };
      B.Character = {
        isDigit: function (c) { return /^[0-9]$/.test(c); }, isLetter: function (c) { return /^\p{L}$/u.test(c); }, isLetterOrDigit: function (c) { return /^[\p{L}0-9]$/u.test(c); }, isUpperCase: function (c) { return /^\p{Lu}$/u.test(c); }, isLowerCase: function (c) { return /^\p{Ll}$/u.test(c); },
        isWhitespace: function (c) { return /^\s$/.test(c); }, toUpperCase: function (c) { return c.toUpperCase(); }, toLowerCase: function (c) { return c.toLowerCase(); }, getNumericValue: function (c) { return /\d/.test(c) ? +c : -1; }, isAlphabetic: function (c) { return /^\p{L}$/u.test(c); }
      };
      B.Arrays = {
        toString: function (a) { if (a === null) return 'null'; return '[' + a.map(function (x) { return str(x, a.__et === 'double' ? 'double' : null); }).join(', ') + ']'; },
        sort: function (a, f) { a.sort(typeof f === 'function' ? lambdaCmp(f) : sortCmp); }, fill: function (a, v) { a.fill(v); }, asList: function () { var a = arguments.length === 1 && isA(arguments[0]) ? arguments[0] : Array.prototype.slice.call(arguments); return a.slice(); },
        stream: function (a) { return a.slice(); }, copyOf: function (a, n) { var r = a.slice(0, n); while (r.length < n) r.push(0); return R.__jarr(r, a.__et); }, equals: function (a, b) { return a.length === b.length && a.every(function (x, i) { return eq(x, b[i]); }); }, deepToString: function (a) { return '[' + a.map(function (r) { return B.Arrays.toString(r); }).join(', ') + ']'; }
      };
      B.List = { of: function () { return Array.prototype.slice.call(arguments); } };
      B.Set = { of: function () { return R.__set(Array.prototype.slice.call(arguments)); } };
      B.Map = { of: function () { var m = new Map(); for (var i = 0; i < arguments.length; i += 2) m.set(arguments[i], arguments[i + 1]); return m; }, entry: function (k, v) { return entry(k, v); } };
      B.Collections = { sort: function (l, f) { l.sort(typeof f === 'function' ? lambdaCmp(f) : sortCmp); }, reverse: function (l) { l.reverse(); }, max: function (l) { return l.reduce(function (a, b) { return sortCmp(a, b) >= 0 ? a : b; }); }, min: function (l) { return l.reduce(function (a, b) { return sortCmp(a, b) <= 0 ? a : b; }); }, shuffle: function (l) { for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = l[i]; l[i] = l[j]; l[j] = t; } }, frequency: function (l, x) { return l.filter(function (y) { return eq(y, x); }).length; }, swap: function (l, i, j) { var t = l[i]; l[i] = l[j]; l[j] = t; }, emptyList: function () { return []; }, reverseOrder: function () { return function (a, b) { return sortCmp(b, a); }; } };
      B.Collectors = { toList: function () { return null; }, toSet: function () { return null; }, joining: function (sep) { return { __join: sep === undefined ? '' : sep }; } };
      B.Objects = { equals: function (a, b) { return eq(a, b); }, isNull: function (a) { return a === null; } };
      B.Thread = { sleep: function () {} };
    } else if (CS) {
      var wl = function (x) {
        if (arguments.length > 1 && typeof x === 'string') { write(csFormat(x, Array.prototype.slice.call(arguments, 1)) + '\n'); return; }
        write((x === undefined ? '' : x) + '\n');
      };
      var wr = function (x) { if (arguments.length > 1 && typeof x === 'string') { write(csFormat(x, Array.prototype.slice.call(arguments, 1))); return; } write(String(x)); };
      B.Console = { WriteLine: wl, Write: wr, ReadLine: function () { return readLine(); }, Read: function () { var b = input(); return bpos < b.length ? b.charCodeAt(bpos++) : -1; }, ReadKey: function () { return null; }, Clear: function () {} };
      B.Math = mathCommon(true);
      B.Math.Round = function (x, d) { var p = Math.pow(10, d || 0), v = x * p, r = Math.round(v); if (Math.abs(v % 1) === 0.5) r = 2 * Math.round(v / 2); return r / p; };
      B.Math.Clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); }; B.Math.Sign = Math.sign; B.Math.Truncate = Math.trunc;
      var parsers = { Parse: parseIntStrict, TryParse: function (s) { return /^\s*[-+]?\d+\s*$/.test(s || ''); }, MaxValue: 2147483647, MinValue: -2147483648 };
      B.int = parsers; B.Int32 = parsers; B.long = parsers;
      B.double = { Parse: parseFloatStrict, TryParse: function (s) { return !isNaN(Number(s)) && String(s).trim() !== ''; }, MaxValue: Number.MAX_VALUE, NaN: NaN, PositiveInfinity: Infinity };
      B.Double = B.double; B.decimal = B.double; B.float = B.double;
      B.bool = { Parse: function (s) { if (/^true$/i.test(s)) return true; if (/^false$/i.test(s)) return false; throw thrown('FormatException', "String '" + s + "' was not recognized as a valid Boolean."); } };
      B.Convert = { ToInt32: function (x) { if (typeof x === 'string') return parseIntStrict(x); return Math.round(x); }, ToDouble: function (x) { return typeof x === 'string' ? parseFloatStrict(x) : +x; }, ToString: function (x) { return str(x); }, ToBoolean: function (x) { return typeof x === 'string' ? /^true$/i.test(x) : !!x; }, ToDecimal: function (x) { return typeof x === 'string' ? parseFloatStrict(x) : +x; }, ToChar: function (x) { return String.fromCharCode(x); } };
      B.string = { Join: function (sep, items) { var a = isA(items) ? items : Array.prototype.slice.call(arguments, 1); return a.map(function (x) { return str(x); }).join(sep); }, IsNullOrEmpty: function (s) { return s === null || s === undefined || s === ''; }, IsNullOrWhiteSpace: function (s) { return s === null || s === undefined || !String(s).trim(); }, Format: function (f) { return csFormat(f, Array.prototype.slice.call(arguments, 1)); }, Concat: function () { return Array.prototype.map.call(arguments, function (x) { return str(x); }).join(''); }, Empty: '' };
      B.String = B.string;
      B.char = { IsDigit: function (c) { return /^[0-9]$/.test(c); }, IsLetter: function (c) { return /^\p{L}$/u.test(c); }, IsUpper: function (c) { return /^\p{Lu}$/u.test(c); }, IsLower: function (c) { return /^\p{Ll}$/u.test(c); }, ToUpper: function (c) { return c.toUpperCase(); }, ToLower: function (c) { return c.toLowerCase(); }, IsWhiteSpace: function (c) { return /^\s$/.test(c); }, IsLetterOrDigit: function (c) { return /^[\p{L}0-9]$/u.test(c); }, GetNumericValue: function (c) { return /\d/.test(c) ? +c : -1; } };
      B.Char = B.char;
      B.Array = { Sort: function (a) { a.sort(sortCmp); }, Reverse: function (a) { a.reverse(); }, IndexOf: function (a, x) { return a.findIndex(function (y) { return eq(y, x); }); } };
      B.Enumerable = { Range: function (a, n) { var r = []; for (var i = 0; i < n; i++) r.push(a + i); return r; }, Repeat: function (x, n) { var r = []; for (var i = 0; i < n; i++) r.push(x); return r; } };
      B.Thread = { Sleep: function () {} };
    } else if (D) {
      B.print = function (x) { write((x === undefined ? 'null' : x) + '\n'); };
      B.stdout = { write: function (x) { write(String(x)); }, writeln: function (x) { write((x === undefined ? '' : x) + '\n'); } };
      B.stdin = { readLineSync: function () { return readLine(); } };
      B.int = { parse: function (s) { var t = String(s).trim(); if (!/^[-+]?\d+$/.test(t)) throw thrown('FormatException', 'FormatException: Invalid radix-10 number (at character 1)\n' + s + '\n^'); return parseInt(t, 10); }, tryParse: function (s) { var t = String(s).trim(); return /^[-+]?\d+$/.test(t) ? parseInt(t, 10) : null; } };
      B.double = { parse: parseFloatStrict, tryParse: function (s) { var v = Number(String(s).trim()); return String(s).trim() === '' || isNaN(v) ? null : v; }, infinity: Infinity, nan: NaN };
      B.num = { parse: parseFloatStrict };
      B.String = { fromCharCode: function (c) { return String.fromCharCode(c); }, fromCharCodes: function (a) { return String.fromCharCode.apply(null, a); } };
      B.List = { filled: function (n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }, generate: function (n, f) { var a = []; for (var i = 0; i < n; i++) a.push(f(i)); return a; }, from: function (x) { return R.__iter(x).slice(); }, empty: function () { return []; } };
      B.Map = { from: function (m) { return new Map(m); }, fromIterables: function (a, b) { var m = new Map(); a.forEach(function (k, i) { m.set(k, b[i]); }); return m; } };
      var dm = mathCommon(false); dm.pi = Math.PI; dm.e = Math.E; dm.max = function (a, b) { return Math.max(a, b); }; dm.min = function (a, b) { return Math.min(a, b); };
      dm.Random = function () { return { nextInt: function (n) { return Math.floor(Math.random() * n); }, nextDouble: Math.random, nextBool: function () { return Math.random() < 0.5; } }; };
      B.math = dm; B.Math = dm;
      B.max = function (a, b) { return Math.max(a, b); }; B.min = function (a, b) { return Math.min(a, b); };
      B.identical = function (a, b) { return a === b; };
      B.DateTime = { now: function () { return { year: 2026, month: 1, day: 1 }; } };
    } else if (GO) {
      var sprintArgs = function (args, ln) {
        var out = '';
        args.forEach(function (a, i) {
          if (i > 0 && (ln || (typeof a !== 'string' && typeof args[i - 1] !== 'string'))) out += ' ';
          out += str(a);
        });
        return out;
      };
      var scanVal = function (t, tok) {
        if (t === 'int') { if (!/^[-+]?\d+$/.test(tok)) return [0, false]; return [parseInt(tok, 10), true]; }
        if (t === 'double') { var v = Number(tok); return isNaN(v) ? [0, false] : [v, true]; }
        if (t === 'bool') return [tok === 'true', true];
        return [tok, true];
      };
      B.fmt = {
        Println: function () { write(sprintArgs(Array.prototype.slice.call(arguments), true) + '\n'); },
        Print: function () { write(sprintArgs(Array.prototype.slice.call(arguments), false)); },
        Printf: function (f) { write(cfmt(f, Array.prototype.slice.call(arguments, 1))); },
        Sprintf: function (f) { return cfmt(f, Array.prototype.slice.call(arguments, 1)); },
        Sprint: function () { return sprintArgs(Array.prototype.slice.call(arguments), false); },
        Sprintln: function () { return sprintArgs(Array.prototype.slice.call(arguments), true) + '\n'; },
        Errorf: function (f) { return thrown('error', cfmt(f, Array.prototype.slice.call(arguments, 1))); },
        Scan: function (types) { return types.map(function (t) { var tok = readToken(); return tok === null ? (t === 'string' ? '' : 0) : scanVal(t, tok)[0]; }); },
        Scanln: function (types) {
          var l = readLine(); var toks = l === null ? [] : l.trim().split(/\s+/).filter(Boolean);
          return types.map(function (t, i) { return toks[i] === undefined ? (t === 'string' ? '' : 0) : scanVal(t, toks[i])[0]; });
        }
      };
      B.fmt.Scanf = function (types) { return B.fmt.Scan(types); };
      var newErr = function (m) { var e = thrown('error', m); e.Error = function () { return m; }; e.toString = function () { return m; }; return e; };
      B.errors = { New: newErr };
      B.fmt.Errorf = function (f) { return newErr(cfmt(f, Array.prototype.slice.call(arguments, 1))); };
      B.strings = {
        ToUpper: function (s) { return s.toUpperCase(); }, ToLower: function (s) { return s.toLowerCase(); }, Contains: function (s, x) { return s.indexOf(x) >= 0; }, HasPrefix: function (s, x) { return s.startsWith(x); }, HasSuffix: function (s, x) { return s.endsWith(x); },
        Index: function (s, x) { return s.indexOf(x); }, LastIndex: function (s, x) { return s.lastIndexOf(x); }, Split: function (s, d) { return d === '' ? Array.from(s) : s.split(d); }, Fields: function (s) { return s.trim().split(/\s+/).filter(Boolean); },
        Join: function (a, d) { return a.join(d); }, Repeat: function (s, n) { return R.__rep(s, n); }, Replace: function (s, a, b, n) { if (n < 0) return s.split(a).join(b); var out = s; for (var i = 0; i < n; i++) out = out.replace(a, b); return out; }, ReplaceAll: function (s, a, b) { return s.split(a).join(b); },
        TrimSpace: function (s) { return s.trim(); }, Trim: function (s, cut) { var re = new RegExp('^[' + cut.replace(/[\]\\^-]/g, '\\$&') + ']+|[' + cut.replace(/[\]\\^-]/g, '\\$&') + ']+$', 'g'); return s.replace(re, ''); }, TrimPrefix: function (s, p) { return s.startsWith(p) ? s.slice(p.length) : s; }, TrimSuffix: function (s, p) { return s.endsWith(p) ? s.slice(0, s.length - p.length) : s; },
        Count: function (s, x) { return x === '' ? Array.from(s).length + 1 : s.split(x).length - 1; }, EqualFold: function (a, b) { return a.toLowerCase() === b.toLowerCase(); }, Title: function (s) { return s.replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }, Compare: function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }
      };
      B.strconv = {
        Itoa: function (n) { return String(n); },
        Atoi: function (s) { if (!/^[-+]?\d+$/.test(s)) return R.__multi([0, newErr('strconv.Atoi: parsing ' + JSON.stringify(s) + ': invalid syntax')]); return R.__multi([parseInt(s, 10), null]); },
        ParseFloat: function (s) { var v = Number(s); if (String(s).trim() === '' || isNaN(v)) return R.__multi([0, newErr('strconv.ParseFloat: parsing ' + JSON.stringify(s) + ': invalid syntax')]); return R.__multi([v, null]); },
        FormatFloat: function (f, c, p) { return p < 0 ? String(f) : (+f).toFixed(p); }, Quote: function (s) { return JSON.stringify(s); }, ParseBool: function (s) { return R.__multi([s === 'true', null]); }, FormatInt: function (n, b) { return n.toString(b); }
      };
      var gm = mathCommon(true); gm.Pi = Math.PI; gm.E = Math.E; gm.Inf = function (s) { return s >= 0 ? Infinity : -Infinity; }; gm.MaxInt = 9223372036854775807; gm.MaxInt64 = 9223372036854775807; gm.MaxInt32 = 2147483647; gm.MinInt = -9223372036854775808;
      gm.Mod = function (a, b) { return a % b; }; gm.Trunc = Math.trunc; gm.Round = function (x) { return x < 0 ? -Math.round(-x) : Math.round(x); };
      B.math = gm;
      B.sort = { Ints: function (a) { a.sort(function (x, y) { return x - y; }); }, Strings: function (a) { a.sort(); }, Float64s: function (a) { a.sort(function (x, y) { return x - y; }); }, Slice: function (a, less) { a.sort(function (x, y) { var i = a.indexOf(x), j = a.indexOf(y); return less(i, j) ? -1 : less(j, i) ? 1 : 0; }); } };
      B.sort.Slice = function (a, less) { var idx = a.map(function (_, i) { return i; }); var copy = a.slice(); idx.sort(function (i, j) { var save = a.slice(); a[0] = copy[i]; a[1] = copy[j]; var r = less(0, 1) ? -1 : less(1, 0) ? 1 : 0; for (var k = 0; k < a.length; k++) a[k] = save[k]; return r; }); for (var k = 0; k < a.length; k++) a[k] = copy[idx[k]]; };
      B.slices = { Sort: function (a) { a.sort(sortCmp); }, Contains: function (a, x) { return a.some(function (y) { return eq(y, x); }); }, Index: function (a, x) { return a.findIndex(function (y) { return eq(y, x); }); }, Max: function (a) { return Math.max.apply(null, a); }, Min: function (a) { return Math.min.apply(null, a); }, Reverse: function (a) { a.reverse(); } };
      B.os = { Stdin: { __stdin: true }, Exit: function () { throw { __exit: true }; }, Args: [] };
      B.bufio = {
        NewReader: function () { return { ReadString: function () { var l = readLine(); return R.__multi([l === null ? '' : l + '\n', l === null ? newErr('EOF') : null]); } }; },
        NewScanner: function () { var cur = ''; return { Scan: function () { var l = readLine(); if (l === null) return false; cur = l; return true; }, Text: function () { return cur; } }; },
        ScanWords: null
      };
      B.time = { Now: function () { return { Year: function () { return 2026; } }; }, Sleep: function () {}, Second: 1, Millisecond: 1 };
      B.unicode = { IsUpper: function (r) { var c = String.fromCodePoint(r); return /\p{Lu}/u.test(c); }, IsLower: function (r) { return /\p{Ll}/u.test(String.fromCodePoint(r)); }, IsDigit: function (r) { return /[0-9]/.test(String.fromCodePoint(r)); }, IsLetter: function (r) { return /\p{L}/u.test(String.fromCodePoint(r)); }, ToUpper: function (r) { return String.fromCodePoint(r).toUpperCase().codePointAt(0); }, ToLower: function (r) { return String.fromCodePoint(r).toLowerCase().codePointAt(0); }, IsSpace: function (r) { return /\s/.test(String.fromCodePoint(r)); } };
      B.rand = { Intn: function (n) { return Math.floor(Math.random() * n); }, Float64: Math.random };
    }
    R.__B = B;
    return R;
  }

  /* ---------------- compile ---------------- */
  var RUNTIME_KEYS = Object.keys(makeRuntime('java', { log: function () {} }, function () { return null; }));
  function compile(lang, code) {
    var toks = lex(String(code || ''), lang);
    var p = new Parser(toks, lang);
    var items = p.program();
    var info = { classes: {}, funcs: {}, globals: {}, enums: {} };
    var g = new Gen(lang, info);
    var body = g.program(items);
    return 'const __R = Langs3.runtime(' + JSON.stringify(lang) + ', console, prompt);\nconst { ' + RUNTIME_KEYS.join(', ') + ' } = __R;\n' +
      'try {\n' + body + '} catch (e) {\n  if (e && e.__exit) {} else {\n  __flush();\n  if (e && e.type && e.message !== undefined && !e.fromLang) { const __m = e.full || (' + JSON.stringify(lang) + ' === "java" ? \'Exception in thread "main" \' + e.toString() : ' + JSON.stringify(lang) + ' === "csharp" ? "Unhandled exception. " + e.toString() : ' + JSON.stringify(lang) + ' === "dart" ? "Unhandled exception:\\n" + e.toString() : "panic: " + e.message); const __x = new Error(__m); __x.lang = 1; __x.__l = __line(); throw __x; }\n  if (e && typeof e === "object" && !e.__l) { e.__l = __line(); }\n  throw e; }\n} finally { __flush(); }';
  }

  function fixError(lang, err) {
    if (!err) return err;
    var m, s = String(err);
    if (/^SyntaxError/.test(s)) return 'Something in this code isn\'t valid ' + NAME[lang] + ' (or it uses a part the learning version doesn\'t have yet).';
    s = s.replace(/^(Uncaught )?\w*Error:\s*/, '');
    if ((m = s.match(/^(\w+) is not defined/))) {
      var w = m[1].replace(/_$/, '');
      return lang === 'java' ? 'error: cannot find symbol: variable ' + w : lang === 'csharp' ? "error CS0103: The name '" + w + "' does not exist in the current context" : lang === 'dart' ? "Error: Undefined name '" + w + "'." : 'undefined: ' + w;
    }
    if ((m = s.match(/Cannot access '(\w+)' before initialization/))) return lang === 'java' ? 'error: variable ' + m[1] + ' might not have been initialized' : lang === 'csharp' ? "error CS0841: Cannot use local variable '" + m[1] + "' before it is declared" : "Error: Local variable '" + m[1] + "' can't be referenced before it is declared.";
    if (/Assignment to constant/.test(s)) return lang === 'java' ? 'error: cannot assign a value to final variable' : 'You can\'t change this value.';
    if ((m = s.match(/(\S+) is not a function/))) return lang === 'java' ? 'error: cannot find symbol: method ' + m[1].replace(/^.*\./, '') : lang === 'csharp' ? 'error: ' + m[1] + " isn't a method." : m[1] + " isn't a function.";
    if (/Maximum call stack/.test(s)) return lang === 'java' ? 'Exception in thread "main" java.lang.StackOverflowError' : 'Stack overflow: a function kept calling itself.';
    if (/Cannot read propert|undefined|null/.test(s) && /TypeError|Cannot/.test(s)) return (lang === 'java' ? 'Exception in thread "main" java.lang.NullPointerException' : lang === 'csharp' ? 'System.NullReferenceException: Object reference not set to an instance of an object.' : lang === 'dart' ? 'Null check failed: something was null.' : 'panic: runtime error: invalid memory address or nil pointer dereference') + '\n(' + s + ')';
    return s;
  }

  G.Langs3 = {
    runtime: makeRuntime,
    compile: function (lang, code) {
      try { return { js: compile(lang, code) }; }
      catch (e) { if (e instanceof PErr) return { err: (e.line ? 'Line ' + e.line + ': ' : '') + e.message }; return { err: 'Error: ' + (e && e.message || e) }; }
    },
    fixError: fixError
  };
})();
