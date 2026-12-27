/* Learning version of Haskell (like GHC running main) for the lessons.
   Lazy evaluation, the layout rule, functions with pattern matching / guards / where, let, case, if,
   lambdas, sections, operators, lists (ranges, infinite lists, comprehensions), tuples, Maybe / Either,
   data types (with deriving and records), simple type classes and instances, IO with do-notation,
   and a large part of the Prelude, Data.List, Data.Char and Data.Maybe.
   Haskell.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;
  function HErr(msg) { this.message = msg; }
  function CErr(msg, line) { this.message = msg; this.line = line; }

  /* ---------- values ---------- */
  function Thunk(expr, env) { this.expr = expr; this.env = env; this.done = false; this.val = undefined; this.busy = false; }
  function Lazy(fn) { this.fn = fn; this.done = false; this.val = undefined; }
  var NIL = { nil: true };
  function Cons(h, t) { this.h = h; this.t = t; }
  function Tup(xs) { this.xs = xs; }
  function Con(c, args) { this.c = c; this.args = args; }
  function IOA(run) { this.run = run; }
  var UNIT = new Tup([]);
  var CONS_INFO = Object.create(null), TYPES = Object.create(null);
  function defCon(type, name, arity, index, fields, fieldTypes) { var c = { name: name, type: type, arity: arity, index: index, fields: fields || null, ftypes: fieldTypes || [] }; CONS_INFO[name] = c; (TYPES[type] || (TYPES[type] = { cons: [] })).cons[index] = c; return c; }
  defCon('Maybe', 'Nothing', 0, 0); defCon('Maybe', 'Just', 1, 1);
  defCon('Either', 'Left', 1, 0); defCon('Either', 'Right', 1, 1);
  defCon('Ordering', 'LT', 0, 0); defCon('Ordering', 'EQ', 0, 1); defCon('Ordering', 'GT', 0, 2);
  var NOTHING = new Con(CONS_INFO.Nothing, []);
  function just(x) { return new Con(CONS_INFO.Just, [x]); }
  function ordering(n) { return new Con(CONS_INFO[n < 0 ? 'LT' : n > 0 ? 'GT' : 'EQ'], []); }

  var ENGINE = null;
  function force(v) {
    while (true) {
      if (v instanceof Thunk) {
        if (v.done) { v = v.val; continue; }
        if (v.busy) throw new HErr('<<loop>>');
        v.busy = true;
        var r = ENGINE.eval(v.expr, v.env);
        v.busy = false; v.done = true; v.val = r; v.expr = null; v.env = null;
        v = r; continue;
      }
      if (v instanceof Lazy) {
        if (v.done) { v = v.val; continue; }
        var r2 = v.fn(); v.done = true; v.val = r2; v.fn = null; v = r2; continue;
      }
      return v;
    }
  }
  function lazy(fn) { return new Lazy(fn); }
  function arrToList(a, tail) { var r = tail || NIL; for (var i = a.length - 1; i >= 0; i--) r = new Cons(a[i], r); return r; }
  function strToList(s) { var a = Array.from(s); var r = NIL; for (var i = a.length - 1; i >= 0; i--) r = new Cons(a[i], r); return r; }
  function listToArr(l, limit) { var a = []; l = force(l); while (l instanceof Cons) { a.push(l.h); if (limit && a.length > limit) throw new HErr('list too long'); l = force(l.t); } return a; }
  function listToStr(l) { var s = ''; l = force(l); while (l instanceof Cons) { var c = force(l.h); if (typeof c !== 'string') throw new HErr('expected a String (a list of Char)'); s += c; l = force(l.t); ENGINE.tick(); } return s; }
  function isChar(x) { return typeof x === 'string'; }

  /* ---------- numbers ---------- */
  function isNum(x) { return typeof x === 'bigint' || typeof x === 'number'; }
  function num(x, who) { x = force(x); if (!isNum(x)) throw new HErr((who || 'arithmetic') + ': expected a number, got ' + show(x)); return x; }
  function arith(op, a, b) {
    a = num(a); b = num(b);
    if (typeof a === 'bigint' && typeof b === 'bigint') { switch (op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; } }
    var x = Number(a), y = Number(b);
    switch (op) { case '+': return x + y; case '-': return x - y; case '*': return x * y; }
  }
  function showDouble(x) {
    if (x !== x) return 'NaN';
    if (x === Infinity) return 'Infinity';
    if (x === -Infinity) return '-Infinity';
    if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
    var a = Math.abs(x), neg = x < 0 ? '-' : '';
    if (a >= 0.1 && a < 1e7) { var s = String(a); if (s.indexOf('e') >= 0) s = a.toFixed(20).replace(/0+$/, ''); if (s.indexOf('.') < 0) s += '.0'; return neg + s; }
    var e = a.toExponential(), m = /^(\d)(?:\.(\d+))?e([+-])(\d+)$/.exec(e);
    return neg + m[1] + '.' + (m[2] || '0') + 'e' + (m[3] === '-' ? '-' : '') + m[4];
  }
  function toDouble(x) { x = force(x); return typeof x === 'bigint' ? Number(x) : x; }

  /* ---------- show ---------- */
  function showStr(s) { return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/[\x00-\x1f\x7f]/g, function (c) { return '\\' + c.charCodeAt(0); }) + '"'; }
  function showChar(c) { return c === "'" ? "'\\''" : c === '\\' ? "'\\\\'" : c === '\n' ? "'\\n'" : c === '\t' ? "'\\t'" : "'" + c + "'"; }
  function show(v, prec) {
    v = force(v); prec = prec || 0;
    if (typeof v === 'bigint') { var s = v.toString(); return v < 0n && prec > 6 ? '(' + s + ')' : s; }
    if (typeof v === 'number') { var d = showDouble(v); return v < 0 && prec > 6 ? '(' + d + ')' : d; }
    if (typeof v === 'string') return showChar(v);
    if (v === true) return 'True';
    if (v === false) return 'False';
    if (v === NIL) return '[]';
    if (v instanceof Cons) {
      var items = listToArr(v, 1e7), first = force(items[0]);
      if (typeof first === 'string') return showStr(items.map(function (c) { return force(c); }).join(''));
      return '[' + items.map(function (x) { return show(x, 0); }).join(',') + ']';
    }
    if (v instanceof Tup) return '(' + v.xs.map(function (x) { return show(x, 0); }).join(',') + ')';
    if (v instanceof Con) {
      var inst = ENGINE.instanceFor('show', v);
      if (inst) { var r = listToStr(ENGINE.apply(inst, v)); return prec > 10 && / /.test(r) && !/^[\[("]/.test(r) ? '(' + r + ')' : r; }
      var c = v.c;
      if (!c.arity) return c.name;
      if (c.fields) { var body = c.name + ' {' + c.fields.map(function (f, i) { return f + ' = ' + show(v.args[i], 0); }).join(', ') + '}'; return prec > 10 ? '(' + body + ')' : body; }
      if (/^[^A-Za-z]/.test(c.name) && c.arity === 2) { var t = show(v.args[0], 10) + ' ' + c.name + ' ' + show(v.args[1], 10); return prec > 9 ? '(' + t + ')' : t; }
      var str = c.name + ' ' + v.args.map(function (x) { return show(x, 11); }).join(' ');
      return prec > 10 ? '(' + str + ')' : str;
    }
    if (typeof v === 'function') throw new HErr('No instance for (Show (a -> b)): you can\'t show a function');
    if (v instanceof IOA) throw new HErr('No instance for (Show (IO a)): you can\'t show an IO action (did you mean to run it in a do block?)');
    return String(v);
  }

  /* ---------- equality / ordering ---------- */
  function cmp(a, b) {
    a = force(a); b = force(b);
    if (isNum(a) && isNum(b)) { if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0; var x = Number(a), y = Number(b); return x < y ? -1 : x > y ? 1 : 0; }
    if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
    if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? 1 : -1;
    if ((a === NIL || a instanceof Cons) && (b === NIL || b instanceof Cons)) {
      for (;;) { if (a === NIL) return b === NIL ? 0 : -1; if (b === NIL) return 1; var c = cmp(a.h, b.h); if (c) return c; a = force(a.t); b = force(b.t); ENGINE.tick(); }
    }
    if (a instanceof Tup && b instanceof Tup) { for (var i = 0; i < a.xs.length; i++) { var c2 = cmp(a.xs[i], b.xs[i]); if (c2) return c2; } return 0; }
    if (a instanceof Con && b instanceof Con) {
      var inst = ENGINE.instanceFor('compare', a);
      if (inst) { var o = force(ENGINE.apply(ENGINE.apply(inst, a), b)); return o.c.index - 1; }
      if (a.c.index !== b.c.index) return a.c.index < b.c.index ? -1 : 1;
      for (var j = 0; j < a.args.length; j++) { var c3 = cmp(a.args[j], b.args[j]); if (c3) return c3; }
      return 0;
    }
    if (typeof a === 'function' || typeof b === 'function') throw new HErr('No instance for (Eq (a -> b)): functions can\'t be compared');
    throw new HErr('cannot compare ' + show(a) + ' with ' + show(b));
  }
  function eq(a, b) {
    var fa = force(a);
    if (fa instanceof Con) { var inst = ENGINE.instanceFor('==', fa); if (inst) return force(ENGINE.apply(ENGINE.apply(inst, fa), b)); }
    return cmp(a, b) === 0;
  }

  /* ---------- lexer ---------- */
  var RESERVED = { case: 1, class: 1, data: 1, default: 1, deriving: 1, do: 1, else: 1, if: 1, import: 1, in: 1, infix: 1, infixl: 1, infixr: 1, instance: 1, let: 1, module: 1, newtype: 1, of: 1, then: 1, type: 1, where: 1, _: 1 };
  var RESOP = { '..': 1, ':': 0, '::': 1, '=': 1, '\\': 1, '|': 1, '<-': 1, '->': 1, '@': 1, '~': 1, '=>': 1 };
  var SYM = '!#$%&*+./<=>?@\\^|-~:';
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1, col = 1;
    function adv(k) { for (var q = 0; q < k; q++) { if (src[i] === '\n') { line++; col = 1; } else if (src[i] === '\t') col += 8 - ((col - 1) % 8); else col++; i++; } }
    function push(k, v, l, c) { toks.push({ k: k, v: v, line: l, col: c }); }
    while (i < n) {
      var c = src[i], m;
      if (c === '\n' || c === ' ' || c === '\t' || c === '\r') { adv(1); continue; }
      if (c === '-' && src[i + 1] === '-' && (m = /^--+/.exec(src.slice(i))) && SYM.indexOf(src[i + m[0].length] || ' ') < 0 || (c === '-' && src[i + 1] === '-' && src.slice(i).match(/^--+(\s|$)/))) { while (i < n && src[i] !== '\n') adv(1); continue; }
      if (c === '{' && src[i + 1] === '-') { var depth = 0; do { if (src[i] === '{' && src[i + 1] === '-') { depth++; adv(2); } else if (src[i] === '-' && src[i + 1] === '}') { depth--; adv(2); } else { if (i >= n) throw new CErr('unterminated {- comment', line); adv(1); } } while (depth > 0); continue; }
      var l = line, cl = col;
      if ((m = /^\d+\.\d+([eE][+-]?\d+)?|^\d+[eE][+-]?\d+/.exec(src.slice(i)))) { push('float', parseFloat(m[0]), l, cl); adv(m[0].length); continue; }
      if ((m = /^0[xX][0-9a-fA-F]+|^0[oO][0-7]+|^0[bB][01]+|^\d+/.exec(src.slice(i)))) { push('int', BigInt(m[0].replace(/^0[oO]/, '0o')), l, cl); adv(m[0].length); continue; }
      if (c === "'" && (m = /^'(\\(?:n|t|r|\\|'|"|0|\d+|x[0-9a-fA-F]+)|[^\\'])'/.exec(src.slice(i)))) { push('char', unesc(m[1]), l, cl); adv(m[0].length); continue; }
      if (c === '"') {
        var j = i + 1, s = '';
        while (j < n && src[j] !== '"') {
          if (src[j] === '\n') throw new CErr('lexical error in string/character literal (a string is missing its closing ")', l);
          if (src[j] === '\\') {
            var em = /^\\(n|t|r|\\|'|"|0|&|\d+|x[0-9a-fA-F]+|\s+\\)/.exec(src.slice(j));
            if (!em) throw new CErr('lexical error in string: bad escape', l);
            if (em[1] !== '&' && !/^\s/.test(em[1])) s += unesc('\\' + em[1]);
            j += em[0].length; continue;
          }
          s += src[j++];
        }
        if (j >= n) throw new CErr('lexical error in string/character literal at end of input', l);
        push('str', s, l, cl); adv(j + 1 - i); continue;
      }
      if ((m = /^(?:[A-Z][\w']*\.)*[a-z_][\w']*/.exec(src.slice(i)))) {
        var w = m[0], kind = RESERVED[w] ? 'res' : 'varid';
        if (/\./.test(w)) { w = w.slice(w.lastIndexOf('.') + 1); kind = 'varid'; }
        push(kind, w, l, cl); adv(m[0].length); continue;
      }
      if ((m = /^(?:[A-Z][\w']*\.)*[A-Z][\w']*/.exec(src.slice(i)))) {
        var cw = m[0];
        if (src[i + cw.length] === '.' && SYM.indexOf(src[i + cw.length + 1] || ' ') >= 0 && src[i + cw.length + 1] !== '.') { push('varsym', src.slice(i + cw.length + 1).match(/^[!#$%&*+./<=>?@\\^|\-~:]+/)[0], l, cl); adv(cw.length + 1 + toks[toks.length - 1].v.length); continue; }
        push('conid', cw.slice(cw.lastIndexOf('.') + 1), l, cl); adv(cw.length); continue;
      }
      if ('(),;[]`{}'.indexOf(c) >= 0) { push('special', c, l, cl); adv(1); continue; }
      if (SYM.indexOf(c) >= 0) {
        m = /^[!#$%&*+./<=>?@\\^|\-~:]+/.exec(src.slice(i)); var o = m[0];
        if (RESOP[o]) push('resop', o, l, cl);
        else push(o[0] === ':' ? 'consym' : 'varsym', o, l, cl);
        adv(o.length); continue;
      }
      throw new CErr('lexical error at character \'' + c + '\'', l);
    }
    push('eof', '', line + 1, 0);
    return toks;
  }
  function unesc(s) {
    if (s[0] !== '\\') return s;
    var e = s.slice(1);
    if (e === 'n') return '\n'; if (e === 't') return '\t'; if (e === 'r') return '\r'; if (e === '0') return '\0';
    if (/^\d+$/.test(e)) return String.fromCodePoint(parseInt(e, 10));
    if (e[0] === 'x') return String.fromCodePoint(parseInt(e.slice(1), 16));
    return e;
  }

  /* ---------- layout ---------- */
  function layout(toks) {
    var out = [], stack = [], ifs = [], depth = 0, pending = false, lastLine = 0;
    function vt(v, t) { out.push({ k: 'special', v: v, line: t.line, col: t.col, virtual: true }); }
    var first = toks[0];
    if (!(first.k === 'res' && first.v === 'module')) { vt('{', first); stack.push({ col: first.col, implicit: true, depth: 0, kind: 'top' }); lastLine = first.line; }
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i];
      if (t.k === 'eof') break;
      if (pending) {
        pending = false;
        if (!(t.k === 'special' && t.v === '{')) {
          var topCol = 0; for (var q = stack.length - 1; q >= 0; q--) if (stack[q].implicit) { topCol = stack[q].col; break; }
          if (t.col > topCol || !stack.length) { vt('{', t); stack.push({ col: t.col, implicit: true, depth: depth, kind: pendKind }); lastLine = t.line; }
          else { vt('{', t); vt('}', t); }
        }
      }
      if (t.line !== lastLine) {
        lastLine = t.line;
        while (stack.length && stack[stack.length - 1].implicit && t.col < stack[stack.length - 1].col) { vt('}', t); stack.pop(); }
        while (ifs.length && ifs[ifs.length - 1] > stack.length) ifs.pop();
        var top = stack[stack.length - 1];
        if (top && top.implicit && t.col === top.col && !(t.k === 'res' && (t.v === 'then' || t.v === 'else' || t.v === 'of')) && !(out.length && out[out.length - 1].v === '{' && out[out.length - 1].virtual)) vt(';', t);
      }
      if (t.k === 'res' && t.v === 'in') {
        // close the nearest implicit let block
        for (var k2 = stack.length - 1; k2 >= 0; k2--) { if (stack[k2].kind === 'let' && stack[k2].implicit) { while (stack.length > k2) { vt('}', t); stack.pop(); } break; } if (!stack[k2].implicit) break; }
      }
      if (t.k === 'res' && (t.v === 'then' || t.v === 'else') && ifs.length) {
        var lim = ifs[ifs.length - 1];
        while (stack.length > lim && stack[stack.length - 1].implicit) { vt('}', t); stack.pop(); }
        if (t.v === 'else') ifs.pop();
      }
      if (t.k === 'special' && (t.v === ')' || t.v === ']' || t.v === ',' || t.v === '}')) {
        while (stack.length && stack[stack.length - 1].implicit && stack[stack.length - 1].depth >= depth && stack[stack.length - 1].kind !== 'top' && depth > 0) { vt('}', t); stack.pop(); }
      }
      if (t.k === 'res' && t.v === 'where') {
        // a where closes do / of blocks that are deeper than it
        while (stack.length > 1 && stack[stack.length - 1].implicit && stack[stack.length - 1].kind !== 'top' && t.col <= stack[stack.length - 1].col && stack[stack.length - 1].kind !== 'where') { vt('}', t); stack.pop(); }
      }
      out.push(t);
      if (t.k === 'res' && t.v === 'if') ifs.push(stack.length);
      if (t.k === 'special' && (t.v === '(' || t.v === '[')) depth++;
      if (t.k === 'special' && (t.v === ')' || t.v === ']')) depth--;
      if (t.k === 'special' && t.v === '{' && !t.virtual) stack.push({ implicit: false, depth: depth });
      if (t.k === 'special' && t.v === '}' && !t.virtual) { if (stack.length && !stack[stack.length - 1].implicit) stack.pop(); }
      if (t.k === 'res' && (t.v === 'let' || t.v === 'where' || t.v === 'do' || t.v === 'of')) { pending = true; var pendKind = t.v; }
    }
    var e = toks[toks.length - 1];
    if (pending) { vt('{', e); vt('}', e); }
    while (stack.length) { var s = stack.pop(); if (s.implicit) vt('}', e); }
    out.push(e);
    return out;
  }

  /* ---------- parser ---------- */
  var FIX = {
    '.': [9, 'r'], '!!': [9, 'l'], '^': [8, 'r'], '^^': [8, 'r'], '**': [8, 'r'],
    '*': [7, 'l'], '/': [7, 'l'], 'div': [7, 'l'], 'mod': [7, 'l'], 'quot': [7, 'l'], 'rem': [7, 'l'],
    '+': [6, 'l'], '-': [6, 'l'], '<>': [6, 'r'],
    ':': [5, 'r'], '++': [5, 'r'], '\\\\': [5, 'n'],
    '==': [4, 'n'], '/=': [4, 'n'], '<': [4, 'n'], '<=': [4, 'n'], '>': [4, 'n'], '>=': [4, 'n'], 'elem': [4, 'n'], 'notElem': [4, 'n'],
    '<$>': [4, 'l'], '<$': [4, 'l'], '<*>': [4, 'l'], '*>': [4, 'l'], '<*': [4, 'l'],
    '&&': [3, 'r'], '||': [2, 'r'], '>>': [1, 'l'], '>>=': [1, 'l'], '=<<': [1, 'r'],
    '$': [0, 'r'], '$!': [0, 'r'], 'seq': [0, 'r']
  };
  function Parser(toks) { this.t = toks; this.p = 0; }
  var PP = Parser.prototype;
  PP.peek = function (o) { return this.t[this.p + (o || 0)]; };
  PP.next = function () { return this.t[this.p++]; };
  PP.is = function (k, v, o) { var t = this.peek(o); return t.k === k && (v === undefined || t.v === v); };
  PP.isSp = function (v, o) { return this.is('special', v, o); };
  PP.isRes = function (v, o) { return this.is('res', v, o); };
  PP.isOp = function (v, o) { return this.is('resop', v, o); };
  PP.eatSp = function (v) { if (this.isSp(v)) { this.p++; return true; } return false; };
  PP.fail = function (msg) { var t = this.peek(); throw new CErr(msg || ('parse error on input \'' + (t.k === 'eof' ? 'end of file' : t.virtual ? (t.v === ';' ? '(new line)' : '(indentation)') : t.v) + '\''), t.line); };
  PP.expectSp = function (v) { if (!this.eatSp(v)) this.fail(); };
  PP.expectRes = function (v) { if (!this.isRes(v)) this.fail('parse error: expected \'' + v + '\''); this.p++; };
  PP.expectOp = function (v) { if (!this.isOp(v)) this.fail('parse error: expected \'' + v + '\''); this.p++; };
  PP.block = function (item) {
    // { item ; item ; ... }
    this.expectSp('{');
    var items = [];
    for (;;) {
      while (this.eatSp(';')) {}
      if (this.eatSp('}')) break;
      if (this.is('eof')) this.fail();
      items.push(item.call(this));
      if (this.eatSp(';')) continue;
      if (this.eatSp('}')) break;
      // parse-error rule: close an implicit block early
      var t = this.peek();
      if (t.k === 'special' && (t.v === ')' || t.v === ']' || t.v === ',') || t.k === 'res' && (t.v === 'then' || t.v === 'else' || t.v === 'of' || t.v === 'in')) {
        // find and remove the next virtual }
        for (var k = this.p; k < this.t.length; k++) if (this.t[k].virtual && this.t[k].v === '}') { this.t.splice(k, 1); break; }
        break;
      }
      this.fail();
    }
    return items;
  };
  PP.module = function () {
    if (this.isRes('module')) { this.p++; while (!this.isRes('where')) { if (this.is('eof')) this.fail(); this.p++; } this.p++; }
    return this.block(this.topdecl);
  };
  PP.topdecl = function () {
    var t = this.peek();
    if (t.k === 'res') {
      switch (t.v) {
        case 'import': this.p++; while (!this.isSp(';') && !this.isSp('}')) this.p++; return null;
        case 'data': case 'newtype': return this.dataDecl();
        case 'type': this.p++; this.skipToEnd(); return null;
        case 'class': return this.classDecl();
        case 'instance': return this.instanceDecl();
        case 'infixl': case 'infixr': case 'infix': {
          this.p++; var pr = this.is('int') ? Number(this.next().v) : 9, assoc = t.v === 'infixl' ? 'l' : t.v === 'infixr' ? 'r' : 'n';
          while (!this.isSp(';') && !this.isSp('}')) { var o = this.next(); if (o.k === 'varsym' || o.k === 'consym' || o.k === 'varid') FIX[o.v] = [pr, assoc]; }
          return null;
        }
      }
    }
    return this.decl();
  };
  PP.skipToEnd = function () { var depth = 0; while (!this.is('eof')) { if (this.isSp('{')) depth++; if (this.isSp('}')) { if (!depth) return; depth--; } if (this.isSp(';') && !depth) return; this.p++; } };
  PP.typeText = function () {
    var parts = [], depth = 0;
    while (!this.is('eof')) {
      var t = this.peek();
      if (t.k === 'special' && (t.v === '(' || t.v === '[')) depth++;
      if (t.k === 'special' && (t.v === ')' || t.v === ']')) { if (!depth) break; depth--; }
      if (!depth && (t.k === 'special' && (t.v === ';' || t.v === '}' || t.v === ',') || t.k === 'resop' && (t.v === '=' || t.v === '|') || t.k === 'res' && t.v !== 'forall')) break;
      parts.push(t.v); this.p++;
    }
    return parts.join(' ');
  };
  PP.dataDecl = function () {
    var line = this.next().line;
    if (!this.is('conid')) this.fail('expected a type name after data');
    var tname = this.next().v;
    while (this.is('varid')) this.p++;
    var cons = [], deriving = [];
    if (this.isOp('=')) {
      this.p++;
      var idx = 0;
      for (;;) {
        var cname, fields = null, ftypes = [], arity = 0;
        if (this.is('conid')) {
          cname = this.next().v;
          if (this.isSp('{') && !this.peek().virtual) {
            this.p++; fields = [];
            while (!this.eatSp('}')) {
              var names = [this.next().v];
              while (this.eatSp(',')) names.push(this.next().v);
              this.expectOp('::');
              var ty = this.typeText();
              names.forEach(function (nm) { fields.push(nm); ftypes.push(ty); });
              this.eatSp(',');
            }
            arity = fields.length;
          } else {
            while (this.is('conid') || this.is('varid') || this.isSp('(') || this.isSp('[') || this.isOp('!')) {
              if (this.isOp('!')) { this.p++; continue; }
              if (this.isSp('(') || this.isSp('[')) { var open = this.next().v, close = open === '(' ? ')' : ']', d = 1, txt = open; while (d) { var tk = this.next(); if (tk.v === open) d++; if (tk.v === close) d--; txt += ' ' + tk.v; } ftypes.push(txt); }
              else ftypes.push(this.next().v);
              arity++;
            }
          }
        } else if (this.is('varid') || this.isSp('(')) {
          // infix constructor: a :+ b
          this.typeArgSkip(); if (!this.is('consym')) this.fail(); cname = this.next().v; this.typeArgSkip(); arity = 2;
        } else this.fail('expected a constructor name');
        if (this.is('consym')) { cname = this.next().v; this.typeArgSkip(); arity = 2; }
        defCon(tname, cname, arity, idx++, fields, ftypes);
        if (this.isOp('|')) { this.p++; continue; }
        break;
      }
    }
    if (this.isRes('deriving')) {
      this.p++;
      if (this.eatSp('(')) { while (!this.eatSp(')')) { var dt = this.next(); if (dt.k === 'conid') deriving.push(dt.v); } }
      else deriving.push(this.next().v);
    }
    TYPES[tname].deriving = deriving;
    return { k: 'data', name: tname, line: line };
  };
  PP.typeArgSkip = function () { if (this.isSp('(')) { var d = 0; do { var t = this.next(); if (t.v === '(') d++; if (t.v === ')') d--; } while (d); } else this.p++; };
  PP.classDecl = function () {
    var line = this.next().line;
    this.typeText();
    var cname = null;
    // the class name is the last conid before where — we re-scan tokens backwards
    for (var k = this.p - 1; k >= 0; k--) { if (this.t[k].k === 'conid') { cname = this.t[k].v; } if (this.t[k].k === 'res' && this.t[k].v === 'class') break; }
    var methods = [], defaults = [];
    if (this.isRes('where')) {
      this.p++;
      var self = this;
      this.block(function () { var d = self.decl(); if (d && d.k === 'sig') methods = methods.concat(d.names); else if (d) defaults.push(d); return d; });
    }
    return { k: 'class', name: cname, methods: methods, defaults: defaults, line: line };
  };
  PP.instanceDecl = function () {
    var line = this.next().line, start = this.p;
    var txt = this.typeText().replace(/^.*=>\s*/, '');
    void start;
    var parts = txt.replace(/[()]/g, ' ').trim().split(/\s+/), cls = parts[0], ty = parts[1] === '[' ? '[]' : parts[1];
    var decls = [];
    if (this.isRes('where')) { this.p++; decls = this.block(this.decl).filter(Boolean); }
    return { k: 'instance', cls: cls, type: ty, decls: decls, line: line };
  };
  // declarations: signature, function equation, pattern binding
  PP.decl = function () {
    var line = this.peek().line, save = this.p;
    // type signature: names :: type
    if (this.is('varid') || this.isSp('(') && (this.is('varsym', undefined, 1) || this.is('consym', undefined, 1)) && this.isSp(')', 2)) {
      var names = [], k = this.p, ok = true;
      for (;;) {
        if (this.t[k].k === 'varid') { names.push(this.t[k].v); k++; }
        else if (this.t[k].v === '(' && (this.t[k + 1].k === 'varsym' || this.t[k + 1].k === 'consym') && this.t[k + 2].v === ')') { names.push(this.t[k + 1].v); k += 3; }
        else { ok = false; break; }
        if (this.t[k].v === ',') { k++; continue; }
        break;
      }
      if (ok && this.t[k].k === 'resop' && this.t[k].v === '::') { this.p = k + 1; var ty = this.typeText(); return { k: 'sig', names: names, type: ty, line: line }; }
    }
    // function definition?
    var name = null, pats = [];
    if (this.is('varid') && !this.is('varsym', undefined, 1) && !this.is('consym', undefined, 1) && !this.isSp('`', 1) && !this.isOp('=', 1) || this.is('varid') && this.isOp('=', 1) || this.isSp('(') && this.is('varsym', undefined, 1) && this.isSp(')', 2)) {
      if (this.isSp('(')) { this.p++; name = this.next().v; this.p++; }
      else name = this.next().v;
      while (!this.isOp('=') && !this.isOp('|')) pats.push(this.apat());
    } else {
      // infix definition  x `op` y = ...   or  x <+> y = ...   or a pattern binding
      var lhs = this.pattern();
      if (this.is('varsym') || this.isSp('`')) {
        var op; if (this.eatSp('`')) { op = this.next().v; this.expectSp('`'); } else op = this.next().v;
        name = op; pats = [lhs, this.pattern()];
      } else {
        var rhs0 = this.rhs('=');
        return { k: 'patbind', p: lhs, rhs: rhs0, line: line };
      }
    }
    var rhs = this.rhs('=');
    void save;
    return { k: 'eq', name: name, pats: pats, rhs: rhs, line: line };
  };
  PP.rhs = function (sep) {
    var r = { guards: null, body: null, where: null };
    if (this.isOp('|')) {
      r.guards = [];
      while (this.isOp('|')) { this.p++; var g = this.guardQuals(); this.expectOp(sep); r.guards.push({ g: g, e: this.expr() }); while (this.isSp(';') && this.isOp('|', 1)) this.p++; }
    } else { this.expectOp(sep); r.body = this.expr(); }
    if (this.isRes('where') || (this.isSp(';') && this.isRes('where', 1) && false)) { this.p++; r.where = this.block(this.decl).filter(Boolean); }
    return r;
  };
  PP.guardQuals = function () { var qs = [this.qual()]; while (this.eatSp(',')) qs.push(this.qual()); return qs; };
  PP.qual = function () {
    if (this.isRes('let')) { this.p++; return { k: 'qlet', ds: this.block(this.decl).filter(Boolean) }; }
    // pattern <- expr ?
    var save = this.p;
    try { var p = this.pattern(); if (this.isOp('<-')) { this.p++; return { k: 'gen', p: p, e: this.expr() }; } } catch (e) { if (!(e instanceof CErr)) throw e; }
    this.p = save;
    return { k: 'guard', e: this.expr() };
  };
  // patterns
  PP.pattern = function () {
    var left = this.pattern10();
    if (this.is('consym') || this.isOp(':')) { var op = this.next().v; var right = this.pattern(); return op === ':' ? { k: 'pcons', h: left, t: right } : { k: 'pcon', n: op, ps: [left, right] }; }
    return left;
  };
  PP.pattern10 = function () {
    if (this.is('conid') && !(this.isSp('{', 1) && !this.peek(1).virtual)) {
      var c = this.next().v, ps = [];
      while (this.startsApat()) ps.push(this.apat());
      return { k: 'pcon', n: c, ps: ps };
    }
    if (this.is('varsym', '-') && (this.is('int', undefined, 1) || this.is('float', undefined, 1))) { this.p++; var v = this.next().v; return { k: 'plit', v: -v }; }
    return this.apat();
  };
  PP.startsApat = function () { var t = this.peek(); return t.k === 'varid' || t.k === 'conid' || t.k === 'int' || t.k === 'float' || t.k === 'char' || t.k === 'str' || (t.k === 'special' && (t.v === '(' || t.v === '[')) || (t.k === 'res' && t.v === '_') || (t.k === 'resop' && t.v === '~') || (t.k === 'varsym' && t.v === '!'); };
  PP.apat = function () {
    var t = this.next();
    switch (t.k) {
      case 'varid': if (this.isOp('@')) { this.p++; return { k: 'pas', n: t.v, p: this.apat() }; } return { k: 'pvar', n: t.v };
      case 'conid': {
        if (this.isSp('{') && !this.peek().virtual) {
          this.p++; var fs = [];
          while (!this.eatSp('}')) { var f = this.next().v; if (this.isOp('=')) { this.p++; fs.push({ f: f, p: this.pattern() }); } else fs.push({ f: f, p: { k: 'pvar', n: f } }); this.eatSp(','); }
          return { k: 'prec', n: t.v, fs: fs };
        }
        return { k: 'pcon', n: t.v, ps: [] };
      }
      case 'int': case 'float': return { k: 'plit', v: t.v };
      case 'char': return { k: 'plit', v: t.v };
      case 'str': return { k: 'pstr', s: t.v };
      case 'res': if (t.v === '_') return { k: 'pwild' }; break;
      case 'resop': if (t.v === '~') return this.apat(); break;
      case 'varsym': if (t.v === '!') return this.apat(); break;
      case 'special':
        if (t.v === '(') {
          if (this.eatSp(')')) return { k: 'pcon', n: '()', ps: [] };
          var ps = [this.pattern()];
          while (this.eatSp(',')) ps.push(this.pattern());
          this.expectSp(')');
          return ps.length === 1 ? ps[0] : { k: 'ptuple', ps: ps };
        }
        if (t.v === '[') {
          var items = [];
          if (!this.eatSp(']')) { items.push(this.pattern()); while (this.eatSp(',')) items.push(this.pattern()); this.expectSp(']'); }
          return { k: 'plist', ps: items };
        }
    }
    this.p--; this.fail();
  };
  // expressions
  PP.expr = function () {
    var e = this.infixExpr();
    if (this.isOp('::')) { this.p++; var ty = this.typeText(); return { k: 'annot', e: e, ty: ty.trim() }; }
    return e;
  };
  PP.opTok = function () {
    var t = this.peek();
    if (t.k === 'varsym' || t.k === 'consym') return { name: t.v, len: 1 };
    if (t.k === 'resop' && t.v === ':') return { name: ':', len: 1 };
    if (t.k === 'special' && t.v === '`' && this.peek(2).v === '`') return { name: this.peek(1).v, len: 3, bt: true };
    return null;
  };
  PP.infixExpr = function () {
    // collect operands and operators then resolve fixity
    var items = [];
    if (this.is('varsym', '-')) { this.p++; items.push({ neg: true }); }
    items.push(this.lexpr());
    for (;;) {
      var o = this.opTok();
      if (!o) break;
      // stop before a right section close: (x +)
      if (this.isSp(')', o.len)) break;
      this.p += o.len;
      items.push({ op: o.name });
      if (this.is('varsym', '-')) { this.p++; items.push({ neg: true }); }
      items.push(this.lexpr());
    }
    return resolveFix(items);
  };
  function fixOf(op) { return FIX[op] || [9, 'l']; }
  function resolveFix(items) {
    // shunting-yard with negation
    var out = [], ops = [];
    function reduce() { var o = ops.pop(); if (o.neg) { out.push({ k: 'app', f: { k: 'var', n: 'negate' }, a: out.pop() }); return; } var r = out.pop(), l = out.pop(); out.push(mkOp(o.op, l, r)); }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.neg) { ops.push({ neg: true, prec: 6, assoc: 'l' }); continue; }
      if (it.op === undefined) { out.push(it); continue; }
      var f = fixOf(it.op);
      while (ops.length) {
        var top = ops[ops.length - 1], tp = top.prec;
        if (tp > f[0] || (tp === f[0] && f[1] === 'l' && top.assoc === 'l') || (top.neg && tp >= f[0])) reduce(); else break;
      }
      ops.push({ op: it.op, prec: f[0], assoc: f[1] });
    }
    while (ops.length) reduce();
    return out[0];
  }
  function mkOp(op, l, r) {
    if (op === ':') return { k: 'cons', h: l, t: r };
    if (op === '$') return { k: 'app', f: l, a: r };
    if (op === '&&' || op === '||') return { k: op === '&&' ? 'and' : 'or', l: l, r: r };
    var fn = /^[A-Z:]/.test(op) ? { k: 'con', n: op } : { k: 'var', n: op };
    return { k: 'app', f: { k: 'app', f: fn, a: l }, a: r };
  }
  PP.lexpr = function () {
    var t = this.peek();
    if (t.k === 'resop' && t.v === '\\') {
      this.p++; var ps = [];
      while (!this.isOp('->')) ps.push(this.apat());
      this.p++;
      return { k: 'lam', ps: ps, b: this.expr(), line: t.line };
    }
    if (t.k === 'res') {
      switch (t.v) {
        case 'let': { this.p++; var ds = this.block(this.decl).filter(Boolean); this.expectRes('in'); return { k: 'let', ds: ds, b: this.expr() }; }
        case 'if': { this.p++; var c = this.expr(); this.eatSp(';'); this.expectRes('then'); var a = this.expr(); this.eatSp(';'); this.expectRes('else'); return { k: 'if', c: c, t: a, e: this.expr() }; }
        case 'case': {
          this.p++; var e = this.expr(); this.expectRes('of'); var self = this;
          var alts = this.block(function () { var p = self.pattern(); return { p: p, rhs: self.rhs('->') }; });
          return { k: 'case', e: e, alts: alts, line: t.line };
        }
        case 'do': { this.p++; return { k: 'do', stmts: this.block(this.stmt), line: t.line }; }
      }
    }
    return this.fexpr();
  };
  PP.stmt = function () {
    if (this.isRes('let')) {
      this.p++; var ds = this.block(this.decl).filter(Boolean);
      if (this.isRes('in')) { this.p++; return { k: 'sexpr', e: { k: 'let', ds: ds, b: this.expr() } }; }
      return { k: 'slet', ds: ds };
    }
    var save = this.p;
    try { var p = this.pattern(); if (this.isOp('<-')) { this.p++; return { k: 'sbind', p: p, e: this.expr() }; } } catch (e) { if (!(e instanceof CErr)) throw e; }
    this.p = save;
    return { k: 'sexpr', e: this.expr() };
  };
  PP.startsAexp = function () {
    var t = this.peek();
    switch (t.k) {
      case 'varid': case 'conid': case 'int': case 'float': case 'char': case 'str': return true;
      case 'special': return t.v === '(' || t.v === '[';
      case 'res': return t.v === 'do' || t.v === 'let' || t.v === 'if' || t.v === 'case';
      case 'resop': return t.v === '\\';
    }
    return false;
  };
  PP.fexpr = function () {
    var f = this.aexpRec();
    while (this.startsAexp()) {
      var t = this.peek();
      if (t.k === 'res' || t.k === 'resop') { f = { k: 'app', f: f, a: this.lexpr() }; break; }
      f = { k: 'app', f: f, a: this.aexpRec() };
    }
    return f;
  };
  PP.aexpRec = function () {
    var e = this.aexp();
    // record construction / update
    while (this.isSp('{') && !this.peek().virtual) {
      this.p++; var fs = [];
      while (!this.eatSp('}')) { var f = this.next().v; this.expectOp('='); fs.push({ f: f, e: this.expr() }); this.eatSp(','); }
      e = e.k === 'con' ? { k: 'recon', n: e.n, fs: fs } : { k: 'recup', e: e, fs: fs };
    }
    return e;
  };
  PP.aexp = function () {
    var t = this.next();
    switch (t.k) {
      case 'varid': return { k: 'var', n: t.v, line: t.line };
      case 'conid': return { k: 'con', n: t.v, line: t.line };
      case 'int': return { k: 'lit', v: t.v };
      case 'float': return { k: 'lit', v: t.v };
      case 'char': return { k: 'lit', v: t.v };
      case 'str': return { k: 'str', s: t.v };
      case 'special':
        if (t.v === '(') return this.paren(t);
        if (t.v === '[') return this.bracket();
        break;
    }
    this.p--; this.fail();
  };
  PP.paren = function (t) {
    if (this.eatSp(')')) return { k: 'unit' };
    // (op)  (op e)  (,)  (- 1) ...
    var o = this.opTok();
    if (o && !(o.name === '-' && !this.isSp(')', 1))) {
      if (this.isSp(')', o.len)) { this.p += o.len + 1; return /^[A-Z:]/.test(o.name) && o.name !== ':' ? { k: 'con', n: o.name } : o.name === ':' ? { k: 'var', n: '(:)' } : { k: 'var', n: o.name }; }
      // right section (op e)
      this.p += o.len;
      var re = this.infixExpr(); this.expectSp(')');
      return { k: 'rsec', op: o.name, e: re };
    }
    if (this.isSp(',')) { var n = 1; while (this.eatSp(',')) n++; this.expectSp(')'); return { k: 'tupcon', n: n }; }
    var e = this.expr();
    if (this.isSp(')')) { this.p++; return e.k === 'app' || e.k === 'var' ? Object.assign({}, e, { paren: true }) : e; }
    if (this.isSp(',')) { var es = [e]; while (this.eatSp(',')) es.push(this.expr()); this.expectSp(')'); return { k: 'tuple', es: es }; }
    // left section (e op)
    var lo = this.opTok();
    if (lo && this.isSp(')', lo.len)) { this.p += lo.len + 1; return lo.name === ':' ? { k: 'app', f: { k: 'var', n: '(:)' }, a: e } : { k: 'app', f: /^[A-Z:]/.test(lo.name) ? { k: 'con', n: lo.name } : { k: 'var', n: lo.name }, a: e }; }
    void t;
    this.fail();
  };
  PP.bracket = function () {
    if (this.eatSp(']')) return { k: 'list', es: [] };
    var first = this.expr();
    if (this.isOp('..')) { this.p++; if (this.eatSp(']')) return { k: 'range', from: first }; var to = this.expr(); this.expectSp(']'); return { k: 'range', from: first, to: to }; }
    if (this.isOp('|')) {
      this.p++; var quals = [this.qual()];
      while (this.eatSp(',')) quals.push(this.qual());
      this.expectSp(']');
      return { k: 'comp', e: first, qs: quals };
    }
    var es = [first];
    if (this.eatSp(',')) {
      es.push(this.expr());
      if (this.isOp('..')) { this.p++; if (this.eatSp(']')) return { k: 'range', from: first, then: es[1] }; var to2 = this.expr(); this.expectSp(']'); return { k: 'range', from: first, then: es[1], to: to2 }; }
      while (this.eatSp(',')) es.push(this.expr());
    }
    this.expectSp(']');
    return { k: 'list', es: es };
  };

  /* ---------- environment ---------- */
  function Env(parent) { this.vars = new Map(); this.parent = parent; }
  Env.prototype.get = function (n) { for (var e = this; e; e = e.parent) { var v = e.vars.get(n); if (v !== undefined) return v; } return undefined; };

  /* ---------- interpreter ---------- */
  function Interp(stdin) {
    this.out = ''; this.steps = 0; this.t0 = Date.now(); this.input = stdin || ''; this.ip = 0; this.depth = 0;
    this.global = new Env(null);
    this.sigs = Object.create(null);
    this.classes = Object.create(null); // method -> class
    this.instances = Object.create(null); // method -> type -> fn
    this.classDefaults = Object.create(null);
    ENGINE = this;
    installPrelude(this);
  }
  var IP = Interp.prototype;
  IP.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new HErr('Time limit: your program ran for too long. A recursion probably never stops (or an infinite list is being used without take).'); };
  function typeOfVal(v) {
    if (typeof v === 'bigint') return 'Int';
    if (typeof v === 'number') return 'Double';
    if (typeof v === 'string') return 'Char';
    if (typeof v === 'boolean') return 'Bool';
    if (v === NIL || v instanceof Cons) return '[]';
    if (v instanceof Con) return v.c.type;
    if (v instanceof Tup) return v.xs.length ? '(,)' : '()';
    return '?';
  }
  IP.instanceFor = function (method, v) {
    var m = this.instances[method];
    if (!m) return null;
    var ty = typeOfVal(v);
    return m[ty] || (ty === 'Int' && m.Integer) || null;
  };
  IP.apply = function (f, x) {
    f = force(f);
    if (typeof f !== 'function') throw new HErr('cannot apply ' + show(f) + ' to an argument (it is not a function — check the number of arguments)');
    return f(x);
  };
  // build a thunk for an expression, evaluating cheap things right away
  IP.delay = function (e, env) {
    switch (e.k) {
      case 'lit': return e.v;
      case 'str': return strToList(e.s);
      case 'var': { var v = env.get(e.n); if (v !== undefined && !(v instanceof Thunk && !v.done) && !(v instanceof Lazy && !v.done)) return force(v); break; }
      case 'app': {
        // speculate simple arithmetic on evaluated numbers
        if (e.f.k === 'app' && e.f.f.k === 'var' && /^[-+*]$/.test(e.f.f.n) && env.get(e.f.f.n) === this.prim[e.f.f.n]) {
          var a = this.cheap(e.f.a, env), b = a === undefined ? undefined : this.cheap(e.a, env);
          if (a !== undefined && b !== undefined) return arith(e.f.f.n, a, b);
        }
        break;
      }
      case 'lam': case 'con': case 'unit': return this.eval(e, env);
    }
    return new Thunk(e, env);
  };
  IP.cheap = function (e, env) {
    if (e.k === 'lit' && isNum(e.v)) return e.v;
    if (e.k === 'var') { var v = env.get(e.n); if (v === undefined) return undefined; if (v instanceof Thunk) { if (!v.done) return undefined; v = v.val; } if (v instanceof Lazy) { if (!v.done) return undefined; v = v.val; } return isNum(v) ? v : undefined; }
    if (e.k === 'app' && e.f.k === 'app' && e.f.f.k === 'var' && /^[-+*]$/.test(e.f.f.n) && env.get(e.f.f.n) === this.prim[e.f.f.n]) { var a = this.cheap(e.f.a, env); if (a === undefined) return undefined; var b = this.cheap(e.a, env); if (b === undefined) return undefined; return arith(e.f.f.n, a, b); }
    return undefined;
  };
  IP.eval = function (e, env) {
    for (;;) {
      this.tick();
      switch (e.k) {
        case 'lit': return e.v;
        case 'str': return strToList(e.s);
        case 'unit': return UNIT;
        case 'var': {
          var v = env.get(e.n);
          if (v === undefined) throw new HErr('Variable not in scope: ' + e.n);
          return force(v);
        }
        case 'con': return this.conValue(e.n);
        case 'tupcon': { var n = e.n; return curryN(n, function (xs) { return new Tup(xs); }); }
        case 'tuple': { var self = this, ee = env; return new Tup(e.es.map(function (x) { return self.delay(x, ee); })); }
        case 'list': { var self2 = this, e2 = env; return arrToList(e.es.map(function (x) { return self2.delay(x, e2); })); }
        case 'cons': return new Cons(this.delay(e.h, env), this.delay(e.t, env));
        case 'and': { var l = force(this.delay(e.l, env)); if (l !== true && l !== false) throw new HErr('&& expects Bool values'); if (!l) return false; e = e.r; continue; }
        case 'or': { var l2 = force(this.delay(e.l, env)); if (l2 !== true && l2 !== false) throw new HErr('|| expects Bool values'); if (l2) return true; e = e.r; continue; }
        case 'if': { var c = force(this.delay(e.c, env)); if (c !== true && c !== false) throw new HErr('the condition of an if must be a Bool, got ' + show(c)); e = c ? e.t : e.e; continue; }
        case 'let': { env = this.bindDecls(e.ds, env); e = e.b; continue; }
        case 'lam': return this.makeFun([{ pats: e.ps, rhs: { body: e.b } }], env, 'lambda', null);
        case 'rsec': { var op = this.lookupOp(e.op, env), arg = this.delay(e.e, env), self3 = this; return function (x) { return self3.apply(self3.apply(op, x), arg); }; }
        case 'case': {
          var scr = this.delay(e.e, env), found = null;
          for (var i = 0; i < e.alts.length; i++) {
            var benv = new Env(env);
            if (!this.match(e.alts[i].p, scr, benv)) continue;
            var sel = this.selectRhs(e.alts[i].rhs, benv);
            if (sel) { found = sel; break; }
          }
          if (!found) throw new HErr('Non-exhaustive patterns in case' + (e.line ? ' (line ' + e.line + ')' : ''));
          e = found.e; env = found.env; continue;
        }
        case 'do': return this.evalDo(e.stmts, env);
        case 'range': return this.range(e, env);
        case 'comp': return this.comp(e.e, e.qs, 0, env, NIL);
        case 'annot': return this.annot(force(this.delay(e.e, env)), e.ty);
        case 'recon': return this.recon(e, env);
        case 'recup': return this.recup(e, env);
        case 'app': {
          // flatten spine
          var args = [], h = e;
          while (h.k === 'app') { args.push(h.a); h = h.f; }
          args.reverse();
          var fv = this.eval(h, env);
          var self4 = this, envA = env, thunks = args.map(function (a) { return self4.delay(a, envA); });
          // tail call into a user function?
          if (typeof fv === 'function' && fv.uf && fv.pre.length + thunks.length === fv.uf.arity && !fv.uf.resultCoerce) {
            var all = fv.pre.concat(thunks);
            var target = this.selectEq(fv.uf, all);
            e = target.e; env = target.env; continue;
          }
          for (var k = 0; k < thunks.length; k++) { fv = force(fv); if (typeof fv !== 'function') throw new HErr('cannot apply ' + show(fv) + ' to an argument (too many arguments?)'); fv = fv(thunks[k]); }
          return force(fv);
        }
      }
      throw new HErr('cannot evaluate expression of kind ' + e.k);
    }
  };
  IP.lookupOp = function (op, env) { var v = env.get(op === ':' ? '(:)' : op); if (v === undefined) { if (CONS_INFO[op]) return this.conValue(op); throw new HErr('Variable not in scope: (' + op + ')'); } return v; };
  IP.conValue = function (name) {
    if (name === 'True') return true;
    if (name === 'False') return false;
    var c = CONS_INFO[name];
    if (!c) throw new HErr('Data constructor not in scope: ' + name);
    if (!c.arity) return c.zero || (c.zero = new Con(c, []));
    var self = this;
    return curryN(c.arity, function (xs) { return new Con(c, xs.map(function (x, i) { return self.coerceType(x, c.ftypes[i]); })); });
  };
  IP.coerceType = function (x, ty) {
    if (!ty) return x;
    if (/^(Double|Float)$/.test(ty)) return lazy(function () { return toDouble(x); });
    return x;
  };
  IP.annot = function (v, ty) {
    if (/^(Double|Float)$/.test(ty)) { if (isNum(v)) return Number(v); }
    if (/^(Int|Integer)$/.test(ty) && typeof v === 'number') throw new HErr('No instance for (Fractional Int): a decimal number can\'t be an ' + ty + ' (use round, floor or truncate)');
    if (/^\[(Double|Float)\]$/.test(ty)) return mapList(v, function (x) { return toDouble(x); });
    return v;
  };
  IP.recon = function (e, env) {
    var c = CONS_INFO[e.n];
    if (!c || !c.fields) throw new HErr('Constructor ' + e.n + ' does not have fields');
    var args = c.fields.map(function () { return lazy(function () { throw new HErr('Missing field in record construction'); }); }), self = this;
    e.fs.forEach(function (f) { var i = c.fields.indexOf(f.f); if (i < 0) throw new HErr('Constructor ' + e.n + ' does not have field ' + f.f); args[i] = self.coerceType(self.delay(f.e, env), c.ftypes[i]); });
    return new Con(c, args);
  };
  IP.recup = function (e, env) {
    var v = force(this.delay(e.e, env));
    if (!(v instanceof Con) || !v.c.fields) throw new HErr('record update on a value that is not a record');
    var args = v.args.slice(), self = this;
    e.fs.forEach(function (f) { var i = v.c.fields.indexOf(f.f); if (i < 0) throw new HErr('No constructor has field ' + f.f); args[i] = self.coerceType(self.delay(f.e, env), v.c.ftypes[i]); });
    return new Con(v.c, args);
  };
  /* functions */
  function curryN(n, fn, pre) {
    pre = pre || [];
    var f = function (x) { var a = pre.concat([x]); if (a.length < n) return curryN(n, fn, a); return fn(a); };
    return f;
  }
  IP.makeFun = function (eqs, env, name, sig) {
    var arity = eqs[0].pats.length;
    eqs.forEach(function (q) { if (q.pats.length !== arity) throw new CErr('Equations for \'' + name + '\' have different numbers of arguments', q.line); });
    var info = { eqs: eqs, env: env, name: name, arity: arity, argTypes: null, resultCoerce: false };
    if (sig) { var parts = splitArrows(sig); info.argTypes = parts.slice(0, arity); var res = parts.slice(arity).join(' -> '); info.resultCoerce = /^(Double|Float)$/.test(res.trim()); info.listRes = /^\[(Double|Float)\]$/.test(res.trim()); if (info.listRes) info.resultCoerce = true; }
    if (arity === 0) return null;
    return this.ufun(info, []);
  };
  IP.ufun = function (info, pre) {
    var self = this;
    var f = function (x) {
      var a = pre.concat([x]);
      if (a.length < info.arity) return self.ufun(info, a);
      if (++self.depth > 20000) { self.depth = 0; throw new HErr('stack overflow (too much recursion — does your function have a base case?)'); }
      try {
        var t = self.selectEq(info, a), r = self.eval(t.e, t.env);
        if (info.resultCoerce) r = info.listRes ? mapList(r, toDouble) : isNum(r) ? Number(r) : r;
        return r;
      } finally { self.depth--; }
    };
    f.uf = info; f.pre = pre;
    return f;
  };
  function splitArrows(ty) {
    ty = ty.replace(/^.*=>/, '').trim();
    var parts = [], depth = 0, cur = '';
    for (var i = 0; i < ty.length; i++) {
      var c = ty[i];
      if (c === '(' || c === '[') depth++;
      if (c === ')' || c === ']') depth--;
      if (!depth && ty.substr(i, 2) === '->') { parts.push(cur.trim()); cur = ''; i++; continue; }
      cur += c;
    }
    parts.push(cur.trim());
    return parts;
  }
  IP.selectEq = function (info, args) {
    if (info.argTypes) args = args.map(function (a, i) { var ty = info.argTypes[i]; if (/^(Double|Float)$/.test(ty)) return lazy(function () { return toDouble(a); }); return a; });
    for (var i = 0; i < info.eqs.length; i++) {
      var q = info.eqs[i], env = new Env(info.env), ok = true;
      for (var j = 0; j < q.pats.length; j++) if (!this.match(q.pats[j], args[j], env)) { ok = false; break; }
      if (!ok) continue;
      var sel = this.selectRhs(q.rhs, env);
      if (sel) return sel;
    }
    throw new HErr('Non-exhaustive patterns in function ' + info.name);
  };
  IP.selectRhs = function (rhs, env) {
    if (rhs.where) env = this.bindDecls(rhs.where, env);
    if (!rhs.guards) return { e: rhs.body, env: env };
    for (var i = 0; i < rhs.guards.length; i++) {
      var g = rhs.guards[i], genv = this.guardOk(g.g, env);
      if (genv) return { e: g.e, env: genv };
    }
    return null;
  };
  IP.guardOk = function (qs, env) {
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (q.k === 'guard') { var c = force(this.delay(q.e, env)); if (c !== true && c !== false) throw new HErr('a guard must be a Bool, got ' + show(c)); if (!c) return null; }
      else if (q.k === 'qlet') env = this.bindDecls(q.ds, env);
      else if (q.k === 'gen') { var e2 = new Env(env); if (!this.match(q.p, this.delay(q.e, env), e2)) return null; env = e2; }
    }
    return env;
  };
  /* declarations (let / where / top level): recursive bindings */
  IP.bindDecls = function (decls, parent, target) {
    var env = target || new Env(parent), self = this, groups = [], byName = Object.create(null), sigs = Object.create(null);
    decls.forEach(function (d) {
      if (!d) return;
      if (d.k === 'sig') { d.names.forEach(function (n) { sigs[n] = d.type; }); return; }
      if (d.k === 'eq') {
        var g = byName[d.name];
        if (!g || groups[groups.length - 1] !== g) {
          if (g) throw new CErr('Multiple declarations of \'' + d.name + '\' (keep all the equations of a function together)', d.line);
          g = byName[d.name] = { k: 'fun', name: d.name, eqs: [] }; groups.push(g);
        }
        g.eqs.push({ pats: d.pats, rhs: d.rhs, line: d.line });
        return;
      }
      if (d.k === 'patbind') groups.push(d);
    });
    groups.forEach(function (g) {
      if (g.k === 'fun') {
        if (g.eqs[0].pats.length === 0) {
          if (g.eqs.length > 1) throw new CErr('Multiple declarations of \'' + g.name + '\'', g.eqs[1].line);
          var rhs = g.eqs[0].rhs, ty = sigs[g.name];
          env.vars.set(g.name, lazy(function () {
            var sel = self.selectRhs(rhs, env);
            if (!sel) throw new HErr('Non-exhaustive guards in ' + g.name);
            var v = self.eval(sel.e, sel.env);
            if (ty) v = self.annot(v, ty.trim());
            return v;
          }));
        } else env.vars.set(g.name, self.makeFun(g.eqs, env, g.name, sigs[g.name]));
      } else {
        // pattern binding: lazily match
        var cell = lazy(function () { var sel = self.selectRhs(g.rhs, env); var val = self.delay(sel.e, sel.env); var e2 = new Env(null); if (!self.match(g.p, val, e2)) throw new HErr('Irrefutable pattern failed'); return e2; });
        patVars(g.p).forEach(function (n) { env.vars.set(n, lazy(function () { return force(force(cell).vars.get(n)); })); });
      }
    });
    return env;
  };
  function patVars(p, acc) {
    acc = acc || [];
    switch (p.k) {
      case 'pvar': acc.push(p.n); break;
      case 'pas': acc.push(p.n); patVars(p.p, acc); break;
      case 'pcon': case 'ptuple': case 'plist': p.ps.forEach(function (x) { patVars(x, acc); }); break;
      case 'pcons': patVars(p.h, acc); patVars(p.t, acc); break;
      case 'prec': p.fs.forEach(function (f) { patVars(f.p, acc); }); break;
    }
    return acc;
  }
  /* pattern matching */
  IP.match = function (p, v, env) {
    switch (p.k) {
      case 'pvar': env.vars.set(p.n, v); return true;
      case 'pwild': return true;
      case 'pas': env.vars.set(p.n, v); return this.match(p.p, v, env);
      case 'plit': { var x = force(v); if (typeof p.v === 'string') return x === p.v; if (!isNum(x)) return false; return Number(x) === Number(p.v); }
      case 'pstr': { var l = force(v), s = Array.from(p.s); for (var i = 0; i < s.length; i++) { if (!(l instanceof Cons) || force(l.h) !== s[i]) return false; l = force(l.t); } return l === NIL; }
      case 'ptuple': { var t = force(v); if (!(t instanceof Tup)) return false; for (var j = 0; j < p.ps.length; j++) if (!this.match(p.ps[j], t.xs[j], env)) return false; return true; }
      case 'plist': { var li = force(v); for (var k = 0; k < p.ps.length; k++) { if (!(li instanceof Cons)) return false; if (!this.match(p.ps[k], li.h, env)) return false; li = force(li.t); } return li === NIL; }
      case 'pcons': { var c = force(v); if (!(c instanceof Cons)) return false; return this.match(p.h, c.h, env) && this.match(p.t, c.t, env); }
      case 'pcon': {
        var cv = force(v);
        if (p.n === 'True') return cv === true;
        if (p.n === 'False') return cv === false;
        if (p.n === '()') return cv instanceof Tup && cv.xs.length === 0;
        if (!CONS_INFO[p.n]) throw new HErr('Data constructor not in scope: ' + p.n);
        if (!(cv instanceof Con) || cv.c.name !== p.n) return false;
        if (p.ps.length !== cv.c.arity) throw new HErr('The constructor \'' + p.n + '\' should have ' + cv.c.arity + ' argument' + (cv.c.arity === 1 ? '' : 's') + ', but has been given ' + p.ps.length);
        for (var q = 0; q < p.ps.length; q++) if (!this.match(p.ps[q], cv.args[q], env)) return false;
        return true;
      }
      case 'prec': {
        var rv = force(v);
        if (!(rv instanceof Con) || rv.c.name !== p.n) return false;
        for (var r = 0; r < p.fs.length; r++) { var fi = rv.c.fields.indexOf(p.fs[r].f); if (fi < 0) throw new HErr('Constructor ' + p.n + ' does not have field ' + p.fs[r].f); if (!this.match(p.fs[r].p, rv.args[fi], env)) return false; }
        return true;
      }
    }
    throw new HErr('bad pattern');
  };
  /* ranges and comprehensions */
  IP.range = function (e, env) {
    var from = force(this.delay(e.from, env)), then = e.then ? force(this.delay(e.then, env)) : undefined, to = e.to ? force(this.delay(e.to, env)) : undefined;
    if (typeof from === 'string') { var a = from.codePointAt(0), b = to === undefined ? 0x10ffff : to.codePointAt(0), st = then === undefined ? 1 : then.codePointAt(0) - a; return charRange(a, b, st); }
    if (from instanceof Con) {
      var cons = TYPES[from.c.type].cons, i0 = from.c.index, i1 = to instanceof Con ? to.c.index : cons.length - 1, s2 = then instanceof Con ? then.c.index - i0 : 1, out = [];
      for (var i = i0; s2 > 0 ? i <= i1 : i >= i1; i += s2) out.push(this.conValue(cons[i].name));
      return arrToList(out);
    }
    if (typeof from === 'boolean') { var bs = []; for (var bb = from ? 1 : 0; bb <= (to === undefined ? 1 : to ? 1 : 0); bb++) bs.push(!!bb); return arrToList(bs); }
    if (!isNum(from)) throw new HErr('No instance for (Enum ' + typeOfVal(from) + ')');
    var isD = typeof from === 'number' || typeof then === 'number' || typeof to === 'number';
    if (isD) {
      var f = Number(from), step = then === undefined ? 1 : Number(then) - f, lim = to === undefined ? Infinity : Number(to) + step / 2;
      return numRange(f, step, lim, true);
    }
    var stepI = then === undefined ? 1n : then - from;
    return intRange(from, stepI, to);
  };
  function intRange(x, step, to) {
    if (to !== undefined && (step > 0n ? x > to : step < 0n ? x < to : false)) return NIL;
    return new Cons(x, lazy(function () { return intRange(x + step, step, to); }));
  }
  function numRange(x, step, lim, d) { if (step >= 0 ? x > lim : x < lim) return NIL; return new Cons(x, lazy(function () { return numRange(x + step, step, lim, d); })); }
  function charRange(a, b, st) { if (st >= 0 ? a > b : a < b) return NIL; return new Cons(String.fromCodePoint(a), lazy(function () { return charRange(a + st, b, st); })); }
  IP.comp = function (e, qs, i, env, rest) {
    var self = this;
    if (i === qs.length) return new Cons(this.delay(e, env), rest);
    var q = qs[i];
    if (q.k === 'guard') { var c = force(this.delay(q.e, env)); return c ? this.comp(e, qs, i + 1, env, rest) : force(rest); }
    if (q.k === 'qlet') return this.comp(e, qs, i + 1, this.bindDecls(q.ds, env), rest);
    // generator: walk the list lazily
    var walk = function (l) {
      l = force(l);
      while (l instanceof Cons) {
        self.tick();
        var e2 = new Env(env);
        if (self.match(q.p, l.h, e2)) {
          var tail = l.t;
          return self.comp(e, qs, i + 1, e2, lazy(function () { return walk(tail); }));
        }
        l = force(l.t);
      }
      return force(rest);
    };
    return walk(this.delay(q.e, env));
  };
  /* do notation */
  IP.evalDo = function (stmts, env) {
    if (!stmts.length) throw new HErr('Empty \'do\' block');
    var last = stmts[stmts.length - 1];
    if (last.k !== 'sexpr') throw new HErr('The last statement in a \'do\' block must be an expression');
    // decide the monad from the first statement with an expression
    var self = this, probeEnv = env, firstVal = null;
    for (var i = 0; i < stmts.length; i++) {
      if (stmts[i].k === 'slet') { probeEnv = this.bindDecls(stmts[i].ds, probeEnv); continue; }
      firstVal = force(this.delay(stmts[i].e, probeEnv)); break;
    }
    if (firstVal instanceof IOA) return new IOA(function () { return self.runDoIO(stmts, env); });
    if (firstVal === NIL || firstVal instanceof Cons) return this.runDoList(stmts, 0, env);
    if (firstVal instanceof Con && firstVal.c.type === 'Maybe' || firstVal instanceof Con && firstVal.c.type === 'Either') return this.runDoMaybe(stmts, env);
    return new IOA(function () { return self.runDoIO(stmts, env); });
  };
  IP.runDoIO = function (stmts, env) {
    var r = UNIT;
    for (var i = 0; i < stmts.length; i++) {
      var s = stmts[i];
      if (s.k === 'slet') { env = this.bindDecls(s.ds, env); continue; }
      var act = force(this.delay(s.e, env));
      if (!(act instanceof IOA)) throw new HErr('Couldn\'t match expected type \'IO a\' with ' + typeOfVal(act) + ' in a do block (line ' + (s.e.line || '?') + '). Every line of main\'s do block must be an IO action like putStrLn, print or return.');
      r = act.run();
      if (s.k === 'sbind') { var e2 = new Env(env); if (!this.match(s.p, r, e2)) throw new HErr('Pattern match failure in do expression'); env = e2; }
    }
    return r;
  };
  function unRet(v) { v = force(v); if (v instanceof IOA && v.ret !== undefined) return { ret: v.ret }; return null; }
  IP.runDoList = function (stmts, i, env) {
    var s = stmts[i], self = this;
    if (s.k === 'slet') return this.runDoList(stmts, i + 1, this.bindDecls(s.ds, env));
    var v = force(this.delay(s.e, env)), r = unRet(v);
    var lst = r ? new Cons(r.ret, NIL) : v;
    if (i === stmts.length - 1) return lst;
    var parts = listToArr(lst).map(function (x) { var e2 = new Env(env); if (s.k === 'sbind' && !self.match(s.p, x, e2)) return NIL; return self.runDoList(stmts, i + 1, e2); });
    return concatLists(parts);
  };
  IP.runDoMaybe = function (stmts, env) {
    for (var i = 0; i < stmts.length; i++) {
      var s = stmts[i];
      if (s.k === 'slet') { env = this.bindDecls(s.ds, env); continue; }
      var v = force(this.delay(s.e, env)), r = unRet(v);
      if (r) v = just(r.ret);
      if (i === stmts.length - 1) return v;
      if (v.c.name === 'Nothing' || v.c.name === 'Left') return v;
      if (s.k === 'sbind') { var e2 = new Env(env); if (!this.match(s.p, v.args[0], e2)) return NOTHING; env = e2; }
    }
  };
  function concatLists(parts) { var out = []; parts.forEach(function (p) { out = out.concat(listToArr(p)); }); return arrToList(out); }
  function mapList(l, f) { return lazy(function () { var c = force(l); if (c === NIL) return NIL; return new Cons(lazy(function () { return f(c.h); }), mapList(c.t, f)); }); }

  /* ---------- Prelude ---------- */
  function installPrelude(I) {
    var g = I.global.vars;
    I.prim = {};
    function def(name, n, fn) { var f = n === 0 ? fn() : curryN(n, function (a) { return fn.apply(null, a); }); g.set(name, f); I.prim[name] = f; }
    function F(x) { return force(x); }
    function ioa(fn) { return new IOA(fn); }
    function ret(x) { var a = new IOA(function () { return x; }); a.ret = x; return a; }
    function fn1(f) { return function (x) { return I.apply(f, x); }; }
    function call(f) { var r = force(f); for (var i = 1; i < arguments.length; i++) r = force(I.apply(r, arguments[i])); return r; }
    function needList(x, who) { x = F(x); if (x !== NIL && !(x instanceof Cons)) throw new HErr(who + ': expected a list, got ' + show(x)); return x; }
    function intOf(x, who) { x = F(x); if (typeof x !== 'bigint') { if (typeof x === 'number') throw new HErr('No instance for (Integral Double) arising from a use of \'' + who + '\' (it needs whole numbers — use round/floor/truncate first)'); throw new HErr(who + ': expected a whole number'); } return x; }
    // arithmetic
    def('+', 2, function (a, b) { return arith('+', a, b); });
    def('-', 2, function (a, b) { return arith('-', a, b); });
    def('*', 2, function (a, b) { return arith('*', a, b); });
    def('/', 2, function (a, b) { var x = toDouble(num(a)), y = toDouble(num(b)); return x / y; });
    def('negate', 1, function (a) { a = num(a); return -a; });
    def('abs', 1, function (a) { a = num(a); return a < 0 ? -a : a; });
    def('signum', 1, function (a) { a = num(a); return typeof a === 'bigint' ? (a > 0n ? 1n : a < 0n ? -1n : 0n) : Math.sign(a); });
    def('subtract', 2, function (a, b) { return arith('-', b, a); });
    def('div', 2, function (a, b) { a = intOf(a, 'div'); b = intOf(b, 'div'); if (b === 0n) throw new HErr('divide by zero'); var q = a / b; if (a % b !== 0n && (a < 0n) !== (b < 0n)) q -= 1n; return q; });
    def('mod', 2, function (a, b) { a = intOf(a, 'mod'); b = intOf(b, 'mod'); if (b === 0n) throw new HErr('divide by zero'); var r = a % b; if (r !== 0n && (r < 0n) !== (b < 0n)) r += b; return r; });
    def('quot', 2, function (a, b) { a = intOf(a, 'quot'); b = intOf(b, 'quot'); if (b === 0n) throw new HErr('divide by zero'); return a / b; });
    def('rem', 2, function (a, b) { a = intOf(a, 'rem'); b = intOf(b, 'rem'); if (b === 0n) throw new HErr('divide by zero'); return a % b; });
    def('divMod', 2, function (a, b) { return new Tup([call(g.get('div'), a, b), call(g.get('mod'), a, b)]); });
    def('quotRem', 2, function (a, b) { return new Tup([call(g.get('quot'), a, b), call(g.get('rem'), a, b)]); });
    def('^', 2, function (a, b) { a = num(a); b = intOf(b, '^'); if (b < 0n) throw new HErr('Negative exponent'); return typeof a === 'bigint' ? a ** b : Math.pow(a, Number(b)); });
    def('**', 2, function (a, b) { return Math.pow(toDouble(a), toDouble(b)); });
    def('^^', 2, function (a, b) { return Math.pow(toDouble(a), Number(num(b))); });
    def('gcd', 2, function (a, b) { a = intOf(a, 'gcd'); b = intOf(b, 'gcd'); if (a < 0n) a = -a; if (b < 0n) b = -b; while (b) { var t = a % b; a = b; b = t; } return a; });
    def('lcm', 2, function (a, b) { a = intOf(a, 'lcm'); b = intOf(b, 'lcm'); if (!a || !b) return 0n; var x = a, y = b; while (y) { var t = x % y; x = y; y = t; } var r = a / x * b; return r < 0n ? -r : r; });
    def('even', 1, function (a) { return intOf(a, 'even') % 2n === 0n; });
    def('odd', 1, function (a) { return intOf(a, 'odd') % 2n !== 0n; });
    def('fromIntegral', 1, function (a) { return num(a); });
    def('fromInteger', 1, function (a) { return num(a); });
    def('toInteger', 1, function (a) { return num(a); });
    def('realToFrac', 1, function (a) { return toDouble(a); });
    def('sqrt', 1, function (a) { return Math.sqrt(toDouble(a)); });
    ['exp', 'log', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan'].forEach(function (f) { def(f, 1, function (a) { return Math[f](toDouble(a)); }); });
    def('logBase', 2, function (b, x) { return Math.log(toDouble(x)) / Math.log(toDouble(b)); });
    def('atan2', 2, function (y, x) { return Math.atan2(toDouble(y), toDouble(x)); });
    def('pi', 0, function () { return Math.PI; });
    def('truncate', 1, function (a) { a = num(a); return typeof a === 'bigint' ? a : BigInt(Math.trunc(a)); });
    def('floor', 1, function (a) { a = num(a); return typeof a === 'bigint' ? a : BigInt(Math.floor(a)); });
    def('ceiling', 1, function (a) { a = num(a); return typeof a === 'bigint' ? a : BigInt(Math.ceil(a)); });
    def('round', 1, function (a) { a = num(a); if (typeof a === 'bigint') return a; var r = Math.round(a); if (Math.abs(a % 1) === 0.5 && r % 2 !== 0) r -= 1; return BigInt(r); });
    def('max', 2, function (a, b) { return cmp(a, b) >= 0 ? F(a) : F(b); });
    def('min', 2, function (a, b) { return cmp(a, b) <= 0 ? F(a) : F(b); });
    def('succ', 1, function (a) { a = F(a); if (typeof a === 'string') return String.fromCodePoint(a.codePointAt(0) + 1); if (a instanceof Con) { var cs = TYPES[a.c.type].cons; if (a.c.index + 1 >= cs.length) throw new HErr('Prelude.Enum.' + a.c.type + '.succ: bad argument'); return I.conValue(cs[a.c.index + 1].name); } if (typeof a === 'boolean') return true; return arith('+', a, 1n); });
    def('pred', 1, function (a) { a = F(a); if (typeof a === 'string') return String.fromCodePoint(a.codePointAt(0) - 1); if (a instanceof Con) { var cs = TYPES[a.c.type].cons; if (a.c.index === 0) throw new HErr('Prelude.Enum.' + a.c.type + '.pred: bad argument'); return I.conValue(cs[a.c.index - 1].name); } return arith('-', a, 1n); });
    def('fromEnum', 1, function (a) { a = F(a); if (typeof a === 'string') return BigInt(a.codePointAt(0)); if (a instanceof Con) return BigInt(a.c.index); if (typeof a === 'boolean') return a ? 1n : 0n; return typeof a === 'number' ? BigInt(Math.trunc(a)) : a; });
    def('toEnum', 1, function (a) { return num(a); });
    def('minBound', 0, function () { return -9223372036854775808n; });
    def('maxBound', 0, function () { return 9223372036854775807n; });
    // comparison
    def('==', 2, function (a, b) { return eq(a, b); });
    def('/=', 2, function (a, b) { return !eq(a, b); });
    def('<', 2, function (a, b) { return cmp(a, b) < 0; });
    def('<=', 2, function (a, b) { return cmp(a, b) <= 0; });
    def('>', 2, function (a, b) { return cmp(a, b) > 0; });
    def('>=', 2, function (a, b) { return cmp(a, b) >= 0; });
    def('compare', 2, function (a, b) { return ordering(cmp(a, b)); });
    def('comparing', 3, function (f, a, b) { return ordering(cmp(I.apply(f, a), I.apply(f, b))); });
    def('not', 1, function (a) { return !F(a); });
    def('otherwise', 0, function () { return true; });
    def('&&', 2, function (a, b) { return F(a) && F(b); });
    def('||', 2, function (a, b) { return F(a) || F(b); });
    // functions
    def('id', 1, function (a) { return F(a); });
    def('const', 2, function (a) { return F(a); });
    def('flip', 3, function (f, a, b) { return call(f, b, a); });
    def('.', 3, function (f, gg, x) { return call(f, lazy(function () { return call(gg, x); })); });
    def('$', 2, function (f, x) { return call(f, x); });
    def('$!', 2, function (f, x) { F(x); return call(f, x); });
    def('seq', 2, function (a, b) { F(a); return F(b); });
    def('until', 3, function (p, f, x) { for (;;) { I.tick(); if (call(p, x)) return F(x); x = call(f, x); } });
    def('curry', 3, function (f, a, b) { return call(f, new Tup([a, b])); });
    def('uncurry', 2, function (f, t) { t = F(t); return call(f, t.xs[0], t.xs[1]); });
    def('error', 1, function (s) { throw new HErr(listToStr(s)); });
    def('errorWithoutStackTrace', 1, function (s) { throw new HErr(listToStr(s)); });
    def('undefined', 0, function () { return lazy(function () { throw new HErr('Prelude.undefined'); }); });
    def('fst', 1, function (t) { return F(F(t).xs[0]); });
    def('snd', 1, function (t) { return F(F(t).xs[1]); });
    def('(:)', 2, function (a, b) { return new Cons(a, b); });
    // show / read
    def('show', 1, function (a) { return strToList(show(a)); });
    def('read', 1, function (s) { return readValue(listToStr(s).trim()); });
    def('reads', 1, function (s) { try { return arrToList([new Tup([readValue(listToStr(s).trim()), NIL])]); } catch (e) { return NIL; } });
    // lists
    def('head', 1, function (l) { l = needList(l, 'head'); if (l === NIL) throw new HErr('Prelude.head: empty list'); return F(l.h); });
    def('tail', 1, function (l) { l = needList(l, 'tail'); if (l === NIL) throw new HErr('Prelude.tail: empty list'); return F(l.t); });
    def('last', 1, function (l) { var a = listToArr(l); if (!a.length) throw new HErr('Prelude.last: empty list'); return F(a[a.length - 1]); });
    def('init', 1, function (l) { var a = listToArr(l); if (!a.length) throw new HErr('Prelude.init: empty list'); return arrToList(a.slice(0, -1)); });
    def('null', 1, function (l) { return needList(l, 'null') === NIL; });
    def('length', 1, function (l) { var n = 0n; l = needList(l, 'length'); while (l instanceof Cons) { n++; l = F(l.t); I.tick(); } return n; });
    def('!!', 2, function (l, i) { i = intOf(i, '!!'); if (i < 0n) throw new HErr('Prelude.!!: negative index'); l = F(l); while (i > 0n) { if (l === NIL) throw new HErr('Prelude.!!: index too large'); l = F(l.t); i--; } if (l === NIL) throw new HErr('Prelude.!!: index too large'); return F(l.h); });
    def('++', 2, function (a, b) { return append(a, b); });
    function append(a, b) { a = F(a); if (a === NIL) return F(b); return new Cons(a.h, lazy(function () { return append(a.t, b); })); }
    def('reverse', 1, function (l) { var r = NIL; l = F(l); while (l instanceof Cons) { r = new Cons(l.h, r); l = F(l.t); I.tick(); } return r; });
    def('map', 2, function (f, l) { return mapL(f, l); });
    function mapL(f, l) { l = needList(l, 'map'); if (l === NIL) return NIL; return new Cons(lazy(function () { return call(f, l.h); }), lazy(function () { return mapL(f, l.t); })); }
    def('fmap', 2, function (f, x) { x = F(x); if (x === NIL || x instanceof Cons) return mapL(f, x); if (x instanceof Con && x.c.name === 'Just') return just(lazy(function () { return call(f, x.args[0]); })); if (x instanceof Con && x.c.name === 'Right') return new Con(CONS_INFO.Right, [lazy(function () { return call(f, x.args[0]); })]); if (x instanceof Con) return x; if (x instanceof IOA) return ioa(function () { var r = x.run(); return call(f, r); }); if (x instanceof Tup && x.xs.length === 2) return new Tup([x.xs[0], lazy(function () { return call(f, x.xs[1]); })]); throw new HErr('fmap: not a Functor'); });
    g.set('<$>', g.get('fmap')); I.prim['<$>'] = g.get('fmap');
    def('<$', 2, function (a, x) { return call(g.get('fmap'), function () { return F(a); }, x); });
    def('<*>', 2, function (mf, mx) { mf = F(mf); if (mf instanceof Con) { if (mf.c.name === 'Nothing') return mf; var x = F(mx); if (x.c.name === 'Nothing') return x; return just(lazy(function () { return call(mf.args[0], x.args[0]); })); } if (mf instanceof IOA) return ioa(function () { var f = mf.run(); return call(f, F(mx).run()); }); var fs = listToArr(mf), xs = listToArr(mx), out = []; fs.forEach(function (f) { xs.forEach(function (x) { out.push(lazy(function () { return call(f, x); })); }); }); return arrToList(out); });
    def('filter', 2, function (p, l) { return filterL(p, l); });
    function filterL(p, l) { for (;;) { l = needList(l, 'filter'); if (l === NIL) return NIL; I.tick(); if (call(p, l.h)) { var c = l; return new Cons(c.h, lazy(function () { return filterL(p, c.t); })); } l = l.t; } }
    def('foldr', 3, function (f, z, l) { return foldrL(f, z, l); });
    function foldrL(f, z, l) { l = needList(l, 'foldr'); if (l === NIL) return F(z); return call(f, l.h, lazy(function () { return foldrL(f, z, l.t); })); }
    def('foldl', 3, function (f, z, l) { var acc = z; l = needList(l, 'foldl'); while (l instanceof Cons) { acc = call(f, acc, l.h); l = F(l.t); } return F(acc); });
    g.set("foldl'", g.get('foldl'));
    def('foldr1', 2, function (f, l) { var a = listToArr(l); if (!a.length) throw new HErr('Prelude.foldr1: empty list'); var acc = a[a.length - 1]; for (var i = a.length - 2; i >= 0; i--) acc = call(f, a[i], acc); return F(acc); });
    def('foldl1', 2, function (f, l) { var a = listToArr(l); if (!a.length) throw new HErr('Prelude.foldl1: empty list'); var acc = a[0]; for (var i = 1; i < a.length; i++) acc = call(f, acc, a[i]); return F(acc); });
    def('scanl', 3, function (f, z, l) { var out = [z], acc = z; listToArr(l).forEach(function (x) { acc = call(f, acc, x); out.push(acc); }); return arrToList(out); });
    def('scanl1', 2, function (f, l) { var a = listToArr(l), out = []; a.forEach(function (x, i) { out.push(i ? call(f, out[i - 1], x) : x); }); return arrToList(out); });
    def('scanr', 3, function (f, z, l) { var a = listToArr(l), out = [z]; for (var i = a.length - 1; i >= 0; i--) out.unshift(call(f, a[i], out[0])); return arrToList(out); });
    def('sum', 1, function (l) { var s = 0n; l = needList(l, 'sum'); while (l instanceof Cons) { s = arith('+', s, l.h); l = F(l.t); I.tick(); } return s; });
    def('product', 1, function (l) { var s = 1n; l = needList(l, 'product'); while (l instanceof Cons) { s = arith('*', s, l.h); l = F(l.t); I.tick(); } return s; });
    def('maximum', 1, function (l) { var a = listToArr(l); if (!a.length) throw new HErr('Prelude.maximum: empty list'); return F(a.reduce(function (m, x) { return cmp(x, m) >= 0 ? x : m; })); });
    def('minimum', 1, function (l) { var a = listToArr(l); if (!a.length) throw new HErr('Prelude.minimum: empty list'); return F(a.reduce(function (m, x) { return cmp(x, m) < 0 ? x : m; })); });
    def('maximumBy', 2, function (f, l) { var a = listToArr(l); if (!a.length) throw new HErr('maximumBy: empty list'); return F(a.reduce(function (m, x) { return F(call(f, x, m)).c.name !== 'LT' ? x : m; })); });
    def('minimumBy', 2, function (f, l) { var a = listToArr(l); if (!a.length) throw new HErr('minimumBy: empty list'); return F(a.reduce(function (m, x) { return F(call(f, x, m)).c.name === 'LT' ? x : m; })); });
    def('and', 1, function (l) { l = F(l); while (l instanceof Cons) { if (!F(l.h)) return false; l = F(l.t); } return true; });
    def('or', 1, function (l) { l = F(l); while (l instanceof Cons) { if (F(l.h)) return true; l = F(l.t); } return false; });
    def('any', 2, function (p, l) { l = F(l); while (l instanceof Cons) { I.tick(); if (call(p, l.h)) return true; l = F(l.t); } return false; });
    def('all', 2, function (p, l) { l = F(l); while (l instanceof Cons) { I.tick(); if (!call(p, l.h)) return false; l = F(l.t); } return true; });
    def('elem', 2, function (x, l) { l = F(l); while (l instanceof Cons) { I.tick(); if (eq(x, l.h)) return true; l = F(l.t); } return false; });
    def('notElem', 2, function (x, l) { return !call(g.get('elem'), x, l); });
    def('take', 2, function (n, l) { return takeL(intOf(n, 'take'), l); });
    function takeL(n, l) { if (n <= 0n) return NIL; l = F(l); if (l === NIL) return NIL; return new Cons(l.h, lazy(function () { return takeL(n - 1n, l.t); })); }
    def('drop', 2, function (n, l) { n = intOf(n, 'drop'); l = F(l); while (n > 0n && l instanceof Cons) { l = F(l.t); n--; } return l; });
    def('splitAt', 2, function (n, l) { return new Tup([call(g.get('take'), n, l), lazy(function () { return call(g.get('drop'), n, l); })]); });
    def('takeWhile', 2, function (p, l) { return takeWhileL(p, l); });
    function takeWhileL(p, l) { l = F(l); if (l === NIL || !call(p, l.h)) return NIL; return new Cons(l.h, lazy(function () { return takeWhileL(p, l.t); })); }
    def('dropWhile', 2, function (p, l) { l = F(l); while (l instanceof Cons && call(p, l.h)) { l = F(l.t); I.tick(); } return l; });
    def('span', 2, function (p, l) { return new Tup([lazy(function () { return takeWhileL(p, l); }), lazy(function () { return call(g.get('dropWhile'), p, l); })]); });
    def('break', 2, function (p, l) { var np = function (x) { return !call(p, x); }; return new Tup([lazy(function () { return takeWhileL(np, l); }), lazy(function () { return call(g.get('dropWhile'), np, l); })]); });
    def('zip', 2, function (a, b) { return zipL(a, b); });
    function zipL(a, b) { a = F(a); if (a === NIL) return NIL; b = F(b); if (b === NIL) return NIL; return new Cons(new Tup([a.h, b.h]), lazy(function () { return zipL(a.t, b.t); })); }
    def('zip3', 3, function (a, b, c) { return zip3L(a, b, c); });
    function zip3L(a, b, c) { a = F(a); b = F(b); c = F(c); if (a === NIL || b === NIL || c === NIL) return NIL; return new Cons(new Tup([a.h, b.h, c.h]), lazy(function () { return zip3L(a.t, b.t, c.t); })); }
    def('zipWith', 3, function (f, a, b) { return zipWithL(f, a, b); });
    function zipWithL(f, a, b) { a = F(a); if (a === NIL) return NIL; b = F(b); if (b === NIL) return NIL; return new Cons(lazy(function () { return call(f, a.h, b.h); }), lazy(function () { return zipWithL(f, a.t, b.t); })); }
    def('zipWith3', 4, function (f, a, b, c) { var x = listToArr(a), y = listToArr(b), z = listToArr(c), n = Math.min(x.length, y.length, z.length), out = []; for (var i = 0; i < n; i++) out.push(call(f, x[i], y[i], z[i])); return arrToList(out); });
    def('unzip', 1, function (l) { var a = listToArr(l).map(F); return new Tup([arrToList(a.map(function (t) { return t.xs[0]; })), arrToList(a.map(function (t) { return t.xs[1]; }))]); });
    def('unzip3', 1, function (l) { var a = listToArr(l).map(F); return new Tup([0, 1, 2].map(function (k) { return arrToList(a.map(function (t) { return t.xs[k]; })); })); });
    def('lookup', 2, function (k, l) { l = F(l); while (l instanceof Cons) { var t = F(l.h); if (eq(k, t.xs[0])) return just(t.xs[1]); l = F(l.t); } return NOTHING; });
    def('concat', 1, function (l) { return concatL(l); });
    function concatL(l) { l = F(l); if (l === NIL) return NIL; return append(l.h, lazy(function () { return concatL(l.t); })); }
    def('concatMap', 2, function (f, l) { return concatL(mapL(f, l)); });
    def('iterate', 2, function (f, x) { return iterL(f, x); });
    function iterL(f, x) { return new Cons(x, lazy(function () { return iterL(f, lazy(function () { return call(f, x); })); })); }
    def('repeat', 1, function (x) { var c = new Cons(x, null); c.t = c; return c; });
    def('replicate', 2, function (n, x) { var k = Number(intOf(n, 'replicate')), out = []; for (var i = 0; i < k; i++) out.push(x); return arrToList(out); });
    def('cycle', 1, function (l) { var a = listToArr(l); if (!a.length) throw new HErr('Prelude.cycle: empty list'); var first = null, prev = null; a.forEach(function (x) { var c = new Cons(x, null); if (prev) prev.t = c; else first = c; prev = c; }); prev.t = first; return first; });
    def('words', 1, function (s) { return arrToList(listToStr(s).split(/\s+/).filter(Boolean).map(strToList)); });
    def('unwords', 1, function (l) { return strToList(listToArr(l).map(listToStr).join(' ')); });
    def('lines', 1, function (s) { var t = listToStr(s); if (!t) return NIL; var parts = t.split('\n'); if (parts[parts.length - 1] === '') parts.pop(); return arrToList(parts.map(strToList)); });
    def('unlines', 1, function (l) { return strToList(listToArr(l).map(function (x) { return listToStr(x) + '\n'; }).join('')); });
    // Data.List
    function sortArr(a, c) { return a.map(function (x, i) { return [x, i]; }).sort(function (p, q) { return c(p[0], q[0]) || p[1] - q[1]; }).map(function (p) { return p[0]; }); }
    def('sort', 1, function (l) { return arrToList(sortArr(listToArr(l), cmp)); });
    def('sortBy', 2, function (f, l) { return arrToList(sortArr(listToArr(l), function (a, b) { return F(call(f, a, b)).c.index - 1; })); });
    def('sortOn', 2, function (f, l) { var a = listToArr(l).map(function (x) { return [call(f, x), x]; }); return arrToList(sortArr(a, function (p, q) { return cmp(p[0], q[0]); }).map(function (p) { return p[1]; })); });
    def('insert', 2, function (x, l) { var a = listToArr(l), i = 0; while (i < a.length && cmp(a[i], x) < 0) i++; a.splice(i, 0, x); return arrToList(a); });
    def('nub', 1, function (l) { var out = []; listToArr(l).forEach(function (x) { if (!out.some(function (y) { return eq(x, y); })) out.push(x); }); return arrToList(out); });
    def('delete', 2, function (x, l) { var a = listToArr(l); for (var i = 0; i < a.length; i++) if (eq(x, a[i])) { a.splice(i, 1); break; } return arrToList(a); });
    def('\\\\', 2, function (a, b) { var x = listToArr(a); listToArr(b).forEach(function (y) { for (var i = 0; i < x.length; i++) if (eq(x[i], y)) { x.splice(i, 1); break; } }); return arrToList(x); });
    def('union', 2, function (a, b) { var x = listToArr(a); listToArr(b).forEach(function (y) { if (!x.some(function (z) { return eq(z, y); })) x.push(y); }); return arrToList(x); });
    def('intersect', 2, function (a, b) { var y = listToArr(b); return arrToList(listToArr(a).filter(function (x) { return y.some(function (z) { return eq(x, z); }); })); });
    def('group', 1, function (l) { return groupBy(function (a, b) { return eq(a, b); }, l); });
    def('groupBy', 2, function (f, l) { return groupBy(function (a, b) { return !!call(f, a, b); }, l); });
    function groupBy(f, l) { var a = listToArr(l), out = []; a.forEach(function (x) { if (out.length && f(out[out.length - 1][0], x)) out[out.length - 1].push(x); else out.push([x]); }); return arrToList(out.map(function (g2) { return arrToList(g2); })); }
    def('partition', 2, function (p, l) { var y = [], n = []; listToArr(l).forEach(function (x) { (call(p, x) ? y : n).push(x); }); return new Tup([arrToList(y), arrToList(n)]); });
    def('isPrefixOf', 2, function (a, b) { a = F(a); b = F(b); while (a instanceof Cons) { if (!(b instanceof Cons) || !eq(a.h, b.h)) return false; a = F(a.t); b = F(b.t); } return true; });
    def('isSuffixOf', 2, function (a, b) { var x = listToArr(a), y = listToArr(b); if (x.length > y.length) return false; var off = y.length - x.length; return x.every(function (v, i) { return eq(v, y[off + i]); }); });
    def('isInfixOf', 2, function (a, b) { var x = listToArr(a), y = listToArr(b); for (var s = 0; s + x.length <= y.length; s++) { if (x.every(function (v, i) { return eq(v, y[s + i]); })) return true; } return false; });
    def('intercalate', 2, function (sep, l) { var a = listToArr(l), out = []; a.forEach(function (x, i) { if (i) out = out.concat(listToArr(sep)); out = out.concat(listToArr(x)); }); return arrToList(out); });
    def('intersperse', 2, function (sep, l) { var a = listToArr(l), out = []; a.forEach(function (x, i) { if (i) out.push(sep); out.push(x); }); return arrToList(out); });
    def('transpose', 1, function (l) { var rows = listToArr(l).map(function (r) { return listToArr(r); }), n = Math.max.apply(null, [0].concat(rows.map(function (r) { return r.length; }))), out = []; for (var i = 0; i < n; i++) out.push(arrToList(rows.filter(function (r) { return i < r.length; }).map(function (r) { return r[i]; }))); return arrToList(out); });
    def('tails', 1, function (l) { var out = []; l = F(l); for (;;) { out.push(l); if (l === NIL) break; l = F(l.t); } return arrToList(out); });
    def('inits', 1, function (l) { var a = listToArr(l), out = []; for (var i = 0; i <= a.length; i++) out.push(arrToList(a.slice(0, i))); return arrToList(out); });
    def('subsequences', 1, function (l) { var a = listToArr(l), out = [[]]; a.forEach(function (x) { var n = out.length; for (var i = 0; i < n; i++) out.push(out[i].concat([x])); }); out.sort(function () { return 0; }); return arrToList(out.map(arrToList)); });
    def('permutations', 1, function (l) { var a = listToArr(l), out = []; (function perm(rest, cur) { if (!rest.length) { out.push(arrToList(cur)); return; } rest.forEach(function (x, i) { perm(rest.slice(0, i).concat(rest.slice(i + 1)), cur.concat([x])); }); })(a, []); return arrToList(out); });
    def('find', 2, function (p, l) { l = F(l); while (l instanceof Cons) { if (call(p, l.h)) return just(l.h); l = F(l.t); } return NOTHING; });
    def('findIndex', 2, function (p, l) { var i = 0n; l = F(l); while (l instanceof Cons) { if (call(p, l.h)) return just(i); i++; l = F(l.t); } return NOTHING; });
    def('elemIndex', 2, function (x, l) { var i = 0n; l = F(l); while (l instanceof Cons) { if (eq(x, l.h)) return just(i); i++; l = F(l.t); } return NOTHING; });
    def('genericLength', 1, function (l) { return BigInt(listToArr(l).length); });
    def('splitOn', 2, function (sep, s) { var a = listToStr(s), b = listToStr(sep); return arrToList(a.split(b).map(strToList)); });
    // Maybe / Either
    def('maybe', 3, function (d, f, m) { m = F(m); return m.c.name === 'Nothing' ? F(d) : call(f, m.args[0]); });
    def('fromMaybe', 2, function (d, m) { m = F(m); return m.c.name === 'Nothing' ? F(d) : F(m.args[0]); });
    def('isJust', 1, function (m) { return F(m).c.name === 'Just'; });
    def('isNothing', 1, function (m) { return F(m).c.name === 'Nothing'; });
    def('fromJust', 1, function (m) { m = F(m); if (m.c.name === 'Nothing') throw new HErr('Maybe.fromJust: Nothing'); return F(m.args[0]); });
    def('catMaybes', 1, function (l) { return arrToList(listToArr(l).map(F).filter(function (m) { return m.c.name === 'Just'; }).map(function (m) { return m.args[0]; })); });
    def('mapMaybe', 2, function (f, l) { return arrToList(listToArr(l).map(function (x) { return call(f, x); }).filter(function (m) { return m.c.name === 'Just'; }).map(function (m) { return m.args[0]; })); });
    def('listToMaybe', 1, function (l) { l = F(l); return l === NIL ? NOTHING : just(l.h); });
    def('maybeToList', 1, function (m) { m = F(m); return m.c.name === 'Nothing' ? NIL : new Cons(m.args[0], NIL); });
    def('either', 3, function (f, gg, e) { e = F(e); return e.c.name === 'Left' ? call(f, e.args[0]) : call(gg, e.args[0]); });
    // Data.Char
    function ch(x) { x = F(x); if (typeof x !== 'string') throw new HErr('expected a Char, got ' + show(x)); return x; }
    def('toUpper', 1, function (c) { return ch(c).toUpperCase(); });
    def('toLower', 1, function (c) { return ch(c).toLowerCase(); });
    def('isDigit', 1, function (c) { return /[0-9]/.test(ch(c)); });
    def('isAlpha', 1, function (c) { return /\p{L}/u.test(ch(c)); });
    def('isLetter', 1, function (c) { return /\p{L}/u.test(ch(c)); });
    def('isAlphaNum', 1, function (c) { return /[\p{L}\p{N}]/u.test(ch(c)); });
    def('isUpper', 1, function (c) { c = ch(c); return c !== c.toLowerCase(); });
    def('isLower', 1, function (c) { c = ch(c); return c !== c.toUpperCase(); });
    def('isSpace', 1, function (c) { return /\s/.test(ch(c)); });
    def('isPunctuation', 1, function (c) { return /[!-\/:-@\[-`{-~]/.test(ch(c)); });
    def('ord', 1, function (c) { return BigInt(ch(c).codePointAt(0)); });
    def('chr', 1, function (n) { return String.fromCodePoint(Number(intOf(n, 'chr'))); });
    def('digitToInt', 1, function (c) { c = ch(c); var v = parseInt(c, 16); if (isNaN(v)) throw new HErr('Char.digitToInt: not a digit ' + showChar(c)); return BigInt(v); });
    def('intToDigit', 1, function (n) { return Number(intOf(n, 'intToDigit')).toString(16); });
    // IO
    def('putStrLn', 1, function (s) { return ioa(function () { I.out += listToStr(s) + '\n'; return UNIT; }); });
    def('putStr', 1, function (s) { return ioa(function () { I.out += listToStr(s); return UNIT; }); });
    def('putChar', 1, function (c) { return ioa(function () { I.out += ch(c); return UNIT; }); });
    def('print', 1, function (x) { return ioa(function () { I.out += show(x) + '\n'; return UNIT; }); });
    function readLine() { if (I.ip >= I.input.length) throw new HErr('Prelude.getLine: end of file'); var e = I.input.indexOf('\n', I.ip); var l = e < 0 ? I.input.slice(I.ip) : I.input.slice(I.ip, e); I.ip = e < 0 ? I.input.length : e + 1; return l.replace(/\r$/, ''); }
    def('getLine', 0, function () { return ioa(function () { return strToList(readLine()); }); });
    def('getContents', 0, function () { return ioa(function () { var r = I.input.slice(I.ip); I.ip = I.input.length; return strToList(r); }); });
    def('readLn', 0, function () { return ioa(function () { return readValue(readLine().trim()); }); });
    def('interact', 1, function (f) { return ioa(function () { var r = I.input.slice(I.ip); I.ip = I.input.length; I.out += listToStr(call(f, strToList(r))); return UNIT; }); });
    def('return', 1, function (x) { return ret(x); });
    def('pure', 1, function (x) { return ret(x); });
    def('>>=', 2, function (m, f) { m = F(m); if (m instanceof IOA) return ioa(function () { var r = m.run(); var n = F(I.apply(f, r)); if (!(n instanceof IOA)) throw new HErr('>>= expected an IO action'); return n.run(); }); if (m instanceof Con) { if (m.c.name === 'Nothing' || m.c.name === 'Left') return m; var r2 = F(I.apply(f, m.args[0])), u = unRet(r2); return u ? just(u.ret) : r2; } return concatL(mapL(f, m)); });
    def('=<<', 2, function (f, m) { return call(g.get('>>='), m, f); });
    def('>>', 2, function (m, k) { m = F(m); if (m instanceof IOA) return ioa(function () { m.run(); return F(k).run(); }); if (m instanceof Con) return m.c.name === 'Nothing' ? m : F(k); return concatL(mapL(function () { return F(k); }, m)); });
    function runIO(x) { x = F(x); if (!(x instanceof IOA)) throw new HErr('expected an IO action, got ' + show(x)); return x.run(); }
    def('mapM_', 2, function (f, l) { return ioa(function () { l = F(l); while (l instanceof Cons) { runIO(I.apply(f, l.h)); l = F(l.t); } return UNIT; }); });
    def('forM_', 2, function (l, f) { return call(g.get('mapM_'), f, l); });
    def('mapM', 2, function (f, l) { return ioa(function () { return arrToList(listToArr(l).map(function (x) { return runIO(I.apply(f, x)); })); }); });
    def('forM', 2, function (l, f) { return call(g.get('mapM'), f, l); });
    g.set('traverse', g.get('mapM')); g.set('traverse_', g.get('mapM_')); g.set('for_', g.get('forM_'));
    def('sequence_', 1, function (l) { return ioa(function () { listToArr(l).forEach(runIO); return UNIT; }); });
    def('sequence', 1, function (l) { return ioa(function () { return arrToList(listToArr(l).map(runIO)); }); });
    def('when', 2, function (c, m) { return F(c) ? F(m) : ret(UNIT); });
    def('unless', 2, function (c, m) { return F(c) ? ret(UNIT) : F(m); });
    def('replicateM_', 2, function (n, m) { return ioa(function () { for (var i = 0; i < Number(intOf(n, 'replicateM_')); i++) runIO(m); return UNIT; }); });
    def('replicateM', 2, function (n, m) { return ioa(function () { var out = []; for (var i = 0; i < Number(intOf(n, 'replicateM')); i++) out.push(runIO(m)); return arrToList(out); }); });
    def('zipWithM_', 3, function (f, a, b) { return ioa(function () { var x = listToArr(a), y = listToArr(b); for (var i = 0; i < Math.min(x.length, y.length); i++) runIO(call(f, x[i], y[i])); return UNIT; }); });
    def('foldM', 3, function (f, z, l) { return ioa(function () { var acc = z; listToArr(l).forEach(function (x) { acc = runIO(call(f, acc, x)); }); return acc; }); });
    def('void', 1, function (m) { return ioa(function () { runIO(m); return UNIT; }); });
    def('hFlush', 1, function () { return ret(UNIT); });
    def('stdout', 0, function () { return UNIT; });
    def('hSetBuffering', 2, function () { return ret(UNIT); });
    def('NoBuffering', 0, function () { return UNIT; });
    def('mempty', 0, function () { return NIL; });
    def('<>', 2, function (a, b) { var x = F(a); if (x === NIL || x instanceof Cons) return append(x, b); throw new HErr('<> works on lists and strings here'); });
    def('mconcat', 1, function (l) { return concatL(l); });
    def('words\'', 1, function (s) { return call(g.get('words'), s); });
    def('trace', 2, function (s, x) { I.out += listToStr(s) + '\n'; return F(x); });
    void fn1;
  }
  function readValue(s) {
    var t = s.trim();
    if (/^-?\d+$/.test(t)) return BigInt(t);
    if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return parseFloat(t);
    if (t === 'True') return true; if (t === 'False') return false;
    if (/^".*"$/.test(t)) return strToList(JSON.parse(t));
    if (/^\[.*\]$/.test(t)) { var inner = t.slice(1, -1).trim(); if (!inner) return NIL; return arrToList(inner.split(',').map(readValue)); }
    if (/^\(.*\)$/.test(t)) { var parts = t.slice(1, -1).split(','); if (parts.length > 1) return new Tup(parts.map(readValue)); return readValue(parts[0]); }
    if (CONS_INFO[t] && !CONS_INFO[t].arity) return ENGINE.conValue(t);
    throw new HErr('Prelude.read: no parse');
  }

  /* ---------- program ---------- */
  function run(code, stdin) {
    var I;
    try {
      I = new Interp(stdin);
      var toks = layout(lex(code));
      var P = new Parser(toks);
      var decls = P.module();
      if (!P.is('eof')) P.fail();
      decls = decls.filter(Boolean);
      var plain = [], self = I;
      // classes and instances
      decls.forEach(function (d) {
        if (d.k === 'data') return;
        if (d.k === 'class') {
          d.methods.forEach(function (m) {
            self.classes[m] = d.name;
            if (!self.instances[m]) self.instances[m] = Object.create(null);
            // a dispatching function for the method
            if (m === 'show' || m === '==' || m === 'compare') return;
            I.global.vars.set(m, function (x) { var v = force(x), inst = self.instanceFor(m, v); if (!inst) { var dflt = self.classDefaults[m]; if (dflt) return self.apply(dflt, x); throw new HErr('No instance for (' + d.name + ' ' + typeOfVal(v) + ') arising from a use of \'' + m + '\''); } return self.apply(inst, x); });
          });
          if (d.defaults.length) { var denv = I.bindDecls(d.defaults, I.global); d.defaults.forEach(function (dd) { if (dd.name) self.classDefaults[dd.name] = denv.vars.get(dd.name); }); }
          return;
        }
        if (d.k === 'instance') {
          var ienv = I.bindDecls(d.decls, I.global);
          ienv.vars.forEach(function (fnv, name) { (self.instances[name] || (self.instances[name] = Object.create(null)))[d.type] = fnv; });
          return;
        }
        plain.push(d);
      });
      // record field accessors
      Object.keys(CONS_INFO).forEach(function (cn) {
        var c = CONS_INFO[cn];
        if (!c.fields) return;
        c.fields.forEach(function (f, i) { I.global.vars.set(f, function (x) { var v = force(x); if (!(v instanceof Con) || v.c.fields === null || v.c.fields.indexOf(f) < 0) throw new HErr('No match in record selector ' + f); return force(v.args[v.c.fields.indexOf(f)]); }); });
      });
      // derived Show on types without deriving Show still allowed (we are lenient)
      I.bindDecls(plain, null, I.global);
      var main = I.global.get('main');
      if (main === undefined) throw new CErr('The IO action \'main\' is not defined in module \'Main\'', 1);
      var m = force(main);
      if (!(m instanceof IOA)) throw new HErr('main must be an IO action (like putStrLn "hi" or a do block)');
      m.run();
      return { out: I.out, err: '' };
    } catch (e) {
      var out = I ? I.out : '';
      if (e instanceof CErr) return { out: out, err: 'main.hs:' + e.line + ': error:\n    ' + e.message };
      if (e instanceof HErr) return { out: out, err: /^Time limit/.test(e.message) ? e.message : 'main: ' + e.message };
      if (e instanceof RangeError) return { out: out, err: 'main: stack overflow (too much recursion — does your function have a base case?)' };
      return { out: out, err: 'main: ' + (e && e.message || e) };
    } finally {
      // reset user types between runs
      Object.keys(CONS_INFO).forEach(function (k) { if (!/^(Nothing|Just|Left|Right|LT|EQ|GT)$/.test(k)) delete CONS_INFO[k]; });
      Object.keys(TYPES).forEach(function (k) { if (!/^(Maybe|Either|Ordering)$/.test(k)) delete TYPES[k]; });
    }
  }
  G.Haskell = { run: run };
})();
