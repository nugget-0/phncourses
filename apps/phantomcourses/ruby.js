/* Learning version of Ruby for the lessons: a small Ruby interpreter written in JavaScript.
   Supports puts/print/p, gets, numbers (whole numbers never overflow), strings with #{} and lots of methods,
   symbols, arrays, hashes, ranges, if/unless/case/while/until/for, blocks (do...end and { }), yield, procs and
   lambdas, methods with default/keyword/splat arguments, classes (attr_accessor, inheritance, super, to_s,
   Comparable), modules, Struct and exceptions (begin/rescue/ensure/raise).
   RubyLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;

  function PErr(msg, line) { this.message = msg; this.line = line; }
  function Timeout() {}
  function BreakSig(tag, v) { this.tag = tag; this.v = v; }
  function NextSig(v) { this.v = v; }
  function RetSig(frame, v) { this.frame = frame; this.v = v; }
  function RetrySig() {}
  function ThrowSig(tag, v) { this.tag = tag; this.v = v; }
  function RErr(obj) { this.obj = obj; }
  function ExitSig() {}

  /* ---------- Values ---------- */
  var symtab = Object.create(null);
  function RSym(name) { this.name = name; }
  function sym(name) { return symtab[name] || (symtab[name] = new RSym(name)); }
  function RHash() { this.m = new Map(); this.def = null; this.defProc = null; }
  function RRange(b, e, excl) { this.b = b; this.e = e; this.excl = excl; }
  function RProc(o) { for (var k in o) this[k] = o[k]; }
  var nextId = 8;
  function RObj(cls) { this.cls = cls; this.iv = new Map(); this.id = (nextId += 8); }
  function RClass(name, superclass, isModule) {
    this.name = name; this.superclass = superclass || null; this.isModule = !!isModule;
    this.methods = Object.create(null); this.smethods = Object.create(null); this.consts = Object.create(null);
    this.includes = []; this.extends = []; this.cvars = Object.create(null); this.iv = new Map(); this.id = (nextId += 8);
  }
  function REnum(recv, meth, args) { this.recv = recv; this.meth = meth; this.args = args || []; }
  var isInt = function (v) { return typeof v === 'bigint'; };
  var isFloat = function (v) { return typeof v === 'number'; };
  var isNum = function (v) { return typeof v === 'bigint' || typeof v === 'number'; };

  function hk(v) {
    if (typeof v === 'bigint') return 'i' + v;
    if (typeof v === 'number') return 'f' + v;
    if (typeof v === 'string') return 's' + v;
    if (v instanceof RSym) return 'y' + v.name;
    if (v === null) return 'n';
    if (v === true) return 't';
    if (v === false) return 'F';
    if (Array.isArray(v)) return 'a[' + v.map(hk).join(',') + ']';
    if (v instanceof RHash) return 'h{' + Array.from(v.m.values()).map(function (e) { return hk(e[0]) + ':' + hk(e[1]); }).join(',') + '}';
    if (v instanceof RRange) return 'r' + hk(v.b) + (v.excl ? '...' : '..') + hk(v.e);
    if (v && v.structVals) return 'S' + v.cls.id + hk(v.structVals());
    return 'o' + (v && v.id);
  }
  RHash.prototype.get = function (k) { var e = this.m.get(hk(k)); return e ? e[1] : undefined; };
  RHash.prototype.set = function (k, v) { if (typeof k === 'string') k = k.slice(); var h = hk(k), e = this.m.get(h); if (e) e[1] = v; else this.m.set(h, [k, v]); return v; };
  RHash.prototype.has = function (k) { return this.m.has(hk(k)); };
  RHash.prototype.del = function (k) { var h = hk(k), e = this.m.get(h); this.m.delete(h); return e ? e[1] : undefined; };
  RHash.prototype.pairs = function () { return Array.from(this.m.values()).map(function (e) { return [e[0], e[1]]; }); };
  RHash.prototype.keys = function () { return Array.from(this.m.values()).map(function (e) { return e[0]; }); };
  RHash.prototype.vals = function () { return Array.from(this.m.values()).map(function (e) { return e[1]; }); };
  Object.defineProperty(RHash.prototype, 'size', { get: function () { return this.m.size; } });
  function hashOf(pairs) { var h = new RHash(); pairs.forEach(function (p) { h.set(p[0], p[1]); }); return h; }

  /* ---------- Lexer ---------- */
  var KW = {};
  'alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield __method__ BEGIN END'.split(' ').forEach(function (k) { KW[k] = 1; });
  var OPS = ['**=', '<=>', '===', '...', '<<=', '>>=', '&&=', '||=', '**', '==', '!=', '>=', '<=', '&&', '||', '<<', '>>', '=~', '!~', '..', '::', '->', '=>',
    '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '&.', '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '?', ':', ',', '.', '(', ')', '[', ']', '{', '}', ';'];
  var CONT_OPS = { '**': 1, '<=>': 1, '===': 1, '...': 0, '**=': 1, '<<=': 1, '>>=': 1, '&&=': 1, '||=': 1, '==': 1, '!=': 1, '>=': 1, '<=': 1, '&&': 1, '||': 1, '<<': 1, '>>': 1, '=~': 1, '!~': 1,
    '..': 0, '::': 1, '->': 0, '=>': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '|=': 1, '&=': 1, '^=': 1, '&.': 1, '+': 1, '-': 1, '*': 1, '/': 1, '%': 1, '=': 1, '<': 1, '>': 1,
    '!': 1, '&': 1, '|': 1, '^': 1, '~': 1, '?': 1, ':': 1, ',': 1, '.': 1, '(': 1, '[': 1, '{': 1 };
  var OPSYMS = ['[]=', '[]', '<=>', '===', '==', '=~', '!=', '<<', '>>', '<=', '>=', '**', '+@', '-@', '+', '-', '*', '/', '%', '<', '>', '!', '&', '|', '^', '~'];

  function lex(src, startLine) {
    var toks = [], i = 0, n = src.length, line = startLine || 1, sp = false;
    var skips = []; // heredoc bodies: { at: index of newline, to: index after body, lines: count }
    function last() { return toks[toks.length - 1]; }
    function push(k, v, ex) { var t = { k: k, v: v, line: line, sp: sp }; if (ex) for (var x in ex) t[x] = ex[x]; toks.push(t); sp = false; return t; }
    function valueEnded() {
      var t = last(); if (!t) return false;
      if (t.k === 'nl') return false;
      if (t.k === 'op') return t.v === ')' || t.v === ']' || t.v === '}';
      if (t.k === 'kw') return t.v === 'end' || t.v === 'self' || t.v === 'true' || t.v === 'false' || t.v === 'nil';
      return true;
    }
    function cmdArgPos() { var t = last(); return t && (t.k === 'id') && sp; }
    function readEsc(q) {
      var d = src[i + 1];
      var map = { n: '\n', t: '\t', s: ' ', r: '\r', e: '\x1b', a: '\x07', b: '\b', f: '\f', v: '\v', '0': '\0' };
      if (map[d] !== undefined) { i += 2; return map[d]; }
      if (d === 'u') {
        if (src[i + 2] === '{') { var e = src.indexOf('}', i); var cps = src.slice(i + 3, e).trim().split(/\s+/).map(function (h) { return String.fromCodePoint(parseInt(h, 16)); }).join(''); i = e + 1; return cps; }
        var h4 = src.slice(i + 2, i + 6); i += 6; return String.fromCharCode(parseInt(h4, 16));
      }
      if (d === 'x') { var hx = /^[0-9a-fA-F]{1,2}/.exec(src.slice(i + 2))[0]; i += 2 + hx.length; return String.fromCharCode(parseInt(hx, 16)); }
      if (d === '\n') { i += 2; line++; return ''; }
      i += 2; return d;
    }
    // reads a string body up to `close`; returns parts (strings and {toks}) 
    function readStr(close, open, interp) {
      var parts = [], s = '', depth = 0;
      while (i < n) {
        var c = src[i];
        if (c === '\\') {
          if (!interp) { var d = src[i + 1]; if (d === close || d === '\\' || (open && d === open)) { s += d; i += 2; } else { s += c; i++; } continue; }
          s += readEsc(); continue;
        }
        if (open && c === open) { depth++; s += c; i++; continue; }
        if (c === close) { if (depth) { depth--; s += c; i++; continue; } i++; if (s || !parts.length) parts.push(s); return parts; }
        if (interp && c === '#' && src[i + 1] === '{') {
          var j = i + 2, dep = 1;
          while (j < n && dep) {
            var ch = src[j];
            if (ch === '{') dep++; else if (ch === '}') dep--;
            else if (ch === '"' || ch === "'") { var q = ch; j++; while (j < n && src[j] !== q) { if (src[j] === '\\') j++; j++; } }
            if (dep) j++;
          }
          if (s) parts.push(s); s = '';
          var inner = src.slice(i + 2, j);
          parts.push({ toks: lex(inner, line) });
          for (var q2 = 0; q2 < inner.length; q2++) if (inner[q2] === '\n') line++;
          i = j + 1; continue;
        }
        if (interp && c === '#' && (src[i + 1] === '@' || src[i + 1] === '$')) {
          var m = /^[@$]@?[A-Za-z_]\w*/.exec(src.slice(i + 1));
          if (m) { if (s) parts.push(s); s = ''; parts.push({ toks: lex(m[0], line) }); i += 1 + m[0].length; continue; }
        }
        if (c === '\n') line++;
        s += c; i++;
      }
      throw new PErr('unterminated string meets end of file (a closing ' + close + ' is missing)', line);
    }
    function strTok(parts, ex) {
      if (parts.every(function (p) { return typeof p === 'string'; })) return push('str', parts.join(''), ex);
      return push('dstr', parts, ex);
    }
    var PAIRS = { '(': ')', '[': ']', '{': '}', '<': '>' };
    while (i < n) {
      var c = src[i];
      if (c === ' ' || c === '\t' || c === '\r') { sp = true; i++; continue; }
      if (c === '\\' && src[i + 1] === '\n') { i += 2; line++; sp = true; continue; }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '\n' || c === ';') {
        var sk = c === '\n' && skips.length && skips[0].at === i ? skips.shift() : null;
        if (c === '\n') line++;
        i++;
        if (sk) { i = sk.to; line += sk.lines; }
        // =begin / =end
        if (c === '\n' && src.startsWith('=begin', i)) {
          var e2 = src.indexOf('\n=end', i); if (e2 < 0) e2 = n;
          for (var q = i; q < e2 + 1 && q < n; q++) if (src[q] === '\n') line++;
          i = src.indexOf('\n', e2 + 1); if (i < 0) i = n; continue;
        }
        if (c === '\n' && src.startsWith('__END__', i)) { i = n; break; }
        var lt = last();
        if (c === '\n') {
          if (lt && lt.k === 'op' && CONT_OPS[lt.v] && !(lt.v === '|' && false)) continue;
          if (lt && lt.k === 'kw' && (lt.v === 'and' || lt.v === 'or' || lt.v === 'not')) continue;
          var m0 = /^[ \t\r\n]*(&\.|\.(?!\.))/.exec(src.slice(i));
          if (m0 && lt && lt.k !== 'nl') { continue; }
        }
        if (lt && lt.k !== 'nl') push('nl', c);
        sp = false; continue;
      }
      if (/\d/.test(c)) {
        var mm = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO]?[0-7_]+(?![.\d])|\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?)/.exec(src.slice(i));
        var txt = mm[0].replace(/_/g, '');
        if (/^0[xX]/.test(txt)) push('int', BigInt(txt));
        else if (/^0[bB]/.test(txt)) push('int', BigInt(txt));
        else if (/^0[oO]/.test(txt)) push('int', BigInt('0o' + txt.slice(2)));
        else if (/^0[0-7]+$/.test(txt)) push('int', BigInt('0o' + txt.slice(1)));
        else if (/[.eE]/.test(txt)) push('float', parseFloat(txt));
        else push('int', BigInt(txt));
        i += mm[0].length;
        if (src[i] === 'r' && !/\w/.test(src[i + 1] || '')) i++; // rational suffix: ignore
        continue;
      }
      if (/[A-Za-z_\u0080-\uffff]/.test(c)) {
        var j = i; while (j < n && /[\w\u0080-\uffff]/.test(src[j])) j++;
        if ((src[j] === '?' || src[j] === '!') && src[j + 1] !== '=' && !(src[j] === '?' && src[j + 1] === ':' )) {
          if (!(src[j] === '?' && /[\s]/.test(src[j + 1] || '') === false && /\w/.test(src[j + 1] || '') && false)) j++;
        } else if ((src[j] === '?' || src[j] === '!') && src[j + 1] === '=' && src[j + 2] === '=') j++;
        var word = src.slice(i, j);
        if (word === 'defined' && src[j] === '?') { word = 'defined?'; j++; }
        var prev = last();
        var afterDot = prev && prev.k === 'op' && (prev.v === '.' || prev.v === '&.') && !sp;
        var afterDotSp = prev && prev.k === 'op' && (prev.v === '.' || prev.v === '&.');
        if (src[j] === ':' && src[j + 1] !== ':' && !afterDotSp && !(prev && prev.k === 'op' && prev.v === '?')) {
          push('label', word.replace(/[?!]$/, function (m) { return m; })); i = j + 1; continue;
        }
        if (KW[word] && !afterDotSp && !(prev && prev.k === 'kw' && prev.v === 'def' && word !== 'self')) push('kw', word);
        else if (/^[A-Z]/.test(word)) push('const', word);
        else push('id', word);
        void afterDot;
        i = j; continue;
      }
      if (c === '@') {
        var mi = /^@@?[A-Za-z_]\w*/.exec(src.slice(i));
        if (!mi) throw new PErr('\'@\' without identifiers is not allowed as an instance variable name', line);
        push(mi[0][1] === '@' ? 'cvar' : 'ivar', mi[0]); i += mi[0].length; continue;
      }
      if (c === '$') {
        var mg = /^\$([A-Za-z_]\w*|[0-9~!@&`'+*$?:"<>,.\/\\;])/.exec(src.slice(i));
        if (mg) { push('gvar', mg[0]); i += mg[0].length; continue; }
      }
      if (c === '"' || c === '`') { var l0 = line; i++; var pts = readStr(c, null, true); var t0 = strTok(pts); t0.line = l0; if (src[i] === ':' && src[i + 1] !== ':' && (src[i + 1] === ' ' || src[i + 1] === '\n')) { t0.k = t0.k === 'str' ? 'slabel' : t0.k; if (t0.k === 'slabel') i++; } continue; }
      if (c === "'") { var l1 = line; i++; var pts2 = readStr("'", null, false); var t1 = strTok(pts2); t1.line = l1; if (src[i] === ':' && src[i + 1] !== ':' && (src[i + 1] === ' ' || src[i + 1] === '\n')) { t1.k = 'slabel'; i++; } continue; }
      if (c === '%' && (!valueEnded() || (cmdArgPos() && !/\s/.test(src[i + 1] || '')))) {
        var pm = /^%([qQwWiI]?)([^\w\s])/.exec(src.slice(i));
        if (pm) {
          var kind = pm[1], open = pm[2], close = PAIRS[open] || open;
          i += pm[0].length;
          var body = readStr(close, PAIRS[open] ? open : null, kind === 'Q' || kind === '' || kind === 'W' || kind === 'I');
          if (kind === 'w' || kind === 'W' || kind === 'i' || kind === 'I') {
            var words = body.filter(function (p) { return typeof p === 'string'; }).join('').trim().split(/\s+/).filter(Boolean);
            push('words', words, { syms: kind === 'i' || kind === 'I' });
          } else strTok(body);
          continue;
        }
      }
      if (c === ':' && src[i + 1] !== ':' && (!valueEnded() || sp || (last() && last().k === 'op' && last().v === '('))) {
        if (src[i + 1] === '"') { i += 2; var sp2 = readStr('"', null, true); var st = strTok(sp2); st.k = st.k === 'str' ? 'sym' : 'dsym'; continue; }
        var ms = /^:([A-Za-z_][\w]*[?!=]?)/.exec(src.slice(i));
        if (ms && !(ms[1].endsWith('=') && (src[i + ms[0].length] === '=' || src[i + ms[0].length] === '>'))) { push('sym', ms[1]); i += ms[0].length; continue; }
        if (ms) { push('sym', ms[1].slice(0, -1)); i += ms[0].length - 1; continue; }
        var opsym = null;
        for (var q3 = 0; q3 < OPSYMS.length; q3++) if (src.startsWith(OPSYMS[q3], i + 1)) { opsym = OPSYMS[q3]; break; }
        if (opsym && (!valueEnded() || sp)) { push('sym', opsym); i += 1 + opsym.length; continue; }
      }
      if (c === '/' && (!valueEnded() || (cmdArgPos() && src[i + 1] !== ' ' && src[i + 1] !== '='))) {
        i++;
        var rs = '', l2 = line, rparts = [];
        while (i < n && src[i] !== '/') {
          if (src[i] === '\\') { rs += src[i] + src[i + 1]; i += 2; continue; }
          if (src[i] === '#' && src[i + 1] === '{') {
            var jj = i + 2, dd = 1; while (jj < n && dd) { if (src[jj] === '{') dd++; else if (src[jj] === '}') dd--; if (dd) jj++; }
            rparts.push(rs); rs = ''; rparts.push({ toks: lex(src.slice(i + 2, jj), line) }); i = jj + 1; continue;
          }
          if (src[i] === '\n') throw new PErr('unterminated regexp meets end of line', l2);
          rs += src[i++];
        }
        i++;
        var flags = /^[imxo]*/.exec(src.slice(i))[0]; i += flags.length;
        rparts.push(rs);
        push('regex', rparts, { flags: flags });
        continue;
      }
      if (c === '<' && src[i + 1] === '<' && (!valueEnded() || cmdArgPos() || (last() && last().k === 'op' && last().v === '=')) ) {
        var hm = /^<<([~-]?)(["'`]?)([A-Za-z_]\w*)\2/.exec(src.slice(i));
        if (hm && (hm[1] || hm[2] || /^[A-Z]/.test(hm[3]))) {
          var squig = hm[1] === '~', label = hm[3], raw = hm[2] === "'";
          var from = skips.length ? skips[skips.length - 1].to : src.indexOf('\n', i) + 1;
          var nlAt = skips.length ? skips[skips.length - 1].at : from - 1;
          if (from <= 0) throw new PErr('can\'t find string "' + label + '" anywhere before end of file', line);
          var bodyLines = [], p = from, cnt = 0, found = false;
          while (p < n) {
            var e3 = src.indexOf('\n', p); if (e3 < 0) e3 = n;
            var ln = src.slice(p, e3); cnt++;
            p = e3 + 1;
            if (ln.trim() === label && (hm[1] || ln === label)) { found = true; break; }
            bodyLines.push(ln);
          }
          if (!found) throw new PErr('can\'t find string "' + label + '" anywhere before end of file', line);
          if (squig) {
            var ind = Infinity;
            bodyLines.forEach(function (L) { if (L.trim()) ind = Math.min(ind, /^[ \t]*/.exec(L)[0].length); });
            if (ind !== Infinity) bodyLines = bodyLines.map(function (L) { return L.slice(Math.min(ind, L.length)); });
          }
          var bodyText = bodyLines.join('\n') + (bodyLines.length ? '\n' : '');
          if (skips.length) skips[skips.length - 1].to = p, skips[skips.length - 1].lines += cnt;
          else skips.push({ at: nlAt, to: p, lines: cnt });
          i += hm[0].length;
          if (raw) push('str', bodyText);
          else {
            var save = { src: src, i: i, n: n, line: line };
            src = bodyText + '\u0000'; i = 0; n = src.length;
            var hp = readStr('\u0000', null, true);
            src = save.src; i = save.i; n = save.n; line = save.line;
            strTok(hp);
          }
          continue;
        }
      }
      if (c === '?' && /[A-Za-z0-9]/.test(src[i + 1] || '') && !/\w/.test(src[i + 2] || '') && !valueEnded()) { push('str', src[i + 1]); i += 2; continue; }
      var op = null;
      for (var k = 0; k < OPS.length; k++) if (src.startsWith(OPS[k], i)) { op = OPS[k]; break; }
      if (!op) throw new PErr('invalid character "' + c + '"', line);
      if (op === ';') { if (last() && last().k !== 'nl') push('nl', ';'); i++; continue; }
      push('op', op); i += op.length;
    }
    if (last() && last().k !== 'nl') push('nl', '\n');
    push('eof', '');
    return toks;
  }

  /* ---------- Parser ---------- */
  function Parser(toks) { this.t = toks; this.p = 0; this.locals = [Object.create(null)]; this.noDo = 0; this.inCmd = 0; this.inDef = 0; this.parenDepth0 = true; this.ctx = []; }
  var PP = Parser.prototype;
  PP.peek = function (o) { return this.t[Math.min(this.p + (o || 0), this.t.length - 1)]; };
  PP.next = function () { return this.t[this.p++]; };
  PP.isOp = function (v, o) { var t = this.peek(o); return t.k === 'op' && t.v === v; };
  PP.isKw = function (v, o) { var t = this.peek(o); return t.k === 'kw' && t.v === v; };
  PP.eat = function (v) { if (this.isOp(v)) { this.p++; return true; } return false; };
  PP.eatKw = function (v) { if (this.isKw(v)) { this.p++; return true; } return false; };
  PP.skipNl = function () { while (this.peek().k === 'nl') this.p++; };
  PP.desc = function (t) {
    if (t.k === 'eof') return 'end-of-input';
    if (t.k === 'nl') return 'end of line';
    if (t.k === 'kw') return "'" + t.v + "'";
    if (t.k === 'op') return "'" + t.v + "'";
    if (t.k === 'int' || t.k === 'float') return 'number';
    if (t.k === 'str' || t.k === 'dstr') return 'string literal';
    return t.k === 'id' ? "local variable or method '" + t.v + "'" : t.k === 'const' ? "constant '" + t.v + "'" : "'" + t.v + "'";
  };
  PP.fail = function (expect, hint) {
    var t = this.peek();
    var msg = 'syntax error, unexpected ' + this.desc(t) + (expect ? ', expecting ' + expect : '');
    if (t.k === 'eof' && /end/.test(expect || '')) msg += ' (an "end" is missing)';
    if (hint) msg += ' ' + hint;
    throw new PErr(msg, t.line);
  };
  PP.expect = function (v) { if (!this.eat(v)) this.fail("'" + v + "'"); };
  PP.expectKw = function (v) { this.skipNl(); if (!this.eatKw(v)) this.fail("'" + v + "'"); };
  PP.declare = function (name) { this.locals[this.locals.length - 1][name] = 1; };
  PP.isLocal = function (name) { return !!this.locals[this.locals.length - 1][name]; };
  PP.pushScope = function (inherit) { this.locals.push(inherit ? Object.create(this.locals[this.locals.length - 1]) : Object.create(null)); };
  PP.popScope = function () { this.locals.pop(); };

  PP.program = function () { var b = this.stmts(['eof']); return b; };
  PP.atEnd = function (ends) {
    var t = this.peek();
    if (t.k === 'eof') return true;
    if (t.k === 'kw' && ends.indexOf(t.v) >= 0) return true;
    if (t.k === 'op' && ends.indexOf(t.v) >= 0) return true;
    return false;
  };
  PP.stmts = function (ends) {
    var list = [];
    this.skipNl();
    while (!this.atEnd(ends)) {
      list.push(this.stmt());
      if (!this.atEnd(ends)) {
        var t = this.peek();
        if (t.k !== 'nl') this.fail(ends.length ? "'" + ends[0] + "' or end of line" : 'end of line');
      }
      this.skipNl();
    }
    if (this.peek().k === 'eof' && ends.indexOf('eof') < 0) this.fail("'" + ends[0] + "'");
    return { t: 'seq', list: list };
  };
  PP.stmt = function () {
    var e = this.exprStmt();
    for (;;) {
      var t = this.peek();
      if (t.k !== 'kw') return e;
      var line = t.line;
      if (t.v === 'if') { this.p++; e = { t: 'if', c: this.exprStmt(), a: e, b: null, line: line }; }
      else if (t.v === 'unless') { this.p++; e = { t: 'if', c: { t: 'not', e: this.exprStmt() }, a: e, b: null, line: line }; }
      else if (t.v === 'while' || t.v === 'until') {
        this.p++; var c = this.exprStmt();
        if (t.v === 'until') c = { t: 'not', e: c };
        e = { t: 'while', c: c, body: e, doWhile: e.t === 'begin', line: line };
      }
      else if (t.v === 'rescue') { this.p++; e = { t: 'begin', body: e, rescues: [{ classes: [], v: null, body: this.exprStmt() }], line: line }; }
      else return e;
    }
  };
  PP.exprStmt = function () {
    var l = this.notExpr();
    for (;;) {
      if (this.isKw('and')) { this.p++; this.skipNl(); l = { t: 'and', l: l, r: this.notExpr() }; }
      else if (this.isKw('or')) { this.p++; this.skipNl(); l = { t: 'or', l: l, r: this.notExpr() }; }
      else return l;
    }
  };
  PP.notExpr = function () {
    if (this.isKw('not')) { this.p++; return { t: 'not', e: this.notExpr() }; }
    return this.expr();
  };
  PP.lhsOk = function (n) { return n.t === 'lvar' || n.t === 'ivar' || n.t === 'cvar' || n.t === 'gvar' || n.t === 'const' || n.t === 'index' || (n.t === 'call' && n.recv && !n.args.length && !n.block && /^[a-z_]\w*$/i.test(n.name)) || (n.t === 'call' && !n.recv && !n.args.length && !n.paren && /^[a-z_]\w*$/.test(n.name)) || n.t === 'colon2'; };
  PP.tryMasgn = function () {
    // a, b = ...   /   a, *b = ...   /   *a, b = ...
    var save = this.p, targets = [], lsave = this.locals.length, csave = this.ctx.length;
    try {
      for (;;) {
        var splat = this.eat('*');
        var tok = this.peek();
        if (tok.k === 'op' && tok.v === '(') return (this.p = save, null);
        var tg = this.postfix(this.primary(true), true);
        if (!this.lhsOk(tg)) { this.p = save; return null; }
        targets.push({ node: tg, splat: splat });
        if (this.eat(',')) { if (this.isOp('=')) break; continue; }
        break;
      }
    } catch (e) { this.p = save; this.locals.length = lsave; this.ctx.length = csave; return null; }
    if (targets.length < 2 && !targets[0].splat) { this.p = save; return null; }
    if (!this.isOp('=') || this.isOp('==')) { this.p = save; return null; }
    var line = this.next().line;
    var self = this;
    targets.forEach(function (tg) { if (tg.node.t === 'call' && !tg.node.recv) { tg.node = { t: 'lvar', name: tg.node.name }; } if (tg.node.t === 'lvar') self.declare(tg.node.name); });
    this.skipNl();
    var vals = [this.argExpr()];
    while (this.eat(',')) { this.skipNl(); vals.push(this.argExpr()); }
    var rhs = vals.length > 1 ? { t: 'array', items: vals } : vals[0];
    return { t: 'masgn', targets: targets, v: rhs, multi: vals.length > 1, line: line };
  };
  PP.argExpr = function () {
    if (this.eat('*')) return { t: 'splat', e: this.expr() };
    return this.expr();
  };
  PP.expr = function () {
    var t = this.peek();
    if ((t.k === 'id' || t.k === 'ivar' || t.k === 'cvar' || t.k === 'gvar' || t.k === 'const' || (t.k === 'op' && t.v === '*')) && !this.inCmd) {
      var m = this.tryMasgn(); if (m) return m;
    }
    var l = this.ternary();
    var o = this.peek();
    if (o.k === 'op') {
      if (o.v === '=' && this.lhsOk(l)) {
        this.p++; this.skipNl();
        var r;
        if (l.t === 'call' && !l.recv) l = { t: 'lvar', name: l.name };
        if (l.t === 'lvar') this.declare(l.name);
        r = this.rhs();
        return this.mkAssign(l, r, o.line);
      }
      if (/^(\+|-|\*|\/|%|\*\*|\|\||&&|<<|>>|\||&|\^)=$/.test(o.v) && this.lhsOk(l)) {
        this.p++; this.skipNl();
        if (l.t === 'call' && !l.recv) { l = { t: 'lvar', name: l.name }; }
        if (l.t === 'lvar' && !this.isLocal(l.name)) { if (o.v === '||=' ) this.declare(l.name); else this.declare(l.name); }
        return { t: 'opasgn', target: l, op: o.v.slice(0, -1), v: this.rhs(), line: o.line };
      }
    }
    return l;
  };
  PP.rhs = function () {
    var r = this.expr();
    if (this.isOp(',') && !this.inCmd && this.parenDepth0) {
      var items = [r];
      while (this.eat(',')) { this.skipNl(); items.push(this.argExpr()); }
      return { t: 'array', items: items };
    }
    if (this.isKw('rescue') && false) return r;
    return r;
  };
  PP.mkAssign = function (l, r, line) {
    switch (l.t) {
      case 'lvar': return { t: 'lasgn', name: l.name, v: r, line: line };
      case 'ivar': return { t: 'iasgn', name: l.name, v: r, line: line };
      case 'cvar': return { t: 'cvasgn', name: l.name, v: r, line: line };
      case 'gvar': return { t: 'gasgn', name: l.name, v: r, line: line };
      case 'const': return { t: 'cdecl', name: l.name, v: r, line: line };
      case 'colon2': return { t: 'cdecl', name: l.name, base: l.base, v: r, line: line };
      case 'index': return { t: 'idxasgn', recv: l.recv, args: l.args, v: r, line: line };
      case 'call': return { t: 'attrasgn', recv: l.recv, name: l.name, v: r, safe: l.safe, line: line };
    }
    throw new PErr('can\'t assign to that', line);
  };
  PP.ternary = function () {
    var c = this.range();
    if (this.isOp('?')) {
      var line = this.next().line; this.skipNl();
      var a = this.ternary(); this.skipNl();
      if (this.peek().k === 'label') { // a ? b :c  lexed oddly — unlikely
        this.fail("':'");
      }
      if (!this.eat(':')) this.fail("':'", '(the ? : needs both parts: condition ? yes : no)');
      this.skipNl();
      var b = this.ternary();
      return { t: 'if', c: c, a: a, b: b, line: line };
    }
    return c;
  };
  PP.range = function () {
    var l = this.oror();
    if (this.isOp('..') || this.isOp('...')) {
      var op = this.next().v, r = null;
      var t = this.peek();
      if (!(t.k === 'nl' || t.k === 'eof' || (t.k === 'op' && (t.v === ')' || t.v === ']')) || (t.k === 'kw' && (t.v === 'then' || t.v === 'do')))) r = this.oror();
      return { t: 'range', b: l, e: r, excl: op === '...' };
    }
    return l;
  };
  PP.oror = function () { var l = this.andand(); while (this.isOp('||')) { this.p++; this.skipNl(); l = { t: 'or', l: l, r: this.andand() }; } return l; };
  PP.andand = function () { var l = this.notOp(); while (this.isOp('&&')) { this.p++; this.skipNl(); l = { t: 'and', l: l, r: this.notOp() }; } return l; };
  PP.notOp = function () { if (this.isKw('not')) { this.p++; return { t: 'not', e: this.notOp() }; } return this.defined(); };
  PP.defined = function () {
    if (this.isKw('defined?')) { this.p++; var par = this.eat('('); var e = this.expr(); if (par) this.expect(')'); return { t: 'defined', e: e }; }
    return this.equality();
  };
  var BINLV = [['<=>', '==', '===', '!=', '=~', '!~'], ['<', '<=', '>', '>='], ['|', '^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  PP.equality = function () { return this.binlv(0); };
  PP.binlv = function (lv) {
    if (lv >= BINLV.length) return this.uminus();
    var l = this.binlv(lv + 1);
    for (;;) {
      var o = this.peek();
      if (o.k !== 'op' || BINLV[lv].indexOf(o.v) < 0) return l;
      // "foo -1" style: a unary minus/star after a space with no space after belongs to a command call, handled in primary
      this.p++; this.skipNl();
      var r = this.binlv(lv + 1);
      if (o.v === '!=') l = { t: 'not', e: { t: 'op', op: '==', l: l, r: r, line: o.line } };
      else if (o.v === '!~') l = { t: 'not', e: { t: 'op', op: '=~', l: l, r: r, line: o.line } };
      else l = { t: 'op', op: o.v, l: l, r: r, line: o.line };
    }
  };
  PP.uminus = function () {
    if (this.isOp('-')) {
      var t = this.next(), nt = this.peek();
      if ((nt.k === 'int' || nt.k === 'float') && !nt.sp) {
        this.p++;
        var lit = nt.k === 'int' ? { t: 'int', v: -nt.v } : { t: 'float', v: -nt.v };
        lit = this.postfix(lit);
        if (this.isOp('**')) { this.p++; var e = this.uminus(); return { t: 'op', op: '-@', l: { t: 'op', op: '**', l: nt.k === 'int' ? { t: 'int', v: nt.v } : { t: 'float', v: nt.v }, r: e, line: t.line }, line: t.line }; }
        return lit;
      }
      return { t: 'op', op: '-@', l: this.uminus(), line: t.line };
    }
    return this.pow();
  };
  PP.pow = function () {
    var b = this.unary();
    if (this.isOp('**')) { var line = this.next().line; this.skipNl(); return { t: 'op', op: '**', l: b, r: this.uminus(), line: line }; }
    return b;
  };
  PP.unary = function () {
    var t = this.peek();
    if (t.k === 'op') {
      if (t.v === '!') { this.p++; return { t: 'not', e: this.unary() }; }
      if (t.v === '~') { this.p++; return { t: 'op', op: '~', l: this.unary(), line: t.line }; }
      if (t.v === '+') { this.p++; return this.unary(); }
      if (t.v === '&') { this.p++; return { t: 'blockpass', e: this.unary() }; }
      if (t.v === '-') return this.uminus();
    }
    return this.postfix(this.primary());
  };
  PP.canStartArg = function (t, next) {
    if (!t.sp) return false;
    switch (t.k) {
      case 'int': case 'float': case 'str': case 'dstr': case 'sym': case 'dsym': case 'regex': case 'words':
      case 'id': case 'const': case 'ivar': case 'cvar': case 'gvar': case 'label': case 'slabel': return true;
      case 'kw': return ['nil', 'true', 'false', 'self', 'not', 'defined?', '__method__', 'super', 'yield'].indexOf(t.v) >= 0;
      case 'op':
        if (t.v === '[' || t.v === '->' || t.v === '!' || t.v === '(') return true;
        if ((t.v === '-' || t.v === '*' || t.v === '&' || t.v === '**' || t.v === '::' || t.v === ':') && next && !next.sp) return true;
        return false;
    }
    return false;
  };
  PP.callArgs = function (close) {
    // returns { args: [...], blockArg }
    var args = [], hashPairs = null, blockArg = null;
    var addPair = function (k, v) { if (!hashPairs) { hashPairs = []; args.push({ t: 'hash', pairs: hashPairs, bare: true }); } hashPairs.push({ k: k, v: v }); };
    if (close) this.skipNl();
    if (close && this.isOp(close)) { this.p++; return { args: args, blockArg: null }; }
    for (;;) {
      if (close) this.skipNl();
      var t = this.peek();
      if (t.k === 'label') { this.p++; this.skipNl(); var lv; if (this.isOp(',') || (close && this.isOp(close)) || this.peek().k === 'nl') lv = { t: 'lvar', name: t.v, short: true }; else lv = this.argValue(); addPair({ t: 'sym', v: t.v }, lv); }
      else if (t.k === 'slabel') { this.p++; this.skipNl(); addPair({ t: 'sym', v: t.v }, this.argValue()); }
      else if (t.k === 'op' && t.v === '&' ) { this.p++; blockArg = this.argValue(); }
      else if (t.k === 'op' && t.v === '**') { this.p++; if (!hashPairs) { hashPairs = []; args.push({ t: 'hash', pairs: hashPairs, bare: true }); } hashPairs.push({ dsplat: this.argValue() }); }
      else if (t.k === 'op' && t.v === '*') { this.p++; args.push({ t: 'splat', e: this.argValue() }); }
      else {
        var v = this.argValue();
        if (this.isOp('=>')) { this.p++; this.skipNl(); addPair(v, this.argValue()); }
        else args.push(v);
      }
      if (close) this.skipNl();
      if (this.eat(',')) { this.skipNl(); continue; }
      break;
    }
    if (close) { this.skipNl(); this.expect(close); }
    return { args: args, blockArg: blockArg };
  };
  PP.argValue = function () {
    var save = this.inCmd; this.inCmd = 0;
    var pd = this.parenDepth0; this.parenDepth0 = false;
    try { var e = this.expr(); if (this.isKw('rescue') && false) return e; return e; }
    finally { this.inCmd = save; this.parenDepth0 = pd; }
  };
  PP.cmdArgs = function () {
    this.inCmd++;
    var save = this.inCmd;
    try {
      this.inCmd = 0;
      var r = this.callArgs(null);
      return r;
    } finally { this.inCmd = save - 1; }
  };
  PP.block = function (call) {
    // { |x| ... }  or  do |x| ... end
    var t = this.peek(), line = t.line;
    var brace = t.k === 'op' && t.v === '{';
    if (!brace && !(t.k === 'kw' && t.v === 'do')) return null;
    if (!brace && this.noDo) return null;
    this.p++;
    this.pushScope(true);
    var params = [];
    this.skipNlNoPipe();
    if (this.eat('||')) params = [];
    else if (this.eat('|')) { params = this.paramList(['|']); this.expect('|'); }
    var savedNoDo = this.noDo; this.noDo = 0;
    this.ctx.push('block');
    var body = brace ? this.stmts(['}']) : this.bodyWithRescue(['end']);
    this.ctx.pop();
    this.noDo = savedNoDo;
    if (brace) this.expect('}'); else this.expectKw('end');
    this.popScope();
    return { t: 'blockfn', params: params, body: body, line: line };
  };
  PP.skipNlNoPipe = function () { this.skipNl(); };
  PP.paramList = function (closers) {
    var ps = [];
    for (;;) {
      this.skipNl();
      var t = this.peek();
      if (t.k === 'op' && closers.indexOf(t.v) >= 0) break;
      if (t.k === 'nl' && closers.indexOf('nl') >= 0) break;
      var p = { name: null, type: 'req', def: null };
      if (this.eat('*')) { p.type = 'rest'; if (this.peek().k === 'id') p.name = this.next().v; }
      else if (this.eat('**')) { p.type = 'krest'; if (this.peek().k === 'id') p.name = this.next().v; }
      else if (this.eat('&')) { p.type = 'block'; p.name = this.next().v; }
      else if (this.eat('(')) { p.type = 'destr'; p.sub = this.paramList([')']); this.expect(')'); }
      else if (t.k === 'label') { this.p++; p.name = t.v; p.type = 'key'; if (!this.isOp(',') && !(this.peek().k === 'op' && closers.indexOf(this.peek().v) >= 0) && this.peek().k !== 'nl') { p.def = this.ternary(); } else p.type = 'keyreq'; }
      else if (t.k === 'id') { this.p++; p.name = t.v; if (this.eat('=')) { p.type = 'opt'; p.def = this.ternary(); } }
      else this.fail('a parameter name');
      if (p.name) this.declare(p.name);
      if (p.sub) (function decl(list, self) { list.forEach(function (q) { if (q.name) self.declare(q.name); if (q.sub) decl(q.sub, self); }); })(p.sub, this);
      ps.push(p);
      if (this.isOp(';') ) { this.p++; }
      if (!this.eat(',')) break;
    }
    return ps;
  };
  PP.bodyWithRescue = function (ends) {
    var body = this.stmts(['rescue', 'else', 'ensure'].concat(ends));
    if (!this.isKw('rescue') && !this.isKw('ensure') && !(this.isKw('else') && ends.indexOf('else') < 0)) return body;
    return this.rescueClauses(body, ends);
  };
  PP.rescueClauses = function (body, ends) {
    var rescues = [], els = null, ens = null, line = this.peek().line;
    while (this.eatKw('rescue')) {
      var classes = [], v = null;
      while (this.peek().k === 'const' || this.isOp('::')) {
        classes.push(this.postfix(this.primary()));
        if (!this.eat(',')) break;
        this.skipNl();
      }
      if (this.eat('=>')) { v = this.next().v; this.declare(v); }
      this.eatKw('then');
      rescues.push({ classes: classes, v: v, body: this.stmts(['rescue', 'else', 'ensure'].concat(ends)) });
    }
    if (this.eatKw('else')) els = this.stmts(['ensure'].concat(ends));
    if (this.eatKw('ensure')) ens = this.stmts(ends);
    return { t: 'begin', body: body, rescues: rescues, els: els, ens: ens, line: line };
  };
  PP.primary = function (lhsMode) {
    var t = this.next(), line = t.line;
    switch (t.k) {
      case 'int': return { t: 'int', v: t.v };
      case 'float': return { t: 'float', v: t.v };
      case 'str': {
        var s = { t: 'str', v: t.v };
        while ((this.peek().k === 'str' || this.peek().k === 'dstr') && this.peek().sp) { var t2 = this.next(); s = { t: 'dstr', parts: [s].concat(t2.k === 'str' ? [{ t: 'str', v: t2.v }] : this.dparts(t2.v)) }; }
        return s;
      }
      case 'dstr': return { t: 'dstr', parts: this.dparts(t.v), line: line };
      case 'sym': return { t: 'sym', v: t.v };
      case 'dsym': return { t: 'dsym', parts: this.dparts(t.v) };
      case 'regex': return { t: 'regex', parts: this.dparts(t.v), flags: t.flags, line: line };
      case 'words': return { t: 'array', items: t.v.map(function (w) { return t.syms ? { t: 'sym', v: w } : { t: 'str', v: w }; }) };
      case 'ivar': return { t: 'ivar', name: t.v, line: line };
      case 'cvar': return { t: 'cvar', name: t.v, line: line };
      case 'gvar': return { t: 'gvar', name: t.v, line: line };
      case 'label': this.p--; this.fail();
      case 'const': {
        if (this.isOp('(') && !this.peek().sp) { var ca = this.callArgs.call(this, (this.p++, ')')); return this.withBlock({ t: 'call', recv: null, name: t.v, args: ca.args, blockArg: ca.blockArg, paren: true, line: line }); }
        if (!lhsMode && (this.peek().k === 'str' || this.peek().k === 'dstr') && this.peek().sp && (t.v === 'Integer' || t.v === 'Float' || t.v === 'String' || t.v === 'Array')) {
          var ca2 = this.cmdArgs(); return { t: 'call', recv: null, name: t.v, args: ca2.args, line: line };
        }
        return { t: 'const', name: t.v, line: line };
      }
      case 'id': return this.identifier(t, lhsMode);
      case 'op':
        switch (t.v) {
          case '(': {
            this.skipNl();
            if (this.eat(')')) return { t: 'nil' };
            var pd = this.parenDepth0; this.parenDepth0 = false;
            var saveCmd = this.inCmd; this.inCmd = 0; var saveNoDo = this.noDo; this.noDo = 0;
            var list = [];
            for (;;) { list.push(this.stmt()); this.skipNl(); if (this.isOp(')')) break; if (this.peek().k === 'eof') this.fail("')'"); }
            this.parenDepth0 = pd; this.inCmd = saveCmd; this.noDo = saveNoDo;
            this.expect(')');
            return list.length === 1 ? { t: 'paren', e: list[0] } : { t: 'seq', list: list };
          }
          case '[': {
            var items = [];
            this.skipNl();
            var saveC = this.inCmd; this.inCmd = 0; var saveN = this.noDo; this.noDo = 0;
            while (!this.eat(']')) {
              this.skipNl();
              if (this.isOp(']')) { this.p++; break; }
              var t3 = this.peek();
              if (t3.k === 'label' || t3.k === 'slabel') { var pairs = []; items.push({ t: 'hash', pairs: pairs }); while (this.peek().k === 'label' || this.peek().k === 'slabel') { var lb = this.next(); this.skipNl(); pairs.push({ k: { t: 'sym', v: lb.v }, v: this.argValue() }); this.skipNl(); if (!this.eat(',')) break; this.skipNl(); } this.skipNl(); this.expect(']'); break; }
              items.push(this.argExpr());
              this.skipNl();
              if (this.isOp('=>')) { this.p++; var hv = this.argValue(); items[items.length - 1] = { t: 'hash', pairs: [{ k: items[items.length - 1], v: hv }] }; }
              this.skipNl();
              if (!this.eat(',')) { this.skipNl(); this.expect(']'); break; }
            }
            this.inCmd = saveC; this.noDo = saveN;
            return { t: 'array', items: items, line: line };
          }
          case '{': return this.hashLit(line);
          case '->': {
            this.pushScope(true);
            var ps = [];
            if (this.eat('(')) { ps = this.paramList([')']); this.expect(')'); }
            else if (this.peek().k === 'id') ps = this.paramList(['{', 'do']);
            var brace = this.isOp('{');
            if (!brace && !this.isKw('do')) this.fail("'{' or 'do'");
            this.p++;
            this.ctx.push('block');
            var body = brace ? this.stmts(['}']) : this.bodyWithRescue(['end']);
            this.ctx.pop();
            if (brace) this.expect('}'); else this.expectKw('end');
            this.popScope();
            return { t: 'lambda', fn: { t: 'blockfn', params: ps, body: body, line: line }, line: line };
          }
          case '::': return { t: 'const', name: this.next().v, line: line };
          case '..': case '...': return { t: 'range', b: null, e: this.oror(), excl: t.v === '...' };
          case '*': return { t: 'splat', e: this.unary() };
          case '!': return { t: 'not', e: this.unary() };
        }
        break;
      case 'kw': return this.keyword(t);
    }
    this.p--; this.fail();
  };
  PP.dparts = function (parts) {
    return parts.map(function (p) {
      if (typeof p === 'string') return { t: 'str', v: p };
      var sub = new Parser(p.toks);
      sub.locals = this.locals.slice();
      sub.locals[sub.locals.length - 1] = this.locals[this.locals.length - 1];
      var body = sub.stmts(['eof']);
      return { t: 'evstr', e: body };
    }, this);
  };
  PP.hashLit = function (line) {
    var pairs = [];
    var saveC = this.inCmd; this.inCmd = 0; var saveN = this.noDo; this.noDo = 0;
    this.skipNl();
    while (!this.eat('}')) {
      this.skipNl();
      var t = this.peek();
      if (t.k === 'label' || t.k === 'slabel') {
        this.p++; this.skipNl();
        if (this.isOp(',') || this.isOp('}')) pairs.push({ k: { t: 'sym', v: t.v }, v: { t: 'lvar', name: t.v, short: true } });
        else pairs.push({ k: t.k === 'label' ? { t: 'sym', v: t.v } : { t: 'sym', v: t.v }, v: this.argValue() });
      } else if (t.k === 'dstr' && this.isOp(':', 1)) {
        this.p++; this.p++; pairs.push({ k: { t: 'dsym', parts: this.dparts(t.v) }, v: this.argValue() });
      } else if (this.eat('**')) pairs.push({ dsplat: this.argValue() });
      else {
        var k = this.argValue(); this.skipNl();
        if (!this.eat('=>')) this.fail("'=>'", '(hash entries look like key => value or key: value)');
        this.skipNl();
        pairs.push({ k: k, v: this.argValue() });
      }
      this.skipNl();
      if (!this.eat(',')) { this.skipNl(); this.expect('}'); break; }
    }
    this.inCmd = saveC; this.noDo = saveN;
    return { t: 'hash', pairs: pairs, line: line };
  };
  PP.identifier = function (t, lhsMode) {
    var name = t.v, line = t.line, nt = this.peek();
    if (nt.k === 'op' && nt.v === '(' && !nt.sp) {
      this.p++;
      var a = this.callArgs(')');
      return this.withBlock({ t: 'call', recv: null, name: name, args: a.args, blockArg: a.blockArg, paren: true, line: line });
    }
    if (this.isLocal(name)) return { t: 'lvar', name: name, line: line };
    if (lhsMode) return { t: 'call', recv: null, name: name, args: [], line: line };
    if (nt.k !== 'nl' && this.canStartArg(nt, this.peek(1)) && !(nt.k === 'op' && nt.v === '[' && false)) {
      if (nt.k === 'op' && nt.v === '[' && !nt.sp) return { t: 'call', recv: null, name: name, args: [], line: line };
      var a2 = this.cmdArgs();
      var c = { t: 'call', recv: null, name: name, args: a2.args, blockArg: a2.blockArg, cmd: true, line: line };
      return this.withBlock(c, true);
    }
    return this.withBlock({ t: 'call', recv: null, name: name, args: [], vcall: true, line: line });
  };
  PP.withBlock = function (call, doOnly) {
    var t = this.peek();
    if (t.k === 'op' && t.v === '{' && !doOnly) { call.block = this.block(call); call.vcall = false; return call; }
    if (t.k === 'kw' && t.v === 'do' && !this.noDo && !this.inCmd) { call.block = this.block(call); call.vcall = false; return call; }
    return call;
  };
  PP.postfix = function (e, lhsMode) {
    for (;;) {
      var t = this.peek();
      if (t.k !== 'op') return e;
      if (t.v === '.' || t.v === '&.') {
        this.p++; this.skipNl();
        var nt = this.next(), name;
        if (nt.k === 'id' || nt.k === 'const' || nt.k === 'kw') name = nt.v;
        else if (nt.k === 'label') { name = nt.v; }
        else if (nt.k === 'op' && nt.v === '(') { this.p--; name = 'call'; }
        else if (nt.k === 'op' && ['+', '-', '*', '/', '%', '<', '>', '==', '<=', '>=', '<=>', '[', '!', '**', '<<'].indexOf(nt.v) >= 0) { name = nt.v; if (name === '[') { this.expect(']'); name = '[]'; } }
        else { this.p--; this.fail('a method name'); }
        var call = { t: 'call', recv: e, name: name, args: [], safe: t.v === '&.', line: t.line };
        var n2 = this.peek();
        if (n2.k === 'op' && n2.v === '(' && !n2.sp) { this.p++; var a = this.callArgs(')'); call.args = a.args; call.blockArg = a.blockArg; call.paren = true; e = this.withBlock(call); continue; }
        if (lhsMode) { e = call; continue; }
        if (n2.k === 'op' && n2.v === '=' && !this.isOp('==')) { e = call; return e; }
        if (n2.k !== 'nl' && this.canStartArg(n2, this.peek(1)) && !(n2.k === 'op' && (n2.v === '[' || n2.v === '(')) && !(n2.k === 'op' && n2.v === '*')) {
          var a2 = this.cmdArgs(); call.args = a2.args; call.blockArg = a2.blockArg; call.cmd = true;
          e = this.withBlock(call, true); return e;
        }
        e = this.withBlock(call); continue;
      }
      if (t.v === '::') {
        this.p++;
        var c2 = this.next();
        if (c2.k === 'const' && !(this.isOp('(') && !this.peek().sp)) { e = { t: 'colon2', base: e, name: c2.v, line: t.line }; continue; }
        var call2 = { t: 'call', recv: e, name: c2.v, args: [], line: t.line };
        if (this.isOp('(') && !this.peek().sp) { this.p++; var a3 = this.callArgs(')'); call2.args = a3.args; call2.blockArg = a3.blockArg; }
        e = this.withBlock(call2); continue;
      }
      if (t.v === '[' && !t.sp) {
        this.p++;
        var ia = this.callArgs(']');
        e = { t: 'index', recv: e, args: ia.args, line: t.line };
        continue;
      }
      if (t.v === '(' && !t.sp && e.t === 'lvar') { // proc.(args) style handled above; x(…) on a local: method call
        this.p++; var a4 = this.callArgs(')');
        e = this.withBlock({ t: 'call', recv: null, name: e.name, args: a4.args, blockArg: a4.blockArg, paren: true, line: t.line }); continue;
      }
      return e;
    }
  };
  PP.condExpr = function () { this.noDo++; try { return this.exprStmt(); } finally { this.noDo--; } };
  PP.keyword = function (t) {
    var line = t.line;
    switch (t.v) {
      case 'nil': return { t: 'nil' };
      case 'true': return { t: 'true' };
      case 'false': return { t: 'false' };
      case 'self': return { t: 'self' };
      case '__method__': return { t: 'curmeth' };
      case 'if': case 'unless': {
        var c = this.condExpr(); this.eatKw('then'); this.skipNl();
        if (t.v === 'unless') c = { t: 'not', e: c };
        var a = this.stmts(['elsif', 'else', 'end']), b = null;
        var root = { t: 'if', c: c, a: a, b: null, line: line }, cur = root;
        while (this.isKw('elsif')) {
          var l2 = this.next().line; var c2 = this.condExpr(); this.eatKw('then');
          var n2 = { t: 'if', c: c2, a: this.stmts(['elsif', 'else', 'end']), b: null, line: l2 };
          cur.b = n2; cur = n2;
        }
        if (this.eatKw('else')) cur.b = this.stmts(['end']);
        void b;
        this.expectKw('end');
        return root;
      }
      case 'while': case 'until': {
        var wc = this.condExpr(); this.eatKw('do');
        if (t.v === 'until') wc = { t: 'not', e: wc };
        this.ctx.push('loop');
        var body = this.stmts(['end']); this.expectKw('end');
        this.ctx.pop();
        return { t: 'while', c: wc, body: body, line: line };
      }
      case 'for': {
        var vars = [];
        do { var v = this.next(); if (v.k !== 'id') this.fail('a variable name'); vars.push(v.v); this.declare(v.v); } while (this.eat(','));
        if (!this.eatKw('in')) this.fail("'in'");
        var it = this.condExpr(); this.eatKw('do');
        this.ctx.push('loop');
        var fb = this.stmts(['end']); this.expectKw('end');
        this.ctx.pop();
        return { t: 'for', vars: vars, iter: it, body: fb, line: line };
      }
      case 'case': {
        var subj = this.peek().k === 'nl' ? null : this.exprStmt();
        this.skipNl();
        var whens = [], els = null, isIn = false;
        while (this.isKw('when') || this.isKw('in')) {
          isIn = this.isKw('in') || isIn;
          this.p++;
          var conds = [];
          do { this.skipNl(); if (this.eat('*')) conds.push({ t: 'splat', e: this.ternary() }); else conds.push(isIn ? this.pattern() : this.ternary()); } while (this.eat(','));
          var guard = null;
          if (isIn && this.isKw('if')) { this.p++; guard = this.exprStmt(); }
          this.eatKw('then');
          whens.push({ conds: conds, guard: guard, body: this.stmts(['when', 'in', 'else', 'end']) });
        }
        if (this.eatKw('else')) els = this.stmts(['end']);
        this.expectKw('end');
        return { t: 'case', subj: subj, whens: whens, els: els, isIn: isIn, line: line };
      }
      case 'begin': {
        var bb = this.bodyWithRescue(['end']); this.expectKw('end');
        if (bb.t === 'begin') return bb;
        return { t: 'begin', body: bb, rescues: [], line: line };
      }
      case 'def': return this.defn(line);
      case 'class': {
        if (this.eat('<<')) { var obj = this.expr(); this.skipNl(); var sb = this.stmts(['end']); this.expectKw('end'); return { t: 'sclass', obj: obj, body: sb, line: line }; }
        var path = this.postfix(this.primary(true), true);
        var sup = null;
        if (this.eat('<')) sup = this.expr();
        this.pushScope(false);
        var cb = this.bodyWithRescue(['end']); this.expectKw('end');
        this.popScope();
        return { t: 'class', path: path, sup: sup, body: cb, line: line };
      }
      case 'module': {
        var mp = this.postfix(this.primary(true), true);
        this.pushScope(false);
        var mb = this.stmts(['end']); this.expectKw('end');
        this.popScope();
        return { t: 'module', path: mp, body: mb, line: line };
      }
      case 'return': case 'break': case 'next': {
        var val = null, nt = this.peek();
        if (nt.k !== 'nl' && nt.k !== 'eof' && !(nt.k === 'kw' && (nt.v === 'if' || nt.v === 'unless' || nt.v === 'end' || nt.v === 'while' || nt.v === 'until')) && !(nt.k === 'op' && (nt.v === '}' || nt.v === ')'))) {
          var rv = [this.argExpr()];
          while (this.eat(',')) { this.skipNl(); rv.push(this.argExpr()); }
          val = rv.length > 1 ? { t: 'array', items: rv } : rv[0];
        }
        return { t: t.v === 'return' ? 'return' : t.v, v: val, inLoop: this.ctx[this.ctx.length - 1] === 'loop', line: line };
      }
      case 'redo': return { t: 'redo', line: line };
      case 'retry': return { t: 'retry', line: line };
      case 'yield': {
        var ya = [];
        if (this.isOp('(') && !this.peek().sp) { this.p++; ya = this.callArgs(')').args; }
        else if (this.peek().k !== 'nl' && this.canStartArg(this.peek(), this.peek(1))) ya = this.cmdArgs().args;
        return { t: 'yield', args: ya, line: line };
      }
      case 'super': {
        var sa = null, sba = null;
        if (this.isOp('(') && !this.peek().sp) { this.p++; var r = this.callArgs(')'); sa = r.args; sba = r.blockArg; }
        else if (this.peek().k !== 'nl' && this.canStartArg(this.peek(), this.peek(1))) { var r2 = this.cmdArgs(); sa = r2.args; sba = r2.blockArg; }
        return this.withBlock({ t: 'super', args: sa, blockArg: sba, line: line });
      }
      case 'defined?': { var par = this.eat('('); var e = this.expr(); if (par) this.expect(')'); return { t: 'defined', e: e }; }
      case 'alias': { var a1 = this.next(), a2 = this.next(); return { t: 'alias', to: a1.v, from: a2.v, line: line }; }
      case 'BEGIN': case 'END': { this.expect('{'); var bl = this.stmts(['}']); this.expect('}'); return bl; }
      case 'then': case 'do': this.p--; this.fail();
    }
    this.p--; this.fail();
  };
  PP.pattern = function () {
    // case/in patterns: values, ranges, classes, arrays [a, b], hashes {name:}, bindings, alternatives a | b
    var alts = [this.patternOne()];
    while (this.eat('|')) alts.push(this.patternOne());
    var p = alts.length > 1 ? { t: 'palt', alts: alts } : alts[0];
    if (this.eat('=>')) { var nm = this.next().v; this.declare(nm); p = { t: 'pbind', p: p, name: nm }; }
    return p;
  };
  PP.patternOne = function () {
    var t = this.peek();
    if (t.k === 'op' && t.v === '[') {
      this.p++; var items = [];
      while (!this.eat(']')) { this.skipNl(); if (this.eat('*')) { var rn = this.peek().k === 'id' ? this.next().v : null; if (rn) this.declare(rn); items.push({ t: 'prest', name: rn }); } else items.push(this.pattern()); this.skipNl(); if (!this.eat(',')) { this.skipNl(); this.expect(']'); break; } }
      return { t: 'parr', items: items };
    }
    if (t.k === 'op' && t.v === '{') {
      this.p++; var pairs = [];
      while (!this.eat('}')) { this.skipNl(); var lb = this.next(); if (lb.k !== 'label') this.fail('a key like name:'); var sub = null; if (!this.isOp(',') && !this.isOp('}') && this.peek().k !== 'nl') sub = this.pattern(); else this.declare(lb.v); pairs.push({ key: lb.v, p: sub }); this.skipNl(); if (!this.eat(',')) { this.skipNl(); this.expect('}'); break; } }
      return { t: 'phash', pairs: pairs };
    }
    if (t.k === 'id' && !this.isOp('(', 1) && !this.isOp('.', 1)) { this.p++; this.declare(t.v); return { t: 'pvar', name: t.v }; }
    if (t.k === 'op' && t.v === '^') { this.p++; return { t: 'pval', e: { t: 'lvar', name: this.next().v } }; }
    if (t.k === 'kw' && t.v === 'nil') { this.p++; return { t: 'pval', e: { t: 'nil' } }; }
    var e = this.range();
    if (e.t === 'const' && this.isOp('(')) { this.p++; var inner = this.isOp('[') ? null : null; var sub2 = []; while (!this.eat(')')) { sub2.push(this.pattern()); if (!this.eat(',')) { this.expect(')'); break; } } void inner; return { t: 'pconst', c: e, sub: sub2 }; }
    return { t: 'pval', e: e };
  };
  PP.defn = function (line) {
    var singleton = null, name, t = this.next();
    if ((t.k === 'kw' && t.v === 'self' || t.k === 'const') && this.isOp('.')) { singleton = t.k === 'kw' ? { t: 'self' } : { t: 'const', name: t.v }; this.p++; t = this.next(); }
    if (t.k === 'id' || t.k === 'const' || t.k === 'kw') {
      name = t.v;
      if (this.isOp('=') && !this.peek().sp && (this.isOp('(', 1) || this.peek(1).k === 'id')) { this.p++; name += '='; }
    } else if (t.k === 'label') { name = t.v; this.t.splice(this.p, 0, { k: 'op', v: ':', line: t.line }); }
    else if (t.k === 'op') {
      name = t.v;
      if (name === '[') { this.expect(']'); name = '[]'; if (this.isOp('=') && !this.peek().sp) { this.p++; name = '[]='; } }
      else if ((name === '+' || name === '-' || name === '!' || name === '~') && this.isOp('@')) { this.p++; name += '@'; }
      else if (name === '=' && this.isOp('~')) { this.p++; name = '=~'; }
    } else this.fail('a method name');
    this.pushScope(false);
    var params = [];
    if (this.isOp('(')) { this.p++; params = this.paramList([')']); this.skipNl(); this.expect(')'); }
    else if (this.peek().k !== 'nl' && !this.isOp('=')) params = this.paramList(['nl', '=']);
    this.inDef++; this.ctx.push('def');
    var body;
    if (this.isOp('=')) { this.p++; this.skipNl(); body = { t: 'seq', list: [this.stmt()] }; }
    else { body = this.bodyWithRescue(['end']); this.expectKw('end'); }
    this.inDef--; this.ctx.pop();
    this.popScope();
    return { t: 'def', name: name, params: params, body: body, singleton: singleton, line: line };
  };

  /* ---------- Formatting ---------- */
  function fmtFloat(x) {
    if (x !== x) return 'NaN';
    if (x === Infinity) return 'Infinity';
    if (x === -Infinity) return '-Infinity';
    if (x === 0) return 1 / x < 0 ? '-0.0' : '0.0';
    var ax = Math.abs(x);
    if (ax >= 1e16 || ax < 1e-4) {
      var s = x.toExponential(), m = s.split('e'), mant = m[0], ex = parseInt(m[1], 10);
      if (mant.indexOf('.') < 0) mant += '.0';
      return mant + 'e' + (ex < 0 ? '-' : '+') + (Math.abs(ex) < 10 ? '0' : '') + Math.abs(ex);
    }
    var r = String(x);
    if (r.indexOf('.') < 0 && r.indexOf('e') < 0) r += '.0';
    return r;
  }
  function inspectStr(s) {
    return '"' + s.replace(/[\\"\n\t\r\x1b\x00-\x08\x0b\x0c\x0e-\x1f#]/g, function (c) {
      switch (c) { case '\\': return '\\\\'; case '"': return '\\"'; case '\n': return '\\n'; case '\t': return '\\t'; case '\r': return '\\r'; case '\x1b': return '\\e'; case '#': return '#'; }
      return '\\x' + ('0' + c.charCodeAt(0).toString(16).toUpperCase()).slice(-2);
    }).replace(/#(?=[{$@])/g, '\\#') + '"';
  }
  function symInspect(name) { return /^[A-Za-z_]\w*[?!=]?$/.test(name) || OPSYMS.indexOf(name) >= 0 ? ':' + name : ':' + inspectStr(name); }

  /* ---------- Interpreter ---------- */
  function Scope(parent) { this.vars = new Map(); this.parent = parent || null; }
  Scope.prototype.lookup = function (name) { for (var s = this; s; s = s.parent) if (s.vars.has(name)) return s; return null; };
  Scope.prototype.get = function (name) { var s = this.lookup(name); return s ? s.vars.get(name) : undefined; };
  Scope.prototype.set = function (name, v) { var s = this.lookup(name) || this; s.vars.set(name, v); return v; };
  Scope.prototype.declare = function (name, v) { this.vars.set(name, v); };

  function Interp(stdin) {
    this.out = '';
    var lines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    this.stdinLines = lines; this.stdinEndsNl = /\n$/.test(stdin || '');
    if (this.stdinEndsNl) lines.pop();
    this.stdinPos = 0;
    this.steps = 0; this.deadline = Date.now() + 6000; this.depth = 0; this.line = 1;
    this.globals = Object.create(null);
    this.frameIds = 0;
    this.setupClasses();
  }
  var IP = Interp.prototype;
  IP.tick = function () { if ((++this.steps & 4095) === 0 && Date.now() > this.deadline) throw new Timeout(); };

  IP.setupClasses = function () {
    var C = this.C = Object.create(null), self = this;
    function mk(name, sup, isMod) { var c = new RClass(name, sup ? C[sup] : null, isMod); C[name] = c; return c; }
    mk('BasicObject'); mk('Object', 'BasicObject');
    mk('Kernel', null, true); mk('Comparable', null, true); mk('Enumerable', null, true); mk('Math', null, true);
    C.Object.includes.push(C.Kernel);
    mk('Module', 'Object'); mk('Class', 'Module');
    mk('Numeric', 'Object'); C.Numeric.includes.push(C.Comparable);
    mk('Integer', 'Numeric'); mk('Float', 'Numeric');
    mk('String', 'Object'); C.String.includes.push(C.Comparable);
    mk('Symbol', 'Object'); mk('Array', 'Object'); C.Array.includes.push(C.Enumerable);
    mk('Hash', 'Object'); C.Hash.includes.push(C.Enumerable);
    mk('Range', 'Object'); C.Range.includes.push(C.Enumerable);
    mk('NilClass', 'Object'); mk('TrueClass', 'Object'); mk('FalseClass', 'Object');
    mk('Proc', 'Object'); mk('Method', 'Object'); mk('Enumerator', 'Object'); C.Enumerator.includes.push(C.Enumerable);
    mk('Regexp', 'Object'); mk('MatchData', 'Object'); mk('Struct', 'Object'); mk('Time', 'Object'); mk('Random', 'Object'); mk('IO', 'Object'); mk('Set', 'Object');
    mk('Exception', 'Object');
    [['ScriptError', 'Exception'], ['NotImplementedError', 'ScriptError'], ['NoMemoryError', 'Exception'], ['SystemExit', 'Exception'], ['Interrupt', 'Exception'], ['SystemStackError', 'Exception'],
      ['StandardError', 'Exception'], ['ArgumentError', 'StandardError'], ['EncodingError', 'StandardError'], ['FiberError', 'StandardError'], ['IOError', 'StandardError'], ['EOFError', 'IOError'],
      ['IndexError', 'StandardError'], ['KeyError', 'IndexError'], ['StopIteration', 'IndexError'], ['LocalJumpError', 'StandardError'], ['NameError', 'StandardError'], ['NoMethodError', 'NameError'],
      ['RangeError', 'StandardError'], ['FloatDomainError', 'RangeError'], ['RegexpError', 'StandardError'], ['RuntimeError', 'StandardError'], ['FrozenError', 'RuntimeError'],
      ['SecurityError', 'Exception'], ['ThreadError', 'StandardError'], ['TypeError', 'StandardError'], ['ZeroDivisionError', 'StandardError']].forEach(function (p) { mk(p[0], p[1]); });
    C.Math.consts.PI = Math.PI; C.Math.consts.E = Math.E;
    C.Float.consts.INFINITY = Infinity; C.Float.consts.NAN = NaN; C.Float.consts.EPSILON = Number.EPSILON; C.Float.consts.MAX = Number.MAX_VALUE; C.Float.consts.MIN = 2.2250738585072014e-308;
    C.Integer.consts.MAX = BigInt(Number.MAX_SAFE_INTEGER);
    for (var k in C) C.Object.consts[k] = C[k];
    this.main = new RObj(C.Object);
    this.main.isMain = true;
    C.Object.consts.ARGV = [];
    C.Object.consts.RUBY_VERSION = '3.4.0';
    this.stdinObj = new RObj(C.IO); this.stdinObj.isStdin = true;
    this.stdoutObj = new RObj(C.IO); this.stdoutObj.isStdout = true;
    C.Object.consts.STDIN = this.stdinObj; C.Object.consts.STDOUT = this.stdoutObj;
    this.globals['$stdin'] = this.stdinObj; this.globals['$stdout'] = this.stdoutObj; this.globals['$PROGRAM_NAME'] = 'main.rb'; this.globals['$0'] = 'main.rb';
    this.globals['$,'] = null; this.globals['$/'] = '\n';
    void self;
  };
  IP.classOf = function (v) {
    var C = this.C;
    if (v === null || v === undefined) return C.NilClass;
    if (v === true) return C.TrueClass;
    if (v === false) return C.FalseClass;
    if (typeof v === 'bigint') return C.Integer;
    if (typeof v === 'number') return C.Float;
    if (typeof v === 'string') return C.String;
    if (v instanceof RSym) return C.Symbol;
    if (Array.isArray(v)) return C.Array;
    if (v instanceof RHash) return C.Hash;
    if (v instanceof RRange) return C.Range;
    if (v instanceof RProc) return C.Proc;
    if (v instanceof RClass) return v.isModule ? C.Module : C.Class;
    if (v instanceof REnum) return C.Enumerator;
    if (v instanceof RegExp) return C.Regexp;
    if (v instanceof RObj) return v.singleton || v.cls;
    return C.Object;
  };
  IP.realClass = function (v) { var c = this.classOf(v); while (c && c.isSingleton) c = c.superclass; return c; };
  IP.ancestors = function (cls) {
    var out = [];
    for (var c = cls; c; c = c.superclass) {
      if (!c.isSingleton) out.push(c);
      for (var i = c.includes.length - 1; i >= 0; i--) { var m = c.includes[i]; if (out.indexOf(m) < 0) { out.push(m); for (var j = m.includes.length - 1; j >= 0; j--) if (out.indexOf(m.includes[j]) < 0) out.push(m.includes[j]); } }
    }
    return out;
  };
  IP.findMethod = function (cls, name) {
    for (var c = cls; c; c = c.superclass) {
      if (c.methods[name]) return c.methods[name];
      for (var i = c.includes.length - 1; i >= 0; i--) {
        var m = c.includes[i];
        if (m.methods[name]) return m.methods[name];
        for (var j = m.includes.length - 1; j >= 0; j--) if (m.includes[j].methods[name]) return m.includes[j].methods[name];
      }
    }
    return null;
  };
  IP.findSMethod = function (cls, name) {
    for (var c = cls; c; c = c.superclass) {
      if (c.smethods[name]) return c.smethods[name];
      for (var i = c.extends.length - 1; i >= 0; i--) if (c.extends[i].methods[name]) return c.extends[i].methods[name];
    }
    return null;
  };
  IP.isA = function (v, cls) {
    if (cls === this.C.BasicObject || cls === this.C.Object || cls === this.C.Kernel) return true;
    var c = this.classOf(v);
    if (cls === this.C.Comparable && (isNum(v) || typeof v === 'string')) return true;
    return this.ancestors(c).indexOf(cls) >= 0 || (v instanceof RObj && v.singleton && v.singleton.includes.indexOf(cls) >= 0);
  };
  IP.subclassOf = function (c, target) { return this.ancestors(c).indexOf(target) >= 0; };

  /* Errors */
  IP.mkExc = function (clsName, msg) {
    var cls = typeof clsName === 'string' ? this.C[clsName] : clsName;
    var o = new RObj(cls); o.msg = msg; o.line = this.line;
    return o;
  };
  IP.err = function (clsName, msg) { return new RErr(this.mkExc(clsName, msg)); };
  IP.typeDesc = function (v) {
    if (v === null || v === undefined) return 'nil';
    if (v === true) return 'true';
    if (v === false) return 'false';
    if (v instanceof RClass) return (v.isModule ? 'module ' : 'class ') + v.name;
    if (v instanceof RObj && v.isMain) return 'main';
    return 'an instance of ' + this.realClass(v).name;
  };
  IP.noMethod = function (recv, name, priv) {
    if (priv) return this.err('NoMethodError', 'private method \'' + name + '\' called for ' + this.typeDesc(recv));
    var hint = '';
    if (recv === null || recv === undefined) hint = '';
    return this.err('NoMethodError', 'undefined method \'' + name + '\' for ' + this.typeDesc(recv) + hint);
  };

  /* Conversions */
  IP.str = function (v) { // to_s
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return fmtFloat(v);
    if (v === true) return 'true';
    if (v === false) return 'false';
    if (v instanceof RSym) return v.name;
    if (Array.isArray(v) || v instanceof RHash || v instanceof RRange) return this.inspect(v);
    if (v instanceof RClass) return v.name;
    if (v instanceof RObj) {
      var m = this.findMethod(this.classOf(v), 'to_s');
      if (m) return this.str(this.invoke(v, m, [], null));
      return this.defaultToS(v);
    }
    if (v instanceof RProc) return v.isLambda ? '#<Proc (lambda)>' : '#<Proc>';
    if (v instanceof REnum) return '#<Enumerator: ...>';
    if (v instanceof RegExp) return '(?-mix:' + v.source + ')';
    return String(v);
  };
  IP.inspect = function (v, seen) {
    if (v === null || v === undefined) return 'nil';
    if (typeof v === 'string') return inspectStr(v);
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return fmtFloat(v);
    if (v === true || v === false) return String(v);
    if (v instanceof RSym) return symInspect(v.name);
    seen = seen || [];
    if (seen.indexOf(v) >= 0) return Array.isArray(v) ? '[...]' : '{...}';
    var self = this;
    if (Array.isArray(v)) { seen.push(v); var r = '[' + v.map(function (x) { return self.inspect(x, seen); }).join(', ') + ']'; seen.pop(); return r; }
    if (v instanceof RHash) {
      if (!v.size) return '{}';
      seen.push(v);
      var s = '{' + v.pairs().map(function (p) {
        var k = p[0];
        if (k instanceof RSym) return (/^[A-Za-z_]\w*[?!]?$/.test(k.name) ? k.name : inspectStr(k.name)) + ': ' + self.inspect(p[1], seen);
        return self.inspect(k, seen) + ' => ' + self.inspect(p[1], seen);
      }).join(', ') + '}';
      seen.pop(); return s;
    }
    if (v instanceof RRange) return (v.b === null ? '' : this.inspect(v.b)) + (v.excl ? '...' : '..') + (v.e === null ? '' : this.inspect(v.e));
    if (v instanceof RClass) return v.name;
    if (v instanceof RObj) {
      var m = this.findMethod(this.classOf(v), 'inspect');
      if (m) return this.str(this.invoke(v, m, [], null));
      return this.defaultInspect(v, seen);
    }
    if (v instanceof RegExp) return '/' + v.source + '/' + v.flags.replace(/[gmu]/g, '');
    return this.str(v);
  };
  IP.defaultToS = function (v) {
    if (this.isA(v, this.C.Exception)) return v.msg === undefined || v.msg === null ? v.cls.name : this.str(v.msg);
    if (this.structFields(v.cls).length) return this.defaultInspect(v);
    if (v.isMain) return 'main';
    if (v.isStdin) return '#<IO:<STDIN>>';
    if (v.m) return v.m[0];
    if (v.setH || v.time) return this.inspect(v);
    return '#<' + this.realClass(v).name + '>';
  };
  IP.defaultInspect = function (v, seen) {
    var self = this;
    seen = seen || [];
    {
      if (v.setH || v.time || v.m) { var r0 = this.robjMethod(v, 'inspect', [], null, null); if (r0 !== NOTFOUND) return r0; if (v.m) return '#<MatchData ' + inspectStr(v.m[0]) + '>'; }
      if (this.isA(v, this.C.Exception)) return '#<' + v.cls.name + ': ' + this.str(v.msg === undefined || v.msg === null ? v.cls.name : v.msg) + '>';
      var sv = this.structFields(v.cls);
      if (sv.length) return '#<struct ' + this.realClass(v).name + ' ' + sv.map(function (f) { return f + '=' + self.inspect(v.iv.get('@' + f), seen); }).join(', ') + '>';
      if (v.isMain) return 'main';
      var cn = this.realClass(v).name;
      if (!v.iv.size) return '#<' + cn + '>';
      if (seen.indexOf(v) >= 0) return '#<' + cn + ' ...>';
      seen.push(v);
      var ivs = Array.from(v.iv.entries()).map(function (e) { return e[0] + '=' + self.inspect(e[1], seen); }).join(', ');
      seen.pop();
      return '#<' + cn + ' ' + ivs + '>';
    }
  };
  IP.truthy = function (v) { return v !== null && v !== false && v !== undefined; };
  IP.toInt = function (v, what) {
    if (typeof v === 'bigint') return v;
    if (typeof v === 'number') { if (!isFinite(v)) throw this.err('FloatDomainError', fmtFloat(v)); return BigInt(Math.trunc(v)); }
    if (v === null || v === undefined) throw this.err('TypeError', 'no implicit conversion from nil to integer');
    throw this.err('TypeError', 'no implicit conversion of ' + this.realClass(v).name + ' into Integer' + (what ? '' : ''));
  };
  IP.num = function (v) { if (typeof v === 'bigint') return Number(v); if (typeof v === 'number') return v; throw this.err('TypeError', (v === null ? 'nil' : this.realClass(v).name) + " can't be coerced into Float"); };
  IP.idx = function (v) { return Number(this.toInt(v)); };
  IP.strToI = function (s, base) {
    base = base || 10;
    var m = (base === 10 ? /^\s*[+-]?\d[\d_]*/ : base === 16 ? /^\s*[+-]?(0x)?[0-9a-fA-F_]+/ : base === 2 ? /^\s*[+-]?(0b)?[01_]+/ : base === 8 ? /^\s*[+-]?[0-7_]+/ : /^\s*[+-]?[0-9a-zA-Z]+/).exec(s);
    if (!m) return 0n;
    var t = m[0].trim().replace(/_/g, '');
    if (base === 10) return BigInt(t);
    var neg = t[0] === '-'; t = t.replace(/^[+-]/, '').replace(/^0[xb]/i, '');
    var r = 0n; for (var i = 0; i < t.length; i++) { var d = parseInt(t[i], base); if (isNaN(d)) break; r = r * BigInt(base) + BigInt(d); }
    return neg ? -r : r;
  };
  IP.strToF = function (s) { var m = /^\s*[+-]?(\d[\d_]*)?(\.\d+)?([eE][+-]?\d+)?/.exec(s); var t = m ? m[0].replace(/_/g, '') : ''; var f = parseFloat(t); return isNaN(f) ? 0 : f; };

  /* Equality & comparison */
  IP.eq = function (a, b) {
    if (a === b) return true;
    if (a === undefined) a = null; if (b === undefined) b = null;
    if (isNum(a) && isNum(b)) return typeof a === typeof b ? a === b : Number(a) === Number(b);
    if (typeof a === 'string' || typeof b === 'string') return a === b;
    if (Array.isArray(a) && Array.isArray(b)) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (!this.eq(a[i], b[i])) return false; return true; }
    if (a instanceof RHash && b instanceof RHash) { if (a.size !== b.size) return false; var self = this; return a.pairs().every(function (p) { return b.has(p[0]) && self.eq(p[1], b.get(p[0])); }); }
    if (a instanceof RRange && b instanceof RRange) return this.eq(a.b, b.b) && this.eq(a.e, b.e) && a.excl === b.excl;
    if (a instanceof RObj) {
      var m = this.findMethod(this.classOf(a), '==');
      if (m) return this.truthy(this.invoke(a, m, [b], null));
      var sf = this.structFields(a.cls), me = this;
      if (sf.length && b instanceof RObj && b.cls === a.cls) return sf.every(function (f) { return me.eq(a.iv.get('@' + f), b.iv.get('@' + f)); });
      if (this.findMethod(this.classOf(a), '<=>') && this.isA(a, this.C.Comparable)) { var c = this.invoke(a, this.findMethod(this.classOf(a), '<=>'), [b], null); return c !== null && Number(c) === 0; }
    }
    return false;
  };
  IP.cmp = function (a, b, quiet) {
    if (isNum(a) && isNum(b)) { if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0; var x = Number(a), y = Number(b); if (x !== x || y !== y) return null; return x < y ? -1 : x > y ? 1 : 0; }
    if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
    if (a instanceof RSym && b instanceof RSym) return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    if (Array.isArray(a) && Array.isArray(b)) {
      for (var i = 0; i < Math.min(a.length, b.length); i++) { var c = this.cmp(a[i], b[i], quiet); if (c === null) return null; if (c) return c; }
      return a.length - b.length < 0 ? -1 : a.length > b.length ? 1 : 0;
    }
    if (a instanceof RObj) {
      var m = this.findMethod(this.classOf(a), '<=>');
      if (m) { var r = this.invoke(a, m, [b], null); return r === null ? null : Number(r); }
    }
    if (a === true || a === false || a === null) return this.eq(a, b) ? 0 : null;
    return null;
  };
  IP.cmpOrFail = function (a, b) {
    var c = this.cmp(a, b);
    if (c === null) throw this.err('ArgumentError', 'comparison of ' + this.realClass(a).name + ' with ' + (b === null ? 'nil' : this.inspect(b).length < 20 ? this.inspect(b) : this.realClass(b).name) + ' failed');
    return c;
  };

  /* ---------- Calling ---------- */
  function Frame(self, cls, name, args, block, id) { this.self = self; this.cls = cls; this.name = name; this.args = args; this.block = block; this.id = id; this.defTarget = null; this.vis = 'public'; }
  IP.newFrame = function (self, cls, name, args, block) { return new Frame(self, cls, name, args, block, ++this.frameIds); };

  IP.invoke = function (recv, m, args, block, kw) {
    if (m.native) return m.native.call(this, recv, args, block, kw);
    if (m.attr) {
      if (m.attr === 'r') { var v = recv.iv.get('@' + m.attrName); return v === undefined ? null : v; }
      this.checkFrozen(recv); recv.iv.set('@' + m.attrName, args[0]); return args[0];
    }
    if (m.proc) { // define_method
      var fr = this.newFrame(recv, m.owner, m.name, args, block);
      return this.callBlock(m.proc, args, block, recv, fr, true);
    }
    this.tick();
    if (++this.depth > 3000) { this.depth = 0; throw this.err('SystemStackError', 'stack level too deep (a method probably calls itself forever)'); }
    var frame = this.newFrame(recv, m.owner, m.name, args, block);
    frame.params = m.params;
    var scope = new Scope(null);
    var savedLine = this.line;
    try {
      this.bindParams(m.params, args, kw, scope, frame, true, m.name);
      return this.evalNode(m.body, scope, frame);
    } catch (e) {
      if (e instanceof RetSig && e.frame === frame) return e.v;
      if (e instanceof RErr && e.obj && !e.obj.where) e.obj.where = m.name;
      throw e;
    } finally { this.depth--; if (!(this.depthErr)) this.line = savedLine; }
  };
  IP.arityDesc = function (params) {
    var req = 0, opt = 0, rest = false;
    params.forEach(function (p) { if (p.type === 'req' || p.type === 'destr') req++; else if (p.type === 'opt') opt++; else if (p.type === 'rest') rest = true; });
    return rest ? req + '+' : opt ? req + '..' + (req + opt) : String(req);
  };
  IP.bindParams = function (params, args, kw, scope, frame, strict, name) {
    var self = this;
    args = args.slice();
    var hasKw = params.some(function (p) { return p.type === 'key' || p.type === 'keyreq' || p.type === 'krest'; });
    if (!hasKw && kw && kw.size) { args.push(kw); kw = null; }
    if (hasKw && !kw && args.length && args[args.length - 1] instanceof RHash && args[args.length - 1].bareKw) { kw = args.pop(); }
    var req = params.filter(function (p) { return p.type === 'req' || p.type === 'destr'; }).length;
    var opt = params.filter(function (p) { return p.type === 'opt'; }).length;
    var rest = params.some(function (p) { return p.type === 'rest'; });
    if (strict && (args.length < req || (!rest && args.length > req + opt))) {
      throw this.err('ArgumentError', 'wrong number of arguments (given ' + args.length + ', expected ' + this.arityDesc(params) + ')');
    }
    var nOpt = Math.max(0, Math.min(opt, args.length - req));
    var nRest = Math.max(0, args.length - req - nOpt);
    var ai = 0;
    var reqAfterRest = 0, seenRest = false;
    params.forEach(function (p) { if (p.type === 'rest') seenRest = true; else if (seenRest && (p.type === 'req' || p.type === 'destr')) reqAfterRest++; });
    var usedOpt = 0;
    params.forEach(function (p) {
      switch (p.type) {
        case 'req': scope.declare(p.name, ai < args.length ? args[ai] : null); ai++; break;
        case 'destr': self.destructure(p.sub, ai < args.length ? args[ai] : null, scope); ai++; break;
        case 'opt':
          if (usedOpt < nOpt) { scope.declare(p.name, args[ai++]); usedOpt++; }
          else scope.declare(p.name, self.evalNode(p.def, scope, frame));
          break;
        case 'rest': {
          var cnt = strict ? nRest : Math.max(0, args.length - ai - reqAfterRest);
          var r = args.slice(ai, ai + cnt); ai += cnt;
          if (p.name) scope.declare(p.name, r);
          break;
        }
        case 'key': case 'keyreq': {
          var k = sym(p.name);
          if (kw && kw.has(k)) scope.declare(p.name, kw.get(k));
          else if (p.type === 'keyreq') throw self.err('ArgumentError', 'missing keyword: :' + p.name);
          else scope.declare(p.name, self.evalNode(p.def, scope, frame));
          break;
        }
        case 'krest': {
          var h = new RHash();
          if (kw) kw.pairs().forEach(function (pp) { var used = params.some(function (q) { return (q.type === 'key' || q.type === 'keyreq') && pp[0] instanceof RSym && q.name === pp[0].name; }); if (!used) h.set(pp[0], pp[1]); });
          if (p.name) scope.declare(p.name, h);
          break;
        }
        case 'block': scope.declare(p.name, frame.block || null); break;
      }
    });
    if (strict && kw && hasKw && !params.some(function (p) { return p.type === 'krest'; })) {
      kw.keys().forEach(function (k) { if (!params.some(function (q) { return (q.type === 'key' || q.type === 'keyreq') && k instanceof RSym && q.name === k.name; })) throw self.err('ArgumentError', 'unknown keyword: ' + self.inspect(k)); });
    }
  };
  IP.destructure = function (params, v, scope) {
    var arr = Array.isArray(v) ? v : [v];
    this.bindParams(params, arr, null, scope, null, false);
  };
  // Calls a block (proc). args: array of values.
  IP.callBlock = function (blk, args, blockArg, selfOverride, frameOverride, asMethod) {
    if (!blk) throw this.err('LocalJumpError', 'no block given (yield)');
    if (blk.native) return blk.native.call(this, args, blockArg);
    if (blk.method) return this.callMethod(blk.recv, blk.method, args, blockArg, true);
    this.tick();
    var fn = blk.fn, params = fn.params;
    var scope = new Scope(blk.scope);
    scope.blockTag = blk.tag || (blk.tag = {});
    var frame = frameOverride || blk.frame;
    if (selfOverride !== undefined && !frameOverride) { frame = Object.create(blk.frame); frame.self = selfOverride; }
    if (!blk.isLambda && !asMethod) {
      var simple = params.filter(function (p) { return p.type === 'req' || p.type === 'opt' || p.type === 'destr' || p.type === 'rest'; });
      if (args.length === 1 && Array.isArray(args[0]) && (simple.length > 1 || (simple.length === 1 && simple[0].type === 'rest' && false) || params.trailingComma)) args = args[0];
      this.bindParams(params, args, null, scope, frame, false);
    } else {
      var kw = null;
      if (args.length && args[args.length - 1] instanceof RHash && args[args.length - 1].bareKw && params.some(function (p) { return p.type === 'key' || p.type === 'keyreq'; })) { args = args.slice(); kw = args.pop(); }
      this.bindParams(params, args, kw, scope, frame, true, blk.isLambda ? 'lambda' : null);
    }
    if (blockArg !== undefined) scope.declare('__blockarg', blockArg);
    try { return this.evalNode(fn.body, scope, frame); }
    catch (e) {
      if (e instanceof NextSig) return e.v;
      if (blk.isLambda && e instanceof RetSig && (e.frame === frame || e.lambda === blk)) return e.v;
      if (blk.isLambda && e instanceof BreakSig && e.tag === blk.tag) return e.v;
      throw e;
    }
  };
  IP.yieldTo = function (blk, args) { return this.callBlock(blk, args); };
  IP.mkProc = function (fnNode, scope, frame, isLambda) { return new RProc({ fn: fnNode, scope: scope, frame: frame, isLambda: !!isLambda, tag: {} }); };
  IP.nativeProc = function (f, arity) { return new RProc({ native: function (args) { return f.apply(this, args); }, arity: arity === undefined ? -1 : arity }); };
  IP.symProc = function (s) {
    var name = s.name;
    return new RProc({ native: function (args) { if (!args.length) throw this.err('ArgumentError', 'no receiver given'); return this.callMethod(args[0], name, args.slice(1), null, true); }, arity: -2, symName: name });
  };
  IP.toProc = function (v) {
    if (v === null || v === undefined) return null;
    if (v instanceof RProc) return v;
    if (v instanceof RSym) return this.symProc(v);
    if (v instanceof RHash) { var h = v; return this.nativeProc(function (k) { return h.get(k) === undefined ? null : h.get(k); }); }
    if (v instanceof RObj) { var m = this.findMethod(this.classOf(v), 'to_proc'); if (m) return this.invoke(v, m, [], null); var c = this.findMethod(this.classOf(v), 'call'); if (c) { var o = v; return this.nativeProc(function () { return this.invoke(o, c, Array.prototype.slice.call(arguments), null); }); } }
    throw this.err('TypeError', 'wrong argument type ' + this.realClass(v).name + ' (expected Proc)');
  };

  IP.checkFrozen = function (v) { if (v && v.frozen) throw this.err('FrozenError', "can't modify frozen " + this.realClass(v).name + ': ' + this.inspect(v)); };

  // The main method dispatcher.
  IP.callMethod = function (recv, name, args, block, explicit, kw, frame) {
    var cls = this.classOf(recv);
    var m = recv instanceof RClass ? this.findSMethod(recv, name) : this.findMethod(cls, name);
    if (m) {
      if (explicit && m.vis === 'private' && !(name.endsWith('=') && explicit === 'self')) {
        if (explicit !== 'self') throw this.noMethod(recv, name, true);
      }
      if (explicit && m.vis === 'protected' && explicit !== 'self' && !(frame && frame.self instanceof RObj && this.isA(frame.self, m.owner))) throw this.err('NoMethodError', 'protected method \'' + name + '\' called for ' + this.typeDesc(recv));
      return this.invoke(recv, m, args, block, kw);
    }
    if (kw && kw.size) { args = args.concat([kw]); kw = null; }
    var r = this.native(recv, name, args, block, explicit, frame);
    if (r !== NOTFOUND) return r;
    var mm = recv instanceof RClass ? this.findSMethod(recv, 'method_missing') : this.findMethod(cls, 'method_missing');
    if (mm) return this.invoke(recv, mm, [sym(name)].concat(args), block);
    if (!explicit && args.length === 0 && !block && frame && frame.vcall) throw this.err('NameError', 'undefined local variable or method \'' + name + '\' for ' + this.typeDesc(recv));
    throw this.noMethod(recv, name);
  };
  var NOTFOUND = { notfound: true };

  /* ---------- Evaluation ---------- */
  IP.evalNode = function (n, scope, frame) {
    if (!n) return null;
    switch (n.t) {
      case 'seq': { var v = null; for (var i = 0; i < n.list.length; i++) { var s = n.list[i]; if (s.line) this.line = s.line; v = this.evalNode(s, scope, frame); } return v; }
      case 'paren': return this.evalNode(n.e, scope, frame);
      case 'int': return n.v;
      case 'float': return n.v;
      case 'str': return n.v;
      case 'dstr': { var out = ''; for (var j = 0; j < n.parts.length; j++) out += this.str(this.evalNode(n.parts[j], scope, frame)); return out; }
      case 'evstr': return this.evalNode(n.e, scope, frame);
      case 'sym': return sym(n.v);
      case 'dsym': { var o2 = ''; for (var j2 = 0; j2 < n.parts.length; j2++) o2 += this.str(this.evalNode(n.parts[j2], scope, frame)); return sym(o2); }
      case 'regex': {
        var src = ''; for (var j3 = 0; j3 < n.parts.length; j3++) { var pp = n.parts[j3]; src += pp.t === 'str' ? pp.v : this.str(this.evalNode(pp, scope, frame)); }
        return this.mkRegex(src, n.flags);
      }
      case 'nil': return null;
      case 'true': return true;
      case 'false': return false;
      case 'self': return frame.self;
      case 'curmeth': return frame.name ? sym(frame.name) : null;
      case 'array': {
        var arr = [];
        for (var k = 0; k < n.items.length; k++) {
          var it = n.items[k];
          if (it.t === 'splat') { var sv = this.evalNode(it.e, scope, frame); arr.push.apply(arr, this.splatList(sv)); }
          else arr.push(this.evalNode(it, scope, frame));
        }
        return arr;
      }
      case 'hash': {
        var h = new RHash();
        for (var q = 0; q < n.pairs.length; q++) {
          var pr = n.pairs[q];
          if (pr.dsplat) { var dh = this.evalNode(pr.dsplat, scope, frame); if (dh instanceof RHash) dh.pairs().forEach(function (e) { h.set(e[0], e[1]); }); continue; }
          var key = this.evalNode(pr.k, scope, frame);
          var val = pr.v.t === 'lvar' && pr.v.short && !scope.lookup(pr.v.name) ? this.callFn(frame.self, pr.v.name, [], null, frame, n.line, false, true) : this.evalNode(pr.v, scope, frame);
          h.set(key, val);
        }
        if (n.bare) h.bareKw = true;
        return h;
      }
      case 'range': return new RRange(this.evalNode(n.b, scope, frame), n.e ? this.evalNode(n.e, scope, frame) : null, n.excl);
      case 'lvar': {
        var sc = scope.lookup(n.name);
        if (sc) return sc.vars.get(n.name);
        if (n.short) return this.callFn(frame.self, n.name, [], null, frame, n.line, false, true);
        return null;
      }
      case 'ivar': { var obj = frame.self; var iv = obj && obj.iv ? obj.iv.get(n.name) : undefined; return iv === undefined ? null : iv; }
      case 'cvar': {
        var cc = this.cvarOwner(frame, n.name);
        if (!cc) throw this.err('NameError', 'uninitialized class variable ' + n.name + ' in ' + (this.frameClass(frame) || this.C.Object).name);
        return cc.cvars[n.name];
      }
      case 'gvar': return n.name in this.globals ? this.globals[n.name] : null;
      case 'const': return this.lookupConst(n.name, frame, n.line);
      case 'colon2': {
        var base = this.evalNode(n.base, scope, frame);
        if (!(base instanceof RClass)) throw this.err('TypeError', this.inspect(base) + ' is not a class/module');
        for (var cl = base; cl; cl = cl.superclass) if (n.name in cl.consts) return cl.consts[n.name];
        throw this.err('NameError', 'uninitialized constant ' + base.name + '::' + n.name);
      }
      case 'lasgn': { var lv = this.evalNode(n.v, scope, frame); scope.set(n.name, lv); return lv; }
      case 'iasgn': { var iv2 = this.evalNode(n.v, scope, frame); this.checkFrozen(frame.self); if (frame.self && frame.self.iv) frame.self.iv.set(n.name, iv2); return iv2; }
      case 'cvasgn': {
        var cv = this.evalNode(n.v, scope, frame);
        var owner = this.cvarOwner(frame, n.name) || this.frameClass(frame) || this.C.Object;
        owner.cvars[n.name] = cv; return cv;
      }
      case 'gasgn': { var gv = this.evalNode(n.v, scope, frame); this.globals[n.name] = gv; return gv; }
      case 'cdecl': {
        var cval = this.evalNode(n.v, scope, frame);
        var target = n.base ? this.evalNode(n.base, scope, frame) : (frame.defTarget || this.C.Object);
        target.consts[n.name] = cval;
        if (cval instanceof RClass && (cval.name === null || cval.anon)) { cval.name = (target === this.C.Object ? '' : target.name + '::') + n.name; cval.anon = false; }
        return cval;
      }
      case 'attrasgn': {
        var recv = this.evalNode(n.recv, scope, frame);
        if (n.safe && recv === null) return null;
        var av = this.evalNode(n.v, scope, frame);
        this.callMethod(recv, n.name + '=', [av], null, n.recv.t === 'self' ? 'self' : true, null, frame);
        return av;
      }
      case 'idxasgn': {
        var ir = this.evalNode(n.recv, scope, frame);
        var ia = this.evalArgs(n.args, scope, frame).args;
        var ivv = this.evalNode(n.v, scope, frame);
        this.callMethod(ir, '[]=', ia.concat([ivv]), null, true, null, frame);
        return ivv;
      }
      case 'index': {
        var xr = this.evalNode(n.recv, scope, frame);
        var xa = this.evalArgs(n.args, scope, frame);
        this.line = n.line || this.line;
        return this.callMethod(xr, '[]', xa.args, null, true, xa.kw, frame);
      }
      case 'masgn': {
        var mv = this.evalNode(n.v, scope, frame);
        var list = n.multi ? mv : (Array.isArray(mv) ? mv : (mv instanceof RObj && this.findMethod(this.classOf(mv), 'to_ary') ? this.callMethod(mv, 'to_ary', [], null, true) : [mv]));
        this.massign(n.targets, list, scope, frame);
        return mv;
      }
      case 'opasgn': return this.opAssign(n, scope, frame);
      case 'and': { var a = this.evalNode(n.l, scope, frame); return this.truthy(a) ? this.evalNode(n.r, scope, frame) : a; }
      case 'or': { var b = this.evalNode(n.l, scope, frame); return this.truthy(b) ? b : this.evalNode(n.r, scope, frame); }
      case 'not': {
        var nv = this.evalNode(n.e, scope, frame);
        if (nv instanceof RObj) { var nm = this.findMethod(this.classOf(nv), '!'); if (nm) return this.invoke(nv, nm, [], null); }
        return !this.truthy(nv);
      }
      case 'defined': return this.definedQ(n.e, scope, frame);
      case 'op': return this.evalOp(n, scope, frame);
      case 'if': return this.truthy(this.evalNode(n.c, scope, frame)) ? this.evalNode(n.a, scope, frame) : this.evalNode(n.b, scope, frame);
      case 'while': {
        var tag = n;
        if (n.doWhile) {
          do { this.tick(); try { this.evalNode(n.body, scope, frame); } catch (e) { if (e instanceof BreakSig && (e.tag === tag || e.tag === 'loop')) return e.v; if (e instanceof NextSig) continue; throw e; } } while (this.truthy(this.evalNode(n.c, scope, frame)));
          return null;
        }
        while (this.truthy(this.evalNode(n.c, scope, frame))) {
          this.tick();
          try { this.evalNode(n.body, scope, frame); }
          catch (e) {
            if (e instanceof BreakSig && (e.tag === 'loop')) return e.v;
            if (e instanceof NextSig) continue;
            throw e;
          }
        }
        return null;
      }
      case 'for': {
        var iter = this.evalNode(n.iter, scope, frame), self = this;
        var items = this.toA(iter);
        for (var fi = 0; fi < items.length; fi++) {
          this.tick();
          var x = items[fi];
          if (n.vars.length === 1) scope.set(n.vars[0], x);
          else { var xs = Array.isArray(x) ? x : [x]; n.vars.forEach(function (vn, vi) { scope.set(vn, xs[vi] === undefined ? null : xs[vi]); }); }
          try { this.evalNode(n.body, scope, frame); }
          catch (e) { if (e instanceof BreakSig && e.tag === 'loop') return e.v; if (e instanceof NextSig) continue; throw e; }
        }
        void self;
        return iter;
      }
      case 'case': return this.evalCase(n, scope, frame);
      case 'begin': return this.evalBegin(n, scope, frame);
      case 'def': return this.evalDef(n, scope, frame);
      case 'class': return this.evalClass(n, scope, frame);
      case 'sclass': {
        var so = this.evalNode(n.obj, scope, frame);
        var fr = this.newFrame(so, so, null, [], null); fr.defTarget = so; fr.singletonDefs = true;
        this.evalNode(n.body, new Scope(null), fr);
        return null;
      }
      case 'module': return this.evalModule(n, scope, frame);
      case 'return': { var rv = n.v ? this.evalNode(n.v, scope, frame) : null; var rs = new RetSig(frame, rv); throw rs; }
      case 'break': {
        var btag = 'loop';
        if (!n.inLoop) for (var bs = scope; bs; bs = bs.parent) if (bs.blockTag) { btag = bs.blockTag; break; }
        throw new BreakSig(btag, n.v ? this.evalNode(n.v, scope, frame) : null);
      }
      case 'next': throw new NextSig(n.v ? this.evalNode(n.v, scope, frame) : null);
      case 'redo': throw this.err('NotImplementedError', 'redo isn\'t supported in this learning version');
      case 'retry': throw new RetrySig();
      case 'yield': {
        var ya = this.evalArgs(n.args, scope, frame);
        if (!frame.block) throw this.err('LocalJumpError', 'no block given (yield)');
        if (ya.kw) ya.args.push(ya.kw);
        return this.callBlock(frame.block, ya.args);
      }
      case 'super': return this.evalSuper(n, scope, frame);
      case 'call': return this.evalCall(n, scope, frame);
      case 'lambda': return this.mkProc(n.fn, scope, frame, true);
      case 'blockfn': return this.mkProc(n, scope, frame, false);
      case 'splat': return this.splatList(this.evalNode(n.e, scope, frame));
      case 'blockpass': return this.toProc(this.evalNode(n.e, scope, frame));
      case 'alias': {
        var tc = frame.defTarget || this.C.Object, fm = this.findMethod(tc, n.from);
        if (fm) tc.methods[n.to] = fm; else { var fromN = n.from, me = this; tc.methods[n.to] = { name: n.to, owner: tc, native: function (r, a, b) { return me.callMethod(r, fromN, a, b, false); } }; }
        return null;
      }
    }
    throw new PErr('internal: cannot evaluate ' + n.t, n.line || this.line);
  };
  IP.frameClass = function (frame) {
    if (frame.defTarget) return frame.defTarget;
    if (frame.cls && !frame.cls.isSingleton) return frame.cls;
    var s = frame.self;
    if (s instanceof RClass) return s;
    return this.realClass(s);
  };
  IP.cvarOwner = function (frame, name) {
    var c = this.frameClass(frame);
    for (var k = c; k; k = k.superclass) if (name in k.cvars) return k;
    return null;
  };
  IP.lookupConst = function (name, frame, line) {
    var lex = frame.lexical || [];
    for (var i = lex.length - 1; i >= 0; i--) if (name in lex[i].consts) return lex[i].consts[name];
    for (var c = this.frameClass(frame); c; c = c.superclass) {
      if (name in c.consts) return c.consts[name];
      for (var j = 0; j < c.includes.length; j++) if (name in c.includes[j].consts) return c.includes[j].consts[name];
    }
    if (name in this.C.Object.consts) return this.C.Object.consts[name];
    throw this.err('NameError', 'uninitialized constant ' + name);
  };
  IP.splatList = function (v) {
    if (Array.isArray(v)) return v.slice();
    if (v === null || v === undefined) return [];
    if (v instanceof RHash) return v.pairs();
    if (v instanceof RRange || v instanceof REnum) return this.toA(v);
    return [v];
  };
  IP.massign = function (targets, list, scope, frame) {
    var restIdx = -1;
    targets.forEach(function (t, i) { if (t.splat) restIdx = i; });
    var self = this;
    targets.forEach(function (t, i) {
      var v;
      if (restIdx < 0 || i < restIdx) v = list[i];
      else if (i === restIdx) v = list.slice(restIdx, list.length - (targets.length - restIdx - 1));
      else v = list[list.length - (targets.length - i)];
      if (v === undefined) v = null;
      self.assignTo(t.node, v, scope, frame);
    });
  };
  IP.assignTo = function (node, v, scope, frame) {
    switch (node.t) {
      case 'lvar': scope.set(node.name, v); return;
      case 'ivar': frame.self.iv.set(node.name, v); return;
      case 'gvar': this.globals[node.name] = v; return;
      case 'cvar': (this.cvarOwner(frame, node.name) || this.frameClass(frame)).cvars[node.name] = v; return;
      case 'const': (frame.defTarget || this.C.Object).consts[node.name] = v; return;
      case 'index': { var r = this.evalNode(node.recv, scope, frame); var a = this.evalArgs(node.args, scope, frame).args; this.callMethod(r, '[]=', a.concat([v]), null, true); return; }
      case 'call': { if (!node.recv) { scope.set(node.name, v); return; } var r2 = this.evalNode(node.recv, scope, frame); this.callMethod(r2, node.name + '=', [v], null, node.recv.t === 'self' ? 'self' : true); return; }
    }
    throw this.err('SyntaxError', 'can\'t assign');
  };
  IP.opAssign = function (n, scope, frame) {
    var t = n.target, self = this, recv, args, get, set;
    switch (t.t) {
      case 'lvar': get = function () { var s = scope.lookup(t.name); return s ? s.vars.get(t.name) : null; }; set = function (v) { scope.set(t.name, v); }; break;
      case 'ivar': get = function () { var x = frame.self.iv.get(t.name); return x === undefined ? null : x; }; set = function (v) { frame.self.iv.set(t.name, v); }; break;
      case 'gvar': get = function () { return t.name in self.globals ? self.globals[t.name] : null; }; set = function (v) { self.globals[t.name] = v; }; break;
      case 'cvar': get = function () { var o = self.cvarOwner(frame, t.name); return o ? o.cvars[t.name] : null; }; set = function (v) { (self.cvarOwner(frame, t.name) || self.frameClass(frame)).cvars[t.name] = v; }; break;
      case 'const': get = function () { try { return self.lookupConst(t.name, frame); } catch (e) { return null; } }; set = function (v) { (frame.defTarget || self.C.Object).consts[t.name] = v; }; break;
      case 'index':
        recv = this.evalNode(t.recv, scope, frame); args = this.evalArgs(t.args, scope, frame).args;
        get = function () { return self.callMethod(recv, '[]', args, null, true); };
        set = function (v) { self.callMethod(recv, '[]=', args.concat([v]), null, true); };
        break;
      case 'call':
        recv = this.evalNode(t.recv, scope, frame);
        var ex = t.recv.t === 'self' ? 'self' : true;
        get = function () { return self.callMethod(recv, t.name, [], null, ex, null, frame); };
        set = function (v) { self.callMethod(recv, t.name + '=', [v], null, ex, null, frame); };
        break;
      default: throw this.err('SyntaxError', 'can\'t assign');
    }
    var cur = get();
    if (n.op === '||') { if (this.truthy(cur)) return cur; var v1 = this.evalNode(n.v, scope, frame); set(v1); return v1; }
    if (n.op === '&&') { if (!this.truthy(cur)) return cur; var v2 = this.evalNode(n.v, scope, frame); set(v2); return v2; }
    var res = this.binop(n.op, cur, this.evalNode(n.v, scope, frame), n.line, frame);
    set(res);
    return res;
  };
  IP.definedQ = function (e, scope, frame) {
    switch (e.t) {
      case 'lvar': return scope.lookup(e.name) ? 'local-variable' : null;
      case 'ivar': return frame.self && frame.self.iv && frame.self.iv.has(e.name) ? 'instance-variable' : null;
      case 'gvar': return e.name in this.globals ? 'global-variable' : null;
      case 'const': try { this.lookupConst(e.name, frame); return 'constant'; } catch (x) { return null; }
      case 'call': if (!e.recv) { if (scope.lookup(e.name)) return 'local-variable'; return this.findMethod(this.classOf(frame.self), e.name) || KERNEL[e.name] ? 'method' : null; }
        try { var r = this.evalNode(e.recv, scope, frame); return this.respondTo(r, e.name) ? 'method' : null; } catch (x) { return null; }
      case 'yield': return frame.block ? 'yield' : null;
      case 'self': return 'self'; case 'nil': return 'expression'; case 'true': return 'expression';
    }
    return 'expression';
  };
  IP.evalArgs = function (list, scope, frame) {
    var args = [], kw = null;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.t === 'splat') { args.push.apply(args, this.splatList(this.evalNode(a.e, scope, frame))); continue; }
      if (a.t === 'hash' && a.bare) { kw = this.evalNode(a, scope, frame); continue; }
      args.push(this.evalNode(a, scope, frame));
    }
    return { args: args, kw: kw };
  };
  IP.evalCall = function (n, scope, frame) {
    var self = this;
    this.line = n.line || this.line;
    // local variable shadowing a no-arg call
    if (!n.recv && !n.args.length && !n.block && !n.blockArg && !n.paren) {
      var ls = scope.lookup(n.name);
      if (ls) return ls.vars.get(n.name);
    }
    var recv, explicit = false;
    if (n.recv) {
      recv = this.evalNode(n.recv, scope, frame);
      explicit = n.recv.t === 'self' ? 'self' : true;
      if (n.safe && (recv === null || recv === undefined)) return null;
    } else recv = frame.self;
    var ea = this.evalArgs(n.args, scope, frame);
    var blk = null;
    if (n.block) { blk = this.mkProc(n.block, scope, frame, false); }
    else if (n.blockArg) blk = this.toProc(this.evalNode(n.blockArg, scope, frame));
    this.line = n.line || this.line;
    try {
      return this.callFn(recv, n.name, ea.args, blk, frame, n.line, explicit, n.vcall, ea.kw);
    } catch (e) {
      if (e instanceof BreakSig && blk && e.tag === blk.tag) return e.v;
      throw e;
    }
  };
  IP.callFn = function (recv, name, args, blk, frame, line, explicit, vcall, kw) {
    if (!explicit) {
      // a method defined by the user wins; then Kernel functions
      var cls = this.classOf(recv);
      var m = recv instanceof RClass ? (this.findSMethod(recv, name) || this.findMethod(this.C.Object, name)) : this.findMethod(cls, name);
      if (m) return this.invoke(recv, m, args, blk, kw);
      if (KERNEL[name]) { if (kw && kw.size) args = args.concat([kw]); return KERNEL[name].call(this, args, blk, frame, recv); }
      var f2 = frame; if (vcall) { f2 = Object.create(frame); f2.vcall = true; }
      return this.callMethod(recv, name, args, blk, false, kw, f2);
    }
    if ((name === 'puts' || name === 'print' || name === 'gets' || name === 'p' || name === 'readline' || name === 'readlines' || name === 'write' || name === 'printf') && recv instanceof RObj && (recv.isStdin || recv.isStdout)) return KERNEL[name].call(this, args, blk, frame, recv);
    if (name === 'new' && recv instanceof RClass) return this.newObject(recv, args, blk, kw);
    return this.callMethod(recv, name, args, blk, explicit, kw, frame);
  };
  IP.newObject = function (cls, args, blk, kw) {
    var sm = this.findSMethod(cls, 'new');
    if (sm) return this.invoke(cls, sm, args, blk, kw);
    if (cls.isModule) throw this.noMethod(cls, 'new');
    var C = this.C;
    if (cls === C.Hash) { var h = new RHash(); if (args.length) h.def = args[0]; if (blk) h.defProc = blk; return h; }
    if (cls === C.Array) { var n = args.length ? this.idx(args[0]) : 0, out = []; for (var i = 0; i < n; i++) out.push(blk ? this.callBlock(blk, [BigInt(i)]) : args.length > 1 ? args[1] : null); return out; }
    if (cls === C.String) return args.length ? this.str(args[0]) : '';
    if (cls === C.Object && !this.findMethod(cls, 'initialize')) return new RObj(C.Object);
    if (cls === C.Proc) return blk;
    if (cls === C.Struct) return this.makeStruct(args, blk, kw);
    if (cls === C.Set) { var s = new RObj(C.Set); s.setH = new RHash(); var self = this; if (args.length) this.toA(args[0]).forEach(function (x) { s.setH.set(x, true); }); void self; return s; }
    if (cls === C.Range) return new RRange(args[0], args[1], this.truthy(args[2]));
    if (cls === C.Integer || cls === C.Float || cls === C.Symbol || cls === C.NilClass) throw this.noMethod(cls, 'new');
    if (cls === C.Time) { var t = new RObj(C.Time); t.time = new Date(); return t; }
    if (cls === C.Random) { var r = new RObj(C.Random); return r; }
    if (cls === C.Class) { var nc = new RClass(null, args[0] || C.Object); nc.anon = true; if (blk) { var fr = this.newFrame(nc, nc, null, [], null); fr.defTarget = nc; this.callBlock(blk, [nc], undefined, nc, fr); } return nc; }
    var o = new RObj(cls);
    if (this.subclassOf(cls, C.Exception)) { o.msg = null; o.line = this.line; }
    var init = this.findMethod(cls, 'initialize');
    if (init) this.invoke(o, init, args, blk, kw);
    else if (this.subclassOf(cls, C.Exception)) { if (args.length > 1) throw this.err('ArgumentError', 'wrong number of arguments (given ' + args.length + ', expected 0..1)'); o.msg = args.length ? args[0] : null; }
    else if (cls.structFields) {
      var fields = cls.structFields, self2 = this;
      if (args.length > fields.length) throw this.err('ArgumentError', 'struct size differs');
      if (kw && cls.kwInit !== false && !args.length) fields.forEach(function (f) { o.iv.set('@' + f, kw.has(sym(f)) ? kw.get(sym(f)) : null); });
      else fields.forEach(function (f, i) { o.iv.set('@' + f, args[i] === undefined ? null : args[i]); });
      void self2;
    }
    else if (args.length || (kw && kw.size)) throw this.err('ArgumentError', 'wrong number of arguments (given ' + (args.length + (kw && kw.size ? 1 : 0)) + ', expected 0)');
    return o;
  };
  IP.structFields = function (cls) { for (var c = cls; c; c = c.superclass) if (c.structFields) return c.structFields; return []; };
  IP.makeStruct = function (args, blk, kw) {
    var self = this, C = this.C;
    var nc = new RClass(null, C.Struct); nc.anon = true;
    var fields = args.filter(function (a) { return a instanceof RSym; }).map(function (a) { return a.name; });
    nc.structFields = fields;
    fields.forEach(function (f) {
      nc.methods[f] = { name: f, owner: nc, attr: 'r', attrName: f };
      nc.methods[f + '='] = { name: f + '=', owner: nc, attr: 'w', attrName: f };
    });
    nc.methods.to_a = { name: 'to_a', owner: nc, native: function (r) { return fields.map(function (f) { return r.iv.get('@' + f); }); } };
    nc.methods.to_h = { name: 'to_h', owner: nc, native: function (r) { return hashOf(fields.map(function (f) { return [sym(f), r.iv.get('@' + f)]; })); } };
    nc.methods.members = { name: 'members', owner: nc, native: function () { return fields.map(sym); } };
    nc.methods.each = { name: 'each', owner: nc, native: function (r, a, b) { fields.forEach(function (f) { self.callBlock(b, [r.iv.get('@' + f)]); }); return r; } };
    nc.methods['[]'] = { name: '[]', owner: nc, native: function (r, a) { var k = a[0]; var f = k instanceof RSym ? k.name : typeof k === 'string' ? k : fields[self.idx(k)]; return r.iv.get('@' + f); } };
    nc.methods['[]='] = { name: '[]=', owner: nc, native: function (r, a) { var k = a[0]; var f = k instanceof RSym ? k.name : typeof k === 'string' ? k : fields[self.idx(k)]; r.iv.set('@' + f, a[1]); return a[1]; } };
    var proto = RObj.prototype;
    void proto;
    if (blk) { var fr = this.newFrame(nc, nc, null, [], null); fr.defTarget = nc; this.callBlock(blk, [], undefined, nc, fr); }
    void kw;
    return nc;
  };

  IP.evalSuper = function (n, scope, frame) {
    var mname = frame.name, owner = frame.cls;
    if (!mname || !owner) throw this.err('RuntimeError', 'super called outside of method');
    var args, kw = null, blk = frame.block;
    if (n.args === null) {
      if (frame.params) {
        args = [];
        frame.params.forEach(function (p) {
          var v = scope.get(p.name); if (v === undefined) v = null;
          if (p.type === 'req' || p.type === 'opt') args.push(v);
          else if (p.type === 'rest' && Array.isArray(v)) args.push.apply(args, v);
          else if (p.type === 'key' || p.type === 'keyreq') { kw = kw || new RHash(); kw.set(sym(p.name), v); }
        });
      } else args = frame.args.slice();
    }
    else { var ea = this.evalArgs(n.args, scope, frame); args = ea.args; kw = ea.kw; }
    if (n.block) blk = this.mkProc(n.block, scope, frame, false);
    else if (n.blockArg) blk = this.toProc(this.evalNode(n.blockArg, scope, frame));
    var self = frame.self;
    var isSingleton = self instanceof RClass && frame.singletonCall;
    // find next method after owner in ancestors
    var anc = isSingleton ? null : this.ancestors(this.classOf(self));
    var m = null;
    if (anc) {
      var idx = anc.indexOf(owner);
      for (var i = idx + 1; i < anc.length; i++) if (anc[i].methods[mname]) { m = anc[i].methods[mname]; break; }
    } else {
      for (var c = owner.superclass; c; c = c.superclass) if (c.smethods[mname]) { m = c.smethods[mname]; break; }
    }
    if (m) return this.invoke(self, m, args, blk, kw);
    if (mname === 'initialize') {
      if (self instanceof RObj && this.isA(self, this.C.Exception)) { self.msg = args.length ? args[0] : null; return null; }
      if (self instanceof RObj && self.cls.structFields) { var f = this.structFields(self.cls); f.forEach(function (fn, k) { self.iv.set('@' + fn, args[k] === undefined ? null : args[k]); }); return null; }
      return null;
    }
    if (mname === 'to_s') return this.defaultToS(self);
    if (mname === 'inspect') return this.defaultInspect(self);
    if (mname === 'message' || mname === '==' || mname === 'respond_to_missing?' || mname === 'method_missing') {
      var r = this.native(self, mname, args, blk, true, frame);
      if (r !== NOTFOUND) return r;
    }
    if (mname === 'method_missing') throw this.noMethod(self, args[0] instanceof RSym ? args[0].name : '?');
    throw this.err('NoMethodError', 'super: no superclass method \'' + mname + '\' for ' + this.typeDesc(self));
  };
  IP.evalDef = function (n, scope, frame) {
    var target, m = { name: n.name, params: n.params, body: n.body, line: n.line };
    if (n.singleton || frame.singletonDefs) {
      var obj = n.singleton ? this.evalNode(n.singleton, scope, frame) : frame.self;
      if (obj instanceof RClass) { m.owner = obj; m.vis = 'public'; obj.smethods[n.name] = m; return sym(n.name); }
      if (!obj.singleton) { obj.singleton = new RClass('#<Class:' + this.realClass(obj).name + '>', obj.cls); obj.singleton.isSingleton = true; }
      m.owner = obj.singleton; obj.singleton.methods[n.name] = m; return sym(n.name);
    }
    target = frame.defTarget || (frame.self instanceof RObj && frame.self.isMain ? this.C.Object : this.frameClass(frame));
    m.owner = target;
    m.vis = frame.defTarget ? (frame.moduleFunction ? 'public' : (frame.vis || 'public')) : 'public';
    if (n.name === 'initialize' || n.name === 'initialize_copy' || n.name === 'respond_to_missing?') m.vis = 'private';
    target.methods[n.name] = m;
    if (frame.moduleFunction) target.smethods[n.name] = m;
    return sym(n.name);
  };
  IP.resolvePath = function (path, scope, frame) {
    if (path.t === 'const') return { base: frame.defTarget || this.C.Object, name: path.name };
    if (path.t === 'colon2') return { base: this.evalNode(path.base, scope, frame), name: path.name };
    throw this.err('TypeError', 'bad class name');
  };
  IP.evalClass = function (n, scope, frame) {
    var p = this.resolvePath(n.path, scope, frame);
    var sup = n.sup ? this.evalNode(n.sup, scope, frame) : null;
    if (n.sup && !(sup instanceof RClass)) throw this.err('TypeError', 'superclass must be a Class (' + this.inspect(sup) + ' given)');
    var cls = p.base.consts[p.name];
    if (cls === undefined && p.base === this.C.Object && this.C[p.name]) cls = this.C[p.name];
    if (cls !== undefined) {
      if (!(cls instanceof RClass) || cls.isModule) throw this.err('TypeError', p.name + ' is not a class');
      if (sup && cls.superclass !== sup) throw this.err('TypeError', 'superclass mismatch for class ' + p.name);
    } else {
      cls = new RClass((p.base === this.C.Object ? '' : p.base.name + '::') + p.name, sup || this.C.Object);
      p.base.consts[p.name] = cls;
      if (sup) { var inh = this.findSMethod(sup, 'inherited'); if (inh) this.invoke(sup, inh, [cls], null); }
    }
    return this.classBody(cls, n.body, frame);
  };
  IP.evalModule = function (n, scope, frame) {
    var p = this.resolvePath(n.path, scope, frame);
    var mod = p.base.consts[p.name];
    if (mod === undefined) { mod = new RClass((p.base === this.C.Object ? '' : p.base.name + '::') + p.name, null, true); p.base.consts[p.name] = mod; }
    return this.classBody(mod, n.body, frame);
  };
  IP.classBody = function (cls, body, frame) {
    var fr = this.newFrame(cls, cls, null, [], null);
    fr.defTarget = cls; fr.vis = 'public';
    fr.lexical = (frame.lexical || []).concat([cls]);
    return this.evalNode(body, new Scope(null), fr);
  };
  IP.evalBegin = function (n, scope, frame) {
    for (;;) {
      try {
        var v;
        try {
          v = this.evalNode(n.body, scope, frame);
          if (n.els) v = this.evalNode(n.els, scope, frame);
          return v;
        } catch (e) {
          var exc = this.asRubyErr(e);
          if (!exc || !n.rescues.length) throw e;
          for (var i = 0; i < n.rescues.length; i++) {
            var r = n.rescues[i], classes = r.classes.length ? [] : [this.C.StandardError];
            for (var k = 0; k < r.classes.length; k++) { var cv = this.evalNode(r.classes[k], scope, frame); if (Array.isArray(cv)) classes.push.apply(classes, cv); else classes.push(cv); }
            var self = this;
            if (classes.some(function (c) { return c instanceof RClass && self.isA(exc, c); })) {
              if (r.v) scope.set(r.v, exc);
              var saved = this.globals['$!']; this.globals['$!'] = exc;
              try { return this.evalNode(r.body, scope, frame); } finally { this.globals['$!'] = saved; }
            }
          }
          throw e;
        }
      } catch (e2) {
        if (e2 instanceof RetrySig) continue;
        throw e2;
      } finally {
        if (n.ens) this.evalNode(n.ens, scope, frame);
      }
    }
  };
  IP.asRubyErr = function (e) {
    if (e instanceof RErr) return e.obj;
    if (e instanceof Timeout || e instanceof BreakSig || e instanceof NextSig || e instanceof RetSig || e instanceof RetrySig || e instanceof ThrowSig || e instanceof ExitSig) return null;
    if (e instanceof RangeError) { var o = this.mkExc('SystemStackError', 'stack level too deep'); e.rubyObj = o; return null; }
    return null;
  };
  IP.evalCase = function (n, scope, frame) {
    var hasSubj = n.subj !== null, v = hasSubj ? this.evalNode(n.subj, scope, frame) : null;
    for (var i = 0; i < n.whens.length; i++) {
      var w = n.whens[i];
      for (var j = 0; j < w.conds.length; j++) {
        var c = w.conds[j], ok;
        if (n.isIn) ok = this.matchPattern(c, v, scope, frame) && (!w.guard || this.truthy(this.evalNode(w.guard, scope, frame)));
        else if (c.t === 'splat') { var self = this; ok = this.splatList(this.evalNode(c.e, scope, frame)).some(function (x) { return hasSubj ? self.caseEq(x, v) : self.truthy(x); }); }
        else { var cv = this.evalNode(c, scope, frame); ok = hasSubj ? this.caseEq(cv, v) : this.truthy(cv); }
        if (ok) return this.evalNode(w.body, scope, frame);
      }
    }
    if (n.els) return this.evalNode(n.els, scope, frame);
    if (n.isIn) throw this.err('NoMatchingPatternError', this.inspect(v));
    return null;
  };
  IP.matchPattern = function (p, v, scope, frame) {
    var self = this;
    switch (p.t) {
      case 'pvar': if (p.name === '_') return true; scope.set(p.name, v); return true;
      case 'pval': return this.caseEq(this.evalNode(p.e, scope, frame), v);
      case 'palt': return p.alts.some(function (a) { return self.matchPattern(a, v, scope, frame); });
      case 'pbind': if (this.matchPattern(p.p, v, scope, frame)) { scope.set(p.name, v); return true; } return false;
      case 'parr': {
        if (!Array.isArray(v)) return false;
        var restAt = -1; p.items.forEach(function (it, i) { if (it.t === 'prest') restAt = i; });
        if (restAt < 0) { if (v.length !== p.items.length) return false; return p.items.every(function (it, i) { return self.matchPattern(it, v[i], scope, frame); }); }
        var before = restAt, after = p.items.length - restAt - 1;
        if (v.length < before + after) return false;
        for (var i = 0; i < before; i++) if (!this.matchPattern(p.items[i], v[i], scope, frame)) return false;
        for (var j = 0; j < after; j++) if (!this.matchPattern(p.items[restAt + 1 + j], v[v.length - after + j], scope, frame)) return false;
        if (p.items[restAt].name) scope.set(p.items[restAt].name, v.slice(before, v.length - after));
        return true;
      }
      case 'phash': {
        if (!(v instanceof RHash)) return false;
        return p.pairs.every(function (pr) { var k = sym(pr.key); if (!v.has(k)) return false; if (!pr.p) { scope.set(pr.key, v.get(k)); return true; } return self.matchPattern(pr.p, v.get(k), scope, frame); });
      }
      case 'pconst': { var c = this.evalNode(p.c, scope, frame); if (!this.caseEq(c, v)) return false; return true; }
    }
    return false;
  };
  IP.caseEq = function (pat, v) {
    if (pat instanceof RClass) return this.isA(v, pat);
    if (pat instanceof RRange) return this.rangeInclude(pat, v);
    if (pat instanceof RegExp) return typeof v === 'string' && new RegExp(pat.source, pat.flags.replace('g', '')).test(v);
    if (pat instanceof RProc) return this.truthy(this.callBlock(pat, [v]));
    if (pat instanceof RObj) { var m = this.findMethod(this.classOf(pat), '==='); if (m) return this.truthy(this.invoke(pat, m, [v], null)); }
    return this.eq(pat, v);
  };
  IP.rangeInclude = function (r, v) {
    if (v === null || v === undefined) return false;
    if (r.b !== null) { var c1 = this.cmp(r.b, v); if (c1 === null || c1 > 0) return false; }
    if (r.e !== null) { var c2 = this.cmp(v, r.e); if (c2 === null || c2 > 0 || (r.excl && c2 === 0)) return false; }
    return true;
  };
  IP.mkRegex = function (src, flags) {
    var f = '';
    if (flags && flags.indexOf('i') >= 0) f += 'i';
    if (flags && flags.indexOf('m') >= 0) f += 's';
    if (flags && flags.indexOf('x') >= 0) src = src.replace(/\\#/g, '\u0000').replace(/#.*$/gm, '').replace(/\s+/g, '').replace(/\u0000/g, '\\#');
    src = src.replace(/\\A/g, '^').replace(/\\[zZ]/g, '$').replace(/\(\?<(\w+)>/g, '(?<$1>').replace(/\\h/g, '[0-9a-fA-F]').replace(/\[\[:(\w+):\]\]/g, function (m, c) { return { alpha: '[A-Za-z]', digit: '\\d', alnum: '[A-Za-z0-9]', space: '\\s', upper: '[A-Z]', lower: '[a-z]', punct: '[!-\\/:-@\\[-`{-~]', word: '\\w' }[c] || m; });
    try { return new RegExp(src, f + 'm'); } catch (e) { throw this.err('RegexpError', e.message); }
  };

  /* Operators */
  IP.evalOp = function (n, scope, frame) {
    var l = this.evalNode(n.l, scope, frame);
    if (n.op === '-@' || n.op === '~') {
      if (typeof l === 'bigint') return n.op === '-@' ? -l : ~l;
      if (typeof l === 'number' && n.op === '-@') return -l;
      return this.callMethod(l, n.op, [], null, true, null, frame);
    }
    var r = this.evalNode(n.r, scope, frame);
    this.line = n.line || this.line;
    return this.binop(n.op, l, r, n.line, frame);
  };
  IP.binop = function (op, a, b, line, frame) {
    var ta = typeof a, tb = typeof b;
    if (ta === 'bigint' && tb === 'bigint') {
      switch (op) {
        case '+': return a + b; case '-': return a - b; case '*': return a * b;
        case '/': if (b === 0n) throw this.err('ZeroDivisionError', 'divided by 0'); var q = a / b; if ((a % b !== 0n) && ((a < 0n) !== (b < 0n))) q -= 1n; return q;
        case '%': if (b === 0n) throw this.err('ZeroDivisionError', 'divided by 0'); var m = a % b; if (m !== 0n && ((m < 0n) !== (b < 0n))) m += b; return m;
        case '**': if (b < 0n) return Math.pow(Number(a), Number(b)); if (b > 100000n) throw this.err('ArgumentError', 'exponent is too big'); return a ** b;
        case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
        case '==': return a === b; case '<=>': return a < b ? -1n : a > b ? 1n : 0n; case '===': return a === b;
        case '&': return a & b; case '|': return a | b; case '^': return a ^ b; case '<<': return a << b; case '>>': return a >> b;
      }
    }
    if (isNum(a) && isNum(b)) {
      var x = Number(a), y = Number(b);
      switch (op) {
        case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': return x / y;
        case '%': if (y === 0 && ta === 'bigint' && tb === 'bigint') throw this.err('ZeroDivisionError', 'divided by 0'); return y === 0 ? NaN : x - y * Math.floor(x / y);
        case '**': return Math.pow(x, y);
        case '<': return x < y; case '>': return x > y; case '<=': return x <= y; case '>=': return x >= y;
        case '==': case '===': return x === y; case '<=>': return x !== x || y !== y ? null : x < y ? -1n : x > y ? 1n : 0n;
      }
    }
    switch (op) {
      case '==': return this.eq(a, b);
      case '===': return this.caseEq(a, b);
      case '=~': return this.matchOp(a, b);
    }
    if (ta === 'string') {
      switch (op) {
        case '+': if (tb !== 'string') throw this.err('TypeError', 'no implicit conversion of ' + (b === null ? 'nil' : this.realClass(b).name) + ' into String'); return a + b;
        case '*': { var c = this.idx(b); if (c < 0) throw this.err('ArgumentError', 'negative argument'); return a.repeat(c); }
        case '%': return this.format(a, Array.isArray(b) ? b : [b]);
        case '<<': if (tb === 'bigint') return a + String.fromCodePoint(Number(b)); return a + this.str(b);
        case '<': case '>': case '<=': case '>=': case '<=>': {
          if (tb !== 'string') { if (op === '<=>') return null; throw this.err('ArgumentError', 'comparison of String with ' + (b === null ? 'nil' : this.inspect(b)) + ' failed'); }
          var cc = a < b ? -1 : a > b ? 1 : 0;
          return op === '<=>' ? BigInt(cc) : op === '<' ? cc < 0 : op === '>' ? cc > 0 : op === '<=' ? cc <= 0 : cc >= 0;
        }
      }
    }
    if (isNum(a) && op !== '<=>') {
      if (b instanceof RObj) { var co = this.findMethod(this.classOf(b), 'coerce'); if (co) { var pr = this.invoke(b, co, [a], null); return this.binop(op, pr[0], pr[1], line, frame); } }
      if (['+', '-', '*', '/', '%', '**'].indexOf(op) >= 0) throw this.err('TypeError', (b === null ? 'nil' : typeof b === 'string' ? 'String' : this.realClass(b).name) + " can't be coerced into " + this.realClass(a).name);
      if (['<', '>', '<=', '>='].indexOf(op) >= 0) throw this.err('ArgumentError', 'comparison of ' + this.realClass(a).name + ' with ' + (b === null ? 'nil' : typeof b === 'string' ? 'String' : this.inspect(b)) + ' failed');
    }
    if (Array.isArray(a)) {
      switch (op) {
        case '+': if (!Array.isArray(b)) throw this.err('TypeError', 'no implicit conversion of ' + this.realClass(b).name + ' into Array'); return a.concat(b);
        case '-': { var self = this; return a.filter(function (x) { return !b.some(function (y) { return self.eq(x, y); }); }); }
        case '*': if (typeof b === 'string') return this.arrJoin(a, b); var rep = []; for (var i = 0; i < this.idx(b); i++) rep = rep.concat(a); return rep;
        case '&': { var s2 = this; return this.uniq(a.filter(function (x) { return b.some(function (y) { return s2.eq(x, y); }); })); }
        case '|': return this.uniq(a.concat(b));
        case '<<': this.checkFrozen(a); a.push(b); return a;
        case '<=>': { var c3 = this.cmp(a, b); return c3 === null ? null : BigInt(c3); }
      }
    }
    if (a instanceof RHash && op === '<<') throw this.noMethod(a, '<<');
    if (op === '<=>') { var c4 = this.cmp(a, b); return c4 === null ? null : BigInt(c4); }
    if (a instanceof RObj || a instanceof RClass || a instanceof RProc || a instanceof RRange || a instanceof RHash || a instanceof RSym || a === null || a === true || a === false) {
      if ((op === '<' || op === '>' || op === '<=' || op === '>=') && a instanceof RObj && this.isA(a, this.C.Comparable)) {
        var cr = this.cmpOrFail(a, b);
        return op === '<' ? cr < 0 : op === '>' ? cr > 0 : op === '<=' ? cr <= 0 : cr >= 0;
      }
      return this.callMethod(a, op, [b], null, true, null, frame);
    }
    return this.callMethod(a, op, [b], null, true, null, frame);
  };
  IP.matchOp = function (a, b) {
    if (a instanceof RegExp && typeof b === 'string') { var t = a; a = b; b = t; }
    if (typeof a !== 'string' || !(b instanceof RegExp)) return null;
    var re = new RegExp(b.source, b.flags.replace('g', ''));
    var m = re.exec(a);
    this.setLastMatch(m);
    return m ? BigInt(m.index) : null;
  };
  IP.setLastMatch = function (m) {
    this.globals['$~'] = m ? this.matchData(m) : null;
    for (var i = 1; i < 10; i++) this.globals['$' + i] = m && m[i] !== undefined ? m[i] : null;
  };
  IP.matchData = function (m) { var o = new RObj(this.C.MatchData); o.m = m; return o; };
  IP.uniq = function (a, blk) {
    var seen = new Set(), out = [], self = this;
    a.forEach(function (x) { var k = hk(blk ? self.callBlock(blk, [x]) : x); if (!seen.has(k)) { seen.add(k); out.push(x); } });
    return out;
  };
  IP.arrJoin = function (a, sep) {
    var self = this;
    return a.map(function (x) { return Array.isArray(x) ? self.arrJoin(x, sep) : self.str(x); }).join(sep === undefined || sep === null ? '' : self.str(sep));
  };

  /* format / sprintf */
  IP.format = function (f, args) {
    var self = this, ai = 0, hash = args.length && args[0] instanceof RHash ? args[0] : null;
    return f.replace(/%(?:<(\w+)>|\{(\w+)\})?([-+ 0#]*)(\d+|\*)?(?:\.(\d+))?([bBcdiefgGosuxXEp%])?/g, function (m, nameA, nameB, flags, width, prec, conv) {
      if (nameB) return self.str(hash.get(sym(nameB)));
      if (!conv) { if (nameA) conv = 's'; else return m; }
      if (conv === '%') return '%';
      var v;
      if (nameA) { if (!hash || !hash.has(sym(nameA))) throw self.err('KeyError', 'key<' + nameA + '> not found'); v = hash.get(sym(nameA)); }
      else { if (width === '*') width = String(self.idx(args[ai++])); if (ai >= args.length) throw self.err('ArgumentError', 'too few arguments'); v = args[ai++]; }
      var left = flags.indexOf('-') >= 0, plus = flags.indexOf('+') >= 0, zero = flags.indexOf('0') >= 0, space = flags.indexOf(' ') >= 0;
      var s, sign = '', p = prec === undefined ? null : +prec, w = width ? +width : 0;
      switch (conv) {
        case 'd': case 'i': case 'u': { var iv = typeof v === 'string' ? self.strToI(v) : typeof v === 'number' ? BigInt(Math.round(v) === v ? v : Math.floor(v)) : self.toInt(v); sign = iv < 0n ? '-' : plus ? '+' : space ? ' ' : ''; s = (iv < 0n ? -iv : iv).toString(); if (p !== null) s = s.padStart(p, '0'); break; }
        case 'f': { var fv = typeof v === 'string' ? self.strToF(v) : self.num(v); sign = fv < 0 || (fv === 0 && 1 / fv < 0) ? '-' : plus ? '+' : space ? ' ' : ''; s = roundFixed(Math.abs(fv), p === null ? 6 : p); break; }
        case 'e': case 'E': { var ev = self.num(v); sign = ev < 0 ? '-' : plus ? '+' : ''; s = Math.abs(ev).toExponential(p === null ? 6 : p).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); break; }
        case 'g': case 'G': { var gv = self.num(v); sign = gv < 0 ? '-' : plus ? '+' : ''; s = String(Number(Math.abs(gv).toPrecision(p || 6))); break; }
        case 's': s = self.str(v); if (p !== null) s = s.slice(0, p); break;
        case 'p': s = self.inspect(v); if (p !== null) s = s.slice(0, p); break;
        case 'x': s = self.toInt(v).toString(16); if (s[0] === '-') { sign = '-'; s = s.slice(1); } if (flags.indexOf('#') >= 0) s = '0x' + s; break;
        case 'X': s = self.toInt(v).toString(16).toUpperCase(); if (s[0] === '-') { sign = '-'; s = s.slice(1); } break;
        case 'o': s = self.toInt(v).toString(8); if (s[0] === '-') { sign = '-'; s = s.slice(1); } break;
        case 'b': case 'B': s = self.toInt(v).toString(2); if (s[0] === '-') { sign = '-'; s = s.slice(1); } if (flags.indexOf('#') >= 0) s = '0b' + s; break;
        case 'c': s = typeof v === 'string' ? v.charAt(0) : String.fromCodePoint(self.idx(v)); break;
      }
      var full = sign + s;
      if (full.length >= w) return full;
      if (left) return full + ' '.repeat(w - full.length);
      if (zero && conv !== 's' && conv !== 'p') return sign + '0'.repeat(w - full.length) + s;
      return ' '.repeat(w - full.length) + full;
    });
  };
  function roundFixed(x, p) {
    var m = Math.pow(10, p), y = Number((x * m).toPrecision(15));
    var r = Math.round(y) / m;
    if (Math.abs(y - Math.trunc(y) - 0.5) < 1e-9 && Number.isFinite(y)) r = Math.round(y) / m; // half away from zero (x>=0)
    return r.toFixed(p);
  }
  function rbRound(x, digits) {
    var m = Math.pow(10, digits), y = Number((Math.abs(x) * m).toPrecision(15));
    var r = Math.floor(y + 0.5) / m;
    return x < 0 ? -r : r;
  }

  /* ---------- I/O ---------- */
  IP.readLine = function () { if (this.stdinPos >= this.stdinLines.length) return null; var l = this.stdinLines[this.stdinPos++]; return this.stdinPos < this.stdinLines.length || this.stdinEndsNl ? l + '\n' : l; };
  IP.putsOne = function (v, seen) {
    var self = this;
    if (Array.isArray(v)) {
      if (!v.length) { if (!seen) this.out += '\n'; return; }
      seen = seen || [];
      if (seen.indexOf(v) >= 0) { this.out += '[...]\n'; return; }
      seen.push(v);
      v.forEach(function (x) { self.putsOne(x, seen); });
      seen.pop();
      return;
    }
    var s = this.str(v);
    this.out += s.endsWith('\n') ? s : s + '\n';
  };

  /* ---------- Kernel functions ---------- */
  var KERNEL = {
    puts: function (a) { if (!a.length) this.out += '\n'; for (var i = 0; i < a.length; i++) this.putsOne(a[i]); return null; },
    print: function (a) { for (var i = 0; i < a.length; i++) this.out += this.str(a[i]); return null; },
    p: function (a) { for (var i = 0; i < a.length; i++) this.out += this.inspect(a[i]) + '\n'; return a.length === 0 ? null : a.length === 1 ? a[0] : a; },
    pp: function (a) { return KERNEL.p.call(this, a); },
    printf: function (a) { if (a.length) this.out += this.format(this.str(a[0]), a.slice(1)); return null; },
    write: function (a) { var n = 0; for (var i = 0; i < a.length; i++) { var s = this.str(a[i]); this.out += s; n += s.length; } return BigInt(n); },
    putc: function (a) { this.out += typeof a[0] === 'string' ? a[0].charAt(0) : String.fromCharCode(this.idx(a[0])); return a[0]; },
    gets: function () { return this.readLine(); },
    readline: function () { var l = this.readLine(); if (l === null) throw this.err('EOFError', 'end of file reached'); return l; },
    readlines: function () { var out = []; var l; while ((l = this.readLine()) !== null) out.push(l); return out; },
    sprintf: function (a) { return this.format(this.str(a[0]), a.slice(1)); },
    format: function (a) { return this.format(this.str(a[0]), a.slice(1)); },
    rand: function (a) {
      var x = a[0];
      if (x === undefined || x === null || (typeof x === 'bigint' && x === 0n)) return Math.random();
      if (x instanceof RRange) { var lo = x.b, hi = x.e; if (typeof lo === 'bigint' && typeof hi === 'bigint') { var span = Number(hi - lo) + (x.excl ? 0 : 1); return lo + BigInt(Math.floor(Math.random() * span)); } return Number(lo) + Math.random() * (Number(hi) - Number(lo)); }
      if (typeof x === 'number') return Math.random() * x;
      return BigInt(Math.floor(Math.random() * Number(this.toInt(x))));
    },
    srand: function () { return 0n; },
    sleep: function (a) { return a.length ? BigInt(Math.round(Number(a[0]))) : 0n; },
    loop: function (a, blk) {
      if (!blk) return new REnum(null, 'loop', []);
      try { for (;;) { this.tick(); this.callBlock(blk, []); } }
      catch (e) {
        if (e instanceof RErr && this.isA(e.obj, this.C.StopIteration)) return e.obj.result === undefined ? null : e.obj.result;
        throw e;
      }
    },
    lambda: function (a, blk) { if (!blk) throw this.err('ArgumentError', 'tried to create Proc object without a block'); var l = new RProc(blk); l.isLambda = true; l.tag = {}; return l; },
    proc: function (a, blk) { if (!blk) throw this.err('ArgumentError', 'tried to create Proc object without a block'); return blk; },
    block_given: null,
    'block_given?': function (a, blk, frame) { return !!(frame && frame.block); },
    raise: function (a, blk, frame) {
      var exc;
      if (!a.length) { exc = this.globals['$!'] || this.mkExc('RuntimeError', 'unhandled exception'); }
      else if (typeof a[0] === 'string') exc = this.mkExc('RuntimeError', a[0]);
      else if (a[0] instanceof RClass) { exc = this.newObject(a[0], a.length > 1 ? [a[1]] : [], null); }
      else if (a[0] instanceof RObj && this.isA(a[0], this.C.Exception)) { exc = a[0]; if (a.length > 1) exc.msg = a[1]; }
      else throw this.err('TypeError', 'exception class/object expected');
      if (!exc.line) exc.line = this.line;
      exc.line = this.line;
      if (frame && frame.name && !exc.where) exc.where = frame.name;
      throw new RErr(exc);
    },
    fail: function (a, b, f) { return KERNEL.raise.call(this, a, b, f); },
    require: function () { return true; }, require_relative: function () { return true; },
    Integer: function (a) {
      var v = a[0];
      if (typeof v === 'bigint') return v;
      if (typeof v === 'number') { if (!isFinite(v)) throw this.err('FloatDomainError', fmtFloat(v)); return BigInt(Math.trunc(v)); }
      if (typeof v === 'string') {
        var s = v.trim().replace(/_/g, '');
        var base = a[1] !== undefined && typeof a[1] === 'bigint' ? Number(a[1]) : 10;
        if (base === 10 && /^[+-]?\d+$/.test(s)) return BigInt(s);
        if (/^[+-]?0x[0-9a-f]+$/i.test(s)) return BigInt(s.replace(/^([+-]?)0x/i, '$10x')) * 1n;
        if (base !== 10 && s) { var r = this.strToI(s, base); return r; }
        if (a[1] instanceof RHash || a[a.length - 1] instanceof RHash) { var kw = a[a.length - 1]; if (kw.get(sym('exception')) === false) return null; }
        throw this.err('ArgumentError', 'invalid value for Integer(): ' + inspectStr(v));
      }
      if (v === null) throw this.err('TypeError', "can't convert nil into Integer");
      return this.callMethod(v, 'to_i', [], null, true);
    },
    Float: function (a) {
      var v = a[0];
      if (typeof v === 'number') return v;
      if (typeof v === 'bigint') return Number(v);
      if (typeof v === 'string') { var s = v.trim().replace(/_/g, ''); if (/^[+-]?(\d+(\.\d+)?([eE][+-]?\d+)?|\.\d+)$/.test(s)) return parseFloat(s); if (a[a.length - 1] instanceof RHash && a[a.length - 1].get(sym('exception')) === false) return null; throw this.err('ArgumentError', 'invalid value for Float(): ' + inspectStr(v)); }
      if (v === null) throw this.err('TypeError', "can't convert nil into Float");
      return this.callMethod(v, 'to_f', [], null, true);
    },
    String: function (a) { return this.str(a[0]); },
    Array: function (a) { var v = a[0]; if (v === null || v === undefined) return []; if (Array.isArray(v)) return v; if (v instanceof RHash) return v.pairs(); if (v instanceof RRange) return this.toA(v); return [v]; },
    Hash: function (a) { return a[0] instanceof RHash ? a[0] : new RHash(); },
    Rational: function (a) { return Number(a[0]) / (a.length > 1 ? Number(a[1]) : 1); },
    exit: function () { throw new ExitSig(); }, 'exit!': function () { throw new ExitSig(); }, abort: function (a) { if (a.length) this.out += this.str(a[0]) + '\n'; throw new ExitSig(); },
    at_exit: function () { return null; },
    binding: function () { return null; },
    caller: function () { return []; },
    catch: function (a, blk) { var tag = a.length ? a[0] : new RObj(this.C.Object); try { return this.callBlock(blk, [tag]); } catch (e) { if (e instanceof ThrowSig && this.eq(e.tag, tag)) return e.v; throw e; } },
    throw: function (a) { throw new ThrowSig(a[0], a.length > 1 ? a[1] : null); },
    attr_accessor: function (a, b, f) { return this.defAttrs(a, f, 'rw'); },
    attr_reader: function (a, b, f) { return this.defAttrs(a, f, 'r'); },
    attr_writer: function (a, b, f) { return this.defAttrs(a, f, 'w'); },
    attr: function (a, b, f) { return this.defAttrs(a, f, 'r'); },
    include: function (a, b, f) { var t = f.defTarget || this.C.Object; var self = this; a.forEach(function (m) { if (!(m instanceof RClass) || !m.isModule) throw self.err('TypeError', 'wrong argument type ' + self.realClass(m).name + ' (expected Module)'); if (t.includes.indexOf(m) < 0) t.includes.push(m); var hook = m.smethods.included; if (hook) self.invoke(m, hook, [t], null); }); return t; },
    prepend: function (a, b, f) { return KERNEL.include.call(this, a, b, f); },
    extend: function (a, b, f, recv) {
      var target = recv instanceof RClass ? recv : (f && f.defTarget) || recv;
      var self = this;
      a.forEach(function (m) {
        if (target instanceof RClass) target.extends.push(m);
        else { if (!target.singleton) { target.singleton = new RClass('#<Class:' + self.realClass(target).name + '>', target.cls); target.singleton.isSingleton = true; } target.singleton.includes.push(m); }
      });
      return target;
    },
    private: function (a, b, f) { return this.setVis(a, f, 'private'); },
    public: function (a, b, f) { return this.setVis(a, f, 'public'); },
    protected: function (a, b, f) { return this.setVis(a, f, 'protected'); },
    private_constant: function () { return null; },
    module_function: function (a, b, f) {
      var t = f.defTarget; if (!t) return null;
      if (!a.length) f.moduleFunction = true;
      else a.forEach(function (s) { var n = s instanceof RSym ? s.name : String(s); if (t.methods[n]) t.smethods[n] = t.methods[n]; });
      return null;
    },
    private_class_method: function () { return null; },
    define_method: function (a, blk, f) {
      var t = f.defTarget || this.realClass(f.self), name = a[0] instanceof RSym ? a[0].name : this.str(a[0]);
      var body = blk || a[1];
      t.methods[name] = { name: name, owner: t, proc: body, vis: f.vis || 'public' };
      return sym(name);
    },
    alias_method: function (a, b, f) { var t = f.defTarget; var to = this.str(a[0]), from = this.str(a[1]); var m = this.findMethod(t, from); if (m) t.methods[to] = m; return sym(to); },
    __method__: function (a, b, f) { return f && f.name ? sym(f.name) : null; },
    freeze: function (a, b, f, recv) { if (recv && typeof recv === 'object') recv.frozen = true; return recv; },
    object_id: function (a, b, f, recv) { return BigInt(recv && recv.id || 8); },
    gsub: null,
    method: function (a, b, f, recv) { var name = this.str(a[0]); return new RProc({ method: name, recv: recv, isLambda: true, tag: {} }); },
    instance_variable_get: function (a, b, f, recv) { var v = recv.iv.get(this.str(a[0])); return v === undefined ? null : v; },
    instance_variable_set: function (a, b, f, recv) { recv.iv.set(this.str(a[0]), a[1]); return a[1]; },
    srand_: null
  };
  delete KERNEL.block_given; delete KERNEL.gsub; delete KERNEL.srand_;
  IP.defAttrs = function (a, f, mode) {
    var t = f.defTarget;
    if (!t) throw this.err('NoMethodError', 'undefined method \'attr_accessor\' for main (use it inside a class)');
    var self = this;
    a.forEach(function (s) {
      var n = s instanceof RSym ? s.name : self.str(s);
      if (mode.indexOf('r') >= 0) t.methods[n] = { name: n, owner: t, attr: 'r', attrName: n, vis: f.vis || 'public' };
      if (mode.indexOf('w') >= 0) t.methods[n + '='] = { name: n + '=', owner: t, attr: 'w', attrName: n, vis: f.vis || 'public' };
    });
    return a.length === 1 ? a[0] : a;
  };
  IP.setVis = function (a, f, vis) {
    var t = f.defTarget;
    if (!t) return null;
    if (!a.length) { f.vis = vis; return null; }
    var self = this;
    (Array.isArray(a[0]) ? a[0] : a).forEach(function (s) {
      var n = s instanceof RSym ? s.name : self.str(s);
      var m = t.methods[n] || self.findMethod(t, n);
      if (!m) throw self.err('NameError', 'undefined method \'' + n + '\' for class \'' + t.name + '\'');
      t.methods[n] = Object.assign({}, m, { vis: vis });
    });
    return a[0];
  };

  /* ---------- Built-in methods ---------- */
  IP.toA = function (v) {
    if (Array.isArray(v)) return v;
    if (v instanceof RHash) return v.pairs();
    if (v instanceof RRange) return this.rangeToA(v);
    if (v instanceof REnum) return this.enumToA(v);
    if (v instanceof RObj && v.setH) return v.setH.keys();
    if (v instanceof RObj && v.structVals) return v.structVals();
    if (v instanceof RObj && this.findMethod(this.classOf(v), 'each')) {
      var out = [];
      this.callMethod(v, 'each', [], this.nativeProc(function () { out.push(arguments.length === 1 ? arguments[0] : Array.prototype.slice.call(arguments)); }), true);
      return out;
    }
    if (v === null) return [];
    throw this.err('TypeError', 'can\'t convert ' + this.realClass(v).name + ' into Array');
  };
  IP.rangeToA = function (r) {
    var out = [], b = r.b, e = r.e;
    if (e === null) throw this.err('RangeError', 'cannot convert endless range to an array');
    if (typeof b === 'bigint') {
      var end = typeof e === 'number' ? (r.excl && Number.isInteger(e) ? BigInt(e) - 1n : BigInt(Math.floor(e))) : (r.excl ? e - 1n : e);
      if (end - b > 10000000n) throw this.err('RangeError', 'range is too big for this learning version');
      for (var i = b; i <= end; i++) out.push(i);
      return out;
    }
    if (typeof b === 'string') {
      if (b.length > e.length) return out;
      var s = b, guard = 0;
      while (guard++ < 1000000) {
        if (s === e) { if (!r.excl) out.push(s); break; }
        if (s.length > e.length) break;
        out.push(s);
        s = strSucc(s);
      }
      return out;
    }
    throw this.err('TypeError', 'can\'t iterate from ' + this.realClass(b).name);
  };
  IP.enumToA = function (en) {
    var out = [];
    if (en.meth === 'loop') throw this.err('RangeError', 'endless loop');
    this.callMethod(en.recv, en.meth, en.args, this.nativeProc(function () { out.push(arguments.length === 1 ? arguments[0] : Array.prototype.slice.call(arguments)); }), true);
    return out;
  };
  IP.respondTo = function (v, name) {
    if (this.findMethod(this.classOf(v), name)) return true;
    if (v instanceof RClass && this.findSMethod(v, name)) return true;
    var probe = PROBE[this.realClass(v).name];
    if (probe && probe.indexOf(name) >= 0) return true;
    return ['to_s', 'inspect', 'class', 'is_a?', 'nil?', 'respond_to?', 'send', 'object_id', 'freeze', 'frozen?', 'dup', 'tap', 'then', 'instance_variables', '==', '!=', 'hash', 'kind_of?', 'instance_of?', 'itself'].indexOf(name) >= 0;
  };
  var PROBE = {
    Integer: 'to_s to_i to_f times upto downto + - * / % ** abs even? odd? zero? succ pred round floor ceil digits gcd lcm between? clamp chr ord <=> < > <= >= divmod fdiv pow positive? negative? step size bit_length coerce integer? finite? infinite?'.split(' '),
    Float: 'to_s to_i to_f + - * / % ** abs round floor ceil nan? infinite? finite? zero? positive? negative? between? clamp <=> < > truncate divmod'.split(' '),
    String: 'length size upcase downcase capitalize swapcase reverse include? start_with? end_with? index sub gsub split strip lstrip rstrip chomp chop chars bytes lines each_char count delete squeeze center ljust rjust + * % [] to_i to_f to_s to_sym empty? =~ match match? scan tr ord sum succ next upto each_line concat << replace insert prepend freeze between? casecmp encoding <=> == slice'.split(' '),
    Array: 'length size empty? first last push pop shift unshift << + - * & | [] []= each each_with_index map select reject find include? index sort sort_by reverse uniq flatten compact join min max sum count inject reduce zip take drop any? all? none? sample shuffle each_slice group_by partition tally to_a to_h dup flat_map min_by max_by filter_map rotate insert delete delete_at clear fill'.split(' '),
    Hash: '[] []= fetch key? has_key? include? member? value? keys values length size empty? each each_pair map select reject delete merge to_a sort_by min_by max_by sum count any? all? transform_values transform_keys invert dig group_by store default each_with_object filter_map find'.split(' '),
    Symbol: 'to_s to_sym to_proc length size upcase downcase <=> =='.split(' '),
    NilClass: 'to_s to_a to_i nil? inspect &'.split(' '),
    Range: 'each to_a map select first last min max sum size count include? cover? step begin end'.split(' '),
    Proc: 'call () [] yield arity lambda? curry to_proc'.split(' ')
  };
  function strSucc(s) {
    if (!s) return '';
    var chars = s.split(''), i = chars.length - 1;
    if (!/[A-Za-z0-9]/.test(s)) { chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1); return chars.join(''); }
    while (i >= 0) {
      var c = chars[i];
      if (!/[A-Za-z0-9]/.test(c)) { i--; continue; }
      if (c === 'z') { chars[i] = 'a'; } else if (c === 'Z') { chars[i] = 'A'; } else if (c === '9') { chars[i] = '0'; }
      else { chars[i] = String.fromCharCode(c.charCodeAt(0) + 1); return chars.join(''); }
      var carry = c === 'z' ? 'a' : c === 'Z' ? 'A' : '1';
      var j = i - 1; while (j >= 0 && !/[A-Za-z0-9]/.test(chars[j])) j--;
      if (j < 0) { chars.splice(i, 0, carry); return chars.join(''); }
      i = j;
    }
    return chars.join('');
  }

  // Generic object methods (any value)
  IP.objMethod = function (recv, name, a, blk, explicit, frame) {
    var self = this;
    switch (name) {
      case 'class': return this.realClass(recv);
      case 'is_a?': case 'kind_of?': return a[0] instanceof RClass && this.isA(recv, a[0]);
      case 'instance_of?': return this.realClass(recv) === a[0];
      case 'nil?': return recv === null || recv === undefined;
      case 'to_s': return this.str(recv);
      case 'inspect': return this.inspect(recv);
      case '==': case 'eql?': case 'equal?': return name === 'equal?' ? recv === a[0] : this.eq(recv, a[0]);
      case '!=': return !this.eq(recv, a[0]);
      case '!': return !this.truthy(recv);
      case '===': return this.caseEq(recv, a[0]);
      case '=~': return null;
      case 'respond_to?': { var nm = this.str(a[0]); return this.respondTo(recv, nm); }
      case 'send': case 'public_send': case '__send__': { var mn = this.str(a[0]); return this.callFn(recv, mn, a.slice(1), blk, frame, this.line, name === 'public_send' ? true : (recv === (frame && frame.self) ? false : 'self'), false); }
      case 'method': return KERNEL.method.call(this, a, blk, frame, recv);
      case 'methods': case 'public_methods': { var ms = []; this.ancestors(this.classOf(recv)).forEach(function (c) { for (var k in c.methods) if (ms.indexOf(k) < 0) ms.push(k); }); return ms.map(sym); }
      case 'instance_variables': return recv instanceof RObj || recv instanceof RClass ? Array.from(recv.iv.keys()).map(sym) : [];
      case 'instance_variable_get': return KERNEL.instance_variable_get.call(this, a, blk, frame, recv);
      case 'instance_variable_set': return KERNEL.instance_variable_set.call(this, a, blk, frame, recv);
      case 'instance_variable_defined?': return recv.iv && recv.iv.has(this.str(a[0]));
      case 'freeze': if (recv && typeof recv === 'object') recv.frozen = true; return recv;
      case 'frozen?': return recv === null || typeof recv !== 'object' || !!recv.frozen || recv instanceof RSym;
      case 'dup': case 'clone': {
        if (Array.isArray(recv)) return recv.slice();
        if (recv instanceof RHash) { var h = new RHash(); recv.pairs().forEach(function (p) { h.set(p[0], p[1]); }); h.def = recv.def; h.defProc = recv.defProc; return h; }
        if (recv instanceof RObj) { var o = new RObj(recv.cls); recv.iv.forEach(function (v, k) { o.iv.set(k, v); }); if (recv.setH) { o.setH = new RHash(); recv.setH.pairs().forEach(function (p) { o.setH.set(p[0], true); }); } if (name === 'clone' && recv.frozen) o.frozen = true; o.msg = recv.msg; var ic = this.findMethod(o.cls, 'initialize_copy'); if (ic) this.invoke(o, ic, [recv], null); return o; }
        return recv;
      }
      case 'tap': this.callBlock(blk, [recv]); return recv;
      case 'then': case 'yield_self': return this.callBlock(blk, [recv]);
      case 'itself': return recv;
      case 'object_id': case '__id__': return typeof recv === 'bigint' ? recv * 2n + 1n : recv === null ? 8n : recv === true ? 20n : recv === false ? 0n : BigInt(recv && recv.id || (hk(recv).length * 8));
      case 'hash': { var s = hk(recv), hh = 7; for (var i = 0; i < s.length; i++) hh = (hh * 31 + s.charCodeAt(i)) | 0; return BigInt(hh); }
      case 'display': this.out += this.str(recv); return null;
      case 'extend': return KERNEL.extend.call(this, a, blk, null, recv);
      case 'instance_variables_hash': return null;
      case 'define_singleton_method': { var dn = this.str(a[0]); if (!recv.singleton) { recv.singleton = new RClass('#<Class:' + this.realClass(recv).name + '>', recv.cls); recv.singleton.isSingleton = true; } recv.singleton.methods[dn] = { name: dn, owner: recv.singleton, proc: blk || a[1] }; return sym(dn); }
      case 'singleton_methods': return recv.singleton ? Object.keys(recv.singleton.methods).map(sym) : [];
      case 'instance_eval': case 'instance_exec': { var fr = Object.create(blk.frame); fr.self = recv; return this.callBlock(blk, name === 'instance_exec' ? a : [recv], undefined, recv, fr); }
      case 'enum_for': case 'to_enum': return new REnum(recv, a.length ? this.str(a[0]) : 'each', a.slice(1));
      case 'between?': return this.cmpOrFail(recv, a[0]) >= 0 && this.cmpOrFail(recv, a[1]) <= 0;
      case 'clamp': { var lo = a[0], hi = a[1]; if (lo instanceof RRange) { hi = lo.e; lo = lo.b; } if (lo !== null && this.cmpOrFail(recv, lo) < 0) return lo; if (hi !== null && this.cmpOrFail(recv, hi) > 0) return hi; return recv; }
      case '<': case '>': case '<=': case '>=': {
        if (recv instanceof RObj && this.findMethod(this.classOf(recv), '<=>')) { var c = this.cmpOrFail(recv, a[0]); return name === '<' ? c < 0 : name === '>' ? c > 0 : name === '<=' ? c <= 0 : c >= 0; }
        return NOTFOUND;
      }
      case 'instance_variables_get': return null;
    }
    return NOTFOUND;
  };

  // Dispatch to the right built-in method table
  IP.native = function (recv, name, a, blk, explicit, frame) {
    var r = NOTFOUND;
    if (typeof recv === 'bigint' || typeof recv === 'number') r = this.numMethod(recv, name, a, blk);
    else if (typeof recv === 'string') r = this.strMethod(recv, name, a, blk, frame);
    else if (Array.isArray(recv)) r = this.arrMethod(recv, name, a, blk);
    else if (recv instanceof RHash) r = this.hashMethod(recv, name, a, blk);
    else if (recv instanceof RRange) r = this.rangeMethod(recv, name, a, blk);
    else if (recv instanceof RSym) r = this.symMethod(recv, name, a, blk);
    else if (recv instanceof RProc) r = this.procMethod(recv, name, a, blk);
    else if (recv instanceof RClass) r = this.classMethod(recv, name, a, blk, frame);
    else if (recv instanceof REnum) r = this.enumMethod(recv, name, a, blk);
    else if (recv instanceof RegExp) r = this.regexMethod(recv, name, a, blk);
    else if (recv === null || recv === undefined) r = this.nilMethod(name, a);
    else if (recv === true || recv === false) r = this.boolMethod(recv, name, a);
    else if (recv instanceof RObj) r = this.robjMethod(recv, name, a, blk, frame);
    if (r !== NOTFOUND) return r;
    // Enumerable for user classes with each
    if (recv instanceof RObj && ENUM_NAMES[name] && this.findMethod(this.classOf(recv), 'each')) return this.arrMethod(this.toA(recv), name, a, blk, true);
    if (recv instanceof RObj && (recv.isStdin || recv.isStdout)) { if (KERNEL[name]) return KERNEL[name].call(this, a, blk, frame, recv); if (name === 'each_line') { var l; while ((l = this.readLine()) !== null) this.callBlock(blk, [l]); return recv; } if (name === 'read') { var all = ''; var l2; while ((l2 = this.readLine()) !== null) all += l2; return all; } if (name === 'flush' || name === 'sync=' || name === 'sync') return recv; }
    r = this.objMethod(recv, name, a, blk, explicit, frame);
    if (r !== NOTFOUND) return r;
    if (KERNEL[name] && (!explicit || explicit === 'self') && ['attr_accessor', 'attr_reader', 'attr_writer', 'include', 'private', 'public', 'protected', 'define_method', 'extend', 'module_function'].indexOf(name) < 0) return KERNEL[name].call(this, a, blk, frame, recv);
    return NOTFOUND;
  };
  var ENUM_NAMES = {};
  'map collect flat_map collect_concat select filter reject find detect find_all find_index each_with_index each_with_object inject reduce sum count min max min_by max_by minmax sort sort_by group_by partition include? member? to_a entries first take drop take_while drop_while any? all? none? one? tally zip each_slice each_cons uniq filter_map chunk_while slice_when sum reverse_each to_h to_set lazy cycle'.split(' ').forEach(function (k) { ENUM_NAMES[k] = 1; });

  IP.numMethod = function (n, name, a, blk) {
    var self = this, isI = typeof n === 'bigint';
    switch (name) {
      case '+': case '-': case '*': case '/': case '%': case '**': case '<': case '>': case '<=': case '>=': case '<=>': case '==': case '===': case '&': case '|': case '^': case '<<': case '>>': return this.binop(name, n, a[0]);
      case 'modulo': return this.binop('%', n, a[0]);
      case '-@': return -n;
      case '+@': return n;
      case 'to_s': case 'inspect': if (isI && a.length) return n.toString(Number(a[0])); return isI ? n.toString() : fmtFloat(n);
      case 'to_i': case 'to_int': case 'truncate': if (!isI && a.length && name === 'truncate') { var tm = Math.pow(10, Number(a[0])); return Math.trunc(n * tm) / tm; } return this.toInt(n);
      case 'to_f': return Number(n);
      case 'to_r': case 'to_c': case 'rationalize': return Number(n);
      case 'chr': return String.fromCharCode(Number(n));
      case 'ord': return n;
      case 'times':
        if (!blk) return new REnum(n, 'times', []);
        for (var i = 0n; i < n; i++) { this.tick(); this.callBlock(blk, [i]); }
        return n;
      case 'upto': case 'downto': {
        if (!blk) return new REnum(n, name, a);
        var lim = a[0], step = name === 'upto' ? 1n : -1n;
        if (isI && typeof lim === 'bigint') { for (var j = n; name === 'upto' ? j <= lim : j >= lim; j += step) { this.tick(); this.callBlock(blk, [j]); } }
        else { for (var j2 = Number(n); name === 'upto' ? j2 <= Number(lim) : j2 >= Number(lim); j2 += Number(step)) { this.tick(); this.callBlock(blk, [j2]); } }
        return n;
      }
      case 'step': {
        var lim2 = a[0], st = a.length > 1 ? a[1] : 1n;
        if (lim2 instanceof RHash) { var hh = lim2; lim2 = hh.get(sym('to')); st = hh.get(sym('by')) || 1n; }
        var vals = [];
        if (isI && typeof lim2 === 'bigint' && typeof st === 'bigint') { if (st === 0n) throw this.err('ArgumentError', "step can't be 0"); for (var k = n; st > 0n ? k <= lim2 : k >= lim2; k += st) vals.push(k); }
        else { var nf = Number(n), lf = Number(lim2), sf = Number(st), cnt = Math.floor((lf - nf) / sf + 1e-9); for (var q = 0; q <= cnt; q++) vals.push(nf + q * sf); }
        if (!blk) return new REnum(vals, 'each', []);
        for (var v = 0; v < vals.length; v++) { this.tick(); this.callBlock(blk, [vals[v]]); }
        return n;
      }
      case 'abs': case 'magnitude': return isI ? (n < 0n ? -n : n) : Math.abs(n);
      case 'even?': return isI ? n % 2n === 0n : NOTFOUND;
      case 'odd?': return isI ? n % 2n !== 0n : NOTFOUND;
      case 'zero?': return isI ? n === 0n : n === 0;
      case 'nonzero?': return (isI ? n === 0n : n === 0) ? null : n;
      case 'positive?': return isI ? n > 0n : n > 0;
      case 'negative?': return isI ? n < 0n : n < 0;
      case 'succ': case 'next': return isI ? n + 1n : NOTFOUND;
      case 'pred': return isI ? n - 1n : NOTFOUND;
      case 'integer?': return isI;
      case 'finite?': return isI || isFinite(n);
      case 'infinite?': return !isI && !isFinite(n) && n === n ? (n > 0 ? 1n : -1n) : null;
      case 'nan?': return !isI && n !== n;
      case 'round': {
        var d = a.length && typeof a[0] === 'bigint' ? Number(a[0]) : 0;
        var half = a.length && a[a.length - 1] instanceof RHash ? a[a.length - 1].get(sym('half')) : null;
        if (isI) { if (d >= 0) return n; var p = 10n ** BigInt(-d), r = n / p * p, rem = n - r; if ((rem < 0n ? -rem : rem) * 2n >= p) r += n < 0n ? -p : p; return r; }
        if (!isFinite(n)) { if (d > 0) return n; throw this.err('FloatDomainError', fmtFloat(n)); }
        if (half && half.name === 'even') { var m2 = Math.pow(10, d), y = n * m2, fl = Math.floor(y), diff = y - fl; var rr = diff > 0.5 ? fl + 1 : diff < 0.5 ? fl : (fl % 2 === 0 ? fl : fl + 1); return d > 0 ? rr / m2 : BigInt(rr); }
        if (d > 0) return rbRound(n, d);
        if (d === 0) return BigInt(Math.round(Math.abs(n)) * (n < 0 ? -1 : 1));
        return BigInt(rbRound(n, d));
      }
      case 'floor': case 'ceil': {
        var dd = a.length ? Number(a[0]) : 0;
        if (isI) { if (dd >= 0) return n; var pp = 10n ** BigInt(-dd), base = n / pp * pp; if (name === 'floor' && n < base) base -= pp; if (name === 'floor' && n < 0n && n % pp !== 0n) base = (n / pp - 1n) * pp; if (name === 'ceil' && n > 0n && n % pp !== 0n) base = (n / pp + 1n) * pp; return base; }
        if (dd > 0) { var mm = Math.pow(10, dd); return Math[name](Number((n * mm).toPrecision(15))) / mm; }
        if (!isFinite(n)) throw this.err('FloatDomainError', fmtFloat(n));
        return BigInt(Math[name](n));
      }
      case 'digits': { if (!isI || n < 0n) throw this.err('Math::DomainError' in this.C ? 'ArgumentError' : 'ArgumentError', 'out of domain'); var ds = [], x = n; if (x === 0n) return [0n]; while (x > 0n) { ds.push(x % 10n); x /= 10n; } return ds; }
      case 'gcd': case 'lcm': { var g = function (x, y) { x = x < 0n ? -x : x; y = y < 0n ? -y : y; while (y) { var t = y; y = x % y; x = t; } return x; }; var b = this.toInt(a[0]); if (name === 'gcd') return g(n, b); var gg = g(n, b); return gg === 0n ? 0n : (n * b < 0n ? -(n * b) : n * b) / gg; }
      case 'pow': { if (a.length > 1) { var base2 = n % a[1], e = a[0], res = 1n, mod = a[1]; if (base2 < 0n) base2 += mod; while (e > 0n) { if (e & 1n) res = res * base2 % mod; base2 = base2 * base2 % mod; e >>= 1n; } return res; } return this.binop('**', n, a[0]); }
      case 'divmod': { var dq = this.binop('/', n, a[0]), dm = this.binop('%', n, a[0]); if (typeof dq === 'number') dq = BigInt(Math.floor(dq)); return [dq, dm]; }
      case 'div': { var dv = this.binop('/', n, a[0]); return typeof dv === 'number' ? BigInt(Math.floor(dv)) : dv; }
      case 'fdiv': return Number(n) / Number(a[0]);
      case 'remainder': return isI && typeof a[0] === 'bigint' ? n % a[0] : Number(n) % Number(a[0]);
      case 'coerce': return [isI ? a[0] : Number(a[0]), n];
      case 'bit_length': { var bl = isI ? (n < 0n ? -n - 1n : n).toString(2) : ''; return BigInt(bl === '0' ? 0 : bl.length); }
      case 'size': return 8n;
      case 'hash': return BigInt(hk(n).length);
      case 'dup': case 'clone': case 'freeze': return n;
      case 'frozen?': return true;
      case 'eql?': return typeof a[0] === typeof n && a[0] === n;
      case 'equal?': return a[0] === n;
      case 'sqrt': return NOTFOUND;
      case '[]': return isI ? (n >> this.toInt(a[0])) & 1n : NOTFOUND;
      case 'to_c_': return n;
    }
    return NOTFOUND;
  };

  IP.reArg = function (x, global) {
    if (x instanceof RegExp) return new RegExp(x.source, x.flags.replace('g', '') + (global ? 'g' : ''));
    return new RegExp(this.str(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), global ? 'g' : '');
  };
  IP.subRepl = function (s, re, rep, blk, global) {
    var self = this;
    if (rep instanceof RHash) return s.replace(re, function (m) { var v = rep.get(m); return v === undefined ? '' : self.str(v); });
    if (blk && rep === undefined) {
      return s.replace(re, function () {
        var args = Array.prototype.slice.call(arguments), m = args[0], groups = typeof args[args.length - 1] === 'object' ? args.pop() : null;
        var md = args.slice(0, -2); md.index = args[args.length - 2]; md.groups = groups; md.input = s;
        self.setLastMatch(md);
        return self.str(self.callBlock(blk, [m]));
      });
    }
    var r = this.str(rep).replace(/\$/g, '$$$$').replace(/\\\\/g, '\u0001').replace(/\\(\d)/g, '$$$1').replace(/\\0|\\&/g, '$$&').replace(/\\k<(\w+)>/g, '$$<$1>').replace(/\u0001/g, '\\');
    void global;
    return s.replace(re, r);
  };
  IP.strIndex = function (s, a) {
    var x = a[0];
    if (x instanceof RRange) {
      var len = s.length, st = x.b === null ? 0 : this.idx(x.b), en = x.e === null ? len - 1 : this.idx(x.e);
      if (st < 0) st += len; if (en < 0) en += len;
      if (st < 0 || st > len) return null;
      return s.slice(st, x.excl && x.e !== null ? en : en + 1);
    }
    if (typeof x === 'string') return s.indexOf(x) >= 0 ? x : null;
    if (x instanceof RegExp) { var m = new RegExp(x.source, x.flags.replace('g', '')).exec(s); this.setLastMatch(m); return m ? (a.length > 1 ? (typeof a[1] === 'string' ? m.groups[a[1]] : m[this.idx(a[1])]) || null : m[0]) : null; }
    var i = this.idx(x);
    if (i < 0) i += s.length;
    if (a.length > 1) { var l = this.idx(a[1]); if (i < 0 || i > s.length || l < 0) return null; return s.substr(i, l); }
    if (i < 0 || i >= s.length) return null;
    return s[i];
  };
  IP.strMethod = function (s, name, a, blk, frame) {
    var self = this;
    switch (name) {
      case 'length': case 'size': return BigInt(Array.from(s).length);
      case 'bytesize': return BigInt(new TextEncoder().encode(s).length);
      case 'upcase': return s.toUpperCase();
      case 'downcase': return s.toLowerCase();
      case 'capitalize': return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
      case 'swapcase': return s.replace(/[a-zA-Z]/g, function (c) { return c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(); });
      case 'reverse': return Array.from(s).reverse().join('');
      case 'include?': if (typeof a[0] !== 'string') throw this.err('TypeError', 'no implicit conversion of ' + (a[0] === null ? 'nil' : this.realClass(a[0]).name) + ' into String'); return s.indexOf(a[0]) >= 0;
      case 'start_with?': return a.some(function (x) { return x instanceof RegExp ? new RegExp('^(?:' + x.source + ')', x.flags.replace('g', '')).test(s) : s.startsWith(self.str(x)); });
      case 'end_with?': return a.some(function (x) { return s.endsWith(self.str(x)); });
      case 'index': { var from = a.length > 1 ? this.idx(a[1]) : 0; if (a[0] instanceof RegExp) { var re = new RegExp(a[0].source, a[0].flags.replace('g', '') + 'g'); re.lastIndex = from; var mm = re.exec(s); return mm ? BigInt(mm.index) : null; } var ix = s.indexOf(this.str(a[0]), from); return ix < 0 ? null : BigInt(ix); }
      case 'rindex': { var rx = s.lastIndexOf(this.str(a[0])); return rx < 0 ? null : BigInt(rx); }
      case 'sub': case 'gsub': case 'sub!': case 'gsub!': {
        var g = name[0] === 'g';
        if (a.length < 2 && !blk) { if (g) return new REnum(s, 'gsub', a); throw this.err('ArgumentError', 'wrong number of arguments (given 1, expected 2)'); }
        var res = this.subRepl(s, this.reArg(a[0], g), a[1], blk, g);
        return res;
      }
      case 'tr': case 'tr_s': {
        var from2 = expandTr(this.str(a[0])), to = expandTr(this.str(a[1])), neg = from2[0] === '^' && from2.length > 1;
        if (neg) from2 = from2.slice(1);
        return Array.from(s).map(function (c) { var k = from2.indexOf(c); if (neg) return k < 0 ? to[to.length - 1] : c; if (k < 0) return c; return to.length ? (to[k] === undefined ? to[to.length - 1] : to[k]) : ''; }).join('');
      }
      case 'delete': { var del = expandTr(this.str(a[0])); var negd = del[0] === '^' && del.length > 1; if (negd) del = del.slice(1); return Array.from(s).filter(function (c) { return negd ? del.indexOf(c) >= 0 : del.indexOf(c) < 0; }).join(''); }
      case 'squeeze': { var sq = a.length ? expandTr(this.str(a[0])) : null; var out = ''; for (var i = 0; i < s.length; i++) if (!(i > 0 && s[i] === s[i - 1] && (!sq || sq.indexOf(s[i]) >= 0))) out += s[i]; return out; }
      case 'count': { if (!a.length) throw this.err('ArgumentError', 'wrong number of arguments (given 0, expected 1+)'); var set = expandTr(this.str(a[0])), negc = set[0] === '^' && set.length > 1; if (negc) set = set.slice(1); return BigInt(Array.from(s).filter(function (c) { return negc ? set.indexOf(c) < 0 : set.indexOf(c) >= 0; }).length); }
      case 'split': {
        var lim = a.length > 1 ? this.idx(a[1]) : 0, parts;
        if (!a.length || a[0] === null || a[0] === ' ') parts = s.trim() ? s.trim().split(/\s+/) : [];
        else if (a[0] instanceof RegExp) parts = s.split(new RegExp(a[0].source, a[0].flags.replace('g', '')));
        else parts = this.str(a[0]) === '' ? Array.from(s) : s.split(this.str(a[0]));
        parts = parts.filter(function (x) { return x !== undefined; });
        if (lim > 0 && parts.length > lim) { var sep = a.length && typeof a[0] === 'string' ? a[0] : ' '; parts = parts.slice(0, lim - 1).concat([parts.slice(lim - 1).join(sep)]); }
        if (lim === 0) while (parts.length && parts[parts.length - 1] === '') parts.pop();
        if (blk) { parts.forEach(function (p) { self.callBlock(blk, [p]); }); return s; }
        return parts;
      }
      case 'strip': return s.replace(/^[\s\0]+|[\s\0]+$/g, '');
      case 'lstrip': return s.replace(/^\s+/, '');
      case 'rstrip': return s.replace(/[\s\0]+$/, '');
      case 'chomp': if (a.length) { var suf = this.str(a[0]); return s.endsWith(suf) ? s.slice(0, s.length - suf.length) : s; } return s.replace(/(\r\n|\n|\r)$/, '');
      case 'chop': return s.slice(0, -1);
      case 'chr': return s.charAt(0);
      case 'chars': { var cs = Array.from(s); if (blk) { cs.forEach(function (c) { self.callBlock(blk, [c]); }); return s; } return cs; }
      case 'each_char': { if (!blk) return new REnum(s, 'each_char', []); Array.from(s).forEach(function (c) { self.callBlock(blk, [c]); }); return s; }
      case 'bytes': return Array.from(new TextEncoder().encode(s)).map(function (b) { return BigInt(b); });
      case 'each_byte': Array.from(new TextEncoder().encode(s)).forEach(function (b) { self.callBlock(blk, [BigInt(b)]); }); return s;
      case 'codepoints': return Array.from(s).map(function (c) { return BigInt(c.codePointAt(0)); });
      case 'lines': { var ls = s.match(/[^\n]*\n|[^\n]+$/g) || []; if (a.length && a[a.length - 1] instanceof RHash && a[a.length - 1].get(sym('chomp'))) ls = ls.map(function (l) { return l.replace(/\n$/, ''); }); return ls; }
      case 'each_line': { var ls2 = s.match(/[^\n]*\n|[^\n]+$/g) || []; if (!blk) return new REnum(ls2, 'each', []); ls2.forEach(function (l) { self.callBlock(blk, [l]); }); return s; }
      case 'center': case 'ljust': case 'rjust': {
        var w = this.idx(a[0]), pad = a.length > 1 ? this.str(a[1]) : ' ', len = Array.from(s).length;
        if (w <= len || !pad) return s;
        var need = w - len, mk = function (k) { var r = ''; while (r.length < k) r += pad; return r.slice(0, k); };
        if (name === 'ljust') return s + mk(need);
        if (name === 'rjust') return mk(need) + s;
        var left = Math.floor(need / 2); return mk(left) + s + mk(need - left);
      }
      case '+': case '*': case '%': case '<': case '>': case '<=': case '>=': case '<=>': return this.binop(name, s, a[0]);
      case '==': case 'eql?': case '===': return s === a[0];
      case '=~': return this.matchOp(s, a[0]);
      case '[]': case 'slice': return this.strIndex(s, a);
      case 'to_i': return this.strToI(s, a.length ? Number(a[0]) : 10);
      case 'to_f': return this.strToF(s);
      case 'to_s': case 'to_str': return s;
      case 'to_sym': case 'intern': return sym(s);
      case 'to_r': case 'to_c': return this.strToF(s);
      case 'inspect': case 'dump': return inspectStr(s);
      case 'empty?': return s.length === 0;
      case 'ord': if (!s) throw this.err('ArgumentError', 'empty string'); return BigInt(s.codePointAt(0));
      case 'sum': { var sm = 0; for (var q = 0; q < s.length; q++) sm += s.charCodeAt(q); return BigInt(sm); }
      case 'hex': return this.strToI(s, 16);
      case 'oct': return this.strToI(s, 8);
      case 'succ': case 'next': return strSucc(s);
      case 'upto': { var rr = new RRange(s, a[0], false); this.rangeToA(rr).forEach(function (x) { self.callBlock(blk, [x]); }); return s; }
      case 'match': { var re2 = a[0] instanceof RegExp ? a[0] : new RegExp(this.str(a[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); var m = new RegExp(re2.source, re2.flags.replace('g', '')).exec(s); this.setLastMatch(m); return m ? this.matchData(m) : null; }
      case 'match?': { var re3 = a[0] instanceof RegExp ? new RegExp(a[0].source, a[0].flags.replace('g', '')) : new RegExp(this.str(a[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); return re3.test(s); }
      case 'scan': {
        var re4 = this.reArg(a[0], true), res2 = [], m4;
        while ((m4 = re4.exec(s))) { res2.push(m4.length > 1 ? m4.slice(1).map(function (x) { return x === undefined ? null : x; }) : m4[0]); if (m4[0] === '') re4.lastIndex++; }
        if (blk) { res2.forEach(function (x) { self.callBlock(blk, [x]); }); return s; }
        return res2;
      }
      case 'concat': case '<<': return s + a.map(function (x) { return typeof x === 'bigint' ? String.fromCodePoint(Number(x)) : self.str(x); }).join('');
      case 'prepend': return a.map(function (x) { return self.str(x); }).join('') + s;
      case 'insert': { var at = this.idx(a[0]); if (at < 0) at += s.length + 1; return s.slice(0, at) + this.str(a[1]) + s.slice(at); }
      case 'replace': return this.str(a[0]);
      case 'casecmp': { var x1 = s.toLowerCase(), y1 = this.str(a[0]).toLowerCase(); return x1 < y1 ? -1n : x1 > y1 ? 1n : 0n; }
      case 'casecmp?': return s.toLowerCase() === this.str(a[0]).toLowerCase();
      case 'partition': { var sepp = a[0]; if (sepp instanceof RegExp) { var mp = new RegExp(sepp.source, sepp.flags.replace('g', '')).exec(s); if (!mp) return [s, '', '']; return [s.slice(0, mp.index), mp[0], s.slice(mp.index + mp[0].length)]; } var pi = s.indexOf(sepp); return pi < 0 ? [s, '', ''] : [s.slice(0, pi), sepp, s.slice(pi + sepp.length)]; }
      case 'rpartition': { var ri = s.lastIndexOf(a[0]); return ri < 0 ? ['', '', s] : [s.slice(0, ri), a[0], s.slice(ri + a[0].length)]; }
      case 'each_with_index': case 'each_char_with_index': return NOTFOUND;
      case 'encoding': return 'UTF-8';
      case 'force_encoding': case 'encode': case 'unicode_normalize': case 'scrub': case 'b': return s;
      case 'valid_encoding?': return true;
      case 'ascii_only?': return /^[\x00-\x7f]*$/.test(s);
      case 'unpack': case 'unpack1': return NOTFOUND;
      case 'crypt': return s;
      case 'between?': return s >= this.str(a[0]) && s <= this.str(a[1]);
      case 'hash': return BigInt(hk(s).length);
      case 'freeze': case 'dup': case '+@': case '-@': case 'itself': case 'clone': return s;
      case 'frozen?': return false;
      case 'delete_prefix': return s.startsWith(this.str(a[0])) ? s.slice(this.str(a[0]).length) : s;
      case 'delete_suffix': return s.endsWith(this.str(a[0])) ? s.slice(0, s.length - this.str(a[0]).length) : s;
      case 'each_grapheme_cluster': case 'grapheme_clusters': return Array.from(s);
      case 'squish': return s.trim().replace(/\s+/g, ' ');
      case 'unicode?': return true;
    }
    // bang methods: work on a copy; the caller assigns back (see evalCall)
    if (name.endsWith('!') && STR_BANG[name]) {
      var r = this.strMethod(s, name.slice(0, -1), a, blk, frame);
      return new BangResult(r, r === s ? null : r);
    }
    return NOTFOUND;
  };
  var STR_BANG = {}; 'upcase! downcase! capitalize! swapcase! reverse! strip! lstrip! rstrip! chomp! chop! squeeze! tr! delete! succ! next! replace! slice!'.split(' ').forEach(function (k) { STR_BANG[k] = 1; });
  function BangResult(value, ret) { this.value = value; this.ret = ret; }
  function expandTr(s) { return s.replace(/(.)-(.)/g, function (m, a, b) { var r = ''; for (var c = a.charCodeAt(0); c <= b.charCodeAt(0); c++) r += String.fromCharCode(c); return r; }); }

  IP.symMethod = function (s, name, a) {
    switch (name) {
      case 'to_s': case 'id2name': case 'name': return s.name;
      case 'to_sym': return s;
      case 'to_proc': return this.symProc(s);
      case 'inspect': return symInspect(s.name);
      case 'length': case 'size': return BigInt(s.name.length);
      case 'upcase': return sym(s.name.toUpperCase());
      case 'downcase': return sym(s.name.toLowerCase());
      case 'capitalize': return sym(s.name.charAt(0).toUpperCase() + s.name.slice(1).toLowerCase());
      case '<=>': return a[0] instanceof RSym ? (s.name < a[0].name ? -1n : s.name > a[0].name ? 1n : 0n) : null;
      case '==': case '===': return s === a[0];
      case '[]': return this.strIndex(s.name, a);
      case 'start_with?': return s.name.startsWith(this.str(a[0]));
      case 'end_with?': return s.name.endsWith(this.str(a[0]));
      case 'empty?': return !s.name;
    }
    return NOTFOUND;
  };
  IP.nilMethod = function (name, a) {
    switch (name) {
      case 'to_s': return ''; case 'to_a': return []; case 'to_i': return 0n; case 'to_f': return 0; case 'to_h': return new RHash();
      case 'inspect': return 'nil'; case 'nil?': return true; case '&': return false; case '|': return this.truthy(a[0]);
      case '==': return a[0] === null || a[0] === undefined;
    }
    return NOTFOUND;
  };
  IP.boolMethod = function (b, name, a) {
    switch (name) {
      case 'to_s': case 'inspect': return String(b);
      case '&': return b && this.truthy(a[0]);
      case '|': return b || this.truthy(a[0]);
      case '^': return b !== this.truthy(a[0]);
      case '!': return !b;
      case '==': case '===': return a[0] === b;
    }
    return NOTFOUND;
  };
  IP.procMethod = function (p, name, a, blk) {
    switch (name) {
      case 'call': case '()': case 'yield': case '[]': case '===': return this.callBlock(p, a, blk);
      case 'to_proc': return p;
      case 'lambda?': return !!p.isLambda;
      case 'arity': { if (p.native) return BigInt(p.arity === undefined ? -1 : p.arity); var ps = p.fn.params, req = ps.filter(function (x) { return x.type === 'req'; }).length, opt = ps.some(function (x) { return x.type === 'opt' || x.type === 'rest'; }); return BigInt(opt || (!p.isLambda && ps.some(function (x) { return x.type === 'opt'; })) ? -(req + 1) : req); }
      case 'parameters': return p.fn ? p.fn.params.map(function (x) { return [sym(x.type), sym(x.name || '')]; }) : [];
      case 'curry': {
        var self = this, n = a.length ? this.idx(a[0]) : (p.fn ? p.fn.params.filter(function (x) { return x.type === 'req'; }).length : 1);
        var make = function (got) { return self.nativeProc(function () { var all = got.concat(Array.prototype.slice.call(arguments)); return all.length >= n ? self.callBlock(p, all) : make(all); }); };
        return make([]);
      }
      case '>>': case '<<': { var self2 = this, f = p, g = a[0]; return this.nativeProc(function () { var args = Array.prototype.slice.call(arguments); return name === '>>' ? self2.callValue(g, [self2.callBlock(f, args)]) : self2.callBlock(f, [self2.callValue(g, args)]); }); }
    }
    return NOTFOUND;
  };
  IP.callValue = function (f, args) { if (f instanceof RProc) return this.callBlock(f, args); return this.callMethod(f, 'call', args, null, true); };
  IP.regexMethod = function (re, name, a) {
    switch (name) {
      case 'match': { var m = new RegExp(re.source, re.flags.replace('g', '')).exec(this.str(a[0])); this.setLastMatch(m); return m ? this.matchData(m) : null; }
      case 'match?': return new RegExp(re.source, re.flags.replace('g', '')).test(this.str(a[0]));
      case '=~': return this.matchOp(a[0], re);
      case '===': return typeof a[0] === 'string' && new RegExp(re.source, re.flags.replace('g', '')).test(a[0]);
      case 'source': return re.source;
      case 'to_s': case 'inspect': return this.inspect(re);
    }
    return NOTFOUND;
  };
  IP.robjMethod = function (o, name, a, blk, frame) {
    var self = this, C = this.C;
    if (o.cls === C.MatchData || o.m) {
      var m = o.m;
      switch (name) {
        case '[]': { var k = a[0]; if (typeof k === 'string' || k instanceof RSym) { var gname = this.str(k); return m.groups && m.groups[gname] !== undefined ? m.groups[gname] : null; } var v = m[this.idx(k)]; return v === undefined ? null : v; }
        case 'to_a': return Array.from(m).map(function (x) { return x === undefined ? null : x; });
        case 'captures': return Array.from(m).slice(1).map(function (x) { return x === undefined ? null : x; });
        case 'named_captures': { var h = new RHash(); if (m.groups) for (var g in m.groups) h.set(g, m.groups[g] === undefined ? null : m.groups[g]); return h; }
        case 'pre_match': return m.input.slice(0, m.index);
        case 'post_match': return m.input.slice(m.index + m[0].length);
        case 'begin': return BigInt(m.index);
        case 'to_s': return m[0];
        case 'names': return m.groups ? Object.keys(m.groups) : [];
      }
    }
    if (this.isA(o, C.Exception)) {
      switch (name) {
        case 'message': case 'to_s': return o.msg === undefined || o.msg === null ? o.cls.name : this.str(o.msg);
        case 'full_message': return 'main.rb:' + o.line + ': ' + this.str(o.msg) + ' (' + o.cls.name + ')';
        case 'backtrace': return ['main.rb:' + (o.line || 0) + ":in '" + (o.where || '<main>') + "'"];
        case 'set_backtrace': return null;
        case 'cause': return o.cause || null;
        case 'exception': return o;
        case 'result': return o.result === undefined ? null : o.result;
      }
    }
    if (o.setH) {
      var sh = o.setH;
      switch (name) {
        case 'add': case '<<': sh.set(a[0], true); return o;
        case 'add?': if (sh.has(a[0])) return null; sh.set(a[0], true); return o;
        case 'delete': sh.del(a[0]); return o;
        case 'include?': case 'member?': case '===': case 'contain?': return sh.has(a[0]);
        case 'size': case 'length': case 'count': if (blk) break; return BigInt(sh.size);
        case 'empty?': return sh.size === 0;
        case 'to_a': return sh.keys();
        case 'each': sh.keys().forEach(function (x) { self.callBlock(blk, [x]); }); return o;
        case 'inspect': case 'to_s': return '#<Set: {' + sh.keys().map(function (x) { return self.inspect(x); }).join(', ') + '}>';
        case '|': case 'union': case '+': { var u = this.newObject(C.Set, [sh.keys().concat(this.toA(a[0]))]); return u; }
        case '&': case 'intersection': { var other = this.toA(a[0]); return this.newObject(C.Set, [sh.keys().filter(function (x) { return other.some(function (y) { return self.eq(x, y); }); })]); }
        case '-': case 'difference': { var oth = this.toA(a[0]); return this.newObject(C.Set, [sh.keys().filter(function (x) { return !oth.some(function (y) { return self.eq(x, y); }); })]); }
        case 'subset?': case '<=': { var sup = a[0].setH; return sh.keys().every(function (x) { return sup.has(x); }); }
        case 'superset?': case '>=': return a[0].setH.keys().every(function (x) { return sh.has(x); });
        case '==': return a[0] instanceof RObj && a[0].setH && a[0].setH.size === sh.size && sh.keys().every(function (x) { return a[0].setH.has(x); });
        case 'to_set': return o;
      }
      if (ENUM_NAMES[name]) return this.arrMethod(sh.keys(), name, a, blk);
    }
    if (o.time) {
      var d = o.time;
      switch (name) {
        case 'year': return BigInt(d.getFullYear()); case 'month': case 'mon': return BigInt(d.getMonth() + 1); case 'day': case 'mday': return BigInt(d.getDate());
        case 'hour': return BigInt(d.getHours()); case 'min': return BigInt(d.getMinutes()); case 'sec': return BigInt(d.getSeconds());
        case 'wday': return BigInt(d.getDay()); case 'yday': return BigInt(Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5));
        case 'to_i': return BigInt(Math.floor(d.getTime() / 1000)); case 'to_f': return d.getTime() / 1000;
        case '-': return (d.getTime() - (a[0].time ? a[0].time.getTime() : Number(a[0]) * 1000)) / 1000;
        case 'to_s': case 'inspect': return d.toISOString().replace('T', ' ').slice(0, 19) + ' +0000';
        case 'strftime': return strftime(this.str(a[0]), d);
        case 'monday?': return d.getDay() === 1; case 'saturday?': return d.getDay() === 6; case 'sunday?': return d.getDay() === 0;
      }
    }
    if (o.cls === C.Random) { if (name === 'rand') return KERNEL.rand.call(this, a); }
    if (o.cls && o.cls.structFields || (o.cls && this.structFields(o.cls).length)) {
      var fields = this.structFields(o.cls);
      if (name === 'to_s' || name === 'inspect') return this.inspect(o);
      if (name === '==') return a[0] instanceof RObj && a[0].cls === o.cls && fields.every(function (f) { return self.eq(o.iv.get('@' + f), a[0].iv.get('@' + f)); });
      if (name === 'to_a' || name === 'deconstruct' || name === 'values') return fields.map(function (f) { return o.iv.get('@' + f); });
      if (name === 'to_h') return hashOf(fields.map(function (f) { return [sym(f), o.iv.get('@' + f)]; }));
      if (name === 'members') return fields.map(sym);
    }
    if (o.isMain && (name === 'to_s' || name === 'inspect')) return 'main';
    return NOTFOUND;
  };
  function strftime(f, d) {
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], mons = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return f.replace(/%([YmdHMSyBbAaIpjeL%-]|-d|-m)/g, function (m, c) {
      switch (c) {
        case 'Y': return d.getFullYear(); case 'y': return p2(d.getFullYear() % 100); case 'm': return p2(d.getMonth() + 1); case 'd': return p2(d.getDate());
        case 'e': return (d.getDate() < 10 ? ' ' : '') + d.getDate(); case '-d': return d.getDate(); case '-m': return d.getMonth() + 1;
        case 'H': return p2(d.getHours()); case 'I': return p2(d.getHours() % 12 || 12); case 'M': return p2(d.getMinutes()); case 'S': return p2(d.getSeconds());
        case 'p': return d.getHours() < 12 ? 'AM' : 'PM'; case 'B': return mons[d.getMonth()]; case 'b': return mons[d.getMonth()].slice(0, 3);
        case 'A': return days[d.getDay()]; case 'a': return days[d.getDay()].slice(0, 3); case 'j': return ('00' + Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5)).slice(-3);
        case 'L': return ('00' + d.getMilliseconds()).slice(-3); case '%': return '%';
      }
      return m;
    });
  }
  IP.classMethod = function (c, name, a, blk, frame) {
    var self = this, C = this.C;
    if (c === C.Math) {
      var x = a.length ? this.num(a[0]) : 0;
      switch (name) {
        case 'sqrt': if (x < 0) throw this.err('ArgumentError', 'Numerical argument is out of domain - "sqrt"'); return Math.sqrt(x);
        case 'cbrt': return Math.cbrt(x); case 'sin': return Math.sin(x); case 'cos': return Math.cos(x); case 'tan': return Math.tan(x);
        case 'asin': return Math.asin(x); case 'acos': return Math.acos(x); case 'atan': return Math.atan(x); case 'atan2': return Math.atan2(x, this.num(a[1]));
        case 'log': return a.length > 1 ? Math.log(x) / Math.log(this.num(a[1])) : Math.log(x); case 'log2': return Math.log2(x); case 'log10': return Math.log10(x);
        case 'exp': return Math.exp(x); case 'pow': return Math.pow(x, this.num(a[1])); case 'hypot': return Math.hypot(x, this.num(a[1])); case 'floor': return Math.floor(x);
      }
    }
    if (c === C.Integer && name === 'sqrt') { var n = this.toInt(a[0]); if (n < 0n) throw this.err('Math::DomainError' in C ? 'ArgumentError' : 'ArgumentError', 'Numerical argument is out of domain - "isqrt"'); var r = BigInt(Math.floor(Math.sqrt(Number(n)))); while (r * r > n) r--; while ((r + 1n) * (r + 1n) <= n) r++; return r; }
    if (c === C.Time && (name === 'now' || name === 'at')) { var t = new RObj(C.Time); t.time = name === 'now' ? new Date() : new Date(Number(a[0]) * 1000); return t; }
    if (c === C.Random && name === 'rand') return KERNEL.rand.call(this, a);
    if (c === C.Random && name === 'new_seed') return BigInt(Math.floor(Math.random() * 1e15));
    if (c === C.Process && name === 'clock_gettime') return performance.now() / 1000;
    switch (name) {
      case 'new': return this.newObject(c, a, blk);
      case 'name': case 'to_s': case 'inspect': return c.name;
      case 'class': return c.isModule ? C.Module : C.Class;
      case 'superclass': return c.superclass;
      case 'ancestors': return this.ancestors(c);
      case 'instance_methods': case 'public_instance_methods': {
        var out = [];
        var list = a.length && a[0] === false ? [c] : this.ancestors(c).filter(function (k) { return k !== C.Object && k !== C.Kernel && k !== C.BasicObject; });
        list.forEach(function (k) { for (var mn in k.methods) if (k.methods[mn].vis !== 'private' && out.indexOf(mn) < 0) out.push(mn); });
        return out.map(sym);
      }
      case 'private_instance_methods': { var out2 = []; for (var mn2 in c.methods) if (c.methods[mn2].vis === 'private') out2.push(sym(mn2)); return out2; }
      case 'method_defined?': case 'public_method_defined?': return !!this.findMethod(c, this.str(a[0]));
      case 'instance_method': return sym(this.str(a[0]));
      case 'const_get': return this.lookupConst(this.str(a[0]), { self: c, defTarget: c });
      case 'const_set': c.consts[this.str(a[0])] = a[1]; return a[1];
      case 'constants': return Object.keys(c.consts).map(sym);
      case 'class_variable_get': return c.cvars[this.str(a[0])];
      case 'class_variable_set': c.cvars[this.str(a[0])] = a[1]; return a[1];
      case 'class_variables': return Object.keys(c.cvars).map(sym);
      case '===': return this.isA(a[0], c);
      case '==': return c === a[0];
      case '<': return c !== a[0] && this.subclassOf(c, a[0]) ? true : this.subclassOf(a[0], c) ? false : null;
      case '<=': return this.subclassOf(c, a[0]);
      case '>': return c !== a[0] && this.subclassOf(a[0], c);
      case 'include?': return this.ancestors(c).indexOf(a[0]) >= 0 && c !== a[0];
      case 'included_modules': return this.ancestors(c).filter(function (k) { return k.isModule; });
      case 'instance_variable_get': { var v = c.iv.get(this.str(a[0])); return v === undefined ? null : v; }
      case 'instance_variable_set': c.iv.set(this.str(a[0]), a[1]); return a[1];
      case 'members': return this.structFields(c).map(sym);
      case 'class_eval': case 'module_eval': case 'class_exec': { var fr = this.newFrame(c, c, null, [], null); fr.defTarget = c; return this.callBlock(blk, [c], undefined, c, fr); }
      case 'attr_accessor': case 'attr_reader': case 'attr_writer': case 'include': case 'extend': case 'define_method': case 'private': case 'public': case 'protected': case 'module_function': case 'alias_method': case 'attr': case 'private_constant': case 'private_class_method': case 'prepend': {
        var fr2 = frame && frame.defTarget === c ? frame : (function () { var f = self.newFrame(c, c, null, [], null); f.defTarget = c; return f; })();
        return KERNEL[name].call(this, a, blk, fr2, c);
      }
      case 'hash': return BigInt(c.id);
      case 'freeze': return c;
      case 'allocate': return new RObj(c);
      case 'module_function_': return null;
      case 'exception': return this.newObject(c, a, blk);
    }
    if (c === C.Comparable || c === C.Kernel) return NOTFOUND;
    return NOTFOUND;
  };
  IP.enumMethod = function (en, name, a, blk) {
    var self = this;
    switch (name) {
      case 'with_index': case 'each_with_index': case 'with_object': case 'each_with_object': {
        if (!blk) return new REnum(en, name, a);
        if (name === 'with_object' || name === 'each_with_object') { var memo = a[0]; this.callMethod(en.recv, en.meth, en.args, this.nativeProc(function () { var x = arguments.length === 1 ? arguments[0] : Array.prototype.slice.call(arguments); return self.callBlock(blk, [x, memo]); }), true); return memo; }
        var i = name === 'with_index' && a.length && a[0] !== null ? this.toInt(a[0]) : 0n;
        return this.callMethod(en.recv, en.meth, en.args, this.nativeProc(function () { var x = arguments.length === 1 ? arguments[0] : Array.prototype.slice.call(arguments); var r = self.callBlock(blk, [x, i]); i++; return r; }), true);
      }
      case 'each': if (!blk) return en; return this.callMethod(en.recv, en.meth, en.args, blk, true);
      case 'next': { if (en.recv === null && en.meth === 'loop') throw this.err('StopIteration', 'iteration reached an end'); en.buf = en.buf || this.enumToA(en); en.pos = en.pos || 0; if (en.pos >= en.buf.length) throw this.err('StopIteration', 'iteration reached an end'); return en.buf[en.pos++]; }
      case 'peek': { en.buf = en.buf || this.enumToA(en); en.pos = en.pos || 0; if (en.pos >= en.buf.length) throw this.err('StopIteration', 'iteration reached an end'); return en.buf[en.pos]; }
      case 'rewind': en.pos = 0; return en;
      case 'size': return en.meth === 'loop' ? Infinity : BigInt(this.enumToA(en).length);
      case 'inspect': case 'to_s': return '#<Enumerator: ' + this.inspect(en.recv) + ':' + en.meth + (en.args.length ? '(' + en.args.map(function (x) { return self.inspect(x); }).join(', ') + ')' : '') + '>';
      case 'lazy': return en;
      case 'force': return this.enumToA(en);
    }
    if (en.meth === 'loop' && (name === 'take' || name === 'first')) return NOTFOUND;
    return this.arrMethod(this.enumToA(en), name, a, blk, true);
  };

  IP.rangeMethod = function (r, name, a, blk) {
    var self = this;
    switch (name) {
      case 'first': case 'begin': case 'min': case 'last': case 'end': case 'max':
        if (name === 'begin') return r.b;
        if (name === 'end') return r.e;
        if (!a.length && !blk) {
          if (name === 'first') { if (r.b === null) throw this.err('RangeError', 'cannot get the first element of beginless range'); return r.b; }
          if (name === 'last') return r.e;
          if (name === 'min') return this.cmp(r.b, r.e) > 0 || (r.excl && this.cmp(r.b, r.e) === 0) ? null : r.b;
          if (name === 'max') { if (this.cmp(r.b, r.e) > 0) return null; if (r.excl) { if (typeof r.e === 'bigint') return r.e - 1n; throw this.err('TypeError', 'cannot exclude non Integer end value'); } return r.e; }
        }
        if (name === 'first' && r.e === null) { var n = this.idx(a[0]), o = []; for (var k = 0; k < n; k++) o.push(r.b + BigInt(k)); return o; }
        break;
      case 'each': {
        if (!blk) return new REnum(r, 'each', []);
        if (r.e === null && typeof r.b === 'bigint') { for (var i = r.b; ; i++) { this.tick(); this.callBlock(blk, [i]); } }
        if (typeof r.b === 'bigint' && (typeof r.e === 'bigint' || typeof r.e === 'number')) {
          var end = typeof r.e === 'number' ? BigInt(Math.floor(r.e)) : r.e;
          if (r.excl && typeof r.e === 'bigint') end -= 1n;
          for (var j = r.b; j <= end; j++) { this.tick(); this.callBlock(blk, [j]); }
          return r;
        }
        this.rangeToA(r).forEach(function (x) { self.tick(); self.callBlock(blk, [x]); });
        return r;
      }
      case 'reverse_each': { var arr = this.rangeToA(r).reverse(); arr.forEach(function (x) { self.callBlock(blk, [x]); }); return r; }
      case 'step': case '%': {
        var st = a[0], vals = [];
        if (typeof r.b === 'bigint' && typeof st === 'bigint') { var e = r.e; for (var q = r.b; e === null || (r.excl ? q < e : q <= e); q += st) { vals.push(q); if (vals.length > 1e7) break; } }
        else { var b = Number(r.b), e2 = Number(r.e), s2 = Number(st), cnt = Math.floor((e2 - b) / s2 + 1e-9); for (var z = 0; z <= cnt; z++) { var v = b + z * s2; if (r.excl && v >= e2) break; vals.push(Number(v.toPrecision(15))); } }
        if (!blk) return new REnum(vals, 'each', []);
        vals.forEach(function (x) { self.callBlock(blk, [x]); });
        return r;
      }
      case 'include?': case 'member?': case '===': case 'cover?':
        if (a[0] instanceof RRange) return this.rangeInclude(r, a[0].b) && this.rangeInclude(r, a[0].e);
        return this.rangeInclude(r, a[0]);
      case 'to_a': case 'to_ary': case 'entries': return this.rangeToA(r);
      case 'size': case 'count':
        if (name === 'count' && (a.length || blk)) break;
        if (typeof r.b === 'bigint' && r.e === null) return Infinity;
        if (typeof r.b === 'bigint' && typeof r.e === 'bigint') { var sz = r.e - r.b + (r.excl ? 0n : 1n); return sz < 0n ? 0n : sz; }
        if (name === 'size' && typeof r.b !== 'bigint') { if (typeof r.b === 'number') return BigInt(Math.max(0, Math.floor(Number(r.e) - r.b) + (r.excl ? 0 : 1))); return null; }
        break;
      case 'sum':
        if (!blk && typeof r.b === 'bigint' && typeof r.e === 'bigint' && !a.length) { var hi = r.excl ? r.e - 1n : r.e; if (hi < r.b) return 0n; return (r.b + hi) * (hi - r.b + 1n) / 2n; }
        break;
      case 'exclude_end?': return r.excl;
      case 'to_s': return this.str(r.b) + (r.excl ? '...' : '..') + this.str(r.e);
      case 'inspect': return this.inspect(r);
      case '==': case 'eql?': return a[0] instanceof RRange && this.eq(r, a[0]);
      case 'hash': return BigInt(hk(r).length);
      case 'dup': return r;
      case 'lazy': return r;
    }
    if (r.e === null && (name === 'map' || name === 'select' || name === 'take_while' || name === 'find' || name === 'detect' || name === 'each_slice')) {
      if (name === 'find' || name === 'detect') { for (var ii = r.b; ; ii++) { this.tick(); if (this.truthy(this.callBlock(blk, [ii]))) return ii; } }
      if (name === 'take_while') { var tw = []; for (var jj = r.b; ; jj++) { this.tick(); if (!this.truthy(this.callBlock(blk, [jj]))) return tw; tw.push(jj); } }
    }
    return this.arrMethod(this.rangeToA(r), name, a, blk, true);
  };

  IP.hashFetchDefault = function (h, k) {
    if (h.defProc) return this.callBlock(h.defProc, [h, k]);
    return h.def;
  };
  IP.hashMethod = function (h, name, a, blk) {
    var self = this;
    var yieldPair = function (p) { return self.callBlock(blk, [p]); };
    switch (name) {
      case '[]': { var v = h.get(a[0]); return v === undefined ? this.hashFetchDefault(h, a[0]) : v; }
      case '[]=': case 'store': this.checkFrozen(h); h.set(a[0], a[1]); return a[1];
      case 'fetch': {
        var fv = h.get(a[0]);
        if (fv !== undefined) return fv;
        if (blk) return this.callBlock(blk, [a[0]]);
        if (a.length > 1) return a[1];
        throw this.err('KeyError', 'key not found: ' + this.inspect(a[0]));
      }
      case 'dig': { var cur = h; for (var i = 0; i < a.length; i++) { if (cur === null || cur === undefined) return null; cur = this.callMethod(cur, '[]', [a[i]], null, true); } return cur === undefined ? null : cur; }
      case 'key?': case 'has_key?': case 'include?': case 'member?': return h.has(a[0]);
      case 'value?': case 'has_value?': return h.vals().some(function (x) { return self.eq(x, a[0]); });
      case 'key': { var ps = h.pairs(); for (var k = 0; k < ps.length; k++) if (this.eq(ps[k][1], a[0])) return ps[k][0]; return null; }
      case 'keys': return h.keys();
      case 'values': return h.vals();
      case 'values_at': return a.map(function (k) { var v2 = h.get(k); return v2 === undefined ? self.hashFetchDefault(h, k) : v2; });
      case 'fetch_values': return a.map(function (k) { return self.hashMethod(h, 'fetch', [k], blk); });
      case 'length': case 'size': return BigInt(h.size);
      case 'count': if (!a.length && !blk) return BigInt(h.size); break;
      case 'empty?': return h.size === 0;
      case 'each': case 'each_pair': if (!blk) return new REnum(h, 'each', []); h.pairs().forEach(function (p) { self.tick(); yieldPair(p); }); return h;
      case 'each_key': h.keys().forEach(function (k2) { self.callBlock(blk, [k2]); }); return h;
      case 'each_value': h.vals().forEach(function (v3) { self.callBlock(blk, [v3]); }); return h;
      case 'delete': { this.checkFrozen(h); if (!h.has(a[0])) return blk ? this.callBlock(blk, [a[0]]) : null; return h.del(a[0]); }
      case 'delete_if': case 'reject!': { var removed = false; h.pairs().forEach(function (p) { if (self.truthy(yieldPair(p))) { h.del(p[0]); removed = true; } }); return name === 'reject!' && !removed ? null : h; }
      case 'keep_if': case 'select!': case 'filter!': h.pairs().forEach(function (p) { if (!self.truthy(yieldPair(p))) h.del(p[0]); }); return h;
      case 'select': case 'filter': if (!blk) return new REnum(h, name, []); return hashOf(h.pairs().filter(function (p) { return self.truthy(yieldPair(p)); }));
      case 'reject': return hashOf(h.pairs().filter(function (p) { return !self.truthy(yieldPair(p)); }));
      case 'partition': { var y = [], n = []; h.pairs().forEach(function (p) { (self.truthy(yieldPair(p)) ? y : n).push(p); }); return [y, n]; }
      case 'merge': case 'update': case 'merge!': {
        var target = name === 'merge' ? hashOf(h.pairs()) : h;
        if (name === 'merge') { target.def = h.def; target.defProc = h.defProc; }
        a.forEach(function (o) { o.pairs().forEach(function (p) { if (blk && target.has(p[0])) target.set(p[0], self.callBlock(blk, [p[0], target.get(p[0]), p[1]])); else target.set(p[0], p[1]); }); });
        return target;
      }
      case 'to_a': return h.pairs();
      case 'to_h': if (!blk) return h; return hashOf(h.pairs().map(function (p) { var r = yieldPair(p); return r; }));
      case 'to_s': case 'inspect': return this.inspect(h);
      case 'transform_values': return hashOf(h.pairs().map(function (p) { return [p[0], self.callBlock(blk, [p[1]])]; }));
      case 'transform_keys': return hashOf(h.pairs().map(function (p) { return [a.length && a[0] instanceof RHash ? (a[0].get(p[0]) === undefined ? p[0] : a[0].get(p[0])) : self.callBlock(blk, [p[0]]), p[1]]; }));
      case 'transform_values!': h.pairs().forEach(function (p) { h.set(p[0], self.callBlock(blk, [p[1]])); }); return h;
      case 'invert': return hashOf(h.pairs().map(function (p) { return [p[1], p[0]]; }));
      case 'default': return h.def;
      case 'default=': h.def = a[0]; return a[0];
      case 'clear': h.m.clear(); return h;
      case 'sort': if (!blk) return this.arrMethod(h.pairs(), 'sort', a, blk); break;
      case 'slice': return hashOf(a.filter(function (k3) { return h.has(k3); }).map(function (k3) { return [k3, h.get(k3)]; }));
      case 'except': return hashOf(h.pairs().filter(function (p) { return !a.some(function (k4) { return self.eq(k4, p[0]); }); }));
      case 'filter_map': return h.pairs().map(function (p) { return yieldPair(p); }).filter(function (x) { return self.truthy(x); });
      case 'sum': if (!blk) break; break;
      case 'compact': return hashOf(h.pairs().filter(function (p) { return p[1] !== null; }));
      case 'any?': if (!blk) return h.size > 0; return h.pairs().some(function (p) { return self.truthy(yieldPair(p)); });
      case 'all?': return h.pairs().every(function (p) { return self.truthy(yieldPair(p)); });
      case 'none?': return !h.pairs().some(function (p) { return self.truthy(yieldPair(p)); });
      case 'find': case 'detect': { var ps2 = h.pairs(); for (var z = 0; z < ps2.length; z++) if (this.truthy(yieldPair(ps2[z]))) return ps2[z]; return null; }
      case 'map': case 'collect': case 'flat_map': if (!blk) return new REnum(h, name, []); { var mres = h.pairs().map(function (p) { return yieldPair(p); }); return name === 'flat_map' ? [].concat.apply([], mres.map(function (x) { return Array.isArray(x) ? x : [x]; })) : mres; }
      case 'group_by': { var g = new RHash(); h.pairs().forEach(function (p) { var key = yieldPair(p); var cur2 = g.get(key); if (!cur2) g.set(key, cur2 = []); cur2.push(p); }); return g; }
      case '==': case 'eql?': return this.eq(h, a[0]);
      case 'compare_by_identity': return h;
      case 'freeze': h.frozen = true; return h;
      case 'first': if (!a.length) { var f = h.pairs()[0]; return f || null; } return h.pairs().slice(0, this.idx(a[0]));
      case 'hash': return BigInt(hk(h).length);
      case 'to_proc': return this.toProc(h);
      case 'deconstruct_keys': return h;
      case 'default_proc': return h.defProc;
    }
    return this.arrMethod(h.pairs(), name, a, blk, true);
  };

  IP.arrIndex = function (arr, a) {
    var x = a[0], len = arr.length;
    if (x instanceof RRange) {
      var st = x.b === null ? 0 : this.idx(x.b), en = x.e === null ? len - 1 : this.idx(x.e);
      if (st < 0) st += len; if (en < 0) en += len;
      if (st < 0 || st > len) return null;
      return arr.slice(st, (x.excl && x.e !== null) ? en : en + 1);
    }
    var i = this.idx(x);
    if (a.length > 1) { var l = this.idx(a[1]); if (i < 0) i += len; if (i < 0 || i > len || l < 0) return null; return arr.slice(i, i + l); }
    if (i < 0) i += len;
    var v = arr[i];
    return v === undefined ? null : v;
  };
  IP.sortCmp = function (blk) {
    var self = this;
    if (blk) return function (x, y) { var r = self.callBlock(blk, [x, y]); if (r === null) throw self.err('ArgumentError', 'comparison of ' + self.realClass(x).name + ' with ' + self.realClass(y).name + ' failed'); return Number(r); };
    return function (x, y) { return self.cmpOrFail(x, y); };
  };
  IP.arrMethod = function (arr, name, a, blk, fromEnum) {
    var self = this;
    var cb = function (x, extra) { return self.callBlock(blk, extra === undefined ? [x] : [x, extra]); };
    var needBlock = function () { if (!blk) throw self.err('LocalJumpError', 'no block given (yield)'); };
    switch (name) {
      case 'length': case 'size': return BigInt(arr.length);
      case 'empty?': return arr.length === 0;
      case 'any?': if (a.length) return arr.some(function (x) { return self.caseEq(a[0], x); }); return blk ? arr.some(function (x) { return self.truthy(cb(x)); }) : arr.some(function (x) { return self.truthy(x); });
      case 'all?': if (a.length) return arr.every(function (x) { return self.caseEq(a[0], x); }); return blk ? arr.every(function (x) { return self.truthy(cb(x)); }) : arr.every(function (x) { return self.truthy(x); });
      case 'none?': if (a.length) return !arr.some(function (x) { return self.caseEq(a[0], x); }); return blk ? !arr.some(function (x) { return self.truthy(cb(x)); }) : !arr.some(function (x) { return self.truthy(x); });
      case 'one?': return (blk ? arr.filter(function (x) { return self.truthy(cb(x)); }) : arr.filter(function (x) { return a.length ? self.caseEq(a[0], x) : self.truthy(x); })).length === 1;
      case 'first': if (!a.length) return arr.length ? arr[0] : null; return arr.slice(0, this.idx(a[0]));
      case 'last': if (!a.length) return arr.length ? arr[arr.length - 1] : null; var nl = this.idx(a[0]); return nl ? arr.slice(-nl) : [];
      case 'push': case 'append': this.checkFrozen(arr); arr.push.apply(arr, a); return arr;
      case '<<': this.checkFrozen(arr); arr.push(a[0]); return arr;
      case 'pop': this.checkFrozen(arr); if (a.length) return arr.splice(Math.max(0, arr.length - this.idx(a[0]))); return arr.length ? arr.pop() : null;
      case 'shift': this.checkFrozen(arr); if (a.length) return arr.splice(0, this.idx(a[0])); return arr.length ? arr.shift() : null;
      case 'unshift': case 'prepend': this.checkFrozen(arr); arr.unshift.apply(arr, a); return arr;
      case 'insert': { this.checkFrozen(arr); var at = this.idx(a[0]); if (at < 0) at += arr.length + 1; while (arr.length < at) arr.push(null); arr.splice.apply(arr, [at, 0].concat(a.slice(1))); return arr; }
      case 'concat': a.forEach(function (x) { arr.push.apply(arr, x); }); return arr;
      case '+': case '-': case '*': case '&': case '|': case '<=>': return this.binop(name, arr, a[0]);
      case '==': case 'eql?': return this.eq(arr, a[0]);
      case '[]': case 'slice': return this.arrIndex(arr, a);
      case 'at': return this.arrIndex(arr, [a[0]]);
      case '[]=': {
        this.checkFrozen(arr);
        if (a.length === 3 || a[0] instanceof RRange) {
          var st, ln, val = a[a.length - 1];
          if (a[0] instanceof RRange) { st = this.idx(a[0].b); var en = a[0].e === null ? arr.length - 1 : this.idx(a[0].e); if (en < 0) en += arr.length; ln = en - st + (a[0].excl ? 0 : 1); }
          else { st = this.idx(a[0]); ln = this.idx(a[1]); }
          if (st < 0) st += arr.length;
          while (arr.length < st) arr.push(null);
          arr.splice.apply(arr, [st, Math.max(0, ln)].concat(Array.isArray(val) ? val : [val]));
          return val;
        }
        var ix = this.idx(a[0]);
        if (ix < 0) { ix += arr.length; if (ix < 0) throw this.err('IndexError', 'index ' + (ix - arr.length) + ' too small for array; minimum: -' + arr.length); }
        while (arr.length < ix) arr.push(null);
        arr[ix] = a[1];
        return a[1];
      }
      case 'fetch': { var fi = this.idx(a[0]), fj = fi < 0 ? fi + arr.length : fi; if (fj >= 0 && fj < arr.length) return arr[fj]; if (blk) return cb(a[0]); if (a.length > 1) return a[1]; throw this.err('IndexError', 'index ' + fi + ' outside of array bounds: ' + (-arr.length) + '...' + arr.length); }
      case 'dig': { var cur = arr; for (var di = 0; di < a.length; di++) { if (cur === null || cur === undefined) return null; cur = this.callMethod(cur, '[]', [a[di]], null, true); } return cur === undefined ? null : cur; }
      case 'values_at': return a.map(function (i) { return self.arrIndex(arr, [i]); });
      case 'include?': case 'member?': return arr.some(function (x) { return self.eq(x, a[0]); });
      case 'index': case 'find_index': { for (var i = 0; i < arr.length; i++) if (blk ? this.truthy(cb(arr[i])) : this.eq(arr[i], a[0])) return BigInt(i); return null; }
      case 'rindex': { for (var ri = arr.length - 1; ri >= 0; ri--) if (blk ? this.truthy(cb(arr[ri])) : this.eq(arr[ri], a[0])) return BigInt(ri); return null; }
      case 'each': if (!blk) return new REnum(arr, 'each', []); for (var e = 0; e < arr.length; e++) { this.tick(); cb(arr[e]); } return arr;
      case 'each_with_index': if (!blk) return new REnum(arr, 'each_with_index', []); for (var w = 0; w < arr.length; w++) { this.tick(); this.callBlock(blk, [arr[w], BigInt(w)]); } return arr;
      case 'each_index': for (var w2 = 0; w2 < arr.length; w2++) this.callBlock(blk, [BigInt(w2)]); return arr;
      case 'reverse_each': if (!blk) return new REnum(arr.slice().reverse(), 'each', []); for (var rv = arr.length - 1; rv >= 0; rv--) cb(arr[rv]); return arr;
      case 'each_with_object': { var memo = a[0]; arr.forEach(function (x) { self.callBlock(blk, [x, memo]); }); return memo; }
      case 'map': case 'collect': if (!blk) return new REnum(arr, 'map', []); return arr.map(function (x) { self.tick(); return cb(x); });
      case 'map!': case 'collect!': for (var mi = 0; mi < arr.length; mi++) arr[mi] = cb(arr[mi]); return arr;
      case 'flat_map': case 'collect_concat': { var fm = []; arr.forEach(function (x) { var r = cb(x); if (Array.isArray(r)) fm.push.apply(fm, r); else fm.push(r); }); return fm; }
      case 'filter_map': return arr.map(function (x) { return cb(x); }).filter(function (x) { return self.truthy(x); });
      case 'select': case 'filter': case 'find_all': if (!blk) return new REnum(arr, 'select', []); return arr.filter(function (x) { return self.truthy(cb(x)); });
      case 'select!': case 'keep_if': case 'filter!': { var kept = arr.filter(function (x) { return self.truthy(cb(x)); }); arr.length = 0; arr.push.apply(arr, kept); return arr; }
      case 'reject': if (!blk) return new REnum(arr, 'reject', []); return arr.filter(function (x) { return !self.truthy(cb(x)); });
      case 'reject!': case 'delete_if': { var kept2 = arr.filter(function (x) { return !self.truthy(cb(x)); }); var changed = kept2.length !== arr.length; arr.length = 0; arr.push.apply(arr, kept2); return name === 'reject!' && !changed ? null : arr; }
      case 'partition': { var y = [], n = []; arr.forEach(function (x) { (self.truthy(cb(x)) ? y : n).push(x); }); return [y, n]; }
      case 'find': case 'detect': { for (var f = 0; f < arr.length; f++) if (this.truthy(cb(arr[f]))) return arr[f]; return null; }
      case 'group_by': { var g = new RHash(); arr.forEach(function (x) { var k = cb(x); var l = g.get(k); if (!l) g.set(k, l = []); l.push(x); }); return g; }
      case 'chunk_while': case 'slice_when': {
        var groups = [], curg = [];
        arr.forEach(function (x, i) { if (i === 0) { curg.push(x); return; } var r = self.truthy(self.callBlock(blk, [arr[i - 1], x])); if (name === 'chunk_while' ? r : !r) curg.push(x); else { groups.push(curg); curg = [x]; } });
        if (curg.length) groups.push(curg);
        return groups;
      }
      case 'tally': { var t = new RHash(); arr.forEach(function (x) { t.set(x, (t.get(x) || 0n) + 1n); }); return t; }
      case 'count': if (a.length) return BigInt(arr.filter(function (x) { return self.eq(x, a[0]); }).length); if (blk) return BigInt(arr.filter(function (x) { return self.truthy(cb(x)); }).length); return BigInt(arr.length);
      case 'inject': case 'reduce': {
        var acc, start = 0, op = null;
        if (a.length === 2) { acc = a[0]; op = a[1]; }
        else if (a.length === 1 && (a[0] instanceof RSym) && !blk) { op = a[0]; }
        else if (a.length === 1) acc = a[0];
        if (acc === undefined) { if (!arr.length) return null; acc = arr[0]; start = 1; }
        for (var ii = start; ii < arr.length; ii++) { this.tick(); acc = op ? this.callFn(acc, op.name, [arr[ii]], null, null, this.line, true) : this.callBlock(blk, [acc, arr[ii]]); }
        return acc;
      }
      case 'sum': {
        var s = a.length ? a[0] : 0n;
        for (var si = 0; si < arr.length; si++) { var x = blk ? cb(arr[si]) : arr[si]; s = this.binop('+', s, x); }
        return s;
      }
      case 'min': case 'max': {
        if (!arr.length) return a.length ? [] : null;
        var cmpf = this.sortCmp(blk);
        var sorted = arr.slice().sort(cmpf);
        if (name === 'max') sorted.reverse();
        if (a.length) return sorted.slice(0, this.idx(a[0]));
        return sorted[0];
      }
      case 'min_by': case 'max_by': case 'sort_by': case 'sort_by!': {
        if (!blk) return new REnum(arr, name, a);
        var keyed = arr.map(function (x) { return [cb(x), x]; });
        keyed.sort(function (p, q) { return self.cmpOrFail(p[0], q[0]); });
        var res = keyed.map(function (p) { return p[1]; });
        if (name === 'sort_by!') { arr.length = 0; arr.push.apply(arr, res); return arr; }
        if (name === 'sort_by') return res;
        if (name === 'max_by') res.reverse();
        if (a.length) return res.slice(0, this.idx(a[0]));
        return res.length ? res[0] : null;
      }
      case 'minmax': { var sm = arr.slice().sort(this.sortCmp(blk)); return [sm[0] === undefined ? null : sm[0], sm.length ? sm[sm.length - 1] : null]; }
      case 'sort': return arr.slice().sort(this.sortCmp(blk));
      case 'sort!': { var srt = arr.slice().sort(this.sortCmp(blk)); arr.length = 0; arr.push.apply(arr, srt); return arr; }
      case 'reverse': return arr.slice().reverse();
      case 'reverse!': arr.reverse(); return arr;
      case 'rotate': { if (!arr.length) return []; var rn = a.length ? this.idx(a[0]) : 1; rn = ((rn % arr.length) + arr.length) % arr.length; return arr.slice(rn).concat(arr.slice(0, rn)); }
      case 'uniq': return this.uniq(arr, blk);
      case 'uniq!': { var u = this.uniq(arr, blk); var ch = u.length !== arr.length; arr.length = 0; arr.push.apply(arr, u); return ch ? arr : null; }
      case 'flatten': { var depth = a.length ? this.idx(a[0]) : -1; var fl = function (l, d) { var o = []; l.forEach(function (x) { if (Array.isArray(x) && d !== 0) o.push.apply(o, fl(x, d - 1)); else o.push(x); }); return o; }; return fl(arr, depth); }
      case 'flatten!': { var fl2 = this.arrMethod(arr, 'flatten', a); arr.length = 0; arr.push.apply(arr, fl2); return arr; }
      case 'compact': return arr.filter(function (x) { return x !== null && x !== undefined; });
      case 'compact!': { var c2 = arr.filter(function (x) { return x !== null; }); var chg = c2.length !== arr.length; arr.length = 0; arr.push.apply(arr, c2); return chg ? arr : null; }
      case 'delete': { this.checkFrozen(arr); var found = null, keep = []; arr.forEach(function (x) { if (self.eq(x, a[0])) found = x; else keep.push(x); }); arr.length = 0; arr.push.apply(arr, keep); return found === null && blk ? cb(a[0]) : found; }
      case 'delete_at': { this.checkFrozen(arr); var da = this.idx(a[0]); if (da < 0) da += arr.length; if (da < 0 || da >= arr.length) return null; return arr.splice(da, 1)[0]; }
      case 'slice!': { var sl = this.arrIndex(arr, a); if (sl === null) return null; if (Array.isArray(sl) && (a[0] instanceof RRange || a.length > 1)) { var s0 = a[0] instanceof RRange ? this.idx(a[0].b) : this.idx(a[0]); if (s0 < 0) s0 += arr.length; arr.splice(s0, sl.length); } else { var d0 = this.idx(a[0]); if (d0 < 0) d0 += arr.length; arr.splice(d0, 1); } return sl; }
      case 'clear': this.checkFrozen(arr); arr.length = 0; return arr;
      case 'replace': arr.length = 0; arr.push.apply(arr, a[0]); return arr;
      case 'fill': { if (blk) { for (var fi2 = 0; fi2 < arr.length; fi2++) arr[fi2] = cb(BigInt(fi2)); return arr; } var fs = a.length > 1 ? this.idx(a[1]) : 0, fl3 = a.length > 2 ? this.idx(a[2]) : arr.length - fs; for (var fk = fs; fk < fs + fl3; fk++) arr[fk] = a[0]; return arr; }
      case 'join': return this.arrJoin(arr, a.length ? a[0] : this.globals['$,']);
      case 'to_s': case 'inspect': return this.inspect(arr);
      case 'to_a': case 'entries': case 'to_ary': return fromEnum ? arr : arr;
      case 'to_h': { var hh = new RHash(); arr.forEach(function (x) { var p = blk ? cb(x) : x; if (!Array.isArray(p) || p.length !== 2) throw self.err('TypeError', 'wrong element type ' + self.realClass(p).name + ' (expected array)'); hh.set(p[0], p[1]); }); return hh; }
      case 'to_set': return this.newObject(this.C.Set, [arr]);
      case 'zip': { var others = a.map(function (o) { return self.toA(o); }); var z = arr.map(function (x, i) { return [x].concat(others.map(function (o) { return o[i] === undefined ? null : o[i]; })); }); if (blk) { z.forEach(function (r) { cb(r); }); return null; } return z; }
      case 'product': { var res2 = arr.map(function (x) { return [x]; }); a.forEach(function (o) { var nx = []; res2.forEach(function (r) { o.forEach(function (y) { nx.push(r.concat([y])); }); }); res2 = nx; }); return res2; }
      case 'combination': case 'permutation': {
        var k = a.length ? this.idx(a[0]) : arr.length, out = [];
        var rec = function (start, cur, used) {
          if (cur.length === k) { out.push(cur.slice()); return; }
          for (var q = name === 'combination' ? start : 0; q < arr.length; q++) {
            if (name === 'permutation' && used[q]) continue;
            used[q] = true; cur.push(arr[q]); rec(q + 1, cur, used); cur.pop(); used[q] = false;
            if (out.length > 200000) throw self.err('RangeError', 'too many combinations');
          }
        };
        rec(0, [], []);
        if (blk) { out.forEach(function (c) { cb(c); }); return arr; }
        return new REnum(out, 'each', []);
      }
      case 'transpose': { if (!arr.length) return []; return arr[0].map(function (_, i) { return arr.map(function (r) { return r[i]; }); }); }
      case 'take': return arr.slice(0, this.idx(a[0]));
      case 'drop': return arr.slice(this.idx(a[0]));
      case 'take_while': { var tw = []; for (var q1 = 0; q1 < arr.length; q1++) { if (!this.truthy(cb(arr[q1]))) break; tw.push(arr[q1]); } return tw; }
      case 'drop_while': { var q2 = 0; while (q2 < arr.length && this.truthy(cb(arr[q2]))) q2++; return arr.slice(q2); }
      case 'each_slice': { var sz = this.idx(a[0]), sls = []; for (var q3 = 0; q3 < arr.length; q3 += sz) sls.push(arr.slice(q3, q3 + sz)); if (!blk) return new REnum(sls, 'each', []); sls.forEach(function (x) { cb(x); }); return arr; }
      case 'each_cons': { var cz = this.idx(a[0]), cons = []; for (var q4 = 0; q4 + cz <= arr.length; q4++) cons.push(arr.slice(q4, q4 + cz)); if (!blk) return new REnum(cons, 'each', []); cons.forEach(function (x) { cb(x); }); return arr; }
      case 'cycle': { if (!blk) return NOTFOUND; var times = a.length ? this.idx(a[0]) : Infinity; for (var t2 = 0; t2 < times; t2++) for (var q5 = 0; q5 < arr.length; q5++) { this.tick(); cb(arr[q5]); } return null; }
      case 'sample': { if (!arr.length) return a.length ? [] : null; if (a.length) return this.arrMethod(this.arrMethod(arr, 'shuffle', []), 'take', a); return arr[Math.floor(Math.random() * arr.length)]; }
      case 'shuffle': { var sh = arr.slice(); for (var q6 = sh.length - 1; q6 > 0; q6--) { var r6 = Math.floor(Math.random() * (q6 + 1)); var tmp = sh[q6]; sh[q6] = sh[r6]; sh[r6] = tmp; } return sh; }
      case 'shuffle!': { var sh2 = this.arrMethod(arr, 'shuffle', []); arr.length = 0; arr.push.apply(arr, sh2); return arr; }
      case 'assoc': { for (var q7 = 0; q7 < arr.length; q7++) if (Array.isArray(arr[q7]) && this.eq(arr[q7][0], a[0])) return arr[q7]; return null; }
      case 'bsearch': { for (var q8 = 0; q8 < arr.length; q8++) { var br = cb(arr[q8]); if (br === true || (typeof br === 'bigint' && br === 0n)) return arr[q8]; } return null; }
      case 'step': return NOTFOUND;
      case 'pack': return arr.map(function (x) { return String.fromCharCode(Number(x)); }).join('');
      case 'hash': return BigInt(hk(arr).length);
      case 'frozen?': return !!arr.frozen;
      case 'lazy': return arr;
      case 'force': return arr;
      case 'each_entry': arr.forEach(function (x) { cb(x); }); return arr;
      case 'deconstruct': return arr;
      case 'difference': return this.binop('-', arr, a[0]);
      case 'union': return this.binop('|', arr, a[0]);
      case 'intersection': return this.binop('&', arr, a[0]);
      case 'intersect?': return this.binop('&', arr, a[0]).length > 0;
      case 'sum_': return null;
    }
    void needBlock;
    return NOTFOUND;
  };

  /* Bang string methods & other "assign back" calls */
  var origEvalCall = IP.evalCall;
  IP.evalCall = function (n, scope, frame) {
    var r = origEvalCall.call(this, n, scope, frame);
    if (r instanceof BangResult) {
      if (n.recv && r.value !== undefined) { try { this.assignTo(n.recv.t === 'call' && !n.recv.recv && !n.recv.args.length ? { t: 'lvar', name: n.recv.name } : n.recv, r.value, scope, frame); } catch (e) { /* not assignable */ } }
      return r.ret;
    }
    if (n.recv && (n.name === '<<' || n.name === 'concat' || n.name === 'prepend' || n.name === 'insert' || n.name === 'replace' || n.name === 'clear') && typeof r === 'string' && (n.recv.t === 'lvar' || n.recv.t === 'ivar' || n.recv.t === 'gvar' || n.recv.t === 'index' || n.recv.t === 'cvar')) {
      try { this.assignTo(n.recv, r, scope, frame); } catch (e) { /* ignore */ }
    }
    return r;
  };
  var origEvalOp = IP.evalOp;
  IP.evalOp = function (n, scope, frame) {
    var r = origEvalOp.call(this, n, scope, frame);
    if (n.op === '<<' && typeof r === 'string' && (n.l.t === 'lvar' || n.l.t === 'ivar' || n.l.t === 'gvar' || n.l.t === 'index' || n.l.t === 'cvar' || (n.l.t === 'call' && n.l.recv))) {
      try { this.assignTo(n.l, r, scope, frame); } catch (e) { /* ignore */ }
    }
    return r;
  };
  IP.C_Process = null;

  /* ---------- Running ---------- */
  function run(code, stdin) {
    symtab = Object.create(null);
    nextId = 8;
    var I = new Interp(stdin);
    I.C.Process = new RClass('Process', null, true); I.C.Object.consts.Process = I.C.Process; I.C.Process.consts.CLOCK_MONOTONIC = 1n;
    var ast;
    try { ast = new Parser(lex(code)).program(); }
    catch (e) {
      if (e instanceof PErr) return { out: '', err: 'main.rb:' + e.line + ': ' + e.message + ' (SyntaxError)' };
      return { out: '', err: 'SyntaxError: ' + (e && e.message || e) };
    }
    var frame = I.newFrame(I.main, I.C.Object, null, [], null);
    try {
      I.evalNode(ast, new Scope(null), frame);
      return { out: I.out, err: '' };
    } catch (e) {
      if (e instanceof ExitSig) return { out: I.out, err: '' };
      if (e instanceof Timeout) return { out: I.out, err: 'Time limit: your program ran for too long. A loop probably never ends.' };
      if (e instanceof RetSig) return { out: I.out, err: '' };
      if (e instanceof BreakSig) return { out: I.out, err: "main.rb:" + I.line + ": Invalid break (SyntaxError)\n(break only works inside a loop or block)" };
      if (e instanceof NextSig) return { out: I.out, err: "main.rb:" + I.line + ": Invalid next (SyntaxError)" };
      if (e instanceof ThrowSig) return { out: I.out, err: 'main.rb:' + I.line + ': uncaught throw ' + I.inspect(e.tag) + ' (UncaughtThrowError)' };
      if (e instanceof RErr) {
        var o = e.obj, msg = I.str(I.findMethod(o.cls, 'message') ? I.invoke(o, I.findMethod(o.cls, 'message'), [], null) : (o.msg === null || o.msg === undefined ? o.cls.name : o.msg));
        return { out: I.out, err: 'main.rb:' + (o.line || I.line) + ":in '" + (o.where || '<main>') + "': " + msg + ' (' + o.cls.name + ')' };
      }
      if (e instanceof PErr) return { out: I.out, err: 'main.rb:' + e.line + ': ' + e.message };
      if (e instanceof RangeError && /call stack/i.test(e.message)) return { out: I.out, err: 'main.rb:' + I.line + ": stack level too deep (SystemStackError)\n(a method probably calls itself forever)" };
      return { out: I.out, err: 'Internal error: ' + (e && e.message || e) };
    }
  }

  G.RubyLang = { run: run };
})();
