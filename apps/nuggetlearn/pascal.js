/* Learning version of Pascal (Free Pascal style) for the lessons.
   program / const / type / var, integer real boolean char string, arrays and records, procedures and functions
   (with var parameters), if / case / for / while / repeat, writeln with :width:decimals, readln.
   Pascal.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function ExitSig() {}
  function BreakSig() {}
  function ContSig() {}
  function HaltSig() {}
  var KW = {};
  'and array begin case const div do downto else end for function if in mod not of or procedure program record repeat then to type until uses var while xor shl shr exit break continue'.split(' ').forEach(function (k) { KW[k] = 1; });

  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    function push(k, v) { toks.push({ k: k, v: v, line: line }); }
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '{') { var e = src.indexOf('}', i); if (e < 0) throw new PErr('comment { is never closed with }', line); for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 1; continue; }
      if (c === '(' && src[i + 1] === '*') { var e2 = src.indexOf('*)', i); if (e2 < 0) throw new PErr('comment (* is never closed with *)', line); for (var q2 = i; q2 < e2; q2++) if (src[q2] === '\n') line++; i = e2 + 2; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (/\d/.test(c)) {
        var m = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(i));
        if (src.substr(i + m[0].length - 1, 2) === '..') m = /^\d+/.exec(src.slice(i));
        push(/[.eE]/.test(m[0]) ? 'real' : 'int', parseFloat(m[0])); i += m[0].length; continue;
      }
      if (c === '$' && /[0-9a-fA-F]/.test(src[i + 1] || '')) { var h = /^\$[0-9a-fA-F]+/.exec(src.slice(i))[0]; push('int', parseInt(h.slice(1), 16)); i += h.length; continue; }
      if (/[A-Za-z_]/.test(c)) { var w = /^[A-Za-z_]\w*/.exec(src.slice(i))[0]; var lw = w.toLowerCase(); push(KW[lw] ? 'kw' : 'id', lw); toks[toks.length - 1].orig = w; i += w.length; continue; }
      if (c === "'" || c === '#') {
        var s = '';
        while (src[i] === "'" || src[i] === '#') {
          if (src[i] === '#') { var cm = /^#(\d+)/.exec(src.slice(i)); if (!cm) break; s += String.fromCharCode(+cm[1]); i += cm[0].length; continue; }
          i++;
          for (;;) {
            if (i >= n || src[i] === '\n') throw new PErr('string is never closed with \'', line);
            if (src[i] === "'") { if (src[i + 1] === "'") { s += "'"; i += 2; continue; } i++; break; }
            s += src[i++];
          }
        }
        push('str', s); continue;
      }
      var two = src.substr(i, 2);
      if ([':=', '<>', '<=', '>=', '..', '+=', '-=', '*='].indexOf(two) >= 0) { push('op', two); i += 2; continue; }
      if ('+-*/=<>()[],;:.^@'.indexOf(c) >= 0) { push('op', c); i++; continue; }
      throw new PErr('illegal character "' + c + '"', line);
    }
    push('eof', '');
    return toks;
  }

  /* ---------- Parser ---------- */
  function Parser(toks) { this.t = toks; this.p = 0; }
  var PP = Parser.prototype;
  PP.peek = function (o) { return this.t[this.p + (o || 0)]; };
  PP.next = function () { return this.t[this.p++]; };
  PP.is = function (v, o) { var t = this.peek(o); return (t.k === 'op' || t.k === 'kw') && t.v === v; };
  PP.eat = function (v) { if (this.is(v)) { this.p++; return true; } return false; };
  PP.desc = function (t) { return t.k === 'eof' ? 'end of file' : t.k === 'str' ? "string constant" : '"' + (t.orig || t.v) + '"'; };
  PP.fail = function (exp) { var t = this.peek(); throw new PErr('Syntax error, ' + (exp ? '"' + exp + '" expected but ' : '') + this.desc(t) + ' found', t.line); };
  PP.expect = function (v) { if (!this.eat(v)) { if (v === ';') { var pt = this.t[this.p - 1]; throw new PErr('Syntax error, ";" expected but ' + this.desc(this.peek()) + ' found (is a ; missing at the end of the line before?)', this.peek().line === pt.line ? pt.line : pt.line); } this.fail(v); } };
  PP.ident = function () { var t = this.next(); if (t.k !== 'id') { this.p--; this.fail('identifier'); } return t.v; };
  PP.program = function () {
    var name = 'program';
    if (this.eat('program') || (this.peek().k === 'id' && this.peek().v === 'program' && this.p++)) { name = this.ident(); if (this.eat('(')) { while (!this.eat(')')) this.p++; } this.expect(';'); }
    var block = this.block();
    if (!this.eat('.')) this.fail('.');
    return { name: name, block: block };
  };
  PP.block = function () {
    var decls = { consts: [], types: [], vars: [], subs: [] };
    for (;;) {
      if (this.eat('uses')) { while (!this.eat(';')) this.p++; continue; }
      if (this.eat('const')) { while (this.peek().k === 'id') { var cl = this.peek().line, cn = this.ident(), ct = null; if (this.eat(':')) ct = this.type(); this.expect('='); decls.consts.push({ name: cn, e: ct ? this.initVal() : this.expr(), type: ct, line: cl }); this.expect(';'); } continue; }
      if (this.eat('type')) { while (this.peek().k === 'id') { var tn = this.ident(); this.expect('='); decls.types.push({ name: tn, t: this.type() }); this.expect(';'); } continue; }
      if (this.eat('var')) {
        while (this.peek().k === 'id') {
          var vl = this.peek().line, names = [this.ident()];
          while (this.eat(',')) names.push(this.ident());
          this.expect(':');
          var vt = this.type(), init = null;
          if (this.eat('=')) init = this.initVal();
          this.expect(';');
          decls.vars.push({ names: names, t: vt, init: init, line: vl });
        }
        continue;
      }
      if (this.is('procedure') || this.is('function')) { decls.subs.push(this.sub()); continue; }
      break;
    }
    if (!this.is('begin')) this.fail('begin');
    return { decls: decls, body: this.compound() };
  };
  PP.initVal = function () {
    if (this.is('(')) { this.p++; var items = []; while (!this.eat(')')) { items.push(this.initVal()); this.eat(','); } return { t: 'arrlit', items: items }; }
    return this.expr();
  };
  PP.sub = function () {
    var kind = this.next().v, line = this.peek().line, name = this.ident(), params = [];
    if (this.eat('(')) {
      while (!this.eat(')')) {
        var mode = this.eat('var') ? 'var' : this.eat('const') ? 'const' : (this.is('out') ? (this.p++, 'var') : 'val');
        if (this.peek().k === 'id' && this.peek().v === 'out') { this.p++; mode = 'var'; }
        var ns = [this.ident()];
        while (this.eat(',')) ns.push(this.ident());
        this.expect(':');
        var pt = this.type();
        ns.forEach(function (x) { params.push({ name: x, mode: mode, t: pt }); });
        this.eat(';');
      }
    }
    var ret = null;
    if (kind === 'function') { this.expect(':'); ret = this.type(); }
    this.expect(';');
    while (this.peek().k === 'id' && ['forward', 'inline', 'overload'].indexOf(this.peek().v) >= 0) { this.p++; this.eat(';'); }
    var block = this.block();
    this.expect(';');
    return { kind: kind, name: name, params: params, ret: ret, block: block, line: line };
  };
  PP.type = function () {
    var t = this.peek();
    if (this.eat('array')) {
      var dims = [];
      if (this.eat('[')) {
        do { var lo = this.expr(); this.expect('..'); var hi = this.expr(); dims.push({ lo: lo, hi: hi }); } while (this.eat(','));
        this.expect(']');
      }
      this.expect('of');
      var el = this.type();
      if (!dims.length) return { k: 'dynarray', elem: el };
      var res = el;
      for (var d = dims.length - 1; d >= 0; d--) res = { k: 'array', lo: dims[d].lo, hi: dims[d].hi, elem: res };
      return res;
    }
    if (this.eat('record')) {
      var fields = [];
      while (!this.eat('end')) {
        var fn = [this.ident()]; while (this.eat(',')) fn.push(this.ident());
        this.expect(':'); var ft = this.type(); this.eat(';');
        fn.forEach(function (f) { fields.push({ name: f, t: ft }); });
      }
      return { k: 'record', fields: fields };
    }
    if (this.eat('(')) { var vals = []; do vals.push(this.ident()); while (this.eat(',')); this.expect(')'); return { k: 'enum', vals: vals }; }
    if (t.k === 'id') {
      this.p++;
      var nm = t.v;
      if (nm === 'string' && this.eat('[')) { this.expr(); this.expect(']'); }
      if (this.is('..')) { this.p--; var l2 = this.expr(); this.expect('..'); this.expr(); return { k: 'int' }; }
      return { k: 'named', name: nm };
    }
    if (t.k === 'int' || this.is('-')) { this.expr(); this.expect('..'); this.expr(); return { k: 'int' }; }
    this.fail('type');
  };
  PP.compound = function () {
    this.expect('begin');
    var list = this.stmtList(['end']);
    this.expect('end');
    return { t: 'block', list: list };
  };
  PP.stmtList = function (ends) {
    var list = [];
    for (;;) {
      if (ends.some(function (e) { return this.is(e); }, this)) break;
      if (this.peek().k === 'eof') this.fail(ends[0]);
      var s = this.stmt();
      if (s) list.push(s);
      if (ends.some(function (e) { return this.is(e); }, this)) break;
      if (!this.eat(';')) {
        var t = this.peek();
        throw new PErr('Syntax error, ";" expected but ' + this.desc(t) + ' found (is a ; missing at the end of the line before?)', this.t[this.p - 1].line);
      }
    }
    return list;
  };
  PP.stmt = function () {
    var t = this.peek(), line = t.line;
    if (t.k === 'op' && t.v === ';') return null;
    if (t.k === 'kw') {
      switch (t.v) {
        case 'begin': return this.compound();
        case 'if': {
          this.p++; var c = this.expr(); this.expect('then');
          var a = this.is('else') ? null : this.stmt(), b = null;
          if (this.eat('else')) b = this.is(';') || this.is('end') ? null : this.stmt();
          return { t: 'if', c: c, a: a, b: b, line: line };
        }
        case 'while': { this.p++; var wc = this.expr(); this.expect('do'); return { t: 'while', c: wc, body: this.is(';') ? null : this.stmt(), line: line }; }
        case 'repeat': { this.p++; var rl = this.stmtList(['until']); this.expect('until'); return { t: 'repeat', body: rl, c: this.expr(), line: line }; }
        case 'for': {
          this.p++; var v = this.ident(); this.expect(':='); var from = this.expr();
          var down = false;
          if (this.eat('downto')) down = true; else if (!this.eat('to')) { if (this.eat('in')) { var coll = this.expr(); this.expect('do'); return { t: 'forin', v: v, coll: coll, body: this.stmt(), line: line }; } this.fail('to'); }
          var to = this.expr(); this.expect('do');
          return { t: 'for', v: v, from: from, to: to, down: down, body: this.is(';') ? null : this.stmt(), line: line };
        }
        case 'case': {
          this.p++; var ce = this.expr(); this.expect('of');
          var arms = [], els = null;
          while (!this.is('end') && !this.is('else')) {
            var labels = [];
            do { var lo = this.expr(), hi = null; if (this.eat('..')) hi = this.expr(); labels.push({ lo: lo, hi: hi }); } while (this.eat(','));
            this.expect(':');
            arms.push({ labels: labels, s: this.stmt() });
            if (!this.eat(';')) break;
          }
          if (this.eat('else') || (this.peek().k === 'id' && this.peek().v === 'otherwise' && this.p++)) { els = this.stmtList(['end']); }
          this.expect('end');
          return { t: 'case', e: ce, arms: arms, els: els, line: line };
        }
        case 'exit': { this.p++; var ev = null; if (this.eat('(')) { if (!this.is(')')) ev = this.expr(); this.expect(')'); } return { t: 'exit', e: ev, line: line }; }
        case 'break': this.p++; return { t: 'break', line: line };
        case 'continue': this.p++; return { t: 'continue', line: line };
      }
    }
    // assignment or call
    var target = this.postfix(this.primary());
    if (this.is(':=') || this.is('+=') || this.is('-=') || this.is('*=')) {
      var op = this.next().v;
      var val = this.expr();
      if (op !== ':=') val = { t: 'bin', op: op[0], l: target, r: val, line: line };
      return { t: 'assign', target: target, e: val, line: line };
    }
    if (this.is('=')) throw new PErr('Syntax error: use := to give a variable a value (= is for comparing)', line);
    if (target.t === 'var') return { t: 'call', name: target.name, args: [], line: line };
    if (target.t === 'call') return { t: 'call', name: target.name, args: target.args, line: line };
    throw new PErr('Illegal expression: this line doesn\'t do anything', line);
  };
  // expressions: relational < additive < multiplicative < unary < factor
  PP.expr = function () {
    var l = this.simple();
    var t = this.peek();
    if (t.k === 'op' && ['=', '<>', '<', '>', '<=', '>='].indexOf(t.v) >= 0) { this.p++; return { t: 'bin', op: t.v, l: l, r: this.simple(), line: t.line }; }
    if (this.is('in')) { this.p++; return { t: 'in', l: l, r: this.simple(), line: t.line }; }
    return l;
  };
  PP.simple = function () {
    var l;
    if (this.is('-')) { var ln = this.next().line; l = { t: 'neg', e: this.term(), line: ln }; }
    else { this.eat('+'); l = this.term(); }
    for (;;) {
      var t = this.peek();
      if ((t.k === 'op' && (t.v === '+' || t.v === '-')) || (t.k === 'kw' && (t.v === 'or' || t.v === 'xor'))) { this.p++; l = { t: 'bin', op: t.v, l: l, r: this.term(), line: t.line }; }
      else return l;
    }
  };
  PP.term = function () {
    var l = this.factor();
    for (;;) {
      var t = this.peek();
      if ((t.k === 'op' && (t.v === '*' || t.v === '/')) || (t.k === 'kw' && ['div', 'mod', 'and', 'shl', 'shr'].indexOf(t.v) >= 0)) { this.p++; l = { t: 'bin', op: t.v, l: l, r: this.factor(), line: t.line }; }
      else return l;
    }
  };
  PP.factor = function () {
    if (this.eat('not')) return { t: 'not', e: this.factor() };
    if (this.is('-')) { var ln = this.next().line; return { t: 'neg', e: this.factor(), line: ln }; }
    return this.postfix(this.primary());
  };
  PP.primary = function () {
    var t = this.next();
    switch (t.k) {
      case 'int': return { t: 'num', v: t.v, real: false };
      case 'real': return { t: 'num', v: t.v, real: true };
      case 'str': return { t: 'str', v: t.v };
      case 'id':
        if (t.v === 'true' || t.v === 'false') return { t: 'bool', v: t.v === 'true' };
        if (t.v === 'nil') return { t: 'nil' };
        if (this.is('(')) { this.p++; var args = []; if (!this.is(')')) { do args.push(this.arg()); while (this.eat(',')); } this.expect(')'); return { t: 'call', name: t.v, args: args, line: t.line }; }
        return { t: 'var', name: t.v, line: t.line };
      case 'op':
        if (t.v === '(') { var e = this.expr(); this.expect(')'); return e; }
        if (t.v === '[') { var items = []; if (!this.is(']')) { do { var a = this.expr(); if (this.eat('..')) items.push({ lo: a, hi: this.expr() }); else items.push({ lo: a }); } while (this.eat(',')); } this.expect(']'); return { t: 'set', items: items }; }
    }
    this.p--;
    this.fail();
  };
  PP.arg = function () {
    var e = this.expr();
    if (this.is(':')) { this.p++; var w = this.expr(), d = null; if (this.eat(':')) d = this.expr(); return { t: 'fmt', e: e, w: w, d: d }; }
    return e;
  };
  PP.postfix = function (e) {
    for (;;) {
      if (this.is('[')) { this.p++; do { e = { t: 'index', o: e, i: this.expr(), line: this.peek().line }; } while (this.eat(',')); this.expect(']'); continue; }
      if (this.is('.') && this.peek(1).k === 'id') { this.p++; e = { t: 'field', o: e, name: this.ident() }; continue; }
      if (this.is('^')) { this.p++; continue; }
      return e;
    }
  };

  /* ---------- Interpreter ---------- */
  function Box(v, type) { this.v = v; this.type = type; }
  function Scope(parent) { this.vars = Object.create(null); this.types = Object.create(null); this.subs = Object.create(null); this.consts = Object.create(null); this.parent = parent; }
  function Interp(stdin) {
    this.out = '';
    var lines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    this.lines = lines; this.lp = 0; this.cur = null; this.steps = 0; this.t0 = Date.now(); this.depth = 0; this.line = 1;
  }
  var IP = Interp.prototype;
  IP.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new PErr('Time limit: your program ran for too long. A loop probably never ends.', this.line); };
  IP.resolveType = function (t, sc) {
    if (!t) return { k: 'int' };
    if (t.k !== 'named') return t;
    var n = t.name;
    switch (n) {
      case 'integer': case 'longint': case 'int64': case 'byte': case 'word': case 'shortint': case 'smallint': case 'cardinal': case 'longword': case 'qword': return { k: 'int' };
      case 'real': case 'double': case 'single': case 'extended': case 'currency': return { k: 'real', single: n === 'single' };
      case 'boolean': return { k: 'bool' };
      case 'char': return { k: 'char' };
      case 'string': case 'ansistring': case 'shortstring': return { k: 'string' };
    }
    for (var s = sc; s; s = s.parent) if (s.types[n]) return s.types[n];
    throw new PErr('Identifier not found "' + n + '" (unknown type)', this.line);
  };
  IP.defVal = function (t, sc) {
    t = this.resolveType(t, sc);
    switch (t.k) {
      case 'int': return 0; case 'real': return 0; case 'bool': return false; case 'char': return '\0'; case 'string': return '';
      case 'array': {
        var lo = this.ordinal(this.eval(t.lo, sc)), hi = this.ordinal(this.eval(t.hi, sc)), a = [];
        if (hi - lo > 1e6) throw new PErr('this array is too big', this.line);
        for (var i = lo; i <= hi; i++) a.push(this.defVal(t.elem, sc));
        a.lo = lo; return a;
      }
      case 'dynarray': { var d = []; d.lo = 0; return d; }
      case 'record': { var r = {}; var self = this; t.fields.forEach(function (f) { r[f.name] = self.defVal(f.t, sc); }); return r; }
      case 'enum': return 0;
    }
    return 0;
  };
  IP.ordinal = function (v) { if (typeof v === 'string' && v.length === 1) return v.charCodeAt(0); if (typeof v === 'boolean') return v ? 1 : 0; return v; };
  IP.copy = function (v) {
    if (Array.isArray(v)) { var self = this, a = v.map(function (x) { return self.copy(x); }); a.lo = v.lo; return a; }
    if (v && typeof v === 'object') { var o = {}; for (var k in v) o[k] = this.copy(v[k]); return o; }
    return v;
  };
  IP.declare = function (decls, sc) {
    var self = this;
    decls.types.forEach(function (td) {
      var t = td.t;
      if (t.k === 'enum') t.vals.forEach(function (v, i) { sc.consts[v] = i; });
      sc.types[td.name] = t.k === 'named' ? self.resolveType(t, sc) : t;
    });
    decls.consts.forEach(function (c) { self.line = c.line; sc.consts[c.name] = c.type ? self.initValue(c.e, c.type, sc) : self.eval(c.e, sc); sc.vars[c.name] = new Box(sc.consts[c.name], c.type ? self.resolveType(c.type, sc) : self.typeOfVal(sc.consts[c.name])); sc.vars[c.name].isConst = true; });
    decls.subs.forEach(function (s) { sc.subs[s.name] = s; s.scope = sc; });
    decls.vars.forEach(function (vd) {
      self.line = vd.line;
      var t = self.resolveType(vd.t, sc);
      vd.names.forEach(function (n) { sc.vars[n] = new Box(vd.init ? self.initValue(vd.init, vd.t, sc) : self.defVal(t, sc), t); });
    });
  };
  IP.initValue = function (e, t, sc) {
    t = this.resolveType(t, sc);
    if (e.t === 'arrlit') { var self = this, a = e.items.map(function (x) { return self.initValue(x, t.elem, sc); }); a.lo = t.k === 'array' ? this.ordinal(this.eval(t.lo, sc)) : 0; return a; }
    return this.convert(this.eval(e, sc), t);
  };
  IP.typeOfVal = function (v) { if (typeof v === 'boolean') return { k: 'bool' }; if (typeof v === 'string') return { k: v.length === 1 ? 'char' : 'string' }; if (typeof v === 'number' && !Number.isInteger(v)) return { k: 'real' }; return { k: 'int' }; };
  IP.lookup = function (name, sc) { for (var s = sc; s; s = s.parent) if (name in s.vars) return s.vars[name]; return null; };
  IP.findSub = function (name, sc) { for (var s = sc; s; s = s.parent) if (s.subs[name]) return s.subs[name]; return null; };
  // static type of an expression ('int','real','bool','char','string', or a type object)
  IP.ty = function (e, sc) {
    switch (e.t) {
      case 'num': return e.real ? 'real' : 'int';
      case 'str': return e.v.length === 1 ? 'char' : 'string';
      case 'bool': return 'bool';
      case 'var': { var b = this.lookup(e.name, sc); if (b) return this.tyName(b.type); var f = this.findSub(e.name, sc); if (f && f.ret) return this.tyName(this.resolveType(f.ret, f.scope)); return 'int'; }
      case 'index': { var ot = this.tyObj(e.o, sc); if (ot && ot.k === 'string') return 'char'; if (ot && (ot.k === 'array' || ot.k === 'dynarray')) return this.tyName(this.resolveType(ot.elem, sc)); return 'int'; }
      case 'field': { var rt = this.tyObj(e.o, sc); if (rt && rt.k === 'record') { for (var i = 0; i < rt.fields.length; i++) if (rt.fields[i].name === e.name) return this.tyName(this.resolveType(rt.fields[i].t, sc)); } return 'int'; }
      case 'neg': return this.ty(e.e, sc);
      case 'not': return this.ty(e.e, sc) === 'bool' ? 'bool' : 'int';
      case 'in': return 'bool';
      case 'bin': {
        if (['=', '<>', '<', '>', '<=', '>='].indexOf(e.op) >= 0) return 'bool';
        if (e.op === 'and' || e.op === 'or' || e.op === 'xor') return this.ty(e.l, sc) === 'bool' ? 'bool' : 'int';
        if (e.op === '/') return 'real';
        if (e.op === 'div' || e.op === 'mod' || e.op === 'shl' || e.op === 'shr') return 'int';
        var a = this.ty(e.l, sc), b = this.ty(e.r, sc);
        if (e.op === '+' && (a === 'string' || b === 'string' || a === 'char' || b === 'char')) return 'string';
        return a === 'real' || b === 'real' ? 'real' : 'int';
      }
      case 'call': {
        var n = e.name;
        var RT = { sqrt: 'real', sin: 'real', cos: 'real', arctan: 'real', exp: 'real', ln: 'real', pi: 'real', frac: 'real', int: 'real', power: 'real', strtofloat: 'real', random: e.args.length ? 'int' : 'real', round: 'int', trunc: 'int', length: 'int', pos: 'int', ord: 'int', strtoint: 'int', high: 'int', low: 'int',
          copy: 'string', inttostr: 'string', floattostr: 'string', upcase: 'char', chr: 'char', uppercase: 'string', lowercase: 'string', trim: 'string', concat: 'string', stringofchar: 'string', format: 'string', odd: 'bool', 'reversestring': 'string', 'booltostr': 'string', 'floattostrf': 'string' };
        if (RT[n]) return RT[n];
        if (n === 'abs' || n === 'sqr' || n === 'succ' || n === 'pred' || n === 'max' || n === 'min') { var at = e.args.length ? this.ty(e.args[0], sc) : 'int'; if ((n === 'max' || n === 'min') && e.args.length > 1 && this.ty(e.args[1], sc) === 'real') return 'real'; return at; }
        var s = this.findSub(n, sc); if (s && s.ret) return this.tyName(this.resolveType(s.ret, s.scope));
        return 'int';
      }
    }
    return 'int';
  };
  IP.tyName = function (t) { return t && (t.k === 'int' || t.k === 'real' || t.k === 'bool' || t.k === 'char' || t.k === 'string') ? t.k : (t && t.k === 'enum' ? 'int' : 'obj'); };
  IP.tyObj = function (e, sc) {
    if (e.t === 'var') { var b = this.lookup(e.name, sc); return b ? b.type : null; }
    if (e.t === 'index') { var o = this.tyObj(e.o, sc); return o && o.elem ? this.resolveType(o.elem, sc) : (o && o.k === 'string' ? { k: 'char' } : null); }
    if (e.t === 'field') { var r = this.tyObj(e.o, sc); if (r && r.k === 'record') for (var i = 0; i < r.fields.length; i++) if (r.fields[i].name === e.name) return this.resolveType(r.fields[i].t, sc); return null; }
    if (e.t === 'call') { var s = this.findSub(e.name, sc); return s && s.ret ? this.resolveType(s.ret, s.scope) : null; }
    return null;
  };
  IP.convert = function (v, t, what) {
    if (!t) return v;
    switch (t.k) {
      case 'int':
        if (typeof v === 'number' && !Number.isInteger(v)) throw new PErr('Incompatible types: got "Real" expected "Integer"' + (what ? ' (' + what + ')' : '') + '. Use round() or trunc() to make a whole number.', this.line);
        if (typeof v !== 'number') throw new PErr('Incompatible types: got "' + this.typeLabel(v) + '" expected "Integer"', this.line);
        return v;
      case 'real': if (typeof v !== 'number') throw new PErr('Incompatible types: got "' + this.typeLabel(v) + '" expected "Real"', this.line); return t.single ? Math.fround(v) : v;
      case 'bool': if (typeof v !== 'boolean') throw new PErr('Incompatible types: got "' + this.typeLabel(v) + '" expected "Boolean"', this.line); return v;
      case 'char': if (typeof v !== 'string' || v.length !== 1) throw new PErr('Incompatible types: got "' + this.typeLabel(v) + '" expected "Char"', this.line); return v;
      case 'string': if (typeof v !== 'string') throw new PErr('Incompatible types: got "' + this.typeLabel(v) + '" expected "String". Use IntToStr() to turn a number into text.', this.line); return v;
      case 'array': case 'dynarray': case 'record': return this.copy(v);
    }
    return v;
  };
  IP.typeLabel = function (v) { if (typeof v === 'number') return Number.isInteger(v) ? 'LongInt' : 'Real'; if (typeof v === 'boolean') return 'Boolean'; if (typeof v === 'string') return v.length === 1 ? 'Char' : 'String'; if (Array.isArray(v)) return 'Array'; return 'Record'; };
  // lvalue references
  IP.ref = function (e, sc) {
    var self = this;
    if (e.t === 'var') {
      var b = this.lookup(e.name, sc);
      if (!b) {
        if (this.cur && this.cur.sub.name === e.name && this.cur.sub.ret) return { get: function () { return self.cur.result; }, set: function (v) { self.cur.result = self.convert(v, self.resolveType(self.cur.sub.ret, self.cur.sub.scope)); }, type: this.resolveType(this.cur.sub.ret, this.cur.sub.scope) };
        if (e.name === 'result' && this.cur && this.cur.sub.ret) return { get: function () { return self.cur.result; }, set: function (v) { self.cur.result = self.convert(v, self.resolveType(self.cur.sub.ret, self.cur.sub.scope)); }, type: this.resolveType(this.cur.sub.ret, this.cur.sub.scope) };
        throw new PErr('Identifier not found "' + e.name + '". Declare it in the var section first.', e.line || this.line);
      }
      if (b.isConst) throw new PErr('Variable identifier expected: "' + e.name + '" is a constant', e.line || this.line);
      return { get: function () { return b.v; }, set: function (v) { b.v = self.convert(v, b.type); }, type: b.type, box: b };
    }
    if (e.t === 'index') {
      var o = this.ref(e.o, sc), idx = this.ordinal(this.eval(e.i, sc));
      var ot = o.type;
      if (ot && ot.k === 'string') {
        return { get: function () { var s = o.get(); if (idx < 1 || idx > s.length) throw new PErr('Range check error: string index ' + idx + ' is outside 1..' + s.length, self.line); return s[idx - 1]; }, set: function (v) { var s = o.get(); o.set(s.slice(0, idx - 1) + v + s.slice(idx)); }, type: { k: 'char' } };
      }
      var arr = o.get();
      if (!Array.isArray(arr)) throw new PErr('Illegal qualifier: [ ] only works on arrays and strings', this.line);
      var k = idx - (arr.lo || 0);
      var et = ot && ot.elem ? this.resolveType(ot.elem, sc) : null;
      var check = function () { if (k < 0 || k >= arr.length) throw new PErr('Range check error: index ' + idx + ' is outside the array (' + (arr.lo || 0) + '..' + ((arr.lo || 0) + arr.length - 1) + ')', self.line); };
      return { get: function () { check(); return arr[k]; }, set: function (v) { check(); arr[k] = self.convert(v, et); }, type: et };
    }
    if (e.t === 'field') {
      var r = this.ref(e.o, sc), rec = r.get(), ft = null;
      if (!rec || typeof rec !== 'object' || Array.isArray(rec)) throw new PErr('Illegal qualifier: . only works on records', this.line);
      if (!(e.name in rec)) throw new PErr('Identifier idents no member "' + e.name + '"', this.line);
      if (r.type && r.type.k === 'record') r.type.fields.forEach(function (f) { if (f.name === e.name) ft = self.resolveType(f.t, sc); });
      return { get: function () { return rec[e.name]; }, set: function (v) { rec[e.name] = self.convert(v, ft); }, type: ft };
    }
    var val = this.eval(e, sc);
    return { get: function () { return val; }, set: function () { throw new PErr('Argument can\'t be assigned to', self.line); }, type: null };
  };
  IP.eval = function (e, sc) {
    var self = this;
    switch (e.t) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'bool': return e.v;
      case 'nil': return null;
      case 'var': {
        var b = this.lookup(e.name, sc);
        if (b) return b.v;
        for (var s = sc; s; s = s.parent) if (e.name in s.consts) return s.consts[e.name];
        if (e.name === 'result' && this.cur && this.cur.sub.ret) return this.cur.result;
        if (this.cur && this.cur.sub.name === e.name && this.cur.sub.ret && !this.cur.sub.params.length) return this.cur.result;
        if (this.findSub(e.name, sc) || BUILTIN[e.name]) return this.call(e.name, [], sc, e.line);
        throw new PErr('Identifier not found "' + e.name + '". Declare it in the var section first.', e.line || this.line);
      }
      case 'index': case 'field': return this.ref(e, sc).get();
      case 'neg': { var nv = this.eval(e.e, sc); if (typeof nv !== 'number') throw new PErr('Operator "-" is not overloaded for this type', this.line); return -nv; }
      case 'not': { var x = this.eval(e.e, sc); return typeof x === 'boolean' ? !x : ~x; }
      case 'set': return e;
      case 'in': {
        var v = this.ordinal(this.eval(e.l, sc)), setNode = e.r;
        if (setNode.t !== 'set') throw new PErr('in needs a set like [1, 2, 3]', this.line);
        return setNode.items.some(function (it) { var lo = self.ordinal(self.eval(it.lo, sc)); if (it.hi) return v >= lo && v <= self.ordinal(self.eval(it.hi, sc)); return v === lo; });
      }
      case 'bin': return this.binop(e, sc);
      case 'call': return this.call(e.name, e.args, sc, e.line);
      case 'fmt': return this.eval(e.e, sc);
    }
    throw new PErr('cannot evaluate this', this.line);
  };
  IP.binop = function (e, sc) {
    var op = e.op;
    if (op === 'and' || op === 'or') {
      var l0 = this.eval(e.l, sc);
      if (typeof l0 === 'boolean') { if (op === 'and' && !l0) return false; if (op === 'or' && l0) return true; var r0 = this.eval(e.r, sc); if (typeof r0 !== 'boolean') throw new PErr('Incompatible types in ' + op + ' (did you forget brackets around the comparisons? like (a > 1) and (b < 5))', e.line); return r0; }
      var r1 = this.eval(e.r, sc);
      if (typeof r1 !== 'number') throw new PErr('Incompatible types in ' + op + ' (put brackets around each comparison: (a > 1) and (b < 5))', e.line);
      return op === 'and' ? l0 & r1 : l0 | r1;
    }
    var a = this.eval(e.l, sc), b = this.eval(e.r, sc);
    this.line = e.line || this.line;
    switch (op) {
      case '+':
        if (typeof a === 'string' || typeof b === 'string') { if (typeof a !== 'string' || typeof b !== 'string') throw new PErr('Incompatible types: can\'t add text and a number. Use IntToStr() to turn the number into text.', this.line); return a + b; }
        this.nums(a, b, op); return a + b;
      case '-': this.nums(a, b, op); return a - b;
      case '*': this.nums(a, b, op); return a * b;
      case '/': this.nums(a, b, op); if (b === 0) throw new PErr('Division by zero', this.line); return a / b;
      case 'div': this.ints(a, b, op); if (b === 0) throw new PErr('Division by zero', this.line); return Math.trunc(a / b);
      case 'mod': this.ints(a, b, op); if (b === 0) throw new PErr('Division by zero', this.line); var m = a % b; return m === 0 ? 0 : m;
      case 'xor': return typeof a === 'boolean' ? a !== b : a ^ b;
      case 'shl': return a << b;
      case 'shr': return a >>> b;
      case '=': return this.eq(a, b);
      case '<>': return !this.eq(a, b);
      case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
    }
    throw new PErr('unknown operator ' + op, this.line);
  };
  IP.eq = function (a, b) { if (Array.isArray(a) || (a && typeof a === 'object')) return JSON.stringify(a) === JSON.stringify(b); return a === b; };
  IP.nums = function (a, b, op) { if (typeof a !== 'number' || typeof b !== 'number') throw new PErr('Operator "' + op + '" is not overloaded for "' + this.typeLabel(a) + '" and "' + this.typeLabel(b) + '"', this.line); };
  IP.ints = function (a, b, op) { this.nums(a, b, op); if (!Number.isInteger(a) || !Number.isInteger(b)) throw new PErr('"' + op + '" only works on whole numbers (Integer). Use / for real numbers.', this.line); };
  function fmtReal(x) {
    if (!isFinite(x)) return x !== x ? '                    Nan' : (x > 0 ? '                    +Inf' : '                    -Inf');
    var s = Math.abs(x).toExponential(16), m = /^(\d\.\d+)e([+-])(\d+)$/.exec(s);
    return (x < 0 || (x === 0 && 1 / x < 0) ? '-' : ' ') + m[1] + 'E' + m[2] + ('000' + m[3]).slice(-4);
  }
  IP.fmt = function (v, ty, w, d) {
    var s;
    if (ty === 'real' || (typeof v === 'number' && !Number.isInteger(v) && ty !== 'int')) {
      if (d !== null && d !== undefined) { s = (v < 0 ? '-' : '') + roundHalfAway(Math.abs(v), d).toFixed(d); if (/^-0(\.0*)?$/.test(s)) s = s.slice(1); }
      else s = fmtReal(v);
    } else if (typeof v === 'boolean') s = v ? 'TRUE' : 'FALSE';
    else if (v === null) s = 'nil';
    else s = String(v);
    if (w !== null && w !== undefined && s.length < w) s = ' '.repeat(w - s.length) + s;
    return s;
  };
  function roundHalfAway(x, d) { var m = Math.pow(10, d); return Math.round(Number((x * m).toPrecision(15))) / m; }
  IP.readToken = function () {
    for (;;) {
      if (this.pending && this.pending.length) return this.pending.shift();
      if (this.lp >= this.lines.length) return null;
      this.pending = this.lines[this.lp++].trim().split(/\s+/).filter(Boolean);
    }
  };
  IP.readInto = function (args, sc, line) {
    var self = this;
    args.forEach(function (a) {
      var r = self.ref(a, sc), t = r.type ? r.type.k : 'string';
      if (t === 'string') {
        var rest;
        if (self.pending && self.pending.length) { rest = self.pending.join(' '); self.pending = []; }
        else rest = self.lp < self.lines.length ? self.lines[self.lp++] : '';
        r.set(rest); return;
      }
      var tok = self.readToken();
      if (tok === null) tok = '';
      if (t === 'char') { r.set(tok[0] || ' '); return; }
      if (t === 'int') { if (!/^[+-]?\d+$/.test(tok)) throw new PErr('Runtime error 106: Invalid numeric format ("' + tok + '" is not a whole number)', line); r.set(parseInt(tok, 10)); return; }
      if (t === 'real') { var f = parseFloat(tok); if (isNaN(f)) throw new PErr('Runtime error 106: Invalid numeric format ("' + tok + '" is not a number)', line); r.set(f); return; }
      if (t === 'bool') { r.set(/^true$/i.test(tok)); return; }
      r.set(tok);
    });
  };
  var BUILTIN = {
    writeln: 1, write: 1, readln: 1, read: 1, inc: 1, dec: 1, halt: 1, randomize: 1, setlength: 1, delete: 1, insert: 1, str: 1, val: 1,
    length: 1, copy: 1, pos: 1, upcase: 1, uppercase: 1, lowercase: 1, inttostr: 1, strtoint: 1, floattostr: 1, strtofloat: 1, sqrt: 1, sqr: 1, abs: 1, round: 1, trunc: 1, frac: 1, int: 1,
    random: 1, ord: 1, chr: 1, odd: 1, succ: 1, pred: 1, sin: 1, cos: 1, arctan: 1, exp: 1, ln: 1, pi: 1, power: 1, high: 1, low: 1, concat: 1, trim: 1, max: 1, min: 1, stringofchar: 1, reversestring: 1, booltostr: 1, floattostrf: 1, format: 1, clrscr: 1, sleep: 1, readkey: 1, assigned: 1
  };
  IP.call = function (name, args, sc, line) {
    this.line = line || this.line;
    var self = this, sub = this.findSub(name, sc);
    if (sub) return this.callSub(sub, args, sc, line);
    var A = function (i) { return self.eval(args[i], sc); };
    var need = function (n) { if (args.length < n) throw new PErr('Wrong number of parameters specified for call to "' + name + '"', line); };
    switch (name) {
      case 'writeln': case 'write': {
        var s = '';
        args.forEach(function (a) {
          if (a.t === 'fmt') s += self.fmt(self.eval(a.e, sc), self.ty(a.e, sc), self.eval(a.w, sc), a.d ? self.eval(a.d, sc) : null);
          else s += self.fmt(self.eval(a, sc), self.ty(a, sc), null, null);
        });
        this.out += s + (name === 'writeln' ? '\n' : '');
        return null;
      }
      case 'readln': if (!args.length) { if (this.pending && this.pending.length) this.pending = []; else if (this.lp < this.lines.length) this.lp++; return null; } this.readInto(args, sc, line); this.pending = []; return null;
      case 'read': this.readInto(args, sc, line); return null;
      case 'inc': case 'dec': { need(1); var r = this.ref(args[0], sc), by = args.length > 1 ? A(1) : 1, cur = r.get(); if (typeof cur === 'string') r.set(String.fromCharCode(cur.charCodeAt(0) + (name === 'inc' ? by : -by))); else r.set(cur + (name === 'inc' ? by : -by)); return null; }
      case 'halt': throw new HaltSig();
      case 'randomize': case 'clrscr': case 'sleep': return null;
      case 'readkey': return 'a';
      case 'setlength': { var ar = this.ref(args[0], sc), nl = A(1), old = ar.get(); if (typeof old === 'string') { ar.set(old.slice(0, nl).padEnd(nl, ' ')); return null; } var et = ar.type && ar.type.elem ? ar.type.elem : null, na = []; for (var i = 0; i < nl; i++) na.push(i < old.length ? old[i] : this.defVal(et, sc)); na.lo = 0; ar.box ? (ar.box.v = na) : ar.set(na); return null; }
      case 'delete': { var dr = this.ref(args[0], sc), ds = dr.get(), di = A(1), dn = A(2); dr.set(ds.slice(0, di - 1) + ds.slice(di - 1 + dn)); return null; }
      case 'insert': { var ir = this.ref(args[1], sc), is = ir.get(), ii = A(2); ir.set(is.slice(0, ii - 1) + A(0) + is.slice(ii - 1)); return null; }
      case 'str': { var sr = this.ref(args[1], sc); var a0 = args[0]; sr.set(a0.t === 'fmt' ? this.fmt(this.eval(a0.e, sc), this.ty(a0.e, sc), this.eval(a0.w, sc), a0.d ? this.eval(a0.d, sc) : null) : String(this.eval(a0, sc))); return null; }
      case 'val': { var vs = A(0).trim(), vr = this.ref(args[1], sc), code = this.ref(args[2], sc), num = Number(vs); if (vs === '' || isNaN(num) || (vr.type && vr.type.k === 'int' && !Number.isInteger(num))) { code.set(1); } else { vr.set(num); code.set(0); } return null; }
      case 'length': { var lv = A(0); if (Array.isArray(lv) || typeof lv === 'string') return lv.length; throw new PErr('length needs a string or an array', line); }
      case 'high': { var hv = A(0); if (Array.isArray(hv)) return (hv.lo || 0) + hv.length - 1; if (typeof hv === 'string') return hv.length; return 2147483647; }
      case 'low': { var lw = A(0); return Array.isArray(lw) ? (lw.lo || 0) : 0; }
      case 'copy': { var cs = A(0), ci = A(1), cn = args.length > 2 ? A(2) : cs.length; return cs.substr(Math.max(0, ci - 1), Math.max(0, cn)); }
      case 'pos': return A(1).indexOf(A(0)) + 1;
      case 'upcase': { var u = A(0); return u.toUpperCase(); }
      case 'uppercase': return A(0).toUpperCase();
      case 'lowercase': return A(0).toLowerCase();
      case 'trim': return A(0).trim();
      case 'reversestring': return A(0).split('').reverse().join('');
      case 'concat': return args.map(function (_, i) { return A(i); }).join('');
      case 'stringofchar': return A(0).repeat(Math.max(0, A(1)));
      case 'inttostr': { var iv = A(0); if (!Number.isInteger(iv)) throw new PErr('IntToStr needs an Integer. Use FloatToStr for real numbers.', line); return String(iv); }
      case 'booltostr': return A(0) ? (args.length > 1 && A(1) ? 'True' : '-1') : (args.length > 1 && A(1) ? 'False' : '0');
      case 'floattostr': { var fv = A(0); return Number.isInteger(fv) ? String(fv) : String(Number(fv.toPrecision(15))); }
      case 'floattostrf': return A(0).toFixed(args.length > 3 ? A(3) : 2);
      case 'format': { var fs = A(0), list = args[1] && args[1].t === 'set' ? args[1].items.map(function (it) { return self.eval(it.lo, sc); }) : [], k = 0; return fs.replace(/%(-?)(\d*)(?:\.(\d+))?([dsfnx%])/gi, function (m, neg, w, p, c) { if (c === '%') return '%'; var x = list[k++], out; switch (c.toLowerCase()) { case 'd': out = String(Math.trunc(x)); break; case 'f': out = x.toFixed(p === undefined ? 2 : +p); break; case 'n': out = x.toFixed(p === undefined ? 2 : +p).replace(/\B(?=(\d{3})+(?!\d))/g, ','); break; case 'x': out = x.toString(16).toUpperCase(); break; default: out = String(x); } if (w && out.length < +w) out = neg ? out.padEnd(+w) : out.padStart(+w); return out; }); }
      case 'strtoint': { var st = A(0).trim(); if (!/^[+-]?\d+$/.test(st)) throw new PErr('"' + st + '" is an invalid integer', line); return parseInt(st, 10); }
      case 'strtofloat': { var sf = parseFloat(A(0)); if (isNaN(sf)) throw new PErr('"' + A(0) + '" is an invalid float', line); return sf; }
      case 'sqrt': { var q = A(0); if (q < 0) throw new PErr('Invalid floating point operation: sqrt of a negative number', line); return Math.sqrt(q); }
      case 'sqr': { var sq = A(0); return sq * sq; }
      case 'abs': return Math.abs(A(0));
      case 'round': { var rv = A(0), f = Math.floor(rv), df = rv - f; if (Math.abs(df - 0.5) < 1e-12) return f % 2 === 0 ? f : f + 1; return Math.round(rv); }
      case 'trunc': return Math.trunc(A(0));
      case 'int': return Math.trunc(A(0));
      case 'frac': { var fr = A(0); return fr - Math.trunc(fr); }
      case 'random': return args.length ? Math.floor(Math.random() * A(0)) : Math.random();
      case 'ord': { var o = A(0); return typeof o === 'string' ? o.charCodeAt(0) : typeof o === 'boolean' ? (o ? 1 : 0) : o; }
      case 'chr': return String.fromCharCode(A(0));
      case 'odd': return Math.abs(A(0)) % 2 === 1;
      case 'succ': { var sv = A(0); return typeof sv === 'string' ? String.fromCharCode(sv.charCodeAt(0) + 1) : sv + 1; }
      case 'pred': { var pv = A(0); return typeof pv === 'string' ? String.fromCharCode(pv.charCodeAt(0) - 1) : pv - 1; }
      case 'sin': return Math.sin(A(0)); case 'cos': return Math.cos(A(0)); case 'arctan': return Math.atan(A(0));
      case 'exp': return Math.exp(A(0)); case 'ln': return Math.log(A(0)); case 'pi': return Math.PI;
      case 'power': return Math.pow(A(0), A(1));
      case 'max': return Math.max(A(0), A(1)); case 'min': return Math.min(A(0), A(1));
      case 'assigned': return A(0) !== null;
    }
    throw new PErr('Identifier not found "' + name + '"', line);
  };
  IP.callSub = function (sub, args, sc, line) {
    if (args.length !== sub.params.length) throw new PErr('Wrong number of parameters specified for call to "' + sub.name + '" (it needs ' + sub.params.length + ')', line);
    if (++this.depth > 2000) throw new PErr('Stack overflow: ' + sub.name + ' probably calls itself forever', line);
    var fs = new Scope(sub.scope), self = this;
    sub.params.forEach(function (p, i) {
      var pt = self.resolveType(p.t, sub.scope);
      if (p.mode === 'var') {
        var r = self.ref(args[i], sc);
        if (r.box) fs.vars[p.name] = r.box;
        else { var proxy = new Box(r.get(), pt); Object.defineProperty(proxy, 'v', { get: function () { return r.get(); }, set: function (v) { r.set(v); } }); fs.vars[p.name] = proxy; }
      } else {
        var v = self.eval(args[i], sc);
        if (pt.k === 'real' && typeof v === 'number') v = v;
        fs.vars[p.name] = new Box(self.convert(v, pt, 'parameter ' + p.name), pt);
      }
    });
    var frame = { sub: sub, result: sub.ret ? this.defVal(sub.ret, sub.scope) : null }, saved = this.cur;
    this.cur = frame;
    try {
      this.declare(sub.block.decls, fs);
      this.exec(sub.block.body, fs);
    } catch (e) { if (!(e instanceof ExitSig)) throw e; if (e.v !== undefined) frame.result = e.v; }
    finally { this.cur = saved; this.depth--; }
    return frame.result;
  };
  IP.exec = function (s, sc) {
    if (!s) return;
    this.line = s.line || this.line;
    this.tick();
    var self = this;
    switch (s.t) {
      case 'block': for (var i = 0; i < s.list.length; i++) this.exec(s.list[i], sc); return;
      case 'assign': { var r = this.ref(s.target, sc); var v = this.eval(s.e, sc); this.line = s.line; r.set(v); return; }
      case 'call': this.call(s.name, s.args, sc, s.line); return;
      case 'if': { var c = this.eval(s.c, sc); if (typeof c !== 'boolean') throw new PErr('Incompatible types: the if condition must be a Boolean (true/false)', s.line); if (c) this.exec(s.a, sc); else this.exec(s.b, sc); return; }
      case 'while': for (;;) { this.tick(); var w = this.eval(s.c, sc); if (typeof w !== 'boolean') throw new PErr('while needs a Boolean condition', s.line); if (!w) break; try { this.exec(s.body, sc); } catch (e) { if (e instanceof BreakSig) break; if (e instanceof ContSig) continue; throw e; } } return;
      case 'repeat': for (;;) { this.tick(); try { for (var j = 0; j < s.body.length; j++) this.exec(s.body[j], sc); } catch (e2) { if (e2 instanceof BreakSig) break; if (!(e2 instanceof ContSig)) throw e2; } if (this.eval(s.c, sc)) break; } return;
      case 'for': {
        var r2 = this.ref({ t: 'var', name: s.v, line: s.line }, sc);
        var from = this.eval(s.from, sc), to = this.eval(s.to, sc), isChar = typeof from === 'string';
        var a = this.ordinal(from), b = this.ordinal(to);
        for (var k = a; s.down ? k >= b : k <= b; s.down ? k-- : k++) {
          this.tick();
          r2.set(isChar ? String.fromCharCode(k) : k);
          try { this.exec(s.body, sc); } catch (e3) { if (e3 instanceof BreakSig) break; if (e3 instanceof ContSig) continue; throw e3; }
        }
        return;
      }
      case 'forin': { var coll = this.eval(s.coll, sc), rr = this.ref({ t: 'var', name: s.v }, sc); var items = typeof coll === 'string' ? coll.split('') : coll; for (var q = 0; q < items.length; q++) { rr.set(items[q]); try { this.exec(s.body, sc); } catch (e4) { if (e4 instanceof BreakSig) break; if (e4 instanceof ContSig) continue; throw e4; } } return; }
      case 'case': {
        var cv = this.ordinal(this.eval(s.e, sc));
        for (var ai = 0; ai < s.arms.length; ai++) {
          if (s.arms[ai].labels.some(function (l) { var lo = self.ordinal(self.eval(l.lo, sc)); return l.hi ? cv >= lo && cv <= self.ordinal(self.eval(l.hi, sc)) : cv === lo; })) { this.exec(s.arms[ai].s, sc); return; }
        }
        if (s.els) s.els.forEach(function (x) { self.exec(x, sc); });
        return;
      }
      case 'exit': { var ex = new ExitSig(); if (s.e) ex.v = this.eval(s.e, sc); throw ex; }
      case 'break': throw new BreakSig();
      case 'continue': throw new ContSig();
    }
  };
  function run(code, stdin) {
    var I = new Interp(stdin);
    try {
      var prog = new Parser(lex(code)).program();
      var gs = new Scope(null);
      I.declare(prog.block.decls, gs);
      I.exec(prog.block.body, gs);
      return { out: I.out, err: '' };
    } catch (e) {
      if (e instanceof HaltSig || e instanceof ExitSig) return { out: I.out, err: '' };
      if (e instanceof PErr) return { out: I.out, err: /^Time limit/.test(e.message) ? e.message : 'main.pas(' + e.line + '): ' + (/^(Syntax|Identifier|Incompatible|Illegal|Wrong|Variable|Operator)/.test(e.message) ? 'Error: ' : 'Runtime error: ') + e.message };
      if (e instanceof BreakSig || e instanceof ContSig) return { out: I.out, err: 'Error: break/continue is not inside a loop' };
      if (e instanceof RangeError) return { out: I.out, err: 'Runtime error 202: Stack overflow' };
      return { out: I.out, err: 'Error: ' + (e && e.message || e) };
    }
  }
  G.Pascal = { run: run };
})();
