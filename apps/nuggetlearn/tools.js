/* Learning versions of command-line tools and config languages for the lessons:
   AWK, sed, make (Makefile), Docker (Dockerfile build + run), TOML and GraphQL.
   Each X.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;
  function Err(msg) { this.message = msg; }

  /* ================================================================== AWK */
  var Awk = (function () {
    function StrNum(s) { this.s = s; }
    function looksNum(s) { return /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(s); }
    function toNum(v) {
      if (typeof v === 'number') return v;
      var s = v instanceof StrNum ? v.s : String(v);
      var m = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s);
      if (!m) { var h = /^\s*[-+]?0x[0-9a-f]+/i.exec(s); return 0; }
      return parseFloat(m[0]);
    }
    function fmtG(n, prec) {
      if (Number.isInteger(n) && Math.abs(n) < 1e16) return String(n);
      return cfmt('%.' + prec + 'g', [n]);
    }
    function toStr(v, fmt) {
      if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) < 1e16 ? String(v) : cfmt(fmt || '%.6g', [v]);
      if (v instanceof StrNum) return v.s;
      return v === undefined ? '' : String(v);
    }
    function isNumeric(v) { return typeof v === 'number' || v === undefined || (v instanceof StrNum && looksNum(v.s)); }
    function truthy(v) { if (typeof v === 'number') return v !== 0; if (v instanceof StrNum) return looksNum(v.s) ? toNum(v) !== 0 : v.s !== ''; return v !== '' && v !== undefined; }
    // printf-style formatting shared by printf and sprintf
    function cfmt(f, args) {
      var ai = 0;
      return f.replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?([diouxXeEfFgGcs%])/g, function (m, flags, w, p, c) {
        if (c === '%') return '%';
        if (w === '*') w = toNum(args[ai++]);
        if (p === '*') p = toNum(args[ai++]);
        var a = args[ai++], s;
        w = w === undefined ? 0 : +w; var prec = p === undefined ? undefined : +p;
        switch (c) {
          case 'd': case 'i': { var n = Math.trunc(toNum(a === undefined ? 0 : a)); s = String(Math.abs(n)); if (prec !== undefined) while (s.length < prec) s = '0' + s; s = (n < 0 ? '-' : flags.indexOf('+') >= 0 ? '+' : flags.indexOf(' ') >= 0 ? ' ' : '') + s; break; }
          case 'o': s = Math.trunc(toNum(a)).toString(8); break;
          case 'x': s = Math.trunc(toNum(a)).toString(16); break;
          case 'X': s = Math.trunc(toNum(a)).toString(16).toUpperCase(); break;
          case 'u': s = String(Math.trunc(Math.abs(toNum(a)))); break;
          case 'f': case 'F': { var x = toNum(a); s = x.toFixed(prec === undefined ? 6 : prec); if (x >= 0 && flags.indexOf('+') >= 0) s = '+' + s; break; }
          case 'e': case 'E': { var y = toNum(a); s = y.toExponential(prec === undefined ? 6 : prec).replace(/e([+-])(\d)$/, 'e$10$2'); if (c === 'E') s = s.toUpperCase(); break; }
          case 'g': case 'G': {
            var z = toNum(a), pr = prec === undefined ? 6 : prec || 1;
            if (z === 0) { s = '0'; break; }
            var ex = Math.floor(Math.log10(Math.abs(z)));
            if (ex < -4 || ex >= pr) { s = z.toExponential(pr - 1).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2'); }
            else { s = z.toFixed(Math.max(0, pr - 1 - ex)); if (s.indexOf('.') >= 0 && flags.indexOf('#') < 0) s = s.replace(/\.?0+$/, ''); }
            if (c === 'G') s = s.toUpperCase();
            break;
          }
          case 'c': s = typeof a === 'number' ? String.fromCharCode(a) : toStr(a).charAt(0); break;
          case 's': s = toStr(a); if (prec !== undefined) s = s.slice(0, prec); break;
        }
        if (s.length < w) { if (flags.indexOf('-') >= 0) s = s + ' '.repeat(w - s.length); else if (flags.indexOf('0') >= 0 && /[diouxXeEfFgG]/.test(c)) { var sign = /^[-+ ]/.test(s) ? s[0] : ''; s = sign + '0'.repeat(w - s.length) + s.slice(sign.length); } else s = ' '.repeat(w - s.length) + s; }
        return s;
      });
    }
    /* lexer */
    var KW = { BEGIN: 1, END: 1, function: 1, func: 1, if: 1, else: 1, while: 1, for: 1, do: 1, break: 1, continue: 1, next: 1, nextfile: 1, exit: 1, return: 1, delete: 1, in: 1, getline: 1, print: 1, printf: 1 };
    var BUILTIN = { length: 1, substr: 1, index: 1, split: 1, sub: 1, gsub: 1, match: 1, sprintf: 1, tolower: 1, toupper: 1, int: 1, sqrt: 1, exp: 1, log: 1, sin: 1, cos: 1, atan2: 1, rand: 1, srand: 1, system: 1, close: 1, fflush: 1 };
    function lex(src) {
      var toks = [], i = 0, n = src.length, line = 1;
      function push(k, v) { toks.push({ k: k, v: v, line: line }); }
      function regexAllowed() {
        var t = toks[toks.length - 1];
        if (!t) return true;
        if (t.k === 'num' || t.k === 'str' || t.k === 'name' || t.k === 'builtin' || t.k === 'func') return false;
        if (t.k === 'op' && (t.v === ')' || t.v === ']' || t.v === '$' || t.v === '++' || t.v === '--')) return false;
        return true;
      }
      while (i < n) {
        var c = src[i], m;
        if (c === '\\' && src[i + 1] === '\n') { i += 2; line++; continue; }
        if (c === '\n') { push('nl', '\n'); line++; i++; continue; }
        if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
        if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
        if ((m = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(src.slice(i)))) { push('num', parseFloat(m[0])); i += m[0].length; continue; }
        if (c === '"') {
          var s = '', j = i + 1;
          while (j < n && src[j] !== '"') { if (src[j] === '\n') throw new Err('awk: line ' + line + ': a string is missing its closing "'); if (src[j] === '\\') { j++; var e = src[j]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e === '\\' ? '\\' : e === '"' ? '"' : e === '/' ? '/' : '\\' + e; j++; continue; } s += src[j++]; }
          push('str', s); i = j + 1; continue;
        }
        if (c === '/' && regexAllowed()) {
          var r = '', k = i + 1;
          while (k < n && src[k] !== '/') { if (src[k] === '\n') throw new Err('awk: line ' + line + ': a regular expression is missing its closing /'); if (src[k] === '\\') { r += src[k] + src[k + 1]; k += 2; continue; } if (src[k] === '[') { var cls = '['; k++; if (src[k] === '^') { cls += '^'; k++; } if (src[k] === ']') { cls += '\\]'; k++; } while (k < n && src[k] !== ']' && src[k] !== '\n') { if (src[k] === '\\') { cls += src[k] + src[k + 1]; k += 2; continue; } cls += src[k++]; } r += cls + ']'; k++; continue; } r += src[k++]; }
          push('re', r); i = k + 1; continue;
        }
        if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i)))) {
          var w = m[0]; i += w.length;
          if (KW[w]) push('kw', w);
          else if (BUILTIN[w]) push('builtin', w);
          else if (src[i] === '(') push('func', w);
          else push('name', w);
          continue;
        }
        var ops = ['**=', '^=', '+=', '-=', '*=', '/=', '%=', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '!~', '**', '>>', '{', '}', '(', ')', '[', ']', ';', ',', '+', '-', '*', '/', '%', '^', '!', '>', '<', '|', '?', ':', '~', '$', '='];
        var op = null;
        for (var q = 0; q < ops.length; q++) if (src.substr(i, ops[q].length) === ops[q]) { op = ops[q]; break; }
        if (!op) throw new Err('awk: line ' + line + ': syntax error at or near ' + c);
        push('op', op === '**' ? '^' : op === '**=' ? '^=' : op); i += op.length;
      }
      push('eof', '');
      return toks;
    }
    /* parser */
    function Parser(toks) { this.t = toks; this.p = 0; this.noIn = 0; this.noGt = 0; }
    var P = Parser.prototype;
    P.peek = function (o) { return this.t[this.p + (o || 0)]; };
    P.is = function (k, v) { var t = this.peek(); return t.k === k && (v === undefined || t.v === v); };
    P.isOp = function (v) { return this.is('op', v); };
    P.eat = function (v) { if (this.isOp(v)) { this.p++; return true; } return false; };
    P.fail = function () { var t = this.peek(); throw new Err('awk: line ' + t.line + ': syntax error at or near ' + (t.k === 'eof' ? 'end of file' : t.k === 'nl' ? 'end of line' : t.v)); };
    P.expect = function (v) { if (!this.eat(v)) this.fail(); };
    P.nls = function () { while (this.is('nl')) this.p++; };
    P.term = function () { while (this.is('nl') || this.isOp(';')) this.p++; };
    P.program = function () {
      var items = [], funcs = Object.create(null);
      this.term();
      while (!this.is('eof')) {
        if (this.is('kw', 'function') || this.is('kw', 'func')) {
          this.p++;
          var nt = this.peek(); if (nt.k !== 'func' && nt.k !== 'name') this.fail(); this.p++;
          this.expect('('); var params = [];
          while (!this.eat(')')) { params.push(this.peek().v); this.p++; this.eat(','); this.nls(); }
          this.nls();
          funcs[nt.v] = { params: params, body: this.block() };
        } else if (this.is('kw', 'BEGIN') || this.is('kw', 'END')) {
          var kind = this.peek().v; this.p++; this.nls();
          items.push({ kind: kind, action: this.block() });
        } else {
          var pat = null, pat2 = null;
          if (!this.isOp('{')) { pat = this.expr(); if (this.eat(',')) { this.nls(); pat2 = this.expr(); } }
          var action = this.isOp('{') ? this.block() : null;
          items.push({ kind: 'main', pat: pat, pat2: pat2, action: action, inRange: false });
        }
        this.term();
      }
      return { items: items, funcs: funcs };
    };
    P.block = function () {
      this.expect('{');
      var list = [];
      this.term();
      while (!this.isOp('}')) { if (this.is('eof')) this.fail(); list.push(this.stmt()); this.term(); }
      this.p++;
      return { k: 'block', list: list };
    };
    P.simpleEnd = function () { if (this.isOp(';') || this.is('nl')) { this.p++; return; } if (this.isOp('}') || this.is('eof')) return; this.fail(); };
    P.stmt = function () {
      var t = this.peek(), s;
      if (t.k === 'op' && t.v === '{') return this.block();
      if (t.k === 'op' && t.v === ';') { this.p++; return { k: 'nop' }; }
      if (t.k === 'kw') {
        switch (t.v) {
          case 'if': {
            this.p++; this.expect('('); var c = this.expr(); this.expect(')'); this.nls();
            var a = this.stmt(), b = null, save = this.p;
            this.term();
            if (this.is('kw', 'else')) { this.p++; this.nls(); b = this.stmt(); } else this.p = save;
            return { k: 'if', c: c, a: a, b: b };
          }
          case 'while': { this.p++; this.expect('('); var wc = this.expr(); this.expect(')'); if (this.isOp(';')) { this.p++; return { k: 'while', c: wc, body: { k: 'nop' } }; } this.nls(); return { k: 'while', c: wc, body: this.stmt() }; }
          case 'do': { this.p++; this.nls(); var body = this.stmt(); this.term(); if (!this.is('kw', 'while')) this.fail(); this.p++; this.expect('('); var dc = this.expr(); this.expect(')'); this.simpleEnd(); return { k: 'do', c: dc, body: body }; }
          case 'for': {
            this.p++; this.expect('(');
            if (this.peek().k === 'name' && this.peek(1).k === 'kw' && this.peek(1).v === 'in' && this.peek(2).k === 'name' && this.peek(3).v === ')') {
              var v = this.peek().v, arr = this.peek(2).v; this.p += 4; this.nls();
              return { k: 'forin', v: v, arr: arr, body: this.stmt() };
            }
            var init = this.isOp(';') ? null : this.simple(); this.expect(';'); this.nls();
            var cond = this.isOp(';') ? null : this.expr(); this.expect(';'); this.nls();
            var step = this.isOp(')') ? null : this.simple(); this.expect(')');
            if (this.isOp(';')) { this.p++; return { k: 'for', init: init, cond: cond, step: step, body: { k: 'nop' } }; }
            this.nls();
            return { k: 'for', init: init, cond: cond, step: step, body: this.stmt() };
          }
          case 'break': this.p++; this.simpleEnd(); return { k: 'break' };
          case 'continue': this.p++; this.simpleEnd(); return { k: 'continue' };
          case 'next': this.p++; this.simpleEnd(); return { k: 'next' };
          case 'nextfile': this.p++; this.simpleEnd(); return { k: 'next' };
          case 'exit': { this.p++; var e = this.endOfSimple() ? null : this.expr(); this.simpleEnd(); return { k: 'exit', e: e }; }
          case 'return': { this.p++; var r = this.endOfSimple() ? null : this.expr(); this.simpleEnd(); return { k: 'return', e: r }; }
        }
      }
      s = this.simple();
      this.simpleEnd();
      return s;
    };
    P.endOfSimple = function () { return this.isOp(';') || this.isOp('}') || this.is('nl') || this.is('eof'); };
    P.simple = function () {
      var t = this.peek();
      if (t.k === 'kw' && (t.v === 'print' || t.v === 'printf')) {
        this.p++;
        var args = [], paren = false;
        if (!this.endOfSimple() && !this.isOp('>') && !this.isOp('|')) {
          // print (a, b)  or  print a, b
          var save = this.p;
          if (this.isOp('(')) {
            this.p++; this.noGt = 0;
            try { args.push(this.expr()); while (this.eat(',')) { this.nls(); args.push(this.expr()); } this.expect(')'); paren = true; }
            catch (e) { if (!(e instanceof Err)) throw e; paren = false; }
            if (paren && !this.endOfSimple() && !this.isOp('>') && !this.isOp('|')) { paren = false; }
            if (!paren) { this.p = save; args = []; }
          }
          if (!paren) { this.noGt++; args.push(this.expr()); while (this.eat(',')) { this.nls(); args.push(this.expr()); } this.noGt--; }
        }
        var redir = null;
        if (this.isOp('>') || this.is('op', '>>') || this.isOp('|')) { var rt = this.peek().v; this.p++; redir = { mode: rt, target: this.concatExpr() }; }
        return { k: t.v, args: args, redir: redir };
      }
      if (t.k === 'kw' && t.v === 'delete') {
        this.p++; var name = this.peek().v; this.p++;
        if (this.eat('[')) { var idx = this.exprList(); this.expect(']'); return { k: 'delete', name: name, idx: idx }; }
        return { k: 'delete', name: name, idx: null };
      }
      if (t.k === 'kw' && t.v === 'getline') return { k: 'expr', e: this.expr() };
      return { k: 'expr', e: this.expr() };
    };
    P.exprList = function () { var l = [this.expr()]; while (this.eat(',')) l.push(this.expr()); return l; };
    P.expr = function () { return this.ternary(); };
    P.ternary = function () {
      var c = this.orExpr();
      if (this.isOp('?')) { this.p++; this.nls(); var a = this.ternary(); this.nls(); this.expect(':'); this.nls(); var b = this.ternary(); return { k: 'cond', c: c, a: a, b: b }; }
      var t = this.peek();
      if (t.k === 'op' && /^([-+*/%^]?=)$/.test(t.v) && isLvalue(c)) { this.p++; this.nls(); return { k: 'assign', op: t.v, l: c, r: this.ternary() }; }
      return c;
    };
    function isLvalue(e) { return e.k === 'var' || e.k === 'field' || e.k === 'index'; }
    P.orExpr = function () { var l = this.andExpr(); while (this.isOp('||')) { this.p++; this.nls(); l = { k: 'or', l: l, r: this.andExpr() }; } return l; };
    P.andExpr = function () { var l = this.inExpr(); while (this.isOp('&&')) { this.p++; this.nls(); l = { k: 'and', l: l, r: this.inExpr() }; } return l; };
    P.inExpr = function () {
      var l = this.matchExpr();
      while (this.is('kw', 'in')) { this.p++; var arr = this.peek().v; this.p++; l = { k: 'in', key: [l], arr: arr }; }
      return l;
    };
    P.matchExpr = function () {
      var l = this.cmpExpr();
      while (this.isOp('~') || this.isOp('!~')) { var op = this.peek().v; this.p++; l = { k: 'match', neg: op === '!~', l: l, r: this.cmpExpr() }; }
      return l;
    };
    P.cmpExpr = function () {
      var l = this.concatExpr(), t = this.peek();
      if (t.k === 'op' && (t.v === '<' || t.v === '<=' || t.v === '!=' || t.v === '==' || t.v === '>=' || (t.v === '>' && !this.noGt))) { this.p++; return { k: 'cmp', op: t.v, l: l, r: this.concatExpr() }; }
      return l;
    };
    P.startsConcat = function () {
      var t = this.peek();
      if (t.k === 'num' || t.k === 'str' || t.k === 'name' || t.k === 'builtin' || t.k === 'func' || t.k === 're') return true;
      if (t.k === 'op' && (t.v === '$' || t.v === '(' || t.v === '!' || t.v === '++' || t.v === '--')) return t.v !== '!' || true;
      if (t.k === 'op' && t.v === '-' ) return false;
      return false;
    };
    P.concatExpr = function () {
      var l = this.addExpr();
      while (this.startsConcat() && !this.is('kw', 'in')) { l = { k: 'concat', l: l, r: this.addExpr() }; }
      return l;
    };
    P.addExpr = function () { var l = this.mulExpr(); while (this.isOp('+') || this.isOp('-')) { var op = this.peek().v; this.p++; l = { k: 'bin', op: op, l: l, r: this.mulExpr() }; } return l; };
    P.mulExpr = function () { var l = this.unary(); while (this.isOp('*') || this.isOp('/') || this.isOp('%')) { var op = this.peek().v; this.p++; l = { k: 'bin', op: op, l: l, r: this.unary() }; } return l; };
    P.unary = function () {
      if (this.isOp('!')) { this.p++; return { k: 'not', e: this.unary() }; }
      if (this.isOp('-')) { this.p++; return { k: 'neg', e: this.unary() }; }
      if (this.isOp('+')) { this.p++; return { k: 'pos', e: this.unary() }; }
      return this.power();
    };
    P.power = function () {
      var b = this.postfix();
      if (this.isOp('^')) { this.p++; var e = this.isOp('-') ? (this.p++, { k: 'neg', e: this.power() }) : this.power(); return { k: 'bin', op: '^', l: b, r: e }; }
      return b;
    };
    P.postfix = function () {
      if (this.isOp('++') || this.isOp('--')) { var op = this.peek().v; this.p++; var target = this.postfix(); return { k: 'pre', op: op, e: target }; }
      var e = this.primary();
      if ((this.isOp('++') || this.isOp('--')) && isLvalue(e)) { var op2 = this.peek().v; this.p++; return { k: 'post', op: op2, e: e }; }
      return e;
    };
    P.primary = function () {
      var t = this.peek();
      switch (t.k) {
        case 'num': this.p++; return { k: 'num', v: t.v };
        case 'str': this.p++; return { k: 'str', v: t.v };
        case 're': this.p++; return { k: 're', v: t.v };
        case 'op':
          if (t.v === '$') { this.p++; return { k: 'field', e: this.isOp('++') || this.isOp('--') ? this.postfix() : this.primary() }; }
          if (t.v === '(') {
            this.p++; var e = this.expr();
            if (this.isOp(',')) { var l = [e]; while (this.eat(',')) l.push(this.expr()); this.expect(')'); if (!this.is('kw', 'in')) this.fail(); this.p++; var arr = this.peek().v; this.p++; return { k: 'in', key: l, arr: arr }; }
            this.expect(')'); return { k: 'group', e: e };
          }
          break;
        case 'kw':
          if (t.v === 'getline') { this.p++; var tgt = null; if (this.peek().k === 'name' || this.isOp('$')) tgt = this.primary(); return { k: 'getline', target: tgt }; }
          break;
        case 'name': {
          this.p++;
          if (this.eat('[')) { var idx = this.exprList(); this.expect(']'); return { k: 'index', name: t.v, idx: idx }; }
          return { k: 'var', name: t.v };
        }
        case 'func': { this.p++; this.expect('('); var args = []; this.nls(); while (!this.eat(')')) { args.push(this.expr()); this.nls(); this.eat(','); this.nls(); } return { k: 'call', name: t.v, args: args, line: t.line }; }
        case 'builtin': {
          this.p++;
          var bargs = [];
          if (this.eat('(')) { this.nls(); while (!this.eat(')')) { bargs.push(this.expr()); this.nls(); this.eat(','); this.nls(); } }
          else if (t.v !== 'length') this.fail();
          return { k: 'builtin', name: t.v, args: bargs };
        }
      }
      this.fail();
    };
    /* interpreter */
    function BreakSig() {} function ContSig() {} function NextSig() {} function ExitSig(c) { this.code = c; } function RetSig(v) { this.v = v; }
    function run(code, stdin) {
      var out = '', steps = 0, t0 = Date.now();
      var tick = function () { if (++steps % 20000 === 0 && Date.now() - t0 > TIME) throw new Err('Time limit: your awk program ran for too long. A loop probably never ends.'); };
      var prog;
      try { prog = new Parser(lex(code)).program(); } catch (e) { if (e instanceof Err) return { out: '', err: e.message }; throw e; }
      var globals = Object.create(null), arrays = Object.create(null);
      globals.FS = ' '; globals.OFS = ' '; globals.ORS = '\n'; globals.RS = '\n'; globals.NR = 0; globals.NF = 0; globals.FNR = 0; globals.SUBSEP = '\x1c'; globals.CONVFMT = '%.6g'; globals.OFMT = '%.6g'; globals.RSTART = 0; globals.RLENGTH = -1; globals.FILENAME = '';
      var fields = [''], record = '';
      var lines = (stdin || '').replace(/\r/g, '').split('\n'); if (lines.length && lines[lines.length - 1] === '') lines.pop();
      var li = 0, frames = [];
      function splitRec(s, fs) {
        if (fs === ' ') { var t = s.trim(); return t ? t.split(/[ \t\n]+/) : []; }
        if (s === '') return [];
        if (fs.length === 1 && fs !== '\\') return s.split(fs);
        return s.split(new RegExp(fs));
      }
      function setRecord(s) { record = s; var f = splitRec(s, toStr(globals.FS)); fields = [s].concat(f); globals.NF = f.length; }
      function rebuild() { var n = toNum(globals.NF); while (fields.length - 1 < n) fields.push(''); fields.length = n + 1; record = fields.slice(1).map(function (x) { return toStr(x); }).join(toStr(globals.OFS)); fields[0] = record; }
      function getField(i) { i = Math.trunc(toNum(i)); if (i < 0) throw new Err('awk: trying to access out of range field ' + i); if (i === 0) return new StrNum(record); var v = fields[i]; return v === undefined ? new StrNum('') : v instanceof StrNum || typeof v === 'number' ? v : new StrNum(v); }
      function setField(i, v) { i = Math.trunc(toNum(i)); if (i === 0) { setRecord(toStr(v)); return; } while (fields.length <= i) fields.push(''); fields[i] = toStr(v); if (i > toNum(globals.NF)) globals.NF = i; rebuild(); }
      function scope() { return frames.length ? frames[frames.length - 1] : null; }
      function getVar(n) { var f = scope(); if (f && n in f) return f[n]; if (n === 'NF') return globals.NF; return n in globals ? globals[n] : undefined; }
      function setVar(n, v) { var f = scope(); if (f && n in f) { f[n] = v; return; } if (arrays[n]) throw new Err('awk: can\'t assign to ' + n + '; it\'s an array name.'); globals[n] = v; if (n === 'NF') { globals.NF = Math.trunc(toNum(v)); rebuild(); } }
      function getArr(n) { var f = scope(); if (f && n in f) { if (!(f[n] instanceof Map)) { if (f[n] === '' || f[n] === undefined) f[n] = new Map(); else throw new Err('awk: can\'t use scalar ' + n + ' as an array'); } return f[n]; } if (n in globals && globals[n] !== '' && globals[n] !== undefined) throw new Err('awk: can\'t use scalar ' + n + ' as an array'); return arrays[n] || (arrays[n] = new Map()); }
      function key(idx) { return idx.map(function (e) { return toStr(ev(e), toStr(globals.CONVFMT)); }).join(toStr(globals.SUBSEP)); }
      function regexOf(e) { if (e.k === 're') return new RegExp(e.v); var s = toStr(ev(e)); try { return new RegExp(s); } catch (x) { throw new Err('awk: bad regular expression: ' + s); } }
      function cmpVals(a, b) { if (isNumeric(a) && isNumeric(b)) { var x = toNum(a), y = toNum(b); return x < y ? -1 : x > y ? 1 : 0; } var s = toStr(a), t = toStr(b); return s < t ? -1 : s > t ? 1 : 0; }
      function assignTo(l, v) {
        if (l.k === 'var') setVar(l.name, v);
        else if (l.k === 'field') setField(ev(l.e), v);
        else if (l.k === 'index') getArr(l.name).set(key(l.idx), v);
        return v;
      }
      function ev(e) {
        tick();
        switch (e.k) {
          case 'num': return e.v;
          case 'str': return e.v;
          case 're': return new RegExp(e.v).test(record) ? 1 : 0;
          case 'group': return ev(e.e);
          case 'var': { if (arrays[e.name]) throw new Err('awk: can\'t use array ' + e.name + ' in a scalar context'); return getVar(e.name); }
          case 'field': return getField(ev(e.e));
          case 'index': { var a = getArr(e.name), k = key(e.idx); if (!a.has(k)) a.set(k, undefined); return a.get(k); }
          case 'in': return getArr(e.arr).has(key(e.key)) ? 1 : 0;
          case 'assign': {
            var r = ev(e.r);
            if (e.op === '=') return assignTo(e.l, r instanceof StrNum ? r : r);
            var cur = toNum(ev(e.l)), rv = toNum(r), res;
            switch (e.op) { case '+=': res = cur + rv; break; case '-=': res = cur - rv; break; case '*=': res = cur * rv; break; case '/=': if (rv === 0) throw new Err('awk: division by zero in /='); res = cur / rv; break; case '%=': if (rv === 0) throw new Err('awk: division by zero in %='); res = cur % rv; break; case '^=': res = Math.pow(cur, rv); break; }
            return assignTo(e.l, res);
          }
          case 'cond': return truthy(ev(e.c)) ? ev(e.a) : ev(e.b);
          case 'or': return truthy(ev(e.l)) || truthy(ev(e.r)) ? 1 : 0;
          case 'and': return truthy(ev(e.l)) && truthy(ev(e.r)) ? 1 : 0;
          case 'not': return truthy(ev(e.e)) ? 0 : 1;
          case 'neg': return -toNum(ev(e.e));
          case 'pos': return toNum(ev(e.e));
          case 'match': { var re = regexOf(e.r), m = re.test(toStr(ev(e.l))); return (e.neg ? !m : m) ? 1 : 0; }
          case 'cmp': {
            var c = cmpVals(ev(e.l), ev(e.r));
            switch (e.op) { case '<': return c < 0 ? 1 : 0; case '<=': return c <= 0 ? 1 : 0; case '>': return c > 0 ? 1 : 0; case '>=': return c >= 0 ? 1 : 0; case '==': return c === 0 ? 1 : 0; case '!=': return c !== 0 ? 1 : 0; }
            break;
          }
          case 'concat': return toStr(ev(e.l), toStr(globals.CONVFMT)) + toStr(ev(e.r), toStr(globals.CONVFMT));
          case 'bin': {
            var x = toNum(ev(e.l)), y = toNum(ev(e.r));
            switch (e.op) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': if (y === 0) throw new Err('awk: division by zero'); return x / y; case '%': if (y === 0) throw new Err('awk: division by zero in %'); return x % y; case '^': return Math.pow(x, y); }
            break;
          }
          case 'pre': { var nv = toNum(ev(e.e)) + (e.op === '++' ? 1 : -1); assignTo(e.e, nv); return nv; }
          case 'post': { var ov = toNum(ev(e.e)); assignTo(e.e, ov + (e.op === '++' ? 1 : -1)); return ov; }
          case 'getline': {
            if (li >= lines.length) return 0;
            var ln = lines[li++]; globals.NR = toNum(globals.NR) + 1; globals.FNR = toNum(globals.FNR) + 1;
            if (e.target) assignTo(e.target, new StrNum(ln)); else setRecord(ln);
            return 1;
          }
          case 'builtin': return builtin(e);
          case 'call': {
            var f = prog.funcs[e.name];
            if (!f) throw new Err('awk: calling undefined function ' + e.name);
            var frame = Object.create(null);
            f.params.forEach(function (p, i) {
              var a = e.args[i];
              if (!a) { frame[p] = undefined; return; }
              if (a.k === 'var' && (arrays[a.name] || (scope() && scope()[a.name] instanceof Map))) frame[p] = getArr(a.name);
              else frame[p] = ev(a);
            });
            if (frames.length > 1000) throw new Err('awk: function call nesting too deep (does your recursion stop?)');
            frames.push(frame);
            try { exec(f.body); return ''; } catch (x) { if (x instanceof RetSig) return x.v; throw x; } finally { frames.pop(); }
          }
        }
        throw new Err('awk: cannot evaluate expression');
      }
      function builtin(e) {
        var a = e.args, s;
        switch (e.name) {
          case 'length': {
            if (!a.length) return record.length;
            if (a[0].k === 'var' && (arrays[a[0].name] || (scope() && scope()[a[0].name] instanceof Map))) return getArr(a[0].name).size;
            return toStr(ev(a[0])).length;
          }
          case 'substr': { s = toStr(ev(a[0])); var m = Math.round(toNum(ev(a[1]))), n = a[2] ? Math.round(toNum(ev(a[2]))) : Infinity; var start = Math.max(m, 1), end = n === Infinity ? s.length + 1 : m + n; return s.slice(start - 1, Math.max(start - 1, end - 1)); }
          case 'index': { s = toStr(ev(a[0])); return s.indexOf(toStr(ev(a[1]))) + 1; }
          case 'split': {
            s = toStr(ev(a[0])); var arr = getArr(a[1].name); arr.clear();
            var fs = a[2] ? (a[2].k === 're' ? a[2].v : toStr(ev(a[2]))) : toStr(globals.FS);
            var parts = splitRec(s, fs);
            parts.forEach(function (p, i) { arr.set(String(i + 1), new StrNum(p)); });
            return parts.length;
          }
          case 'sub': case 'gsub': {
            var re = regexOf(a[0]), repl = toStr(ev(a[1])), target = a[2] || { k: 'field', e: { k: 'num', v: 0 } };
            var str = toStr(ev(target)), count = 0;
            var g = new RegExp(re.source, e.name === 'gsub' ? 'g' : '');
            var res = str.replace(g, function (m) { count++; return repl.replace(/\\\\|\\&|&/g, function (x) { return x === '&' ? m : x === '\\&' ? '&' : '\\'; }); });
            if (count) assignTo(target, res);
            return count;
          }
          case 'match': { s = toStr(ev(a[0])); var mm = regexOf(a[1]).exec(s); globals.RSTART = mm ? mm.index + 1 : 0; globals.RLENGTH = mm ? mm[0].length : -1; return globals.RSTART; }
          case 'sprintf': { var vals = a.map(ev); return cfmt(toStr(vals[0]), vals.slice(1)); }
          case 'tolower': return toStr(ev(a[0])).toLowerCase();
          case 'toupper': return toStr(ev(a[0])).toUpperCase();
          case 'int': return Math.trunc(toNum(ev(a[0])));
          case 'sqrt': return Math.sqrt(toNum(ev(a[0])));
          case 'exp': return Math.exp(toNum(ev(a[0])));
          case 'log': return Math.log(toNum(ev(a[0])));
          case 'sin': return Math.sin(toNum(ev(a[0])));
          case 'cos': return Math.cos(toNum(ev(a[0])));
          case 'atan2': return Math.atan2(toNum(ev(a[0])), toNum(ev(a[1])));
          case 'rand': return Math.random();
          case 'srand': return 0;
          case 'system': return 0;
          case 'close': case 'fflush': return 0;
        }
        throw new Err('awk: unknown function ' + e.name);
      }
      function exec(s) {
        tick();
        switch (s.k) {
          case 'nop': return;
          case 'block': for (var i = 0; i < s.list.length; i++) exec(s.list[i]); return;
          case 'expr': ev(s.e); return;
          case 'print': case 'printf': {
            var text;
            if (s.k === 'print') text = (s.args.length ? s.args.map(function (x) { var v = ev(x); return toStr(v, toStr(globals.OFMT)); }).join(toStr(globals.OFS)) : record) + toStr(globals.ORS);
            else { if (!s.args.length) throw new Err('awk: printf: no format'); var vals = s.args.map(ev); text = cfmt(toStr(vals[0]), vals.slice(1)); }
            if (s.redir) { var tg = toStr(ev(s.redir.target)); if (tg === '/dev/stderr' || tg === '/dev/stdout' || s.redir.mode === '|') { out += text; } return; }
            out += text;
            if (out.length > 2e6) throw new Err('Too much output');
            return;
          }
          case 'delete': { var arr = getArr(s.name); if (s.idx) arr.delete(key(s.idx)); else arr.clear(); return; }
          case 'if': if (truthy(ev(s.c))) exec(s.a); else if (s.b) exec(s.b); return;
          case 'while': while (truthy(ev(s.c))) { try { exec(s.body); } catch (x) { if (x instanceof BreakSig) break; if (x instanceof ContSig) continue; throw x; } } return;
          case 'do': do { try { exec(s.body); } catch (x) { if (x instanceof BreakSig) break; if (x instanceof ContSig) continue; throw x; } } while (truthy(ev(s.c))); return;
          case 'for': {
            if (s.init) exec(s.init);
            for (;;) {
              if (s.cond && !truthy(ev(s.cond))) break;
              try { exec(s.body); } catch (x) { if (x instanceof BreakSig) break; if (!(x instanceof ContSig)) throw x; }
              if (s.step) exec(s.step);
            }
            return;
          }
          case 'forin': {
            var keys = Array.from(getArr(s.arr).keys());
            for (var k = 0; k < keys.length; k++) {
              setVar(s.v, looksNum(keys[k]) ? new StrNum(keys[k]) : keys[k]);
              try { exec(s.body); } catch (x) { if (x instanceof BreakSig) break; if (!(x instanceof ContSig)) throw x; }
            }
            return;
          }
          case 'break': throw new BreakSig();
          case 'continue': throw new ContSig();
          case 'next': throw new NextSig();
          case 'exit': throw new ExitSig(s.e ? toNum(ev(s.e)) : 0);
          case 'return': throw new RetSig(s.e ? ev(s.e) : '');
        }
      }
      var exiting = false;
      try {
        try {
          prog.items.forEach(function (it) { if (it.kind === 'BEGIN') exec(it.action); });
          var mains = prog.items.filter(function (it) { return it.kind === 'main'; }), hasEnd = prog.items.some(function (it) { return it.kind === 'END'; });
          if (mains.length || hasEnd) {
            while (li < lines.length) {
              var ln = lines[li++];
              globals.NR = toNum(globals.NR) + 1; globals.FNR = toNum(globals.FNR) + 1;
              setRecord(ln);
              try {
                for (var m = 0; m < mains.length; m++) {
                  var it = mains[m], hit;
                  if (it.pat2) {
                    if (!it.inRange) { if (truthy(ev(it.pat))) { it.inRange = true; hit = true; if (truthy(ev(it.pat2))) it.inRange = false; } else hit = false; }
                    else { hit = true; if (truthy(ev(it.pat2))) it.inRange = false; }
                  } else hit = !it.pat || truthy(ev(it.pat));
                  if (!hit) continue;
                  if (it.action) exec(it.action); else out += record + toStr(globals.ORS);
                }
              } catch (x) { if (!(x instanceof NextSig)) throw x; }
            }
          }
        } catch (x) { if (!(x instanceof ExitSig)) throw x; exiting = true; }
        prog.items.forEach(function (it) { if (it.kind === 'END') { try { exec(it.action); } catch (x) { if (!(x instanceof ExitSig)) throw x; } } });
        void exiting;
        return { out: out, err: '' };
      } catch (e) {
        if (e instanceof ExitSig) return { out: out, err: '' };
        if (e instanceof Err) return { out: out, err: e.message };
        if (e instanceof BreakSig || e instanceof ContSig) return { out: out, err: 'awk: break or continue outside a loop' };
        if (e instanceof NextSig) return { out: out, err: 'awk: next used in BEGIN or END' };
        if (e instanceof RetSig) return { out: out, err: 'awk: return outside a function' };
        if (e instanceof RangeError) return { out: out, err: 'awk: too much recursion' };
        return { out: out, err: 'awk: ' + (e && e.message || e) };
      }
    }
    return { run: run, cfmt: cfmt };
  })();

  /* ================================================================== sed */
  var Sed = (function () {
    // turn a POSIX basic regular expression into a JavaScript one
    function bre(s, ere) {
      if (ere) return s;
      var out = '', inCls = false;
      for (var i = 0; i < s.length; i++) {
        var c = s[i];
        if (inCls) { out += c === '\\' ? '\\\\' : c; if (c === ']') inCls = false; continue; }
        if (c === '[') { inCls = true; out += c; if (s[i + 1] === '^') { out += '^'; i++; } if (s[i + 1] === ']') { out += '\\]'; i++; } continue; }
        if (c === '\\') {
          var n = s[++i];
          if ('(){}|+?'.indexOf(n) >= 0) out += n;
          else if (n === 'n') out += '\\n';
          else if (n === 't') out += '\\t';
          else out += '\\' + n;
          continue;
        }
        if ('(){}|+?'.indexOf(c) >= 0) { out += '\\' + c; continue; }
        if (c === '*' && (out === '' || out === '^')) { out += '\\*'; continue; }
        out += c;
      }
      return out;
    }
    function parse(script) {
      var lines = script.replace(/\r/g, ''), i = 0, n = lines.length, cmds = [], stack = [cmds], opts = { n: false, E: false };
      if (/^#n\s*(\n|$)/.test(lines)) { opts.n = true; i = lines.indexOf('\n') + 1 || n; }
      var line = 1;
      function ws() { while (i < n && (lines[i] === ' ' || lines[i] === '\t')) i++; }
      function fail(msg) { throw new Err('sed: -e expression #1, char ' + (i + 1) + ': ' + msg); }
      function readDelim(d) {
        var s = '';
        while (i < n && lines[i] !== d) {
          if (lines[i] === '\n') fail('unterminated `s\' command');
          if (lines[i] === '\\') { if (lines[i + 1] === d) { s += d; i += 2; continue; } s += lines[i] + lines[i + 1]; i += 2; continue; }
          s += lines[i++];
        }
        if (i >= n) fail('unterminated `s\' command');
        i++;
        return s;
      }
      function addr() {
        ws();
        if (/\d/.test(lines[i] || '')) { var m = /^\d+/.exec(lines.slice(i)); i += m[0].length; if (lines[i] === '~') { i++; var st = /^\d+/.exec(lines.slice(i)); i += st[0].length; return { k: 'step', first: +m[0], step: +st[0] }; } return { k: 'line', n: +m[0] }; }
        if (lines[i] === '$') { i++; return { k: 'last' }; }
        if (lines[i] === '/' || lines[i] === '\\') {
          var d = '/'; if (lines[i] === '\\') { d = lines[i + 1]; i++; } i++;
          var re = readDelim(d), flags = '';
          if (lines[i] === 'I') { flags = 'i'; i++; }
          return { k: 're', re: re, flags: flags };
        }
        return null;
      }
      function textArg() {
        ws();
        if (lines[i] === '\\') { i++; if (lines[i] === '\n') { i++; line++; } }
        ws();
        var t = '';
        while (i < n && lines[i] !== '\n') { if (lines[i] === '\\' && lines[i + 1] === '\n') { t += '\n'; i += 2; line++; continue; } if (lines[i] === '\\') { i++; t += lines[i] === 'n' ? '\n' : lines[i] === 't' ? '\t' : lines[i]; i++; continue; } t += lines[i++]; }
        return t;
      }
      function label() { ws(); var t = ''; while (i < n && lines[i] !== '\n' && lines[i] !== ';' && lines[i] !== '}') t += lines[i++]; return t.trim(); }
      while (i < n) {
        var c = lines[i];
        if (c === '\n') { line++; i++; continue; }
        if (c === ' ' || c === '\t' || c === ';') { i++; continue; }
        if (c === '#') { while (i < n && lines[i] !== '\n') i++; continue; }
        if (c === '}') { if (stack.length < 2) fail('unexpected `}\''); stack.pop(); i++; continue; }
        var cmd = { a1: null, a2: null, neg: false, line: line };
        cmd.a1 = addr();
        if (cmd.a1) { ws(); if (lines[i] === ',') { i++; ws(); if (lines[i] === '+') { i++; var rel = /^\d+/.exec(lines.slice(i)); i += rel[0].length; cmd.a2 = { k: 'rel', n: +rel[0] }; } else { cmd.a2 = addr(); if (!cmd.a2) fail('unexpected `,\''); } } }
        ws();
        while (lines[i] === '!') { cmd.neg = !cmd.neg; i++; ws(); }
        var op = lines[i++];
        if (op === undefined) fail('missing command');
        cmd.op = op;
        switch (op) {
          case '{': cmd.body = []; stack[stack.length - 1].push(cmd); stack.push(cmd.body); continue;
          case 's': {
            var d = lines[i++];
            if (!d || d === '\n' || d === '\\') fail('unterminated `s\' command');
            cmd.re = readDelim(d); cmd.rep = readDelim(d);
            cmd.g = false; cmd.p = false; cmd.nth = 1; cmd.i = false;
            while (i < n && /[gpiIm0-9we]/.test(lines[i])) {
              var f = lines[i];
              if (f === 'g') cmd.g = true; else if (f === 'p') cmd.p = true; else if (f === 'i' || f === 'I') cmd.i = true;
              else if (/\d/.test(f)) { var num = /^\d+/.exec(lines.slice(i)); cmd.nth = +num[0]; i += num[0].length - 1; }
              else if (f === 'w') fail('the w flag is not supported in this learning version');
              i++;
            }
            break;
          }
          case 'y': { var d2 = lines[i++]; cmd.from = readDelim(d2).replace(/\\n/g, '\n'); cmd.to = readDelim(d2).replace(/\\n/g, '\n'); if (Array.from(cmd.from).length !== Array.from(cmd.to).length) fail('strings for `y\' command are different lengths'); break; }
          case 'a': case 'i': case 'c': cmd.text = textArg(); break;
          case 'b': case 't': case 'T': cmd.label = label(); break;
          case ':': cmd.label = label(); if (!cmd.label) fail('":" lacks a label'); break;
          case 'q': case 'Q': { ws(); var qn = /^\d+/.exec(lines.slice(i)); if (qn) { cmd.code = +qn[0]; i += qn[0].length; } break; }
          case 'd': case 'D': case 'p': case 'P': case 'n': case 'N': case '=': case 'h': case 'H': case 'g': case 'G': case 'x': case 'l': case 'z': break;
          case 'r': case 'w': case 'e': fail('the `' + op + '\' command is not supported in this learning version');
          default: i--; fail('unknown command: `' + op + '\'');
        }
        stack[stack.length - 1].push(cmd);
      }
      if (stack.length > 1) throw new Err('sed: -e expression #1, char 0: unmatched `{\'');
      return { cmds: cmds, opts: opts };
    }
    function run(script, stdin) {
      var out = '', prog;
      try { prog = parse(script); } catch (e) { if (e instanceof Err) return { out: '', err: e.message }; throw e; }
      var lines = (stdin || '').replace(/\r/g, '').split('\n'); if (lines.length && lines[lines.length - 1] === '') lines.pop();
      var flat = [], labels = Object.create(null);
      (function flatten(list) {
        list.forEach(function (c) {
          if (c.op === '{') { var start = { op: '{', a1: c.a1, a2: c.a2, neg: c.neg, end: 0, state: c }; flat.push(start); flatten(c.body); start.end = flat.length; flat.push({ op: '}' }); return; }
          if (c.op === ':') labels[c.label] = flat.length;
          flat.push(c);
        });
      })(prog.cmds);
      var li = 0, ps = '', hold = '', lineNo = 0, quit = false, append = '', steps = 0, t0 = Date.now();
      function isLast() { return li >= lines.length; }
      function regex(src, flags, g) {
        try { return new RegExp(bre(src, prog.opts.E), (flags || '') + (g ? 'g' : '')); }
        catch (e) { throw new Err('sed: -e expression #1: invalid regular expression: ' + src); }
      }
      var lastRe = null;
      function matchAddr(a) {
        if (a.k === 'line') return lineNo === a.n;
        if (a.k === 'last') return isLast();
        if (a.k === 'step') return a.step ? lineNo >= a.first && (lineNo - a.first) % a.step === 0 : lineNo === a.first;
        if (a.k === 're') { var r = a.re === '' ? lastRe : a.re; lastRe = r; return regex(r, a.flags).test(ps); }
        return false;
      }
      function selected(c) {
        if (!c.a1) return !c.neg;
        var hit;
        if (!c.a2) hit = matchAddr(c.a1);
        else {
          var st = c.state || c;
          if (!st.active) {
            if (matchAddr(c.a1)) {
              hit = true;
              if (c.a2.k === 'line') st.active = c.a2.n > lineNo;
              else if (c.a2.k === 'rel') { st.active = c.a2.n > 0; st.until = lineNo + c.a2.n; }
              else st.active = !(c.a2.k === 'last' && isLast());
            } else hit = false;
          } else {
            hit = true;
            if (c.a2.k === 'line') { if (lineNo >= c.a2.n) st.active = false; }
            else if (c.a2.k === 'rel') { if (lineNo >= st.until) st.active = false; }
            else if (matchAddr(c.a2)) st.active = false;
          }
        }
        return c.neg ? !hit : hit;
      }
      function substitute(c) {
        var re = regex(c.re === '' ? lastRe : c.re, c.i ? 'i' : '', true), count = 0, did = false;
        if (c.re !== '') lastRe = c.re;
        ps = ps.replace(re, function () {
          var m = arguments, whole = m[0];
          count++;
          if (!(c.g ? count >= c.nth : count === c.nth)) return whole;
          did = true;
          var r = '', rep = c.rep;
          for (var k = 0; k < rep.length; k++) {
            var ch = rep[k];
            if (ch === '\\') { var nx = rep[++k]; if (/\d/.test(nx)) r += m[+nx] === undefined || typeof m[+nx] !== 'string' ? '' : m[+nx]; else if (nx === 'n') r += '\n'; else if (nx === 't') r += '\t'; else if (nx === 'U' || nx === 'L' || nx === 'E') { } else r += nx; continue; }
            if (ch === '&') { r += whole; continue; }
            r += ch;
          }
          return r;
        });
        return did;
      }
      try {
        while (!quit && li < lines.length) {
          ps = lines[li++]; lineNo++;
          var pc = 0, tflag = false, autoprint = !prog.opts.n, deleted = false;
          append = '';
          cycle: while (pc < flat.length) {
            if (++steps % 20000 === 0 && Date.now() - t0 > TIME) throw new Err('Time limit: your sed script ran for too long (a loop with b or t that never ends?).');
            var c = flat[pc];
            if (c.op === '}') { pc++; continue; }
            if (c.op === ':') { pc++; continue; }
            if (!selected(c)) { pc = c.op === '{' ? c.end + 1 : pc + 1; continue; }
            switch (c.op) {
              case '{': pc++; continue;
              case 's': if (substitute(c)) { tflag = true; if (c.p) out += ps + '\n'; } break;
              case 'y': ps = Array.from(ps).map(function (ch) { var k = Array.from(c.from).indexOf(ch); return k < 0 ? ch : Array.from(c.to)[k]; }).join(''); break;
              case 'p': out += ps + '\n'; break;
              case 'P': out += ps.split('\n')[0] + '\n'; break;
              case 'd': deleted = true; break cycle;
              case 'D': { var nl = ps.indexOf('\n'); if (nl < 0) { deleted = true; break cycle; } ps = ps.slice(nl + 1); pc = 0; continue cycle; }
              case 'a': append += c.text + '\n'; break;
              case 'i': out += c.text + '\n'; break;
              case 'c': { var st = c.state || c; if (!c.a2 || !st.active) out += c.text + '\n'; deleted = true; break cycle; }
              case '=': out += lineNo + '\n'; break;
              case 'l': out += ps.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n') + '$\n'; break;
              case 'n': if (autoprint) out += ps + '\n'; out += append; append = ''; if (li >= lines.length) { autoprint = false; quit = true; break cycle; } ps = lines[li++]; lineNo++; break;
              case 'N': if (li >= lines.length) { break cycle; } ps += '\n' + lines[li++]; lineNo++; break;
              case 'h': hold = ps; break;
              case 'H': hold += '\n' + ps; break;
              case 'g': ps = hold; break;
              case 'G': ps += '\n' + hold; break;
              case 'x': { var tmp = ps; ps = hold; hold = tmp; break; }
              case 'z': ps = ''; break;
              case 'q': quit = true; break cycle;
              case 'Q': quit = true; autoprint = false; break cycle;
              case 'b': if (!c.label) { pc = flat.length; continue cycle; } if (!(c.label in labels)) throw new Err('sed: can\'t find label for jump to `' + c.label + '\''); pc = labels[c.label]; continue cycle;
              case 't': case 'T': { var go = c.op === 't' ? tflag : !tflag; tflag = false; if (go) { if (!c.label) { pc = flat.length; continue cycle; } if (!(c.label in labels)) throw new Err('sed: can\'t find label for jump to `' + c.label + '\''); pc = labels[c.label]; continue cycle; } break; }
            }
            pc++;
          }
          if (!deleted && autoprint) out += ps + '\n';
          out += append;
          if (out.length > 2e6) throw new Err('Too much output');
        }
        return { out: out, err: '' };
      } catch (e) {
        if (e instanceof Err) return { out: out, err: e.message };
        return { out: out, err: 'sed: ' + (e && e.message || e) };
      }
    }
    return { run: run };
  })();

  /* ================================================================== make */
  var Make = (function () {
    function run(src, stdin) {
      var out = '', vars = Object.create(null), rules = [], patterns = [], phony = Object.create(null), firstTarget = null;
      var files = Object.create(null), clock = 1, defaultGoal = null;
      ['main.c', 'util.c', 'util.h', 'notes.txt', 'style.css', 'app.py'].forEach(function (f) { files[f] = 0; });
      var lines = src.replace(/\r/g, '').split('\n'), err = null;
      function E(msg) { return new Err(msg); }
      // ---- expansion ----
      function expand(s, auto, depth) {
        depth = depth || 0;
        if (depth > 50) throw E('make: *** Recursive variable references itself (eventually).  Stop.');
        var res = '', i = 0;
        while (i < s.length) {
          var c = s[i];
          if (c !== '$') { res += c; i++; continue; }
          var n = s[i + 1];
          if (n === '$') { res += '$'; i += 2; continue; }
          if (n === '(' || n === '{') {
            var close = n === '(' ? ')' : '}', d = 1, j = i + 2;
            while (j < s.length && d) { if (s[j] === n) d++; else if (s[j] === close) d--; if (d) j++; }
            if (d) throw E('Makefile: *** unterminated variable reference.  Stop.');
            res += ref(s.slice(i + 2, j), auto, depth);
            i = j + 1; continue;
          }
          if (n === undefined) { i++; continue; }
          res += ref(n, auto, depth); i += 2;
        }
        return res;
      }
      function splitArgs(s) { var parts = [], d = 0, cur = ''; for (var i = 0; i < s.length; i++) { var c = s[i]; if (c === '(' || c === '{') d++; if (c === ')' || c === '}') d--; if (c === ',' && !d) { parts.push(cur); cur = ''; continue; } cur += c; } parts.push(cur); return parts; }
      function words(s) { return s.trim() ? s.trim().split(/\s+/) : []; }
      function patMatch(pat, w) { var p = pat.indexOf('%'); if (p < 0) return pat === w ? '' : null; var pre = pat.slice(0, p), suf = pat.slice(p + 1); if (w.length >= pre.length + suf.length && w.startsWith(pre) && w.endsWith(suf)) return w.slice(pre.length, w.length - suf.length); return null; }
      function patSub(pat, rep, w) { var st = patMatch(pat, w); if (st === null) return w; return rep.indexOf('%') >= 0 ? rep.replace('%', st) : rep; }
      function glob(p) { var re = new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '.') + '$'); return Object.keys(files).filter(function (f) { return re.test(f); }).sort(); }
      function ref(name, auto, depth) {
        var m = /^(\w+)\s+([\s\S]*)$/.exec(name);
        var FN = { wildcard: 1, patsubst: 1, subst: 1, addprefix: 1, addsuffix: 1, words: 1, word: 1, firstword: 1, lastword: 1, sort: 1, strip: 1, filter: 1, 'filter-out': 1, notdir: 1, dir: 1, basename: 1, suffix: 1, foreach: 1, if: 1, info: 1, warning: 1, error: 1, shell: 1, join: 1, findstring: 1, or: 1, and: 1, call: 1, origin: 1, value: 1, abspath: 1, realpath: 1 };
        if (m && FN[m[1]]) {
          var f = m[1], raw = splitArgs(m[2]);
          if (f === 'foreach') { var v = expand(raw[0], auto, depth + 1).trim(), list = words(expand(raw[1], auto, depth + 1)), saved = vars[v]; var r = list.map(function (x) { vars[v] = { v: x, simple: true }; return expand(raw.slice(2).join(','), auto, depth + 1); }).join(' '); if (saved) vars[v] = saved; else delete vars[v]; return r; }
          if (f === 'if') { var cond = expand(raw[0], auto, depth + 1).trim(); return cond ? expand(raw[1] || '', auto, depth + 1) : expand(raw.slice(2).join(',') || '', auto, depth + 1); }
          if (f === 'call') { var fname = expand(raw[0], auto, depth + 1).trim(), saveArgs = {}; raw.slice(1).forEach(function (a, i) { saveArgs[i + 1] = vars[String(i + 1)]; vars[String(i + 1)] = { v: expand(a, auto, depth + 1), simple: true }; }); var body = vars[fname] ? (vars[fname].simple ? vars[fname].v : expand(vars[fname].v, auto, depth + 1)) : ''; Object.keys(saveArgs).forEach(function (k) { if (saveArgs[k]) vars[k] = saveArgs[k]; else delete vars[k]; }); return body; }
          var a = raw.map(function (x) { return expand(x, auto, depth + 1); });
          switch (f) {
            case 'wildcard': return words(a[0]).map(glob).reduce(function (x, y) { return x.concat(y); }, []).join(' ');
            case 'patsubst': return words(a[2]).map(function (w) { return patSub(a[0].trim(), a[1].trim(), w); }).join(' ');
            case 'subst': return a.slice(2).join(',').split(a[0]).join(a[1]);
            case 'addprefix': return words(a[1]).map(function (w) { return a[0].trim() + w; }).join(' ');
            case 'addsuffix': return words(a[1]).map(function (w) { return w + a[0].trim(); }).join(' ');
            case 'words': return String(words(a[0]).length);
            case 'word': return words(a[1])[+a[0] - 1] || '';
            case 'firstword': return words(a[0])[0] || '';
            case 'lastword': { var ws = words(a[0]); return ws[ws.length - 1] || ''; }
            case 'sort': return Array.from(new Set(words(a[0]))).sort().join(' ');
            case 'strip': return words(a[0]).join(' ');
            case 'filter': { var pats = words(a[0]); return words(a[1]).filter(function (w) { return pats.some(function (p) { return patMatch(p, w) !== null; }); }).join(' '); }
            case 'filter-out': { var pats2 = words(a[0]); return words(a[1]).filter(function (w) { return !pats2.some(function (p) { return patMatch(p, w) !== null; }); }).join(' '); }
            case 'notdir': return words(a[0]).map(function (w) { return w.slice(w.lastIndexOf('/') + 1); }).join(' ');
            case 'dir': return words(a[0]).map(function (w) { var k = w.lastIndexOf('/'); return k < 0 ? './' : w.slice(0, k + 1); }).join(' ');
            case 'basename': return words(a[0]).map(function (w) { var k = w.lastIndexOf('.'); return k > w.lastIndexOf('/') ? w.slice(0, k) : w; }).join(' ');
            case 'suffix': return words(a[0]).map(function (w) { var k = w.lastIndexOf('.'); return k > w.lastIndexOf('/') ? w.slice(k) : ''; }).filter(Boolean).join(' ');
            case 'join': { var x = words(a[0]), y = words(a[1]), r2 = []; for (var i = 0; i < Math.max(x.length, y.length); i++) r2.push((x[i] || '') + (y[i] || '')); return r2.join(' '); }
            case 'findstring': return a[1].indexOf(a[0]) >= 0 ? a[0] : '';
            case 'or': for (var o = 0; o < a.length; o++) if (a[o].trim()) return a[o].trim(); return '';
            case 'and': { var last = ''; for (var q = 0; q < a.length; q++) { if (!a[q].trim()) return ''; last = a[q].trim(); } return last; }
            case 'info': out += a.join(',') + '\n'; return '';
            case 'warning': out += 'Makefile: ' + a.join(',') + '\n'; return '';
            case 'error': throw E('Makefile: *** ' + a.join(',') + '.  Stop.');
            case 'shell': return shellCapture(a[0]);
            case 'origin': return vars[a[0].trim()] ? 'file' : 'undefined';
            case 'value': return vars[a[0].trim()] ? vars[a[0].trim()].v : '';
            case 'abspath': case 'realpath': return words(a[0]).map(function (w) { return '/home/you/project/' + w.replace(/^\.\//, ''); }).join(' ');
          }
        }
        // substitution reference $(VAR:.c=.o)
        var sr = /^([^:]+):([^=]*)=(.*)$/.exec(name);
        if (sr) { var base = ref(sr[1], auto, depth + 1), from = sr[2], to = sr[3]; if (from.indexOf('%') < 0) { from = '%' + from; to = '%' + to; } return words(base).map(function (w) { return patSub(from, to, w); }).join(' '); }
        if (auto) {
          switch (name) {
            case '@': return auto.target;
            case '<': return auto.deps[0] || '';
            case '^': return Array.from(new Set(auto.deps)).join(' ');
            case '+': return auto.deps.join(' ');
            case '?': return auto.newer.join(' ');
            case '*': return auto.stem || '';
            case '@D': return auto.target.indexOf('/') < 0 ? '.' : auto.target.slice(0, auto.target.lastIndexOf('/'));
            case '@F': return auto.target.slice(auto.target.lastIndexOf('/') + 1);
          }
        }
        var v = vars[name];
        if (!v) { if (name === 'MAKE') return 'make'; if (name === 'CURDIR') return '/home/you/project'; if (name === 'SHELL') return '/bin/sh'; if (name === 'CC') return 'cc'; if (name === 'CXX') return 'g++'; if (name === 'RM') return 'rm -f'; return ''; }
        return v.simple ? v.v : expand(v.v, auto, depth + 1);
      }
      // ---- parsing ----
      var curRule = null, ifStack = [], defineName = null, defineBuf = [];
      var firstMake = ((stdin || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean)[0] || '').split(/\s+/);
      if (firstMake[0] === 'make') firstMake.slice(1).forEach(function (a) { var kv = /^(\w+)=(.*)$/.exec(a); if (kv) vars[kv[1]] = { v: kv[2], simple: true, cmd: true }; });
      function active() { return ifStack.every(function (x) { return x.on; }); }
      for (var ln = 0; ln < lines.length; ln++) {
        var raw = lines[ln], lineNo = ln + 1;
        while (/\\$/.test(raw) && ln + 1 < lines.length) { raw = raw.slice(0, -1) + ' ' + lines[++ln].replace(/^\s+/, ''); }
        if (defineName !== null) {
          if (/^\s*endef\s*$/.test(raw)) { vars[defineName] = { v: defineBuf.join('\n'), simple: false }; defineName = null; continue; }
          defineBuf.push(raw); continue;
        }
        var isRecipe = /^\t/.test(raw) || (curRule && /^ {2,}\S/.test(raw) && !/^\s*(\w+\s*(\?|:|\+|!)?=|ifeq|ifneq|ifdef|ifndef|else|endif)/.test(raw) && !/^[^#\s].*:/.test(raw));
        if (isRecipe && curRule && active()) {
          var cmd = raw.replace(/^\s+/, '');
          if (cmd && cmd[0] !== '#') curRule.recipe.push({ text: cmd, line: lineNo });
          else if (cmd[0] === '#') curRule.recipe.push({ text: cmd, line: lineNo, comment: true });
          continue;
        }
        if (isRecipe && !curRule && raw.trim() && active()) throw E('Makefile:' + lineNo + ': *** recipe commences before first target.  Stop.');
        var line = raw.replace(/(^|[^\\])#.*$/, '$1');
        if (!line.trim()) { continue; }
        var cond = /^\s*(ifeq|ifneq|ifdef|ifndef|else|endif)\b\s*(.*)$/.exec(line);
        if (cond) {
          var kw = cond[1], rest = cond[2].trim();
          if (kw === 'endif') { if (!ifStack.length) throw E('Makefile:' + lineNo + ': *** extraneous \'endif\'.  Stop.'); ifStack.pop(); continue; }
          if (kw === 'else') { if (!ifStack.length) throw E('Makefile:' + lineNo + ': *** extraneous \'else\'.  Stop.'); var top = ifStack[ifStack.length - 1]; top.on = !top.done && !top.on; if (top.on) top.done = true; continue; }
          var on;
          if (kw === 'ifdef' || kw === 'ifndef') { var dv = vars[expand(rest).trim()]; on = !!(dv && dv.v !== ''); if (kw === 'ifndef') on = !on; }
          else {
            var args;
            var pm = /^\((.*)\)$/.exec(rest);
            if (pm) args = splitArgs(pm[1]); else { var qm = /^(["'])(.*?)\1\s+(["'])(.*?)\3$/.exec(rest); args = qm ? [qm[2], qm[4]] : [rest, '']; }
            on = expand(args[0]).trim() === expand(args[1] || '').trim(); if (kw === 'ifneq') on = !on;
          }
          on = on && active();
          ifStack.push({ on: on, done: on });
          continue;
        }
        if (!active()) continue;
        var dm = /^\s*define\s+(\S+)/.exec(line);
        if (dm) { defineName = dm[1]; defineBuf = []; continue; }
        var am = /^\s*(override\s+|export\s+)?([A-Za-z_][\w.-]*)\s*(:::=|::=|:=|\?=|\+=|!=|=)\s*(.*)$/.exec(line);
        if (am && !/^[^=]*:[^=]*:/.test(line.replace(/:=|::=/, ''))) {
          var name = am[2], op = am[3], val = am[4].replace(/\s+$/, '');
          if (vars[name] && vars[name].cmd) { curRule = null; continue; }
          if (op === '=') vars[name] = { v: val, simple: false };
          else if (op === ':=' || op === '::=' || op === ':::=') vars[name] = { v: expand(val), simple: true };
          else if (op === '?=') { if (!vars[name]) vars[name] = { v: val, simple: false }; }
          else if (op === '+=') { if (vars[name]) vars[name] = vars[name].simple ? { v: vars[name].v + ' ' + expand(val), simple: true } : { v: vars[name].v + ' ' + val, simple: false }; else vars[name] = { v: val, simple: false }; }
          else if (op === '!=') vars[name] = { v: shellCapture(expand(val)), simple: true };
          curRule = null;
          continue;
        }
        if (/^\s*(include|-include|sinclude|export|unexport|vpath)\b/.test(line)) continue;
        var colon = findColon(line);
        if (colon >= 0) {
          var left = expand(line.slice(0, colon)).trim(), right = line.slice(colon + 1), dbl = false;
          if (right[0] === ':') { dbl = true; right = right.slice(1); }
          var inline = null, semi = right.indexOf(';');
          if (semi >= 0) { inline = right.slice(semi + 1).trim(); right = right.slice(0, semi); }
          var targets = words(left), deps = words(expand(right));
          var orderOnly = [], bar = deps.indexOf('|'); if (bar >= 0) { orderOnly = deps.slice(bar + 1); deps = deps.slice(0, bar); }
          if (!targets.length) throw E('Makefile:' + lineNo + ': *** missing target name.  Stop.');
          if (targets[0] === '.PHONY') { deps.forEach(function (d) { phony[d] = true; }); curRule = null; continue; }
          if (targets[0] === '.DEFAULT_GOAL') { continue; }
          if (/^\.(SUFFIXES|SILENT|ONESHELL|DELETE_ON_ERROR|PRECIOUS|INTERMEDIATE|SECONDARY|NOTPARALLEL|EXPORT_ALL_VARIABLES)$/.test(targets[0])) { curRule = null; continue; }
          var rule = { targets: targets, deps: deps, orderOnly: orderOnly, recipe: [], line: lineNo };
          if (inline) rule.recipe.push({ text: inline, line: lineNo });
          if (targets.some(function (t) { return t.indexOf('%') >= 0; })) patterns.push(rule);
          else {
            rules.push(rule);
            if (!firstTarget && targets[0][0] !== '.') firstTarget = targets[0];
          }
          curRule = rule;
          continue;
        }
        if (/^\s+\S/.test(raw) && !curRule) throw E('Makefile:' + lineNo + ': *** recipe commences before first target.  Stop.');
        throw E('Makefile:' + lineNo + ': *** missing separator.  Stop.');
      }
      function findColon(l) { var d = 0; for (var i = 0; i < l.length; i++) { var c = l[i]; if (c === '(' || c === '{') d++; if (c === ')' || c === '}') d--; if (c === ':' && !d && l[i + 1] !== '=') return i; } return -1; }
      if (ifStack.length) throw E('Makefile: *** missing \'endif\'.  Stop.');
      if (vars['.DEFAULT_GOAL']) defaultGoal = expand(vars['.DEFAULT_GOAL'].v).trim();
      // ---- rule database ----
      var explicit = Object.create(null);
      rules.forEach(function (r) {
        r.targets.forEach(function (t) {
          var e = explicit[t] || (explicit[t] = { deps: [], recipe: null, line: r.line });
          e.deps = e.deps.concat(r.deps);
          if (r.recipe.length) { if (e.recipe && e.recipe !== r.recipe) out += 'Makefile:' + r.line + ': warning: overriding recipe for target \'' + t + '\'\n'; e.recipe = r.recipe; e.recipeLine = r.line; }
        });
      });
      // ---- virtual files: source files exist from the start ----
      function looksLikeSource(f) { return /\.(c|h|cpp|hpp|cc|py|js|ts|java|txt|md|css|html|json|csv|s|go|rs|png|jpg|in|cfg|ini|yaml|yml|toml|sh|xml)$/i.test(f) || f.indexOf('/') >= 0 && /\.\w+$/.test(f); }
      var allDeps = []; rules.forEach(function (r) { allDeps = allDeps.concat(r.deps); });
      allDeps.forEach(function (d) { if (!explicit[d] && !phony[d] && looksLikeSource(d) && !patterns.some(function (p) { return p.targets.some(function (t) { return patMatch(t, d) !== null; }); })) files[d] = 0; });
      patterns.forEach(function (pr) { pr.targets.forEach(function (tp) { allDeps.forEach(function (d) { var st = patMatch(tp, d); if (st === null) return; pr.deps.forEach(function (pd) { var src = pd.replace('%', st); if (!explicit[src] && looksLikeSource(src) && files[src] === undefined) files[src] = 0; }); }); }); });
      // ---- a tiny shell for recipes ----
      function shellWords(s) {
        var out2 = [], cur = '', q = null, had = false;
        for (var i = 0; i < s.length; i++) {
          var c = s[i];
          if (q) { if (c === q) q = null; else if (c === '\\' && q === '"' && /["\\$`]/.test(s[i + 1])) cur += s[++i]; else cur += c; continue; }
          if (c === '"' || c === "'") { q = c; had = true; continue; }
          if (c === '\\') { cur += s[++i] || ''; had = true; continue; }
          if (/\s/.test(c)) { if (cur || had) { out2.push(cur); cur = ''; had = false; } continue; }
          cur += c;
        }
        if (q) throw E('/bin/sh: 1: Syntax error: Unterminated quoted string');
        if (cur || had) out2.push(cur);
        return out2;
      }
      function shellCapture(cmd) { var r = sh(cmd, true); return r.out.replace(/\n+$/, '').replace(/\n/g, ' '); }
      var env = Object.create(null);
      function sh(cmdline, capture) {
        var res = { out: '', code: 0 };
        var parts = cmdline.split(/\s*(&&|\|\||;)\s*/), lastCode = 0, skip = false;
        for (var p = 0; p < parts.length; p++) {
          var seg = parts[p];
          if (seg === '&&') { skip = lastCode !== 0; continue; }
          if (seg === '||') { skip = lastCode === 0; continue; }
          if (seg === ';') { skip = false; continue; }
          if (skip || !seg.trim()) continue;
          var redirect = null, m = /^(.*?)\s*(>>?)\s*(\S+)\s*$/.exec(seg);
          if (m && !/^\s*echo\s+["'][^"']*>/.test(seg)) { seg = m[1]; redirect = { append: m[2] === '>>', file: m[3] }; }
          seg = seg.replace(/\$\{?(\w+)\}?/g, function (x, n) { return env[n] !== undefined ? env[n] : ''; });
          var w = shellWords(seg), text = '', code = 0;
          var cmd = w[0];
          switch (cmd) {
            case 'echo': { var nl = true; if (w[1] === '-n') { nl = false; w.splice(1, 1); } if (w[1] === '-e') w.splice(1, 1); text = w.slice(1).join(' ') + (nl ? '\n' : ''); break; }
            case 'printf': text = Awk.cfmt(w[1] || '', w.slice(2)).replace(/\\n/g, '\n').replace(/\\t/g, '\t'); break;
            case 'touch': w.slice(1).forEach(function (f) { files[f] = clock++; }); break;
            case 'rm': w.slice(1).filter(function (x) { return x[0] !== '-'; }).forEach(function (f) { glob(f).concat(files[f] !== undefined ? [f] : []).forEach(function (g) { delete files[g]; }); }); break;
            case 'mkdir': w.slice(1).filter(function (x) { return x[0] !== '-'; }).forEach(function (f) { files[f.replace(/\/$/, '') + '/'] = clock++; }); break;
            case 'cp': case 'mv': { var args = w.slice(1).filter(function (x) { return x[0] !== '-'; }); if (args.length >= 2) { var dst = args[args.length - 1]; args.slice(0, -1).forEach(function (s) { if (files[s] === undefined) { text += cmd + ': cannot stat \'' + s + '\': No such file or directory\n'; code = 1; return; } var target = files[dst + '/'] !== undefined ? dst + '/' + s.slice(s.lastIndexOf('/') + 1) : dst; files[target] = clock++; if (cmd === 'mv') delete files[s]; }); } break; }
            case 'cat': w.slice(1).forEach(function (f) { if (files[f] === undefined) { text += 'cat: ' + f + ': No such file or directory\n'; code = 1; } else text += (fileText[f] || '') ; }); break;
            case 'ls': text = Object.keys(files).filter(function (f) { return f.indexOf('/') < 0 || /\/$/.test(f); }).sort().join('  ') + '\n'; break;
            case 'true': case ':': break;
            case 'false': code = 1; break;
            case 'exit': code = +(w[1] || 0); break;
            case 'export': w.slice(1).forEach(function (a) { var kv = a.split('='); env[kv[0]] = kv.slice(1).join('='); }); break;
            case 'sleep': case 'cd': case 'chmod': case 'test': case '[': case 'tar': case 'zip': case 'git': break;
            default: {
              if (/^\w+=/.test(cmd) && w.length === 1) { var kv2 = cmd.split('='); env[kv2[0]] = kv2.slice(1).join('='); break; }
              var known = /^(cc|gcc|g\+\+|clang|clang\+\+|ld|ar|as|javac|java|python3?|node|npm|npx|pip3?|go|rustc|cargo|tsc|sass|pandoc|convert|zip|docker|make|install|strip|ranlib)$/;
              if (!known.test(cmd)) { text = '/bin/sh: 1: ' + cmd + ': not found\n'; code = 127; break; }
              var oi = w.indexOf('-o');
              if (oi >= 0 && w[oi + 1]) files[w[oi + 1]] = clock++;
              else if ((cmd === 'gcc' || cmd === 'cc' || cmd === 'g++' || cmd === 'clang') && w.indexOf('-c') >= 0) w.slice(1).filter(function (x) { return /\.(c|cpp|cc)$/.test(x); }).forEach(function (f) { files[f.replace(/\.(c|cpp|cc)$/, '.o')] = clock++; });
              else if (cmd === 'gcc' || cmd === 'cc' || cmd === 'g++' || cmd === 'clang') files['a.out'] = clock++;
              else if (cmd === 'javac') w.slice(1).filter(function (x) { return /\.java$/.test(x); }).forEach(function (f) { files[f.replace(/\.java$/, '.class')] = clock++; });
              else if (cmd === 'tsc') w.slice(1).filter(function (x) { return /\.ts$/.test(x); }).forEach(function (f) { files[f.replace(/\.ts$/, '.js')] = clock++; });
              w.slice(1).forEach(function (x) { if (/\.(c|cpp|cc|java|ts|py|js)$/.test(x) && files[x] === undefined && cmd !== 'python' && cmd !== 'python3' && cmd !== 'node') { text += cmd + ': error: ' + x + ': No such file or directory\n'; code = 1; } });
              if ((cmd === 'python' || cmd === 'python3' || cmd === 'node') && w[1] && files[w[1]] === undefined) { text += cmd + ': can\'t open file \'' + w[1] + '\': No such file or directory\n'; code = 2; }
              else if (cmd === 'python' || cmd === 'python3' || cmd === 'node' || cmd === 'java') { if (fileText['run:' + w[1]]) text += fileText['run:' + w[1]]; }
            }
          }
          if (redirect) { files[redirect.file] = clock++; fileText[redirect.file] = (redirect.append ? (fileText[redirect.file] || '') : '') + text; text = ''; }
          res.out += text; lastCode = code;
        }
        res.code = lastCode;
        return res;
      }
      var fileText = Object.create(null);
      // ---- building ----
      function findRule(t) {
        if (explicit[t] && explicit[t].recipe) return { deps: explicit[t].deps, recipe: explicit[t].recipe, stem: '', line: explicit[t].recipeLine };
        for (var i = 0; i < patterns.length; i++) {
          var pr = patterns[i];
          for (var j = 0; j < pr.targets.length; j++) {
            var stem = patMatch(pr.targets[j], t);
            if (stem === null) continue;
            var deps = pr.deps.map(function (d) { return d.replace('%', stem); });
            if (deps.every(function (d) { return files[d] !== undefined || explicit[d] || canMake(d, 0); })) return { deps: deps.concat(explicit[t] ? explicit[t].deps : []), recipe: pr.recipe, stem: stem, line: pr.line };
          }
        }
        if (explicit[t]) return { deps: explicit[t].deps, recipe: null, stem: '', line: explicit[t].line };
        return null;
      }
      function canMake(t, depth) { if (depth > 5) return false; if (explicit[t]) return true; for (var i = 0; i < patterns.length; i++) { var pr = patterns[i]; for (var j = 0; j < pr.targets.length; j++) { var st = patMatch(pr.targets[j], t); if (st !== null && pr.deps.every(function (d) { var dd = d.replace('%', st); return files[dd] !== undefined || canMake(dd, depth + 1); })) return true; } } return false; }
      var building = Object.create(null), made = Object.create(null), didWork;
      function build(t, parent) {
        if (made[t] !== undefined) return made[t];
        if (building[t]) { out += 'make: Circular ' + parent + ' <- ' + t + ' dependency dropped.\n'; return files[t] || 0; }
        building[t] = true;
        var r = findRule(t);
        if (!r) {
          if (files[t] !== undefined) { made[t] = files[t]; return files[t]; }
          throw E('make: *** No rule to make target \'' + t + '\'' + (parent ? ', needed by \'' + parent + '\'' : '') + '.  Stop.');
        }
        var newest = 0, newer = [];
        r.deps.forEach(function (d) { var tm = build(d, t); if (tm > newest) newest = tm; });
        var exists = files[t] !== undefined && !phony[t];
        r.deps.forEach(function (d) { if (!exists || (made[d] || 0) > files[t]) newer.push(d); });
        var need = !exists || r.deps.some(function (d) { return (made[d] || 0) > files[t] || phony[d]; });
        if (need && r.recipe) {
          var auto = { target: t, deps: r.deps, newer: newer, stem: r.stem };
          for (var k = 0; k < r.recipe.length; k++) {
            var step = r.recipe[k];
            var cmd = expand(step.text, auto);
            var silent = false, ignore = false;
            while (/^[@\-+]/.test(cmd)) { if (cmd[0] === '@') silent = true; if (cmd[0] === '-') ignore = true; cmd = cmd.slice(1); }
            if (step.comment) { out += cmd + '\n'; continue; }
            if (!silent) out += cmd + '\n';
            var res = sh(cmd);
            out += res.out;
            didWork = true;
            if (res.code) {
              if (ignore) { out += 'make: [Makefile:' + step.line + ': ' + t + '] Error ' + res.code + ' (ignored)\n'; continue; }
              throw E('make: *** [Makefile:' + step.line + ': ' + t + '] Error ' + res.code);
            }
          }
          made[t] = files[t] !== undefined && !phony[t] && files[t] >= clock - 1 ? files[t] : clock++;
        } else if (need && !r.recipe && !r.deps.length && files[t] === undefined && !phony[t]) {
          made[t] = clock++;
        } else made[t] = phony[t] ? clock++ : (files[t] !== undefined ? Math.max(files[t], newest) : newest);
        building[t] = false;
        return made[t];
      }
      function makeGoals(goals) {
        if (!goals.length) { var g = defaultGoal || firstTarget; if (!g) throw E('make: *** No targets.  Stop.'); goals = [g]; }
        goals.forEach(function (g) {
          building = Object.create(null); made = Object.create(null); didWork = false;
          var r = findRule(g);
          build(g, null);
          if (!didWork) {
            if (r && r.recipe && !phony[g]) out += 'make: \'' + g + '\' is up to date.\n';
            else out += 'make: Nothing to be done for \'' + g + '\'.\n';
          }
        });
      }
      try {
        var cmds = (stdin || '').replace(/\r/g, '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        if (!cmds.length) cmds = ['make'];
        var first = true;
        cmds.forEach(function (c) {
          if (!first) out += '$ ' + c + '\n';
          first = false;
          var w = c.split(/\s+/);
          if (w[0] === 'make') {
            var goals = [];
            w.slice(1).forEach(function (a) { var kv = /^(\w+)=(.*)$/.exec(a); if (kv) vars[kv[1]] = { v: kv[2], simple: true }; else if (a[0] !== '-') goals.push(a); });
            try { makeGoals(goals); } catch (e) { if (!(e instanceof Err)) throw e; out += e.message + '\n'; }
          } else if (w[0] === 'touch') { w.slice(1).forEach(function (f) { files[f] = clock++; }); }
          else if (w[0] === 'ls') out += Object.keys(files).sort().join('  ') + '\n';
          else if (w[0] === 'rm') w.slice(1).filter(function (x) { return x[0] !== '-'; }).forEach(function (f) { delete files[f]; });
          else out += 'In the Input box you can use: make, make <target>, touch <file>, ls, rm <file>\n';
        });
        var errLine = /(\*\*\* .*Stop\.|\*\*\* \[.*\] Error \d+)\n?$/.exec(out);
        if (errLine && cmds.length === 1) return { out: out.slice(0, errLine.index), err: errLine[1] };
        return { out: out, err: '' };
      } catch (e) {
        if (e instanceof Err) return { out: out, err: e.message };
        throw e;
      }
      void err;
    }
    return { run: run };
  })();

  /* ================================================================== Docker */
  var Docker = (function () {
    var KNOWN = { FROM: 1, RUN: 1, CMD: 1, LABEL: 1, MAINTAINER: 1, EXPOSE: 1, ENV: 1, ADD: 1, COPY: 1, ENTRYPOINT: 1, VOLUME: 1, USER: 1, WORKDIR: 1, ARG: 1, ONBUILD: 1, STOPSIGNAL: 1, HEALTHCHECK: 1, SHELL: 1 };
    var CONTEXT = {
      'app.py': 'print("Hello from Python in a container!")\n',
      'app.js': 'console.log("Hello from Node in a container!")\n',
      'index.html': '<h1>Hello from nginx!</h1>\n',
      'requirements.txt': 'flask\nrequests\n',
      'package.json': '{ "name": "app", "dependencies": { "express": "^4.19.0" } }\n',
      'README.md': '# My app\n',
      'main.go': 'package main\n',
      'hello.sh': 'echo "Hello from a shell script!"\n'
    };
    function parseLines(src) {
      var raw = src.replace(/\r/g, '').split('\n'), out = [], buf = '', start = 0, escape = '\\';
      var m0 = /^#\s*escape\s*=\s*(\S)/.exec(raw[0] || ''); if (m0) escape = m0[1];
      for (var i = 0; i < raw.length; i++) {
        var l = raw[i];
        if (!buf && /^\s*#/.test(l)) continue;
        if (!buf && !l.trim()) continue;
        if (!buf) start = i + 1;
        if (buf && /^\s*#/.test(l)) continue;
        var t = l.replace(/\s+$/, '');
        if (t.endsWith(escape)) { buf += t.slice(0, -1) + ' '; continue; }
        buf += t;
        out.push({ text: buf.trim(), line: start });
        buf = '';
      }
      if (buf.trim()) out.push({ text: buf.trim(), line: start });
      return out;
    }
    function parseJSONArray(s) { try { var v = JSON.parse(s); if (Array.isArray(v) && v.every(function (x) { return typeof x === 'string'; })) return v; } catch (e) {} return null; }
    function shellWords(s) { var out = [], cur = '', q = null, had = false; for (var i = 0; i < s.length; i++) { var c = s[i]; if (q) { if (c === q) q = null; else cur += c; continue; } if (c === '"' || c === "'") { q = c; had = true; continue; } if (c === '\\') { cur += s[++i] || ''; continue; } if (/\s/.test(c)) { if (cur || had) { out.push(cur); cur = ''; had = false; } continue; } cur += c; } if (cur || had) out.push(cur); return out; }
    function run(src, stdin) {
      var out = '', lines = parseLines(src), env = Object.create(null), args = Object.create(null), fs = Object.create(null);
      var workdir = '/', user = 'root', cmd = null, entry = null, exposed = [], base = null, steps = 0, labels = [];
      var buildArgs = Object.create(null);
      (stdin || '').split('\n').forEach(function (l) { var m = /^\s*--build-arg\s+(\w+)=(.*)$/.exec(l); if (m) buildArgs[m[1]] = m[2]; });
      var runArgs = null;
      (stdin || '').split('\n').forEach(function (l) { var m = /^\s*docker\s+run\s+(?:-\S+\s+(?:\S+\s+)?)*app(?::\w+)?\s*(.*)$/.exec(l); if (m) runArgs = m[1].trim(); });
      function E(msg) { return new Err(msg); }
      function subst(s) { return s.replace(/\$\{(\w+)(?::-([^}]*))?\}|\$(\w+)/g, function (m, a, def, b) { var n = a || b; var v = env[n] !== undefined ? env[n] : args[n]; if (v === undefined || v === '') return def !== undefined ? def : ''; return v; }); }
      function abs(p) { if (p === '.' || p === './') return workdir; if (p[0] === '/') return p.replace(/\/+$/, '') || '/'; return (workdir === '/' ? '' : workdir) + '/' + p.replace(/^\.\//, '').replace(/\/+$/, ''); }
      function shellRun(c) {
        var text = '', parts = c.split(/\s*(&&|;)\s*/);
        for (var i = 0; i < parts.length; i++) {
          var seg = parts[i];
          if (seg === '&&' || seg === ';' || !seg.trim()) continue;
          var redir = null, m = /^(.*?)\s*(>>?)\s*(\S+)\s*$/.exec(seg);
          if (m) { seg = m[1]; redir = { append: m[2] === '>>', file: abs(m[3]) }; }
          var w = shellWords(seg), t = '', code = 0;
          switch (w[0]) {
            case 'echo': t = w.slice(1).filter(function (x, k) { return !(k === 0 && x === '-e'); }).join(' ') + '\n'; break;
            case 'mkdir': w.slice(1).filter(function (x) { return x[0] !== '-'; }).forEach(function (d) { fs[abs(d) + '/'] = ''; }); break;
            case 'touch': w.slice(1).forEach(function (f) { if (fs[abs(f)] === undefined) fs[abs(f)] = ''; }); break;
            case 'cat': w.slice(1).forEach(function (f) { if (fs[abs(f)] === undefined) { t += 'cat: ' + f + ': No such file or directory\n'; code = 1; } else t += fs[abs(f)]; }); break;
            case 'ls': { var dir = abs(w.filter(function (x) { return x[0] !== '-'; })[1] || '.'), pre = dir === '/' ? '/' : dir + '/'; t = Object.keys(fs).filter(function (f) { return f.startsWith(pre) && f.slice(pre.length).replace(/\/$/, '').indexOf('/') < 0 && f !== pre; }).map(function (f) { return f.slice(pre.length).replace(/\/$/, ''); }).sort().join('\n') + '\n'; break; }
            case 'rm': w.slice(1).filter(function (x) { return x[0] !== '-'; }).forEach(function (f) { var p = abs(f); Object.keys(fs).forEach(function (k) { if (k === p || k.startsWith(p + '/')) delete fs[k]; }); }); break;
            case 'pwd': t = workdir + '\n'; break;
            case 'whoami': t = user + '\n'; break;
            case 'apt-get': case 'apt': if (w[1] === 'install') t = w.slice(2).filter(function (x) { return x[0] !== '-'; }).map(function (p) { return 'Setting up ' + p + ' ...\n'; }).join(''); else if (w[1] === 'update') t = 'Reading package lists... Done\n'; break;
            case 'apk': if (w[1] === 'add') t = w.slice(2).filter(function (x) { return x[0] !== '-'; }).map(function (p) { return '(1/1) Installing ' + p + '\n'; }).join('') + 'OK\n'; break;
            case 'pip': case 'pip3': if (w[1] === 'install') { var pk = w.slice(2).filter(function (x) { return x[0] !== '-'; }), rq = w.indexOf('-r'); if (rq >= 0) { var rf = abs(w[rq + 1]); if (fs[rf] === undefined) { t = 'ERROR: Could not open requirements file: ' + w[rq + 1] + ' (did you COPY it first?)\n'; code = 1; break; } pk = fs[rf].split('\n').filter(Boolean); } t = 'Successfully installed ' + pk.filter(function (x) { return x !== w[rq + 1]; }).join(' ') + '\n'; } break;
            case 'npm': if (w[1] === 'install' || w[1] === 'ci' || w[1] === 'i') { if (fs[abs('package.json')] === undefined && w.length <= 2) { t = 'npm ERR! enoent Could not read package.json (did you COPY it first?)\n'; code = 1; break; } t = 'added ' + (w.length > 2 ? w.length - 2 : 57) + ' packages in 2s\n'; fs[abs('node_modules') + '/'] = ''; } else if (w[1] === 'run' && w[2] === 'build') t = '> build\nBuild finished.\n'; break;
            case 'go': if (w[1] === 'build') { var oo = w.indexOf('-o'); fs[abs(oo >= 0 ? w[oo + 1] : 'app')] = '#binary'; } break;
            case 'chmod': case 'cd': case 'true': case 'useradd': case 'adduser': case 'addgroup': case 'groupadd': case 'curl': case 'wget': case 'git': case 'tar': case 'unzip': case 'sleep': case 'export': break;
            case 'false': code = 1; break;
            case 'python': case 'python3': case 'node': case 'sh': case 'bash': {
              var f = w[1];
              if (!f) break;
              if (f === '--version' || f === '-V' || f === '-v') { t = w[0] === 'node' ? 'v' + (env.NODE_VERSION || '20') + '.11.0\n' : w[0] === 'python' || w[0] === 'python3' ? 'Python ' + (env.PYTHON_VERSION || '3.12') + '.4\n' : 'GNU bash, version 5.2\n'; break; }
              if (w[1] === '-c') { t = w[0] === 'python' || w[0] === 'python3' ? ((/print\((["'])(.*)\1\)/.exec(w[2]) || [0, 0, ''])[2] + '\n') : shellRun(w[2]).text; break; }
              if (fs[abs(f)] === undefined) { t = w[0] + ': can\'t open file \'' + abs(f) + '\': No such file or directory\n'; code = 2; break; }
              var content = fs[abs(f)], pm;
              if (w[0] === 'node') { var re1 = /console\.log\((["'`])(.*?)\1\)/g; while ((pm = re1.exec(content))) t += pm[2] + '\n'; }
              else if (w[0] === 'sh' || w[0] === 'bash') { t += content.split('\n').filter(Boolean).map(function (l) { return shellRun(subst(l)).text; }).join(''); }
              else { var re2 = /print\((["'])(.*?)\1\)/g; while ((pm = re2.exec(content))) t += pm[2] + '\n'; }
              break;
            }
            default: {
              if (/^\w+=/.test(w[0])) { var kv = w[0].split('='); env[kv[0]] = kv.slice(1).join('='); break; }
              if (fs[abs(w[0])] !== undefined && /^\.\//.test(w[0])) { t = fs[abs(w[0])] === '#binary' ? 'Hello from Go!\n' : ''; break; }
              t = '/bin/sh: 1: ' + w[0] + ': not found\n'; code = 127;
            }
          }
          if (redir) { fs[redir.file] = (redir.append ? fs[redir.file] || '' : '') + t; t = ''; }
          text += t;
          if (code) return { text: text, code: code };
        }
        return { text: text, code: 0 };
      }
      try {
        if (!lines.length) throw E('ERROR: failed to solve: the Dockerfile cannot be empty');
        var instrs = lines.map(function (l) {
          var m = /^(\S+)\s*([\s\S]*)$/.exec(l.text), kw = m[1].toUpperCase();
          if (!KNOWN[kw]) throw E('ERROR: failed to solve: dockerfile parse error on line ' + l.line + ': unknown instruction: ' + m[1]);
          return { kw: kw, arg: m[2], line: l.line, raw: l.text };
        });
        var firstReal = instrs.filter(function (x) { return x.kw !== 'ARG'; })[0];
        if (!firstReal || firstReal.kw !== 'FROM') throw E('ERROR: failed to solve: no build stage in current context (the first instruction must be FROM)');
        var total = instrs.length;
        out += '$ docker build -t app .\n';
        instrs.forEach(function (ins, idx) {
          steps++;
          var a = subst(ins.arg);
          out += 'Step ' + (idx + 1) + '/' + total + ' : ' + ins.kw + ' ' + ins.arg + '\n';
          switch (ins.kw) {
            case 'FROM': {
              var img = a.split(/\s+/)[0];
              if (!img) throw E('ERROR: failed to solve: dockerfile parse error on line ' + ins.line + ': FROM requires either one or three arguments');
              base = img;
              if (!/:/.test(img) && img !== 'scratch') out += ' ---> no tag given, so Docker uses ' + img + ':latest\n';
              out += ' ---> pulled ' + (/:/.test(img) || img === 'scratch' ? img : img + ':latest') + '\n';
              fs = Object.create(null); ['/bin/', '/etc/', '/usr/', '/tmp/', '/root/', '/home/'].forEach(function (d) { fs[d] = ''; });
              if (/python/.test(img)) env.PYTHON_VERSION = (/python:(\d+\.\d+)/.exec(img) || [0, '3.12'])[1];
              if (/node/.test(img)) env.NODE_VERSION = (/node:(\d+)/.exec(img) || [0, '20'])[1];
              if (/nginx/.test(img)) { fs['/usr/share/nginx/html/'] = ''; fs['/usr/share/nginx/html/index.html'] = '<h1>Welcome to nginx!</h1>\n'; cmd = ['nginx', '-g', 'daemon off;']; exposed = ['80']; }
              break;
            }
            case 'RUN': {
              var form = parseJSONArray(ins.arg), c = form ? form.join(' ') : a;
              out += ' ---> Running in a temporary container\n';
              var r = shellRun(c);
              out += r.text.split('\n').filter(Boolean).map(function (x) { return x + '\n'; }).join('');
              if (r.code) throw E('ERROR: failed to solve: process "/bin/sh -c ' + c + '" did not complete successfully: exit code: ' + r.code);
              break;
            }
            case 'COPY': case 'ADD': {
              var parts = parseJSONArray(ins.arg) || shellWords(a).filter(function (x) { return !/^--/.test(x); });
              if (parts.length < 2) throw E('ERROR: failed to solve: dockerfile parse error on line ' + ins.line + ': ' + ins.kw + ' requires at least two arguments, but only one was provided. Destination could not be determined.');
              var dest = parts[parts.length - 1], srcs = parts.slice(0, -1), destIsDir = /\/$/.test(dest) || dest === '.' || srcs.length > 1;
              srcs.forEach(function (s) {
                if (s === '.' || s === './' || s === '*') { Object.keys(CONTEXT).forEach(function (f) { fs[abs(dest === '.' ? f : dest.replace(/\/?$/, '/') + f)] = CONTEXT[f]; }); return; }
                if (/^https?:\/\//.test(s) && ins.kw === 'ADD') { fs[abs(destIsDir ? dest.replace(/\/?$/, '/') + s.split('/').pop() : dest)] = ''; return; }
                if (CONTEXT[s] === undefined) throw E('ERROR: failed to solve: failed to compute cache key: "/' + s + '": not found (that file isn\'t in the build folder; it has: ' + Object.keys(CONTEXT).join(', ') + ')');
                var target = destIsDir ? (dest === '.' ? s : dest.replace(/\/?$/, '/') + s) : dest;
                fs[abs(target)] = CONTEXT[s];
              });
              if (destIsDir && dest !== '.') fs[abs(dest) + '/'] = '';
              break;
            }
            case 'WORKDIR': workdir = abs(a); fs[workdir + '/'] = ''; break;
            case 'ENV': {
              var em = /^(\w+)\s+(.*)$/.exec(a);
              if (em && em[2].indexOf('=') < 0) env[em[1]] = em[2].replace(/^["']|["']$/g, '');
              else shellWords(a).forEach(function (kv) { var k = kv.indexOf('='); if (k < 0) throw E('ERROR: failed to solve: dockerfile parse error on line ' + ins.line + ': ENV names can not be blank'); env[kv.slice(0, k)] = kv.slice(k + 1); });
              break;
            }
            case 'ARG': { var am = /^(\w+)(?:=(.*))?$/.exec(a.trim()); if (!am) throw E('ERROR: failed to solve: dockerfile parse error on line ' + ins.line + ': ARG requires exactly one argument'); args[am[1]] = buildArgs[am[1]] !== undefined ? buildArgs[am[1]] : (am[2] || '').replace(/^["']|["']$/g, ''); break; }
            case 'EXPOSE': exposed = exposed.concat(a.split(/\s+/)); break;
            case 'USER': user = a.trim(); break;
            case 'LABEL': case 'MAINTAINER': labels.push(a); break;
            case 'CMD': cmd = parseJSONArray(ins.arg) || ['/bin/sh', '-c', a]; break;
            case 'ENTRYPOINT': entry = parseJSONArray(ins.arg) || ['/bin/sh', '-c', a]; break;
            case 'VOLUME': case 'HEALTHCHECK': case 'STOPSIGNAL': case 'SHELL': case 'ONBUILD': break;
          }
        });
        var cmds = instrs.filter(function (x) { return x.kw === 'CMD'; });
        if (cmds.length > 1) out += ' ⚠ There are ' + cmds.length + ' CMD lines: only the last one counts.\n';
        out += 'Successfully built and tagged app:latest\n';
        // run
        var finalCmd = (entry || []).concat(runArgs ? shellWords(runArgs) : (cmd || []));
        if (!finalCmd.length) { out += '\n(There is no CMD or ENTRYPOINT, so the container has nothing to run.)\n'; return { out: out, err: '' }; }
        out += '\n$ docker run ' + (exposed.length ? '-p ' + exposed[0] + ':' + exposed[0] + ' ' : '') + 'app' + (runArgs ? ' ' + runArgs : '') + '\n';
        if (finalCmd[0] === 'nginx') { out += 'nginx is serving ' + workdir + ' — open http://localhost:' + (exposed[0] || '80') + ' to see:\n' + (fs['/usr/share/nginx/html/index.html'] || '') ; return { out: out, err: '' }; }
        var line = finalCmd[0] === '/bin/sh' && finalCmd[1] === '-c' ? finalCmd.slice(2).join(' ') : finalCmd.map(function (x) { return /\s/.test(x) ? JSON.stringify(x) : x; }).join(' ');
        if (/flask|express|gunicorn|uvicorn|http\.server|npm start|serve/.test(line)) { out += 'Server started on port ' + (exposed[0] || '8000') + ' (it keeps running until you stop the container)\n'; return { out: out, err: '' }; }
        var rr = shellRun(subst(line));
        out += rr.text;
        if (rr.code) return { out: out, err: 'The container stopped with exit code ' + rr.code };
        return { out: out, err: '' };
      } catch (e) {
        if (e instanceof Err) return { out: out, err: e.message };
        throw e;
      }
    }
    return { run: run, context: CONTEXT };
  })();

  /* ================================================================== TOML */
  var Toml = (function () {
    function TErr(msg, line) { this.message = msg; this.line = line; }
    function parse(src) {
      var s = src.replace(/\r\n/g, '\n'), i = 0, n = s.length, line = 1;
      var root = {}, cur = root, defined = new Set(), implicit = new Set(), arrTables = new Set(), path = [];
      function err(msg) { throw new TErr(msg, line); }
      function ws() { while (i < n && (s[i] === ' ' || s[i] === '\t')) i++; }
      function comment() { if (s[i] === '#') while (i < n && s[i] !== '\n') i++; }
      function eol() { ws(); comment(); if (i < n && s[i] !== '\n') err('expected the end of the line, found "' + s[i] + '"'); if (s[i] === '\n') { i++; line++; } }
      function key() {
        var parts = [];
        for (;;) {
          ws();
          if (s[i] === '"') parts.push(basicStr());
          else if (s[i] === "'") parts.push(literalStr());
          else { var m = /^[A-Za-z0-9_-]+/.exec(s.slice(i)); if (!m) err('expected a key name'); parts.push(m[0]); i += m[0].length; }
          ws();
          if (s[i] === '.') { i++; continue; }
          return parts;
        }
      }
      function basicStr() {
        if (s.substr(i, 3) === '"""') { i += 3; if (s[i] === '\n') { i++; line++; } var r = ''; for (;;) { if (i >= n) err('a """ string is never closed'); if (s.substr(i, 3) === '"""') { i += 3; while (s[i] === '"') { r += '"'; i++; } return r; } if (s[i] === '\\') { if (s[i + 1] === '\n' || /^\\[ \t]*\n/.test(s.slice(i))) { i++; while (/\s/.test(s[i])) { if (s[i] === '\n') line++; i++; } continue; } r += esc(); continue; } if (s[i] === '\n') line++; r += s[i++]; } }
        i++; var out = '';
        for (;;) { if (i >= n || s[i] === '\n') err('a string is missing its closing "'); if (s[i] === '"') { i++; return out; } if (s[i] === '\\') { out += esc(); continue; } out += s[i++]; }
      }
      function esc() { i++; var c = s[i++]; switch (c) { case 'n': return '\n'; case 't': return '\t'; case 'r': return '\r'; case '"': return '"'; case '\\': return '\\'; case 'b': return '\b'; case 'f': return '\f'; case 'e': return '\x1b'; case 'u': { var h = s.substr(i, 4); i += 4; return String.fromCharCode(parseInt(h, 16)); } case 'U': { var h2 = s.substr(i, 8); i += 8; return String.fromCodePoint(parseInt(h2, 16)); } } err('invalid escape "\\' + c + '"'); }
      function literalStr() {
        if (s.substr(i, 3) === "'''") { i += 3; if (s[i] === '\n') { i++; line++; } var e = s.indexOf("'''", i); if (e < 0) err("a ''' string is never closed"); var r = s.slice(i, e); line += (r.match(/\n/g) || []).length; i = e + 3; return r; }
        i++; var e2 = s.indexOf("'", i), nl = s.indexOf('\n', i);
        if (e2 < 0 || (nl >= 0 && nl < e2)) err("a string is missing its closing '");
        var v = s.slice(i, e2); i = e2 + 1; return v;
      }
      function value() {
        ws();
        var c = s[i], m;
        if (c === '"') return basicStr();
        if (c === "'") return literalStr();
        if (c === '[') {
          i++; var arr = [];
          for (;;) { skipAll(); if (s[i] === ']') { i++; return arr; } arr.push(value()); skipAll(); if (s[i] === ',') { i++; continue; } skipAll(); if (s[i] === ']') { i++; return arr; } err('expected , or ] in the array'); }
        }
        if (c === '{') {
          i++; var obj = {}; ws();
          if (s[i] === '}') { i++; return obj; }
          for (;;) {
            var k = key(); ws(); if (s[i] !== '=') err('expected = after the key'); i++;
            var v = value(); setPath(obj, k, v, true);
            ws(); if (s[i] === ',') { i++; continue; } if (s[i] === '}') { i++; return obj; }
            err('inline tables must stay on one line and use commas between keys');
          }
        }
        if ((m = /^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?/.exec(s.slice(i)))) { i += m[0].length; return { toml_date: m[0] }; }
        if ((m = /^\d{2}:\d{2}:\d{2}(\.\d+)?/.exec(s.slice(i)))) { i += m[0].length; return { toml_date: m[0] }; }
        if ((m = /^(true|false)(?![\w-])/.exec(s.slice(i)))) { i += m[0].length; return m[0] === 'true'; }
        if ((m = /^[+-]?(inf|nan)(?![\w])/.exec(s.slice(i)))) { i += m[0].length; return m[0].indexOf('nan') >= 0 ? NaN : (m[0][0] === '-' ? -Infinity : Infinity); }
        if ((m = /^0x[0-9a-fA-F_]+|^0o[0-7_]+|^0b[01_]+/.exec(s.slice(i)))) { i += m[0].length; return parseInt(m[0].replace(/_/g, '').slice(2), m[0][1] === 'x' ? 16 : m[0][1] === 'o' ? 8 : 2); }
        if ((m = /^[+-]?(0|[1-9](_?\d)*)(\.\d(_?\d)*)?([eE][+-]?\d(_?\d)*)?(?![\w.])/.exec(s.slice(i)))) {
          i += m[0].length;
          var txt = m[0].replace(/_/g, '');
          return m[3] || m[5] ? { toml_float: parseFloat(txt) } : parseInt(txt, 10);
        }
        if ((m = /^[+-]?0\d+/.exec(s.slice(i)))) err('numbers can\'t start with a 0 (leading zeros aren\'t allowed)');
        if (c === undefined || c === '\n') err('a value is missing after =');
        var word = (/^[^\s,\]}#]+/.exec(s.slice(i)) || [c])[0];
        err('"' + word + '" is not a valid value. Text needs "quotes" around it');
      }
      function skipAll() { for (;;) { while (i < n && /[ \t\n]/.test(s[i])) { if (s[i] === '\n') line++; i++; } if (s[i] === '#') { comment(); continue; } return; } }
      function setPath(obj, keys, v, inline) {
        var o = obj;
        for (var k = 0; k < keys.length - 1; k++) {
          if (o[keys[k]] === undefined) o[keys[k]] = {};
          else if (typeof o[keys[k]] !== 'object' || Array.isArray(o[keys[k]]) || o[keys[k]].toml_date || o[keys[k]].toml_float !== undefined) err('can\'t add keys to "' + keys[k] + '" because it already has a value');
          o = o[keys[k]];
        }
        var last = keys[keys.length - 1];
        if (Object.prototype.hasOwnProperty.call(o, last)) err('the key "' + keys.join('.') + '" is defined twice');
        o[last] = v;
      }
      function tableAt(keys, isArray) {
        var o = root;
        for (var k = 0; k < keys.length; k++) {
          var name = keys[k], last = k === keys.length - 1;
          if (last && isArray) {
            if (o[name] === undefined) o[name] = [];
            else if (!Array.isArray(o[name]) || !arrTables.has(keys.join('.'))) err('"' + keys.join('.') + '" is already a normal table or value, so it can\'t be an array of tables');
            arrTables.add(keys.join('.'));
            var t = {}; o[name].push(t); return t;
          }
          if (o[name] === undefined) o[name] = {};
          var v = o[name];
          if (Array.isArray(v)) { if (!arrTables.has(keys.slice(0, k + 1).join('.'))) err('can\'t make a table inside "' + name + '" because it is an array'); o = v[v.length - 1]; continue; }
          if (typeof v !== 'object' || v.toml_date || v.toml_float !== undefined) err('"' + keys.slice(0, k + 1).join('.') + '" already has a value, so it can\'t be a table');
          o = v;
        }
        var id = keys.join('.');
        if (defined.has(id)) err('the table [' + id + '] is defined twice');
        defined.add(id);
        return o;
      }
      for (;;) {
        skipAll();
        if (i >= n) break;
        if (s[i] === '[') {
          var arr = s[i + 1] === '[';
          i += arr ? 2 : 1;
          var k = key(); ws();
          if (s[i] !== ']' || (arr && s[i + 1] !== ']')) err('expected ' + (arr ? ']]' : ']') + ' to close the table header');
          i += arr ? 2 : 1;
          cur = tableAt(k, arr);
          eol();
          continue;
        }
        var kk = key(); ws();
        if (s[i] !== '=') err('expected = after the key "' + kk.join('.') + '"');
        i++;
        var v = value();
        setPath(cur, kk, v, false);
        eol();
      }
      return root;
    }
    function plain(v) {
      if (Array.isArray(v)) return v.map(plain);
      if (v && typeof v === 'object') {
        if (v.toml_date) return v.toml_date;
        if (v.toml_float !== undefined) return v.toml_float;
        var o = {}; Object.keys(v).forEach(function (k) { o[k] = plain(v[k]); }); return o;
      }
      return v;
    }
    function show(v, ind) {
      ind = ind || '';
      if (Array.isArray(v)) { if (!v.length) return '[]'; return '[\n' + v.map(function (x) { return ind + '  ' + show(x, ind + '  '); }).join(',\n') + '\n' + ind + ']'; }
      if (v && typeof v === 'object') {
        if (v.toml_date) return JSON.stringify(v.toml_date) + ' (date/time)';
        if (v.toml_float !== undefined) { var f = v.toml_float; return Number.isInteger(f) ? f.toFixed(1) : String(f); }
        var ks = Object.keys(v); if (!ks.length) return '{}';
        return '{\n' + ks.map(function (k) { return ind + '  ' + JSON.stringify(k) + ': ' + show(v[k], ind + '  '); }).join(',\n') + '\n' + ind + '}';
      }
      if (typeof v === 'number' && !isFinite(v)) return String(v);
      return JSON.stringify(v);
    }
    function run(code) {
      try {
        var v = parse(code);
        return { out: '✓ Valid TOML. As data (written like JSON) it is:\n' + show(v) + '\n', err: '', data: plain(v) };
      } catch (e) {
        if (e instanceof TErr) return { out: '', err: 'Line ' + e.line + ': ' + e.message };
        throw e;
      }
    }
    return { run: run, parse: function (c) { return plain(parse(c)); } };
  })();

  /* ================================================================== GraphQL */
  var GraphQL = (function () {
    var SDL = [
      'type Query {',
      '  hello: String',
      '  players(team: String): [Player]',
      '  player(name: String!): Player',
      '  teams: [Team]',
      '  items(type: String): [Item]',
      '  topPlayers(limit: Int = 3): [Player]',
      '}',
      'type Mutation {',
      '  addPlayer(name: String!, level: Int = 1, team: String): Player',
      '  levelUp(name: String!, by: Int = 1): Player',
      '  giveItem(player: String!, item: String!): Player',
      '}',
      'type Player { name: String!  level: Int!  online: Boolean!  team: Team  items: [Item]  friends: [Player] }',
      'type Team { name: String!  color: String!  players: [Player] }',
      'type Item { name: String!  type: String!  power: Int! }'
    ].join('\n');
    function freshData() {
      return {
        teams: [{ name: 'Red', color: '#e33' }, { name: 'Blue', color: '#36f' }],
        items: [{ name: 'Sword', type: 'weapon', power: 12 }, { name: 'Bow', type: 'weapon', power: 9 }, { name: 'Shield', type: 'armor', power: 7 }, { name: 'Potion', type: 'heal', power: 20 }],
        players: [
          { name: 'Ava', level: 12, online: true, team: 'Red', items: ['Sword', 'Potion'], friends: ['Ben'] },
          { name: 'Ben', level: 7, online: false, team: 'Blue', items: ['Bow'], friends: ['Ava', 'Cy'] },
          { name: 'Cy', level: 15, online: true, team: 'Red', items: ['Shield'], friends: ['Ben'] },
          { name: 'Dee', level: 3, online: true, team: 'Blue', items: [], friends: [] }
        ]
      };
    }
    var TYPES = {
      Query: { hello: { t: 'String' }, players: { t: '[Player]', args: { team: 'String' } }, player: { t: 'Player', args: { name: 'String!' } }, teams: { t: '[Team]' }, items: { t: '[Item]', args: { type: 'String' } }, topPlayers: { t: '[Player]', args: { limit: 'Int' }, defaults: { limit: 3 } } },
      Mutation: { addPlayer: { t: 'Player', args: { name: 'String!', level: 'Int', team: 'String' }, defaults: { level: 1 } }, levelUp: { t: 'Player', args: { name: 'String!', by: 'Int' }, defaults: { by: 1 } }, giveItem: { t: 'Player', args: { player: 'String!', item: 'String!' } } },
      Player: { name: { t: 'String!' }, level: { t: 'Int!' }, online: { t: 'Boolean!' }, team: { t: 'Team' }, items: { t: '[Item]' }, friends: { t: '[Player]' } },
      Team: { name: { t: 'String!' }, color: { t: 'String!' }, players: { t: '[Player]' } },
      Item: { name: { t: 'String!' }, type: { t: 'String!' }, power: { t: 'Int!' } }
    };
    function QErr(msg, line, col) { this.message = msg; this.line = line; this.col = col; }
    function lex(src) {
      var toks = [], i = 0, n = src.length, line = 1, col = 1;
      function adv(k) { for (var q = 0; q < k; q++) { if (src[i] === '\n') { line++; col = 1; } else col++; i++; } }
      while (i < n) {
        var c = src[i], m;
        if (/[\s,\ufeff]/.test(c)) { adv(1); continue; }
        if (c === '#') { while (i < n && src[i] !== '\n') adv(1); continue; }
        var L = line, C = col;
        if (src.substr(i, 3) === '...') { toks.push({ k: 'p', v: '...', line: L, col: C }); adv(3); continue; }
        if ('!$():=@[]{}|&'.indexOf(c) >= 0) { toks.push({ k: 'p', v: c, line: L, col: C }); adv(1); continue; }
        if ((m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(i)))) { toks.push({ k: m[2] || m[3] ? 'float' : 'int', v: m[0], line: L, col: C }); adv(m[0].length); continue; }
        if ((m = /^[_A-Za-z][_0-9A-Za-z]*/.exec(src.slice(i)))) { toks.push({ k: 'name', v: m[0], line: L, col: C }); adv(m[0].length); continue; }
        if (src.substr(i, 3) === '"""') { var e = src.indexOf('"""', i + 3); if (e < 0) throw new QErr('Syntax Error: Unterminated string.', L, C); toks.push({ k: 'str', v: src.slice(i + 3, e).trim(), line: L, col: C }); adv(e + 3 - i); continue; }
        if (c === '"') { var j = i + 1, s = ''; while (j < n && src[j] !== '"') { if (src[j] === '\n') throw new QErr('Syntax Error: Unterminated string.', L, C); if (src[j] === '\\') { j++; s += { n: '\n', t: '\t', '"': '"', '\\': '\\', '/': '/' }[src[j]] || src[j]; j++; continue; } s += src[j++]; } if (j >= n) throw new QErr('Syntax Error: Unterminated string.', L, C); toks.push({ k: 'str', v: s, line: L, col: C }); adv(j + 1 - i); continue; }
        throw new QErr('Syntax Error: Unexpected character: "' + c + '".', L, C);
      }
      toks.push({ k: 'eof', v: '<EOF>', line: line, col: col });
      return toks;
    }
    function Parser(t) { this.t = t; this.p = 0; }
    var P = Parser.prototype;
    P.peek = function () { return this.t[this.p]; };
    P.is = function (v) { var t = this.peek(); return t.k === 'p' && t.v === v; };
    P.fail = function (what) { var t = this.peek(); throw new QErr('Syntax Error: Expected ' + what + ', found ' + (t.k === 'eof' ? '<EOF>' : t.k === 'name' ? 'Name "' + t.v + '"' : t.k === 'str' ? 'String "' + t.v + '"' : '"' + t.v + '"') + '.', t.line, t.col); };
    P.expect = function (v) { if (!this.is(v)) this.fail('"' + v + '"'); this.p++; };
    P.name = function () { var t = this.peek(); if (t.k !== 'name') this.fail('Name'); this.p++; return t.v; };
    P.document = function () {
      var ops = [], frags = Object.create(null);
      while (this.peek().k !== 'eof') {
        var t = this.peek();
        if (this.is('{')) { ops.push({ type: 'query', name: null, vars: [], sel: this.selectionSet() }); continue; }
        if (t.k === 'name' && (t.v === 'query' || t.v === 'mutation' || t.v === 'subscription')) {
          this.p++;
          var name = this.peek().k === 'name' ? this.name() : null, vars = [];
          if (this.is('(')) { this.p++; while (!this.is(')')) { this.expect('$'); var vn = this.name(); this.expect(':'); var ty = this.typeRef(), def; if (this.is('=')) { this.p++; def = this.value(true); } vars.push({ name: vn, type: ty, def: def }); } this.p++; }
          this.directives();
          ops.push({ type: t.v, name: name, vars: vars, sel: this.selectionSet() });
          continue;
        }
        if (t.k === 'name' && t.v === 'fragment') {
          this.p++; var fn = this.name(); if (this.peek().v !== 'on') this.fail('"on"'); this.p++; var on = this.name(); this.directives();
          frags[fn] = { on: on, sel: this.selectionSet() }; continue;
        }
        this.fail('"{", "query", "mutation" or "fragment"');
      }
      if (!ops.length) throw new QErr('Syntax Error: Unexpected <EOF>.', 1, 1);
      return { ops: ops, frags: frags };
    };
    P.typeRef = function () { var t; if (this.is('[')) { this.p++; t = '[' + this.typeRef() + ']'; this.expect(']'); } else t = this.name(); if (this.is('!')) { this.p++; t += '!'; } return t; };
    P.directives = function () { var ds = []; while (this.is('@')) { this.p++; var n = this.name(), args = this.is('(') ? this.args() : {}; ds.push({ name: n, args: args }); } return ds; };
    P.selectionSet = function () {
      var open = this.peek(); this.expect('{'); var sel = [];
      while (!this.is('}')) {
        if (this.peek().k === 'eof') throw new QErr('Syntax Error: Expected Name, found <EOF>. (A { is never closed with })', open.line, open.col);
        if (this.is('...')) {
          this.p++;
          if (this.peek().k === 'name' && this.peek().v === 'on') { this.p++; var tc = this.name(), d1 = this.directives(); sel.push({ k: 'inline', on: tc, dirs: d1, sel: this.selectionSet() }); }
          else if (this.is('{') || this.is('@')) { var d0 = this.directives(); sel.push({ k: 'inline', on: null, dirs: d0, sel: this.selectionSet() }); }
          else { var fname = this.name(); sel.push({ k: 'spread', name: fname, dirs: this.directives(), line: this.t[this.p - 1].line, col: this.t[this.p - 1].col }); }
          continue;
        }
        var t = this.peek(), alias = null, name = this.name();
        if (this.is(':')) { this.p++; alias = name; name = this.name(); }
        var args = this.is('(') ? this.args() : {}, dirs = this.directives(), sub = this.is('{') ? this.selectionSet() : null;
        sel.push({ k: 'field', alias: alias, name: name, args: args, dirs: dirs, sel: sub, line: t.line, col: t.col });
      }
      this.p++;
      if (!sel.length) this.fail('Name');
      return sel;
    };
    P.args = function () { this.expect('('); var a = {}; while (!this.is(')')) { var n = this.name(); this.expect(':'); a[n] = this.value(false); } this.p++; return a; };
    P.value = function (isConst) {
      var t = this.peek();
      if (this.is('$')) { if (isConst) this.fail('a constant value'); this.p++; return { k: 'var', name: this.name() }; }
      if (this.is('[')) { this.p++; var arr = []; while (!this.is(']')) arr.push(this.value(isConst)); this.p++; return { k: 'list', items: arr }; }
      if (this.is('{')) { this.p++; var obj = {}; while (!this.is('}')) { var n = this.name(); this.expect(':'); obj[n] = this.value(isConst); } this.p++; return { k: 'obj', fields: obj }; }
      this.p++;
      switch (t.k) {
        case 'int': return { k: 'lit', v: parseInt(t.v, 10), type: 'Int' };
        case 'float': return { k: 'lit', v: parseFloat(t.v), type: 'Float' };
        case 'str': return { k: 'lit', v: t.v, type: 'String' };
        case 'name': if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true', type: 'Boolean' }; if (t.v === 'null') return { k: 'lit', v: null, type: 'null' }; return { k: 'lit', v: t.v, type: 'Enum' };
      }
      this.p--; this.fail('a value');
    };
    function run(src, stdin) {
      var doc;
      try { doc = new Parser(lex(src)).document(); }
      catch (e) { if (e instanceof QErr) return { out: JSON.stringify({ errors: [{ message: e.message, locations: [{ line: e.line, column: e.col }] }] }, null, 2) + '\n', err: e.message + ' (line ' + e.line + ')' }; throw e; }
      var variables = {};
      if (stdin && stdin.trim()) { try { variables = JSON.parse(stdin); } catch (e) { return { out: '', err: 'The Input box should hold your variables as JSON, like {"name": "Ava"}. ' + e.message }; } }
      var data = freshData(), errors = [];
      var opName = null;
      if (doc.ops.length > 1) { var named = doc.ops.filter(function (o) { return o.name; }); if (named.length !== doc.ops.length) return { out: '', err: 'This document has more than one operation, so every operation needs a name.' }; }
      var outParts = [];
      doc.ops.forEach(function (op) {
        var root = op.type === 'mutation' ? 'Mutation' : op.type === 'subscription' ? null : 'Query';
        if (!root) { errors.push({ message: 'Subscriptions are not supported in this learning version.' }); return; }
        var vars = {};
        op.vars.forEach(function (v) { if (variables[v.name] !== undefined) vars[v.name] = variables[v.name]; else if (v.def) vars[v.name] = lit(v.def, {}); else if (/!$/.test(v.type)) errors.push({ message: 'Variable "$' + v.name + '" of required type "' + v.type + '" was not provided.' }); else vars[v.name] = null; });
        if (errors.length) return;
        var declared = Object.create(null); op.vars.forEach(function (v) { declared[v.name] = true; });
        var res = execSel(root, op.sel, null, [], vars, declared, op.type === 'mutation');
        outParts.push({ name: op.name, data: res });
      });
      function lit(v, vars, declared) {
        switch (v.k) {
          case 'lit': return v.v;
          case 'var': if (declared && !declared[v.name]) throw new QErr('Variable "$' + v.name + '" is not defined.', 0, 0); return vars[v.name] === undefined ? null : vars[v.name];
          case 'list': return v.items.map(function (x) { return lit(x, vars, declared); });
          case 'obj': { var o = {}; Object.keys(v.fields).forEach(function (k) { o[k] = lit(v.fields[k], vars, declared); }); return o; }
        }
      }
      function checkArg(type, val, argName, fieldName) {
        if (val === null || val === undefined) { if (/!$/.test(type)) throw new QErr('Field "' + fieldName + '" argument "' + argName + '" of type "' + type + '" is required, but it was not provided.', 0, 0); return; }
        var base = type.replace(/!$/, '');
        var ok = base === 'String' ? typeof val === 'string' : base === 'Int' ? Number.isInteger(val) : base === 'Boolean' ? typeof val === 'boolean' : true;
        if (!ok) throw new QErr(base + ' cannot represent ' + (typeof val === 'string' ? 'a String' : 'the value') + ': ' + JSON.stringify(val) + ' (argument "' + argName + '" on field "' + fieldName + '")', 0, 0);
      }
      function resolve(type, field, obj, args) {
        var pl = function (n) { return data.players.filter(function (p) { return p.name === n; })[0] || null; };
        switch (type + '.' + field) {
          case 'Query.hello': return 'Hello from the PhantomCourses game API!';
          case 'Query.players': return data.players.filter(function (p) { return !args.team || p.team === args.team; });
          case 'Query.player': return pl(args.name);
          case 'Query.teams': return data.teams;
          case 'Query.items': return data.items.filter(function (it) { return !args.type || it.type === args.type; });
          case 'Query.topPlayers': return data.players.slice().sort(function (a, b) { return b.level - a.level; }).slice(0, args.limit);
          case 'Mutation.addPlayer': { if (pl(args.name)) throw new QErr('A player called "' + args.name + '" already exists.', 0, 0); var np = { name: args.name, level: args.level, online: true, team: args.team || null, items: [], friends: [] }; data.players.push(np); return np; }
          case 'Mutation.levelUp': { var p = pl(args.name); if (!p) throw new QErr('There is no player called "' + args.name + '".', 0, 0); p.level += args.by; return p; }
          case 'Mutation.giveItem': { var p2 = pl(args.player); if (!p2) throw new QErr('There is no player called "' + args.player + '".', 0, 0); if (!data.items.some(function (i) { return i.name === args.item; })) throw new QErr('There is no item called "' + args.item + '".', 0, 0); p2.items.push(args.item); return p2; }
          case 'Player.team': return data.teams.filter(function (t) { return t.name === obj.team; })[0] || null;
          case 'Player.items': return obj.items.map(function (n) { return data.items.filter(function (i) { return i.name === n; })[0]; });
          case 'Player.friends': return obj.friends.map(pl).filter(Boolean);
          case 'Team.players': return data.players.filter(function (p) { return p.team === obj.name; });
        }
        return obj[field];
      }
      function skip(dirs, vars, declared) { for (var i = 0; i < dirs.length; i++) { var d = dirs[i], c = d.args.if ? lit(d.args.if, vars, declared) : true; if (d.name === 'skip' && c) return true; if (d.name === 'include' && !c) return true; } return false; }
      function collect(type, sel, vars, declared, acc, visited) {
        sel.forEach(function (s) {
          if (s.dirs && skip(s.dirs, vars, declared)) return;
          if (s.k === 'field') acc.push(s);
          else if (s.k === 'inline') { if (!s.on || s.on === type) collect(type, s.sel, vars, declared, acc, visited); else if (!TYPES[s.on]) throw new QErr('Unknown type "' + s.on + '".', 0, 0); }
          else { var f = doc.frags[s.name]; if (!f) throw new QErr('Unknown fragment "' + s.name + '".', s.line, s.col); if (visited[s.name]) throw new QErr('Cannot spread fragment "' + s.name + '" within itself.', s.line, s.col); if (!TYPES[f.on]) throw new QErr('Unknown type "' + f.on + '".', 0, 0); if (f.on === type) { visited[s.name] = true; collect(type, f.sel, vars, declared, acc, visited); delete visited[s.name]; } }
        });
        return acc;
      }
      function execSel(type, sel, obj, path, vars, declared, serial) {
        var result = {}, fields;
        try { fields = collect(type, sel, vars, declared, [], {}); }
        catch (e) { if (e instanceof QErr) { errors.push({ message: e.message }); return null; } throw e; }
        for (var i = 0; i < fields.length; i++) {
          var f = fields[i], key = f.alias || f.name;
          if (f.name === '__typename') { result[key] = type; continue; }
          var def = TYPES[type][f.name];
          if (!def) { errors.push({ message: 'Cannot query field "' + f.name + '" on type "' + type + '".' + suggest(type, f.name), locations: [{ line: f.line, column: f.col }] }); result[key] = undefined; continue; }
          try {
            var args = {};
            var allowed = def.args || {};
            Object.keys(f.args).forEach(function (a) { if (!allowed[a]) throw new QErr('Unknown argument "' + a + '" on field "' + type + '.' + f.name + '".' + (Object.keys(allowed).length ? ' It takes: ' + Object.keys(allowed).join(', ') + '.' : ' It doesn\'t take any arguments.'), f.line, f.col); });
            Object.keys(allowed).forEach(function (a) { var v = f.args[a] !== undefined ? lit(f.args[a], vars, declared) : (def.defaults && def.defaults[a] !== undefined ? def.defaults[a] : null); checkArg(allowed[a], v, a, f.name); args[a] = v === null && def.defaults && def.defaults[a] !== undefined ? def.defaults[a] : v; });
            var val = resolve(type, f.name, obj, args);
            result[key] = complete(def.t, val, f, path.concat(key), vars, declared);
          } catch (e) {
            if (!(e instanceof QErr)) throw e;
            errors.push({ message: e.message, path: path.concat(key) });
            result[key] = null;
          }
        }
        Object.keys(result).forEach(function (k) { if (result[k] === undefined) delete result[k]; });
        return result;
        void serial;
      }
      function suggest(type, name) {
        var opts = Object.keys(TYPES[type]).filter(function (k) { return k.toLowerCase().indexOf(name.toLowerCase().slice(0, 3)) >= 0 || name.toLowerCase().indexOf(k.toLowerCase().slice(0, 3)) >= 0; });
        return opts.length ? ' Did you mean "' + opts[0] + '"?' : '';
      }
      function complete(t, val, f, path, vars, declared) {
        var nonNull = /!$/.test(t); t = t.replace(/!$/, '');
        if (val === null || val === undefined) { if (nonNull) throw new QErr('Cannot return null for non-nullable field.', 0, 0); return null; }
        if (/^\[/.test(t)) { var inner = t.slice(1, -1); return val.map(function (v, i) { return complete(inner, v, f, path.concat(i), vars, declared); }); }
        if (TYPES[t]) {
          if (!f.sel) throw new QErr('Field "' + f.name + '" of type "' + t + '" must have a selection of subfields. Did you mean "' + f.name + ' { ... }"?', f.line, f.col);
          return execSel(t, f.sel, val, path, vars, declared);
        }
        if (f.sel) throw new QErr('Field "' + f.name + '" must not have a selection since type "' + t + '" has no subfields.', f.line, f.col);
        return val;
      }
      var body = outParts.length === 1 ? { data: outParts[0].data } : { data: outParts.reduce(function (o, p) { o[p.name] = p.data; return o; }, {}) };
      if (errors.length) body = { errors: errors.map(function (e) { var o = { message: e.message }; if (e.locations) o.locations = e.locations; if (e.path) o.path = e.path; return o; }), data: body.data };
      return { out: JSON.stringify(body, null, 2) + '\n', err: errors.length ? errors[0].message : '' };
    }
    return { run: run, schema: SDL };
  })();

  G.Tools = { awk: Awk.run, sed: Sed.run, make: Make.run, docker: Docker.run, toml: Toml.run, graphql: GraphQL.run, tomlParse: Toml.parse, schema: GraphQL.schema, dockerContext: Docker.context };
})();
