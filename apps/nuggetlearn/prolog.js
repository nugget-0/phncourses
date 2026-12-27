/* Learning version of Prolog (like SWI-Prolog) for the lessons.
   Facts, rules, unification, backtracking, cut, if-then-else, negation, lists, arithmetic,
   findall / bagof / setof / forall / aggregate_all, assert / retract, format, strings, and
   :- initialization(main). directives.  Prolog.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;

  /* ---------- terms ---------- */
  function Atom(name) { this.name = name; }
  var ATOMS = Object.create(null);
  function atom(n) { return ATOMS[n] || (ATOMS[n] = new Atom(n)); }
  var VID = 0;
  function Var(name) { this.ref = undefined; this.name = name; this.id = ++VID; }
  function Str(f, args) { this.f = f; this.args = args; }
  function PStr(s) { this.s = s; }
  var NIL = atom('[]'), TRUE = atom('true'), EMPTY = atom('');
  function mk(f) { return new Str(f, Array.prototype.slice.call(arguments, 1)); }
  function cons(h, t) { return new Str('.', [h, t]); }
  function arrToList(a, tail) { var r = tail || NIL; for (var i = a.length - 1; i >= 0; i--) r = cons(a[i], r); return r; }
  function isNum(t) { return typeof t === 'bigint' || typeof t === 'number'; }
  function isCallable(t) { return t instanceof Atom || t instanceof Str; }
  function deref(t) { while (t instanceof Var && t.ref !== undefined) t = t.ref; return t; }
  function isCons(t) { return t instanceof Str && t.f === '.' && t.args.length === 2; }

  function PErr(term) { this.term = term; }
  function Halt(code) { this.code = code; }
  function typeErr(type, culprit) { return new PErr(mk('error', mk('type_error', atom(type), culprit), new Var())); }
  function instErr() { return new PErr(mk('error', atom('instantiation_error'), new Var())); }
  function evalErr(what) { return new PErr(mk('error', mk('evaluation_error', atom(what)), new Var())); }
  function domErr(d, c) { return new PErr(mk('error', mk('domain_error', atom(d), c), new Var())); }
  function existErr(name, arity) { return new PErr(mk('error', mk('existence_error', atom('procedure'), mk('/', atom(name), BigInt(arity))), new Var())); }

  function listToArr(l, strict) {
    var a = []; l = deref(l);
    while (isCons(l)) { a.push(l.args[0]); l = deref(l.args[1]); }
    if (l !== NIL) { if (!strict) return null; if (l instanceof Var) throw instErr(); throw typeErr('list', l); }
    return a;
  }

  /* ---------- operators ---------- */
  var OPS = { infix: Object.create(null), prefix: Object.create(null) };
  function op(p, type, names) { names.split(' ').forEach(function (n) { if (/^(xfx|xfy|yfx)$/.test(type)) OPS.infix[n] = { p: p, t: type }; else OPS.prefix[n] = { p: p, t: type }; }); }
  op(1200, 'xfx', ':- -->'); op(1200, 'fx', ':- ?-');
  op(1100, 'xfy', '; |'); op(1105, 'xfy', '|'); op(1050, 'xfy', '-> *->'); op(1000, 'xfy', ',');
  op(990, 'xfx', ':='); op(900, 'fy', '\\+');
  op(700, 'xfx', '= \\= == \\== @< @> @=< @>= =.. is =:= =\\= < > =< >= >:< :< as');
  op(600, 'xfy', ':'); op(500, 'yfx', '+ - /\\ \\/ xor'); op(400, 'yfx', '* / // rem mod div << >> divmod rdiv');
  op(200, 'xfx', '**'); op(200, 'xfy', '^'); op(200, 'fy', '- + \\'); op(100, 'yfx', '.'); op(1, 'fx', '$');
  op(1150, 'fx', 'dynamic discontiguous initialization module_transparent multifile public thread_local table');

  /* ---------- tokenizer ---------- */
  var SYMCH = '+-*/\\^<>=~:.?@#&$';
  function tokenize(src) {
    var toks = [], i = 0, n = src.length, line = 1, layout = true;
    function push(k, v, extra) { var t = { k: k, v: v, line: line, layout: layout }; if (extra) for (var x in extra) t[x] = extra[x]; toks.push(t); layout = false; }
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; layout = true; continue; }
      if (/\s/.test(c)) { i++; layout = true; continue; }
      if (c === '%') { while (i < n && src[i] !== '\n') i++; layout = true; continue; }
      if (c === '/' && src[i + 1] === '*') { var e = src.indexOf('*/', i + 2); if (e < 0) throw new SyntaxErr('comment /* is never closed', line); for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 2; layout = true; continue; }
      var m;
      if ((m = /^0'(\\.|''|.)/.exec(src.slice(i)))) { var ch = m[1]; if (ch === "''") ch = "'"; else if (ch[0] === '\\') ch = unesc(ch[1]); push('num', BigInt(ch.charCodeAt(0))); i += m[0].length; continue; }
      if ((m = /^0x[0-9a-fA-F]+|^0o[0-7]+|^0b[01]+/.exec(src.slice(i)))) { push('num', BigInt(m[0])); i += m[0].length; continue; }
      if ((m = /^\d[\d_]*(\.\d+([eE][+-]?\d+)?|[eE][+-]?\d+)?/.exec(src.slice(i)))) {
        var txt = m[0].replace(/_/g, '');
        push('num', /[.eE]/.test(txt) ? parseFloat(txt) : BigInt(txt)); i += m[0].length; continue;
      }
      if (/[a-z]/.test(c)) { m = /^[a-zA-Z0-9_]+/.exec(src.slice(i)); push('atom', m[0]); i += m[0].length; continue; }
      if (/[A-Z_]/.test(c)) { m = /^[a-zA-Z0-9_]+/.exec(src.slice(i)); push('var', m[0]); i += m[0].length; continue; }
      if (c === "'" || c === '"' || c === '`') {
        var q2 = c, s = '', j = i + 1;
        for (;;) {
          if (j >= n) throw new SyntaxErr('a quoted ' + q2 + ' is never closed', line);
          var d = src[j];
          if (d === q2) { if (src[j + 1] === q2) { s += q2; j += 2; continue; } break; }
          if (d === '\\') { var nx = src[j + 1]; if (nx === '\n') { j += 2; line++; continue; } s += unesc(nx); j += 2; continue; }
          if (d === '\n') line++;
          s += d; j++;
        }
        push(q2 === "'" ? 'qatom' : q2 === '"' ? 'str' : 'bq', s); i = j + 1; continue;
      }
      if ('()[]{},|'.indexOf(c) >= 0) { push('punct', c); i++; continue; }
      if (c === '!' || c === ';') { push('atom', c); i++; continue; }
      if (c === '.' && (i + 1 >= n || /[\s%]/.test(src[i + 1]))) { push('end', '.'); i++; continue; }
      if (SYMCH.indexOf(c) >= 0) { m = /^[+\-*/\\^<>=~:.?@#&$]+/.exec(src.slice(i)); push('atom', m[0]); i += m[0].length; continue; }
      throw new SyntaxErr('illegal character `' + c + "'", line);
    }
    toks.push({ k: 'eof', v: '', line: line, layout: true });
    return toks;
  }
  function unesc(c) { return { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '0': '\0', '\\': '\\', "'": "'", '"': '"', '`': '`', e: '\x1b', s: ' ' }[c] || c; }
  function SyntaxErr(msg, line) { this.message = msg; this.line = line; }

  /* ---------- parser ---------- */
  function Parser(toks) { this.t = toks; this.p = 0; this.varmap = null; }
  var PP = Parser.prototype;
  PP.peek = function () { return this.t[this.p]; };
  PP.next = function () { return this.t[this.p++]; };
  PP.isP = function (v) { var t = this.peek(); return t.k === 'punct' && t.v === v; };
  PP.expectP = function (v) { if (!this.isP(v)) this.fail('expected `' + v + "'"); this.p++; };
  PP.fail = function (msg) { var t = this.peek(); throw new SyntaxErr(msg + (t.k === 'eof' ? ' (reached the end of the file)' : t.k === 'end' ? ' before the full stop' : ' near `' + t.v + "'"), t.line); };
  PP.clause = function () {
    this.varmap = Object.create(null); this.varlist = [];
    if (this.peek().k === 'eof') return null;
    var t = this.parse(1200);
    if (this.peek().k !== 'end') this.fail('operator expected (did you forget a full stop or a comma?)');
    this.p++;
    return t;
  };
  function nameOf(tok) { return tok.k === 'atom' || tok.k === 'qatom' ? tok.v : tok.k === 'punct' && (tok.v === ',' || tok.v === '|') ? tok.v : null; }
  PP.startsTerm = function () { var t = this.peek(); if (t.k === 'eof' || t.k === 'end') return false; if (t.k === 'punct') return t.v === '(' || t.v === '[' || t.v === '{'; if (t.k === 'atom' && OPS.infix[t.v] && !OPS.prefix[t.v]) { var t2 = this.t[this.p + 1]; return t2 && t2.k === 'punct' && t2.v === '(' && !t2.layout; } return true; };
  PP.parse = function (max) {
    var left = this.primary(max), lp = left.p, term = left.t;
    for (;;) {
      var tok = this.peek(), name = nameOf(tok);
      if (name === null || tok.k === 'qatom') break;
      if (name === '|') name = ';';
      var o = OPS.infix[name];
      if (!o) break;
      var p = o.p, la = o.t === 'yfx' ? p : p - 1, ra = o.t === 'xfy' ? p : p - 1;
      if (p > max || lp > la) break;
      this.p++;
      var right = this.parse(ra);
      term = new Str(name, [term, right.t]); lp = p;
    }
    return { t: term, p: lp };
  };
  PP.mkVar = function (name) {
    if (name === '_') return new Var('_');
    if (!this.varmap[name]) { this.varmap[name] = new Var(name); this.varlist.push([name, this.varmap[name]]); }
    return this.varmap[name];
  };
  PP.args = function () {
    var args = [];
    for (;;) { args.push(this.parse(999).t); if (this.isP(',')) { this.p++; continue; } this.expectP(')'); return args; }
  };
  PP.primary = function (max) {
    var tok = this.next();
    switch (tok.k) {
      case 'num': return { t: tok.v, p: 0 };
      case 'var': return { t: this.mkVar(tok.v), p: 0 };
      case 'str': return { t: new PStr(tok.v), p: 0 };
      case 'bq': return { t: arrToList(tok.v.split('').map(function (c) { return BigInt(c.charCodeAt(0)); })), p: 0 };
      case 'punct':
        if (tok.v === '(') { var inner = this.parse(1200).t; this.expectP(')'); return { t: inner, p: 0 }; }
        if (tok.v === '[') {
          if (this.isP(']')) { this.p++; return this.afterName('[]', max); }
          var items = [this.parse(999).t], tail = NIL;
          while (this.isP(',')) { this.p++; items.push(this.parse(999).t); }
          if (this.isP('|')) { this.p++; tail = this.parse(999).t; }
          this.expectP(']');
          return { t: arrToList(items, tail), p: 0 };
        }
        if (tok.v === '{') {
          if (this.isP('}')) { this.p++; return this.afterName('{}', max); }
          var t = this.parse(1200).t; this.expectP('}');
          return { t: new Str('{}', [t]), p: 0 };
        }
        if (tok.v === ',') this.fail('unexpected comma');
        if (tok.v === '|') this.fail('unexpected |');
        this.p--; this.fail('unexpected `' + tok.v + "'");
        break;
      case 'atom': case 'qatom': {
        var name = tok.v;
        var nt = this.peek();
        if (nt.k === 'punct' && nt.v === '(' && !nt.layout) { this.p++; return { t: new Str(name, this.args()), p: 0 }; }
        if (tok.k === 'atom' && name === '-' && nt.k === 'num' && !nt.layout) { this.p++; return { t: -nt.v, p: 0 }; }
        if (tok.k === 'atom' && name === '+' && nt.k === 'num' && !nt.layout) { this.p++; return { t: nt.v, p: 0 }; }
        var pre = tok.k === 'atom' ? OPS.prefix[name] : null;
        if (pre && this.startsTerm()) {
          var p = pre.p, argMax = pre.t === 'fy' ? p : p - 1;
          if (p > max) { p = 999; argMax = 999; }
          var save = this.p;
          try { var arg = this.parse(argMax); return { t: new Str(name, [arg.t]), p: p }; }
          catch (e) { if (!(e instanceof SyntaxErr)) throw e; this.p = save; }
        }
        return { t: atom(name), p: (OPS.infix[name] || OPS.prefix[name]) && tok.k === 'atom' ? Math.min(max, Math.max((OPS.infix[name] || { p: 0 }).p, (OPS.prefix[name] || { p: 0 }).p)) : 0 };
      }
      case 'end': this.p--; this.fail('unexpected full stop (is something missing?)'); break;
      case 'eof': this.p--; this.fail('unexpected end of file'); break;
    }
    this.p--; this.fail('unexpected `' + tok.v + "'");
  };
  PP.afterName = function (name) { if (this.isP('(') && !this.peek().layout) { this.p++; return { t: new Str(name, this.args()), p: 0 }; } return { t: atom(name), p: 0 }; };

  /* ---------- writing ---------- */
  function fmtFloat(x) {
    if (x !== x) return 'nan';
    if (x === Infinity) return 'inf';
    if (x === -Infinity) return '-inf';
    var a = Math.abs(x);
    if (a !== 0 && (a >= 1e15 || a < 1e-4)) {
      var s = x.toExponential(), m = /^(-?\d)(\.\d+)?e([+-])(\d+)$/.exec(s);
      return m[1] + (m[2] || '.0') + 'e' + (m[3] === '-' ? '-' : '') + (m[4].length < 2 ? '0' + m[4] : m[4]);
    }
    var t = String(x);
    return t.indexOf('.') < 0 ? t + '.0' : t;
  }
  function atomNeedsQuote(n) {
    if (/^[a-z][a-zA-Z0-9_]*$/.test(n)) return false;
    if (n === '[]' || n === '!' || n === ';' || n === '{}' || n === ',') return n === ',';
    if (/^[+\-*/\\^<>=~:.?@#&$]+$/.test(n)) return false;
    return true;
  }
  function quoteAtom(n) { return "'" + n.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\t/g, '\\t') + "'"; }
  function fmtAtom(n, q) { return q && atomNeedsQuote(n) ? quoteAtom(n) : n; }
  function writeTerm(t, opts, prec) {
    if (prec === undefined) prec = 1200;
    t = deref(t);
    var q = opts.quoted;
    if (t instanceof Var) return '_' + (t.name && t.name !== '_' && opts.varNames ? t.name : 'G' + t.id);
    if (typeof t === 'bigint') return t.toString();
    if (typeof t === 'number') return fmtFloat(t);
    if (t instanceof PStr) return q ? JSON.stringify(t.s) : t.s;
    if (t instanceof Atom) { var s = fmtAtom(t.name, q); if (prec < 1200 && (OPS.infix[t.name] || OPS.prefix[t.name]) && t.name !== '[]' && OPS.infix[t.name] && OPS.infix[t.name].p > prec) return s; return s; }
    if (t instanceof Str) {
      if (t.f === '.' && t.args.length === 2) {
        var parts = [], x = t;
        while (isCons(x)) { parts.push(writeTerm(x.args[0], opts, 999)); x = deref(x.args[1]); }
        return '[' + parts.join(',') + (x === NIL ? '' : '|' + writeTerm(x, opts, 999)) + ']';
      }
      if (opts.numbervars && t.f === '$VAR' && t.args.length === 1 && typeof deref(t.args[0]) === 'bigint') { var k = Number(deref(t.args[0])); return String.fromCharCode(65 + k % 26) + (k >= 26 ? Math.floor(k / 26) : ''); }
      if (t.f === '{}' && t.args.length === 1 && !opts.ignoreOps) return '{' + writeTerm(t.args[0], opts, 1200) + '}';
      if (!opts.ignoreOps && t.args.length === 2 && OPS.infix[t.f]) {
        var o = OPS.infix[t.f], p = o.p, lm = o.t === 'yfx' ? p : p - 1, rm = o.t === 'xfy' ? p : p - 1;
        var L = writeTerm(t.args[0], opts, lm), R = writeTerm(t.args[1], opts, rm), opText;
        if (t.f === ',') opText = ',';
        else if (/^[a-z]/.test(t.f)) opText = ' ' + t.f + ' ';
        else if (t.f === '->' || t.f === ':-' || t.f === '-->' || t.f === ';' || t.f === '|') opText = t.f;
        else opText = t.f;
        if (/^[+\-*/\\^<>=~:.?@#&$]/.test(opText) && (/^[+\-*/\\^<>=~:.?@#&$]/.test(R) )) opText = opText + ' ';
        if (/^[+\-*/\\^<>=~:.?@#&$]/.test(opText) && /[+\-*/\\^<>=~:.?@#&$]$/.test(L)) opText = ' ' + opText;
        var out = L + opText + R;
        return p > prec ? '(' + out + ')' : out;
      }
      if (!opts.ignoreOps && t.args.length === 1 && OPS.prefix[t.f] && t.f !== '-' && t.f !== '+' || (!opts.ignoreOps && t.args.length === 1 && (t.f === '-' || t.f === '+'))) {
        var po = OPS.prefix[t.f], pp = po.p, am = po.t === 'fy' ? pp : pp - 1;
        var a = deref(t.args[0]), A = writeTerm(a, opts, am), sep = '';
        if (isNum(a) || /^[a-z]/.test(t.f) || (/^[+\-*/\\^<>=~:.?@#&$]/.test(A) && /^[+\-*/\\^<>=~:.?@#&$]/.test(t.f)) || (a instanceof Atom && (OPS.infix[a.name] || OPS.prefix[a.name]))) sep = ' ';
        var out2 = fmtAtom(t.f, q) + sep + A;
        return pp > prec ? '(' + out2 + ')' : out2;
      }
      return fmtAtom(t.f, q) + '(' + t.args.map(function (x) { return writeTerm(x, opts, 999); }).join(',') + ')';
    }
    return String(t);
  }

  /* ---------- unify / compare / copy ---------- */
  function Engine(stdin) {
    this.trail = []; this.db = Object.create(null); this.flags = Object.create(null); this.globals = Object.create(null);
    this.out = ''; this.steps = 0; this.t0 = Date.now(); this.input = stdin || ''; this.ip = 0; this.err = '';
    this.inits = [];
  }
  var EP = Engine.prototype;
  EP.bind = function (v, t) { v.ref = t; this.trail.push(v); };
  EP.undo = function (to) { var tr = this.trail; while (tr.length > to) tr.pop().ref = undefined; };
  EP.unify = function (a, b) {
    var stack = [a, b];
    while (stack.length) {
      var y = deref(stack.pop()), x = deref(stack.pop());
      if (x === y) continue;
      if (x instanceof Var) { this.bind(x, y); continue; }
      if (y instanceof Var) { this.bind(y, x); continue; }
      if (typeof x === 'bigint' || typeof x === 'number') { if (typeof x !== typeof y || x !== y) return false; continue; }
      if (x instanceof PStr) { if (!(y instanceof PStr) || x.s !== y.s) return false; continue; }
      if (x instanceof Str) {
        if (!(y instanceof Str) || x.f !== y.f || x.args.length !== y.args.length) return false;
        for (var i = 0; i < x.args.length; i++) stack.push(x.args[i], y.args[i]);
        continue;
      }
      return false;
    }
    return true;
  };
  function typeRank(t) { if (t instanceof Var) return 0; if (typeof t === 'number' || typeof t === 'bigint') return 1; if (t instanceof Atom) return 3; if (t instanceof PStr) return 4; return 5; }
  function compare(a, b) {
    a = deref(a); b = deref(b);
    if (a === b) return 0;
    var ra = typeRank(a), rb = typeRank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    switch (ra) {
      case 0: return a.id < b.id ? -1 : 1;
      case 1: { var x = Number(a), y = Number(b); if (x !== y) return x < y ? -1 : 1; if (typeof a === typeof b) return a < b ? -1 : a > b ? 1 : 0; return typeof a === 'number' ? -1 : 1; }
      case 3: return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      case 4: return a.s < b.s ? -1 : a.s > b.s ? 1 : 0;
      case 5:
        if (a.args.length !== b.args.length) return a.args.length < b.args.length ? -1 : 1;
        if (a.f !== b.f) return a.f < b.f ? -1 : 1;
        for (var i = 0; i < a.args.length; i++) { var c = compare(a.args[i], b.args[i]); if (c) return c; }
        return 0;
    }
    return 0;
  }
  function copyTerm(t, map) {
    t = deref(t);
    if (t instanceof Var) { var v = map.get(t); if (!v) { v = new Var('_'); map.set(t, v); } return v; }
    if (t instanceof Str) { var a = new Array(t.args.length); for (var i = 0; i < a.length; i++) a[i] = copyTerm(t.args[i], map); return new Str(t.f, a); }
    return t;
  }
  function resolve(t) { t = deref(t); if (t instanceof Str) { var a = new Array(t.args.length); for (var i = 0; i < a.length; i++) a[i] = resolve(t.args[i]); return new Str(t.f, a); } return t; }
  function termVars(t, acc, seen) { t = deref(t); if (t instanceof Var) { if (!seen.has(t)) { seen.add(t); acc.push(t); } } else if (t instanceof Str) t.args.forEach(function (x) { termVars(x, acc, seen); }); return acc; }

  /* ---------- clause store ---------- */
  function key(name, arity) { return name + '/' + arity; }
  EP.addClause = function (term, atEnd) {
    term = deref(term);
    var head = term, body = TRUE;
    if (term instanceof Str && term.f === ':-' && term.args.length === 2) { head = deref(term.args[0]); body = deref(term.args[1]); }
    if (head instanceof Var) throw instErr();
    if (!isCallable(head)) throw typeErr('callable', head);
    var name = head instanceof Atom ? head.name : head.f, ar = head instanceof Atom ? 0 : head.args.length, k = key(name, ar);
    if (CONTROL[k] || (BUILTINS[k] && !OVERRIDABLE[k])) throw new PErr(mk('error', mk('permission_error', atom('modify'), atom('static_procedure'), mk('/', atom(name), BigInt(ar))), new Var()));
    var p = this.db[k] || (this.db[k] = { clauses: [], dynamic: false, name: name, arity: ar });
    if (BUILTINS[k]) p.user = true;
    var c = { head: head, body: body };
    var copy = copyTerm(mk(':-', head, body), new Map());
    c.head = copy.args[0]; c.body = copy.args[1];
    if (atEnd === false) p.clauses.unshift(c); else p.clauses.push(c);
  };
  function renameClause(c) { var m = new Map(); return { head: copyTerm(c.head, m), body: copyTerm(c.body, m) }; }
  function firstArgKey(t) { t = deref(t); if (t instanceof Var) return null; if (t instanceof Atom) return 'a' + t.name; if (t instanceof Str) return 's' + t.f + '/' + t.args.length; if (isNum(t)) return 'n' + String(t); if (t instanceof PStr) return 'S' + t.s; return null; }

  /* ---------- the solver ---------- */
  function Frame(goal, next, cb) { this.goal = goal; this.next = next; this.cb = cb; }
  var CUT_TO = {}, POP_CATCH = {};
  EP.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new PErr(atom('$time_limit')); };
  // run goal; onSol() returns true to ask for more solutions. Returns true if (last) solution was accepted, false if no (more) solutions.
  EP.solve = function (goal, onSol) {
    var self = this, cps = [], goals = new Frame(goal, null, 0), trailBase = this.trail.length;
    function backtrack() {
      for (;;) {
        if (!cps.length) return false;
        var cp = cps[cps.length - 1];
        self.undo(cp.trail);
        if (cp.kind === 'alt') { cps.pop(); goals = cp.goals; return true; }
        if (cp.kind === 'catch') { cps.pop(); continue; }
        if (cp.kind === 'clauses') {
          var r = self.tryClauses(cp.goal, cp.pred, cp.clauses, cp.idx, cp.rest, cps, cps.length - 1, true);
          if (r) { goals = r; return true; }
          continue;
        }
        if (cp.kind === 'gen') {
          var cp2 = cp;
          for (;;) {
            if (cp2.i >= cp2.sols.length) { cps.pop(); break; }
            var f = cp2.sols.at(cp2.i++);
            self.undo(cp2.trail);
            if (cp2.i >= cp2.sols.length) cps.pop();
            if (f()) { goals = cp2.rest; return true; }
            if (cps[cps.length - 1] !== cp2) break;
          }
          continue;
        }
        cps.pop();
      }
    }
    for (;;) {
      try {
        for (;;) {
          if (goals === null) {
            if (onSol && onSol()) { if (!backtrack()) return false; continue; }
            return true;
          }
          this.tick();
          var fr = goals, g = deref(fr.goal);
          goals = fr.next;
          if (g === CUT_TO) continue;
          if (g instanceof Var) throw instErr();
          if (g.cutTo !== undefined) { cps.length = Math.min(cps.length, g.cutTo); continue; }
          if (g.popCatch) { g.popCatch.active = false; continue; }
          if (g.softCut) { var sci = cps.indexOf(g.softCut); if (sci >= 0) cps.splice(sci, 1); continue; }
          var name, args;
          if (g instanceof Atom) { name = g.name; args = []; }
          else if (g instanceof Str) { name = g.f; args = g.args; }
          else throw typeErr('callable', g);
          var k = name + '/' + args.length;
          switch (k) {
            case 'true/0': continue;
            case 'fail/0': case 'false/0': if (!backtrack()) return false; continue;
            case ',/2': goals = new Frame(args[0], new Frame(args[1], goals, fr.cb), fr.cb); continue;
            case '!/0': cps.length = Math.min(cps.length, fr.cb); continue;
            case ';/2': {
              var lhs = deref(args[0]);
              if (lhs instanceof Str && lhs.f === '->' && lhs.args.length === 2) {
                var B = cps.length;
                cps.push({ kind: 'alt', goals: new Frame(args[1], goals, fr.cb), trail: this.trail.length });
                goals = new Frame(lhs.args[0], new Frame({ cutTo: B }, new Frame(lhs.args[1], goals, fr.cb), fr.cb), cps.length);
                continue;
              }
              if (lhs instanceof Str && lhs.f === '*->' && lhs.args.length === 2) {
                cps.push({ kind: 'alt', goals: new Frame(args[1], goals, fr.cb), trail: this.trail.length });
                var marker = cps[cps.length - 1];
                goals = new Frame(lhs.args[0], new Frame({ softCut: marker }, new Frame(lhs.args[1], goals, fr.cb), fr.cb), cps.length);
                continue;
              }
              cps.push({ kind: 'alt', goals: new Frame(args[1], goals, fr.cb), trail: this.trail.length });
              goals = new Frame(lhs, goals, fr.cb);
              continue;
            }
            case '->/2': { var B2 = cps.length; cps.push({ kind: 'alt', goals: new Frame(atom('fail'), null, 0), trail: this.trail.length }); goals = new Frame(args[0], new Frame({ cutTo: B2 }, new Frame(args[1], goals, fr.cb), fr.cb), cps.length); continue; }
            case '*->/2': goals = new Frame(args[0], new Frame(args[1], goals, fr.cb), cps.length); continue;
            case '\\+/1': case 'not/1': { var B3 = cps.length; cps.push({ kind: 'alt', goals: goals, trail: this.trail.length }); goals = new Frame(args[0], new Frame({ cutTo: B3 }, new Frame(atom('fail'), null, 0), 0), cps.length); continue; }
            case 'call/1': goals = new Frame(args[0], goals, cps.length); continue;
            case 'findall/3': { var res = this.findall(args[0], args[1]); if (!this.unify(args[2], arrToList(res))) { if (!backtrack()) return false; } continue; }
            case 'findall/4': { var res4 = this.findall(args[0], args[1]); if (!this.unify(args[2], arrToList(res4, args[3]))) { if (!backtrack()) return false; } continue; }
            case 'forall/2': { var B4 = cps.length; cps.push({ kind: 'alt', goals: goals, trail: this.trail.length }); goals = new Frame(mk(',', args[0], mk('\\+', args[1])), new Frame({ cutTo: B4 }, new Frame(atom('fail'), null, 0), 0), cps.length); continue; }
            case 'catch/3': {
              var ccp = { kind: 'catch', catcher: args[1], recovery: args[2], rest: goals, cb: fr.cb, trail: this.trail.length, active: true };
              cps.push(ccp);
              goals = new Frame(args[0], new Frame({ popCatch: ccp }, goals, fr.cb), cps.length);
              continue;
            }
          }
          if (name === 'call' && args.length > 1) {
            var gl = deref(args[0]), extra = args.slice(1), ng;
            if (gl instanceof Atom) ng = new Str(gl.name, extra);
            else if (gl instanceof Str) ng = new Str(gl.f, gl.args.concat(extra));
            else if (gl instanceof Var) throw instErr();
            else throw typeErr('callable', gl);
            goals = new Frame(ng, goals, cps.length);
            continue;
          }
          var upred = this.db[k];
          var bi = upred && upred.user ? null : BUILTINS[k];
          if (bi) {
            var r = bi.call(this, args, g);
            if (r === true) continue;
            if (r === false || r === undefined) { if (!backtrack()) return false; continue; }
            if (r.sols) { // nondeterministic: array of thunks
              var sols = r.sols, gcp = { kind: 'gen', sols: sols, i: 0, rest: goals, trail: this.trail.length };
              cps.push(gcp);
              if (!backtrack()) return false;
              continue;
            }
            if (r.call) { goals = new Frame(r.call, goals, cps.length); continue; }
            continue;
          }
          var pred = this.db[k];
          if (!pred) {
            if (this.flags.unknown === 'fail') { if (!backtrack()) return false; continue; }
            throw existErr(name, args.length);
          }
          var r2 = this.tryClauses(g, pred, pred.clauses, 0, goals, cps, cps.length, false);
          if (r2) goals = r2; else if (!backtrack()) return false;
        }
      } catch (e) {
        if (!(e instanceof PErr) || e.term instanceof Atom && e.term.name === '$time_limit') throw e;
        // find a catch frame
        var ball = resolve(e.term), handled = false;
        while (cps.length) {
          var c = cps.pop();
          if (c.kind === 'catch' && c.active) {
            this.undo(c.trail);
            var mark = this.trail.length;
            if (this.unify(c.catcher, copyTerm(ball, new Map()))) { goals = new Frame(c.recovery, c.rest, c.cb); handled = true; break; }
            this.undo(mark);
          }
        }
        if (!handled) { this.undo(trailBase); throw new PErr(ball); }
      }
    }
  };
  EP.tryClauses = function (goal, pred, clauses, start, rest, cps, cpIndex, fromCp) {
    var args = goal instanceof Str ? goal.args : [], fk = args.length ? firstArgKey(args[0]) : null, mark = this.trail.length;
    for (var i = start; i < clauses.length; i++) {
      var c = clauses[i];
      if (fk !== null && c.head instanceof Str) { var hk = firstArgKey(c.head.args[0]); if (hk !== null && hk !== fk) continue; }
      var rc = renameClause(c);
      if (this.unify(rc.head, goal)) {
        // is there another candidate?
        var more = -1;
        for (var j = i + 1; j < clauses.length; j++) { var c2 = clauses[j]; if (fk !== null && c2.head instanceof Str) { var hk2 = firstArgKey(c2.head.args[0]); if (hk2 !== null && hk2 !== fk) continue; } more = j; break; }
        if (fromCp) {
          if (more >= 0) { var cp = cps[cpIndex]; cp.idx = more; }
          else cps.length = cpIndex;
        } else if (more >= 0) {
          cps.push({ kind: 'clauses', goal: goal, pred: pred, clauses: clauses, idx: more, rest: rest, trail: mark });
          // the trail mark must be before head unification; bindings already made are after mark
        }
        var cb = fromCp ? cpIndex : cps.length - (more >= 0 ? 1 : 0);
        return rc.body === TRUE ? (rest === null ? new Frame(TRUE, null, cb) : rest) : new Frame(rc.body, rest, cb);
      }
      this.undo(mark);
    }
    if (fromCp) cps.length = cpIndex;
    return null;
  };
  EP.findall = function (template, goal) {
    var results = [], self = this, mark = this.trail.length;
    this.solve(goal, function () { results.push(copyTerm(template, new Map())); return true; });
    this.undo(mark);
    return results;
  };
  EP.once = function (goal) { var mark = this.trail.length; var ok = this.solve(goal, null); if (!ok) this.undo(mark); return ok; };

  /* ---------- arithmetic ---------- */
  function needInt(x, what) { if (typeof x === 'bigint') return x; throw typeErr('integer', x); }
  EP.eval = function (t) {
    t = deref(t);
    if (typeof t === 'bigint' || typeof t === 'number') return t;
    if (t instanceof Var) throw instErr();
    if (t instanceof Atom) {
      switch (t.name) {
        case 'pi': return Math.PI; case 'e': return Math.E; case 'inf': case 'infinite': return Infinity; case 'nan': return NaN;
        case 'max_tagged_integer': return 1152921504606846975n; case 'random': return Math.random(); case 'random_float': return Math.random();
        case 'cputime': return (Date.now() - this.t0) / 1000; case 'realtime': return BigInt(Math.floor(Date.now() / 1000)); case 'epsilon': return Number.EPSILON;
        case '[]': break;
      }
      if (t.name.length === 1) return BigInt(t.name.charCodeAt(0));
      throw typeErr('evaluable', mk('/', t, 0n));
    }
    if (t instanceof PStr && t.s.length === 1) return BigInt(t.s.charCodeAt(0));
    if (isCons(t) && deref(t.args[1]) === NIL) return this.eval(t.args[0]);
    if (!(t instanceof Str)) throw typeErr('evaluable', t);
    var f = t.f, n = t.args.length, self = this;
    var A = function (i) { return self.eval(t.args[i]); };
    if (n === 1) {
      var x = A(0);
      switch (f) {
        case '-': return -x;
        case '+': return x;
        case 'abs': return x < 0 ? -x : x;
        case 'sign': return typeof x === 'bigint' ? (x > 0n ? 1n : x < 0n ? -1n : 0n) : Math.sign(x);
        case 'min': case 'max': break;
        case 'sqrt': if (Number(x) < 0) throw evalErr('undefined'); return Math.sqrt(Number(x));
        case 'sin': return Math.sin(Number(x)); case 'cos': return Math.cos(Number(x)); case 'tan': return Math.tan(Number(x));
        case 'asin': return Math.asin(Number(x)); case 'acos': return Math.acos(Number(x)); case 'atan': return Math.atan(Number(x));
        case 'exp': return Math.exp(Number(x));
        case 'log': if (Number(x) <= 0) throw evalErr('undefined'); return Math.log(Number(x));
        case 'log2': return Math.log2(Number(x));
        case 'float': return Number(x);
        case 'integer': return typeof x === 'bigint' ? x : BigInt(Math.round(x));
        case 'float_integer_part': return Math.trunc(Number(x));
        case 'float_fractional_part': return Number(x) - Math.trunc(Number(x));
        case 'truncate': return typeof x === 'bigint' ? x : BigInt(Math.trunc(x));
        case 'round': return typeof x === 'bigint' ? x : BigInt(Math.sign(x) * Math.round(Math.abs(x)));
        case 'ceiling': return typeof x === 'bigint' ? x : BigInt(Math.ceil(x));
        case 'floor': return typeof x === 'bigint' ? x : BigInt(Math.floor(x));
        case '\\': return ~needInt(x);
        case 'msb': return BigInt(needInt(x).toString(2).length - 1);
        case 'succ': return needInt(x) + 1n;
        case 'random': return BigInt(Math.floor(Math.random() * Number(needInt(x))));
        case 'random_float': return Math.random();
      }
    }
    if (n === 2) {
      var a = A(0), b = A(1), fl = typeof a === 'number' || typeof b === 'number';
      switch (f) {
        case '+': return fl ? Number(a) + Number(b) : a + b;
        case '-': return fl ? Number(a) - Number(b) : a - b;
        case '*': return fl ? Number(a) * Number(b) : a * b;
        case '/':
          if (fl) { if (Number(b) === 0 && this.flags.iso) throw evalErr('zero_divisor'); if (Number(b) === 0) throw evalErr('zero_divisor'); return Number(a) / Number(b); }
          if (b === 0n) throw evalErr('zero_divisor');
          return a % b === 0n ? a / b : Number(a) / Number(b);
        case '//': if (needInt(b) === 0n) throw evalErr('zero_divisor'); return needInt(a) / b;
        case 'mod': { var x2 = needInt(a), y2 = needInt(b); if (y2 === 0n) throw evalErr('zero_divisor'); var m = x2 % y2; if (m !== 0n && (m < 0n) !== (y2 < 0n)) m += y2; return m; }
        case 'rem': if (needInt(b) === 0n) throw evalErr('zero_divisor'); return needInt(a) % b;
        case 'div': { var x3 = needInt(a), y3 = needInt(b); if (y3 === 0n) throw evalErr('zero_divisor'); var q = x3 / y3; if (x3 % y3 !== 0n && (x3 < 0n) !== (y3 < 0n)) q -= 1n; return q; }
        case 'min': return compareNum(a, b) <= 0 ? a : b;
        case 'max': return compareNum(a, b) >= 0 ? a : b;
        case '**': if (!fl) { if (b < 0n) { if (a === 1n) return 1n; if (a === -1n) return b % 2n === 0n ? 1n : -1n; return Math.pow(Number(a), Number(b)); } return a ** b; } return Math.pow(Number(a), Number(b));
        case '^': if (!fl) { if (b < 0n) { if (a === 1n) return 1n; if (a === -1n) return b % 2n === 0n ? 1n : -1n; throw evalErr('undefined'); } return a ** b; } return Math.pow(Number(a), Number(b));
        case 'atan2': case 'atan': return Math.atan2(Number(a), Number(b));
        case '>>': return needInt(a) >> needInt(b);
        case '<<': return needInt(a) << needInt(b);
        case '/\\': return needInt(a) & needInt(b);
        case '\\/': return needInt(a) | needInt(b);
        case 'xor': return needInt(a) ^ needInt(b);
        case 'gcd': { var g1 = needInt(a), g2 = needInt(b); if (g1 < 0n) g1 = -g1; if (g2 < 0n) g2 = -g2; while (g2) { var tt = g1 % g2; g1 = g2; g2 = tt; } return g1; }
        case 'copysign': return Math.sign(Number(b)) * Math.abs(Number(a));
        case 'log': return Math.log(Number(b)) / Math.log(Number(a));
        case 'truncate': break;
        case 'random': return BigInt(Number(a) + Math.floor(Math.random() * (Number(b) - Number(a))));
      }
    }
    throw typeErr('evaluable', mk('/', atom(f), BigInt(n)));
  };
  function compareNum(a, b) { if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0; var x = Number(a), y = Number(b); return x < y ? -1 : x > y ? 1 : 0; }

  /* ---------- text helpers ---------- */
  function textOf(t, what) {
    t = deref(t);
    if (t instanceof Atom) return t.name;
    if (t instanceof PStr) return t.s;
    if (typeof t === 'bigint') return t.toString();
    if (typeof t === 'number') return fmtFloat(t);
    if (t instanceof Var) throw instErr();
    var a = listToArr(t);
    if (a) {
      try { return a.map(function (c) { c = deref(c); if (typeof c === 'bigint') return String.fromCharCode(Number(c)); if (c instanceof Atom && c.name.length === 1) return c.name; throw 0; }).join(''); }
      catch (e) { if (e !== 0) throw e; }
    }
    throw typeErr(what || 'atom', t);
  }
  function parseNumber(s) {
    var t = s.trim(), m;
    if ((m = /^([+-]?)(\d+)$/.exec(t))) return BigInt(t);
    if (/^[+-]?\d+\.\d+([eE][+-]?\d+)?$/.test(t) || /^[+-]?\d+[eE][+-]?\d+$/.test(t)) return parseFloat(t);
    if ((m = /^([+-]?)0'(.)$/.exec(t))) return BigInt((m[1] === '-' ? -1 : 1) * m[2].charCodeAt(0));
    return null;
  }
  function codes(s) { return arrToList(s.split('').map(function (c) { return BigInt(c.charCodeAt(0)); })); }
  function chars(s) { return arrToList(s.split('').map(function (c) { return atom(c); })); }

  /* ---------- format/2 ---------- */
  EP.format = function (f, args) {
    var self = this, out = '', ai = 0, lineStart = 0, fillPos = [], segStart = 0;
    var next = function () { if (ai >= args.length) throw new PErr(mk('error', mk('format', new PStr('not enough arguments')), new Var())); return args[ai++]; };
    var curCol = function () { var nl = out.lastIndexOf('\n'); return out.length - (nl + 1); };
    for (var i = 0; i < f.length; i++) {
      var c = f[i];
      if (c !== '~') { out += c; if (c === '\n') { segStart = out.length; fillPos = []; } continue; }
      i++;
      var num = '';
      if (f[i] === '*') { num = String(Number(this.eval(next()))); i++; }
      else if (f[i] === '`') { num = String(f.charCodeAt(i + 1)); i += 2; }
      else while (/\d/.test(f[i])) num += f[i++];
      var d = f[i], N = num === '' ? null : parseInt(num, 10);
      switch (d) {
        case 'w': out += writeTerm(next(), { numbervars: true }); break;
        case 'p': out += writeTerm(next(), { quoted: true, numbervars: true }); break;
        case 'q': out += writeTerm(next(), { quoted: true, numbervars: true }); break;
        case 'a': { var av = deref(next()); if (av instanceof Var) throw instErr(); out += textOf(av); break; }
        case 'd': case 'D': {
          var dv = this.eval(next());
          if (typeof dv !== 'bigint') throw new PErr(mk('error', mk('format', new PStr('~d expects an integer argument, found ' + writeTerm(dv, {}))), new Var()));
          var neg = dv < 0n, ds = (neg ? -dv : dv).toString();
          var intPart = ds, frac = '';
          if (N) { while (ds.length <= N) ds = '0' + ds; intPart = ds.slice(0, ds.length - N); frac = ds.slice(ds.length - N); }
          if (d === 'D') intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
          out += (neg ? '-' : '') + intPart + (frac ? '.' + frac : '');
          break;
        }
        case 'f': case 'e': case 'g': {
          var fv = Number(this.eval(next())), prec = N === null ? 6 : N;
          out += d === 'f' ? fv.toFixed(prec) : d === 'e' ? fv.toExponential(prec).replace(/e([+-])(\d)$/, 'e$10$2') : String(Number(fv.toPrecision(prec || 1)));
          break;
        }
        case 's': out += textOf(next(), 'text'); break;
        case 'n': out += '\n'.repeat(N || 1); segStart = out.length; fillPos = []; break;
        case 'c': { var cc = Number(needInt(this.eval(next()))); out += String.fromCharCode(cc).repeat(N || 1); break; }
        case 'r': out += needInt(this.eval(next())).toString(N || 8); break;
        case 'R': out += needInt(this.eval(next())).toString(N || 8).toUpperCase(); break;
        case 'e': break;
        case '~': out += '~'; break;
        case 'i': next(); break;
        case 't': fillPos.push(out.length); break;
        case '|': case '+': {
          var lineBegin = out.lastIndexOf('\n') + 1;
          var target = d === '+' ? (segStart - lineBegin) + (N === null ? 8 : N) : (N === null ? curCol() : N);
          var col = curCol();
          if (col < target) {
            var pad = ' '.repeat(target - col);
            if (fillPos.length) { var at = fillPos[0]; out = out.slice(0, at) + pad + out.slice(at); }
            else if (d === '+') out = out.slice(0, segStart) + pad + out.slice(segStart);
            else out += pad;
          }
          segStart = out.length; fillPos = [];
          break;
        }
        default: throw new PErr(mk('error', mk('format', new PStr('unknown directive ~' + d)), new Var()));
      }
    }
    if (ai < args.length) throw new PErr(mk('error', mk('format', new PStr('too many arguments')), new Var()));
    void self; void lineStart;
    return out;
  };
  function fmtArgs(t) { t = deref(t); var a = listToArr(t); return a === null ? [t] : a; }

  /* ---------- input ---------- */
  EP.readLine = function () { if (this.ip >= this.input.length) return null; var e = this.input.indexOf('\n', this.ip); var l = e < 0 ? this.input.slice(this.ip) : this.input.slice(this.ip, e); this.ip = e < 0 ? this.input.length : e + 1; return l.replace(/\r$/, ''); };
  EP.readTerm = function () {
    var rest = this.input.slice(this.ip);
    if (!rest.trim()) return atom('end_of_file');
    // find the end '.' token
    var toks = tokenize(rest), k = 0;
    while (k < toks.length && toks[k].k !== 'end' && toks[k].k !== 'eof') k++;
    if (toks[k].k === 'eof') { this.ip = this.input.length; throw new PErr(mk('error', mk('syntax_error', atom('end_of_file')), new Var())); }
    // advance ip past the '.'
    var lines = toks[k].line, pos = 0, ln = 1;
    while (ln < lines) { pos = rest.indexOf('\n', pos) + 1; ln++; }
    var dot = rest.indexOf('.', pos);
    while (dot >= 0 && !(dot + 1 >= rest.length || /[\s%]/.test(rest[dot + 1]))) dot = rest.indexOf('.', dot + 1);
    this.ip += dot + 1;
    var P = new Parser(toks.slice(0, k + 1).concat([{ k: 'eof', v: '', line: lines }]));
    return P.clause();
  };

  /* ---------- built-in predicates ---------- */
  var BUILTINS = Object.create(null), CONTROL = { ',/2': 1, ';/2': 1, '->/2': 1, '!/0': 1, 'call/1': 1, '\\+/1': 1, 'findall/3': 1, 'forall/2': 1, 'catch/3': 1, 'true/0': 1, 'fail/0': 1, 'false/0': 1, 'not/1': 1 };
  function def(name, arity, fn) { BUILTINS[name + '/' + arity] = fn; }
  var OVERRIDABLE = Object.create(null);
  'reverse/2 last/2 nth0/3 nth1/3 sum_list/2 sumlist/2 max_list/2 min_list/2 list_to_set/2 numlist/3 max_member/2 min_member/2 memberchk/2 predsort/3 aggregate_all/3 ignore/1 once/1 sumlist/3 string_number/2'.split(' ').forEach(function (k) { OVERRIDABLE[k] = true; });
  function cmpPred(name, f) { def(name, 2, function (a) { return f(compareNum(this.eval(a[0]), this.eval(a[1]))); }); }
  def('=', 2, function (a) { return this.unify(a[0], a[1]); });
  def('\\=', 2, function (a) { var m = this.trail.length, r = this.unify(a[0], a[1]); this.undo(m); return !r; });
  def('==', 2, function (a) { return compare(a[0], a[1]) === 0; });
  def('\\==', 2, function (a) { return compare(a[0], a[1]) !== 0; });
  def('@<', 2, function (a) { return compare(a[0], a[1]) < 0; });
  def('@>', 2, function (a) { return compare(a[0], a[1]) > 0; });
  def('@=<', 2, function (a) { return compare(a[0], a[1]) <= 0; });
  def('@>=', 2, function (a) { return compare(a[0], a[1]) >= 0; });
  def('compare', 3, function (a) { var c = compare(a[1], a[2]); return this.unify(a[0], atom(c < 0 ? '<' : c > 0 ? '>' : '=')); });
  def('is', 2, function (a) { return this.unify(a[0], this.eval(a[1])); });
  cmpPred('=:=', function (c) { return c === 0; }); cmpPred('=\\=', function (c) { return c !== 0; });
  cmpPred('<', function (c) { return c < 0; }); cmpPred('>', function (c) { return c > 0; });
  cmpPred('=<', function (c) { return c <= 0; }); cmpPred('>=', function (c) { return c >= 0; });
  def('var', 1, function (a) { return deref(a[0]) instanceof Var; });
  def('nonvar', 1, function (a) { return !(deref(a[0]) instanceof Var); });
  def('atom', 1, function (a) { return deref(a[0]) instanceof Atom; });
  def('number', 1, function (a) { return isNum(deref(a[0])); });
  def('integer', 1, function (a) { return typeof deref(a[0]) === 'bigint'; });
  def('float', 1, function (a) { return typeof deref(a[0]) === 'number'; });
  def('atomic', 1, function (a) { var t = deref(a[0]); return t instanceof Atom || isNum(t) || t instanceof PStr; });
  def('compound', 1, function (a) { return deref(a[0]) instanceof Str; });
  def('callable', 1, function (a) { return isCallable(deref(a[0])); });
  def('is_list', 1, function (a) { return listToArr(a[0]) !== null; });
  def('string', 1, function (a) { return deref(a[0]) instanceof PStr; });
  def('ground', 1, function (a) { return termVars(a[0], [], new Set()).length === 0; });
  def('halt', 0, function () { throw new Halt(0); });
  def('halt', 1, function (a) { throw new Halt(Number(deref(a[0]))); });
  def('functor', 3, function (a) {
    var t = deref(a[0]);
    if (t instanceof Var) {
      var n = deref(a[2]), nm = deref(a[1]);
      if (n instanceof Var || nm instanceof Var) throw instErr();
      if (n === 0n) return this.unify(t, nm);
      var args = []; for (var i = 0; i < Number(n); i++) args.push(new Var('_'));
      return this.unify(t, new Str(textOf(nm), args));
    }
    if (t instanceof Str) return this.unify(a[1], atom(t.f)) && this.unify(a[2], BigInt(t.args.length));
    return this.unify(a[1], t) && this.unify(a[2], 0n);
  });
  def('arg', 3, function (a) { var n = deref(a[0]), t = deref(a[1]); if (!(t instanceof Str)) throw typeErr('compound', t); if (typeof n === 'bigint') { var i = Number(n); return i >= 1 && i <= t.args.length && this.unify(a[2], t.args[i - 1]); } var self = this; return { sols: t.args.map(function (x, k) { return function () { return self.unify(n, BigInt(k + 1)) && self.unify(a[2], x); }; }) }; });
  def('=..', 2, function (a) {
    var t = deref(a[0]);
    if (t instanceof Str) return this.unify(a[1], arrToList([atom(t.f)].concat(t.args)));
    if (!(t instanceof Var)) return this.unify(a[1], arrToList([t]));
    var l = listToArr(a[1], true), h = deref(l[0]);
    if (l.length === 1) return this.unify(t, h);
    return this.unify(t, new Str(textOf(h), l.slice(1)));
  });
  def('copy_term', 2, function (a) { return this.unify(a[1], copyTerm(a[0], new Map())); });
  def('write', 1, function (a) { this.out += writeTerm(a[0], { numbervars: true }); return true; });
  def('print', 1, function (a) { this.out += writeTerm(a[0], { quoted: true, numbervars: true }); return true; });
  def('writeln', 1, function (a) { this.out += writeTerm(a[0], { numbervars: true }) + '\n'; return true; });
  def('writeq', 1, function (a) { this.out += writeTerm(a[0], { quoted: true, numbervars: true }); return true; });
  def('write_canonical', 1, function (a) { this.out += writeTerm(a[0], { quoted: true, ignoreOps: true }); return true; });
  def('write_term', 2, function (a) { var o = listToArr(a[1]) || [], opts = { numbervars: true }; o.forEach(function (x) { x = deref(x); if (x instanceof Str && deref(x.args[0]) === TRUE) opts[x.f === 'quoted' ? 'quoted' : x.f === 'ignore_ops' ? 'ignoreOps' : x.f] = true; }); this.out += writeTerm(a[0], opts); return true; });
  def('write', 2, function (a) { this.out += writeTerm(a[1], { numbervars: true }); return true; });
  def('writeln', 2, function (a) { this.out += writeTerm(a[1], { numbervars: true }) + '\n'; return true; });
  def('nl', 0, function () { this.out += '\n'; return true; });
  def('nl', 1, function () { this.out += '\n'; return true; });
  def('tab', 1, function (a) { this.out += ' '.repeat(Number(this.eval(a[0]))); return true; });
  def('put_char', 1, function (a) { this.out += textOf(a[0]); return true; });
  def('format', 1, function (a) { this.out += this.format(textOf(a[0], 'text'), []); return true; });
  def('format', 2, function (a) { this.out += this.format(textOf(a[0], 'text'), fmtArgs(a[1])); return true; });
  def('format', 3, function (a) {
    var dest = deref(a[0]), s = this.format(textOf(a[1], 'text'), fmtArgs(a[2]));
    if (dest instanceof Str && dest.args.length === 1) {
      switch (dest.f) { case 'atom': return this.unify(dest.args[0], atom(s)); case 'string': return this.unify(dest.args[0], new PStr(s)); case 'codes': return this.unify(dest.args[0], codes(s)); case 'chars': return this.unify(dest.args[0], chars(s)); }
    }
    this.out += s; return true;
  });
  def('atom_codes', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], codes(textOf(t))); return this.unify(t, atom(textOf(a[1]))); });
  def('atom_chars', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], chars(textOf(t))); return this.unify(t, atom(textOf(a[1]))); });
  def('char_code', 2, function (a) { var t = deref(a[0]); if (t instanceof Atom) return this.unify(a[1], BigInt(t.name.charCodeAt(0))); var c = deref(a[1]); if (c instanceof Var) throw instErr(); return this.unify(t, atom(String.fromCharCode(Number(c)))); });
  def('atom_length', 2, function (a) { var t = deref(a[0]); if (t instanceof Var) throw instErr(); return this.unify(a[1], BigInt(textOf(t).length)); });
  def('string_length', 2, function (a) { return this.unify(a[1], BigInt(textOf(a[0]).length)); });
  def('atom_number', 2, function (a) { var t = deref(a[0]); if (t instanceof Var) { var nn = deref(a[1]); if (nn instanceof Var) throw instErr(); return this.unify(t, atom(textOf(nn))); } var n = parseNumber(textOf(t)); return n !== null && this.unify(a[1], n); });
  def('number_string', 2, function (a) { var s = deref(a[1]); if (!(s instanceof Var)) { var n = parseNumber(textOf(s)); if (n === null) throw new PErr(mk('error', mk('syntax_error', atom('illegal_number')), new Var())); return this.unify(a[0], n); } return this.unify(s, new PStr(textOf(a[0]))); });
  def('number_codes', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], codes(textOf(t))); var n = parseNumber(textOf(a[1])); if (n === null) throw new PErr(mk('error', mk('syntax_error', atom('illegal_number')), new Var())); return this.unify(t, n); });
  def('number_chars', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], chars(textOf(t))); var n = parseNumber(textOf(a[1])); if (n === null) throw new PErr(mk('error', mk('syntax_error', atom('illegal_number')), new Var())); return this.unify(t, n); });
  def('atom_string', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], new PStr(textOf(t))); return this.unify(t, atom(textOf(a[1]))); });
  def('string_chars', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], chars(textOf(t))); return this.unify(t, new PStr(textOf(a[1]))); });
  def('string_codes', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], codes(textOf(t))); return this.unify(t, new PStr(textOf(a[1]))); });
  def('string_to_atom', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], atom(textOf(t))); return this.unify(t, new PStr(textOf(a[1]))); });
  def('string_code', 3, function (a) { var i = Number(this.eval(a[0])), s = textOf(a[1]); return i >= 1 && i <= s.length && this.unify(a[2], BigInt(s.charCodeAt(i - 1))); });
  def('number_vars', 3, function () { return true; });
  def('term_to_atom', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], atom(writeTerm(t, { quoted: true }))); var P = new Parser(tokenize(textOf(a[1]) + ' .')); return this.unify(t, P.clause()); });
  def('term_string', 2, function (a) { var t = deref(a[0]); if (!(t instanceof Var)) return this.unify(a[1], new PStr(writeTerm(t, { quoted: true }))); var P = new Parser(tokenize(textOf(a[1]) + ' .')); return this.unify(t, P.clause()); });
  def('string', 1, function (a) { return deref(a[0]) instanceof PStr; });
  def('upcase_atom', 2, function (a) { return this.unify(a[1], atom(textOf(a[0]).toUpperCase())); });
  def('downcase_atom', 2, function (a) { return this.unify(a[1], atom(textOf(a[0]).toLowerCase())); });
  def('string_upper', 2, function (a) { return this.unify(a[1], new PStr(textOf(a[0]).toUpperCase())); });
  def('string_lower', 2, function (a) { return this.unify(a[1], new PStr(textOf(a[0]).toLowerCase())); });
  def('number_codes', 2, BUILTINS['number_codes/2']);
  function concat2(mkT) {
    return function (a) {
      var x = deref(a[0]), y = deref(a[1]);
      if (!(x instanceof Var) && !(y instanceof Var)) return this.unify(a[2], mkT(textOf(x) + textOf(y)));
      var whole = textOf(a[2]), self = this, sols = [];
      for (var i = 0; i <= whole.length; i++) (function (k) { sols.push(function () { return self.unify(x, mkT(whole.slice(0, k))) && self.unify(y, mkT(whole.slice(k))); }); })(i);
      return { sols: sols };
    };
  }
  def('atom_concat', 3, concat2(atom));
  def('string_concat', 3, concat2(function (s) { return new PStr(s); }));
  function subText(mkT) {
    return function (a) {
      var s = textOf(a[0]), sub = deref(a[4]), self = this, sols = [];
      if (!(sub instanceof Var)) {
        var t = textOf(sub), from = 0, k;
        while ((k = s.indexOf(t, from)) >= 0) { (function (k2) { sols.push(function () { return self.unify(a[1], BigInt(k2)) && self.unify(a[2], BigInt(t.length)) && self.unify(a[3], BigInt(s.length - k2 - t.length)); }); })(k); from = k + 1; if (!t.length) { if (from > s.length) break; } }
        if (!t.length && sols.length < s.length + 1) { sols = []; for (var z = 0; z <= s.length; z++) (function (z2) { sols.push(function () { return self.unify(a[1], BigInt(z2)) && self.unify(a[2], 0n) && self.unify(a[3], BigInt(s.length - z2)); }); })(z); }
        return { sols: sols };
      }
      var B = deref(a[1]), L = deref(a[2]), A = deref(a[3]);
      for (var b = 0; b <= s.length; b++) {
        if (typeof B === 'bigint' && Number(B) !== b) continue;
        for (var l = 0; b + l <= s.length; l++) {
          if (typeof L === 'bigint' && Number(L) !== l) continue;
          if (typeof A === 'bigint' && Number(A) !== s.length - b - l) continue;
          (function (b2, l2) { sols.push(function () { return self.unify(a[1], BigInt(b2)) && self.unify(a[2], BigInt(l2)) && self.unify(a[3], BigInt(s.length - b2 - l2)) && self.unify(a[4], mkT(s.substr(b2, l2))); }); })(b, l);
        }
      }
      return { sols: sols };
    };
  }
  def('sub_atom', 5, subText(atom));
  def('sub_string', 5, subText(function (s) { return new PStr(s); }));
  def('split_string', 4, function (a) {
    var s = textOf(a[0]), seps = textOf(a[1]), pad = textOf(a[2]), parts = [], cur = '';
    if (seps.length) { for (var i = 0; i < s.length; i++) { if (seps.indexOf(s[i]) >= 0) { parts.push(cur); cur = ''; } else cur += s[i]; } parts.push(cur); }
    else parts = [s];
    parts = parts.map(function (p) { var st = 0, en = p.length; while (st < en && pad.indexOf(p[st]) >= 0) st++; while (en > st && pad.indexOf(p[en - 1]) >= 0) en--; return new PStr(p.slice(st, en)); });
    return this.unify(a[3], arrToList(parts));
  });
  def('atomic_list_concat', 2, function (a) { return this.unify(a[1], atom(listToArr(a[0], true).map(function (x) { return textOf(x); }).join(''))); });
  def('atomic_list_concat', 3, function (a) {
    var sep = textOf(a[1]), l = listToArr(a[0]);
    if (l && l.every(function (x) { return !(deref(x) instanceof Var); })) return this.unify(a[2], atom(l.map(function (x) { return textOf(x); }).join(sep)));
    if (!sep) throw instErr();
    return this.unify(a[0], arrToList(textOf(a[2]).split(sep).map(function (x) { return atom(x); })));
  });
  def('char_type', 2, function (a) {
    var c = textOf(a[0]), t = deref(a[1]);
    if (!(t instanceof Atom) && !(t instanceof Str)) throw instErr();
    var nm = t instanceof Atom ? t.name : t.f;
    switch (nm) {
      case 'alpha': return /[A-Za-z0-9_]/.test(c);
      case 'alnum': return /[A-Za-z0-9]/.test(c);
      case 'digit': if (t instanceof Str) return /[0-9]/.test(c) && this.unify(t.args[0], BigInt(c.charCodeAt(0) - 48)); return /[0-9]/.test(c);
      case 'space': case 'white': return /\s/.test(c);
      case 'upper': if (t instanceof Str) return c !== c.toLowerCase() && this.unify(t.args[0], atom(c.toLowerCase())); return /[A-Z]/.test(c);
      case 'lower': if (t instanceof Str) return c !== c.toUpperCase() && this.unify(t.args[0], atom(c.toUpperCase())); return /[a-z]/.test(c);
      case 'punct': return /[!-\/:-@\[-`{-~]/.test(c);
      case 'csym': return /[A-Za-z0-9_]/.test(c);
      case 'csymf': return /[A-Za-z_]/.test(c);
      case 'end_of_line': return c === '\n' || c === '\r';
      case 'to_lower': return this.unify(t.args[0], atom(c.toLowerCase()));
      case 'to_upper': return this.unify(t.args[0], atom(c.toUpperCase()));
    }
    return false;
  });
  BUILTINS['code_type/2'] = function (a) { var c = deref(a[0]); return BUILTINS['char_type/2'].call(this, [typeof c === 'bigint' ? atom(String.fromCharCode(Number(c))) : c, a[1]]); };
  def('length', 2, function (a) {
    var l = deref(a[0]), n = 0;
    while (isCons(l)) { n++; l = deref(l.args[1]); }
    var N = deref(a[1]);
    if (l === NIL) return this.unify(N, BigInt(n));
    if (!(l instanceof Var)) return false;
    if (typeof N === 'bigint') { if (Number(N) < n) return false; var vs = []; for (var i = n; i < Number(N); i++) vs.push(new Var('_')); return this.unify(l, arrToList(vs)); }
    if (!(N instanceof Var)) throw typeErr('integer', N);
    return { call: mk('$len_gen', l, BigInt(n), N) };
  });
  def('between', 3, function (a) {
    var lo = this.eval(a[0]), hiT = deref(a[1]), hi = hiT instanceof Atom && (hiT.name === 'inf' || hiT.name === 'infinite') ? Infinity : this.eval(hiT), x = deref(a[2]);
    if (typeof x === 'bigint') return x >= lo && (hi === Infinity || x <= hi);
    if (!(x instanceof Var)) throw typeErr('integer', x);
    if (hi !== Infinity && hi < lo) return false;
    var self = this, count = hi === Infinity ? 1e9 : Number(hi - lo) + 1;
    return { sols: { length: count, at: function (i) { return function () { return self.unify(x, lo + BigInt(i)); }; } } };
  });
  def('succ', 2, function (a) { var x = deref(a[0]); if (typeof x === 'bigint') { if (x < 0n) throw typeErr('not_less_than_zero', x); return this.unify(a[1], x + 1n); } var y = deref(a[1]); if (y instanceof Var) throw instErr(); if (y <= 0n) return false; return this.unify(x, y - 1n); });
  def('plus', 3, function (a) { var x = deref(a[0]), y = deref(a[1]), z = deref(a[2]); if (isNum(x) && isNum(y)) return this.unify(z, x + y); if (isNum(x) && isNum(z)) return this.unify(y, z - x); return this.unify(x, z - y); });
  def('numlist', 3, function (a) { var lo = needInt(this.eval(a[0])), hi = needInt(this.eval(a[1])), r = []; for (var i = lo; i <= hi; i++) r.push(i); return this.unify(a[2], arrToList(r)); });
  def('msort', 2, function (a) { return this.unify(a[1], arrToList(listToArr(a[0], true).slice().sort(compare))); });
  def('sort', 2, function (a) { var s = listToArr(a[0], true).slice().sort(compare), out = []; s.forEach(function (x) { if (!out.length || compare(out[out.length - 1], x) !== 0) out.push(x); }); return this.unify(a[1], arrToList(out)); });
  def('sort', 4, function (a) {
    var k = Number(deref(a[0])), ord = textOf(a[1]), l = listToArr(a[2], true).slice();
    var keyOf = function (t) { if (k === 0) return t; var d = deref(t); if (!(d instanceof Str)) throw typeErr('compound', d); return d.args[k - 1]; };
    var c = function (x, y) { var r = compare(keyOf(x), keyOf(y)); return ord === '@<' || ord === '@=<' ? r : -r; };
    l.sort(c);
    if (ord === '@<' || ord === '@>') { var out = []; l.forEach(function (x) { if (!out.length || compare(keyOf(out[out.length - 1]), keyOf(x)) !== 0) out.push(x); }); l = out; }
    return this.unify(a[3], arrToList(l));
  });
  def('predsort', 3, function (a) {
    var self = this, l = listToArr(a[1], true).slice(), out = [];
    var cmpf = function (x, y) { var o = new Var(); if (!self.once(mk('call', a[0], o, x, y))) throw new PErr(mk('error', atom('predsort_failed'), new Var())); var r = deref(o).name; return r === '<' ? -1 : r === '>' ? 1 : 0; };
    l.forEach(function (x) { var lo = 0, hi = out.length; while (lo < hi) { var mid = (lo + hi) >> 1, c = cmpf(x, out[mid]); if (c === 0) { lo = -1; break; } if (c < 0) hi = mid; else lo = mid + 1; } if (lo >= 0) out.splice(lo, 0, x); });
    return this.unify(a[2], arrToList(out));
  });
  def('keysort', 2, function (a) { var l = listToArr(a[0], true).map(function (x, i) { return [x, i]; }); l.sort(function (p, q) { var c = compare(deref(p[0]).args[0], deref(q[0]).args[0]); return c || p[1] - q[1]; }); return this.unify(a[1], arrToList(l.map(function (p) { return p[0]; }))); });
  def('list_to_set', 2, function (a) { var out = []; listToArr(a[0], true).forEach(function (x) { if (!out.some(function (y) { return compare(x, y) === 0; })) out.push(x); }); return this.unify(a[1], arrToList(out)); });
  function numList(a, self) { return listToArr(a, true).map(function (x) { return self.eval(x); }); }
  def('sum_list', 2, function (a) { return this.unify(a[1], numList(a[0], this).reduce(function (s, x) { return typeof s === 'number' || typeof x === 'number' ? Number(s) + Number(x) : s + x; }, 0n)); });
  BUILTINS['sumlist/2'] = BUILTINS['sum_list/2'];
  def('max_list', 2, function (a) { var l = numList(a[0], this); return l.length > 0 && this.unify(a[1], l.reduce(function (m, x) { return compareNum(x, m) > 0 ? x : m; })); });
  def('min_list', 2, function (a) { var l = numList(a[0], this); return l.length > 0 && this.unify(a[1], l.reduce(function (m, x) { return compareNum(x, m) < 0 ? x : m; })); });
  def('max_member', 2, function (a) { var l = listToArr(a[1], true); return l.length > 0 && this.unify(a[0], l.reduce(function (m, x) { return compare(x, m) > 0 ? x : m; })); });
  def('min_member', 2, function (a) { var l = listToArr(a[1], true); return l.length > 0 && this.unify(a[0], l.reduce(function (m, x) { return compare(x, m) < 0 ? x : m; })); });
  def('memberchk', 2, function (a) { var l = deref(a[1]); while (isCons(l)) { var m = this.trail.length; if (this.unify(a[0], l.args[0])) return true; this.undo(m); l = deref(l.args[1]); } return false; });
  def('assert', 1, function (a) { this.addClause(copyTerm(a[0], new Map()), true); return true; });
  def('assertz', 1, function (a) { this.addClause(copyTerm(a[0], new Map()), true); return true; });
  def('asserta', 1, function (a) { this.addClause(copyTerm(a[0], new Map()), false); return true; });
  def('retract', 1, function (a) {
    var t = deref(a[0]), head = t, body = TRUE;
    if (t instanceof Str && t.f === ':-' && t.args.length === 2) { head = deref(t.args[0]); body = t.args[1]; }
    var k = head instanceof Atom ? key(head.name, 0) : key(head.f, head.args.length), p = this.db[k];
    if (!p) return false;
    for (var i = 0; i < p.clauses.length; i++) {
      var c = renameClause(p.clauses[i]), m = this.trail.length;
      if (this.unify(head, c.head) && this.unify(body, c.body)) { p.clauses = p.clauses.slice(0, i).concat(p.clauses.slice(i + 1)); return true; }
      this.undo(m);
    }
    return false;
  });
  def('retractall', 1, function (a) {
    var head = deref(a[0]), k = head instanceof Atom ? key(head.name, 0) : key(head.f, head.args.length), p = this.db[k], self = this;
    if (!p) { this.db[k] = { clauses: [], dynamic: true }; return true; }
    p.clauses = p.clauses.filter(function (c) { var rc = renameClause(c), m = self.trail.length, u = self.unify(head, rc.head); self.undo(m); return !u; });
    return true;
  });
  def('abolish', 1, function () { return true; });
  def('clause', 2, function (a) {
    var head = deref(a[0]); if (head instanceof Var) throw instErr();
    var k = head instanceof Atom ? key(head.name, 0) : key(head.f, head.args.length), p = this.db[k], self = this;
    if (!p) return false;
    return { sols: p.clauses.map(function (c) { return function () { var rc = renameClause(c); return self.unify(head, rc.head) && self.unify(a[1], rc.body); }; }) };
  });
  def('dynamic', 1, function (a) { var self = this; var add = function (t) { t = deref(t); if (t instanceof Str && (t.f === ',' || t.f === '/') && t.f === ',') { add(t.args[0]); add(t.args[1]); return; } if (isCons(t)) { listToArr(t).forEach(add); return; } if (t instanceof Str && t.f === '/') { var k = key(textOf(t.args[0]), Number(deref(t.args[1]))); if (!self.db[k]) self.db[k] = { clauses: [], dynamic: true }; } }; add(a[0]); return true; });
  def('discontiguous', 1, function () { return true; });
  def('use_module', 1, function () { return true; });
  def('use_module', 2, function () { return true; });
  def('ensure_loaded', 1, function () { return true; });
  def('set_prolog_flag', 2, function (a) { this.flags[textOf(a[0])] = textOf(a[1]); return true; });
  def('style_check', 1, function () { return true; });
  def('garbage_collect', 0, function () { return true; });
  def('initialization', 1, function (a) { this.inits.push(a[0]); return true; });
  def('initialization', 2, function (a) { this.inits.push(a[0]); var w = textOf(a[1]); if (w === 'main') this.haltAfter = true; return true; });
  def('nb_setval', 2, function (a) { this.globals[textOf(a[0])] = copyTerm(a[1], new Map()); return true; });
  BUILTINS['b_setval/2'] = BUILTINS['nb_setval/2'];
  def('nb_getval', 2, function (a) { var v = this.globals[textOf(a[0])]; if (v === undefined) throw new PErr(mk('error', mk('existence_error', atom('variable'), atom(textOf(a[0]))), new Var())); return this.unify(a[1], v); });
  BUILTINS['b_getval/2'] = BUILTINS['nb_getval/2'];
  def('throw', 1, function (a) { var t = deref(a[0]); if (t instanceof Var) throw instErr(); throw new PErr(copyTerm(t, new Map())); });
  def('read', 1, function (a) { return this.unify(a[0], this.readTerm()); });
  def('read_term', 2, function (a) { return this.unify(a[0], this.readTerm()); });
  def('read_term', 3, function (a) { return this.unify(a[1], this.readTerm()); });
  def('read_line_to_string', 2, function (a) { var l = this.readLine(); return this.unify(a[1], l === null ? atom('end_of_file') : new PStr(l)); });
  def('read_line_to_codes', 2, function (a) { var l = this.readLine(); return this.unify(a[1], l === null ? -1n : codes(l)); });
  def('read_term_from_atom', 3, function (a) { var P = new Parser(tokenize(textOf(a[0]) + ' .')); return this.unify(a[1], P.clause()); });
  def('number_vars', 1, function () { return true; });
  def('numbervars', 3, function (a) { var vs = termVars(a[0], [], new Set()), n = Number(deref(a[1])); for (var i = 0; i < vs.length; i++) this.bind(vs[i], mk('$VAR', BigInt(n + i))); return this.unify(a[2], BigInt(n + vs.length)); });
  def('term_variables', 2, function (a) { return this.unify(a[1], arrToList(termVars(a[0], [], new Set()))); });
  def('tab', 2, function (a) { this.out += ' '.repeat(Number(this.eval(a[1]))); return true; });
  def('flush_output', 0, function () { return true; });
  def('flush_output', 1, function () { return true; });
  def('random', 1, function (a) { return this.unify(a[0], Math.random()); });
  def('random_between', 3, function (a) { var lo = Number(this.eval(a[0])), hi = Number(this.eval(a[1])); return this.unify(a[2], BigInt(lo + Math.floor(Math.random() * (hi - lo + 1)))); });
  def('random_member', 2, function (a) { var l = listToArr(a[1], true); return l.length > 0 && this.unify(a[0], l[Math.floor(Math.random() * l.length)]); });
  def('random_permutation', 2, function (a) { var l = listToArr(a[0], true).slice(); for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = l[i]; l[i] = l[j]; l[j] = t; } return this.unify(a[1], arrToList(l)); });
  def('succ_or_zero', 1, function () { return true; });
  def('tab', 1, BUILTINS['tab/1']);
  def('atom_to_term', 3, function (a) { var P = new Parser(tokenize(textOf(a[0]) + ' .')), t = P.clause(); return this.unify(a[1], t) && this.unify(a[2], arrToList(P.varlist.map(function (p) { return mk('=', atom(p[0]), p[1]); }))); });
  def('last', 2, function (a) { var l = listToArr(a[0]); if (l) return l.length > 0 && this.unify(a[1], l[l.length - 1]); return { call: mk('$last', a[0], a[1]) }; });
  def('nth0', 3, function (a) { var i = deref(a[0]), l = listToArr(a[1]); if (typeof i === 'bigint' && l) return Number(i) >= 0 && Number(i) < l.length && this.unify(a[2], l[Number(i)]); return { call: mk('$nth', a[0], a[1], a[2], 0n) }; });
  def('nth1', 3, function (a) { var i = deref(a[0]), l = listToArr(a[1]); if (typeof i === 'bigint' && l) return Number(i) >= 1 && Number(i) <= l.length && this.unify(a[2], l[Number(i) - 1]); return { call: mk('$nth', a[0], a[1], a[2], 1n) }; });
  def('reverse', 2, function (a) { return this.unify(a[1], arrToList(listToArr(a[0], true).slice().reverse())); });
  def('sumlist', 3, function () { return false; });
  def('tab', 1, BUILTINS['tab/1']);
  def('ignore', 1, function (a) { this.once(a[0]); return true; });
  def('once', 1, function (a) { return this.once(a[0]); });
  def('bagof', 3, function (a) { var g = deref(a[1]); while (g instanceof Str && g.f === '^' && g.args.length === 2) g = deref(g.args[1]); var r = this.findall(a[0], g); return r.length > 0 && this.unify(a[2], arrToList(r)); });
  def('setof', 3, function (a) { var g = deref(a[1]); while (g instanceof Str && g.f === '^' && g.args.length === 2) g = deref(g.args[1]); var r = this.findall(a[0], g).sort(compare), out = []; r.forEach(function (x) { if (!out.length || compare(out[out.length - 1], x) !== 0) out.push(x); }); return out.length > 0 && this.unify(a[2], arrToList(out)); });
  def('aggregate_all', 3, function (a) {
    var spec = deref(a[0]), self = this;
    if (spec instanceof Atom && spec.name === 'count') return this.unify(a[2], BigInt(this.findall(TRUE, a[1]).length));
    if (!(spec instanceof Str) || spec.args.length !== 1) throw domErr('aggregate_spec', spec);
    var vals = this.findall(spec.args[0], a[1]);
    switch (spec.f) {
      case 'count': return this.unify(a[2], BigInt(vals.length));
      case 'sum': return this.unify(a[2], vals.map(function (x) { return self.eval(x); }).reduce(function (s, x) { return typeof s === 'number' || typeof x === 'number' ? Number(s) + Number(x) : s + x; }, 0n));
      case 'max': if (!vals.length) return false; return this.unify(a[2], vals.map(function (x) { return self.eval(x); }).reduce(function (m, x) { return compareNum(x, m) > 0 ? x : m; }));
      case 'min': if (!vals.length) return false; return this.unify(a[2], vals.map(function (x) { return self.eval(x); }).reduce(function (m, x) { return compareNum(x, m) < 0 ? x : m; }));
      case 'bag': return this.unify(a[2], arrToList(vals));
      case 'set': { var s = vals.sort(compare), out = []; s.forEach(function (x) { if (!out.length || compare(out[out.length - 1], x) !== 0) out.push(x); }); return this.unify(a[2], arrToList(out)); }
    }
    throw domErr('aggregate_spec', spec);
  });
  def('tab', 1, BUILTINS['tab/1']);
  def('string_number', 2, function () { return false; });
  def('succ_throw', 0, function () { return true; });
  def('consult', 1, function () { return true; });
  def('listing', 1, function (a) {
    var t = deref(a[0]), self = this, name, ar = null;
    if (t instanceof Str && t.f === '/') { name = textOf(t.args[0]); ar = Number(deref(t.args[1])); } else name = textOf(t);
    Object.keys(this.db).forEach(function (k) {
      var p = self.db[k], kn = k.slice(0, k.lastIndexOf('/')), ka = Number(k.slice(k.lastIndexOf('/') + 1));
      if (kn !== name || (ar !== null && ka !== ar)) return;
      if (p.dynamic) self.out += ':- dynamic ' + kn + '/' + ka + '.\n\n';
      p.clauses.forEach(function (c) { var rc = renameClause(c), vs = termVars(mk('-', rc.head, rc.body), [], new Set()); vs.forEach(function (v, i) { v.ref = mk('$VAR', BigInt(i)); }); self.out += writeTerm(rc.head, { quoted: true, numbervars: true }) + (rc.body === TRUE ? '' : ' :-\n    ' + writeTerm(rc.body, { quoted: true, numbervars: true }, 999).replace(/,(?![^(\[]*[)\]])/g, ',\n    ')) + '.\n'; vs.forEach(function (v) { v.ref = undefined; }); });
      self.out += '\n';
    });
    return true;
  });

  var LIB = [
    'append([], L, L).',
    'append([H|T], L, [H|R]) :- append(T, L, R).',
    'append(Ls, L) :- foldl(\'$app\', Ls, [], L0), L = L0.',
    '\'$app\'(X, A0, A) :- append(A0, X, A).',
    'member(X, [X|_]).',
    'member(X, [_|T]) :- member(X, T).',
    '\'$len_gen\'([], N, N).',
    '\'$len_gen\'([_|T], N0, N) :- N1 is N0 + 1, \'$len_gen\'(T, N1, N).',
    '\'$last\'([X], X).',
    '\'$last\'([_|T], X) :- \'$last\'(T, X).',
    '\'$nth\'(I, L, E, B) :- \'$nth_\'(L, B, I, E).',
    '\'$nth_\'([H|_], B, B, H).',
    '\'$nth_\'([_|T], B, I, E) :- B1 is B + 1, \'$nth_\'(T, B1, I, E).',
    'select(X, [X|T], T).',
    'select(X, [H|T], [H|R]) :- select(X, T, R).',
    'selectchk(X, L, R) :- select(X, L, R), !.',
    'select(X, Xs, Y, Ys) :- \'$select4\'(Xs, X, Y, Ys).',
    '\'$select4\'([X|T], X, Y, [Y|T]).',
    '\'$select4\'([H|T], X, Y, [H|T2]) :- \'$select4\'(T, X, Y, T2).',
    'exclude(_, [], []).',
    'exclude(P, [H|T], R) :- ( call(P, H) -> R = R1 ; R = [H|R1] ), exclude(P, T, R1).',
    'include(_, [], []).',
    'include(P, [H|T], R) :- ( call(P, H) -> R = [H|R1] ; R = R1 ), include(P, T, R1).',
    'partition(_, [], [], []).',
    'partition(P, [H|T], I, E) :- ( call(P, H) -> I = [H|I1], E = E1 ; I = I1, E = [H|E1] ), partition(P, T, I1, E1).',
    'maplist(_, []).',
    'maplist(P, [A|As]) :- call(P, A), maplist(P, As).',
    'maplist(_, [], []).',
    'maplist(P, [A|As], [B|Bs]) :- call(P, A, B), maplist(P, As, Bs).',
    'maplist(_, [], [], []).',
    'maplist(P, [A|As], [B|Bs], [C|Cs]) :- call(P, A, B, C), maplist(P, As, Bs, Cs).',
    'maplist(_, [], [], [], []).',
    'maplist(P, [A|As], [B|Bs], [C|Cs], [D|Ds]) :- call(P, A, B, C, D), maplist(P, As, Bs, Cs, Ds).',
    'foldl(G, L, A0, A) :- \'$foldl\'(L, G, A0, A).',
    '\'$foldl\'([], _, A, A).',
    '\'$foldl\'([X|Xs], G, A0, A) :- call(G, X, A0, A1), \'$foldl\'(Xs, G, A1, A).',
    'foldl(G, L1, L2, A0, A) :- \'$foldl\'(L1, L2, G, A0, A).',
    '\'$foldl\'([], [], _, A, A).',
    '\'$foldl\'([X|Xs], [Y|Ys], G, A0, A) :- call(G, X, Y, A0, A1), \'$foldl\'(Xs, Ys, G, A1, A).',
    'delete([], _, []).',
    'delete([H|T], X, R) :- ( H \\= X -> R = [H|R1] ; R = R1 ), delete(T, X, R1).',
    'subtract([], _, []).',
    'subtract([H|T], L, R) :- ( memberchk(H, L) -> R = R1 ; R = [H|R1] ), subtract(T, L, R1).',
    'intersection([], _, []).',
    'intersection([H|T], L, R) :- ( memberchk(H, L) -> R = [H|R1] ; R = R1 ), intersection(T, L, R1).',
    'union([], L, L).',
    'union([H|T], L, R) :- ( memberchk(H, L) -> R = R1 ; R = [H|R1] ), union(T, L, R1).',
    'permutation([], []).',
    'permutation(L, [H|T]) :- select(H, L, R), permutation(R, T).',
    'exclude_one(_, _, _) :- fail.',
    'sumlist(L, S) :- sum_list(L, S).',
    'last_([X], X).',
    'flatten(List, Flat) :- \'$flatten\'(List, [], Flat0), !, Flat = Flat0.',
    '\'$flatten\'(Var, Tl, [Var|Tl]) :- var(Var), !.',
    '\'$flatten\'([], Tl, Tl) :- !.',
    '\'$flatten\'([Hd|Tl], Tail, List) :- !, \'$flatten\'(Hd, FlatHeadTail, List), \'$flatten\'(Tl, Tail, FlatHeadTail).',
    '\'$flatten\'(NonList, Tl, [NonList|Tl]).',
    'exclude_dupes(L, S) :- list_to_set(L, S).',
    'max_min_dummy.',
    'pairs_keys_values([], [], []).',
    'pairs_keys_values([K-V|T], [K|Ks], [V|Vs]) :- pairs_keys_values(T, Ks, Vs).',
    'pairs_keys([], []).',
    'pairs_keys([K-_|T], [K|Ks]) :- pairs_keys(T, Ks).',
    'pairs_values([], []).',
    'pairs_values([_-V|T], [V|Vs]) :- pairs_values(T, Vs).',
    'sum_list_dummy.',
    'nextto(X, Y, [X,Y|_]).',
    'nextto(X, Y, [_|T]) :- nextto(X, Y, T).',
    'exclude_all_dummy.',
    'string_char_dummy.',
    'concat_atom(L, R) :- atomic_list_concat(L, R).',
    'concat_atom(L, S, R) :- atomic_list_concat(L, S, R).',
    'phrase(G, L) :- phrase(G, L, []).',
    'phrase(G, L, R) :- call(G, L, R).'
  ].join('\n');

  /* ---------- loading and running ---------- */
  function errMessage(t) {
    t = deref(t);
    if (t instanceof Str && t.f === 'error' && t.args.length === 2) {
      var e = deref(t.args[0]), ctx = deref(t.args[1]);
      var w = function (x) { return writeTerm(x, { quoted: true }); };
      if (e instanceof Atom && e.name === 'instantiation_error') return 'Arguments are not sufficiently instantiated';
      if (e instanceof Str) {
        switch (e.f) {
          case 'type_error': return 'Type error: `' + w(e.args[0]) + "' expected, found `" + w(e.args[1]) + "'" + describe(deref(e.args[1]));
          case 'existence_error': if (deref(e.args[0]).name === 'procedure') return 'Unknown procedure: ' + w(e.args[1]); return 'Unknown ' + w(e.args[0]) + ': ' + w(e.args[1]);
          case 'evaluation_error': return 'Arithmetic: evaluation error: ' + w(e.args[0]);
          case 'domain_error': return 'Domain error: `' + w(e.args[0]) + "' expected, found `" + w(e.args[1]) + "'";
          case 'permission_error': return 'No permission to ' + w(e.args[0]) + ' ' + w(e.args[1]) + ' `' + w(e.args[2]) + "'";
          case 'syntax_error': return 'Syntax error: ' + w(e.args[0]);
          case 'format': return 'format/2: ' + textOf(e.args[0]);
        }
      }
      void ctx;
      return 'Unknown error term: ' + w(e);
    }
    return 'Unhandled exception: Unknown message: ' + writeTerm(t, { quoted: true });
  }
  function describe(x) { if (typeof x === 'bigint') return ' (an integer)'; if (typeof x === 'number') return ' (a float)'; if (x instanceof Atom) return ' (an atom)'; if (x instanceof PStr) return ' (a string)'; if (x instanceof Str) return ' (a compound)'; return ''; }

  function run(code, stdin) {
    var E = new Engine(stdin), errs = [];
    try {
      // library
      var lp = new Parser(tokenize(LIB)), t;
      while ((t = lp.clause()) !== null) E.addClause(t, true);
      Object.keys(E.db).forEach(function (k) { E.db[k].lib = true; });
      var P = new Parser(tokenize(code)), seen = Object.create(null);
      for (;;) {
        var term;
        try { term = P.clause(); }
        catch (e) {
          if (!(e instanceof SyntaxErr)) throw e;
          errs.push('ERROR: main.pl:' + e.line + ':\nERROR:    Syntax error: ' + e.message);
          // skip to next clause end
          while (P.peek().k !== 'end' && P.peek().k !== 'eof') P.p++;
          if (P.peek().k === 'eof') break;
          P.p++; continue;
        }
        if (term === null) break;
        term = deref(term);
        if (term instanceof Str && term.f === ':-' && term.args.length === 1) {
          try { if (!E.once(term.args[0])) errs.push('Warning: main.pl:\nWarning:    Goal (directive) failed: user:' + writeTerm(term.args[0], { quoted: true })); }
          catch (e2) { if (e2 instanceof Halt) throw e2; if (e2 instanceof PErr) { if (e2.term instanceof Atom && e2.term.name === '$time_limit') throw e2; errs.push('Warning: main.pl:\nWarning:    Goal (directive) failed: ' + errMessage(e2.term)); } else throw e2; }
          continue;
        }
        if (term instanceof Str && term.f === '-->' ) { errs.push('ERROR: DCG rules (-->) are not supported in this learning version'); continue; }
        var head = term instanceof Str && term.f === ':-' ? deref(term.args[0]) : term;
        var hk = head instanceof Atom ? key(head.name, 0) : head instanceof Str ? key(head.f, head.args.length) : null;
        if (hk && E.db[hk] && E.db[hk].lib && !seen[hk]) { E.db[hk] = { clauses: [], dynamic: false }; }
        if (hk) seen[hk] = true;
        try { E.addClause(term, true); }
        catch (e3) { if (e3 instanceof PErr) errs.push('ERROR: main.pl:\nERROR:    ' + errMessage(e3.term)); else throw e3; }
      }
      for (var i = 0; i < E.inits.length; i++) {
        var g = E.inits[i];
        try { if (!E.once(g)) errs.push('Warning: main.pl:\nWarning:    Goal (initialization) failed: user:' + writeTerm(g, { quoted: true })); }
        catch (e4) {
          if (e4 instanceof PErr) { if (e4.term instanceof Atom && e4.term.name === '$time_limit') throw e4; errs.push('ERROR: ' + errMessage(e4.term)); if (E.haltAfter) break; }
          else throw e4;
        }
      }
      return { out: E.out, err: errs.join('\n') };
    } catch (e) {
      if (e instanceof Halt) return { out: E.out, err: errs.join('\n') };
      if (e instanceof PErr && e.term instanceof Atom && e.term.name === '$time_limit') return { out: E.out, err: 'Time limit: your program ran for too long. A rule probably calls itself forever, or a loop never ends.' };
      if (e instanceof RangeError) return { out: E.out, err: (errs.length ? errs.join('\n') + '\n' : '') + 'ERROR: Stack limit exceeded (a rule calls itself too deeply)' };
      return { out: E.out, err: (errs.length ? errs.join('\n') + '\n' : '') + 'ERROR: ' + (e && e.message || e) };
    }
  }
  G.Prolog = { run: run };
})();
