/* Learning version of Elixir (scripts, like `elixir main.exs`) for the lessons.
   Modules with def/defp (multi-clause, guards, defaults), pattern matching, pin, anonymous fns, captures,
   pipes, if/unless/case/cond/for/try, lists, tuples, maps, keyword lists, ranges, string interpolation,
   and the common parts of Kernel, IO, Enum, String, Integer, Float, Map, List, Tuple, Keyword.
   Elixir.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;

  /* ---------- values ---------- */
  function Atom(name) { this.name = name; }
  var ATOMS = Object.create(null);
  function atom(n) { if (n === 'true') return true; if (n === 'false') return false; if (n === 'nil') return null; return ATOMS[n] || (ATOMS[n] = new Atom(n)); }
  function Tuple(items) { this.items = items; }
  function EMap(entries) { this.m = new Map(); if (entries) for (var i = 0; i < entries.length; i++) this.m.set(hkey(entries[i][0]), entries[i]); }
  EMap.prototype.get = function (k) { var e = this.m.get(hkey(k)); return e ? e[1] : undefined; };
  EMap.prototype.has = function (k) { return this.m.has(hkey(k)); };
  EMap.prototype.put = function (k, v) { var n = new EMap(); n.m = new Map(this.m); n.m.set(hkey(k), [k, v]); return n; };
  EMap.prototype.del = function (k) { var n = new EMap(); n.m = new Map(this.m); n.m.delete(hkey(k)); return n; };
  EMap.prototype.entries = function () { return Array.from(this.m.values()).sort(function (a, b) { return cmpTerm(a[0], b[0]); }); };
  EMap.prototype.size = function () { return this.m.size; };
  function Range(first, last, step) { this.first = first; this.last = last; this.step = step; }
  function Fun(clauses, env, mod, arity, name) { this.clauses = clauses; this.env = env; this.mod = mod; this.arity = arity; this.name = name; }
  function NativeFun(fn, arity, name) { this.fn = fn; this.arity = arity; this.name = name; }
  function Regex(src, flags) { this.src = src; this.flags = flags; this.re = new RegExp(src, flags.replace(/[^imsu]/g, '')); }
  function Exc(type, message, extra) { this.type = type; this.message = message; this.extra = extra || {}; }
  function Throw(v) { this.v = v; }
  function TailCall(f, args) { this.f = f; this.args = args; }
  function CompileErr(msg, line) { this.message = msg; this.line = line; }

  function hkey(k) {
    if (typeof k === 'bigint') return 'i' + k;
    if (typeof k === 'number') return 'f' + k;
    if (typeof k === 'string') return 's' + k;
    if (k instanceof Atom) return 'a' + k.name;
    if (k === true || k === false || k === null) return 'a' + String(k);
    return 'o' + inspect(k);
  }
  function isNum(x) { return typeof x === 'bigint' || typeof x === 'number'; }
  function truthy(x) { return x !== false && x !== null && x !== undefined; }
  function typeRank(x) {
    if (isNum(x)) return 0;
    if (x instanceof Atom || x === true || x === false || x === null) return 1;
    if (x instanceof Fun || x instanceof NativeFun) return 3;
    if (x instanceof Tuple) return 6;
    if (x instanceof EMap) return 7;
    if (Array.isArray(x)) return 8;
    if (typeof x === 'string') return 9;
    return 5;
  }
  function atomName(x) { return x instanceof Atom ? x.name : String(x); }
  function cmpTerm(a, b) {
    var ra = typeRank(a), rb = typeRank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    switch (ra) {
      case 0: { if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0; var x = Number(a), y = Number(b); return x < y ? -1 : x > y ? 1 : 0; }
      case 1: { var p = atomName(a), q = atomName(b); return p < q ? -1 : p > q ? 1 : 0; }
      case 6: { if (a.items.length !== b.items.length) return a.items.length < b.items.length ? -1 : 1; for (var i = 0; i < a.items.length; i++) { var c = cmpTerm(a.items[i], b.items[i]); if (c) return c; } return 0; }
      case 7: { if (a.size() !== b.size()) return a.size() < b.size() ? -1 : 1; var ea = a.entries(), eb = b.entries(); for (var j = 0; j < ea.length; j++) { var c2 = cmpTerm(ea[j][0], eb[j][0]) || cmpTerm(ea[j][1], eb[j][1]); if (c2) return c2; } return 0; }
      case 8: { for (var k = 0; k < a.length && k < b.length; k++) { var c3 = cmpTerm(a[k], b[k]); if (c3) return c3; } return a.length < b.length ? -1 : a.length > b.length ? 1 : 0; }
      case 9: return a < b ? -1 : a > b ? 1 : 0;
    }
    return 0;
  }
  function eqTerm(a, b, strict) {
    if (strict) { if (typeof a !== typeof b && isNum(a) && isNum(b)) return false; }
    if (isNum(a) && isNum(b)) return Number(a) === Number(b) && (typeof a === typeof b || !strict);
    return cmpTerm(a, b) === 0 && typeRank(a) === typeRank(b);
  }

  /* ---------- formatting ---------- */
  function fmtFloat(x) {
    if (x !== x || !isFinite(x)) return String(x);
    if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
    var neg = x < 0, s = Math.abs(x).toExponential(), m = /^(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
    var digits = m[1] + (m[2] || ''), exp = parseInt(m[3], 10), n = digits.length, fixed;
    if (exp >= 0) {
      if (n - 1 <= exp) fixed = digits + '0'.repeat(exp - (n - 1)) + '.0';
      else fixed = digits.slice(0, exp + 1) + '.' + digits.slice(exp + 1);
    } else fixed = '0.' + '0'.repeat(-exp - 1) + digits;
    var sci = digits[0] + '.' + (digits.slice(1) || '0') + 'e' + exp;
    var r = sci.length < fixed.length ? sci : fixed;
    return (neg ? '-' : '') + r;
  }
  function atomNeedsQuote(n) { return !/^[a-zA-Z_][a-zA-Z0-9_@]*[?!]?$/.test(n) && !/^(\+|-|\*|\/|==|!=|<|>|<=|>=|\+\+|--|<>|&&|\|\||!|\.\.|\|>)$/.test(n); }
  function inspectStr(s) { return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/#\{/g, '\\#{') + '"'; }
  function isPrintableList(a) { return a.length > 0 && a.every(function (c) { return typeof c === 'bigint' && ((c >= 32n && c <= 126n) || c === 10n || c === 9n || c === 13n); }); }
  function isKeyword(a) { return a.length > 0 && a.every(function (t) { return t instanceof Tuple && t.items.length === 2 && t.items[0] instanceof Atom; }); }
  function kwKey(n) { return (atomNeedsQuote(n) ? inspectStr(n) : n) + ': '; }
  function inspect(x, opts) {
    if (x === null) return 'nil';
    if (x === true) return 'true';
    if (x === false) return 'false';
    if (typeof x === 'bigint') return x.toString();
    if (typeof x === 'number') return fmtFloat(x);
    if (typeof x === 'string') return inspectStr(x);
    if (x instanceof Atom) { if (/^[A-Z]/.test(x.name) && /^[A-Z][\w.]*$/.test(x.name)) return x.name.replace(/^Elixir\./, ''); return ':' + (atomNeedsQuote(x.name) ? inspectStr(x.name) : x.name); }
    if (Array.isArray(x)) {
      if (!(opts && opts.charlists === false) && isPrintableList(x)) return '~c"' + x.map(function (c) { var ch = String.fromCharCode(Number(c)); return ch === '"' ? '\\"' : ch === '\\' ? '\\\\' : ch === '\n' ? '\\n' : ch === '\t' ? '\\t' : ch; }).join('') + '"';
      if (isKeyword(x)) return '[' + x.map(function (t) { return kwKey(t.items[0].name) + inspect(t.items[1], opts); }).join(', ') + ']';
      return '[' + x.map(function (e) { return inspect(e, opts); }).join(', ') + ']';
    }
    if (x instanceof Tuple) return '{' + x.items.map(function (e) { return inspect(e, opts); }).join(', ') + '}';
    if (x instanceof EMap) {
      if (x.has(atom('__struct__'))) { var sn = atomName(x.get(atom('__struct__'))); return '%' + sn.replace(/^Elixir\./, '') + '{' + x.entries().filter(function (e) { return !(e[0] instanceof Atom && e[0].name === '__struct__'); }).map(function (e) { return kwKey(e[0].name) + inspect(e[1], opts); }).join(', ') + '}'; }
      var es = x.entries(), allAtoms = es.every(function (e) { return e[0] instanceof Atom; });
      if (allAtoms) return '%{' + es.map(function (e) { return kwKey(e[0].name) + inspect(e[1], opts); }).join(', ') + '}';
      var nonAtom = es.filter(function (e) { return !(e[0] instanceof Atom); }), atoms = es.filter(function (e) { return e[0] instanceof Atom; });
      return '%{' + nonAtom.map(function (e) { return inspect(e[0], opts) + ' => ' + inspect(e[1], opts); }).concat(atoms.map(function (e) { return kwKey(e[0].name) + inspect(e[1], opts); })).join(', ') + '}';
    }
    if (x instanceof Range) return inspect(x.first) + '..' + inspect(x.last) + (x.step !== 1n && !(x.step === -1n && x.first > x.last && x.implicitStep) ? '//' + inspect(x.step) : '');
    if (x instanceof Fun || x instanceof NativeFun) return '#Function<' + (x.name ? x.name : 'anonymous') + '/' + x.arity + '>';
    if (x instanceof Regex) return '~r/' + x.src + '/' + x.flags;
    if (x instanceof Exc) return '%' + x.type + '{message: ' + inspectStr(x.message) + '}';
    return String(x);
  }
  function toStr(x, who) {
    if (typeof x === 'string') return x;
    if (typeof x === 'bigint') return x.toString();
    if (typeof x === 'number') return fmtFloat(x);
    if (x === null) return '';
    if (x === true || x === false) return String(x);
    if (x instanceof Atom) return x.name.replace(/^Elixir\./, '');
    if (Array.isArray(x)) return x.map(function (e) { if (typeof e === 'bigint') return String.fromCodePoint(Number(e)); if (typeof e === 'string') return e; if (Array.isArray(e)) return toStr(e, who); throw new Exc('ArgumentError', 'errors were found at the given arguments:\n\n  * 1st argument: not valid character data (an iodata term)'); }).join('');
    if (x instanceof Exc) return x.message;
    throw new Exc('Protocol.UndefinedError', 'protocol String.Chars not implemented for ' + inspect(x) + ' of type ' + typeName(x));
  }
  function typeName(x) { if (x instanceof Tuple) return 'Tuple'; if (x instanceof EMap) return 'Map'; if (Array.isArray(x)) return 'List'; if (x instanceof Fun) return 'Function'; return 'Term'; }

  /* ---------- lexer ---------- */
  var RESERVED = { do: 1, end: 1, fn: 1, else: 1, after: 1, rescue: 1, catch: 1, when: 1, and: 1, or: 1, not: 1, in: 1, true: 1, false: 1, nil: 1 };
  var OPS3 = ['===', '!==', '|||', '&&&', '<<<', '>>>', '<~>', '...', '\\\\'];
  var OPS2 = ['|>', '<>', '++', '--', '==', '!=', '<=', '>=', '&&', '||', '->', '<-', '=>', '::', '..', '//', '=~', '**', '%{'];
  var OPS1 = '+-*/=<>!^&|.,;:()[]{}%@~';
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1, sp = true, nl = false;
    function push(k, v, extra) { var t = { k: k, v: v, line: line, sp: sp, nl: nl }; if (extra) for (var x in extra) t[x] = extra[x]; toks.push(t); sp = false; nl = false; }
    function readString(q, isHeredoc) {
      var parts = [], cur = '';
      for (;;) {
        if (i >= n) throw new CompileErr('missing terminator: ' + (isHeredoc ? '"""' : q), line);
        var c = src[i];
        if (isHeredoc ? src.substr(i, 3) === '"""' : c === q) { i += isHeredoc ? 3 : 1; break; }
        if (c === '\\') { var e = src[i + 1]; i += 2; cur += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === '0' ? '\0' : e === 'e' ? '\x1b' : e === 's' ? ' ' : e === '\n' ? (line++, '') : e; continue; }
        if (c === '#' && src[i + 1] === '{' && q !== "'x") {
          var depth = 1, j = i + 2, sl = line;
          while (j < n && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; else if (src[j] === '"') { j++; while (j < n && src[j] !== '"') { if (src[j] === '\\') j++; j++; } } if (src[j] === '\n') line++; if (depth) j++; }
          if (cur) parts.push(cur); cur = '';
          parts.push({ src: src.slice(i + 2, j), line: sl });
          i = j + 1; continue;
        }
        if (c === '\n') line++;
        cur += c; i++;
      }
      if (cur || !parts.length) parts.push(cur);
      return parts;
    }
    while (i < n) {
      var c = src[i], m;
      if (c === '\n') { line++; i++; if (toks.length && toks[toks.length - 1].k !== 'nl') push('nl', '\n'); sp = true; nl = true; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; sp = true; continue; }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '\\' && src[i + 1] === '\n') { i += 2; line++; sp = true; continue; }
      if ((m = /^0x[0-9a-fA-F_]+|^0b[01_]+|^0o[0-7_]+/.exec(src.slice(i)))) { push('int', BigInt(m[0].replace(/_/g, ''))); i += m[0].length; continue; }
      if ((m = /^\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?/.exec(src.slice(i)))) {
        var txt = m[0].replace(/_/g, '');
        if (m[1] || m[2]) { if (!m[1] && m[2]) { push('int', BigInt(txt.replace(/[eE].*/, ''))); i += m[0].length - m[2].length; continue; } push('float', parseFloat(txt)); }
        else push('int', BigInt(txt));
        i += m[0].length; continue;
      }
      if (c === '?' && i + 1 < n && /\S/.test(src[i + 1])) { var ch = src[i + 1]; if (ch === '\\') { push('int', BigInt(({ n: 10, t: 9, s: 32, '\\': 92 })[src[i + 2]] || src.charCodeAt(i + 2))); i += 3; } else { push('int', BigInt(src.codePointAt(i + 1))); i += 2; } continue; }
      if (src.substr(i, 3) === '"""') { var e1 = src.indexOf('\n', i); i = e1 + 1; line++; var raw = readString('"', true); var lines = raw.map(function (p) { return p; }); toks.push({ k: 'str', parts: dedentHeredoc(lines), line: line, sp: sp, nl: nl }); sp = false; nl = false; continue; }
      if (c === '"') { i++; var ps = readString('"'); push('str', null, { parts: ps }); continue; }
      if (c === "'") { i++; var cs = readString("'"); push('charlist', null, { parts: cs }); continue; }
      if (c === '~' && /[a-zA-Z]/.test(src[i + 1] || '')) {
        var sg = src[i + 1], open = src[i + 2], close = { '(': ')', '[': ']', '{': '}', '<': '>', '/': '/', '|': '|', '"': '"', "'": "'" }[open];
        if (!close) throw new CompileErr('invalid sigil delimiter', line);
        var j2 = i + 3, body = '';
        while (j2 < n && src[j2] !== close) { if (src[j2] === '\\' && src[j2 + 1] === close) { body += close; j2 += 2; continue; } body += src[j2++]; }
        j2++;
        var mods = /^[a-z]*/.exec(src.slice(j2))[0];
        push('sigil', sg, { body: body, mods: mods }); i = j2 + mods.length; continue;
      }
      if (c === ':' && src[i + 1] === '"') { i += 2; var ap = readString('"'); push('atom', ap.join('')); continue; }
      if (c === ':' && (m = /^:([a-zA-Z_][a-zA-Z0-9_@]*[?!]?)/.exec(src.slice(i)))) { push('atom', m[1]); i += m[0].length; continue; }
      if (c === ':' && (m = /^:(\+\+|--|<>|==|!=|<=|>=|&&|\|\||\+|-|\*|\/|<|>|!)/.exec(src.slice(i))) && src[i + 1] !== ':') { push('atom', m[1]); i += m[0].length; continue; }
      if ((m = /^[a-z_][a-zA-Z0-9_]*[?!]?/.exec(src.slice(i)))) {
        var w = m[0];
        if (src[i + w.length] === ':' && src[i + w.length + 1] !== ':' ) { push('kw', w); i += w.length + 1; continue; }
        push('id', w); i += w.length; continue;
      }
      if ((m = /^[A-Z][a-zA-Z0-9_]*/.exec(src.slice(i)))) {
        if (src[i + m[0].length] === ':' && src[i + m[0].length + 1] !== ':') { push('kw', m[0]); i += m[0].length + 1; continue; }
        push('alias', m[0]); i += m[0].length; continue;
      }
      if (c === '&' && /\d/.test(src[i + 1] || '')) { m = /^&(\d+)/.exec(src.slice(i)); push('capvar', parseInt(m[1], 10)); i += m[0].length; continue; }
      var op = null, k2;
      for (k2 = 0; k2 < OPS3.length; k2++) if (src.substr(i, OPS3[k2].length) === OPS3[k2]) { op = OPS3[k2]; break; }
      if (!op) for (k2 = 0; k2 < OPS2.length; k2++) if (src.substr(i, 2) === OPS2[k2]) { op = OPS2[k2]; break; }
      if (!op && OPS1.indexOf(c) >= 0) op = c;
      if (!op) throw new CompileErr('unexpected token: "' + c + '"', line);
      if (op === ';') { if (toks.length && toks[toks.length - 1].k !== 'nl') push('nl', ';'); i++; continue; }
      push('op', op); i += op.length;
    }
    push('nl', '\n'); push('eof', '');
    return toks;
  }
  function dedentHeredoc(parts) {
    // the last line holds the indentation of the closing """
    var text = parts.map(function (p) { return typeof p === 'string' ? p : '\u0000' + JSON.stringify(p) + '\u0001'; }).join('');
    var lines = text.split('\n'), last = lines.pop(), ind = /^ */.exec(last)[0].length;
    var out = lines.map(function (l) { var k = 0; while (k < ind && l[k] === ' ') k++; return l.slice(k); }).join('\n') + '\n';
    var res = [], re = /\u0000(.*?)\u0001/g, pos = 0, m;
    while ((m = re.exec(out))) { if (m.index > pos) res.push(out.slice(pos, m.index)); res.push(JSON.parse(m[1])); pos = re.lastIndex; }
    if (pos < out.length) res.push(out.slice(pos));
    return res.length ? res : [''];
  }

  /* ---------- parser ---------- */
  var BIN = {
    'when': [1, 'r'], '<-': [2, 'l'], '\\\\': [2, 'l'], '::': [3, 'r'], '|': [4, 'r'], '=>': [5, 'r'], '=': [6, 'r'],
    '||': [7, 'l'], '|||': [7, 'l'], 'or': [7, 'l'], '&&': [8, 'l'], '&&&': [8, 'l'], 'and': [8, 'l'],
    '==': [9, 'l'], '!=': [9, 'l'], '=~': [9, 'l'], '===': [9, 'l'], '!==': [9, 'l'],
    '<': [10, 'l'], '>': [10, 'l'], '<=': [10, 'l'], '>=': [10, 'l'],
    '|>': [11, 'l'], '<<<': [11, 'l'], '>>>': [11, 'l'],
    'in': [12, 'l'], 'not in': [12, 'l'],
    '++': [13, 'r'], '--': [13, 'r'], '..': [13, 'r'], '<>': [13, 'r'], '//': [13, 'r'],
    '+': [14, 'l'], '-': [14, 'l'], '*': [15, 'l'], '/': [15, 'l'], '**': [16, 'r']
  };
  var UNARY_PREC = 17;
  function Parser(toks) { this.t = toks; this.p = 0; this.noDo = 0; }
  var PP = Parser.prototype;
  PP.peek = function (o) { return this.t[this.p + (o || 0)]; };
  PP.next = function () { return this.t[this.p++]; };
  PP.isOp = function (v, o) { var t = this.peek(o); return t.k === 'op' && t.v === v; };
  PP.isId = function (v, o) { var t = this.peek(o); return t.k === 'id' && t.v === v; };
  PP.eatOp = function (v) { if (this.isOp(v)) { this.p++; return true; } return false; };
  PP.skipNl = function () { while (this.peek().k === 'nl') this.p++; };
  PP.fail = function (msg) { var t = this.peek(); throw new CompileErr(msg || ('syntax error before: ' + (t.k === 'eof' ? 'end of file' : t.k === 'nl' ? 'end of line' : '"' + (t.v || t.k) + '"')), t.line); };
  PP.expectOp = function (v) { this.skipNl(); if (!this.eatOp(v)) this.fail('syntax error: expected "' + v + '"' + (this.peek().k === 'eof' ? ' (reached the end of the file)' : ' before "' + (this.peek().v || this.peek().k) + '"')); };
  PP.expectId = function (v) { this.skipNl(); if (!this.isId(v)) this.fail('syntax error: missing "' + v + '"' + (this.peek().k === 'eof' ? ' (reached the end of the file — a do/fn is never closed with end)' : '')); this.p++; };
  PP.program = function () { var b = this.block(['eof']); return b; };
  PP.block = function (terms) {
    var exprs = [];
    for (;;) {
      this.skipNl();
      var t = this.peek();
      if (t.k === 'eof' && terms.indexOf('eof') < 0) this.fail('missing terminator: end (a do or fn block is never closed)');
      if (t.k === 'eof' || (t.k === 'id' && terms.indexOf(t.v) >= 0)) break;
      exprs.push(this.expr(0));
      var nt = this.peek();
      if (nt.k !== 'nl' && nt.k !== 'eof' && !(nt.k === 'id' && terms.indexOf(nt.v) >= 0)) this.fail();
    }
    return { t: 'block', exprs: exprs, line: this.peek().line };
  };
  // block that may be made of clauses "pattern -> body"
  PP.clauseBlock = function (terms, multiHead) {
    var clauses = [], cur = null, line = this.peek().line;
    for (;;) {
      this.skipNl();
      var t = this.peek();
      if (t.k === 'eof') this.fail('missing terminator: end');
      if (t.k === 'id' && terms.indexOf(t.v) >= 0) break;
      var startP = this.p, e = this.expr(0), heads = [e];
      if (multiHead) while (this.isOp(',')) { this.p++; this.skipNl(); heads.push(this.expr(0)); }
      if (this.isOp('->')) {
        this.p++;
        var guard = null, last = heads[heads.length - 1];
        if (last.t === 'op' && last.op === 'when') { heads[heads.length - 1] = last.l; guard = last.r; }
        if (heads.length === 1 && heads[0].t === 'paren_args') heads = heads[0].items;
        cur = { params: heads, guard: guard, body: { t: 'block', exprs: [] }, line: t.line };
        clauses.push(cur);
        continue;
      }
      if (!cur) { this.p = startP; this.fail('syntax error: expected a clause like "pattern -> result"'); }
      if (heads.length > 1) this.fail();
      cur.body.exprs.push(e);
    }
    return { clauses: clauses, line: line };
  };
  PP.doBlock = function () {
    // after 'do'
    var line = this.peek(-1).line, sections = {}, name = 'do', kinds = ['end', 'else', 'after', 'rescue', 'catch'];
    for (;;) {
      var useClauses = this.looksLikeClauses(kinds);
      sections[name] = useClauses ? this.clauseBlock(kinds, false) : this.block(kinds);
      var t = this.next();
      if (t.k === 'eof') this.fail('missing terminator: end (a do block is never closed)');
      if (t.v === 'end') break;
      name = t.v;
    }
    sections.line = line;
    return sections;
  };
  PP.looksLikeClauses = function (terms) {
    // scan the current statement (to newline at depth 0) for a top-level ->
    var depth = 0, k = this.p;
    while (this.t[k].k === 'nl') k++;
    for (; k < this.t.length; k++) {
      var t = this.t[k];
      if (t.k === 'eof') return false;
      if (t.k === 'op' && (t.v === '(' || t.v === '[' || t.v === '{' || t.v === '%{')) depth++;
      else if (t.k === 'op' && (t.v === ')' || t.v === ']' || t.v === '}')) depth--;
      else if (t.k === 'id' && (t.v === 'fn' || t.v === 'do')) depth++;
      else if (t.k === 'id' && t.v === 'end') { if (!depth) return false; depth--; }
      else if (depth === 0 && t.k === 'id' && terms.indexOf(t.v) >= 0) return false;
      else if (depth === 0 && t.k === 'nl') return false;
      else if (depth === 0 && t.k === 'op' && t.v === '->') return true;
    }
    return false;
  };
  PP.binOp = function () {
    var t = this.peek();
    if (t.k === 'op' && BIN[t.v] && t.v !== '|') return t.v;
    if (t.k === 'op' && t.v === '|') return '|';
    if (t.k === 'id' && (t.v === 'when' || t.v === 'and' || t.v === 'or' || t.v === 'in')) return t.v;
    if (t.k === 'id' && t.v === 'not' && this.isId('in', 1)) return 'not in';
    if (t.k === 'nl') { var k = this.p; while (this.t[k].k === 'nl') k++; if (this.t[k].k === 'op' && this.t[k].v === '|>') { return 'nl|>'; } }
    return null;
  };
  PP.expr = function (minPrec) {
    var left = this.unary();
    for (;;) {
      var op = this.binOp();
      if (!op) break;
      if (op === 'nl|>') { var save = this.p; this.skipNl(); if (BIN['|>'][0] < minPrec) { this.p = save; break; } op = '|>'; }
      var info = BIN[op];
      if (!info || info[0] < minPrec) break;
      if (op === '|' && minPrec > 4) break;
      if (op === 'not in') this.p += 2; else this.p++;
      this.skipNl();
      var right = this.expr(info[1] === 'l' ? info[0] + 1 : info[0]);
      left = this.mkBin(op, left, right);
    }
    return left;
  };
  PP.mkBin = function (op, l, r) {
    var line = l.line || r.line;
    if (op === '|>') return this.pipeInto(l, r);
    if (op === '=') return { t: 'match', l: l, r: r, line: line };
    if (op === '//' && l.t === 'op' && l.op === '..') return { t: 'range', first: l.l, last: l.r, step: r, line: line };
    if (op === '..') return { t: 'range', first: l, last: r, step: null, line: line };
    return { t: 'op', op: op, l: l, r: r, line: line };
  };
  PP.pipeInto = function (l, r) {
    if (r.t === 'call' || r.t === 'rcall' || r.t === 'acall') { var c = Object.assign({}, r); c.args = [l].concat(r.args); return c; }
    if (r.t === 'var') return { t: 'call', name: r.name, args: [l], line: r.line };
    if (r.t === 'dot') return { t: 'rcall', mod: r.e, name: r.name, args: [l], line: r.line };
    throw new CompileErr('the right side of |> must be a function call', r.line);
  };
  PP.unary = function () {
    var t = this.peek();
    if (t.k === 'op' && (t.v === '!' || t.v === '^' || t.v === '-' || t.v === '+')) {
      this.p++;
      var e = this.expr(UNARY_PREC);
      if (t.v === '-' && (e.t === 'int' || e.t === 'float')) return { t: e.t, v: -e.v, line: t.line };
      if (t.v === '^') return { t: 'pin', e: e, line: t.line };
      return { t: 'un', op: t.v, e: e, line: t.line };
    }
    if (t.k === 'id' && t.v === 'not' && !this.isId('in', 1)) { this.p++; return { t: 'un', op: 'not', e: this.expr(UNARY_PREC), line: t.line }; }
    if (t.k === 'op' && t.v === '&') {
      this.p++;
      var inner = this.expr(0);
      return this.capture(inner, t.line);
    }
    if (t.k === 'op' && t.v === '@') {
      this.p++;
      var nameTok = this.next();
      if (nameTok.k !== 'id') this.fail('expected an attribute name after @');
      if (this.startsArg()) { var val = this.expr(0); return { t: 'attrset', name: nameTok.v, e: val, line: t.line }; }
      return { t: 'attr', name: nameTok.v, line: t.line };
    }
    return this.postfix(this.primary());
  };
  PP.capture = function (inner, line) {
    if (inner.t === 'op' && inner.op === '/' && inner.r.t === 'int') {
      var f = inner.l;
      if (f.t === 'var') return { t: 'funref', mod: null, name: f.name, arity: Number(inner.r.v), line: line };
      if (f.t === 'dot') return { t: 'funref', mod: f.e, name: f.name, arity: Number(inner.r.v), line: line };
      if (f.t === 'rcall' && !f.args.length) return { t: 'funref', mod: f.mod, name: f.name, arity: Number(inner.r.v), line: line };
      if (f.t === 'call' && !f.args.length) return { t: 'funref', mod: null, name: f.name, arity: Number(inner.r.v), line: line };
    }
    var max = 0;
    (function scan(n) { if (!n || typeof n !== 'object') return; if (n.t === 'capvar') { if (n.n > max) max = n.n; return; } if (n.t === 'fn') return; for (var k in n) { var v = n[k]; if (Array.isArray(v)) v.forEach(scan); else if (v && typeof v === 'object' && v.t) scan(v); else if (v && typeof v === 'object' && k === 'parts') v.forEach(scan); } })(inner);
    if (!max) throw new CompileErr('invalid args for &, expected one of: &Mod.fun/arity, &fun/arity, or an expression with &1, &2...', line);
    var params = []; for (var i = 1; i <= max; i++) params.push({ t: 'var', name: '&' + i });
    return { t: 'fn', clauses: [{ params: params, guard: null, body: { t: 'block', exprs: [inner] } }], line: line };
  };
  PP.startsArg = function () {
    var t = this.peek();
    if (!t.sp || t.nl || t.k === 'nl' || t.k === 'eof') return false;
    switch (t.k) {
      case 'int': case 'float': case 'str': case 'charlist': case 'atom': case 'alias': case 'sigil': case 'capvar': case 'kw': return true;
      case 'id': return !(t.v in RESERVED) || t.v === 'fn' || t.v === 'not' || t.v === 'true' || t.v === 'false' || t.v === 'nil';
      case 'op': return t.v === '[' || t.v === '{' || t.v === '%{' || t.v === '%' || t.v === '&' || t.v === '@' || t.v === '!' || t.v === '^' || t.v === '(' || ((t.v === '-' || t.v === '+') && !this.peek(1).sp && (this.peek(1).k === 'int' || this.peek(1).k === 'float'));
    }
    return false;
  };
  PP.callArgs = function (close) {
    // after '(' ; returns args, with trailing keywords collected into a list
    var args = [], kws = [];
    this.skipNl();
    if (this.eatOp(close)) return args;
    for (;;) {
      this.skipNl();
      if (this.peek().k === 'kw') { var k = this.next(); this.skipNl(); kws.push({ t: 'tuple', items: [{ t: 'atom', v: k.v }, this.expr(5)] }); }
      else { if (kws.length) this.fail('syntax error: keyword arguments must come last'); args.push(this.expr(2)); }
      this.skipNl();
      if (this.eatOp(',')) continue;
      this.expectOp(close);
      break;
    }
    if (kws.length) args.push({ t: 'list', items: kws, tail: null });
    return args;
  };
  PP.noParenArgs = function () {
    var args = [], kws = [];
    this.noDo++;
    try {
      for (;;) {
        if (this.peek().k === 'kw') { var k = this.next(); this.skipNl(); kws.push({ t: 'tuple', items: [{ t: 'atom', v: k.v }, this.expr(5)] }); }
        else { if (kws.length) this.fail(); args.push(this.expr(1)); }
        if (this.isOp(',')) { this.p++; this.skipNl(); continue; }
        break;
      }
    } finally { this.noDo--; }
    if (kws.length) args.push({ t: 'list', items: kws, tail: null });
    return args;
  };
  PP.maybeDo = function (call) {
    if (this.noDo) return call;
    if (this.isId('do')) {
      this.p++;
      var blocks = this.doBlock(), kw = [];
      Object.keys(blocks).forEach(function (k) { if (k !== 'line') kw.push({ t: 'tuple', items: [{ t: 'atom', v: k }, { t: 'doblock', b: blocks[k] }] }); });
      call.args = call.args.concat([{ t: 'list', items: kw, tail: null, isDo: true }]);
    }
    return call;
  };
  PP.primary = function () {
    var t = this.next(), self = this;
    switch (t.k) {
      case 'int': return { t: 'int', v: t.v, line: t.line };
      case 'float': return { t: 'float', v: t.v, line: t.line };
      case 'str': return this.strNode(t);
      case 'charlist': { var s = this.strNode(t); return { t: 'charlist', s: s, line: t.line }; }
      case 'atom': return { t: 'atom', v: t.v, line: t.line };
      case 'capvar': return { t: 'capvar', n: t.v, line: t.line };
      case 'sigil': return { t: 'sigil', s: t.v, body: t.body, mods: t.mods, line: t.line };
      case 'kw': this.p--; { var kwl = this.noParenArgs(); if (kwl.length === 1 && kwl[0].t === 'list') return kwl[0]; this.fail(); } break;
      case 'alias': {
        var name = t.v;
        while (this.isOp('.') && this.peek(1).k === 'alias') { this.p++; name += '.' + this.next().v; }
        return { t: 'alias', name: name, line: t.line };
      }
      case 'id': {
        switch (t.v) {
          case 'true': return { t: 'lit', v: true, line: t.line };
          case 'false': return { t: 'lit', v: false, line: t.line };
          case 'nil': return { t: 'lit', v: null, line: t.line };
          case 'fn': return this.fnExpr(t.line);
          case 'end': case 'do': case 'else': case 'after': case 'rescue': case 'catch': this.p--; this.fail('unexpected "' + t.v + '"'); break;
        }
        var nt = this.peek();
        if (nt.k === 'op' && nt.v === '(' && !nt.sp) { this.p++; return this.maybeDo({ t: 'call', name: t.v, args: this.callArgs(')'), line: t.line }); }
        if (this.startsArg() && !(nt.k === 'op' && nt.v === '[' && !nt.sp)) {
          var args = this.noParenArgs();
          return this.maybeDo({ t: 'call', name: t.v, args: args, line: t.line, noParens: true });
        }
        if (!this.noDo && this.isId('do') && /^(if|unless|case|cond|for|try|defmodule|def|defp|receive|with|quote)$/.test(t.v)) return this.maybeDo({ t: 'call', name: t.v, args: [], line: t.line });
        if (t.v === 'else' || t.v === 'end') this.fail();
        return { t: 'var', name: t.v, line: t.line };
      }
      case 'op':
        switch (t.v) {
          case '(': {
            this.skipNl();
            if (this.eatOp(')')) return { t: 'lit', v: null, line: t.line };
            var e = this.expr(0);
            this.skipNl();
            if (this.isOp(',')) { var items = [e]; while (this.eatOp(',')) { this.skipNl(); items.push(this.expr(0)); } this.expectOp(')'); return { t: 'paren_args', items: items, line: t.line }; }
            // block in parens
            var exprs = [e];
            while (this.peek().k === 'nl') { this.skipNl(); if (this.isOp(')')) break; exprs.push(this.expr(0)); }
            this.expectOp(')');
            return exprs.length === 1 ? e : { t: 'block', exprs: exprs, line: t.line };
          }
          case '[': {
            var its = [], tail = null;
            this.skipNl();
            if (this.eatOp(']')) return { t: 'list', items: its, tail: null, line: t.line };
            for (;;) {
              this.skipNl();
              if (this.peek().k === 'kw') { var kk = this.next(); this.skipNl(); its.push({ t: 'tuple', items: [{ t: 'atom', v: kk.v }, this.expr(5)] }); }
              else its.push(this.expr(5));
              this.skipNl();
              if (this.eatOp('|')) { this.skipNl(); tail = this.expr(5); this.skipNl(); this.expectOp(']'); break; }
              if (this.eatOp(',')) { this.skipNl(); if (this.eatOp(']')) break; continue; }
              this.expectOp(']'); break;
            }
            return { t: 'list', items: its, tail: tail, line: t.line };
          }
          case '{': {
            var ti = [];
            this.skipNl();
            if (this.eatOp('}')) return { t: 'tuple', items: ti, line: t.line };
            for (;;) {
              this.skipNl();
              if (this.peek().k === 'kw') { var kws = []; while (this.peek().k === 'kw') { var k3 = this.next(); this.skipNl(); kws.push({ t: 'tuple', items: [{ t: 'atom', v: k3.v }, this.expr(5)] }); this.skipNl(); if (!this.eatOp(',')) break; this.skipNl(); } ti.push({ t: 'list', items: kws, tail: null }); this.expectOp('}'); break; }
              ti.push(this.expr(5));
              this.skipNl();
              if (this.eatOp(',')) continue;
              this.expectOp('}'); break;
            }
            return { t: 'tuple', items: ti, line: t.line };
          }
          case '%{': return this.mapLit(null, t.line);
          case '%': {
            var sn = this.next();
            if (sn.k !== 'alias') this.fail('expected a struct name after %');
            var nm = sn.v;
            while (this.isOp('.') && this.peek(1).k === 'alias') { this.p++; nm += '.' + this.next().v; }
            if (!this.eatOp('{')) this.fail('expected { after %' + nm);
            this.p--; this.t[this.p] = { k: 'op', v: '%{', line: sn.line };
            this.p++;
            return this.mapLit(nm, t.line);
          }
          case '<<': this.fail('binaries <<>> are not supported in this learning version'); break;
        }
    }
    this.p--;
    this.fail();
  };
  PP.mapLit = function (structName, line) {
    var pairs = [], update = null;
    this.skipNl();
    if (this.eatOp('}')) return { t: 'map', pairs: pairs, update: null, struct: structName, line: line };
    // update syntax?
    if (this.peek().k !== 'kw') {
      var save = this.p, first = this.expr(5);
      this.skipNl();
      if (this.eatOp('|')) { update = first; this.skipNl(); }
      else { this.p = save; }
    }
    for (;;) {
      this.skipNl();
      if (this.peek().k === 'kw') { var k = this.next(); this.skipNl(); pairs.push([{ t: 'atom', v: k.v }, this.expr(5)]); }
      else { var key = this.expr(6); this.skipNl(); this.expectOp('=>'); this.skipNl(); pairs.push([key, this.expr(5)]); }
      this.skipNl();
      if (this.eatOp(',')) { this.skipNl(); if (this.eatOp('}')) break; continue; }
      this.expectOp('}'); break;
    }
    return { t: 'map', pairs: pairs, update: update, struct: structName, line: line };
  };
  PP.fnExpr = function (line) {
    this.skipNl();
    var cb = this.clauseBlock(['end'], true);
    this.expectId('end');
    if (!cb.clauses.length) throw new CompileErr('fn needs at least one clause: fn x -> ... end', line);
    var ar = cb.clauses[0].params.length;
    cb.clauses.forEach(function (c) { if (c.params.length !== ar) throw new CompileErr('cannot mix clauses with different arities in anonymous functions', line); });
    return { t: 'fn', clauses: cb.clauses, line: line };
  };
  PP.strNode = function (t) {
    var parts = t.parts.map(function (p) {
      if (typeof p === 'string') return p;
      var sub = new Parser(lex(p.src));
      sub.t.forEach(function (tk) { tk.line += p.line - 1; });
      var b = sub.block(['eof']);
      return b.exprs.length === 1 ? b.exprs[0] : b;
    });
    if (parts.length === 1 && typeof parts[0] === 'string') return { t: 'str', v: parts[0], line: t.line };
    return { t: 'interp', parts: parts, line: t.line };
  };
  PP.postfix = function (e) {
    for (;;) {
      var t = this.peek();
      if (t.k === 'op' && t.v === '.' ) {
        var nt = this.peek(1);
        if (nt.k === 'op' && nt.v === '(') { this.p += 2; e = this.maybeDo({ t: 'acall', f: e, args: this.callArgs(')'), line: t.line }); continue; }
        if (nt.k === 'id' || nt.k === 'kw' && false) {
          this.p += 2;
          var after = this.peek();
          if (after.k === 'op' && after.v === '(' && !after.sp) { this.p++; e = this.maybeDo({ t: 'rcall', mod: e, name: nt.v, args: this.callArgs(')'), line: nt.line }); continue; }
          if ((e.t === 'alias' || e.t === 'atom') && this.startsArg()) { e = this.maybeDo({ t: 'rcall', mod: e, name: nt.v, args: this.noParenArgs(), line: nt.line }); continue; }
          if ((e.t === 'alias' || e.t === 'atom')) { e = this.maybeDo({ t: 'rcall', mod: e, name: nt.v, args: [], line: nt.line }); continue; }
          e = { t: 'dot', e: e, name: nt.v, line: nt.line }; continue;
        }
        if (nt.k === 'alias') { this.p += 2; e = { t: 'alias', name: (e.name || '') + '.' + nt.v, line: nt.line }; continue; }
        break;
      }
      if (t.k === 'op' && t.v === '[' && !t.sp) { this.p++; this.skipNl(); var key = this.expr(0); this.skipNl(); this.expectOp(']'); e = { t: 'access', e: e, key: key, line: t.line }; continue; }
      break;
    }
    return e;
  };

  /* ---------- runtime ---------- */
  function Scope(parent) { this.vars = new Map(); this.parent = parent; }
  Scope.prototype.get = function (n) { for (var s = this; s; s = s.parent) if (s.vars.has(n)) return { v: s.vars.get(n) }; return null; };
  Scope.prototype.set = function (n, v) { this.vars.set(n, v); };
  Scope.prototype.flat = function () { var m = new Map(), chain = []; for (var s = this; s; s = s.parent) chain.push(s); for (var i = chain.length - 1; i >= 0; i--) chain[i].vars.forEach(function (v, k) { m.set(k, v); }); var sc = new Scope(null); sc.vars = m; return sc; };

  function Interp(stdin) {
    this.out = ''; this.steps = 0; this.t0 = Date.now(); this.depth = 0;
    this.input = stdin || ''; this.ip = 0;
    this.modules = Object.create(null);
    this.line = 1;
  }
  var IP = Interp.prototype;
  IP.tick = function () { if (++this.steps % 10000 === 0 && Date.now() - this.t0 > TIME) throw new Exc('Timeout', 'Time limit: your program ran for too long. A recursion or loop probably never stops.'); };

  function argErr(msg) { return new Exc('ArgumentError', msg); }
  function badArith() { return new Exc('ArithmeticError', 'bad argument in arithmetic expression'); }
  IP.arith = function (op, a, b) {
    if (!isNum(a) || !isNum(b)) throw badArith();
    if (op === '/') { if (Number(b) === 0) throw badArith(); return Number(a) / Number(b); }
    if (typeof a === 'bigint' && typeof b === 'bigint') {
      switch (op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '**': if (b < 0n) throw badArith(); return a ** b; }
    }
    var x = Number(a), y = Number(b);
    switch (op) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '**': return Math.pow(x, y); }
    throw badArith();
  };

  /* ---- eval ---- */
  IP.evalBlock = function (b, sc, tail) {
    var exprs = b.exprs, r = null;
    for (var i = 0; i < exprs.length; i++) r = this.eval(exprs[i], sc, tail && i === exprs.length - 1);
    return r;
  };
  IP.eval = function (n, sc, tail) {
    this.tick();
    if (n.line) this.line = n.line;
    switch (n.t) {
      case 'int': return n.v;
      case 'float': return n.v;
      case 'str': return n.v;
      case 'lit': return n.v;
      case 'atom': return atom(n.v);
      case 'alias': return atom(n.name);
      case 'interp': { var self = this; return n.parts.map(function (p) { return typeof p === 'string' ? p : toStr(self.eval(p, sc, false)); }).join(''); }
      case 'charlist': { var s = this.eval(n.s, sc, false); return Array.from(s).map(function (c) { return BigInt(c.codePointAt(0)); }); }
      case 'sigil': return this.sigil(n);
      case 'block': { var inner = n.exprs.length > 1 || true ? sc : sc; return this.evalBlock(n, inner, tail); }
      case 'doblock': return this.evalBlock(n.b, sc, tail);
      case 'paren_args': throw new CompileErr('unexpected parentheses', n.line);
      case 'var': {
        var v = sc.get(n.name);
        if (v) return v.v;
        if (n.name === '_' ) throw new CompileErr('invalid use of _. _ can only be used inside patterns to ignore values', n.line);
        // zero-arity local function call
        var f = this.findLocal(n.name, 0, sc);
        if (f) return this.invoke(f, [], tail);
        throw new CompileErr('undefined variable "' + n.name + '"', n.line);
      }
      case 'capvar': { var cv = sc.get('&' + n.n); if (!cv) throw new CompileErr('capture argument &' + n.n + ' must be used within the capture operator &', n.line); return cv.v; }
      case 'list': {
        var items = [], self2 = this;
        n.items.forEach(function (it) { items.push(self2.eval(it, sc, false)); });
        if (n.tail) { var tl = this.eval(n.tail, sc, false); if (Array.isArray(tl)) return items.concat(tl); return items.concat([{ improper: tl }]); }
        return items;
      }
      case 'tuple': { var self3 = this; return new Tuple(n.items.map(function (it) { return self3.eval(it, sc, false); })); }
      case 'map': return this.evalMap(n, sc);
      case 'range': {
        var a = this.eval(n.first, sc, false), b = this.eval(n.last, sc, false), st = n.step ? this.eval(n.step, sc, false) : null;
        if (typeof a !== 'bigint' || typeof b !== 'bigint' || (st !== null && typeof st !== 'bigint')) throw argErr('ranges (first..last) expect both sides to be integers, got: ' + inspect(a) + '..' + inspect(b));
        var r = new Range(a, b, st === null ? (a <= b ? 1n : -1n) : st);
        if (st === null && a > b) r.implicitStep = true;
        return r;
      }
      case 'match': {
        var val = this.eval(n.r, sc, false);
        if (!this.match(n.l, val, sc, new Map())) throw new Exc('MatchError', 'no match of right hand side value: ' + inspect(val));
        return val;
      }
      case 'pin': throw new CompileErr('misplaced operator ^' + (n.e.name || '') + ' (the pin operator can only be used in patterns)', n.line);
      case 'un': {
        var x = this.eval(n.e, sc, false);
        switch (n.op) {
          case '-': if (!isNum(x)) throw badArith(); return -x;
          case '+': if (!isNum(x)) throw badArith(); return x;
          case '!': return !truthy(x);
          case 'not': if (typeof x !== 'boolean') throw new Exc('ArgumentError', 'argument error: ' + inspect(x)); return !x;
        }
        break;
      }
      case 'op': return this.evalOp(n, sc, tail);
      case 'call': return this.evalCall(n, sc, tail);
      case 'rcall': return this.evalRCall(n, sc, tail);
      case 'acall': {
        var fn = this.eval(n.f, sc, false), self4 = this, args = n.args.map(function (a2) { return self4.eval(a2, sc, false); });
        if (!(fn instanceof Fun) && !(fn instanceof NativeFun)) throw new Exc('BadFunctionError', 'expected a function, got: ' + inspect(fn));
        if (fn.arity !== args.length) throw new Exc('BadArityError', inspect(fn) + ' with arity ' + fn.arity + ' called with ' + args.length + ' argument' + (args.length === 1 ? '' : 's') + ' (' + args.map(function (z) { return inspect(z); }).join(', ') + ')');
        return this.invoke(fn, args, tail);
      }
      case 'fn': return new Fun(n.clauses, sc.flat(), this.curMod, n.clauses[0].params.length, null);
      case 'funref': {
        if (!n.mod) { var lf = this.findLocal(n.name, n.arity, sc); if (lf) return this.wrapFun(lf, n.arity, n.name); var kf = KERNEL[n.name + '/' + n.arity], selfK = this; if (kf) return new NativeFun(function (args) { return kf.apply(null, [selfK].concat(args)); }, n.arity, n.name); throw new CompileErr('undefined function ' + n.name + '/' + n.arity, n.line); }
        var modName = n.mod.t === 'alias' ? n.mod.name : n.mod.t === 'atom' ? n.mod.v : null, self5 = this;
        return new NativeFun(function (args) { return self5.callRemote(modName, n.name, args); }, n.arity, modName + '.' + n.name);
      }
      case 'dot': {
        var base = this.eval(n.e, sc, false);
        if (base instanceof Atom && /^[A-Z]/.test(base.name)) return this.callRemote(base.name, n.name, []);
        if (base instanceof EMap) { var k = atom(n.name); if (!base.has(k)) throw new Exc('KeyError', 'key ' + inspect(k) + ' not found in: ' + inspect(base)); return base.get(k); }
        if (base instanceof Exc) { if (n.name === 'message') return base.message; if (n.name === '__struct__') return atom(base.type); return null; }
        throw new Exc('ArgumentError', 'expected a map or struct to read .' + n.name + ', got: ' + inspect(base));
      }
      case 'access': {
        var coll = this.eval(n.e, sc, false), key = this.eval(n.key, sc, false);
        if (coll === null) return null;
        if (coll instanceof EMap) { var gv = coll.get(key); return gv === undefined ? null : gv; }
        if (Array.isArray(coll)) { if (!(key instanceof Atom)) throw argErr('the Access calls for keywords expect the key to be an atom, got: ' + inspect(key)); for (var i = 0; i < coll.length; i++) if (coll[i] instanceof Tuple && coll[i].items[0] === key) return coll[i].items[1]; return null; }
        throw new Exc('UndefinedFunctionError', 'function ' + typeName(coll) + '.fetch/2 is undefined (Access only works with maps and keyword lists — use elem/2 for tuples and Enum.at/2 for lists)');
      }
      case 'attr': { var mod = this.curMod && this.modules[this.curMod]; if (mod && n.name in mod.attrs) return mod.attrs[n.name]; throw new CompileErr('undefined module attribute @' + n.name, n.line); }
      case 'attrset': { var md = this.curMod && this.modules[this.curMod]; if (!md) throw new CompileErr('cannot set attribute @' + n.name + ' outside of a module', n.line); md.attrs[n.name] = this.eval(n.e, sc, false); return null; }
    }
    throw new CompileErr('cannot evaluate this expression (' + n.t + ')', n.line);
  };
  IP.sigil = function (n) {
    switch (n.s) {
      case 'w': { var words = n.body.trim().split(/\s+/).filter(Boolean); if (n.mods.indexOf('a') >= 0) return words.map(atom); if (n.mods.indexOf('c') >= 0) return words.map(function (w) { return Array.from(w).map(function (c) { return BigInt(c.codePointAt(0)); }); }); return words; }
      case 's': case 'S': return n.body;
      case 'c': case 'C': return Array.from(n.body).map(function (c) { return BigInt(c.codePointAt(0)); });
      case 'r': return new Regex(n.body, n.mods);
    }
    throw new CompileErr('unknown sigil ~' + n.s, n.line);
  };
  IP.evalMap = function (n, sc) {
    var self = this, pairs = n.pairs.map(function (p) { return [self.eval(p[0], sc, false), self.eval(p[1], sc, false)]; });
    if (n.update) {
      var base = this.eval(n.update, sc, false);
      if (!(base instanceof EMap)) throw new Exc('BadMapError', 'expected a map, got: ' + inspect(base));
      pairs.forEach(function (p) { if (!base.has(p[0])) throw new Exc('KeyError', 'key ' + inspect(p[0]) + ' not found in: ' + inspect(base)); base = base.put(p[0], p[1]); });
      return base;
    }
    if (n.struct) {
      var mod = this.modules[n.struct];
      if (!mod || !mod.struct) throw new CompileErr(n.struct + '.__struct__/1 is undefined, cannot expand struct ' + n.struct, n.line);
      var m = new EMap(mod.struct.map(function (p) { return [p[0], p[1]]; }));
      m = m.put(atom('__struct__'), atom(n.struct));
      pairs.forEach(function (p) { if (!m.has(p[0])) throw new Exc('KeyError', 'key ' + inspect(p[0]) + ' not found'); m = m.put(p[0], p[1]); });
      return m;
    }
    return new EMap(pairs);
  };
  IP.evalOp = function (n, sc, tail) {
    var op = n.op;
    if (op === '&&') { var l = this.eval(n.l, sc, false); return truthy(l) ? this.eval(n.r, sc, tail) : l; }
    if (op === '||') { var l2 = this.eval(n.l, sc, false); return truthy(l2) ? l2 : this.eval(n.r, sc, tail); }
    if (op === 'and') { var l3 = this.eval(n.l, sc, false); if (typeof l3 !== 'boolean') throw new Exc('BadBooleanError', 'expected a boolean on left-side of "and", got: ' + inspect(l3)); return l3 ? this.eval(n.r, sc, tail) : false; }
    if (op === 'or') { var l4 = this.eval(n.l, sc, false); if (typeof l4 !== 'boolean') throw new Exc('BadBooleanError', 'expected a boolean on left-side of "or", got: ' + inspect(l4)); return l4 ? true : this.eval(n.r, sc, tail); }
    if (op === 'when' || op === '<-' || op === '\\\\' || op === '|' || op === '::' || op === '=>') throw new CompileErr('unexpected operator ' + op + ' here', n.line);
    var a = this.eval(n.l, sc, false), b = this.eval(n.r, sc, false);
    switch (op) {
      case '+': case '-': case '*': case '/': case '**': return this.arith(op, a, b);
      case '==': return eqTerm(a, b, false);
      case '!=': return !eqTerm(a, b, false);
      case '===': return eqTerm(a, b, true);
      case '!==': return !eqTerm(a, b, true);
      case '<': return cmpTerm(a, b) < 0;
      case '>': return cmpTerm(a, b) > 0;
      case '<=': return cmpTerm(a, b) <= 0;
      case '>=': return cmpTerm(a, b) >= 0;
      case '<>': if (typeof a !== 'string' || typeof b !== 'string') throw new Exc('ArgumentError', 'expected binary argument in <> operator but got: ' + inspect(typeof a !== 'string' ? a : b)); return a + b;
      case '++': if (!Array.isArray(a)) throw argErr('argument error: ' + inspect(a)); if (Array.isArray(b)) return a.concat(b); return a.concat([{ improper: b }]);
      case '--': { if (!Array.isArray(a) || !Array.isArray(b)) throw argErr('argument error'); var res = a.slice(); b.forEach(function (x) { for (var i = 0; i < res.length; i++) if (eqTerm(res[i], x, true)) { res.splice(i, 1); break; } }); return res; }
      case 'in': return this.member(b, a);
      case 'not in': return !this.member(b, a);
      case '=~': { if (b instanceof Regex) return b.re.test(toStr(a)); return toStr(a).indexOf(toStr(b)) >= 0; }
    }
    throw new CompileErr('unknown operator ' + op, n.line);
  };
  IP.member = function (coll, x) {
    if (coll instanceof Range) return typeof x === 'bigint' && rangeHas(coll, x);
    var a = this.toList(coll);
    for (var i = 0; i < a.length; i++) if (eqTerm(a[i], x, true)) return true;
    return false;
  };
  function rangeHas(r, x) { if (r.step > 0n) return x >= r.first && x <= r.last && (x - r.first) % r.step === 0n; return x <= r.first && x >= r.last && (r.first - x) % (-r.step) === 0n; }
  function rangeArr(r) { var out = []; if (r.step > 0n) { for (var i = r.first; i <= r.last; i += r.step) { out.push(i); if (out.length > 5e6) throw argErr('range too big'); } } else { for (var j = r.first; j >= r.last; j += r.step) { out.push(j); if (out.length > 5e6) throw argErr('range too big'); } } return out; }
  IP.toList = function (x) {
    if (Array.isArray(x)) return x;
    if (x instanceof Range) return rangeArr(x);
    if (x instanceof EMap) return x.entries().map(function (e) { return new Tuple([e[0], e[1]]); });
    throw new Exc('Protocol.UndefinedError', 'protocol Enumerable not implemented for ' + inspect(x) + ' of type ' + (typeof x === 'string' ? 'BitString' : typeof x === 'bigint' ? 'Integer' : x instanceof Tuple ? 'Tuple' : typeName(x)));
  };

  /* ---- pattern matching ---- */
  IP.match = function (p, v, sc, seen) {
    switch (p.t) {
      case 'var': {
        if (p.name === '_' || p.name[0] === '_') { if (p.name !== '_') sc.set(p.name, v); return true; }
        if (seen.has(p.name)) return eqTerm(seen.get(p.name), v, true);
        seen.set(p.name, v); sc.set(p.name, v); return true;
      }
      case 'pin': { var pv = sc.get(p.e.name); if (!pv) throw new CompileErr('undefined variable ^' + p.e.name, p.line); return eqTerm(pv.v, v, true); }
      case 'int': case 'float': return isNum(v) && typeof v === typeof p.v && v === p.v;
      case 'str': return v === p.v;
      case 'lit': return v === p.v;
      case 'atom': return v === atom(p.v);
      case 'alias': return v === atom(p.name);
      case 'un': if (p.op === '-' && (p.e.t === 'int' || p.e.t === 'float')) return v === -p.e.v; break;
      case 'tuple': {
        if (!(v instanceof Tuple) || v.items.length !== p.items.length) return false;
        for (var i = 0; i < p.items.length; i++) if (!this.match(p.items[i], v.items[i], sc, seen)) return false;
        return true;
      }
      case 'list': {
        if (!Array.isArray(v)) return false;
        if (p.tail) { if (v.length < p.items.length) return false; }
        else if (v.length !== p.items.length) return false;
        for (var j = 0; j < p.items.length; j++) if (!this.match(p.items[j], v[j], sc, seen)) return false;
        if (p.tail) { var rest = v.slice(p.items.length); if (rest.length === 1 && rest[0] && rest[0].improper !== undefined) rest = rest[0].improper; return this.match(p.tail, rest, sc, seen); }
        return true;
      }
      case 'map': {
        if (!(v instanceof EMap)) return false;
        if (p.struct && !(v.get(atom('__struct__')) === atom(p.struct))) return false;
        for (var k = 0; k < p.pairs.length; k++) {
          var key = this.eval(p.pairs[k][0], sc, false);
          if (!v.has(key)) return false;
          if (!this.match(p.pairs[k][1], v.get(key), sc, seen)) return false;
        }
        return true;
      }
      case 'match': return this.match(p.l, v, sc, seen) && this.match(p.r, v, sc, seen);
      case 'op':
        if (p.op === '<>') {
          if (typeof v !== 'string') return false;
          var prefix = p.l.t === 'str' ? p.l.v : null;
          if (prefix === null) { var pre = this.eval(p.l, sc, false); if (typeof pre !== 'string') throw new CompileErr('the left argument of <> in a pattern must be a literal string', p.line); prefix = pre; }
          if (v.slice(0, prefix.length) !== prefix) return false;
          return this.match(p.r, v.slice(prefix.length), sc, seen);
        }
        if (p.op === '++' && p.l.t === 'list') { if (!Array.isArray(v) || v.length < p.l.items.length) return false; for (var q = 0; q < p.l.items.length; q++) if (!this.match(p.l.items[q], v[q], sc, seen)) return false; return this.match(p.r, v.slice(p.l.items.length), sc, seen); }
        break;
      case 'charlist': { var cl = this.eval(p, sc, false); return eqTerm(cl, v, true); }
      case 'interp': break;
    }
    throw new CompileErr('invalid pattern: this expression can\'t be used on the left side of = or in a function head', p.line);
  };

  /* ---- functions ---- */
  IP.wrapFun = function (def, arity, name) { var self = this; return new NativeFun(function (args) { return self.invoke(def, args, false); }, arity, name); };
  IP.findLocal = function (name, arity, sc) {
    if (this.curMod) { var m = this.modules[this.curMod]; if (m && m.funcs[name + '/' + arity]) return m.funcs[name + '/' + arity]; }
    return null;
  };
  // invoke a module function def, Fun or NativeFun with evaluated args
  IP.invoke = function (f, args, tail) {
    if (tail && (f.clauses && f.kind !== undefined || f instanceof Fun)) return new TailCall(f, args);
    var r = this.invokeNow(f, args);
    return r;
  };
  IP.invokeNow = function (f, args) {
    if (f instanceof NativeFun) return f.fn(args);
    if (++this.depth > 6000) { this.depth = 0; throw new Exc('StackOverflow', 'stack overflow: too many nested calls (does your recursion have a base case?)'); }
    var savedMod = this.curMod;
    try {
      for (;;) {
        var r = this.runClauses(f, args);
        if (r instanceof TailCall) { f = r.f; args = r.args; if (f instanceof NativeFun) return f.fn(args); continue; }
        return r;
      }
    } finally { this.depth--; this.curMod = savedMod; }
  };
  IP.runClauses = function (f, args) {
    var isAnon = f instanceof Fun;
    var clauses = f.clauses;
    this.curMod = isAnon ? f.mod : f.mod;
    for (var i = 0; i < clauses.length; i++) {
      var c = clauses[i], sc = new Scope(isAnon ? f.env : null), seen = new Map(), ok = true;
      for (var j = 0; j < c.params.length; j++) if (!this.match(c.params[j], args[j], sc, seen)) { ok = false; break; }
      if (!ok) continue;
      if (c.guard) { var g; try { g = this.eval(c.guard, sc, false); } catch (e) { if (e instanceof Exc) g = false; else throw e; } if (g !== true) continue; }
      this.tick();
      return this.evalBlock(c.body, sc, true);
    }
    if (isAnon) throw new Exc('FunctionClauseError', 'no function clause matching in anonymous fn/' + f.arity + '\n\n    The following arguments were given:\n\n' + args.map(function (a, k) { return '        # ' + (k + 1) + '\n        ' + inspect(a); }).join('\n\n'));
    throw new Exc('FunctionClauseError', 'no function clause matching in ' + f.mod + '.' + f.name + '/' + f.arity + '\n\n    The following arguments were given:\n\n' + args.map(function (a, k) { return '        # ' + (k + 1) + '\n        ' + inspect(a); }).join('\n\n'));
  };
  IP.callFn = function (f, args) {
    if (f instanceof NativeFun) { if (f.arity !== args.length && f.arity >= 0) throw new Exc('BadArityError', inspect(f) + ' with arity ' + f.arity + ' called with ' + args.length + ' arguments'); return f.fn(args); }
    if (!(f instanceof Fun)) throw new Exc('BadFunctionError', 'expected a function, got: ' + inspect(f));
    if (f.arity !== args.length) throw new Exc('BadArityError', inspect(f) + ' with arity ' + f.arity + ' called with ' + args.length + ' argument' + (args.length === 1 ? '' : 's') + ' (' + args.map(function (z) { return inspect(z); }).join(', ') + ')');
    return this.invokeNow(f, args);
  };
  IP.evalArgs = function (args, sc) { var self = this; return args.map(function (a) { return self.eval(a, sc, false); }); };
  IP.kwOf = function (n) { if (n && n.t === 'list' && n.items.every(function (it) { return it.t === 'tuple' && it.items.length === 2 && it.items[0].t === 'atom'; })) { var o = {}; n.items.forEach(function (it) { o[it.items[0].v] = it.items[1]; }); return o; } return null; };
  IP.evalCall = function (n, sc, tail) {
    var name = n.name, args = n.args, kw, self = this;
    switch (name) {
      case 'if': case 'unless': {
        kw = this.kwOf(args[args.length - 1]);
        if (args.length !== 2 || !kw) throw new CompileErr(name + ' needs a condition and a do block', n.line);
        var c = truthy(this.eval(args[0], sc, false));
        if (name === 'unless') c = !c;
        var branch = c ? kw.do : kw.else;
        if (!branch) return null;
        return this.evalScoped(branch, sc, tail);
      }
      case 'case': {
        kw = this.kwOf(args[args.length - 1]);
        var subject = this.eval(args[0], sc, false), cb = kw && kw.do && kw.do.b;
        if (!cb || !cb.clauses) throw new CompileErr('case needs clauses: case x do pattern -> ... end', n.line);
        for (var i = 0; i < cb.clauses.length; i++) {
          var cl = cb.clauses[i], s2 = new Scope(sc);
          if (!this.match(cl.params[0], subject, s2, new Map())) continue;
          if (cl.guard) { var gv; try { gv = this.eval(cl.guard, s2, false); } catch (e) { if (e instanceof Exc) gv = false; else throw e; } if (gv !== true) continue; }
          return this.evalBlock(cl.body, s2, tail);
        }
        throw new Exc('CaseClauseError', 'no case clause matching: ' + inspect(subject));
      }
      case 'cond': {
        kw = this.kwOf(args[args.length - 1]);
        var cc = kw && kw.do && kw.do.b;
        if (!cc || !cc.clauses) throw new CompileErr('cond needs clauses: cond do condition -> ... end', n.line);
        for (var k = 0; k < cc.clauses.length; k++) if (truthy(this.eval(cc.clauses[k].params[0], sc, false))) return this.evalBlock(cc.clauses[k].body, new Scope(sc), tail);
        throw new Exc('CondClauseError', 'no cond clause evaluated to a truthy value');
      }
      case 'for': return this.evalFor(n, sc);
      case 'try': return this.evalTry(n, sc);
      case 'with': return this.evalWith(n, sc, tail);
      case 'defmodule': return this.defModule(n, sc);
      case 'def': case 'defp': return this.defFun(n, name === 'defp');
      case 'defstruct': {
        var md = this.modules[this.curMod];
        var fields = this.eval(args[0], sc, false);
        md.struct = fields.map(function (f) { return f instanceof Tuple ? [f.items[0], f.items[1]] : [f, null]; });
        return null;
      }
      case 'raise': {
        var a0 = this.eval(args[0], sc, false);
        if (typeof a0 === 'string') throw new Exc('RuntimeError', a0);
        if (a0 instanceof Exc) throw a0;
        if (a0 instanceof Atom) {
          var msg = args[1] ? this.eval(args[1], sc, false) : null, m2 = typeof msg === 'string' ? msg : Array.isArray(msg) ? (function () { for (var q = 0; q < msg.length; q++) if (msg[q].items[0].name === 'message') return msg[q].items[1]; return null; })() : null;
          var tname = a0.name.replace(/^Elixir\./, '');
          var mod = this.modules[tname];
          if (mod && mod.exception) { var defMsg = mod.exception; throw new Exc(tname, m2 !== null ? m2 : defMsg); }
          throw new Exc(tname, m2 !== null ? m2 : DEFAULT_MSG[tname] || tname);
        }
        throw new Exc('ArgumentError', 'raise/1 and raise/2 expect a module name, string or exception as the first argument, got: ' + inspect(a0));
      }
      case 'throw': throw new Throw(this.eval(args[0], sc, false));
      case 'import': case 'alias': case 'require': case 'use': return null;
      case 'defexception': { var me = this.modules[this.curMod]; var fl = this.eval(args[0], sc, false); me.exception = 'error'; if (Array.isArray(fl)) fl.forEach(function (t) { if (t instanceof Tuple && t.items[0] === atom('message')) me.exception = t.items[1]; }); return null; }
      case '__MODULE__': return this.curMod ? atom(this.curMod) : null;
    }
    // local module function?
    var argv = this.evalArgs(args, sc);
    var f = this.findLocal(name, argv.length, sc);
    if (f) return this.invoke(f, argv, tail);
    var v = sc.get(name);
    if (v && !argv.length) return v.v;
    var kf = KERNEL[name + '/' + argv.length];
    if (kf) return kf.apply(null, [this].concat(argv));
    if (v && (v.v instanceof Fun || v.v instanceof NativeFun)) throw new CompileErr('undefined function ' + name + '/' + argv.length + ' (to call an anonymous function stored in a variable, use a dot: ' + name + '.(...))', n.line);
    throw new CompileErr('undefined function ' + name + '/' + argv.length + ' (there is no such import)', n.line);
  };
  IP.evalScoped = function (node, sc, tail) {
    var s2 = new Scope(sc);
    if (node.t === 'doblock') return this.evalBlock(node.b, s2, tail);
    return this.eval(node, s2, tail);
  };
  IP.evalRCall = function (n, sc, tail) {
    var modVal = n.mod.t === 'alias' ? atom(n.mod.name) : this.eval(n.mod, sc, false);
    var argv = this.evalArgs(n.args, sc);
    if (modVal instanceof EMap && !argv.length) { var k = atom(n.name); if (!modVal.has(k)) throw new Exc('KeyError', 'key ' + inspect(k) + ' not found in: ' + inspect(modVal)); return modVal.get(k); }
    if (!(modVal instanceof Atom)) throw new Exc('UndefinedFunctionError', 'function ' + inspect(modVal) + '.' + n.name + '/' + argv.length + ' is undefined');
    var mn = modVal.name.replace(/^Elixir\./, '');
    var um = this.modules[mn];
    if (um) {
      var f = um.funcs[n.name + '/' + argv.length];
      if (!f || f.priv) throw new Exc('UndefinedFunctionError', 'function ' + mn + '.' + n.name + '/' + argv.length + ' is undefined or private');
      return this.invoke(f, argv, tail);
    }
    return this.callRemote(mn, n.name, argv);
  };
  IP.callRemote = function (mod, name, argv) {
    var um = this.modules[mod];
    if (um) { var f = um.funcs[name + '/' + argv.length]; if (!f || f.priv) throw new Exc('UndefinedFunctionError', 'function ' + mod + '.' + name + '/' + argv.length + ' is undefined or private'); return this.invokeNow(f, argv); }
    var lib = LIBS[mod];
    if (!lib) throw new Exc('UndefinedFunctionError', 'function ' + mod + '.' + name + '/' + argv.length + ' is undefined (module ' + mod + ' is not available)');
    var fn = lib[name + '/' + argv.length];
    if (!fn) throw new Exc('UndefinedFunctionError', 'function ' + mod + '.' + name + '/' + argv.length + ' is undefined or private');
    return fn.apply(null, [this].concat(argv));
  };
  IP.defModule = function (n, sc) {
    var nameNode = n.args[0], kw = this.kwOf(n.args[n.args.length - 1]);
    if (!nameNode || nameNode.t !== 'alias' || !kw || !kw.do) throw new CompileErr('defmodule needs a name and a do block: defmodule MyModule do ... end', n.line);
    var name = nameNode.name, saved = this.curMod;
    var mod = this.modules[name] = { name: name, funcs: Object.create(null), attrs: Object.create(null) };
    this.curMod = name;
    try {
      var body = kw.do.t === 'doblock' ? kw.do.b.exprs : [kw.do];
      // first pass: collect defs so functions can call each other in any order
      var ms = new Scope(null), self = this;
      body.forEach(function (e) { if (e.t === 'call' && (e.name === 'def' || e.name === 'defp')) self.defFun(e, e.name === 'defp'); });
      body.forEach(function (e) { if (!(e.t === 'call' && (e.name === 'def' || e.name === 'defp'))) self.eval(e, ms, false); });
    } finally { this.curMod = saved; }
    void mod;
    return new Tuple([atom('module'), atom(name), null, null]);
  };
  IP.defFun = function (n, priv) {
    if (!this.curMod) throw new CompileErr('cannot invoke def/2 outside module', n.line);
    var mod = this.modules[this.curMod];
    var head = n.args[0], kw = this.kwOf(n.args[n.args.length - 1]);
    if (!head || !kw || !kw.do) throw new CompileErr('def needs a name and a body: def name(args) do ... end', n.line);
    if (n.defined) return null;
    var guard = null;
    if (head.t === 'op' && head.op === 'when') { guard = head.r; head = head.l; }
    var fname, params;
    if (head.t === 'call') { fname = head.name; params = head.args; }
    else if (head.t === 'var') { fname = head.name; params = []; }
    else throw new CompileErr('invalid function head', n.line);
    var defaults = [];
    params = params.map(function (p, i) { if (p.t === 'op' && p.op === '\\\\') { defaults.push({ i: i, e: p.r }); return p.l; } return p; });
    var body = kw.do.t === 'doblock' ? kw.do.b : { t: 'block', exprs: [kw.do] };
    var key = fname + '/' + params.length;
    var f = mod.funcs[key] || (mod.funcs[key] = { kind: 'def', clauses: [], mod: this.curMod, name: fname, arity: params.length, priv: priv });
    f.clauses.push({ params: params, guard: guard, body: body, line: n.line });
    var self = this;
    // default arguments create lower-arity versions
    for (var d = 0; d < defaults.length; d++) {
      var ar = params.length - (defaults.length - d), k2 = fname + '/' + ar;
      if (mod.funcs[k2]) continue;
      (function (arity) {
        var givenIdx = [], di = 0;
        params.forEach(function (p, i) { if (defaults.some(function (x, xi) { return x.i === i && xi < defaults.length - (params.length - arity) + 0 && false; })) return; givenIdx.push(i); });
        var nDefaultsUsed = params.length - arity;
        var usedDefaults = defaults.slice(defaults.length - nDefaultsUsed).map(function (x) { return x.i; });
        var fparams = [], callArgs = [];
        params.forEach(function (p, i) { if (usedDefaults.indexOf(i) >= 0) callArgs.push(defaults.filter(function (x) { return x.i === i; })[0].e); else { var vn = { t: 'var', name: '__d' + i }; fparams.push(vn); callArgs.push(vn); } });
        void di; void givenIdx;
        mod.funcs[fname + '/' + arity] = { kind: 'def', clauses: [{ params: fparams, guard: null, body: { t: 'block', exprs: [{ t: 'call', name: fname, args: callArgs }] } }], mod: self.curMod, name: fname, arity: arity, priv: priv };
      })(ar);
    }
    n.defined = true;
    return null;
  };
  IP.evalFor = function (n, sc) {
    var args = n.args.slice(), kwn = this.kwOf(args[args.length - 1]);
    if (!kwn) throw new CompileErr('for needs a do block', n.line);
    args.pop();
    var self = this, into = kwn.into ? this.eval(kwn.into, sc, false) : null, uniq = kwn.uniq ? truthy(this.eval(kwn.uniq, sc, false)) : false;
    var reduceInit = kwn.reduce ? this.eval(kwn.reduce, sc, false) : undefined, acc = reduceInit;
    var body = kwn.do, results = [];
    var step = function (k, s) {
      if (k === args.length) {
        if (reduceInit !== undefined) {
          var cb = body.b;
          for (var q = 0; q < cb.clauses.length; q++) { var s3 = new Scope(s); if (self.match(cb.clauses[q].params[0], acc, s3, new Map())) { acc = self.evalBlock(cb.clauses[q].body, s3, false); return; } }
          throw new Exc('FunctionClauseError', 'no function clause matching in for reduce');
        }
        results.push(body.t === 'doblock' ? self.evalBlock(body.b, new Scope(s), false) : self.eval(body, new Scope(s), false));
        return;
      }
      var a = args[k];
      if (a.t === 'op' && a.op === '<-') {
        var coll = self.eval(a.r, s, false), items = typeof coll === 'string' ? (function () { throw new Exc('Protocol.UndefinedError', 'protocol Enumerable not implemented for ' + inspect(coll) + ' of type BitString'); })() : self.toList(coll);
        var pat = a.l, guard = null;
        if (pat.t === 'op' && pat.op === 'when') { guard = pat.r; pat = pat.l; }
        items.forEach(function (it) { var s2 = new Scope(s); if (!self.match(pat, it, s2, new Map())) return; if (guard && self.eval(guard, s2, false) !== true) return; step(k + 1, s2); });
      } else {
        if (truthy(self.eval(a, s, false))) step(k + 1, s);
      }
    };
    step(0, sc);
    if (reduceInit !== undefined) return acc;
    if (uniq) { var u = []; results.forEach(function (x) { if (!u.some(function (y) { return eqTerm(x, y, true); })) u.push(x); }); results = u; }
    if (into !== null) return this.collectInto(into, results);
    return results;
  };
  IP.collectInto = function (into, items) {
    if (into instanceof EMap) { var m = into; items.forEach(function (t) { if (!(t instanceof Tuple) || t.items.length !== 2) throw argErr('collecting into a map requires {key, value} tuples, got: ' + inspect(t)); m = m.put(t.items[0], t.items[1]); }); return m; }
    if (typeof into === 'string') return into + items.map(function (x) { return toStr(x); }).join('');
    if (Array.isArray(into)) return into.concat(items);
    throw argErr('cannot collect into ' + inspect(into));
  };
  IP.evalTry = function (n, sc) {
    var kw = this.kwOf(n.args[n.args.length - 1]);
    if (!kw || !kw.do) throw new CompileErr('try needs a do block', n.line);
    var self = this;
    try {
      var r = this.evalBlock(kw.do.b, new Scope(sc), false);
      if (kw.else) { var eb = kw.else.b; for (var q = 0; q < eb.clauses.length; q++) { var s4 = new Scope(sc); if (this.match(eb.clauses[q].params[0], r, s4, new Map())) return this.evalBlock(eb.clauses[q].body, s4, false); } }
      return r;
    } catch (e) {
      if (e instanceof Exc && kw.rescue && e.type !== 'Timeout' && e.type !== 'StackOverflow') {
        var rb = kw.rescue.b;
        if (!rb.clauses) throw new CompileErr('rescue needs clauses like: e -> ... or ArgumentError -> ...', n.line);
        for (var i = 0; i < rb.clauses.length; i++) {
          var pat = rb.clauses[i].params[0], s2 = new Scope(sc), ok = false;
          if (pat.t === 'alias') ok = pat.name === e.type;
          else if (pat.t === 'op' && pat.op === 'in') { var types = pat.r.t === 'list' ? pat.r.items.map(function (x) { return x.name; }) : [pat.r.name]; ok = types.indexOf(e.type) >= 0; if (ok) s2.set(pat.l.name, e); }
          else if (pat.t === 'var') { ok = true; if (pat.name[0] !== '_') s2.set(pat.name, e); }
          if (ok) return this.evalBlock(rb.clauses[i].body, s2, false);
        }
      }
      if (e instanceof Throw && kw.catch) {
        var cbk = kw.catch.b;
        for (var j = 0; j < cbk.clauses.length; j++) { var s3 = new Scope(sc), p = cbk.clauses[j].params; var pt = p.length === 2 ? p[1] : p[0]; if (this.match(pt, e.v, s3, new Map())) return this.evalBlock(cbk.clauses[j].body, s3, false); }
      }
      throw e;
    } finally {
      if (kw.after) this.evalBlock(kw.after.b, new Scope(sc), false);
      void self;
    }
  };
  IP.evalWith = function (n, sc, tail) {
    var args = n.args.slice(), kw = this.kwOf(args.pop()), s = new Scope(sc);
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (a.t === 'op' && a.op === '<-') {
        var v = this.eval(a.r, s, false);
        if (!this.match(a.l, v, s, new Map())) {
          if (kw.else) { var eb = kw.else.b; for (var q = 0; q < eb.clauses.length; q++) { var s2 = new Scope(sc); if (this.match(eb.clauses[q].params[0], v, s2, new Map())) return this.evalBlock(eb.clauses[q].body, s2, tail); } throw new Exc('WithClauseError', 'no with clause matching: ' + inspect(v)); }
          return v;
        }
      } else this.eval(a, s, false);
    }
    return kw.do.t === 'doblock' ? this.evalBlock(kw.do.b, s, tail) : this.eval(kw.do, s, tail);
  };
  var DEFAULT_MSG = { ArgumentError: 'argument error', RuntimeError: 'runtime error', ArithmeticError: 'bad argument in arithmetic expression', KeyError: 'key not found' };

  /* ---------- built-in library ---------- */
  var KERNEL = Object.create(null), LIBS = Object.create(null);
  function lib(mod, name, fn) { (LIBS[mod] || (LIBS[mod] = Object.create(null)))[name] = fn; }
  function kern(name, fn) { KERNEL[name] = fn; lib('Kernel', name, fn); }
  function needInt(x, fname) { if (typeof x !== 'bigint') throw argErr('errors were found at the given arguments:\n\n  * 1st argument: not an integer' + (fname ? '' : '')); return x; }
  function needStr(x) { if (typeof x !== 'string') throw new Exc('FunctionClauseError', 'no function clause matching (expected a string, got: ' + inspect(x) + ')'); return x; }
  function needFun(I, f) { if (!(f instanceof Fun) && !(f instanceof NativeFun)) throw new Exc('BadFunctionError', 'expected a function, got: ' + inspect(f)); return f; }
  function graphemes(s) { return Array.from(s); }
  function numFromStr(s) { return s; }
  void numFromStr;
  kern('is_integer/1', function (I, x) { return typeof x === 'bigint'; });
  kern('is_float/1', function (I, x) { return typeof x === 'number'; });
  kern('is_number/1', function (I, x) { return isNum(x); });
  kern('is_atom/1', function (I, x) { return x instanceof Atom || x === true || x === false || x === null; });
  kern('is_binary/1', function (I, x) { return typeof x === 'string'; });
  kern('is_bitstring/1', function (I, x) { return typeof x === 'string'; });
  kern('is_list/1', function (I, x) { return Array.isArray(x); });
  kern('is_tuple/1', function (I, x) { return x instanceof Tuple; });
  kern('is_map/1', function (I, x) { return x instanceof EMap; });
  kern('is_map_key/2', function (I, m, k) { return m.has(k); });
  kern('is_function/1', function (I, x) { return x instanceof Fun || x instanceof NativeFun; });
  kern('is_function/2', function (I, x, a) { return (x instanceof Fun || x instanceof NativeFun) && BigInt(x.arity) === a; });
  kern('is_nil/1', function (I, x) { return x === null; });
  kern('is_boolean/1', function (I, x) { return typeof x === 'boolean'; });
  kern('length/1', function (I, x) { if (!Array.isArray(x)) throw argErr('errors were found at the given arguments:\n\n  * 1st argument: not a list'); return BigInt(x.length); });
  kern('hd/1', function (I, x) { if (!Array.isArray(x) || !x.length) throw argErr('errors were found at the given arguments:\n\n  * 1st argument: not a nonempty list'); return x[0]; });
  kern('tl/1', function (I, x) { if (!Array.isArray(x) || !x.length) throw argErr('errors were found at the given arguments:\n\n  * 1st argument: not a nonempty list'); return x.slice(1); });
  kern('elem/2', function (I, t, i) { if (!(t instanceof Tuple)) throw argErr('errors were found at the given arguments:\n\n  * 1st argument: not a tuple'); var k = Number(needInt(i)); if (k < 0 || k >= t.items.length) throw argErr('errors were found at the given arguments:\n\n  * 2nd argument: out of range'); return t.items[k]; });
  kern('put_elem/3', function (I, t, i, v) { var a = t.items.slice(); a[Number(i)] = v; return new Tuple(a); });
  kern('tuple_size/1', function (I, t) { return BigInt(t.items.length); });
  kern('map_size/1', function (I, m) { return BigInt(m.size()); });
  kern('byte_size/1', function (I, s) { return BigInt(new TextEncoder().encode(s).length); });
  kern('abs/1', function (I, x) { if (!isNum(x)) throw badArith(); return x < 0 ? -x : x; });
  kern('div/2', function (I, a, b) { needInt(a); needInt(b); if (b === 0n) throw badArith(); return a / b; });
  kern('rem/2', function (I, a, b) { needInt(a); needInt(b); if (b === 0n) throw badArith(); return a % b; });
  kern('round/1', function (I, x) { if (typeof x === 'bigint') return x; return BigInt(Math.sign(x) * Math.round(Math.abs(x))); });
  kern('trunc/1', function (I, x) { if (typeof x === 'bigint') return x; return BigInt(Math.trunc(x)); });
  kern('floor/1', function (I, x) { return typeof x === 'bigint' ? x : BigInt(Math.floor(x)); });
  kern('ceil/1', function (I, x) { return typeof x === 'bigint' ? x : BigInt(Math.ceil(x)); });
  kern('max/2', function (I, a, b) { return cmpTerm(a, b) >= 0 ? a : b; });
  kern('min/2', function (I, a, b) { return cmpTerm(a, b) <= 0 ? a : b; });
  kern('to_string/1', function (I, x) { return toStr(x); });
  kern('inspect/1', function (I, x) { return inspect(x); });
  kern('inspect/2', function (I, x, o) { return inspect(x, kwObj(o)); });
  kern('not/1', function (I, x) { return !x; });
  kern('apply/2', function (I, f, args) { return I.callFn(f, args); });
  kern('apply/3', function (I, m, f, args) { return I.callRemote(atomName(m), atomName(f), args); });
  kern('self/0', function () { return atom('pid'); });
  kern('binary_part/3', function (I, s, st, len) { return s.substr(Number(st), Number(len)); });
  kern('then/2', function (I, x, f) { return I.callFn(f, [x]); });
  kern('tap/2', function (I, x, f) { I.callFn(f, [x]); return x; });
  kern('dbg/1', function (I, x) { I.out += inspect(x) + '\n'; return x; });
  function kwObj(o) { var r = {}; if (Array.isArray(o)) o.forEach(function (t) { if (t instanceof Tuple) r[atomName(t.items[0])] = t.items[1]; }); return r; }

  // IO
  lib('IO', 'puts/1', function (I, x) { I.out += toStr(x) + '\n'; return atom('ok'); });
  lib('IO', 'puts/2', function (I, dev, x) { if (atomName(dev) !== 'stderr') I.out += toStr(x) + '\n'; return atom('ok'); });
  lib('IO', 'write/1', function (I, x) { I.out += toStr(x); return atom('ok'); });
  lib('IO', 'inspect/1', function (I, x) { I.out += inspect(x) + '\n'; return x; });
  lib('IO', 'inspect/2', function (I, x, o) { var ko = kwObj(o); I.out += (ko.label !== undefined ? toStr(ko.label) + ': ' : '') + inspect(x, ko) + '\n'; return x; });
  lib('IO', 'gets/1', function (I, prompt) { I.out += toStr(prompt); if (I.ip >= I.input.length) return atom('eof'); var e = I.input.indexOf('\n', I.ip); var l = e < 0 ? I.input.slice(I.ip) : I.input.slice(I.ip, e); I.ip = e < 0 ? I.input.length : e + 1; return l.replace(/\r$/, '') + '\n'; });
  lib('IO', 'read/2', function (I, dev, what) { if (I.ip >= I.input.length) return atom('eof'); if (atomName(what) === 'eof' || atomName(what) === 'all') { var r = I.input.slice(I.ip); I.ip = I.input.length; return r; } return LIBS.IO['gets/1'](I, ''); });
  lib('IO', 'read/1', function (I, what) { return LIBS.IO['read/2'](I, null, what); });

  // Enum
  function E(name, fn) { lib('Enum', name, fn); }
  function L(I, x) { return I.toList(x); }
  E('map/2', function (I, c, f) { needFun(I, f); return L(I, c).map(function (x) { return I.callFn(f, [x]); }); });
  E('each/2', function (I, c, f) { L(I, c).forEach(function (x) { I.callFn(f, [x]); }); return atom('ok'); });
  E('filter/2', function (I, c, f) { return L(I, c).filter(function (x) { return truthy(I.callFn(f, [x])); }); });
  E('reject/2', function (I, c, f) { return L(I, c).filter(function (x) { return !truthy(I.callFn(f, [x])); }); });
  E('reduce/2', function (I, c, f) { var a = L(I, c); if (!a.length) throw new Exc('Enum.EmptyError', 'empty error'); var acc = a[0]; for (var i = 1; i < a.length; i++) acc = I.callFn(f, [a[i], acc]); return acc; });
  E('reduce/3', function (I, c, acc, f) { L(I, c).forEach(function (x) { acc = I.callFn(f, [x, acc]); }); return acc; });
  E('reduce_while/3', function (I, c, acc, f) { var a = L(I, c); for (var i = 0; i < a.length; i++) { var r = I.callFn(f, [a[i], acc]); if (!(r instanceof Tuple)) throw argErr('reduce_while expects {:cont, acc} or {:halt, acc}'); acc = r.items[1]; if (atomName(r.items[0]) === 'halt') break; } return acc; });
  E('scan/2', function (I, c, f) { var a = L(I, c), out = [], acc; a.forEach(function (x, i) { acc = i === 0 ? x : I.callFn(f, [x, acc]); out.push(acc); }); return out; });
  E('scan/3', function (I, c, acc, f) { return L(I, c).map(function (x) { acc = I.callFn(f, [x, acc]); return acc; }); });
  E('sum/1', function (I, c) { return L(I, c).reduce(function (s, x) { return I.arith('+', s, x); }, 0n); });
  E('product/1', function (I, c) { return L(I, c).reduce(function (s, x) { return I.arith('*', s, x); }, 1n); });
  E('count/1', function (I, c) { return BigInt(L(I, c).length); });
  E('count/2', function (I, c, f) { return BigInt(L(I, c).filter(function (x) { return truthy(I.callFn(f, [x])); }).length); });
  function emptyErr() { return new Exc('Enum.EmptyError', 'empty error'); }
  E('max/1', function (I, c) { var a = L(I, c); if (!a.length) throw emptyErr(); return a.reduce(function (m, x) { return cmpTerm(x, m) > 0 ? x : m; }); });
  E('min/1', function (I, c) { var a = L(I, c); if (!a.length) throw emptyErr(); return a.reduce(function (m, x) { return cmpTerm(x, m) < 0 ? x : m; }); });
  E('max_by/2', function (I, c, f) { var a = L(I, c); if (!a.length) throw emptyErr(); var best = a[0], bk = I.callFn(f, [a[0]]); a.slice(1).forEach(function (x) { var k = I.callFn(f, [x]); if (cmpTerm(k, bk) > 0) { best = x; bk = k; } }); return best; });
  E('min_by/2', function (I, c, f) { var a = L(I, c); if (!a.length) throw emptyErr(); var best = a[0], bk = I.callFn(f, [a[0]]); a.slice(1).forEach(function (x) { var k = I.callFn(f, [x]); if (cmpTerm(k, bk) < 0) { best = x; bk = k; } }); return best; });
  E('min_max/1', function (I, c) { return new Tuple([LIBS.Enum['min/1'](I, c), LIBS.Enum['max/1'](I, c)]); });
  function stableSort(a, cmp) { return a.map(function (x, i) { return [x, i]; }).sort(function (p, q) { return cmp(p[0], q[0]) || p[1] - q[1]; }).map(function (p) { return p[0]; }); }
  E('sort/1', function (I, c) { return stableSort(L(I, c).slice(), cmpTerm); });
  E('sort/2', function (I, c, how) {
    if (how instanceof Atom) return stableSort(L(I, c).slice(), how.name === 'desc' ? function (a, b) { return cmpTerm(b, a); } : cmpTerm);
    return stableSort(L(I, c).slice(), function (a, b) { return truthy(I.callFn(how, [a, b])) ? -1 : truthy(I.callFn(how, [b, a])) ? 1 : 0; });
  });
  E('sort_by/2', function (I, c, f) { var a = L(I, c).map(function (x) { return [I.callFn(f, [x]), x]; }); return stableSort(a, function (p, q) { return cmpTerm(p[0], q[0]); }).map(function (p) { return p[1]; }); });
  E('sort_by/3', function (I, c, f, how) { var desc = how instanceof Atom && how.name === 'desc'; var a = L(I, c).map(function (x) { return [I.callFn(f, [x]), x]; }); return stableSort(a, function (p, q) { return desc ? cmpTerm(q[0], p[0]) : cmpTerm(p[0], q[0]); }).map(function (p) { return p[1]; }); });
  E('reverse/1', function (I, c) { return L(I, c).slice().reverse(); });
  E('join/1', function (I, c) { return L(I, c).map(function (x) { return toStr(x); }).join(''); });
  E('join/2', function (I, c, sep) { return L(I, c).map(function (x) { return toStr(x); }).join(sep); });
  E('map_join/3', function (I, c, sep, f) { return L(I, c).map(function (x) { return toStr(I.callFn(f, [x])); }).join(sep); });
  E('map_join/2', function (I, c, f) { return L(I, c).map(function (x) { return toStr(I.callFn(f, [x])); }).join(''); });
  E('with_index/1', function (I, c) { return L(I, c).map(function (x, i) { return new Tuple([x, BigInt(i)]); }); });
  E('with_index/2', function (I, c, off) { return L(I, c).map(function (x, i) { return typeof off === 'bigint' ? new Tuple([x, BigInt(i) + off]) : I.callFn(off, [x, BigInt(i)]); }); });
  E('zip/2', function (I, a, b) { a = L(I, a); b = L(I, b); var n = Math.min(a.length, b.length), r = []; for (var i = 0; i < n; i++) r.push(new Tuple([a[i], b[i]])); return r; });
  E('zip_with/3', function (I, a, b, f) { a = L(I, a); b = L(I, b); var n = Math.min(a.length, b.length), r = []; for (var i = 0; i < n; i++) r.push(I.callFn(f, [a[i], b[i]])); return r; });
  E('take/2', function (I, c, n) { var a = L(I, c), k = Number(n); return k >= 0 ? a.slice(0, k) : a.slice(Math.max(0, a.length + k)); });
  E('drop/2', function (I, c, n) { var a = L(I, c), k = Number(n); return k >= 0 ? a.slice(k) : a.slice(0, Math.max(0, a.length + k)); });
  E('take_while/2', function (I, c, f) { var a = L(I, c), r = []; for (var i = 0; i < a.length && truthy(I.callFn(f, [a[i]])); i++) r.push(a[i]); return r; });
  E('drop_while/2', function (I, c, f) { var a = L(I, c), i = 0; while (i < a.length && truthy(I.callFn(f, [a[i]]))) i++; return a.slice(i); });
  E('split/2', function (I, c, n) { var a = L(I, c), k = Number(n); return new Tuple([a.slice(0, k), a.slice(k)]); });
  E('split_with/2', function (I, c, f) { var y = [], n = []; L(I, c).forEach(function (x) { (truthy(I.callFn(f, [x])) ? y : n).push(x); }); return new Tuple([y, n]); });
  E('member?/2', function (I, c, x) { return I.member(c, x); });
  E('find/2', function (I, c, f) { var a = L(I, c); for (var i = 0; i < a.length; i++) if (truthy(I.callFn(f, [a[i]]))) return a[i]; return null; });
  E('find/3', function (I, c, d, f) { var a = L(I, c); for (var i = 0; i < a.length; i++) if (truthy(I.callFn(f, [a[i]]))) return a[i]; return d; });
  E('find_index/2', function (I, c, f) { var a = L(I, c); for (var i = 0; i < a.length; i++) if (truthy(I.callFn(f, [a[i]]))) return BigInt(i); return null; });
  E('find_value/2', function (I, c, f) { var a = L(I, c); for (var i = 0; i < a.length; i++) { var r = I.callFn(f, [a[i]]); if (truthy(r)) return r; } return null; });
  E('all?/1', function (I, c) { return L(I, c).every(truthy); });
  E('any?/1', function (I, c) { return L(I, c).some(truthy); });
  E('all?/2', function (I, c, f) { return L(I, c).every(function (x) { return truthy(I.callFn(f, [x])); }); });
  E('any?/2', function (I, c, f) { return L(I, c).some(function (x) { return truthy(I.callFn(f, [x])); }); });
  E('empty?/1', function (I, c) { return L(I, c).length === 0; });
  E('uniq/1', function (I, c) { var out = []; L(I, c).forEach(function (x) { if (!out.some(function (y) { return eqTerm(x, y, true); })) out.push(x); }); return out; });
  E('uniq_by/2', function (I, c, f) { var out = [], keys = []; L(I, c).forEach(function (x) { var k = I.callFn(f, [x]); if (!keys.some(function (y) { return eqTerm(k, y, true); })) { keys.push(k); out.push(x); } }); return out; });
  E('dedup/1', function (I, c) { var out = []; L(I, c).forEach(function (x) { if (!out.length || !eqTerm(out[out.length - 1], x, true)) out.push(x); }); return out; });
  E('frequencies/1', function (I, c) { var m = new EMap(); L(I, c).forEach(function (x) { var v = m.get(x); m = m.put(x, (v === undefined ? 0n : v) + 1n); }); return m; });
  E('frequencies_by/2', function (I, c, f) { var m = new EMap(); L(I, c).forEach(function (x) { var k = I.callFn(f, [x]), v = m.get(k); m = m.put(k, (v === undefined ? 0n : v) + 1n); }); return m; });
  E('group_by/2', function (I, c, f) { var m = new EMap(); L(I, c).forEach(function (x) { var k = I.callFn(f, [x]), v = m.get(k); m = m.put(k, (v || []).concat([x])); }); return m; });
  E('group_by/3', function (I, c, f, g) { var m = new EMap(); L(I, c).forEach(function (x) { var k = I.callFn(f, [x]), v = m.get(k); m = m.put(k, (v || []).concat([I.callFn(g, [x])])); }); return m; });
  E('chunk_every/2', function (I, c, n) { var a = L(I, c), k = Number(n), r = []; for (var i = 0; i < a.length; i += k) r.push(a.slice(i, i + k)); return r; });
  E('chunk_every/3', function (I, c, n, st) { var a = L(I, c), k = Number(n), s = Number(st), r = []; for (var i = 0; i < a.length; i += s) { r.push(a.slice(i, i + k)); if (i + k >= a.length) break; } return r; });
  E('chunk_by/2', function (I, c, f) { var a = L(I, c), r = [], last; a.forEach(function (x, i) { var k = I.callFn(f, [x]); if (i === 0 || !eqTerm(k, last, true)) r.push([x]); else r[r.length - 1].push(x); last = k; }); return r; });
  E('flat_map/2', function (I, c, f) { var r = []; L(I, c).forEach(function (x) { r = r.concat(L(I, I.callFn(f, [x]))); }); return r; });
  E('concat/1', function (I, c) { var r = []; L(I, c).forEach(function (x) { r = r.concat(L(I, x)); }); return r; });
  E('concat/2', function (I, a, b) { return L(I, a).concat(L(I, b)); });
  E('into/2', function (I, c, into) { return I.collectInto(into, L(I, c)); });
  E('into/3', function (I, c, into, f) { return I.collectInto(into, L(I, c).map(function (x) { return I.callFn(f, [x]); })); });
  E('to_list/1', function (I, c) { return L(I, c).slice(); });
  E('at/2', function (I, c, i) { var a = L(I, c), k = Number(i); if (k < 0) k += a.length; return k >= 0 && k < a.length ? a[k] : null; });
  E('at/3', function (I, c, i, d) { var a = L(I, c), k = Number(i); if (k < 0) k += a.length; return k >= 0 && k < a.length ? a[k] : d; });
  E('fetch!/2', function (I, c, i) { var a = L(I, c), k = Number(i); if (k < 0) k += a.length; if (k < 0 || k >= a.length) throw new Exc('Enum.OutOfBoundsError', 'out of bounds error'); return a[k]; });
  E('slice/2', function (I, c, r) { var a = L(I, c); if (!(r instanceof Range)) throw argErr('Enum.slice/2 expects a range'); var f = Number(r.first), l = Number(r.last); if (f < 0) f += a.length; if (l < 0) l += a.length; return a.slice(f, l + 1); });
  E('slice/3', function (I, c, st, n) { var a = L(I, c), s = Number(st); if (s < 0) s += a.length; return a.slice(s, s + Number(n)); });
  E('random/1', function (I, c) { var a = L(I, c); if (!a.length) throw emptyErr(); return a[Math.floor(Math.random() * a.length)]; });
  E('shuffle/1', function (I, c) { var a = L(I, c).slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; });
  E('intersperse/2', function (I, c, sep) { var a = L(I, c), r = []; a.forEach(function (x, i) { if (i) r.push(sep); r.push(x); }); return r; });
  E('reverse/2', function (I, c, tail) { return L(I, c).slice().reverse().concat(tail); });
  E('each_with_index/2', function (I, c, f) { L(I, c).forEach(function (x, i) { I.callFn(f, [x, BigInt(i)]); }); return atom('ok'); });
  E('filter_map/3', function (I, c, f, g) { return L(I, c).filter(function (x) { return truthy(I.callFn(f, [x])); }).map(function (x) { return I.callFn(g, [x]); }); });
  E('unzip/1', function (I, c) { var a = [], b = []; L(I, c).forEach(function (t) { a.push(t.items[0]); b.push(t.items[1]); }); return new Tuple([a, b]); });
  E('sum_by/2', function (I, c, f) { return L(I, c).reduce(function (s, x) { return I.arith('+', s, I.callFn(f, [x])); }, 0n); });
  E('product_by/2', function (I, c, f) { return L(I, c).reduce(function (s, x) { return I.arith('*', s, I.callFn(f, [x])); }, 1n); });

  // String
  function S(name, fn) { lib('String', name, fn); }
  S('upcase/1', function (I, s) { return needStr(s).toUpperCase(); });
  S('downcase/1', function (I, s) { return needStr(s).toLowerCase(); });
  S('capitalize/1', function (I, s) { s = needStr(s); var g = graphemes(s); return g.length ? g[0].toUpperCase() + g.slice(1).join('').toLowerCase() : ''; });
  S('length/1', function (I, s) { return BigInt(graphemes(needStr(s)).length); });
  S('reverse/1', function (I, s) { return graphemes(needStr(s)).reverse().join(''); });
  S('split/1', function (I, s) { return needStr(s).split(/\s+/).filter(Boolean); });
  S('split/2', function (I, s, sep) { needStr(s); if (sep instanceof Regex) return s.split(new RegExp(sep.src, 'g' + sep.re.flags.replace('g', ''))); if (Array.isArray(sep)) { var parts = [s]; sep.forEach(function (p) { parts = [].concat.apply([], parts.map(function (x) { return x.split(p); })); }); return parts; } if (sep === '') return [''].concat(graphemes(s)).concat(['']); return s.split(sep); });
  S('split/3', function (I, s, sep, o) { var ko = kwObj(o), parts = LIBS.String['split/2'](I, s, sep); if (ko.trim === true) parts = parts.filter(function (p) { return p !== ''; }); if (ko.parts !== undefined) { var k = Number(ko.parts); if (parts.length > k) { var joined = s.split(sep); parts = joined.slice(0, k - 1).concat([joined.slice(k - 1).join(sep)]); } } return parts; });
  S('split_at/2', function (I, s, n) { var g = graphemes(s), k = Number(n); if (k < 0) k = Math.max(0, g.length + k); return new Tuple([g.slice(0, k).join(''), g.slice(k).join('')]); });
  S('trim/1', function (I, s) { return needStr(s).trim(); });
  S('trim/2', function (I, s, c) { var re = new RegExp('^(' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')+|(' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')+$', 'g'); return s.replace(re, ''); });
  S('trim_leading/1', function (I, s) { return needStr(s).replace(/^\s+/, ''); });
  S('trim_trailing/1', function (I, s) { return needStr(s).replace(/\s+$/, ''); });
  S('contains?/2', function (I, s, p) { needStr(s); if (Array.isArray(p)) return p.some(function (x) { return s.indexOf(x) >= 0; }); if (p instanceof Regex) return p.re.test(s); return s.indexOf(p) >= 0; });
  S('starts_with?/2', function (I, s, p) { needStr(s); return (Array.isArray(p) ? p : [p]).some(function (x) { return s.startsWith(x); }); });
  S('ends_with?/2', function (I, s, p) { needStr(s); return (Array.isArray(p) ? p : [p]).some(function (x) { return s.endsWith(x); }); });
  S('replace/3', function (I, s, a, b) { needStr(s); if (a instanceof Regex) return s.replace(new RegExp(a.src, 'g' + a.re.flags.replace('g', '')), typeof b === 'string' ? b.replace(/\\(\d)/g, '$$$1') : function (m) { return toStr(I.callFn(b, [m])); }); return s.split(a).join(b); });
  S('replace/4', function (I, s, a, b, o) { var ko = kwObj(o); if (ko.global === false) return s.replace(a, b); return LIBS.String['replace/3'](I, s, a, b); });
  S('to_integer/1', function (I, s) { s = needStr(s); if (!/^[+-]?\d+$/.test(s)) throw argErr('errors were found at the given arguments:\n\n  * 1st argument: not a textual representation of an integer'); return BigInt(s); });
  S('to_integer/2', function (I, s, b) { var r = parseInt(s, Number(b)); if (isNaN(r)) throw argErr('not a textual representation of an integer'); return BigInt(r); });
  S('to_float/1', function (I, s) { s = needStr(s); if (!/^[+-]?\d+\.\d+([eE][+-]?\d+)?$/.test(s)) throw argErr('errors were found at the given arguments:\n\n  * 1st argument: not a textual representation of a float'); return parseFloat(s); });
  S('to_atom/1', function (I, s) { return atom(needStr(s)); });
  S('to_existing_atom/1', function (I, s) { return atom(needStr(s)); });
  S('to_charlist/1', function (I, s) { return Array.from(needStr(s)).map(function (c) { return BigInt(c.codePointAt(0)); }); });
  S('duplicate/2', function (I, s, n) { return needStr(s).repeat(Number(n)); });
  S('graphemes/1', function (I, s) { return graphemes(needStr(s)); });
  S('codepoints/1', function (I, s) { return graphemes(needStr(s)); });
  S('slice/2', function (I, s, r) { var g = graphemes(needStr(s)); if (r instanceof Range) { var f = Number(r.first), l = Number(r.last); if (f < 0) f += g.length; if (l < 0) l += g.length; return g.slice(f, l + 1).join(''); } var k = Number(r); if (k < 0) k += g.length; return g.slice(k).join(''); });
  S('slice/3', function (I, s, st, n) { var g = graphemes(needStr(s)), k = Number(st); if (k < 0) k = Math.max(0, k + g.length); return g.slice(k, k + Number(n)).join(''); });
  S('at/2', function (I, s, i) { var g = graphemes(needStr(s)), k = Number(i); if (k < 0) k += g.length; return k >= 0 && k < g.length ? g[k] : null; });
  S('first/1', function (I, s) { var g = graphemes(needStr(s)); return g.length ? g[0] : null; });
  S('last/1', function (I, s) { var g = graphemes(needStr(s)); return g.length ? g[g.length - 1] : null; });
  S('pad_leading/2', function (I, s, n) { return needStr(s).padStart(Number(n), ' '); });
  S('pad_leading/3', function (I, s, n, p) { return needStr(s).padStart(Number(n), p); });
  S('pad_trailing/2', function (I, s, n) { return needStr(s).padEnd(Number(n), ' '); });
  S('pad_trailing/3', function (I, s, n, p) { return needStr(s).padEnd(Number(n), p); });
  S('equivalent?/2', function (I, a, b) { return a === b; });
  S('count/2', function (I, s, p) { return BigInt(needStr(s).split(p).length - 1); });
  S('match?/2', function (I, s, r) { return r.re.test(s); });
  S('valid?/1', function () { return true; });
  S('jaro_distance/2', function () { return 0.0; });
  lib('Regex', 'match?/2', function (I, r, s) { return r.re.test(s); });
  lib('Regex', 'run/2', function (I, r, s) { var m = r.re.exec(s); return m ? Array.from(m).map(function (x) { return x === undefined ? '' : x; }) : null; });
  lib('Regex', 'scan/2', function (I, r, s) { var re = new RegExp(r.src, 'g' + r.re.flags.replace('g', '')), out = [], m; while ((m = re.exec(s))) { out.push(Array.from(m).map(function (x) { return x === undefined ? '' : x; })); if (!m[0].length) re.lastIndex++; } return out; });
  lib('Regex', 'replace/3', function (I, r, s, b) { return LIBS.String['replace/3'](I, s, r, b); });
  lib('Regex', 'split/2', function (I, r, s) { return LIBS.String['split/2'](I, s, r); });

  // Integer
  lib('Integer', 'to_string/1', function (I, n) { return needInt(n).toString(); });
  lib('Integer', 'to_string/2', function (I, n, b) { return needInt(n).toString(Number(b)).toUpperCase(); });
  lib('Integer', 'parse/1', function (I, s) { var m = /^[+-]?\d+/.exec(needStr(s)); return m ? new Tuple([BigInt(m[0]), s.slice(m[0].length)]) : atom('error'); });
  lib('Integer', 'parse/2', function (I, s, b) { var r = parseInt(s, Number(b)); return isNaN(r) ? atom('error') : new Tuple([BigInt(r), '']); });
  lib('Integer', 'digits/1', function (I, n) { return needInt(n < 0n ? -n : n).toString().split('').map(function (d) { return BigInt(d); }); });
  lib('Integer', 'undigits/1', function (I, d) { return d.reduce(function (s, x) { return s * 10n + x; }, 0n); });
  lib('Integer', 'pow/2', function (I, a, b) { if (needInt(b) < 0n) throw badArith(); return needInt(a) ** b; });
  lib('Integer', 'gcd/2', function (I, a, b) { a = needInt(a); b = needInt(b); if (a < 0n) a = -a; if (b < 0n) b = -b; while (b) { var t = a % b; a = b; b = t; } return a; });
  lib('Integer', 'is_even/1', function (I, n) { return typeof n === 'bigint' && n % 2n === 0n; });
  lib('Integer', 'is_odd/1', function (I, n) { return typeof n === 'bigint' && n % 2n !== 0n; });
  lib('Integer', 'mod/2', function (I, a, b) { needInt(a); needInt(b); if (b === 0n) throw badArith(); var r = a % b; if (r !== 0n && (r < 0n) !== (b < 0n)) r += b; return r; });
  lib('Integer', 'floor_div/2', function (I, a, b) { needInt(a); needInt(b); if (b === 0n) throw badArith(); var q = a / b; if (a % b !== 0n && (a < 0n) !== (b < 0n)) q -= 1n; return q; });
  // Float
  function roundTo(x, d) { var m = Math.pow(10, d); return Math.round(Math.abs(x) * m + 1e-9 * 0) / m * Math.sign(x); }
  lib('Float', 'round/1', function (I, x) { return Math.sign(x) * Math.round(Math.abs(x)); });
  lib('Float', 'round/2', function (I, x, d) { if (typeof x !== 'number') throw argErr('Float.round/2 expects a float, got: ' + inspect(x)); return Number(roundTo(x, Number(d)).toFixed(Number(d))); });
  lib('Float', 'floor/1', function (I, x) { return Math.floor(x); });
  lib('Float', 'floor/2', function (I, x, d) { var m = Math.pow(10, Number(d)); return Math.floor(x * m) / m; });
  lib('Float', 'ceil/1', function (I, x) { return Math.ceil(x); });
  lib('Float', 'ceil/2', function (I, x, d) { var m = Math.pow(10, Number(d)); return Math.ceil(x * m) / m; });
  lib('Float', 'to_string/1', function (I, x) { return fmtFloat(x); });
  lib('Float', 'parse/1', function (I, s) { var m = /^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(s); return m ? new Tuple([parseFloat(m[0]), s.slice(m[0].length)]) : atom('error'); });
  lib('Float', 'pow/2', function (I, a, b) { return Math.pow(a, Number(b)); });
  // Map
  function M(name, fn) { lib('Map', name, fn); }
  function needMap(m) { if (!(m instanceof EMap)) throw new Exc('BadMapError', 'expected a map, got: ' + inspect(m)); return m; }
  M('new/0', function () { return new EMap(); });
  M('new/1', function (I, c) { var m = new EMap(); L(I, c).forEach(function (t) { m = m.put(t.items[0], t.items[1]); }); return m; });
  M('new/2', function (I, c, f) { var m = new EMap(); L(I, c).forEach(function (x) { var t = I.callFn(f, [x]); m = m.put(t.items[0], t.items[1]); }); return m; });
  M('get/2', function (I, m, k) { var v = needMap(m).get(k); return v === undefined ? null : v; });
  M('get/3', function (I, m, k, d) { var v = needMap(m).get(k); return v === undefined ? d : v; });
  M('fetch/2', function (I, m, k) { var v = needMap(m).get(k); return v === undefined ? atom('error') : new Tuple([atom('ok'), v]); });
  M('fetch!/2', function (I, m, k) { var v = needMap(m).get(k); if (v === undefined) throw new Exc('KeyError', 'key ' + inspect(k) + ' not found in: ' + inspect(m)); return v; });
  M('put/3', function (I, m, k, v) { return needMap(m).put(k, v); });
  M('put_new/3', function (I, m, k, v) { return needMap(m).has(k) ? m : m.put(k, v); });
  M('delete/2', function (I, m, k) { return needMap(m).del(k); });
  M('drop/2', function (I, m, ks) { ks.forEach(function (k) { m = m.del(k); }); return m; });
  M('take/2', function (I, m, ks) { var r = new EMap(); ks.forEach(function (k) { if (m.has(k)) r = r.put(k, m.get(k)); }); return r; });
  M('keys/1', function (I, m) { return needMap(m).entries().map(function (e) { return e[0]; }); });
  M('values/1', function (I, m) { return needMap(m).entries().map(function (e) { return e[1]; }); });
  M('has_key?/2', function (I, m, k) { return needMap(m).has(k); });
  M('to_list/1', function (I, m) { return L(I, needMap(m)); });
  M('merge/2', function (I, a, b) { needMap(b).entries().forEach(function (e) { a = needMap(a).put(e[0], e[1]); }); return a; });
  M('merge/3', function (I, a, b, f) { b.entries().forEach(function (e) { a = a.has(e[0]) ? a.put(e[0], I.callFn(f, [e[0], a.get(e[0]), e[1]])) : a.put(e[0], e[1]); }); return a; });
  M('update/4', function (I, m, k, d, f) { return needMap(m).has(k) ? m.put(k, I.callFn(f, [m.get(k)])) : m.put(k, d); });
  M('update!/3', function (I, m, k, f) { if (!needMap(m).has(k)) throw new Exc('KeyError', 'key ' + inspect(k) + ' not found in: ' + inspect(m)); return m.put(k, I.callFn(f, [m.get(k)])); });
  M('filter/2', function (I, m, f) { var r = new EMap(); m.entries().forEach(function (e) { if (truthy(I.callFn(f, [new Tuple(e)]))) r = r.put(e[0], e[1]); }); return r; });
  M('reject/2', function (I, m, f) { var r = new EMap(); m.entries().forEach(function (e) { if (!truthy(I.callFn(f, [new Tuple(e)]))) r = r.put(e[0], e[1]); }); return r; });
  M('map/2', function (I, m, f) { var r = new EMap(); m.entries().forEach(function (e) { r = r.put(e[0], I.callFn(f, [new Tuple(e)])); }); return r; });
  M('from_struct/1', function (I, m) { return m.del(atom('__struct__')); });
  // List
  lib('List', 'first/1', function (I, l) { return l.length ? l[0] : null; });
  lib('List', 'first/2', function (I, l, d) { return l.length ? l[0] : d; });
  lib('List', 'last/1', function (I, l) { return l.length ? l[l.length - 1] : null; });
  lib('List', 'last/2', function (I, l, d) { return l.length ? l[l.length - 1] : d; });
  lib('List', 'flatten/1', function (I, l) { var out = []; (function f(x) { x.forEach(function (e) { if (Array.isArray(e)) f(e); else out.push(e); }); })(l); return out; });
  lib('List', 'delete/2', function (I, l, x) { var r = l.slice(); for (var i = 0; i < r.length; i++) if (eqTerm(r[i], x, true)) { r.splice(i, 1); break; } return r; });
  lib('List', 'delete_at/2', function (I, l, i) { var r = l.slice(), k = Number(i); if (k < 0) k += r.length; r.splice(k, 1); return r; });
  lib('List', 'insert_at/3', function (I, l, i, x) { var r = l.slice(), k = Number(i); if (k < 0) k += r.length + 1; r.splice(k, 0, x); return r; });
  lib('List', 'replace_at/3', function (I, l, i, x) { var r = l.slice(), k = Number(i); if (k < 0) k += r.length; if (k >= 0 && k < r.length) r[k] = x; return r; });
  lib('List', 'update_at/3', function (I, l, i, f) { var r = l.slice(), k = Number(i); if (k < 0) k += r.length; if (k >= 0 && k < r.length) r[k] = I.callFn(f, [r[k]]); return r; });
  lib('List', 'duplicate/2', function (I, x, n) { var r = []; for (var i = 0; i < Number(n); i++) r.push(x); return r; });
  lib('List', 'wrap/1', function (I, x) { return x === null ? [] : Array.isArray(x) ? x : [x]; });
  lib('List', 'foldl/3', function (I, l, acc, f) { l.forEach(function (x) { acc = I.callFn(f, [x, acc]); }); return acc; });
  lib('List', 'foldr/3', function (I, l, acc, f) { for (var i = l.length - 1; i >= 0; i--) acc = I.callFn(f, [l[i], acc]); return acc; });
  lib('List', 'to_tuple/1', function (I, l) { return new Tuple(l.slice()); });
  lib('List', 'to_string/1', function (I, l) { return toStr(l); });
  lib('List', 'zip/1', function (I, ls) { var n = Math.min.apply(null, ls.map(function (l) { return l.length; })), r = []; for (var i = 0; i < n; i++) r.push(new Tuple(ls.map(function (l) { return l[i]; }))); return r; });
  lib('List', 'keyfind/3', function (I, l, k, pos) { for (var i = 0; i < l.length; i++) if (l[i] instanceof Tuple && eqTerm(l[i].items[Number(pos)], k, false)) return l[i]; return null; });
  lib('List', 'sum/1', function (I, l) { return LIBS.Enum['sum/1'](I, l); });
  // Tuple
  lib('Tuple', 'to_list/1', function (I, t) { return t.items.slice(); });
  lib('Tuple', 'append/2', function (I, t, x) { return new Tuple(t.items.concat([x])); });
  lib('Tuple', 'delete_at/2', function (I, t, i) { var a = t.items.slice(); a.splice(Number(i), 1); return new Tuple(a); });
  lib('Tuple', 'insert_at/3', function (I, t, i, x) { var a = t.items.slice(); a.splice(Number(i), 0, x); return new Tuple(a); });
  lib('Tuple', 'duplicate/2', function (I, x, n) { var a = []; for (var i = 0; i < Number(n); i++) a.push(x); return new Tuple(a); });
  // Keyword
  lib('Keyword', 'get/2', function (I, l, k) { for (var i = 0; i < l.length; i++) if (l[i].items[0] === k) return l[i].items[1]; return null; });
  lib('Keyword', 'get/3', function (I, l, k, d) { for (var i = 0; i < l.length; i++) if (l[i].items[0] === k) return l[i].items[1]; return d; });
  lib('Keyword', 'put/3', function (I, l, k, v) { return l.filter(function (t) { return t.items[0] !== k; }).concat([]).reduce(function (a, t) { a.push(t); return a; }, [new Tuple([k, v])]); });
  lib('Keyword', 'keys/1', function (I, l) { return l.map(function (t) { return t.items[0]; }); });
  lib('Keyword', 'values/1', function (I, l) { return l.map(function (t) { return t.items[1]; }); });
  lib('Keyword', 'has_key?/2', function (I, l, k) { return l.some(function (t) { return t.items[0] === k; }); });
  lib('Keyword', 'delete/2', function (I, l, k) { return l.filter(function (t) { return t.items[0] !== k; }); });
  // Range, :math, :rand, System, Process
  lib('Range', 'new/2', function (I, a, b) { return new Range(a, b, a <= b ? 1n : -1n); });
  lib('Range', 'new/3', function (I, a, b, s) { return new Range(a, b, s); });
  lib('math', 'sqrt/1', function (I, x) { if (Number(x) < 0) throw badArith(); return Math.sqrt(Number(x)); });
  lib('math', 'pow/2', function (I, a, b) { return Math.pow(Number(a), Number(b)); });
  lib('math', 'pi/0', function () { return Math.PI; });
  lib('math', 'floor/1', function (I, x) { return Math.floor(Number(x)); });
  lib('math', 'ceil/1', function (I, x) { return Math.ceil(Number(x)); });
  lib('math', 'log/1', function (I, x) { return Math.log(Number(x)); });
  lib('math', 'log10/1', function (I, x) { return Math.log10(Number(x)); });
  lib('math', 'log2/1', function (I, x) { return Math.log2(Number(x)); });
  ['sin', 'cos', 'tan', 'exp', 'atan', 'asin', 'acos'].forEach(function (f) { lib('math', f + '/1', function (I, x) { return Math[f](Number(x)); }); });
  lib('rand', 'uniform/0', function () { return Math.random(); });
  lib('rand', 'uniform/1', function (I, n) { return BigInt(1 + Math.floor(Math.random() * Number(n))); });
  lib('System', 'halt/0', function () { throw { halt: true }; });
  lib('System', 'halt/1', function () { throw { halt: true }; });
  lib('System', 'monotonic_time/0', function () { return BigInt(Date.now()); });
  lib('System', 'system_time/1', function () { return BigInt(Date.now()); });
  lib('Process', 'sleep/1', function () { return atom('ok'); });
  lib('erlang', 'system_time/0', function () { return BigInt(Date.now()); });

  function errText(e) {
    if (e instanceof Exc) {
      if (e.type === 'Timeout') return e.message;
      return '** (' + e.type + ') ' + e.message;
    }
    if (e instanceof Throw) return '** (throw) ' + inspect(e.v);
    if (e instanceof CompileErr) return 'error: ' + e.message + '\n  main.exs:' + e.line + '\n\n** (CompileError) main.exs: cannot compile file (errors have been logged)';
    if (e instanceof RangeError) return '** (StackOverflow) stack overflow: too many nested calls (does your recursion have a base case?)';
    return '** (RuntimeError) ' + (e && e.message || e);
  }
  function run(code, stdin) {
    var I = new Interp(stdin);
    try {
      var ast = new Parser(lex(code)).program();
      var top = new Scope(null);
      I.curMod = null;
      for (var i = 0; i < ast.exprs.length; i++) I.eval(ast.exprs[i], top, false);
      return { out: I.out, err: '' };
    } catch (e) {
      if (e && e.halt) return { out: I.out, err: '' };
      return { out: I.out, err: errText(e) };
    }
  }
  G.ElixirLang = { run: run };
})();
