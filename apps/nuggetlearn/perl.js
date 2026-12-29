/* Learning version of Perl 5 for the lessons: a small Perl interpreter written in JavaScript.
   Supports scalars/arrays/hashes, my, strings with interpolation, q/qq/qw, heredocs, all the usual operators
   (. x eq ne lt gt cmp <=> ** .. // =~ !~), regexes (m// s/// tr/// with captures and flags), if/elsif/unless,
   while/until/for/foreach, statement modifiers, last/next with labels, subs with @_ and shift, references
   ([ ], { }, \@x, ->), map/grep/sort, sprintf/printf, split/join, chomp(<STDIN>), eval/die, List::Util basics.
   PerlLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function Die(v) { this.v = v; }
  function LoopCtl(kind, label) { this.kind = kind; this.label = label; }
  function RetSig(v) { this.v = v; }
  function ExitSig() {}
  function Timeout() {}

  /* ---------- values ---------- */
  function Ref(kind, v) { this.kind = kind; this.v = v; }  // ARRAY, HASH, CODE, SCALAR
  function Sub(name, params, body, closure) { this.name = name; this.body = body; this.closure = closure; }
  function numify(v) {
    if (v === undefined || v === null) return 0;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Ref) return 1e6 + (v.id || (v.id = ++refIds));
    var m = /^\s*([+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|0[xX][0-9a-fA-F]+|inf(?:inity)?|nan))/i.exec(String(v));
    if (!m) return 0;
    var s = m[1].toLowerCase();
    if (/inf/.test(s)) return s[0] === '-' ? -Infinity : Infinity;
    if (s === 'nan') return NaN;
    if (/^[+-]?0x/.test(s)) return 0;
    return parseFloat(s);
  }
  var refIds = 0;
  function fmtNum(n) {
    if (Number.isNaN(n)) return 'NaN';
    if (n === Infinity) return 'Inf';
    if (n === -Infinity) return '-Inf';
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
    var s = n.toPrecision(15);
    if (/e/.test(s)) { var p = s.split('e'); var mant = p[0].indexOf('.') >= 0 ? p[0].replace(/0+$/, '').replace(/\.$/, '') : p[0]; var ex = +p[1]; return mant + 'e' + (ex < 0 ? '-' : '+') + (Math.abs(ex) < 10 ? '0' : '') + Math.abs(ex); }
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  function str(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'number') return fmtNum(v);
    if (v instanceof Ref) { if (!v.id) v.id = ++refIds; return v.kind + '(0x' + (0x55d0c0a0 + v.id * 24).toString(16) + ')'; }
    return String(v);
  }
  function truthy(v) { if (v === undefined || v === null) return false; if (typeof v === 'number') return v !== 0; if (v instanceof Ref) return true; var s = String(v); return s !== '' && s !== '0'; }
  function looksNum(v) { return typeof v === 'number' || /^\s*[+-]?(\d+\.?\d*([eE][+-]?\d+)?|\.\d+)\s*$/.test(String(v)); }

  /* ---------- lexer ---------- */
  var NAMED_UNARY = { defined: 1, ref: 1, scalar: 1, lc: 1, uc: 1, lcfirst: 1, ucfirst: 1, length: 1, chr: 1, ord: 1, int: 1, abs: 1, sqrt: 1, hex: 1, oct: 1, exists: 1, delete: 1, shift: 1, pop: 1, chomp: 1, chop: 1, undef: 1, sin: 1, cos: 1, exp: 1, log: 1, rand: 1, srand: 1, keys: 1, values: 1, each: 1, quotemeta: 1, fc: 1, exit: 1, sleep: 1, localtime: 1, lock: 1, chdir: 1, readline: 1, close: 1, umask: 1 };
  var LIST_OPS = { print: 1, say: 1, printf: 1, sprintf: 1, push: 1, unshift: 1, splice: 1, join: 1, split: 1, die: 1, warn: 1, return: 1, reverse: 1, sort: 1, map: 1, grep: 1, unlink: 1, open: 1, sum: 1, sum0: 1, max: 1, min: 1, maxstr: 1, minstr: 1, first: 1, any: 1, all: 1, none: 1, shuffle: 1, uniq: 1, uniqnum: 1, product: 1, index: 1, rindex: 1, substr: 1, atan2: 1, sprintf2: 1, wantarray: 1, time: 1, local: 1, pos: 1, lc2: 1, bless: 1, binmode: 1, printf2: 1, pairs: 1, reduce: 1 };
  var KEYWORDS = { my: 1, our: 1, local: 1, sub: 1, if: 1, elsif: 1, else: 1, unless: 1, while: 1, until: 1, for: 1, foreach: 1, last: 1, next: 1, redo: 1, return: 1, do: 1, eval: 1, use: 1, no: 1, package: 1, require: 1, and: 1, or: 1, not: 1, xor: 1, eq: 1, ne: 1, lt: 1, gt: 1, le: 1, ge: 1, cmp: 1, x: 1, qw: 1, q: 1, qq: 1, m: 1, s: 1, tr: 1, y: 1, __END__: 1, __DATA__: 1, BEGIN: 1, END: 1 };
  var CLOSE = { '(': ')', '[': ']', '{': '}', '<': '>' };
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1, pendingHeredocs = [];
    function last() { return toks[toks.length - 1]; }
    function expectTerm() {
      var t = last();
      if (!t) return true;
      if (t.k === 'op') return !/^(\)|\]|\}|\+\+|--)$/.test(t.v);
      if (t.k === 'id') { if (/^(time|wantarray|__LINE__|__PACKAGE__)$/.test(t.v)) return false; return !!(KEYWORDS[t.v] || NAMED_UNARY[t.v] || LIST_OPS[t.v] || BUILTINS[t.v]); }
      if (t.k === 'cast') return true;
      return false;
    }
    function push(t) { t.line = line; toks.push(t); }
    function readDelim(open) {
      // returns text up to the matching close delimiter; i points after the opener
      var close = CLOSE[open] || open, depth = 1, out = '', start = line;
      while (i < n) {
        var c = src[i];
        if (c === '\\' && i + 1 < n) { out += c + src[i + 1]; if (src[i + 1] === '\n') line++; i += 2; continue; }
        if (c === '\n') line++;
        if (CLOSE[open] && c === open) depth++;
        else if (c === close) { depth--; if (!depth) { i++; return out; } }
        out += c; i++;
      }
      throw new PErr('Can\'t find string terminator "' + close + '" anywhere before EOF', start);
    }
    function flags() { var f = ''; while (i < n && /[a-z]/.test(src[i])) f += src[i++]; return f; }
    function skipWsComments() { while (i < n && /[ \t\r\n]/.test(src[i])) { if (src[i] === '\n') line++; i++; } }
    while (i < n) {
      var c = src[i];
      if (c === '\n') {
        line++; i++;
        if (pendingHeredocs.length) {
          pendingHeredocs.forEach(function (h) {
            var lines = [];
            for (;;) {
              if (i >= n) throw new PErr('Can\'t find string terminator "' + h.tag + '" anywhere before EOF', h.tok.line);
              var e = src.indexOf('\n', i); if (e < 0) e = n;
              var ln = src.slice(i, e); i = Math.min(n, e + 1); line++;
              if ((h.indent ? ln.trim() : ln) === h.tag) break;
              lines.push(ln);
            }
            if (h.indent) { var ind = Math.min.apply(null, lines.filter(function (l) { return l.trim(); }).map(function (l) { return /^\s*/.exec(l)[0].length; }).concat([1e9])); if (ind < 1e9) lines = lines.map(function (l) { return l.slice(ind); }); }
            var body = lines.length ? lines.join('\n') + '\n' : '';
            if (h.interp) { h.tok.k = 'interp'; h.tok.v = body; } else { h.tok.k = 'str'; h.tok.v = body; }
          });
          pendingHeredocs = [];
        }
        continue;
      }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '=' && (i === 0 || src[i - 1] === '\n') && /[a-z]/.test(src[i + 1] || '')) { var ce = src.indexOf('\n=cut', i); if (ce < 0) { i = n; break; } for (var q = i; q < ce + 5; q++) if (src[q] === '\n') line++; i = src.indexOf('\n', ce + 1); if (i < 0) i = n; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || '') && expectTerm())) {
        var m = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(\.(?!\.)[\d_]*)?([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?)/.exec(src.slice(i));
        var t = m[0].replace(/_/g, ''), v;
        if (/^0[xX]/.test(t)) v = parseInt(t.slice(2), 16); else if (/^0[bB]/.test(t)) v = parseInt(t.slice(2), 2); else if (/^0\d+$/.test(t)) v = parseInt(t, 8); else v = parseFloat(t);
        push({ k: 'num', v: v }); i += m[0].length; continue;
      }
      if (c === '$' || c === '@' || c === '%' || c === '&') {
        var rest = src.slice(i + 1);
        var vm;
        if (c === '$' && src[i + 1] === '#') {
          if ((vm = /^#(\{|\$|[A-Za-z_]\w*)/.exec(rest))) { push({ k: 'op', v: '$#' }); i += 2; continue; }
        }
        if (c === '%' || c === '&') { if (!expectTerm()) { /* operator */ } else if ((vm = /^([A-Za-z_]\w*(?:::\w+)*|\{|\$)/.exec(rest))) { if (vm[1] === '{' || vm[1] === '$') { push({ k: 'cast', v: c }); i++; continue; } push({ k: 'var', s: c, v: vm[1] }); i += 1 + vm[1].length; continue; } }
        if (c === '$' || c === '@') {
          if ((vm = /^(\^\w|[A-Za-z_]\w*(?:::\w+)*|\d+|[_&`'+!@\/\\,;.0|"])/.exec(rest)) && !(c === '@' && /^[\d&`'+!\/\\,;.|"]/.test(vm[1]))) {
            if (vm[1] === '{' ) { /* not matched */ }
            push({ k: 'var', s: c, v: vm[1] }); i += 1 + vm[1].length; continue;
          }
          if (src[i + 1] === '{' || src[i + 1] === '$') { push({ k: 'cast', v: c }); i++; continue; }
        }
      }
      if (/[A-Za-z_]/.test(c)) {
        var wm = /^[A-Za-z_]\w*(?:::\w+)*/.exec(src.slice(i)), w = wm[0];
        var prev = last();
        var afterArrow = prev && prev.k === 'op' && prev.v === '->';
        var nextNonWs = (function () { var j = i + w.length; while (j < n && (src[j] === ' ' || src[j] === '\t')) j++; return src[j]; })();
        var isKeyPos = nextNonWs === '=' && src[i + w.length + (src.slice(i + w.length).search(/\S/))] === '=' && src.slice(i + w.length).replace(/^\s*/, '').slice(0, 2) === '=>';
        var braceKey = prev && prev.k === 'op' && prev.v === '{' && nextNonWs === '}';
        if (!afterArrow && !isKeyPos && !braceKey && (w === 'q' || w === 'qq' || w === 'qw' || w === 'm' || w === 'qr' || w === 's' || w === 'tr' || w === 'y')) {
          var j = i + w.length; while (j < n && /[ \t]/.test(src[j])) j++;
          var d = src[j];
          if (d && !/[\w\s,;)=]/.test(d) || (d === '=' && w !== 's' && src[j + 1] !== '>' && src[j + 1] !== '=' && false)) {
            var ln0 = line;
            i = j + 1;
            if (w === 'q') { push({ k: 'str', v: readDelim(d).replace(/\\([\\'])/g, '$1') }); toks[toks.length - 1].line = ln0; continue; }
            if (w === 'qq') { push({ k: 'interp', v: readDelim(d) }); toks[toks.length - 1].line = ln0; continue; }
            if (w === 'qw') { push({ k: 'qw', v: readDelim(d).trim().split(/\s+/).filter(Boolean) }); toks[toks.length - 1].line = ln0; continue; }
            if (w === 'm' || w === 'qr') { var pat = readDelim(d); push({ k: 'rx', op: w, pat: pat, flags: flags(), delim: d }); toks[toks.length - 1].line = ln0; continue; }
            if (w === 's' || w === 'tr' || w === 'y') {
              var a = readDelim(d), b;
              if (CLOSE[d]) { skipWsComments(); var d2 = src[i]; i++; b = readDelim(d2); } else b = readDelim(d);
              push({ k: 'rx', op: w === 'y' ? 'tr' : w, pat: a, repl: b, flags: flags(), delim: d }); toks[toks.length - 1].line = ln0; continue;
            }
          }
        }
        if (w === '__END__' || w === '__DATA__') break;
        if (/^x\d+$/.test(w) && !expectTerm()) { push({ k: 'id', v: 'x' }); push({ k: 'num', v: +w.slice(1) }); i += w.length; continue; }
        if (w === 'x' && !expectTerm() && src[i + 1] === '=' && !/[=>~]/.test(src[i + 2] || '')) { push({ k: 'op', v: 'x=' }); i += 2; continue; }
        push({ k: 'id', v: w }); i += w.length; continue;
      }
      if (c === '"') { var l0 = line; i++; push({ k: 'interp', v: readDelim('"') }); toks[toks.length - 1].line = l0; continue; }
      if (c === "'") { var l1 = line; i++; push({ k: 'str', v: readDelim("'").replace(/\\([\\'])/g, '$1') }); toks[toks.length - 1].line = l1; continue; }
      if (c === '`') { i++; readDelim('`'); push({ k: 'str', v: '' }); continue; }
      if (c === '/' && expectTerm()) { var l2 = line; i++; var p2 = readDelim('/'); push({ k: 'rx', op: 'm', pat: p2, flags: flags(), delim: '/' }); toks[toks.length - 1].line = l2; continue; }
      if (c === '<' && expectTerm()) {
        var hm = /^<<(~?)(?:"(\w+)"|'(\w+)'|(\w+))/.exec(src.slice(i));
        if (hm) { var tok = { k: 'str', v: '' }; push(tok); pendingHeredocs.push({ tok: tok, tag: hm[2] || hm[3] || hm[4], interp: !hm[3], indent: !!hm[1] }); i += hm[0].length; continue; }
        var fm = /^<(\$?\w*)>/.exec(src.slice(i));
        if (fm) { push({ k: 'readline', v: fm[1] || 'STDIN' }); i += fm[0].length; continue; }
      }
      var ops = ['<=>', '**=', '||=', '&&=', '//=', '...', '<<=', '>>=', '=>', '->', '++', '--', '**', '=~', '!~', '==', '!=', '<=', '>=', '&&', '||', '//', '..', '::', '+=', '-=', '*=', '/=', '.=', '%=', 'x=', '|=', '&=', '^=', '<<', '>>', '+', '-', '*', '/', '%', '.', '<', '>', '=', '!', '~', '\\', '?', ':', ',', ';', '(', ')', '[', ']', '{', '}', '&', '|', '^'];
      var op = null;
      for (var k = 0; k < ops.length; k++) if (src.startsWith(ops[k], i)) { op = ops[k]; break; }
      if (op === 'x=' ) op = null;
      if (!op) throw new PErr('Unrecognized character "' + c + '"', line);
      push({ k: 'op', v: op }); i += op.length;
    }
    push({ k: 'eof' });
    return toks;
  }

  /* ---------- parser ---------- */
  function parse(src) {
    var toks = lex(src), p = 0;
    var subNames = Object.create(null);
    var re = /\bsub\s+([A-Za-z_]\w*)/g, mm;
    while ((mm = re.exec(src))) subNames[mm[1]] = 1;
    function peek(o) { return toks[p + (o || 0)]; }
    function next() { return toks[p++]; }
    function isOp(v, o) { var t = peek(o); return t.k === 'op' && t.v === v; }
    function isId(v, o) { var t = peek(o); return t.k === 'id' && t.v === v; }
    function near(t) { return t.k === 'eof' ? 'end of file' : t.k === 'op' || t.k === 'id' ? '"' + t.v + '"' : t.k === 'var' ? '"' + t.s + t.v + '"' : 'here'; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg || 'syntax error near ' + near(t), t.line); }
    function expect(v) { if (!isOp(v)) { if (v === ';') err('syntax error near ' + near(peek()) + ' (missing semicolon on the line before?)', peek()); err('syntax error near ' + near(peek()) + ' (expected "' + v + '")'); } return next(); }
    function program() { var body = []; while (peek().k !== 'eof') { var s = statement(); if (s) body.push(s); } return { t: 'block', body: body }; }
    function block() { expect('{'); var body = []; while (!isOp('}')) { if (peek().k === 'eof') err('Missing right curly bracket }'); var s = statement(); if (s) body.push(s); } next(); return { t: 'block', body: body }; }
    function statement() {
      var t = peek(), line = t.line;
      if (isOp(';')) { next(); return null; }
      if (isOp('{')) return { t: 'bare', body: block(), line: line };
      var label = null;
      if (t.k === 'id' && isOp(':', 1) && !isOp('::', 1) && /^[A-Z_][A-Z0-9_]*$/.test(t.v)) { label = t.v; next(); next(); t = peek(); }
      if (t.k === 'id') {
        switch (t.v) {
          case 'use': case 'no': case 'require': { next(); var mod = []; while (!isOp(';') && peek().k !== 'eof') mod.push(next()); expect(';'); var name = mod[0] ? String(mod[0].v) : ''; if (/^(strict)$/.test(name) && t.v === 'use') return { t: 'strict', line: line }; return null; }
          case 'package': next(); while (!isOp(';') && !isOp('{')) next(); if (isOp(';')) next(); return null;
          case 'BEGIN': case 'END': if (isOp('{', 1)) { next(); return { t: 'bare', body: block(), line: line }; } break;
          case 'sub': if (peek(1).k === 'id') { next(); var nm = next().v; var b = block(); return { t: 'subdef', name: nm, body: b, line: line }; } break;
          case 'if': case 'unless': {
            next(); expect('('); var cond = expr(); expect(')'); var then = block(); var elifs = [], els = null;
            while (isId('elsif')) { next(); expect('('); var c2 = expr(); expect(')'); elifs.push({ cond: c2, body: block() }); }
            if (isId('else')) { next(); els = block(); }
            if (isId('elseif') || isId('elif')) err('syntax error near "' + peek().v + '" (Perl spells it elsif)');
            return { t: 'if', neg: t.v === 'unless', cond: cond, then: then, elifs: elifs, els: els, line: line };
          }
          case 'while': case 'until': {
            next(); expect('('); var wc = isOp(')') ? { t: 'num', v: 1 } : expr(); expect(')'); var wb = block(); var cont = null; if (isId('continue')) { next(); cont = block(); }
            return { t: 'while', neg: t.v === 'until', cond: wc, body: wb, label: label, cont: cont, line: line };
          }
          case 'for': case 'foreach': {
            next();
            if (isOp('(')) {
              // C-style?
              var save = p, depth = 0, semi = false;
              for (var k = p; k < toks.length; k++) { var tk = toks[k]; if (tk.k === 'op' && (tk.v === '(' || tk.v === '[' || tk.v === '{')) depth++; else if (tk.k === 'op' && (tk.v === ')' || tk.v === ']' || tk.v === '}')) { depth--; if (!depth) break; } else if (depth === 1 && tk.k === 'op' && tk.v === ';') { semi = true; break; } }
              p = save;
              if (semi) {
                next(); var init = isOp(';') ? null : expr(); expect(';'); var fc = isOp(';') ? null : expr(); expect(';'); var step = isOp(')') ? null : expr(); expect(')');
                return { t: 'cfor', init: init, cond: fc, step: step, body: block(), label: label, line: line };
              }
              next(); var lst = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')');
              return { t: 'foreach', v: null, list: lst, body: block(), label: label, line: line };
            }
            var my = false;
            if (isId('my') || isId('our')) { next(); my = true; }
            var vt = next(); if (vt.k !== 'var' || vt.s !== '$') err('syntax error near ' + near(vt) + ' (foreach needs a $variable)', vt);
            expect('('); var l2 = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')');
            return { t: 'foreach', v: vt.v, my: my, list: l2, body: block(), label: label, line: line };
          }
          case 'do': if (isOp('{', 1)) {
            var saveP = p; next(); var db = block();
            if (isId('while') || isId('until')) { var neg = next().v === 'until'; var dc = expr(); if (!isOp('}')) expect(';'); return { t: 'dowhile', body: db, cond: dc, neg: neg, line: line }; }
            p = saveP; // let the expression parser handle "do BLOCK"
          } break;
          case 'else': case 'elsif': err('syntax error near "' + t.v + '" (there\'s no if before it)');
        }
      }
      var e = expr();
      // statement modifiers
      for (;;) {
        if (isId('if') || isId('unless')) { var neg2 = next().v === 'unless'; var c3 = expr(); e = { t: 'if', neg: neg2, cond: c3, then: { t: 'block', body: [{ t: 'expr', e: e, line: line }], noscope: true }, elifs: [], els: null, line: line }; continue; }
        if (isId('while') || isId('until')) { var neg3 = next().v === 'until'; var c4 = expr(); e = { t: 'while', neg: neg3, cond: c4, body: { t: 'block', body: [e.t ? (e.t === 'if' || e.t === 'while' ? e : { t: 'expr', e: e, line: line }) : e], noscope: true }, line: line }; continue; }
        if (isId('for') || isId('foreach')) { next(); var c5 = expr(); e = { t: 'foreach', v: null, list: c5, body: { t: 'block', body: [e.t === 'if' || e.t === 'while' ? e : { t: 'expr', e: e, line: line }], noscope: true }, line: line }; continue; }
        break;
      }
      if (!isOp('}') && peek().k !== 'eof') expect(';');
      if (e.t === 'if' || e.t === 'while' || e.t === 'foreach') return e;
      return { t: 'expr', e: e, line: line };
    }
    // precedence climbing
    var BIN = [
      ['or', 'xor'], ['and'], ['not'], [',', '=>'], ['=', '+=', '-=', '*=', '/=', '.=', '%=', '**=', '||=', '&&=', '//=', 'x=', '|=', '&=', '^=', '<<=', '>>='], ['?'], ['..', '...'], ['||', '//'], ['&&'], ['|', '^'], ['&'],
      ['==', '!=', '<=>', 'eq', 'ne', 'cmp'], ['<', '>', '<=', '>=', 'lt', 'gt', 'le', 'ge'], ['UNI'], ['<<', '>>'], ['+', '-', '.'], ['*', '/', '%', 'x'], ['=~', '!~'], ['!', '~', '\\', 'u-'], ['**'], ['++'], ['->']];
    function lvl(name) { for (var k = 0; k < BIN.length; k++) if (BIN[k].indexOf(name) >= 0) return k; return -1; }
    var L_COMMA = lvl(','), L_ASSIGN = lvl('='), L_TERN = lvl('?'), L_RANGE = lvl('..'), L_UNI = lvl('UNI'), L_NOT = lvl('not'), L_UNARY = lvl('!'), L_POW = lvl('**');
    function opAt(level) {
      var t = peek(), v = t.k === 'op' ? t.v : t.k === 'id' ? t.v : null;
      if (v === null) return null;
      if (t.k === 'id' && !/^(or|xor|and|eq|ne|cmp|lt|gt|le|ge|x)$/.test(v)) return null;
      if (t.k === 'op' && /^(or|and)$/.test(v)) return null;
      return BIN[level].indexOf(v) >= 0 ? v : null;
    }
    function expr() { return parseLevel(0); }
    function assignExpr() { return parseLevel(L_ASSIGN); }
    function parseLevel(level) {
      if (level === L_NOT) { if (isId('not')) { var lnot = next().line; return { t: 'not', e: parseLevel(L_NOT), line: lnot }; } return parseLevel(level + 1); }
      if (level === L_COMMA) {
        var first = parseLevel(level + 1), items = [first], any = false;
        while (isOp(',') || isOp('=>')) { var was = next().v; any = true; if (was === '=>' && items[items.length - 1].t === 'call' && items[items.length - 1].bare) items[items.length - 1] = { t: 'str', v: items[items.length - 1].name }; if (endOfList()) break; items.push(parseLevel(level + 1)); }
        return any ? { t: 'list', items: items } : first;
      }
      if (level === L_ASSIGN) {
        var left = parseLevel(level + 1), op = opAt(level);
        if (op) { var ln = next().line; var right = parseLevel(level); return op === '=' ? { t: 'assign', l: left, r: right, line: ln } : { t: 'opassign', op: op.slice(0, -1), l: left, r: right, line: ln }; }
        return left;
      }
      if (level === L_TERN) {
        var c = parseLevel(level + 1);
        if (isOp('?')) { next(); var a = parseLevel(L_ASSIGN); expect(':'); var b = parseLevel(L_ASSIGN); return { t: 'tern', c: c, a: a, b: b }; }
        return c;
      }
      if (level === L_RANGE) {
        var lo = parseLevel(level + 1);
        if (isOp('..') || isOp('...')) { next(); return { t: 'range', a: lo, b: parseLevel(level + 1) }; }
        return lo;
      }
      if (level === L_UNI) return parseLevel(level + 1);
      if (level === L_UNARY) {
        var t = peek();
        if (t.k === 'op' && (t.v === '!' || t.v === '~' || t.v === '\\' || t.v === '-' || t.v === '+')) {
          next();
          var e = parseLevel(level);
          if (t.v === '-' ) return e.t === 'num' ? { t: 'num', v: -e.v } : { t: 'neg', e: e };
          if (t.v === '+') return e;
          if (t.v === '\\') return { t: 'mkref', e: e };
          return { t: t.v === '!' ? 'lnot' : 'bnot', e: e };
        }
        return parseLevel(level + 1);
      }
      if (level === L_POW) { var base = parseLevel(level + 1); if (isOp('**')) { next(); return { t: 'bin', op: '**', a: base, b: parseLevel(L_UNARY) }; } return base; }
      if (level === lvl('++')) return incdec();
      if (level === lvl('->')) return postfix(primary());
      var l = parseLevel(level + 1);
      for (;;) {
        var o = opAt(level);
        if (!o) return l;
        var lnn = next().line;
        var r = parseLevel(level + 1);
        if (o === '=~' || o === '!~') l = { t: 'bind', neg: o === '!~', target: l, rx: r, line: lnn };
        else if (o === '&&' || o === 'and') l = { t: 'and', a: l, b: r };
        else if (o === '||' || o === 'or') l = { t: 'or', a: l, b: r };
        else if (o === '//') l = { t: 'dor', a: l, b: r };
        else if (o === 'xor') l = { t: 'xor', a: l, b: r };
        else l = { t: 'bin', op: o, a: l, b: r, line: lnn };
      }
    }
    function endOfList() { var t = peek(); return t.k === 'eof' || t.k === 'op' && /^(\)|\]|\}|;|:)$/.test(t.v) || t.k === 'id' && /^(if|unless|while|until|for|foreach|or|and)$/.test(t.v); }
    function incdec() {
      if (isOp('++') || isOp('--')) { var o = next().v; return { t: 'preinc', op: o, e: incdec() }; }
      var e = parseLevel(lvl('->'));
      if (isOp('++') || isOp('--')) { var o2 = next().v; return { t: 'postinc', op: o2, e: e }; }
      return e;
    }
    function subscriptable(e) { return e && /^(sv|elem|deref)$/.test(e.t); }
    function postfix(e) {
      for (;;) {
        if (isOp('->')) {
          next();
          if (isOp('[')) { next(); var i1 = expr(); expect(']'); e = { t: 'elem', kind: '[', base: e, key: i1 }; continue; }
          if (isOp('{')) { next(); var k1 = hashKey(); expect('}'); e = { t: 'elem', kind: '{', base: e, key: k1 }; continue; }
          if (isOp('(')) { next(); var args = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')'); e = { t: 'callref', f: e, args: args }; continue; }
          if (isOp('@')) { next(); if (isOp('*')) next(); e = { t: 'deref', kind: '@', e: e }; continue; }
          if (peek().k === 'cast' && peek().v === '@') { next(); expect('*'); e = { t: 'deref', kind: '@', e: e }; continue; }
          if (peek().k === 'id') { var mn = next().v; var margs = { t: 'list', items: [] }; if (isOp('(')) { next(); if (!isOp(')')) margs = expr(); expect(')'); } e = { t: 'method', obj: e, name: mn, args: margs }; continue; }
          err();
        }
        if (e.t === 'elem' && (isOp('[') || isOp('{'))) {
          var k2 = next().v; var key = k2 === '{' ? hashKey() : expr(); expect(k2 === '[' ? ']' : '}'); e = { t: 'elem', kind: k2, base: e, key: key }; continue;
        }
        if (e.t === 'callref' && isOp('(')) { next(); var a2 = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')'); e = { t: 'callref', f: e, args: a2 }; continue; }
        return e;
      }
    }
    function hashKey() {
      var t = peek();
      if (t.k === 'id' && isOp('}', 1)) { next(); return { t: 'str', v: t.v }; }
      if (t.k === 'op' && t.v === '-' && peek(1).k === 'id' && isOp('}', 2)) { next(); return { t: 'str', v: '-' + next().v }; }
      return expr();
    }
    function varNode(t) {
      // after a var token: handle subscripts directly attached
      var name = t.v;
      if (t.s === '$') {
        if (isOp('[')) { next(); var i1 = expr(); expect(']'); return { t: 'elem', kind: '[', base: { t: 'named', s: '@', name: name }, key: i1, line: t.line }; }
        if (isOp('{')) { next(); var k = hashKey(); expect('}'); return { t: 'elem', kind: '{', base: { t: 'named', s: '%', name: name }, key: k, line: t.line }; }
        return { t: 'sv', name: name, line: t.line };
      }
      if (t.s === '@') {
        if (isOp('[')) { next(); var s1 = isOp(']') ? { t: 'list', items: [] } : expr(); expect(']'); return { t: 'slice', kind: '[', base: { t: 'named', s: '@', name: name }, keys: s1 }; }
        if (isOp('{')) { next(); var s2 = expr(); expect('}'); return { t: 'slice', kind: '{', base: { t: 'named', s: '%', name: name }, keys: s2 }; }
        return { t: 'av', name: name, line: t.line };
      }
      if (t.s === '%') return { t: 'hv', name: name, line: t.line };
      if (t.s === '&') { var args = null; if (isOp('(')) { next(); args = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')'); } return { t: 'call', name: name, args: args, amp: true, line: t.line }; }
    }
    function castNode(sig) {
      var inner;
      if (isOp('{')) { next(); inner = expr(); expect('}'); if (inner.t === 'call' && inner.bare) { var nm = inner.name; return varNode({ s: sig === '$' ? '$' : sig, v: nm, line: inner.line }); } }
      else { var vt = next(); if (vt.k !== 'var' || vt.s !== '$') err(); inner = { t: 'sv', name: vt.v, line: vt.line }; }
      if (sig === '$') {
        if (isOp('[')) { next(); var i1 = expr(); expect(']'); return { t: 'elem', kind: '[', base: inner, key: i1 }; }
        if (isOp('{')) { next(); var k = hashKey(); expect('}'); return { t: 'elem', kind: '{', base: inner, key: k }; }
        return { t: 'deref', kind: '$', e: inner };
      }
      if (sig === '@') {
        if (isOp('[')) { next(); var s1 = expr(); expect(']'); return { t: 'slice', kind: '[', base: inner, keys: s1 }; }
        if (isOp('{')) { next(); var s2 = expr(); expect('}'); return { t: 'slice', kind: '{', base: inner, keys: s2 }; }
      }
      if (sig === '&') { var args = null; if (isOp('(')) { next(); args = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')'); } return { t: 'callref', f: inner, args: args || { t: 'av', name: '_' } }; }
      return { t: 'deref', kind: sig, e: inner };
    }
    function primary() {
      var t = next();
      switch (t.k) {
        case 'num': return { t: 'num', v: t.v };
        case 'str': return { t: 'str', v: t.v };
        case 'interp': return interp(t.v, t.line);
        case 'qw': return { t: 'list', items: t.v.map(function (w) { return { t: 'str', v: w }; }) };
        case 'var': return varNode(t);
        case 'cast': return castNode(t.v);
        case 'readline': return { t: 'readline', fh: t.v, line: t.line };
        case 'rx': return rxNode(t);
        case 'op':
          if (t.v === '(') {
            if (isOp(')')) { next(); var empty = { t: 'list', items: [], paren: true }; if (isOp('[')) { next(); var ix0 = expr(); expect(']'); return { t: 'lslice', list: empty, keys: ix0 }; } return empty; }
            var e = expr(); expect(')');
            var lst = e.t === 'list' ? e : { t: 'list', items: [e] }; lst.paren = true;
            if (isOp('[')) { next(); var ix = expr(); expect(']'); return { t: 'lslice', list: lst, keys: ix }; }
            return lst;
          }
          if (t.v === '[') { var items = isOp(']') ? { t: 'list', items: [] } : expr(); expect(']'); return { t: 'anonarr', e: items }; }
          if (t.v === '{') { var hitems = isOp('}') ? { t: 'list', items: [] } : expr(); expect('}'); return { t: 'anonhash', e: hitems }; }
          if (t.v === '$#') {
            if (isOp('{')) { next(); var ie = expr(); expect('}'); return { t: 'lastidx', base: ie }; }
            var vt = next(); if (vt.k === 'cast') { var inner = castNode('$'); return { t: 'lastidx', base: inner.e || inner }; }
            if (vt.k === 'var') return { t: 'lastidx', base: { t: 'sv', name: vt.v } };
            if (vt.k === 'id') return { t: 'lastidx', base: { t: 'named', s: '@', name: vt.v } };
            err();
          }
          if (t.v === '<') { err('syntax error near "<"'); }
          err('syntax error near ' + near(t), t);
          break;
        case 'id': return word(t);
        case 'eof': err('syntax error at end of file (something is missing)', t);
      }
      err('syntax error near ' + near(t), t);
    }
    function rxNode(t) {
      if (t.op === 'm' || t.op === 'qr') return { t: 'match', pat: t.delim === "'" ? { t: 'str', v: t.pat } : interp(t.pat, t.line, true), flags: t.flags, qr: t.op === 'qr', line: t.line };
      if (t.op === 's') {
        var repl;
        if (/e/.test(t.flags)) { var sub = parse(t.repl); repl = { t: 'doblock', body: sub }; }
        else repl = t.delim === "'" ? { t: 'str', v: t.repl } : interp(t.repl, t.line);
        return { t: 'subst', pat: t.delim === "'" ? { t: 'str', v: t.pat } : interp(t.pat, t.line, true), repl: repl, flags: t.flags, line: t.line };
      }
      return { t: 'trans', from: t.pat, to: t.repl, flags: t.flags, line: t.line };
    }
    function callArgs(name) {
      if (/^(time|wantarray)$/.test(name) && !isOp('(')) return { args: null };
      // parenthesised or list-op style arguments
      if (isOp('(')) { next(); var a = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')'); return { args: a, paren: true }; }
      if (endOfList() || isOp('=') || isOp(',') || isOp('=>') || peek().k === 'id' && /^(x|eq|ne|lt|gt|le|ge|cmp)$/.test(peek().v) || isOp('?') || isOp('==') || isOp('!=') || isOp('<') && !NAMED_UNARY[name] || isOp('>') || isOp('<=') || isOp('>=') || isOp('.') || isOp('*') || isOp('+') && false || isOp('=~') || isOp('&&') || isOp('||') || isOp('//') || isOp('..')) return { args: null };
      if (NAMED_UNARY[name]) return { args: parseLevel(L_UNI + 1) };
      return { args: parseLevel(L_COMMA) };
    }
    function word(t) {
      var w = t.v, line = t.line;
      if (isOp('=>')) return { t: 'str', v: w };
      switch (w) {
        case 'my': case 'our': case 'local': case 'state': {
          if (isOp('(')) { next(); var vars = []; while (!isOp(')')) { var vt = next(); if (vt.k === 'var') vars.push({ s: vt.s, name: vt.v }); else if (vt.k === 'id' && vt.v === 'undef') vars.push(null); if (isOp(',')) next(); } next(); return { t: 'my', vars: vars, list: true, local: w === 'local', line: line }; }
          if (w === 'local') { var target = parseLevel(lvl('->')); return { t: 'local', e: target, line: line }; }
          var v1 = next(); if (v1.k !== 'var') err('syntax error near ' + near(v1) + ' (my needs a variable like $x, @list or %hash)', v1);
          return { t: 'my', vars: [{ s: v1.s, name: v1.v }], list: false, line: line };
        }
        case 'sub': { var b = block(); return { t: 'anonsub', body: b }; }
        case 'do': { if (isOp('{')) return { t: 'doblock', body: block() }; break; }
        case 'eval': { if (isOp('{')) return { t: 'evalblock', body: block(), line: line }; var ea = callArgs(w); return { t: 'evalstr', e: ea.args || { t: 'sv', name: '_' }, line: line }; }
        case 'qw': break;
        case '__PACKAGE__': return { t: 'str', v: 'main' };
        case 'wantarray': if (isOp('(')) { next(); expect(')'); } return { t: 'wantarray' };
        case 'STDIN': case 'STDOUT': case 'STDERR': return { t: 'str', v: w };
        case 'sort': case 'map': case 'grep': case 'first': case 'any': case 'all': case 'none': case 'reduce': {
          var paren = false; if (isOp('(')) { next(); paren = true; }
          var blk = null, fn = null;
          if (isOp('{')) {
            // block or anon hash? treat as block
            blk = block();
            if (isOp(',')) next();
          } else if (w === 'sort' && peek().k === 'var' && peek().s === '$' && !isOp(',', 1) && !isOp(')', 1)) {
            var sv = next(); fn = { t: 'sv', name: sv.v };
          } else if (w === 'sort' && peek().k === 'id' && subNames[peek().v]) { fn = { t: 'subname', name: next().v }; }
          var lst2;
          if (paren) { lst2 = isOp(')') ? { t: 'list', items: [] } : expr(); expect(')'); }
          else lst2 = endOfList() ? { t: 'list', items: [] } : parseLevel(L_COMMA);
          if (!blk && !fn && w !== 'sort') {
            // map EXPR, LIST
            var items = lst2.t === 'list' ? lst2.items : [lst2];
            if (!items.length) err('Not enough arguments for ' + w, t);
            return { t: 'listfn', name: w, expr: items[0], list: { t: 'list', items: items.slice(1) }, line: line };
          }
          return { t: 'listfn', name: w, block: blk, fn: fn, list: lst2, line: line };
        }
        case 'print': case 'say': case 'printf': {
          var paren2 = isOp('(') ; if (paren2) next();
          var fh = null;
          if (peek().k === 'id' && /^(STDOUT|STDERR)$/.test(peek().v) && !isOp(',', 1)) fh = next().v;
          else if (isOp('{') ) { next(); expr(); expect('}'); fh = 'FH'; }
          var pa;
          if (paren2) { pa = isOp(')') ? null : expr(); expect(')'); }
          else pa = endOfList() ? null : parseLevel(L_COMMA);
          return { t: 'print', kind: w, fh: fh, args: pa, line: line };
        }
        case 'return': { var r = endOfList() ? null : parseLevel(L_COMMA); return { t: 'return', e: r, line: line }; }
        case 'last': case 'next': case 'redo': { var lab = peek().k === 'id' && /^[A-Z_][A-Z0-9_]*$/.test(peek().v) ? next().v : null; return { t: 'loopctl', kind: w, label: lab, line: line }; }
        case 'undef': { if (isOp('(') && isOp(')', 1)) { next(); next(); return { t: 'undef' }; } if (peek().k === 'var' || peek().k === 'cast' || isOp('(')) { var ua = callArgs(w); return { t: 'call', name: 'undef', args: ua.args, line: line }; } return { t: 'undef' }; }
        case '__LINE__': return { t: 'num', v: line };
        case 'ref': case 'defined': case 'exists': case 'delete': case 'scalar':
          break;
      }
      if (isOp('::')) { next(); var w2 = next(); w = w + '::' + w2.v; }
      if (w === 'if' || w === 'unless' || w === 'while' || w === 'else' || w === 'elsif' || w === 'foreach' || w === 'for') err('syntax error near "' + w + '"', t);
      var builtin = BUILTINS[w] || NAMED_UNARY[w] || LIST_OPS[w];
      if (builtin || subNames[w] || isOp('(')) {
        var ca = callArgs(w);
        return { t: 'call', name: w, args: ca.args, paren: ca.paren, line: line };
      }
      // bareword
      return { t: 'call', name: w, args: null, bare: true, line: line };
    }
    function interp(s, line, isRegex) {
      // split a "..." string into literal parts and variable expressions
      var parts = [], lit = '', i = 0, n = s.length;
      function flush() { if (lit) { parts.push({ t: 'str', v: lit }); lit = ''; } }
      while (i < n) {
        var c = s[i];
        if (c === '\\' && i + 1 < n) {
          var d = s[i + 1];
          if (isRegex) { lit += c + d; i += 2; continue; }
          i += 2;
          switch (d) {
            case 'u': lit += '\uE000'; break; case 'l': lit += '\uE001'; break; case 'U': lit += '\uE002'; break; case 'L': lit += '\uE003'; break; case 'E': lit += '\uE004'; break;
            case 'n': lit += '\n'; break; case 't': lit += '\t'; break; case 'r': lit += '\r'; break; case '0': lit += '\0'; break; case 'a': lit += '\x07'; break; case 'e': lit += '\x1b'; break;
            case 'x': { var hm = /^\{([0-9a-fA-F]+)\}|^([0-9a-fA-F]{1,2})/.exec(s.slice(i)); if (hm) { lit += String.fromCodePoint(parseInt(hm[1] || hm[2], 16)); i += hm[0].length; } break; }
            case 'N': { var nm = /^\{U\+([0-9a-fA-F]+)\}/.exec(s.slice(i)); if (nm) { lit += String.fromCodePoint(parseInt(nm[1], 16)); i += nm[0].length; } break; }
            default: lit += d;
          }
          continue;
        }
        if ((c === '$' || c === '@') && i + 1 < n) {
          var rest = s.slice(i + 1);
          if (isRegex && c === '$' && (/^[)|]/.test(rest) || rest === '')) { lit += c; i++; continue; }
          var m = c === '$' ? /^(\{\w+\}|\{[\s\S]*?\}|\w+(?:::\w+)*|[&`'+!]|\$\w+)/.exec(rest) : /^(\{[\s\S]*?\}|[A-Za-z_]\w*(?:::\w+)*|\$\w+)/.exec(rest);
          if (!m || (c === '@' && /^\w/.test(rest) && false)) { lit += c; i++; continue; }
          var j = i + 1 + m[0].length;
          // subscripts
          for (;;) {
            var r2 = s.slice(j);
            var sub = /^(->)?[\[{]/.exec(r2);
            if (!sub) break;
            if (isRegex && /^\{\d*,?\d*\}/.test(r2)) break; // quantifier
            if (isRegex && r2[0] === '[' && !/^\[\s*[-$]?\w+\s*\]/.test(r2)) break; // char class
            if (r2[0] === '[' && !/^\[\s*[-+$]?[\w$]+(\s*[-+]\s*\d+)?\s*\]/.test(r2) && !sub[1]) break;
            if (r2[0] === '{' && c === '@' && false) break;
            var open = sub[0].slice(-1), close = open === '[' ? ']' : '}', k = j + sub[0].length, depth = 1;
            while (k < n && depth) { if (s[k] === open) depth++; else if (s[k] === close) depth--; k++; }
            if (depth) break;
            j = k;
          }
          var code = s.slice(i, j);
          if (code === '@' || code === '$') { lit += c; i++; continue; }
          flush();
          var node;
          try { var ast = parse(code + ';'); node = ast.body[0] && ast.body[0].e; } catch (e) { node = null; }
          if (!node) { lit += c; i++; continue; }
          parts.push(c === '@' ? { t: 'joinarr', e: node } : node);
          i = j; continue;
        }
        lit += c; i++;
      }
      flush();
      if (parts.length === 1 && parts[0].t === 'str') return parts[0];
      return { t: 'interp', parts: parts, line: line };
    }
    var prog = program();
    return prog;
  }

  var BUILTINS = { floor: 1, ceil: 1, print: 1, say: 1, printf: 1, sprintf: 1, length: 1, substr: 1, index: 1, rindex: 1, uc: 1, lc: 1, ucfirst: 1, lcfirst: 1, join: 1, split: 1, push: 1, pop: 1, shift: 1, unshift: 1, splice: 1, reverse: 1, scalar: 1, keys: 1, values: 1, each: 1, exists: 1, delete: 1, defined: 1, ref: 1, chomp: 1, chop: 1, chr: 1, ord: 1, hex: 1, oct: 1, abs: 1, int: 1, sqrt: 1, sin: 1, cos: 1, atan2: 1, exp: 1, log: 1, rand: 1, srand: 1, time: 1, localtime: 1, sleep: 1, exit: 1, die: 1, warn: 1, sum: 1, sum0: 1, max: 1, min: 1, maxstr: 1, minstr: 1, shuffle: 1, uniq: 1, uniqnum: 1, product: 1, lc_: 1, quotemeta: 1, wantarray: 1, pos: 1, open: 1, close: 1, binmode: 1, bless: 1, sprintf_: 1, fc: 1, pairs: 1, readline: 1, local: 1 };

  /* ---------- interpreter ---------- */
  function run(code, stdin) {
    var out = '', steps = 0, MAX_STEPS = 2e7, strict = false;
    var inLines = (stdin || '').length ? (stdin.endsWith('\n') ? stdin : stdin + '\n').split(/(?<=\n)/) : [];
    var globals = new Map();
    function Scope(parent) { this.vars = new Map(); this.parent = parent; }
    Scope.prototype.find = function (k) { for (var s = this; s; s = s.parent) if (s.vars.has(k)) return s.vars.get(k); return undefined; };
    var top = new Scope(null);
    var subs = Object.create(null);
    var lastMatch = [], lastMatchPre = '', lastMatchPost = '', lastNamed = new Map();
    var curLine = 0, wantStack = [];
    var SPECIAL = { '_': 1, '0': 1, 'a': 1, 'b': 1, ',': 1, '/': 1, '\\': 1, '@': 1, '!': 1, '&': 1, '`': 1, "'": 1, '+': 1, '|': 1, ';': 1, '.': 1, '"': 1, 'ARGV': 1, 'ENV': 1, 'STDIN': 1 };
    function cellFor(scope, sigil, name, create) {
      var key = sigil + name;
      var c = scope.find(key);
      if (c) return c;
      if (/^\d+$/.test(name) && sigil === '$') return { get v() { var x = lastMatch[+name]; return x; }, set v(x) {} };
      if (name === '&' && sigil === '$') return { get v() { return lastMatch[0]; }, set v(x) {} };
      if (name === '`' && sigil === '$') return { get v() { return lastMatchPre; }, set v(x) {} };
      if (name === "'" && sigil === '$') return { get v() { return lastMatchPost; }, set v(x) {} };
      if (name === '+' && sigil === '%') return { v: lastNamed };
      c = globals.get(key);
      if (c) return c;
      if (strict && !SPECIAL[name] && !/::/.test(name)) throw new PErr('Global symbol "' + key + '" requires explicit package name (did you forget to declare "my ' + key + '"?)', curLine);
      c = { v: sigil === '@' ? [] : sigil === '%' ? new Map() : undefined };
      globals.set(key, c);
      return c;
    }
    globals.set('$,', { v: '' }); globals.set('$\\', { v: '' }); globals.set('$"', { v: ' ' }); globals.set('$0', { v: 'main.pl' }); globals.set('@ARGV', { v: [] });
    globals.set('%ENV', { v: new Map([['HOME', '/home/player'], ['USER', 'player'], ['PATH', '/usr/bin:/bin']]) }); globals.set('$@', { v: '' });
    globals.set('$;', { v: '\x1c' }); globals.set('$/', { v: '\n' });
    function tick() { if (++steps > MAX_STEPS) throw new Timeout(); }
    function write(s) { out += s; if (out.length > 200000) { out = out.slice(0, 200000) + '\n...(too much output, stopped)'; throw new ExitSig(); } }
    function dieMsg(msg) { msg = str(msg); if (!/\n$/.test(msg)) msg += ' at main.pl line ' + curLine + '.\n'; return msg; }
    function rtErr(msg) { throw new Die(dieMsg(msg)); }

    function hashOf(v, what) { if (v instanceof Ref && v.kind === 'HASH') return v.v; rtErr('Not a HASH reference' + (what ? '' : '')); }
    function arrOf(v) { if (v instanceof Ref && v.kind === 'ARRAY') return v.v; rtErr('Not an ARRAY reference'); }
    function hkey(v) { return str(v); }

    // ----- containers -----
    function container(base, kind, scope, create) {
      // returns JS array or Map for base of an element access
      if (base.t === 'named') return cellFor(scope, base.s, base.name).v;
      var lv = lvalue(base, scope, true);
      var v = lv.get();
      if (v === undefined || v === null || v === '') {
        if (!create) return kind === '[' ? [] : new Map();
        v = kind === '[' ? new Ref('ARRAY', []) : new Ref('HASH', new Map());
        lv.set(v);
      }
      if (kind === '[') { if (v instanceof Ref && v.kind === 'ARRAY') return v.v; rtErr('Not an ARRAY reference'); }
      if (v instanceof Ref && v.kind === 'HASH') return v.v;
      rtErr('Not a HASH reference');
    }
    function idx(arr, i) { i = Math.trunc(numify(i)); if (i < 0) i += arr.length; return i; }
    function lvalue(node, scope, create) {
      switch (node.t) {
        case 'sv': { var c = cellFor(scope, '$', node.name); return { get: function () { return c.v; }, set: function (v) { c.v = v; } }; }
        case 'my': { declare(node, scope); if (node.vars.length === 1 && node.vars[0].s === '$') return lvalue({ t: 'sv', name: node.vars[0].name }, scope); break; }
        case 'elem': {
          var cont = container(node.base, node.kind, scope, true);
          if (node.kind === '[') { var i = idx(cont, S(node.key, scope)); return { get: function () { return cont[i]; }, set: function (v) { if (i < 0) rtErr('Modification of non-creatable array value attempted, subscript ' + i); while (cont.length < i) cont.push(undefined); cont[i] = v; } }; }
          var k = hkey(node.key.t === 'list' ? L(node.key, scope).map(str).join('\x1c') : S(node.key, scope));
          return { get: function () { return cont.get(k); }, set: function (v) { cont.set(k, v); } };
        }
        case 'deref': {
          if (node.kind === '$') { var r = S(node.e, scope); if (!(r instanceof Ref) || r.kind !== 'SCALAR') rtErr('Not a SCALAR reference'); return { get: function () { return r.v.v; }, set: function (v) { r.v.v = v; } }; }
          break;
        }
        case 'tern': return truthy(S(node.c, scope)) ? lvalue(node.a, scope, create) : lvalue(node.b, scope, create);
        case 'assign': { evalAssign(node, scope, 'scalar'); return lvalue(node.l.t === 'my' ? (node.l.vars[0].s === '$' ? { t: 'sv', name: node.l.vars[0].name } : node.l) : node.l, scope, create); }
        case 'opassign': { S(node, scope); return lvalue(node.l, scope, create); }
        case 'local': { return lvalue(node.e, scope, create); }
        case 'call': if (node.name === 'substr') { var a = L(node.args, scope); var lvs = lvalue(node.args.items[0], scope); return { get: function () { return substrGet(str(lvs.get()), a[1], a[2]); }, set: function (v) { var s0 = str(lvs.get()), st = numify(a[1]); if (st < 0) st += s0.length; var ln = a.length > 2 ? numify(a[2]) : s0.length - st; if (ln < 0) ln = Math.max(0, s0.length - st + ln); lvs.set(s0.slice(0, st) + str(v) + s0.slice(st + ln)); } }; } break;
      }
      rtErr('Can\'t modify this kind of expression (' + node.t + ') — only variables can go on the left of =');
    }
    function substrGet(s, off, len) { var st = Math.trunc(numify(off)); if (st < 0) st += s.length; if (st > s.length) return undefined; var ln = len === undefined ? s.length - st : Math.trunc(numify(len)); if (ln < 0) return s.slice(st, s.length + ln); return s.slice(st, st + ln); }
    function declare(node, scope) {
      node.vars.forEach(function (v) {
        if (!v) return;
        var key = v.s + v.name;
        if (node.local) { var g = cellFor(scope, v.s, v.name); g.v = v.s === '@' ? [] : v.s === '%' ? new Map() : undefined; return; }
        scope.vars.set(key, { v: v.s === '@' ? [] : v.s === '%' ? new Map() : undefined });
      });
    }
    function arrayTarget(node, scope) {
      if (node.t === 'av') return cellFor(scope, '@', node.name);
      if (node.t === 'my' && !node.list && node.vars[0].s === '@') { declare(node, scope); return cellFor(scope, '@', node.vars[0].name); }
      if (node.t === 'deref' && node.kind === '@') { var lv = lvalue(node.e, scope, true); var r = lv.get(); if (r === undefined) { r = new Ref('ARRAY', []); lv.set(r); } var a = arrOf(r); return { get v() { return a; }, set v(x) { a.length = 0; Array.prototype.push.apply(a, x); } }; }
      return null;
    }
    function hashTarget(node, scope) {
      if (node.t === 'hv') return cellFor(scope, '%', node.name);
      if (node.t === 'my' && !node.list && node.vars[0].s === '%') { declare(node, scope); return cellFor(scope, '%', node.vars[0].name); }
      if (node.t === 'deref' && node.kind === '%') { var lv = lvalue(node.e, scope, true); var r = lv.get(); if (r === undefined) { r = new Ref('HASH', new Map()); lv.set(r); } var h = hashOf(r); return { get v() { return h; }, set v(x) { h.clear(); x.forEach(function (v, k) { h.set(k, v); }); } }; }
      return null;
    }
    function listToHash(list) { var m = new Map(); for (var i = 0; i < list.length; i += 2) m.set(hkey(list[i]), list[i + 1]); return m; }
    function evalAssign(node, scope, ctx) {
      var l = node.l;
      var at = arrayTarget(l, scope);
      if (at) { var vals = L(node.r, scope).slice(); at.v = vals; return ctx === 'list' ? vals : vals.length; }
      var ht = hashTarget(l, scope);
      if (ht) { var hv = L(node.r, scope); ht.v = listToHash(hv); return ctx === 'list' ? hv : hv.length; }
      if ((l.t === 'my' && l.list) || (l.t === 'list' && l.paren) || l.t === 'local' && l.e.t === 'list') {
        var rv = L(node.r, scope).slice(), n = rv.length;
        var targets = l.t === 'my' ? l.vars.map(function (v) { return v ? (v.s === '$' ? { t: 'sv', name: v.name } : v.s === '@' ? { t: 'av', name: v.name } : { t: 'hv', name: v.name }) : null; }) : (l.t === 'local' ? l.e.items : l.items);
        if (l.t === 'my') declare(l, scope);
        targets.forEach(function (tg) {
          if (!tg || tg.t === 'undef') { rv.shift(); return; }
          var a2 = arrayTarget(tg, scope); if (a2) { a2.v = rv.splice(0); return; }
          var h2 = hashTarget(tg, scope); if (h2) { h2.v = listToHash(rv.splice(0)); return; }
          lvalue(tg, scope, true).set(rv.shift());
        });
        return ctx === 'list' ? L(l.t === 'my' ? { t: 'list', items: targets.filter(Boolean) } : l, scope) : n;
      }
      if (l.t === 'slice') {
        var vals2 = L(node.r, scope), keys = L(l.keys, scope), cont = container(l.base, l.kind, scope, true);
        keys.forEach(function (k, i) { if (l.kind === '[') cont[idx(cont, k)] = vals2[i]; else cont.set(hkey(k), vals2[i]); });
        return ctx === 'list' ? vals2 : vals2.length;
      }
      if (l.t === 'lastidx') { var arr = l.base.t === 'named' ? cellFor(scope, '@', l.base.name).v : arrOf(S(l.base, scope)); arr.length = Math.max(0, numify(S(node.r, scope)) + 1); return arr.length - 1; }
      var v = S(node.r, scope);
      if (typeof v === 'string') v = v;
      lvalue(l, scope, true).set(v);
      return v;
    }

    // ----- scalar and list evaluation -----
    function S(node, scope) { return ev(node, scope, 'scalar'); }
    function L(node, scope) { if (!node) return []; var r = ev(node, scope, 'list'); return Array.isArray(r) ? r : [r]; }
    function cmpNum(a, b) { a = numify(a); b = numify(b); return a < b ? -1 : a > b ? 1 : a === b ? 0 : undefined; }
    function cmpStr(a, b) { a = str(a); b = str(b); return a < b ? -1 : a > b ? 1 : 0; }
    function bool(b) { return b ? 1 : ''; }
    function arith(op, a, b) {
      var x = numify(a), y = numify(b);
      switch (op) {
        case '+': return x + y; case '-': return x - y; case '*': return x * y;
        case '/': if (y === 0) rtErr('Illegal division by zero'); return x / y;
        case '%': { x = Math.trunc(x); y = Math.trunc(y); if (y === 0) rtErr('Illegal modulus zero'); var r = x % y; if (r !== 0 && (r < 0) !== (y < 0)) r += y; return r; }
        case '**': return Math.pow(x, y);
        case '<<': return (x << y) >>> 0; case '>>': return x >>> y;
        case '&': return (x & y) >>> 0; case '|': return (x | y) >>> 0; case '^': return (x ^ y) >>> 0;
      }
    }
    function binop(op, a, b, scope, ctx, node) {
      switch (op) {
        case '+': case '-': case '*': case '/': case '%': case '**': case '<<': case '>>': case '&': case '|': case '^': return arith(op, a, b);
        case '.': return str(a) + str(b);
        case 'x': { var nrep = Math.max(0, Math.trunc(numify(b))); return str(a).repeat(nrep); }
        case '==': return bool(numify(a) === numify(b)); case '!=': return bool(numify(a) !== numify(b));
        case '<': return bool(numify(a) < numify(b)); case '>': return bool(numify(a) > numify(b));
        case '<=': return bool(numify(a) <= numify(b)); case '>=': return bool(numify(a) >= numify(b));
        case '<=>': return cmpNum(a, b);
        case 'eq': return bool(str(a) === str(b)); case 'ne': return bool(str(a) !== str(b));
        case 'lt': return bool(str(a) < str(b)); case 'gt': return bool(str(a) > str(b));
        case 'le': return bool(str(a) <= str(b)); case 'ge': return bool(str(a) >= str(b));
        case 'cmp': return cmpStr(a, b);
      }
      rtErr('Unknown operator ' + op);
    }
    function ev(node, scope, ctx) {
      tick();
      switch (node.t) {
        case 'num': return node.v;
        case 'str': return node.v;
        case 'interp': { var js = node.parts.map(function (p) { return p.t === 'str' ? p.v : p.t === 'joinarr' ? L(p.e, scope).map(str).join(str(cellFor(scope, '$', '"').v)) : str(S(p, scope)); }).join(''); return /[\uE000-\uE004]/.test(js) ? caseEsc(js) : js; }
        case 'joinarr': return L(node.e, scope).map(str).join(' ');
        case 'sv': curLine = node.line || curLine; return cellFor(scope, '$', node.name).v;
        case 'av': { var a = cellFor(scope, '@', node.name).v; return ctx === 'list' ? a.slice() : a.length; }
        case 'hv': { var h = cellFor(scope, '%', node.name).v; if (ctx === 'list') { var o = []; h.forEach(function (v, k) { o.push(k, v); }); return o; } return h.size; }
        case 'elem': { var cont = container(node.base, node.kind, scope, false); if (node.kind === '[') return cont[idx(cont, S(node.key, scope))]; return cont.get(hkey(node.key.t === 'list' ? L(node.key, scope).map(str).join('\x1c') : S(node.key, scope))); }
        case 'slice': { var c2 = container(node.base, node.kind, scope, false), ks = L(node.keys, scope); var vals = ks.map(function (k) { return node.kind === '[' ? c2[idx(c2, k)] : c2.get(hkey(k)); }); return ctx === 'list' ? vals : vals[vals.length - 1]; }
        case 'lslice': { var lv0 = L(node.list, scope), ks2 = L(node.keys, scope); var vv = ks2.map(function (k) { return lv0[idx(lv0, k)]; }); return ctx === 'list' ? vv : vv[vv.length - 1]; }
        case 'lastidx': { var arr = node.base.t === 'named' ? cellFor(scope, '@', node.base.name).v : arrOf(S(node.base, scope)); return arr.length - 1; }
        case 'deref': {
          var r = S(node.e, scope);
          if (node.kind === '@') { if (r === undefined) return ctx === 'list' ? [] : 0; var aa = arrOf(r); return ctx === 'list' ? aa.slice() : aa.length; }
          if (node.kind === '%') { if (r === undefined) return ctx === 'list' ? [] : 0; var hh = hashOf(r); if (ctx === 'list') { var o2 = []; hh.forEach(function (v, k) { o2.push(k, v); }); return o2; } return hh.size; }
          if (node.kind === '$') { if (!(r instanceof Ref) || r.kind !== 'SCALAR') rtErr('Not a SCALAR reference'); return r.v.v; }
          break;
        }
        case 'my': { declare(node, scope); if (node.list) return ctx === 'list' ? [] : undefined; var v0 = node.vars[0]; return v0.s === '$' ? undefined : ctx === 'list' ? [] : 0; }
        case 'local': { var lt = node.e; if (lt.t === 'sv') { var cc = cellFor(scope, '$', lt.name); cc.v = undefined; } return undefined; }
        case 'assign': curLine = node.line || curLine; return evalAssign(node, scope, ctx);
        case 'opassign': {
          curLine = node.line || curLine;
          var at = arrayTarget(node.l, scope);
          if (at && node.op === 'x') { var base = at.v.slice(), times = numify(S(node.r, scope)), res = []; for (var q = 0; q < times; q++) res = res.concat(base); at.v = res; return res.length; }
          if (at && (node.op === '.' || node.op === '+')) rtErr('Can\'t modify array in ' + node.op + '=');
          var lv = lvalue(node.l, scope, true), cur = lv.get(), nv;
          if (node.op === '||') { if (truthy(cur)) return cur; nv = S(node.r, scope); }
          else if (node.op === '&&') { if (!truthy(cur)) return cur; nv = S(node.r, scope); }
          else if (node.op === '//') { if (cur !== undefined) return cur; nv = S(node.r, scope); }
          else nv = binop(node.op, cur, S(node.r, scope), scope, 'scalar', node);
          lv.set(nv); return nv;
        }
        case 'list': {
          if (ctx === 'list') { var outl = []; node.items.forEach(function (it) { var v = ev(it, scope, 'list'); if (Array.isArray(v)) Array.prototype.push.apply(outl, v); else outl.push(v); }); return outl; }
          var lastv; node.items.forEach(function (it, i) { lastv = ev(it, scope, i === node.items.length - 1 ? 'scalar' : 'void'); }); return lastv;
        }
        case 'anonarr': return new Ref('ARRAY', L(node.e, scope).slice());
        case 'anonhash': return new Ref('HASH', listToHash(L(node.e, scope)));
        case 'anonsub': return new Ref('CODE', new Sub('__ANON__', null, node.body, scope));
        case 'mkref': {
          var e = node.e;
          if (e.t === 'av') return new Ref('ARRAY', cellFor(scope, '@', e.name).v);
          if (e.t === 'hv') return new Ref('HASH', cellFor(scope, '%', e.name).v);
          if (e.t === 'my') { declare(e, scope); var vv0 = e.vars[0]; var cl = cellFor(scope, vv0.s, vv0.name); return vv0.s === '@' ? new Ref('ARRAY', cl.v) : vv0.s === '%' ? new Ref('HASH', cl.v) : new Ref('SCALAR', cl); }
          if (e.t === 'call' && e.amp) { var sb = subs[e.name]; if (!sb) rtErr('Undefined subroutine &main::' + e.name); return new Ref('CODE', sb); }
          if (e.t === 'call' && !e.args && subs[e.name]) return new Ref('CODE', subs[e.name]);
          if (e.t === 'sv') return new Ref('SCALAR', cellFor(scope, '$', e.name));
          if (e.t === 'list') { var rs = e.items.map(function (it) { return ev({ t: 'mkref', e: it }, scope, 'scalar'); }); return ctx === 'list' ? rs : rs[rs.length - 1]; }
          if (e.t === 'deref' && e.kind === '@') return S(e.e, scope);
          var tmp = { v: S(e, scope) }; return new Ref('SCALAR', tmp);
        }
        case 'tern': return truthy(S(node.c, scope)) ? ev(node.a, scope, ctx) : ev(node.b, scope, ctx);
        case 'range': {
          var a1 = S(node.a, scope), b1 = S(node.b, scope);
          if (ctx !== 'list') rtErr('The .. range only works in a list (like in foreach or an array)');
          var outr = [];
          if (typeof a1 === 'string' && !looksNum(a1) && a1 !== '') {
            var s = a1, end = str(b1); if (s.length > end.length) return outr;
            for (var g = 0; g < 100000; g++) { outr.push(s); if (s === end) break; s = strInc(s); if (s.length > end.length) break; }
            return outr;
          }
          var lo = Math.trunc(numify(a1)), hi = Math.trunc(numify(b1));
          if (hi - lo > 5e6) rtErr('Range too big');
          for (var k = lo; k <= hi; k++) outr.push(k);
          return outr;
        }
        case 'and': { var av = S(node.a, scope); return truthy(av) ? ev(node.b, scope, ctx) : av; }
        case 'or': { var ov = S(node.a, scope); return truthy(ov) ? ov : ev(node.b, scope, ctx); }
        case 'dor': { var dv = S(node.a, scope); return dv !== undefined ? dv : ev(node.b, scope, ctx); }
        case 'xor': return bool(truthy(S(node.a, scope)) !== truthy(S(node.b, scope)));
        case 'not': case 'lnot': return bool(!truthy(S(node.e, scope)));
        case 'bnot': return (~numify(S(node.e, scope))) >>> 0;
        case 'neg': { var nvv = S(node.e, scope); if (typeof nvv === 'string' && /^[A-Za-z_]/.test(nvv)) return '-' + nvv; return -numify(nvv); }
        case 'bin': {
          curLine = node.line || curLine;
          if (node.op === 'x' && node.a.t === 'list' && node.a.paren && ctx === 'list') { var la = L(node.a, scope), nt = numify(S(node.b, scope)), rr = []; for (var z = 0; z < nt; z++) rr = rr.concat(la); return rr; }
          var x1 = S(node.a, scope), y1 = S(node.b, scope);
          if (/^(\+|-|\*|\/|%|\*\*|==|!=|<|>|<=|>=|<=>)$/.test(node.op)) { warnNum(x1); warnNum(y1); }
          return binop(node.op, x1, y1, scope, ctx, node);
        }
        case 'preinc': case 'postinc': {
          var lv2 = lvalue(node.e, scope, true), old = lv2.get(), nw;
          if (node.op === '++' && typeof old === 'string' && old !== '' && !looksNum(old) && /^[a-zA-Z]*[0-9]*$/.test(old)) nw = strInc(old);
          else nw = numify(old) + (node.op === '++' ? 1 : -1);
          lv2.set(nw);
          return node.t === 'preinc' ? nw : (old === undefined ? 0 : (typeof old === 'string' && looksNum(old) ? numify(old) : old));
        }
        case 'readline': {
          if (node.fh !== 'STDIN' && node.fh !== '' && node.fh !== 'ARGV') rtErr('This learning Perl can only read from <STDIN>');
          if (ctx === 'list') { var all = inLines.splice(0); return all; }
          return inLines.length ? inLines.shift() : undefined;
        }
        case 'match': case 'subst': case 'trans':
          return bindOp(node, { t: 'sv', name: '_' }, false, scope, ctx);
        case 'bind': {
          curLine = node.line || curLine;
          var rx = node.rx;
          if (rx.t !== 'match' && rx.t !== 'subst' && rx.t !== 'trans') { var pv = S(rx, scope); rx = { t: 'match', patVal: pv, flags: '' }; }
          var rres = bindOp(rx, node.target, node.neg, scope, ctx);
          return rres;
        }
        case 'print': return doPrint(node, scope);
        case 'return': throw new RetSig(node.e ? ev(node.e, scope, wantStack[wantStack.length - 1] || 'list') : (wantStack[wantStack.length - 1] === 'list' ? [] : undefined));
        case 'loopctl': throw new LoopCtl(node.kind, node.label);
        case 'undef': return undefined;
        case 'wantarray': { var w = wantStack[wantStack.length - 1]; return w === 'list' ? 1 : w === 'scalar' ? 0 : undefined; }
        case 'doblock': { var sc = new Scope(scope); return execBlock(node.body, sc, ctx, true); }
        case 'evalblock': {
          var errCell = cellFor(scope, '$', '@');
          try { var rv = execBlock(node.body, new Scope(scope), ctx, true); errCell.v = ''; return rv; }
          catch (e) { if (e instanceof Die) { errCell.v = e.v; return ctx === 'list' ? [] : undefined; } if (e instanceof PErr) { errCell.v = e.message + ' at main.pl line ' + e.line + '.\n'; return undefined; } throw e; }
        }
        case 'evalstr': {
          var ec = cellFor(scope, '$', '@');
          try { var ast = parse(str(S(node.e, scope))); hoist(ast); var r2 = execBlock(ast, new Scope(scope), ctx, true); ec.v = ''; return r2; }
          catch (e) { if (e instanceof Die) { ec.v = e.v; return undefined; } if (e instanceof PErr) { ec.v = e.message + ' at (eval) line ' + e.line + '.\n'; return undefined; } throw e; }
        }
        case 'callref': {
          var f = S(node.f, scope);
          if (!(f instanceof Ref) || f.kind !== 'CODE') rtErr('Not a CODE reference');
          return callSub(f.v, L(node.args, scope), ctx);
        }
        case 'method': {
          var obj = S(node.obj, scope);
          rtErr('Can\'t call method "' + node.name + '" — objects and packages aren\'t in this learning version of Perl');
          return obj;
        }
        case 'listfn': return listFn(node, scope, ctx);
        case 'call': curLine = node.line || curLine; return callNamed(node, scope, ctx);
      }
      rtErr('Can\'t run this yet (' + node.t + ')');
    }
    var warned = false;
    function caseEsc(s) {
      var out = '', mode = null, once = null;
      for (var i = 0; i < s.length; i++) {
        var c = s[i];
        if (c === '\uE000') { once = 'u'; continue; } if (c === '\uE001') { once = 'l'; continue; }
        if (c === '\uE002') { mode = 'U'; continue; } if (c === '\uE003') { mode = 'L'; continue; } if (c === '\uE004') { mode = null; continue; }
        if (mode === 'U') c = c.toUpperCase(); else if (mode === 'L') c = c.toLowerCase();
        if (once) { c = once === 'u' ? c.toUpperCase() : c.toLowerCase(); once = null; }
        out += c;
      }
      return out;
    }
    function warnNum(v) { void v; void warned; }
    function strInc(s) {
      if (s === '') return 1;
      var arr = s.split(''), i = arr.length - 1;
      for (;;) {
        var c = arr[i];
        if (c === 'z') { arr[i] = 'a'; } else if (c === 'Z') { arr[i] = 'A'; } else if (c === '9') { arr[i] = '0'; } else { arr[i] = String.fromCharCode(c.charCodeAt(0) + 1); return arr.join(''); }
        i--;
        if (i < 0) { var f = s[0]; arr.unshift(f === 'z' || /[a-z]/.test(f) ? 'a' : /[A-Z]/.test(f) ? 'A' : '1'); return arr.join(''); }
      }
    }
    // ----- regex -----
    var rxCache = new Map();
    function toJsRegex(pat, flags) {
      var key = pat + '\u0000' + flags;
      if (rxCache.has(key)) return rxCache.get(key);
      var p = pat;
      if (/x/.test(flags)) { p = p.replace(/\\#/g, '\u0001').replace(/(\\.)|\[(?:\\.|[^\]])*\]|#.*$|\s+/gm, function (m, esc) { if (esc) return m; if (m[0] === '[') return m; return ''; }).replace(/\u0001/g, '\\#'); }
      p = p.replace(/\\A/g, '^').replace(/\\[zZ]/g, '$').replace(/\(\?<(\w+)>/g, '(?<$1>').replace(/\$(?=\))/g, '$').replace(/\[:(\w+):\]/g, function (m, cls) { return { alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', space: '\\s', upper: 'A-Z', lower: 'a-z', punct: '!-\\/:-@\\[-`{-~', word: '\\w', xdigit: '0-9a-fA-F' }[cls] || m; });
      p = p.replace(/\\h/g, '[ \\t]').replace(/\\K/g, '');
      var f = (/i/.test(flags) ? 'i' : '') + (/m/.test(flags) ? 'm' : '') + (/s/.test(flags) ? 's' : '') + 'u';
      var r;
      try { r = new RegExp(p, f); } catch (e) { try { r = new RegExp(p, f.replace('u', '')); } catch (e2) { rtErr('Bad regex /' + pat + '/: ' + String(e2.message).replace(/^Invalid regular expression: /, '')); } }
      rxCache.set(key, r);
      return r;
    }
    function setMatch(m, s) {
      lastMatch = m ? Array.prototype.slice.call(m) : [];
      if (m) { lastMatchPre = s.slice(0, m.index); lastMatchPost = s.slice(m.index + m[0].length); lastNamed.clear ? lastNamed.clear() : null; lastNamed = new Map(Object.entries(m.groups || {})); globals.set('%+', { v: lastNamed }); }
    }
    function bindOp(rx, target, neg, scope, ctx) {
      if (rx.t === 'match') {
        var pv = rx.patVal !== undefined ? rx.patVal : S(rx.pat, scope);
        var re, flags = rx.flags || '';
        if (pv instanceof Ref && pv.kind === 'Regexp') { re = pv.v; flags += pv.flags; } else re = toJsRegex(str(pv), flags);
        if (rx.qr && target.t === 'sv' && target.name === '_' && !neg) { var qref = new Ref('Regexp', re); qref.flags = flags; qref.src = str(pv); return qref; }
        var lvT = target.t === 'sv' || target.t === 'elem' ? lvalue(target, scope) : null;
        var s = str(lvT ? lvT.get() : S(target, scope));
        if (/g/.test(flags)) {
          var gre = new RegExp(re.source, re.flags + 'g');
          if (ctx === 'list' && !neg) {
            var res = [], m;
            while ((m = gre.exec(s))) { setMatch(m, s); if (m.length > 1) for (var k = 1; k < m.length; k++) res.push(m[k]); else res.push(m[0]); if (m[0] === '') gre.lastIndex++; tick(); }
            return res;
          }
          // scalar //g: iterate with pos
          var posKey = lvT ? target : null;
          var holder = posHolder(target, scope);
          gre.lastIndex = holder.pos || 0;
          var mg = gre.exec(s);
          if (mg) { setMatch(mg, s); holder.pos = mg[0] === '' ? gre.lastIndex + 1 : gre.lastIndex; } else holder.pos = 0;
          void posKey;
          return bool(neg ? !mg : !!mg);
        }
        var m1 = re.exec(s);
        if (m1) setMatch(m1, s);
        if (neg) return bool(!m1);
        if (ctx === 'list') { if (!m1) return []; return m1.length > 1 ? Array.prototype.slice.call(m1, 1) : [1]; }
        return bool(!!m1);
      }
      if (rx.t === 'subst') {
        var lv = /r/.test(rx.flags) ? null : lvalue(target, scope);
        var src = str(lv ? lv.get() : S(target, scope));
        var re2 = toJsRegex(str(S(rx.pat, scope)), rx.flags), g = /g/.test(rx.flags);
        var count = 0, outS = '', last = 0, mm;
        var gre2 = new RegExp(re2.source, re2.flags + 'g');
        while ((mm = gre2.exec(src))) {
          tick();
          setMatch(mm, src);
          var repl = rx.repl.t === 'doblock' ? str(execBlock(rx.repl.body, new Scope(scope), 'scalar', true)) : str(S(rx.repl, scope));
          outS += src.slice(last, mm.index) + repl; last = mm.index + mm[0].length; count++;
          if (mm[0] === '') { if (mm.index < src.length) outS += src[mm.index]; last = mm.index + 1; gre2.lastIndex = mm.index + 1; }
          if (!g) break;
        }
        outS += src.slice(last);
        if (/r/.test(rx.flags)) return count ? outS : src;
        if (count) lv.set(outS);
        return neg ? bool(!count) : (count || '');
      }
      if (rx.t === 'trans') {
        var lv3 = /r/.test(rx.flags) ? null : lvalue(target, scope);
        var s3 = str(lv3 ? lv3.get() : S(target, scope));
        var from = expandTr(rx.from), to = expandTr(rx.to), del = /d/.test(rx.flags);
        if (!to.length && !del) to = from;
        while (to.length < from.length && !del) to.push(to[to.length - 1]);
        var o3 = '', cnt = 0, lastCh = null;
        for (var q = 0; q < s3.length; q++) {
          var ch = s3[q], ix = from.indexOf(ch);
          if (/c/.test(rx.flags)) ix = ix < 0 ? 0 : -1;
          if (ix >= 0) { cnt++; var rep = /c/.test(rx.flags) ? (to.length ? to[to.length - 1] : ch) : to[ix]; if (rep === undefined) { if (!del) o3 += ch; continue; } if (/s/.test(rx.flags) && rep === lastCh) continue; o3 += rep; lastCh = rep; }
          else { o3 += ch; lastCh = null; }
        }
        if (/r/.test(rx.flags)) return o3;
        if (o3 !== s3) lv3.set(o3);
        return cnt;
      }
    }
    var posMap = new Map();
    function posHolder(target, scope) { var key = target.t === 'sv' ? '$' + target.name : JSON.stringify(target); if (!posMap.has(key)) posMap.set(key, {}); void scope; return posMap.get(key); }
    function expandTr(s) {
      s = s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\-/g, '\u0002').replace(/\\\\/g, '\\');
      var out = [];
      for (var i = 0; i < s.length; i++) {
        if (s[i + 1] === '-' && i + 2 < s.length) { var a = s.charCodeAt(i), b = s.charCodeAt(i + 2); for (var c = a; c <= b; c++) out.push(String.fromCharCode(c)); i += 2; }
        else out.push(s[i] === '\u0002' ? '-' : s[i]);
      }
      return out;
    }
    // ----- printing -----
    function doPrint(node, scope) {
      var args = node.args ? L(node.args, scope) : (node.kind === 'printf' ? [] : [cellFor(scope, '$', '_').v]);
      var text;
      if (node.kind === 'printf') text = sprintf(args);
      else text = args.map(str).join(str(cellFor(scope, '$', ',').v)) + (node.kind === 'say' ? '\n' : '') + str(cellFor(scope, '$', '\\').v);
      if (node.fh === 'STDERR') { write(text); return 1; }
      write(text);
      return 1;
    }
    function sprintf(args) {
      var f = str(args[0]), ai = 1;
      return f.replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?([hlqLV]*)([%csdiuoxXeEfgGb])/g, function (m, flg, w, pr, len, conv) {
        if (conv === '%') return '%';
        if (w === '*') w = numify(args[ai++]);
        if (pr === '*') pr = numify(args[ai++]);
        var v = args[ai++], s;
        var prec = pr === undefined ? undefined : +pr;
        switch (conv) {
          case 'c': s = String.fromCodePoint(numify(v)); break;
          case 's': s = str(v); if (prec !== undefined) s = s.slice(0, prec); break;
          case 'd': case 'i': case 'u': { var n = Math.trunc(numify(v)); s = String(Math.abs(n)); if (prec !== undefined) s = s.padStart(prec, '0'); s = (n < 0 ? '-' : /\+/.test(flg) ? '+' : / /.test(flg) ? ' ' : '') + s; break; }
          case 'o': s = (Math.trunc(numify(v)) >>> 0).toString(8); if (/#/.test(flg)) s = '0' + s; break;
          case 'x': s = (Math.trunc(numify(v)) >>> 0).toString(16); if (prec) s = s.padStart(prec, '0'); if (/#/.test(flg) && s !== '0') s = '0x' + s; break;
          case 'X': s = (Math.trunc(numify(v)) >>> 0).toString(16).toUpperCase(); if (prec) s = s.padStart(prec, '0'); if (/#/.test(flg)) s = '0X' + s; break;
          case 'b': s = (Math.trunc(numify(v)) >>> 0).toString(2); if (prec) s = s.padStart(prec, '0'); if (/#/.test(flg)) s = '0b' + s; break;
          case 'e': case 'E': { var x = numify(v); s = x.toExponential(prec === undefined ? 6 : prec).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); if (x >= 0 && /\+/.test(flg)) s = '+' + s; break; }
          case 'f': { var y = numify(v); s = y.toFixed(prec === undefined ? 6 : prec); if (y >= 0 && /\+/.test(flg)) s = '+' + s; else if (y >= 0 && / /.test(flg)) s = ' ' + s; break; }
          case 'g': case 'G': { var z = numify(v); var pz = prec === undefined ? 6 : prec || 1; s = z.toPrecision(pz); if (!/#/.test(flg)) { if (/e/.test(s)) s = s.replace(/\.?0+e/, 'e'); else if (s.indexOf('.') >= 0) s = s.replace(/\.?0+$/, ''); } var ex = Math.floor(Math.log10(Math.abs(z))); if (z !== 0 && (ex < -4 || ex >= pz)) s = z.toExponential(pz - 1).replace(/\.?0+e/, 'e'); s = s.replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'G') s = s.toUpperCase(); break; }
        }
        w = w === undefined ? 0 : +w;
        if (s.length < w) {
          if (/-/.test(flg)) s = s.padEnd(w);
          else if (/0/.test(flg) && /[dioxXbeEfgGu]/.test(conv)) { var sign = /^[+\- ]/.test(s) ? s[0] : ''; s = sign + s.slice(sign.length).padStart(w - sign.length, '0'); }
          else s = s.padStart(w);
        }
        return s;
      });
    }
    // ----- subs -----
    function callSub(sub, args, ctx) {
      if (typeof sub === 'function') return sub(args, ctx);
      var sc = new Scope(sub.closure);
      sc.vars.set('@_', { v: args });
      wantStack.push(ctx);
      if (wantStack.length > 2000) rtErr('Deep recursion: too many subs calling each other (did a sub forget to stop?)');
      try { var r = execBlock(sub.body, sc, ctx, true); return ctx === 'list' ? (Array.isArray(r) ? r : r === undefined ? [] : [r]) : (Array.isArray(r) ? r[r.length - 1] : r); }
      catch (e) { if (e instanceof RetSig) { var v = e.v; if (ctx === 'list') return Array.isArray(v) ? v : [v]; return Array.isArray(v) ? v[v.length - 1] : v; } throw e; }
      finally { wantStack.pop(); }
    }
    function listFn(node, scope, ctx) {
      var list = L(node.list, scope);
      var us = cellFor(scope, '$', '_'), save = us.v;
      function withIt(v, f) { us.v = v; try { return f(); } finally { } }
      function runBlock() { return node.block ? execBlock(node.block, new Scope(scope), 'scalar', true) : S(node.expr, scope); }
      function runBlockList() { return node.block ? execBlock(node.block, new Scope(scope), 'list', true) : L(node.expr, scope); }
      try {
        switch (node.name) {
          case 'map': { var out1 = []; list.forEach(function (v, i) { tick(); us.v = v; var r = runBlockList(); if (Array.isArray(r)) Array.prototype.push.apply(out1, r); else if (r !== undefined) out1.push(r); list[i] = us.v; }); return ctx === 'list' ? out1 : out1.length; }
          case 'grep': { var out2 = list.filter(function (v) { tick(); us.v = v; return truthy(runBlock()); }); return ctx === 'list' ? out2 : out2.length; }
          case 'first': { for (var i = 0; i < list.length; i++) { us.v = list[i]; if (truthy(runBlock())) return list[i]; } return undefined; }
          case 'any': return bool(list.some(function (v) { us.v = v; return truthy(runBlock()); }));
          case 'all': return bool(list.every(function (v) { us.v = v; return truthy(runBlock()); }));
          case 'none': return bool(!list.some(function (v) { us.v = v; return truthy(runBlock()); }));
          case 'reduce': {
            if (!list.length) return undefined;
            var ca = cellFor(scope, '$', 'a'), cb = cellFor(scope, '$', 'b'), sa = ca.v, sb = cb.v, acc = list[0];
            for (var j = 1; j < list.length; j++) { ca.v = acc; cb.v = list[j]; acc = runBlock(); }
            ca.v = sa; cb.v = sb; return acc;
          }
          case 'sort': {
            var cA = cellFor(scope, '$', 'a'), cB = cellFor(scope, '$', 'b'), sA = cA.v, sB = cB.v;
            var cmp;
            if (node.block) cmp = function (x, y) { tick(); cA.v = x; cB.v = y; return numify(execBlock(node.block, new Scope(scope), 'scalar', true)); };
            else if (node.fn) { var fv = node.fn.t === 'subname' ? subs[node.fn.name] : S(node.fn, scope); var sbx = fv instanceof Ref ? fv.v : fv; cmp = function (x, y) { cA.v = x; cB.v = y; return numify(callSub(sbx, [], 'scalar')); }; }
            else cmp = function (x, y) { return cmpStr(x, y); };
            var sorted = list.slice().sort(cmp);
            cA.v = sA; cB.v = sB;
            return ctx === 'list' ? sorted : sorted.length;
          }
        }
      } finally { us.v = save; }
      void withIt;
    }
    function argNodes(node) { if (!node.args) return []; return node.args.t === 'list' && !node.args.paren ? node.args.items : node.args.t === 'list' ? node.args.items : [node.args]; }
    function callNamed(node, scope, ctx) {
      var name = node.name.replace(/^(main|List::Util|POSIX)::/, '');
      if (subs[name] && (!BUILTINS[name] && !NAMED_UNARY[name] || USER_OVERRIDABLE[name])) return callSub(subs[name], node.args ? L(node.args, scope) : (node.amp ? cellFor(scope, '@', '_').v : []), ctx);
      var an = argNodes(node);
      var A = function (i) { return an[i] ? S(an[i], scope) : undefined; };
      var dflt = function () { return an.length ? S(an[0], scope) : cellFor(scope, '$', '_').v; };
      switch (name) {
        case 'length': { var lv = dflt(); return lv === undefined ? undefined : str(lv).length; }
        case 'defined': {
          if (!an.length) return bool(cellFor(scope, '$', '_').v !== undefined);
          var dn = an[0];
          if (dn.t === 'call' && dn.amp) return bool(!!subs[dn.name]);
          if (dn.t === 'av') return bool(cellFor(scope, '@', dn.name).v.length > 0);
          return bool(S(dn, scope) !== undefined);
        }
        case 'exists': { var en = an[0]; if (!en || en.t !== 'elem') { if (en && en.t === 'call' && en.amp) return bool(!!subs[en.name]); rtErr('exists needs a hash or array element, like exists $h{key}'); } var ct = container(en.base, en.kind, scope, false); if (en.kind === '[') { var ii = idx(ct, S(en.key, scope)); return bool(ii >= 0 && ii < ct.length); } return bool(ct.has(hkey(S(en.key, scope)))); }
        case 'delete': {
          var dnode = an[0];
          if (dnode && dnode.t === 'elem') { var c3 = container(dnode.base, dnode.kind, scope, false); if (dnode.kind === '[') { var di = idx(c3, S(dnode.key, scope)); var dv = c3[di]; if (di === c3.length - 1) c3.pop(); else c3[di] = undefined; return dv; } var kk = hkey(S(dnode.key, scope)); var old = c3.get(kk); c3.delete(kk); return old; }
          if (dnode && dnode.t === 'slice') { var c4 = container(dnode.base, dnode.kind, scope, false); return L(dnode.keys, scope).map(function (k) { var o = c4.get(hkey(k)); c4.delete(hkey(k)); return o; }); }
          if (dnode && dnode.t === 'local') return callNamed({ name: 'delete', args: dnode.e }, scope, ctx);
          rtErr('delete needs a hash element, like delete $h{key}');
        }
        case 'scalar': { var sn = an[0]; return S(sn, scope); }
        case 'ref': { var rv = dflt(); if (!(rv instanceof Ref)) return ''; return rv.kind === 'Regexp' ? 'Regexp' : rv.kind; }
        case 'undef': { if (an.length) { var un = an[0]; if (un.t === 'av') cellFor(scope, '@', un.name).v = []; else if (un.t === 'hv') cellFor(scope, '%', un.name).v = new Map(); else lvalue(un, scope).set(undefined); } return undefined; }
        case 'lc': return str(dflt()).toLowerCase();
        case 'uc': return str(dflt()).toUpperCase();
        case 'fc': return str(dflt()).toLowerCase();
        case 'lcfirst': { var s1 = str(dflt()); return s1.charAt(0).toLowerCase() + s1.slice(1); }
        case 'ucfirst': { var s2 = str(dflt()); return s2.charAt(0).toUpperCase() + s2.slice(1); }
        case 'chr': return String.fromCodePoint(Math.max(0, Math.trunc(numify(dflt()))));
        case 'ord': { var so = str(dflt()); return so.length ? so.codePointAt(0) : 0; }
        case 'abs': return Math.abs(numify(dflt()));
        case 'floor': return Math.floor(numify(dflt()));
        case 'ceil': return Math.ceil(numify(dflt()));
        case 'int': return Math.trunc(numify(dflt()));
        case 'sqrt': { var sq = numify(dflt()); if (sq < 0) rtErr('Can\'t take sqrt of ' + fmtNum(sq)); return Math.sqrt(sq); }
        case 'sin': return Math.sin(numify(dflt()));
        case 'cos': return Math.cos(numify(dflt()));
        case 'exp': return Math.exp(numify(dflt()));
        case 'log': { var lg = numify(dflt()); if (lg <= 0) rtErr('Can\'t take log of ' + fmtNum(lg)); return Math.log(lg); }
        case 'atan2': return Math.atan2(numify(A(0)), numify(A(1)));
        case 'hex': return parseInt(str(dflt()).replace(/^0x/i, ''), 16) || 0;
        case 'oct': { var os = str(dflt()).trim(); if (/^0x/i.test(os)) return parseInt(os.slice(2), 16) || 0; if (/^0b/i.test(os)) return parseInt(os.slice(2), 2) || 0; return parseInt(os.replace(/^0o/i, ''), 8) || 0; }
        case 'rand': { var rm = an.length ? numify(A(0)) : 1; return Math.random() * (rm || 1); }
        case 'srand': return 1;
        case 'time': return Math.floor(Date.now() / 1000);
        case 'localtime': { var d = an.length ? new Date(numify(A(0)) * 1000) : new Date(); if (ctx === 'list') return [d.getSeconds(), d.getMinutes(), d.getHours(), d.getDate(), d.getMonth(), d.getFullYear() - 1900, d.getDay(), 0, 0]; return d.toString().slice(0, 24); }
        case 'sleep': return 1;
        case 'quotemeta': return str(dflt()).replace(/(\W)/g, '\\$1');
        case 'chomp': case 'chop': {
          var targets = an.length ? an : [{ t: 'sv', name: '_' }], count = 0;
          targets.forEach(function (tn) {
            if (tn.t === 'assign' || tn.t === 'my' && !tn.list) { var lvx = lvalue(tn, scope); var vx = lvx.get(); if (vx !== undefined) { var sx = str(vx); if (name === 'chomp') { if (sx.endsWith('\n')) { lvx.set(sx.slice(0, -1)); count++; } } else { lvx.set(sx.slice(0, -1)); count++; } } return; }
            var at = arrayTarget(tn, scope);
            if (at) { at.v = at.v.map(function (x) { var s = str(x); if (name === 'chop') { count++; return s.slice(0, -1); } if (s.endsWith('\n')) { count++; return s.slice(0, -1); } return x; }); return; }
            var lv2 = lvalue(tn, scope); var v2 = lv2.get(); if (v2 === undefined) return; var s3 = str(v2);
            if (name === 'chomp') { if (s3.endsWith('\n')) { lv2.set(s3.slice(0, -1)); count++; } } else { lv2.set(s3.slice(0, -1)); count++; }
          });
          return count;
        }
        case 'substr': {
          var sv0 = str(A(0));
          if (an.length >= 4) { var lvS = lvalue(an[0], scope), st = Math.trunc(numify(A(1))); if (st < 0) st += sv0.length; var ln = Math.trunc(numify(A(2))); if (ln < 0) ln = Math.max(0, sv0.length - st + ln); var old2 = sv0.substr(st, ln); lvS.set(sv0.slice(0, st) + str(A(3)) + sv0.slice(st + ln)); return old2; }
          return substrGet(sv0, A(1), an.length > 2 ? A(2) : undefined);
        }
        case 'index': { var hs = str(A(0)), nd = str(A(1)), from = an.length > 2 ? Math.max(0, Math.trunc(numify(A(2)))) : 0; return hs.indexOf(nd, from); }
        case 'rindex': { var hs2 = str(A(0)), nd2 = str(A(1)); return an.length > 2 ? hs2.lastIndexOf(nd2, Math.trunc(numify(A(2)))) : hs2.lastIndexOf(nd2); }
        case 'join': { var all = L(node.args, scope); var sep = str(all[0]); return all.slice(1).map(str).join(sep); }
        case 'reverse': { var rl = node.args ? L(node.args, scope) : []; if (ctx === 'list') return rl.slice().reverse(); var rs = (an.length ? rl.map(str).join('') : str(cellFor(scope, '$', '_').v)); return Array.from(rs).reverse().join(''); }
        case 'split': {
          var pn = an[0], target = an.length > 1 ? str(S(an[1], scope)) : str(cellFor(scope, '$', '_').v), limit = an.length > 2 ? Math.trunc(numify(A(2))) : 0;
          var parts;
          var awk = false, re;
          if (!pn) awk = true;
          else if (pn.t === 'match') { var ps = str(S(pn.pat, scope)); if (ps === ' ') awk = true; else re = toJsRegex(ps, pn.flags); }
          else { var pval = S(pn, scope); if (pval instanceof Ref && pval.kind === 'Regexp') re = pval.v; else if (str(pval) === ' ') awk = true; else re = toJsRegex(str(pval).replace(/[.*+?^${}()|[\]\\]/g, function (c) { return str(pval).length === 1 ? '\\' + c : c; }), ''); }
          if (awk) { target = target.replace(/^\s+/, ''); re = /\s+/; }
          parts = [];
          if (target === '') return ctx === 'list' ? [] : 0;
          var g = new RegExp(re.source, re.flags.replace('g', '') + 'g'), lastI = 0, mm;
          while ((mm = g.exec(target))) {
            tick();
            if (mm[0] === '' ) { if (mm.index >= target.length) break; if (mm.index === 0 && lastI === 0) { g.lastIndex++; continue; } }
            if (limit > 0 && parts.length >= limit - 1) break;
            if (!(mm.index === 0 && mm[0].length > 0 && lastI === 0 && mm.index === lastI && false)) parts.push(target.slice(lastI, mm.index));
            for (var k = 1; k < mm.length; k++) parts.push(mm[k]);
            lastI = mm.index + mm[0].length;
            if (mm[0] === '') g.lastIndex++;
          }
          parts.push(target.slice(lastI));
          if (re.source !== '' && parts.length && parts[0] === '' && /^\(\?:\)$/.test(re.source)) parts.shift();
          if (limit <= 0) while (parts.length && (parts[parts.length - 1] === '' || parts[parts.length - 1] === undefined)) parts.pop();
          return ctx === 'list' ? parts : parts.length;
        }
        case 'push': case 'unshift': {
          var tgt = an[0], arrc = arrayTarget(tgt, scope) || (tgt && tgt.t === 'sv' ? { v: (function () { var lvp = lvalue(tgt, scope, true); var rr = lvp.get(); if (rr === undefined) { rr = new Ref('ARRAY', []); lvp.set(rr); } return arrOf(rr); })() } : null);
          if (!arrc) rtErr(name + ' needs an array as its first argument, like ' + name + ' @list, $value');
          var vals = L({ t: 'list', items: an.slice(1) }, scope);
          if (name === 'push') Array.prototype.push.apply(arrc.v, vals); else Array.prototype.unshift.apply(arrc.v, vals);
          return arrc.v.length;
        }
        case 'pop': case 'shift': {
          var tn2 = an[0];
          var ac = tn2 ? arrayTarget(tn2, scope) : null;
          if (!ac && tn2 && tn2.t === 'sv') ac = { v: arrOf(S(tn2, scope)) };
          if (!ac) ac = wantStack.length ? cellFor(scope, '@', '_') : cellFor(scope, '@', 'ARGV');
          return name === 'pop' ? ac.v.pop() : ac.v.shift();
        }
        case 'splice': {
          var spc = arrayTarget(an[0], scope); if (!spc) rtErr('splice needs an array');
          var arr = spc.v, off = an.length > 1 ? idx(arr, A(1)) : 0, cnt = an.length > 2 ? Math.trunc(numify(A(2))) : arr.length - off;
          if (cnt < 0) cnt = Math.max(0, arr.length - off + cnt);
          var ins = L({ t: 'list', items: an.slice(3) }, scope);
          var removed = Array.prototype.splice.apply(arr, [off, cnt].concat(ins));
          return ctx === 'list' ? removed : removed[removed.length - 1];
        }
        case 'keys': case 'values': case 'each': {
          var kn = an[0], hm;
          if (!kn) rtErr(name + ' needs a hash');
          if (kn.t === 'hv') hm = cellFor(scope, '%', kn.name).v;
          else if (kn.t === 'av') { var ka = cellFor(scope, '@', kn.name).v; if (name === 'keys') return ctx === 'list' ? ka.map(function (x, i) { return i; }) : ka.length; return ctx === 'list' ? ka.slice() : ka.length; }
          else if (kn.t === 'deref') { var dr = S(kn.e, scope); if (kn.kind === '@') { var da = arrOf(dr); return name === 'keys' ? da.map(function (x, i) { return i; }) : da.slice(); } hm = hashOf(dr); }
          else { var hv = S(kn, scope); hm = hv instanceof Ref ? (hv.kind === 'HASH' ? hv.v : null) : null; if (!hm) rtErr('Type of argument to ' + name + ' must be a hash (like %h)'); }
          if (name === 'each') { if (!hm.__it) hm.__it = hm.entries(); var nx = hm.__it.next(); if (nx.done) { hm.__it = null; return []; } return nx.value; }
          if (ctx !== 'list') return hm.size;
          return name === 'keys' ? Array.from(hm.keys()) : Array.from(hm.values());
        }
        case 'wantarray': { var w = wantStack[wantStack.length - 1]; return w === 'list' ? 1 : w === 'scalar' ? 0 : undefined; }
        case 'sprintf': return sprintf(L(node.args, scope));
        case 'die': { var dl = L(node.args, scope); var msg = dl.length ? dl.map(str).join('') : 'Died'; throw new Die(dieMsg(msg)); }
        case 'warn': { var wl = L(node.args, scope); var wm = wl.length ? wl.map(str).join('') : "Warning: something's wrong"; write(dieMsg(wm)); return 1; }
        case 'exit': throw new ExitSig();
        case 'sum': case 'sum0': case 'product': { var nl = L(node.args, scope); if (!nl.length) return name === 'sum' ? undefined : name === 'product' ? 1 : 0; return nl.reduce(function (a, b) { return name === 'product' ? a * numify(b) : a + numify(b); }, name === 'product' ? 1 : 0); }
        case 'max': case 'min': { var ml = L(node.args, scope).map(numify); if (!ml.length) return undefined; return name === 'max' ? Math.max.apply(null, ml) : Math.min.apply(null, ml); }
        case 'maxstr': case 'minstr': { var sl = L(node.args, scope).map(str).sort(); return name === 'maxstr' ? sl[sl.length - 1] : sl[0]; }
        case 'shuffle': { var sh = L(node.args, scope).slice(); for (var q = sh.length - 1; q > 0; q--) { var j = Math.floor(Math.random() * (q + 1)); var tmp = sh[q]; sh[q] = sh[j]; sh[j] = tmp; } return sh; }
        case 'uniq': case 'uniqnum': { var seen = new Set(); var ul = L(node.args, scope).filter(function (x) { var k = name === 'uniqnum' ? String(numify(x)) : str(x); if (seen.has(k)) return false; seen.add(k); return true; }); return ctx === 'list' ? ul : ul.length; }
        case 'open': rtErr('Files aren\'t available in this learning Perl — read input with <STDIN> instead');
        case 'close': case 'binmode': return 1;
        case 'pos': { var ph = posHolder(an[0] || { t: 'sv', name: '_' }, scope); return ph.pos; }
        case 'bless': rtErr('Objects (bless) aren\'t in this learning version of Perl');
        case 'local': return undefined;
        case 'readline': return inLines.length ? inLines.shift() : undefined;
        case 'lock': return 1;
      }
      if (subs[name]) return callSub(subs[name], node.args ? L(node.args, scope) : [], ctx);
      if (node.bare) {
        if (strict) rtErr('Bareword "' + name + '" not allowed while "strict subs" in use (put quotes around text, or check the spelling of a function name)');
        return name;
      }
      rtErr('Undefined subroutine &main::' + name + ' called');
    }
    var USER_OVERRIDABLE = { max: 1, min: 1, sum: 1, first: 1, any: 1, all: 1, uniq: 1, shuffle: 1, product: 1 };
    // ----- statements -----
    function hoist(block) { block.body.forEach(function (st) { if (st.t === 'subdef') subs[st.name] = new Sub(st.name, null, st.body, top); if (st.t === 'strict') strict = true; }); }
    function execBlock(block, scope, ctx, returnsValue) {
      var last;
      for (var i = 0; i < block.body.length; i++) {
        var st = block.body[i];
        last = execStmt(st, scope, i === block.body.length - 1 && returnsValue ? ctx : 'void');
      }
      return last;
    }
    function loopBody(body, scope, label) {
      try { execBlock(body, body.noscope ? scope : new Scope(scope), 'void', false); return null; }
      catch (e) { if (e instanceof LoopCtl && (!e.label || e.label === label)) return e.kind; throw e; }
    }
    function execStmt(st, scope, ctx) {
      tick();
      if (st.line) curLine = st.line;
      switch (st.t) {
        case 'expr': return ev(st.e, scope, ctx === 'void' ? 'void' : ctx);
        case 'subdef': subs[st.name] = new Sub(st.name, null, st.body, scope); return undefined;
        case 'strict': strict = true; return undefined;
        case 'bare': { var r = loopBody(st.body, scope, null); void r; return undefined; }
        case 'if': {
          var c = truthy(S(st.cond, scope));
          if (st.neg) c = !c;
          if (c) return execBlock(st.then, st.then.noscope ? scope : new Scope(scope), ctx, true);
          for (var k = 0; k < st.elifs.length; k++) if (truthy(S(st.elifs[k].cond, scope))) return execBlock(st.elifs[k].body, new Scope(scope), ctx, true);
          if (st.els) return execBlock(st.els, new Scope(scope), ctx, true);
          return st.then.noscope ? (st.neg ? bool(true) : '') : undefined;
        }
        case 'while': {
          var sc = new Scope(scope);
          var condNode = st.cond;
          // while (<STDIN>) / while (my $x = <STDIN>) -> defined test
          var rl = condNode.t === 'readline' ? { t: 'assign', l: { t: 'sv', name: '_' }, r: condNode } : condNode;
          var isRead = rl.t === 'assign' && rl.r.t === 'readline';
          for (;;) {
            tick();
            var cv = isRead ? S(rl, sc) !== undefined : truthy(S(rl, sc));
            if (st.neg) cv = !cv;
            if (!cv) break;
            var k2 = loopBody(st.body, sc, st.label);
            if (k2 === 'last') break;
            if (st.cont) execBlock(st.cont, new Scope(sc), 'void', false);
          }
          return undefined;
        }
        case 'dowhile': {
          for (;;) { tick(); execBlock(st.body, new Scope(scope), 'void', false); var dv = truthy(S(st.cond, scope)); if (st.neg) dv = !dv; if (!dv) break; }
          return undefined;
        }
        case 'cfor': {
          var fs = new Scope(scope);
          if (st.init) S(st.init, fs);
          for (;;) {
            tick();
            if (st.cond && !truthy(S(st.cond, fs))) break;
            var k3 = loopBody(st.body, fs, st.label);
            if (k3 === 'last') break;
            if (st.step) S(st.step, fs);
          }
          return undefined;
        }
        case 'foreach': {
          var ls = new Scope(scope);
          var srcArr = null;
          if (st.list.t === 'av') srcArr = cellFor(scope, '@', st.list.name).v;
          else if (st.list.t === 'deref' && st.list.kind === '@') srcArr = arrOf(S(st.list.e, scope));
          var items = srcArr ? srcArr.slice() : L(st.list, scope);
          var cell;
          if (!st.v) cell = cellFor(scope, '$', '_');
          else if (st.my) { cell = { v: undefined }; ls.vars.set('$' + st.v, cell); }
          else { cell = scope.find('$' + st.v) || cellFor(scope, '$', st.v); }
          var saved = cell.v;
          try {
            for (var i = 0; i < items.length; i++) {
              tick();
              cell.v = items[i];
              var k4 = loopBody(st.body, ls, st.label);
              if (srcArr && i < srcArr.length && srcArr[i] === items[i] && cell.v !== items[i]) srcArr[i] = cell.v;
              if (k4 === 'last') break;
            }
          } finally { if (!st.my) cell.v = saved; }
          return undefined;
        }
      }
      // statement-modifier forms parsed as expression nodes
      return ev(st, scope, ctx);
    }

    // ----- go -----
    var errOut = '';
    try {
      var prog = parse(code);
      hoist(prog);
      var topScope = top;
      execBlock(prog, topScope, 'void', false);
    } catch (e) {
      if (e instanceof ExitSig) { /* ok */ }
      else if (e instanceof Die) errOut = str(e.v).replace(/\n$/, '');
      else if (e instanceof PErr) errOut = e.message + ' at main.pl line ' + e.line + '.';
      else if (e instanceof Timeout) errOut = 'Your program ran for too long (is there a loop that never stops?)';
      else if (e instanceof RetSig) { /* return at top level */ }
      else if (e instanceof LoopCtl) errOut = 'Can\'t "' + e.kind + '" outside a loop block at main.pl line ' + curLine + '.';
      else if (e instanceof RangeError) errOut = 'Deep recursion: too many subs calling each other (did a sub forget to stop?)';
      else errOut = String(e && e.message || e);
    }
    return { out: out, err: errOut };
  }

  G.PerlLang = { run: run };
})();
