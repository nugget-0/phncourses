/* A small ML interpreter for OCaml and F#, made for PhantomCourses / Nugget Learn.
   OCaml is read as it is; F#'s indentation is first turned into explicit "let ... in" and ";". */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function MLErr(m) { var e = new Error(m); e.ml = 1; return e; }
  function Fl(v) { this.v = v; }
  var UNIT = { unit: 1 };
  function isFl(x) { return x instanceof Fl; }
  function num(x) { return isFl(x) ? x.v : x; }

  // ---------- F# indentation → explicit OCaml-style syntax ----------
  function fsharpToML(code) {
    var raw = String(code).replace(/\r/g, '').replace(/\(\*[\s\S]*?\*\)/g, '').split('\n');
    var lines = [];
    raw.forEach(function (l) {
      var s = l.replace(/\/\/.*$/, function (m) { return /"[^"]*$/.test(l.slice(0, l.indexOf(m))) ? m : ''; });
      if (s.trim()) lines.push({ ind: s.length - s.replace(/^\s+/, '').length, t: s.trim() });
    });
    function isCont(t) { return /^(\||else\b|elif\b|then\b|with\b|\)|\]|\}|and\b|>>|<<|&&|\|\|)/.test(t); }
    function block(a, b) {
      // split lines[a..b) into statements at the first line's indentation
      var stmts = [], i = a;
      while (i < b) {
        var k = lines[i].ind, segs = [], j = i;
        do {
          var hdr = lines[j].t, h = lines[j].ind, e = j + 1;
          while (e < b && (lines[e].ind > h && !(lines[e].ind <= k && isCont(lines[e].t)))) e++;
          // continuation lines that are deeper but start a new segment (like | arms) are handled by block()
          var body = e > j + 1 ? block(j + 1, e) : null;
          var seg = hdr.replace(/^elif\b/, 'else if');
          if (body !== null) {
            if (/\bdo$/.test(hdr)) seg += ' (' + body.text + ') done';
            else if (body.cont) seg += ' ' + body.text;
            else seg += ' (' + body.text + ')';
          } else if (/^(for|while)\b.*\bdo\b/.test(hdr) && !/\bdone\b/.test(hdr)) seg += ' done';
          segs.push(seg);
          j = e;
        } while (j < b && lines[j].ind >= k && (isCont(lines[j].t) || lines[j].ind > k));
        stmts.push({ text: segs.join(' '), let: /^let\b/.test(lines[i].t) });
        i = j;
      }
      var allCont = stmts.length && stmts.every(function (s) { return isCont(s.text); });
      if (allCont) return { text: stmts.map(function (s) { return s.text; }).join(' '), cont: true };
      var out = '';
      for (var s = stmts.length - 1; s >= 0; s--) {
        if (!out) { out = stmts[s].text; continue; }
        out = stmts[s].text + (stmts[s].let ? ' in ' : '; ') + out;
      }
      if (stmts.length && stmts[stmts.length - 1].let) out += ' in ()';
      return { text: out, cont: false };
    }
    // type declarations stay at the top level
    var types = [], rest = [], i = 0;
    while (i < lines.length) {
      if (lines[i].ind === 0 && /^type\b/.test(lines[i].t)) { var t = lines[i].t, j2 = i + 1; while (j2 < lines.length && lines[j2].ind > 0) t += ' ' + lines[j2].t, j2++; types.push(t); i = j2; }
      else rest.push(lines[i++]);
    }
    lines = rest;
    return types.join('\n') + '\n' + (lines.length ? block(0, lines.length).text : '()');
  }

  // ---------- lexer ----------
  var KW = { let: 1, rec: 1, in: 1, if: 1, then: 1, else: 1, match: 1, with: 1, fun: 1, function: 1, for: 1, to: 1, downto: 1, do: 1, done: 1, while: 1, begin: 1, end: 1, type: 1, of: 1, and: 1, true: 1, false: 1, not: 0, mod: 1, mutable: 1, when: 1 };
  function lex(src) {
    var t = [], i = 0, line = 1;
    while (i < src.length) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (src.startsWith('(*', i)) { var d = 1; i += 2; while (i < src.length && d) { if (src.startsWith('(*', i)) { d++; i += 2; } else if (src.startsWith('*)', i)) { d--; i += 2; } else { if (src[i] === '\n') line++; i++; } } continue; }
      if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
      var m;
      if ((m = /^\d+\.\d*(e-?\d+)?|^\d+e-?\d+/.exec(src.slice(i))) && !/^\d+\.\./.test(src.slice(i))) { t.push({ k: 'float', v: parseFloat(m[0]), line: line }); i += m[0].length; continue; }
      if ((m = /^\d+/.exec(src.slice(i)))) { t.push({ k: 'int', v: parseInt(m[0], 10), line: line }); i += m[0].length; continue; }
      if (c === '"') { var s = ''; i++; while (i < src.length && src[i] !== '"') { if (src[i] === '\\') { var n = src[i + 1]; s += n === 'n' ? '\n' : n === 't' ? '\t' : n; i += 2; } else s += src[i++]; } i++; t.push({ k: 'str', v: s, line: line }); continue; }
      if (c === "'" && src[i + 2] === "'") { t.push({ k: 'char', v: src[i + 1], line: line }); i += 3; continue; }
      if (c === "'" && src[i + 1] === '\\' && src[i + 3] === "'") { var e2 = src[i + 2]; t.push({ k: 'char', v: e2 === 'n' ? '\n' : e2, line: line }); i += 4; continue; }
      if ((m = /^[A-Za-z_][A-Za-z0-9_']*(\.[A-Za-z_][A-Za-z0-9_']*)*/.exec(src.slice(i)))) {
        var w = m[0];
        // "s.Length" style member access on a lowercase name: split it
        var parts = w.split('.');
        if (parts.length > 1 && /^[a-z_]/.test(parts[0])) { t.push({ k: KW[parts[0]] ? 'kw' : 'id', v: parts[0], line: line }); for (var p = 1; p < parts.length; p++) t.push({ k: 'member', v: parts[p], line: line }); i += w.length; continue; }
        t.push({ k: KW[w] && parts.length === 1 ? 'kw' : 'id', v: w, line: line }); i += w.length; continue;
      }
      var ops = ['::', '->', '<-', ':=', '|>', '<|', '>>', '<<', '<>', '<=', '>=', '==', '!=', '&&', '||', '+.', '-.', '*.', '/.', '**', '..', '[|', '|]', ';;', '%'];
      var op = null; for (var o = 0; o < ops.length; o++) if (src.startsWith(ops[o], i)) { op = ops[o]; break; }
      if (!op) op = c;
      if ('+-*/=<>()[]{},;|!^@:.%&?'.indexOf(op[0]) < 0) throw MLErr('line ' + line + ': unexpected character \'' + c + '\'.');
      t.push({ k: 'op', v: op, line: line }); i += op.length;
    }
    t.push({ k: 'eof', line: line });
    return t;
  }

  // ---------- parser ----------
  function parse(src, fsharp) {
    var T = lex(src), p = 0;
    function peek(o) { return T[p + (o || 0)]; }
    function is(k, v) { var x = T[p]; return x.k === k && (v === undefined || x.v === v); }
    function isOp(v) { return is('op', v); }
    function isKw(v) { return is('kw', v); }
    function next() { return T[p++]; }
    function expect(k, v) { if (!is(k, v)) { var x = T[p]; throw MLErr('line ' + x.line + ': expected "' + v + '" but found ' + (x.k === 'eof' ? 'the end of the code' : '"' + (x.v != null ? x.v : x.k) + '"') + '.'); } return next(); }
    function program() {
      var items = [];
      while (!is('eof')) {
        if (isOp(';;')) { next(); continue; }
        if (isKw('type')) { items.push(typeDecl()); continue; }
        if (isKw('let')) {
          var save = p, d = letBindings();
          if (isKw('in')) { p = save; items.push({ t: 'expr', e: seq() }); continue; }
          items.push({ t: 'let', d: d }); continue;
        }
        items.push({ t: 'expr', e: seq() });
      }
      return items;
    }
    function typeDecl() {
      next(); var cons = [];
      expect('id'); if (isOp('=')) next();
      if (isOp('{')) { var depth = 0; do { if (isOp('{')) depth++; if (isOp('}')) depth--; next(); } while (depth > 0 && !is('eof')); return { t: 'type', cons: [] }; }
      if (isOp('|')) next();
      while (true) { var c = expect('id').v, arity = 0; if (isKw('of')) { next(); arity = 1; while (!isOp('|') && !is('eof') && !isOp(';;') && !isKw('let') && !isKw('type') && !(is('id') && T[p - 1].k === 'id' && /^[a-z]/.test(T[p].v) && peek(1).k !== 'op')) { if (isOp('*')) arity++; next(); } } cons.push({ name: c, arity: arity }); if (isOp('|')) { next(); continue; } break; }
      return { t: 'type', cons: cons };
    }
    function letBindings() {
      expect('kw', 'let'); var rec = false; if (isKw('rec')) { next(); rec = true; }
      var bs = [binding()]; while (isKw('and')) { next(); bs.push(binding()); }
      return { rec: rec, bs: bs };
    }
    function binding() {
      var mutable = false; if (isKw('mutable')) { next(); mutable = true; }
      var pat = patAtom(), params = [];
      while (!isOp('=') && !isOp(':')) params.push(patAtom());
      if (isOp(':')) { next(); while (!isOp('=')) next(); }
      expect('op', '='); var body = seq();
      return { pat: pat, params: params, body: body, mutable: mutable };
    }
    function seq() { var e = exprNS(); while (isOp(';') && !closesSeq(peek(1))) { next(); e = { t: 'seq', a: e, b: exprNS() }; } if (isOp(';') && closesSeq(peek(1))) next(); return e; }
    function closesSeq(x) { return x.k === 'eof' || (x.k === 'op' && (x.v === ')' || x.v === ']' || x.v === ';;' || x.v === '|')) || (x.k === 'kw' && (x.v === 'done' || x.v === 'end' || x.v === 'in' || x.v === 'else' || x.v === 'then' || x.v === 'with' || x.v === 'and')); }
    function exprNS() {
      if (isKw('let')) { var d = letBindings(); expect('kw', 'in'); return { t: 'let', d: d, body: seq() }; }
      if (isKw('if')) { next(); var c = seq(); expect('kw', 'then'); var a = exprNS(), b = null; if (isKw('else')) { next(); b = exprNS(); } return { t: 'if', c: c, a: a, b: b }; }
      if (isKw('match')) { next(); var s = seq(); expect('kw', 'with'); return { t: 'match', s: s, cases: cases() }; }
      if (isKw('function')) { next(); return { t: 'function', cases: cases() }; }
      if (isKw('fun')) { next(); var ps = []; while (!isOp('->')) ps.push(patAtom()); next(); return { t: 'fun', ps: ps, body: seq() }; }
      if (isKw('for')) {
        next(); var v = expect('id').v;
        if (isOp('=')) { next(); var from = seq(), down = false; if (isKw('downto')) { down = true; next(); } else expect('kw', 'to'); var to = seq(); expect('kw', 'do'); var body = seq(); expect('kw', 'done'); return { t: 'for', v: v, from: from, to: to, down: down, body: body }; }
        expect('kw', 'in'); var coll = seq(); if (isOp('..')) { next(); var rTo = seq(), rStep = null; if (isOp('..')) { next(); rStep = rTo; rTo = seq(); } coll = { t: 'range', from: coll, to: rTo, step: rStep }; } expect('kw', 'do'); var b2 = seq(); expect('kw', 'done'); return { t: 'forin', v: v, coll: coll, body: b2 };
      }
      if (isKw('while')) { next(); var wc = seq(); expect('kw', 'do'); var wb = seq(); expect('kw', 'done'); return { t: 'while', c: wc, body: wb }; }
      return assign();
    }
    function cases() {
      var cs = []; if (isOp('|')) next();
      while (true) {
        var pat = pattern(); var guard = null; if (isKw('when')) { next(); guard = seq(); }
        expect('op', '->'); var body = seq(); cs.push({ pat: pat, guard: guard, body: body });
        if (isOp('|')) { next(); continue; } break;
      }
      return cs;
    }
    function assign() { var l = tuple(); if (isOp('<-') || isOp(':=')) { var op = next().v; return { t: op === '<-' ? 'setm' : 'setr', target: l, v: exprNS() }; } return l; }
    function tuple() { var e = bin(0); if (isOp(',')) { var items = [e]; while (isOp(',')) { next(); items.push(bin(0)); } return { t: 'tuple', items: items }; } return e; }
    var LV = [['||', 'or'], ['&&', '&'], ['=', '<>', '<', '>', '<=', '>=', '==', '!=', '|>', '<|', '>>', '<<'], ['@', '^'], ['::'], ['+', '-', '+.', '-.'], ['*', '/', '*.', '/.', 'mod', '%'], ['**']];
    var RIGHT = { '@': 1, '^': 1, '::': 1, '**': 1, '||': 1, '&&': 1 };
    function opAt(level) { var x = T[p]; if (x.k === 'op' && LV[level].indexOf(x.v) >= 0) return x.v; if (x.k === 'kw' && x.v === 'mod' && level === 6) return 'mod'; return null; }
    function bin(level) {
      if (level >= LV.length) return unary();
      var l = bin(level + 1), op;
      while ((op = opAt(level))) { next(); var r = RIGHT[op] ? bin(level) : bin(level + 1); l = { t: 'bin', op: op, a: l, b: r }; if (RIGHT[op]) break; }
      return l;
    }
    function unary() { if (isOp('-') || isOp('-.')) { next(); return { t: 'neg', e: unary() }; } return app(); }
    function startsAtom(x) { return x.k === 'int' || x.k === 'float' || x.k === 'str' || x.k === 'char' || x.k === 'id' || (x.k === 'kw' && (x.v === 'true' || x.v === 'false' || x.v === 'begin')) || (x.k === 'op' && (x.v === '(' || x.v === '[' || x.v === '!' || x.v === '[|')); }
    function app() {
      var f = postfix(atom());
      while (startsAtom(T[p])) f = { t: 'app', f: f, a: postfix(atom()) };
      return f;
    }
    function postfix(e) {
      while (is('member')) { var m = next().v; var args = null; if (isOp('(') && T[p - 1].line === T[p].line) { next(); args = []; if (!isOp(')')) { args.push(exprNS()); while (isOp(',')) { next(); args.push(exprNS()); } } expect('op', ')'); } e = { t: 'member', e: e, m: m, args: args }; }
      if (isOp('.') && peek(1).k === 'op' && peek(1).v === '[') { next(); next(); var ix = seq(); expect('op', ']'); e = { t: 'index', e: e, ix: ix }; }
      return e;
    }
    function atom() {
      var x = next();
      if (x.k === 'int') return { t: 'lit', v: x.v };
      if (x.k === 'float') return { t: 'lit', v: new Fl(x.v) };
      if (x.k === 'str') return { t: 'lit', v: x.v };
      if (x.k === 'char') return { t: 'lit', v: x.v };
      if (x.k === 'kw' && (x.v === 'true' || x.v === 'false')) return { t: 'lit', v: x.v === 'true' };
      if (x.k === 'kw' && x.v === 'begin') { var be = seq(); expect('kw', 'end'); return be; }
      if (x.k === 'id') return { t: 'var', n: x.v, line: x.line };
      if (x.k === 'op' && x.v === '!') return { t: 'deref', e: atom() };
      if (x.k === 'op' && x.v === '(') {
        if (isOp(')')) { next(); return { t: 'lit', v: UNIT }; }
        var opName = T[p];
        if (opName.k === 'op' && /^[-+*\/^@=<>]|^::$|^mod$|^\*\*$/.test(opName.v) && peek(1).k === 'op' && peek(1).v === ')') { next(); next(); return { t: 'opfn', op: opName.v }; }
        var e = seq(); if (isOp(':')) { next(); while (!isOp(')')) next(); } expect('op', ')'); return e;
      }
      if (x.k === 'op' && (x.v === '[' || x.v === '[|')) {
        var close = x.v === '[' ? ']' : '|]';
        if (isOp(close)) { next(); return { t: 'list', items: [] }; }
        var first = exprNS();
        if (isOp('..')) { next(); var second = exprNS(), step = null; if (isOp('..')) { next(); step = second; second = exprNS(); } expect('op', close); return { t: 'range', from: first, to: second, step: step }; }
        if (isKw('for') || (fsharp && false)) { }
        var items = [first]; while (isOp(';')) { next(); if (isOp(close)) break; items.push(exprNS()); }
        expect('op', close); return { t: 'list', items: items };
      }
      throw MLErr('line ' + x.line + ': didn\'t expect ' + (x.k === 'eof' ? 'the code to end here' : '"' + x.v + '"') + '.');
    }
    // patterns
    function pattern() { var a = patCons(); if (isOp(',')) { var items = [a]; while (isOp(',')) { next(); items.push(patCons()); } a = { t: 'ptuple', items: items }; } while (isOp('|') && false) { } return a; }
    function patCons() { var a = patApp(); if (isOp('::')) { next(); return { t: 'pcons', h: a, tl: patCons() }; } return a; }
    function patApp() { if (is('id') && /^[A-Z]/.test(T[p].v) && !/\./.test(T[p].v)) { var c = next().v; if (startsPat(T[p])) return { t: 'pcon', c: c, arg: patAtom() }; return { t: 'pcon', c: c, arg: null }; } return patAtom(); }
    function startsPat(x) { return x.k === 'int' || x.k === 'str' || x.k === 'char' || x.k === 'float' || (x.k === 'id') || (x.k === 'op' && (x.v === '(' || x.v === '[' || x.v === '-')) || (x.k === 'kw' && (x.v === 'true' || x.v === 'false')); }
    function patAtom() {
      var x = next();
      if (x.k === 'id' && x.v === '_') return { t: 'pwild' };
      if (x.k === 'id' && /^[A-Z]/.test(x.v)) return { t: 'pcon', c: x.v, arg: null };
      if (x.k === 'id') return { t: 'pvar', n: x.v };
      if (x.k === 'int' || x.k === 'str' || x.k === 'char') return { t: 'plit', v: x.v };
      if (x.k === 'float') return { t: 'plit', v: new Fl(x.v) };
      if (x.k === 'kw' && (x.v === 'true' || x.v === 'false')) return { t: 'plit', v: x.v === 'true' };
      if (x.k === 'op' && x.v === '-') { var n = next(); return { t: 'plit', v: n.k === 'float' ? new Fl(-n.v) : -n.v }; }
      if (x.k === 'op' && x.v === '(') { if (isOp(')')) { next(); return { t: 'plit', v: UNIT }; } var pp = pattern(); var alts = [pp]; while (isOp('|')) { next(); alts.push(pattern()); } if (isOp(':')) { next(); while (!isOp(')')) next(); } expect('op', ')'); return alts.length > 1 ? { t: 'por', alts: alts } : pp; }
      if (x.k === 'op' && x.v === '[') { var items = []; if (!isOp(']')) { items.push(pattern()); while (isOp(';')) { next(); items.push(pattern()); } } expect('op', ']'); return { t: 'plist', items: items }; }
      throw MLErr('line ' + x.line + ': "' + (x.v != null ? x.v : x.k) + '" can\'t start a pattern.');
    }
    return program();
  }

  // ---------- values ----------
  function show(v, top) {
    if (v === UNIT) return '()';
    if (typeof v === 'boolean') return String(v);
    if (typeof v === 'number') return String(v);
    if (isFl(v)) return fmtFloat(v.v, true);
    if (typeof v === 'string') return top ? v : JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(function (x) { return show(x); }).join('; ') + ']';
    if (v && v.tup) return '(' + v.tup.map(function (x) { return show(x); }).join(', ') + ')';
    if (v && v.con) return v.con + (v.arg !== undefined && v.arg !== null ? ' ' + (v.arg && (v.arg.con && v.arg.arg != null) ? '(' + show(v.arg) + ')' : show(v.arg)) : '');
    if (v && v.ref) return '{contents = ' + show(v.ref.v) + '}';
    if (typeof v === 'function') return '<fun>';
    return String(v);
  }
  function fmtFloat(x, fs) { if (Number.isInteger(x)) return fs ? x + '.0' : x + '.'; return String(+x.toPrecision(12)); }
  function eq(a, b) {
    if (isFl(a) && isFl(b)) return a.v === b.v;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every(function (x, i) { return eq(x, b[i]); });
    if (a && a.tup && b && b.tup) return eq(a.tup, b.tup);
    if (a && a.con && b && b.con) return a.con === b.con && (a.arg == null ? b.arg == null : eq(a.arg, b.arg));
    return a === b;
  }
  function cmp(a, b) {
    if (isFl(a) || isFl(b)) return num(a) < num(b) ? -1 : num(a) > num(b) ? 1 : 0;
    if (Array.isArray(a)) { for (var i = 0; i < Math.min(a.length, b.length); i++) { var c = cmp(a[i], b[i]); if (c) return c; } return a.length - b.length; }
    if (a && a.tup) return cmp(a.tup, b.tup);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function curry(n, f) { function g(args) { return function (x) { var a = args.concat([x]); return a.length >= n ? f.apply(null, a) : g(a); }; } return n === 0 ? f : g([]); }

  function run(code, stdin, fsharp) {
    var out = '', steps = 0, inLines = String(stdin || '').split('\n'), li = 0;
    var src = fsharp ? fsharpToML(code) : String(code);
    var prog;
    try { prog = parse(src, fsharp); } catch (e) { if (e.ml) return { out: '', err: fsharp ? 'Syntax error: ' + e.message.replace(/^line \d+: /, '') + ' (Check your indentation too.)' : e.message }; throw e; }
    var env = Object.create(null);
    function printfFn(fmt, k) {
      var specs = (fmt.match(/%(-?\d*)(\.\d+)?[dsfbcAiOxgu]|%%/g) || []).filter(function (s) { return s !== '%%'; });
      function done(args) {
        var i = 0;
        var s = fmt.replace(/%(-?\d*)(\.\d+)?([dsfbcAiOxgu])|%%/g, function (m, w, prec, t) {
          if (m === '%%') return '%';
          var v = args[i++], r;
          if (t === 'd' || t === 'i' || t === 'u') r = String(Math.trunc(num(v)));
          else if (t === 'f') r = num(v).toFixed(prec ? +prec.slice(1) : 6);
          else if (t === 'g') r = String(num(v));
          else if (t === 'x') r = Math.trunc(num(v)).toString(16);
          else if (t === 's') r = typeof v === 'string' ? v : show(v, true);
          else if (t === 'c') r = v;
          else if (t === 'b') r = String(v);
          else r = show(v, false);
          if (w) { var n = Math.abs(+w); while (r.length < n) r = +w < 0 ? r + ' ' : ' ' + r; }
          return r;
        });
        return k(s);
      }
      if (!specs.length) return done([]);
      return curry(specs.length, function () { return done(Array.prototype.slice.call(arguments)); });
    }
    function say(s) { out += s; if (out.length > 100000) throw MLErr('That\'s a lot of output. Is a loop stuck?'); return UNIT; }
    function lst(x, f) { if (!Array.isArray(x)) throw MLErr(f + ' needs a list.'); return x; }
    var B = {
      print_string: function (s) { return say(s); }, print_endline: function (s) { return say(s + '\n'); }, print_int: function (n) { return say(String(n)); },
      print_float: function (f) { return say(fmtFloat(num(f), false)); }, print_newline: function () { return say('\n'); }, print_char: function (c) { return say(c); },
      string_of_int: function (n) { return String(n); }, int_of_string: function (s) { var v = parseInt(s, 10); if (isNaN(v)) throw MLErr('int_of_string: "' + s + '" isn\'t a number.'); return v; },
      string_of_float: function (f) { return fmtFloat(num(f), false); }, float_of_int: function (n) { return new Fl(n); }, int_of_float: function (f) { return Math.trunc(num(f)); },
      float_of_string: function (s) { return new Fl(parseFloat(s)); }, string_of_bool: function (b) { return String(b); },
      sqrt: function (f) { return new Fl(Math.sqrt(num(f))); }, abs: function (n) { return isFl(n) ? new Fl(Math.abs(n.v)) : Math.abs(n); }, not: function (b) { return !b; },
      fst: function (t) { return t.tup[0]; }, snd: function (t) { return t.tup[1]; }, ignore: function () { return UNIT; },
      ref: function (v) { return { ref: { v: v } }; }, incr: function (r) { r.ref.v++; return UNIT; }, decr: function (r) { r.ref.v--; return UNIT; },
      max: curry(2, function (a, b) { return cmp(a, b) >= 0 ? a : b; }), min: curry(2, function (a, b) { return cmp(a, b) <= 0 ? a : b; }),
      compare: curry(2, function (a, b) { return cmp(a, b); }), succ: function (n) { return n + 1; }, pred: function (n) { return n - 1; },
      read_line: function () { if (li >= inLines.length) throw MLErr('End_of_file: the Input ran out.'); return inLines[li++]; },
      read_int: function () { return B.int_of_string((B.read_line() || '').trim()); },
      'Printf.printf': function (f) { return printfFn(f, say); }, 'Printf.sprintf': function (f) { return printfFn(f, function (s) { return s; }); },
      printf: function (f) { return printfFn(f, say); }, printfn: function (f) { return printfFn(f, function (s) { return say(s + '\n'); }); }, sprintf: function (f) { return printfFn(f, function (s) { return s; }); },
      failwith: function (m) { throw MLErr('Failure: ' + m); }, raise: function (e) { throw MLErr('Exception: ' + show(e)); },
      string: function (v) { return typeof v === 'string' ? v : show(v, true); }, int: function (v) { return typeof v === 'string' ? B.int_of_string(v) : Math.trunc(num(v)); }, float: function (v) { return new Fl(typeof v === 'string' ? parseFloat(v) : num(v)); },
      id: function (x) { return x; },
      'List.length': function (l) { return lst(l, 'List.length').length; }, 'List.rev': function (l) { return lst(l, 'List.rev').slice().reverse(); },
      'List.hd': function (l) { if (!l.length) throw MLErr('Failure: hd of an empty list'); return l[0]; }, 'List.tl': function (l) { if (!l.length) throw MLErr('Failure: tl of an empty list'); return l.slice(1); },
      'List.head': function (l) { return B['List.hd'](l); }, 'List.tail': function (l) { return B['List.tl'](l); },
      'List.map': curry(2, function (f, l) { return lst(l, 'List.map').map(function (x) { return f(x); }); }),
      'List.mapi': curry(2, function (f, l) { return l.map(function (x, i) { return f(i)(x); }); }),
      'List.iter': curry(2, function (f, l) { lst(l, 'List.iter').forEach(function (x) { f(x); }); return UNIT; }),
      'List.iteri': curry(2, function (f, l) { l.forEach(function (x, i) { f(i)(x); }); return UNIT; }),
      'List.filter': curry(2, function (f, l) { return lst(l, 'List.filter').filter(function (x) { return f(x); }); }),
      'List.fold_left': curry(3, function (f, a, l) { lst(l, 'List.fold_left').forEach(function (x) { a = f(a)(x); }); return a; }),
      'List.fold': curry(3, function (f, a, l) { lst(l, 'List.fold').forEach(function (x) { a = f(a)(x); }); return a; }),
      'List.fold_right': curry(3, function (f, l, a) { for (var i = l.length - 1; i >= 0; i--) a = f(l[i])(a); return a; }),
      'List.reduce': curry(2, function (f, l) { var a = l[0]; for (var i = 1; i < l.length; i++) a = f(a)(l[i]); return a; }),
      'List.sum': function (l) { var fl = l.some(isFl), s = l.reduce(function (a, x) { return a + num(x); }, 0); return fl ? new Fl(s) : s; },
      'List.max': function (l) { return l.reduce(function (a, x) { return cmp(x, a) > 0 ? x : a; }); }, 'List.min': function (l) { return l.reduce(function (a, x) { return cmp(x, a) < 0 ? x : a; }); },
      'List.average': function (l) { return new Fl(l.reduce(function (a, x) { return a + num(x); }, 0) / l.length); },
      'List.init': curry(2, function (n, f) { var r = []; for (var i = 0; i < n; i++) r.push(f(i)); return r; }),
      'List.mem': curry(2, function (x, l) { return l.some(function (y) { return eq(x, y); }); }), 'List.contains': curry(2, function (x, l) { return l.some(function (y) { return eq(x, y); }); }),
      'List.exists': curry(2, function (f, l) { return l.some(function (x) { return f(x); }); }), 'List.for_all': curry(2, function (f, l) { return l.every(function (x) { return f(x); }); }),
      'List.forall': curry(2, function (f, l) { return l.every(function (x) { return f(x); }); }), 'List.nth': curry(2, function (l, n) { return l[n]; }), 'List.item': curry(2, function (n, l) { return l[n]; }),
      'List.sort': function (l) { if (typeof l === 'function') return function (l2) { return l2.slice().sort(function (a, b) { return l(a)(b); }); }; return l.slice().sort(cmp); }, 'List.append': curry(2, function (a, b) { return a.concat(b); }), 'List.concat': function (ls) { return [].concat.apply([], ls); },
      'List.sortBy': curry(2, function (f, l) { return l.slice().sort(function (a, b) { return cmp(f(a), f(b)); }); }), 'List.find': curry(2, function (f, l) { for (var i = 0; i < l.length; i++) if (f(l[i])) return l[i]; throw MLErr('Not_found'); }),
      'List.isEmpty': function (l) { return !l.length; }, 'List.zip': curry(2, function (a, b) { return a.map(function (x, i) { return { tup: [x, b[i]] }; }); }),
      'List.combine': curry(2, function (a, b) { return a.map(function (x, i) { return { tup: [x, b[i]] }; }); }),
      'String.length': function (s) { return s.length; }, 'String.uppercase_ascii': function (s) { return s.toUpperCase(); }, 'String.lowercase_ascii': function (s) { return s.toLowerCase(); },
      'String.concat': curry(2, function (sep, l) { return l.join(sep); }), 'String.make': curry(2, function (n, c) { return Array(n + 1).join(c); }), 'String.sub': curry(3, function (s, a, n) { return s.substr(a, n); }),
      'String.get': curry(2, function (s, i) { return s[i]; }), 'String.Join': curry(2, function (sep, l) { return l.join(sep); }), 'String.replicate': curry(2, function (n, s) { return Array(n + 1).join(s); }),
      'String.rev': function (s) { return s.split('').reverse().join(''); }, 'String.split_on_char': curry(2, function (c, s) { return s.split(c); }),
      'Char.code': function (c) { return c.charCodeAt(0); }, 'Char.chr': function (n) { return String.fromCharCode(n); }, char: function (n) { return typeof n === 'number' ? String.fromCharCode(n) : n; },
      'Seq.sum': function (l) { return B['List.sum'](l); }, 'Array.length': function (a) { return a.length; },
      'System.Console.ReadLine': function () { return li < inLines.length ? inLines[li++] : null; }, 'Console.ReadLine': function () { return li < inLines.length ? inLines[li++] : null; },
      'Some': null, 'None': null
    };
    for (var k in B) if (B[k] !== null) env[k] = { v: B[k] };
    env.stdin = { v: { stdinObj: 1 } };
    env.Some = { v: function (x) { return { con: 'Some', arg: x }; } }; env.None = { v: { con: 'None', arg: null } };
    function look(e, n, line) {
      var b = e[n];
      if (!b) { if (/^[A-Z]/.test(n) && !/\./.test(n)) throw MLErr('line ' + line + ': there\'s no constructor called ' + n + '. Declare it with type first.'); throw MLErr('line ' + line + ': "' + n + '" isn\'t defined.' + (/^List\.|^String\./.test(n) ? ' (This version only knows the most common functions.)' : '')); }
      return b.mut ? b.mut.v : b.v;
    }
    function match(pat, v, bind) {
      switch (pat.t) {
        case 'pwild': return true;
        case 'pvar': bind[pat.n] = { v: v }; return true;
        case 'plit': return eq(pat.v, v);
        case 'ptuple': if (!v || !v.tup || v.tup.length !== pat.items.length) return false; return pat.items.every(function (q, i) { return match(q, v.tup[i], bind); });
        case 'pcons': return Array.isArray(v) && v.length > 0 && match(pat.h, v[0], bind) && match(pat.tl, v.slice(1), bind);
        case 'plist': return Array.isArray(v) && v.length === pat.items.length && pat.items.every(function (q, i) { return match(q, v[i], bind); });
        case 'pcon': if (!v || v.con !== pat.c) return false; if (!pat.arg) return true; var a = v.arg; if (pat.arg.t === 'ptuple' && a && !a.tup && Array.isArray(v.args)) a = { tup: v.args }; return match(pat.arg, a, bind);
        case 'por': return pat.alts.some(function (q) { return match(q, v, bind); });
      }
      return false;
    }
    function ext(e, bind) { var n = Object.create(e); for (var k in bind) n[k] = bind[k]; return n; }
    function mkFun(params, body, e) {
      if (!params.length) return ev(body, e);
      return function (x) { var bind = {}; if (!match(params[0], x, bind)) throw MLErr('Match_failure in a function argument.'); var e2 = ext(e, bind); return params.length === 1 ? ev(body, e2) : mkFun(params.slice(1), body, e2); };
    }
    function bindLet(d, e) {
      var e2 = Object.create(e);
      d.bs.forEach(function (b) {
        if (d.rec && b.pat.t === 'pvar') e2[b.pat.n] = { v: null };
      });
      var target = d.rec ? e2 : e;
      d.bs.forEach(function (b) {
        var val = b.params.length ? mkFun(b.params, b.body, target) : ev(b.body, target);
        if (b.mutable && b.pat.t === 'pvar') { e2[b.pat.n] = { mut: { v: val } }; return; }
        var bind = {}; if (!match(b.pat, val, bind)) throw MLErr('This let doesn\'t match its value.');
        for (var k2 in bind) { if (d.rec && e2[k2]) e2[k2].v = bind[k2].v; else e2[k2] = bind[k2]; }
      });
      return e2;
    }
    function apply(f, a, line) {
      if (++steps > 3000000) throw MLErr('Too many steps. Does something recurse forever?');
      if (typeof f !== 'function') throw MLErr('line ' + (line || '?') + ': this isn\'t a function, so it can\'t be applied to ' + show(a) + '.');
      return f(a);
    }
    function arith(op, a, b) {
      if (op === '+' && typeof a === 'string') return a + b;
      if (op === '+.' || op === '-.' || op === '*.' || op === '/.' || op === '**') {
        var x = num(a), y = num(b); return new Fl(op === '+.' ? x + y : op === '-.' ? x - y : op === '*.' ? x * y : op === '/.' ? x / y : Math.pow(x, y));
      }
      if (isFl(a) || isFl(b)) {
        if (!fsharp) throw MLErr('This expression has type float but an int was expected. In OCaml, floats use +. -. *. /.');
        var u = num(a), w = num(b); return new Fl(op === '+' ? u + w : op === '-' ? u - w : op === '*' ? u * w : op === '/' ? u / w : u % w);
      }
      if (typeof a !== 'number' || typeof b !== 'number') throw MLErr('"' + op + '" needs numbers, but got ' + show(a) + ' and ' + show(b) + '.');
      if ((op === '/' || op === 'mod' || op === '%') && b === 0) throw MLErr('Division_by_zero');
      return op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? Math.trunc(a / b) : a % b;
    }
    function ev(n, e) {
      switch (n.t) {
        case 'lit': return n.v;
        case 'var': return look(e, n.n, n.line);
        case 'opfn': return curry(2, function (a, b) { return binop(n.op, a, b); });
        case 'tuple': return { tup: n.items.map(function (x) { return ev(x, e); }) };
        case 'list': return n.items.map(function (x) { return ev(x, e); });
        case 'range': var r = [], a1 = num(ev(n.from, e)), b1 = num(ev(n.to, e)), st = n.step ? num(ev(n.step, e)) : 1; if (st === 0) throw MLErr('A range step can\'t be 0.'); for (var i = a1; st > 0 ? i <= b1 : i >= b1; i += st) r.push(i); return r;
        case 'seq': ev(n.a, e); return ev(n.b, e);
        case 'let': return ev(n.body, bindLet(n.d, e));
        case 'if': var c = ev(n.c, e); if (c !== true && c !== false) throw MLErr('An if condition must be true or false.'); return c ? ev(n.a, e) : (n.b ? ev(n.b, e) : UNIT);
        case 'match': var v = ev(n.s, e); return doMatch(n.cases, v, e);
        case 'function': return function (x) { return doMatch(n.cases, x, e); };
        case 'fun': return mkFun(n.ps, n.body, e);
        case 'app':
          if (n.f.t === 'var' && /^[A-Z]/.test(n.f.n) && !/\./.test(n.f.n) && n.f.n !== 'Some' && !e[n.f.n]) throw MLErr('line ' + n.f.line + ': there\'s no constructor called ' + n.f.n + '. Declare it with type first.');
          var f = ev(n.f, e), arg = ev(n.a, e);
          if (f && f.ctor) return { con: f.ctor, arg: arg };
          return apply(f, arg, n.f.line);
        case 'member': return member(ev(n.e, e), n.m, n.args ? n.args.map(function (x) { return ev(x, e); }) : null);
        case 'index': var coll = ev(n.e, e), ix = ev(n.ix, e); return typeof coll === 'string' ? coll[ix] : coll[ix];
        case 'deref': var rf = ev(n.e, e); if (!rf || !rf.ref) throw MLErr('! needs a ref.'); return rf.ref.v;
        case 'neg': var nv = ev(n.e, e); return isFl(nv) ? new Fl(-nv.v) : -nv;
        case 'setr': var rr = ev(n.target, e); if (!rr || !rr.ref) throw MLErr(':= needs a ref.'); rr.ref.v = ev(n.v, e); return UNIT;
        case 'setm': if (n.target.t !== 'var') throw MLErr('<- needs a variable name.'); var bx = e[n.target.n]; if (!bx || !bx.mut) throw MLErr(n.target.n + ' isn\'t mutable. Make it with "let mutable".'); bx.mut.v = ev(n.v, e); return UNIT;
        case 'for': var fa = ev(n.from, e), fb = ev(n.to, e); for (var k = fa; n.down ? k >= fb : k <= fb; n.down ? k-- : k++) { var bd = {}; bd[n.v] = { v: k }; ev(n.body, ext(e, bd)); if (++steps > 3000000) throw MLErr('Too many steps.'); } return UNIT;
        case 'forin': var col = ev(n.coll, e); (typeof col === 'string' ? col.split('') : col).forEach(function (x) { var bd2 = {}; bd2[n.v] = { v: x }; ev(n.body, ext(e, bd2)); }); return UNIT;
        case 'while': while (ev(n.c, e) === true) { ev(n.body, e); if (++steps > 3000000) throw MLErr('Too many steps. Does the while loop ever stop?'); } return UNIT;
        case 'bin': return binop(n.op, n.op === '&&' || n.op === '||' ? null : ev(n.a, e), n.op === '&&' || n.op === '||' ? null : ev(n.b, e), n, e);
      }
      throw MLErr('Can\'t run ' + n.t);
    }
    function binop(op, a, b, n, e) {
      if (op === '&&') return ev(n.a, e) === true && ev(n.b, e) === true;
      if (op === '||') return ev(n.a, e) === true || ev(n.b, e) === true;
      switch (op) {
        case '+': case '-': case '*': case '/': case 'mod': case '%': case '+.': case '-.': case '*.': case '/.': case '**': return arith(op, a, b);
        case '^': return a + b;
        case '@': return a.concat(b);
        case '::': if (!Array.isArray(b)) throw MLErr(':: needs a list on its right.'); return [a].concat(b);
        case '=': case '==': return eq(a, b);
        case '<>': case '!=': return !eq(a, b);
        case '<': return cmp(a, b) < 0; case '>': return cmp(a, b) > 0; case '<=': return cmp(a, b) <= 0; case '>=': return cmp(a, b) >= 0;
        case '|>': return apply(b, a); case '<|': return apply(a, b);
        case '>>': return function (x) { return apply(b, apply(a, x)); }; case '<<': return function (x) { return apply(a, apply(b, x)); };
      }
      throw MLErr('Unknown operator ' + op);
    }
    function member(v, m, args) {
      if (typeof v === 'string') {
        if (m === 'Length') return v.length;
        if (m === 'ToUpper') return v.toUpperCase(); if (m === 'ToLower') return v.toLowerCase();
        if (m === 'Trim') return v.trim(); if (m === 'Contains') return v.indexOf(args[0]) >= 0;
        if (m === 'Replace') return v.split(args[0]).join(args[1]); if (m === 'Split') return v.split(args[0]);
        if (m === 'StartsWith') return v.indexOf(args[0]) === 0; if (m === 'Substring') return args.length > 1 ? v.substr(args[0], args[1]) : v.slice(args[0]);
      }
      if (Array.isArray(v)) { if (m === 'Length') return v.length; if (m === 'Head') return v[0]; if (m === 'Tail') return v.slice(1); if (m === 'IsEmpty') return !v.length; }
      if (v && v.stdinObj && m === 'ReadLine') return li < inLines.length ? inLines[li++] : null;
      if (v && v.ref && m === 'contents') return v.ref.v;
      if (v && v.rec && m in v.rec) return v.rec[m];
      throw MLErr('There\'s no .' + m + ' here.');
    }
    function doMatch(cases, v, e) {
      for (var i = 0; i < cases.length; i++) {
        var bind = {};
        if (match(cases[i].pat, v, bind)) { var e2 = ext(e, bind); if (cases[i].guard && ev(cases[i].guard, e2) !== true) continue; return ev(cases[i].body, e2); }
      }
      throw MLErr('Match_failure: no case matches ' + show(v) + '.');
    }
    try {
      prog.forEach(function (it) {
        if (it.t === 'type') it.cons.forEach(function (c) { env[c.name] = { v: c.arity ? { ctor: c.name } : { con: c.name, arg: null } }; });
        else if (it.t === 'let') { var e2 = bindLet(it.d, env); for (var k in e2) if (Object.prototype.hasOwnProperty.call(e2, k)) env[k] = e2[k]; }
        else ev(it.e, env);
      });
    } catch (e) { if (e.ml) return { out: out, err: fsharp ? e.message.replace(/^line \d+: /, '') : e.message }; if (e instanceof RangeError) return { out: out, err: 'Stack overflow: a function called itself too many times.' }; return { out: out, err: 'Something went wrong: ' + (e && e.message || e) + ' (check the types of your values).' }; }
    return { out: out, err: null };
  }
  G.ML = { ocaml: function (c, s) { return run(c, s, false); }, fsharp: function (c, s) { return run(c, s, true); }, fsharpToML: fsharpToML };
})();
