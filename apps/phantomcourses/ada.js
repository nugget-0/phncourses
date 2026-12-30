/* A small Ada interpreter for PhantomCourses / Nugget Learn: strong types, range checks, exceptions. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function CErr(msg, line) { var e = new Error('main.adb:' + (line || 1) + ': error: ' + msg); e.ada = 1; return e; }
  function Raise(name, msg, line) { var e = new Error(msg || ''); e.adaRaise = name.toLowerCase(); e.adaMsg = msg || ''; e.line = line; return e; }
  var KW = 'abs and array begin body case constant declare else elsif end exception exit for function if in is loop mod not null of or others out procedure raise range record rem return reverse subtype then type use when while with xor'.split(' ');
  function lex(src) {
    var t = [], i = 0, line = 1;
    while (i < src.length) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '-' && src[i + 1] === '-') { while (i < src.length && src[i] !== '\n') i++; continue; }
      var m;
      if ((m = /^\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?/.exec(src.slice(i)))) { var txt = m[0].replace(/_/g, ''); t.push({ k: 'num', v: parseFloat(txt), real: !!m[1], line: line }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z][A-Za-z0-9_]*/.exec(src.slice(i)))) { var w = m[0].toLowerCase(); t.push(KW.indexOf(w) >= 0 ? { k: 'kw', v: w, line: line } : { k: 'id', v: w, orig: m[0], line: line }); i += m[0].length; continue; }
      if (c === '"') { var s = ''; i++; while (true) { if (i >= src.length || src[i] === '\n') throw CErr('missing string quote', line); if (src[i] === '"') { if (src[i + 1] === '"') { s += '"'; i += 2; continue; } i++; break; } s += src[i++]; } t.push({ k: 'str', v: s, line: line }); continue; }
      if (c === "'") { var prev = t[t.length - 1]; var isAttr = prev && (prev.k === 'id' || (prev.k === 'op' && prev.v === ')') || (prev.k === 'kw' && prev.v === 'range' && false)); if (!isAttr && src[i + 2] === "'") { t.push({ k: 'chr', v: src[i + 1], line: line }); i += 3; continue; } t.push({ k: 'op', v: "'", line: line }); i++; continue; }
      var two = src.slice(i, i + 2);
      if ([':=', '=>', '..', '**', '/=', '<=', '>=', '<>'].indexOf(two) >= 0) { t.push({ k: 'op', v: two, line: line }); i += 2; continue; }
      if ('&()+,-./:;<=>|*'.indexOf(c) >= 0) { t.push({ k: 'op', v: c, line: line }); i++; continue; }
      throw CErr('illegal character \'' + c + '\'', line);
    }
    t.push({ k: 'eof', line: line });
    return t;
  }

  /* ---------- parser ---------- */
  function parse(toks) {
    var p = 0;
    function peek(o) { return toks[p + (o || 0)]; }
    function is(k, v, o) { var t = peek(o); return t.k === k && (v === undefined || t.v === v); }
    function isKw(v, o) { return is('kw', v, o); }
    function isOp(v, o) { return is('op', v, o); }
    function next() { return toks[p++]; }
    function expectKw(v) { if (!isKw(v)) throw CErr('"' + v + '" expected' + found(), peek().line); return next(); }
    function expectOp(v) { if (!isOp(v)) throw CErr('"' + v + '" expected' + found(), peek().line); return next(); }
    function found() { var t = peek(); return t.k === 'eof' ? ' (the program ended too soon)' : ' (found "' + (t.orig || t.v) + '")'; }
    function ident() { if (!is('id')) throw CErr('identifier expected' + found(), peek().line); return next(); }
    function semi() { if (!isOp(';')) throw CErr('missing ";"', (toks[p - 1] || peek()).line); next(); }
    while (isKw('with') || isKw('use')) { next(); while (!isOp(';')) { if (is('eof')) throw CErr('missing ";"', peek().line); next(); } next(); }
    var main = subprogram();
    if (!is('eof')) throw CErr('extra code after the end of the main procedure', peek().line);
    return main;

    function subprogram() {
      var line = peek().line, isFn = isKw('function'); if (!isFn) expectKw('procedure'); else next();
      var name = ident(), params = [], ret = null;
      if (isOp('(')) { next(); while (true) { var names = [ident().v]; while (isOp(',')) { next(); names.push(ident().v); } expectOp(':'); var mode = 'in'; if (isKw('in')) { next(); if (isKw('out')) { next(); mode = 'in out'; } } else if (isKw('out')) { next(); mode = 'out'; } var ty = typeMark(), def = null; if (isOp(':=')) { next(); def = expr(); } names.forEach(function (n) { params.push({ name: n, mode: mode, type: ty, def: def }); }); if (isOp(';')) { next(); continue; } expectOp(')'); break; } }
      if (isFn) { expectKw('return'); ret = typeMark(); }
      if (isOp(';')) { next(); return { k: 'spec', name: name.v, line: line }; }
      expectKw('is');
      var decls = declarations();
      var body = blockBody();
      expectKw('end'); if (is('id')) { var en = next(); if (en.v !== name.v) throw CErr('"end ' + name.orig + ';" expected', en.line); } semi();
      return { k: 'sub', fn: isFn, name: name.v, orig: name.orig, params: params, ret: ret, decls: decls, body: body.stmts, handlers: body.handlers, line: line };
    }
    function blockBody() { expectKw('begin'); var st = stmts(['end', 'exception']); var h = null; if (isKw('exception')) { next(); h = []; while (isKw('when')) { next(); var names = []; if (is('id') && isOp(':', 1)) { next(); next(); } do { if (isKw('others')) { next(); names.push('others'); } else names.push(dotted()); } while (isOp('|') && next()); expectOp('=>'); h.push({ names: names, body: stmts(['when', 'end']) }); } } return { stmts: st, handlers: h }; }
    function dotted() { var n = ident().v; while (isOp('.')) { next(); n = ident().v; } return n; }
    function typeMark() {
      var line = peek().line, n = ident().v; while (isOp('.')) { next(); n = ident().v; }
      var tm = { name: n, line: line };
      if (isOp("'")) { next(); var at = ident(); tm.attr = at.v; }
      if (isOp('(') ) { next(); var lo = expr(); expectOp('..'); var hi = expr(); expectOp(')'); tm.lo = lo; tm.hi = hi; }
      if (isKw('range')) { next(); tm.rlo = simple(); expectOp('..'); tm.rhi = simple(); }
      return tm;
    }
    function declarations() {
      var d = [];
      while (!isKw('begin')) {
        var line = peek().line;
        if (is('eof')) throw CErr('"begin" expected', line);
        if (isKw('procedure') || isKw('function')) { d.push(subprogram()); continue; }
        if (isKw('type') || isKw('subtype')) {
          var sub = next().v === 'subtype', name = ident().v; expectKw('is');
          if (sub) { var base = typeMark(); semi(); d.push({ k: 'type', name: name, def: { k: 'subtype', base: base }, line: line }); continue; }
          if (isOp('(')) { next(); var lits = [ident().v]; while (isOp(',')) { next(); lits.push(ident().v); } expectOp(')'); semi(); d.push({ k: 'type', name: name, def: { k: 'enum', lits: lits }, line: line }); continue; }
          if (isKw('range')) { next(); var lo = simple(); expectOp('..'); var hi = simple(); semi(); d.push({ k: 'type', name: name, def: { k: 'range', lo: lo, hi: hi }, line: line }); continue; }
          if (isKw('array')) { next(); expectOp('('); var ix; if (is('id') && !isOp('..', 1) && !isOp("'", 1) && (isOp(')', 1) || isKw('range', 1))) { ix = { type: typeMark() }; if (isKw('range')) { next(); expectOp('<>'); ix.open = 1; } } else { var alo = simple(); expectOp('..'); var ahi = simple(); ix = { lo: alo, hi: ahi }; } expectOp(')'); expectKw('of'); var el = typeMark(); semi(); d.push({ k: 'type', name: name, def: { k: 'array', index: ix, elem: el }, line: line }); continue; }
          if (isKw('record')) { next(); var fields = []; while (!isKw('end')) { var fn = [ident().v]; while (isOp(',')) { next(); fn.push(ident().v); } expectOp(':'); var ft = typeMark(), fd = null; if (isOp(':=')) { next(); fd = expr(); } semi(); fn.forEach(function (f) { fields.push({ name: f, type: ft, def: fd }); }); } expectKw('end'); expectKw('record'); semi(); d.push({ k: 'type', name: name, def: { k: 'record', fields: fields }, line: line }); continue; }
          if (isKw('digits') || (is('id') && peek().v === 'digits')) { next(); expr(); semi(); d.push({ k: 'type', name: name, def: { k: 'float' }, line: line }); continue; }
          throw CErr('this kind of type isn\'t supported here', line);
        }
        var names = [ident()]; while (isOp(',')) { next(); names.push(ident()); }
        expectOp(':');
        if (isKw('exception')) { next(); semi(); names.forEach(function (n) { d.push({ k: 'exc', name: n.v, line: line }); }); continue; }
        var cons = false; if (isKw('constant')) { next(); cons = true; }
        var ty = null, init = null;
        if (!isOp(':=')) ty = typeMark();
        if (isOp(':=')) { next(); init = expr(); }
        if (cons && !init) throw CErr('constant declaration requires initialization expression', line);
        semi();
        names.forEach(function (n) { d.push({ k: 'var', name: n.v, orig: n.orig, type: ty, init: init, cons: cons, line: line }); });
      }
      return d;
    }
    function stmts(stops) {
      var s = [];
      while (!stops.some(function (w) { return isKw(w); })) { if (is('eof')) throw CErr('"end" expected (something isn\'t closed)', peek().line); s.push(stmt()); }
      return s;
    }
    function stmt() {
      var line = peek().line, t = peek();
      if (is('id') && isOp(':', 1) && (isKw('loop', 2) || isKw('for', 2) || isKw('while', 2))) { var lbl = next().v; next(); var ls = stmt(); ls.label = lbl; return ls; }
      if (isKw('null')) { next(); semi(); return { k: 'null' }; }
      if (isKw('return')) { next(); var e = isOp(';') ? null : expr(); semi(); return { k: 'return', e: e, line: line }; }
      if (isKw('exit')) { next(); var lb = null; if (is('id')) lb = next().v; var c = null; if (isKw('when')) { next(); c = expr(); } semi(); return { k: 'exit', cond: c, label: lb, line: line }; }
      if (isKw('raise')) { next(); var n = dotted(); var msg = null; if (isKw('with')) { next(); msg = expr(); } semi(); return { k: 'raise', name: n, msg: msg, line: line }; }
      if (isKw('if')) { next(); var arms = [{ c: expr() }]; expectKw('then'); arms[0].b = stmts(['elsif', 'else', 'end']); while (isKw('elsif')) { next(); var a = { c: expr() }; expectKw('then'); a.b = stmts(['elsif', 'else', 'end']); arms.push(a); } var els = null; if (isKw('else')) { next(); els = stmts(['end']); } expectKw('end'); expectKw('if'); semi(); return { k: 'if', arms: arms, els: els }; }
      if (isKw('case')) { next(); var ce = expr(); expectKw('is'); var whens = []; while (isKw('when')) { next(); var ch = []; do { if (isKw('others')) { next(); ch.push({ others: 1 }); } else { var lo = simple(); if (isOp('..')) { next(); ch.push({ lo: lo, hi: simple() }); } else ch.push({ v: lo }); } } while (isOp('|') && next()); expectOp('=>'); whens.push({ ch: ch, b: stmts(['when', 'end']) }); } expectKw('end'); expectKw('case'); semi(); return { k: 'case', e: ce, whens: whens, line: line }; }
      if (isKw('for')) { next(); var v = ident().v; expectKw('in'); var rev = false; if (isKw('reverse')) { next(); rev = true; } var rg = discreteRange(); expectKw('loop'); var b = stmts(['end']); expectKw('end'); expectKw('loop'); if (is('id')) next(); semi(); return { k: 'for', v: v, rev: rev, rg: rg, b: b, line: line }; }
      if (isKw('while')) { next(); var wc = expr(); expectKw('loop'); var wb = stmts(['end']); expectKw('end'); expectKw('loop'); if (is('id')) next(); semi(); return { k: 'while', c: wc, b: wb, line: line }; }
      if (isKw('loop')) { next(); var lb2 = stmts(['end']); expectKw('end'); expectKw('loop'); if (is('id')) next(); semi(); return { k: 'loop', b: lb2, line: line }; }
      if (isKw('declare') || isKw('begin')) { var decls = []; if (isKw('declare')) { next(); decls = declarations(); } var bb = blockBody(); expectKw('end'); semi(); return { k: 'block', decls: decls, body: bb.stmts, handlers: bb.handlers, line: line }; }
      if (is('id')) {
        var target = name();
        if (isOp(':=')) { next(); var val = expr(); semi(); return { k: 'assign', target: target, e: val, line: line }; }
        if (isOp('=')) throw CErr('"=" should be ":=" (in Ada, := assigns and = compares)', peek().line);
        semi(); return { k: 'call', e: target, line: line };
      }
      throw CErr('statement expected' + found(), line);
    }
    function discreteRange() {
      var a = simple();
      if (isOp('..')) { next(); return { lo: a, hi: simple() }; }
      return { of: a };
    }
    function expr() {
      var l = relation();
      while (isKw('and') || isKw('or') || isKw('xor')) { var op = next().v; if (op === 'and' && isKw('then')) { next(); op = 'and then'; } else if (op === 'or' && isKw('else')) { next(); op = 'or else'; } l = { k: 'bin', op: op, l: l, r: relation(), line: l.line }; }
      return l;
    }
    function relation() {
      var l = simple();
      if (isOp('=') || isOp('/=') || isOp('<') || isOp('<=') || isOp('>') || isOp('>=')) { var op = next().v; return { k: 'bin', op: op, l: l, r: simple(), line: l.line }; }
      var neg = false; if (isKw('not') && isKw('in', 1)) { next(); neg = true; }
      if (isKw('in')) { next(); var rg = discreteRange(); return { k: 'in', e: l, rg: rg, neg: neg, line: l.line }; }
      return l;
    }
    function simple() {
      var line = peek().line, l;
      if (isOp('-') || isOp('+')) { var u = next().v; l = term(); if (u === '-') l = { k: 'neg', e: l, line: line }; }
      else l = term();
      while (isOp('+') || isOp('-') || isOp('&')) { var op = next().v; l = { k: 'bin', op: op, l: l, r: term(), line: line }; }
      return l;
    }
    function term() { var l = factor(); while (isOp('*') || isOp('/') || isKw('mod') || isKw('rem')) { var op = next().v; l = { k: 'bin', op: op, l: l, r: factor(), line: l.line }; } return l; }
    function factor() {
      var line = peek().line;
      if (isKw('abs')) { next(); return { k: 'abs', e: primary(), line: line }; }
      if (isKw('not')) { next(); return { k: 'not', e: primary(), line: line }; }
      var l = primary(); if (isOp('**')) { next(); l = { k: 'bin', op: '**', l: l, r: primary(), line: line }; } return l;
    }
    function primary() {
      var t = peek(), line = t.line;
      if (t.k === 'num') { next(); return { k: 'lit', v: t.real ? { f: t.v } : t.v, line: line }; }
      if (t.k === 'str') { next(); return { k: 'lit', v: t.v, line: line }; }
      if (t.k === 'chr') { next(); return { k: 'lit', v: { ch: t.v }, line: line }; }
      if (isKw('null')) { next(); return { k: 'lit', v: null, line: line }; }
      if (isOp('(')) {
        next();
        if (isKw('others')) { next(); expectOp('=>'); var ov = expr(); expectOp(')'); return { k: 'agg', items: [], others: ov, line: line }; }
        var first = expr();
        if (isOp(')')) { next(); return { k: 'paren', e: first, line: line }; }
        var items = [first], named = null;
        if (isOp('=>')) { next(); named = [{ key: first, v: expr() }]; items = null; }
        while (isOp(',')) { next(); if (isKw('others')) { next(); expectOp('=>'); var o = expr(); expectOp(')'); return { k: 'agg', items: items, named: named, others: o, line: line }; } var e = expr(); if (isOp('=>')) { next(); (named = named || []).push({ key: e, v: expr() }); } else items.push(e); }
        expectOp(')');
        return { k: 'agg', items: items, named: named, line: line };
      }
      if (t.k === 'id') return name();
      throw CErr('expression expected' + found(), line);
    }
    function name() {
      var t = ident(), n = { k: 'name', id: t.v, orig: t.orig, line: t.line };
      while (true) {
        if (isOp('.')) { next(); var f = ident(); n = { k: 'sel', pre: n, id: f.v, orig: f.orig, line: f.line }; continue; }
        if (isOp("'")) { next(); var at; if (is('kw', 'range')) { next(); at = 'range'; } else at = ident().v; n = { k: 'attr', pre: n, attr: at, line: t.line }; continue; }
        if (isOp('(')) {
          next(); var args = [];
          if (!isOp(')')) do { if (is('id') && isOp('=>', 1)) { var an = next().v; next(); args.push({ name: an, e: expr() }); } else { var a = expr(); if (isOp('..')) { next(); args.push({ slice: 1, lo: a, hi: simple() }); } else args.push({ e: a }); } } while (isOp(',') && next());
          expectOp(')'); n = { k: 'apply', pre: n, args: args, line: t.line }; continue;
        }
        return n;
      }
    }
  }

  /* ---------- values ---------- */
  function Flt(v) { this.f = v; }
  function isF(v) { return v instanceof Flt || !!(v && typeof v === 'object' && 'f' in v && Object.keys(v).length === 1); }
  function fv(v) { return v.f; }
  function Chr(c) { this.ch = c; }
  function isCh(v) { return !!v && typeof v === 'object' && 'ch' in v; }
  function isEnum(v) { return !!v && typeof v === 'object' && 'en' in v; }
  function isArr(v) { return !!v && typeof v === 'object' && 'arr' in v; }
  function isRec(v) { return !!v && typeof v === 'object' && 'rec' in v; }
  function copy(v) { if (isArr(v)) return { arr: v.arr.map(copy), lo: v.lo, t: v.t }; if (isRec(v)) { var r = {}; for (var k in v.rec) r[k] = copy(v.rec[k]); return { rec: r, t: v.t }; } return v; }
  function typeName(v) { if (typeof v === 'number') return 'Integer'; if (isF(v)) return 'Float'; if (typeof v === 'string') return 'String'; if (typeof v === 'boolean') return 'Boolean'; if (isCh(v)) return 'Character'; if (isEnum(v)) return v.t.name; if (isArr(v)) return 'array'; if (isRec(v)) return 'record'; return 'unknown'; }
  function fmtFloat(x, fore, aft, exp) {
    if (exp > 0) {
      var e = x === 0 ? 0 : Math.floor(Math.log10(Math.abs(x)));
      var mant = x / Math.pow(10, e); if (Math.abs(+mant.toFixed(aft)) >= 10) { e++; mant = x / Math.pow(10, e); }
      var ms = mant.toFixed(aft); var es = (e < 0 ? '-' : '+') + String(Math.abs(e)).padStart(exp - 1, '0');
      return ms.padStart(fore + 1 + aft, ' ') + 'E' + es;
    }
    return x.toFixed(aft).padStart(fore + 1 + aft, ' ');
  }
  function image(v) {
    if (typeof v === 'number') return (v >= 0 ? ' ' : '') + String(v);
    if (isF(v)) return (fv(v) >= 0 ? ' ' : '') + fmtFloat(fv(v), 1, 5, 3).trim();
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (isCh(v)) return "'" + v.ch + "'";
    if (isEnum(v)) return v.t.lits[v.pos].toUpperCase();
    if (typeof v === 'string') return '"' + v + '"';
    throw Raise('program_error', 'can\'t make an image of that');
  }

  /* ---------- interpreter ---------- */
  function run(code, stdin) {
    var out = '', inLines = String(stdin || '').replace(/\r/g, '').split('\n'), inPos = 0, steps = 0;
    if (inLines.length && inLines[inLines.length - 1] === '') inLines.pop();
    var INT = { kind: 'int', name: 'Integer', lo: -2147483648, hi: 2147483647 };
    var TYPES = {
      integer: INT, natural: { kind: 'int', name: 'Natural', lo: 0, hi: INT.hi, base: INT }, positive: { kind: 'int', name: 'Positive', lo: 1, hi: INT.hi, base: INT },
      float: { kind: 'float', name: 'Float' }, long_float: { kind: 'float', name: 'Long_Float' }, boolean: { kind: 'bool', name: 'Boolean' },
      character: { kind: 'char', name: 'Character' }, string: { kind: 'string', name: 'String' }, long_integer: { kind: 'int', name: 'Long_Integer', lo: -9007199254740991, hi: 9007199254740991 },
      unbounded_string: { kind: 'string', name: 'Unbounded_String', unbounded: 1 }
    };
    function Scope(parent) { this.vars = Object.create(null); this.parent = parent; }
    Scope.prototype.find = function (n) { var s = this; while (s) { if (n in s.vars) return s.vars[n]; s = s.parent; } return null; };
    var global = new Scope(null);
    for (var tn in TYPES) global.vars[tn] = { k: 'type', t: TYPES[tn] };
    global.vars['true'] = { k: 'const', v: true }; global.vars['false'] = { k: 'const', v: false };
    ['constraint_error', 'program_error', 'storage_error', 'tasking_error', 'data_error', 'end_error'].forEach(function (n) { global.vars[n] = { k: 'exc', name: n }; });

    function rangeCheck(t, v, line) {
      if (!t) return v;
      if (t.kind === 'int') {
        if (typeof v !== 'number') throw CErr('expected type "' + t.name + '", found type "' + typeName(v) + '"', line);
        if (v < t.lo || v > t.hi) throw Raise('constraint_error', t.lo === INT.lo && t.hi === INT.hi || v < INT.lo || v > INT.hi ? 'overflow check failed' : 'range check failed', line);
      } else if (t.kind === 'float') { if (!isF(v)) throw CErr('expected type "' + t.name + '", found type "' + typeName(v) + '"' + (typeof v === 'number' ? ' (write a dot, like 5.0, or use Float(X))' : ''), line); }
      else if (t.kind === 'bool') { if (typeof v !== 'boolean') throw CErr('expected type "Boolean", found type "' + typeName(v) + '"', line); }
      else if (t.kind === 'char') { if (!isCh(v)) throw CErr('expected type "Character", found type "' + typeName(v) + '"' + (typeof v === 'string' ? ' (a single character uses \'single quotes\')' : ''), line); }
      else if (t.kind === 'string') { if (typeof v !== 'string') throw CErr('expected type "String", found type "' + typeName(v) + '"' + (typeof v === 'number' ? ' (use Integer\'Image(X) to turn a number into text)' : ''), line); if (t.len != null && v.length !== t.len) throw Raise('constraint_error', 'length check failed', line); }
      else if (t.kind === 'enum') { if (!isEnum(v) || v.t !== t && v.t.base !== t && t.base !== v.t) throw CErr('expected type "' + t.name + '", found type "' + typeName(v) + '"', line); if (t.lo != null && (v.pos < t.lo || v.pos > t.hi)) throw Raise('constraint_error', 'range check failed', line); }
      else if (t.kind === 'array') { if (!isArr(v)) throw CErr('expected an array of type "' + t.name + '"', line); if (v.arr.length !== t.hi - t.lo + 1 && !t.open) throw Raise('constraint_error', 'length check failed', line); }
      return v;
    }
    function resolveType(tm, scope) {
      var e = scope.find(tm.name);
      if (!e || e.k !== 'type') throw CErr('"' + tm.name + '" is not a type', tm.line);
      var t = e.t;
      if (tm.lo) { if (t.kind === 'string') { var lo = ev(tm.lo, scope), hi = ev(tm.hi, scope); t = { kind: 'string', name: 'String', len: Math.max(0, hi - lo + 1) }; } else if (t.kind === 'array' && t.open) { t = Object.assign({}, t, { lo: ev(tm.lo, scope), hi: ev(tm.hi, scope), open: 0 }); } }
      if (tm.rlo) { var rl = ev(tm.rlo, scope), rh = ev(tm.rhi, scope); t = Object.assign({}, t, { name: t.name, lo: isEnum(rl) ? rl.pos : rl, hi: isEnum(rh) ? rh.pos : rh, base: t.base || t }); }
      return t;
    }
    function defaultVal(t, scope) {
      if (t.kind === 'array') { var a = []; for (var i = t.lo; i <= t.hi; i++) a.push(defaultVal(t.elem, scope)); return { arr: a, lo: t.lo, t: t }; }
      if (t.kind === 'record') { var r = {}; t.fields.forEach(function (f) { r[f.name] = f.def ? rangeCheck(f.type, ev(f.def, scope), f.line) : defaultVal(f.type, scope); }); return { rec: r, t: t }; }
      if (t.kind === 'string' && t.len != null) return ' '.repeat(t.len);
      if (t.kind === 'string' && t.unbounded) return '';
      return undefined;
    }
    function declare(d, scope) {
      d.forEach(function (x) {
        if (x.k === 'sub') { scope.vars[x.name] = { k: 'sub', s: x, scope: scope }; return; }
        if (x.k === 'spec') return;
        if (x.k === 'exc') { scope.vars[x.name] = { k: 'exc', name: x.name }; return; }
        if (x.k === 'type') {
          var df = x.def, t, nm = x.name;
          var pretty = nm.replace(/(^|_)([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
          if (df.k === 'enum') { t = { kind: 'enum', name: pretty, lits: df.lits }; scope.vars[nm] = { k: 'type', t: t }; df.lits.forEach(function (l, i) { scope.vars[l] = { k: 'const', v: { en: 1, t: t, pos: i } }; }); return; }
          if (df.k === 'range') t = { kind: 'int', name: pretty, lo: ev(df.lo, scope), hi: ev(df.hi, scope), base: INT };
          else if (df.k === 'subtype') { t = Object.assign({}, resolveType(df.base, scope)); t.name = pretty; }
          else if (df.k === 'array') { var ix = df.index, lo, hi, idxT = null; if (ix.type) { idxT = resolveType(ix.type, scope); if (ix.open) { t = { kind: 'array', name: pretty, open: 1, elem: resolveType(df.elem, scope), idxT: idxT }; scope.vars[nm] = { k: 'type', t: t }; return; } lo = idxT.kind === 'enum' ? (idxT.lo != null ? idxT.lo : 0) : idxT.lo; hi = idxT.kind === 'enum' ? (idxT.hi != null ? idxT.hi : idxT.lits.length - 1) : idxT.hi; } else { lo = ev(ix.lo, scope); hi = ev(ix.hi, scope); if (isEnum(lo)) { idxT = lo.t; lo = lo.pos; hi = hi.pos; } } t = { kind: 'array', name: pretty, lo: lo, hi: hi, elem: resolveType(df.elem, scope), idxT: idxT }; }
          else if (df.k === 'record') t = { kind: 'record', name: pretty, fields: df.fields.map(function (f) { return { name: f.name, type: resolveType(f.type, scope), def: f.def, line: x.line }; }) };
          else if (df.k === 'float') t = { kind: 'float', name: pretty };
          scope.vars[nm] = { k: 'type', t: t }; return;
        }
        if (x.k === 'var') {
          var vt = x.type ? resolveType(x.type, scope) : null, v;
          if (x.init) { v = ev(x.init, scope, vt); if (vt && vt.kind === 'string' && vt.len == null && !vt.unbounded) vt = { kind: 'string', name: 'String', len: typeof v === 'string' ? v.length : 0 }; if (isArr(v) && vt && vt.kind === 'array') { v = copy(v); v.t = vt; if (vt.open) { vt = Object.assign({}, vt, { lo: v.lo, hi: v.lo + v.arr.length - 1, open: 0 }); } } v = rangeCheck(vt, copy(v), x.line); }
          else if (vt) { if (vt.kind === 'string' && vt.len == null && !vt.unbounded) throw CErr('unconstrained subtype not allowed (need an initial value or a size like String (1 .. 10))', x.line); v = defaultVal(vt, scope); }
          if (!vt) vt = typeof v === 'number' ? INT : isF(v) ? TYPES.float : null;
          scope.vars[x.name] = { k: x.cons ? 'const' : 'var', v: v, t: vt, orig: x.orig, line: x.line };
        }
      });
    }
    function Ret(v) { this.v = v; }
    function Exit(label) { this.label = label; }
    function exec(list, scope) {
      for (var i = 0; i < list.length; i++) {
        if (++steps > 3000000) throw CErr('the program ran too long (is there a loop that never ends?)', list[i].line);
        var s = list[i];
        switch (s.k) {
          case 'null': break;
          case 'assign': assign(s.target, ev(s.e, scope, targetType(s.target, scope)), scope, s.line); break;
          case 'call': callStmt(s.e, scope); break;
          case 'return': throw new Ret(s.e ? ev(s.e, scope) : undefined);
          case 'exit': if (!s.cond || truth(ev(s.cond, scope), s.line)) throw new Exit(s.label); break;
          case 'raise': var ex = scope.find(s.name); if (!ex || ex.k !== 'exc') throw CErr('"' + s.name + '" is not an exception', s.line); throw Raise(ex.name, s.msg ? ev(s.msg, scope) : '', s.line);
          case 'if': var done = false; for (var a = 0; a < s.arms.length; a++) if (truth(ev(s.arms[a].c, scope), s.line)) { exec(s.arms[a].b, scope); done = true; break; } if (!done && s.els) exec(s.els, scope); break;
          case 'case':
            var cv = ev(s.e, scope), hit = false;
            for (var w = 0; w < s.whens.length && !hit; w++) for (var c = 0; c < s.whens[w].ch.length; c++) { var ch = s.whens[w].ch[c]; if (ch.others || (ch.v && eq(ev(ch.v, scope), cv)) || (ch.lo && ord(ev(ch.lo, scope)) <= ord(cv) && ord(cv) <= ord(ev(ch.hi, scope)))) { exec(s.whens[w].b, scope); hit = true; break; } }
            if (!hit) throw CErr('missing case values (add "when others =>")', s.line); break;
          case 'for':
            var rg = rangeOf(s.rg, scope), inner = new Scope(scope), seq = [];
            for (var k = rg.lo; k <= rg.hi; k++) seq.push(k); if (s.rev) seq.reverse();
            try { for (var q = 0; q < seq.length; q++) { inner.vars[s.v] = { k: 'const', v: rg.make(seq[q]), t: rg.t, loopvar: 1 }; exec(s.b, inner); } } catch (e) { if (!(e instanceof Exit) || (e.label && e.label !== s.label)) throw e; }
            break;
          case 'while': try { while (truth(ev(s.c, scope), s.line)) { exec(s.b, scope); if (++steps > 3000000) throw CErr('the program ran too long (is there a loop that never ends?)', s.line); } } catch (e) { if (!(e instanceof Exit) || (e.label && e.label !== s.label)) throw e; } break;
          case 'loop': try { while (true) { exec(s.b, scope); if (++steps > 3000000) throw CErr('the program ran too long (is there a loop that never ends?)', s.line); } } catch (e) { if (!(e instanceof Exit) || (e.label && e.label !== s.label)) throw e; } break;
          case 'block': var bs = new Scope(scope); runBody(s, bs); break;
        }
      }
    }
    function runBody(s, scope) {
      try { declare(s.decls, scope); exec(s.body, scope); }
      catch (e) {
        if (e.adaRaise && s.handlers) { for (var h = 0; h < s.handlers.length; h++) if (s.handlers[h].names.some(function (n) { return n === 'others' || n === e.adaRaise; })) { exec(s.handlers[h].body, scope); return; } }
        throw e;
      }
    }
    function truth(v, line) { if (typeof v !== 'boolean') throw CErr('expected type "Boolean", found type "' + typeName(v) + '" (a condition must be True or False)', line); return v; }
    function ord(v) { if (typeof v === 'number') return v; if (isEnum(v)) return v.pos; if (isCh(v)) return v.ch.charCodeAt(0); if (typeof v === 'boolean') return v ? 1 : 0; throw Raise('program_error', 'not a discrete value'); }
    function eq(a, b) { if (isF(a) && isF(b)) return fv(a) === fv(b); if (isCh(a) && isCh(b)) return a.ch === b.ch; if (isEnum(a) && isEnum(b)) return a.pos === b.pos; if (isArr(a) && isArr(b)) return a.arr.length === b.arr.length && a.arr.every(function (x, i) { return eq(x, b.arr[i]); }); if (isRec(a) && isRec(b)) { for (var k in a.rec) if (!eq(a.rec[k], b.rec[k])) return false; return true; } return a === b; }
    function rangeOf(rg, scope) {
      if (rg.of) {
        var nd = rg.of;
        if (nd.k === 'attr' && nd.attr === 'range') { var pv = evPrefixForAttr(nd.pre, scope); if (pv.type) { var tt = pv.type; return tt.kind === 'enum' ? enumRange(tt) : { lo: tt.lo, hi: tt.hi, make: id, t: tt }; } var arr = pv.v; if (typeof arr === 'string') return { lo: 1, hi: arr.length, make: id, t: INT }; return { lo: arr.lo, hi: arr.lo + arr.arr.length - 1, make: arr.t && arr.t.idxT && arr.t.idxT.kind === 'enum' ? mkEnum(arr.t.idxT) : id, t: INT }; }
        if (nd.k === 'name') { var e = scope.find(nd.id); if (e && e.k === 'type') { var t = e.t; if (t.kind === 'enum') return enumRange(t); if (t.kind === 'int') return { lo: t.lo, hi: t.hi, make: id, t: t }; } }
        throw CErr('a range like 1 .. 10 is expected here', nd.line);
      }
      var lo = ev(rg.lo, scope), hi = ev(rg.hi, scope);
      if (isEnum(lo)) return { lo: lo.pos, hi: hi.pos, make: mkEnum(lo.t), t: lo.t };
      if (isCh(lo)) return { lo: ord(lo), hi: ord(hi), make: function (k) { return new Chr(String.fromCharCode(k)); }, t: TYPES.character };
      if (typeof lo !== 'number' || typeof hi !== 'number') throw CErr('a range needs whole numbers (Integer), not ' + typeName(typeof lo !== 'number' ? lo : hi), rg.lo.line);
      return { lo: lo, hi: hi, make: id, t: INT };
    }
    function id(x) { return x; }
    function mkEnum(t) { return function (k) { return { en: 1, t: t, pos: k }; }; }
    function enumRange(t) { return { lo: t.lo != null ? t.lo : 0, hi: t.hi != null ? t.hi : t.lits.length - 1, make: mkEnum(t.base || t), t: t }; }
    function lvalue(n, scope) {
      if (n.k === 'name') { var e = scope.find(n.id); if (!e) throw CErr('"' + n.orig + '" is undefined', n.line); if (e.k === 'const') throw CErr(e.loopvar ? 'a loop variable can\'t be changed' : '"' + n.orig + '" is a constant, so it can\'t be changed', n.line); if (e.k !== 'var') throw CErr('"' + n.orig + '" can\'t be assigned to', n.line); return { get: function () { return e.v; }, set: function (v) { e.v = rangeCheck(e.t, v, n.line); }, t: e.t }; }
      if (n.k === 'apply') { var base = lvalue(n.pre, scope); var cont = base.get(); if (n.args.length !== 1) throw CErr('one index expected', n.line); var ix = ev(n.args[0].e, scope); if (typeof cont === 'string') { var k = ord(ix); if (k < 1 || k > cont.length) throw Raise('constraint_error', 'index check failed', n.line); return { get: function () { return new Chr(cont[k - 1]); }, set: function (v) { if (!isCh(v)) throw CErr('expected type "Character", found type "' + typeName(v) + '"', n.line); var s = base.get(); base.set(s.slice(0, k - 1) + v.ch + s.slice(k)); }, t: TYPES.character }; } if (!isArr(cont)) throw CErr('this isn\'t an array, so it can\'t be indexed', n.line); var j = ord(ix) - cont.lo; if (j < 0 || j >= cont.arr.length) throw Raise('constraint_error', 'index check failed', n.line); var et = cont.t && cont.t.elem; return { get: function () { return cont.arr[j]; }, set: function (v) { cont.arr[j] = rangeCheck(et, copy(v), n.line); }, t: et }; }
      if (n.k === 'sel') { var b = lvalue(n.pre, scope); var r = b.get(); if (!isRec(r)) throw CErr('this isn\'t a record, so it has no fields', n.line); if (!(n.id in r.rec)) throw CErr('no field "' + n.orig + '" in this record', n.line); var ft = r.t.fields.filter(function (f) { return f.name === n.id; })[0]; return { get: function () { return r.rec[n.id]; }, set: function (v) { r.rec[n.id] = rangeCheck(ft && ft.type, copy(v), n.line); }, t: ft && ft.type }; }
      throw CErr('this can\'t be assigned to', n.line);
    }
    function targetType(n, scope) { try { return lvalue(n, scope).t; } catch (e) { if (e.ada) throw e; return null; } }
    function assign(target, v, scope, line) { lvalue(target, scope).set(copy(v)); }
    function ioName(n) { var parts = []; while (n.k === 'sel') { parts.unshift(n.id); n = n.pre; } if (n.k !== 'name') return null; parts.unshift(n.id); return parts; }
    function builtinFor(parts, scope) {
      var last = parts[parts.length - 1];
      if (parts.length === 1 && scope.find(last)) return null;
      var pkgs = parts.slice(0, -1).join('.');
      if (parts.length > 1 && !/^(ada\.)?(text_io|integer_text_io|float_text_io|strings\.unbounded)$/.test(pkgs) && !/^(ada\.)?(strings\.fixed)$/.test(pkgs)) return null;
      var B = { put_line: 1, put: 1, new_line: 1, get_line: 1, to_unbounded_string: 1, to_string: 1, length: 0 };
      return B[last] !== undefined ? last : null;
    }
    function callStmt(n, scope) {
      var target = n.k === 'apply' ? n.pre : n, args = n.k === 'apply' ? n.args : [];
      var parts = ioName(target);
      if (parts) {
        var bi = builtinFor(parts, scope);
        if (bi === 'put_line' || bi === 'put') {
          if (!args.length) throw CErr(bi === 'put' ? 'Put needs something to print' : 'Put_Line needs something to print, like Put_Line ("Hi");', n.line);
          var v = ev(args[0].e, scope), named = {}; args.slice(1).forEach(function (a, i) { named[a.name || ['width', 'aft', 'exp'][i]] = ev(a.e, scope); });
          if (args[0].name === 'item') {}
          var s;
          if (typeof v === 'string') s = v;
          else if (isCh(v)) s = v.ch;
          else if (typeof v === 'number') { if (bi === 'put_line') throw CErr('Put_Line needs a String, not an Integer (try Put_Line (Integer\'Image (X)) or X\'Image)', n.line); var wd = named.width != null ? named.width : 11; s = String(v).padStart(wd, ' '); }
          else if (isF(v)) { if (bi === 'put_line') throw CErr('Put_Line needs a String, not a Float (try Float\'Image (X))', n.line); s = fmtFloat(fv(v), named.fore != null ? named.fore : 2, named.aft != null ? named.aft : 5, named.exp != null ? named.exp : 3); }
          else throw CErr((bi === 'put_line' ? 'Put_Line' : 'Put') + ' can\'t print a ' + typeName(v) + ' directly (use \'Image)', n.line);
          out += s + (bi === 'put_line' ? '\n' : ''); if (out.length > 100000) throw CErr('that\'s a lot of output', n.line); return;
        }
        if (bi === 'new_line') { var cnt = args.length ? ev(args[0].e, scope) : 1; out += '\n'.repeat(cnt); return; }
      }
      var r = ev(n, scope, null, true);
      if (r !== undefined && r !== NOVAL) throw CErr('a function\'s result must be used (you can\'t just call it on its own line)', n.line);
    }
    var NOVAL = {};
    function callSub(entry, args, scope, line, asStmt) {
      var s = entry.s;
      if (s.fn && asStmt) throw CErr('"' + s.orig + '" is a function, so its result must be used', line);
      if (!s.fn && !asStmt) throw CErr('"' + s.orig + '" is a procedure, so it can\'t be used as a value', line);
      var local = new Scope(entry.scope), outs = [];
      var pos = args.filter(function (a) { return !a.name; }), named = {}; args.forEach(function (a) { if (a.name) named[a.name] = a; });
      if (args.length > s.params.length) throw CErr('too many arguments in call to "' + s.orig + '"', line);
      s.params.forEach(function (p, i) {
        var a = i < pos.length ? pos[i] : named[p.name], pt = resolveType(p.type, entry.scope);
        if (!a) { if (p.def) { local.vars[p.name] = { k: 'const', v: ev(p.def, entry.scope), t: pt }; return; } throw CErr('missing argument for parameter "' + p.name + '" in call to "' + s.orig + '"', line); }
        if (p.mode === 'in') { var v = ev(a.e, scope, pt); local.vars[p.name] = { k: 'const', v: rangeCheck(pt, copy(v), line), t: pt }; }
        else { var lv = lvalue(a.e, scope); local.vars[p.name] = { k: 'var', v: p.mode === 'out' ? (isArr(lv.get()) || isRec(lv.get()) ? copy(lv.get()) : undefined) : copy(lv.get()), t: pt }; outs.push({ lv: lv, name: p.name }); }
      });
      var result;
      try { runBody({ decls: s.decls, body: s.body, handlers: s.handlers }, local); if (s.fn) throw Raise('program_error', 'missing return statement in function "' + s.orig + '"', line); }
      catch (e) { if (e instanceof Ret) result = e.v; else throw e; }
      outs.forEach(function (o) { o.lv.set(local.vars[o.name].v); });
      if (s.fn) { var rt = resolveType(s.ret, entry.scope); return rangeCheck(rt, result, line); }
      return NOVAL;
    }
    function num(v, op, line) { if (typeof v === 'number' || isF(v)) return v; throw CErr('there is no "' + op + '" for type "' + typeName(v) + '"' + (op === '+' && typeof v === 'string' ? ' (to join Strings, use &)' : ''), line); }
    function arith(op, a, b, line) {
      num(a, op, line); num(b, op, line);
      if (isF(a) !== isF(b) && op !== '**') throw CErr('invalid operand types for operator "' + op + '": you can\'t mix Integer and Float (convert one, like Float (X) or Integer (Y))', line);
      if (op === '**' && isF(b)) throw CErr('the exponent of ** must be an Integer', line);
      if (isF(a)) { var x = fv(a), y = isF(b) ? fv(b) : b; if (op === '/' && y === 0) throw Raise('constraint_error', 'divide by zero', line); if (op === 'mod' || op === 'rem') throw CErr('"' + op + '" only works on whole numbers (Integer)', line); return new Flt(op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : Math.pow(x, y)); }
      var r;
      if (op === '+') r = a + b; else if (op === '-') r = a - b; else if (op === '*') r = a * b;
      else if (op === '/') { if (b === 0) throw Raise('constraint_error', 'divide by zero', line); r = Math.trunc(a / b); }
      else if (op === 'rem') { if (b === 0) throw Raise('constraint_error', 'divide by zero', line); r = a % b; }
      else if (op === 'mod') { if (b === 0) throw Raise('constraint_error', 'divide by zero', line); r = a % b; if (r !== 0 && (r < 0) !== (b < 0)) r += b; }
      else if (op === '**') { if (b < 0) throw CErr('an Integer can\'t be raised to a negative power', line); r = Math.pow(a, b); }
      if (r > INT.hi * 4 || r < INT.lo * 4 || !isFinite(r)) throw Raise('constraint_error', 'overflow check failed', line);
      return r;
    }
    function cmpv(a, b, op, line) {
      if (typeName(a) !== typeName(b) && !(isEnum(a) && isEnum(b))) throw CErr('invalid operand types for operator "' + op + '": "' + typeName(a) + '" and "' + typeName(b) + '"', line);
      if (op === '=') return eq(a, b); if (op === '/=') return !eq(a, b);
      var x = isF(a) ? fv(a) : typeof a === 'string' ? a : ord(a), y = isF(b) ? fv(b) : typeof b === 'string' ? b : ord(b);
      return op === '<' ? x < y : op === '<=' ? x <= y : op === '>' ? x > y : x >= y;
    }
    function evPrefixForAttr(n, scope) {
      if (n.k === 'name') { var e = scope.find(n.id); if (e && e.k === 'type') return { type: e.t }; }
      return { v: ev(n, scope) };
    }
    function ev(n, scope, want, asStmt) {
      switch (n.k) {
        case 'lit': if (n.v && typeof n.v === 'object' && 'f' in n.v) return new Flt(n.v.f); if (n.v && typeof n.v === 'object' && 'ch' in n.v) return new Chr(n.v.ch); return n.v;
        case 'paren': return ev(n.e, scope, want);
        case 'neg': var v = ev(n.e, scope); num(v, '-', n.line); return isF(v) ? new Flt(-fv(v)) : -v;
        case 'abs': var av = ev(n.e, scope); num(av, 'abs', n.line); return isF(av) ? new Flt(Math.abs(fv(av))) : Math.abs(av);
        case 'not': return !truth(ev(n.e, scope), n.line);
        case 'in': var x = ev(n.e, scope), rg = rangeOf(n.rg, scope), inside = ord(x) >= rg.lo && ord(x) <= rg.hi; return n.neg ? !inside : inside;
        case 'bin':
          var op = n.op;
          if (op === 'and then') return truth(ev(n.l, scope), n.line) && truth(ev(n.r, scope), n.line);
          if (op === 'or else') return truth(ev(n.l, scope), n.line) || truth(ev(n.r, scope), n.line);
          var l = ev(n.l, scope), r = ev(n.r, scope);
          if (op === 'and' || op === 'or' || op === 'xor') { truth(l, n.line); truth(r, n.line); return op === 'and' ? l && r : op === 'or' ? l || r : l !== r; }
          if (op === '&') { var ls = typeof l === 'string' ? l : isCh(l) ? l.ch : null, rs = typeof r === 'string' ? r : isCh(r) ? r.ch : null; if (ls === null || rs === null) throw CErr('"&" joins Strings and Characters, not ' + typeName(ls === null ? l : r) + ' (use \'Image to turn numbers into text)', n.line); return ls + rs; }
          if (['=', '/=', '<', '<=', '>', '>='].indexOf(op) >= 0) return cmpv(l, r, op, n.line);
          return arith(op, l, r, n.line);
        case 'agg':
          if (n.named && want && want.kind === 'record') { var rec = defaultVal(want, scope); n.named.forEach(function (it) { if (it.key.k !== 'name' || !(it.key.id in rec.rec)) throw CErr('no such field in record "' + want.name + '"', n.line); var ft = want.fields.filter(function (f) { return f.name === it.key.id; })[0]; rec.rec[it.key.id] = rangeCheck(ft.type, ev(it.v, scope, ft.type), n.line); }); return rec; }
          if (want && want.kind === 'record' && n.items) { var rec2 = defaultVal(want, scope); if (n.items.length !== want.fields.length) throw CErr('wrong number of values for record "' + want.name + '"', n.line); want.fields.forEach(function (f, i) { rec2.rec[f.name] = rangeCheck(f.type, ev(n.items[i], scope, f.type), n.line); }); return rec2; }
          var et = want && want.kind === 'array' ? want.elem : null, lo = want && want.kind === 'array' && !want.open ? want.lo : 1;
          var items = (n.items || []).map(function (e) { return ev(e, scope, et); });
          if (n.others !== undefined && want && want.kind === 'array' && !want.open) { var ov = ev(n.others, scope, et); while (items.length < want.hi - want.lo + 1) items.push(copy(ov)); }
          if (n.named) { if (!want || want.kind !== 'array') throw CErr('named values like (1 => X) need a known array type', n.line); n.named.forEach(function (it) { var k = ord(ev(it.key, scope)) - lo; items[k] = ev(it.v, scope, et); }); }
          if (want && want.kind === 'array' && want.idxT && want.idxT.kind === 'enum' && !want.open) lo = want.lo;
          return { arr: items, lo: lo, t: want && want.kind === 'array' ? want : null };
        case 'name': {
          var e = scope.find(n.id);
          if (!e) { var bi = builtinFor([n.id], scope); if (bi === 'get_line') return getLine(n.line); if (bi === 'new_line' || bi === 'put_line' || bi === 'put') { if (asStmt) { callStmt(n, scope); return NOVAL; } } throw CErr('"' + n.orig + '" is undefined' + (/^put_?line$/i.test(n.orig) ? ' (did you forget "with Ada.Text_IO; use Ada.Text_IO;"?)' : ''), n.line); }
          if (e.k === 'var' || e.k === 'const') { if (e.v === undefined) throw Raise('program_error', '"' + (e.orig || n.orig) + '" is used before it has a value', n.line); return e.v; }
          if (e.k === 'sub') return callSub(e, [], scope, n.line, asStmt);
          if (e.k === 'type') throw CErr('"' + n.orig + '" is a type, not a value', n.line);
          if (e.k === 'exc') throw CErr('"' + n.orig + '" is an exception, not a value', n.line);
          return e.v;
        }
        case 'sel': {
          var parts = ioName(n);
          if (parts) { var b = builtinFor(parts, scope); if (b === 'get_line') return getLine(n.line); if (b && asStmt) { callStmt(n, scope); return NOVAL; } }
          var rv = ev(n.pre, scope); if (!isRec(rv)) throw CErr('"' + n.orig + '" isn\'t a field (this isn\'t a record)', n.line); if (!(n.id in rv.rec)) throw CErr('no field "' + n.orig + '" in this record', n.line); var fvv = rv.rec[n.id]; if (fvv === undefined) throw Raise('program_error', 'field "' + n.orig + '" has no value yet', n.line); return fvv;
        }
        case 'attr': return attr(n, scope);
        case 'apply': {
          var pre = n.pre;
          if (pre.k === 'attr') return attr(pre, scope, n.args);
          var parts2 = ioName(pre);
          if (parts2) {
            var bi2 = builtinFor(parts2, scope);
            if (bi2 && asStmt) { callStmt(n, scope); return NOVAL; }
            if (bi2 === 'to_unbounded_string' || bi2 === 'to_string') return ev(n.args[0].e, scope);
            if (bi2 === 'length') { var lv2 = ev(n.args[0].e, scope); return lv2.length; }
          }
          if (pre.k === 'name') {
            var ent = scope.find(pre.id);
            if (!ent) throw CErr('"' + pre.orig + '" is undefined', n.line);
            if (ent.k === 'sub') return callSub(ent, n.args, scope, n.line, asStmt);
            if (ent.k === 'type') {
              var t = ent.t, cv = ev(n.args[0].e, scope);
              if (t.kind === 'float') { if (typeof cv === 'number') return new Flt(cv); if (isF(cv)) return cv; throw CErr('can\'t convert ' + typeName(cv) + ' to ' + t.name, n.line); }
              if (t.kind === 'int') { var iv = isF(cv) ? (fv(cv) < 0 ? -Math.round(-fv(cv)) : Math.round(fv(cv))) : cv; if (typeof iv !== 'number') throw CErr('can\'t convert ' + typeName(cv) + ' to ' + t.name, n.line); return rangeCheck(t, iv, n.line); }
              return rangeCheck(t, cv, n.line);
            }
          }
          var base = ev(pre, scope);
          if (n.args.length === 1 && n.args[0].slice) { var lo2 = ev(n.args[0].lo, scope), hi2 = ev(n.args[0].hi, scope); if (typeof base === 'string') { if (hi2 < lo2) return ''; if (lo2 < 1 || hi2 > base.length) throw Raise('constraint_error', 'range check failed', n.line); return base.slice(lo2 - 1, hi2); } if (isArr(base)) return { arr: base.arr.slice(lo2 - base.lo, hi2 - base.lo + 1).map(copy), lo: lo2, t: base.t }; }
          if (typeof base === 'string') { var k = ord(ev(n.args[0].e, scope)); if (k < 1 || k > base.length) throw Raise('constraint_error', 'index check failed', n.line); return new Chr(base[k - 1]); }
          if (isArr(base)) { var j = ord(ev(n.args[0].e, scope)) - base.lo; if (j < 0 || j >= base.arr.length) throw Raise('constraint_error', 'index check failed', n.line); var el = base.arr[j]; if (el === undefined) throw Raise('program_error', 'that array item has no value yet', n.line); return el; }
          throw CErr('"' + (pre.orig || 'this') + '" can\'t be called or indexed', n.line);
        }
      }
      throw CErr('can\'t work this out', n.line);
    }
    function getLine(line) { if (inPos >= inLines.length) throw Raise('end_error', 'end of file (the Input has no more lines)', line); return inLines[inPos++]; }
    function attr(n, scope, args) {
      var a = n.attr, pv = evPrefixForAttr(n.pre, scope), t = pv.type, v = pv.v;
      var arg = args && args.length ? ev(args[0].e, scope) : undefined;
      switch (a) {
        case 'image': return image(t ? (t.kind === 'float' && typeof arg === 'number' ? (function () { throw CErr('expected type "Float", found type "Integer"', n.line); })() : arg) : v);
        case 'img': return image(v);
        case 'value':
          if (!t) throw CErr('\'Value needs a type, like Integer\'Value (S)', n.line);
          if (typeof arg !== 'string') throw CErr('\'Value needs a String', n.line);
          var s = arg.trim();
          if (t.kind === 'int') { if (!/^[+-]?\d[\d_]*$/.test(s)) throw Raise('constraint_error', 'bad input for \'Value: "' + arg + '"', n.line); return rangeCheck(t, parseInt(s.replace(/_/g, ''), 10), n.line); }
          if (t.kind === 'float') { if (!/^[+-]?\d[\d_]*(\.\d+)?([eE][+-]?\d+)?$/.test(s)) throw Raise('constraint_error', 'bad input for \'Value: "' + arg + '"', n.line); return new Flt(parseFloat(s)); }
          if (t.kind === 'enum') { var ix = t.lits.indexOf(s.toLowerCase()); if (ix < 0) throw Raise('constraint_error', 'bad input for \'Value: "' + arg + '"', n.line); return { en: 1, t: t, pos: ix }; }
          if (t.kind === 'bool') { if (/^true$/i.test(s)) return true; if (/^false$/i.test(s)) return false; throw Raise('constraint_error', 'bad input for \'Value', n.line); }
          break;
        case 'first': case 'last':
          if (t) { if (t.kind === 'enum') return { en: 1, t: t.base || t, pos: a === 'first' ? (t.lo != null ? t.lo : 0) : (t.hi != null ? t.hi : t.lits.length - 1) }; if (t.kind === 'int') return a === 'first' ? t.lo : t.hi; if (t.kind === 'array') return a === 'first' ? t.lo : t.hi; if (t.kind === 'bool') return a === 'last'; }
          if (typeof v === 'string') return a === 'first' ? 1 : v.length;
          if (isArr(v)) return a === 'first' ? v.lo : v.lo + v.arr.length - 1;
          break;
        case 'length': if (typeof v === 'string') return v.length; if (isArr(v)) return v.arr.length; if (t && t.kind === 'array') return t.hi - t.lo + 1; break;
        case 'pos': if (t) return ord(arg); break;
        case 'val': if (t && t.kind === 'enum') { if (arg < 0 || arg >= t.lits.length) throw Raise('constraint_error', 'range check failed', n.line); return { en: 1, t: t, pos: arg }; } if (t && t.kind === 'char') return new Chr(String.fromCharCode(arg)); if (t && t.kind === 'int') return rangeCheck(t, arg, n.line); break;
        case 'succ': case 'pred':
          var d = a === 'succ' ? 1 : -1;
          if (t && t.kind === 'enum') { var np = arg.pos + d; if (np < 0 || np >= t.lits.length) throw Raise('constraint_error', 'range check failed', n.line); return { en: 1, t: arg.t, pos: np }; }
          if (t && t.kind === 'int') return rangeCheck(t, arg + d, n.line);
          if (t && t.kind === 'char') return new Chr(String.fromCharCode(arg.ch.charCodeAt(0) + d));
          break;
        case 'min': case 'max': var b2 = ev(args[1].e, scope); var lt = cmpv(arg, b2, '<', n.line); return a === 'min' ? (lt ? arg : b2) : (lt ? b2 : arg);
        case 'range': throw CErr('\'Range can only be used in a loop, like "for I in A\'Range loop"', n.line);
      }
      throw CErr('attribute \'' + a + ' isn\'t supported here', n.line);
    }

    try {
      var prog = parse(lex(String(code)));
      if (prog.params.length) throw CErr('the main procedure can\'t have parameters', prog.line);
      if (prog.fn) throw CErr('the main program must be a procedure, not a function', prog.line);
      var ms = new Scope(global);
      runBody({ decls: prog.decls, body: prog.body, handlers: prog.handlers }, ms);
    } catch (e) {
      if (e instanceof Ret) return { out: out, err: null };
      if (e.ada) return { out: out, err: e.message };
      if (e.adaRaise) { var nm = e.adaRaise.toUpperCase(); return { out: out, err: 'raised ' + (nm.indexOf('.') < 0 && /^(constraint|program|storage|tasking)_error$/.test(e.adaRaise) ? nm : 'MAIN.' + nm) + ' : main.adb:' + (e.line || 1) + (e.adaMsg ? ' ' + e.adaMsg : '') }; }
      if (e instanceof Exit) return { out: out, err: 'main.adb: error: "exit" can only be used inside a loop' };
      if (e instanceof RangeError) return { out: out, err: 'raised STORAGE_ERROR : stack overflow (a function calls itself forever?)' };
      throw e;
    }
    return { out: out, err: null };
  }
  G.Ada = { run: run };
})();
