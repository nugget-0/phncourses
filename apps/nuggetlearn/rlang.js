/* Learning version of R for the lessons: a small R interpreter written in JavaScript.
   Vectors (with recycling and NA), named vectors, lists, data frames, matrices, factors-lite, if/for/while/repeat,
   functions (defaults, ..., closures), apply-family functions, lots of built-ins, R-style printing and errors.
   Reading input: readLines("stdin") or readline().
   RLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;

  function PErr(msg, line) { this.message = msg; this.line = line; }
  function RError(msg, call) { this.message = msg; this.call = call; }
  function Timeout() {}
  function BreakSig() {}
  function NextSig() {}
  function RetSig(v, env) { this.v = v; this.env = env; }
  function CondSig(cond) { this.cond = cond; }

  /* ---------- Values ---------- */
  function RV(type, v, names) { this.type = type; this.v = v; this.names = names || null; this.attrs = null; }
  var NULLV = new RV('NULL', []);
  function dbl(a, n) { return new RV('double', a, n); }
  function int(a, n) { return new RV('integer', a, n); }
  function chr(a, n) { return new RV('character', a, n); }
  function lgl(a, n) { return new RV('logical', a, n); }
  function list(a, n) { return new RV('list', a, n); }
  function RFun(params, body, env, src) { this.type = 'closure'; this.params = params; this.body = body; this.env = env; this.src = src; this.attrs = null; }
  function RBuiltin(name, fn, special) { this.type = 'builtin'; this.name = name; this.fn = fn; this.special = !!special; this.attrs = null; }
  function REnvV(env) { this.type = 'environment'; this.env = env; this.attrs = null; }
  var isFun = function (v) { return v instanceof RFun || v instanceof RBuiltin; };
  function getAttr(v, k) { return v && v.attrs ? v.attrs[k] : undefined; }
  function setAttr(v, k, x) { if (!v.attrs) v.attrs = {}; if (x === undefined || x === null) delete v.attrs[k]; else v.attrs[k] = x; return v; }
  function copyV(v) { if (!(v instanceof RV)) return v; var c = new RV(v.type, v.v.slice(), v.names ? v.names.slice() : null); if (v.attrs) { c.attrs = {}; for (var k in v.attrs) c.attrs[k] = Array.isArray(v.attrs[k]) ? v.attrs[k].slice() : v.attrs[k]; } return c; }
  function classOf(v) { var c = getAttr(v, 'class'); return c ? c : null; }
  function isDF(v) { var c = classOf(v); return !!c && c.indexOf('data.frame') >= 0; }
  function isFactor(v) { var c = classOf(v); return !!c && c.indexOf('factor') >= 0; }

  /* ---------- Lexer ---------- */
  var KW = { 'if': 1, 'else': 1, 'repeat': 1, 'while': 1, 'function': 1, 'for': 1, 'in': 1, 'next': 1, 'break': 1, 'TRUE': 1, 'FALSE': 1, 'NULL': 1, 'Inf': 1, 'NaN': 1, 'NA': 1, 'NA_integer_': 1, 'NA_real_': 1, 'NA_character_': 1 };
  var OPS = ['<<-', '->>', '%%', '|>', '<-', '->', '<=', '>=', '==', '!=', '&&', '||', ':::', '::', '[[', '**', '+', '-', '*', '/', '^', '<', '>', '!', '&', '|', '~', '?', ':', '=', '$', '@', '(', ')', '{', '}', '[', ']', ',', ';', '\\'];
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    function push(k, v, st) { toks.push({ k: k, v: v, line: line, pos: st, end: i }); }
    while (i < n) {
      var c = src[i], st = i;
      if (c === '\n') { i++; push('nl', '\n', st); line++; continue; }
      if (c === ' ' || c === '\t' || c === '\r' || c === '\f') { i++; continue; }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || ''))) {
        var m = /^(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)(L|i)?/.exec(src.slice(i));
        i += m[0].length;
        var val = /^0[xX]/.test(m[1]) ? parseInt(m[1], 16) : parseFloat(m[1]);
        push(m[4] === 'L' ? 'int' : 'num', val, st); continue;
      }
      if (/[A-Za-z.\u0080-\uffff]/.test(c)) {
        var j = i; while (j < n && /[\w.\u0080-\uffff]/.test(src[j])) j++;
        var w = src.slice(i, j); i = j;
        push(KW[w] ? 'kw' : 'id', w, st); continue;
      }
      if (c === '`') { var e = src.indexOf('`', i + 1); if (e < 0) throw new PErr('unexpected INCOMPLETE_STRING', line); push('id', src.slice(i + 1, e), st); i = e + 1; continue; }
      if (c === '"' || c === "'") {
        var q = c, s = '', l0 = line; i++;
        while (i < n && src[i] !== q) {
          var ch = src[i];
          if (ch === '\\') {
            var d = src[i + 1];
            var map = { n: '\n', t: '\t', r: '\r', '0': '\0', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'", '`': '`', ' ': ' ' };
            if (map[d] !== undefined) { s += map[d]; i += 2; continue; }
            if (d === 'u' || d === 'U') {
              var um = /^\{([0-9a-fA-F]+)\}|^([0-9a-fA-F]{1,8})/.exec(src.slice(i + 2));
              if (um) { s += String.fromCodePoint(parseInt(um[1] || um[2], 16)); i += 2 + um[0].length; continue; }
            }
            if (d === 'x') { var hm = /^[0-9a-fA-F]{1,2}/.exec(src.slice(i + 2)); if (hm) { s += String.fromCharCode(parseInt(hm[0], 16)); i += 2 + hm[0].length; continue; } }
            if (d === '\n') { s += '\n'; i += 2; line++; continue; }
            throw new PErr('\'\\' + d + '\' is an unrecognized escape in character string (in a string, write \\\\ for a backslash)', line);
          }
          if (ch === '\n') line++;
          s += ch; i++;
        }
        if (i >= n) throw new PErr('unexpected INCOMPLETE_STRING (a closing ' + q + ' is missing)', l0);
        i++;
        toks.push({ k: 'str', v: s, line: l0, pos: st, end: i }); continue;
      }
      if (c === '%') {
        var e2 = src.indexOf('%', i + 1);
        if (e2 < 0 || src.slice(i, e2).indexOf('\n') >= 0) throw new PErr('unexpected input (a % operator needs a closing %)', line);
        i = e2 + 1; push('op', src.slice(st, i), st); continue;
      }
      var op = null;
      for (var k = 0; k < OPS.length; k++) if (src.startsWith(OPS[k], i)) { op = OPS[k]; break; }
      if (!op) throw new PErr('unexpected input "' + c + '"', line);
      i += op.length;
      if (op === '**') op = '^';
      push('op', op, st);
    }
    toks.push({ k: 'eof', v: '', line: line, pos: n, end: n });
    return toks;
  }

  /* ---------- Parser ---------- */
  var BIN = {
    '?': [1, 'l'], '=': [2, 'r'], '<-': [3, 'r'], '<<-': [3, 'r'], '->': [4, 'l'], '->>': [4, 'l'], '~': [5, 'l'],
    '||': [6, 'l'], '|': [6, 'l'], '&&': [7, 'l'], '&': [7, 'l'],
    '==': [9, 'n'], '!=': [9, 'n'], '<': [9, 'n'], '>': [9, 'n'], '<=': [9, 'n'], '>=': [9, 'n'],
    '+': [10, 'l'], '-': [10, 'l'], '*': [11, 'l'], '/': [11, 'l'], '|>': [12, 'l'], ':': [13, 'l'], '^': [15, 'r']
  };
  function binInfo(t) {
    if (t.k !== 'op') return null;
    if (BIN[t.v]) return BIN[t.v];
    if (t.v[0] === '%' && t.v.length > 1) return [12, 'l'];
    return null;
  }
  function Parser(toks, src) { this.t = toks; this.p = 0; this.depth = []; this.src = src; }
  var PP = Parser.prototype;
  PP.inBraceOrTop = function () { return !this.depth.length || this.depth[this.depth.length - 1] === '{'; };
  PP.peek = function () {
    // newlines are skipped inside ( and [
    if (this.depth.length && this.depth[this.depth.length - 1] !== '{') while (this.t[this.p].k === 'nl') this.p++;
    return this.t[this.p];
  };
  PP.next = function () { var t = this.peek(); this.p++; return t; };
  PP.isOp = function (v) { var t = this.peek(); return t.k === 'op' && t.v === v; };
  PP.eat = function (v) { if (this.isOp(v)) { this.p++; return true; } return false; };
  PP.skipNl = function () { while (this.t[this.p].k === 'nl' || (this.t[this.p].k === 'op' && this.t[this.p].v === ';')) this.p++; };
  PP.skipOnlyNl = function () { while (this.t[this.p].k === 'nl') this.p++; };
  PP.desc = function (t) {
    if (t.k === 'eof') return 'end of input';
    if (t.k === 'nl') return 'end of line';
    if (t.k === 'num' || t.k === 'int') return 'numeric constant';
    if (t.k === 'str') return 'string constant';
    if (t.k === 'id') return 'symbol';
    if (t.k === 'kw') return t.v === 'else' ? "'else'" : t.v;
    return "'" + t.v + "'";
  };
  PP.fail = function (hint) {
    var t = this.peek();
    var msg = 'unexpected ' + this.desc(t);
    if (t.k === 'kw' && t.v === 'else') msg += " (at the top level, put 'else' on the same line as the closing } of the if)";
    else if (hint) msg += ' ' + hint;
    throw new PErr(msg, t.line);
  };
  PP.expect = function (v) { if (!this.eat(v)) this.fail(); };
  PP.program = function () {
    var list = [];
    this.skipNl();
    while (this.peek().k !== 'eof') {
      list.push(this.expr(0));
      var t = this.t[this.p];
      if (t.k === 'nl' || (t.k === 'op' && t.v === ';')) { this.skipNl(); continue; }
      if (t.k !== 'eof') this.fail();
    }
    return list;
  };
  PP.expr = function (minPrec) {
    var left = this.prefix();
    for (;;) {
      var t = this.peek();
      // postfix: call, index, $
      if (t.k === 'op' && (t.v === '(' || t.v === '[' || t.v === '[[' || t.v === '$' || t.v === '@')) {
        if (16 < minPrec) break;
        left = this.postfix(left);
        continue;
      }
      if (t.k === 'op' && (t.v === '::' || t.v === ':::')) { this.p++; var nmT = this.next(); left = { t: 'sym', name: nmT.v, line: nmT.line, pos: left.pos, end: nmT.end }; continue; }
      var bi = binInfo(t);
      if (!bi || bi[0] < minPrec) break;
      if (bi[0] === minPrec && bi[1] !== 'r') break;
      this.p++;
      this.skipOnlyNl();
      var rhs = this.expr(bi[1] === 'r' ? bi[0] : bi[0] + 1);
      var op = t.v;
      if (op === '->' || op === '->>') left = { t: 'assign', op: op === '->' ? '<-' : '<<-', target: rhs, value: left, line: t.line };
      else if (op === '<-' || op === '<<-' || op === '=') left = { t: 'assign', op: op === '=' ? '<-' : op, target: left, value: rhs, line: t.line };
      else if (op === '|>') {
        if (rhs.t !== 'call') throw new PErr('The pipe operator requires a function call as RHS', t.line);
        left = { t: 'call', fn: rhs.fn, args: [{ value: left }].concat(rhs.args), line: rhs.line, pos: left.pos, end: rhs.end };
      }
      else left = { t: 'bin', op: op, l: left, r: rhs, line: t.line, pos: left.pos, end: rhs.end };
      if (bi[1] === 'n') { var t2 = this.peek(), b2 = binInfo(t2); if (b2 && b2[0] === bi[0]) this.fail(); }
    }
    return left;
  };
  PP.prefix = function () {
    var t = this.next(), line = t.line;
    switch (t.k) {
      case 'num': return { t: 'num', v: t.v, pos: t.pos, end: t.end };
      case 'int': return { t: 'int', v: t.v, pos: t.pos, end: t.end };
      case 'str': return { t: 'str', v: t.v, pos: t.pos, end: t.end };
      case 'id': return { t: 'sym', name: t.v, line: line, pos: t.pos, end: t.end };
      case 'kw':
        switch (t.v) {
          case 'TRUE': return { t: 'const', v: lgl([true]) };
          case 'FALSE': return { t: 'const', v: lgl([false]) };
          case 'NULL': return { t: 'const', v: NULLV };
          case 'NA': return { t: 'const', v: lgl([null]) };
          case 'NA_integer_': return { t: 'const', v: int([null]) };
          case 'NA_real_': return { t: 'const', v: dbl([null]) };
          case 'NA_character_': return { t: 'const', v: chr([null]) };
          case 'Inf': return { t: 'const', v: dbl([Infinity]) };
          case 'NaN': return { t: 'const', v: dbl([NaN]) };
          case 'break': return { t: 'break', line: line };
          case 'next': return { t: 'next', line: line };
          case 'function': return this.funcDef(t);
          case 'if': {
            this.expect('(');
            this.depth.push('(');
            var c = this.expr(0);
            this.depth.pop();
            this.expect(')');
            this.skipOnlyNl();
            var a = this.expr(0), b = null;
            // else: on the same line, or (inside braces/parens) after new lines
            var save = this.p;
            if (this.depth.length) this.skipOnlyNl();
            if (this.t[this.p].k === 'kw' && this.t[this.p].v === 'else') { this.p++; this.skipOnlyNl(); b = this.expr(0); }
            else this.p = save;
            return { t: 'if', c: c, a: a, b: b, line: line };
          }
          case 'for': {
            this.expect('(');
            this.depth.push('(');
            var v = this.next(); if (v.k !== 'id') { this.p--; this.fail(); }
            var inn = this.next(); if (!(inn.k === 'kw' && inn.v === 'in')) { this.p--; this.fail("(a for loop looks like: for (i in 1:10))"); }
            var seq = this.expr(0);
            this.depth.pop();
            this.expect(')');
            this.skipOnlyNl();
            return { t: 'for', v: v.v, seq: seq, body: this.expr(0), line: line };
          }
          case 'while': {
            this.expect('('); this.depth.push('('); var wc = this.expr(0); this.depth.pop(); this.expect(')');
            this.skipOnlyNl();
            return { t: 'while', c: wc, body: this.expr(0), line: line };
          }
          case 'repeat': this.skipOnlyNl(); return { t: 'repeat', body: this.expr(0), line: line };
        }
        break;
      case 'op':
        switch (t.v) {
          case '(': {
            this.depth.push('(');
            var e = this.expr(0);
            this.depth.pop();
            this.expect(')');
            return { t: 'paren', e: e, pos: t.pos, end: this.t[this.p - 1].end };
          }
          case '{': {
            this.depth.push('{');
            var list = [];
            this.skipNl();
            while (!this.isOp('}')) {
              if (this.t[this.p].k === 'eof') { this.depth.pop(); throw new PErr('unexpected end of input (a closing } is missing)', t.line); }
              list.push(this.expr(0));
              var nt = this.t[this.p];
              if (nt.k === 'nl' || (nt.k === 'op' && nt.v === ';')) { this.skipNl(); continue; }
              if (!(nt.k === 'op' && nt.v === '}')) this.fail();
            }
            this.depth.pop();
            this.p++;
            return { t: 'block', list: list, line: line };
          }
          case '-': case '+': { var operand = this.expr(14); return { t: 'unary', op: t.v, e: operand, line: line, pos: t.pos, end: operand.end }; }
          case '!': { var o2 = this.expr(8); return { t: 'not', e: o2, line: line }; }
          case '~': { var f = this.expr(6); return { t: 'formula', e: f }; }
          case '\\': return this.funcDef(t);
        }
    }
    this.p--;
    this.fail();
  };
  PP.funcDef = function (t) {
    this.expect('(');
    this.depth.push('(');
    var params = [];
    while (!this.isOp(')')) {
      var nt = this.next();
      if (nt.k !== 'id') { this.p--; this.fail(); }
      var p = { name: nt.v, def: null };
      if (this.eat('=')) p.def = this.expr(3);
      params.push(p);
      if (!this.isOp(')')) this.expect(',');
    }
    this.depth.pop();
    this.expect(')');
    this.skipOnlyNl();
    var body = this.expr(2);
    return { t: 'function', params: params, body: body, pos: t.pos, end: this.t[this.p - 1].end, line: t.line };
  };
  PP.args = function (close) {
    var args = [];
    this.depth.push('(');
    for (;;) {
      var t = this.peek();
      if (t.k === 'op' && t.v === close) break;
      if (t.k === 'op' && t.v === ',') { this.p++; args.push({ empty: true }); continue; }
      var a = {};
      var t1 = this.t[this.p], t2 = this.t[this.p + 1];
      var j = this.p + 1; while (this.t[j].k === 'nl') j++;
      t2 = this.t[j];
      if ((t1.k === 'id' || t1.k === 'str' || (t1.k === 'kw' && (t1.v === 'NULL' || t1.v === 'NA'))) && t2.k === 'op' && t2.v === '=') {
        a.name = t1.v; this.p = j + 1;
        var t3 = this.peek();
        if (t3.k === 'op' && (t3.v === ',' || t3.v === close)) a.value = null;
        else a.value = this.expr(3);
      } else a.value = this.expr(3);
      args.push(a);
      if (this.isOp(',')) { this.p++; if (this.isOp(close)) args.push({ empty: true }); continue; }
      break;
    }
    this.depth.pop();
    return args;
  };
  PP.postfix = function (left) {
    var t = this.next();
    switch (t.v) {
      case '(': {
        var args = this.args(')');
        this.expect(')');
        return { t: 'call', fn: left, args: args, line: t.line, pos: left.pos, end: this.t[this.p - 1].end };
      }
      case '[': {
        var ia = this.args(']');
        this.expect(']');
        return { t: 'index', obj: left, args: ia, line: t.line, pos: left.pos, end: this.t[this.p - 1].end };
      }
      case '[[': {
        var da = this.args(']');
        this.expect(']');
        if (!this.isOp(']')) this.fail("(a [[ needs ]] to close it)");
        this.p++;
        return { t: 'index2', obj: left, args: da, line: t.line, pos: left.pos, end: this.t[this.p - 1].end };
      }
      case '$': case '@': {
        var nm = this.next();
        if (nm.k !== 'id' && nm.k !== 'str' && nm.k !== 'kw') { this.p--; this.fail(); }
        if (this.isOp('(') && false) return null;
        return { t: 'dollar', obj: left, name: nm.v, line: t.line, pos: left.pos, end: nm.end };
      }
    }
    this.p--; this.fail();
  };

  /* ---------- Number formatting ---------- */
  function sciParts(x, digits) {
    // returns { kp, nsig, neg } for |x| rounded to `digits` significant digits
    if (x === 0) return { kp: 0, nsig: 1, neg: false };
    var ax = Math.abs(x);
    var s = ax.toExponential(digits - 1); // d.ddddde+k
    var m = /^(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
    var mant = m[1] + (m[2] || ''), kp = parseInt(m[3], 10);
    mant = mant.replace(/0+$/, '');
    return { kp: kp, nsig: Math.max(1, mant.length), neg: x < 0 };
  }
  function formatReals(xs, digits, opts) {
    // R-style common formatting; xs: array of numbers/null. Returns strings (unpadded).
    digits = digits || 7;
    opts = opts || {};
    var fin = xs.filter(function (x) { return x !== null && isFinite(x); });
    if (!fin.length) return xs.map(specialStr);
    var neg = false, mxsl = 1, rgt = 0, mxe = 1, mxns = 1, minKp = Infinity, maxKp = -Infinity;
    fin.forEach(function (x) {
      var sp = sciParts(x, digits);
      if (sp.neg) neg = true;
      var left = sp.kp + 1;
      if (left < 1) left = 1;
      if (left > mxsl) mxsl = left;
      var r = Math.max(0, sp.nsig - sp.kp - 1);
      if (r > rgt) rgt = r;
      if (sp.nsig > mxns) mxns = sp.nsig;
      var ed = String(Math.abs(sp.kp)).length;
      if (ed > mxe) mxe = ed;
      minKp = Math.min(minKp, sp.kp); maxKp = Math.max(maxKp, sp.kp);
    });
    if (opts.nsmall && rgt < opts.nsmall) rgt = opts.nsmall;
    if (rgt > 15) rgt = 15;
    var fixedW = (neg ? 1 : 0) + mxsl + (rgt ? rgt + 1 : 0);
    var sciW = (neg ? 1 : 0) + (mxns > 1 ? mxns + 1 : mxns) + 2 + Math.max(2, mxe);
    var useSci = opts.sci === true || (opts.sci !== false && fixedW > sciW + (opts.scipen || 0));
    return xs.map(function (x) {
      if (x === null || !isFinite(x)) return specialStr(x);
      if (useSci) {
        var s = x.toExponential(mxns - 1), m = /^(-?[\d.]+)e([+-])(\d+)$/.exec(s);
        return m[1] + 'e' + m[2] + (m[3].length < 2 ? '0' : '') + m[3];
      }
      var r = roundHalfEven(x, rgt).toFixed(rgt);
      if (r === '-0' || /^-0\.0*$/.test(r)) r = r.slice(1);
      return r;
    });
  }
  function roundHalfEven(x, d) {
    var m = Math.pow(10, d), y = x * m, f = Math.floor(y), diff = y - f;
    var r;
    if (Math.abs(diff - 0.5) < 1e-9 * Math.max(1, Math.abs(y))) r = (f % 2 === 0) ? f : f + 1;
    else r = Math.round(y);
    return r / m;
  }
  function specialStr(x) { if (x === null) return 'NA'; if (x !== x) return 'NaN'; return x > 0 ? 'Inf' : '-Inf'; }
  function num2str(x, digits) { return formatReals([x], digits || 15)[0]; }

  /* ---------- Interpreter ---------- */
  function Env(parent) { this.vars = new Map(); this.parent = parent || null; }
  Env.prototype.get = function (name) { for (var e = this; e; e = e.parent) if (e.vars.has(name)) return e.vars.get(name); return undefined; };
  Env.prototype.has = function (name) { for (var e = this; e; e = e.parent) if (e.vars.has(name)) return true; return false; };
  Env.prototype.findEnv = function (name) { for (var e = this; e; e = e.parent) if (e.vars.has(name)) return e; return null; };

  function Interp(stdin, src) {
    this.out = '';
    var lines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    this.stdinLines = lines; this.stdinPos = 0;
    this.src = src;
    this.base = new Env(null);
    this.global = new Env(this.base);
    this.steps = 0; this.deadline = Date.now() + 6000; this.depth = 0;
    this.visible = true;
    this.warnings = [];
    this.callStack = [];
    this.line = 1;
    var self = this;
    Object.keys(BI).forEach(function (k) { self.base.vars.set(k, new RBuiltin(k, BI[k], false)); });
    Object.keys(SP).forEach(function (k) { self.base.vars.set(k, new RBuiltin(k, SP[k], true)); });
    this.base.vars.set('pi', dbl([Math.PI]));
    this.base.vars.set('T', lgl([true]));
    this.base.vars.set('F', lgl([false]));
    this.base.vars.set('LETTERS', chr('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')));
    this.base.vars.set('letters', chr('abcdefghijklmnopqrstuvwxyz'.split('')));
    this.base.vars.set('month.name', chr(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']));
    this.base.vars.set('month.abb', chr(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']));
    this.base.vars.set('.Machine', list([int([2147483647]), dbl([Number.EPSILON])], ['integer.max', 'double.eps']));
  }
  var IP = Interp.prototype;
  IP.tick = function () { if ((++this.steps & 4095) === 0 && Date.now() > this.deadline) throw new Timeout(); };
  IP.err = function (msg) { return new RError(msg, this.callStack.length ? this.callStack[this.callStack.length - 1] : null); };
  IP.warn = function (msg) {
    if (this.warnHandlers && this.warnHandlers.length) throw new CondSig(this.makeCond(msg, this.callStack.length ? this.callStack[this.callStack.length - 1] : null, 'warning'));
    this.warnings.push({ msg: msg, call: this.callStack.length ? this.callStack[this.callStack.length - 1] : null }); };
  IP.srcOf = function (n) { return n && n.pos !== undefined ? this.src.slice(n.pos, n.end) : ''; };

  /* Coercion */
  var RANK = { 'NULL': 0, logical: 1, integer: 2, double: 3, character: 4, list: 5 };
  IP.asDoubles = function (v, what) {
    if (v.type === 'double') return v.v;
    if (v.type === 'integer') return v.v;
    if (v.type === 'logical') return v.v.map(function (x) { return x === null ? null : x ? 1 : 0; });
    if (v.type === 'NULL') return [];
    if (v.type === 'character') {
      var self = this, bad = false;
      var r = v.v.map(function (s) { if (s === null) return null; var t = s.trim(); if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return parseFloat(t); if (/^[+-]?Inf$/.test(t)) return t[0] === '-' ? -Infinity : Infinity; if (t === 'NaN') return NaN; if (/^0[xX][0-9a-fA-F]+$/.test(t)) return parseInt(t, 16); if (t === 'NA') return null; bad = true; return null; });
      if (bad) self.warn('NAs introduced by coercion');
      return r;
    }
    if (v.type === 'list') { var self2 = this; return v.v.map(function (x) { if (x.type === 'list' || x.v.length !== 1) throw self2.err("'list' object cannot be coerced to type 'double'"); return self2.asDoubles(x)[0]; }); }
    throw this.err(what || "cannot coerce type '" + v.type + "' to vector of type 'double'");
  };
  IP.asChars = function (v) {
    if (v.type === 'character') return v.v;
    if (v.type === 'double') return v.v.map(function (x) { return x === null ? null : num2str(x, 15); });
    if (v.type === 'integer') return v.v.map(function (x) { return x === null ? null : String(x); });
    if (v.type === 'logical') return v.v.map(function (x) { return x === null ? null : x ? 'TRUE' : 'FALSE'; });
    if (v.type === 'NULL') return [];
    if (v.type === 'list') { var self = this; return v.v.map(function (x) { return x instanceof RV && x.v.length === 1 && x.type !== 'list' ? self.asChars(x)[0] : self.deparse(x); }); }
    if (isFun(v)) return [this.deparse(v)];
    throw this.err("cannot coerce type '" + v.type + "' to vector of type 'character'");
  };
  IP.asLogicals = function (v) {
    if (v.type === 'logical') return v.v;
    if (v.type === 'double' || v.type === 'integer') return v.v.map(function (x) { return x === null || x !== x ? null : x !== 0; });
    if (v.type === 'character') return v.v.map(function (s) { if (s === null) return null; if (/^(TRUE|true|T|True)$/.test(s)) return true; if (/^(FALSE|false|F|False)$/.test(s)) return false; return null; });
    if (v.type === 'NULL') return [];
    if (v.type === 'list') { var self = this; return v.v.map(function (x) { return self.asLogicals(x)[0]; }); }
    throw this.err("argument is not interpretable as logical");
  };
  IP.factorToChar = function (v) {
    if (!isFactor(v)) return v;
    var lv = getAttr(v, 'levels');
    var r = chr(v.v.map(function (i) { return i === null ? null : lv[i - 1]; }), v.names);
    return r;
  };
  IP.coerce = function (v, type) {
    if (isFactor(v)) v = this.factorToChar(v);
    if (v.type === type) return v;
    var out;
    switch (type) {
      case 'double': out = dbl(this.asDoubles(v)); break;
      case 'integer': out = int(this.asDoubles(v).map(function (x) { return x === null || x !== x ? null : Math.trunc(x); })); break;
      case 'character': out = chr(this.asChars(v)); break;
      case 'logical': out = lgl(this.asLogicals(v)); break;
      case 'list': out = list(v.v.map(function (x) { return new RV(v.type, [x]); })); break;
      default: throw this.err('cannot coerce to ' + type);
    }
    out.names = v.names ? v.names.slice() : null;
    if (getAttr(v, 'dim')) setAttr(out, 'dim', getAttr(v, 'dim'));
    return out;
  };
  IP.scalarNum = function (v, what) { var d = this.asDoubles(v); if (!d.length) throw this.err('argument of length 0' + (what ? ' in ' + what : '')); return d[0]; };
  IP.scalarStr = function (v) { var d = this.asChars(v); return d.length ? d[0] : null; };
  IP.truthy = function (v, what) {
    if (!(v instanceof RV) || v.type === 'NULL' || !v.v.length) throw this.err('argument is of length zero');
    if (v.type === 'list') throw this.err('argument is not interpretable as logical');
    if (v.v.length > 1) throw this.err('the condition has length > 1');
    var b = this.asLogicals(v)[0];
    if (b === null) throw this.err(v.type === 'character' ? 'argument is not interpretable as logical' : 'missing value where TRUE/FALSE needed');
    return b;
  };

  /* Evaluation */
  IP.evalList = function (list, env) { var v = NULLV; this.visible = true; for (var i = 0; i < list.length; i++) v = this.eval(list[i], env); return v; };
  IP.eval = function (n, env) {
    this.visible = true;
    switch (n.t) {
      case 'num': return dbl([n.v]);
      case 'int': return int([n.v]);
      case 'str': return chr([n.v]);
      case 'const': return n.v;
      case 'sym': {
        if (n.name === '...') throw this.err("'...' used in an incorrect context");
        var v = env.get(n.name);
        if (v === undefined) throw this.err("object '" + n.name + "' not found");
        if (v && v.promise) { v = this.forcePromise(v); }
        if (v && v.missingArg) throw this.err('argument "' + n.name + '" is missing, with no default');
        return v;
      }
      case 'paren': { var pv = this.eval(n.e, env); this.visible = true; return pv; }
      case 'block': { if (!n.list.length) return NULLV; var bv = NULLV; for (var i = 0; i < n.list.length; i++) { if (n.list[i].line) this.line = n.list[i].line; bv = this.eval(n.list[i], env); } return bv; }
      case 'assign': { var av = this.eval(n.value, env); this.assign(n.target, av, env, n.op === '<<-'); this.visible = false; return av; }
      case 'bin': return this.binop(n, env);
      case 'unary': {
        var u = this.eval(n.e, env);
        if (n.op === '+') return u;
        if (u.type === 'character' || u.type === 'list') throw this.err('invalid argument to unary operator');
        var r = u.type === 'integer' || u.type === 'logical' ? int(this.asDoubles(u).map(function (x) { return x === null ? null : -x; }), u.names) : dbl(u.v.map(function (x) { return x === null ? null : -x; }), u.names);
        if (getAttr(u, 'dim')) setAttr(r, 'dim', getAttr(u, 'dim'));
        return r;
      }
      case 'not': {
        var nv = this.eval(n.e, env);
        if (nv.type === 'character') throw this.err('invalid argument type');
        var res = lgl(this.asLogicals(nv).map(function (x) { return x === null ? null : !x; }), nv.names);
        if (getAttr(nv, 'dim')) setAttr(res, 'dim', getAttr(nv, 'dim'));
        return res;
      }
      case 'if': {
        var c = this.eval(n.c, env);
        if (this.truthy(c)) return this.eval(n.a, env);
        if (n.b) return this.eval(n.b, env);
        this.visible = false; return NULLV;
      }
      case 'for': {
        var seq = this.eval(n.seq, env);
        if (isFactor(seq)) seq = this.factorToChar(seq);
        var len = seq.type === 'NULL' ? 0 : (seq.v ? seq.v.length : 0);
        for (var k = 0; k < len; k++) {
          this.tick();
          var item = seq.type === 'list' ? seq.v[k] : new RV(seq.type, [seq.v[k]]);
          env.vars.set(n.v, item);
          try { this.eval(n.body, env); }
          catch (e) { if (e instanceof BreakSig) break; if (e instanceof NextSig) continue; throw e; }
        }
        this.visible = false; return NULLV;
      }
      case 'while': {
        while (this.truthy(this.eval(n.c, env))) {
          this.tick();
          try { this.eval(n.body, env); }
          catch (e) { if (e instanceof BreakSig) break; if (e instanceof NextSig) continue; throw e; }
        }
        this.visible = false; return NULLV;
      }
      case 'repeat': {
        for (;;) {
          this.tick();
          try { this.eval(n.body, env); }
          catch (e) { if (e instanceof BreakSig) break; if (e instanceof NextSig) continue; throw e; }
        }
        this.visible = false; return NULLV;
      }
      case 'break': throw new BreakSig();
      case 'next': throw new NextSig();
      case 'function': return new RFun(n.params, n.body, env, this.srcOf(n));
      case 'call': return this.evalCall(n, env);
      case 'index': return this.evalIndex(n, env);
      case 'index2': {
        var o = this.eval(n.obj, env);
        var ia = this.evalArgs(n.args, env);
        return this.index2(o, ia.map(function (a) { return a.value; }));
      }
      case 'dollar': {
        var dob = this.eval(n.obj, env);
        return this.dollar(dob, n.name);
      }
      case 'formula': return chr(['~' + this.srcOf(n.e)]);
    }
    throw this.err('cannot evaluate ' + n.t);
  };
  IP.forcePromise = function (p) {
    if (!p.forced) { p.forced = true; p.value = this.eval(p.node, p.env); }
    return p.value;
  };
  IP.dollar = function (o, name) {
    if (o.type === 'list') {
      if (!o.names) return NULLV;
      var i = o.names.indexOf(name);
      if (i < 0) { var cands = o.names.filter(function (k) { return k && k.startsWith(name); }); if (cands.length === 1) i = o.names.indexOf(cands[0]); }
      return i < 0 ? NULLV : o.v[i];
    }
    if (o instanceof REnvV) { var ev = o.env.vars.get(name); return ev === undefined ? NULLV : ev; }
    if (o.type === 'NULL') return NULLV;
    throw this.err('$ operator is invalid for atomic vectors');
  };
  IP.evalArgs = function (args, env) {
    var out = [];
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (a.empty) { out.push({ empty: true, value: null }); continue; }
      if (a.value && a.value.t === 'sym' && a.value.name === '...') {
        var dots = env.get('...');
        if (dots && dots.dots) dots.dots.forEach(function (d) { out.push({ name: d.name, value: d.value && d.value.promise ? null : d.value, promise: d.value && d.value.promise ? d.value : null }); });
        continue;
      }
      if (a.value === null) { out.push({ name: a.name, value: null, empty: true }); continue; }
      out.push({ name: a.name, value: this.eval(a.value, env) });
    }
    var self = this;
    out.forEach(function (x) { if (x.promise) { x.value = self.forcePromise(x.promise); delete x.promise; } });
    return out;
  };
  IP.lookupFun = function (name, env) {
    for (var e = env; e; e = e.parent) {
      if (e.vars.has(name)) {
        var v = e.vars.get(name);
        if (v && v.promise) v = this.forcePromise(v);
        if (isFun(v)) return v;
      }
    }
    return null;
  };
  IP.evalCall = function (n, env) {
    var fn, fname = null;
    if (n.fn.t === 'sym' || n.fn.t === 'str') {
      fname = n.fn.t === 'sym' ? n.fn.name : n.fn.v;
      fn = this.lookupFun(fname, env);
      if (!fn) throw this.err('could not find function "' + fname + '"');
    } else {
      fn = this.eval(n.fn, env);
      if (!isFun(fn)) throw this.err('attempt to apply non-function');
    }
    var callSrc = this.srcOf(n);
    this.line = n.line || this.line;
    if (fn instanceof RBuiltin && fn.special) {
      this.callStack.push(callSrc);
      try { return fn.fn.call(this, n.args, env, callSrc); } finally { this.callStack.pop(); }
    }
    var args = this.evalArgs(n.args, env);
    return this.apply(fn, args, env, callSrc);
  };
  IP.apply = function (fn, args, env, callSrc) {
    this.tick();
    if (fn instanceof RBuiltin) {
      if (fn.special) throw this.err('cannot call ' + fn.name + ' this way');
      this.callStack.push(callSrc || fn.name + '()');
      try { var r = fn.fn.call(this, args, env || this.global, callSrc); if (r === undefined) r = NULLV; return r; }
      finally { this.callStack.pop(); }
    }
    if (++this.depth > 1500) { this.depth = 0; throw this.err('evaluation nested too deeply: infinite recursion / options(expressions=)?'); }
    var fenv = new Env(fn.env);
    this.bindArgs(fn, args, fenv, callSrc);
    this.callStack.push(callSrc || 'FUN()');
    var savedLine = this.line;
    try {
      var v = this.eval(fn.body, fenv);
      return v;
    } catch (e) {
      if (e instanceof RetSig && e.env === fenv) { this.visible = e.visible !== false; return e.v; }
      if (e instanceof BreakSig || e instanceof NextSig) throw this.err('no loop for break/next, jumping to top level');
      throw e;
    } finally { this.depth--; this.callStack.pop(); this.line = savedLine; }
  };
  IP.bindArgs = function (fn, args, fenv, callSrc) {
    var params = fn.params, bound = {}, used = [];
    var hasDots = params.some(function (p) { return p.name === '...'; });
    var dotsIdx = -1; params.forEach(function (p, i) { if (p.name === '...') dotsIdx = i; });
    // 1. exact names
    args.forEach(function (a, i) {
      if (!a.name) return;
      for (var k = 0; k < params.length; k++) if (params[k].name === a.name && params[k].name !== '...') { if (bound[a.name]) throw this.err('formal argument "' + a.name + '" matched by multiple actual arguments'); bound[a.name] = a; used[i] = true; return; }
    }, this);
    // 2. partial names (only params before ...)
    var self = this;
    args.forEach(function (a, i) {
      if (!a.name || used[i]) return;
      var cands = params.filter(function (p, k) { return p.name !== '...' && !bound[p.name] && (dotsIdx < 0 || k < dotsIdx) && p.name.startsWith(a.name); });
      if (cands.length === 1) { bound[cands[0].name] = a; used[i] = true; }
    });
    // 3. positional
    var pi = 0;
    var dots = [];
    args.forEach(function (a, i) {
      if (used[i]) return;
      if (a.name) { if (hasDots) { dots.push(a); return; } throw self.err('unused argument (' + a.name + ' = ' + self.deparseShort(a.value) + ')'); }
      while (pi < params.length && (bound[params[pi].name] || params[pi].name === '...')) { if (params[pi].name === '...') break; pi++; }
      if (pi < params.length && params[pi].name !== '...') { bound[params[pi].name] = a; pi++; return; }
      if (hasDots) { dots.push(a); return; }
      throw self.err('unused argument (' + self.deparseShort(a.value) + ')');
    });
    params.forEach(function (p) {
      if (p.name === '...') { fenv.vars.set('...', { dots: dots.map(function (d) { return { name: d.name, value: d.value }; }) }); return; }
      var a = bound[p.name];
      if (a && !a.empty) fenv.vars.set(p.name, a.value);
      else if (p.def) fenv.vars.set(p.name, { promise: true, node: p.def, env: fenv, defaulted: true });
      else fenv.vars.set(p.name, { missingArg: true });
    });
  };
  IP.binop = function (n, env) {
    var op = n.op;
    if (op === '&&' || op === '||') {
      var l = this.eval(n.l, env);
      if (l.v.length > 1) throw this.err("'length = " + l.v.length + "' in coercion to 'logical(1)'");
      var lb = l.v.length ? this.asLogicals(l)[0] : null;
      if (l.type === 'character') throw this.err("invalid 'x' type in 'x " + op + " y'");
      if (op === '&&' && lb === false) return lgl([false]);
      if (op === '||' && lb === true) return lgl([true]);
      var r = this.eval(n.r, env);
      if (r.v.length > 1) throw this.err("'length = " + r.v.length + "' in coercion to 'logical(1)'");
      var rb = r.v.length ? this.asLogicals(r)[0] : null;
      if (op === '&&') return lgl([lb === null ? (rb === false ? false : null) : rb]);
      return lgl([lb === null ? (rb === true ? true : null) : rb]);
    }
    var a = this.eval(n.l, env), b = this.eval(n.r, env);
    this.visible = true;
    return this.arith(op, a, b, env);
  };
  IP.arith = function (op, a, b, env) {
    var self = this;
    if (op[0] === '%' && op !== '%%' && op !== '%/%' && op !== '%in%' && op !== '%*%' && op !== '%o%') {
      var uf = this.lookupFun(op, env || this.global);
      if (!uf) throw this.err('could not find function "' + op + '"');
      return this.apply(uf, [{ value: a }, { value: b }], env, null);
    }
    if (op === '%in%') { var bs = this.asChars(this.factorToChar(b)), ac = this.asChars(this.factorToChar(a)); return lgl(ac.map(function (x) { return bs.indexOf(x) >= 0; })); }
    if (op === '%*%') return this.matmul(a, b);
    if (op === '%o%') return this.outer(a, b, null);
    if (op === ':') {
      if (!a.v.length || !b.v.length) throw this.err('argument of length 0');
      var from = this.scalarNum(a), to = this.scalarNum(b);
      if (from === null || to === null) throw this.err('NA/NaN argument');
      var out = [], isI = from === Math.floor(from) && Math.abs(from) < 2e9 && Math.abs(to) < 2e9;
      if (Math.abs(to - from) > 1e7) throw this.err('result would be too long a vector');
      if (from <= to) for (var x = from; x <= to + 1e-10; x++) out.push(x); else for (var y = from; y >= to - 1e-10; y--) out.push(y);
      return isI ? int(out) : dbl(out);
    }
    if (isFactor(a)) { if (op === '==' || op === '!=') a = this.factorToChar(a); else { this.warn("'" + op + "' not meaningful for factors"); return lgl(a.v.map(function () { return null; })); } }
    if (isFactor(b)) b = this.factorToChar(b);
    if (isDF(a) || isDF(b)) return this.dfArith(op, a, b);
    if (a.type === 'list' || b.type === 'list') {
      if (a.type === 'list' && a.v.every(function (x) { return x.v && x.v.length === 1; })) a = this.unlist(a);
      else if (b.type === 'list' && b.v.every(function (x) { return x.v && x.v.length === 1; })) b = this.unlist(b);
      else throw this.err('non-numeric argument to binary operator');
    }
    if (isFun(a) || isFun(b)) throw this.err('non-numeric argument to binary operator');
    var cmp = op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=';
    var logic = op === '&' || op === '|';
    var na = a.v.length, nb = b.v.length;
    var n = na === 0 || nb === 0 ? 0 : Math.max(na, nb);
    if (n && (n % na || n % nb)) this.warn('longer object length is not a multiple of shorter object length');
    var names = na === n && a.names ? a.names : (nb === n && b.names ? b.names : null);
    var dim = getAttr(a, 'dim') || getAttr(b, 'dim');
    var res;
    if (cmp) {
      if (a.type === 'character' || b.type === 'character') {
        var sa = this.asChars(a), sb = this.asChars(b), r1 = [];
        for (var i = 0; i < n; i++) { var x1 = sa[i % na], y1 = sb[i % nb]; r1.push(x1 === null || y1 === null ? null : cmpOp(op, strCollate(x1, y1))); }
        res = lgl(r1, names);
      } else {
        var da = this.asDoubles(a), db = this.asDoubles(b), r2 = [];
        for (var j = 0; j < n; j++) { var x2 = da[j % na], y2 = db[j % nb]; r2.push(x2 === null || y2 === null || x2 !== x2 || y2 !== y2 ? null : cmpOp(op, x2 < y2 ? -1 : x2 > y2 ? 1 : 0)); }
        res = lgl(r2, names);
      }
    } else if (logic) {
      if (a.type === 'character' || b.type === 'character') throw this.err("operations are possible only for numeric, logical or complex types");
      var la = this.asLogicals(a), lb = this.asLogicals(b), r3 = [];
      for (var k = 0; k < n; k++) {
        var p = la[k % na], q = lb[k % nb];
        if (op === '&') r3.push(p === false || q === false ? false : p === null || q === null ? null : true);
        else r3.push(p === true || q === true ? true : p === null || q === null ? null : false);
      }
      res = lgl(r3, names);
    } else {
      if (a.type === 'character' || b.type === 'character') throw this.err('non-numeric argument to binary operator');
      var A = this.asDoubles(a), B = this.asDoubles(b), r4 = [];
      var intRes = (a.type === 'integer' || a.type === 'logical') && (b.type === 'integer' || b.type === 'logical') && (op === '+' || op === '-' || op === '*' || op === '%%' || op === '%/%');
      for (var m = 0; m < n; m++) {
        var x = A[m % na], y = B[m % nb], z;
        if (x === null || y === null) { r4.push(null); continue; }
        switch (op) {
          case '+': z = x + y; break; case '-': z = x - y; break; case '*': z = x * y; break; case '/': z = x / y; break;
          case '^': z = x === 1 || y === 0 ? 1 : Math.pow(x, y); break;
          case '%%': if (y === 0) { z = intRes ? null : NaN; break; } z = x - y * Math.floor(x / y); if (!intRes) z = Number(z.toPrecision(15)); break;
          case '%/%': if (y === 0) { z = intRes ? null : (x === 0 ? NaN : x > 0 ? Infinity : -Infinity); break; } z = Math.floor(x / y); break;
          default: throw this.err('unknown operator ' + op);
        }
        r4.push(z);
      }
      res = intRes ? int(r4, names) : dbl(r4, names);
    }
    if (dim) setAttr(res, 'dim', dim.slice());
    if (getAttr(a, 'dimnames')) setAttr(res, 'dimnames', getAttr(a, 'dimnames'));
    return res;
  };
  function cmpOp(op, c) { switch (op) { case '==': return c === 0; case '!=': return c !== 0; case '<': return c < 0; case '>': return c > 0; case '<=': return c <= 0; case '>=': return c >= 0; } }
  function strCollate(a, b) {
    var la = a.toLowerCase(), lb = b.toLowerCase();
    if (la < lb) return -1; if (la > lb) return 1;
    return a < b ? 1 : a > b ? -1 : 0; // lowercase before uppercase, like R's locale sort
  }
  IP.dfArith = function (op, a, b) {
    var df = isDF(a) ? a : b, self = this;
    var cols = df.v.map(function (col) { return isDF(a) ? self.arith(op, col, b) : self.arith(op, a, col); });
    var r = list(cols, df.names.slice()); r.attrs = { class: ['data.frame'], rowNames: getAttr(df, 'rowNames').slice() };
    return r;
  };

  /* Indexing */
  IP.resolveIndex = function (idx, len, names, allowExtend) {
    // returns array of 0-based positions (may be >= len for extension), or null for NA
    if (!idx || idx.empty) { var all = []; for (var i = 0; i < len; i++) all.push(i); return all; }
    if (isFactor(idx)) idx = this.factorToChar(idx);
    if (idx.type === 'logical') {
      var out = [], n = Math.max(len, idx.v.length);
      if (!idx.v.length) return [];
      for (var j = 0; j < n; j++) { var b = idx.v[j % idx.v.length]; if (b === null) out.push(null); else if (b) out.push(j); }
      return out;
    }
    if (idx.type === 'character') {
      var self = this;
      return idx.v.map(function (nm) { var k = names ? names.indexOf(nm) : -1; return k < 0 ? (allowExtend ? { newName: nm } : null) : k; });
    }
    if (idx.type === 'double' || idx.type === 'integer') {
      var nums = idx.v.map(function (x) { return x === null ? null : Math.trunc(x); });
      var hasNeg = nums.some(function (x) { return x !== null && x < 0; }), hasPos = nums.some(function (x) { return x !== null && x > 0; });
      if (hasNeg && hasPos) throw this.err("can't mix positive and negative subscripts");
      if (hasNeg) { var ex = nums.map(function (x) { return -x - 1; }), r = []; for (var q = 0; q < len; q++) if (ex.indexOf(q) < 0) r.push(q); return r; }
      return nums.filter(function (x) { return x !== 0; }).map(function (x) { return x === null ? null : x - 1; });
    }
    if (idx.type === 'NULL') return [];
    throw this.err("invalid subscript type '" + idx.type + "'");
  };
  IP.subset = function (o, idx) {
    if (o.type === 'NULL') return NULLV;
    if (isFactor(o)) { var fr = this.subset(Object.assign(copyV(o), { type: 'integer', attrs: null }), idx); fr.attrs = { class: ['factor'], levels: getAttr(o, 'levels') }; return fr; }
    if (isFun(o)) throw this.err("object of type 'closure' is not subsettable");
    var pos = this.resolveIndex(idx, o.v.length, o.names, false);
    var self = this;
    var vals = pos.map(function (p) { return p === null || p >= o.v.length ? (o.type === 'list' ? NULLV : null) : o.v[p]; });
    var names = o.names ? pos.map(function (p) { return p === null || p >= o.v.length ? (o.type === 'list' ? '<NA>' : (idx && idx.type === 'character' ? '<NA>' : 'NA')) : o.names[p]; }) : null;
    if (names && idx && idx.type === 'character') names = names.map(function (n, i) { return n === '<NA>' && o.type !== 'list' ? '<NA>' : n; });
    void self;
    var r = new RV(o.type, vals, names);
    if (classOf(o) && classOf(o).indexOf('table') >= 0) r.attrs = { class: ['table'] };
    return r;
  };
  IP.index2 = function (o, idxs) {
    if (isDF(o) && idxs.length === 2) { var col = this.index2(o, [idxs[1]]); return this.index2(col, [idxs[0]]); }
    var idx = idxs[0];
    if (!idx) throw this.err('invalid subscript');
    if (o instanceof REnvV) { var ev = o.env.vars.get(this.scalarStr(idx)); return ev === undefined ? NULLV : ev; }
    if (o.type === 'NULL') return NULLV;
    if (idx.v.length !== 1) { if (o.type === 'list' && idx.v.length > 1) { var cur = o; for (var q = 0; q < idx.v.length; q++) cur = this.index2(cur, [new RV(idx.type, [idx.v[q]])]); return cur; } throw this.err('subscript out of bounds'); }
    var k;
    if (idx.type === 'character') { k = o.names ? o.names.indexOf(idx.v[0]) : -1; if (k < 0) { if (o.type === 'list') return NULLV; throw this.err('subscript out of bounds'); } }
    else { k = Math.trunc(this.scalarNum(idx)) - 1; if (k < 0 || k >= o.v.length) throw this.err('subscript out of bounds'); }
    if (o.type === 'list') return o.v[k];
    if (isFactor(o)) return this.factorToChar(this.subset(o, int([k + 1])));
    return new RV(o.type, [o.v[k]]);
  };
  IP.evalIndex = function (n, env) {
    var o = this.eval(n.obj, env);
    var args = this.evalArgs(n.args, env).filter(function (a) { return a.name !== 'drop' && a.name !== 'exact'; });
    var dropArg = this.evalArgs(n.args.filter(function (a) { return a.name === 'drop'; }), env);
    var drop = dropArg.length ? this.truthy(dropArg[0].value) : true;
    if (isDF(o)) return this.dfIndex(o, args, drop);
    var dim = getAttr(o, 'dim');
    if (dim && args.length === 2) return this.matIndex(o, args, drop);
    if (args.length > 1) throw this.err('incorrect number of dimensions');
    return this.subset(o, args.length && !args[0].empty ? args[0].value : null);
  };
  IP.matIndex = function (m, args, drop) {
    var dim = getAttr(m, 'dim'), nr = dim[0], nc = dim[1];
    var dn = getAttr(m, 'dimnames') || [null, null];
    var rows = this.resolveIndex(args[0].empty ? null : args[0].value, nr, dn[0], false);
    var cols = this.resolveIndex(args[1].empty ? null : args[1].value, nc, dn[1], false);
    rows.concat(cols).forEach(function (x) { if (x === null) return; });
    var self = this;
    rows.forEach(function (r) { if (r === null || r >= nr) throw self.err('subscript out of bounds'); });
    cols.forEach(function (c) { if (c === null || c >= nc) throw self.err('subscript out of bounds'); });
    var vals = [];
    cols.forEach(function (c) { rows.forEach(function (r) { vals.push(m.v[c * nr + r]); }); });
    var res = new RV(m.type, vals);
    if (drop && (rows.length === 1 || cols.length === 1)) {
      if (rows.length === 1 && dn[1]) res.names = cols.map(function (c) { return dn[1][c]; });
      else if (cols.length === 1 && dn[0]) res.names = rows.map(function (r) { return dn[0][r]; });
      return res;
    }
    setAttr(res, 'dim', [rows.length, cols.length]);
    if (dn[0] || dn[1]) setAttr(res, 'dimnames', [dn[0] ? rows.map(function (r) { return dn[0][r]; }) : null, dn[1] ? cols.map(function (c) { return dn[1][c]; }) : null]);
    return res;
  };
  IP.dfNrow = function (df) { var rn = getAttr(df, 'rowNames'); return rn ? rn.length : (df.v.length ? df.v[0].v.length : 0); };
  IP.makeDF = function (cols, names, rowNames) {
    var df = list(cols, names);
    var n = cols.length ? cols[0].v.length : 0;
    if (!rowNames) { rowNames = []; for (var i = 1; i <= n; i++) rowNames.push(String(i)); }
    df.attrs = { class: ['data.frame'], rowNames: rowNames };
    return df;
  };
  IP.dfIndex = function (df, args, drop) {
    var self = this, nrow = this.dfNrow(df), rn = getAttr(df, 'rowNames');
    if (args.length === 1) {
      // df["col"] or df[c(1,2)]  -> columns
      var ci = this.resolveIndex(args[0].empty ? null : args[0].value, df.v.length, df.names, false);
      if (args[0].value && args[0].value.type === 'logical' && getAttr(args[0].value, 'dim')) throw this.err('matrix subsetting of data frames is not supported here');
      ci.forEach(function (c) { if (c === null || c >= df.v.length) throw self.err('undefined columns selected'); });
      return this.makeDF(ci.map(function (c) { return df.v[c]; }), ci.map(function (c) { return df.names[c]; }), rn.slice());
    }
    var ri = this.resolveIndex(args[0].empty ? null : args[0].value, nrow, rn, false);
    var cols = this.resolveIndex(args[1].empty ? null : args[1].value, df.v.length, df.names, false);
    cols.forEach(function (c) { if (c === null || c >= df.v.length) throw self.err('undefined columns selected'); });
    var rIdx = int(ri.map(function (r) { return r === null ? null : r + 1; }));
    var newCols = cols.map(function (c) { var col = df.v[c]; var s = self.subset(col, rIdx); s.names = null; return s; });
    if (drop && cols.length === 1) return newCols[0];
    var newRn = ri.map(function (r) { return r === null ? 'NA' : rn[r]; });
    return this.makeDF(newCols, cols.map(function (c) { return df.names[c]; }), newRn);
  };

  /* Assignment */
  IP.assign = function (target, value, env, superAssign) {
    if (target.t === 'sym' || target.t === 'str') {
      var name = target.t === 'sym' ? target.name : target.v;
      if (superAssign) {
        var e = env.parent ? env.parent.findEnv(name) : null;
        if (!e || e === this.base) e = this.global;
        e.vars.set(name, value);
      } else env.vars.set(name, value);
      return;
    }
    if (target.t === 'paren') return this.assign(target.e, value, env, superAssign);
    // replacement: compute new object then assign back
    var objNode = target.obj || (target.t === 'call' ? target.args[0].value : null);
    if (!objNode) throw this.err('invalid assignment target');
    var cur;
    try { cur = this.eval(objNode, env); }
    catch (e2) { if (e2 instanceof RError && /not found/.test(e2.message) && (objNode.t === 'sym')) cur = NULLV; else throw e2; }
    if (cur && cur.missingArg) cur = NULLV;
    var nw;
    switch (target.t) {
      case 'index': {
        var args = this.evalArgs(target.args, env);
        nw = this.assignIndex(cur, args, value);
        break;
      }
      case 'index2': {
        var a2 = this.evalArgs(target.args, env);
        nw = this.assignIndex2(cur, a2[0].value, value, a2);
        break;
      }
      case 'dollar': nw = this.assignIndex2(cur, chr([target.name]), value, null, true); break;
      case 'call': {
        var fname = target.fn.t === 'sym' ? target.fn.name : null;
        if (!fname) throw this.err('invalid function in complex assignment');
        var rf = this.lookupFun(fname + '<-', env);
        if (!rf) throw this.err('could not find function "' + fname + '<-"');
        var extra = this.evalArgs(target.args.slice(1), env);
        nw = this.apply(rf, [{ value: cur }].concat(extra).concat([{ name: 'value', value: value }]), env, fname + '<-');
        break;
      }
      default: throw this.err('invalid (do_set) left-hand side to assignment');
    }
    this.assign(objNode, nw, env, superAssign);
  };
  IP.combineType = function (a, b) { return RANK[a] >= RANK[b] ? a : b; };
  IP.assignIndex = function (cur, args, value) {
    var self = this;
    if (isDF(cur)) return this.dfAssign(cur, args, value);
    if (getAttr(cur, 'dim') && args.length === 2) {
      var m = copyV(cur), dim = getAttr(m, 'dim');
      var rows = this.resolveIndex(args[0].empty ? null : args[0].value, dim[0], null, false), cols = this.resolveIndex(args[1].empty ? null : args[1].value, dim[1], null, false);
      var t = this.combineType(m.type, value.type); if (t !== m.type) { var keepDim = dim; m = this.coerce(m, t); setAttr(m, 'dim', keepDim); }
      var vv = this.coerce(value, t).v, k = 0;
      cols.forEach(function (c) { rows.forEach(function (r) { m.v[c * dim[0] + r] = vv[k++ % vv.length]; }); });
      return m;
    }
    if (cur.type === 'NULL') cur = new RV(value.type === 'list' ? 'list' : value.type, []);
    if (isFactor(cur)) {
      var lv = getAttr(cur, 'levels'), fv = copyV(cur), vals = this.asChars(value), ps = this.resolveIndex(args[0].empty ? null : args[0].value, fv.v.length, fv.names, true);
      ps.forEach(function (p, i) { var s = vals[i % vals.length]; var li = lv.indexOf(s); if (li < 0 && s !== null) { self.warn('invalid factor level, NA generated'); fv.v[p] = null; } else fv.v[p] = s === null ? null : li + 1; });
      return fv;
    }
    var res = copyV(cur);
    if (value.type === 'NULL' && res.type === 'list') {
      var del = this.resolveIndex(args[0].value, res.v.length, res.names, false);
      var keep = [], kn = [];
      res.v.forEach(function (x, i) { if (del.indexOf(i) < 0) { keep.push(x); if (res.names) kn.push(res.names[i]); } });
      res.v = keep; res.names = res.names ? kn : null; return res;
    }
    var type = res.type === 'list' ? 'list' : this.combineType(res.type, value.type);
    if (type !== res.type) { var nm = res.names; res = this.coerce(res, type); res.names = nm; }
    var pos = this.resolveIndex(args.length && !args[0].empty ? args[0].value : null, res.v.length, res.names, true);
    var src = res.type === 'list' ? (value.type === 'list' ? value.v : value.v.map(function (x) { return new RV(value.type, [x]); })) : this.coerce(value, type).v;
    if (!src.length) { if (pos.length) throw this.err('replacement has length zero'); return res; }
    if (pos.length % src.length) this.warn('number of items to replace is not a multiple of replacement length');
    pos.forEach(function (p, i) {
      if (p === null) return;
      if (p.newName !== undefined) {
        res.v.push(src[i % src.length]);
        if (!res.names) res.names = res.v.slice(0, -1).map(function () { return ''; });
        res.names.push(p.newName);
        return;
      }
      while (res.v.length < p) { res.v.push(res.type === 'list' ? NULLV : null); if (res.names) res.names.push(''); }
      if (p === res.v.length && res.names) res.names.push('');
      res.v[p] = src[i % src.length];
    });
    return res;
  };
  IP.assignIndex2 = function (cur, idx, value, allArgs, isDollar) {
    if (isDF(cur)) {
      if (allArgs && allArgs.length === 2) return this.dfAssign(cur, allArgs, value);
      var df = copyV(cur), name = this.scalarStr(idx), nrow = this.dfNrow(df);
      var k = idx.type === 'character' ? df.names.indexOf(name) : Math.trunc(this.scalarNum(idx)) - 1;
      if (value.type === 'NULL') { if (k >= 0) { df.v.splice(k, 1); df.names.splice(k, 1); } return df; }
      if (value.v.length !== nrow && nrow > 0) {
        if (!value.v.length || nrow % value.v.length) throw this.err('replacement has ' + value.v.length + ' rows, data has ' + nrow);
        var rep = []; for (var i = 0; i < nrow; i++) rep.push(value.v[i % value.v.length]); value = new RV(value.type, rep);
      }
      var col = copyV(value); col.names = null;
      if (k < 0) { df.v.push(col); df.names.push(name); if (!nrow) df.attrs.rowNames = col.v.map(function (_, i) { return String(i + 1); }); }
      else df.v[k] = col;
      return df;
    }
    if (cur.type === 'NULL') cur = list([]);
    if (cur.type !== 'list') {
      if (isDollar) { if (cur.v.length) throw this.err('$ operator is invalid for atomic vectors'); cur = list([]); }
      else return this.assignIndex(cur, [{ value: idx }], value);
    }
    var res = copyV(cur);
    var pos;
    if (idx.type === 'character') { pos = res.names ? res.names.indexOf(idx.v[0]) : -1; }
    else pos = Math.trunc(this.scalarNum(idx)) - 1;
    if (value.type === 'NULL') { if (pos >= 0 && pos < res.v.length) { res.v.splice(pos, 1); if (res.names) res.names.splice(pos, 1); } return res; }
    if (pos < 0) { res.v.push(value); if (!res.names) res.names = res.v.slice(0, -1).map(function () { return ''; }); res.names.push(idx.v[0]); return res; }
    while (res.v.length < pos) { res.v.push(NULLV); if (res.names) res.names.push(''); }
    if (pos === res.v.length && res.names) res.names.push('');
    res.v[pos] = value;
    return res;
  };
  IP.dfAssign = function (df, args, value) {
    var res = copyV(df), self = this, nrow = this.dfNrow(df);
    if (args.length === 1) { var ci = this.resolveIndex(args[0].value, df.v.length, df.names, true); ci.forEach(function (c, i) { var col = value.type === 'list' ? value.v[i % value.v.length] : value; if (c.newName !== undefined) { res.v.push(col); res.names.push(c.newName); } else res.v[c] = col; }); return res; }
    var rows = args[0].empty ? null : args[0].value, cols = this.resolveIndex(args[1].empty ? null : args[1].value, df.v.length, df.names, true);
    cols.forEach(function (c, i) {
      var v = value.type === 'list' ? value.v[i % value.v.length] : value;
      if (c.newName !== undefined) { var nc = new RV(v.type, []); for (var q = 0; q < nrow; q++) nc.v.push(null); res.v.push(self.assignIndex(nc, [{ value: rows, empty: !rows }], v)); res.names.push(c.newName); return; }
      res.v[c] = self.assignIndex(res.v[c], [{ value: rows, empty: !rows }], v);
    });
    return res;
  };

  /* ---------- Printing ---------- */
  IP.formatVec = function (v, quote, digits) {
    var self = this;
    if (isFactor(v)) v = this.factorToChar(v);
    switch (v.type) {
      case 'double': return formatReals(v.v, digits || 7);
      case 'integer': return v.v.map(function (x) { return x === null ? 'NA' : String(x); });
      case 'logical': return v.v.map(function (x) { return x === null ? 'NA' : x ? 'TRUE' : 'FALSE'; });
      case 'character': return v.v.map(function (x) { return x === null ? (quote ? 'NA' : '<NA>') : quote ? self.quoteStr(x) : x; });
      case 'list': return v.v.map(function (x) { return self.listCellSummary(x); });
    }
    return v.v.map(String);
  };
  IP.quoteStr = function (s) { return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r') + '"'; };
  IP.listCellSummary = function (x) {
    if (isFun(x)) return '?';
    if (x.type === 'NULL') return 'NULL';
    if (x.v.length === 1 && x.type !== 'list') return this.formatVec(x, true)[0];
    var tn = { double: 'numeric', integer: 'integer', character: 'character', logical: 'logical', list: 'list' }[x.type] || x.type;
    return tn + ',' + x.v.length;
  };
  function padL(s, w) { while (s.length < w) s = ' ' + s; return s; }
  function padR(s, w) { while (s.length < w) s += ' '; return s; }
  function strW(s) { return Array.from(s).length; }
  function padLw(s, w) { var l = strW(s); return l >= w ? s : ' '.repeat(w - l) + s; }
  function padRw(s, w) { var l = strW(s); return l >= w ? s : s + ' '.repeat(w - l); }
  IP.printValue = function (v, prefix, opts) {
    opts = opts || {};
    var self = this;
    if (v === undefined || v === null) { this.out += 'NULL\n'; return; }
    if (isFun(v)) { this.out += (v instanceof RBuiltin ? 'function (...) .Primitive("' + v.name + '")' : v.src) + '\n'; return; }
    if (v instanceof REnvV) { this.out += '<environment>\n'; return; }
    // S3 print methods
    var cls = classOf(v);
    if (cls && !opts.noDispatch) {
      for (var ci = 0; ci < cls.length; ci++) {
        var pm = this.lookupFun('print.' + cls[ci], this.global);
        if (pm && pm instanceof RFun) { this.apply(pm, [{ value: v }], this.global, 'print.' + cls[ci] + '(x)'); return; }
        var fm = this.lookupFun('format.' + cls[ci], this.global);
        if (fm && fm instanceof RFun) { this.printValue(this.apply(fm, [{ value: v }], this.global), prefix, { noDispatch: true }); return; }
        var ts = this.lookupFun('toString.' + cls[ci], this.global);
        if (ts && ts instanceof RFun) { this.printValue(this.apply(ts, [{ value: v }], this.global), prefix, { noDispatch: true }); return; }
      }
    }
    if (v.type === 'NULL') { this.out += 'NULL\n'; return; }
    if (isDF(v)) return this.printDF(v);
    if (isFactor(v)) {
      var lv = getAttr(v, 'levels');
      var chars = this.factorToChar(v);
      if (!v.v.length) this.out += 'factor(0)\n';
      else this.printAtomic(chr(chars.v.map(function (x) { return x === null ? '<NA>' : x; }), v.names), false);
      this.out += 'Levels: ' + lv.join(' ') + '\n';
      return;
    }
    if (cls && cls.indexOf('table') >= 0) return this.printTable(v);
    if (cls && cls.indexOf('error') >= 0 && v.type === 'list') { this.out += '<simpleError' + (this.dollar(v, 'call').type !== 'NULL' ? ' in ' + this.scalarStr(this.dollar(v, 'call')) : '') + ': ' + this.scalarStr(this.dollar(v, 'message')) + '>\n'; return; }
    if (v.type === 'list') return this.printList(v, prefix || '');
    if (getAttr(v, 'dim') && getAttr(v, 'dim').length === 2) return this.printMatrix(v, opts);
    this.printAtomic(v, opts.quote !== false, opts.digits || getAttr(v, 'printDigits'));
    if (cls && cls.indexOf('noquote') < 0 && v.attrs) {
      var extra = Object.keys(v.attrs).filter(function (k) { return k !== 'class' && k !== 'printDigits' && k !== 'levels' && k !== 'rowNames'; });
      extra.forEach(function (k) { self.out += 'attr(,"' + k + '")\n'; var av = v.attrs[k]; self.printValue(av instanceof RV ? av : chr([String(av)])); });
    }
  };
  IP.printAtomic = function (v, quote, digits) {
    var n = v.v.length;
    if (!n) {
      var tn = { double: 'numeric', integer: 'integer', character: 'character', logical: 'logical' }[v.type] || v.type;
      this.out += (v.names ? 'named ' + tn : tn) + '(0)\n'; return;
    }
    var items = this.formatVec(v, quote, digits);
    var isNum = v.type !== 'character';
    if (v.names) {
      var names = v.names.map(function (x) { return x === null ? '<NA>' : x; });
      var w = 0;
      items.forEach(function (s, i) { w = Math.max(w, strW(s), strW(names[i])); });
      var per = Math.max(1, Math.floor(80 / (w + 1)));
      for (var st = 0; st < n; st += per) {
        var nl = '', vl = '';
        for (var j = st; j < Math.min(n, st + per); j++) { nl += padLw(names[j], w) + ' '; vl += padLw(items[j], w) + ' '; }
        this.out += nl + '\n' + vl + '\n';
      }
      return;
    }
    var iw = 0;
    items.forEach(function (s) { iw = Math.max(iw, strW(s)); });
    var labW = String(n).length + 2;
    var perLine = Math.max(1, Math.floor((80 - labW) / (iw + 1)));
    for (var s0 = 0; s0 < n; s0 += perLine) {
      var line = padL('[' + (s0 + 1) + ']', labW);
      for (var k = s0; k < Math.min(n, s0 + perLine); k++) line += ' ' + (isNum ? padLw(items[k], iw) : padRw(items[k], iw));
      this.out += (isNum ? line : line.replace(/\s+$/, '')) + '\n';
    }
  };
  IP.printList = function (v, prefix) {
    var self = this;
    if (!v.v.length) { this.out += (v.names ? 'named list()' : 'list()') + '\n'; return; }
    v.v.forEach(function (x, i) {
      var nm = v.names && v.names[i] ? v.names[i] : null;
      var p = prefix + (nm ? '$' + (/^[A-Za-z.][\w.]*$/.test(nm) ? nm : '`' + nm + '`') : '[[' + (i + 1) + ']]');
      self.out += p + '\n';
      if (x.type === 'list' && !isDF(x) && !classOf(x)) self.printList(x, p);
      else { self.printValue(x, p); self.out += '\n'; }
    });
    if (v.attrs) {
      var cls = classOf(v);
      if (cls && !isDF(v)) { this.out += 'attr(,"class")\n'; this.printAtomic(chr(cls), true); }
    }
  };
  IP.printDF = function (df) {
    var self = this, nrow = this.dfNrow(df), rn = getAttr(df, 'rowNames');
    if (!df.v.length) { this.out += 'data frame with 0 columns and ' + nrow + ' rows\n'; return; }
    if (!nrow) { this.out += '[1] ' + df.names.map(function (x) { return padR(x, 0); }).join(' ') + '\n<0 rows> (or 0-length row.names)\n'; return; }
    var cols = df.v.map(function (c, i) {
      var cells = c.type === 'character' ? c.v.map(function (x) { return x === null ? '<NA>' : x; }) : isFactor(c) ? self.factorToChar(c).v.map(function (x) { return x === null ? '<NA>' : x; }) : self.formatVec(c, false);
      var w = strW(df.names[i]); cells.forEach(function (s) { w = Math.max(w, strW(s)); });
      return { name: df.names[i], cells: cells, w: w };
    });
    var rw = 0; rn.forEach(function (r) { rw = Math.max(rw, strW(r)); });
    // wrap columns to width 80
    var start = 0;
    while (start < cols.length) {
      var width = rw, end = start;
      while (end < cols.length && (end === start || width + 1 + cols[end].w <= 80)) { width += 1 + cols[end].w; end++; }
      var hdr = ' '.repeat(rw);
      for (var c = start; c < end; c++) hdr += ' ' + padLw(cols[c].name, cols[c].w);
      this.out += hdr + '\n';
      for (var r = 0; r < nrow; r++) {
        var line = padRw(rn[r], rw);
        for (var c2 = start; c2 < end; c2++) line += ' ' + padLw(cols[c2].cells[r], cols[c2].w);
        this.out += line + '\n';
      }
      start = end;
    }
  };
  IP.printMatrix = function (m, opts) {
    var dim = getAttr(m, 'dim'), nr = dim[0], nc = dim[1], dn = getAttr(m, 'dimnames') || [null, null];
    var cells = this.formatVec(m, opts.quote !== false, opts.digits);
    var isNum = m.type !== 'character';
    var rl = []; for (var r = 0; r < nr; r++) rl.push(dn[0] ? dn[0][r] : '[' + (r + 1) + ',]');
    var rw = 0; rl.forEach(function (s) { rw = Math.max(rw, strW(s)); });
    var colsW = [], heads = [];
    for (var c = 0; c < nc; c++) {
      var h = dn[1] ? dn[1][c] : '[,' + (c + 1) + ']', w = strW(h);
      for (var r2 = 0; r2 < nr; r2++) w = Math.max(w, strW(cells[c * nr + r2]));
      colsW.push(w); heads.push(h);
    }
    if (!nr || !nc) { this.out += '<' + nr + ' x ' + nc + ' matrix>\n'; return; }
    var hdr = ' '.repeat(rw);
    for (var c3 = 0; c3 < nc; c3++) hdr += ' ' + (isNum || !dn[1] ? padLw(heads[c3], colsW[c3]) : padRw(heads[c3], colsW[c3]));
    this.out += hdr.replace(/\s+$/, '') + '\n';
    for (var r3 = 0; r3 < nr; r3++) {
      var line = padRw(rl[r3], rw);
      for (var c4 = 0; c4 < nc; c4++) line += ' ' + (isNum ? padLw(cells[c4 * nr + r3], colsW[c4]) : padRw(cells[c4 * nr + r3], colsW[c4]));
      this.out += line.replace(/\s+$/, '') + '\n';
    }
  };
  IP.printTable = function (t) {
    var names = t.names || [], items = this.formatVec(t, false);
    var dnn = getAttr(t, 'dnn') || '';
    this.out += dnn + '\n';
    var w = 0; items.forEach(function (s, i) { w = Math.max(w, strW(s), strW(names[i] || '')); });
    var per = Math.max(1, Math.floor(80 / (w + 1)));
    for (var st = 0; st < items.length; st += per) {
      var nl = '', vl = '';
      for (var j = st; j < Math.min(items.length, st + per); j++) { nl += padLw(names[j], w) + ' '; vl += padLw(items[j], w) + ' '; }
      this.out += nl + '\n' + vl + '\n';
    }
  };
  IP.deparse = function (v) {
    var self = this;
    if (isFun(v)) return v instanceof RFun ? v.src : '.Primitive("' + v.name + '")';
    if (!(v instanceof RV)) return 'NULL';
    if (v.type === 'NULL') return 'NULL';
    var items;
    if (v.type === 'character') items = v.v.map(function (x) { return x === null ? 'NA' : self.quoteStr(x); });
    else if (v.type === 'double') items = v.v.map(function (x) { return x === null ? 'NA' : num2str(x, 15); });
    else if (v.type === 'integer') items = v.v.map(function (x) { return x === null ? 'NA' : x + 'L'; });
    else if (v.type === 'logical') items = v.v.map(function (x) { return x === null ? 'NA' : x ? 'TRUE' : 'FALSE'; });
    else items = v.v.map(function (x) { return self.deparse(x); });
    if (v.names) items = items.map(function (s, i) { return v.names[i] ? (/^[A-Za-z.][\w.]*$/.test(v.names[i]) ? v.names[i] : '`' + v.names[i] + '`') + ' = ' + s : s; });
    if (v.type === 'list') return 'list(' + items.join(', ') + ')';
    if (items.length === 1 && !v.names) return items[0];
    if (v.type === 'integer' && !v.names && items.length > 1) { var ok = v.v.every(function (x, i) { return x !== null && (i === 0 || x === v.v[i - 1] + 1); }); if (ok) return v.v[0] + ':' + v.v[v.v.length - 1]; }
    return 'c(' + items.join(', ') + ')';
  };
  IP.deparseShort = function (v) { var s = this.deparse(v); return s.length > 40 ? s.slice(0, 37) + '...' : s; };

  /* Helpers for built-ins */
  // matches evaluated args (array of {name, value}) to formal names; returns object of values; extra positional go to rest
  IP.match = function (args, formals, fname) {
    var res = { rest: [] }, used = [];
    var self = this;
    args.forEach(function (a, i) {
      if (!a.name) return;
      if (formals.indexOf(a.name) >= 0) { res[a.name] = a.value; used[i] = true; return; }
      var c = formals.filter(function (f) { return f.startsWith(a.name); });
      if (c.length === 1 && formals.indexOf('...') < 0) { res[c[0]] = a.value; used[i] = true; }
    });
    var fi = 0;
    args.forEach(function (a, i) {
      if (used[i]) return;
      if (a.name) { res.rest.push(a); return; }
      while (fi < formals.length && (res[formals[fi]] !== undefined || formals[fi] === '...')) { if (formals[fi] === '...') break; fi++; }
      if (fi < formals.length && formals[fi] !== '...') { res[formals[fi]] = a.empty ? undefined : a.value; fi++; }
      else res.rest.push(a);
    });
    void self; void fname;
    return res;
  };
  IP.bool = function (v, def) { if (v === undefined || v === null) return def; return this.truthy(v); };
  IP.numArg = function (v, def) { if (v === undefined || v === null || v.type === 'NULL') return def; return this.scalarNum(v); };
  IP.callFn = function (f, argVals, env) {
    if (typeof f === 'function') return f(argVals);
    return this.apply(f, argVals.map(function (v) { return v && v.name !== undefined && v.value ? v : { value: v }; }), env, null);
  };
  IP.getFun = function (v, env) {
    if (isFun(v)) return v;
    if (v.type === 'character') { var f = this.lookupFun(v.v[0], env || this.global); if (f) return f; throw this.err("object '" + v.v[0] + "' of mode 'function' was not found"); }
    throw this.err("'" + this.deparseShort(v) + "' is not a function, character or symbol");
  };
  IP.elements = function (v) { // list of R values, one per element
    if (isFactor(v)) v = this.factorToChar(v);
    if (v.type === 'list') return v.v;
    if (v.type === 'NULL') return [];
    return v.v.map(function (x, i) { var e = new RV(v.type, [x]); return e; });
  };
  IP.combine = function (vals, names) {
    // like c(): vals is array of R values (with optional names array)
    var type = 'NULL', self = this;
    vals.forEach(function (v) { if (isFactor(v)) v = self.factorToChar(v); if (v instanceof RV) { var t = v.type === 'list' ? 'list' : v.type; if (RANK[t] > RANK[type]) type = t; } else if (isFun(v)) type = 'list'; });
    if (type === 'NULL') return NULLV;
    var out = [], outNames = [], anyName = false;
    vals.forEach(function (v, i) {
      if (isFactor(v)) v = self.factorToChar(v);
      var nm = names ? names[i] : null;
      if (isFun(v)) { out.push(v); outNames.push(nm || ''); if (nm) anyName = true; return; }
      if (v.type === 'NULL') return;
      var elems = type === 'list' ? (v.type === 'list' ? v.v : v.v.map(function (x) { return new RV(v.type, [x]); })) : self.coerce(v, type).v;
      elems.forEach(function (x, j) {
        out.push(x);
        var en = v.names ? v.names[j] : '';
        var full = nm ? (elems.length > 1 ? (en ? nm + '.' + en : nm + (j + 1)) : nm) : en;
        if (full) anyName = true;
        outNames.push(full || '');
      });
    });
    return new RV(type, out, anyName ? outNames : null);
  };
  IP.unlist = function (v) {
    if (v.type !== 'list') return v;
    var self = this, vals = [], names = [];
    var flat = function (x, prefix) {
      x.v.forEach(function (e, i) {
        var nm = x.names && x.names[i] ? x.names[i] : '';
        var full = prefix ? (nm ? prefix + '.' + nm : prefix + (x.v.length > 1 ? (i + 1) : '')) : nm;
        if (e.type === 'list') flat(e, full);
        else if (e instanceof RV) { var c = copyV(isFactor(e) ? self.factorToChar(e) : e); c.attrs = null; if (c.v.length !== 1 || !full) { if (c.v.length > 1 && full) c.names = c.v.map(function (_, j) { return full + (c.names ? '.' + c.names[j] : (j + 1)); }); } else c.names = [full]; vals.push(c); names.push(null); }
      });
    };
    flat(v, '');
    var r = this.combine(vals);
    if (r.names && r.names.every(function (x) { return !x; })) r.names = null;
    return r;
  };
  IP.seqVals = function (from, to, by) {
    var out = [], n = Math.floor((to - from) / by + 1e-10);
    if (n < 0) throw this.err("wrong sign in 'by' argument");
    if (n > 1e7) throw this.err('result would be too long a vector');
    for (var i = 0; i <= n; i++) out.push(Number((from + i * by).toPrecision(15)));
    return out;
  };
  IP.sortKeyCmp = function (type) {
    if (type === 'character') return function (a, b) { return strCollate(a, b); };
    return function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };
  };
  IP.order = function (keys, decreasing, naLast) {
    var n = keys[0].v.length, idx = [];
    for (var i = 0; i < n; i++) idx.push(i);
    var self = this;
    var ks = keys.map(function (k) { k = self.factorToChar(k); return { v: k.type === 'character' ? k.v : self.asDoubles(k), cmp: self.sortKeyCmp(k.type) }; });
    idx.sort(function (a, b) {
      for (var j = 0; j < ks.length; j++) {
        var x = ks[j].v[a], y = ks[j].v[b];
        if (x === null && y === null) continue;
        if (x === null) return 1; if (y === null) return -1;
        var c = ks[j].cmp(x, y);
        if (c) return decreasing ? -c : c;
      }
      return a - b;
    });
    if (naLast === false) idx = idx.filter(function (i) { return ks[0].v[i] !== null; });
    return idx;
  };
  IP.quantile = function (x, p) {
    var s = x.slice().sort(function (a, b) { return a - b; }), n = s.length;
    if (!n) return null;
    var h = (n - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
    return s[lo] + (h - lo) * (s[hi] - s[lo]);
  };
  IP.matmul = function (a, b) {
    var da = getAttr(a, 'dim') || [1, a.v.length], db = getAttr(b, 'dim') || (getAttr(a, 'dim') ? [b.v.length, 1] : [b.v.length, 1]);
    if (!getAttr(a, 'dim') && !getAttr(b, 'dim')) { var A = this.asDoubles(a), B = this.asDoubles(b); if (A.length !== B.length) throw this.err('non-conformable arguments'); var s = 0; for (var i = 0; i < A.length; i++) s += A[i] * B[i]; var r = dbl([s]); setAttr(r, 'dim', [1, 1]); return r; }
    if (da[1] !== db[0]) throw this.err('non-conformable arguments');
    var X = this.asDoubles(a), Y = this.asDoubles(b), out = [];
    for (var c = 0; c < db[1]; c++) for (var r2 = 0; r2 < da[0]; r2++) { var t = 0; for (var k = 0; k < da[1]; k++) t += X[k * da[0] + r2] * Y[c * db[0] + k]; out.push(t); }
    var res = dbl(out); setAttr(res, 'dim', [da[0], db[1]]); return res;
  };
  IP.outer = function (a, b, f) {
    var self = this, A = this.elements(a), B = this.elements(b), out = [];
    B.forEach(function (y) { A.forEach(function (x) { out.push(f ? self.apply(f, [{ value: x }, { value: y }], self.global) : self.arith('*', x, y)); }); });
    var r = this.combine(out); setAttr(r, 'dim', [A.length, B.length]); return r;
  };
  IP.simplify = function (results, names) {
    if (!results.length) return list([]);
    var allLen1 = results.every(function (r) { return r instanceof RV && r.type !== 'list' && r.v.length === 1 && !isDF(r); });
    if (allLen1) { var c = this.combine(results); c.names = names || null; return c; }
    var len = results[0] instanceof RV ? results[0].v.length : -1;
    var same = len > 1 && results.every(function (r) { return r instanceof RV && r.type !== 'list' && r.v.length === len; });
    if (same) {
      var m = this.combine(results); m.names = null;
      setAttr(m, 'dim', [len, results.length]);
      var rn = results[0].names;
      if (rn || names) setAttr(m, 'dimnames', [rn || null, names || null]);
      return m;
    }
    return list(results, names || null);
  };
  IP.readLine = function () { if (this.stdinPos >= this.stdinLines.length) return null; return this.stdinLines[this.stdinPos++]; };

  /* sprintf / formatting */
  IP.sprintf1 = function (fmt, args, i) {
    var self = this, ai = 0;
    return fmt.replace(/%(?:(\d+)\$)?([-+ 0#]*)(\*|\d+)?(?:\.(\d+))?([dioxXfeEgGsa%])/g, function (m, argn, flags, width, prec, conv) {
      if (conv === '%') return '%';
      if (width === '*') { width = String(self.scalarNum(args[ai++])); }
      var a = argn ? args[+argn - 1] : args[ai++];
      if (!a) throw self.err('too few arguments');
      if (isFactor(a)) a = self.factorToChar(a);
      var v = a.v.length ? a.v[i % a.v.length] : null;
      var left = flags.indexOf('-') >= 0, plus = flags.indexOf('+') >= 0, zero = flags.indexOf('0') >= 0, sp = flags.indexOf(' ') >= 0;
      var w = width ? +width : 0, p = prec === undefined ? null : +prec, s, sign = '';
      if (v === null && conv !== 's') { s = 'NA'; }
      else switch (conv) {
        case 'd': case 'i': {
          if (a.type === 'character') throw self.err("invalid format '" + m + "'; use format %s for character objects");
          var x = a.type === 'logical' ? (v ? 1 : 0) : v;
          if (x !== Math.floor(x)) throw self.err("invalid format '" + m + "'; use format %f, %e, %g or %a for numeric objects");
          sign = x < 0 ? '-' : plus ? '+' : sp ? ' ' : ''; s = String(Math.abs(x)); break;
        }
        case 'f': case 'e': case 'E': case 'g': case 'G': {
          if (a.type === 'character') throw self.err("invalid format '" + m + "'; use format %s for character objects");
          var y = a.type === 'logical' ? (v ? 1 : 0) : v;
          if (!isFinite(y)) { s = y !== y ? 'NaN' : y > 0 ? 'Inf' : '-Inf'; if (y < 0) { sign = '-'; s = 'Inf'; } break; }
          sign = y < 0 || (y === 0 && 1 / y < 0) ? '-' : plus ? '+' : sp ? ' ' : '';
          var ay = Math.abs(y), pp = p === null ? 6 : p;
          if (conv === 'f') s = roundHalfEven(ay, pp).toFixed(pp);
          else if (conv === 'e' || conv === 'E') { s = ay.toExponential(pp).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); }
          else { var pr = pp === 0 ? 1 : pp; var ex = ay === 0 ? 0 : Math.floor(Math.log10(ay)); if (ex < -4 || ex >= pr) { s = ay.toExponential(pr - 1).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2'); } else { s = ay.toFixed(Math.max(0, pr - 1 - ex)); if (flags.indexOf('#') < 0 && s.indexOf('.') >= 0) s = s.replace(/\.?0+$/, ''); } if (conv === 'G') s = s.toUpperCase(); }
          break;
        }
        case 's': s = v === null ? 'NA' : a.type === 'double' ? num2str(v, 15) : self.asChars(new RV(a.type, [v]))[0]; if (p !== null) s = s.slice(0, p); break;
        case 'x': s = Math.trunc(v).toString(16); break;
        case 'X': s = Math.trunc(v).toString(16).toUpperCase(); break;
        case 'o': s = Math.trunc(v).toString(8); break;
        default: s = String(v);
      }
      var full = sign + s;
      if (strW(full) >= w) return full;
      if (left) return full + ' '.repeat(w - strW(full));
      if (zero && conv !== 's') return sign + '0'.repeat(w - strW(full)) + s;
      return ' '.repeat(w - strW(full)) + full;
    });
  };
  function bigMark(s, mark) {
    if (!mark) return s;
    var m = /^(-?)(\d+)(.*)$/.exec(s);
    if (!m) return s;
    return m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, mark) + m[3];
  }
  function rRegex(I, pat, fixed, ic, global) {
    if (fixed) return new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (global ? 'g' : '') + (ic ? 'i' : ''));
    var s = pat.replace(/\[\[:(\w+):\]\]/g, function (m, c) { return { alpha: '[A-Za-z]', digit: '\\d', alnum: '[A-Za-z0-9]', space: '\\s', upper: '[A-Z]', lower: '[a-z]', punct: '[!-\\/:-@\\[-`{-~]', blank: '[ \\t]' }[c] || m; })
      .replace(/\[:(\w+):\]/g, function (m, c) { return { alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', space: '\\s', upper: 'A-Z', lower: 'a-z', punct: '!-\\/:-@\\[-`{-~', blank: ' \\t' }[c] || m; });
    try { return new RegExp(s, (global ? 'g' : '') + (ic ? 'i' : '')); }
    catch (e) { throw I.err("invalid regular expression '" + pat + "', reason '" + e.message + "'"); }
  }
  function rRepl(rep, fixed) { if (fixed) return rep.replace(/\$/g, '$$$$'); return rep.replace(/\$/g, '$$$$').replace(/\\\\(\d)/g, '$$$1').replace(/\\(\d)/g, '$$$1'); }

  /* ---------- Built-in functions ---------- */
  var BI = {};
  var SP = {};
  function def(names, fn) { names.split(' ').forEach(function (n) { BI[n] = fn; }); }
  function mathFn(name, f, keepInt) {
    BI[name] = function (args) {
      var x = args[0] ? args[0].value : null;
      if (!x) throw this.err('0 arguments passed to \'' + name + '\' which requires 1');
      if (x.type === 'character' || x.type === 'list') throw this.err('non-numeric argument to mathematical function');
      var self = this, nan = false;
      var r = this.asDoubles(x).map(function (v) { if (v === null) return null; var y = f(v); if (y !== y && v === v) nan = true; return y; });
      if (nan) self.warn('NaNs produced');
      var res = keepInt && (x.type === 'integer' || x.type === 'logical') ? int(r, x.names) : dbl(r, x.names);
      if (getAttr(x, 'dim')) setAttr(res, 'dim', getAttr(x, 'dim'));
      return res;
    };
  }
  mathFn('sqrt', Math.sqrt); mathFn('exp', Math.exp); mathFn('log10', Math.log10); mathFn('log2', Math.log2); mathFn('log1p', Math.log1p);
  mathFn('sin', Math.sin); mathFn('cos', Math.cos); mathFn('tan', Math.tan); mathFn('asin', Math.asin); mathFn('acos', Math.acos); mathFn('atan', Math.atan);
  mathFn('floor', Math.floor); mathFn('ceiling', Math.ceil); mathFn('trunc', Math.trunc); mathFn('abs', Math.abs, true);
  mathFn('factorial', function (n) { if (n < 0) return NaN; var r = 1; for (var i = 2; i <= Math.round(n); i++) r *= i; return r; });
  mathFn('gamma', function (n) { var r = 1; for (var i = 2; i < n; i++) r *= i; return r; });
  mathFn('sign', Math.sign);
  BI.log = function (args) {
    var m = this.match(args, ['x', 'base']);
    var self = this, base = m.base ? this.scalarNum(m.base) : null, nan = false;
    var r = this.asDoubles(m.x).map(function (v) { if (v === null) return null; var y = Math.log(v) / (base ? Math.log(base) : 1); if (y !== y) nan = true; return y; });
    if (nan) self.warn('NaNs produced');
    return dbl(r, m.x.names);
  };
  BI.c = function (args) {
    var vals = [], names = [], self = this;
    args.forEach(function (a) { if (a.empty) return; vals.push(a.value); names.push(a.name || null); });
    var r = this.combine(vals, names.some(function (n) { return n; }) ? names : null);
    void self;
    return r;
  };
  BI.print = function (args) {
    var m = this.match(args, ['x', 'digits', 'quote']);
    this.printValue(m.x, '', { digits: m.digits ? this.scalarNum(m.digits) : undefined, quote: m.quote ? this.truthy(m.quote) : undefined });
    this.visible = false;
    return m.x;
  };
  BI['print.default'] = BI.print;
  BI.noquote = function (args) { var x = copyV(args[0].value); setAttr(x, 'class', ['noquote']); return x; };
  BI.cat = function (args) {
    var m = this.match(args, ['...', 'sep', 'fill', 'file', 'append']);
    var sep = m.sep ? this.asChars(m.sep) : [' '], self = this, parts = [];
    m.rest.forEach(function (a) {
      var v = a.value;
      if (!v || v.type === 'NULL') return;
      if (isFactor(v)) { parts.push.apply(parts, v.v.map(String)); return; }
      if (v.type === 'list') { v.v.forEach(function (e) { if (e.type === 'list' || isFun(e)) throw self.err("argument 1 (type 'list') cannot be handled by 'cat'"); parts.push.apply(parts, self.catStrs(e)); }); return; }
      if (isFun(v)) throw self.err("argument 1 (type 'closure') cannot be handled by 'cat'");
      parts.push.apply(parts, self.catStrs(v));
    });
    var s = '';
    parts.forEach(function (p, i) { s += p; if (i < parts.length - 1) { var sp = sep[i % sep.length]; s += sp; } });
    if (m.fill && this.truthy(m.fill) && !s.endsWith('\n')) s += '\n';
    this.out += s;
    this.visible = false;
    return NULLV;
  };
  IP.catStrs = function (v) {
    if (v.type === 'double') return v.v.map(function (x) { return x === null ? 'NA' : formatReals([x], 7)[0]; });
    if (v.type === 'character') return v.v.map(function (x) { return x === null ? 'NA' : x; });
    return this.formatVec(v, false);
  };
  BI.paste = function (args) { return this.paste(args, ' '); };
  BI.paste0 = function (args) { return this.paste(args, ''); };
  IP.paste = function (args, defSep) {
    var self = this, sep = defSep, collapse = null, vecs = [];
    args.forEach(function (a) {
      if (a.name === 'sep') { sep = self.scalarStr(a.value); return; }
      if (a.name === 'collapse') { collapse = a.value.type === 'NULL' ? null : self.scalarStr(a.value); return; }
      if (a.empty) return;
      var v = a.value;
      if (isFactor(v)) v = self.factorToChar(v);
      if (v.type === 'NULL' || !v.v.length) return;
      vecs.push(v.type === 'list' ? v.v.map(function (e) { return self.asChars(e).join(', '); }) : self.asChars(v).map(function (x) { return x === null ? 'NA' : x; }));
    });
    var n = 0; vecs.forEach(function (v) { n = Math.max(n, v.length); });
    var out = [];
    for (var i = 0; i < n; i++) out.push(vecs.map(function (v) { return v[i % v.length]; }).join(sep));
    if (collapse !== null) return chr([out.join(collapse)]);
    return chr(out);
  };
  BI.length = function (args) { var x = args[0].value; if (x instanceof REnvV) return int([x.env.vars.size]); if (isFun(x)) return int([1]); return int([x.v.length]); };
  BI['length<-'] = function (args) { var x = copyV(args[0].value), n = this.scalarNum(args[args.length - 1].value); while (x.v.length < n) x.v.push(x.type === 'list' ? NULLV : null); x.v.length = n; if (x.names) { while (x.names.length < n) x.names.push(''); x.names.length = n; } return x; };
  function numArgs(I, args, fname) {
    var vals = [], naRm = false;
    args.forEach(function (a) {
      if (a.name === 'na.rm') { naRm = I.truthy(a.value); return; }
      var v = a.value;
      if (isDF(v)) v = I.unlist(v);
      if (v.type === 'character') throw I.err("invalid 'type' (character) of argument");
      if (v.type === 'list') throw I.err("invalid 'type' (list) of argument");
      vals.push(v);
    });
    var all = [], allInt = true;
    vals.forEach(function (v) { if (v.type !== 'integer' && v.type !== 'logical') allInt = false; all.push.apply(all, I.asDoubles(v)); });
    var hasNA = all.some(function (x) { return x === null; });
    if (naRm) all = all.filter(function (x) { return x !== null && x === x; });
    return { vals: all, hasNA: hasNA && !naRm, allInt: allInt };
  }
  BI.sum = function (args) { var r = numArgs(this, args); if (r.hasNA) return r.allInt ? int([null]) : dbl([null]); var s = r.vals.reduce(function (a, b) { return a + b; }, 0); return r.allInt ? int([s]) : dbl([s]); };
  BI.prod = function (args) { var r = numArgs(this, args); if (r.hasNA) return dbl([null]); return dbl([r.vals.reduce(function (a, b) { return a * b; }, 1)]); };
  BI.max = function (args) { return this.minmax(args, 1); };
  BI.min = function (args) { return this.minmax(args, -1); };
  IP.minmax = function (args, dir) {
    var chars = args.some(function (a) { return a.name !== 'na.rm' && a.value && (a.value.type === 'character' || isFactor(a.value)); });
    if (chars) {
      var self = this, naRm = args.some(function (a) { return a.name === 'na.rm' && self.truthy(a.value); });
      var all = []; args.forEach(function (a) { if (a.name !== 'na.rm') all.push.apply(all, self.asChars(self.factorToChar(a.value))); });
      if (all.some(function (x) { return x === null; }) && !naRm) return chr([null]);
      all = all.filter(function (x) { return x !== null; });
      if (!all.length) throw this.err('no non-missing arguments to ' + (dir > 0 ? 'max' : 'min'));
      return chr([all.reduce(function (m, x) { return dir * strCollate(x, m) > 0 ? x : m; })]);
    }
    var r = numArgs(this, args);
    if (r.hasNA) return r.allInt ? int([null]) : dbl([null]);
    if (!r.vals.length) { this.warn('no non-missing arguments to ' + (dir > 0 ? 'max' : 'min') + '; returning ' + (dir > 0 ? '-Inf' : 'Inf')); return dbl([dir > 0 ? -Infinity : Infinity]); }
    var m = r.vals.reduce(function (a, b) { return a !== a || b !== b ? NaN : dir > 0 ? Math.max(a, b) : Math.min(a, b); });
    return r.allInt ? int([m]) : dbl([m]);
  };
  BI.range = function (args) { return this.combine([this.minmax(args, -1), this.minmax(args, 1)]); };
  BI.mean = function (args) {
    var m = this.match(args, ['x', 'trim', 'na.rm']);
    var x = m.x;
    if (!x) throw this.err('argument "x" is missing, with no default');
    if (x.type === 'character' || x.type === 'list' || isFactor(x)) { this.warn('argument is not numeric or logical: returning NA'); return dbl([null]); }
    var v = this.asDoubles(x);
    if (m['na.rm'] && this.truthy(m['na.rm'])) v = v.filter(function (q) { return q !== null; });
    if (v.some(function (q) { return q === null; })) return dbl([null]);
    if (!v.length) return dbl([NaN]);
    return dbl([v.reduce(function (a, b) { return a + b; }, 0) / v.length]);
  };
  BI.median = function (args) {
    var m = this.match(args, ['x', 'na.rm']);
    var v = this.asDoubles(m.x);
    if (m['na.rm'] && this.truthy(m['na.rm'])) v = v.filter(function (q) { return q !== null; });
    if (v.some(function (q) { return q === null; })) return dbl([null]);
    if (!v.length) return m.x.type === 'integer' ? int([null]) : dbl([null]);
    var s = v.slice().sort(function (a, b) { return a - b; }), n = s.length;
    var med = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
    return m.x.type === 'integer' && n % 2 ? int([med]) : dbl([med]);
  };
  BI['var'] = function (args) { var m = this.match(args, ['x', 'y', 'na.rm']); var v = this.asDoubles(m.x); if (m['na.rm'] && this.truthy(m['na.rm'])) v = v.filter(function (q) { return q !== null; }); if (v.some(function (q) { return q === null; })) return dbl([null]); var n = v.length; if (n < 2) return dbl([null]); var mu = v.reduce(function (a, b) { return a + b; }, 0) / n; return dbl([v.reduce(function (a, b) { return a + (b - mu) * (b - mu); }, 0) / (n - 1)]); };
  BI.sd = function (args) { var r = BI['var'].call(this, args); return dbl([r.v[0] === null ? null : Math.sqrt(r.v[0])]); };
  BI.quantile = function (args) {
    var m = this.match(args, ['x', 'probs', 'na.rm', 'names']);
    var v = this.asDoubles(m.x).filter(function (q) { return q !== null; });
    var probs = m.probs ? this.asDoubles(m.probs) : [0, 0.25, 0.5, 0.75, 1], self = this;
    var r = dbl(probs.map(function (p) { return self.quantile(v, p); }));
    if (!m.names || this.truthy(m.names)) r.names = probs.map(function (p) { return formatReals([p * 100], 7)[0] + '%'; });
    return r;
  };
  BI.summary = function (args) {
    var x = args[0].value, self = this;
    if (isDF(x)) { var out = list(x.v.map(function (c) { return BI.summary.call(self, [{ value: c }]); }), x.names.slice()); return out; }
    if (x.type === 'character') { var r0 = chr([String(x.v.length), 'character', 'character'], ['Length', 'Class', 'Mode']); setAttr(r0, 'class', ['summaryDefault', 'table']); return r0; }
    if (isFactor(x)) return BI.table.call(this, [{ value: x }]);
    if (x.type === 'logical') { var t = BI.table.call(this, [{ value: x }]); return t; }
    var v = this.asDoubles(x), nas = v.filter(function (q) { return q === null; }).length; v = v.filter(function (q) { return q !== null; });
    var vals = [this.quantile(v, 0), this.quantile(v, 0.25), this.quantile(v, 0.5), v.reduce(function (a, b) { return a + b; }, 0) / v.length, this.quantile(v, 0.75), this.quantile(v, 1)];
    var names = ['Min.', '1st Qu.', 'Median', 'Mean', '3rd Qu.', 'Max.'];
    if (nas) { vals.push(nas); names.push("NA's"); }
    var r = dbl(vals, names);
    setAttr(r, 'printDigits', 4);
    return r;
  };
  BI.round = function (args) {
    var m = this.match(args, ['x', 'digits']);
    var d = m.digits ? this.scalarNum(m.digits) : 0;
    if (m.x.type === 'character') throw this.err('non-numeric argument to mathematical function');
    if (isDF(m.x)) { var self = this; var df = copyV(m.x); df.v = df.v.map(function (c) { return c.type === 'double' ? BI.round.call(self, [{ value: c }, { value: dbl([d]) }]) : c; }); return df; }
    var r = this.asDoubles(m.x).map(function (x) { return x === null ? null : roundHalfEven(x, d); });
    var res = m.x.type === 'integer' ? int(r, m.x.names) : dbl(r, m.x.names);
    if (getAttr(m.x, 'dim')) setAttr(res, 'dim', getAttr(m.x, 'dim'));
    return res;
  };
  BI.signif = function (args) { var m = this.match(args, ['x', 'digits']); var d = m.digits ? this.scalarNum(m.digits) : 6; return dbl(this.asDoubles(m.x).map(function (x) { return x === null ? null : x === 0 ? 0 : Number(x.toPrecision(Math.max(1, d))); }), m.x.names); };
  BI.seq = function (args) {
    var m = this.match(args, ['from', 'to', 'by', 'length.out', 'along.with']);
    if (m['along.with']) return int(m['along.with'].v.map(function (_, i) { return i + 1; }));
    var from = this.numArg(m.from, 1), lo = this.numArg(m['length.out'], null);
    if (m.from && !m.to && !m.by && lo === null) { var n = m.from.v.length === 1 ? Math.floor(from) : m.from.v.length; var o = []; for (var i = 1; i <= n; i++) o.push(i); if (n < 1) { o = []; for (var j = 1; j >= n; j--) o.push(j); } return int(o); }
    var to = this.numArg(m.to, null), by = this.numArg(m.by, null);
    if (lo !== null) {
      if (to === null && by !== null) { to = from + by * (lo - 1); }
      if (to === null) to = from + lo - 1;
      if (lo === 1) return dbl([from]);
      var step = (to - from) / (lo - 1), r = [];
      for (var k = 0; k < lo; k++) r.push(Number((from + k * step).toPrecision(15)));
      return Number.isInteger(from) && Number.isInteger(step) && !m.by ? int(r) : dbl(r);
    }
    if (to === null) to = 1;
    if (by === null) by = from <= to ? 1 : -1;
    if (by === 0) throw this.err("invalid '(to - from)/by' in seq(.)");
    if ((to - from) / by < 0) throw this.err("wrong sign in 'by' argument");
    var vals = this.seqVals(from, to, by);
    var allInt = (!m.by || m.by.type === 'integer') && Number.isInteger(from) && Number.isInteger(by) && m.from && m.from.type !== 'double' || (!m.by && Number.isInteger(from));
    return allInt ? int(vals) : dbl(vals);
  };
  BI.seq_len = function (args) { var n = this.scalarNum(args[0].value), o = []; if (n < 0) throw this.err("argument of length 0"); for (var i = 1; i <= n; i++) o.push(i); return int(o); };
  BI.seq_along = function (args) { return int(args[0].value.v.map(function (_, i) { return i + 1; })); };
  BI.rep = function (args) {
    var m = this.match(args, ['x', 'times', 'each', 'length.out']);
    var x = m.x, each = this.numArg(m.each, 1), out = [], names = x.names ? [] : null;
    if (isFactor(x)) x = this.factorToChar(x);
    x.v.forEach(function (v, i) { for (var e = 0; e < each; e++) { out.push(v); if (names) names.push(x.names[i]); } });
    var times = m.times ? this.asDoubles(m.times) : [1], res = [], rn = names ? [] : null;
    if (times.length > 1 && times.length === out.length) out.forEach(function (v, i) { for (var t = 0; t < times[i]; t++) { res.push(v); if (rn) rn.push(names[i]); } });
    else for (var t = 0; t < times[0]; t++) { res = res.concat(out); if (rn) rn = rn.concat(names); }
    var lo = this.numArg(m['length.out'], null);
    if (lo !== null) { var r2 = []; for (var k = 0; k < lo; k++) r2.push(out[k % out.length]); res = r2; rn = null; }
    return new RV(x.type, res, rn);
  };
  BI.rev = function (args) { var x = args[0].value; return new RV(x.type, x.v.slice().reverse(), x.names ? x.names.slice().reverse() : null); };
  BI.sort = function (args) {
    var m = this.match(args, ['x', 'decreasing', 'na.last']);
    var x = m.x;
    if (isFactor(x)) { var lv = getAttr(x, 'levels'); var vals = x.v.filter(function (v) { return v !== null; }).sort(function (a, b) { return a - b; }); if (m.decreasing && this.truthy(m.decreasing)) vals.reverse(); var f = int(vals); f.attrs = { class: ['factor'], levels: lv }; return f; }
    if (x.type === 'list') throw this.err("'x' must be atomic");
    var idx = this.order([x], m.decreasing && this.truthy(m.decreasing), false);
    return new RV(x.type, idx.map(function (i) { return x.v[i]; }), x.names ? idx.map(function (i) { return x.names[i]; }) : null);
  };
  BI.order = function (args) {
    var m = this.match(args, ['...', 'decreasing', 'na.last']);
    var keys = m.rest.map(function (a) { return a.value; });
    if (!keys.length) return int([]);
    var idx = this.order(keys, m.decreasing && this.truthy(m.decreasing), m['na.last'] && m['na.last'].v[0] === false ? false : true);
    return int(idx.map(function (i) { return i + 1; }));
  };
  BI.rank = function (args) { var x = args[0].value, idx = this.order([x], false); var r = []; idx.forEach(function (i, k) { r[i] = k + 1; }); var v = this.asDoubles(x); var res = r.map(function (rk, i) { var same = idx.filter(function (j) { return v[j] === v[i]; }).map(function (j) { return r[j]; }); return same.reduce(function (a, b) { return a + b; }, 0) / same.length; }); return dbl(res, x.names); };
  BI.unique = function (args) {
    var x = args[0].value, seen = new Set(), out = [], self = this;
    if (isDF(x)) return x;
    if (isFactor(x)) { var f = copyV(x); f.v = x.v.filter(function (v) { var k = String(v); if (seen.has(k)) return false; seen.add(k); return true; }); f.names = null; return f; }
    x.v.forEach(function (v) { var k = x.type === 'list' ? self.deparse(v) : (v === null ? 'NA' : typeof v + ':' + v); if (!seen.has(k)) { seen.add(k); out.push(v); } });
    return new RV(x.type, out);
  };
  BI.duplicated = function (args) { var x = args[0].value, seen = new Set(); return lgl(x.v.map(function (v) { var k = String(v); if (seen.has(k)) return true; seen.add(k); return false; })); };
  BI.table = function (args) {
    var self = this, vecs = args.filter(function (a) { return !a.name || (a.name !== 'useNA' && a.name !== 'dnn'); }).map(function (a) { return a.value; });
    var x = vecs[0];
    if (isDF(x)) x = x.v[0];
    var levels;
    if (isFactor(x)) { levels = getAttr(x, 'levels'); x = this.factorToChar(x); }
    var vals = this.asChars(x).filter(function (v) { return v !== null; });
    if (!levels) {
      var u = Array.from(new Set(vals));
      if (x.type === 'double' || x.type === 'integer') u.sort(function (a, b) { return parseFloat(a) - parseFloat(b); });
      else if (x.type === 'logical') u.sort();
      else u.sort(strCollate);
      levels = u;
    }
    var counts = levels.map(function (l) { return vals.filter(function (v) { return v === l; }).length; });
    var r = int(counts, levels.slice());
    r.attrs = { class: ['table'] };
    var a0 = args[0];
    void self; void a0;
    return r;
  };
  BI.tabulate = function (args) { var v = this.asDoubles(args[0].value), n = Math.max.apply(null, v), out = []; for (var i = 1; i <= n; i++) out.push(v.filter(function (x) { return x === i; }).length); return int(out); };
  BI.which = function (args) {
    var x = args[0].value;
    if (x.type !== 'logical') throw this.err("argument to 'which' is not logical");
    var out = [], names = x.names ? [] : null;
    x.v.forEach(function (b, i) { if (b) { out.push(i + 1); if (names) names.push(x.names[i]); } });
    return int(out, names);
  };
  BI['which.max'] = function (args) { var v = this.asDoubles(args[0].value), best = -1; v.forEach(function (x, i) { if (x !== null && (best < 0 || x > v[best])) best = i; }); var x = args[0].value; return best < 0 ? int([]) : int([best + 1], x.names ? [x.names[best]] : null); };
  BI['which.min'] = function (args) { var v = this.asDoubles(args[0].value), best = -1; v.forEach(function (x, i) { if (x !== null && (best < 0 || x < v[best])) best = i; }); var x = args[0].value; return best < 0 ? int([]) : int([best + 1], x.names ? [x.names[best]] : null); };
  BI.any = function (args) { var self = this, naRm = false, vals = []; args.forEach(function (a) { if (a.name === 'na.rm') naRm = self.truthy(a.value); else vals = vals.concat(self.asLogicals(a.value)); }); if (vals.some(function (b) { return b === true; })) return lgl([true]); if (!naRm && vals.some(function (b) { return b === null; })) return lgl([null]); return lgl([false]); };
  BI.all = function (args) { var self = this, naRm = false, vals = []; args.forEach(function (a) { if (a.name === 'na.rm') naRm = self.truthy(a.value); else vals = vals.concat(self.asLogicals(a.value)); }); if (vals.some(function (b) { return b === false; })) return lgl([false]); if (!naRm && vals.some(function (b) { return b === null; })) return lgl([null]); return lgl([true]); };
  BI.xor = function (args) { var a = this.truthy(args[0].value), b = this.truthy(args[1].value); return lgl([a !== b]); };
  BI.isTRUE = function (args) { var x = args[0].value; return lgl([x.type === 'logical' && x.v.length === 1 && x.v[0] === true]); };
  BI.isFALSE = function (args) { var x = args[0].value; return lgl([x.type === 'logical' && x.v.length === 1 && x.v[0] === false]); };
  BI['is.na'] = function (args) { var x = args[0].value; if (x.type === 'list') return lgl(x.v.map(function (e) { return e.v && e.v.length === 1 && e.v[0] === null; })); var r = lgl(x.v.map(function (v) { return v === null || (typeof v === 'number' && v !== v); }), x.names); if (getAttr(x, 'dim')) setAttr(r, 'dim', getAttr(x, 'dim')); if (isDF(x)) return BI['is.na'].call(this, [{ value: this.unlist(x) }]); return r; };
  BI['is.nan'] = function (args) { return lgl(args[0].value.v.map(function (v) { return typeof v === 'number' && v !== v; })); };
  BI['is.finite'] = function (args) { return lgl(args[0].value.v.map(function (v) { return typeof v === 'number' && isFinite(v); })); };
  BI['is.infinite'] = function (args) { return lgl(args[0].value.v.map(function (v) { return v === Infinity || v === -Infinity; })); };
  BI['is.null'] = function (args) { return lgl([args[0].value.type === 'NULL']); };
  BI['is.numeric'] = function (args) { var t = args[0].value.type; return lgl([(t === 'double' || t === 'integer') && !isFactor(args[0].value)]); };
  BI['is.double'] = function (args) { return lgl([args[0].value.type === 'double']); };
  BI['is.integer'] = function (args) { return lgl([args[0].value.type === 'integer' && !isFactor(args[0].value)]); };
  BI['is.character'] = function (args) { return lgl([args[0].value.type === 'character']); };
  BI['is.logical'] = function (args) { return lgl([args[0].value.type === 'logical']); };
  BI['is.function'] = function (args) { return lgl([isFun(args[0].value)]); };
  BI['is.list'] = function (args) { return lgl([args[0].value.type === 'list']); };
  BI['is.vector'] = function (args) { var x = args[0].value; return lgl([x instanceof RV && x.type !== 'NULL' && (!x.attrs || Object.keys(x.attrs).length === 0)]); };
  BI['is.atomic'] = function (args) { var t = args[0].value.type; return lgl(['double', 'integer', 'character', 'logical'].indexOf(t) >= 0); };
  BI['is.data.frame'] = function (args) { return lgl([isDF(args[0].value)]); };
  BI['is.factor'] = function (args) { return lgl([isFactor(args[0].value)]); };
  BI['is.matrix'] = function (args) { var d = getAttr(args[0].value, 'dim'); return lgl([!!d && d.length === 2]); };
  BI['is.element'] = function (args) { return this.arith('%in%', args[0].value, args[1].value); };
  BI['as.numeric'] = BI['as.double'] = function (args) { var x = this.factorToChar(args[0].value); if (isFactor(args[0].value)) x = int(args[0].value.v); var r = dbl(this.asDoubles(x)); return r; };
  BI['as.integer'] = function (args) { var x = args[0].value; if (isFactor(x)) return int(x.v.slice()); return int(this.asDoubles(x).map(function (v) { return v === null || v !== v ? null : Math.trunc(v); })); };
  BI['as.character'] = function (args) { var x = this.factorToChar(args[0].value); if (x.type === 'list') { var self = this; return chr(x.v.map(function (e) { return e.v.length === 1 ? self.asChars(e)[0] : self.deparse(e); })); } return chr(this.asChars(x)); };
  BI['as.logical'] = function (args) { return lgl(this.asLogicals(this.factorToChar(args[0].value))); };
  BI['as.vector'] = function (args) { var x = copyV(args[0].value); x.attrs = null; var mode = args[1] ? this.scalarStr(args[1].value) : 'any'; if (mode === 'list') return this.coerce(x, 'list'); if (mode === 'character') return this.coerce(x, 'character'); if (mode === 'numeric') return this.coerce(x, 'double'); return x; };
  BI['as.list'] = function (args) { var x = args[0].value; if (x.type === 'list') return list(x.v.slice(), x.names ? x.names.slice() : null); if (x instanceof REnvV) { var ks = Array.from(x.env.vars.keys()); return list(ks.map(function (k) { return x.env.vars.get(k); }), ks); } var l = list(this.elements(x), x.names ? x.names.slice() : null); return l; };
  BI['as.factor'] = BI.factor = function (args) {
    var m = this.match(args, ['x', 'levels', 'labels', 'ordered']);
    var x = m.x || chr([]);
    if (isFactor(x) && !m.levels) return x;
    x = this.factorToChar(x);
    var vals = this.asChars(x), levels;
    if (m.levels) levels = this.asChars(m.levels);
    else {
      levels = Array.from(new Set(vals.filter(function (v) { return v !== null; })));
      if (x.type === 'double' || x.type === 'integer') levels.sort(function (a, b) { return parseFloat(a) - parseFloat(b); }); else levels.sort(strCollate);
    }
    var f = int(vals.map(function (v) { var i = levels.indexOf(v); return i < 0 ? null : i + 1; }), x.names);
    var labels = m.labels ? this.asChars(m.labels) : levels;
    f.attrs = { class: m.ordered && this.truthy(m.ordered) ? ['ordered', 'factor'] : ['factor'], levels: labels };
    return f;
  };
  BI.levels = function (args) { var l = getAttr(args[0].value, 'levels'); return l ? chr(l.slice()) : NULLV; };
  BI['levels<-'] = function (args) { var x = copyV(args[0].value); setAttr(x, 'levels', this.asChars(args[args.length - 1].value)); return x; };
  BI.nlevels = function (args) { var l = getAttr(args[0].value, 'levels'); return int([l ? l.length : 0]); };
  BI.droplevels = function (args) { return BI.factor.call(this, [{ value: this.factorToChar(args[0].value) }]); };
  BI.nchar = function (args) { var x = this.factorToChar(args[0].value); if (x.type === 'list') throw this.err("'nchar()' requires a character vector"); var r = int(this.asChars(x).map(function (s) { return s === null ? 2 : Array.from(s).length; }), x.names); return r; };
  BI.toupper = function (args) { var x = args[0].value; return chr(this.asChars(this.factorToChar(x)).map(function (s) { return s === null ? null : s.toUpperCase(); }), x.names); };
  BI.tolower = function (args) { var x = args[0].value; return chr(this.asChars(this.factorToChar(x)).map(function (s) { return s === null ? null : s.toLowerCase(); }), x.names); };
  BI.casefold = function (args) { var m = this.match(args, ['x', 'upper']); return m.upper && this.truthy(m.upper) ? BI.toupper.call(this, [{ value: m.x }]) : BI.tolower.call(this, [{ value: m.x }]); };
  BI.substr = function (args) {
    var m = this.match(args, ['x', 'start', 'stop']);
    var st = this.asDoubles(m.start), en = this.asDoubles(m.stop);
    return chr(this.asChars(this.factorToChar(m.x)).map(function (s, i) { if (s === null) return null; var a = Array.from(s), b = Math.max(1, st[i % st.length]), e = en[i % en.length]; return a.slice(b - 1, Math.max(b - 1, e)).join(''); }), m.x.names);
  };
  BI.substring = function (args) {
    var m = this.match(args, ['text', 'first', 'last']);
    var st = this.asDoubles(m.first), en = m.last ? this.asDoubles(m.last) : [1000000], s0 = this.asChars(this.factorToChar(m.text));
    var n = Math.max(s0.length, st.length, en.length), out = [];
    for (var i = 0; i < n; i++) { var s = s0[i % s0.length]; if (s === null) { out.push(null); continue; } var a = Array.from(s), b = Math.max(1, st[i % st.length]), e = en[i % en.length]; out.push(a.slice(b - 1, Math.max(b - 1, e)).join('')); }
    return chr(out);
  };
  BI['substr<-'] = function (args) {
    var m = this.match(args, ['x', 'start', 'stop', 'value']);
    var st = this.scalarNum(m.start), en = this.scalarNum(m.stop), val = this.asChars(m.value);
    return chr(this.asChars(m.x).map(function (s, i) { var v = val[i % val.length], a = Array.from(s), len = Math.min(en - st + 1, v.length, a.length - st + 1); for (var k = 0; k < len; k++) a[st - 1 + k] = v[k]; return a.join(''); }));
  };
  BI.strsplit = function (args) {
    var m = this.match(args, ['x', 'split', 'fixed', 'perl']);
    var sp = this.scalarStr(m.split), fixed = m.fixed && this.truthy(m.fixed), self = this;
    var x = this.factorToChar(m.x);
    if (x.type !== 'character') throw this.err('non-character argument');
    return list(x.v.map(function (s) {
      if (s === null) return chr([null]);
      if (sp === '') return chr(Array.from(s));
      var parts = s.split(rRegex(self, sp, fixed, false, false));
      if (parts.length && parts[parts.length - 1] === '') parts.pop();
      return chr(parts);
    }), x.names);
  };
  BI.sprintf = function (args) {
    var m = this.match(args, ['fmt', '...']);
    var fmts = this.asChars(m.fmt), rest = m.rest.map(function (a) { return a.value; });
    var n = fmts.length; rest.forEach(function (a) { n = Math.max(n, a.v.length); });
    if (rest.some(function (a) { return !a.v.length; })) return chr([]);
    var out = [];
    for (var i = 0; i < n; i++) out.push(this.sprintf1(fmts[i % fmts.length], rest, i));
    return chr(out);
  };
  BI.format = function (args) {
    var m = this.match(args, ['x', 'trim', 'digits', 'nsmall', 'justify', 'width', 'na.encode', 'scientific', 'big.mark']);
    var x = m.x, self = this;
    if (isDF(x)) return x;
    if (isFactor(x)) x = this.factorToChar(x);
    var digits = m.digits ? this.scalarNum(m.digits) : 7, nsmall = m.nsmall ? this.scalarNum(m.nsmall) : 0, width = m.width ? this.scalarNum(m.width) : 0;
    var bm = m['big.mark'] ? this.scalarStr(m['big.mark']) : '', sci = m.scientific ? this.truthy(m.scientific) : undefined;
    var strs;
    if (x.type === 'double') strs = formatReals(x.v, digits, { nsmall: nsmall, sci: sci === false ? false : sci });
    else if (x.type === 'list') strs = x.v.map(function (e) { return self.asChars(BI.format.call(self, [{ value: e }])).join(', '); });
    else strs = this.formatVec(x, false);
    if (bm) strs = strs.map(function (s) { return bigMark(s, bm); });
    var just = m.justify ? this.scalarStr(m.justify) : (x.type === 'character' ? 'left' : 'right');
    var w = width; strs.forEach(function (s) { w = Math.max(w, strW(s)); });
    if (!(m.trim && this.truthy(m.trim))) strs = strs.map(function (s) { return just === 'left' ? padRw(s, w) : just === 'centre' ? padRw(padLw(s, Math.floor((w + strW(s)) / 2)), w) : padLw(s, w); });
    var r = chr(strs, x.names);
    if (getAttr(x, 'dim')) setAttr(r, 'dim', getAttr(x, 'dim'));
    return r;
  };
  BI.formatC = function (args) {
    var m = this.match(args, ['x', 'width', 'digits', 'format', 'flag', 'mode', 'big.mark']);
    var fmt = m.format ? this.scalarStr(m.format) : (m.x.type === 'character' ? 's' : m.x.type === 'integer' ? 'd' : 'g');
    var digits = m.digits ? this.scalarNum(m.digits) : null, width = m.width ? this.scalarNum(m.width) : 0, flag = m.flag ? this.scalarStr(m.flag) : '';
    var bm = m['big.mark'] ? this.scalarStr(m['big.mark']) : '', self = this;
    var spec = '%' + flag + (width ? width : '') + (digits !== null && fmt !== 'd' && fmt !== 's' ? '.' + digits : '') + fmt;
    return chr(this.elements(m.x).map(function (e) { var s = self.sprintf1(spec, [fmt === 'd' ? dbl([Math.round(self.scalarNum(e))]) : e], 0); if (bm) { s = bigMark(s.trim(), bm); s = width ? padLw(s, width) : s; } return s; }));
  };
  BI.prettyNum = function (args) { var m = this.match(args, ['x', 'big.mark']); var bm = m['big.mark'] ? this.scalarStr(m['big.mark']) : ''; return chr(this.asChars(m.x).map(function (s) { return bigMark(s, bm); })); };
  BI.toString = function (args) { var m = this.match(args, ['x', 'collapse']); var sep = m.collapse ? this.scalarStr(m.collapse) : ', '; var self = this; return chr([this.asChars(this.factorToChar(m.x)).map(function (s) { return s === null ? 'NA' : s; }).join(sep)]); };
  BI.trimws = function (args) { var m = this.match(args, ['x', 'which']); var w = m.which ? this.scalarStr(m.which) : 'both'; return chr(this.asChars(m.x).map(function (s) { return s === null ? null : w === 'left' ? s.replace(/^\s+/, '') : w === 'right' ? s.replace(/\s+$/, '') : s.trim(); }), m.x.names); };
  BI.startsWith = function (args) { var p = this.asChars(args[1].value); return lgl(this.asChars(args[0].value).map(function (s, i) { return s === null ? null : s.startsWith(p[i % p.length]); })); };
  BI.endsWith = function (args) { var p = this.asChars(args[1].value); return lgl(this.asChars(args[0].value).map(function (s, i) { return s === null ? null : s.endsWith(p[i % p.length]); })); };
  BI.strtoi = function (args) { var m = this.match(args, ['x', 'base']); var b = m.base ? this.scalarNum(m.base) : 10; return int(this.asChars(m.x).map(function (s) { var v = parseInt(s, b); return isNaN(v) ? null : v; })); };
  BI.chartr = function (args) { var o = this.scalarStr(args[0].value), n = this.scalarStr(args[1].value); return chr(this.asChars(args[2].value).map(function (s) { return Array.from(s).map(function (c) { var i = o.indexOf(c); return i < 0 ? c : n[i]; }).join(''); })); };
  BI.strrep = function (args) { var t = this.asDoubles(args[1].value); return chr(this.asChars(args[0].value).map(function (s, i) { return s.repeat(t[i % t.length]); })); };
  BI.rev_string = null;
  function grepArgs(I, args) {
    var m = I.match(args, ['pattern', 'x', 'ignore.case', 'perl', 'value', 'fixed', 'useBytes', 'invert']);
    return { m: m, re: rRegex(I, I.scalarStr(m.pattern), m.fixed && I.truthy(m.fixed), m['ignore.case'] && I.truthy(m['ignore.case']), false), xs: I.asChars(I.factorToChar(m.x)) };
  }
  BI.grepl = function (args) { var g = grepArgs(this, args); return lgl(g.xs.map(function (s) { return s === null ? false : g.re.test(s); })); };
  BI.grep = function (args) { var g = grepArgs(this, args), inv = g.m.invert && this.truthy(g.m.invert); var idx = []; g.xs.forEach(function (s, i) { if (s !== null && g.re.test(s) !== inv) idx.push(i); }); if (g.m.value && this.truthy(g.m.value)) return chr(idx.map(function (i) { return g.xs[i]; })); return int(idx.map(function (i) { return i + 1; })); };
  BI.regexpr = function (args) { var g = grepArgs(this, args); var r = int(g.xs.map(function (s) { var mm = g.re.exec(s); return mm ? mm.index + 1 : -1; })); setAttr(r, 'match.length', g.xs.map(function (s) { var mm = g.re.exec(s); return mm ? mm[0].length : -1; })); return r; };
  BI.regmatches = function (args) {
    var x = this.asChars(args[0].value), md = args[1].value;
    if (md.type === 'list') return list(md.v.map(function (r, i) { return chr(r.v.map(function (st, k) { return st < 0 ? null : x[i].substr(st - 1, getAttr(r, 'match.length')[k]); }).filter(function (q) { return q !== null; })); }));
    var ml = getAttr(md, 'match.length');
    return chr(md.v.map(function (st, i) { return st < 0 ? null : x[i].substr(st - 1, ml[i]); }).filter(function (q) { return q !== null; }));
  };
  BI.gregexpr = function (args) {
    var m = this.match(args, ['pattern', 'text', 'ignore.case', 'perl', 'fixed']);
    var re = rRegex(this, this.scalarStr(m.pattern), m.fixed && this.truthy(m.fixed), m['ignore.case'] && this.truthy(m['ignore.case']), true);
    return list(this.asChars(m.text).map(function (s) { var st = [], ln = [], mm; re.lastIndex = 0; while ((mm = re.exec(s))) { st.push(mm.index + 1); ln.push(mm[0].length); if (!mm[0].length) re.lastIndex++; } var r = int(st.length ? st : [-1]); setAttr(r, 'match.length', ln.length ? ln : [-1]); return r; }));
  };
  function subImpl(I, args, global) {
    var m = I.match(args, ['pattern', 'replacement', 'x', 'ignore.case', 'perl', 'fixed', 'useBytes']);
    var fixed = m.fixed && I.truthy(m.fixed);
    var re = rRegex(I, I.scalarStr(m.pattern), fixed, m['ignore.case'] && I.truthy(m['ignore.case']), global);
    var rep = rRepl(I.scalarStr(m.replacement), fixed);
    var x = I.factorToChar(m.x);
    return chr(I.asChars(x).map(function (s) { return s === null ? null : s.replace(re, rep); }), x.names);
  }
  BI.sub = function (args) { return subImpl(this, args, false); };
  BI.gsub = function (args) { return subImpl(this, args, true); };
  BI.sprintf_ = null;
  BI.list = function (args) { var names = [], any = false; var vals = args.filter(function (a) { return !a.empty; }).map(function (a) { names.push(a.name || ''); if (a.name) any = true; return a.value; }); return list(vals, any ? names : null); };
  BI.vector = function (args) { var m = this.match(args, ['mode', 'length']); var mode = m.mode ? this.scalarStr(m.mode) : 'logical', n = m.length ? this.scalarNum(m.length) : 0, out = []; for (var i = 0; i < n; i++) out.push(mode === 'list' ? NULLV : mode === 'character' ? '' : mode === 'logical' ? false : 0); return new RV(mode === 'numeric' ? 'double' : mode, out); };
  BI.numeric = BI.double = function (args) { var n = args.length ? this.scalarNum(args[0].value) : 0, o = []; for (var i = 0; i < n; i++) o.push(0); return dbl(o); };
  BI.integer = function (args) { var n = args.length ? this.scalarNum(args[0].value) : 0, o = []; for (var i = 0; i < n; i++) o.push(0); return int(o); };
  BI.character = function (args) { var n = args.length ? this.scalarNum(args[0].value) : 0, o = []; for (var i = 0; i < n; i++) o.push(''); return chr(o); };
  BI.logical = function (args) { var n = args.length ? this.scalarNum(args[0].value) : 0, o = []; for (var i = 0; i < n; i++) o.push(false); return lgl(o); };
  BI.names = function (args) { var x = args[0].value; if (x instanceof REnvV) return chr(Array.from(x.env.vars.keys()).sort()); if (getAttr(x, 'dim') && getAttr(x, 'dimnames')) return getAttr(x, 'dimnames')[1] ? chr(getAttr(x, 'dimnames')[1]) : NULLV; return x.names ? chr(x.names.slice()) : NULLV; };
  BI['names<-'] = function (args) { var x = copyV(args[0].value), v = args[args.length - 1].value; if (v.type === 'NULL') { x.names = null; return x; } var nm = this.asChars(v); var out = []; for (var i = 0; i < x.v.length; i++) out.push(nm[i] === undefined ? null : nm[i]); x.names = out; return x; };
  BI.setNames = function (args) { return BI['names<-'].call(this, [args[0], { value: args.length > 1 ? args[1].value : NULLV }]); };
  BI.unname = function (args) { var x = copyV(args[0].value); x.names = null; return x; };
  BI.colnames = function (args) { var x = args[0].value; if (isDF(x)) return chr(x.names.slice()); var dn = getAttr(x, 'dimnames'); return dn && dn[1] ? chr(dn[1].slice()) : NULLV; };
  BI['colnames<-'] = BI['names<-'];
  var origColnamesSet = BI['colnames<-'];
  BI['colnames<-'] = function (args) { var x = args[0].value; if (getAttr(x, 'dim') && !isDF(x)) { var r = copyV(x), dn = (getAttr(r, 'dimnames') || [null, null]).slice(); dn[1] = this.asChars(args[args.length - 1].value); setAttr(r, 'dimnames', dn); return r; } return origColnamesSet.call(this, args); };
  BI.rownames = BI['row.names'] = function (args) { var x = args[0].value; if (isDF(x)) return chr(getAttr(x, 'rowNames').slice()); var dn = getAttr(x, 'dimnames'); return dn && dn[0] ? chr(dn[0].slice()) : NULLV; };
  BI['rownames<-'] = BI['row.names<-'] = function (args) { var x = copyV(args[0].value), v = args[args.length - 1].value; if (isDF(x)) { setAttr(x, 'rowNames', v.type === 'NULL' ? x.v[0].v.map(function (_, i) { return String(i + 1); }) : this.asChars(v)); return x; } var dn = (getAttr(x, 'dimnames') || [null, null]).slice(); dn[0] = v.type === 'NULL' ? null : this.asChars(v); setAttr(x, 'dimnames', dn); return x; };
  BI.dimnames = function (args) { var dn = getAttr(args[0].value, 'dimnames'); return dn ? list([dn[0] ? chr(dn[0]) : NULLV, dn[1] ? chr(dn[1]) : NULLV]) : NULLV; };
  BI['dimnames<-'] = function (args) { var x = copyV(args[0].value), v = args[args.length - 1].value, self = this; setAttr(x, 'dimnames', v.v.map(function (e) { return e.type === 'NULL' ? null : self.asChars(e); })); return x; };
  BI.unlist = function (args) { var m = this.match(args, ['x', 'recursive', 'use.names']); var r = this.unlist(m.x); if (m['use.names'] && !this.truthy(m['use.names'])) { r = copyV(r); r.names = null; } return r; };
  BI.lapply = function (args, env) {
    var m = this.match(args, ['X', 'FUN', '...']), f = this.getFun(m.FUN, env), self = this;
    var x = m.X, els = this.elements(x);
    return list(els.map(function (e) { return self.apply(f, [{ value: e }].concat(m.rest), env, null); }), x.names ? x.names.slice() : null);
  };
  BI.sapply = BI.vapply = function (args, env) {
    var m = this.match(args, ['X', 'FUN', 'FUN.VALUE', '...']), f = this.getFun(m.FUN, env), self = this;
    if (m['FUN.VALUE'] && isFun(m['FUN.VALUE'])) { var tmp = m.FUN; f = this.getFun(m['FUN.VALUE'], env); void tmp; }
    var x = m.X, els = this.elements(x);
    var extra = m.rest.filter(function (a) { return a.name !== 'USE.NAMES' && a.name !== 'simplify'; });
    var res = els.map(function (e) { return self.apply(f, [{ value: e }].concat(extra), env, null); });
    var names = x.names ? x.names.slice() : (x.type === 'character' ? x.v.slice() : null);
    var useNames = m.rest.filter(function (a) { return a.name === 'USE.NAMES'; });
    if (useNames.length && !this.truthy(useNames[0].value)) names = null;
    return this.simplify(res, names);
  };
  BI.mapply = function (args, env) {
    var m = this.match(args, ['FUN', '...']), f = this.getFun(m.FUN, env), self = this;
    var vecs = m.rest.filter(function (a) { return a.name !== 'SIMPLIFY' && a.name !== 'MoreArgs'; });
    var n = 0; vecs.forEach(function (a) { n = Math.max(n, a.value.v.length); });
    var res = [];
    for (var i = 0; i < n; i++) res.push(this.apply(f, vecs.map(function (a) { var els = self.elements(a.value); return { name: a.name, value: els[i % els.length] }; }), env, null));
    var first = vecs.length ? vecs[0].value : null;
    return this.simplify(res, first && first.names ? first.names : (first && first.type === 'character' ? first.v.slice() : null));
  };
  BI.Map = function (args, env) { var m = this.match(args, ['f', '...']), f = this.getFun(m.f, env), self = this; var n = 0; m.rest.forEach(function (a) { n = Math.max(n, a.value.v.length); }); var res = []; for (var i = 0; i < n; i++) res.push(this.apply(f, m.rest.map(function (a) { var els = self.elements(a.value); return { name: a.name, value: els[i % els.length] }; }), env, null)); var first = m.rest[0] && m.rest[0].value; return list(res, first && first.names ? first.names.slice() : (first && first.type === 'character' ? first.v.slice() : null)); };
  BI.Filter = function (args, env) { var f = this.getFun(args[0].value, env), x = args[1].value, self = this; var keep = this.elements(x).map(function (e) { return self.truthy(self.apply(f, [{ value: e }], env, null)); }); return new RV(x.type, x.v.filter(function (_, i) { return keep[i]; }), x.names ? x.names.filter(function (_, i) { return keep[i]; }) : null); };
  BI.Reduce = function (args, env) {
    var m = this.match(args, ['f', 'x', 'init', 'right', 'accumulate']), f = this.getFun(m.f, env), els = this.elements(m.x), self = this;
    if (m.right && this.truthy(m.right)) els = els.slice().reverse();
    var acc, start = 0, accs = [];
    if (m.init) acc = m.init; else { if (!els.length) return NULLV; acc = els[0]; start = 1; }
    accs.push(acc);
    for (var i = start; i < els.length; i++) { acc = m.right && this.truthy(m.right) ? this.apply(f, [{ value: els[i] }, { value: acc }], env) : this.apply(f, [{ value: acc }, { value: els[i] }], env); accs.push(acc); }
    if (m.accumulate && this.truthy(m.accumulate)) return this.simplify(accs, null);
    void self;
    return acc;
  };
  BI.Position = function (args, env) { var f = this.getFun(args[0].value, env), els = this.elements(args[1].value); for (var i = 0; i < els.length; i++) if (this.truthy(this.apply(f, [{ value: els[i] }], env))) return int([i + 1]); return int([null]); };
  BI.Find = function (args, env) { var f = this.getFun(args[0].value, env), els = this.elements(args[1].value); for (var i = 0; i < els.length; i++) if (this.truthy(this.apply(f, [{ value: els[i] }], env))) return els[i]; return NULLV; };
  BI['do.call'] = function (args, env) {
    var m = this.match(args, ['what', 'args']), f = this.getFun(m.what, env);
    var a = m.args || list([]);
    var list2 = a.type === 'list' ? a.v.map(function (v, i) { return { name: a.names && a.names[i] ? a.names[i] : undefined, value: v }; }) : this.elements(a).map(function (v) { return { value: v }; });
    return this.apply(f, list2, env, (m.what.type === 'character' ? m.what.v[0] : 'FUN') + '()');
  };
  BI.match = function (args) { var x = this.asChars(this.factorToChar(args[0].value)), t = this.asChars(this.factorToChar(args[1].value)); return int(x.map(function (v) { var i = t.indexOf(v); return i < 0 ? null : i + 1; })); };
  BI.setdiff = function (args) { var x = args[0].value, y = this.asChars(args[1].value), xs = this.asChars(x), seen = new Set(); var keep = xs.map(function (v) { if (y.indexOf(v) >= 0 || seen.has(v)) return false; seen.add(v); return true; }); return new RV(x.type, x.v.filter(function (_, i) { return keep[i]; })); };
  BI.union = function (args) { return BI.unique.call(this, [{ value: this.combine([args[0].value, args[1].value]) }]); };
  BI.intersect = function (args) { var x = args[0].value, y = this.asChars(args[1].value), xs = this.asChars(x), seen = new Set(); var keep = xs.map(function (v) { if (y.indexOf(v) < 0 || seen.has(v)) return false; seen.add(v); return true; }); return new RV(x.type === 'integer' && args[1].value.type === 'double' ? 'double' : x.type, x.v.filter(function (_, i) { return keep[i]; })); };
  BI.cumsum = function (args) { var x = args[0].value, s = 0, na = false; var r = this.asDoubles(x).map(function (v) { if (v === null || na) { na = true; return null; } s += v; return s; }); return x.type === 'integer' || x.type === 'logical' ? int(r) : dbl(r); };
  BI.cumprod = function (args) { var s = 1; return dbl(this.asDoubles(args[0].value).map(function (v) { if (v === null) return null; s *= v; return s; })); };
  BI.cummax = function (args) { var s = -Infinity; return dbl(this.asDoubles(args[0].value).map(function (v) { s = Math.max(s, v); return s; })); };
  BI.cummin = function (args) { var s = Infinity; return dbl(this.asDoubles(args[0].value).map(function (v) { s = Math.min(s, v); return s; })); };
  BI.diff = function (args) { var x = args[0].value, v = this.asDoubles(x), r = []; for (var i = 1; i < v.length; i++) r.push(v[i] === null || v[i - 1] === null ? null : v[i] - v[i - 1]); return x.type === 'integer' ? int(r) : dbl(r); };
  BI.pmin = function (args) { var self = this, vs = args.filter(function (a) { return a.name !== 'na.rm'; }).map(function (a) { return self.asDoubles(a.value); }), n = Math.max.apply(null, vs.map(function (v) { return v.length; })), r = []; for (var i = 0; i < n; i++) r.push(Math.min.apply(null, vs.map(function (v) { return v[i % v.length]; }))); return dbl(r); };
  BI.pmax = function (args) { var self = this, vs = args.filter(function (a) { return a.name !== 'na.rm'; }).map(function (a) { return self.asDoubles(a.value); }), n = Math.max.apply(null, vs.map(function (v) { return v.length; })), r = []; for (var i = 0; i < n; i++) r.push(Math.max.apply(null, vs.map(function (v) { return v[i % v.length]; }))); return dbl(r); };
  BI.ifelse = function (args) {
    var m = this.match(args, ['test', 'yes', 'no']);
    var t = this.asLogicals(m.test), yes = this.factorToChar(m.yes), no = this.factorToChar(m.no);
    var type = this.combineType(yes.type, no.type), Y = this.coerce(yes, type).v, N = this.coerce(no, type).v;
    var r = new RV(type, t.map(function (b, i) { return b === null ? null : b ? Y[i % Y.length] : N[i % N.length]; }), m.test.names);
    if (getAttr(m.test, 'dim')) setAttr(r, 'dim', getAttr(m.test, 'dim'));
    return r;
  };
  BI.head = function (args) {
    var m = this.match(args, ['x', 'n']), n = this.numArg(m.n, 6), x = m.x;
    if (isDF(x)) { var nr = this.dfNrow(x), k = n < 0 ? Math.max(0, nr + n) : Math.min(n, nr), idx = []; for (var i = 1; i <= k; i++) idx.push(i); return this.dfIndex(x, [{ value: int(idx) }, { empty: true }], false); }
    var len = x.v.length, kk = n < 0 ? Math.max(0, len + n) : Math.min(n, len);
    return new RV(x.type, x.v.slice(0, kk), x.names ? x.names.slice(0, kk) : null);
  };
  BI.tail = function (args) {
    var m = this.match(args, ['x', 'n']), n = this.numArg(m.n, 6), x = m.x;
    if (isDF(x)) { var nr = this.dfNrow(x), k = n < 0 ? Math.max(0, nr + n) : Math.min(n, nr), idx = []; for (var i = nr - k + 1; i <= nr; i++) idx.push(i); return this.dfIndex(x, [{ value: int(idx) }, { empty: true }], false); }
    var len = x.v.length, kk = n < 0 ? Math.max(0, len + n) : Math.min(n, len);
    return new RV(x.type, x.v.slice(len - kk), x.names ? x.names.slice(len - kk) : null);
  };
  BI.append = function (args) { var m = this.match(args, ['x', 'values', 'after']); var after = m.after ? this.scalarNum(m.after) : m.x.v.length; var a = this.subset(m.x, after > 0 ? int(m.x.v.map(function (_, i) { return i + 1; }).slice(0, after)) : int([])); var b = this.subset(m.x, int(m.x.v.map(function (_, i) { return i + 1; }).slice(after))); return this.combine([a, m.values, b]); };
  BI.identity = function (args) { return args[0].value; };
  BI.invisible = function (args) { var v = args.length ? args[0].value : NULLV; this.visible = false; return v; };
  BI.identical = function (args) { return lgl([this.deparse(args[0].value) === this.deparse(args[1].value) && args[0].value.type === args[1].value.type]); };
  BI['all.equal'] = function (args) { var a = this.asDoubles(args[0].value), b = this.asDoubles(args[1].value); if (a.length !== b.length) return chr(['Lengths differ']); var ok = a.every(function (x, i) { return Math.abs(x - b[i]) <= 1.5e-8 * Math.max(1, Math.abs(x)); }); return ok ? lgl([true]) : chr(['Mean relative difference']); };
  BI.nargs = function () { return int([0]); };
  BI.stop = function (args) {
    var m = this.match(args, ['...', 'call.']);
    var msg = m.rest.map(function (a) { return a.value; }).filter(Boolean).map(function (v) { return this.asChars(v).join(''); }, this).join('');
    if (m.rest.length === 1 && m.rest[0].value.type === 'list' && classOf(m.rest[0].value)) throw new CondSig(m.rest[0].value);
    var e = new RError(msg, this.callStack.length > 1 ? this.callStack[this.callStack.length - 2] : null);
    if (m['call.'] && !this.truthy(m['call.'])) e.call = null;
    throw e;
  };
  BI.warning = function (args) {
    var msg = args.filter(function (a) { return a.name !== 'call.' && a.name !== 'immediate.'; }).map(function (a) { return this.asChars(a.value).join(''); }, this).join('');
    var w = { msg: msg, call: this.callStack.length > 1 ? this.callStack[this.callStack.length - 2] : null };
    if (this.warnHandlers && this.warnHandlers.length) throw new CondSig(this.makeCond(msg, w.call, 'warning'));
    this.warnings.push(w);
    this.visible = false;
    return chr([msg]);
  };
  BI.message = function (args) { var msg = args.filter(function (a) { return a.name !== 'appendLF'; }).map(function (a) { return this.asChars(a.value).join(''); }, this).join(''); this.out += msg + '\n'; this.visible = false; return NULLV; };
  BI.simpleError = function (args) { return this.makeCond(this.scalarStr(args[0].value), null, 'error'); };
  BI.simpleCondition = function (args) { return this.makeCond(this.scalarStr(args[0].value), null, 'condition'); };
  BI.conditionMessage = function (args) { return this.dollar(args[0].value, 'message'); };
  BI.conditionCall = function (args) { return this.dollar(args[0].value, 'call'); };
  IP.makeCond = function (msg, call, kind) {
    var c = list([chr([msg]), call ? chr([call]) : NULLV], ['message', 'call']);
    setAttr(c, 'class', kind === 'error' ? ['simpleError', 'error', 'condition'] : kind === 'warning' ? ['simpleWarning', 'warning', 'condition'] : ['simpleCondition', 'condition']);
    return c;
  };
  BI.signalCondition = function (args) { throw new CondSig(args[0].value); };
  BI.readline = function (args) { var m = this.match(args, ['prompt']); if (m.prompt) this.out += this.scalarStr(m.prompt); var l = this.readLine(); return chr([l === null ? '' : l]); };
  BI.readLines = function (args) {
    var m = this.match(args, ['con', 'n', 'ok', 'warn', 'encoding']);
    var n = m.n ? this.scalarNum(m.n) : -1, con = m.con ? (m.con.type === 'character' ? m.con.v[0] : 'stdin') : 'stdin';
    if (con !== 'stdin' && !(m.con && getAttr(m.con, 'conn'))) throw this.err("cannot open file '" + con + "': No such file or directory");
    var out = [], l;
    while ((n < 0 || out.length < n) && (l = this.readLine()) !== null) out.push(l);
    return chr(out);
  };
  BI.file = function (args) { var r = chr([this.scalarStr(args[0].value)]); setAttr(r, 'conn', true); return r; };
  BI.stdin = function () { var r = chr(['stdin']); setAttr(r, 'conn', true); return r; };
  BI.close = function () { this.visible = false; return NULLV; };
  BI.scan = function (args) {
    var m = this.match(args, ['file', 'what', 'nmax', 'n', 'sep', 'quote', 'dec', 'skip', 'nlines', 'na.strings', 'flush', 'fill', 'strip.white', 'quiet']);
    var n = m.n ? this.scalarNum(m.n) : (m.nmax ? this.scalarNum(m.nmax) : -1), toks = [];
    var buf = this.scanBuf || [];
    while (n < 0 || toks.length < n) {
      if (!buf.length) { var l = this.readLine(); if (l === null) break; buf = l.trim() ? l.trim().split(m.sep ? this.scalarStr(m.sep) : /\s+/) : []; if (!buf.length && n < 0) continue; }
      if (buf.length) toks.push(buf.shift());
    }
    this.scanBuf = buf;
    if (!(m.quiet && this.truthy(m.quiet))) this.warnings.push({ msg: 'Read ' + toks.length + ' item' + (toks.length === 1 ? '' : 's'), call: null, note: true });
    if (m.what && m.what.type === 'character') return chr(toks);
    return dbl(this.asDoubles(chr(toks)));
  };
  BI.nchar_ = null;
  BI.class = function (args) {
    var x = args[0].value, c = classOf(x);
    if (c) return chr(c.slice());
    if (isFun(x)) return chr(['function']);
    if (x instanceof REnvV) return chr(['environment']);
    var d = getAttr(x, 'dim');
    if (d && d.length === 2) return chr(['matrix', 'array']);
    return chr([{ double: 'numeric', integer: 'integer', character: 'character', logical: 'logical', list: 'list', NULL: 'NULL' }[x.type]]);
  };
  BI['class<-'] = function (args) { var x = copyV(args[0].value), v = args[args.length - 1].value; setAttr(x, 'class', v.type === 'NULL' ? null : this.asChars(v)); return x; };
  BI.oldClass = BI.class;
  BI.inherits = function (args) { var c = this.asChars(BI.class.call(this, [args[0]])), w = this.asChars(args[1].value); return lgl([w.some(function (x) { return c.indexOf(x) >= 0; })]); };
  BI.unclass = function (args) { var x = copyV(args[0].value); if (x.attrs) { delete x.attrs.class; if (x.attrs.rowNames) delete x.attrs.rowNames; } return x; };
  BI.typeof = function (args) { var x = args[0].value; if (x instanceof RFun) return chr(['closure']); if (x instanceof RBuiltin) return chr(['builtin']); if (x instanceof REnvV) return chr(['environment']); return chr([x.type]); };
  BI.mode = function (args) { var x = args[0].value; if (isFun(x)) return chr(['function']); return chr([{ double: 'numeric', integer: 'numeric', character: 'character', logical: 'logical', list: 'list', NULL: 'NULL' }[x.type]]); };
  BI.attr = function (args) { var x = args[0].value, k = this.scalarStr(args[1].value); if (k === 'names') return x.names ? chr(x.names) : NULLV; if (k === 'class') return BI.class.call(this, [args[0]]); var a = getAttr(x, k); if (a === undefined) return NULLV; return a instanceof RV ? a : Array.isArray(a) ? (typeof a[0] === 'number' ? int(a) : chr(a)) : chr([String(a)]); };
  BI['attr<-'] = function (args) { var x = copyV(args[0].value), k = this.scalarStr(args[1].value), v = args[args.length - 1].value; if (k === 'names') return BI['names<-'].call(this, [{ value: x }, { value: v }]); if (k === 'class') return BI['class<-'].call(this, [{ value: x }, { value: v }]); if (k === 'dim') { setAttr(x, 'dim', this.asDoubles(v)); return x; } setAttr(x, k, v.type === 'NULL' ? null : v); return x; };
  BI.attributes = function (args) { var x = args[0].value, names = [], vals = []; if (x.names) { names.push('names'); vals.push(chr(x.names)); } if (x.attrs) for (var k in x.attrs) { if (k === 'printDigits') continue; names.push(k === 'rowNames' ? 'row.names' : k); var a = x.attrs[k]; vals.push(a instanceof RV ? a : Array.isArray(a) ? (typeof a[0] === 'number' ? int(a) : chr(a)) : chr([String(a)])); } return vals.length ? list(vals, names) : NULLV; };
  BI.structure = function (args) { var x = copyV(args[0].value), self = this; args.slice(1).forEach(function (a) { if (a.name === 'class') setAttr(x, 'class', self.asChars(a.value)); else if (a.name === 'names') x.names = self.asChars(a.value); else if (a.name === 'dim') setAttr(x, 'dim', self.asDoubles(a.value)); else setAttr(x, a.name, a.value); }); return x; };
  BI.UseMethod = null;
  BI.matrix = function (args) {
    var m = this.match(args, ['data', 'nrow', 'ncol', 'byrow', 'dimnames']);
    var data = m.data || lgl([null]), len = data.v.length;
    var nr = m.nrow ? this.scalarNum(m.nrow) : null, nc = m.ncol ? this.scalarNum(m.ncol) : null;
    if (nr === null && nc === null) { nr = len; nc = 1; }
    else if (nr === null) nr = Math.ceil(len / nc);
    else if (nc === null) nc = Math.ceil(len / nr);
    var total = nr * nc, vals = [];
    if (len && total % len && len % nr && len % nc) this.warn('data length [' + len + '] is not a sub-multiple or multiple of the number of rows [' + nr + ']');
    var byrow = m.byrow && this.truthy(m.byrow);
    for (var c = 0; c < nc; c++) for (var r = 0; r < nr; r++) { var k = byrow ? r * nc + c : c * nr + r; vals.push(len ? data.v[k % len] : null); }
    var res = new RV(data.type, vals); setAttr(res, 'dim', [nr, nc]);
    if (m.dimnames && m.dimnames.type === 'list') { var self = this; setAttr(res, 'dimnames', m.dimnames.v.map(function (e) { return e.type === 'NULL' ? null : self.asChars(e); })); }
    return res;
  };
  BI.array = function (args) { var m = this.match(args, ['data', 'dim']); var d = this.asDoubles(m.dim); if (d.length === 2) return BI.matrix.call(this, [{ value: m.data }, { name: 'nrow', value: dbl([d[0]]) }, { name: 'ncol', value: dbl([d[1]]) }]); var r = copyV(m.data); return r; };
  BI.dim = function (args) { var x = args[0].value; if (isDF(x)) return int([this.dfNrow(x), x.v.length]); var d = getAttr(x, 'dim'); return d ? int(d.slice()) : NULLV; };
  BI['dim<-'] = function (args) { var x = copyV(args[0].value), d = this.asDoubles(args[args.length - 1].value); if (d[0] * d[1] !== x.v.length) throw this.err('dims [product ' + (d[0] * d[1]) + '] do not match the length of object [' + x.v.length + ']'); x.names = null; setAttr(x, 'dim', d); return x; };
  BI.nrow = function (args) { var x = args[0].value; if (isDF(x)) return int([this.dfNrow(x)]); var d = getAttr(x, 'dim'); return d ? int([d[0]]) : NULLV; };
  BI.ncol = function (args) { var x = args[0].value; if (isDF(x)) return int([x.v.length]); var d = getAttr(x, 'dim'); return d ? int([d[1]]) : NULLV; };
  BI.NROW = function (args) { var x = args[0].value; if (isDF(x)) return int([this.dfNrow(x)]); var d = getAttr(x, 'dim'); return int([d ? d[0] : x.v.length]); };
  BI.NCOL = function (args) { var x = args[0].value; if (isDF(x)) return int([x.v.length]); var d = getAttr(x, 'dim'); return int([d ? d[1] : 1]); };
  BI.t = function (args) {
    var x = args[0].value, d = getAttr(x, 'dim') || [1, x.v.length];
    if (!getAttr(x, 'dim')) { var r0 = new RV(x.type, x.v.slice()); setAttr(r0, 'dim', [1, x.v.length]); if (x.names) setAttr(r0, 'dimnames', [null, x.names.slice()]); return r0; }
    var nr = d[0], nc = d[1], out = [];
    for (var r = 0; r < nr; r++) for (var c = 0; c < nc; c++) out.push(x.v[c * nr + r]);
    var res = new RV(x.type, out); setAttr(res, 'dim', [nc, nr]);
    var dn = getAttr(x, 'dimnames'); if (dn) setAttr(res, 'dimnames', [dn[1], dn[0]]);
    return res;
  };
  function bindImpl(I, args, byCol) {
    var items = args.filter(function (a) { return a.name !== 'stringsAsFactors' && a.name !== 'deparse.level'; });
    if (items.some(function (a) { return isDF(a.value); })) {
      if (!byCol) {
        var base = items[0].value, cols = base.v.map(function (c) { return [c]; });
        items.slice(1).forEach(function (a) { var v = a.value; base.names.forEach(function (nm, k) { var src = isDF(v) ? v.v[v.names.indexOf(nm) >= 0 ? v.names.indexOf(nm) : k] : v.type === 'list' ? (v.names && v.names.indexOf(nm) >= 0 ? v.v[v.names.indexOf(nm)] : v.v[k]) : new RV(v.type, [v.v[k]]); cols[k].push(src); }); });
        var newCols = cols.map(function (parts) { var c = I.combine(parts.map(function (p) { return I.factorToChar(p); })); c.names = null; return c; });
        return I.makeDF(newCols, base.names.slice(), null);
      }
      var allCols = [], allNames = [];
      items.forEach(function (a) { var v = a.value; if (isDF(v)) { allCols = allCols.concat(v.v); allNames = allNames.concat(v.names); } else { allCols.push(v); allNames.push(a.name || 'V' + (allCols.length)); } });
      return I.makeDF(allCols, allNames, null);
    }
    var vecs = items.map(function (a) { return a.value; }), names = items.map(function (a) { return a.name || null; });
    var parts = [];
    vecs.forEach(function (v, i) {
      var d = getAttr(v, 'dim');
      if (d) { if (byCol) for (var c = 0; c < d[1]; c++) parts.push({ v: v.v.slice(c * d[0], (c + 1) * d[0]), name: null }); else for (var r = 0; r < d[0]; r++) { var row = []; for (var c2 = 0; c2 < d[1]; c2++) row.push(v.v[c2 * d[0] + r]); parts.push({ v: row, name: null }); } }
      else parts.push({ v: v.v.slice(), name: names[i], vn: v.names });
    });
    var len = Math.max.apply(null, parts.map(function (p) { return p.v.length; }));
    var type = 'logical'; vecs.forEach(function (v) { if (RANK[v.type] > RANK[type]) type = v.type; });
    var out = [];
    if (byCol) parts.forEach(function (p) { for (var r = 0; r < len; r++) out.push(p.v[r % p.v.length]); });
    else for (var c = 0; c < len; c++) parts.forEach(function (p) { out.push(p.v[c % p.v.length]); });
    var res = I.coerce(new RV(vecs[0].type, out), type);
    res = new RV(type, res.v);
    setAttr(res, 'dim', byCol ? [len, parts.length] : [parts.length, len]);
    var pn = parts.some(function (p) { return p.name; }) ? parts.map(function (p) { return p.name || ''; }) : null;
    var other = parts[0].vn || null;
    if (pn || other) setAttr(res, 'dimnames', byCol ? [other, pn] : [pn, other]);
    return res;
  }
  BI.cbind = function (args) { return bindImpl(this, args, true); };
  BI.rbind = function (args) { return bindImpl(this, args, false); };
  BI.apply = function (args, env) {
    var m = this.match(args, ['X', 'MARGIN', 'FUN', '...']), x = m.X, f = this.getFun(m.FUN, env), mar = this.scalarNum(m.MARGIN), self = this;
    if (isDF(x)) x = this.dfToMatrix(x);
    var d = getAttr(x, 'dim'), nr = d[0], nc = d[1], res = [], dn = getAttr(x, 'dimnames') || [null, null];
    if (mar === 1) for (var r = 0; r < nr; r++) { var row = []; for (var c = 0; c < nc; c++) row.push(x.v[c * nr + r]); var rv = new RV(x.type, row, dn[1]); res.push(self.apply(f, [{ value: rv }].concat(m.rest), env)); }
    else for (var c2 = 0; c2 < nc; c2++) { var cv = new RV(x.type, x.v.slice(c2 * nr, (c2 + 1) * nr), dn[0]); res.push(self.apply(f, [{ value: cv }].concat(m.rest), env)); }
    return this.simplify(res, mar === 1 ? dn[0] : dn[1]);
  };
  IP.dfToMatrix = function (df) {
    var self = this, type = 'logical'; df.v.forEach(function (c) { if (RANK[c.type] > RANK[type]) type = c.type; });
    var vals = []; df.v.forEach(function (c) { vals = vals.concat(self.coerce(self.factorToChar(c), type).v); });
    var r = new RV(type, vals); setAttr(r, 'dim', [this.dfNrow(df), df.v.length]); setAttr(r, 'dimnames', [getAttr(df, 'rowNames').slice(), df.names.slice()]); return r;
  };
  BI['as.matrix'] = function (args) { var x = args[0].value; if (isDF(x)) return this.dfToMatrix(x); if (getAttr(x, 'dim')) return x; var r = copyV(x); r.names = null; setAttr(r, 'dim', [x.v.length, 1]); if (x.names) setAttr(r, 'dimnames', [x.names.slice(), null]); return r; };
  function marginal(name, byRow, mean) {
    BI[name] = function (args) {
      var m = this.match(args, ['x', 'na.rm']), x = m.x, naRm = m['na.rm'] && this.truthy(m['na.rm']);
      if (isDF(x)) x = this.dfToMatrix(x);
      var d = getAttr(x, 'dim'); if (!d) throw this.err("'x' must be an array of at least two dimensions");
      var v = this.asDoubles(x), nr = d[0], nc = d[1], out = [], dn = getAttr(x, 'dimnames') || [null, null];
      var n1 = byRow ? nr : nc, n2 = byRow ? nc : nr;
      for (var i = 0; i < n1; i++) { var s = 0, cnt = 0, na = false; for (var j = 0; j < n2; j++) { var q = byRow ? v[j * nr + i] : v[i * nr + j]; if (q === null) { if (!naRm) na = true; continue; } s += q; cnt++; } out.push(na ? null : mean ? s / cnt : s); }
      return dbl(out, byRow ? dn[0] : dn[1]);
    };
  }
  marginal('rowSums', true, false); marginal('colSums', false, false); marginal('rowMeans', true, true); marginal('colMeans', false, true);
  BI.outer = function (args, env) { var f = args.length > 2 ? this.getFun(args[2].value, env) : null; return this.outer(args[0].value, args[1].value, f); };
  BI.diag = function (args) { var n = this.scalarNum(args[0].value), v = []; for (var c = 0; c < n; c++) for (var r = 0; r < n; r++) v.push(r === c ? 1 : 0); var res = dbl(v); setAttr(res, 'dim', [n, n]); return res; };
  BI['data.frame'] = function (args) {
    var self = this, cols = [], names = [];
    args.forEach(function (a, i) {
      if (a.name === 'stringsAsFactors' || a.name === 'check.names' || a.name === 'row.names') return;
      var v = a.value;
      if (isDF(v)) { cols = cols.concat(v.v); names = names.concat(v.names); return; }
      if (v.type === 'list') { v.v.forEach(function (c, k) { cols.push(c); names.push(v.names ? v.names[k] : 'V' + (cols.length)); }); return; }
      var c = copyV(v); c.names = null; if (c.attrs && !isFactor(c)) c.attrs = null;
      cols.push(c); names.push(a.name || self.argLabel(i));
    });
    var saf = args.filter(function (a) { return a.name === 'stringsAsFactors'; });
    var n = 0; cols.forEach(function (c) { n = Math.max(n, c.v.length); });
    cols = cols.map(function (c, i) {
      if (c.v.length === n) return c;
      if (!c.v.length || n % c.v.length) throw self.err('arguments imply differing number of rows: ' + cols.map(function (q) { return q.v.length; }).join(', '));
      var r = []; for (var k = 0; k < n; k++) r.push(c.v[k % c.v.length]); var nc = new RV(c.type, r); nc.attrs = c.attrs; return nc;
    });
    if (saf.length && this.truthy(saf[0].value)) cols = cols.map(function (c) { return c.type === 'character' ? BI.factor.call(self, [{ value: c }]) : c; });
    var rnArg = args.filter(function (a) { return a.name === 'row.names'; });
    return this.makeDF(cols, names, rnArg.length ? this.asChars(rnArg[0].value) : null);
  };
  IP.argLabel = function (i) { return 'V' + (i + 1); };
  BI['as.data.frame'] = function (args) { var x = args[0].value; if (isDF(x)) return x; if (getAttr(x, 'dim')) { var d = getAttr(x, 'dim'), dn = getAttr(x, 'dimnames') || [null, null], cols = []; for (var c = 0; c < d[1]; c++) cols.push(new RV(x.type, x.v.slice(c * d[0], (c + 1) * d[0]))); return this.makeDF(cols, dn[1] || cols.map(function (_, i) { return 'V' + (i + 1); }), dn[0]); } return BI['data.frame'].call(this, args); };
  BI.str = function (args) {
    var x = args[0].value, self = this;
    var line = function (v) {
      var tn = isFactor(v) ? 'Factor w/ ' + getAttr(v, 'levels').length + ' level' + (getAttr(v, 'levels').length === 1 ? '' : 's') + ' ' + getAttr(v, 'levels').slice(0, 5).map(function (l) { return '"' + l + '"'; }).join(',') + ':' : { double: 'num', integer: 'int', character: 'chr', logical: 'logi' }[v.type];
      var items = v.type === 'character' ? v.v.slice(0, 10).map(function (s) { return s === null ? 'NA' : self.quoteStr(s); }) : v.type === 'double' ? v.v.slice(0, 10).map(function (q) { return q === null ? 'NA' : formatReals([q], 3)[0]; }) : self.formatVec(new RV(v.type, v.v.slice(0, 10)), false);
      var dims = v.v.length === 1 ? '' : '[1:' + v.v.length + '] ';
      return tn + ' ' + (isDF(x) ? '' : dims) + items.join(' ') + (v.v.length > 10 ? ' ...' : '');
    };
    if (isDF(x)) {
      this.out += "'data.frame':\t" + this.dfNrow(x) + ' obs. of  ' + x.v.length + ' variable' + (x.v.length === 1 ? '' : 's') + ':\n';
      var w = 0; x.names.forEach(function (n) { w = Math.max(w, n.length); });
      x.v.forEach(function (c, i) { self.out += ' $ ' + padR(x.names[i], w) + ': ' + line(c).replace(/^(\w+) /, '$1  ') + '\n'; });
    } else if (x.type === 'list') {
      this.out += 'List of ' + x.v.length + '\n';
      var lw = 0; if (x.names) x.names.forEach(function (n) { lw = Math.max(lw, n.length); });
      x.v.forEach(function (c, i) { self.out += ' $ ' + padR(x.names ? x.names[i] : '', lw) + ': ' + (c.type === 'list' ? 'List of ' + c.v.length : isFun(c) ? 'function ()  ' : line(c)) + '\n'; });
    } else if (isFun(x)) this.out += 'function (' + (x.params || []).map(function (p) { return p.name; }).join(', ') + ')  \n';
    else if (x.type === 'NULL') this.out += ' NULL\n';
    else this.out += ' ' + line(x) + '\n';
    this.visible = false;
    return NULLV;
  };
  BI.merge = null;
  BI.sample = function (args) {
    var m = this.match(args, ['x', 'size', 'replace', 'prob']);
    var x = m.x;
    if ((x.type === 'double' || x.type === 'integer') && x.v.length === 1 && x.v[0] >= 1) { var n = x.v[0], o = []; for (var i = 1; i <= n; i++) o.push(i); x = int(o); }
    var size = m.size ? this.scalarNum(m.size) : x.v.length, rep = m.replace && this.truthy(m.replace), pool = x.v.slice(), out = [];
    if (!rep && size > pool.length) throw this.err("cannot take a sample larger than the population when 'replace = FALSE'");
    for (var k = 0; k < size; k++) { var j = Math.floor(Math.random() * pool.length); out.push(pool[j]); if (!rep) pool.splice(j, 1); }
    return new RV(x.type, out);
  };
  BI['set.seed'] = function () { this.visible = false; return NULLV; };
  BI.runif = function (args) { var m = this.match(args, ['n', 'min', 'max']); var n = this.scalarNum(m.n), lo = this.numArg(m.min, 0), hi = this.numArg(m.max, 1), o = []; for (var i = 0; i < n; i++) o.push(lo + Math.random() * (hi - lo)); return dbl(o); };
  BI.rnorm = function (args) { var m = this.match(args, ['n', 'mean', 'sd']); var n = this.scalarNum(m.n), mu = this.numArg(m.mean, 0), sd = this.numArg(m.sd, 1), o = []; for (var i = 0; i < n; i++) { var u = 1 - Math.random(), v = Math.random(); o.push(mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)); } return dbl(o); };
  BI.rbinom = function (args) { var n = this.scalarNum(args[0].value), size = this.scalarNum(args[1].value), p = this.scalarNum(args[2].value), o = []; for (var i = 0; i < n; i++) { var c = 0; for (var k = 0; k < size; k++) if (Math.random() < p) c++; o.push(c); } return int(o); };
  BI['Sys.time'] = function () { var r = dbl([Date.now() / 1000]); setAttr(r, 'class', ['POSIXct']); return r; };
  BI['Sys.Date'] = function () { var d = new Date(); return chr([d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2)]); };
  BI['format.POSIXct'] = null;
  BI['Sys.getenv'] = function () { return chr(['']); };
  BI['Sys.sleep'] = function () { this.visible = false; return NULLV; };
  BI.library = BI.require = BI.suppressPackageStartupMessages = function () { this.visible = false; return NULLV; };
  BI.options = function () { this.visible = false; return list([]); };
  BI.nchar2 = null;
  BI.environment = function () { return new REnvV(this.global); };
  BI['new.env'] = function () { return new REnvV(new Env(this.global)); };
  BI.globalenv = function () { return new REnvV(this.global); };
  BI.assign = function (args, env) { var m = this.match(args, ['x', 'value', 'pos', 'envir']); var e = m.envir instanceof REnvV ? m.envir.env : env; e.vars.set(this.scalarStr(m.x), m.value); this.visible = false; return m.value; };
  BI.get = function (args, env) { var m = this.match(args, ['x', 'envir', 'mode']); var nm = this.scalarStr(m.x), e = m.envir instanceof REnvV ? m.envir.env : env; var v = e.get(nm); if (v === undefined) throw this.err("object '" + nm + "' not found"); return v; };
  BI.exists = function (args, env) { var m = this.match(args, ['x', 'where', 'envir']); var e = m.envir instanceof REnvV ? m.envir.env : env; return lgl([e.has(this.scalarStr(m.x))]); };
  BI.rm = null;
  BI.ls = function (args, env) { return chr(Array.from(this.global.vars.keys()).filter(function (k) { return k[0] !== '.'; }).sort()); };
  BI.nlevels_ = null;
  BI.Recall = null;
  BI.Negate = function (args, env) { var f = this.getFun(args[0].value, env), self = this; return new RBuiltin('negated', function (a) { return lgl(self.asLogicals(self.apply(f, a, env)).map(function (b) { return b === null ? null : !b; })); }); };
  BI.Vectorize = function (args) { return args[0].value; };
  BI.max_ = null;
  BI.interaction = null;
  BI.nchar3 = null;
  BI.months = null;
  BI.make_names = null;
  BI.abs_ = null;
  BI.rowsum = null;
  BI.crossprod = null;
  BI.det = null;
  BI.solve = null;
  BI.is_numeric = null;
  BI.rev_ = null;
  BI.mean_ = null;
  BI.bitwAnd = function (args) { return int([this.scalarNum(args[0].value) & this.scalarNum(args[1].value)]); };
  BI.bitwOr = function (args) { return int([this.scalarNum(args[0].value) | this.scalarNum(args[1].value)]); };
  BI.utf8ToInt = function (args) { return int(Array.from(this.scalarStr(args[0].value)).map(function (c) { return c.codePointAt(0); })); };
  BI.intToUtf8 = function (args) { var m = this.match(args, ['x', 'multiple']); var cps = this.asDoubles(m.x); if (m.multiple && this.truthy(m.multiple)) return chr(cps.map(function (c) { return String.fromCodePoint(c); })); return chr([cps.map(function (c) { return String.fromCodePoint(c); }).join('')]); };
  BI.chartr_ = null;
  BI.nchar4 = null;
  BI.rev2 = null;
  BI.emptyenv = function () { return new REnvV(new Env(null)); };
  BI['sys.call'] = function () { return chr([this.callStack.length > 1 ? this.callStack[this.callStack.length - 2] : '']); };
  BI['sys.function'] = null;
  BI.deparse = function (args) { return chr([this.deparse(args[0].value)]); };
  BI.dput = function (args) { this.out += this.deparse(args[0].value) + '\n'; this.visible = false; return args[0].value; };
  BI.nchar5 = null;
  BI.max2 = null;
  BI.trimws2 = null;
  BI.Recall2 = null;
  BI.mapply2 = null;
  BI.isTRUE2 = null;
  BI.rowSums2 = null;
  BI.exp2 = null;
  BI['%||%'] = function (args) { var a = args[0].value; return a.type === 'NULL' ? args[1].value : a; };
  Object.keys(BI).forEach(function (k) { if (BI[k] === null) delete BI[k]; });

  /* Special (lazy) functions */
  SP.quote = function (argNodes) { return chr([this.srcOf(argNodes[0].value)]); };
  SP.missing = function (argNodes, env) { var nm = argNodes[0].value.name, v = env.vars.get(nm); return lgl([!!v && (v.missingArg || (v.promise && v.defaulted))]); };
  SP['return'] = function (argNodes, env) {
    var v = argNodes.length ? this.eval(argNodes[0].value, env) : NULLV;
    var fenv = env;
    var rs = new RetSig(v, fenv);
    rs.visible = this.visible;
    throw rs;
  };
  SP['function'] = null;
  SP.switch = function (argNodes, env) {
    if (!argNodes.length) throw this.err("'EXPR' is missing");
    var x = this.eval(argNodes[0].value, env), rest = argNodes.slice(1);
    if (x.v.length !== 1) throw this.err('EXPR must be a length 1 vector');
    if (x.type === 'character') {
      var key = x.v[0];
      for (var i = 0; i < rest.length; i++) {
        if (rest[i].name === key) {
          for (var j = i; j < rest.length; j++) if (rest[j].value) return this.eval(rest[j].value, env);
          return NULLV;
        }
      }
      var dflt = rest.filter(function (a) { return !a.name; });
      if (dflt.length) return this.eval(dflt[0].value, env);
      this.visible = false;
      return NULLV;
    }
    var k = Math.trunc(this.scalarNum(x));
    if (k >= 1 && k <= rest.length && rest[k - 1].value) return this.eval(rest[k - 1].value, env);
    this.visible = false;
    return NULLV;
  };
  SP.tryCatch = function (argNodes, env) {
    var expr = null, handlers = {}, fin = null, self = this;
    argNodes.forEach(function (a) { if (!a.name || a.name === 'expr') { if (!expr) expr = a.value; } else if (a.name === 'finally') fin = a.value; else handlers[a.name] = a.value; });
    var pushedWarn = !!handlers.warning;
    if (pushedWarn) { this.warnHandlers = this.warnHandlers || []; this.warnHandlers.push(1); }
    var depthSave = this.callStack.length, warnCount = this.warnings.length;
    try {
      return expr ? this.eval(expr, env) : NULLV;
    } catch (e) {
      var cond = null;
      if (e instanceof RError) cond = this.makeCond(e.message, e.call, 'error');
      else if (e instanceof CondSig) cond = e.cond;
      else throw e;
      this.callStack.length = depthSave;
      var cls = classOf(cond) || [];
      for (var i = 0; i < cls.length; i++) {
        if (handlers[cls[i]]) {
          if (pushedWarn) { this.warnHandlers.pop(); pushedWarn = false; }
          var h = this.eval(handlers[cls[i]], env);
          return isFun(h) ? this.apply(h, [{ value: cond }], env, null) : h;
        }
      }
      throw e;
    } finally {
      if (pushedWarn) this.warnHandlers.pop();
      void warnCount;
      if (fin) this.eval(fin, env);
      void self;
    }
  };
  SP.try = function (argNodes, env) {
    var silent = argNodes.length > 1 && this.truthy(this.eval(argNodes[1].value, env));
    var depthSave = this.callStack.length;
    try { return this.eval(argNodes[0].value, env); }
    catch (e) {
      if (!(e instanceof RError)) throw e;
      this.callStack.length = depthSave;
      if (!silent) this.out += 'Error in ' + (e.call || 'try') + ' : ' + e.message + '\n';
      var r = chr(['Error in ' + (e.call || 'try') + ' : ' + e.message + '\n']); setAttr(r, 'class', ['try-error']); this.visible = false; return r;
    }
  };
  SP.suppressWarnings = function (argNodes, env) { var n = this.warnings.length; try { return this.eval(argNodes[0].value, env); } finally { this.warnings.length = n; } };
  SP.suppressMessages = function (argNodes, env) { var o = this.out; var v = this.eval(argNodes[0].value, env); void o; return v; };
  SP.UseMethod = function (argNodes, env) {
    var generic = this.scalarStr(this.eval(argNodes[0].value, env));
    // the object is the first argument of the calling function
    var fnEnv = env, firstName = null;
    var callerFn = this.currentFn && this.currentFn.length ? this.currentFn[this.currentFn.length - 1] : null;
    if (callerFn && callerFn.params.length) firstName = callerFn.params[0].name;
    var obj = argNodes.length > 1 ? this.eval(argNodes[1].value, env) : (firstName ? this.eval({ t: 'sym', name: firstName }, env) : NULLV);
    var cls = this.asChars(BI.class.call(this, [{ value: obj }])).concat(['default']);
    if (obj.type === 'double' || obj.type === 'integer') cls.splice(cls.length - 1, 0, 'numeric');
    for (var i = 0; i < cls.length; i++) {
      var m = this.lookupFun(generic + '.' + cls[i], env);
      if (m) {
        var args = callerFn ? callerFn.params.map(function (p) { var v = fnEnv.vars.get(p.name); if (p.name === '...') return null; if (v && v.promise) v = this.forcePromise(v); if (v && v.missingArg) return null; return { name: p.name === firstName ? undefined : p.name, value: v }; }, this).filter(Boolean) : [{ value: obj }];
        var dots = fnEnv.vars.get('...');
        if (dots && dots.dots) args = args.concat(dots.dots);
        var rv = this.apply(m, args, env, generic + '.' + cls[i] + '()');
        throw new RetSig(rv, env);
      }
    }
    throw this.err("no applicable method for '" + generic + "' applied to an object of class \"" + cls[0] + '"');
  };
  SP.NextMethod = function () { throw this.err('NextMethod is not supported in this learning version'); };
  SP.subset = function (argNodes, env) {
    var df = this.eval(argNodes[0].value, env), cond = null, sel = null;
    argNodes.slice(1).forEach(function (a, i) { if (a.name === 'select') sel = a.value; else if (!a.name || a.name === 'subset') { if (!cond) cond = a.value; } });
    if (!isDF(df)) { var e0 = new Env(env); var r0 = this.eval(cond, e0); return this.subset(df, r0); }
    var e = new Env(env); df.names.forEach(function (n, i) { e.vars.set(n, df.v[i]); });
    var rows = cond ? this.eval(cond, e) : null;
    if (rows) rows = lgl(this.asLogicals(rows).map(function (b) { return b === true; }));
    var cols = null;
    if (sel) { var se = new Env(env); df.names.forEach(function (n, i) { se.vars.set(n, int([i + 1])); }); cols = this.eval(sel, se); }
    return this.dfIndex(df, [rows ? { value: rows } : { empty: true }, cols ? { value: cols } : { empty: true }], false);
  };
  SP.with = function (argNodes, env) { var d = this.eval(argNodes[0].value, env), e = new Env(env); if (d.type === 'list') d.v.forEach(function (c, i) { if (d.names && d.names[i]) e.vars.set(d.names[i], c); }); return this.eval(argNodes[1].value, e); };
  SP.within = null;
  SP.transform = function (argNodes, env) {
    var df = this.eval(argNodes[0].value, env), self = this;
    argNodes.slice(1).forEach(function (a) { var e = new Env(env); df.names.forEach(function (n, i) { e.vars.set(n, df.v[i]); }); var v = self.eval(a.value, e); df = self.assignIndex2(df, chr([a.name]), v); });
    return df;
  };
  SP['system.time'] = function (argNodes, env) { var t = Date.now(); this.eval(argNodes[0].value, env); var s = (Date.now() - t) / 1000; var r = dbl([s, 0, s], ['user.self', 'sys.self', 'elapsed']); return r; };
  SP.repeat_ = null;
  SP.on_exit = null;
  SP.local = function (argNodes, env) { return this.eval(argNodes[0].value, new Env(env)); };
  SP.substitute = function (argNodes) { return chr([this.srcOf(argNodes[0].value)]); };
  SP['deparse_'] = null;
  SP.rm = function (argNodes, env) { var self = this; argNodes.forEach(function (a) { if (a.name === 'list') { self.asChars(self.eval(a.value, env)).forEach(function (n) { env.vars.delete(n); }); return; } if (a.value && a.value.t === 'sym') env.vars.delete(a.value.name); else if (a.value && a.value.t === 'str') env.vars.delete(a.value.v); }); this.visible = false; return NULLV; };
  SP.Recall = null;
  SP.nlevels = null;
  SP.expression = function (argNodes) { return chr(argNodes.map(function (a) { return this.srcOf(a.value); }, this)); };
  SP.bquote = SP.quote;
  SP.sys_function = null;
  Object.keys(SP).forEach(function (k) { if (SP[k] === null) delete SP[k]; });

  // Track the current closure for UseMethod
  var origApply = IP.apply;
  IP.apply = function (fn, args, env, callSrc) {
    if (fn instanceof RFun) { this.currentFn = this.currentFn || []; this.currentFn.push(fn); try { return origApply.call(this, fn, args, env, callSrc); } finally { this.currentFn.pop(); } }
    return origApply.call(this, fn, args, env, callSrc);
  };

  /* ---------- Running ---------- */
  function run(code, stdin) {
    var I = new Interp(stdin, code);
    var ast;
    try { ast = new Parser(lex(code), code).program(); }
    catch (e) {
      if (e instanceof PErr) {
        var lines = code.split('\n'), ln = lines[e.line - 1] || '';
        return { out: '', err: 'Error: ' + e.message + ' (line ' + e.line + ')\n' + e.line + ': ' + ln };
      }
      return { out: '', err: 'Error: ' + (e && e.message || e) };
    }
    function flushWarnings() {
      var ws = I.warnings.filter(function (w) { return !w.note; });
      I.warnings.forEach(function (w) { if (w.note) I.out += w.msg + '\n'; });
      if (!ws.length) return;
      if (ws.length === 1) I.out += 'Warning message:\n' + (ws[0].call ? 'In ' + ws[0].call + ' : ' : '') + ws[0].msg + '\n';
      else { I.out += 'Warning messages:\n'; ws.slice(0, 10).forEach(function (w, i) { I.out += (i + 1) + ': ' + (w.call ? 'In ' + w.call + ' : ' : '') + w.msg + '\n'; }); }
      I.warnings = [];
    }
    try {
      for (var i = 0; i < ast.length; i++) {
        var node = ast[i];
        I.line = node.line || I.line;
        I.callStack = [];
        I.visible = true;
        var v = I.eval(node, I.global);
        if (I.visible && v !== undefined) { if (v && v.missingArg) v = NULLV; I.printValue(v); }
        flushWarnings();
      }
      return { out: I.out, err: '' };
    } catch (e) {
      flushWarnings();
      if (e instanceof Timeout) return { out: I.out, err: 'Time limit: your program ran for too long. A loop probably never ends.' };
      if (e instanceof RError) return { out: I.out, err: 'Error' + (e.call ? ' in ' + e.call + ' : ' : ': ') + e.message + (e.call && e.call.length > 40 ? '' : '') };
      if (e instanceof CondSig) return { out: I.out, err: 'Error: ' + I.scalarStr(I.dollar(e.cond, 'message')) };
      if (e instanceof RetSig) return { out: I.out, err: '' };
      if (e instanceof BreakSig || e instanceof NextSig) return { out: I.out, err: 'Error: no loop for break/next, jumping to top level' };
      if (e instanceof PErr) return { out: I.out, err: 'Error: ' + e.message };
      if (e instanceof RangeError) return { out: I.out, err: 'Error: evaluation nested too deeply: infinite recursion / options(expressions=)?' };
      return { out: I.out, err: 'Internal error: ' + (e && e.message || e) };
    }
  }

  G.RLang = { run: run };
})();
