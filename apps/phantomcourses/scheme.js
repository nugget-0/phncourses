/* Learning version of Scheme (R7RS style, like Chez Scheme) for the lessons.
   Numbers: exact integers (BigInt), exact fractions, inexact reals. Lists, vectors, strings, chars,
   define / lambda / let / let* / letrec / named let / if / cond / case / and / or / when / unless /
   begin / set! / do / quote / quasiquote, tail calls, and many built-ins.
   Scheme.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;
  function SErr(msg) { this.message = msg; }

  /* ---------- data ---------- */
  function Sym(name) { this.name = name; }
  var SYMS = Object.create(null);
  function sym(n) { return SYMS[n] || (SYMS[n] = new Sym(n)); }
  function Pair(a, d) { this.car = a; this.cdr = d; }
  var NIL = { nil: true };
  function Char(c) { this.c = c; }
  function MStr(s) { this.s = s; }
  function Rat(n, d) { this.n = n; this.d = d; }
  function Proc(params, rest, body, env, name) { this.params = params; this.rest = rest; this.body = body; this.env = env; this.name = name; }
  function Prim(name, fn, min, max) { this.name = name; this.fn = fn; this.min = min; this.max = max; }
  var UNSPEC = { unspec: true };
  function Values(v) { this.v = v; }
  function Env(parent) { this.vars = new Map(); this.parent = parent; }
  Env.prototype.lookup = function (s) { for (var e = this; e; e = e.parent) if (e.vars.has(s)) return e; return null; };

  function list() { var r = NIL; for (var i = arguments.length - 1; i >= 0; i--) r = new Pair(arguments[i], r); return r; }
  function arrToList(a, tail) { var r = tail || NIL; for (var i = a.length - 1; i >= 0; i--) r = new Pair(a[i], r); return r; }
  function listToArr(l, what) { var a = []; while (l instanceof Pair) { a.push(l.car); l = l.cdr; } if (l !== NIL) throw new SErr((what || 'procedure') + ': ' + show(l, true) + ' is not a proper list'); return a; }

  /* ---------- numbers ---------- */
  function isNum(x) { return typeof x === 'bigint' || typeof x === 'number' || x instanceof Rat; }
  function gcd(a, b) { if (a < 0n) a = -a; if (b < 0n) b = -b; while (b) { var t = a % b; a = b; b = t; } return a; }
  function mkRat(n, d) { if (d === 0n) throw new SErr('/: undefined for 0'); if (d < 0n) { n = -n; d = -d; } var g = gcd(n, d); n /= g; d /= g; return d === 1n ? n : new Rat(n, d); }
  function toF(x) { if (typeof x === 'number') return x; if (typeof x === 'bigint') return Number(x); return Number(x.n) / Number(x.d); }
  function asRat(x) { return typeof x === 'bigint' ? new Rat(x, 1n) : x; }
  function arith(op, a, b) {
    if (!isNum(a)) throw new SErr(op + ': ' + show(a, true) + ' is not a number');
    if (!isNum(b)) throw new SErr(op + ': ' + show(b, true) + ' is not a number');
    if (typeof a === 'number' || typeof b === 'number') {
      var x = toF(a), y = toF(b);
      switch (op) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': return x / y; }
    }
    if (typeof a === 'bigint' && typeof b === 'bigint') {
      switch (op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': if (b === 0n) throw new SErr('/: undefined for 0'); return mkRat(a, b); }
    }
    var p = asRat(a), q = asRat(b);
    switch (op) {
      case '+': return mkRat(p.n * q.d + q.n * p.d, p.d * q.d);
      case '-': return mkRat(p.n * q.d - q.n * p.d, p.d * q.d);
      case '*': return mkRat(p.n * q.n, p.d * q.d);
      case '/': if (q.n === 0n) throw new SErr('/: undefined for 0'); return mkRat(p.n * q.d, p.d * q.n);
    }
  }
  function cmp(a, b, op) {
    if (!isNum(a) || !isNum(b)) throw new SErr(op + ': ' + show(isNum(a) ? b : a, true) + ' is not a real number');
    if (typeof a === 'number' || typeof b === 'number') { var x = toF(a), y = toF(b); return x < y ? -1 : x > y ? 1 : 0; }
    var p = asRat(a), q = asRat(b), l = p.n * q.d, r = q.n * p.d;
    return l < r ? -1 : l > r ? 1 : 0;
  }
  function numStr(x, radix) {
    if (typeof x === 'bigint') return x.toString(radix || 10);
    if (x instanceof Rat) return x.n.toString() + '/' + x.d.toString();
    if (x !== x) return '+nan.0';
    if (x === Infinity) return '+inf.0';
    if (x === -Infinity) return '-inf.0';
    var s = String(x);
    if (/e/.test(s)) { var m = /^(-?[\d.]+)e([+-]?)(\d+)$/.exec(s); return m[1] + 'e' + (m[2] === '-' ? '-' : '') + m[3]; }
    if (s.indexOf('.') < 0) s += '.0';
    return s;
  }
  function isInt(x) { return typeof x === 'bigint' || (typeof x === 'number' && Number.isInteger(x)); }
  function needInt(x, who) { if (typeof x === 'bigint') return x; if (typeof x === 'number' && Number.isInteger(x)) return BigInt(x); throw new SErr(who + ': ' + show(x, true) + ' is not an integer'); }
  function idx(x, who) { if (typeof x === 'bigint') return Number(x); if (typeof x === 'number' && Number.isInteger(x)) return x; throw new SErr(who + ': ' + show(x, true) + ' is not a valid index'); }

  /* ---------- printing ---------- */
  var CHARNAMES = { ' ': 'space', '\n': 'newline', '\t': 'tab', '\0': 'nul', '\r': 'return' };
  function show(x, wr) {
    if (x === true) return '#t';
    if (x === false) return '#f';
    if (isNum(x)) return numStr(x);
    if (x instanceof Sym) return x.name;
    if (x instanceof MStr) return wr ? JSON.stringify(x.s) : x.s;
    if (x instanceof Char) return wr ? '#\\' + (CHARNAMES[x.c] || x.c) : x.c;
    if (x === NIL) return '()';
    if (x instanceof Pair) {
      if (x.car instanceof Sym && x.cdr instanceof Pair && x.cdr.cdr === NIL) {
        var q = { quote: "'", quasiquote: '`', unquote: ',', 'unquote-splicing': ',@' }[x.car.name];
        if (q) return q + show(x.cdr.car, wr);
      }
      var parts = [], seen = 0;
      while (x instanceof Pair) { parts.push(show(x.car, wr)); x = x.cdr; if (++seen > 100000) { parts.push('...'); break; } }
      return '(' + parts.join(' ') + (x !== NIL && seen <= 100000 ? ' . ' + show(x, wr) : '') + ')';
    }
    if (Array.isArray(x)) return '#(' + x.map(function (e) { return show(e, wr); }).join(' ') + ')';
    if (x instanceof Proc) return '#<procedure' + (x.name ? ' ' + x.name : '') + '>';
    if (x instanceof Prim) return '#<procedure ' + x.name + '>';
    if (x === UNSPEC) return '';
    if (x instanceof Values) return x.v.map(function (e) { return show(e, wr); }).join(' ');
    if (x && x.eof) return '#!eof';
    if (x instanceof Map) return '#<hashtable>';
    return String(x);
  }

  /* ---------- reader ---------- */
  function read(src) {
    var i = 0, n = src.length, out = [];
    function skip() {
      for (;;) {
        while (i < n && /\s/.test(src[i])) i++;
        if (src[i] === ';') { while (i < n && src[i] !== '\n') i++; continue; }
        if (src[i] === '#' && src[i + 1] === '|') { var e = src.indexOf('|#', i + 2); if (e < 0) throw new SErr('read: block comment #| is never closed'); i = e + 2; continue; }
        if (src[i] === '#' && src[i + 1] === ';') { i += 2; datum(); continue; }
        break;
      }
    }
    function datum() {
      skip();
      if (i >= n) throw new SErr('read: unexpected end of file (a closing bracket is missing)');
      var c = src[i];
      if (c === '(' || c === '[') {
        var close = c === '(' ? ')' : ']'; i++;
        var items = [], tail = NIL;
        for (;;) {
          skip();
          if (i >= n) throw new SErr('read: a ' + close + ' is missing (more ( than ) in your code)');
          if (src[i] === ')' || src[i] === ']') { if (src[i] !== close) throw new SErr('read: ' + src[i] + ' doesn\'t match ' + c); i++; break; }
          if (src[i] === '.' && /[\s()]/.test(src[i + 1] || ' ')) { i++; tail = datum(); skip(); if (src[i] !== close) throw new SErr('read: bad dotted list'); i++; break; }
          items.push(datum());
        }
        return arrToList(items, tail);
      }
      if (c === ')' || c === ']') throw new SErr('read: unexpected ' + c + ' (more ) than ( in your code)');
      if (c === "'") { i++; return list(sym('quote'), datum()); }
      if (c === '`') { i++; return list(sym('quasiquote'), datum()); }
      if (c === ',') { i++; if (src[i] === '@') { i++; return list(sym('unquote-splicing'), datum()); } return list(sym('unquote'), datum()); }
      if (c === '"') {
        var s = ''; i++;
        while (i < n && src[i] !== '"') {
          if (src[i] === '\\') { i++; var e2 = src[i]; s += e2 === 'n' ? '\n' : e2 === 't' ? '\t' : e2 === '\\' ? '\\' : e2 === '"' ? '"' : e2; i++; continue; }
          s += src[i++];
        }
        if (i >= n) throw new SErr('read: a string is missing its closing "');
        i++;
        return new MStr(s);
      }
      if (c === '#') {
        if (src[i + 1] === '(') { i++; return listToArr(datum()); }
        if (src[i + 1] === '\\') {
          i += 2; var m = /^([a-zA-Z]+|.)/.exec(src.slice(i)); var nm = m[0];
          var named = { space: ' ', newline: '\n', tab: '\t', nul: '\0', return: '\r', linefeed: '\n' };
          if (nm.length > 1 && named[nm.toLowerCase()]) { i += nm.length; return new Char(named[nm.toLowerCase()]); }
          i += nm.length > 1 ? 1 : nm.length; return new Char(nm[0]);
        }
      }
      var tok = /^[^\s()\[\]";']+/.exec(src.slice(i))[0];
      i += tok.length;
      if (tok === '#t' || tok === '#true') return true;
      if (tok === '#f' || tok === '#false') return false;
      if (/^[+-]?\d+$/.test(tok)) return BigInt(tok);
      if (/^[+-]?\d+\/\d+$/.test(tok)) { var p = tok.split('/'); return mkRat(BigInt(p[0]), BigInt(p[1])); }
      if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(tok)) return parseFloat(tok);
      return sym(tok.toLowerCase() === tok ? tok : tok);
    }
    for (;;) { skip(); if (i >= n) break; out.push(datum()); }
    return out;
  }

  /* ---------- eval ---------- */
  var S = {}; ['quote', 'quasiquote', 'unquote', 'unquote-splicing', 'define', 'lambda', 'if', 'set!', 'let', 'let*', 'letrec', 'letrec*', 'begin', 'cond', 'case', 'and', 'or', 'when', 'unless', 'do', 'else', '=>', 'define-record-type', 'let-values', 'define-values', 'assert', 'named-lambda', 'delay', 'case-lambda'].forEach(function (k) { S[k] = sym(k); });
  function TailCall(proc, args) { this.proc = proc; this.args = args; }

  function Interp(stdin) {
    this.out = ''; this.steps = 0; this.t0 = Date.now(); this.depth = 0;
    this.input = stdin || ''; this.ip = 0;
    this.global = new Env(null);
    installPrims(this);
  }
  var IP = Interp.prototype;
  IP.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new SErr('Time limit: your program ran for too long. A loop or recursion probably never stops.'); };

  function car(x, who) { if (!(x instanceof Pair)) throw new SErr((who || 'car') + ': ' + show(x, true) + ' is not a pair'); return x.car; }
  function cdr(x, who) { if (!(x instanceof Pair)) throw new SErr((who || 'cdr') + ': ' + show(x, true) + ' is not a pair'); return x.cdr; }

  IP.eval = function (x, env) {
    for (;;) {
      this.tick();
      if (x instanceof Sym) {
        var e = env.lookup(x);
        if (!e) throw new SErr('variable ' + x.name + ' is not bound');
        var v = e.vars.get(x);
        if (v === undefined) throw new SErr('attempt to reference undefined variable ' + x.name);
        return v;
      }
      if (!(x instanceof Pair)) {
        if (x === NIL) throw new SErr('invalid syntax ()');
        if (Array.isArray(x)) return x;
        return x;
      }
      var op = x.car, args = x.cdr;
      if (op instanceof Sym && !env.lookup(op)) {
        switch (op) {
          case S.quote: return car(args);
          case S.quasiquote: return this.qq(car(args), env, 1);
          case S.if: {
            var a = listToArr(args, 'if');
            if (a.length < 2 || a.length > 3) throw new SErr('invalid syntax ' + show(x, true));
            if (this.eval(a[0], env) !== false) { x = a[1]; continue; }
            if (a.length === 3) { x = a[2]; continue; }
            return UNSPEC;
          }
          case S.define: {
            var target = car(args, 'define');
            if (target instanceof Pair) {
              // (define (name . params) body...) including curried form
              var name = target.car, params = target.cdr, body = args.cdr;
              while (name instanceof Pair) { body = list(new Pair(S.lambda, new Pair(params, body))); params = name.cdr; name = name.car; }
              env.vars.set(name, this.makeProc(params, body, env, name.name));
              return UNSPEC;
            }
            if (!(target instanceof Sym)) throw new SErr('invalid syntax ' + show(x, true));
            var val = args.cdr === NIL ? UNSPEC : this.eval(args.cdr.car, env);
            if (val instanceof Proc && !val.name) val.name = target.name;
            env.vars.set(target, val);
            return UNSPEC;
          }
          case S['set!']: {
            var nm = car(args), en = env.lookup(nm);
            if (!en) throw new SErr('set!: variable ' + show(nm) + ' is not bound');
            en.vars.set(nm, this.eval(car(args.cdr), env));
            return UNSPEC;
          }
          case S.lambda: return this.makeProc(car(args), args.cdr, env, null);
          case S['case-lambda']: {
            var self0 = this, clauses = listToArr(args).map(function (c) { return self0.makeProc(c.car, c.cdr, env, null); });
            return new Prim('case-lambda', function (argv) { for (var k = 0; k < clauses.length; k++) { var pr = clauses[k]; if (argv.length === pr.params.length || (pr.rest && argv.length >= pr.params.length)) return self0.apply(pr, argv); } throw new SErr('incorrect number of arguments to case-lambda'); }, 0, Infinity);
          }
          case S.begin: {
            if (args === NIL) return UNSPEC;
            while (args.cdr !== NIL) { this.eval(args.car, env); args = args.cdr; }
            x = args.car; continue;
          }
          case S.let: {
            var first = car(args, 'let');
            if (first instanceof Sym) {
              // named let
              var bs = listToArr(car(args.cdr)), names = bs.map(function (b) { return car(b); }), self = this;
              var vals = bs.map(function (b) { return self.eval(car(cdr(b)), env); });
              var loopEnv = new Env(env), proc = this.makeProc(arrToList(names), args.cdr.cdr, loopEnv, first.name);
              loopEnv.vars.set(first, proc);
              var r = this.applyTail(proc, vals);
              if (r instanceof TailCall) { x = null; return this.trampoline(r); }
              return r;
            }
            var ne = new Env(env), self2 = this;
            listToArr(first, 'let').forEach(function (b) { if (b instanceof Sym) { ne.vars.set(b, UNSPEC); return; } ne.vars.set(car(b), self2.eval(car(cdr(b)), env)); });
            env = ne; x = new Pair(S.begin, args.cdr); continue;
          }
          case S['let*']: {
            var ne2 = env, self3 = this;
            listToArr(car(args), 'let*').forEach(function (b) { var e3 = new Env(ne2); e3.vars.set(car(b), self3.eval(car(cdr(b)), ne2)); ne2 = e3; });
            env = new Env(ne2); x = new Pair(S.begin, args.cdr); continue;
          }
          case S.letrec: case S['letrec*']: {
            var ne3 = new Env(env), self4 = this, bl = listToArr(car(args));
            bl.forEach(function (b) { ne3.vars.set(car(b), undefined); });
            bl.forEach(function (b) { var vv = self4.eval(car(cdr(b)), ne3); if (vv instanceof Proc && !vv.name) vv.name = car(b).name; ne3.vars.set(car(b), vv); });
            env = ne3; x = new Pair(S.begin, args.cdr); continue;
          }
          case S['let-values']: {
            var ne4 = new Env(env), self5 = this;
            listToArr(car(args)).forEach(function (b) { var vs = self5.eval(car(cdr(b)), env); var arr = vs instanceof Values ? vs.v : [vs]; var formals = car(b), k = 0; while (formals instanceof Pair) { ne4.vars.set(formals.car, arr[k++]); formals = formals.cdr; } if (formals instanceof Sym) ne4.vars.set(formals, arrToList(arr.slice(k))); });
            env = ne4; x = new Pair(S.begin, args.cdr); continue;
          }
          case S['define-values']: {
            var vs2 = this.eval(car(args.cdr), env), arr2 = vs2 instanceof Values ? vs2.v : [vs2], f2 = car(args), k2 = 0;
            while (f2 instanceof Pair) { env.vars.set(f2.car, arr2[k2++]); f2 = f2.cdr; }
            return UNSPEC;
          }
          case S.cond: {
            var cl = args, matched = false;
            while (cl !== NIL) {
              var c = car(cl), test;
              if (c.car === S.else) { matched = true; break; }
              test = this.eval(c.car, env);
              if (test !== false) {
                if (c.cdr === NIL) return test;
                if (c.cdr.car === S['=>']) { var f = this.eval(car(c.cdr.cdr), env); return this.trampoline(this.applyTail(f, [test])); }
                matched = true; break;
              }
              cl = cl.cdr;
            }
            if (!matched) return UNSPEC;
            x = new Pair(S.begin, c.cdr); continue;
          }
          case S.case: {
            var key = this.eval(car(args), env), cls = args.cdr, hit = null;
            while (cls !== NIL) {
              var cc = cls.car;
              if (cc.car === S.else || listToArr(cc.car).some(function (d) { return eqv(d, key); })) { hit = cc; break; }
              cls = cls.cdr;
            }
            if (!hit) return UNSPEC;
            if (hit.cdr.car === S['=>']) return this.trampoline(this.applyTail(this.eval(car(hit.cdr.cdr), env), [key]));
            x = new Pair(S.begin, hit.cdr); continue;
          }
          case S.and: {
            if (args === NIL) return true;
            while (args.cdr !== NIL) { if (this.eval(args.car, env) === false) return false; args = args.cdr; }
            x = args.car; continue;
          }
          case S.or: {
            if (args === NIL) return false;
            while (args.cdr !== NIL) { var ov = this.eval(args.car, env); if (ov !== false) return ov; args = args.cdr; }
            x = args.car; continue;
          }
          case S.when: case S.unless: {
            var t = this.eval(car(args), env) !== false;
            if (op === S.unless) t = !t;
            if (!t) return UNSPEC;
            x = new Pair(S.begin, args.cdr); continue;
          }
          case S.do: {
            var specs = listToArr(car(args)), endc = car(cdr(args)), body2 = cdr(args).cdr, de = new Env(env), self6 = this;
            specs.forEach(function (sp) { de.vars.set(car(sp), self6.eval(car(cdr(sp)), env)); });
            for (;;) {
              this.tick();
              if (this.eval(car(endc), de) !== false) { var res = UNSPEC, rest2 = endc.cdr; while (rest2 !== NIL) { res = this.eval(rest2.car, de); rest2 = rest2.cdr; } return res; }
              var bb = body2; while (bb !== NIL) { this.eval(bb.car, de); bb = bb.cdr; }
              var nde = new Env(env), newVals = specs.map(function (sp) { return cdr(cdr(sp)) !== NIL ? self6.eval(cdr(cdr(sp)).car, de) : de.vars.get(car(sp)); });
              specs.forEach(function (sp, k) { nde.vars.set(car(sp), newVals[k]); });
              de = nde;
            }
          }
          case S.delay: { var self7 = this, expr = car(args), denv = env, done = false, memo; return { promise: true, force: function () { if (!done) { memo = self7.eval(expr, denv); done = true; } return memo; } }; }
          case S['define-record-type']: return this.defRecord(args, env);
          case S.assert: { if (this.eval(car(args), env) === false) throw new SErr('failed assertion ' + show(car(args), true)); return UNSPEC; }
        }
      }
      // application
      var proc = this.eval(op, env);
      var argv = [];
      for (var a2 = args; a2 instanceof Pair; a2 = a2.cdr) argv.push(this.eval(a2.car, env));
      if (proc instanceof Proc) {
        env = this.bind(proc, argv);
        x = new Pair(S.begin, proc.body);
        if (++this.calls % 1 === 0) {}
        continue;
      }
      return this.apply(proc, argv);
    }
  };
  IP.calls = 0;
  IP.makeProc = function (params, body, env, name) {
    var ps = [], p = params;
    while (p instanceof Pair) { if (!(p.car instanceof Sym)) throw new SErr('invalid parameter ' + show(p.car, true)); ps.push(p.car); p = p.cdr; }
    if (body === NIL) throw new SErr('lambda needs a body');
    return new Proc(ps, p instanceof Sym ? p : null, body, env, name);
  };
  IP.bind = function (proc, argv) {
    var n = proc.params.length;
    if (argv.length < n || (!proc.rest && argv.length > n)) throw new SErr('incorrect number of arguments ' + argv.length + ' to #<procedure' + (proc.name ? ' ' + proc.name : '') + '> (it takes ' + n + (proc.rest ? ' or more' : '') + ')');
    var e = new Env(proc.env);
    for (var i = 0; i < n; i++) e.vars.set(proc.params[i], argv[i]);
    if (proc.rest) e.vars.set(proc.rest, arrToList(argv.slice(n)));
    return e;
  };
  IP.apply = function (proc, argv) {
    if (proc instanceof Proc) {
      if (++this.depth > 9000) { this.depth = 0; throw new SErr('Too much recursion (the stack is full). Does your recursion have a base case?'); }
      try { return this.eval(new Pair(S.begin, proc.body), this.bind(proc, argv)); } finally { this.depth--; }
    }
    if (proc instanceof Prim) {
      if (argv.length < proc.min || argv.length > proc.max) throw new SErr('incorrect number of arguments ' + argv.length + ' to #<procedure ' + proc.name + '>');
      return proc.fn(argv);
    }
    throw new SErr('attempt to apply non-procedure ' + show(proc, true));
  };
  IP.applyTail = function (proc, argv) { return this.apply(proc, argv); };
  IP.trampoline = function (r) { return r; };
  IP.qq = function (x, env, depth) {
    if (!(x instanceof Pair)) { if (Array.isArray(x)) return listToArr(this.qq(arrToList(x), env, depth)); return x; }
    if (x.car === S.unquote) { if (depth === 1) return this.eval(car(x.cdr), env); return list(S.unquote, this.qq(car(x.cdr), env, depth - 1)); }
    if (x.car === S.quasiquote) return list(S.quasiquote, this.qq(car(x.cdr), env, depth + 1));
    var out = [], p = x;
    while (p instanceof Pair) {
      var it = p.car;
      if (it instanceof Pair && it.car === S['unquote-splicing'] && depth === 1) { out = out.concat(listToArr(this.eval(car(it.cdr), env))); }
      else if (p.car === S.unquote) { return arrToList(out, this.eval(car(p.cdr), env)); }
      else out.push(this.qq(it, env, depth));
      p = p.cdr;
    }
    return arrToList(out, p === NIL ? NIL : this.qq(p, env, depth));
  };
  IP.defRecord = function (args, env) {
    var a = listToArr(args), tname = a[0], ctor = listToArr(a[1]), pred = a[2], fields = a.slice(3).map(function (f) { return listToArr(f); });
    var tn = (tname instanceof Pair ? tname.car : tname).name, fnames = fields.map(function (f) { return f[0]; });
    function Rec(vals) { this.rt = tn; this.vals = vals; }
    var cname = ctor[0], cfields = ctor.slice(1);
    env.vars.set(cname, new Prim(cname.name, function (argv) { var vals = {}; cfields.forEach(function (f, i) { vals[f.name] = argv[i]; }); return new Rec(vals); }, cfields.length, cfields.length));
    env.vars.set(pred, new Prim(pred.name, function (argv) { return argv[0] instanceof Rec; }, 1, 1));
    fields.forEach(function (f) {
      var fn = f[0].name;
      if (f[1]) env.vars.set(f[1], new Prim(f[1].name, function (argv) { if (!(argv[0] instanceof Rec)) throw new SErr(f[1].name + ': ' + show(argv[0], true) + ' is not of type ' + tn); return argv[0].vals[fn]; }, 1, 1));
      if (f[2]) env.vars.set(f[2], new Prim(f[2].name, function (argv) { argv[0].vals[fn] = argv[1]; return UNSPEC; }, 2, 2));
    });
    Rec.prototype.toString = function () { var self = this; return '#[' + tn + ' ' + fnames.map(function (f) { return show(self.vals[f.name], true); }).join(' ') + ']'; };
    void fnames;
    return UNSPEC;
  };

  /* ---------- equality ---------- */
  function eqv(a, b) {
    if (a === b) return true;
    if (typeof a === 'bigint' && typeof b === 'bigint') return a === b;
    if (typeof a === 'number' && typeof b === 'number') return a === b;
    if (a instanceof Rat && b instanceof Rat) return a.n === b.n && a.d === b.d;
    if (a instanceof Char && b instanceof Char) return a.c === b.c;
    if (a instanceof MStr && b instanceof MStr) return a.s === '' && b.s === '';
    return false;
  }
  function equal(a, b) {
    if (eqv(a, b)) return true;
    if (a instanceof Pair && b instanceof Pair) { while (a instanceof Pair && b instanceof Pair) { if (!equal(a.car, b.car)) return false; a = a.cdr; b = b.cdr; } return equal(a, b); }
    if (a instanceof MStr && b instanceof MStr) return a.s === b.s;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every(function (x, i) { return equal(x, b[i]); });
    return false;
  }

  /* ---------- built-ins ---------- */
  function installPrims(I) {
    var g = I.global;
    function def(name, min, max, fn) { g.vars.set(sym(name), new Prim(name, fn, min, max === undefined ? min : max)); }
    function str(x, who) { if (!(x instanceof MStr)) throw new SErr(who + ': ' + show(x, true) + ' is not a string'); return x.s; }
    function chr(x, who) { if (!(x instanceof Char)) throw new SErr(who + ': ' + show(x, true) + ' is not a character'); return x.c; }
    function proc(x, who) { if (!(x instanceof Proc) && !(x instanceof Prim)) throw new SErr(who + ': ' + show(x, true) + ' is not a procedure'); return x; }
    function lst(x, who) { return listToArr(x, who); }
    function num(x, who) { if (!isNum(x)) throw new SErr(who + ': ' + show(x, true) + ' is not a number'); return x; }
    def('+', 0, Infinity, function (a) { return a.reduce(function (s, x) { return arith('+', s, x); }, 0n); });
    def('*', 0, Infinity, function (a) { return a.reduce(function (s, x) { return arith('*', s, x); }, 1n); });
    def('-', 1, Infinity, function (a) { if (a.length === 1) return arith('-', 0n, a[0]); return a.slice(1).reduce(function (s, x) { return arith('-', s, x); }, a[0]); });
    def('/', 1, Infinity, function (a) { if (a.length === 1) return arith('/', 1n, a[0]); return a.slice(1).reduce(function (s, x) { return arith('/', s, x); }, a[0]); });
    [['=', function (c) { return c === 0; }], ['<', function (c) { return c < 0; }], ['>', function (c) { return c > 0; }], ['<=', function (c) { return c <= 0; }], ['>=', function (c) { return c >= 0; }]].forEach(function (p) {
      def(p[0], 1, Infinity, function (a) { for (var i = 0; i + 1 < a.length; i++) if (!p[1](cmp(a[i], a[i + 1], p[0]))) return false; if (a.length === 1) num(a[0], p[0]); return true; });
    });
    function intOp(name, f) { def(name, 2, 2, function (a) { var x = a[0], y = a[1]; var fl = typeof x === 'number' || typeof y === 'number'; var X = needInt(x, name), Y = needInt(y, name); if (Y === 0n) throw new SErr(name + ': undefined for 0'); var r = f(X, Y); return fl ? Number(r) : r; }); }
    intOp('quotient', function (x, y) { return x / y; });
    intOp('remainder', function (x, y) { return x % y; });
    intOp('modulo', function (x, y) { var r = x % y; if (r !== 0n && (r < 0n) !== (y < 0n)) r += y; return r; });
    g.vars.set(sym('truncate-quotient'), g.vars.get(sym('quotient')));
    g.vars.set(sym('truncate-remainder'), g.vars.get(sym('remainder')));
    g.vars.set(sym('floor-remainder'), g.vars.get(sym('modulo')));
    intOp('floor-quotient', function (x, y) { var q = x / y; if ((x % y !== 0n) && ((x < 0n) !== (y < 0n))) q -= 1n; return q; });
    def('abs', 1, 1, function (a) { var x = num(a[0], 'abs'); return cmp(x, 0n) < 0 ? arith('-', 0n, x) : x; });
    def('min', 1, Infinity, function (a) { var r = a.reduce(function (m, x) { return cmp(x, m, 'min') < 0 ? x : m; }); return a.some(function (x) { return typeof x === 'number'; }) ? toF(r) : r; });
    def('max', 1, Infinity, function (a) { var r = a.reduce(function (m, x) { return cmp(x, m, 'max') > 0 ? x : m; }); return a.some(function (x) { return typeof x === 'number'; }) ? toF(r) : r; });
    def('expt', 2, 2, function (a) { var b = num(a[0], 'expt'), e = num(a[1], 'expt'); if (typeof e === 'bigint' && e >= 0n && !(typeof b === 'number')) { if (b instanceof Rat) return mkRat(b.n ** e, b.d ** e); return b ** e; } if (typeof e === 'bigint' && e < 0n && typeof b === 'bigint') return mkRat(1n, b ** -e); return Math.pow(toF(b), toF(e)); });
    def('sqrt', 1, 1, function (a) { var x = num(a[0], 'sqrt'); if (typeof x === 'bigint' && x >= 0n) { var r = BigInt(Math.round(Math.sqrt(Number(x)))); if (r * r === x) return r; } return Math.sqrt(toF(x)); });
    def('exact-integer-sqrt', 1, 1, function (a) { var x = needInt(a[0]), r = BigInt(Math.floor(Math.sqrt(Number(x)))); return new Values([r, x - r * r]); });
    ['sin', 'cos', 'tan', 'asin', 'acos', 'exp'].forEach(function (f) { def(f, 1, 1, function (a) { return Math[f](toF(num(a[0], f))); }); });
    def('atan', 1, 2, function (a) { return a.length === 2 ? Math.atan2(toF(a[0]), toF(a[1])) : Math.atan(toF(a[0])); });
    def('log', 1, 2, function (a) { return a.length === 2 ? Math.log(toF(a[0])) / Math.log(toF(a[1])) : Math.log(toF(a[0])); });
    function rounder(name, f) { def(name, 1, 1, function (a) { var x = num(a[0], name); if (typeof x === 'bigint') return x; if (x instanceof Rat) return BigInt(f(Number(x.n) / Number(x.d))); return f(x); }); }
    rounder('floor', Math.floor); rounder('ceiling', Math.ceil); rounder('truncate', Math.trunc);
    rounder('round', function (v) { var r = Math.round(v); if (Math.abs(v % 1) === 0.5 && r % 2 !== 0) r -= 1; return r; });
    def('exact->inexact', 1, 1, function (a) { return toF(num(a[0], 'exact->inexact')); });
    g.vars.set(sym('inexact'), g.vars.get(sym('exact->inexact')));
    def('inexact->exact', 1, 1, function (a) { var x = num(a[0], 'exact'); if (typeof x !== 'number') return x; if (Number.isInteger(x)) return BigInt(x); var d = 1n, v = x; while (!Number.isInteger(v) && d < 1n << 60n) { v *= 2; d *= 2n; } return mkRat(BigInt(v), d); });
    g.vars.set(sym('exact'), g.vars.get(sym('inexact->exact')));
    def('number?', 1, 1, function (a) { return isNum(a[0]); });
    g.vars.set(sym('real?'), g.vars.get(sym('number?')));
    def('integer?', 1, 1, function (a) { return isInt(a[0]); });
    def('rational?', 1, 1, function (a) { return isNum(a[0]) && (typeof a[0] !== 'number' || isFinite(a[0])); });
    def('exact?', 1, 1, function (a) { return typeof num(a[0], 'exact?') !== 'number'; });
    def('inexact?', 1, 1, function (a) { return typeof num(a[0], 'inexact?') === 'number'; });
    def('exact-integer?', 1, 1, function (a) { return typeof a[0] === 'bigint'; });
    def('zero?', 1, 1, function (a) { return cmp(a[0], 0n, 'zero?') === 0; });
    def('positive?', 1, 1, function (a) { return cmp(a[0], 0n, 'positive?') > 0; });
    def('negative?', 1, 1, function (a) { return cmp(a[0], 0n, 'negative?') < 0; });
    def('even?', 1, 1, function (a) { return needInt(a[0], 'even?') % 2n === 0n; });
    def('odd?', 1, 1, function (a) { return needInt(a[0], 'odd?') % 2n !== 0n; });
    def('add1', 1, 1, function (a) { return arith('+', a[0], 1n); });
    def('sub1', 1, 1, function (a) { return arith('-', a[0], 1n); });
    g.vars.set(sym('1+'), g.vars.get(sym('add1')));
    g.vars.set(sym('1-'), g.vars.get(sym('sub1')));
    def('gcd', 0, Infinity, function (a) { return a.reduce(function (s, x) { return gcd(s, needInt(x, 'gcd')); }, 0n); });
    def('lcm', 0, Infinity, function (a) { return a.reduce(function (s, x) { x = needInt(x, 'lcm'); if (x === 0n || s === 0n) return 0n; var r = s * x / gcd(s, x); return r < 0n ? -r : r; }, 1n); });
    def('numerator', 1, 1, function (a) { return a[0] instanceof Rat ? a[0].n : a[0]; });
    def('denominator', 1, 1, function (a) { return a[0] instanceof Rat ? a[0].d : 1n; });
    def('number->string', 1, 2, function (a) { return new MStr(numStr(num(a[0], 'number->string'), a[1] ? Number(a[1]) : 10)); });
    def('string->number', 1, 2, function (a) { var s = str(a[0], 'string->number').trim(); if (a[1]) { var r = parseInt(s, Number(a[1])); return isNaN(r) ? false : BigInt(r); } try { var v = read(s); return v.length === 1 && isNum(v[0]) ? v[0] : false; } catch (e) { return false; } });
    def('random', 1, 1, function (a) { var x = a[0]; if (typeof x === 'number') return Math.random() * x; return BigInt(Math.floor(Math.random() * Number(x))); });
    // booleans and equality
    def('not', 1, 1, function (a) { return a[0] === false; });
    def('boolean?', 1, 1, function (a) { return typeof a[0] === 'boolean'; });
    def('eq?', 2, 2, function (a) { return a[0] === a[1] || (typeof a[0] === 'bigint' && a[0] === a[1]) || (a[0] instanceof Char && a[1] instanceof Char && a[0].c === a[1].c) || (a[0] instanceof MStr && a[1] instanceof MStr && a[0].s === '' && a[1].s === ''); });
    def('eqv?', 2, 2, function (a) { return eqv(a[0], a[1]); });
    def('equal?', 2, 2, function (a) { return equal(a[0], a[1]); });
    // pairs and lists
    def('cons', 2, 2, function (a) { return new Pair(a[0], a[1]); });
    def('car', 1, 1, function (a) { return car(a[0], 'car'); });
    def('cdr', 1, 1, function (a) { return cdr(a[0], 'cdr'); });
    ['caar', 'cadr', 'cdar', 'cddr', 'caddr', 'cdddr', 'cadddr', 'caadr', 'cddar', 'cdadr'].forEach(function (nm) {
      var ops = nm.slice(1, -1).split('').reverse();
      def(nm, 1, 1, function (a) { var x = a[0]; ops.forEach(function (o) { x = o === 'a' ? car(x, nm) : cdr(x, nm); }); return x; });
    });
    def('set-car!', 2, 2, function (a) { if (!(a[0] instanceof Pair)) throw new SErr('set-car!: not a pair'); a[0].car = a[1]; return UNSPEC; });
    def('set-cdr!', 2, 2, function (a) { if (!(a[0] instanceof Pair)) throw new SErr('set-cdr!: not a pair'); a[0].cdr = a[1]; return UNSPEC; });
    def('list', 0, Infinity, function (a) { return arrToList(a); });
    def('cons*', 1, Infinity, function (a) { return arrToList(a.slice(0, -1), a[a.length - 1]); });
    g.vars.set(sym('list*'), g.vars.get(sym('cons*')));
    def('make-list', 1, 2, function (a) { var n = idx(a[0], 'make-list'), r = []; for (var i = 0; i < n; i++) r.push(a.length > 1 ? a[1] : false); return arrToList(r); });
    def('length', 1, 1, function (a) { return BigInt(lst(a[0], 'length').length); });
    def('append', 0, Infinity, function (a) { if (!a.length) return NIL; var r = a[a.length - 1]; for (var i = a.length - 2; i >= 0; i--) r = arrToList(lst(a[i], 'append'), r); return r; });
    def('reverse', 1, 1, function (a) { return arrToList(lst(a[0], 'reverse').reverse()); });
    def('list-ref', 2, 2, function (a) { var arr = lst(a[0], 'list-ref'), k = idx(a[1], 'list-ref'); if (k < 0 || k >= arr.length) throw new SErr('list-ref: index ' + k + ' is out of range for list ' + show(a[0], true)); return arr[k]; });
    def('list-tail', 2, 2, function (a) { var x = a[0]; for (var k = idx(a[1]); k > 0; k--) x = cdr(x, 'list-tail'); return x; });
    def('list-head', 2, 2, function (a) { return arrToList(lst(a[0]).slice(0, idx(a[1]))); });
    def('last-pair', 1, 1, function (a) { var x = a[0]; while (x.cdr instanceof Pair) x = x.cdr; return x; });
    def('list-copy', 1, 1, function (a) { return arrToList(lst(a[0])); });
    def('null?', 1, 1, function (a) { return a[0] === NIL; });
    def('pair?', 1, 1, function (a) { return a[0] instanceof Pair; });
    def('list?', 1, 1, function (a) { var x = a[0]; while (x instanceof Pair) x = x.cdr; return x === NIL; });
    def('symbol?', 1, 1, function (a) { return a[0] instanceof Sym; });
    def('string?', 1, 1, function (a) { return a[0] instanceof MStr; });
    def('char?', 1, 1, function (a) { return a[0] instanceof Char; });
    def('vector?', 1, 1, function (a) { return Array.isArray(a[0]); });
    def('procedure?', 1, 1, function (a) { return a[0] instanceof Proc || a[0] instanceof Prim; });
    function memGen(name, eq) { def(name, 2, 3, function (a) { var x = a[1]; while (x instanceof Pair) { if (a[2] ? I.apply(a[2], [a[0], x.car]) !== false : eq(a[0], x.car)) return x; x = x.cdr; } return false; }); }
    memGen('memq', eqv); memGen('memv', eqv); memGen('member', equal);
    function assGen(name, eq) { def(name, 2, 3, function (a) { var x = a[1]; while (x instanceof Pair) { var p = x.car; if (!(p instanceof Pair)) throw new SErr(name + ': ' + show(a[1], true) + ' is not a list of pairs'); if (a[2] ? I.apply(a[2], [a[0], p.car]) !== false : eq(a[0], p.car)) return p; x = x.cdr; } return false; }); }
    assGen('assq', eqv); assGen('assv', eqv); assGen('assoc', equal);
    def('map', 2, Infinity, function (a) { var f = proc(a[0], 'map'), ls = a.slice(1).map(function (l) { return lst(l, 'map'); }), n = Math.min.apply(null, ls.map(function (l) { return l.length; })), r = []; for (var i = 0; i < n; i++) r.push(I.apply(f, ls.map(function (l) { return l[i]; }))); return arrToList(r); });
    def('for-each', 2, Infinity, function (a) { var f = proc(a[0], 'for-each'), ls = a.slice(1).map(function (l) { return lst(l, 'for-each'); }), n = Math.min.apply(null, ls.map(function (l) { return l.length; })); for (var i = 0; i < n; i++) I.apply(f, ls.map(function (l) { return l[i]; })); return UNSPEC; });
    def('vector-map', 2, 2, function (a) { return a[1].map(function (x) { return I.apply(a[0], [x]); }); });
    def('vector-for-each', 2, 2, function (a) { a[1].forEach(function (x) { I.apply(a[0], [x]); }); return UNSPEC; });
    def('filter', 2, 2, function (a) { return arrToList(lst(a[1], 'filter').filter(function (x) { return I.apply(proc(a[0], 'filter'), [x]) !== false; })); });
    def('remove', 2, 2, function (a) { return arrToList(lst(a[1], 'remove').filter(function (x) { return I.apply(a[0], [x]) === false; })); });
    def('partition', 2, 2, function (a) { var y = [], n = []; lst(a[1]).forEach(function (x) { (I.apply(a[0], [x]) !== false ? y : n).push(x); }); return new Values([arrToList(y), arrToList(n)]); });
    def('fold-left', 3, Infinity, function (a) { var acc = a[1], ls = a.slice(2).map(function (l) { return lst(l, 'fold-left'); }); for (var i = 0; i < ls[0].length; i++) acc = I.apply(a[0], [acc].concat(ls.map(function (l) { return l[i]; }))); return acc; });
    def('fold-right', 3, Infinity, function (a) { var acc = a[1], ls = a.slice(2).map(function (l) { return lst(l, 'fold-right'); }); for (var i = ls[0].length - 1; i >= 0; i--) acc = I.apply(a[0], ls.map(function (l) { return l[i]; }).concat([acc])); return acc; });
    def('fold', 3, 3, function (a) { var acc = a[1]; lst(a[2]).forEach(function (x) { acc = I.apply(a[0], [x, acc]); }); return acc; });
    def('reduce', 3, 3, function (a) { var arr = lst(a[2], 'reduce'); if (!arr.length) return a[1]; var acc = arr[0]; for (var i = 1; i < arr.length; i++) acc = I.apply(a[0], [arr[i], acc]); return acc; });
    def('apply', 2, Infinity, function (a) { var args = a.slice(1, -1).concat(lst(a[a.length - 1], 'apply')); return I.apply(proc(a[0], 'apply'), args); });
    def('iota', 1, 3, function (a) { var n = idx(a[0], 'iota'), st = a[1] !== undefined ? a[1] : 0n, step = a[2] !== undefined ? a[2] : 1n, r = []; for (var i = 0; i < n; i++) { r.push(st); st = arith('+', st, step); } return arrToList(r); });
    function sorter(name, listFirst) { def(name, 2, 2, function (a) { var l = listFirst ? a[0] : a[1], f = listFirst ? a[1] : a[0]; var isVec = Array.isArray(l), arr = isVec ? l.slice() : lst(l, name); arr = mergeSort(arr, function (x, y) { return I.apply(f, [x, y]) !== false; }); return isVec ? arr : arrToList(arr); }); }
    sorter('sort', false); sorter('list-sort', false); sorter('sort!', false);
    def('list-index', 2, 2, function (a) { var arr = lst(a[1]); for (var i = 0; i < arr.length; i++) if (I.apply(a[0], [arr[i]]) !== false) return BigInt(i); return false; });
    def('find', 2, 2, function (a) { var arr = lst(a[1]); for (var i = 0; i < arr.length; i++) if (I.apply(a[0], [arr[i]]) !== false) return arr[i]; return false; });
    def('count', 2, 2, function (a) { return BigInt(lst(a[1]).filter(function (x) { return I.apply(a[0], [x]) !== false; }).length); });
    def('any', 2, 2, function (a) { var arr = lst(a[1]); for (var i = 0; i < arr.length; i++) { var r = I.apply(a[0], [arr[i]]); if (r !== false) return r; } return false; });
    def('every', 2, 2, function (a) { var arr = lst(a[1]), r = true; for (var i = 0; i < arr.length; i++) { r = I.apply(a[0], [arr[i]]); if (r === false) return false; } return r; });
    def('delete', 2, 2, function (a) { return arrToList(lst(a[1]).filter(function (x) { return !equal(a[0], x); })); });
    def('remove-duplicates', 1, 1, function (a) { var out = []; lst(a[0]).forEach(function (x) { if (!out.some(function (y) { return equal(x, y); })) out.push(x); }); return arrToList(out); });
    def('last', 1, 1, function (a) { var arr = lst(a[0]); if (!arr.length) throw new SErr('last: list is empty'); return arr[arr.length - 1]; });
    // symbols, chars, strings
    def('symbol->string', 1, 1, function (a) { if (!(a[0] instanceof Sym)) throw new SErr('symbol->string: ' + show(a[0], true) + ' is not a symbol'); return new MStr(a[0].name); });
    def('string->symbol', 1, 1, function (a) { return sym(str(a[0], 'string->symbol')); });
    def('string-length', 1, 1, function (a) { return BigInt(str(a[0], 'string-length').length); });
    def('string-ref', 2, 2, function (a) { var s = str(a[0], 'string-ref'), k = idx(a[1], 'string-ref'); if (k < 0 || k >= s.length) throw new SErr('string-ref: ' + k + ' is not a valid index for ' + show(a[0], true)); return new Char(s[k]); });
    def('substring', 2, 3, function (a) { var s = str(a[0], 'substring'), st = idx(a[1]), en = a[2] === undefined ? s.length : idx(a[2]); if (st < 0 || en > s.length || st > en) throw new SErr('substring: ' + st + ' and ' + en + ' are not valid start/end indices for ' + show(a[0], true)); return new MStr(s.slice(st, en)); });
    def('string-append', 0, Infinity, function (a) { return new MStr(a.map(function (x) { return str(x, 'string-append'); }).join('')); });
    def('string', 0, Infinity, function (a) { return new MStr(a.map(function (x) { return chr(x, 'string'); }).join('')); });
    def('make-string', 1, 2, function (a) { return new MStr((a[1] ? a[1].c : ' ').repeat(idx(a[0]))); });
    def('string-copy', 1, 3, function (a) { var s = str(a[0], 'string-copy'); return new MStr(s.slice(a[1] ? idx(a[1]) : 0, a[2] ? idx(a[2]) : s.length)); });
    def('string-upcase', 1, 1, function (a) { return new MStr(str(a[0], 'string-upcase').toUpperCase()); });
    def('string-downcase', 1, 1, function (a) { return new MStr(str(a[0], 'string-downcase').toLowerCase()); });
    def('string->list', 1, 1, function (a) { return arrToList(str(a[0], 'string->list').split('').map(function (c) { return new Char(c); })); });
    def('list->string', 1, 1, function (a) { return new MStr(lst(a[0], 'list->string').map(function (c) { return chr(c, 'list->string'); }).join('')); });
    def('string-split', 2, 2, function (a) { var s = str(a[0]), d = a[1] instanceof Char ? a[1].c : str(a[1]); return arrToList(s.split(d).map(function (x) { return new MStr(x); })); });
    def('string-join', 1, 2, function (a) { return new MStr(lst(a[0]).map(function (x) { return str(x, 'string-join'); }).join(a[1] ? str(a[1]) : ' ')); });
    def('string-contains', 2, 2, function (a) { var k = str(a[0]).indexOf(str(a[1])); return k < 0 ? false : BigInt(k); });
    def('string-index', 2, 2, function (a) { var s = str(a[0]), c = a[1]; for (var i = 0; i < s.length; i++) if (c instanceof Char ? s[i] === c.c : I.apply(c, [new Char(s[i])]) !== false) return BigInt(i); return false; });
    def('string-reverse', 1, 1, function (a) { return new MStr(str(a[0]).split('').reverse().join('')); });
    def('string-null?', 1, 1, function (a) { return str(a[0]) === ''; });
    def('string-trim', 1, 1, function (a) { return new MStr(str(a[0]).trim()); });
    def('string-for-each', 2, 2, function (a) { str(a[1]).split('').forEach(function (c) { I.apply(a[0], [new Char(c)]); }); return UNSPEC; });
    def('string-map', 2, 2, function (a) { return new MStr(str(a[1]).split('').map(function (c) { return chr(I.apply(a[0], [new Char(c)]), 'string-map'); }).join('')); });
    [['string=?', function (x, y) { return x === y; }], ['string<?', function (x, y) { return x < y; }], ['string>?', function (x, y) { return x > y; }], ['string<=?', function (x, y) { return x <= y; }], ['string>=?', function (x, y) { return x >= y; }], ['string-ci=?', function (x, y) { return x.toLowerCase() === y.toLowerCase(); }]].forEach(function (p) {
      def(p[0], 1, Infinity, function (a) { for (var i = 0; i + 1 < a.length; i++) if (!p[1](str(a[i], p[0]), str(a[i + 1], p[0]))) return false; return true; });
    });
    [['char=?', function (x, y) { return x === y; }], ['char<?', function (x, y) { return x < y; }], ['char>?', function (x, y) { return x > y; }], ['char<=?', function (x, y) { return x <= y; }], ['char>=?', function (x, y) { return x >= y; }], ['char-ci=?', function (x, y) { return x.toLowerCase() === y.toLowerCase(); }]].forEach(function (p) {
      def(p[0], 1, Infinity, function (a) { for (var i = 0; i + 1 < a.length; i++) if (!p[1](chr(a[i], p[0]), chr(a[i + 1], p[0]))) return false; return true; });
    });
    def('char-upcase', 1, 1, function (a) { return new Char(chr(a[0], 'char-upcase').toUpperCase()); });
    def('char-downcase', 1, 1, function (a) { return new Char(chr(a[0], 'char-downcase').toLowerCase()); });
    def('char-alphabetic?', 1, 1, function (a) { return /[A-Za-z]/.test(chr(a[0], 'char-alphabetic?')); });
    def('char-numeric?', 1, 1, function (a) { return /[0-9]/.test(chr(a[0], 'char-numeric?')); });
    def('char-whitespace?', 1, 1, function (a) { return /\s/.test(chr(a[0], 'char-whitespace?')); });
    def('char-upper-case?', 1, 1, function (a) { var c = chr(a[0]); return c !== c.toLowerCase(); });
    def('char-lower-case?', 1, 1, function (a) { var c = chr(a[0]); return c !== c.toUpperCase(); });
    def('char->integer', 1, 1, function (a) { return BigInt(chr(a[0], 'char->integer').charCodeAt(0)); });
    def('integer->char', 1, 1, function (a) { return new Char(String.fromCharCode(idx(a[0], 'integer->char'))); });
    def('digit-value', 1, 1, function (a) { var c = chr(a[0]); return /[0-9]/.test(c) ? BigInt(c) : false; });
    // vectors
    def('vector', 0, Infinity, function (a) { return a.slice(); });
    def('make-vector', 1, 2, function (a) { var n = idx(a[0], 'make-vector'), r = []; for (var i = 0; i < n; i++) r.push(a.length > 1 ? a[1] : 0n); return r; });
    function vec(x, who) { if (!Array.isArray(x)) throw new SErr(who + ': ' + show(x, true) + ' is not a vector'); return x; }
    def('vector-ref', 2, 2, function (a) { var v = vec(a[0], 'vector-ref'), k = idx(a[1], 'vector-ref'); if (k < 0 || k >= v.length) throw new SErr('vector-ref: ' + k + ' is not a valid index for ' + show(v, true)); return v[k]; });
    def('vector-set!', 3, 3, function (a) { var v = vec(a[0], 'vector-set!'), k = idx(a[1], 'vector-set!'); if (k < 0 || k >= v.length) throw new SErr('vector-set!: ' + k + ' is not a valid index for ' + show(v, true)); v[k] = a[2]; return UNSPEC; });
    def('vector-length', 1, 1, function (a) { return BigInt(vec(a[0], 'vector-length').length); });
    def('vector->list', 1, 1, function (a) { return arrToList(vec(a[0], 'vector->list')); });
    def('list->vector', 1, 1, function (a) { return lst(a[0], 'list->vector'); });
    def('vector-fill!', 2, 2, function (a) { vec(a[0]).fill(a[1]); return UNSPEC; });
    def('vector-copy', 1, 1, function (a) { return vec(a[0]).slice(); });
    // hashtables (Chez / R6RS style)
    def('make-hashtable', 0, 2, function () { return new Map(); });
    g.vars.set(sym('make-equal-hashtable'), g.vars.get(sym('make-hashtable')));
    g.vars.set(sym('make-eqv-hashtable'), g.vars.get(sym('make-hashtable')));
    g.vars.set(sym('make-hash-table'), g.vars.get(sym('make-hashtable')));
    function hkey(k) { return k instanceof Sym ? 's:' + k.name : k instanceof MStr ? 'S:' + k.s : typeof k === 'bigint' ? 'i:' + k : isNum(k) ? 'n:' + numStr(k) : k instanceof Char ? 'c:' + k.c : 'o:' + show(k, true); }
    def('hashtable-set!', 3, 3, function (a) { a[0].set(hkey(a[1]), [a[1], a[2]]); return UNSPEC; });
    def('hashtable-ref', 3, 3, function (a) { var e = a[0].get(hkey(a[1])); return e ? e[1] : a[2]; });
    def('hashtable-contains?', 2, 2, function (a) { return a[0].has(hkey(a[1])); });
    def('hashtable-delete!', 2, 2, function (a) { a[0].delete(hkey(a[1])); return UNSPEC; });
    def('hashtable-count', 1, 1, function (a) { return BigInt(a[0].size); });
    def('hashtable-keys', 1, 1, function (a) { return Array.from(a[0].values()).map(function (e) { return e[0]; }); });
    def('hashtable-update!', 4, 4, function (a) { var e = a[0].get(hkey(a[1])); a[0].set(hkey(a[1]), [a[1], I.apply(a[2], [e ? e[1] : a[3]])]); return UNSPEC; });
    // output / input
    def('display', 1, 2, function (a) { I.out += show(a[0], false); return UNSPEC; });
    def('write', 1, 2, function (a) { I.out += show(a[0], true); return UNSPEC; });
    def('newline', 0, 1, function () { I.out += '\n'; return UNSPEC; });
    def('write-string', 1, 2, function (a) { I.out += str(a[0], 'write-string'); return UNSPEC; });
    def('write-char', 1, 2, function (a) { I.out += chr(a[0], 'write-char'); return UNSPEC; });
    def('displayln', 1, 1, function (a) { I.out += show(a[0], false) + '\n'; return UNSPEC; });
    def('printf', 1, Infinity, function (a) { I.out += fmt(str(a[0], 'printf'), a.slice(1)); return UNSPEC; });
    def('format', 1, Infinity, function (a) { var dest = a[0], rest = a.slice(1); if (dest === true || dest === false) { var s = fmt(str(rest[0], 'format'), rest.slice(1)); if (dest === true) { I.out += s; return UNSPEC; } return new MStr(s); } return new MStr(fmt(str(dest, 'format'), rest)); });
    function fmt(f, args) {
      var k = 0;
      return f.replace(/~([aswdnv%~])/gi, function (m, c) {
        c = c.toLowerCase();
        if (c === 'n' || c === '%') return '\n';
        if (c === '~') return '~';
        if (k >= args.length) throw new SErr('format: not enough arguments for ' + JSON.stringify(f));
        var v = args[k++];
        return c === 's' || c === 'v' || c === 'w' ? show(v, true) : show(v, false);
      });
    }
    def('read-line', 0, 1, function () { if (I.ip >= I.input.length) return { eof: true }; var e = I.input.indexOf('\n', I.ip); var line = e < 0 ? I.input.slice(I.ip) : I.input.slice(I.ip, e); I.ip = e < 0 ? I.input.length : e + 1; return new MStr(line.replace(/\r$/, '')); });
    def('read', 0, 1, function () {
      var rest = I.input.slice(I.ip), m = /^\s*/.exec(rest), start = m[0].length;
      if (start >= rest.length) return { eof: true };
      // read one datum
      var j = start, depth = 0;
      if (rest[j] === '"') { j++; while (j < rest.length && rest[j] !== '"') { if (rest[j] === '\\') j++; j++; } j++; }
      else if (rest[j] === '(' || rest[j] === '[') { for (; j < rest.length; j++) { if (rest[j] === '(' || rest[j] === '[') depth++; else if (rest[j] === ')' || rest[j] === ']') { depth--; if (!depth) { j++; break; } } } }
      else { while (j < rest.length && !/[\s()]/.test(rest[j])) j++; }
      I.ip += j;
      return read(rest.slice(start, j))[0];
    });
    def('eof-object?', 1, 1, function (a) { return !!(a[0] && a[0].eof); });
    def('eof-object', 0, 0, function () { return { eof: true }; });
    def('error', 0, Infinity, function (a) { var parts = a.map(function (x, i) { return i === 0 && x instanceof MStr ? x.s : show(x, true); }); if (a[0] instanceof Sym) parts = [a[0].name + ':'].concat(parts.slice(1)); throw new SErr(parts.join(' ')); });
    def('exit', 0, 1, function () { throw { exit: true }; });
    def('void', 0, Infinity, function () { return UNSPEC; });
    def('values', 0, Infinity, function (a) { return a.length === 1 ? a[0] : new Values(a); });
    def('call-with-values', 2, 2, function (a) { var v = I.apply(a[0], []); return I.apply(a[1], v instanceof Values ? v.v : [v]); });
    def('force', 1, 1, function (a) { return a[0] && a[0].promise ? a[0].force() : a[0]; });
    def('call-with-current-continuation', 1, 1, function (a) {
      var tag = {};
      var k = new Prim('continuation', function (argv) { throw { cont: tag, v: argv.length === 1 ? argv[0] : new Values(argv) }; }, 0, Infinity);
      try { return I.apply(a[0], [k]); } catch (e) { if (e && e.cont === tag) return e.v; throw e; }
    });
    g.vars.set(sym('call/cc'), g.vars.get(sym('call-with-current-continuation')));
    def('assertion-violation', 2, Infinity, function (a) { throw new SErr(show(a[0]) + ': ' + show(a[1])); });
  }
  function mergeSort(a, less) {
    if (a.length < 2) return a;
    var m = a.length >> 1, l = mergeSort(a.slice(0, m), less), r = mergeSort(a.slice(m), less), out = [], i = 0, j = 0;
    while (i < l.length && j < r.length) { if (less(r[j], l[i])) out.push(r[j++]); else out.push(l[i++]); }
    return out.concat(l.slice(i), r.slice(j));
  }

  function run(code, stdin) {
    var I;
    try {
      I = new Interp(stdin);
      var forms = read(code);
      for (var i = 0; i < forms.length; i++) I.eval(forms[i], I.global);
      return { out: I.out, err: '' };
    } catch (e) {
      var out = I ? I.out : '';
      if (e && e.exit) return { out: out, err: '' };
      if (e instanceof SErr) return { out: out, err: /^Time limit/.test(e.message) ? e.message : 'Exception: ' + e.message };
      if (e && e.cont) return { out: out, err: 'Exception: continuation used outside its call/cc' };
      if (e instanceof RangeError) return { out: out, err: 'Exception: too much recursion (the stack is full). Does your recursion have a base case?' };
      return { out: out, err: 'Exception: ' + (e && e.message || e) };
    }
  }
  G.Scheme = { run: run };
})();
