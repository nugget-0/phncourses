/* Learning version of PHP for the lessons: a small PHP 8 interpreter written in JavaScript.
   Supports <?php ?> tags, echo/print, variables, strings with "$interpolation", arrays (ordered maps),
   if/switch/match, loops, foreach, functions (defaults, by-reference, variadics, closures, arrow fns),
   classes (constructors, promotion, visibility, static, inheritance, interfaces), exceptions and lots of
   built-in functions. Reading input: readline() or fgets(STDIN).
   PHP.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;

  function PErr(msg, line) { this.message = msg; this.line = line; }
  function Timeout() {}
  function ExitSig() {}
  function BreakSig(n) { this.n = n; }
  function ContSig(n) { this.n = n; }
  function RetSig(v) { this.v = v; }
  function PThrow(obj) { this.obj = obj; }

  /* ---------- Values ---------- */
  function PArr() { this.m = new Map(); this.next = 0; }
  PArr.prototype.normKey = function (k) {
    if (typeof k === 'number') return Number.isFinite(k) ? Math.trunc(k) : 0;
    if (typeof k === 'boolean') return k ? 1 : 0;
    if (k === null || k === undefined) return '';
    if (typeof k === 'string' && /^(0|-?[1-9]\d{0,15})$/.test(k)) return +k;
    return k;
  };
  PArr.prototype.get = function (k) { return this.m.get(this.normKey(k)); };
  PArr.prototype.has = function (k) { return this.m.has(this.normKey(k)); };
  PArr.prototype.set = function (k, v) {
    if (k === undefined) { k = this.next; } else k = this.normKey(k);
    this.m.set(k, v);
    if (typeof k === 'number' && k >= this.next) this.next = k + 1;
    return v;
  };
  PArr.prototype.push = function (v) { return this.set(undefined, v); };
  PArr.prototype.del = function (k) { this.m.delete(this.normKey(k)); };
  PArr.prototype.keys = function () { return Array.from(this.m.keys()); };
  PArr.prototype.vals = function () { return Array.from(this.m.values()); };
  PArr.prototype.entries = function () { return Array.from(this.m.entries()); };
  Object.defineProperty(PArr.prototype, 'size', { get: function () { return this.m.size; } });
  PArr.prototype.copy = function () {
    var a = new PArr(); a.next = this.next;
    this.m.forEach(function (v, k) { a.m.set(k, v instanceof PArr ? v.copy() : v); });
    return a;
  };
  PArr.prototype.isList = function () { var i = 0; for (var k of this.m.keys()) { if (k !== i++) return false; } return true; };
  function arrOf(list) { var a = new PArr(); for (var i = 0; i < list.length; i++) a.push(list[i]); return a; }
  function arrFromPairs(pairs) { var a = new PArr(); pairs.forEach(function (p) { a.set(p[0], p[1]); }); return a; }

  var objIds = 0;
  function PObj(cls) { this.cls = cls; this.props = new Map(); this.id = ++objIds; }
  function PClosure(o) { for (var k in o) this[k] = o[k]; this.id = ++objIds; }
  function Box(v) { this.v = v; }
  var STDIN = { stdin: true };

  /* ---------- Lexer ---------- */
  var OPS = ['<<=', '>>=', '**=', '...', '<=>', '===', '!==', '??=', '?->', '++', '--', '->', '=>', '::', '==', '!=', '<>', '<=', '>=',
    '&&', '||', '??', '+=', '-=', '*=', '/=', '.=', '%=', '&=', '|=', '^=', '<<', '>>', '**',
    '+', '-', '*', '/', '%', '=', '<', '>', '!', '.', '(', ')', '[', ']', '{', '}', ',', ';', '?', ':', '&', '|', '^', '~', '@', '$', '\\'];

  function lex(src, startLine, codeMode) {
    var toks = [], i = 0, n = src.length, line = startLine || 1;
    function push(k, v, ex) { var t = { k: k, v: v, line: line }; if (ex) for (var x in ex) t[x] = ex[x]; toks.push(t); return t; }
    function countLines(s) { for (var q = 0; q < s.length; q++) if (s[q] === '\n') line++; }
    function html() {
      var j = i;
      for (;;) {
        j = src.indexOf('<?', j);
        if (j < 0 || src.substr(j, 5).toLowerCase() === '<?php' || src.substr(j, 3) === '<?=') break;
        j += 2;
      }
      var text = j < 0 ? src.slice(i) : src.slice(i, j);
      if (text) { push('html', text); countLines(text); }
      if (j < 0) { i = n; return; }
      if (src.substr(j, 3) === '<?=') { i = j + 3; push('id', 'echo'); }
      else i = j + 5;
    }
    if (!codeMode) html();
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '?' && src[i + 1] === '>') {
        push('op', ';'); i += 2;
        if (src[i] === '\n') { i++; line++; } else if (src[i] === '\r' && src[i + 1] === '\n') { i += 2; line++; }
        html(); continue;
      }
      if ((c === '/' && src[i + 1] === '/') || (c === '#' && src[i + 1] !== '[')) {
        while (i < n && src[i] !== '\n' && !(src[i] === '?' && src[i + 1] === '>')) i++;
        continue;
      }
      if (c === '#' && src[i + 1] === '[') { // attribute: skip
        var depth = 0;
        while (i < n) { if (src[i] === '[') depth++; else if (src[i] === ']') { depth--; if (!depth) { i++; break; } } else if (src[i] === '\n') line++; i++; }
        continue;
      }
      if (c === '/' && src[i + 1] === '*') {
        var e = src.indexOf('*/', i + 2); if (e < 0) e = n - 2;
        countLines(src.slice(i, e)); i = e + 2; continue;
      }
      if (c === '$' && /[A-Za-z_\u0080-\uffff]/.test(src[i + 1] || '')) {
        var j = i + 1; while (j < n && /[\w\u0080-\uffff]/.test(src[j])) j++;
        push('var', src.slice(i + 1, j)); i = j; continue;
      }
      if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || ''))) {
        var m = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|(\d[\d_]*)?\.?\d[\d_]*([eE][+-]?\d+)?|\d[\d_]*\.)/.exec(src.slice(i));
        var s = m[0], v;
        var clean = s.replace(/_/g, '');
        if (/^0[xX]/.test(clean)) v = parseInt(clean.slice(2), 16);
        else if (/^0[bB]/.test(clean)) v = parseInt(clean.slice(2), 2);
        else if (/^0[0-7]+$/.test(clean)) v = parseInt(clean, 8);
        else v = parseFloat(clean);
        push('num', v, { isFloat: /[.eE]/.test(clean) && !/^0[xX]/.test(clean) }); i += s.length; continue;
      }
      if (/[A-Za-z_\\\u0080-\uffff]/.test(c) && !(c === '\\' && !/[A-Za-z_]/.test(src[i + 1] || ''))) {
        var j2 = i; while (j2 < n && /[\w\\\u0080-\uffff]/.test(src[j2])) j2++;
        var word = src.slice(i, j2).replace(/^\\/, '');
        if (word.indexOf('\\') >= 0) word = word.slice(word.lastIndexOf('\\') + 1);
        push('id', word); i = j2; continue;
      }
      if (c === "'") {
        var j3 = i + 1, s3 = '', l0 = line;
        while (j3 < n && src[j3] !== "'") {
          if (src[j3] === '\\' && (src[j3 + 1] === "'" || src[j3 + 1] === '\\')) { s3 += src[j3 + 1]; j3 += 2; continue; }
          if (src[j3] === '\n') line++;
          s3 += src[j3++];
        }
        if (j3 >= n) throw new PErr('syntax error, unterminated string (a \' is missing)', l0);
        toks.push({ k: 'str', v: s3, line: l0 }); i = j3 + 1; continue;
      }
      if (c === '"') {
        var j4 = i + 1, l1 = line;
        while (j4 < n && src[j4] !== '"') { if (src[j4] === '\\') j4++; else if (src[j4] === '\n') line++; j4++; }
        if (j4 >= n) throw new PErr('syntax error, unterminated string (a " is missing)', l1);
        var raw = src.slice(i + 1, j4);
        toks.push(interp(raw, l1)); i = j4 + 1; continue;
      }
      if (c === '<' && src.substr(i, 3) === '<<<') {
        var hm = /^<<<[ \t]*(['"]?)([A-Za-z_]\w*)\1\r?\n/.exec(src.slice(i));
        if (hm) {
          var label = hm[2], nowdoc = hm[1] === "'", bodyStart = i + hm[0].length, l2 = line;
          var endRe = new RegExp('^([ \\t]*)' + label + '\\b', 'm');
          var rest = src.slice(bodyStart), em = endRe.exec(rest);
          if (!em) throw new PErr('syntax error, the heredoc never ends (missing ' + label + ')', line);
          var body = rest.slice(0, em.index).replace(/\r?\n$/, ''), indent = em[1].length;
          if (indent) body = body.split('\n').map(function (L) { return L.slice(Math.min(indent, L.length - L.trimStart().length)); }).join('\n');
          line++; countLines(rest.slice(0, em.index + em[0].length));
          if (nowdoc) toks.push({ k: 'str', v: body, line: l2 }); else toks.push(interp(body, l2, true));
          i = bodyStart + em.index + em[0].length; continue;
        }
      }
      var op = null;
      for (var q = 0; q < OPS.length; q++) if (src.startsWith(OPS[q], i)) { op = OPS[q]; break; }
      if (!op) throw new PErr('syntax error, unexpected character "' + c + '"', line);
      push('op', op); i += op.length;
    }
    push('eof', '', {});
    return toks;
  }

  // Splits a "double quoted" string into text and $variable parts.
  function interp(raw, line, heredoc) {
    var parts = [], s = '', i = 0, n = raw.length, simple = true;
    function flush() { if (s) parts.push(s); s = ''; }
    while (i < n) {
      var c = raw[i];
      if (c === '\\') {
        var d = raw[i + 1];
        var map = { n: '\n', t: '\t', r: '\r', v: '\v', e: '\x1b', f: '\f', '\\': '\\', $: '$', '"': '"' };
        if (heredoc && d === '"') { s += '\\"'; i += 2; continue; }
        if (map[d] !== undefined) { s += map[d]; i += 2; continue; }
        if (d === 'u' && raw[i + 2] === '{') { var e = raw.indexOf('}', i); s += String.fromCodePoint(parseInt(raw.slice(i + 3, e), 16)); i = e + 1; continue; }
        if (d === 'x' && /[0-9a-fA-F]/.test(raw[i + 2] || '')) { var hx = /^[0-9a-fA-F]{1,2}/.exec(raw.slice(i + 2))[0]; s += String.fromCharCode(parseInt(hx, 16)); i += 2 + hx.length; continue; }
        if (/[0-7]/.test(d || '')) { var oc = /^[0-7]{1,3}/.exec(raw.slice(i + 1))[0]; s += String.fromCharCode(parseInt(oc, 8)); i += 1 + oc.length; continue; }
        s += c; i++; continue;
      }
      if (c === '$' && /[A-Za-z_]/.test(raw[i + 1] || '')) {
        var j = i + 1; while (j < n && /\w/.test(raw[j])) j++;
        var src = raw.slice(i, j);
        if (raw[j] === '[') {
          var k = raw.indexOf(']', j);
          if (k > 0) {
            var inner = raw.slice(j + 1, k);
            if (/^-?\d+$/.test(inner) || /^\$\w+$/.test(inner)) src += '[' + inner + ']';
            else if (/^'.*'$/.test(inner)) src += '[' + inner + ']';
            else src += "['" + inner.replace(/'/g, "\\'") + "']";
            j = k + 1;
          }
        } else if (raw[j] === '-' && raw[j + 1] === '>' && /[A-Za-z_]/.test(raw[j + 2] || '')) {
          var k2 = j + 2; while (k2 < n && /\w/.test(raw[k2])) k2++;
          src += raw.slice(j, k2); j = k2;
        }
        flush(); parts.push({ toks: lex(src, line, true) }); simple = false; i = j; continue;
      }
      if (c === '{' && raw[i + 1] === '$') {
        var depth = 0, k3 = i;
        for (; k3 < n; k3++) { if (raw[k3] === '{') depth++; else if (raw[k3] === '}') { depth--; if (!depth) break; } }
        flush(); parts.push({ toks: lex(raw.slice(i + 1, k3), line, true) }); simple = false; i = k3 + 1; continue;
      }
      if (c === '$' && raw[i + 1] === '{') {
        var k4 = raw.indexOf('}', i);
        flush(); parts.push({ toks: lex('$' + raw.slice(i + 2, k4), line, true) }); simple = false; i = k4 + 1; continue;
      }
      if (c === '\n') line++;
      s += c; i++;
    }
    flush();
    if (simple) return { k: 'str', v: parts.join(''), line: line };
    return { k: 'istr', parts: parts, line: line };
  }

  /* ---------- Parser ---------- */
  var ASSIGN = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '.=': 1, '%=': 1, '**=': 1, '??=': 1, '&=': 1, '|=': 1, '^=': 1, '<<=': 1, '>>=': 1 };
  var BIN = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!=', '===', '!==', '<>', '<=>'], ['<', '<=', '>', '>='],
    ['.'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  var CASTS = { 'int': 'int', 'integer': 'int', 'float': 'float', 'double': 'float', 'string': 'string', 'bool': 'bool', 'boolean': 'bool', 'array': 'array', 'object': 'object' };
  var MODS = { 'public': 1, 'private': 1, 'protected': 1, 'static': 1, 'abstract': 1, 'final': 1, 'readonly': 1, 'var': 1 };

  function Parser(toks) { this.t = toks; this.p = 0; }
  var PP = Parser.prototype;
  PP.peek = function (o) { return this.t[Math.min(this.p + (o || 0), this.t.length - 1)]; };
  PP.next = function () { return this.t[this.p++]; };
  PP.isOp = function (v, o) { var t = this.peek(o); return t.k === 'op' && t.v === v; };
  PP.isKw = function (w, o) { var t = this.peek(o); return t.k === 'id' && t.v.toLowerCase() === w; };
  PP.eat = function (v) { if (this.isOp(v)) { this.p++; return true; } return false; };
  PP.eatKw = function (w) { if (this.isKw(w)) { this.p++; return true; } return false; };
  PP.desc = function (t) {
    if (t.k === 'eof') return 'end of file';
    if (t.k === 'var') return 'variable "$' + t.v + '"';
    if (t.k === 'str' || t.k === 'istr') return 'string';
    if (t.k === 'num') return 'number "' + t.v + '"';
    if (t.k === 'html') return 'end of PHP code (?>)';
    if (t.k === 'id') return 'identifier "' + t.v + '"';
    return 'token "' + t.v + '"';
  };
  PP.fail = function (expect) {
    var t = this.peek();
    var msg = 'syntax error, unexpected ' + this.desc(t) + (expect ? ', expecting "' + expect + '"' : '');
    if (expect === ';') msg += ' (is a ; missing at the end of the line?)';
    throw new PErr(msg, expect === ';' && this.p > 0 ? this.t[this.p - 1].line : t.line);
  };
  PP.expect = function (v) { if (!this.eat(v)) this.fail(v); };
  PP.semi = function () {
    if (this.eat(';')) return;
    this.fail(';');
  };
  PP.ident = function () { var t = this.peek(); if (t.k !== 'id') this.fail(); this.p++; return t.v; };

  PP.program = function () {
    var body = [];
    while (this.peek().k !== 'eof') body.push(this.statement());
    return body;
  };
  PP.block = function () {
    if (this.eat('{')) {
      var body = [];
      while (!this.isOp('}')) { if (this.peek().k === 'eof') this.fail('}'); body.push(this.statement()); }
      this.p++;
      return body;
    }
    return [this.statement()];
  };
  PP.statement = function () {
    var t = this.peek(), line = t.line;
    if (t.k === 'html') { this.p++; return { t: 'html', v: t.v, line: line }; }
    if (t.k === 'op') {
      if (t.v === '{') return { t: 'block', body: this.block(), line: line };
      if (t.v === ';') { this.p++; return { t: 'nop' }; }
    }
    if (t.k === 'id') {
      var w = t.v.toLowerCase();
      switch (w) {
        case 'echo': {
          this.p++; var args = [this.expr()];
          while (this.eat(',')) args.push(this.expr());
          this.semi(); return { t: 'echo', args: args, line: line };
        }
        case 'if': return this.ifStmt();
        case 'while': {
          this.p++; this.expect('('); var c = this.expr(); this.expect(')');
          return { t: 'while', c: c, body: this.block(), line: line };
        }
        case 'do': {
          this.p++; var body = this.block();
          if (!this.eatKw('while')) this.fail('while');
          this.expect('('); var c2 = this.expr(); this.expect(')'); this.semi();
          return { t: 'do', c: c2, body: body, line: line };
        }
        case 'for': {
          this.p++; this.expect('(');
          var lists = [];
          for (var k = 0; k < 3; k++) {
            var l = [];
            if (!this.isOp(k < 2 ? ';' : ')')) { l.push(this.expr()); while (this.eat(',')) l.push(this.expr()); }
            this.expect(k < 2 ? ';' : ')'); lists.push(l);
          }
          return { t: 'for', init: lists[0], cond: lists[1], step: lists[2], body: this.block(), line: line };
        }
        case 'foreach': {
          this.p++; this.expect('(');
          var e = this.expr();
          if (!this.eatKw('as')) this.fail('as');
          var ref = this.eat('&'), first = this.ternary(), key = null, val = first;
          if (this.eat('=>')) { key = first; ref = this.eat('&'); val = this.ternary(); }
          this.expect(')');
          return { t: 'foreach', e: e, k: key, v: val, ref: ref, body: this.block(), line: line };
        }
        case 'switch': {
          this.p++; this.expect('('); var se = this.expr(); this.expect(')'); this.expect('{');
          var cases = [];
          while (!this.eat('}')) {
            var test = null;
            if (this.eatKw('case')) test = this.expr();
            else if (!this.eatKw('default')) this.fail('case');
            if (!this.eat(':')) this.expect(';');
            var cb = [];
            while (!this.isKw('case') && !this.isKw('default') && !this.isOp('}')) {
              if (this.peek().k === 'eof') this.fail('}');
              cb.push(this.statement());
            }
            cases.push({ test: test, body: cb });
          }
          return { t: 'switch', e: se, cases: cases, line: line };
        }
        case 'break': case 'continue': {
          this.p++; var num = 1;
          if (this.peek().k === 'num') num = this.next().v;
          this.semi(); return { t: w === 'break' ? 'break' : 'cont', n: num, line: line };
        }
        case 'return': {
          this.p++; var re = null;
          if (!this.isOp(';') && this.peek().k !== 'eof' && this.peek().k !== 'html') re = this.expr();
          this.semi(); return { t: 'ret', e: re, line: line };
        }
        case 'function':
          if (this.peek(1).k === 'id' || (this.isOp('&', 1) && this.peek(2).k === 'id')) {
            this.p++; this.eat('&');
            var name = this.ident(), fn = this.funcRest(name, line);
            return { t: 'func', fn: fn, line: line };
          }
          break;
        case 'abstract': case 'final': case 'readonly':
          if (this.isKw('class', 1) || this.isKw('class', 2)) { this.p++; if (!this.isKw('class')) this.p++; return this.classDecl(w === 'abstract', line); }
          break;
        case 'class': if (this.peek(1).k === 'id') return this.classDecl(false, line); break;
        case 'interface': return this.classDecl(false, line, true);
        case 'trait': return this.classDecl(false, line, false, true);
        case 'try': {
          this.p++; var tb = this.block(), catches = [], fin = null;
          while (this.eatKw('catch')) {
            this.expect('(');
            var types = [this.ident()];
            while (this.eat('|')) types.push(this.ident());
            var cv = null;
            if (this.peek().k === 'var') cv = this.next().v;
            this.expect(')');
            catches.push({ types: types, v: cv, body: this.block() });
          }
          if (this.eatKw('finally')) fin = this.block();
          if (!catches.length && !fin) this.fail('catch');
          return { t: 'try', body: tb, catches: catches, fin: fin, line: line };
        }
        case 'throw': {
          this.p++; var te = this.expr(); this.semi();
          return { t: 'throw', e: te, line: line };
        }
        case 'global': {
          this.p++; var names = [];
          do { var gv = this.next(); if (gv.k !== 'var') this.fail(); names.push(gv.v); } while (this.eat(','));
          this.semi(); return { t: 'global', names: names, line: line };
        }
        case 'static':
          if (this.peek(1).k === 'var') {
            this.p++; var vars = [];
            do {
              var sv = this.next().v, init = null;
              if (this.eat('=')) init = this.expr();
              vars.push({ name: sv, init: init });
            } while (this.eat(','));
            this.semi(); return { t: 'static', vars: vars, line: line };
          }
          break;
        case 'unset': {
          this.p++; this.expect('('); var ua = [];
          if (!this.isOp(')')) { ua.push(this.expr()); while (this.eat(',')) { if (this.isOp(')')) break; ua.push(this.expr()); } }
          this.expect(')'); this.semi(); return { t: 'unset', args: ua, line: line };
        }
        case 'const': {
          this.p++; var cs = [];
          do { var cn = this.ident(); this.expect('='); cs.push({ name: cn, e: this.expr() }); } while (this.eat(','));
          this.semi(); return { t: 'const', list: cs, line: line };
        }
        case 'namespace': case 'use': {
          this.p++;
          while (!this.isOp(';') && this.peek().k !== 'eof') { if (this.isOp('{')) { this.block(); return { t: 'nop' }; } this.p++; }
          this.semi(); return { t: 'nop' };
        }
        case 'declare': {
          this.p++; this.expect('('); while (!this.eat(')')) this.p++; this.semi(); return { t: 'nop' };
        }
      }
    }
    var ex = this.expr();
    this.semi();
    return { t: 'expr', e: ex, line: line };
  };
  PP.ifStmt = function () {
    var line = this.next().line;
    this.expect('('); var c = this.expr(); this.expect(')');
    var a = this.block(), b = null;
    if (this.isKw('elseif')) b = [this.ifStmt()];
    else if (this.isKw('else') && this.isKw('if', 1)) { this.p++; b = [this.ifStmt()]; }
    else if (this.eatKw('else')) b = this.block();
    return { t: 'if', c: c, a: a, b: b, line: line };
  };
  PP.typeSkip = function () {
    // skips a type like ?int, int|string, array, self
    var any = false;
    for (;;) {
      if (this.eat('?')) continue;
      if (this.eat('(')) { continue; }
      var t = this.peek();
      if (t.k === 'id' && !MODS[t.v.toLowerCase()]) { this.p++; any = true; if (this.eat('|') || this.eat(')')) continue; if (this.isOp('&') && this.peek(1).k === 'id') { this.p++; continue; } break; }
      break;
    }
    return any;
  };
  PP.params = function () {
    this.expect('(');
    var ps = [];
    while (!this.eat(')')) {
      var p = { name: null, def: null, ref: false, variadic: false, promote: null, type: null };
      while (this.peek().k === 'id' && MODS[this.peek().v.toLowerCase()]) {
        var m = this.next().v.toLowerCase();
        if (m === 'public' || m === 'private' || m === 'protected') p.promote = m;
        else if (m === 'readonly' && !p.promote) p.promote = 'public';
      }
      var start = this.p;
      if (this.typeSkip()) p.type = this.t.slice(start, this.p).map(function (x) { return x.v; }).join('');
      if (this.eat('&')) p.ref = true;
      if (this.eat('...')) p.variadic = true;
      var v = this.next(); if (v.k !== 'var') { this.p--; this.fail(); }
      p.name = v.v;
      if (this.eat('=')) p.def = this.expr();
      ps.push(p);
      if (!this.isOp(')')) this.expect(',');
    }
    return ps;
  };
  PP.retType = function () { if (this.eat(':')) { this.eat('?'); this.typeSkip(); } };
  PP.funcRest = function (name, line) {
    var params = this.params(), uses = [];
    if (this.eatKw('use')) {
      this.expect('(');
      while (!this.eat(')')) { var ref = this.eat('&'); uses.push({ name: this.next().v, ref: ref }); this.eat(','); }
    }
    this.retType();
    var body = null;
    if (this.isOp('{')) body = this.block(); else this.semi();
    return { name: name, params: params, uses: uses, body: body, line: line };
  };
  PP.classDecl = function (isAbstract, line, isIface, isTrait) {
    this.p++;
    var name = this.ident(), parent = null, ifaces = [];
    if (this.eatKw('extends')) { parent = this.ident(); while (this.eat(',')) ifaces.push(this.ident()); if (isIface) { ifaces.unshift(parent); parent = null; } }
    if (this.eatKw('implements')) { do ifaces.push(this.ident()); while (this.eat(',')); }
    this.expect('{');
    var consts = [], props = [], methods = [], traits = [];
    while (!this.eat('}')) {
      if (this.peek().k === 'eof') this.fail('}');
      if (this.eatKw('use')) { do traits.push(this.ident()); while (this.eat(',')); this.semi(); continue; }
      var mods = {}, ml = this.peek().line;
      while (this.peek().k === 'id' && MODS[this.peek().v.toLowerCase()]) mods[this.next().v.toLowerCase()] = 1;
      var vis = mods['private'] ? 'private' : mods['protected'] ? 'protected' : 'public';
      if (this.eatKw('const')) {
        if (this.peek(1).k === 'id' && !this.isOp('=', 1)) this.p++; // typed const
        do { var cn = this.ident(); this.expect('='); consts.push({ name: cn, e: this.expr() }); } while (this.eat(','));
        this.semi(); continue;
      }
      if (this.eatKw('function')) {
        this.eat('&');
        var mn = this.next().v, fn = this.funcRest(mn, ml);
        fn.vis = vis; fn.isStatic = !!mods['static']; fn.isAbstract = !!mods['abstract'] || isIface;
        methods.push(fn); continue;
      }
      this.typeSkip();
      do {
        var pv = this.next(); if (pv.k !== 'var') { this.p--; this.fail(); }
        var def = null; if (this.eat('=')) def = this.expr();
        props.push({ name: pv.v, def: def, vis: vis, isStatic: !!mods['static'] });
      } while (this.eat(','));
      this.semi();
    }
    return { t: 'class', name: name, parent: parent, ifaces: ifaces, traits: traits, consts: consts, props: props, methods: methods,
      isAbstract: isAbstract, isIface: !!isIface, isTrait: !!isTrait, line: line };
  };

  // Expressions
  PP.expr = function () { return this.lowOr(); };
  PP.lowOr = function () {
    var l = this.lowXor();
    while (this.isKw('or')) { this.p++; l = { t: 'or', l: l, r: this.lowXor() }; }
    return l;
  };
  PP.lowXor = function () {
    var l = this.lowAnd();
    while (this.isKw('xor')) { this.p++; l = { t: 'xor', l: l, r: this.lowAnd() }; }
    return l;
  };
  PP.lowAnd = function () {
    var l = this.assign();
    while (this.isKw('and')) { this.p++; l = { t: 'and', l: l, r: this.assign() }; }
    return l;
  };
  PP.assign = function () {
    var t = this.peek();
    if (t.k === 'id') {
      var w = t.v.toLowerCase();
      if (w === 'print') { this.p++; return { t: 'print', e: this.assign(), line: t.line }; }
      if (w === 'throw') { this.p++; return { t: 'throwx', e: this.assign(), line: t.line }; }
      if (w === 'yield') throw new PErr('yield (generators) isn\'t supported in this learning version', t.line);
    }
    var l = this.ternary();
    var o = this.peek();
    if (o.k === 'op' && ASSIGN[o.v]) {
      if (!this.lvalue(l)) throw new PErr('syntax error, you can\'t assign to that (the left of ' + o.v + ' must be a variable)', o.line);
      this.p++;
      if (o.v === '=' && this.isOp('&') && (this.peek(1).k === 'var')) { this.p++; return { t: 'refassign', l: l, r: this.ternary(), line: o.line }; }
      return { t: 'assign', op: o.v, l: l, r: this.assign(), line: o.line };
    }
    return l;
  };
  PP.lvalue = function (n) { return n.t === 'var' || n.t === 'idx' || n.t === 'prop' || n.t === 'sprop' || n.t === 'arr' || n.t === 'list' || n.t === 'varvar'; };
  PP.ternary = function () {
    var c = this.coalesce();
    while (this.isOp('?')) {
      var line = this.next().line, a = null;
      if (!this.eat(':')) { a = this.assign(); this.expect(':'); }
      c = { t: 'tern', c: c, a: a, b: this.assign(), line: line };
    }
    return c;
  };
  PP.coalesce = function () {
    var l = this.bin(0);
    if (this.isOp('??')) { var line = this.next().line; return { t: 'coal', l: l, r: this.coalesce(), line: line }; }
    return l;
  };
  PP.bin = function (lv) {
    if (lv >= BIN.length) return this.instof();
    var l = this.bin(lv + 1);
    for (;;) {
      var o = this.peek();
      if (o.k !== 'op' || BIN[lv].indexOf(o.v) < 0) return l;
      this.p++;
      var r = this.bin(lv + 1);
      if (o.v === '&&') l = { t: 'and', l: l, r: r };
      else if (o.v === '||') l = { t: 'or', l: l, r: r };
      else l = { t: 'bin', op: o.v === '<>' ? '!=' : o.v, l: l, r: r, line: o.line };
      if (lv === 5 || lv === 6) { var o2 = this.peek(); if (o2.k === 'op' && BIN[lv].indexOf(o2.v) >= 0) throw new PErr('syntax error, unexpected token "' + o2.v + '" (comparisons can\'t be chained; use && between them)', o2.line); }
    }
  };
  PP.instof = function () {
    var l = this.unary();
    while (this.isKw('instanceof')) {
      var line = this.next().line, t = this.peek(), cls;
      if (t.k === 'id') { this.p++; cls = { t: 'str', v: t.v }; } else cls = this.unary();
      l = { t: 'inst', e: l, cls: cls, line: line };
    }
    return l;
  };
  PP.unary = function () {
    var t = this.peek();
    if (t.k === 'op') {
      switch (t.v) {
        case '!': this.p++; return { t: 'not', e: this.instof() };
        case '-': this.p++; return { t: 'neg', e: this.unary(), line: t.line };
        case '+': this.p++; return { t: 'pos', e: this.unary(), line: t.line };
        case '~': this.p++; return { t: 'bnot', e: this.unary() };
        case '@': this.p++; return { t: 'silence', e: this.unary() };
        case '&': this.p++; return this.unary();
        case '++': case '--': this.p++; return { t: 'pre', op: t.v, e: this.unary(), line: t.line };
        case '(':
          var c = this.peek(1);
          if (c.k === 'id' && CASTS[c.v.toLowerCase()] && this.isOp(')', 2)) { this.p += 3; return { t: 'cast', type: CASTS[c.v.toLowerCase()], e: this.unary(), line: t.line }; }
      }
    }
    if (t.k === 'id') {
      var w = t.v.toLowerCase();
      if (w === 'new') return this.pow();
      if (w === 'clone') { this.p++; return { t: 'clone', e: this.unary(), line: t.line }; }
      if (w === 'print') { this.p++; return { t: 'print', e: this.assign(), line: t.line }; }
    }
    return this.pow();
  };
  PP.pow = function () {
    var b = this.postfix(this.primary());
    if (this.isOp('**')) { var line = this.next().line; return { t: 'bin', op: '**', l: b, r: this.unary(), line: line }; }
    return b;
  };
  PP.args = function () {
    this.expect('(');
    var a = [];
    while (!this.eat(')')) {
      if (this.eat('...')) { if (this.isOp(')')) { a.fcc = true; continue; } a.push({ spread: true, e: this.expr() }); }
      else if (this.peek().k === 'id' && this.isOp(':', 1) && !this.isOp('::', 1)) { var nm = this.next().v; this.p++; a.push({ name: nm, e: this.expr() }); }
      else a.push({ e: this.expr() });
      if (!this.isOp(')')) this.expect(',');
    }
    return a;
  };
  PP.postfix = function (e) {
    for (;;) {
      var t = this.peek();
      if (t.k !== 'op') return e;
      if (t.v === '[') {
        this.p++;
        if (this.eat(']')) { e = { t: 'idx', o: e, i: null, line: t.line }; continue; }
        var i = this.expr(); this.expect(']');
        e = { t: 'idx', o: e, i: i, line: t.line }; continue;
      }
      if (t.v === '{' && false) continue;
      if (t.v === '->' || t.v === '?->') {
        this.p++;
        var nt = this.peek(), name;
        if (nt.k === 'id') { this.p++; name = nt.v; }
        else if (nt.k === 'var') { this.p++; name = { t: 'var', name: nt.v, line: nt.line }; }
        else if (this.eat('{')) { name = this.expr(); this.expect('}'); }
        else this.fail();
        if (this.isOp('(')) e = { t: 'mcall', o: e, name: name, args: this.args(), nullsafe: t.v === '?->', line: t.line };
        else e = { t: 'prop', o: e, name: name, nullsafe: t.v === '?->', line: t.line };
        continue;
      }
      if (t.v === '::') {
        this.p++;
        var st = this.peek();
        if (st.k === 'var') { this.p++; e = { t: 'sprop', cls: e, name: st.v, line: t.line }; continue; }
        if (st.k === 'id') {
          this.p++;
          if (this.isOp('(')) { e = { t: 'scall', cls: e, name: st.v, args: this.args(), line: t.line }; continue; }
          if (st.v.toLowerCase() === 'class') { e = { t: 'clsname', cls: e, line: t.line }; continue; }
          e = { t: 'cconst', cls: e, name: st.v, line: t.line }; continue;
        }
        this.fail();
      }
      if (t.v === '(') { e = { t: 'call', f: e, args: this.args(), line: t.line }; continue; }
      if (t.v === '++' || t.v === '--') { this.p++; e = { t: 'post', op: t.v, e: e, line: t.line }; continue; }
      return e;
    }
  };
  PP.arrayItems = function (close) {
    var items = [];
    while (!this.eat(close)) {
      if (this.isOp(',')) { this.p++; items.push(null); continue; }
      if (this.eat('...')) items.push({ spread: true, v: this.expr() });
      else {
        var ref = this.eat('&'), v = this.expr(), k = null;
        if (this.eat('=>')) { k = v; ref = this.eat('&'); v = this.expr(); }
        items.push({ k: k, v: v, ref: ref });
      }
      if (!this.isOp(close)) this.expect(',');
    }
    return items;
  };
  PP.primary = function () {
    var t = this.next(), line = t.line;
    switch (t.k) {
      case 'var': return { t: 'var', name: t.v, line: line };
      case 'num': return { t: 'num', v: t.v, isFloat: t.isFloat };
      case 'str': return { t: 'str', v: t.v };
      case 'istr': {
        var self = this;
        return { t: 'istr', parts: t.parts.map(function (p) {
          if (typeof p === 'string') return p;
          var sub = new Parser(p.toks), e = sub.postfix(sub.primary());
          return e;
        }), line: line };
      }
      case 'op':
        if (t.v === '(') { var e = this.expr(); this.expect(')'); return e; }
        if (t.v === '[') return { t: 'arr', items: this.arrayItems(']'), line: line };
        if (t.v === '$') {
          if (this.eat('{')) { var ve = this.expr(); this.expect('}'); return { t: 'varvar', e: ve, line: line }; }
          return { t: 'varvar', e: this.primary(), line: line };
        }
        if (t.v === '&') return this.primary();
        this.p--; this.fail();
        break;
      case 'id': {
        var w = t.v.toLowerCase();
        if (w === 'true') return { t: 'lit', v: true };
        if (w === 'false') return { t: 'lit', v: false };
        if (w === 'null') return { t: 'lit', v: null };
        if ((w === 'array' || w === 'list') && this.isOp('(')) { this.p++; return { t: 'arr', items: this.arrayItems(')'), line: line }; }
        if (w === 'isset' && this.isOp('(')) { var ia = this.args().map(function (a) { return a.e; }); return { t: 'isset', args: ia, line: line }; }
        if (w === 'empty' && this.isOp('(')) { this.p++; var ee = this.expr(); this.expect(')'); return { t: 'empty', e: ee, line: line }; }
        if ((w === 'exit' || w === 'die')) { var xa = this.isOp('(') ? this.args() : []; return { t: 'exit', e: xa.length ? xa[0].e : null, line: line }; }
        if (w === 'function' || ((w === 'static') && this.isKw('function'))) {
          if (w === 'static') this.p++;
          this.eat('&');
          var fn = this.funcRest('{closure}', line);
          return { t: 'closure', fn: fn, line: line };
        }
        if (w === 'fn' || (w === 'static' && this.isKw('fn'))) {
          if (w === 'static') this.p++;
          this.eat('&');
          var ps = this.params(); this.retType(); this.expect('=>');
          return { t: 'arrow', fn: { name: '{closure}', params: ps, e: this.assign(), line: line }, line: line };
        }
        if (w === 'match' && this.isOp('(')) {
          this.p++; var me = this.expr(); this.expect(')'); this.expect('{');
          var arms = [];
          while (!this.eat('}')) {
            var conds = null;
            if (this.eatKw('default')) conds = null;
            else { conds = [this.expr()]; while (this.eat(',')) { if (this.isOp('=>')) break; conds.push(this.expr()); } }
            this.expect('=>');
            arms.push({ conds: conds, e: this.expr() });
            if (!this.isOp('}')) this.expect(',');
          }
          return { t: 'match', e: me, arms: arms, line: line };
        }
        if (w === 'new') {
          var ct = this.peek(), cls;
          if (ct.k === 'id' && ct.v.toLowerCase() === 'class') throw new PErr('anonymous classes aren\'t supported in this learning version', line);
          if (ct.k === 'id') { this.p++; cls = { t: 'str', v: ct.v }; }
          else if (ct.k === 'var') { this.p++; cls = { t: 'var', name: ct.v, line: ct.line }; while (this.isOp('->')) { this.p++; cls = { t: 'prop', o: cls, name: this.ident(), line: line }; } }
          else if (this.eat('(')) { cls = this.expr(); this.expect(')'); }
          else this.fail();
          var na = this.isOp('(') ? this.args() : [];
          return { t: 'new', cls: cls, args: na, line: line };
        }
        if (this.isOp('(')) return { t: 'call', f: t.v, args: this.args(), line: line };
        if (this.isOp('::')) return { t: 'clsref', name: t.v, line: line };
        return { t: 'const', name: t.v, line: line };
      }
    }
    this.p--; this.fail();
  };

  /* ---------- Formatting helpers ---------- */
  function sgn(x) { return x < 0 ? -1 : x > 0 ? 1 : 0; }
  function isNumStr(s) { return typeof s === 'string' && /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(s); }
  function numStr(v) {
    if (v !== v) return 'NAN';
    if (v === Infinity) return 'INF';
    if (v === -Infinity) return '-INF';
    if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
    var r = Number(v.toPrecision(14));
    if (r === 0) return v < 0 ? '-0' : '0';
    var ex = Math.floor(Math.log10(Math.abs(r)));
    if (ex < -4 || ex >= 15) {
      var m = r.toExponential().split('e'), mant = m[0];
      if (mant.indexOf('.') < 0) mant += '.0';
      return mant + 'E' + (m[1][0] === '-' ? '' : '+') + m[1].replace('+', '');
    }
    return String(r);
  }
  function reprFloat(v) { // var_dump / json style (shortest)
    if (v !== v) return 'NAN';
    if (!isFinite(v)) return v > 0 ? 'INF' : '-INF';
    var s = String(v);
    if (/e/.test(s)) { var m = s.split('e'); s = (m[0].indexOf('.') < 0 ? m[0] + '.0' : m[0]) + 'E' + (m[1][0] === '-' ? '' : '+') + m[1].replace('+', ''); }
    return s;
  }
  function phpRound(v, p) {
    p = p || 0;
    var m = Math.pow(10, p), x = Math.abs(v) * m;
    x = Number(x.toPrecision(15));
    var r = Math.floor(x + 0.5) / m;
    return v < 0 ? -r : r;
  }

  /* ---------- Interpreter ---------- */
  function Scope(parentClsCtx) { this.vars = Object.create(null); this.thisObj = null; this.cls = null; this.staticCls = null; this.fn = null; }

  function Interp(stdin) {
    this.out = '';
    this.stdinLines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    if (this.stdinLines.length && this.stdinLines[this.stdinLines.length - 1] === '') this.stdinLines.pop();
    this.stdinPos = 0;
    this.funcs = Object.create(null);
    this.classes = Object.create(null);
    this.consts = Object.create(null);
    this.globals = new Scope();
    this.steps = 0;
    this.deadline = Date.now() + 6000;
    this.line = 1;
    this.silence = 0;
    this.depth = 0;
    makeBuiltinClasses(this);
  }
  var IP = Interp.prototype;
  IP.tick = function () { if ((++this.steps & 4095) === 0 && Date.now() > this.deadline) throw new Timeout(); };
  IP.warn = function (msg, line) { if (!this.silence) this.out += '\nWarning: ' + msg + ' on line ' + (line || this.line) + '\n'; };
  IP.error = function (cls, msg, line) {
    var o = this.instantiate(this.getClass(cls), [msg], line || this.line);
    return new PThrow(o);
  };
  IP.readLine = function () {
    if (this.stdinPos >= this.stdinLines.length) return null;
    return this.stdinLines[this.stdinPos++];
  };

  IP.typeName = function (v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return 'bool';
    if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
    if (typeof v === 'string') return 'string';
    if (v instanceof PArr) return 'array';
    if (v instanceof PClosure) return 'Closure';
    if (v instanceof PObj) return v.cls.name;
    return 'mixed';
  };
  IP.toStr = function (v, line) {
    if (v === null || v === undefined || v === false) return '';
    if (v === true) return '1';
    if (typeof v === 'number') return numStr(v);
    if (typeof v === 'string') return v;
    if (v instanceof PArr) { this.warn('Array to string conversion', line); return 'Array'; }
    if (v instanceof PObj) {
      var m = this.findMethod(v.cls, '__tostring');
      if (m) return this.toStr(this.callMethod(v, m, [], line), line);
      throw this.error('Error', 'Object of class ' + v.cls.name + ' could not be converted to string', line);
    }
    if (v === STDIN) return 'Resource id #1';
    if (v instanceof PClosure) throw this.error('Error', 'Object of class Closure could not be converted to string', line);
    return String(v);
  };
  IP.toBool = function (v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return v !== '' && v !== '0';
    if (v instanceof PArr) return v.size > 0;
    return true;
  };
  IP.toNum = function (v, line, op) {
    if (typeof v === 'number') return v;
    if (v === null || v === undefined || v === false) return 0;
    if (v === true) return 1;
    if (typeof v === 'string') {
      if (isNumStr(v)) return +v;
      var m = /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(v);
      if (m) { this.warn('A non-numeric value encountered', line); return +m[0]; }
      if (op) throw this.error('TypeError', 'Unsupported operand types: string ' + op + ' ' + 'int' + ' ("' + v + '" is not a number)', line);
      this.warn('A non-numeric value encountered', line);
      return 0;
    }
    if (v instanceof PArr) throw this.error('TypeError', 'Unsupported operand types: array ' + (op || '+') + ' int', line);
    if (v instanceof PObj) throw this.error('TypeError', 'Unsupported operand types: ' + v.cls.name + ' ' + (op || '+') + ' int', line);
    return 0;
  };
  IP.toInt = function (v) {
    if (typeof v === 'string') { var m = /^\s*[+-]?\d+/.exec(v); var f = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(v); return f ? Math.trunc(+f[0]) : m ? +m[0] : 0; }
    if (v instanceof PArr) return v.size ? 1 : 0;
    var n = typeof v === 'number' ? v : this.toBool(v) ? 1 : 0;
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  };
  IP.toFloat = function (v) {
    if (typeof v === 'string') { var f = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(v); return f ? +f[0] : 0; }
    if (typeof v === 'number') return v;
    return this.toBool(v) ? 1 : 0;
  };
  IP.cmp = function (a, b) {
    if (a === undefined) a = null; if (b === undefined) b = null;
    var ta = typeof a, tb = typeof b;
    if (ta === 'string' && tb === 'string') {
      if (isNumStr(a) && isNumStr(b)) return sgn(+a - +b);
      return a < b ? -1 : a > b ? 1 : 0;
    }
    if (a === null && tb === 'string') return b === '' ? 0 : -1;
    if (b === null && ta === 'string') return a === '' ? 0 : 1;
    if (ta === 'boolean' || tb === 'boolean' || a === null || b === null) {
      if (a instanceof PArr || b instanceof PArr || ta === 'boolean' || tb === 'boolean' || a === null || b === null)
        return sgn((this.toBool(a) ? 1 : 0) - (this.toBool(b) ? 1 : 0));
    }
    if (ta === 'number' && tb === 'number') return sgn(a - b);
    if (ta === 'number' && tb === 'string') return isNumStr(b) ? sgn(a - +b) : (numStr(a) < b ? -1 : numStr(a) > b ? 1 : 0);
    if (ta === 'string' && tb === 'number') return -this.cmp(b, a);
    if (a instanceof PArr && b instanceof PArr) {
      if (a.size !== b.size) return sgn(a.size - b.size);
      for (var e of a.m) { if (!b.m.has(e[0])) return 1; var c = this.cmp(e[1], b.m.get(e[0])); if (c) return c; }
      return 0;
    }
    if (a instanceof PArr) return 1;
    if (b instanceof PArr) return -1;
    if (a instanceof PObj && b instanceof PObj) {
      if (a === b) return 0;
      if (a.cls !== b.cls) return 1;
      for (var p of a.props) { var c2 = this.cmp(p[1], b.props.get(p[0])); if (c2) return c2; }
      return 0;
    }
    if (a instanceof PObj) return 1;
    if (b instanceof PObj) return -1;
    return 0;
  };
  IP.looseEq = function (a, b) {
    if (typeof a === 'string' && typeof b === 'string' && !(isNumStr(a) && isNumStr(b))) return a === b;
    if (a instanceof PObj && b instanceof PObj) return a === b || (a.cls === b.cls && this.cmp(a, b) === 0);
    if ((a instanceof PObj && !(b instanceof PObj) && b !== null && typeof b !== 'boolean') || (b instanceof PObj && !(a instanceof PObj) && a !== null && typeof a !== 'boolean')) return false;
    return this.cmp(a, b) === 0;
  };
  IP.strictEq = function (a, b) {
    if (a === undefined) a = null; if (b === undefined) b = null;
    if (typeof a === 'number' && typeof b === 'number') return a === b;
    if (a instanceof PArr && b instanceof PArr) {
      if (a.size !== b.size) return false;
      var ea = a.entries(), eb = b.entries();
      for (var i = 0; i < ea.length; i++) if (ea[i][0] !== eb[i][0] || !this.strictEq(ea[i][1], eb[i][1])) return false;
      return true;
    }
    return a === b;
  };
  IP.copyVal = function (v) { return v instanceof PArr ? v.copy() : v; };

  /* Classes */
  IP.getClass = function (name, line, quiet) {
    var k = name.toLowerCase();
    var c = this.classes[k];
    if (c && c.pending) c = this.buildClass(c.node);
    if (!c) { if (quiet) return null; throw this.error('Error', 'Class "' + name + '" not found', line); }
    return c;
  };
  IP.declareClass = function (node) {
    var k = node.name.toLowerCase();
    if (this.classes[k] && !this.classes[k].pending) throw this.error('Error', 'Cannot declare class ' + node.name + ', because the name is already in use', node.line);
    this.classes[k] = { pending: true, node: node };
  };
  IP.buildClass = function (node) {
    var k = node.name.toLowerCase();
    var c = { name: node.name, parent: null, ifaces: [], consts: Object.create(null), props: [], statics: Object.create(null), methods: Object.create(null),
      isAbstract: node.isAbstract, isIface: node.isIface, vis: Object.create(null) };
    this.classes[k] = c;
    if (node.parent) {
      try { c.parent = this.getClass(node.parent, node.line); }
      catch (e) { delete this.classes[k]; this.classes[k] = { pending: true, node: node }; throw e; }
      if (c.parent.isIface) throw this.error('Error', 'Class ' + node.name + ' cannot extend interface ' + c.parent.name, node.line);
    }
    var self = this;
    c.ifaces = node.ifaces.map(function (n) { return self.getClass(n, node.line); });
    var scope = new Scope(); scope.cls = c; scope.staticCls = c;
    node.traits.forEach(function (tn) {
      var tr = self.getClass(tn, node.line);
      for (var mk in tr.methods) c.methods[mk] = Object.assign({}, tr.methods[mk], { cls: c });
      tr.props.forEach(function (p) { c.props.push(p); c.vis[p.name] = { vis: p.vis, cls: c }; });
      for (var sk in tr.statics) c.statics[sk] = new Box(self.copyVal(tr.statics[sk].v));
    });
    node.consts.forEach(function (cn) { c.consts[cn.name] = self.eval(cn.e, scope); });
    node.props.forEach(function (p) {
      if (p.isStatic) c.statics[p.name] = new Box(p.def ? self.eval(p.def, scope) : null);
      else c.props.push({ name: p.name, def: p.def, vis: p.vis });
      c.vis[p.name] = { vis: p.vis, cls: c };
    });
    node.methods.forEach(function (m) {
      var md = { name: m.name, fn: m, vis: m.vis, isStatic: m.isStatic, isAbstract: m.isAbstract || !m.body, cls: c };
      c.methods[m.name.toLowerCase()] = md;
      if (m.name.toLowerCase() === '__construct') m.params.forEach(function (p) { if (p.promote) c.vis[p.name] = { vis: p.promote, cls: c }; });
    });
    if (!c.isAbstract && !c.isIface) {
      var missing = this.abstractLeft(c);
      if (missing) throw this.error('Error', 'Class ' + c.name + ' contains an abstract method ' + missing + '() that it must write (implement)', node.line);
    }
    return c;
  };
  IP.abstractLeft = function (c) {
    var need = Object.create(null), self = this;
    function addIface(i) { for (var mk in i.methods) need[mk] = i.methods[mk].name; i.ifaces.forEach(addIface); }
    for (var k = c; k; k = k.parent) { k.ifaces.forEach(addIface); for (var mk in k.methods) if (k.methods[mk].isAbstract) need[mk] = k.methods[mk].name; }
    for (var m in need) { var f = this.findMethod(c, m); if (!f || f.isAbstract) return need[m]; }
    return null;
  };
  IP.isSub = function (c, target) {
    if (!c || !target) return false;
    for (var k = c; k; k = k.parent) {
      if (k === target) return true;
      if (this.implementsIface(k, target)) return true;
    }
    return false;
  };
  IP.implementsIface = function (k, target) {
    for (var i = 0; i < k.ifaces.length; i++) { if (k.ifaces[i] === target || this.implementsIface(k.ifaces[i], target)) return true; }
    return false;
  };
  IP.findMethod = function (c, lname) { for (var k = c; k; k = k.parent) if (k.methods[lname]) return k.methods[lname]; return null; };
  IP.propVis = function (c, name) { for (var k = c; k; k = k.parent) if (k.vis[name]) return k.vis[name]; return null; };
  IP.canSee = function (decl, ctx) {
    if (!decl || decl.vis === 'public') return true;
    if (!ctx) return false;
    if (decl.vis === 'private') return ctx === decl.cls;
    return this.isSub(ctx, decl.cls) || this.isSub(decl.cls, ctx);
  };
  IP.instantiate = function (cls, args, line, named) {
    if (cls.isAbstract) throw this.error('Error', 'Cannot instantiate abstract class ' + cls.name, line);
    if (cls.isIface) throw this.error('Error', 'Cannot instantiate interface ' + cls.name, line);
    var o = new PObj(cls), chain = [];
    o.line = line;
    for (var k = cls; k; k = k.parent) chain.unshift(k);
    var self = this;
    chain.forEach(function (k) {
      var scope = new Scope(); scope.cls = k; scope.staticCls = cls;
      k.props.forEach(function (p) { o.props.set(p.name, p.def ? self.eval(p.def, scope) : null); });
      if (k.init) k.init(o);
    });
    var ctor = this.findMethod(cls, '__construct');
    if (ctor) this.callMethod(o, ctor, args, line, named);
    return o;
  };
  IP.callMethod = function (obj, m, args, line, named, staticCls) {
    if (m.native) return m.native(this, obj, args, line);
    return this.callFn(m.fn, args, line, { thisObj: m.isStatic ? null : obj, cls: m.cls, staticCls: staticCls || (obj ? obj.cls : m.cls), method: m }, named);
  };

  /* Functions */
  IP.callFn = function (fn, args, line, ctx, named, closure) {
    this.tick();
    if (++this.depth > 2000) { this.depth = 0; throw this.error('Error', 'Maximum function nesting level reached (a function probably calls itself forever)', line); }
    try { return this.callFnInner(fn, args, line, ctx, named, closure); }
    catch (e) {
      if (e instanceof RetSig) return e.v;
      if (e instanceof BreakSig || e instanceof ContSig) throw new PErr('"' + (e instanceof BreakSig ? 'break' : 'continue') + '" is not inside a loop', line);
      throw e;
    } finally { this.depth--; }
  };
  IP.callFnInner = function (fn, args, line, ctx, named, closure) {
    var sc = new Scope();
    sc.fn = fn;
    if (ctx) { sc.thisObj = ctx.thisObj; sc.cls = ctx.cls; sc.staticCls = ctx.staticCls; }
    if (sc.thisObj) sc.vars['this'] = new Box(sc.thisObj);
    if (closure && closure.bound) {
      for (var bn in closure.bound) sc.vars[bn] = closure.byRef && closure.byRef[bn] ? closure.bound[bn] : new Box(this.copyVal(closure.bound[bn].v));
    }
    var ps = fn.params, fname = (ctx && ctx.method ? ctx.cls.name + '::' : '') + fn.name;
    var required = 0;
    ps.forEach(function (p, i) { if (!p.def && !p.variadic) required = i + 1; });
    var given = args.length;
    if (named) {
      for (var nk in named) {
        var idx = -1;
        for (var q = 0; q < ps.length; q++) if (ps[q].name === nk) idx = q;
        if (idx < 0) throw this.error('Error', 'Unknown named parameter $' + nk, line);
        args[idx] = named[nk]; given = Math.max(given, idx + 1);
      }
    }
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p.variadic) {
        var rest = new PArr();
        for (var j = i; j < args.length; j++) rest.push(args[j] instanceof Box ? args[j].v : args[j]);
        sc.vars[p.name] = new Box(rest); break;
      }
      var a = args[i];
      if (a === undefined) {
        if (p.def) { sc.vars[p.name] = new Box(this.eval(p.def, sc)); continue; }
        throw this.error('ArgumentCountError', 'Too few arguments to function ' + fname + '(), ' + given + ' passed and ' + (required > 1 ? 'at least ' : 'exactly ') + required + ' expected', line);
      }
      if (p.ref && a instanceof Box) sc.vars[p.name] = a;
      else {
        var v = a instanceof Box ? a.v : a;
        if (p.type) v = this.checkType(p.type, v, fname, i, p.name, line);
        sc.vars[p.name] = new Box(this.copyVal(v));
      }
      if (p.promote && sc.thisObj) sc.thisObj.props.set(p.name, sc.vars[p.name].v);
    }
    if (fn.e) return this.eval(fn.e, sc);
    this.execList(fn.body || [], sc);
    return null;
  };
  IP.checkType = function (type, v, fname, i, pname, line) {
    var t = type.replace(/^\?/, '').toLowerCase(), nullable = type[0] === '?';
    if (t.indexOf('|') >= 0 || t === 'mixed' || t === 'callable' || t === 'iterable' || t === 'object' || t === 'self' || t === 'static') return v;
    if (v === null && nullable) return v;
    var given = this.typeName(v), bad = false;
    switch (t) {
      case 'int':
        if (typeof v === 'number') { if (!Number.isInteger(v)) { if (v === Math.trunc(v)) return v; bad = true; } }
        else if (typeof v === 'string' && isNumStr(v) && Number.isInteger(+v)) return +v;
        else if (typeof v === 'boolean') return v ? 1 : 0;
        else bad = true;
        if (bad && typeof v === 'number') { this.out += '\nDeprecated: Implicit conversion from float ' + numStr(v) + ' to int loses precision on line ' + line + '\n'; return Math.trunc(v); }
        break;
      case 'float': if (typeof v === 'number') return v; if (typeof v === 'string' && isNumStr(v)) return +v; if (typeof v === 'boolean') return v ? 1 : 0; bad = true; break;
      case 'string': if (typeof v === 'string') return v; if (typeof v === 'number') return numStr(v); if (typeof v === 'boolean') return v ? '1' : ''; if (v instanceof PObj && this.findMethod(v.cls, '__tostring')) return this.toStr(v); bad = true; break;
      case 'bool': if (typeof v === 'boolean') return v; if (typeof v === 'number' || typeof v === 'string') return this.toBool(v); bad = true; break;
      case 'array': if (!(v instanceof PArr)) bad = true; break;
      default: {
        var c = this.getClass(t, line, true);
        if (c && !(v instanceof PObj && this.isSub(v.cls, c))) bad = true;
      }
    }
    if (bad) throw this.error('TypeError', fname + '(): Argument #' + (i + 1) + ' ($' + pname + ') must be of type ' + type + ', ' + given + ' given', line);
    return v;
  };
  IP.callValue = function (f, args, line) {
    if (f instanceof PClosure) return this.callClosure(f, args, line);
    if (typeof f === 'string') {
      if (f.indexOf('::') > 0) { var sp = f.split('::'); return this.staticCall(this.getClass(sp[0], line), sp[1], args, line, null); }
      return this.callNamed(f, args, line);
    }
    if (f instanceof PArr && f.size === 2) {
      var tgt = f.get(0), mn = f.get(1);
      if (tgt instanceof PObj) return this.methodCall(tgt, mn, args, line);
      return this.staticCall(this.getClass(this.toStr(tgt), line), mn, args, line, null);
    }
    if (f instanceof PObj) { var inv = this.findMethod(f.cls, '__invoke'); if (inv) return this.callMethod(f, inv, args, line); }
    throw this.error('Error', 'Value not callable', line);
  };
  IP.isCallable = function (f) {
    if (f instanceof PClosure) return true;
    if (typeof f === 'string') return !!(this.funcs[f.toLowerCase()] || BUILTINS[f.toLowerCase()]);
    if (f instanceof PArr && f.size === 2) return true;
    return f instanceof PObj && !!this.findMethod(f.cls, '__invoke');
  };
  IP.callClosure = function (c, args, line, named) {
    if (c.native) return c.native(args.map(function (a) { return a instanceof Box ? a.v : a; }));
    return this.callFn(c.fn, args, line, { thisObj: c.thisObj, cls: c.cls, staticCls: c.staticCls }, named, c);
  };
  IP.callNamed = function (name, args, line, named) {
    var ln = name.toLowerCase();
    var f = this.funcs[ln];
    if (f) return this.callFn(f, args, line, null, named);
    var b = BUILTINS[ln];
    if (b) {
      this.line = line;
      var rf = REFS[ln] || [];
      return b.call(this, args.map(function (a, i) {
        var isRef = rf.indexOf(i) >= 0;
        if (isRef) return a instanceof Box ? a : new Box(a);
        return a instanceof Box ? a.v : a;
      }), line);
    }
    throw this.error('Error', 'Call to undefined function ' + name + '()', line);
  };
  IP.methodCall = function (obj, name, args, line, named, scope) {
    if (obj instanceof PClosure) {
      var ln0 = name.toLowerCase();
      if (ln0 === 'call' || ln0 === '__invoke') return this.callClosure(obj, args, line);
    }
    if (!(obj instanceof PObj)) throw this.error('Error', 'Call to a member function ' + name + '() on ' + this.typeName(obj), line);
    var ln = name.toLowerCase(), m = this.findMethod(obj.cls, ln);
    if (!m) {
      var pv = obj.props.get(name);
      var magic = this.findMethod(obj.cls, '__call');
      if (magic) return this.callMethod(obj, magic, [name, arrOf(args.map(function (a) { return a instanceof Box ? a.v : a; }))], line);
      throw this.error('Error', 'Call to undefined method ' + obj.cls.name + '::' + name + '()', line);
    }
    if (m.vis !== 'public') {
      var ctx = scope ? scope.cls : null;
      if (!this.canSee({ vis: m.vis, cls: m.cls }, ctx)) throw this.error('Error', 'Call to ' + m.vis + ' method ' + obj.cls.name + '::' + m.name + '() from ' + (ctx ? 'scope ' + ctx.name : 'global scope'), line);
    }
    return this.callMethod(obj, m, args, line, named);
  };
  IP.staticCall = function (cls, name, args, line, scope, named, keepThis, fwd) {
    var ln = name.toLowerCase(), m = this.findMethod(cls, ln);
    if (!m) {
      var cs = this.findMethod(cls, '__callstatic');
      if (cs) return this.callMethod(null, cs, [name, arrOf(args.map(function (a) { return a instanceof Box ? a.v : a; }))], line);
      throw this.error('Error', 'Call to undefined method ' + cls.name + '::' + name + '()', line);
    }
    if (m.vis !== 'public') {
      var ctx = scope ? scope.cls : null;
      if (!this.canSee({ vis: m.vis, cls: m.cls }, ctx)) throw this.error('Error', 'Call to ' + m.vis + ' method ' + cls.name + '::' + m.name + '() from ' + (ctx ? 'scope ' + ctx.name : 'global scope'), line);
    }
    if (m.native) return m.native(this, keepThis || null, args, line);
    var thisObj = null;
    if (!m.isStatic) {
      if (keepThis && this.isSub(keepThis.cls, m.cls)) thisObj = keepThis;
      else throw this.error('Error', 'Non-static method ' + cls.name + '::' + m.name + '() cannot be called statically', line);
    }
    var lsb = thisObj ? thisObj.cls : (fwd && scope && scope.staticCls ? scope.staticCls : cls);
    return this.callFn(m.fn, args, line, { thisObj: thisObj, cls: m.cls, staticCls: lsb, method: m }, named);
  };
  IP.resolveCls = function (node, scope, line) {
    if (node.t === 'clsref') {
      var w = node.name.toLowerCase();
      if (w === 'self') { if (!scope.cls) throw this.error('Error', 'Cannot use "self" when no class scope is active', line); return scope.cls; }
      if (w === 'static') { if (!scope.staticCls) throw this.error('Error', 'Cannot use "static" when no class scope is active', line); return scope.staticCls; }
      if (w === 'parent') {
        if (!scope.cls || !scope.cls.parent) throw this.error('Error', 'Cannot use "parent" when current class scope has no parent', line);
        return scope.cls.parent;
      }
      return this.getClass(node.name, line);
    }
    var v = this.eval(node, scope);
    if (v instanceof PObj) return v.cls;
    return this.getClass(this.toStr(v), line);
  };

  /* Evaluating args */
  IP.evalArgs = function (args, scope, fnDef, builtinName) {
    var out = [], named = null, refs = builtinName ? REFS[builtinName] : null;
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (a.spread) {
        var v = this.eval(a.e, scope);
        if (v instanceof PArr) v.m.forEach(function (x, k) { if (typeof k === 'string') { named = named || {}; named[k] = x; } else out.push(x); });
        continue;
      }
      if (a.name) { named = named || {}; named[a.name] = this.eval(a.e, scope); continue; }
      var idx = out.length;
      var wantRef = (fnDef && fnDef.params[idx] && (fnDef.params[idx].ref || (fnDef.params[idx].variadic && fnDef.params[idx].ref))) || (refs && refs.indexOf(idx) >= 0);
      if (wantRef && (a.e.t === 'var' || a.e.t === 'idx' || a.e.t === 'prop' || a.e.t === 'sprop')) out.push(this.refBox(a.e, scope));
      else out.push(this.eval(a.e, scope));
    }
    if (named && builtinName) { for (var nk in named) out.push(named[nk]); named = null; }
    return { args: out, named: named };
  };

  // Gives a Box-like reference for an lvalue, so changes go back to where it came from.
  IP.refBox = function (node, scope) {
    if (node.t === 'var') {
      var b = scope.vars[node.name];
      if (!b) b = scope.vars[node.name] = new Box(null);
      return b;
    }
    var self = this;
    var getRef = this.lref(node, scope);
    var cur = getRef.get(true);
    if (cur instanceof Box) return cur;
    var box = new Box(cur === undefined ? null : cur);
    // A proxy box that writes back.
    var proxy = { get v() { return getRef.get(true); }, set v(x) { getRef.set(x); } };
    Object.setPrototypeOf(proxy, Box.prototype);
    if (cur === undefined) getRef.set(null);
    return proxy;
  };

  // lref returns {get(quiet), set(v)} for an assignable expression.
  IP.lref = function (node, scope) {
    var self = this, line = node.line;
    switch (node.t) {
      case 'var': {
        return {
          get: function (quiet) {
            var b = scope.vars[node.name];
            if (!b) { if (!quiet) self.warn('Undefined variable $' + node.name, line); return undefined; }
            return b.v;
          },
          set: function (v) {
            if (node.name === 'this') throw self.error('Error', 'Cannot re-assign $this', line);
            var b = scope.vars[node.name]; if (b) b.v = v; else scope.vars[node.name] = new Box(v);
          }
        };
      }
      case 'varvar': {
        var nm = this.toStr(this.eval(node.e, scope));
        return this.lref({ t: 'var', name: nm, line: line }, scope);
      }
      case 'idx': {
        var cont = this.lref(node.o, scope);
        var key = node.i ? this.eval(node.i, scope) : undefined;
        var ensure = function () {
          var a = cont.get(true);
          if (a === undefined || a === null) { a = new PArr(); cont.set(a); }
          else if (a === false) { a = new PArr(); cont.set(a); }
          return a;
        };
        return {
          get: function (quiet) {
            var a = cont.get(quiet);
            if (a instanceof PArr) {
              if (key === undefined) throw self.error('Error', 'Cannot use [] for reading', line);
              var v = a.get(key);
              if (v === undefined && !a.has(key) && !quiet) self.warn('Undefined array key ' + (typeof a.normKey(key) === 'string' ? '"' + key + '"' : a.normKey(key)), line);
              return v;
            }
            if (typeof a === 'string') {
              if (key === undefined) throw self.error('Error', 'Cannot use [] for reading', line);
              var i = self.toInt(key); if (i < 0) i += a.length;
              if (i >= a.length || i < 0) { if (!quiet) self.warn('Uninitialized string offset ' + self.toInt(key), line); return quiet ? undefined : ''; }
              return a[i];
            }
            if (a instanceof PObj && self.findMethod(a.cls, 'offsetget')) return self.methodCall(a, 'offsetGet', [key === undefined ? null : key], line);
            if (a === null || a === undefined) return quiet ? undefined : null;
            if (!quiet) self.warn('Trying to access array offset on value of type ' + self.typeName(a), line);
            return quiet ? undefined : null;
          },
          set: function (v) {
            var a = cont.get(true);
            if (typeof a === 'string' && a !== '') {
              var i = self.toInt(key); var s = a; while (s.length < i) s += ' ';
              cont.set(s.slice(0, i) + self.toStr(v).charAt(0) + s.slice(i + 1)); return;
            }
            if (a instanceof PObj && self.findMethod(a.cls, 'offsetset')) { self.methodCall(a, 'offsetSet', [key === undefined ? null : key, v], line); return; }
            if (a !== undefined && a !== null && a !== false && a !== '' && !(a instanceof PArr)) throw self.error('Error', 'Cannot use a scalar value as an array', line);
            a = ensure();
            a.set(key, v);
          },
          del: function () { var a = cont.get(true); if (a instanceof PArr) a.del(key); }
        };
      }
      case 'prop': {
        var oref = node.o;
        var name = typeof node.name === 'string' ? node.name : this.toStr(this.eval(node.name, scope));
        var getObj = function (quiet) { return self.eval(oref, scope, quiet); };
        return {
          get: function (quiet) {
            var o = getObj(quiet);
            if (o === null && node.nullsafe) return null;
            if (!(o instanceof PObj)) { if (!quiet) self.warn('Attempt to read property "' + name + '" on ' + self.typeName(o), line); return quiet ? undefined : null; }
            var decl = self.propVis(o.cls, name);
            if (!self.canSee(decl, scope.cls)) {
              var mg = self.findMethod(o.cls, '__get');
              if (mg) return self.callMethod(o, mg, [name], line);
              if (quiet) return undefined;
              throw self.error('Error', 'Cannot access ' + decl.vis + ' property ' + o.cls.name + '::$' + name, line);
            }
            if (!o.props.has(name)) {
              var mg2 = self.findMethod(o.cls, '__get');
              if (mg2) return self.callMethod(o, mg2, [name], line);
              if (!quiet) self.warn('Undefined property: ' + o.cls.name + '::$' + name, line);
              return undefined;
            }
            return o.props.get(name);
          },
          set: function (v) {
            var o = getObj(true);
            if (!(o instanceof PObj)) throw self.error('Error', 'Attempt to assign property "' + name + '" on ' + self.typeName(o), line);
            var decl = self.propVis(o.cls, name);
            if (!self.canSee(decl, scope.cls)) {
              var ms = self.findMethod(o.cls, '__set');
              if (ms) { self.callMethod(o, ms, [name, v], line); return; }
              throw self.error('Error', 'Cannot modify ' + decl.vis + ' property ' + o.cls.name + '::$' + name, line);
            }
            if (!o.props.has(name)) { var ms2 = self.findMethod(o.cls, '__set'); if (ms2 && !decl) { self.callMethod(o, ms2, [name, v], line); return; } }
            o.props.set(name, v);
          },
          del: function () { var o = getObj(true); if (o instanceof PObj) o.props.delete(name); }
        };
      }
      case 'sprop': {
        var cls = this.resolveCls(node.cls, scope, line), box = null;
        for (var k = cls; k; k = k.parent) if (k.statics[node.name]) { box = k.statics[node.name]; break; }
        if (!box) throw this.error('Error', 'Access to undeclared static property ' + cls.name + '::$' + node.name, line);
        var decl = this.propVis(cls, node.name);
        if (!this.canSee(decl, scope.cls)) throw this.error('Error', 'Cannot access ' + decl.vis + ' property ' + cls.name + '::$' + node.name, line);
        return { get: function () { return box.v; }, set: function (v) { box.v = v; } };
      }
      case 'call': case 'mcall': case 'scall': {
        var val = this.eval(node, scope);
        return { get: function () { return val; }, set: function () { throw self.error('Error', 'Can\'t use function return value in write context', line); } };
      }
    }
    var v0 = this.eval(node, scope);
    return { get: function () { return v0; }, set: function () { throw self.error('Error', 'Cannot assign to this expression', line); } };
  };

  IP.destructure = function (pattern, val, scope, line) {
    var self = this, pos = 0;
    pattern.items.forEach(function (it) {
      if (!it) { pos++; return; }
      var key = it.k ? self.eval(it.k, scope) : pos++;
      var v = val instanceof PArr ? val.get(key) : null;
      if (val instanceof PArr && v === undefined) { self.warn('Undefined array key ' + (typeof key === 'string' ? '"' + key + '"' : key), line); v = null; }
      if (it.v.t === 'arr') self.destructure(it.v, v, scope, line);
      else self.lref(it.v, scope).set(self.copyVal(v));
    });
  };

  /* Statements */
  IP.execList = function (list, scope) { for (var i = 0; i < list.length; i++) this.exec(list[i], scope); };
  IP.hoist = function (list) {
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s.t === 'func') this.declareFunc(s);
      else if (s.t === 'class') this.declareClass(s);
    }
  };
  IP.declareFunc = function (s) {
    var k = s.fn.name.toLowerCase();
    if (this.funcs[k] && this.funcs[k] !== s.fn) throw this.error('Error', 'Cannot redeclare ' + s.fn.name + '()', s.line);
    if (BUILTINS[k]) throw this.error('Error', 'Cannot redeclare ' + s.fn.name + '() (it is already a built-in PHP function)', s.line);
    this.funcs[k] = s.fn;
  };
  IP.loopBody = function (body, scope) {
    try { this.execList(body, scope); }
    catch (e) {
      if (e instanceof BreakSig) { if (e.n > 1) { e.n--; throw e; } return 'break'; }
      if (e instanceof ContSig) { if (e.n > 1) { e.n--; throw e; } return 'cont'; }
      throw e;
    }
    return null;
  };
  IP.exec = function (s, scope) {
    this.line = s.line || this.line;
    switch (s.t) {
      case 'nop': return;
      case 'html': this.out += s.v; return;
      case 'echo': for (var i = 0; i < s.args.length; i++) this.out += this.toStr(this.eval(s.args[i], scope), s.line); return;
      case 'expr': this.eval(s.e, scope); return;
      case 'block': this.execList(s.body, scope); return;
      case 'if':
        if (this.toBool(this.eval(s.c, scope))) this.execList(s.a, scope);
        else if (s.b) this.execList(s.b, scope);
        return;
      case 'while':
        while (this.toBool(this.eval(s.c, scope))) { this.tick(); if (this.loopBody(s.body, scope) === 'break') break; }
        return;
      case 'do':
        do { this.tick(); if (this.loopBody(s.body, scope) === 'break') break; } while (this.toBool(this.eval(s.c, scope)));
        return;
      case 'for': {
        var self = this;
        s.init.forEach(function (e) { self.eval(e, scope); });
        for (;;) {
          this.tick();
          var ok = true;
          for (var c = 0; c < s.cond.length; c++) ok = this.toBool(this.eval(s.cond[c], scope));
          if (!ok) break;
          if (this.loopBody(s.body, scope) === 'break') break;
          s.step.forEach(function (e) { self.eval(e, scope); });
        }
        return;
      }
      case 'foreach': {
        var src;
        if (s.ref) {
          var r = this.lref(s.e, scope); src = r.get(true);
          if (src === undefined || src === null) { src = new PArr(); r.set(src); }
        } else src = this.eval(s.e, scope);
        if (src instanceof PObj && !(src instanceof PClosure)) {
          if (this.findMethod(src.cls, 'getiterator')) src = this.methodCall(src, 'getIterator', [], s.line);
          else { var pa = new PArr(), me = this; src.props.forEach(function (v, k) { if (me.canSee(me.propVis(src.cls, k), scope.cls)) pa.set(k, v); }); src = pa; }
        }
        if (!(src instanceof PArr)) { this.warn('foreach() argument must be of type array|object, ' + this.typeName(src) + ' given', s.line); return; }
        var keys = src.keys(), iter = s.ref ? src : src.copy();
        for (var q = 0; q < keys.length; q++) {
          this.tick();
          var k = keys[q];
          if (!iter.m.has(k)) continue;
          if (s.k) this.lref(s.k, scope).set(k);
          if (s.ref) {
            var b = new Box(iter.m.get(k));
            var owner = iter, kk = k;
            var proxy = { get v() { return owner.m.get(kk); }, set v(x) { owner.m.set(kk, x); } };
            Object.setPrototypeOf(proxy, Box.prototype);
            scope.vars[s.v.name] = proxy;
          } else if (s.v.t === 'arr') this.destructure(s.v, iter.m.get(k), scope, s.line);
          else this.lref(s.v, scope).set(this.copyVal(iter.m.get(k)));
          if (this.loopBody(s.body, scope) === 'break') break;
        }
        if (s.ref) { var last = scope.vars[s.v.name]; if (last) scope.vars[s.v.name] = last; }
        return;
      }
      case 'switch': {
        var v = this.eval(s.e, scope), start = -1;
        for (var ci = 0; ci < s.cases.length; ci++) if (s.cases[ci].test && this.looseEq(v, this.eval(s.cases[ci].test, scope))) { start = ci; break; }
        if (start < 0) for (ci = 0; ci < s.cases.length; ci++) if (!s.cases[ci].test) { start = ci; break; }
        if (start < 0) return;
        try { for (ci = start; ci < s.cases.length; ci++) this.execList(s.cases[ci].body, scope); }
        catch (e) {
          if (e instanceof BreakSig || e instanceof ContSig) { if (e.n > 1) { e.n--; throw e; } return; }
          throw e;
        }
        return;
      }
      case 'break': throw new BreakSig(s.n);
      case 'cont': throw new ContSig(s.n);
      case 'ret': throw new RetSig(s.e ? this.copyVal(this.eval(s.e, scope)) : null);
      case 'func': this.declareFunc(s); return;
      case 'class': {
        var ck = s.name.toLowerCase();
        if (!this.classes[ck]) this.declareClass(s);
        if (this.classes[ck].pending) this.buildClass(s);
        return;
      }
      case 'try': {
        try {
          try { this.execList(s.body, scope); }
          catch (e) {
            if (!(e instanceof PThrow)) throw e;
            var handled = false;
            for (var h = 0; h < s.catches.length && !handled; h++) {
              var cc = s.catches[h];
              for (var ti = 0; ti < cc.types.length; ti++) {
                var tc = this.getClass(cc.types[ti], s.line, true);
                if (tc && this.isSub(e.obj.cls, tc)) {
                  handled = true;
                  if (cc.v) this.lref({ t: 'var', name: cc.v }, scope).set(e.obj);
                  this.execList(cc.body, scope);
                  break;
                }
              }
            }
            if (!handled) throw e;
          }
        } finally { if (s.fin) this.execList(s.fin, scope); }
        return;
      }
      case 'throw': this.doThrow(this.eval(s.e, scope), s.line); return;
      case 'global': {
        var g = this.globals;
        s.names.forEach(function (n) { if (!g.vars[n]) g.vars[n] = new Box(null); scope.vars[n] = g.vars[n]; });
        return;
      }
      case 'static': {
        var holder = scope.fn || s, store = holder._statics || (holder._statics = {});
        for (var si = 0; si < s.vars.length; si++) {
          var sv = s.vars[si];
          if (!store[sv.name]) store[sv.name] = new Box(sv.init ? this.eval(sv.init, scope) : null);
          scope.vars[sv.name] = store[sv.name];
        }
        return;
      }
      case 'unset':
        for (var ui = 0; ui < s.args.length; ui++) {
          var a = s.args[ui];
          if (a.t === 'var') delete scope.vars[a.name];
          else { var lr = this.lref(a, scope); if (lr.del) lr.del(); }
        }
        return;
      case 'const':
        for (var k2 = 0; k2 < s.list.length; k2++) this.consts[s.list[k2].name] = this.eval(s.list[k2].e, scope);
        return;
    }
    throw new PErr('internal: unknown statement ' + s.t, s.line);
  };
  IP.doThrow = function (v, line) {
    if (!(v instanceof PObj) || !this.isSub(v.cls, this.getClass('Throwable'))) throw this.error('Error', 'Can only throw objects', line);
    throw new PThrow(v);
  };

  /* Expressions */
  IP.eval = function (n, scope, quiet) {
    switch (n.t) {
      case 'num': return n.v;
      case 'str': return n.v;
      case 'lit': return n.v;
      case 'istr': {
        var s = '';
        for (var i = 0; i < n.parts.length; i++) { var p = n.parts[i]; s += typeof p === 'string' ? p : this.toStr(this.eval(p, scope), n.line); }
        return s;
      }
      case 'var': {
        var b = scope.vars[n.name];
        if (!b) {
          if (n.name === 'this') throw this.error('Error', 'Using $this when not in object context', n.line);
          if (n.name === 'GLOBALS') { var ga = new PArr(); for (var gk in this.globals.vars) ga.set(gk, this.globals.vars[gk].v); return ga; }
          if (!quiet) this.warn('Undefined variable $' + n.name, n.line);
          return quiet ? undefined : null;
        }
        return b.v;
      }
      case 'varvar': return this.lref(n, scope).get(quiet);
      case 'idx': case 'prop': {
        if (n.t === 'prop' && n.nullsafe) { var ob = this.eval(n.o, scope, quiet); if (ob === null || ob === undefined) return null; }
        var v = this.lref(n, scope).get(quiet);
        return v === undefined && !quiet ? null : v;
      }
      case 'sprop': return this.lref(n, scope).get();
      case 'arr': {
        var a = new PArr();
        for (var j = 0; j < n.items.length; j++) {
          var it = n.items[j];
          if (!it) continue;
          if (it.spread) {
            var sv = this.eval(it.v, scope);
            if (sv instanceof PArr) sv.m.forEach(function (x, k) { if (typeof k === 'number') a.push(x); else a.set(k, x); });
            continue;
          }
          var val = this.copyVal(this.eval(it.v, scope));
          if (it.k) {
            var key = this.eval(it.k, scope);
            if (key instanceof PArr || key instanceof PObj) throw this.error('TypeError', 'Illegal offset type', n.line);
            a.set(key, val);
          } else a.push(val);
        }
        return a;
      }
      case 'const': return this.constant(n.name, n.line);
      case 'cconst': {
        var cls = this.resolveCls(n.cls, scope, n.line);
        for (var k = cls; k; k = k.parent) if (n.name in k.consts) return k.consts[n.name];
        var ifs = []; (function walk(c) { for (; c; c = c.parent) c.ifaces.forEach(function (x) { ifs.push(x); walk(x); }); })(cls);
        for (var q = 0; q < ifs.length; q++) if (n.name in ifs[q].consts) return ifs[q].consts[n.name];
        throw this.error('Error', 'Undefined constant ' + cls.name + '::' + n.name, n.line);
      }
      case 'clsname': return this.resolveCls(n.cls, scope, n.line).name;
      case 'clsref': return n.name;
      case 'assign': return this.assign(n, scope);
      case 'refassign': {
        var rb = this.refBox(n.r, scope);
        if (n.l.t === 'var') scope.vars[n.l.name] = rb;
        else this.lref(n.l, scope).set(rb.v);
        return rb.v;
      }
      case 'bin': return this.binop(n.op, this.eval(n.l, scope), this.eval(n.r, scope), n.line);
      case 'and': return this.toBool(this.eval(n.l, scope)) && this.toBool(this.eval(n.r, scope));
      case 'or': return this.toBool(this.eval(n.l, scope)) || this.toBool(this.eval(n.r, scope));
      case 'xor': return this.toBool(this.eval(n.l, scope)) !== this.toBool(this.eval(n.r, scope));
      case 'not': return !this.toBool(this.eval(n.e, scope));
      case 'neg': { var nv = this.eval(n.e, scope); return nv instanceof PArr ? this.binop('*', nv, -1, n.line) : -this.toNum(nv, n.line, '*'); }
      case 'pos': return this.toNum(this.eval(n.e, scope), n.line, '*');
      case 'bnot': return ~this.toInt(this.eval(n.e, scope));
      case 'silence': { this.silence++; try { return this.eval(n.e, scope, true); } finally { this.silence--; } }
      case 'pre': case 'post': {
        var r = this.lref(n.e, scope), old = r.get(), nw;
        if (old === null || old === undefined) nw = n.op === '++' ? 1 : null;
        else if (typeof old === 'string' && !isNumStr(old)) nw = n.op === '++' ? strInc(old) : old;
        else nw = this.toNum(old, n.line) + (n.op === '++' ? 1 : -1);
        r.set(nw);
        return n.t === 'pre' ? nw : (old === undefined ? null : old);
      }
      case 'tern': {
        var c = this.eval(n.c, scope);
        if (n.a === null) return this.toBool(c) ? c : this.eval(n.b, scope);
        return this.toBool(c) ? this.eval(n.a, scope) : this.eval(n.b, scope);
      }
      case 'coal': {
        var l = this.evalQuiet(n.l, scope);
        return l !== null && l !== undefined ? l : this.eval(n.r, scope);
      }
      case 'cast': return this.cast(n.type, this.eval(n.e, scope), n.line);
      case 'isset':
        for (var ii = 0; ii < n.args.length; ii++) { var iv = this.evalQuiet(n.args[ii], scope); if (iv === null || iv === undefined) return false; }
        return true;
      case 'empty': return !this.toBool(this.evalQuiet(n.e, scope));
      case 'print': this.out += this.toStr(this.eval(n.e, scope), n.line); return 1;
      case 'exit': {
        if (n.e) { var ev = this.eval(n.e, scope); if (typeof ev === 'string') this.out += ev; }
        throw new ExitSig();
      }
      case 'throwx': this.doThrow(this.eval(n.e, scope), n.line); return null;
      case 'inst': {
        var iv2 = this.eval(n.e, scope);
        if (!(iv2 instanceof PObj)) return false;
        var cn = n.cls.t === 'str' ? n.cls.v : this.eval(n.cls, scope);
        var target = cn instanceof PObj ? cn.cls : this.resolveClsName(this.toStr(cn), scope);
        if (iv2 instanceof PClosure) return !!target && target.name === 'Closure';
        return !!target && this.isSub(iv2.cls, target);
      }
      case 'clone': {
        var co = this.eval(n.e, scope);
        if (!(co instanceof PObj)) throw this.error('Error', '__clone method called on non-object', n.line);
        var cp = new PObj(co.cls), me = this;
        co.props.forEach(function (v, k) { cp.props.set(k, me.copyVal(v)); });
        var cm = this.findMethod(co.cls, '__clone'); if (cm) this.callMethod(cp, cm, [], n.line);
        return cp;
      }
      case 'new': {
        var ncls;
        if (n.cls.t === 'str') {
          var w = n.cls.v.toLowerCase();
          ncls = w === 'self' || w === 'static' || w === 'parent' ? this.resolveCls({ t: 'clsref', name: n.cls.v }, scope, n.line) : this.getClass(n.cls.v, n.line);
        } else { var cv = this.eval(n.cls, scope); ncls = cv instanceof PObj ? cv.cls : this.getClass(this.toStr(cv), n.line); }
        var ctor = this.findMethod(ncls, '__construct');
        var ea = this.evalArgs(n.args, scope, ctor && ctor.fn);
        if (ctor && ctor.vis !== 'public' && !this.canSee({ vis: ctor.vis, cls: ctor.cls }, scope.cls)) throw this.error('Error', 'Call to ' + ctor.vis + ' ' + ncls.name + '::__construct() from ' + (scope.cls ? 'scope ' + scope.cls.name : 'global scope'), n.line);
        return this.instantiate(ncls, ea.args, n.line, ea.named);
      }
      case 'call': {
        if (typeof n.f === 'string') {
          var ln = n.f.toLowerCase(), uf = this.funcs[ln];
          if (n.args.fcc) { var fname = n.f; var me2 = this; return new PClosure({ native: function (args) { return me2.callNamed(fname, args, n.line); } }); }
          var ea2 = this.evalArgs(n.args, scope, uf, uf ? null : ln);
          if (ln === 'compact') return this.compact(ea2.args, scope);
          if (ln === 'extract') { var ex = ea2.args[0]; if (ex instanceof PArr) ex.m.forEach(function (v, k) { if (typeof k === 'string') scope.vars[k] = new Box(v); }); return ex ? ex.size : 0; }
          if (ln === 'get_defined_vars') { var dv = new PArr(); for (var vk in scope.vars) dv.set(vk, scope.vars[vk].v); return dv; }
          if (ln === 'func_get_args') { var fa = new PArr(); if (scope.fn) scope.fn.params.forEach(function (p) { fa.push(scope.vars[p.name] ? scope.vars[p.name].v : null); }); return fa; }
          if (ln === 'get_class' && !ea2.args.length && scope.cls) return scope.cls.name;
          if (ln === 'get_called_class') return scope.staticCls ? scope.staticCls.name : false;
          return this.callNamed(n.f, ea2.args, n.line, ea2.named);
        }
        var fv = this.eval(n.f, scope);
        var def = fv instanceof PClosure ? fv.fn : typeof fv === 'string' ? this.funcs[fv.toLowerCase()] : null;
        var ea3 = this.evalArgs(n.args, scope, def, typeof fv === 'string' && !def ? fv.toLowerCase() : null);
        if (fv instanceof PClosure) return this.callClosure(fv, ea3.args, n.line, ea3.named);
        if (typeof fv === 'string' && fv.indexOf('::') < 0) return this.callNamed(fv, ea3.args, n.line, ea3.named);
        return this.callValue(fv, ea3.args, n.line);
      }
      case 'mcall': {
        var o = this.eval(n.o, scope);
        if ((o === null || o === undefined) && n.nullsafe) return null;
        var mname = typeof n.name === 'string' ? n.name : this.toStr(this.eval(n.name, scope));
        var md = o instanceof PObj ? this.findMethod(o.cls, mname.toLowerCase()) : null;
        if (n.args.fcc) { var me3 = this; return new PClosure({ native: function (args) { return me3.methodCall(o, mname, args, n.line); } }); }
        var ea4 = this.evalArgs(n.args, scope, md && md.fn);
        return this.methodCall(o, mname, ea4.args, n.line, ea4.named, scope);
      }
      case 'scall': {
        var sc = this.resolveCls(n.cls, scope, n.line);
        var smd = this.findMethod(sc, n.name.toLowerCase());
        var ea5 = this.evalArgs(n.args, scope, smd && smd.fn);
        var fwd = n.cls.t === 'clsref' && /^(parent|self|static)$/i.test(n.cls.name);
        var keep = scope.thisObj && (fwd || this.isSub(scope.thisObj.cls, sc)) ? scope.thisObj : null;
        return this.staticCall(sc, n.name, ea5.args, n.line, scope, ea5.named, keep, fwd);
      }
      case 'closure': {
        var fn = n.fn, bound = {}, byRef = {};
        for (var u = 0; u < fn.uses.length; u++) {
          var us = fn.uses[u];
          if (us.ref) { if (!scope.vars[us.name]) scope.vars[us.name] = new Box(null); bound[us.name] = scope.vars[us.name]; byRef[us.name] = true; }
          else { var ub = scope.vars[us.name]; if (!ub) this.warn('Undefined variable $' + us.name, n.line); bound[us.name] = new Box(ub ? this.copyVal(ub.v) : null); }
        }
        return new PClosure({ fn: fn, bound: bound, byRef: byRef, thisObj: scope.thisObj, cls: scope.cls, staticCls: scope.staticCls });
      }
      case 'arrow': {
        var bound2 = {};
        for (var vk2 in scope.vars) if (vk2 !== 'this') bound2[vk2] = new Box(scope.vars[vk2].v);
        return new PClosure({ fn: n.fn, bound: bound2, thisObj: scope.thisObj, cls: scope.cls, staticCls: scope.staticCls });
      }
      case 'match': {
        var mv = this.eval(n.e, scope);
        for (var ai = 0; ai < n.arms.length; ai++) {
          var arm = n.arms[ai];
          if (!arm.conds) continue;
          for (var ci = 0; ci < arm.conds.length; ci++) if (this.strictEq(mv, this.eval(arm.conds[ci], scope))) return this.eval(arm.e, scope);
        }
        for (ai = 0; ai < n.arms.length; ai++) if (!n.arms[ai].conds) return this.eval(n.arms[ai].e, scope);
        throw this.error('UnhandledMatchError', 'Unhandled match case ' + this.exportVal(mv), n.line);
      }
    }
    throw new PErr('internal: unknown expression ' + n.t, n.line);
  };
  IP.resolveClsName = function (name, scope) {
    var w = name.toLowerCase();
    if (w === 'self') return scope.cls; if (w === 'static') return scope.staticCls; if (w === 'parent') return scope.cls && scope.cls.parent;
    return this.getClass(name, 0, true);
  };
  IP.evalQuiet = function (n, scope) {
    if (n.t === 'var') { var b = scope.vars[n.name]; return b ? b.v : undefined; }
    if (n.t === 'idx' || n.t === 'prop') {
      var base = this.evalQuiet(n.o, scope);
      if (base === null || base === undefined) return undefined;
      if (n.t === 'prop' && base instanceof PObj) {
        var name = typeof n.name === 'string' ? n.name : this.toStr(this.eval(n.name, scope));
        if (!this.canSee(this.propVis(base.cls, name), scope.cls)) {
          var iss = this.findMethod(base.cls, '__isset');
          if (iss && this.toBool(this.callMethod(base, iss, [name], n.line))) { var g = this.findMethod(base.cls, '__get'); return g ? this.callMethod(base, g, [name], n.line) : true; }
          return undefined;
        }
        if (!base.props.has(name)) {
          var iss2 = this.findMethod(base.cls, '__isset');
          if (iss2 && this.toBool(this.callMethod(base, iss2, [name], n.line))) { var g2 = this.findMethod(base.cls, '__get'); return g2 ? this.callMethod(base, g2, [name], n.line) : true; }
          return undefined;
        }
        return base.props.get(name);
      }
      if (n.t === 'idx') {
        if (!n.i) return undefined;
        var k = this.eval(n.i, scope);
        if (base instanceof PArr) return base.get(k);
        if (typeof base === 'string') { var i = this.toInt(k); if (i < 0) i += base.length; return i >= 0 && i < base.length ? base[i] : undefined; }
        if (base instanceof PObj && this.findMethod(base.cls, 'offsetexists')) return this.toBool(this.methodCall(base, 'offsetExists', [k], n.line)) ? this.methodCall(base, 'offsetGet', [k], n.line) : undefined;
      }
      return undefined;
    }
    if (n.t === 'sprop') { try { return this.lref(n, scope).get(); } catch (e) { return undefined; } }
    if (n.t === 'cconst') { try { return this.eval(n, scope); } catch (e) { return undefined; } }
    this.silence++;
    try { return this.eval(n, scope, true); } finally { this.silence--; }
  };
  IP.assign = function (n, scope) {
    var self = this;
    if (n.l.t === 'arr' && n.op === '=') {
      var val = this.eval(n.r, scope);
      this.destructure(n.l, val, scope, n.line);
      return val;
    }
    var r = this.lref(n.l, scope);
    if (n.op === '=') {
      var v = this.copyVal(this.eval(n.r, scope));
      r.set(v);
      return v;
    }
    if (n.op === '??=') {
      var cur = this.evalQuiet(n.l, scope);
      if (cur !== null && cur !== undefined) return cur;
      var v2 = this.copyVal(this.eval(n.r, scope)); r.set(v2); return v2;
    }
    var old = r.get();
    if (old === undefined) old = null;
    var res = this.binop(n.op.slice(0, -1), old, this.eval(n.r, scope), n.line);
    r.set(res);
    return res;
  };
  IP.binop = function (op, a, b, line) {
    switch (op) {
      case '.': return this.toStr(a, line) + this.toStr(b, line);
      case '+':
        if (a instanceof PArr && b instanceof PArr) { var u = a.copy(); b.m.forEach(function (v, k) { if (!u.m.has(k)) u.set(k, v); }); return u; }
        if (a instanceof PArr || b instanceof PArr) throw this.error('TypeError', 'Unsupported operand types: ' + this.typeName(a) + ' + ' + this.typeName(b), line);
        return this.toNum(a, line, '+') + this.toNum(b, line, '+');
      case '-': this.arrCheck(a, b, op, line); return this.toNum(a, line, '-') - this.toNum(b, line, '-');
      case '*': this.arrCheck(a, b, op, line); return this.toNum(a, line, '*') * this.toNum(b, line, '*');
      case '/': {
        this.arrCheck(a, b, op, line);
        var x = this.toNum(a, line, '/'), y = this.toNum(b, line, '/');
        if (y === 0) throw this.error('DivisionByZeroError', 'Division by zero', line);
        return x / y;
      }
      case '%': {
        this.arrCheck(a, b, op, line);
        var m = this.toInt(this.toNum(a, line, '%')), d = this.toInt(this.toNum(b, line, '%'));
        if (d === 0) throw this.error('DivisionByZeroError', 'Modulo by zero', line);
        var res = m % d; return res === 0 ? 0 : res;
      }
      case '**': this.arrCheck(a, b, op, line); return Math.pow(this.toNum(a, line, '**'), this.toNum(b, line, '**'));
      case '==': return this.looseEq(a, b);
      case '!=': return !this.looseEq(a, b);
      case '===': return this.strictEq(a, b);
      case '!==': return !this.strictEq(a, b);
      case '<': return this.cmp(a, b) < 0;
      case '<=': return this.cmp(a, b) <= 0;
      case '>': return this.cmp(a, b) > 0;
      case '>=': return this.cmp(a, b) >= 0;
      case '<=>': return this.cmp(a, b);
      case '&': return this.toInt(a) & this.toInt(b);
      case '|': return this.toInt(a) | this.toInt(b);
      case '^': return this.toInt(a) ^ this.toInt(b);
      case '<<': return this.toInt(a) << this.toInt(b);
      case '>>': return this.toInt(a) >> this.toInt(b);
      case '??': return a !== null && a !== undefined ? a : b;
    }
    throw new PErr('unknown operator ' + op, line);
  };
  IP.arrCheck = function (a, b, op, line) {
    if (a instanceof PArr || b instanceof PArr || (a instanceof PObj && !(a instanceof PClosure)) || b instanceof PObj)
      throw this.error('TypeError', 'Unsupported operand types: ' + this.typeName(a) + ' ' + op + ' ' + this.typeName(b), line);
  };
  IP.cast = function (type, v, line) {
    switch (type) {
      case 'int': return this.toInt(v);
      case 'float': return this.toFloat(v);
      case 'string': return this.toStr(v, line);
      case 'bool': return this.toBool(v);
      case 'array':
        if (v instanceof PArr) return v;
        if (v === null) return new PArr();
        if (v instanceof PObj) { var a = new PArr(); v.props.forEach(function (x, k) { a.set(k, x); }); return a; }
        return arrOf([v]);
      case 'object': {
        if (v instanceof PObj) return v;
        var o = new PObj(this.getClass('stdClass'));
        if (v instanceof PArr) v.m.forEach(function (x, k) { o.props.set(String(k), x); });
        else if (v !== null) o.props.set('scalar', v);
        return o;
      }
    }
    return v;
  };
  IP.constant = function (name, line) {
    if (name in this.consts) return this.consts[name];
    var u = name.toUpperCase();
    if (u in CONSTS) return CONSTS[u];
    if (name === 'STDIN') return STDIN;
    if (name === 'STDOUT' || name === 'STDERR') return { out: name };
    throw this.error('Error', 'Undefined constant "' + name + '"', line);
  };
  IP.compact = function (names, scope) {
    var a = new PArr(), self = this;
    (function add(list) {
      list.forEach(function (n) {
        if (n instanceof PArr) add(n.vals());
        else { var b = scope.vars[self.toStr(n)]; if (b) a.set(self.toStr(n), b.v); else self.warn('compact(): Undefined variable $' + n); }
      });
    })(names);
    return a;
  };
  function strInc(s) {
    if (s === '') return '1';
    var chars = s.split(''), i = chars.length - 1;
    for (; i >= 0; i--) {
      var c = chars[i];
      if (c === 'z') { chars[i] = 'a'; continue; }
      if (c === 'Z') { chars[i] = 'A'; continue; }
      if (c === '9') { chars[i] = '0'; continue; }
      if (/[a-yA-Y0-8]/.test(c)) { chars[i] = String.fromCharCode(c.charCodeAt(0) + 1); return chars.join(''); }
      return chars.join('');
    }
    var f = s[0];
    return (/[a-z]/.test(f) ? 'a' : /[A-Z]/.test(f) ? 'A' : '1') + chars.join('');
  }

  /* ---------- print_r / var_dump / json ---------- */
  IP.printR = function (v, ind) {
    ind = ind || '';
    if (v instanceof PArr || (v instanceof PObj && !(v instanceof PClosure))) {
      var isArr = v instanceof PArr, s = (isArr ? 'Array' : v.cls.name + ' Object') + '\n' + ind + '(\n';
      var self = this;
      var ent = isArr ? v.entries() : Array.from(v.props.entries());
      ent.forEach(function (e) {
        var label = e[0];
        if (!isArr) { var d = self.propVis(v.cls, e[0]); if (d && d.vis !== 'public') label += ':' + (d.vis === 'private' ? d.cls.name + ':' : '') + d.vis; }
        s += ind + '    [' + label + '] => ' + self.printR(e[1], ind + '        ') + '\n';
      });
      return s + ind + ')\n';
    }
    if (v instanceof PClosure) return 'Closure Object\n' + ind + '(\n' + ind + ')\n';
    return this.toStr(v);
  };
  IP.varDump = function (v, ind) {
    ind = ind || '';
    if (v === null || v === undefined) return ind + 'NULL\n';
    if (typeof v === 'boolean') return ind + 'bool(' + v + ')\n';
    if (typeof v === 'number') return ind + (Number.isInteger(v) && Math.abs(v) < 9.3e18 ? 'int(' + v + ')' : 'float(' + reprFloat(v) + ')') + '\n';
    if (typeof v === 'string') return ind + 'string(' + utf8len(v) + ') "' + v + '"\n';
    var self = this;
    if (v instanceof PArr) {
      var s = ind + 'array(' + v.size + ') {\n';
      v.m.forEach(function (x, k) { s += ind + '  [' + (typeof k === 'string' ? '"' + k + '"' : k) + ']=>\n' + self.varDump(x, ind + '  '); });
      return s + ind + '}\n';
    }
    if (v instanceof PClosure) return ind + 'object(Closure)#' + v.id + ' (0) {\n' + ind + '}\n';
    if (v instanceof PObj) {
      var s2 = ind + 'object(' + v.cls.name + ')#' + v.id + ' (' + v.props.size + ') {\n';
      v.props.forEach(function (x, k) {
        var d = self.propVis(v.cls, k), tag = d && d.vis !== 'public' ? ':' + (d.vis === 'private' ? '"' + d.cls.name + '":' : '') + d.vis : '';
        s2 += ind + '  ["' + k + '"' + tag + ']=>\n' + self.varDump(x, ind + '  ');
      });
      return s2 + ind + '}\n';
    }
    return ind + 'resource(1) of type (stream)\n';
  };
  IP.exportVal = function (v) {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : reprFloat(v);
    if (typeof v === 'string') return "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
    if (v instanceof PArr) return 'of type array';
    return 'of type ' + this.typeName(v);
  };
  IP.varExport = function (v, ind) {
    ind = ind || '';
    var self = this;
    if (v instanceof PArr) {
      var s = 'array (\n';
      v.m.forEach(function (x, k) { s += ind + '  ' + (typeof k === 'string' ? self.exportVal(k) : k) + ' => ' + (x instanceof PArr ? '\n' + ind + '  ' : '') + self.varExport(x, ind + '  ') + ',\n'; });
      return s + ind + ')';
    }
    if (v instanceof PObj) {
      var s2 = '\\' + v.cls.name + '::__set_state(array(\n';
      v.props.forEach(function (x, k) { s2 += ind + '   ' + self.exportVal(k) + ' => ' + self.varExport(x, ind + '  ') + ',\n'; });
      return s2 + ind + '))';
    }
    if (typeof v === 'number' && !Number.isInteger(v)) return reprFloat(v);
    if (typeof v === 'number' && Number.isInteger(v)) return String(v);
    return this.exportVal(v);
  };
  function utf8len(s) { var n = 0; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); n += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c < 0xdc00) ? (i++, 4) : 3; } return n; }
  IP.jsonEnc = function (v, pretty, ind, flags) {
    ind = ind || '';
    var self = this, nl = pretty ? '\n' : '', sp = pretty ? ' ' : '', in2 = pretty ? ind + '    ' : '';
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return String(v);
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : (isFinite(v) ? reprFloat(v).replace('E', 'e') : '0');
    if (typeof v === 'string') {
      var s = JSON.stringify(v);
      if (!(flags & 64)) s = s.replace(/\//g, '\\/');
      if (!(flags & 256)) s = s.replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
      return s;
    }
    if (v instanceof PArr) {
      if (!v.size) return '[]';
      if (v.isList()) return '[' + nl + v.vals().map(function (x) { return in2 + self.jsonEnc(x, pretty, in2, flags); }).join(',' + nl) + nl + ind + ']';
      return '{' + nl + v.entries().map(function (e) { return in2 + JSON.stringify(String(e[0])) + ':' + sp + self.jsonEnc(e[1], pretty, in2, flags); }).join(',' + nl) + nl + ind + '}';
    }
    if (v instanceof PObj && this.findMethod(v.cls, 'jsonserialize')) return this.jsonEnc(this.methodCall(v, 'jsonSerialize', [], this.line), pretty, ind, flags);
    if (v instanceof PObj) {
      var ent = [];
      v.props.forEach(function (x, k) { if (self.canSee(self.propVis(v.cls, k), null)) ent.push([k, x]); });
      if (!ent.length) return '{}';
      return '{' + nl + ent.map(function (e) { return in2 + JSON.stringify(e[0]) + ':' + sp + self.jsonEnc(e[1], pretty, in2, flags); }).join(',' + nl) + nl + ind + '}';
    }
    return 'null';
  };
  IP.fromJS = function (x, assoc) {
    var self = this;
    if (Array.isArray(x)) return arrOf(x.map(function (y) { return self.fromJS(y, assoc); }));
    if (x && typeof x === 'object') {
      if (assoc) { var a = new PArr(); Object.keys(x).forEach(function (k) { a.set(k, self.fromJS(x[k], assoc)); }); return a; }
      var o = new PObj(this.getClass('stdClass'));
      Object.keys(x).forEach(function (k) { o.props.set(k, self.fromJS(x[k], assoc)); });
      return o;
    }
    return x;
  };

  /* ---------- sprintf ---------- */
  IP.sprintf = function (f, args, line) {
    var self = this, ai = 0;
    f = this.toStr(f);
    return f.replace(/%(?:(\d+)\$)?((?:[-+ 0]|'.)*)(\d*)(?:\.(\d+))?([bcdeEfFgGosuxX%])/g, function (m, argn, flags, width, prec, conv) {
      if (conv === '%') return '%';
      var idx = argn ? +argn - 1 : ai++;
      if (idx >= args.length) throw self.error('ArgumentCountError', (args.length + 1) + ' arguments are required, ' + (args.length) + ' given', line);
      var v = args[idx], left = false, plus = false, pad = ' ';
      for (var k = 0; k < flags.length; k++) {
        var c = flags[k];
        if (c === '-') left = true; else if (c === '+') plus = true; else if (c === '0') pad = '0'; else if (c === "'") pad = flags[++k];
      }
      var s, sign = '', w = +width || 0, p = prec === undefined ? null : +prec;
      switch (conv) {
        case 'd': case 'u': { var n = self.toInt(v); sign = n < 0 ? '-' : plus ? '+' : ''; s = String(Math.abs(n)); break; }
        case 'f': case 'F': { var x = self.toFloat(v); sign = x < 0 ? '-' : plus ? '+' : ''; s = phpRound(Math.abs(x), p === null ? 6 : p).toFixed(p === null ? 6 : p); break; }
        case 'e': case 'E': { var y = self.toFloat(v); sign = y < 0 ? '-' : plus ? '+' : ''; s = Math.abs(y).toExponential(p === null ? 6 : p); if (conv === 'E') s = s.toUpperCase(); break; }
        case 'g': case 'G': { var z = self.toFloat(v); sign = z < 0 ? '-' : plus ? '+' : ''; s = String(Number(Math.abs(z).toPrecision(p || 6))); break; }
        case 's': { s = self.toStr(v, line); if (p !== null) s = s.slice(0, p); break; }
        case 'x': s = (self.toInt(v) >>> 0).toString(16); break;
        case 'X': s = (self.toInt(v) >>> 0).toString(16).toUpperCase(); break;
        case 'o': s = (self.toInt(v) >>> 0).toString(8); break;
        case 'b': s = (self.toInt(v) >>> 0).toString(2); break;
        case 'c': return String.fromCharCode(self.toInt(v));
      }
      var full = sign + s;
      if (full.length >= w) return full;
      if (left) return full + (pad === '0' ? ' ' : pad).repeat(w - full.length);
      if (pad === '0' && conv !== 's') return sign + '0'.repeat(w - full.length) + s;
      return pad.repeat(w - full.length) + full;
    });
  };

  /* ---------- Built-in classes ---------- */
  function makeBuiltinClasses(I) {
    function mk(name, parent, opts) {
      var c = { name: name, parent: parent ? I.classes[parent.toLowerCase()] : null, ifaces: (opts && opts.ifaces || []).map(function (n) { return I.classes[n.toLowerCase()]; }),
        consts: Object.create(null), props: [], statics: Object.create(null), methods: Object.create(null), vis: Object.create(null), isIface: !!(opts && opts.iface), builtin: true };
      I.classes[name.toLowerCase()] = c;
      return c;
    }
    function nm(c, name, f, isStatic) { c.methods[name.toLowerCase()] = { name: name, native: f, vis: 'public', isStatic: !!isStatic, cls: c }; }
    mk('stdClass');
    mk('Throwable', null, { iface: true });
    mk('Stringable', null, { iface: true });
    mk('Countable', null, { iface: true });
    mk('Traversable', null, { iface: true });
    mk('IteratorAggregate', null, { iface: true, ifaces: ['Traversable'] });
    mk('ArrayAccess', null, { iface: true });
    mk('JsonSerializable', null, { iface: true });
    var cl = mk('Closure');
    ['Exception', 'Error'].forEach(function (base) {
      var c = mk(base, null, { ifaces: ['Throwable', 'Stringable'] });
      c.props = [{ name: 'message', def: { t: 'str', v: '' }, vis: 'protected' }, { name: 'code', def: { t: 'num', v: 0 }, vis: 'protected' }, { name: 'previous', def: null, vis: 'private' }];
      c.vis.message = { vis: 'protected', cls: c }; c.vis.code = { vis: 'protected', cls: c }; c.vis.previous = { vis: 'private', cls: c };
      nm(c, '__construct', function (I, o, a) {
        a = a.map(function (x) { return x instanceof Box ? x.v : x; });
        if (a.length > 0) o.props.set('message', I.toStr(a[0]));
        if (a.length > 1) o.props.set('code', I.toInt(a[1]));
        if (a.length > 2) o.props.set('previous', a[2]);
        return null;
      });
      nm(c, 'getMessage', function (I, o) { return o.props.get('message'); });
      nm(c, 'getCode', function (I, o) { return o.props.get('code'); });
      nm(c, 'getPrevious', function (I, o) { return o.props.get('previous') || null; });
      nm(c, 'getLine', function (I, o) { return o.line || 0; });
      nm(c, 'getFile', function () { return 'main.php'; });
      nm(c, 'getTrace', function () { return new PArr(); });
      nm(c, 'getTraceAsString', function () { return '#0 {main}'; });
      nm(c, '__toString', function (I, o) { return o.cls.name + ': ' + I.toStr(o.props.get('message')) + ' in main.php:' + (o.line || 0) + '\nStack trace:\n#0 {main}'; });
    });
    [['ErrorException', 'Exception'], ['LogicException', 'Exception'], ['RuntimeException', 'Exception'], ['JsonException', 'Exception'],
      ['InvalidArgumentException', 'LogicException'], ['DomainException', 'LogicException'], ['LengthException', 'LogicException'], ['OutOfRangeException', 'LogicException'], ['BadFunctionCallException', 'LogicException'], ['BadMethodCallException', 'BadFunctionCallException'],
      ['OutOfBoundsException', 'RuntimeException'], ['OverflowException', 'RuntimeException'], ['UnderflowException', 'RuntimeException'], ['RangeException', 'RuntimeException'], ['UnexpectedValueException', 'RuntimeException'],
      ['TypeError', 'Error'], ['ValueError', 'Error'], ['ArithmeticError', 'Error'], ['DivisionByZeroError', 'ArithmeticError'], ['ArgumentCountError', 'TypeError'], ['UnhandledMatchError', 'Error']
    ].forEach(function (p) { mk(p[0], p[1]); });
    void cl;
  }

  /* ---------- Built-in functions ---------- */
  var CONSTS = { PHP_EOL: '\n', PHP_INT_MAX: 9007199254740991, PHP_INT_MIN: -9007199254740991, PHP_INT_SIZE: 8, PHP_FLOAT_EPSILON: Number.EPSILON,
    PHP_FLOAT_MAX: Number.MAX_VALUE, PHP_FLOAT_MIN: 2.2250738585072014e-308, PHP_VERSION: '8.3.0', PHP_OS: 'Linux', PHP_OS_FAMILY: 'Linux', M_PI: Math.PI, M_E: Math.E, M_SQRT2: Math.SQRT2, NAN: NaN, INF: Infinity,
    E_ALL: 32767, E_ERROR: 1, E_WARNING: 2, E_NOTICE: 8, SORT_REGULAR: 0, SORT_NUMERIC: 1, SORT_STRING: 2, COUNT_RECURSIVE: 1,
    JSON_PRETTY_PRINT: 128, JSON_UNESCAPED_SLASHES: 64, JSON_UNESCAPED_UNICODE: 256, JSON_THROW_ON_ERROR: 4194304, ARRAY_FILTER_USE_KEY: 2, ARRAY_FILTER_USE_BOTH: 1,
    STR_PAD_RIGHT: 1, STR_PAD_LEFT: 0, STR_PAD_BOTH: 2, PHP_ROUND_HALF_UP: 1, PHP_ROUND_HALF_DOWN: 2, PHP_ROUND_HALF_EVEN: 3, PHP_ROUND_HALF_ODD: 4,
    PREG_SPLIT_NO_EMPTY: 1, LC_ALL: 6, ENT_QUOTES: 3 };
  var REFS = { sort: [0], rsort: [0], usort: [0], uasort: [0], uksort: [0], asort: [0], arsort: [0], ksort: [0], krsort: [0], shuffle: [0],
    array_push: [0], array_pop: [0], array_shift: [0], array_unshift: [0], array_splice: [0], array_walk: [0], preg_match: [2], preg_match_all: [2],
    settype: [0], natsort: [0], natcasesort: [0], end: [0], reset: [0], next: [0], prev: [0], current: [0], key: [0], array_multisort: [0] };

  function A(v) { return v instanceof Box ? v.v : v; }
  function needArr(I, v, fn, n) {
    if (!(v instanceof PArr)) throw I.error('TypeError', fn + '(): Argument #' + (n || 1) + ' ($array) must be of type array, ' + I.typeName(v) + ' given');
    return v;
  }
  function sortBox(I, box, cmp, keepKeys, byKey) {
    var arr = needArr(I, box.v, 'sort');
    var ent = arr.entries();
    ent.sort(function (a, b) { return byKey ? cmp(a[0], b[0]) : cmp(a[1], b[1]); });
    var out = new PArr();
    ent.forEach(function (e) { if (keepKeys) out.set(e[0], e[1]); else out.push(e[1]); });
    box.v = out;
    return true;
  }
  function flagCmp(I, flags) {
    flags = flags || 0;
    if ((flags & 3) === 2) return function (a, b) { a = I.toStr(a); b = I.toStr(b); return a < b ? -1 : a > b ? 1 : 0; };
    if ((flags & 3) === 1) return function (a, b) { return sgn(I.toFloat(a) - I.toFloat(b)); };
    return function (a, b) { return I.cmp(a, b); };
  }
  function userCmp(I, f) { return function (a, b) { return I.toInt(I.callValue(f, [a, b])); }; }
  function pcre(I, pat) {
    pat = I.toStr(pat);
    var d = pat[0], end = { '(': ')', '{': '}', '[': ']', '<': '>' }[d] || d, j = pat.lastIndexOf(end);
    if (j <= 0) throw I.error('ValueError', 'preg: no ending delimiter "' + end + '" found');
    var body = pat.slice(1, j), mods = pat.slice(j + 1), fl = '';
    if (mods.indexOf('i') >= 0) fl += 'i'; if (mods.indexOf('m') >= 0) fl += 'm'; if (mods.indexOf('s') >= 0) fl += 's'; if (mods.indexOf('u') >= 0) fl += 'u';
    if (mods.indexOf('x') >= 0) body = body.replace(/\\#/g, '\u0000').replace(/#.*$/gm, '').replace(/\s+/g, '').replace(/\u0000/g, '\\#');
    body = body.replace(/\(\?<([A-Za-z_]\w*)>/g, '(?<$1>').replace(/\(\?P<([A-Za-z_]\w*)>/g, '(?<$1>').replace(/\\A/g, '^').replace(/\\[zZ]/g, '$').replace(/\[\[:(\w+):\]\]/g, function (m, c) { return { alpha: '[A-Za-z]', digit: '\\d', alnum: '[A-Za-z0-9]', space: '\\s', upper: '[A-Z]', lower: '[a-z]', punct: '[!-\\/:-@\\[-`{-~]' }[c] || m; });
    try { return { body: body, flags: fl }; } catch (e) { throw I.error('ValueError', 'bad regular expression'); }
  }
  function mkRe(I, pat, g) { var p = pcre(I, pat); try { return new RegExp(p.body, p.flags + (g ? 'g' : '')); } catch (e) { I.warn('preg_match(): Compilation failed: ' + e.message); return null; } }
  function matchArr(m) {
    var a = new PArr();
    for (var i = 0; i < m.length; i++) a.set(i, m[i] === undefined ? '' : m[i]);
    if (m.groups) { var b = new PArr(); a.m.forEach(function (v, k) { b.set(k, v); }); var res = new PArr(); res.set(0, a.get(0)); var gi = 1; for (var gname in m.groups) { res.set(gname, m.groups[gname] === undefined ? '' : m.groups[gname]); res.set(gi, a.get(gi)); gi++; } for (; gi < m.length; gi++) res.set(gi, a.get(gi)); return res; }
    return a;
  }
  function phpReplacement(rep) { return rep.replace(/\$\{(\d+)\}/g, '$$$1').replace(/\\(\d)/g, '$$$1'); }
  function dateFmt(f, d) {
    var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], mons = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; }, out = '';
    for (var i = 0; i < f.length; i++) {
      var c = f[i];
      switch (c) {
        case 'Y': out += d.getFullYear(); break; case 'y': out += p2(d.getFullYear() % 100); break;
        case 'm': out += p2(d.getMonth() + 1); break; case 'n': out += d.getMonth() + 1; break;
        case 'd': out += p2(d.getDate()); break; case 'j': out += d.getDate(); break;
        case 'H': out += p2(d.getHours()); break; case 'G': out += d.getHours(); break;
        case 'h': out += p2(d.getHours() % 12 || 12); break; case 'g': out += d.getHours() % 12 || 12; break;
        case 'i': out += p2(d.getMinutes()); break; case 's': out += p2(d.getSeconds()); break;
        case 'A': out += d.getHours() < 12 ? 'AM' : 'PM'; break; case 'a': out += d.getHours() < 12 ? 'am' : 'pm'; break;
        case 'D': out += days[d.getDay()].slice(0, 3); break; case 'l': out += days[d.getDay()]; break;
        case 'N': out += d.getDay() || 7; break; case 'w': out += d.getDay(); break;
        case 'M': out += mons[d.getMonth()].slice(0, 3); break; case 'F': out += mons[d.getMonth()]; break;
        case 't': out += new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); break;
        case 'L': var y = d.getFullYear(); out += (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 1 : 0; break;
        case 'U': out += Math.floor(d.getTime() / 1000); break;
        case '\\': out += f[++i] || ''; break;
        default: out += c;
      }
    }
    return out;
  }

  var BUILTINS = {
    // output
    printf: function (a) { var s = this.sprintf(a[0], a.slice(1)); this.out += s; return s.length; },
    sprintf: function (a, l) { return this.sprintf(a[0], a.slice(1), l); },
    vsprintf: function (a, l) { return this.sprintf(a[0], a[1] instanceof PArr ? a[1].vals() : [], l); },
    vprintf: function (a, l) { var s = this.sprintf(a[0], a[1] instanceof PArr ? a[1].vals() : [], l); this.out += s; return s.length; },
    print_r: function (a) { var s = this.printR(a[0]); if (this.toBool(a[1])) return s; this.out += s; return true; },
    var_dump: function (a) { var self = this; a.forEach(function (v) { self.out += self.varDump(v); }); return null; },
    var_export: function (a) { var s = this.varExport(a[0]); if (this.toBool(a[1])) return s; this.out += s; return null; },
    fwrite: function (a) { var s = this.toStr(a[1]); this.out += s; return s.length; },
    fputs: function (a) { return BUILTINS.fwrite.call(this, a); },
    error_log: function () { return true; },
    flush: function () { return null; }, ob_start: function () { return true; }, ob_end_flush: function () { return true; },
    // input
    readline: function (a) { if (a[0] !== undefined) this.out += this.toStr(a[0]); var l = this.readLine(); return l === null ? false : l; },
    fgets: function (a) { if (a[0] !== STDIN) return false; var l = this.readLine(); return l === null ? false : (this.stdinPos < this.stdinLines.length ? l + '\n' : l); },
    fgetc: function () { return false; },
    feof: function () { return this.stdinPos >= this.stdinLines.length; },
    fopen: function (a) { var p = this.toStr(a[0]); if (p === 'php://stdin') return STDIN; if (p === 'php://stdout' || p === 'php://output') return { out: 1 }; this.warn('fopen(' + p + '): Failed to open stream: there are no files in this learning version'); return false; },
    fclose: function () { return true; },
    file_get_contents: function (a) { var p = this.toStr(a[0]); if (p === 'php://stdin') { var rest = this.stdinLines.slice(this.stdinPos).join('\n'); this.stdinPos = this.stdinLines.length; return rest; } this.warn('file_get_contents(' + p + '): Failed to open stream: No such file or directory'); return false; },
    stream_get_contents: function (a) { if (a[0] === STDIN) return BUILTINS.file_get_contents.call(this, ['php://stdin']); return false; },
    file_put_contents: function (a) { var s = this.toStr(a[1]); return s.length; },
    file_exists: function () { return false; },
    fscanf: function (a) {
      var l = this.readLine(); if (l === null) return false;
      var fmt = this.toStr(a[1]), words = l.trim().split(/\s+/), specs = fmt.match(/%[ds]/g) || [], out = new PArr();
      for (var i = 0; i < specs.length; i++) out.push(words[i] === undefined ? null : specs[i] === '%d' ? this.toInt(words[i]) : words[i]);
      return out;
    },
    // strings
    strlen: function (a) { return utf8len(this.toStr(a[0])); },
    mb_strlen: function (a) { return Array.from(this.toStr(a[0])).length; },
    strtoupper: function (a) { return this.toStr(a[0]).toUpperCase(); },
    strtolower: function (a) { return this.toStr(a[0]).toLowerCase(); },
    mb_strtoupper: function (a) { return this.toStr(a[0]).toUpperCase(); },
    mb_strtolower: function (a) { return this.toStr(a[0]).toLowerCase(); },
    ucfirst: function (a) { var s = this.toStr(a[0]); return s.charAt(0).toUpperCase() + s.slice(1); },
    lcfirst: function (a) { var s = this.toStr(a[0]); return s.charAt(0).toLowerCase() + s.slice(1); },
    ucwords: function (a) { var d = a[1] === undefined ? ' \t\r\n\f\v' : this.toStr(a[1]); var s = this.toStr(a[0]), o = '', up = true; for (var i = 0; i < s.length; i++) { o += up ? s[i].toUpperCase() : s[i]; up = d.indexOf(s[i]) >= 0; } return o; },
    str_repeat: function (a) { var n = this.toInt(a[1]); if (n < 0) throw this.error('ValueError', 'str_repeat(): Argument #2 ($times) must be greater than or equal to 0'); return this.toStr(a[0]).repeat(n); },
    strrev: function (a) { return this.toStr(a[0]).split('').reverse().join(''); },
    trim: function (a) { return phpTrim(this.toStr(a[0]), a[1], 3, this); },
    ltrim: function (a) { return phpTrim(this.toStr(a[0]), a[1], 1, this); },
    rtrim: function (a) { return phpTrim(this.toStr(a[0]), a[1], 2, this); },
    chop: function (a) { return phpTrim(this.toStr(a[0]), a[1], 2, this); },
    str_replace: function (a) { return strReplace(this, a[0], a[1], a[2], false); },
    str_ireplace: function (a) { return strReplace(this, a[0], a[1], a[2], true); },
    substr: function (a) {
      var s = this.toStr(a[0]), st = this.toInt(a[1]), len = a[2] === undefined || a[2] === null ? undefined : this.toInt(a[2]);
      if (st < 0) st = Math.max(0, s.length + st);
      if (st > s.length) return '';
      if (len === undefined) return s.slice(st);
      if (len < 0) return s.slice(st, Math.max(st, s.length + len));
      return s.substr(st, len);
    },
    mb_substr: function (a) { return BUILTINS.substr.call(this, a); },
    substr_count: function (a) { var h = this.toStr(a[0]), n = this.toStr(a[1]); if (!n) throw this.error('ValueError', 'substr_count(): Argument #2 ($needle) cannot be empty'); return h.split(n).length - 1; },
    strpos: function (a) { var i = this.toStr(a[0]).indexOf(this.toStr(a[1]), a[2] ? this.toInt(a[2]) : 0); return i < 0 ? false : i; },
    stripos: function (a) { var i = this.toStr(a[0]).toLowerCase().indexOf(this.toStr(a[1]).toLowerCase(), a[2] ? this.toInt(a[2]) : 0); return i < 0 ? false : i; },
    strrpos: function (a) { var i = this.toStr(a[0]).lastIndexOf(this.toStr(a[1])); return i < 0 ? false : i; },
    mb_strpos: function (a) { return BUILTINS.strpos.call(this, a); },
    strstr: function (a) { var h = this.toStr(a[0]), i = h.indexOf(this.toStr(a[1])); if (i < 0) return false; return this.toBool(a[2]) ? h.slice(0, i) : h.slice(i); },
    strrchr: function (a) { var h = this.toStr(a[0]), i = h.lastIndexOf(this.toStr(a[1]).charAt(0)); return i < 0 ? false : h.slice(i); },
    str_contains: function (a) { return this.toStr(a[0]).indexOf(this.toStr(a[1])) >= 0; },
    str_starts_with: function (a) { return this.toStr(a[0]).startsWith(this.toStr(a[1])); },
    str_ends_with: function (a) { return this.toStr(a[0]).endsWith(this.toStr(a[1])); },
    explode: function (a) {
      var sep = this.toStr(a[0]), s = this.toStr(a[1]), lim = a[2] === undefined ? null : this.toInt(a[2]);
      if (sep === '') throw this.error('ValueError', 'explode(): Argument #1 ($separator) cannot be empty');
      var parts = s.split(sep);
      if (lim !== null) { if (lim > 0 && parts.length > lim) parts = parts.slice(0, lim - 1).concat([parts.slice(lim - 1).join(sep)]); else if (lim < 0) parts = parts.slice(0, lim); else if (lim === 0) parts = [parts.join(sep)]; }
      return arrOf(parts);
    },
    implode: function (a) {
      var sep = a[0], arr = a[1];
      if (sep instanceof PArr) { var t = sep; sep = arr === undefined ? '' : arr; arr = t; }
      var self = this;
      return needArr(this, arr, 'implode', 2).vals().map(function (v) { return self.toStr(v); }).join(this.toStr(sep));
    },
    join: function (a) { return BUILTINS.implode.call(this, a); },
    str_split: function (a) { var s = this.toStr(a[0]), n = a[1] ? this.toInt(a[1]) : 1, o = []; if (n < 1) throw this.error('ValueError', 'str_split(): Argument #2 ($length) must be greater than 0'); for (var i = 0; i < s.length; i += n) o.push(s.substr(i, n)); if (!o.length) o.push(''); return arrOf(o); },
    mb_str_split: function (a) { return arrOf(Array.from(this.toStr(a[0]))); },
    str_pad: function (a) {
      var s = this.toStr(a[0]), len = this.toInt(a[1]), p = a[2] === undefined ? ' ' : this.toStr(a[2]), type = a[3] === undefined ? 1 : this.toInt(a[3]);
      var need = len - s.length; if (need <= 0 || !p) return s;
      var mk = function (n) { var r = ''; while (r.length < n) r += p; return r.slice(0, n); };
      if (type === 0) return mk(need) + s;
      if (type === 2) { var l = Math.floor(need / 2); return mk(l) + s + mk(need - l); }
      return s + mk(need);
    },
    str_word_count: function (a) { var w = this.toStr(a[0]).match(/[A-Za-z'-]+/g) || []; var f = a[1] ? this.toInt(a[1]) : 0; return f ? arrOf(w) : w.length; },
    wordwrap: function (a) {
      var s = this.toStr(a[0]), w = a[1] === undefined ? 75 : this.toInt(a[1]), br = a[2] === undefined ? '\n' : this.toStr(a[2]), cut = this.toBool(a[3]);
      var words = s.split(' '), lines = [], cur = '';
      words.forEach(function (wd) {
        while (cut && wd.length > w) { if (cur) { lines.push(cur); cur = ''; } lines.push(wd.slice(0, w)); wd = wd.slice(w); }
        if (!cur) cur = wd; else if ((cur + ' ' + wd).length <= w) cur += ' ' + wd; else { lines.push(cur); cur = wd; }
      });
      lines.push(cur);
      return lines.join(br);
    },
    nl2br: function (a) { return this.toStr(a[0]).replace(/\r?\n/g, '<br />\n'); },
    htmlspecialchars: function (a) { return this.toStr(a[0]).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'); },
    htmlentities: function (a) { return BUILTINS.htmlspecialchars.call(this, a); },
    strip_tags: function (a) { return this.toStr(a[0]).replace(/<[^>]*>/g, ''); },
    addslashes: function (a) { return this.toStr(a[0]).replace(/([\\'"])/g, '\\$1'); },
    strcmp: function (a) { var x = this.toStr(a[0]), y = this.toStr(a[1]); return x < y ? -1 : x > y ? 1 : 0; },
    strcasecmp: function (a) { var x = this.toStr(a[0]).toLowerCase(), y = this.toStr(a[1]).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; },
    strncmp: function (a) { var n = this.toInt(a[2]), x = this.toStr(a[0]).slice(0, n), y = this.toStr(a[1]).slice(0, n); return x < y ? -1 : x > y ? 1 : 0; },
    strncasecmp: function (a) { var n = this.toInt(a[2]), x = this.toStr(a[0]).slice(0, n).toLowerCase(), y = this.toStr(a[1]).slice(0, n).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; },
    strnatcmp: function (a) { return sgn(this.toStr(a[0]).localeCompare(this.toStr(a[1]), undefined, { numeric: true })); },
    strnatcasecmp: function (a) { return sgn(this.toStr(a[0]).toLowerCase().localeCompare(this.toStr(a[1]).toLowerCase(), undefined, { numeric: true })); },
    similar_text: function (a) { var s1 = this.toStr(a[0]), s2 = this.toStr(a[1]); function sim(x, y) { if (!x || !y) return 0; var max = 0, p1 = 0, p2 = 0; for (var i = 0; i < x.length; i++) for (var j = 0; j < y.length; j++) { var k = 0; while (i + k < x.length && j + k < y.length && x[i + k] === y[j + k]) k++; if (k > max) { max = k; p1 = i; p2 = j; } } return max ? max + sim(x.slice(0, p1), y.slice(0, p2)) + sim(x.slice(p1 + max), y.slice(p2 + max)) : 0; } return sim(s1, s2); },
    levenshtein: function (a) { var s = this.toStr(a[0]), t = this.toStr(a[1]), d = []; for (var i = 0; i <= s.length; i++) { d[i] = [i]; } for (var j = 1; j <= t.length; j++) d[0][j] = j; for (i = 1; i <= s.length; i++) for (j = 1; j <= t.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1)); return d[s.length][t.length]; },
    soundex: function (a) { return this.toStr(a[0]); },
    ord: function (a) { var s = this.toStr(a[0]); return s ? s.charCodeAt(0) : 0; },
    chr: function (a) { return String.fromCharCode(((this.toInt(a[0]) % 256) + 256) % 256); },
    mb_chr: function (a) { return String.fromCodePoint(this.toInt(a[0])); },
    mb_ord: function (a) { return this.toStr(a[0]).codePointAt(0); },
    number_format: function (a) {
      var n = this.toFloat(a[0]), d = a[1] === undefined ? 0 : this.toInt(a[1]), dp = a[2] === undefined ? '.' : this.toStr(a[2]), ts = a[3] === undefined ? ',' : this.toStr(a[3]);
      var r = phpRound(Math.abs(n), d).toFixed(d), parts = r.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ts);
      var s = parts.join(dp);
      return (n < 0 && Number(r) !== 0 ? '-' : '') + s;
    },
    md5: function (a) { return simpleHash(this.toStr(a[0]), 32); },
    sha1: function (a) { return simpleHash(this.toStr(a[0]), 40); },
    crc32: function (a) { var s = this.toStr(a[0]), c, crc = 0xFFFFFFFF; for (var i = 0; i < s.length; i++) { c = (crc ^ s.charCodeAt(i)) & 0xFF; for (var k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xFFFFFFFF) >>> 0; },
    base64_encode: function (a) { try { return btoa(unescape(encodeURIComponent(this.toStr(a[0])))); } catch (e) { return ''; } },
    base64_decode: function (a) { try { return decodeURIComponent(escape(atob(this.toStr(a[0])))); } catch (e) { return false; } },
    bin2hex: function (a) { return Array.from(this.toStr(a[0])).map(function (c) { return ('0' + c.charCodeAt(0).toString(16)).slice(-2); }).join(''); },
    urlencode: function (a) { return encodeURIComponent(this.toStr(a[0])).replace(/%20/g, '+'); },
    uniqid: function () { return Date.now().toString(16); },
    lcg_value: function () { return Math.random(); },
    // regex
    preg_match: function (a) {
      var re = mkRe(this, a[0], false); if (!re) return false;
      var m = re.exec(this.toStr(a[1]));
      if (a[2] instanceof Box) a[2].v = m ? matchArr(m) : new PArr();
      return m ? 1 : 0;
    },
    preg_match_all: function (a) {
      var re = mkRe(this, a[0], true); if (!re) return false;
      var s = this.toStr(a[1]), all = [], m;
      while ((m = re.exec(s))) { all.push(m); if (m[0] === '') re.lastIndex++; }
      if (a[2] instanceof Box) {
        var groups = all.length ? all[0].length : (re.source.match(/\((?!\?)/g) || []).length + 1, res = new PArr();
        for (var g = 0; g < groups; g++) res.set(g, arrOf(all.map(function (x) { return x[g] === undefined ? '' : x[g]; })));
        a[2].v = res;
      }
      return all.length;
    },
    preg_replace: function (a) {
      var self = this, subj = this.toStr(a[2]);
      var pats = a[0] instanceof PArr ? a[0].vals() : [a[0]], reps = a[1] instanceof PArr ? a[1].vals() : null;
      pats.forEach(function (p, i) { var re = mkRe(self, p, true); if (re) subj = subj.replace(re, phpReplacement(self.toStr(reps ? (reps[i] === undefined ? '' : reps[i]) : a[1]))); });
      return subj;
    },
    preg_replace_callback: function (a) {
      var self = this, re = mkRe(this, a[0], true); if (!re) return null;
      return this.toStr(a[2]).replace(re, function () { var m = Array.prototype.slice.call(arguments, 0, -2); if (typeof m[m.length - 1] === 'object') m.pop(); return self.toStr(self.callValue(a[1], [arrOf(m.map(function (x) { return x === undefined ? '' : x; }))])); });
    },
    preg_split: function (a) {
      var re = mkRe(this, a[0], false); if (!re) return false;
      var parts = this.toStr(a[1]).split(re).filter(function (x) { return x !== undefined; });
      if (a[3] && (this.toInt(a[3]) & 1)) parts = parts.filter(function (x) { return x !== ''; });
      return arrOf(parts);
    },
    preg_quote: function (a) { return this.toStr(a[0]).replace(/[.\\+*?[^\]$(){}=!<>|:\-#\/]/g, '\\$&'); },
    preg_grep: function (a) { var re = mkRe(this, a[0], false), self = this, out = new PArr(); a[1].m.forEach(function (v, k) { if (re.test(self.toStr(v))) out.set(k, v); }); return out; },
    // arrays
    count: function (a) {
      if (a[0] instanceof PObj && this.findMethod(a[0].cls, 'count')) return this.methodCall(a[0], 'count', [], this.line);
      if (!(a[0] instanceof PArr)) throw this.error('TypeError', 'count(): Argument #1 ($value) must be of type Countable|array, ' + this.typeName(a[0]) + ' given');
      if (a[1] && this.toInt(a[1]) === 1) { var n = 0; (function c(x) { x.m.forEach(function (v) { n++; if (v instanceof PArr) c(v); }); })(a[0]); return n; }
      return a[0].size;
    },
    sizeof: function (a) { return BUILTINS.count.call(this, a); },
    array_push: function (a) { var b = a[0]; if (!(b.v instanceof PArr)) needArr(this, b.v, 'array_push'); for (var i = 1; i < a.length; i++) b.v.push(this.copyVal(A(a[i]))); return b.v.size; },
    array_pop: function (a) { var arr = needArr(this, a[0].v, 'array_pop'); if (!arr.size) return null; var ks = arr.keys(), k = ks[ks.length - 1], v = arr.get(k); arr.del(k); arr.next = 0; arr.m.forEach(function (x, kk) { if (typeof kk === 'number' && kk >= arr.next) arr.next = kk + 1; }); return v; },
    array_shift: function (a) { var arr = needArr(this, a[0].v, 'array_shift'); if (!arr.size) return null; var ent = arr.entries(), first = ent.shift(), out = new PArr(); ent.forEach(function (e) { if (typeof e[0] === 'number') out.push(e[1]); else out.set(e[0], e[1]); }); a[0].v = out; return first[1]; },
    array_unshift: function (a) { var arr = needArr(this, a[0].v, 'array_unshift'), out = new PArr(); for (var i = 1; i < a.length; i++) out.push(A(a[i])); arr.m.forEach(function (v, k) { if (typeof k === 'number') out.push(v); else out.set(k, v); }); a[0].v = out; return out.size; },
    array_keys: function (a) { var arr = needArr(this, a[0], 'array_keys'), self = this; if (a.length > 1) return arrOf(arr.keys().filter(function (k) { return self.looseEq(arr.get(k), a[1]); })); return arrOf(arr.keys()); },
    array_values: function (a) { return arrOf(needArr(this, a[0], 'array_values').vals()); },
    array_merge: function (a) {
      var out = new PArr(), self = this;
      a.forEach(function (x, i) { needArr(self, x, 'array_merge', i + 1).m.forEach(function (v, k) { if (typeof k === 'number') out.push(self.copyVal(v)); else out.set(k, self.copyVal(v)); }); });
      return out;
    },
    array_merge_recursive: function (a) { return BUILTINS.array_merge.call(this, a); },
    array_replace: function (a) { var out = a[0].copy(); for (var i = 1; i < a.length; i++) a[i].m.forEach(function (v, k) { out.set(k, v); }); return out; },
    array_combine: function (a) { var ks = a[0].vals(), vs = a[1].vals(), out = new PArr(); if (ks.length !== vs.length) throw this.error('ValueError', 'array_combine(): Argument #1 ($keys) and argument #2 ($values) must have the same number of elements'); var self = this; ks.forEach(function (k, i) { out.set(typeof k === 'number' ? k : self.toStr(k), vs[i]); }); return out; },
    array_flip: function (a) { var out = new PArr(); a[0].m.forEach(function (v, k) { out.set(v, k); }); return out; },
    array_fill: function (a) { var out = new PArr(), s = this.toInt(a[0]), n = this.toInt(a[1]); for (var i = 0; i < n; i++) out.set(s + i, this.copyVal(a[2])); return out; },
    array_fill_keys: function (a) { var out = new PArr(), self = this; a[0].vals().forEach(function (k) { out.set(k, self.copyVal(a[1])); }); return out; },
    array_pad: function (a) { var vals = a[0].vals(), n = this.toInt(a[1]); while (vals.length < Math.abs(n)) { if (n > 0) vals.push(a[2]); else vals.unshift(a[2]); } return arrOf(vals); },
    range: function (a) {
      var s = a[0], e = a[1], step = a[2] === undefined ? 1 : Math.abs(this.toFloat(a[2])) || 1, out = [];
      if (typeof s === 'string' && typeof e === 'string' && s.length === 1 && e.length === 1 && !/\d/.test(s + e)) {
        var c1 = s.charCodeAt(0), c2 = e.charCodeAt(0);
        if (c1 <= c2) for (var c = c1; c <= c2; c += step) out.push(String.fromCharCode(c)); else for (c = c1; c >= c2; c -= step) out.push(String.fromCharCode(c));
        return arrOf(out);
      }
      s = this.toFloat(s); e = this.toFloat(e);
      var isF = !Number.isInteger(s) || !Number.isInteger(e) || !Number.isInteger(step);
      if (s <= e) for (var x = 0, v = s; v <= e + 1e-9; v = s + (++x) * step) out.push(isF ? Number(v.toPrecision(15)) : v);
      else for (x = 0, v = s; v >= e - 1e-9; v = s - (++x) * step) out.push(isF ? Number(v.toPrecision(15)) : v);
      if (out.length > 1e6) throw this.error('ValueError', 'range(): too many elements');
      return arrOf(out);
    },
    in_array: function (a) { var self = this, strict = this.toBool(a[2]); return needArr(this, a[1], 'in_array', 2).vals().some(function (v) { return strict ? self.strictEq(v, a[0]) : self.looseEq(v, a[0]); }); },
    array_search: function (a) { var self = this, strict = this.toBool(a[2]), arr = needArr(this, a[1], 'array_search', 2); for (var e of arr.m) if (strict ? self.strictEq(e[1], a[0]) : self.looseEq(e[1], a[0])) return e[0]; return false; },
    array_key_exists: function (a) { if (a[1] instanceof PObj) return a[1].props.has(this.toStr(a[0])); return needArr(this, a[1], 'array_key_exists', 2).has(a[0]); },
    key_exists: function (a) { return BUILTINS.array_key_exists.call(this, a); },
    array_key_first: function (a) { var k = needArr(this, a[0], 'array_key_first').keys(); return k.length ? k[0] : null; },
    array_key_last: function (a) { var k = needArr(this, a[0], 'array_key_last').keys(); return k.length ? k[k.length - 1] : null; },
    array_sum: function (a) { var self = this; return needArr(this, a[0], 'array_sum').vals().reduce(function (s, v) { return s + self.toFloat(v); }, 0); },
    array_product: function (a) { var self = this; return needArr(this, a[0], 'array_product').vals().reduce(function (s, v) { return s * self.toFloat(v); }, 1); },
    array_map: function (a) {
      var f = a[0], self = this;
      if (a.length === 2) {
        var arr = needArr(this, a[1], 'array_map', 2), out = new PArr(), list = arr.isList();
        arr.m.forEach(function (v, k) { var r = f === null ? v : self.callValue(f, [v]); if (list) out.push(r); else out.set(k, r); });
        if (!list) out.next = arr.next;
        return out;
      }
      var arrs = a.slice(1).map(function (x, i) { return needArr(self, x, 'array_map', i + 2).vals(); }), n = Math.max.apply(null, arrs.map(function (x) { return x.length; })), res = new PArr();
      for (var i = 0; i < n; i++) { var args = arrs.map(function (x) { return x[i] === undefined ? null : x[i]; }); res.push(f === null ? arrOf(args) : self.callValue(f, args)); }
      return res;
    },
    array_filter: function (a) {
      var arr = needArr(this, a[0], 'array_filter'), f = a[1], mode = a[2] ? this.toInt(a[2]) : 0, out = new PArr(), self = this;
      arr.m.forEach(function (v, k) {
        var keep = f === undefined || f === null ? self.toBool(v) : self.toBool(self.callValue(f, mode === 2 ? [k] : mode === 1 ? [v, k] : [v]));
        if (keep) out.set(k, v);
      });
      return out;
    },
    array_reduce: function (a) { var self = this, acc = a[2] === undefined ? null : a[2]; needArr(this, a[0], 'array_reduce').vals().forEach(function (v) { acc = self.callValue(a[1], [acc, v]); }); return acc; },
    array_walk: function (a) { var arr = needArr(this, a[0].v, 'array_walk'), self = this; arr.keys().forEach(function (k) { var b = new Box(arr.get(k)); self.callValue(a[1], [b, k].concat(a.length > 2 ? [a[2]] : [])); arr.set(k, b.v); }); return true; },
    array_slice: function (a) {
      var arr = needArr(this, a[0], 'array_slice'), ent = arr.entries(), off = this.toInt(a[1]), len = a[2] === undefined || a[2] === null ? undefined : this.toInt(a[2]), keep = this.toBool(a[3]);
      if (off < 0) off = Math.max(0, ent.length + off);
      var end = len === undefined ? ent.length : len < 0 ? ent.length + len : off + len;
      var out = new PArr();
      ent.slice(off, end).forEach(function (e) { if (typeof e[0] === 'number' && !keep) out.push(e[1]); else out.set(e[0], e[1]); });
      return out;
    },
    array_splice: function (a) {
      var arr = needArr(this, a[0].v, 'array_splice'), vals = arr.vals(), off = this.toInt(a[1]);
      if (off < 0) off = Math.max(0, vals.length + off);
      var len = a[2] === undefined || a[2] === null ? vals.length - off : this.toInt(a[2]);
      if (len < 0) len = Math.max(0, vals.length + len - off);
      var rep = a[3] === undefined ? [] : a[3] instanceof PArr ? a[3].vals() : [a[3]];
      var removed = vals.splice.apply(vals, [off, len].concat(rep));
      a[0].v = arrOf(vals);
      return arrOf(removed);
    },
    array_reverse: function (a) { var ent = needArr(this, a[0], 'array_reverse').entries().reverse(), out = new PArr(), keep = this.toBool(a[1]); ent.forEach(function (e) { if (typeof e[0] === 'number' && !keep) out.push(e[1]); else out.set(e[0], e[1]); }); return out; },
    array_unique: function (a) { var arr = needArr(this, a[0], 'array_unique'), out = new PArr(), seen = [], self = this; arr.m.forEach(function (v, k) { var s = self.toStr(v); if (seen.indexOf(s) < 0) { seen.push(s); out.set(k, v); } }); return out; },
    array_count_values: function (a) { var out = new PArr(); needArr(this, a[0], 'array_count_values').vals().forEach(function (v) { out.set(v, (out.get(v) || 0) + 1); }); return out; },
    array_column: function (a) { var out = new PArr(), self = this, col = a[1], idx = a[2]; needArr(this, a[0], 'array_column').vals().forEach(function (row) { var get = function (r, k) { return r instanceof PArr ? r.get(k) : r instanceof PObj ? r.props.get(self.toStr(k)) : undefined; }; var v = col === null ? row : get(row, col); if (v === undefined) return; if (idx !== undefined && idx !== null) out.set(get(row, idx), v); else out.push(v); }); return out; },
    array_chunk: function (a) { var vals = needArr(this, a[0], 'array_chunk').entries(), n = this.toInt(a[1]), out = new PArr(), keep = this.toBool(a[2]); if (n < 1) throw this.error('ValueError', 'array_chunk(): Argument #2 ($length) must be greater than 0'); for (var i = 0; i < vals.length; i += n) { var c = new PArr(); vals.slice(i, i + n).forEach(function (e) { if (keep) c.set(e[0], e[1]); else c.push(e[1]); }); out.push(c); } return out; },
    array_diff: function (a) { var self = this, others = a.slice(1).map(function (x) { return x.vals().map(function (v) { return self.toStr(v); }); }), out = new PArr(); a[0].m.forEach(function (v, k) { var s = self.toStr(v); if (!others.some(function (o) { return o.indexOf(s) >= 0; })) out.set(k, v); }); return out; },
    array_diff_key: function (a) { var out = new PArr(); a[0].m.forEach(function (v, k) { if (!a.slice(1).some(function (o) { return o.m.has(k); })) out.set(k, v); }); return out; },
    array_intersect: function (a) { var self = this, others = a.slice(1).map(function (x) { return x.vals().map(function (v) { return self.toStr(v); }); }), out = new PArr(); a[0].m.forEach(function (v, k) { var s = self.toStr(v); if (others.every(function (o) { return o.indexOf(s) >= 0; })) out.set(k, v); }); return out; },
    array_intersect_key: function (a) { var out = new PArr(); a[0].m.forEach(function (v, k) { if (a.slice(1).every(function (o) { return o.m.has(k); })) out.set(k, v); }); return out; },
    array_rand: function (a) { var ks = needArr(this, a[0], 'array_rand').keys(), n = a[1] === undefined ? 1 : this.toInt(a[1]); if (!ks.length) throw this.error('ValueError', 'array_rand(): Argument #1 ($array) cannot be empty'); if (n === 1) return ks[Math.floor(Math.random() * ks.length)]; var pick = ks.slice().sort(function () { return Math.random() - 0.5; }).slice(0, n); return arrOf(ks.filter(function (k) { return pick.indexOf(k) >= 0; })); },
    array_is_list: function (a) { return needArr(this, a[0], 'array_is_list').isList(); },
    array_flip_: null,
    shuffle: function (a) { var v = needArr(this, a[0].v, 'shuffle').vals(); for (var i = v.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = v[i]; v[i] = v[j]; v[j] = t; } a[0].v = arrOf(v); return true; },
    sort: function (a) { return sortBox(this, a[0], flagCmp(this, a[1] && this.toInt(a[1])), false); },
    rsort: function (a) { var c = flagCmp(this, a[1] && this.toInt(a[1])); return sortBox(this, a[0], function (x, y) { return c(y, x); }, false); },
    usort: function (a) { return sortBox(this, a[0], userCmp(this, a[1]), false); },
    uasort: function (a) { return sortBox(this, a[0], userCmp(this, a[1]), true); },
    uksort: function (a) { return sortBox(this, a[0], userCmp(this, a[1]), true, true); },
    asort: function (a) { return sortBox(this, a[0], flagCmp(this, a[1] && this.toInt(a[1])), true); },
    arsort: function (a) { var c = flagCmp(this, a[1] && this.toInt(a[1])); return sortBox(this, a[0], function (x, y) { return c(y, x); }, true); },
    ksort: function (a) { return sortBox(this, a[0], flagCmp(this, a[1] && this.toInt(a[1])), true, true); },
    krsort: function (a) { var c = flagCmp(this, a[1] && this.toInt(a[1])); return sortBox(this, a[0], function (x, y) { return c(y, x); }, true, true); },
    natsort: function (a) { var self = this; return sortBox(this, a[0], function (x, y) { return sgn(self.toStr(x).localeCompare(self.toStr(y), undefined, { numeric: true })); }, true); },
    natcasesort: function (a) { var self = this; return sortBox(this, a[0], function (x, y) { return sgn(self.toStr(x).toLowerCase().localeCompare(self.toStr(y).toLowerCase(), undefined, { numeric: true })); }, true); },
    end: function (a) { var v = a[0].v; if (!(v instanceof PArr) || !v.size) return false; var vs = v.vals(); return vs[vs.length - 1]; },
    reset: function (a) { var v = a[0].v; if (!(v instanceof PArr) || !v.size) return false; return v.vals()[0]; },
    current: function (a) { return BUILTINS.reset.call(this, a); },
    key: function (a) { var v = a[0].v; if (!(v instanceof PArr) || !v.size) return null; return v.keys()[0]; },
    next: function () { return false; }, prev: function () { return false; },
    array_multisort: function (a) { return sortBox(this, a[0], flagCmp(this, 0), false); },
    min: function (a) { var vals = a.length === 1 && a[0] instanceof PArr ? a[0].vals() : a, self = this; if (!vals.length) throw this.error('ValueError', 'min(): Argument #1 ($value) must contain at least one element'); return vals.reduce(function (m, v) { return self.cmp(v, m) < 0 ? v : m; }); },
    max: function (a) { var vals = a.length === 1 && a[0] instanceof PArr ? a[0].vals() : a, self = this; if (!vals.length) throw this.error('ValueError', 'max(): Argument #1 ($value) must contain at least one element'); return vals.reduce(function (m, v) { return self.cmp(v, m) > 0 ? v : m; }); },
    // maths
    abs: function (a) { return Math.abs(this.toNum(a[0])); },
    round: function (a) { var n = this.toNum(a[0]); return phpRound(n, a[1] ? this.toInt(a[1]) : 0) + 0; },
    floor: function (a) { return Math.floor(this.toNum(a[0])); },
    ceil: function (a) { return Math.ceil(this.toNum(a[0])); },
    sqrt: function (a) { return Math.sqrt(this.toNum(a[0])); },
    pow: function (a) { return Math.pow(this.toNum(a[0]), this.toNum(a[1])); },
    intdiv: function (a) { var d = this.toInt(a[1]); if (d === 0) throw this.error('DivisionByZeroError', 'Division by zero'); return Math.trunc(this.toInt(a[0]) / d); },
    fmod: function (a) { return this.toFloat(a[0]) % this.toFloat(a[1]); },
    fdiv: function (a) { return this.toFloat(a[0]) / this.toFloat(a[1]); },
    exp: function (a) { return Math.exp(this.toNum(a[0])); },
    log: function (a) { var x = this.toNum(a[0]); return a[1] === undefined ? Math.log(x) : Math.log(x) / Math.log(this.toNum(a[1])); },
    log10: function (a) { return Math.log10(this.toNum(a[0])); },
    log2: function (a) { return Math.log2(this.toNum(a[0])); },
    sin: function (a) { return Math.sin(this.toNum(a[0])); }, cos: function (a) { return Math.cos(this.toNum(a[0])); }, tan: function (a) { return Math.tan(this.toNum(a[0])); },
    asin: function (a) { return Math.asin(this.toNum(a[0])); }, acos: function (a) { return Math.acos(this.toNum(a[0])); }, atan: function (a) { return Math.atan(this.toNum(a[0])); },
    atan2: function (a) { return Math.atan2(this.toNum(a[0]), this.toNum(a[1])); },
    deg2rad: function (a) { return this.toNum(a[0]) * Math.PI / 180; }, rad2deg: function (a) { return this.toNum(a[0]) * 180 / Math.PI; },
    hypot: function (a) { return Math.hypot(this.toNum(a[0]), this.toNum(a[1])); },
    pi: function () { return Math.PI; },
    is_nan: function (a) { return Number.isNaN(this.toFloat(a[0])); }, is_infinite: function (a) { var x = this.toFloat(a[0]); return x === Infinity || x === -Infinity; }, is_finite: function (a) { return isFinite(this.toFloat(a[0])); },
    rand: function (a) { var lo = a.length ? this.toInt(a[0]) : 0, hi = a.length ? this.toInt(a[1]) : 2147483647; if (lo > hi) { var t = lo; lo = hi; hi = t; } return lo + Math.floor(Math.random() * (hi - lo + 1)); },
    mt_rand: function (a) { return BUILTINS.rand.call(this, a); },
    random_int: function (a) { var lo = this.toInt(a[0]), hi = this.toInt(a[1]); if (lo > hi) throw this.error('ValueError', 'random_int(): Argument #1 ($min) must be less than or equal to argument #2 ($max)'); return lo + Math.floor(Math.random() * (hi - lo + 1)); },
    mt_srand: function () { return null; }, srand: function () { return null; },
    mt_getrandmax: function () { return 2147483647; }, getrandmax: function () { return 2147483647; },
    dechex: function (a) { return this.toInt(a[0]).toString(16); }, hexdec: function (a) { return parseInt(this.toStr(a[0]), 16) || 0; },
    decbin: function (a) { return (this.toInt(a[0]) >>> 0).toString(2); }, bindec: function (a) { return parseInt(this.toStr(a[0]), 2) || 0; },
    decoct: function (a) { return this.toInt(a[0]).toString(8); }, octdec: function (a) { return parseInt(this.toStr(a[0]), 8) || 0; },
    base_convert: function (a) { return parseInt(this.toStr(a[0]), this.toInt(a[1])).toString(this.toInt(a[2])); },
    // types
    intval: function (a) { if (a[1] !== undefined && typeof a[0] === 'string') return parseInt(a[0], this.toInt(a[1])) || 0; return this.toInt(a[0]); },
    floatval: function (a) { return this.toFloat(a[0]); }, doubleval: function (a) { return this.toFloat(a[0]); },
    strval: function (a) { return this.toStr(a[0]); },
    boolval: function (a) { return this.toBool(a[0]); },
    settype: function (a) { var t = this.toStr(a[1]).toLowerCase(); a[0].v = this.cast(CASTS[t] || t, a[0].v); return true; },
    gettype: function (a) { var v = a[0]; if (v === null || v === undefined) return 'NULL'; if (typeof v === 'boolean') return 'boolean'; if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'double'; if (typeof v === 'string') return 'string'; if (v instanceof PArr) return 'array'; return 'object'; },
    get_debug_type: function (a) { return this.typeName(a[0]); },
    is_int: function (a) { return typeof a[0] === 'number' && Number.isInteger(a[0]); },
    is_integer: function (a) { return BUILTINS.is_int.call(this, a); }, is_long: function (a) { return BUILTINS.is_int.call(this, a); },
    is_float: function (a) { return typeof a[0] === 'number' && !Number.isInteger(a[0]); }, is_double: function (a) { return BUILTINS.is_float.call(this, a); },
    is_string: function (a) { return typeof a[0] === 'string'; },
    is_bool: function (a) { return typeof a[0] === 'boolean'; },
    is_array: function (a) { return a[0] instanceof PArr; },
    is_object: function (a) { return a[0] instanceof PObj; },
    is_null: function (a) { return a[0] === null || a[0] === undefined; },
    is_numeric: function (a) { return typeof a[0] === 'number' || isNumStr(a[0]); },
    is_scalar: function (a) { var t = typeof a[0]; return t === 'number' || t === 'string' || t === 'boolean'; },
    is_iterable: function (a) { return a[0] instanceof PArr; },
    is_callable: function (a) { return this.isCallable(a[0]); },
    ctype_digit: function (a) { return typeof a[0] === 'string' && /^\d+$/.test(a[0]); },
    ctype_alpha: function (a) { return typeof a[0] === 'string' && /^[A-Za-z]+$/.test(a[0]); },
    ctype_alnum: function (a) { return typeof a[0] === 'string' && /^[A-Za-z0-9]+$/.test(a[0]); },
    ctype_upper: function (a) { return typeof a[0] === 'string' && /^[A-Z]+$/.test(a[0]); },
    ctype_lower: function (a) { return typeof a[0] === 'string' && /^[a-z]+$/.test(a[0]); },
    ctype_space: function (a) { return typeof a[0] === 'string' && /^\s+$/.test(a[0]); },
    ctype_punct: function (a) { return typeof a[0] === 'string' && /^[!-\/:-@\[-`{-~]+$/.test(a[0]); },
    // functions & classes
    function_exists: function (a) { var n = this.toStr(a[0]).toLowerCase(); return !!(this.funcs[n] || BUILTINS[n]); },
    call_user_func: function (a) { return this.callValue(a[0], a.slice(1)); },
    call_user_func_array: function (a) { return this.callValue(a[0], a[1].vals()); },
    func_num_args: function () { return 0; },
    class_exists: function (a) { var c = this.getClass(this.toStr(a[0]), 0, true); return !!c && !c.isIface; },
    interface_exists: function (a) { var c = this.getClass(this.toStr(a[0]), 0, true); return !!c && c.isIface; },
    method_exists: function (a) { var c = a[0] instanceof PObj ? a[0].cls : this.getClass(this.toStr(a[0]), 0, true); return !!c && !!this.findMethod(c, this.toStr(a[1]).toLowerCase()); },
    property_exists: function (a) { var n = this.toStr(a[1]); if (a[0] instanceof PObj && a[0].props.has(n)) return true; var c = a[0] instanceof PObj ? a[0].cls : this.getClass(this.toStr(a[0]), 0, true); if (!c) return false; for (var k = c; k; k = k.parent) { if (k.vis[n]) return true; } return false; },
    get_class: function (a) { if (!(a[0] instanceof PObj)) throw this.error('TypeError', 'get_class(): Argument #1 ($object) must be of type object, ' + this.typeName(a[0]) + ' given'); return a[0] instanceof PClosure ? 'Closure' : a[0].cls.name; },
    get_parent_class: function (a) { var c = a[0] instanceof PObj ? a[0].cls : this.getClass(this.toStr(a[0]), 0, true); return c && c.parent ? c.parent.name : false; },
    get_object_vars: function (a) { var out = new PArr(), self = this, o = a[0]; o.props.forEach(function (v, k) { out.set(k, v); }); void self; return out; },
    get_class_methods: function (a) { var c = a[0] instanceof PObj ? a[0].cls : this.getClass(this.toStr(a[0])), names = []; for (var k = c; k; k = k.parent) for (var m in k.methods) if (names.indexOf(k.methods[m].name) < 0) names.push(k.methods[m].name); return arrOf(names); },
    is_a: function (a) { var c = this.getClass(this.toStr(a[1]), 0, true); if (!c) return false; if (a[0] instanceof PObj) return this.isSub(a[0].cls, c); if (this.toBool(a[2])) { var c2 = this.getClass(this.toStr(a[0]), 0, true); return !!c2 && this.isSub(c2, c); } return false; },
    is_subclass_of: function (a) { var c = this.getClass(this.toStr(a[1]), 0, true), o = a[0] instanceof PObj ? a[0].cls : this.getClass(this.toStr(a[0]), 0, true); return !!c && !!o && o !== c && this.isSub(o, c); },
    spl_object_id: function (a) { return a[0].id; },
    spl_object_hash: function (a) { return ('0000000000000000' + a[0].id.toString(16)).slice(-32); },
    iterator_to_array: function (a) { return a[0] instanceof PArr ? a[0] : new PArr(); },
    define: function (a) { this.consts[this.toStr(a[0])] = a[1]; return true; },
    defined: function (a) { var n = this.toStr(a[0]); return n in this.consts || n.toUpperCase() in CONSTS; },
    constant: function (a) { var n = this.toStr(a[0]); if (n.indexOf('::') > 0) { var p = n.split('::'); var c = this.getClass(p[0]); for (var k = c; k; k = k.parent) if (p[1] in k.consts) return k.consts[p[1]]; } return this.constant(n, this.line); },
    // json
    json_encode: function (a) { var f = a[1] ? this.toInt(a[1]) : 0; return this.jsonEnc(a[0], (f & 128) !== 0, '', f); },
    json_decode: function (a) {
      var s = this.toStr(a[0]);
      try { return this.fromJS(JSON.parse(s), this.toBool(a[1]) || (a[3] && (this.toInt(a[3]) & 1))); }
      catch (e) { if (a[3] && (this.toInt(a[3]) & 4194304)) throw this.error('JsonException', 'Syntax error'); this.jsonErr = 4; return null; }
    },
    json_last_error: function () { var e = this.jsonErr || 0; return e; },
    json_last_error_msg: function () { return this.jsonErr ? 'Syntax error' : 'No error'; },
    serialize: function (a) { return this.jsonEnc(a[0], false, '', 0); },
    unserialize: function (a) { try { return this.fromJS(JSON.parse(this.toStr(a[0])), true); } catch (e) { return false; } },
    // time
    time: function () { return Math.floor(Date.now() / 1000); },
    microtime: function (a) { var t = Date.now() / 1000; return this.toBool(a[0]) ? t : (t % 1).toFixed(8) + ' ' + Math.floor(t); },
    hrtime: function (a) { var ns = Math.round(performance.now() * 1e6); return this.toBool(a[0]) ? ns : arrOf([Math.floor(ns / 1e9), ns % 1e9]); },
    date: function (a) { return dateFmt(this.toStr(a[0]), a[1] === undefined ? new Date() : new Date(this.toInt(a[1]) * 1000)); },
    mktime: function (a) { var d = new Date(); var self = this; var g = function (i, def) { return a[i] === undefined ? def : self.toInt(a[i]); }; return Math.floor(new Date(g(5, d.getFullYear()), g(3, d.getMonth() + 1) - 1, g(4, d.getDate()), g(0, d.getHours()), g(1, d.getMinutes()), g(2, d.getSeconds())).getTime() / 1000); },
    strtotime: function (a) { var t = Date.parse(this.toStr(a[0])); return isNaN(t) ? false : Math.floor(t / 1000); },
    checkdate: function (a) { var m = this.toInt(a[0]), d = this.toInt(a[1]), y = this.toInt(a[2]); var dt = new Date(y, m - 1, d); return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d; },
    date_default_timezone_set: function () { return true; },
    sleep: function () { return 0; }, usleep: function () { return null; },
    set_time_limit: function () { return true; }, ini_set: function () { return false; }, error_reporting: function () { return 32767; },
    setlocale: function () { return 'C'; },
    memory_get_usage: function () { return 2097152; }, memory_get_peak_usage: function () { return 2097152; },
    phpversion: function () { return '8.3.0'; },
    gc_collect_cycles: function () { return 0; },
    assert: function (a) { if (!this.toBool(a[0])) throw this.error('Error', a[1] ? this.toStr(a[1]) : 'assert(false)'); return true; },
    trigger_error: function (a) { this.warn(this.toStr(a[0])); return true; },
    array_walk_recursive: function (a) { return BUILTINS.array_walk.call(this, a); }
  };
  delete BUILTINS.array_flip_;
  function phpTrim(s, chars, mode, I) {
    var set = chars === undefined ? ' \t\n\r\0\x0B' : I.toStr(chars);
    set = set.replace(/(.)\.\.(.)/g, function (m, a, b) { var r = ''; for (var c = a.charCodeAt(0); c <= b.charCodeAt(0); c++) r += String.fromCharCode(c); return r; });
    var st = 0, en = s.length;
    if (mode & 1) while (st < en && set.indexOf(s[st]) >= 0) st++;
    if (mode & 2) while (en > st && set.indexOf(s[en - 1]) >= 0) en--;
    return s.slice(st, en);
  }
  function strReplace(I, search, rep, subj, ci) {
    if (subj instanceof PArr) { var out = new PArr(); subj.m.forEach(function (v, k) { out.set(k, strReplace(I, search, rep, v, ci)); }); return out; }
    var s = I.toStr(subj);
    var ss = search instanceof PArr ? search.vals() : [search];
    var rs = rep instanceof PArr ? rep.vals() : null;
    ss.forEach(function (x, i) {
      x = I.toStr(x); if (!x) return;
      var r = rs ? (rs[i] === undefined ? '' : I.toStr(rs[i])) : I.toStr(rep);
      if (ci) s = s.replace(new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), function () { return r; });
      else s = s.split(x).join(r);
    });
    return s;
  }
  function simpleHash(s, len) {
    var h = 0x811c9dc5, out = '';
    for (var r = 0; out.length < len; r++) {
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + r; h = Math.imul(h, 0x01000193); }
      out += ('00000000' + (h >>> 0).toString(16)).slice(-8);
    }
    return out.slice(0, len);
  }

  /* ---------- Running ---------- */
  function run(code, stdin) {
    objIds = 0;
    var I = new Interp(stdin);
    var ast;
    try { ast = new Parser(lex(code)).program(); }
    catch (e) {
      if (e instanceof PErr) return { out: '', err: 'PHP Parse error: ' + e.message + ' on line ' + e.line };
      return { out: '', err: 'PHP error: ' + (e.message || e) };
    }
    try {
      I.hoist(ast);
      I.execList(ast, I.globals);
      return { out: I.out, err: '' };
    } catch (e) {
      if (e instanceof ExitSig) return { out: I.out, err: '' };
      if (e instanceof RetSig) return { out: I.out, err: '' };
      if (e instanceof Timeout) return { out: I.out, err: 'Time limit: your program ran for too long. A loop probably never ends.' };
      if (e instanceof PThrow) {
        var o = e.obj, msg = I.toStr(o.props.get('message'));
        return { out: I.out, err: 'PHP Fatal error:  Uncaught ' + o.cls.name + ': ' + msg + ' on line ' + (o.line || I.line) + hintFor(o.cls.name, msg) };
      }
      if (e instanceof PErr) return { out: I.out, err: 'PHP Fatal error:  ' + e.message + ' on line ' + e.line };
      if (e instanceof BreakSig || e instanceof ContSig) return { out: I.out, err: 'PHP Fatal error:  \'' + (e instanceof BreakSig ? 'break' : 'continue') + '\' not in the \'loop\' or \'switch\' context on line ' + I.line };
      if (e instanceof RangeError) return { out: I.out, err: 'PHP Fatal error:  Maximum function nesting level reached (a function probably calls itself forever) on line ' + I.line };
      return { out: I.out, err: 'PHP error: ' + (e && e.message || e) };
    }
  }
  function hintFor(cls, msg) {
    if (/undefined function/.test(msg)) return '\n(Check the spelling of the function name.)';
    if (/Too few arguments/.test(msg)) return '\n(You called a function without giving it all the values it needs.)';
    return '';
  }

  G.PHP = { run: run };
})();
