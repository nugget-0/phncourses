/* Learning versions of MATLAB and Julia for the lessons.
   The beginner parts of each language are translated into JavaScript that runs with a small runtime:
   variables, maths, arrays and matrices (counting from 1), ranges like 1:2:10, if / for / while / switch,
   functions, printing (disp, fprintf, println, @printf) and reading input.
   Langs2.compile(lang, code) gives JavaScript (or an error); Langs2.fixError makes JavaScript errors look like the language's. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  var NAME = { matlab: 'MATLAB', julia: 'Julia' };

  /* ---------- Lexer ---------- */
  var OPS_M = ['...', '==', '~=', '!=', '<=', '>=', '&&', '||', '.*', './', '.^', ".'", '.\\', '+=', '-=', '*=', '/=',
    '+', '-', '*', '/', '\\', '^', '<', '>', '&', '|', '~', '!', '=', ':', ',', ';', '(', ')', '[', ']', '{', '}', '.', '@', "'"];
  var OPS_J = ['...', '==', '!=', '<=', '>=', '&&', '||', '->', '=>', '+=', '-=', '*=', '/=', '÷=', '%=', '^=', '.+', '.-', '.*', './', '.^',
    '::', '+', '-', '*', '/', '÷', '%', '^', '<', '>', '!', '=', ':', ',', ';', '(', ')', '[', ']', '{', '}', '.', '?', '$', '&', '|', '≤', '≥', '≠', '∈'];
  var KW = { 'if': 1, 'elseif': 1, 'else': 1, 'for': 1, 'while': 1, 'function': 1, 'return': 1, 'break': 1, 'continue': 1, 'switch': 1,
    'case': 1, 'otherwise': 1, 'global': 1, 'local': 1, 'const': 1, 'begin': 1, 'do': 1, 'persistent': 1, 'using': 1, 'import': 1 };

  function lex(src, lang) {
    var M = lang === 'matlab', OPS = M ? OPS_M : OPS_J;
    var toks = [], i = 0, n = src.length, line = 1, sp = false, brk = [];
    var last = function () { return toks[toks.length - 1]; };
    var endsValue = function (t) {
      return t && (t.k === 'num' || t.k === 'str' || (t.k === 'id' && (!KW[t.v] || t.v === 'end')) ||
        (t.k === 'op' && (t.v === ')' || t.v === ']' || t.v === '}' || t.v === "'" || t.v === ".'")));
    };
    var inMat = function () { return brk.length && brk[brk.length - 1] === '['; };
    var push = function (t, begins) {
      // Inside [ ], a space between two values means a new element: [1 2 3]
      if (begins && sp && inMat() && endsValue(last())) toks.push({ k: 'op', v: ',', ins: true, line: line });
      t.line = line; t.sp = sp; toks.push(t); sp = false;
    };
    while (i < n) {
      var c = src[i];
      if (c === ' ' || c === '\t' || c === '\r') { sp = true; i++; continue; }
      if (M && src.startsWith('...', i)) { while (i < n && src[i] !== '\n') i++; i++; line++; sp = true; continue; }
      if (c === '\n') {
        i++;
        if (brk.length) {
          var top = brk[brk.length - 1];
          if (top === '[' || top === '{') { var lt = last(); if (lt && !(lt.k === 'op' && (lt.v === ';' || lt.v === '[' || lt.v === '{' || lt.v === ','))) toks.push({ k: 'op', v: ';', line: line }); }
        } else if (last() && last().k !== 'nl') toks.push({ k: 'nl', line: line });
        line++; sp = true; continue;
      }
      // Comments
      if (M && c === '%') {
        if (src.startsWith('%{', i) && /^%\{\s*$/.test(src.slice(i, src.indexOf('\n', i) < 0 ? n : src.indexOf('\n', i)))) {
          var e = src.indexOf('%}', i); var body = e < 0 ? src.slice(i) : src.slice(i, e + 2);
          line += (body.match(/\n/g) || []).length; i = e < 0 ? n : e + 2; continue;
        }
        while (i < n && src[i] !== '\n') i++; continue;
      }
      if (!M && c === '#') {
        if (src[i + 1] === '=') { var e2 = src.indexOf('=#', i + 2); var b2 = e2 < 0 ? src.slice(i) : src.slice(i, e2 + 2); line += (b2.match(/\n/g) || []).length; i = e2 < 0 ? n : e2 + 2; continue; }
        while (i < n && src[i] !== '\n') i++; continue;
      }
      // Numbers
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        var j = i, f = false;
        while (j < n && /[0-9_]/.test(src[j])) j++;
        if (src[j] === '.' && (/[0-9]/.test(src[j + 1] || '') || !/[*\/^\\'.a-zA-Z_]/.test(src[j + 1] || ''))) { f = true; j++; while (j < n && /[0-9_]/.test(src[j])) j++; }
        if (/[eE]/.test(src[j] || '') && /[0-9+-]/.test(src[j + 1] || '')) { f = true; j++; if (/[+-]/.test(src[j])) j++; while (j < n && /[0-9]/.test(src[j])) j++; }
        push({ k: 'num', v: Number(src.slice(i, j).replace(/_/g, '')), f: f }, true);
        i = j;
        // Julia: 2x means 2*x
        if (!M && /[A-Za-z_(]/.test(src[i] || '')) toks.push({ k: 'op', v: '*', line: line });
        continue;
      }
      // Strings
      if (c === "'" && M) {
        var lt2 = last();
        if (endsValue(lt2) && !sp) { push({ k: 'op', v: "'" }, false); i++; continue; }
        var s = '', k2 = i + 1;
        for (;;) {
          if (k2 >= n || src[k2] === '\n') throw new PErr('This text is missing its closing quote \'.', line);
          if (src[k2] === "'") { if (src[k2 + 1] === "'") { s += "'"; k2 += 2; continue; } break; }
          s += src[k2++];
        }
        push({ k: 'str', v: s }, true); i = k2 + 1; continue;
      }
      if (c === '"' && M) {
        var s2 = '', k3 = i + 1;
        for (;;) {
          if (k3 >= n || src[k3] === '\n') throw new PErr('This text is missing its closing quote ".', line);
          if (src[k3] === '"') { if (src[k3 + 1] === '"') { s2 += '"'; k3 += 2; continue; } break; }
          s2 += src[k3++];
        }
        push({ k: 'str', v: s2, dq: true }, true); i = k3 + 1; continue;
      }
      if (c === '"' && !M) {
        var parts = [], cur = '', k4 = i + 1;
        var esc = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', '$': '$', '0': '\0', "'": "'" };
        for (;;) {
          if (k4 >= n) throw new PErr('This text is missing its closing quote ".', line);
          var ch = src[k4];
          if (ch === '"') break;
          if (ch === '\n') line++;
          if (ch === '\\') { cur += esc[src[k4 + 1]] !== undefined ? esc[src[k4 + 1]] : src[k4 + 1]; k4 += 2; continue; }
          if (ch === '$') {
            if (src[k4 + 1] === '(') {
              var d = 0, q = k4 + 1;
              for (; q < n; q++) { if (src[q] === '(') d++; else if (src[q] === ')') { d--; if (!d) break; } }
              parts.push(cur); cur = ''; parts.push({ src: src.slice(k4 + 2, q) }); k4 = q + 1; continue;
            }
            var m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(k4 + 1));
            if (m) { parts.push(cur); cur = ''; parts.push({ src: m[0] }); k4 += 1 + m[0].length; continue; }
          }
          cur += ch; k4++;
        }
        parts.push(cur);
        push({ k: 'str', parts: parts }, true); i = k4 + 1; continue;
      }
      if (c === "'" && !M) {
        var m2 = /^'(\\.|[^'\\])'/.exec(src.slice(i));
        if (!m2) throw new PErr("A Char goes in single quotes, like 'a'. Use double quotes for text.", line);
        var chv = m2[1][0] === '\\' ? ({ n: '\n', t: '\t', '\\': '\\', "'": "'" })[m2[1][1]] || m2[1][1] : m2[1];
        push({ k: 'str', parts: [chv], ch: true }, true); i += m2[0].length; continue;
      }
      // Names
      if (/[A-Za-z_@π]/.test(c) && !(M && c === '@')) {
        var j2 = i + 1;
        while (j2 < n && /[A-Za-z0-9_]/.test(src[j2])) j2++;
        if (!M && src[j2] === '!' && src[j2 + 1] !== '=') j2++;
        var w = src.slice(i, j2);
        if (w === '@') { push({ k: 'op', v: '@' }, true); i = j2; continue; }
        push({ k: 'id', v: w }, !KW[w] || w === 'end');
        i = j2; continue;
      }
      // Operators
      var op = null;
      for (var o = 0; o < OPS.length; o++) if (src.startsWith(OPS[o], i)) { op = OPS[o]; break; }
      if (!op) throw new PErr('The learning version of ' + NAME[lang] + " doesn't know the symbol " + c, line);
      i += op.length;
      if (op === '≤') op = '<='; else if (op === '≥') op = '>='; else if (op === '≠') op = '!='; else if (op === '∈') { push({ k: 'id', v: 'in' }, false); continue; }
      var begins = op === '(' || op === '[' || op === '{' || op === '@' || op === '~' || op === '!' ||
        ((op === '-' || op === '+') && src[i] !== ' ' && src[i] !== '\t');
      if (op === '(' || op === '[' || op === '{') { push({ k: 'op', v: op }, begins); brk.push(op); continue; }
      if (op === ')' || op === ']' || op === '}') { brk.pop(); push({ k: 'op', v: op }, false); continue; }
      push({ k: 'op', v: op }, begins);
    }
    toks.push({ k: 'nl', line: line });
    toks.push({ k: 'eof', line: line });
    return toks;
  }

  /* ---------- Parser: tokens -> statements and expressions ---------- */
  function Parser(toks, lang) { this.t = toks; this.p = 0; this.lang = lang; this.M = lang === 'matlab'; this.inIdx = 0; this.noRange = 0; }
  var P = Parser.prototype;
  P.peek = function (o) { return this.t[this.p + (o || 0)]; };
  P.next = function () { return this.t[this.p++]; };
  P.isOp = function (v, o) { var t = this.peek(o); return t && t.k === 'op' && t.v === v; };
  P.isId = function (v, o) { var t = this.peek(o); return t && t.k === 'id' && (v === undefined || t.v === v); };
  P.line = function () { return (this.peek() || {}).line; };
  P.fail = function (msg) { throw new PErr(msg, this.line()); };
  P.expectOp = function (v, msg) { if (!this.isOp(v)) this.fail(msg || ('Expected ' + v + ' here.')); this.p++; };
  P.atEnd = function () { var t = this.peek(); return t.k === 'nl' || t.k === 'eof' || (t.k === 'op' && (t.v === ';' || (this.M && t.v === ','))); };
  P.skipSeps = function () { while (this.peek().k === 'nl' || this.isOp(';') || (this.M && this.isOp(','))) this.p++; };

  P.program = function () {
    var body = this.block([]);
    if (this.peek().k !== 'eof') this.fail("There's an extra '" + this.peek().v + "' here.");
    return body;
  };
  // Statements until one of the given words (or the end of the code)
  P.block = function (stops) {
    var out = [];
    for (;;) {
      this.skipSeps();
      var t = this.peek();
      if (t.k === 'eof') { if (stops.length) this.fail('A block is missing its `end`.'); return out; }
      if (t.k === 'id' && stops.indexOf(t.v) >= 0) return out;
      var s = this.statement();
      if (s) {
        // MATLAB: a ; at the end hides the result
        if (this.isOp(';')) { s.semi = true; this.p++; }
        out.push(s);
      }
      if (!this.atEnd() && !(this.peek().k === 'id' && stops.indexOf(this.peek().v) >= 0)) this.fail("Something's wrong here: put each command on its own line.");
    }
  };
  P.statement = function () {
    var t = this.peek(), line = t.line, M = this.M, self = this;
    var mk = function (o) { o.line = line; return o; };
    if (t.k === 'id') switch (t.v) {
      case 'if': {
        this.p++;
        var branches = [{ cond: this.expr(), body: this.block(['elseif', 'else', 'end']) }], els = null;
        for (;;) {
          var w = this.next().v;
          if (w === 'elseif') { branches.push({ cond: this.expr(), body: this.block(['elseif', 'else', 'end']) }); continue; }
          if (w === 'else') { els = this.block(['end']); this.p++; }
          break;
        }
        return mk({ t: 'if', branches: branches, els: els });
      }
      case 'for': {
        this.p++;
        var paren = M && this.isOp('(') && !this.isOp('(', 1);
        if (paren) this.p++;
        var v;
        if (this.isOp('(')) { this.p++; v = []; while (!this.isOp(')')) { if (!this.isId()) this.fail('Put names in the brackets, like for (i, x) in enumerate(list).'); v.push(this.next().v); if (this.isOp(',')) this.p++; } this.p++; }
        else { if (!this.isId()) this.fail('A for loop needs a name for each value, like for i = 1:5.'); v = this.next().v; }
        if (this.isOp('=') || this.isId('in')) this.p++;
        else this.fail(M ? 'Write a for loop like this: for i = 1:5' : 'Write a for loop like this: for i in 1:5');
        var iter = this.expr();
        if (paren) this.expectOp(')');
        return mk({ t: 'for', v: v, iter: iter, body: this.endBlock() });
      }
      case 'while': this.p++; var cond = this.expr(); return mk({ t: 'while', cond: cond, body: this.endBlock() });
      case 'break': case 'continue': this.p++; return mk({ t: t.v });
      case 'return': this.p++; return mk({ t: 'return', e: !M && !this.atEnd() && !this.isId('end') ? this.tupleExpr() : null });
      case 'function': return this.func();
      case 'switch': {
        this.p++;
        var e = this.expr(), cases = [], other = null;
        this.skipSeps();
        for (;;) {
          var w2 = this.next();
          if (w2.v === 'case') { var val = this.expr(); cases.push({ v: val, body: this.block(['case', 'otherwise', 'end']) }); continue; }
          if (w2.v === 'otherwise') { other = this.block(['case', 'otherwise', 'end']); continue; }
          if (w2.v === 'end') break;
          this.fail('A switch needs case lines and an end.');
        }
        return mk({ t: 'switch', e: e, cases: cases, other: other });
      }
      case 'begin': this.p++; return mk({ t: 'seq', body: this.endBlock() });
      case 'global': case 'persistent': {
        this.p++; var names = [];
        while (this.isId()) { names.push(this.next().v); if (this.isOp(',')) this.p++; }
        if (!M && this.isOp('=')) { this.p -= 1; return this.statement(); }
        return mk({ t: 'global', names: names });
      }
      case 'local': case 'const': this.p++; return this.statement();
      case 'using': case 'import': while (!this.atEnd()) this.p++; return null;
      case 'clc': case 'clear': case 'close': case 'format': case 'clf': case 'tic':
        if (M && (this.peek(1).k === 'nl' || this.peek(1).k === 'id' || this.isOp(';', 1) || this.peek(1).k === 'eof')) { while (!this.atEnd()) this.p++; return null; }
        break;
      case 'struct': case 'mutable': if (!M) this.fail("struct isn't in the learning version of Julia yet."); break;
      case 'classdef': this.fail("classdef isn't in the learning version of MATLAB."); break;
      case 'try': this.fail("try isn't in the learning version of " + NAME[this.lang] + ' yet.'); break;
    }
    // Julia macros: @printf "..." x   @show x
    if (!M && t.k === 'id' && t.v[0] === '@') {
      this.p++;
      var args = [], srcs = [];
      if (this.isOp('(') && !this.peek().sp) { this.p++; args = this.args(')'); }
      else while (!this.atEnd() && !this.isId('end')) { var st = this.p; args.push(this.expr()); srcs.push(this.srcOf(st, this.p)); if (this.isOp(',')) this.p++; }
      return mk({ t: 'expr', e: { n: 'macro', name: t.v, args: args, srcs: srcs } });
    }
    // MATLAB: [a, b] = f(x)
    if (M && this.isOp('[')) {
      var q = this.p, d = 0;
      for (; q < this.t.length; q++) { var tq = this.t[q]; if (tq.k === 'op' && (tq.v === '[' || tq.v === '(')) d++; else if (tq.k === 'op' && (tq.v === ']' || tq.v === ')')) { d--; if (!d) break; } else if (tq.k === 'nl') break; }
      if (this.t[q + 1] && this.t[q + 1].k === 'op' && this.t[q + 1].v === '=') {
        this.p++; var targets = [];
        while (!this.isOp(']')) { if (this.isOp('~')) { this.p++; targets.push(null); } else targets.push(this.postfix(this.primary())); if (this.isOp(',')) this.p++; }
        this.p += 2;
        return mk({ t: 'massign', targets: targets, e: this.expr() });
      }
    }
    // Julia one-line function: f(x) = x * 2
    if (!M && t.k === 'id' && this.isOp('(', 1)) {
      var q2 = this.p + 1, d2 = 0;
      for (; q2 < this.t.length; q2++) { var t2 = this.t[q2]; if (t2.k === 'op' && t2.v === '(') d2++; else if (t2.k === 'op' && t2.v === ')') { d2--; if (!d2) break; } else if (t2.k === 'nl' || t2.k === 'eof') break; }
      var after = this.t[q2 + 1];
      if (after && after.k === 'op' && (after.v === '=' || after.v === '::')) {
        this.p++;
        var params = this.params();
        if (this.isOp('::')) { this.p++; this.skipType(); }
        this.expectOp('=');
        var body = this.tupleExpr();
        return mk({ t: 'func', name: t.v, params: params, outs: [], body: [{ t: 'return', e: body, line: line }] });
      }
    }
    // Assignments and expressions
    var lhs = this.tupleExpr(true);
    if (!M && this.isOp('::')) { this.p++; this.skipType(); }
    var ASSIGN = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '÷=': 1, '%=': 1, '^=': 1 };
    if (this.peek().k === 'op' && ASSIGN[this.peek().v]) {
      var op = this.next().v, rhs = this.tupleExpr();
      if (lhs.n === 'tuple') {
        if (op !== '=') this.fail('Use = to give several names values at once.');
        lhs.items.forEach(function (x) { if (x.n !== 'id') self.fail('Only names can go on the left of =.'); });
        return mk({ t: 'massign', targets: lhs.items, e: rhs, tuple: true });
      }
      if (lhs.n !== 'id' && lhs.n !== 'call' && lhs.n !== 'index' && lhs.n !== 'field') this.fail('The left side of = has to be a name' + (M ? ', like x or x(2).' : ', like x or x[2].'));
      return mk({ t: 'assign', target: lhs, op: op, e: rhs });
    }
    if (lhs.n === 'tuple') return mk({ t: 'expr', e: lhs });
    if (M && lhs.n === 'id' && this.peek().k === 'id' && !KW[this.peek().v] && this.peek().sp && /^(hold|axis|grid|disp|format|warning|more)$/.test(lhs.v)) { while (!this.atEnd()) this.p++; return null; }
    return mk({ t: 'expr', e: lhs });
  };
  P.endBlock = function () { var b = this.block(['end']); this.p++; return b; };
  P.skipType = function () {
    if (this.isId()) this.p++;
    if (this.isOp('{')) { var d = 0; do { if (this.isOp('{')) d++; else if (this.isOp('}')) d--; this.p++; } while (d > 0 && this.peek().k !== 'eof'); }
  };
  P.params = function () {
    this.expectOp('(');
    var ps = [];
    while (!this.isOp(')')) {
      if (this.isOp(';')) { this.p++; continue; }
      if (this.M && this.isOp('~')) { this.p++; ps.push({ name: '_' + ps.length }); }
      else {
        if (!this.isId()) this.fail('Function inputs need names, like function add(a, b).');
        var p = { name: this.next().v };
        if (this.isOp('::')) { this.p++; this.skipType(); }
        if (this.isOp('=')) { this.p++; p.def = this.expr(); }
        ps.push(p);
      }
      if (this.isOp(',')) this.p++; else if (!this.isOp(')') && !this.isOp(';')) this.fail('Separate the inputs with commas.');
    }
    this.p++;
    return ps;
  };
  P.func = function () {
    var line = this.line(); this.p++;
    var outs = [], name;
    if (this.M) {
      if (this.isOp('[')) { this.p++; while (!this.isOp(']')) { outs.push(this.next().v); if (this.isOp(',')) this.p++; } this.p++; this.expectOp('='); }
      else if (this.isId() && this.isOp('=', 1)) { outs.push(this.next().v); this.p++; }
    }
    if (!this.isId()) this.fail('A function needs a name.');
    name = this.next().v;
    var params = this.isOp('(') ? this.params() : [];
    if (!this.M && this.isOp('::')) { this.p++; this.skipType(); }
    var body = this.block(this.M ? ['end', 'function'] : ['end']);
    if (this.isId('end')) this.p++;
    else if (!this.M || this.peek().k !== 'eof' && !this.isId('function')) this.fail('This function is missing its `end`.');
    return { t: 'func', name: name, params: params, outs: outs, body: body, line: line };
  };
  P.srcOf = function (a, b) { return this.t.slice(a, b).map(function (t) { return t.k === 'str' ? JSON.stringify(t.v !== undefined ? t.v : t.parts.map(function (x) { return typeof x === 'string' ? x : '$(' + x.src + ')'; }).join('')) : t.v; }).join('').replace(/,/g, ', '); };

  // Julia: a, b  (a tuple) where it's allowed
  P.tupleExpr = function (stmt) {
    var e = this.expr();
    if (!this.M && this.isOp(',')) {
      var items = [e];
      while (this.isOp(',')) { this.p++; items.push(this.expr()); }
      return { n: 'tuple', items: items };
    }
    return e;
  };

  var BIN = {
    '||': [10, 'or'], '&&': [20, 'and'], '|': [30, 'bor'], '&': [40, 'band'],
    '==': [50], '~=': [50], '!=': [50], '<': [50], '>': [50], '<=': [50], '>=': [50], 'in': [50], '=>': [5],
    ':': [60],
    '+': [70], '-': [70], '.+': [70], '.-': [70],
    '*': [80], '/': [80], '.*': [80], './': [80], '÷': [80], '%': [80], '\\': [80], '.\\': [80],
    '^': [100], '.^': [100]
  };
  P.expr = function (minbp) {
    minbp = minbp || 0;
    var left;
    // Julia lambdas: x -> x * 2   (a, b) -> a + b
    if (!this.M && this.isId() && this.isOp('->', 1)) { var pn = this.next().v; this.p++; return { n: 'lambda', params: [pn], body: this.expr() }; }
    if (!this.M && this.isOp('(')) {
      var q = this.p, d = 0;
      for (; q < this.t.length; q++) { var tq = this.t[q]; if (tq.k === 'op' && tq.v === '(') d++; else if (tq.k === 'op' && tq.v === ')') { d--; if (!d) break; } }
      if (this.t[q + 1] && this.t[q + 1].k === 'op' && this.t[q + 1].v === '->') {
        this.p++; var ps = [];
        while (!this.isOp(')')) { ps.push(this.next().v); if (this.isOp(',')) this.p++; }
        this.p += 2;
        return { n: 'lambda', params: ps, body: this.expr() };
      }
    }
    left = this.unary();
    for (;;) {
      var t = this.peek(), op = t.k === 'op' ? t.v : t.k === 'id' && t.v === 'in' ? 'in' : null;
      if (!op || !BIN[op]) break;
      if (op === ':' && (this.noRange || (this.inIdx && (this.isOp(')', 1) || this.isOp(',', 1))))) break;
      if (op === 'in' && this.noIn) break;
      var bp = BIN[op][0];
      if (bp < minbp) break;
      this.p++;
      if (op === ':') {
        var b = this.expr(61);
        if (this.isOp(':') && !this.noRange) { this.p++; var c = this.expr(61); left = { n: 'range', a: left, s: b, b: c }; }
        else left = { n: 'range', a: left, b: b };
        continue;
      }
      var right = this.expr(op === '^' || op === '.^' ? bp : bp + 1);
      left = { n: 'bin', op: op, a: left, b: right };
    }
    // Julia: cond ? a : b
    if (!this.M && minbp === 0 && this.isOp('?')) {
      this.p++; this.noRange++;
      var a = this.expr(); this.noRange--;
      this.expectOp(':', 'A ? needs a : too, like  x > 0 ? "yes" : "no"');
      return { n: 'tern', c: left, a: a, b: this.expr() };
    }
    return left;
  };
  P.unary = function () {
    if (this.isOp('-') || this.isOp('+') || this.isOp('!') || this.isOp('~')) {
      var op = this.next().v;
      var a = this.expr(90);
      if (op === '-' && a.n === 'num') return { n: 'num', v: -a.v, f: a.f };
      return op === '+' ? a : { n: 'un', op: op === '~' ? '!' : op, a: a };
    }
    return this.postfix(this.primary());
  };
  P.args = function (close) {
    var out = [];
    this.inIdx++; var nr = this.noRange; this.noRange = 0;
    this.skipNl();
    while (!this.isOp(close)) {
      if (this.isOp(':') && (this.isOp(',', 1) || this.isOp(close, 1))) { this.p++; out.push({ n: 'colon' }); }
      else if (!this.M && this.isId() && this.isOp('=', 1)) { var k = this.next().v; this.p++; out.push({ n: 'kw', k: k, e: this.expr() }); }
      else if (!this.M && this.isOp(';')) { this.p++; continue; }
      else out.push(this.expr());
      this.skipNl();
      if (this.isOp(',')) { this.p++; this.skipNl(); } else if (!this.isOp(close)) { this.inIdx--; this.fail('Separate things in brackets with commas.'); }
    }
    this.p++;
    this.inIdx--; this.noRange = nr;
    return out;
  };
  P.skipNl = function () { while (this.peek().k === 'nl') this.p++; };
  P.postfix = function (e) {
    for (;;) {
      var t = this.peek();
      if (t.k !== 'op') return e;
      if (t.v === '(' && !(t.sp && this.inMatrix)) { this.p++; e = { n: 'call', f: e, args: this.args(')') }; continue; }
      if (t.v === '[' && !this.M && !t.sp) { this.p++; e = { n: 'index', a: e, args: this.args(']') }; continue; }
      if (t.v === '{' && this.M && !t.sp) { this.p++; e = { n: 'index', a: e, args: this.args('}') }; continue; }
      if (t.v === '.' && this.isOp('(', 1) && !this.M) { this.p += 2; e = { n: 'bcast', f: e, args: this.args(')') }; continue; }
      if (t.v === '.' && this.isId(undefined, 1)) { this.p++; e = { n: 'field', a: e, name: this.next().v }; continue; }
      if ((t.v === "'" || t.v === ".'") && this.M) { this.p++; e = { n: 'tr', a: e }; continue; }
      return e;
    }
  };
  P.primary = function () {
    var t = this.next(), self = this;
    if (t.k === 'num') return { n: 'num', v: t.v, f: t.f };
    if (t.k === 'str') {
      if (t.v !== undefined) return { n: 'str', v: t.v, dq: t.dq };
      if (t.parts.length === 1) return { n: 'str', v: t.parts[0], ch: t.ch };
      return { n: 'jstr', parts: t.parts.map(function (x) {
        if (typeof x === 'string') return x;
        var sub = new Parser(lex(x.src, self.lang), self.lang);
        var e = sub.expr(); return e;
      }) };
    }
    if (t.k === 'id') {
      if (t.v === 'end') { if (!this.inIdx) { this.p--; this.fail('This `end` has no block to close.'); } return { n: 'end' }; }
      if (KW[t.v] && t.v !== 'in') { this.p--; this.fail('`' + t.v + "` can't go here."); }
      return { n: 'id', v: t.v };
    }
    if (t.k === 'op') switch (t.v) {
      case '(': {
        this.skipNl();
        var nr = this.noRange; this.noRange = 0;
        var e = this.expr(); this.skipNl();
        if (!this.M && this.isOp(',')) {
          var items = [e];
          while (this.isOp(',')) { this.p++; this.skipNl(); if (this.isOp(')')) break; items.push(this.expr()); this.skipNl(); }
          this.expectOp(')'); this.noRange = nr;
          return { n: 'tuple', items: items };
        }
        this.noRange = nr;
        this.expectOp(')', 'A bracket ( is missing its ).');
        return { n: 'paren', e: e };
      }
      case '[': case '{': return this.matrix(t.v === '[' ? ']' : '}', t.v === '{');
      case '@': {
        if (this.isOp('(')) {
          this.p++; var ps = [];
          while (!this.isOp(')')) { ps.push(this.next().v); if (this.isOp(',')) this.p++; }
          this.p++;
          return { n: 'lambda', params: ps, body: this.expr() };
        }
        if (this.isId()) return { n: 'handle', name: this.next().v };
        this.p--; this.fail('Use @ like this: @(x) x.^2');
        break;
      }
      case '+': case '*': case '-': case '/':
        if (!this.M && (this.isOp(',') || this.isOp(')'))) return { n: 'opfn', op: t.v };
        break;
      case ':': if (!this.M && this.isId()) return { n: 'str', v: this.next().v };
        break;
    }
    this.p--;
    var bad = this.peek();
    if (bad.k === 'nl' || bad.k === 'eof') this.fail('This line ends too early. Something is missing at the end.');
    this.fail("'" + bad.v + "' can't go here.");
  };
  P.matrix = function (close, cell) {
    var rows = [[]], commas = true, M = this.M;
    var wasMat = this.inMatrix; this.inMatrix = true;
    var nr = this.noRange; this.noRange = 0;
    var ii = this.inIdx; this.inIdx = 0;
    while (this.peek().k === 'nl' || this.isOp(';')) this.p++;
    while (!this.isOp(close)) {
      if (this.peek().k === 'eof') this.fail('A bracket ' + (close === ']' ? '[' : '{') + ' is missing its ' + close + '.');
      var e = this.expr();
      // Julia comprehension: [x^2 for x in 1:5 if x > 1]
      if (!M && this.isId('for')) {
        this.p++;
        var v;
        if (this.isOp('(')) { this.p++; v = []; while (!this.isOp(')')) { v.push(this.next().v); if (this.isOp(',')) this.p++; } this.p++; } else v = this.next().v;
        if (this.isId('in') || this.isOp('=')) this.p++;
        this.noIn = true; var iter = this.expr(); this.noIn = false;
        var cond = null;
        if (this.isId('if')) { this.p++; cond = this.expr(); }
        this.expectOp(close);
        this.inMatrix = wasMat; this.noRange = nr; this.inIdx = ii;
        return { n: 'comp', e: e, v: v, iter: iter, cond: cond };
      }
      rows[rows.length - 1].push(e);
      if (this.isOp(',')) { if (this.peek().ins) commas = false; this.p++; }
      else if (this.isOp(';')) { while (this.isOp(';') || this.peek().k === 'nl') this.p++; if (!this.isOp(close)) rows.push([]); }
      else if (this.peek().k === 'nl') this.p++;
      else if (!this.isOp(close)) this.fail('Separate the values with spaces or commas.');
    }
    this.p++;
    this.inMatrix = wasMat; this.noRange = nr; this.inIdx = ii;
    if (rows.length === 1 && !rows[0].length) return { n: 'mat', rows: [], cell: cell };
    return { n: 'mat', rows: rows, cell: cell, list: !M && rows.length === 1 && commas };
  };

  /* ---------- Code generation ---------- */
  var JS_RESERVED = {};
  ('var let const new delete class function this typeof void with yield default case in of do instanceof export import super null undefined NaN Infinity ' +
    'arguments eval static enum await implements package protected interface private public switch try catch finally throw debugger extends true false ' +
    'console prompt alert Math Array String Number Object JSON Map Set Error Date self window').split(' ').forEach(function (w) { JS_RESERVED[w] = 1; });
  function jsName(n) { n = n.replace(/!$/, '_b'); return JS_RESERVED[n] ? n + '_' : n; }

  function collect(stmts, set, globals) {
    stmts.forEach(function (s) {
      var addT = function (t) {
        if (!t) return;
        while (t.n === 'call' || t.n === 'index' || t.n === 'field') t = t.f || t.a;
        if (t.n === 'id') set[t.v] = 1;
      };
      if (s.t === 'assign') addT(s.target);
      else if (s.t === 'massign') s.targets.forEach(addT);
      else if (s.t === 'for') [].concat(s.v).forEach(function (v) { set[v] = 1; });
      else if (s.t === 'global' && globals) s.names.forEach(function (n) { globals[n] = 1; });
      if (s.t === 'if') { s.branches.forEach(function (b) { collect(b.body, set, globals); }); if (s.els) collect(s.els, set, globals); }
      if (s.t === 'for' || s.t === 'while' || s.t === 'seq') collect(s.body, set, globals);
      if (s.t === 'switch') { s.cases.forEach(function (c) { collect(c.body, set, globals); }); if (s.other) collect(s.other, set, globals); }
    });
    return set;
  }
  function findFuncs(stmts, out) {
    stmts.forEach(function (s) {
      if (s.t === 'func') out[s.name] = s;
      if (s.t === 'if') { s.branches.forEach(function (b) { findFuncs(b.body, out); }); if (s.els) findFuncs(s.els, out); }
      if (s.t === 'for' || s.t === 'while' || s.t === 'seq') findFuncs(s.body, out);
    });
    return out;
  }

  // Functions that print instead of giving back a value (so MATLAB doesn't show ans = ...)
  var NO_ANS = { disp: 1, fprintf: 1, display: 1, error: 1, printf: 1, plot: 1, hold: 1, figure: 1, title: 1, xlabel: 1, ylabel: 1, grid: 1, axis: 1, pause: 1, beep: 1, warning: 1, assert: 1 };

  function Gen(lang, funcs, B) { this.lang = lang; this.M = lang === 'matlab'; this.funcs = funcs; this.B = B; this.scopes = []; this.tmp = 0; }
  var Gp = Gen.prototype;
  Gp.isVar = function (n) { for (var i = this.scopes.length - 1; i >= 0; i--) { if (this.scopes[i][n]) return true; if (this.scopes[i].__fn) break; } return !!(this.scopes[0] && this.scopes[0][n] && this.scopes.length === 1); };
  Gp.isVarAny = function (n) {
    for (var i = this.scopes.length - 1; i >= 0; i--) { if (this.scopes[i][n]) return true; if (this.scopes[i].__fn && this.M) return false; }
    return false;
  };
  Gp.ind = function (d) { return new Array(d + 1).join('  '); };

  Gp.prog = function (stmts) {
    var vars = collect(stmts, {}, null);
    if (this.M) vars.ans = 1;
    this.scopes.push(vars);
    var decl = Object.keys(vars).map(jsName);
    var body = this.stmts(stmts, 1);
    this.scopes.pop();
    return (decl.length ? 'let ' + decl.join(', ') + ';\n' : '') + body;
  };
  Gp.stmts = function (list, d) { var self = this; return list.map(function (s) { return self.stmt(s, d); }).join(''); };
  Gp.stmt = function (s, d) {
    var I = this.ind(d), self = this, M = this.M;
    var L = '__L(' + s.line + ');';
    switch (s.t) {
      case 'expr': {
        var e = s.e;
        if (M && !s.semi) {
          var quiet = (e.n === 'call' && e.f.n === 'id' && !this.isVarAny(e.f.v) && (NO_ANS[e.f.v] || (this.funcs[e.f.v] && !this.funcs[e.f.v].outs.length))) ||
            (e.n === 'id' && this.funcs[e.v] && !this.funcs[e.v].outs.length) || (e.n === 'id' && NO_ANS[e.v]);
          if (quiet) return I + L + ' ' + this.ex(e) + ';\n';
          if (e.n === 'id' && this.isVarAny(e.v)) return I + L + ' __show(' + JSON.stringify(e.v) + ', ' + jsName(e.v) + ');\n';
          return I + L + ' { const __v = ' + this.ex(e) + '; if (__v !== undefined) { ans = __v; __show("ans", ans); } }\n';
        }
        if (M && e.n !== 'call' && !(e.n === 'id' && this.funcs[e.v])) return I + L + ' ans = ' + this.ex(e) + ';\n';
        return I + L + ' ' + this.ex(e) + ';\n';
      }
      case 'assign': {
        var t = s.target, val = this.ex(s.e), op = s.op;
        var opFn = { '+=': '__add', '-=': '__sub', '*=': '__mul', '/=': '__div', '÷=': '__idiv', '%=': '__rem', '^=': '__pow' }[op];
        var show = M && !s.semi;
        if (t.n === 'id') {
          var n = jsName(t.v);
          var line = I + L + ' ' + n + ' = ' + (opFn ? opFn + '(' + n + ', ' + val + ')' : val) + ';';
          return line + (show ? ' __show(' + JSON.stringify(t.v) + ', ' + n + ');' : '') + '\n';
        }
        if (t.n === 'field') {
          var base = this.lvBase(t.a);
          var cur = opFn ? opFn + '(' + this.ex(t) + ', ' + val + ')' : val;
          return I + L + ' ' + base.js + ' = __setf(' + base.js + ', ' + JSON.stringify(t.name) + ', ' + cur + ');' + (show ? ' __show(' + JSON.stringify(base.name) + ', ' + base.js + ');' : '') + '\n';
        }
        // a(i) = v   a[i] = v
        var target = t.n === 'call' ? t.f : t.a;
        var b2 = this.lvBase(target);
        var idx = this.idxArgs(t.args, b2.js);
        var v2 = opFn ? opFn + '(__ix(' + b2.js + ', ' + idx + '), ' + val + ')' : val;
        return I + L + ' ' + b2.js + ' = __setix(' + b2.js + ', ' + idx + ', ' + v2 + ');' + (show ? ' __show(' + JSON.stringify(b2.name) + ', ' + b2.js + ');' : '') + '\n';
      }
      case 'massign': {
        var rhs;
        if (s.tuple) rhs = s.e.n === 'tuple' ? '[' + s.e.items.map(function (x) { return self.ex(x); }).join(', ') + ']' : '__untuple(' + this.ex(s.e) + ', ' + s.targets.length + ')';
        else rhs = this.callMulti(s.e, s.targets.length);
        var r = '__r' + (this.tmp++);
        var out = I + L + ' { const ' + r + ' = ' + rhs + ';';
        s.targets.forEach(function (x, i) {
          if (!x) return;
          if (x.n === 'id') out += ' ' + jsName(x.v) + ' = ' + r + '[' + i + '];' + (M && !s.semi ? ' __show(' + JSON.stringify(x.v) + ', ' + jsName(x.v) + ');' : '');
          else { var b = self.lvBase(x.n === 'call' ? x.f : x.a); out += ' ' + b.js + ' = __setix(' + b.js + ', ' + self.idxArgs(x.args, b.js) + ', ' + r + '[' + i + ']);'; }
        });
        return out + ' }\n';
      }
      case 'if': {
        var o = '';
        s.branches.forEach(function (b, i) { o += (i ? ' else if (' : I + L + ' if (') + '__T(' + self.ex(b.cond) + ')) {\n' + self.stmts(b.body, d + 1) + I + '}'; });
        if (s.els) o += ' else {\n' + this.stmts(s.els, d + 1) + I + '}';
        return o + '\n';
      }
      case 'for': {
        var body = this.stmts(s.body, d + 1);
        if (Array.isArray(s.v)) return I + L + ' for ([' + s.v.map(jsName).join(', ') + '] of __iter(' + this.ex(s.iter) + ')) {\n' + I + '  __tick();\n' + body + I + '}\n';
        var v = jsName(s.v);
        if (s.iter.n === 'range') {
          var k = this.tmp++, a = this.ex(s.iter.a), st = s.iter.s ? this.ex(s.iter.s) : '1', en = this.ex(s.iter.b);
          var fl = !M && (s.iter.a.f || (s.iter.s && s.iter.s.f));
          return I + L + ' for (let __i' + k + ' = __num(' + a + '), __s' + k + ' = __num(' + st + '), __e' + k + ' = __num(' + en + '); __s' + k + ' > 0 ? __i' + k + ' <= __e' + k + ' + 1e-10 : __s' + k + ' < 0 ? __i' + k + ' >= __e' + k + ' - 1e-10 : false; __i' + k + ' += __s' + k + ') {\n' +
            I + '  ' + v + ' = ' + (fl ? '__F(__i' + k + ')' : '__i' + k) + '; __tick();\n' + body + I + '}\n';
        }
        return I + L + ' for (' + v + ' of __iter(' + this.ex(s.iter) + ')) {\n' + I + '  __tick();\n' + body + I + '}\n';
      }
      case 'while': return I + L + ' while (__T(' + this.ex(s.cond) + ')) {\n' + I + '  __tick();\n' + this.stmts(s.body, d + 1) + I + '}\n';
      case 'break': case 'continue': return I + s.t + ';\n';
      case 'seq': return this.stmts(s.body, d);
      case 'global': return '';
      case 'return': {
        var fs = this.curFunc;
        if (!fs) return I + 'return;\n';
        if (M) return I + 'return ' + this.retOuts(fs) + ';\n';
        return I + 'return ' + (s.e ? (s.e.n === 'tuple' ? '__tup([' + s.e.items.map(function (x) { return self.ex(x); }).join(', ') + '])' : this.ex(s.e)) : 'null') + ';\n';
      }
      case 'switch': {
        var sw = '__sw' + (this.tmp++);
        var o2 = I + L + ' { const ' + sw + ' = ' + this.ex(s.e) + ';\n';
        s.cases.forEach(function (c, i) { o2 += I + (i ? '} else if (' : 'if (') + '__case(' + sw + ', ' + self.ex(c.v) + ')) {\n' + self.stmts(c.body, d + 1); });
        if (s.other) o2 += I + (s.cases.length ? '} else {\n' : '{\n') + this.stmts(s.other, d + 1);
        if (s.cases.length || s.other) o2 += I + '}\n';
        return o2 + I + '}\n';
      }
      case 'func': return this.func(s, d);
    }
    return '';
  };
  Gp.retOuts = function (fs) {
    if (!fs.outs.length) return 'undefined';
    if (fs.outs.length === 1) return '__out(' + jsName(fs.outs[0]) + ', ' + JSON.stringify(fs.outs[0]) + ')';
    return '__multi([' + fs.outs.map(jsName).join(', ') + '])';
  };
  Gp.func = function (s, d) {
    var I = this.ind(d), self = this, globals = {};
    var vars = collect(s.body, {}, globals);
    s.outs.forEach(function (o) { vars[o] = 1; });
    var params = {};
    s.params.forEach(function (p) { params[p.name] = 1; delete vars[p.name]; });
    Object.keys(globals).forEach(function (g) { delete vars[g]; });
    if (this.M) vars.ans = 1;
    var scope = Object.assign({ __fn: 1 }, params, vars);
    this.scopes.push(scope);
    var prev = this.curFunc; this.curFunc = s;
    var ps = s.params.map(function (p) { return jsName(p.name) + (p.def ? ' = ' + self.ex(p.def) : ''); }).join(', ');
    var body = s.body.slice();
    // Julia gives back the value of the last line
    if (!this.M) body = this.implicitReturn(body);
    var decl = Object.keys(vars).map(jsName);
    var out = I + 'function ' + jsName(s.name) + '(' + ps + ') {\n' + (decl.length ? I + '  let ' + decl.join(', ') + ';\n' : '') +
      I + '  __depth(1); try {\n' + this.stmts(body, d + 2) + (this.M ? I + '    return ' + this.retOuts(s) + ';\n' : '') + I + '  } finally { __depth(-1); }\n' + I + '}\n';
    this.curFunc = prev;
    this.scopes.pop();
    return out;
  };
  Gp.implicitReturn = function (body) {
    if (!body.length) return body;
    var last = body[body.length - 1], self = this;
    if (last.t === 'expr') return body.slice(0, -1).concat([{ t: 'return', e: last.e, line: last.line }]);
    if (last.t === 'assign' && last.target.n === 'id') return body.concat([{ t: 'return', e: last.target, line: last.line }]);
    if (last.t === 'if') {
      var c = Object.assign({}, last, { branches: last.branches.map(function (b) { return { cond: b.cond, body: self.implicitReturn(b.body) }; }), els: last.els ? this.implicitReturn(last.els) : last.els });
      return body.slice(0, -1).concat([c]);
    }
    return body;
  };
  Gp.lvBase = function (t) {
    if (t.n === 'id') return { js: jsName(t.v), name: t.v };
    throw new PErr('Only a name can go before ' + (this.M ? '( ) when you change part of it, like a(2) = 5.' : '[ ] when you change part of it, like a[2] = 5.'));
  };
  Gp.idxArgs = function (args, target) {
    var self = this, n = args.length;
    var prev = this.endT;
    var out = '[' + args.map(function (a, k) { self.endT = { t: target, k: k, n: n }; return self.ex(a); }).join(', ') + ']';
    this.endT = prev;
    return out;
  };
  Gp.callMulti = function (e, n) {
    if (e.n === 'call' && e.f.n === 'id' && !this.isVarAny(e.f.v)) {
      var name = e.f.v, self = this;
      var args = e.args.map(function (a) { return self.ex(a); }).join(', ');
      if (this.funcs[name]) return '__multiOf(' + jsName(name) + '(' + args + '), ' + n + ')';
      if (this.B[name]) return '__b2(' + JSON.stringify(name) + ', [' + args + '], ' + n + ')';
    }
    return '__multiOf(' + this.ex(e) + ', ' + n + ')';
  };
  Gp.ex = function (e) {
    var self = this, M = this.M;
    switch (e.n) {
      case 'num': return !M && e.f ? '__F(' + e.v + ')' : String(e.v);
      case 'str': return (e.ch ? '__Ch(' : '') + JSON.stringify(e.v) + (e.ch ? ')' : '');
      case 'jstr': return '(' + ['""'].concat(e.parts.filter(function (p) { return p !== ''; }).map(function (p) { return typeof p === 'string' ? JSON.stringify(p) : '__str(' + self.ex(p) + ')'; })).join(' + ') + ')';
      case 'paren': return '(' + this.ex(e.e) + ')';
      case 'id': {
        var v = e.v;
        if (this.isVarAny(v)) return jsName(v);
        if (this.funcs[v]) return M ? jsName(v) + '()' : jsName(v);
        if (v === 'true' || v === 'false') return v;
        if (v === 'nothing') return 'null';
        if (this.B[v] !== undefined) return M && typeof this.B[v] === 'function' ? '__b[' + JSON.stringify(v) + ']()' : '__b[' + JSON.stringify(v) + ']';
        return jsName(v);
      }
      case 'end':
        if (!this.endT) throw new PErr('`end` only works inside an index, like a(end).');
        return '__end(' + this.endT.t + ', ' + this.endT.k + ', ' + this.endT.n + ')';
      case 'colon': return '__ALL';
      case 'kw': return '__kw(' + JSON.stringify(e.k) + ', ' + this.ex(e.e) + ')';
      case 'un': return e.op === '-' ? '__neg(' + this.ex(e.a) + ')' : '__not(' + this.ex(e.a) + ')';
      case 'bin': {
        var a = this.ex(e.a), b = this.ex(e.b);
        if (e.op === '&&') return '(__T(' + a + ') && __T(' + b + '))';
        if (e.op === '||') return '(__T(' + a + ') || __T(' + b + '))';
        if (e.op === '=>') return '__pair(' + a + ', ' + b + ')';
        if (e.op === 'in') return '__in(' + a + ', ' + b + ')';
        var fn = { '+': '__add', '-': '__sub', '.+': '__eadd', '.-': '__esub', '*': '__mul', '/': '__div', '.*': '__emul', './': '__ediv', '÷': '__idiv', '%': '__rem',
          '\\': '__ldiv', '.\\': '__ldiv', '^': '__pow', '.^': '__epow', '==': '__eq', '~=': '__ne', '!=': '__ne', '<': '__lt', '>': '__gt', '<=': '__le', '>=': '__ge', '&': '__band', '|': '__bor' }[e.op];
        return fn + '(' + a + ', ' + b + ')';
      }
      case 'range': return '__range(' + this.ex(e.a) + ', ' + this.ex(e.b) + (e.s ? ', ' + this.ex(e.s) : '') + ')';
      case 'tern': return '(__T(' + this.ex(e.c) + ') ? ' + this.ex(e.a) + ' : ' + this.ex(e.b) + ')';
      case 'lambda': {
        var sc = {}; e.params.forEach(function (p) { sc[p] = 1; });
        this.scopes.push(sc);
        var body = this.ex(e.body);
        this.scopes.pop();
        return '((' + e.params.map(jsName).join(', ') + ') => ' + body + ')';
      }
      case 'handle': return this.funcs[e.name] ? jsName(e.name) : this.B[e.name] ? '__b[' + JSON.stringify(e.name) + ']' : jsName(e.name);
      case 'opfn': return { '+': '__add', '*': '__mul', '-': '__sub', '/': '__div' }[e.op];
      case 'mat': {
        if (!e.rows.length) return '[]';
        if (e.cell || e.list) return '[' + e.rows.map(function (r) { return r.map(function (x) { return self.ex(x); }).join(', '); }).join(', ') + ']';
        return '__mat([' + e.rows.map(function (r) { return '[' + r.map(function (x) { return self.ex(x); }).join(', ') + ']'; }).join(', ') + '])';
      }
      case 'comp': {
        var sc2 = {}; [].concat(e.v).forEach(function (p) { sc2[p] = 1; });
        this.scopes.push(sc2);
        var pv = Array.isArray(e.v) ? '[' + e.v.map(jsName).join(', ') + ']' : jsName(e.v);
        var s = '__iter(' + this.ex(e.iter) + ')' + (e.cond ? '.filter((' + pv + ') => __T(' + this.ex(e.cond) + '))' : '') + '.map((' + pv + ') => ' + this.ex(e.e) + ')';
        this.scopes.pop();
        return s;
      }
      case 'tuple': return '__tup([' + e.items.map(function (x) { return self.ex(x); }).join(', ') + '])';
      case 'field': return '__getf(' + this.ex(e.a) + ', ' + JSON.stringify(e.name) + ')';
      case 'tr': return '__tr(' + this.ex(e.a) + ')';
      case 'bcast': return '__bc(' + this.ex(e.f) + ', [' + e.args.map(function (x) { return self.ex(x); }).join(', ') + '])';
      case 'macro': {
        var args = e.args.map(function (x) { return self.ex(x); });
        if (e.name === '@show') return e.args.map(function (x, i) { return '__println(' + JSON.stringify((e.srcs[i] || '?') + ' = ') + ', __repr(' + args[i] + '))'; }).join(', ');
        if (this.B[e.name]) return '__b[' + JSON.stringify(e.name) + '](' + args.join(', ') + ')';
        throw new PErr(e.name + " isn't in the learning version of Julia.");
      }
      case 'index': {
        var tgt = this.ex(e.a);
        if (!this.hasEnd(e.args)) return '__ix(' + tgt + ', [' + e.args.map(function (x) { return self.ex(x); }).join(', ') + '])';
        var tv = '__t' + (this.tmp++);
        return '((' + tv + ') => __ix(' + tv + ', ' + this.idxArgs(e.args, tv) + '))(' + tgt + ')';
      }
      case 'call': {
        var f = e.f;
        var args2 = function () { return e.args.map(function (x) { return self.ex(x); }).join(', '); };
        if (f.n === 'id') {
          var name = f.v;
          if (this.isVarAny(name)) {
            if (!M) return jsName(name) + '(' + args2() + ')';
            if (!this.hasEnd(e.args)) return '__ix(' + jsName(name) + ', [' + args2() + '])';
            return '__ix(' + jsName(name) + ', ' + this.idxArgs(e.args, jsName(name)) + ')';
          }
          if (this.funcs[name]) {
            var fs = this.funcs[name];
            if (M && e.args.length > fs.params.length) throw new PErr('Too many inputs: ' + name + ' takes ' + fs.params.length + '.');
            var call = jsName(name) + '(' + args2() + ')';
            return M && fs.outs.length > 1 ? '__first(' + call + ')' : call;
          }
          if (this.B[name] !== undefined) return '__b[' + JSON.stringify(name) + '](' + args2() + ')';
          return M ? '__unknown(' + JSON.stringify(name) + ')' : jsName(name) + '(' + args2() + ')';
        }
        if (M) return '__ix(' + this.ex(f) + ', [' + args2() + '])';
        return '__call(' + this.ex(f) + ', [' + args2() + '])';
      }
    }
    throw new PErr("The learning version can't do this yet.");
  };
  Gp.hasEnd = function (args) {
    var found = false;
    var walk = function (x) {
      if (!x || typeof x !== 'object' || found) return;
      if (x.n === 'end') { found = true; return; }
      if (x.n === 'call' || x.n === 'index' || x.n === 'lambda') { if (x.n !== 'lambda') walk(x.f || x.a); return; }
      for (var k in x) if (k !== 'n') { var v = x[k]; if (Array.isArray(v)) v.forEach(function (y) { Array.isArray(y) ? y.forEach(walk) : walk(y); }); else walk(v); }
    };
    args.forEach(walk);
    return found;
  };

  /* ---------- Runtime ---------- */
  function JF(v) { this.v = v; }       // a Julia Float64 that happens to be whole (3.0), so it prints as 3.0
  JF.prototype.valueOf = function () { return this.v; };
  JF.prototype.toString = function () { return fmtJFloat(this.v); };
  function JC(c) { this.c = c; }        // a Julia Char
  JC.prototype.valueOf = function () { return this.c.codePointAt(0); };
  JC.prototype.toString = function () { return this.c; };

  function fmtJFloat(v) {
    if (v === Infinity) return 'Inf'; if (v === -Infinity) return '-Inf'; if (v !== v) return 'NaN';
    if (v !== 0 && (Math.abs(v) < 1e-4 || Math.abs(v) >= 1e16)) {
      var e = v.toExponential(); var m = e.split('e'); var mant = m[0].indexOf('.') < 0 ? m[0] + '.0' : m[0];
      return mant + 'e' + m[1].replace('+', '');
    }
    var s = String(v);
    return /[.eE]/.test(s) ? s : s + '.0';
  }
  function exp2(s) { return s.replace(/e([+-])(\d)$/, 'e$10$2'); }

  function makeRuntime(lang, con, prompt) {
    var J = lang === 'julia', M = !J;
    var R = {}, pend = '', steps = 0, depth = 0, curLine = 0;
    var err = function (msg) { var e = new Error(msg); e.fromLang = true; throw e; };
    R.__L = function (l) { curLine = l; };
    R.__line = function () { return curLine; };
    R.__tick = function () { if (++steps > 2e7) err('This loop ran for too long. Check that it can finish.'); };
    R.__depth = function (d) { depth += d; if (depth > 2000) err(M ? 'Maximum recursion limit reached. Check that your function stops calling itself.' : 'StackOverflowError: the function kept calling itself. Check that it can stop.'); };
    var write = function (s) { var parts = (pend + s).split('\n'); pend = parts.pop(); parts.forEach(function (p) { con.log(p); }); };
    R.__flush = function () { if (pend) { con.log(pend); pend = ''; } };

    var isA = Array.isArray;
    var isF = function (x) { return x instanceof JF || (typeof x === 'number' && !Number.isInteger(x)); };
    var num = function (x) { return x instanceof JF ? x.v : x instanceof JC ? x.c.codePointAt(0) : x; };
    var mk = function (v, f) { return J && f && typeof v === 'number' && Number.isInteger(v) ? new JF(v) : v; };
    var isStr = function (x) { return typeof x === 'string' || x instanceof JC; };
    var is2D = function (a) { return isA(a) && a.length > 0 && a.every(isA) && M; };
    R.__F = function (v) { return mk(v, true); };
    R.__Ch = function (c) { return J ? new JC(c) : c; };
    R.__num = num;

    /* type names, for errors and typeof */
    var jtype = function (x) {
      if (x === null || x === undefined) return 'Nothing';
      if (typeof x === 'boolean') return 'Bool';
      if (x instanceof JC) return 'Char';
      if (typeof x === 'string') return 'String';
      if (isF(x)) return 'Float64';
      if (typeof x === 'number') return 'Int64';
      if (x instanceof Map) return 'Dict{' + (x.size ? jtype(x.keys().next().value) + ', ' + jtype(x.values().next().value) : 'Any, Any') + '}';
      if (typeof x === 'function') return 'Function';
      if (isA(x) && x.__tuple) return 'Tuple{' + x.map(jtype).join(', ') + '}';
      if (isA(x)) { if (!x.length) return 'Vector{Any}'; var ts = x.map(jtype); var t = ts.every(function (y) { return y === ts[0]; }) ? ts[0] : ts.every(function (y) { return y === 'Int64' || y === 'Float64'; }) ? 'Float64' : 'Any'; return 'Vector{' + t + '}'; }
      return 'Any';
    };
    var mclass = function (x) {
      if (typeof x === 'boolean') return 'logical';
      if (typeof x === 'string') return 'char';
      if (typeof x === 'function') return 'function_handle';
      if (isA(x) && x.some(function (y) { return typeof y === 'string' && y.length !== 1; })) return 'cell';
      if (isA(x) && x.length && x.every(function (y) { return typeof y === 'boolean'; })) return 'logical';
      if (x && typeof x === 'object' && !isA(x)) return 'struct';
      return 'double';
    };

    /* ---- showing values ---- */
    var jshow = function (x, inner) {
      if (x === null || x === undefined) return 'nothing';
      if (x instanceof JF) return fmtJFloat(x.v);
      if (x instanceof JC) return inner ? "'" + x.c + "'" : x.c;
      if (typeof x === 'number') return Number.isInteger(x) ? String(x) : fmtJFloat(x);
      if (typeof x === 'string') return inner ? JSON.stringify(x) : x;
      if (typeof x === 'boolean') return String(x);
      if (typeof x === 'function') return x.__name || 'function';
      if (x && x.__type) return x.__type;
      if (x instanceof Map) return 'Dict(' + Array.from(x).map(function (kv) { return jshow(kv[0], 1) + ' => ' + jshow(kv[1], 1); }).join(', ') + ')';
      if (isA(x) && x.__pair) return jshow(x[0], 1) + ' => ' + jshow(x[1], 1);
      if (isA(x) && x.__tuple) return '(' + x.map(function (y) { return jshow(y, 1); }).join(', ') + (x.length === 1 ? ',' : '') + ')';
      if (isA(x)) {
        if (!x.length) return x.__t ? x.__t + '[]' : 'Any[]';
        if (x.every(isA) && x.length && x[0].length !== undefined && x.__mat) return '[' + x.map(function (r) { return r.map(function (y) { return jshow(y, 1); }).join(' '); }).join('; ') + ']';
        var anyF = x.some(isF) && x.every(function (y) { return typeof y === 'number' || y instanceof JF; });
        return '[' + x.map(function (y) { return anyF ? fmtJFloat(num(y)) : jshow(y, 1); }).join(', ') + ']';
      }
      if (typeof x === 'object') return '(' + Object.keys(x).map(function (k) { return k + ' = ' + jshow(x[k], 1); }).join(', ') + ')';
      return String(x);
    };
    var mnum = function (v) {
      if (typeof v === 'boolean') return v ? '1' : '0';
      if (v === Infinity) return 'Inf'; if (v === -Infinity) return '-Inf'; if (v !== v) return 'NaN';
      if (Number.isInteger(v) && Math.abs(v) < 1e10) return String(v);
      if (Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-4)) return exp2(v.toExponential(4));
      return v.toFixed(4);
    };
    var mrows = function (a) {
      var rows = is2D(a) ? a : [a];
      var flat = [].concat.apply([], rows);
      if (flat.some(function (y) { return typeof y === 'string'; })) return rows.map(function (r) { return '    ' + r.map(function (y) { return typeof y === 'string' ? "{'" + y + "'}" : '[' + mnum(y) + ']'; }).join('    '); });
      var allInt = flat.every(function (y) { return typeof y === 'boolean' || (Number.isInteger(y) && Math.abs(y) < 1e10); });
      var logical = flat.every(function (y) { return typeof y === 'boolean'; });
      var strs = flat.map(function (y) { return logical ? (y ? '1' : '0') : allInt ? String(num(y)) : mnum(num(y)); });
      var w = Math.max.apply(null, strs.map(function (s) { return s.length; })) + (logical ? 2 : allInt ? 3 : 4);
      if (!allInt) w = Math.max(w, 10); else if (!logical) w = Math.max(w, 6);
      var k = 0;
      return rows.map(function (r) { return r.map(function () { var s = strs[k++]; return new Array(Math.max(0, w - s.length) + 1).join(' ') + s; }).join(''); });
    };
    var mdisp = function (x) {
      if (x === undefined || x === null) return [];
      if (typeof x === 'string') return [x];
      if (typeof x === 'number' || typeof x === 'boolean') return [mnum(x)];
      if (typeof x === 'function') return ['    ' + (x.__src || '@function')];
      if (isA(x)) { if (!x.length) return []; return mrows(x); }
      if (typeof x === 'object') return Object.keys(x).map(function (k) { return '    ' + k + ': ' + (mdisp(x[k])[0] || '[]').trim(); });
      return [String(x)];
    };
    R.__show = function (name, x) {
      if (x === undefined) return;
      if (typeof x === 'string') { write(name + " = '" + x + "'\n"); return; }
      if (typeof x === 'number' || typeof x === 'boolean') { write(name + ' = ' + mnum(x) + '\n'); return; }
      if (isA(x) && !x.length) { write(name + ' =\n\n     []\n\n'); return; }
      if (typeof x === 'function') { write(name + ' =\n\n  function_handle with value:\n\n' + mdisp(x).join('\n') + '\n\n'); return; }
      write(name + ' =\n\n' + mdisp(x).join('\n') + '\n\n');
    };
    R.__str = function (x) { return J ? jshow(x) : typeof x === 'string' ? x : mnum(x); };
    R.__repr = function (x) { return jshow(x, 1); };
    R.__println = function () { write(Array.prototype.map.call(arguments, function (x) { return typeof x === 'string' ? x : jshow(x); }).join('') + '\n'); };

    /* ---- printf-style formatting ---- */
    var cfmt = function (fmt, args) {
      if (M) fmt = fmt.replace(/\\(n|t|r|\\|a|b|f)/g, function (m, c) { return ({ n: '\n', t: '\t', r: '\r', '\\': '\\', a: '', b: '', f: '' })[c]; });
      var flat = [];
      args.forEach(function (a) { if (isA(a)) flat.push.apply(flat, is2D(a) ? [].concat.apply([], a[0].map(function (_, j) { return a.map(function (r) { return r[j]; }); })) : a); else flat.push(a); });
      var re = /%([-+ 0#]*)(\d+|\*)?(?:\.(\d+))?([dicfeEgGsuxX%])/g;
      var specs = (fmt.match(re) || []).filter(function (s) { return s !== '%%'; }).length;
      var out = '', ai = 0, pass = 0;
      do {
        var stop = false;
        var piece = '', lastIdx = 0, m;
        re.lastIndex = 0;
        while ((m = re.exec(fmt))) {
          piece += fmt.slice(lastIdx, m.index); lastIdx = re.lastIndex;
          if (m[4] === '%') { piece += '%'; continue; }
          if (ai >= flat.length && (pass > 0 || flat.length)) { stop = true; break; }
          var v = flat[ai++], fl = m[1] || '', w = m[2] ? +m[2] : 0, p = m[3] !== undefined ? +m[3] : null, c = m[4], s;
          if (v === undefined) s = '';
          else if (c === 's') s = isStr(v) ? String(v) : J ? jshow(v) : mnum(num(v)).replace(/\.?0+$/, function (z) { return /\./.test(mnum(num(v))) ? '' : z; });
          else if (c === 'c') s = typeof v === 'number' ? String.fromCharCode(v) : String(v);
          else {
            var x = num(typeof v === 'string' && M ? (v.length === 1 ? v.charCodeAt(0) : Number(v)) : v);
            if (typeof v === 'string' && M && v.length !== 1) { s = v; }
            else if (c === 'd' || c === 'i' || c === 'u') s = Number.isInteger(+x) ? String(+x) : (M ? exp2((+x).toExponential(6)) : String(Math.round(x)));
            else if (c === 'f') s = (+x).toFixed(p === null ? 6 : p);
            else if (c === 'e' || c === 'E') { s = exp2((+x).toExponential(p === null ? 6 : p)); if (c === 'E') s = s.toUpperCase(); }
            else if (c === 'g' || c === 'G') { var P2 = p === null ? 6 : p || 1; var ex = x === 0 ? 0 : Math.floor(Math.log10(Math.abs(x))); s = ex < -4 || ex >= P2 ? exp2((+x).toExponential(P2 - 1).replace(/\.?0+e/, 'e')) : String(parseFloat((+x).toPrecision(P2))); }
            else if (c === 'x' || c === 'X') { s = Math.trunc(x).toString(16); if (c === 'X') s = s.toUpperCase(); }
            if (fl.indexOf('+') >= 0 && +x >= 0) s = '+' + s;
          }
          if (s.length < w) s = fl.indexOf('-') >= 0 ? s + new Array(w - s.length + 1).join(' ') : (fl.indexOf('0') >= 0 && c !== 's' ? s.replace(/^([+-]?)/, '$1' + new Array(w - s.length + 1).join('0')) : new Array(w - s.length + 1).join(' ') + s);
          piece += s;
        }
        if (!stop) piece += fmt.slice(lastIdx);
        out += piece; pass++;
      } while (!stop && specs && ai < flat.length && pass < 10000);
      return out;
    };

    /* ---- maths ---- */
    var dimErr = function () { err(M ? 'Arrays have incompatible sizes for this operation.' : 'DimensionMismatch: the arrays have different lengths.'); };
    var scal = function (op, a, b) {
      if (op === 'eq') return J && isA(a) && isA(b) ? eqDeep(a, b) : num(a) === num(b) || (isStr(a) && isStr(b) && String(a) === String(b));
      if (isStr(a) || isStr(b)) {
        if (op === 'add' && M) return String(a) + (typeof b === 'number' ? mnum(b) : String(b));
        if (op === 'mul' && J && isStr(a) && isStr(b)) return String(a) + String(b);
        if (op === 'pow' && J && isStr(a)) return new Array(num(b) + 1).join(a);
        if (op === 'lt' || op === 'gt' || op === 'le' || op === 'ge') { a = String(a); b = String(b); }
        else if (J) err('MethodError: you can\'t use ' + ({ add: '+', sub: '-', mul: '*', div: '/', pow: '^' }[op] || op) + ' with a ' + jtype(a) + ' and a ' + jtype(b) + (op === 'add' ? '. Join text with * like "a" * "b", or use "$(x)".' : '.'));
        else if (a.length === 1 && b.length === 1) { a = a.charCodeAt(0); b = b.charCodeAt(0); }
        else err('You can\'t do maths with text here. Use num2str to turn a number into text, or str2double to turn text into a number.');
      }
      if (a === null || b === null || a === undefined || b === undefined) err(J ? 'MethodError: one of the values is nothing.' : 'One of the values is empty.');
      var f = isF(a) || isF(b), x = num(a), y = num(b);
      switch (op) {
        case 'add': return mk(x + y, f);
        case 'sub': return mk(x - y, f);
        case 'mul': return mk(x * y, f);
        case 'div': return J ? mk(x / y, true) : x / y;
        case 'pow':
          if (J && !f && y < 0) err('DomainError: Can\'t raise an integer to a negative power. Use a float, like 2.0^-1.');
          return mk(Math.pow(x, y), f);
        case 'idiv': if (y === 0) err('DivideError: integer division error'); return mk(Math.trunc(x / y), f);
        case 'rem': if (J && !f && y === 0) err('DivideError: integer division error'); return mk(x % y, f);
        case 'lt': return x < y; case 'gt': return x > y; case 'le': return x <= y; case 'ge': return x >= y;
        case 'band': return !!(x && y); case 'bor': return !!(x || y);
      }
    };
    var bc = function (op, a, b) {
      var A = isA(a) && !a.__tuple ? a : null, Bv = isA(b) && !b.__tuple ? b : null;
      if (A && Bv) {
        // MATLAB: a row and a column make a table
        if (M && is2D(A) !== is2D(Bv) && (is2D(A) ? A.every(function (r) { return r.length === 1; }) : Bv.every(function (r) { return r.length === 1; }))) {
          var col = is2D(A) ? A : Bv, row = is2D(A) ? Bv : A;
          return col.map(function (r) { return row.map(function (y) { return is2D(A) ? bc(op, r[0], y) : bc(op, y, r[0]); }); });
        }
        if (A.length !== Bv.length) dimErr();
        return A.map(function (x, i) { return bc(op, x, Bv[i]); });
      }
      if (A) return A.map(function (x) { return bc(op, x, b); });
      if (Bv) return Bv.map(function (y) { return bc(op, a, y); });
      return scal(op, a, b);
    };
    var arrOK = function (opname, a, b) {
      // Julia doesn't add a number to a whole array with + (you need .+)
      if (J && (isA(a) !== isA(b)) && !(isA(a) && a.__tuple) && !(isA(b) && b.__tuple)) err('MethodError: no method matching ' + opname + '(::' + jtype(a) + ', ::' + jtype(b) + '). To do it to every item, use .' + opname + ' instead.');
    };
    var matmul = function (a, b) {
      var A2 = is2D(a) ? a : [a], B2 = is2D(b) ? b : [b];
      if (A2[0].length !== B2.length) err('Incorrect dimensions for matrix multiplication. To multiply each pair of items, use .* instead.');
      var r = A2.map(function (row) { return B2[0].map(function (_, j) { return row.reduce(function (s, x, k) { return s + num(x) * num(B2[k][j]); }, 0); }); });
      if (r.length === 1 && r[0].length === 1) return r[0][0];
      return r.length === 1 ? r[0] : r;
    };
    R.__add = function (a, b) { arrOK('+', a, b); return bc('add', a, b); };
    R.__sub = function (a, b) { arrOK('-', a, b); return bc('sub', a, b); };
    R.__eadd = function (a, b) { return bc('add', a, b); };
    R.__esub = function (a, b) { return bc('sub', a, b); };
    R.__mul = function (a, b) {
      if (isA(a) && isA(b)) { if (M) return matmul(a, b); err('MethodError: you can\'t * two Vectors. To multiply each pair of items, use .* instead.'); }
      return bc('mul', a, b);
    };
    R.__emul = function (a, b) { return bc('mul', a, b); };
    R.__div = function (a, b) { if (isA(b)) err(M ? 'To divide by each item, use ./ instead.' : 'To divide by each item, use ./ instead.'); return bc('div', a, b); };
    R.__ediv = function (a, b) { return bc('div', a, b); };
    R.__ldiv = function (a, b) { return bc('div', b, a); };
    R.__pow = function (a, b) {
      if (isA(a) || isA(b)) err(M ? 'To raise each item to a power, use .^ instead (like a.^2).' : 'MethodError: to raise each item to a power, use .^ instead (like a .^ 2).');
      return scal('pow', a, b);
    };
    R.__epow = function (a, b) { return bc('pow', a, b); };
    R.__idiv = function (a, b) { return bc('idiv', a, b); };
    R.__rem = function (a, b) { return bc('rem', a, b); };
    var eqDeep = function (a, b) {
      if (isA(a) && isA(b)) return a.length === b.length && a.every(function (x, i) { return eqDeep(x, b[i]); });
      if (a instanceof Map && b instanceof Map) return a.size === b.size && Array.from(a).every(function (kv) { return b.has(kv[0]) && eqDeep(kv[1], b.get(kv[0])); });
      return num(a) === num(b) || (isStr(a) && isStr(b) && String(a) === String(b)) || (a === null && b === null);
    };
    R.__eq = function (a, b) {
      if (J) return eqDeep(a, b);
      if (typeof a === 'string' && typeof b === 'string') { if (a.length === b.length) return a.length === 1 ? a === b : Array.from(a).map(function (c, i) { return c === b[i]; }); err('Arrays have incompatible sizes. To compare text, use strcmp(a, b).'); }
      return bc('eq', a, b);
    };
    R.__ne = function (a, b) { var r = R.__eq(a, b); return isA(r) ? r.map(function (x) { return isA(x) ? x.map(function (y) { return !y; }) : !x; }) : !r; };
    ['lt', 'gt', 'le', 'ge'].forEach(function (o) {
      R['__' + o] = function (a, b) {
        if (J && (isA(a) || isA(b))) err('MethodError: you can\'t compare a whole array with ' + ({ lt: '<', gt: '>', le: '<=', ge: '>=' })[o] + '. Use .' + ({ lt: '<', gt: '>', le: '<=', ge: '>=' })[o] + ' or a loop.');
        return bc(o, a, b);
      };
    });
    R.__band = function (a, b) { return bc('band', a, b); };
    R.__bor = function (a, b) { return bc('bor', a, b); };
    R.__neg = function (a) { return isA(a) ? a.map(R.__neg) : isStr(a) ? err('You can\'t make text negative.') : mk(-num(a), isF(a)); };
    R.__not = function (a) {
      if (isA(a)) return a.map(R.__not);
      if (J && typeof a !== 'boolean') err('MethodError: ! only works on true or false, not ' + jtype(a) + '.');
      return !num(a);
    };
    R.__T = function (x) {
      if (J) { if (typeof x !== 'boolean') err('TypeError: non-boolean (' + jtype(x) + ') used in boolean context. Conditions must be true or false.'); return x; }
      if (isA(x)) { var f = [].concat.apply([], x); return f.length > 0 && f.every(function (y) { return !!num(y); }); }
      if (typeof x === 'string') return x.length > 0 && Array.from(x).every(function (c) { return c.charCodeAt(0) !== 0; });
      return !!num(x);
    };
    R.__in = function (x, c) { return __iterArr(c).some(function (y) { return eqDeep(x, y); }); };
    R.__pair = function (a, b) { var p = [a, b]; p.__pair = true; return p; };
    R.__tup = function (items) { items.__tuple = true; return items; };
    R.__untuple = function (v, n) { if (!isA(v)) err('Can\'t split ' + jshow(v, 1) + ' into ' + n + ' values.'); if (v.length < n) err('BoundsError: there are only ' + v.length + ' values to give out.'); return v; };
    R.__multi = function (vals) { vals.__multi = true; return vals; };
    R.__multiOf = function (v, n) { if (isA(v) && v.__multi) { if (v.length < n) err('Too many output arguments.'); return v; } if (n > 1) err('Too many output arguments: this only gives back one value.'); return [v]; };
    R.__first = function (v) { return isA(v) && v.__multi ? v[0] : v; };
    R.__out = function (v, name) { if (v === undefined) err('Output argument "' + name + '" (and possibly others) not assigned a value in the execution of the function.'); return v; };
    R.__case = function (v, c) {
      if (isA(c)) return c.some(function (y) { return R.__case(v, y); });
      if (typeof v === 'string' || typeof c === 'string') return String(v) === String(c);
      return num(v) === num(c);
    };
    R.__unknown = function (n) { err("Unrecognized function or variable '" + n + "'."); };
    R.__kw = function (k, v) { return { __kw: true, k: k, v: v }; };
    var kwargs = function (args) { var kw = {}; var pos = args.filter(function (a) { if (a && a.__kw) { kw[a.k] = a.v; return false; } return true; }); return [pos, kw]; };
    R.__call = function (f, args) { if (typeof f !== 'function') err('MethodError: objects of type ' + jtype(f) + ' are not callable.'); return f.apply(null, args); };
    R.__bc = function (f, args) {
      var n = 0; args.forEach(function (a) { if (isA(a)) n = Math.max(n, a.length); });
      var out = []; for (var i = 0; i < n; i++) out.push(f.apply(null, args.map(function (a) { return isA(a) ? a[i] : a; })));
      return out;
    };
    R.__getf = function (o, k) {
      if (o && typeof o === 'object' && !isA(o) && k in o) return o[k];
      err(M ? 'Unrecognized field name "' + k + '".' : 'type ' + jtype(o) + ' has no field ' + k);
    };
    R.__setf = function (o, k, v) { if (o === undefined || o === null || isA(o) && !o.length) o = {}; if (typeof o !== 'object' || isA(o)) err('You can only use .' + k + ' on a struct.'); var c = M ? Object.assign({}, o) : o; c[k] = v; return c; };

    /* ---- ranges, arrays and indexing ---- */
    R.__range = function (a, b, s) {
      var f = isF(a) || isF(b) || (s !== undefined && isF(s));
      a = num(a); b = num(b); s = s === undefined ? 1 : num(s);
      if (s === 0) return [];
      var out = [], n = Math.floor((b - a) / s + 1e-10);
      if (n > 1e7) err('That range is too big.');
      for (var i = 0; i <= n; i++) out.push(mk(a + i * s, f && J));
      return out;
    };
    R.__mat = function (rows) {
      var hcat = function (r) {
        if (r.some(isStr)) return r.map(function (x) { return isA(x) ? x.map(String).join('') : typeof x === 'number' ? (M ? String.fromCharCode(x) : String(x)) : String(x); }).join('');
        var out = [];
        r.forEach(function (x) {
          if (isA(x) && is2D(x)) { if (!out.length) out = x.map(function (row) { return row.slice(); }); else { if (!is2D(out) || out.length !== x.length) err('Dimensions of arrays being concatenated are not consistent.'); out = out.map(function (row, i) { return row.concat(x[i]); }); } }
          else if (isA(x)) { if (is2D(out)) err('Dimensions of arrays being concatenated are not consistent.'); out.push.apply(out, x); }
          else { if (is2D(out)) err('Dimensions of arrays being concatenated are not consistent.'); out.push(x); }
        });
        return out;
      };
      if (rows.length === 1) return hcat(rows[0]);
      var rs = rows.map(hcat);
      if (rs.every(isStr)) { if (M && rs.some(function (s) { return s.length !== rs[0].length; })) err('Dimensions of arrays being concatenated are not consistent.'); return rs; }
      var out = [];
      rs.forEach(function (r) { if (is2D(r)) out.push.apply(out, r); else out.push(isA(r) ? r : [r]); });
      var w = out[0].length;
      if (out.some(function (r) { return r.length !== w; })) err(M ? 'Dimensions of arrays being concatenated are not consistent.' : 'ArgumentError: the rows have different lengths.');
      if (J) out.__mat = true;
      return out;
    };
    var size = function (a) {
      if (a === undefined || a === null) return [0, 0];
      if (isA(a)) return is2D(a) ? [a.length, a[0].length] : M ? [a.length ? 1 : 0, a.length] : [a.length];
      if (typeof a === 'string') return [a.length ? 1 : 0, a.length];
      if (a instanceof Map) return [a.size];
      return [1, 1];
    };
    var numel = function (a) { var s = size(a); return s.reduce(function (x, y) { return x * y; }, 1); };
    R.__end = function (a, k, n) {
      if (J && isA(a) && a.__mat && n === 2) return k === 0 ? a.length : a[0].length;
      if (n === 1) return typeof a === 'string' ? Array.from(a).length : numel(a);
      var s = size(a); return s[k] !== undefined ? s[k] : 1;
    };
    R.__ALL = { __all: true };
    var badIdx = function (i, len, a) {
      if (M) {
        if (!(i >= 1) || !Number.isInteger(i)) err('Index in position 1 is invalid. Array indices must be positive integers or logical values.');
        err('Index exceeds the number of array elements. Index must not exceed ' + len + '.');
      }
      err('BoundsError: attempt to access ' + len + '-element ' + jtype(a) + ' at index [' + jshow(i) + ']');
    };
    var idxList = function (i, len) {
      if (i && i.__all) { var r = []; for (var k = 1; k <= len; k++) r.push(k); return r; }
      if (isA(i)) { if (i.length && i.every(function (y) { return typeof y === 'boolean'; })) { var out = []; i.forEach(function (y, k) { if (y) out.push(k + 1); }); return out; } return i.map(num); }
      if (typeof i === 'boolean' && M) return i ? [1] : [];
      return null;
    };
    var pick = function (arr, i, a) {
      var len = arr.length, n = num(i);
      if (J && isF(i) && !Number.isInteger(n)) err('ArgumentError: invalid index: ' + jshow(i, 1) + ' of type Float64');
      if (!(n >= 1 && n <= len && Number.isInteger(n))) badIdx(n, len, a);
      return arr[n - 1];
    };
    R.__ix = function (a, idx) {
      if (typeof a === 'function') return a.apply(null, idx);
      if (a instanceof Map) { var key = idx[0]; var hit = Array.from(a.keys()).find(function (k) { return eqDeep(k, key); }); if (hit === undefined && !a.has(key)) err('KeyError: key ' + jshow(key, 1) + ' not found'); return a.get(hit !== undefined ? hit : key); }
      if (a === undefined) err(M ? 'Unrecognized function or variable.' : 'UndefVarError: not defined');
      if (typeof a === 'number' || typeof a === 'boolean' || a instanceof JF) a = [a];
      if (typeof a === 'object' && !isA(a) && !(a instanceof JC)) err('You can\'t index into a struct with ( ).');
      var isS = typeof a === 'string', arr = isS ? Array.from(a) : a;
      if (idx.length === 0) return a;
      if (idx.length === 1) {
        var lin = is2D(arr) ? [].concat.apply([], arr[0].map(function (_, j) { return arr.map(function (r) { return r[j]; }); })) : arr;
        var L = idxList(idx[0], lin.length);
        if (L) { var res = L.map(function (k) { return pick(lin, k, a); }); return isS ? res.join('') : res; }
        var v = pick(lin, idx[0], a);
        return isS && J ? new JC(v) : v;
      }
      if (idx.length === 2) {
        var rows = is2D(arr) ? arr : [arr];
        var RL = idxList(idx[0], rows.length), CL = idxList(idx[1], rows[0] ? rows[0].length : 0);
        var rsel = RL || [num(idx[0])], csel = CL || [num(idx[1])];
        var out = rsel.map(function (r) { var row = pick(rows, r, a); return csel.map(function (c) { return pick(row, c, a); }); });
        if (!RL && !CL) return out[0][0];
        if (isS) return out.map(function (r) { return r.join(''); }).join('');
        if (out.length === 1) return out[0];
        return out;
      }
      err('The learning version only does 1 or 2 indexes.');
    };
    R.__setix = function (a, idx, v) {
      if (a instanceof Map) { a.set(idx[0], v); return a; }
      if (a === undefined || a === null) a = [];
      if (typeof a === 'number' || typeof a === 'boolean') a = [a];
      var isS = typeof a === 'string';
      if (J && isS) err('MethodError: text can\'t be changed. Make new text instead.');
      var arr = isS ? Array.from(a) : M ? (is2D(a) ? a.map(function (r) { return r.slice(); }) : a.slice()) : a;
      var del = M && isA(v) && !v.length;
      if (idx.length === 1) {
        var L = idxList(idx[0], arr.length) || [num(idx[0])];
        if (del) { var keep = arr.filter(function (_, k) { return L.indexOf(k + 1) < 0; }); return isS ? keep.join('') : keep; }
        L.forEach(function (k, j) {
          if (!(k >= 1) || !Number.isInteger(k)) badIdx(k, arr.length, a);
          if (k > arr.length) { if (J) badIdx(k, arr.length, a); while (arr.length < k - 1) arr.push(isS ? ' ' : 0); }
          var val = isA(v) && !isS ? (v.length === L.length ? v[j] : v.length === 1 ? v[0] : err(M ? 'Unable to perform assignment because the left and right sides have a different number of elements.' : 'DimensionMismatch')) : isS && typeof v === 'string' ? (v.length === L.length ? v[j] : v[0]) : v;
          arr[k - 1] = val;
        });
        return isS ? arr.join('') : arr;
      }
      if (idx.length === 2) {
        var rows = is2D(arr) ? arr : arr.length ? [arr] : [];
        var RL = idxList(idx[0], rows.length) || [num(idx[0])], CL = idxList(idx[1], rows[0] ? rows[0].length : 0) || [num(idx[1])];
        var w = Math.max(rows[0] ? rows[0].length : 0, Math.max.apply(null, CL));
        var h = Math.max(rows.length, Math.max.apply(null, RL));
        while (rows.length < h) rows.push([]);
        rows.forEach(function (r) { while (r.length < w) r.push(0); });
        var vi = 0, flatV = isA(v) ? [].concat.apply([], v) : null;
        RL.forEach(function (r) { CL.forEach(function (c) { rows[r - 1][c - 1] = flatV ? flatV[vi++] : v; }); });
        if (rows.length === 1 && M) return rows[0];
        return rows;
      }
      err('The learning version only does 1 or 2 indexes.');
    };
    var __iterArr = function (x) {
      if (x === null || x === undefined) return [];
      if (typeof x === 'string') return J ? Array.from(x).map(function (c) { return new JC(c); }) : Array.from(x);
      if (x instanceof Map) return Array.from(x).map(function (kv) { return R.__pair(kv[0], kv[1]); });
      if (isA(x)) return is2D(x) && M ? x[0].map(function (_, j) { return x.map(function (r) { return [r[j]]; }); }) : x;
      return [x];
    };
    R.__iter = __iterArr;
    R.__tr = function (a) {
      if (!isA(a)) return a;
      if (!a.length) return a;
      if (is2D(a)) { var t = a[0].map(function (_, j) { return a.map(function (r) { return r[j]; }); }); return t.length === 1 ? t[0] : t; }
      return a.map(function (x) { return [x]; });
    };

    /* ---- reading input ---- */
    var readLine = function () { var x = prompt(); return x; };

    /* ---- built-in functions ---- */
    var B = {};
    var flat = function (a) { return isA(a) ? [].concat.apply([], a.map(flat)) : [a]; };
    var vec = function (a) { return isA(a) ? a : typeof a === 'string' ? Array.from(a) : [a]; };
    var colwise = function (a, f) { if (is2D(a)) { var r = a[0].map(function (_, j) { return f(a.map(function (row) { return row[j]; })); }); return r; } return f(vec(a)); };
    var sumOf = function (v) { var f = v.some(isF); return mk(v.reduce(function (s, x) { return s + num(x); }, 0), f); };
    var cmpVals = function (x, y) { if (isStr(x) && isStr(y)) return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0; return num(x) - num(y); };
    var mapNum = function (f, keepInt) { return function (x) { if (isA(x)) return x.map(mapNum(f, keepInt)); var r = f(num(x)); return keepInt && !isF(x) ? r : mk(r, J); }; };
    var argMax = function (v, sign) { if (!v.length) return [[], []]; var bi = 0; v.forEach(function (x, i) { if (sign * cmpVals(x, v[bi]) > 0) bi = i; }); return [v[bi], bi + 1]; };

    // shared maths
    B.abs = function (x) { return isA(x) ? x.map(B.abs) : mk(Math.abs(num(x)), isF(x)); };
    B.sqrt = function (x) { if (isA(x)) { if (J) err('MethodError: use sqrt.(a) to take the square root of every item.'); return x.map(B.sqrt); } if (J && num(x) < 0) err('DomainError with ' + jshow(x) + ': sqrt was called with a negative number.'); return mk(Math.sqrt(num(x)), true); };
    B.exp = mapNum(Math.exp); B.log = mapNum(Math.log); B.log10 = mapNum(Math.log10); B.log2 = mapNum(Math.log2);
    B.sin = mapNum(Math.sin); B.cos = mapNum(Math.cos); B.tan = mapNum(Math.tan); B.atan = mapNum(Math.atan); B.asin = mapNum(Math.asin); B.acos = mapNum(Math.acos);
    B.sign = function (x) { return isA(x) ? x.map(B.sign) : mk(Math.sign(num(x)), isF(x)); };
    var rounder = function (fn) {
      return function (a, b) {
        if (J && (a === B.Int || a === 'Int')) return Math[fn](num(b)) + 0;
        if (isA(a)) return a.map(function (x) { return rounder(fn)(x, b); });
        if (fn === 'round' && b !== undefined && !(b && b.__kw)) { var p = Math.pow(10, num(b)); return mk(Math.round(num(a) * p) / p, true); }
        if (fn === 'round' && b && b.__kw && b.k === 'digits') { var p2 = Math.pow(10, num(b.v)); return mk(Math.round(num(a) * p2) / p2, true); }
        var r = fn === 'round' ? (num(a) < 0 ? -Math.round(-num(a)) : Math.round(num(a))) : Math[fn](num(a));
        return J ? mk(r, isF(a)) : r;
      };
    };
    B.round = rounder('round'); B.floor = rounder('floor'); B.ceil = rounder('ceil'); B.fix = rounder('trunc'); B.trunc = rounder('trunc');
    B.mod = function (a, b) { return bc('add', 0, isA(a) || isA(b) ? bc('rem', a, b).map(function (r, i) { var bb = isA(b) ? b[i] : b; return r !== 0 && (num(r) < 0) !== (num(bb) < 0) ? mk(num(r) + num(bb), isF(r)) : r; }) : (function () { var r = num(a) % num(b); if (num(b) === 0) return M ? num(a) : err('DivideError: integer division error'); return mk(r !== 0 && (r < 0) !== (num(b) < 0) ? r + num(b) : r, isF(a) || isF(b)); })()); };
    B.rem = function (a, b) { return R.__rem(a, b); };
    B.factorial = function (n) { if (isA(n)) return n.map(B.factorial); n = num(n); if (n < 0 || !Number.isInteger(n)) err('factorial needs a whole number 0 or more.'); if (J && n > 20) err('OverflowError: ' + n + ' is too large to look up in the table; consider using `factorial(big(' + n + '))` instead'); var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; };
    B.gcd = function (a, b) { a = Math.abs(num(a)); b = Math.abs(num(b)); while (b) { var t = b; b = a % b; a = t; } return a; };
    B.lcm = function (a, b) { return Math.abs(num(a) * num(b)) / B.gcd(a, b); };
    B.isprime = function (n) { if (isA(n)) return n.map(B.isprime); n = num(n); if (n < 2 || !Number.isInteger(n)) return false; for (var i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
    B.max = function (a, b) {
      if (b !== undefined && !(isA(b) && !b.length)) { if (J) { var all = Array.prototype.slice.call(arguments); return all.reduce(function (x, y) { return cmpVals(y, x) > 0 ? y : x; }); } return bc('gt', a, b) === true ? a : isA(a) || isA(b) ? bc('add', 0, isA(a) ? a.map(function (x, i) { var y = isA(b) ? b[i] : b; return num(x) >= num(y) ? x : y; }) : b.map(function (y) { return num(a) >= num(y) ? a : y; })) : b; }
      return colwise(a, function (v) { return argMax(v, 1)[0]; });
    };
    B.min = function (a, b) {
      if (b !== undefined && !(isA(b) && !b.length)) { if (J) { var all = Array.prototype.slice.call(arguments); return all.reduce(function (x, y) { return cmpVals(y, x) < 0 ? y : x; }); } return isA(a) || isA(b) ? bc('add', 0, isA(a) ? a.map(function (x, i) { var y = isA(b) ? b[i] : b; return num(x) <= num(y) ? x : y; }) : b.map(function (y) { return num(a) <= num(y) ? a : y; })) : (num(a) <= num(b) ? a : b); }
      return colwise(a, function (v) { return argMax(v, -1)[0]; });
    };
    B.sum = function (a, f) { if (J && typeof a === 'function') return sumOf(vec(f).map(function (x) { return a(x); })); return colwise(a, sumOf); };
    B.prod = function (a) { return colwise(a, function (v) { return mk(v.reduce(function (s, x) { return s * num(x); }, 1), v.some(isF)); }); };
    B.cumsum = function (a) { var s = 0, f = false; return vec(a).map(function (x) { f = f || isF(x); s += num(x); return mk(s, f); }); };
    B.length = function (a) { if (a instanceof Map) return a.size; if (typeof a === 'string') return Array.from(a).length; if (!isA(a)) return 1; return M ? (a.length ? Math.max.apply(null, size(a)) : 0) : a.__mat ? a.length * a[0].length : a.length; };
    B.isempty = function (a) { return a === null || a === undefined || (a instanceof Map ? a.size === 0 : (isA(a) || typeof a === 'string') && a.length === 0); };
    B.reverse = function (a) { return typeof a === 'string' ? Array.from(a).reverse().join('') : vec(a).slice().reverse(); };
    B.any = function (a, b) { if (J && typeof a === 'function') return vec(b).some(function (x) { return R.__T(a(x)); }); return flat(a).some(function (x) { return !!num(x); }); };
    B.all = function (a, b) { if (J && typeof a === 'function') return vec(b).every(function (x) { return R.__T(a(x)); }); return flat(a).every(function (x) { return !!num(x); }); };
    B.error = function (m) { err(J ? (typeof m === 'string' ? m : jshow(m)) : cfmt(String(m), Array.prototype.slice.call(arguments, 1))); };
    B.rand = function (a, b) {
      if (J && isA(a)) return a[Math.floor(Math.random() * a.length)];
      if (J && a === undefined) return Math.random();
      if (a === undefined) return Math.random();
      var r = num(a), c = b === undefined ? (M ? r : 1) : num(b);
      var m = []; for (var i = 0; i < r; i++) { var row = []; for (var j = 0; j < c; j++) row.push(Math.random()); m.push(row); }
      return J ? m.map(function (x) { return x[0]; }) : r === 1 ? m[0] : m;
    };
    B.pi = Math.PI; B.Inf = Infinity; B.NaN = NaN; B.eps = Number.EPSILON;
    B['π'] = Math.PI;

    if (M) {
      B.pi = function () { return Math.PI; }; B.Inf = function () { return Infinity; }; B.inf = B.Inf; B.NaN = function () { return NaN; }; B.nan = B.NaN; B.eps = function () { return Number.EPSILON; };
      B.true = function () { return true; }; B.false = function () { return false; };
      B.disp = function (x) { if (arguments.length !== 1) err('disp takes one value. To show several things, join them: disp([\'x = \', num2str(x)])'); var lines = mdisp(x); if (lines.length) write(lines.join('\n') + '\n'); };
      B.display = B.disp;
      B.fprintf = function (fmt) { if (arguments.length === 0) err('fprintf needs some text to print.'); if (typeof fmt !== 'string') { write(mdisp(fmt).join('\n') + '\n'); return; } write(cfmt(fmt, Array.prototype.slice.call(arguments, 1))); };
      B.sprintf = function (fmt) { return cfmt(String(fmt), Array.prototype.slice.call(arguments, 1)); };
      B.num2str = function (x, p) {
        if (typeof x === 'string') return x;
        if (typeof p === 'string') return cfmt(p, [x]);
        if (isA(x)) return vec(x).map(function (y) { return B.num2str(y, p); }).join('  ');
        if (typeof x === 'boolean') return x ? '1' : '0';
        x = num(x);
        if (Number.isInteger(x)) return String(x);
        if (!isFinite(x)) return mnum(x);
        var N = p !== undefined ? num(p) : Math.max(1, Math.floor(Math.log10(Math.abs(x))) + 5);
        var s = x.toPrecision(N);
        if (/e/.test(s)) return exp2(s.replace(/\.?0+e/, 'e'));
        return s.indexOf('.') >= 0 ? s.replace(/\.?0+$/, '') : s;
      };
      B.int2str = function (x) { return isA(x) ? x.map(B.int2str).join('  ') : String(Math.round(num(x))); };
      B.mat2str = function (x) { if (!isA(x)) return mnum(x).replace(/\.?0+$/, function (z) { return /\./.test(mnum(x)) ? '' : z; }); var rows = is2D(x) ? x : [x]; return '[' + rows.map(function (r) { return r.map(function (y) { return B.num2str(y, 15); }).join(' '); }).join(';') + ']'; };
      B.str2num = function (s) { var t = String(s).trim(); if (/^\[.*\]$/.test(t)) return t.slice(1, -1).trim().split(/[\s,]+/).filter(Boolean).map(Number); var n = Number(t); return t === '' || isNaN(n) ? [] : n; };
      B.str2double = function (s) { var t = String(s).trim(); var n = Number(t); return t === '' || isNaN(n) ? NaN : n; };
      B.string = function (x) { return typeof x === 'string' ? x : B.num2str(x); };
      B.char = function (x) { return isA(x) ? x.map(function (c) { return String.fromCharCode(num(c)); }).join('') : typeof x === 'number' ? String.fromCharCode(x) : String(x); };
      B.double = function (x) { return typeof x === 'string' ? (x.length === 1 ? x.charCodeAt(0) : Array.from(x).map(function (c) { return c.charCodeAt(0); })) : isA(x) ? x.map(num) : +num(x); };
      B.int32 = B.int64 = B.int16 = B.int8 = B.uint8 = function (x) { return isA(x) ? x.map(function (y) { return Math.round(num(y)); }) : Math.round(num(x)); };
      B.logical = function (x) { return isA(x) ? x.map(function (y) { return !!num(y); }) : !!num(x); };
      B.class = function (x) { return mclass(x); };
      B.isnumeric = function (x) { return mclass(x) === 'double'; }; B.ischar = function (x) { return typeof x === 'string'; }; B.islogical = function (x) { return mclass(x) === 'logical'; };
      B.isstring = function () { return false; }; B.iscell = function (x) { return mclass(x) === 'cell'; };
      B.strcat = function () { return Array.prototype.map.call(arguments, function (s) { return typeof s === 'string' ? s.replace(/\s+$/, '') : B.num2str(s); }).join(''); };
      B.strcmp = function (a, b) { return String(a) === String(b) && typeof a === typeof b; };
      B.strcmpi = function (a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); };
      B.upper = function (s) { return String(s).toUpperCase(); }; B.lower = function (s) { return String(s).toLowerCase(); };
      B.strtrim = function (s) { return String(s).trim(); };
      B.strrep = function (s, a, b) { return String(s).split(a).join(b); };
      B.strsplit = function (s, d) { return String(s).split(d === undefined ? /\s+/ : d); };
      B.strjoin = function (a, d) { return vec(a).join(d === undefined ? ' ' : d); };
      B.contains = function (s, p) { return String(s).indexOf(p) >= 0; };
      B.startsWith = function (s, p) { return String(s).startsWith(p); }; B.endsWith = function (s, p) { return String(s).endsWith(p); };
      B.strfind = function (s, p) { var out = [], i = -1; while ((i = String(s).indexOf(p, i + 1)) >= 0) out.push(i + 1); return out; };
      B.fliplr = function (a) { return typeof a === 'string' ? Array.from(a).reverse().join('') : is2D(a) ? a.map(function (r) { return r.slice().reverse(); }) : vec(a).slice().reverse(); };
      B.flip = B.fliplr; B.flipud = function (a) { return is2D(a) ? a.slice().reverse() : a; };
      B.numel = function (a) { return typeof a === 'string' ? a.length : isA(a) && !a.length ? 0 : numel(a); };
      B.size = function (a, d) { var s = isA(a) && !a.length ? [0, 0] : size(a); return d !== undefined ? (s[num(d) - 1] !== undefined ? s[num(d) - 1] : 1) : s; };
      B.ndims = function () { return 2; };
      var filled = function (v) { return function (r, c) { if (r === undefined) return v; r = num(r); c = c === undefined ? r : num(c); var m = []; for (var i = 0; i < r; i++) { var row = []; for (var j = 0; j < c; j++) row.push(v); m.push(row); } return r === 1 ? m[0] : m; }; };
      B.zeros = filled(0); B.ones = filled(1);
      B.eye = function (n) { n = num(n); var m = []; for (var i = 0; i < n; i++) { var row = []; for (var j = 0; j < n; j++) row.push(i === j ? 1 : 0); m.push(row); } return n === 1 ? 1 : m; };
      B.linspace = function (a, b, n) { n = n === undefined ? 100 : num(n); a = num(a); b = num(b); var out = []; for (var i = 0; i < n; i++) out.push(n === 1 ? b : a + (b - a) * i / (n - 1)); return out; };
      B.randi = function (r, a, b) { var lo = 1, hi; if (isA(r)) { lo = num(r[0]); hi = num(r[1]); } else hi = num(r); var one = function () { return lo + Math.floor(Math.random() * (hi - lo + 1)); }; if (a === undefined) return one(); var rows = num(a), cols = b === undefined ? rows : num(b); var m = []; for (var i = 0; i < rows; i++) { var row = []; for (var j = 0; j < cols; j++) row.push(one()); m.push(row); } return rows === 1 ? m[0] : m; };
      B.mean = function (a) { return colwise(a, function (v) { return v.reduce(function (s, x) { return s + num(x); }, 0) / v.length; }); };
      B.median = function (a) { return colwise(a, function (v) { var s = v.map(num).sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }); };
      B.sort = function (a, dir) { var v = vec(a).slice(), sign = dir === 'descend' ? -1 : 1; v.sort(function (x, y) { return sign * cmpVals(x, y); }); return typeof a === 'string' ? v.join('') : v; };
      B.find = function (a, n) { var out = []; flat(a).forEach(function (x, i) { if (num(x)) out.push(i + 1); }); return n !== undefined ? out.slice(0, num(n)) : out; };
      B.unique = function (a) { var seen = []; vec(a).forEach(function (x) { if (!seen.some(function (y) { return eqDeep(x, y); })) seen.push(x); }); return seen.sort(cmpVals); };
      B.power = function (a, b) { return R.__epow(a, b); }; B.times = function (a, b) { return R.__emul(a, b); }; B.plus = function (a, b) { return R.__add(a, b); }; B.minus = R.__sub;
      B.primes = function (n) { var out = []; for (var i = 2; i <= num(n); i++) if (B.isprime(i)) out.push(i); return out; };
      B.arrayfun = function (f, a) { return vec(a).map(function (x) { return f(x); }); };
      B.cellfun = function (f, a) { return vec(a).map(function (x) { return f(x); }); };
      B.isrow = function (a) { return !is2D(a); };
      B.input = function (msg, s) {
        var x = readLine();
        if (x === null) err('There\'s no more input to read. Add a line to the Input box.');
        if (s === 's') return x;
        var t = x.trim();
        if (/^\[.*\]$/.test(t)) return t.slice(1, -1).trim().split(/[\s,]+/).filter(Boolean).map(Number);
        if (/^'.*'$/.test(t)) return t.slice(1, -1);
        var n = Number(t);
        if (t === '' || isNaN(n)) err('input reads a number here. To read text, use input(\'...\', \'s\').');
        return n;
      };
      B.num2cell = function (a) { return vec(a).slice(); };
      B.struct = function () { var o = {}; for (var i = 0; i < arguments.length; i += 2) o[arguments[i]] = arguments[i + 1]; return o; };
      B.isfield = function (s, k) { return !!s && typeof s === 'object' && k in s; };
      B.fieldnames = function (s) { return Object.keys(s); };
      B.repmat = function (a, r, c) { r = num(r); c = c === undefined ? r : num(c); var row = []; for (var j = 0; j < c; j++) row = row.concat(isA(a) ? a : [a]); var m = []; for (var i = 0; i < r; i++) m.push(row.slice()); return r === 1 ? (typeof a === 'string' ? row.join('') : row) : m; };
      B.idivide = function (a, b) { return Math.trunc(num(a) / num(b)); };
      B.tic = function () {}; B.toc = function () { return 0; }; B.clc = function () {}; B.pause = function () {};
      B.assert = function (c, m) { if (!R.__T(c)) err(m || 'Assertion failed.'); };
      B.isequal = function (a, b) { return eqDeep(a, b); };
      B.nargin = function () { return 0; };
      B.floor = B.floor; B.max = B.max;
      B.newline = function () { return '\n'; };
    } else {
      // Julia
      var showAll = function (args) { return Array.prototype.map.call(args, function (x) { return isStr(x) ? String(x) : jshow(x); }).join(''); };
      B.println = function () { write(showAll(arguments) + '\n'); };
      B.print = function () { write(showAll(arguments)); };
      B.string = function () { return showAll(arguments); };
      B.repr = function (x) { return jshow(x, 1); };
      B['@printf'] = function (fmt) { write(cfmt(String(fmt), Array.prototype.slice.call(arguments, 1))); };
      B['@sprintf'] = function (fmt) { return cfmt(String(fmt), Array.prototype.slice.call(arguments, 1)); };
      B['@assert'] = function (c, m) { if (c !== true) err('AssertionError: ' + (m || 'assertion failed')); };
      B['@time'] = function (x) { return x; };
      B.readline = function () { var x = readLine(); return x === null ? '' : x; };
      B.Int = function (x) { if (x === undefined) return; var n = num(x); if (typeof x === 'string') err('MethodError: use parse(Int, text) to turn text into a number.'); if (!Number.isInteger(n)) err('InexactError: Int64(' + jshow(x) + ')'); return n; };
      B.Int64 = B.Int; B.Integer = B.Int;
      B.Float64 = function (x) { if (typeof x === 'string') err('MethodError: use parse(Float64, text) to turn text into a number.'); return mk(num(x), true); };
      B.String = function (x) { return isStr(x) ? String(x) : jshow(x); };
      B.Bool = function (x) { return !!num(x); };
      B.Char = function (x) { return new JC(String.fromCodePoint(num(x))); };
      B.float = B.Float64;
      B.parse = function (T, s) {
        var t = String(s).trim();
        if (T === B.Int || T === B.Int64) { if (!/^[-+]?\d+$/.test(t)) err('ArgumentError: invalid base 10 digit in "' + s + '"'); return Number(t); }
        if (T === B.Float64) { var n = Number(t); if (t === '' || isNaN(n)) err('ArgumentError: cannot parse "' + s + '" as Float64'); return mk(n, true); }
        if (T === B.Bool) { if (t === 'true') return true; if (t === 'false') return false; err('ArgumentError: invalid Bool "' + s + '"'); }
        err('parse needs a type first, like parse(Int, "42").');
      };
      B.tryparse = function (T, s) { try { return B.parse(T, s); } catch (e) { return null; } };
      B.typeof = function (x) { return { __type: jtype(x), toString: function () { return jtype(x); } }; };
      B.isa = function (x, T) { var t = jtype(x); return T === B.Int ? t === 'Int64' : T === B.Float64 ? t === 'Float64' : T === B.String ? t === 'String' : T === B.Bool ? t === 'Bool' : false; };
      B.isnothing = function (x) { return x === null || x === undefined; };
      B.div = function (a, b) { return R.__idiv(a, b); };
      B.iseven = function (x) { return num(x) % 2 === 0; }; B.isodd = function (x) { return Math.abs(num(x) % 2) === 1; };
      B.maximum = function (a, b) { if (typeof a === 'function') return argMax(vec(b).map(function (x) { return a(x); }), 1)[0]; var v = vec(a); if (!v.length) err('ArgumentError: reducing over an empty collection is not allowed'); return argMax(v, 1)[0]; };
      B.minimum = function (a, b) { if (typeof a === 'function') return argMax(vec(b).map(function (x) { return a(x); }), -1)[0]; var v = vec(a); if (!v.length) err('ArgumentError: reducing over an empty collection is not allowed'); return argMax(v, -1)[0]; };
      B.argmax = function (a) { return argMax(vec(a), 1)[1]; }; B.argmin = function (a) { return argMax(vec(a), -1)[1]; };
      B.findmax = function (a) { return R.__tup(argMax(vec(a), 1)); }; B.findmin = function (a) { return R.__tup(argMax(vec(a), -1)); };
      B.extrema = function (a) { return R.__tup([argMax(vec(a), -1)[0], argMax(vec(a), 1)[0]]); };
      B.mean = function (a) { var v = vec(a); return mk(v.reduce(function (s, x) { return s + num(x); }, 0) / v.length, true); };
      B.length = B.length;
      B.size = function (a) { return R.__tup(a && a.__mat ? [a.length, a[0].length] : [vec(a).length]); };
      B['push!'] = function (a) { if (!isA(a)) err('MethodError: push! needs an array first.'); for (var i = 1; i < arguments.length; i++) a.push(arguments[i]); return a; };
      B['pop!'] = function (a, k) { if (a instanceof Map) { var v = a.get(k); a.delete(k); return v; } if (!a.length) err('ArgumentError: array must be non-empty'); return a.pop(); };
      B['popfirst!'] = function (a) { if (!a.length) err('ArgumentError: array must be non-empty'); return a.shift(); };
      B['pushfirst!'] = function (a, x) { a.unshift(x); return a; };
      B['append!'] = function (a, b) { a.push.apply(a, vec(b)); return a; };
      B['insert!'] = function (a, i, x) { a.splice(num(i) - 1, 0, x); return a; };
      B['deleteat!'] = function (a, i) { var n = num(i); if (n < 1 || n > a.length) err('BoundsError: attempt to access ' + a.length + '-element ' + jtype(a) + ' at index [' + n + ']'); a.splice(n - 1, 1); return a; };
      B['empty!'] = function (a) { if (a instanceof Map) a.clear(); else a.length = 0; return a; };
      B['sort!'] = function (a) { var kw = kwargs(Array.prototype.slice.call(arguments, 1))[1]; var s = B.sort.apply(null, arguments); a.splice.apply(a, [0, a.length].concat(s)); return a; };
      B['reverse!'] = function (a) { a.reverse(); return a; };
      B.sort = function (a) {
        var kw = kwargs(Array.prototype.slice.call(arguments, 1))[1];
        var v = typeof a === 'string' ? Array.from(a) : vec(a).slice();
        var by = kw.by || function (x) { return x; };
        v.sort(function (x, y) { return cmpVals(by(x), by(y)); });
        if (kw.rev === true) v.reverse();
        return v;
      };
      B.unique = function (a) { var seen = []; vec(a).forEach(function (x) { if (!seen.some(function (y) { return eqDeep(x, y); })) seen.push(x); }); return seen; };
      B.collect = function (a) { if (a instanceof Map) return __iterArr(a); return typeof a === 'string' ? __iterArr(a) : vec(a).slice(); };
      B.map = function (f, a, b) { if (b !== undefined) return vec(a).map(function (x, i) { return f(x, vec(b)[i]); }); if (typeof a === 'string') return __iterArr(a).map(function (x) { return f(x); }); return __iterArr(a).map(function (x) { return f(x); }); };
      B.filter = function (f, a) { if (typeof a === 'string') return __iterArr(a).filter(function (x) { return R.__T(f(x)); }).join(''); if (a instanceof Map) { var m = new Map(); a.forEach(function (v, k) { if (R.__T(f(R.__pair(k, v)))) m.set(k, v); }); return m; } return vec(a).filter(function (x) { return R.__T(f(x)); }); };
      B.reduce = function (f, a) { var kw = kwargs(Array.prototype.slice.call(arguments, 2))[1]; var v = vec(a); if ('init' in kw) return v.reduce(function (s, x) { return f(s, x); }, kw.init); if (!v.length) err('ArgumentError: reducing over an empty collection is not allowed'); return v.slice(1).reduce(function (s, x) { return f(s, x); }, v[0]); };
      B.foldl = B.reduce;
      B.foreach = function (f, a) { __iterArr(a).forEach(function (x) { f(x); }); return null; };
      B.count = function (f, a) { if (typeof f !== 'function') { a = f; f = function (x) { return x; }; } return __iterArr(a).filter(function (x) { return R.__T(f(x)); }).length; };
      B.findfirst = function (f, a) { if (typeof f !== 'function') { var needle = f; if (typeof a === 'string') { var k = a.indexOf(needle); return k < 0 ? null : R.__range(k + 1, k + needle.length); } f = function (x) { return eqDeep(x, needle); }; } var i = __iterArr(a).findIndex(function (x) { return R.__T(f(x)); }); return i < 0 ? null : i + 1; };
      B.findall = function (f, a) { var out = []; __iterArr(a).forEach(function (x, i) { if (R.__T(f(x))) out.push(i + 1); }); return out; };
      B.enumerate = function (a) { return __iterArr(a).map(function (x, i) { return R.__tup([i + 1, x]); }); };
      B.zip = function () { var as = Array.prototype.map.call(arguments, __iterArr); var n = Math.min.apply(null, as.map(function (x) { return x.length; })); var out = []; for (var i = 0; i < n; i++) out.push(R.__tup(as.map(function (x) { return x[i]; }))); return out; };
      B.first = function (a, n) { var v = __iterArr(a); if (n !== undefined) return typeof a === 'string' ? Array.from(a).slice(0, num(n)).join('') : v.slice(0, num(n)); if (!v.length) err('BoundsError: the collection is empty'); return v[0]; };
      B.last = function (a, n) { var v = __iterArr(a); if (n !== undefined) return typeof a === 'string' ? Array.from(a).slice(-num(n)).join('') : v.slice(-num(n)); if (!v.length) err('BoundsError: the collection is empty'); return v[v.length - 1]; };
      B.in = function (x, c) { return R.__in(x, c); };
      B.zeros = function (T, n) { if (n === undefined) { n = T; T = B.Float64; } var out = []; for (var i = 0; i < num(n); i++) out.push(T === B.Int ? 0 : mk(0, true)); return out; };
      B.ones = function (T, n) { if (n === undefined) { n = T; T = B.Float64; } var out = []; for (var i = 0; i < num(n); i++) out.push(T === B.Int ? 1 : mk(1, true)); return out; };
      B.fill = function (x, n) { var out = []; for (var i = 0; i < num(n); i++) out.push(isA(x) ? x.slice() : x); return out; };
      B.range = function (a, b) { var kw = kwargs(Array.prototype.slice.call(arguments))[1]; var pos = kwargs(Array.prototype.slice.call(arguments))[0]; a = pos[0]; b = pos[1] !== undefined ? pos[1] : kw.stop; if (kw.length !== undefined) { var n = num(kw.length), out = []; for (var i = 0; i < n; i++) out.push(mk(num(a) + (num(b) - num(a)) * i / (n - 1 || 1), true)); return out; } return R.__range(a, b, kw.step); };
      B.uppercase = function (s) { return String(s).toUpperCase(); }; B.lowercase = function (s) { return String(s).toLowerCase(); };
      B.uppercasefirst = function (s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); };
      B.titlecase = function (s) { return String(s).replace(/\b\w/g, function (c) { return c.toUpperCase(); }); };
      B.strip = function (s) { return String(s).trim(); }; B.lstrip = function (s) { return String(s).replace(/^\s+/, ''); }; B.rstrip = function (s) { return String(s).replace(/\s+$/, ''); };
      B.chomp = function (s) { return String(s).replace(/\r?\n$/, ''); };
      B.split = function (s, d) { var parts = String(s).split(d === undefined ? /\s+/ : String(d)); return d === undefined ? parts.filter(Boolean) : parts; };
      B.join = function (a, d, last) { var v = __iterArr(a).map(function (x) { return isStr(x) ? String(x) : jshow(x); }); if (last !== undefined && v.length > 1) return v.slice(0, -1).join(d === undefined ? '' : d) + last + v[v.length - 1]; return v.join(d === undefined ? '' : d); };
      B.replace = function (s, p) { if (!isA(p) || !p.__pair) err('replace needs a pair, like replace(text, "a" => "b").'); return String(s).split(String(p[0])).join(isStr(p[1]) ? String(p[1]) : jshow(p[1])); };
      B.occursin = function (n, h) { return String(h).indexOf(String(n)) >= 0; };
      B.contains = function (h, n) { return String(h).indexOf(String(n)) >= 0; };
      B.startswith = function (s, p) { return String(s).startsWith(String(p)); }; B.endswith = function (s, p) { return String(s).endsWith(String(p)); };
      B.repeat = function (s, n) { return isA(s) ? [].concat.apply([], new Array(num(n)).fill(s)) : new Array(num(n) + 1).join(String(s)); };
      B.lpad = function (s, n, c) { s = isStr(s) ? String(s) : jshow(s); c = c === undefined ? ' ' : String(c); while (s.length < num(n)) s = c + s; return s; };
      B.rpad = function (s, n, c) { s = isStr(s) ? String(s) : jshow(s); c = c === undefined ? ' ' : String(c); while (s.length < num(n)) s = s + c; return s; };
      B.isdigit = function (c) { return /^[0-9]$/.test(String(c)); }; B.isletter = function (c) { return /^[A-Za-z]$/.test(String(c)); };
      B.isspace = function (c) { return /^\s$/.test(String(c)); }; B.isuppercase = function (c) { return /^[A-Z]$/.test(String(c)); }; B.islowercase = function (c) { return /^[a-z]$/.test(String(c)); };
      B.Dict = function () { var m = new Map(); Array.prototype.forEach.call(arguments, function (p) { if (isA(p) && p.__pair) m.set(p[0], p[1]); else if (isA(p)) p.forEach(function (q) { m.set(q[0], q[1]); }); }); return m; };
      B.keys = function (d) { return Array.from(d.keys()); }; B.values = function (d) { return Array.from(d.values()); };
      B.haskey = function (d, k) { return Array.from(d.keys()).some(function (x) { return eqDeep(x, k); }); };
      B.get = function (d, k, def) { var hit = Array.from(d.keys()).find(function (x) { return eqDeep(x, k); }); return hit === undefined ? def : d.get(hit); };
      B['delete!'] = function (d, k) { var hit = Array.from(d.keys()).find(function (x) { return eqDeep(x, k); }); if (hit !== undefined) d.delete(hit); return d; };
      B.pairs = function (d) { return __iterArr(d); };
      B.abs2 = function (x) { return R.__mul(x, x); };
      B.big = function (x) { return x; };
      B.copy = function (a) { return isA(a) ? a.slice() : a instanceof Map ? new Map(a) : a; };
      B.deepcopy = function (a) { return isA(a) ? a.map(B.deepcopy) : a instanceof Map ? new Map(a) : a; };
      B.vcat = function () { return [].concat.apply([], Array.prototype.map.call(arguments, vec)); };
      B.cumsum = B.cumsum;
      B.identity = function (x) { return x; };
      B.isempty = B.isempty;
      B.nothing = null;
      B.Vector = function () { return []; };
      B.ndigits = function (n) { return String(Math.abs(num(n))).length; };
      B.digits = function (n) { return String(Math.abs(num(n))).split('').reverse().map(Number); };
      B.min = B.min; B.max = B.max;
      B.exit = function () { err('exit'); };
      // Int and Float64 also act as type names: parse(Int, s), zeros(Int, 3)
      B.Int.__name = 'Int64'; B.Float64.__name = 'Float64'; B.String.__name = 'String'; B.Bool.__name = 'Bool';
    }
    // Several outputs: [m, i] = max(a), [r, c] = size(a), [s, i] = sort(a)
    R.__b2 = function (name, args, n) {
      if (name === 'max' || name === 'min') { var r = argMax(vec(args[0]), name === 'max' ? 1 : -1); return r; }
      if (name === 'size') { var s = B.size(args[0]); return isA(s) ? s : [s]; }
      if (name === 'sort') { var v = vec(args[0]).map(function (x, i) { return [x, i + 1]; }), sign = args[1] === 'descend' ? -1 : 1; v.sort(function (a, b) { return sign * cmpVals(a[0], b[0]); }); return [v.map(function (p) { return p[0]; }), v.map(function (p) { return p[1]; })]; }
      if (name === 'find') { var f = B.find.apply(null, args); return [f, f]; }
      var one = B[name].apply(null, args);
      if (n > 1) err('Too many output arguments for ' + name + '.');
      return [one];
    };
    R.__b = B;
    Object.keys(B).forEach(function (k) { if (typeof B[k] === 'function' && !B[k].__name) B[k].__name = k; });
    return R;
  }

  /* ---------- compile ---------- */
  var BUILTIN_NAMES = {};
  ['matlab', 'julia'].forEach(function (l) { BUILTIN_NAMES[l] = makeRuntime(l, { log: function () {} }, function () { return null; }).__b; });
  var RUNTIME_KEYS = Object.keys(makeRuntime('matlab', { log: function () {} }, function () { return null; }));

  function compile(lang, code) {
    var toks = lex(String(code || ''), lang);
    var ast = new Parser(toks, lang).program();
    var funcs = findFuncs(ast, {});
    var gen = new Gen(lang, funcs, BUILTIN_NAMES[lang]);
    var body = gen.prog(ast);
    return 'const __R = Langs2.runtime(' + JSON.stringify(lang) + ', console, prompt);\n' +
      'const { ' + RUNTIME_KEYS.join(', ') + ' } = __R;\n' +
      'try {\n' + body + '} catch (e) { if (e && typeof e === "object" && !e.__l && __line()) { e.__l = 1; try { e.message = "Line " + __line() + ": " + e.message; } catch (x) {} } throw e; } finally { __flush(); }';
  }

  function fixError(lang, err) {
    if (!err) return err;
    var M = lang === 'matlab', m, ln = '';
    err = String(err);
    if (/^SyntaxError/.test(err)) return 'Something in this code isn\'t valid ' + NAME[lang] + ' (or it uses a part the learning version doesn\'t have yet).';
    err = err.replace(/^(Uncaught )?\w*Error:\s*/, '');
    if ((m = err.match(/^Line (\d+): /))) { ln = m[0]; err = err.slice(m[0].length); }
    return ln + fix2(lang, M, err);
  }
  function fix2(lang, M, err) {
    var m;
    if ((m = err.match(/^(\w+) is not defined/))) {
      var w = m[1].replace(/_b$/, '!').replace(/_$/, '');
      return M ? "Unrecognized function or variable '" + w + "'." : 'UndefVarError: `' + w + '` not defined. Check the spelling, and give it a value first.';
    }
    if ((m = err.match(/Cannot access '(\w+)' before initialization/))) return M ? "Unrecognized function or variable '" + m[1] + "'." : 'UndefVarError: `' + m[1] + '` not defined yet.';
    if (/Maximum call stack/.test(err)) return M ? 'Maximum recursion limit reached.' : 'StackOverflowError: the function kept calling itself.';
    if ((m = err.match(/(\w+) is not a function/))) return M ? "'" + m[1] + "' isn't a function (or isn't in the learning version of MATLAB)." : 'MethodError: `' + m[1] + '` isn\'t a function here (or isn\'t in the learning version of Julia).';
    if (/Cannot read propert|undefined|null/.test(err) && /TypeError|Cannot/.test(err)) return (M ? 'Something here has no value yet. ' : 'Something here is `nothing` or has no value yet. ') + err;
    if (/SyntaxError|Unexpected token|Unexpected identifier/.test(err)) return 'Something in this code isn\'t valid ' + NAME[lang] + ' (or it uses a part the learning version doesn\'t have yet).';
    return err;
  }

  G.Langs2 = {
    runtime: makeRuntime,
    compile: function (lang, code) {
      try { return { js: compile(lang, code) }; }
      catch (e) { if (e instanceof PErr) return { err: (e.line ? 'Line ' + e.line + ': ' : '') + e.message }; return { err: 'Error: ' + (e && e.message || e) }; }
    },
    fixError: fixError
  };
})();
