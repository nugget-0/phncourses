/* Learning version of Objective-C for the lessons: a small Objective-C interpreter written in JavaScript.
   Supports C basics (int/double/char/BOOL, if/for/while/do/switch, functions, arrays, printf/scanf), NSLog with
   %@ %d %f %s, NSString/NSMutableString, NSNumber (@5, @(x)), NSArray/NSMutableArray (@[...], subscripts,
   for-in), NSDictionary/NSMutableDictionary (@{...}), @interface/@implementation classes with @property,
   instance and class methods, alloc/init/new, self/super, dot syntax, blocks (^{ }) and @try/@catch.
   ObjCLang.run(code, stdin) -> { out, err }    (NSLog's usual date/time prefix is left out to keep output tidy) */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function OThrow(v, line) { this.v = v; this.line = line; }
  function BreakSig() {}
  function ContSig() {}
  function RetSig(v) { this.v = v; }
  function ExitSig(code) { this.code = code; }
  function Timeout() {}

  function Dbl(v) { this.v = v; }
  function NSNum(v, kind) { this.v = v; this.kind = kind; }
  function NSArr(a, mutable) { this.a = a; this.mutable = !!mutable; }
  function NSDict(mutable) { this.m = new Map(); this.mutable = !!mutable; }
  function MStr(s) { this.s = s; }
  function OClass(name) { this.name = name; this.sup = null; this.imethods = Object.create(null); this.cmethods = Object.create(null); this.props = []; this.ivars = []; }
  function OObj(cls) { this.cls = cls; this.iv = new Map(); this.id = ++ids; }
  function Block(params, body, env, self) { this.params = params; this.body = body; this.env = env; this.self = self; }
  function CArr(a, elType) { this.a = a; this.elType = elType; }
  function Ref(get, set) { this.get = get; this.set = set; }
  function NSExc(name, reason) { this.name = name; this.reason = reason; }
  var ids = 0;
  var NIL = null;

  function isNum(v) { return typeof v === 'number' || v instanceof Dbl; }
  function nv(v) { return typeof v === 'number' ? v : v instanceof Dbl ? v.v : typeof v === 'boolean' ? (v ? 1 : 0) : v === null ? 0 : NaN; }
  function strOf(v) { return typeof v === 'string' ? v : v instanceof MStr ? v.s : null; }
  function dictKey(k) { var s = strOf(k); if (s !== null) return 's' + s; if (k instanceof NSNum) return 'n' + k.v; return 'o' + (k && k.id); }
  NSDict.prototype.get = function (k) { var e = this.m.get(dictKey(k)); return e ? e[1] : null; };
  NSDict.prototype.set = function (k, v) { var kk = dictKey(k); if (typeof k !== 'string' && k instanceof MStr) k = k.s; var e = this.m.get(kk); if (e) e[1] = v; else this.m.set(kk, [k, v]); };
  NSDict.prototype.entries = function () { return Array.from(this.m.values()); };

  /* ---------- lexer ---------- */
  var OPS = ['>>=', '<<=', '...', '->', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '@', '#'];
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    function push(t) { t.line = t.line || line; toks.push(t); }
    function esc(j) { var d = src[j + 1]; var map = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', '"': '"', "'": "'", a: '\x07', b: '\b', f: '\f', v: '\v' }; return map[d] !== undefined ? map[d] : d; }
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { var e = src.indexOf('*/', i + 2); if (e < 0) e = n; for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 2; continue; }
      if (c === '#' ) { // preprocessor line
        var le = src.indexOf('\n', i); if (le < 0) le = n;
        var dl = src.slice(i, le).trim();
        var dm = /^#\s*define\s+(\w+)\s+(.+)$/.exec(dl);
        if (dm) push({ k: 'define', name: dm[1], v: dm[2] });
        i = le; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        var m = /^(0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)([uUlLfF]*)/.exec(src.slice(i));
        var txt = m[1];
        push({ k: 'num', v: /^0x/i.test(txt) ? parseInt(txt, 16) : parseFloat(txt), dbl: /[.eE]/.test(txt) && !/^0x/i.test(txt) || /f/i.test(m[2]) && /[.eE]/.test(txt) });
        i += m[0].length; continue;
      }
      if (/[A-Za-z_]/.test(c)) { var w = /^[A-Za-z_]\w*/.exec(src.slice(i))[0]; push({ k: 'id', v: w }); i += w.length; continue; }
      if (c === '"') {
        var s = '', sl = line; i++;
        for (;;) { if (i >= n || src[i] === '\n') throw new PErr('missing terminating \'"\' character', sl); if (src[i] === '"') { i++; break; } if (src[i] === '\\') { s += esc(i); i += 2; continue; } s += src[i++]; }
        // adjacent string literals join
        var lt = toks[toks.length - 1];
        if (lt && lt.k === 'str' && !lt.closedAt) { lt.v += s; continue; }
        push({ k: 'str', v: s, line: sl }); continue;
      }
      if (c === "'") { var ch; if (src[i + 1] === '\\') { ch = esc(i + 1); i += 4; } else { ch = src[i + 1]; i += 3; } push({ k: 'num', v: ch.charCodeAt(0), isChar: true }); continue; }
      var op = null;
      for (var k = 0; k < OPS.length; k++) if (src.startsWith(OPS[k], i)) { op = OPS[k]; break; }
      if (!op) throw new PErr('unexpected character \'' + c + '\'', line);
      push({ k: 'op', v: op }); i += op.length;
      if (op !== '@' && toks.length > 1 && toks[toks.length - 2].k === 'str') toks[toks.length - 2].closedAt = true;
    }
    push({ k: 'eof' });
    // apply simple #defines
    var defs = Object.create(null), outT = [];
    toks.forEach(function (t) {
      if (t.k === 'define') { try { defs[t.name] = lex(t.v).filter(function (x) { return x.k !== 'eof'; }); } catch (e) { /* ignore */ } return; }
      if (t.k === 'id' && defs[t.v]) { defs[t.v].forEach(function (d) { outT.push(Object.assign({}, d, { line: t.line })); }); return; }
      outT.push(t);
    });
    return outT;
  }

  /* ---------- parser ---------- */
  var CTYPES = { int: 1, float: 1, double: 1, char: 1, BOOL: 1, bool: 1, long: 1, short: 1, unsigned: 1, signed: 1, void: 1, id: 1, NSInteger: 1, NSUInteger: 1, CGFloat: 1, instancetype: 1, const: 1, static: 1, size_t: 1, NSTimeInterval: 1, SEL: 1, Class: 1, __block: 1, __weak: 1, __strong: 1, uint32_t: 1, int32_t: 1, int64_t: 1, uint64_t: 1, NSRange: 1 };
  var NSTYPES = /^(NS[A-Z]\w*|[A-Z]\w*)$/;
  function typeKind(words) {
    var w = words.join(' ');
    if (/\b(double|float|CGFloat|NSTimeInterval)\b/.test(w)) return 'double';
    if (/\bchar\b/.test(w) && !/\*/.test(w)) return 'char';
    if (/\b(BOOL|bool)\b/.test(w)) return 'bool';
    if (/\b(int|long|short|unsigned|signed|NSInteger|NSUInteger|size_t|uint32_t|int32_t|int64_t|uint64_t)\b/.test(w)) return 'int';
    if (/\bvoid\b/.test(w) && !/\*/.test(w)) return 'void';
    return 'obj';
  }
  function parse(src, classNames) {
    var toks = lex(src), p = 0;
    var known = classNames || Object.create(null);
    // pre-scan class names
    for (var q = 0; q < toks.length - 1; q++) if (toks[q].k === 'op' && toks[q].v === '@' && toks[q + 1].k === 'id' && (toks[q + 1].v === 'interface' || toks[q + 1].v === 'implementation' || toks[q + 1].v === 'class') && toks[q + 2] && toks[q + 2].k === 'id') known[toks[q + 2].v] = 1;
    function peek(o) { return toks[p + (o || 0)]; }
    function next() { return toks[p++]; }
    function isOp(v, o) { var t = peek(o); return t && t.k === 'op' && t.v === v; }
    function isId(v, o) { var t = peek(o); return t && t.k === 'id' && t.v === v; }
    function desc(t) { return t.k === 'eof' ? 'end of file' : t.k === 'str' ? 'string' : '\'' + t.v + '\''; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg, t.line); }
    function expect(v, what) { if (!isOp(v)) err('expected \'' + v + '\'' + (what ? ' ' + what : '') + ' (found ' + desc(peek()) + ')'); return next(); }
    function isTypeName(t) { return t && t.k === 'id' && (CTYPES[t.v] || known[t.v] || /^NS[A-Z]/.test(t.v) && t.v !== 'NSLog' && !/^NSMake/.test(t.v)); }
    function isDeclStart() {
      var t = peek();
      if (!isTypeName(t)) return false;
      if (CTYPES[t.v]) return !(t.v === 'id' && (isOp('=', 1) || isOp('.', 1)));
      // ClassName * name  /  ClassName name (rare)  — but not [Class msg] or Class.method
      return isOp('*', 1) || (peek(1).k === 'id' && !isOp('(', 2) || peek(1).k === 'id' && isOp('(', 2) === false) || isOp('<', 1);
    }
    function parseType() {
      var words = [], ptr = 0, cls = null;
      while (peek().k === 'id' && (CTYPES[peek().v] || known[peek().v] || /^NS[A-Z]/.test(peek().v) || /^(nonnull|nullable|_Nonnull|_Nullable|__kindof)$/.test(peek().v))) { var w = next().v; if (!CTYPES[w] && !/^(nonnull|nullable|_Nonnull|_Nullable|__kindof)$/.test(w)) cls = w; words.push(w); if (isOp('<')) { var d = 0; do { var x = next(); if (x.v === '<') d++; else if (x.v === '>') d--; else if (x.v === '>>') d -= 2; } while (d > 0); } }
      while (isOp('*')) { next(); ptr++; }
      if (!words.length) err('expected a type (found ' + desc(peek()) + ')');
      return { words: words, ptr: ptr, cls: cls, kind: ptr && !cls && /\bchar\b/.test(words.join(' ')) ? 'cstr' : ptr ? 'obj' : typeKind(words) };
    }
    function program() {
      var items = [];
      while (peek().k !== 'eof') {
        if (isOp('@')) {
          var kw = peek(1).v;
          if (kw === 'interface' || kw === 'protocol') { items.push(interfaceDecl()); continue; }
          if (kw === 'implementation') { items.push(implDecl()); continue; }
          if (kw === 'class') { next(); next(); while (!isOp(';')) next(); next(); continue; }
          err('unexpected @' + kw);
        }
        if (isOp(';')) { next(); continue; }
        if (isId('typedef')) { while (!isOp(';')) next(); next(); continue; }
        if (isId('extern')) next();
        // function or global variable
        var t = parseType();
        var nameTok = next(); if (nameTok.k !== 'id') err('expected a name (found ' + desc(nameTok) + ')', nameTok);
        if (isOp('(')) {
          var ps = cParams();
          if (isOp(';')) { next(); continue; } // prototype
          var body = block();
          items.push({ t: 'func', name: nameTok.v, rtype: t, params: ps, body: body, line: nameTok.line });
          continue;
        }
        p -= 1;
        var d = declRest(t);
        expect(';');
        items.push({ t: 'global', decl: d });
      }
      return items;
    }
    function cParams() {
      expect('('); var ps = [];
      if (isId('void') && isOp(')', 1)) { next(); }
      while (!isOp(')')) {
        if (isOp('...')) { next(); ps.push({ name: '...', varargs: true }); continue; }
        var t = parseType(); var nm = peek().k === 'id' ? next().v : '_' + ps.length;
        var arr = false; while (isOp('[')) { while (!isOp(']')) next(); next(); arr = true; }
        ps.push({ name: nm, type: arr ? { kind: 'arr', words: t.words } : t });
        if (isOp(',')) next();
      }
      next();
      return ps;
    }
    function interfaceDecl() {
      next(); var kind = next().v; var name = next().v; var sup = null, isCategory = false;
      if (isOp(':')) { next(); sup = next().v; }
      if (isOp('(')) { isCategory = true; while (!isOp(')')) next(); next(); }
      if (isOp('<')) { while (!isOp('>')) next(); next(); }
      var ivars = [], props = [];
      if (isOp('{')) { next(); while (!isOp('}')) { if (isOp('@')) { next(); next(); continue; } var t = parseType(); do { if (isOp(',')) next(); var stars = 0; while (isOp('*')) { next(); stars++; } var nm = next().v; ivars.push({ name: nm, type: t }); } while (isOp(',')); expect(';'); } next(); }
      while (!(isOp('@') && isId('end', 1))) {
        if (peek().k === 'eof') err('missing @end');
        if (isOp('@') && isId('property', 1)) {
          next(); next(); var attrs = {};
          if (isOp('(')) { next(); while (!isOp(')')) { var a = next(); if (a.k === 'id') { if ((a.v === 'getter' || a.v === 'setter') && isOp('=')) { next(); var gn = next().v; if (isOp(':')) next(); attrs[a.v] = gn; } else attrs[a.v] = true; } } next(); }
          var pt = parseType();
          do { if (isOp(',')) next(); while (isOp('*')) next(); var pn = next().v; props.push({ name: pn, type: pt, attrs: attrs }); } while (isOp(','));
          expect(';'); continue;
        }
        if (isOp('@')) { next(); next(); continue; } // @optional / @required
        if (isOp('-') || isOp('+')) { methodSig(); expect(';'); continue; }
        next();
      }
      next(); next();
      return { t: kind === 'protocol' ? 'protocol' : 'interface', name: name, sup: sup, ivars: ivars, props: props, isCategory: isCategory };
    }
    function methodSig() {
      var isClass = next().v === '+';
      var rtype = { kind: 'obj', words: ['id'] };
      if (isOp('(')) { next(); rtype = parseType(); expect(')'); }
      var parts = [], params = [];
      var first = next(); if (first.k !== 'id') err('expected a method name');
      if (isOp(':')) {
        var part = first.v;
        for (;;) {
          next(); var ptype = { kind: 'obj', words: ['id'] }; if (isOp('(')) { next(); ptype = parseType(); expect(')'); }
          var pn = next().v; parts.push(part); params.push({ name: pn, type: ptype });
          if (peek().k === 'id' && isOp(':', 1)) { part = next().v; continue; }
          if (isOp(':')) { part = ''; continue; }
          break;
        }
        return { isClass: isClass, rtype: rtype, sel: parts.map(function (x) { return x + ':'; }).join(''), params: params };
      }
      return { isClass: isClass, rtype: rtype, sel: first.v, params: [] };
    }
    function implDecl() {
      next(); next(); var name = next().v; var ivars = [], methods = [];
      if (isOp('(')) { while (!isOp(')')) next(); next(); }
      if (isOp('{')) { next(); while (!isOp('}')) { var t = parseType(); do { if (isOp(',')) next(); while (isOp('*')) next(); ivars.push({ name: next().v, type: t }); } while (isOp(',')); expect(';'); } next(); }
      while (!(isOp('@') && isId('end', 1))) {
        if (peek().k === 'eof') err('missing @end in @implementation ' + name);
        if (isOp('@') && (isId('synthesize', 1) || isId('dynamic', 1))) { while (!isOp(';')) next(); next(); continue; }
        if (isOp('-') || isOp('+')) { var sig = methodSig(); var line = peek().line; if (isOp(';')) next(); var body = block(); sig.body = body; sig.line = line; methods.push(sig); continue; }
        err('expected a method (- or +) in @implementation (found ' + desc(peek()) + ')');
      }
      next(); next();
      return { t: 'impl', name: name, ivars: ivars, methods: methods };
    }
    function block() { expect('{'); var b = []; while (!isOp('}')) { if (peek().k === 'eof') err('expected \'}\' at end of input'); b.push(statement()); } next(); return { t: 'block', body: b }; }
    function declRest(t) {
      var decls = [];
      do {
        if (isOp(',')) next();
        var extraPtr = 0; while (isOp('*')) { next(); extraPtr++; }
        var isBlockVar = false, bparams = null;
        if (isOp('(') && isOp('^', 1)) { next(); next(); var bn = next().v; next(); bparams = cParams(); decls.push({ name: bn, type: { kind: 'obj', words: ['block'] }, init: isOp('=') ? (next(), expr(true)) : null }); isBlockVar = true; continue; }
        var nm = next(); if (nm.k !== 'id') err('expected a variable name (found ' + desc(nm) + ')', nm);
        var dims = [];
        while (isOp('[')) { next(); dims.push(isOp(']') ? null : expr()); expect(']'); }
        var type = extraPtr ? { kind: t.cls ? 'obj' : /\bchar\b/.test(t.words.join(' ')) ? 'cstr' : 'obj', words: t.words, cls: t.cls, ptr: t.ptr + extraPtr } : t;
        var init = null;
        if (isOp('=')) { next(); init = isOp('{') ? initList() : expr(true); }
        decls.push({ name: nm.v, type: type, dims: dims, init: init, line: nm.line });
        void isBlockVar; void bparams;
      } while (isOp(','));
      return { t: 'decl', decls: decls, line: decls[0] && decls[0].line };
    }
    function initList() { next(); var items = []; while (!isOp('}')) { items.push(isOp('{') ? initList() : expr(true)); if (isOp(',')) next(); } next(); return { t: 'initlist', items: items }; }
    function statement() {
      var t = peek(), line = t.line;
      if (isOp('{')) { var b = block(); return b; }
      if (isOp(';')) { next(); return { t: 'empty' }; }
      if (isOp('@')) {
        if (isId('autoreleasepool', 1)) { next(); next(); return block(); }
        if (isId('try', 1)) {
          next(); next(); var tb = block(), catches = [], fin = null;
          while (isOp('@') && isId('catch', 1)) { next(); next(); expect('('); var ct = parseType(); var cv = next().v; expect(')'); catches.push({ v: cv, type: ct, body: block() }); }
          if (isOp('@') && isId('finally', 1)) { next(); next(); fin = block(); }
          return { t: 'try', body: tb, catches: catches, fin: fin, line: line };
        }
        if (isId('throw', 1)) { next(); next(); var te = isOp(';') ? null : expr(); expect(';'); return { t: 'throw', e: te, line: line }; }
      }
      if (t.k === 'id') {
        switch (t.v) {
          case 'if': { next(); expect('('); var c = expr(); expect(')'); var th = statement(), el = null; if (isId('else')) { next(); el = statement(); } return { t: 'if', c: c, a: th, b: el, line: line }; }
          case 'while': { next(); expect('('); var wc = expr(); expect(')'); return { t: 'while', c: wc, body: statement(), line: line }; }
          case 'do': { next(); var db = statement(); if (!isId('while')) err('expected \'while\' in do/while loop'); next(); expect('('); var dc = expr(); expect(')'); expect(';'); return { t: 'dowhile', c: dc, body: db, line: line }; }
          case 'for': {
            next(); expect('(');
            // for (Type *x in coll)
            var save = p;
            if (isTypeName(peek()) || peek().k === 'id' && isId('in', 1)) {
              var ft = null; if (!isId('in', 1)) { try { ft = parseType(); } catch (e) { ft = null; } }
              if (peek().k === 'id' && isId('in', 1)) { var vn = next().v; next(); var coll = expr(); expect(')'); return { t: 'forin', v: vn, declared: !!ft, coll: coll, body: statement(), line: line }; }
              p = save;
            }
            var init = isOp(';') ? null : isDeclStart() ? declRest(parseType()) : { t: 'expr', e: expr() }; expect(';');
            var cond = isOp(';') ? null : expr(); expect(';');
            var step = isOp(')') ? null : expr(); expect(')');
            return { t: 'for', init: init, c: cond, step: step, body: statement(), line: line };
          }
          case 'switch': {
            next(); expect('('); var sv = expr(); expect(')'); expect('{'); var cases = [];
            while (!isOp('}')) {
              if (isId('case')) { next(); var ce = expr(); expect(':'); cases.push({ v: ce, body: [] }); continue; }
              if (isId('default')) { next(); expect(':'); cases.push({ def: true, body: [] }); continue; }
              if (!cases.length) err('statement before the first case in switch');
              cases[cases.length - 1].body.push(statement());
            }
            next(); return { t: 'switch', v: sv, cases: cases, line: line };
          }
          case 'return': { next(); var rv = isOp(';') ? null : expr(); expect(';', 'after return'); return { t: 'return', e: rv, line: line }; }
          case 'break': next(); expect(';'); return { t: 'break', line: line };
          case 'continue': next(); expect(';'); return { t: 'continue', line: line };
        }
        if (isDeclStart()) { var d = declRest(parseType()); expect(';', 'at end of declaration'); return d; }
      }
      var e = expr();
      expect(';', 'at end of statement');
      return { t: 'expr', e: e, line: line };
    }
    // expressions (C precedence)
    function expr(noComma) { var e = assign(); if (!noComma) while (isOp(',')) { next(); e = { t: 'comma', a: e, b: assign() }; } return e; }
    var ASSIGN = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '&=': 1, '|=': 1, '^=': 1, '<<=': 1, '>>=': 1 };
    function assign() { var l = ternary(); if (peek().k === 'op' && ASSIGN[peek().v]) { var op = next().v, ln = peek().line; return { t: 'assign', op: op, l: l, r: assign(), line: ln }; } return l; }
    function ternary() { var c = binary(0); if (isOp('?')) { next(); if (isOp(':')) { next(); return { t: 'elvis', a: c, b: ternary() }; } var a = expr(true); expect(':'); return { t: 'tern', c: c, a: a, b: ternary() }; } return c; }
    var LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    function binary(lv) {
      if (lv === LEVELS.length) return unary();
      var l = binary(lv + 1);
      while (peek().k === 'op' && LEVELS[lv].indexOf(peek().v) >= 0) { var op = next().v, ln = peek().line; l = { t: 'bin', op: op, a: l, b: binary(lv + 1), line: ln }; }
      return l;
    }
    function unary() {
      var t = peek();
      if (t.k === 'op') {
        if (t.v === '-') { next(); var e = unary(); return e.t === 'num' ? { t: 'num', v: -e.v, dbl: e.dbl } : { t: 'neg', e: e }; }
        if (t.v === '+') { next(); return unary(); }
        if (t.v === '!') { next(); return { t: 'not', e: unary() }; }
        if (t.v === '~') { next(); return { t: 'bnot', e: unary() }; }
        if (t.v === '++' || t.v === '--') { next(); return { t: 'preinc', op: t.v, e: unary() }; }
        if (t.v === '&') { next(); return { t: 'addr', e: unary() }; }
        if (t.v === '*') { next(); return { t: 'deref', e: unary() }; }
        if (t.v === '(' && isTypeName(peek(1)) && (CTYPES[peek(1).v] || isOp('*', 2) || isOp(')', 2))) {
          // cast
          next(); var ct = parseType(); expect(')'); return { t: 'cast', type: ct, e: unary() };
        }
        if (t.v === '^') return blockLit();
      }
      if (t.k === 'id' && t.v === 'sizeof') { next(); expect('('); var d = 0; while (!(isOp(')') && d === 0)) { if (isOp('(')) d++; if (isOp(')')) d--; next(); } next(); return { t: 'num', v: 8 }; }
      return postfix(primary());
    }
    function blockLit() {
      next(); var ps = [];
      if (peek().k === 'id' && !isOp('{')) { parseType(); }
      if (isOp('(')) ps = cParams();
      var body = block();
      return { t: 'blocklit', params: ps, body: body };
    }
    function postfix(e) {
      for (;;) {
        if (isOp('[')) { next(); var ix = expr(); expect(']'); e = { t: 'index', obj: e, ix: ix, line: peek().line }; continue; }
        if (isOp('(')) { next(); var args = []; while (!isOp(')')) { args.push(assign()); if (isOp(',')) next(); else if (!isOp(')')) err('expected \')\' (found ' + desc(peek()) + ')'); } next(); e = { t: 'call', f: e, args: args, line: peek().line }; continue; }
        if (isOp('.') || isOp('->')) { var arrow = next().v === '->'; var nm = next(); e = { t: arrow ? 'ivar' : 'dot', obj: e, name: nm.v, line: nm.line }; continue; }
        if (isOp('++') || isOp('--')) { e = { t: 'postinc', op: next().v, e: e }; continue; }
        return e;
      }
    }
    function primary() {
      var t = next();
      switch (t.k) {
        case 'num': return { t: 'num', v: t.v, dbl: t.dbl, isChar: t.isChar };
        case 'str': return { t: 'cstr', v: t.v };
        case 'id':
          switch (t.v) {
            case 'YES': case 'true': return { t: 'num', v: 1, bool: true };
            case 'NO': case 'false': return { t: 'num', v: 0, bool: true };
            case 'nil': case 'NULL': case 'Nil': return { t: 'nil' };
            case 'self': return { t: 'self' };
            case 'super': return { t: 'super' };
          }
          return { t: 'name', name: t.v, line: t.line };
        case 'op':
          if (t.v === '(') { var e = expr(); expect(')'); return e; }
          if (t.v === '[') return message(t.line);
          if (t.v === '@') return atLiteral(t.line);
          break;
      }
      err('expected an expression (found ' + desc(t) + ')', t);
    }
    function message(line) {
      var recv;
      if (peek().k === 'id' && (known[peek().v] || /^NS[A-Z]/.test(peek().v)) && peek(1).k === 'id') { recv = { t: 'classref', name: next().v }; }
      else recv = expr(true);
      var first = next(); if (first.k !== 'id') err('expected a method name after the receiver (found ' + desc(first) + ')', first);
      if (!isOp(':')) { expect(']', 'to end the message'); return { t: 'msg', recv: recv, sel: first.v, args: [], line: line }; }
      var parts = [], args = [], part = first.v, varargs = [];
      for (;;) {
        next(); parts.push(part); args.push(assign());
        while (isOp(',')) { next(); varargs.push(assign()); }
        if (peek().k === 'id' && isOp(':', 1)) { part = next().v; continue; }
        break;
      }
      expect(']', 'to end the message');
      return { t: 'msg', recv: recv, sel: parts.map(function (x) { return x + ':'; }).join(''), args: args, varargs: varargs, line: line };
    }
    function atLiteral(line) {
      var t = peek();
      if (t.k === 'str') { next(); return { t: 'nsstr', v: t.v }; }
      if (t.k === 'num') { next(); return { t: 'nsnum', e: { t: 'num', v: t.v, dbl: t.dbl } }; }
      if (isOp('-') && peek(1).k === 'num') { next(); var nn = next(); return { t: 'nsnum', e: { t: 'num', v: -nn.v, dbl: nn.dbl } }; }
      if (t.k === 'id' && (t.v === 'YES' || t.v === 'NO' || t.v === 'true' || t.v === 'false')) { next(); return { t: 'nsnum', e: { t: 'num', v: t.v === 'YES' || t.v === 'true' ? 1 : 0, bool: true }, bool: true }; }
      if (isOp('(')) { next(); var e = expr(); expect(')'); return { t: 'box', e: e }; }
      if (isOp('[')) { next(); var items = []; while (!isOp(']')) { items.push(assign()); if (isOp(',')) next(); else if (!isOp(']')) err('expected \',\' or \']\' in array literal'); } next(); return { t: 'arrlit', items: items }; }
      if (isOp('{')) { next(); var ents = []; while (!isOp('}')) { var k = assign(); expect(':', 'between key and value'); ents.push({ k: k, v: assign() }); if (isOp(',')) next(); } next(); return { t: 'dictlit', entries: ents }; }
      if (isId('selector')) { next(); expect('('); var sel = ''; while (!isOp(')')) sel += next().v; next(); return { t: 'selector', v: sel }; }
      err('unexpected @ here');
    }
    return program();
  }

  /* ---------- interpreter ---------- */
  function run(code, stdin) {
    var out = '', steps = 0, MAX = 2e7, curLine = 0;
    var input = stdin || '', inPos = 0;
    function tick() { if (++steps > MAX) throw new Timeout(); }
    function write(s) { out += s; if (out.length > 200000) { out = out.slice(0, 200000) + '\n...(too much output, stopped)'; throw new ExitSig(0); } }
    function rtErr(name, reason) { throw new OThrow(new NSExc(name, reason), curLine); }
    function Env(parent) { this.vars = new Map(); this.parent = parent; }
    Env.prototype.find = function (n) { for (var e = this; e; e = e.parent) if (e.vars.has(n)) return e; return null; };
    var globals = new Env(null), funcs = Object.create(null), classes = Object.create(null);

    // ----- description (what %@ prints) -----
    function hex(o) { return '0x6000' + (0x00c04000 + o.id * 0x20).toString(16); }
    function desc(v, indent) {
      indent = indent || '';
      if (v === null || v === undefined) return '(null)';
      var s = strOf(v); if (s !== null) return s;
      if (v instanceof NSNum) return v.kind === 'double' ? fmtG(v.v) : String(v.v);
      if (typeof v === 'number') return String(v);
      if (v instanceof Dbl) return fmtG(v.v);
      if (v instanceof NSArr) { if (!v.a.length) return '(\n' + indent + ')'; return '(\n' + v.a.map(function (x) { return indent + '    ' + inner(x, indent + '    '); }).join(',\n') + '\n' + indent + ')'; }
      if (v instanceof NSDict) { var es = v.entries().slice(); if (es.every(function (e) { return typeof e[0] === 'string'; })) es.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; }); if (!es.length) return '{\n' + indent + '}'; return '{\n' + es.map(function (e) { return indent + '    ' + inner(e[0], indent + '    ') + ' = ' + inner(e[1], indent + '    ') + ';'; }).join('\n') + '\n' + indent + '}'; }
      if (v instanceof OObj) { var dm = findMethod(v.cls, 'description', false); if (dm) return desc(callMethod(dm, v, [], v.cls)); return '<' + v.cls.name + ': ' + hex(v) + '>'; }
      if (v instanceof OClass) return v.name;
      if (v instanceof Block) return '<__NSMallocBlock__: 0x600000c08000>';
      if (v instanceof NSExc) return v.reason;
      if (v && v.range) return '{' + v.location + ', ' + v.length + '}';
      return String(v);
    }
    function inner(v, ind) { var s = strOf(v); if (s !== null) return /^[A-Za-z0-9_.]+$/.test(s) && s.length ? s : '"' + s.replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"'; return desc(v, ind); }
    function fmtG(x) { if (Number.isInteger(x) && Math.abs(x) < 1e16) return String(x); var s = x.toPrecision(17); s = String(parseFloat(s)); return s; }
    function cformat(fmt, args, objc) {
      var ai = 0;
      return fmt.replace(/%([-+ 0#]*)(\d+|\*)?(?:\.(\d+|\*))?(hh|h|ll|l|L|q|z|t|j)?([diouxXeEfgGcsp@%])/g, function (m, flg, w, pr, len, conv) {
        if (conv === '%') return '%';
        if (w === '*') w = nv(args[ai++]);
        if (pr === '*') pr = nv(args[ai++]);
        var v = args[ai++], s;
        if (v === undefined) v = 0;
        switch (conv) {
          case '@': s = desc(v); break;
          case 'd': case 'i': { var n = Math.trunc(nv(numify(v))); if (Number.isNaN(n)) n = 0; s = String(Math.abs(n)); if (pr) s = s.padStart(+pr, '0'); s = (n < 0 ? '-' : /\+/.test(flg) ? '+' : / /.test(flg) ? ' ' : '') + s; break; }
          case 'u': s = String(Math.trunc(nv(numify(v))) >>> 0); break;
          case 'o': s = (Math.trunc(nv(numify(v))) >>> 0).toString(8); break;
          case 'x': case 'X': s = (Math.trunc(nv(numify(v))) >>> 0).toString(16); if (conv === 'X') s = s.toUpperCase(); if (/#/.test(flg)) s = '0x' + s; break;
          case 'f': { var x = nv(numify(v)); s = Math.abs(x).toFixed(pr === undefined ? 6 : +pr); s = (x < 0 || Object.is(x, -0) && false ? '-' : /\+/.test(flg) ? '+' : '') + s; break; }
          case 'e': case 'E': { var y = nv(numify(v)); s = y.toExponential(pr === undefined ? 6 : +pr).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') s = s.toUpperCase(); break; }
          case 'g': case 'G': { var z = nv(numify(v)); var pz = pr === undefined ? 6 : +pr || 1; s = String(+z.toPrecision(pz)); if (/e/.test(s)) s = z.toExponential(pz - 1).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2'); break; }
          case 'c': s = String.fromCharCode(nv(numify(v))); break;
          case 's': { var cs = strOf(v); s = cs !== null ? cs : v instanceof CArr ? carrToStr(v) : '(null)'; if (pr !== undefined) s = s.slice(0, +pr); break; }
          case 'p': s = v && v.id ? hex(v) : '0x0'; break;
        }
        if (w && s.length < +w) s = /-/.test(flg) ? s.padEnd(+w) : /0/.test(flg) && /[diouxXfeEgG]/.test(conv) ? (s[0] === '-' ? '-' + s.slice(1).padStart(+w - 1, '0') : s.padStart(+w, '0')) : s.padStart(+w);
        void objc;
        return s;
      });
    }
    function numify(v) { if (v instanceof NSNum) return v.kind === 'double' ? new Dbl(v.v) : v.v; if (typeof v === 'boolean') return v ? 1 : 0; if (v === null) return 0; return v; }
    function carrToStr(c) { var s = ''; for (var i = 0; i < c.a.length && c.a[i]; i++) s += String.fromCharCode(c.a[i]); return s; }

    // ----- typed values -----
    function coerce(v, type) {
      if (!type) return v;
      switch (type.kind) {
        case 'int': if (v instanceof Dbl) return Math.trunc(v.v); if (v instanceof NSNum) rtErr('TypeError', 'can\'t put an NSNumber in an int — use [num intValue]'); if (typeof v === 'boolean') return v ? 1 : 0; if (v === null) return 0; if (typeof v === 'string' || v instanceof OObj) rtErr('TypeError', 'can\'t put an object (' + typeName(v) + ') in an int variable'); return v | 0 === v ? v : Math.trunc(v);
        case 'char': return Math.trunc(nv(v)) & 255;
        case 'bool': return nv(v) ? 1 : 0;
        case 'double': if (v instanceof NSNum) rtErr('TypeError', 'can\'t put an NSNumber in a double — use [num doubleValue]'); return new Dbl(nv(v));
      }
      return v;
    }
    function typeName(v) { if (v === null) return 'nil'; if (typeof v === 'string') return 'NSString'; if (v instanceof MStr) return 'NSMutableString'; if (v instanceof NSNum) return 'NSNumber'; if (v instanceof NSArr) return v.mutable ? 'NSMutableArray' : 'NSArray'; if (v instanceof NSDict) return v.mutable ? 'NSMutableDictionary' : 'NSDictionary'; if (v instanceof OObj) return v.cls.name; if (isNum(v)) return 'number'; return 'id'; }
    function truthy(v) { if (v === null || v === undefined) return false; if (isNum(v)) return nv(v) !== 0; return true; }

    // ----- arithmetic -----
    function arith(op, a, b) {
      if ((typeof a === 'string' || a instanceof OObj || a instanceof NSArr) && (op === '+' || op === '-')) rtErr('TypeError', 'can\'t do ' + op + ' with an object (' + typeName(a) + '); for text use stringByAppendingString:');
      if (a instanceof NSNum || b instanceof NSNum) rtErr('TypeError', 'can\'t do maths on an NSNumber directly — use [num intValue] or [num doubleValue]');
      var d = a instanceof Dbl || b instanceof Dbl, x = nv(a), y = nv(b);
      switch (op) {
        case '+': return d ? new Dbl(x + y) : (x + y) | 0;
        case '-': return d ? new Dbl(x - y) : (x - y) | 0;
        case '*': return d ? new Dbl(x * y) : Math.imul(x, y);
        case '/': if (d) return new Dbl(x / y); if (y === 0) rtErr('SIGFPE', 'integer division by zero (the program crashed)'); return Math.trunc(x / y);
        case '%': if (d) rtErr('TypeError', 'invalid operands to binary % (% only works on whole numbers; use fmod)'); if (y === 0) rtErr('SIGFPE', 'integer division by zero (the program crashed)'); return x % y;
        case '<<': return x << y; case '>>': return x >> y; case '&': return x & y; case '|': return x | y; case '^': return x ^ y;
        case '<': return x < y ? 1 : 0; case '>': return x > y ? 1 : 0; case '<=': return x <= y ? 1 : 0; case '>=': return x >= y ? 1 : 0;
        case '==': return isNum(a) && isNum(b) ? (x === y ? 1 : 0) : (a === b ? 1 : 0);
        case '!=': return isNum(a) && isNum(b) ? (x !== y ? 1 : 0) : (a !== b ? 1 : 0);
      }
    }

    // ----- classes -----
    var NSObjectCls = new OClass('NSObject');
    classes.NSObject = NSObjectCls;
    function findMethod(cls, sel, isClass) { for (var c = cls; c; c = c.sup) { var t = isClass ? c.cmethods : c.imethods; if (t[sel]) return t[sel]; } return null; }
    function findProp(cls, name) { for (var c = cls; c; c = c.sup) for (var i = 0; i < c.props.length; i++) if (c.props[i].name === name || c.props[i].attrs.getter === name) return c.props[i]; return null; }
    function allIvars(cls) { var r = []; for (var c = cls; c; c = c.sup) { c.ivars.forEach(function (v) { r.push(v); }); c.props.forEach(function (pp) { r.push({ name: '_' + pp.name, type: pp.type }); }); } return r; }
    function alloc(cls) { var o = new OObj(cls); allIvars(cls).forEach(function (iv) { o.iv.set(iv.name, iv.type && iv.type.kind === 'int' || iv.type && iv.type.kind === 'bool' || iv.type && iv.type.kind === 'char' ? 0 : iv.type && iv.type.kind === 'double' ? new Dbl(0) : null); }); return o; }
    var depth = 0;
    function callMethod(m, self, args, cls) {
      var env = new Env(globals);
      env.vars.set('self', { v: self });
      env.vars.set('_cls', { v: cls });
      m.params.forEach(function (p, i) { env.vars.set(p.name, { v: coerce(args[i] === undefined ? null : args[i], p.type), type: p.type }); });
      depth++; if (depth > 2500) { depth = 0; rtErr('EXC_BAD_ACCESS', 'stack overflow (a method keeps calling itself and never stops)'); }
      try { execStmt(m.body, env); return m.rtype && m.rtype.kind === 'void' ? undefined : null; }
      catch (e) { if (e instanceof RetSig) return m.rtype ? coerce(e.v, m.rtype) : e.v; throw e; }
      finally { depth--; }
    }

    // ----- sending messages -----
    function send(recv, sel, args, node, env, superOf) {
      tick();
      if (recv === null || recv === undefined) return null; // messages to nil do nothing
      if (recv instanceof OClass) return sendClass(recv, sel, args, node);
      if (recv instanceof OObj) {
        var start = superOf ? superOf.sup : recv.cls;
        var m = findMethod(start, sel, false);
        if (m) return callMethod(m, recv, args, m.cls);
        // properties
        var pr = findProp(start, sel);
        if (pr && !args.length) return recv.iv.get('_' + pr.name);
        var sm = /^set([A-Z]\w*):$/.exec(sel);
        if (sm) { var pn = sm[1][0].toLowerCase() + sm[1].slice(1); var pr2 = findProp(start, pn); if (pr2) { if (pr2.attrs.readonly) rtErr('NSInvalidArgumentException', '-[' + recv.cls.name + ' ' + sel + ']: property is readonly'); var v = args[0]; if (pr2.attrs.copy && v instanceof MStr) v = v.s; if (pr2.attrs.copy && v instanceof NSArr) v = new NSArr(v.a.slice(), false); recv.iv.set('_' + pr2.name, coerce(v, pr2.type)); return undefined; } }
        switch (sel) {
          case 'init': return recv;
          case 'description': return '<' + recv.cls.name + ': ' + hex(recv) + '>';
          case 'class': return recv.cls;
          case 'isKindOfClass:': { for (var c = recv.cls; c; c = c.sup) if (c === args[0]) return 1; return 0; }
          case 'isMemberOfClass:': return recv.cls === args[0] ? 1 : 0;
          case 'respondsToSelector:': return findMethod(recv.cls, args[0], false) || findProp(recv.cls, args[0]) ? 1 : 0;
          case 'isEqual:': return recv === args[0] ? 1 : 0;
          case 'hash': return recv.id;
          case 'copy': return recv;
          case 'performSelector:': return send(recv, args[0], [], node, env);
          case 'performSelector:withObject:': return send(recv, args[0], [args[1]], node, env);
        }
        rtErr('NSInvalidArgumentException', '-[' + recv.cls.name + ' ' + sel + ']: unrecognized selector sent to instance ' + hex(recv));
      }
      var s = strOf(recv);
      if (s !== null) { var r = strMsg(recv, s, sel, args, node); if (r !== undefined) return r === VOID ? undefined : r; }
      if (recv instanceof NSNum) { var r2 = numMsg(recv, sel, args); if (r2 !== undefined) return r2; }
      if (recv instanceof NSArr) { var r3 = arrMsg(recv, sel, args, node, env); if (r3 !== undefined) return r3 === VOID ? undefined : r3; }
      if (recv instanceof NSDict) { var r4 = dictMsg(recv, sel, args, node, env); if (r4 !== undefined) return r4 === VOID ? undefined : r4; }
      if (recv instanceof Block) { if (sel === 'invoke') return callBlock(recv, []); }
      if (recv instanceof NSExc) { if (sel === 'reason') return recv.reason; if (sel === 'name') return recv.name; if (sel === 'description') return recv.reason; }
      if (sel === 'description') return desc(recv);
      if (sel === 'isEqual:') return recv === args[0] ? 1 : 0;
      if (isNum(recv)) rtErr('TypeError', 'bad receiver type (' + (recv instanceof Dbl ? 'double' : 'int') + ') — you can only send messages to objects');
      rtErr('NSInvalidArgumentException', '-[' + typeName(recv) + ' ' + sel + ']: unrecognized selector sent to instance');
    }
    var VOID = { void: true };
    function sendClass(cls, sel, args, node) {
      var m = findMethod(cls, sel, true);
      if (m) return callMethod(m, cls, args, m.cls);
      switch (sel) {
        case 'alloc': return alloc(cls);
        case 'new': { var o = alloc(cls); return send(o, 'init', [], node); }
        case 'class': return cls;
        case 'description': return cls.name;
      }
      rtErr('NSInvalidArgumentException', '+[' + cls.name + ' ' + sel + ']: unrecognized selector sent to class');
    }
    function nsClassMsg(name, sel, args, node, env) {
      var a0 = args[0], va = (node.varargs || []).map(function (x) { return evalE(x, env); });
      switch (name) {
        case 'NSString': case 'NSMutableString': {
          var mk = function (s) { return name === 'NSMutableString' ? new MStr(s) : s; };
          if (sel === 'stringWithFormat:') return mk(cformat(strOf(a0), va, true));
          if (sel === 'stringWithString:' || sel === 'stringWithUTF8String:' || sel === 'stringWithCString:encoding:') return mk(strOf(a0) !== null ? strOf(a0) : a0 instanceof CArr ? carrToStr(a0) : '');
          if (sel === 'string' || sel === 'new') return mk('');
          if (sel === 'alloc') return { allocOf: name };
          if (sel === 'stringWithCapacity:') return mk('');
          break;
        }
        case 'NSNumber': {
          if (/^numberWith(Int|Integer|Long|LongLong|Short|UnsignedInt|UnsignedInteger|Char):$/.test(sel)) return new NSNum(Math.trunc(nv(a0)), 'int');
          if (/^numberWith(Double|Float):$/.test(sel)) return new NSNum(nv(a0), 'double');
          if (sel === 'numberWithBool:') return new NSNum(nv(a0) ? 1 : 0, 'bool');
          break;
        }
        case 'NSArray': case 'NSMutableArray': {
          var mut = name === 'NSMutableArray';
          if (sel === 'array' || sel === 'new' || sel === 'arrayWithCapacity:') return new NSArr([], mut);
          if (sel === 'arrayWithObjects:') { var items = [a0].concat(va); var nl = items.indexOf(null); if (nl < 0) rtErr('Warning', 'arrayWithObjects: needs nil at the end of the list'); return new NSArr(items.slice(0, nl), mut); }
          if (sel === 'arrayWithArray:') return new NSArr(a0 ? a0.a.slice() : [], mut);
          if (sel === 'arrayWithObject:') return new NSArr([a0], mut);
          if (sel === 'alloc') return { allocOf: name };
          break;
        }
        case 'NSDictionary': case 'NSMutableDictionary': {
          var mutd = name === 'NSMutableDictionary';
          if (sel === 'dictionary' || sel === 'new' || sel === 'dictionaryWithCapacity:') return new NSDict(mutd);
          if (sel === 'dictionaryWithDictionary:') { var d = new NSDict(mutd); if (a0) a0.entries().forEach(function (e) { d.set(e[0], e[1]); }); return d; }
          if (sel === 'dictionaryWithObjectsAndKeys:') { var list = [a0].concat(va), d2 = new NSDict(mutd); for (var i = 0; i + 1 < list.length && list[i] !== null; i += 2) d2.set(list[i + 1], list[i]); return d2; }
          if (sel === 'dictionaryWithObject:forKey:') { var d3 = new NSDict(mutd); d3.set(args[1], a0); return d3; }
          if (sel === 'alloc') return { allocOf: name };
          break;
        }
        case 'NSCharacterSet': if (/whitespace/.test(sel)) return { charset: 'ws' }; if (sel === 'punctuationCharacterSet') return { charset: 'punct' }; break;
        case 'NSDate': if (sel === 'date' || sel === 'new') return { date: new Date() }; break;
        case 'NSObject': if (sel === 'alloc') return alloc(NSObjectCls); if (sel === 'new') return alloc(NSObjectCls); break;
        case 'NSException': if (sel === 'exceptionWithName:reason:userInfo:') return new NSExc(strOf(a0), strOf(args[1])); if (sel === 'raise:format:') throw new OThrow(new NSExc(strOf(a0), cformat(strOf(args[1]), va)), curLine); break;
        case 'NSThread': return null;
        case 'NSProcessInfo': return { processInfo: true };
      }
      rtErr('NSInvalidArgumentException', '+[' + name + ' ' + sel + ']: unrecognized selector sent to class');
    }
    function strMsg(recv, s, sel, args, node) {
      var a0 = args[0], as0 = strOf(a0);
      var mut = recv instanceof MStr;
      switch (sel) {
        case 'length': return s.length;
        case 'description': case 'copy': return s;
        case 'mutableCopy': return new MStr(s);
        case 'uppercaseString': return s.toUpperCase();
        case 'lowercaseString': return s.toLowerCase();
        case 'capitalizedString': return s.toLowerCase().replace(/(^|\s)(\S)/g, function (m, a, b) { return a + b.toUpperCase(); });
        case 'stringByAppendingString:': if (as0 === null) rtErr('NSInvalidArgumentException', '*** -[NSString stringByAppendingString:]: nil argument'); return s + as0;
        case 'stringByAppendingFormat:': return s + cformat(as0, (node.varargsVals || []), true);
        case 'isEqualToString:': return as0 !== null && s === as0 ? 1 : 0;
        case 'isEqual:': return as0 !== null && s === as0 ? 1 : 0;
        case 'hasPrefix:': return s.startsWith(as0) ? 1 : 0;
        case 'hasSuffix:': return s.endsWith(as0) ? 1 : 0;
        case 'containsString:': return s.indexOf(as0) >= 0 ? 1 : 0;
        case 'characterAtIndex:': { var i = nv(a0); if (i < 0 || i >= s.length) rtErr('NSRangeException', '-[__NSCFString characterAtIndex:]: Range or index out of bounds'); return s.charCodeAt(i); }
        case 'substringToIndex:': { var e = nv(a0); if (e > s.length) rtErr('NSRangeException', '-[__NSCFString substringToIndex:]: Index ' + e + ' out of bounds; string length ' + s.length); return s.slice(0, e); }
        case 'substringFromIndex:': { var b = nv(a0); if (b > s.length) rtErr('NSRangeException', '-[__NSCFString substringFromIndex:]: Index ' + b + ' out of bounds; string length ' + s.length); return s.slice(b); }
        case 'substringWithRange:': { if (a0.location + a0.length > s.length) rtErr('NSRangeException', '-[__NSCFString substringWithRange:]: Range {' + a0.location + ', ' + a0.length + '} out of bounds; string length ' + s.length); return s.substr(a0.location, a0.length); }
        case 'intValue': case 'integerValue': case 'longLongValue': { var m = /^\s*[+-]?\d+/.exec(s); return m ? parseInt(m[0], 10) : 0; }
        case 'doubleValue': case 'floatValue': { var f = parseFloat(s); return new Dbl(isNaN(f) ? 0 : f); }
        case 'boolValue': return /^\s*[YyTt1-9]/.test(s) ? 1 : 0;
        case 'stringByReplacingOccurrencesOfString:withString:': return s.split(as0).join(strOf(args[1]));
        case 'componentsSeparatedByString:': return new NSArr(s.split(as0), false);
        case 'stringByTrimmingCharactersInSet:': return a0 && a0.charset === 'ws' ? s.trim() : s;
        case 'rangeOfString:': { var ix = s.indexOf(as0); return { range: true, location: ix < 0 ? 9223372036854775807 : ix, length: ix < 0 ? 0 : as0.length }; }
        case 'compare:': return s < as0 ? -1 : s > as0 ? 1 : 0;
        case 'caseInsensitiveCompare:': { var x = s.toLowerCase(), y = as0.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
        case 'UTF8String': case 'cStringUsingEncoding:': return s;
        case 'stringByPaddingToLength:withString:startingAtIndex:': return s.padEnd(nv(a0), strOf(args[1])).slice(0, nv(a0));
        case 'reverseString': break;
        case 'init': return mut ? recv : s;
        case 'initWithString:': return mut ? (recv.s = as0, recv) : as0;
        case 'initWithFormat:': return cformat(as0, node.varargsVals || []);
        case 'hash': { var h = 0; for (var k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) | 0; return h; }
      }
      if (mut) {
        switch (sel) {
          case 'appendString:': recv.s += as0; return VOID;
          case 'appendFormat:': recv.s += cformat(as0, node.varargsVals || []); return VOID;
          case 'setString:': recv.s = as0; return VOID;
          case 'insertString:atIndex:': recv.s = s.slice(0, nv(args[1])) + as0 + s.slice(nv(args[1])); return VOID;
          case 'deleteCharactersInRange:': recv.s = s.slice(0, a0.location) + s.slice(a0.location + a0.length); return VOID;
          case 'replaceOccurrencesOfString:withString:options:range:': { var c = s.split(as0).length - 1; recv.s = s.split(as0).join(strOf(args[1])); return c; }
        }
      }
      return undefined;
    }
    function numMsg(n, sel, args) {
      switch (sel) {
        case 'intValue': case 'integerValue': case 'longValue': case 'longLongValue': case 'unsignedIntValue': case 'unsignedIntegerValue': case 'shortValue': case 'charValue': return Math.trunc(n.v);
        case 'doubleValue': case 'floatValue': return new Dbl(n.v);
        case 'boolValue': return n.v ? 1 : 0;
        case 'stringValue': case 'description': return n.kind === 'double' ? fmtG(n.v) : String(n.v);
        case 'compare:': return n.v < args[0].v ? -1 : n.v > args[0].v ? 1 : 0;
        case 'isEqualToNumber:': case 'isEqual:': return args[0] instanceof NSNum && args[0].v === n.v ? 1 : 0;
        case 'hash': return Math.trunc(n.v);
      }
      return undefined;
    }
    function callBlock(b, args) {
      if (!(b instanceof Block)) rtErr('EXC_BAD_ACCESS', 'tried to call something that is not a block');
      var env = new Env(b.env);
      b.params.forEach(function (p, i) { env.vars.set(p.name, { v: coerce(args[i] === undefined ? null : args[i], p.type), type: p.type }); });
      try { execStmt(b.body, env); return undefined; }
      catch (e) { if (e instanceof RetSig) return e.v; throw e; }
    }
    function arrMsg(arr, sel, args, node, env) {
      var A = arr.a, a0 = args[0];
      var chk = function (i) { if (i < 0 || i >= A.length) rtErr('NSRangeException', '*** -[__NSArray' + (arr.mutable ? 'M' : 'I') + ' objectAtIndex:]: index ' + i + ' beyond bounds ' + (A.length ? '[0 .. ' + (A.length - 1) + ']' : 'for empty array')); };
      var needMut = function () { if (!arr.mutable) rtErr('NSInvalidArgumentException', '-[__NSArrayI ' + sel + ']: unrecognized selector sent to instance (NSArray can\'t be changed; use NSMutableArray)'); };
      switch (sel) {
        case 'count': return A.length;
        case 'objectAtIndex:': case 'objectAtIndexedSubscript:': chk(nv(a0)); return A[nv(a0)];
        case 'firstObject': return A.length ? A[0] : null;
        case 'lastObject': return A.length ? A[A.length - 1] : null;
        case 'containsObject:': return A.some(function (x) { return isEqual(x, a0); }) ? 1 : 0;
        case 'indexOfObject:': for (var i = 0; i < A.length; i++) if (isEqual(A[i], a0)) return i; return 9223372036854775807;
        case 'componentsJoinedByString:': return A.map(function (x) { return desc(x); }).join(strOf(a0));
        case 'arrayByAddingObject:': return new NSArr(A.concat([a0]), false);
        case 'arrayByAddingObjectsFromArray:': return new NSArr(A.concat(a0.a), false);
        case 'sortedArrayUsingSelector:': return new NSArr(A.slice().sort(function (x, y) { return nv(send(x, a0, [y], node, env)); }), false);
        case 'sortedArrayUsingComparator:': return new NSArr(A.slice().sort(function (x, y) { return nv(callBlock(a0, [x, y])); }), false);
        case 'reverseObjectEnumerator': return { enumerator: A.slice().reverse() };
        case 'objectEnumerator': return { enumerator: A.slice() };
        case 'enumerateObjectsUsingBlock:': { for (var j = 0; j < A.length; j++) { var stop = { v: 0 }; callBlock(a0, [A[j], j, new Ref(function () { return stop.v; }, function (v) { stop.v = v; })]); if (stop.v) break; } return VOID; }
        case 'filteredArrayUsingPredicate:': return new NSArr(A.filter(function (x) { return truthy(callBlock(a0, [x])); }), false);
        case 'description': return desc(arr);
        case 'copy': return new NSArr(A.slice(), false);
        case 'mutableCopy': return new NSArr(A.slice(), true);
        case 'isEqualToArray:': case 'isEqual:': return a0 instanceof NSArr && a0.a.length === A.length && A.every(function (x, k) { return isEqual(x, a0.a[k]); }) ? 1 : 0;
        case 'subarrayWithRange:': return new NSArr(A.slice(a0.location, a0.location + a0.length), false);
        case 'valueForKeyPath:': { var kp = strOf(a0); var nums = A.map(function (x) { return x instanceof NSNum ? x.v : nv(x); }); if (kp === '@sum.self') return new NSNum(nums.reduce(function (s, x) { return s + x; }, 0), nums.some(function (x) { return !Number.isInteger(x); }) ? 'double' : 'int'); if (kp === '@max.self') return new NSNum(Math.max.apply(null, nums), 'int'); if (kp === '@min.self') return new NSNum(Math.min.apply(null, nums), 'int'); if (kp === '@avg.self') return new NSNum(nums.reduce(function (s, x) { return s + x; }, 0) / nums.length, 'double'); if (kp === '@count') return new NSNum(A.length, 'int'); break; }
        case 'init': return arr;
        case 'initWithArray:': arr.a = a0.a.slice(); return arr;
        case 'addObject:': needMut(); if (a0 === null) rtErr('NSInvalidArgumentException', '*** -[__NSArrayM insertObject:atIndex:]: object cannot be nil'); A.push(a0); return VOID;
        case 'addObjectsFromArray:': needMut(); Array.prototype.push.apply(A, a0.a); return VOID;
        case 'insertObject:atIndex:': needMut(); if (nv(args[1]) > A.length) rtErr('NSRangeException', '*** -[__NSArrayM insertObject:atIndex:]: index ' + nv(args[1]) + ' beyond bounds [0 .. ' + A.length + ']'); A.splice(nv(args[1]), 0, a0); return VOID;
        case 'removeObjectAtIndex:': needMut(); chk(nv(a0)); A.splice(nv(a0), 1); return VOID;
        case 'removeLastObject': needMut(); A.pop(); return VOID;
        case 'removeObject:': needMut(); arr.a = A.filter(function (x) { return !isEqual(x, a0); }); return VOID;
        case 'removeAllObjects': needMut(); A.length = 0; return VOID;
        case 'replaceObjectAtIndex:withObject:': case 'setObject:atIndexedSubscript:': needMut(); chk(nv(a0)); if (sel === 'replaceObjectAtIndex:withObject:') A[nv(a0)] = args[1]; else A[nv(args[1])] = a0; return VOID;
        case 'exchangeObjectAtIndex:withObjectAtIndex:': { needMut(); var t = A[nv(a0)]; A[nv(a0)] = A[nv(args[1])]; A[nv(args[1])] = t; return VOID; }
        case 'sortUsingSelector:': needMut(); A.sort(function (x, y) { return nv(send(x, a0, [y], node, env)); }); return VOID;
        case 'sortUsingComparator:': needMut(); A.sort(function (x, y) { return nv(callBlock(a0, [x, y])); }); return VOID;
      }
      return undefined;
    }
    function isEqual(a, b) { if (a === b) return true; var sa = strOf(a), sb = strOf(b); if (sa !== null && sb !== null) return sa === sb; if (a instanceof NSNum && b instanceof NSNum) return a.v === b.v; if (isNum(a) && isNum(b)) return nv(a) === nv(b); return false; }
    function dictMsg(d, sel, args, node, env) {
      var a0 = args[0];
      switch (sel) {
        case 'count': return d.m.size;
        case 'objectForKey:': case 'objectForKeyedSubscript:': case 'valueForKey:': return d.get(a0);
        case 'allKeys': return new NSArr(d.entries().map(function (e) { return e[0]; }), false);
        case 'allValues': return new NSArr(d.entries().map(function (e) { return e[1]; }), false);
        case 'keysSortedByValueUsingSelector:': return new NSArr(d.entries().slice().sort(function (x, y) { return nv(send(x[1], a0, [y[1]], node, env)); }).map(function (e) { return e[0]; }), false);
        case 'enumerateKeysAndObjectsUsingBlock:': { var es = d.entries(); for (var i = 0; i < es.length; i++) { var stop = { v: 0 }; callBlock(a0, [es[i][0], es[i][1], new Ref(function () { return stop.v; }, function (v) { stop.v = v; })]); if (stop.v) break; } return VOID; }
        case 'description': return desc(d);
        case 'copy': { var c = new NSDict(false); d.entries().forEach(function (e) { c.set(e[0], e[1]); }); return c; }
        case 'mutableCopy': { var c2 = new NSDict(true); d.entries().forEach(function (e) { c2.set(e[0], e[1]); }); return c2; }
        case 'init': return d;
        case 'setObject:forKey:': case 'setObject:forKeyedSubscript:': case 'setValue:forKey:': if (!d.mutable) rtErr('NSInvalidArgumentException', '-[__NSDictionaryI ' + sel + ']: unrecognized selector sent to instance (NSDictionary can\'t be changed; use NSMutableDictionary)'); if (a0 === null && sel !== 'setValue:forKey:') rtErr('NSInvalidArgumentException', '*** -[__NSDictionaryM setObject:forKey:]: object cannot be nil (key: ' + desc(args[1]) + ')'); if (a0 === null) d.m.delete(dictKey(args[1])); else d.set(args[1], a0); return VOID;
        case 'removeObjectForKey:': if (!d.mutable) rtErr('NSInvalidArgumentException', 'NSDictionary can\'t be changed; use NSMutableDictionary'); d.m.delete(dictKey(a0)); return VOID;
        case 'removeAllObjects': d.m.clear(); return VOID;
      }
      return undefined;
    }

    // ----- C functions -----
    function readToken() { while (inPos < input.length && /\s/.test(input[inPos])) inPos++; if (inPos >= input.length) return null; var s = inPos; while (inPos < input.length && !/\s/.test(input[inPos])) inPos++; return input.slice(s, inPos); }
    function builtinFunc(name, args, node, env) {
      var a0 = args[0];
      switch (name) {
        case 'NSLog': { if (strOf(a0) === null) rtErr('TypeError', 'NSLog needs an @"..." string first'); write(cformat(strOf(a0), args.slice(1), true) + '\n'); return undefined; }
        case 'printf': { var f = strOf(a0); if (f === null) rtErr('TypeError', 'printf needs a "..." string first'); write(cformat(f, args.slice(1))); return 0; }
        case 'puts': write((strOf(a0) || (a0 instanceof CArr ? carrToStr(a0) : '')) + '\n'); return 0;
        case 'putchar': write(String.fromCharCode(nv(a0))); return nv(a0);
        case 'scanf': {
          var fmt = strOf(a0), ai = 1, count = 0;
          var specs = fmt.match(/%l?[dfsci]|%lf/g) || [];
          for (var i = 0; i < specs.length; i++) {
            var sp = specs[i], ref = args[ai++];
            if (!(ref instanceof Ref) && !(ref instanceof CArr)) rtErr('TypeError', 'scanf needs & before the variable, like scanf("%d", &x)');
            if (sp === '%c') { if (inPos >= input.length) break; ref.set(input.charCodeAt(inPos++)); count++; continue; }
            var tok = readToken(); if (tok === null) break;
            if (/d|i/.test(sp)) { var m = /^[+-]?\d+/.exec(tok); if (!m) break; ref.set(parseInt(m[0], 10)); }
            else if (/f/.test(sp)) { var fv = parseFloat(tok); if (isNaN(fv)) break; ref.set(new Dbl(fv)); }
            else if (sp === '%s') { if (ref instanceof CArr) { for (var k = 0; k < tok.length; k++) ref.a[k] = tok.charCodeAt(k); ref.a[tok.length] = 0; } else ref.set(tok); }
            count++;
          }
          return count || (inPos >= input.length ? -1 : 0);
        }
        case 'getchar': return inPos < input.length ? input.charCodeAt(inPos++) : -1;
        case 'fgets': { var nl = input.indexOf('\n', inPos); var line = nl < 0 ? input.slice(inPos) : input.slice(inPos, nl + 1); inPos = nl < 0 ? input.length : nl + 1; if (!line) return null; if (a0 instanceof CArr) { for (var q = 0; q < line.length && q < a0.a.length - 1; q++) a0.a[q] = line.charCodeAt(q); a0.a[Math.min(line.length, a0.a.length - 1)] = 0; } return a0; }
        case 'strlen': return (strOf(a0) !== null ? strOf(a0) : carrToStr(a0)).length;
        case 'strcmp': { var x = strOf(a0) !== null ? strOf(a0) : carrToStr(a0), y = strOf(args[1]) !== null ? strOf(args[1]) : carrToStr(args[1]); return x < y ? -1 : x > y ? 1 : 0; }
        case 'atoi': { var am = /^\s*[+-]?\d+/.exec(strOf(a0) !== null ? strOf(a0) : carrToStr(a0)); return am ? parseInt(am[0], 10) : 0; }
        case 'sqrt': return new Dbl(Math.sqrt(nv(a0))); case 'pow': return new Dbl(Math.pow(nv(a0), nv(args[1])));
        case 'fabs': return new Dbl(Math.abs(nv(a0))); case 'abs': case 'labs': return Math.abs(nv(a0));
        case 'floor': return new Dbl(Math.floor(nv(a0))); case 'ceil': return new Dbl(Math.ceil(nv(a0))); case 'round': return new Dbl(Math.round(nv(a0)));
        case 'fmod': return new Dbl(nv(a0) % nv(args[1])); case 'sin': return new Dbl(Math.sin(nv(a0))); case 'cos': return new Dbl(Math.cos(nv(a0)));
        case 'log': return new Dbl(Math.log(nv(a0))); case 'exp': return new Dbl(Math.exp(nv(a0))); case 'log10': return new Dbl(Math.log10(nv(a0)));
        case 'MAX': return nv(a0) >= nv(args[1]) ? a0 : args[1]; case 'MIN': return nv(a0) <= nv(args[1]) ? a0 : args[1]; case 'ABS': return a0 instanceof Dbl ? new Dbl(Math.abs(a0.v)) : Math.abs(nv(a0));
        case 'arc4random_uniform': return Math.floor(Math.random() * nv(a0));
        case 'arc4random': case 'rand': case 'random': return Math.floor(Math.random() * 2147483647);
        case 'srand': case 'srandom': case 'sleep': case 'usleep': case 'fflush': return 0;
        case 'time': return Math.floor(Date.now() / 1000);
        case 'exit': throw new ExitSig(nv(a0));
        case 'NSMakeRange': return { range: true, location: nv(a0), length: nv(args[1]) };
        case 'NSStringFromClass': return a0 && a0.name ? a0.name : '(null)';
        case 'NSClassFromString': return classes[strOf(a0)] || null;
        case 'NSStringFromSelector': return a0;
        case 'NSSelectorFromString': return strOf(a0);
        case 'toupper': return String.fromCharCode(nv(a0)).toUpperCase().charCodeAt(0);
        case 'tolower': return String.fromCharCode(nv(a0)).toLowerCase().charCodeAt(0);
        case 'isdigit': return /\d/.test(String.fromCharCode(nv(a0))) ? 1 : 0;
        case 'isalpha': return /[A-Za-z]/.test(String.fromCharCode(nv(a0))) ? 1 : 0;
        case 'isspace': return /\s/.test(String.fromCharCode(nv(a0))) ? 1 : 0;
        case 'isupper': return /[A-Z]/.test(String.fromCharCode(nv(a0))) ? 1 : 0;
        case 'islower': return /[a-z]/.test(String.fromCharCode(nv(a0))) ? 1 : 0;
        case 'assert': if (!truthy(a0)) rtErr('Assertion failed', 'assert failed'); return 0;
        case 'NSAssert': if (!truthy(a0)) rtErr('NSInternalInconsistencyException', strOf(args[1]) || 'assertion failed'); return 0;
      }
      return undefined;
    }

    // ----- lvalues -----
    function lval(node, env) {
      switch (node.t) {
        case 'self': { var se = env.find('self'); if (!se) rtErr('CompileError', 'self can only be used inside a method'); var sc = se.vars.get('self'); return new Ref(function () { return sc.v; }, function (v) { sc.v = v; }); }
        case 'name': {
          var e = env.find(node.name);
          if (e) { var cell = e.vars.get(node.name); return new Ref(function () { return cell.v; }, function (v) { cell.v = coerce(v, cell.type); }); }
          var self = selfOf(env);
          if (self instanceof OObj && self.iv.has(node.name)) return new Ref(function () { return self.iv.get(node.name); }, function (v) { self.iv.set(node.name, v); });
          rtErr('CompileError', 'use of undeclared identifier \'' + node.name + '\'');
          break;
        }
        case 'dot': {
          var o = evalE(node.obj, env);
          if (o === null) return new Ref(function () { return null; }, function () {});
          if (o instanceof OObj) { var setter = 'set' + node.name[0].toUpperCase() + node.name.slice(1) + ':'; return new Ref(function () { return send(o, node.name, [], node, env); }, function (v) { send(o, setter, [v], node, env); }); }
          rtErr('TypeError', 'property \'' + node.name + '\' not found on object of type \'' + typeName(o) + '\'');
          break;
        }
        case 'ivar': { var io = evalE(node.obj, env); return new Ref(function () { return io.iv.get(node.name); }, function (v) { io.iv.set(node.name, v); }); }
        case 'index': {
          var coll = evalE(node.obj, env), ix = evalE(node.ix, env);
          if (coll instanceof CArr) { var i = nv(ix); return new Ref(function () { if (i < 0 || i >= coll.a.length) rtErr('EXC_BAD_ACCESS', 'array index ' + i + ' is outside the array (size ' + coll.a.length + ')'); return coll.a[i]; }, function (v) { if (i < 0 || i >= coll.a.length) rtErr('EXC_BAD_ACCESS', 'array index ' + i + ' is outside the array (size ' + coll.a.length + ')'); coll.a[i] = coerce(v, coll.elType); }); }
          if (coll instanceof NSArr) return new Ref(function () { return arrMsg(coll, 'objectAtIndex:', [ix]); }, function (v) { if (nv(ix) === coll.a.length && coll.mutable) { coll.a.push(v); return; } arrMsg(coll, 'replaceObjectAtIndex:withObject:', [ix, v]); });
          if (coll instanceof NSDict) return new Ref(function () { return coll.get(ix); }, function (v) { dictMsg(coll, 'setObject:forKey:', [v, ix]); });
          var cs = strOf(coll); if (cs !== null) return new Ref(function () { return cs.charCodeAt(nv(ix)) || 0; }, function () { rtErr('TypeError', 'can\'t change a character inside a string literal'); });
          rtErr('TypeError', 'subscripted value is not an array (' + typeName(coll) + ')');
          break;
        }
        case 'deref': { var r = evalE(node.e, env); if (r instanceof Ref) return r; rtErr('EXC_BAD_ACCESS', 'can\'t use * on this'); break; }
      }
      rtErr('TypeError', 'expression is not assignable');
    }
    function selfOf(env) { var e = env.find('self'); return e ? e.vars.get('self').v : null; }

    // ----- evaluation -----
    function evalE(n, env) {
      tick();
      switch (n.t) {
        case 'num': return n.dbl ? new Dbl(n.v) : n.v;
        case 'cstr': return n.v;
        case 'nsstr': return n.v;
        case 'nil': return null;
        case 'nsnum': { var v = evalE(n.e, env); return new NSNum(nv(v), n.bool || n.e.bool ? 'bool' : v instanceof Dbl ? 'double' : 'int'); }
        case 'box': { var bv = evalE(n.e, env); if (isNum(bv)) return new NSNum(nv(bv), bv instanceof Dbl ? 'double' : 'int'); if (bv instanceof CArr) return carrToStr(bv); return bv; }
        case 'arrlit': { var items = n.items.map(function (x) { return evalE(x, env); }); if (items.some(function (x) { return x === null; })) rtErr('NSInvalidArgumentException', '*** -[__NSPlaceholderArray initWithObjects:count:]: attempt to insert nil object'); return new NSArr(items, false); }
        case 'dictlit': { var d = new NSDict(false); n.entries.forEach(function (e) { var k = evalE(e.k, env), vv = evalE(e.v, env); if (vv === null) rtErr('NSInvalidArgumentException', '*** -[__NSPlaceholderDictionary initWithObjects:forKeys:count:]: attempt to insert nil object'); d.set(k, vv); }); return d; }
        case 'selector': return n.v;
        case 'self': { var s = selfOf(env); return s; }
        case 'super': return { superOf: selfOf(env), cls: env.find('_cls') ? env.find('_cls').vars.get('_cls').v : null };
        case 'name': {
          curLine = n.line || curLine;
          var e = env.find(n.name);
          if (e) return e.vars.get(n.name).v;
          var self = selfOf(env);
          if (self instanceof OObj && self.iv.has(n.name)) return self.iv.get(n.name);
          if (classes[n.name]) return classes[n.name];
          if (n.name === 'M_PI') return new Dbl(Math.PI);
          if (n.name === 'INT_MAX') return 2147483647;
          if (n.name === 'INT_MIN') return -2147483648;
          if (n.name === 'NSNotFound') return 9223372036854775807;
          if (n.name === 'EOF') return -1;
          if (n.name === 'stdin') return 0;
          if (n.name === 'NSUTF8StringEncoding') return 4;
          if (funcs[n.name]) return funcs[n.name];
          rtErr('CompileError', 'use of undeclared identifier \'' + n.name + '\'');
          break;
        }
        case 'classref': { if (classes[n.name]) return classes[n.name]; return { nsclass: n.name }; }
        case 'assign': {
          curLine = n.line || curLine;
          var ref = lval(n.l, env);
          var rv = evalE(n.r, env);
          if (n.op !== '=') { var cur = ref.get(); rv = arith(n.op.slice(0, -1), cur, rv); }
          ref.set(rv);
          return ref.get();
        }
        case 'comma': evalE(n.a, env); return evalE(n.b, env);
        case 'tern': return truthy(evalE(n.c, env)) ? evalE(n.a, env) : evalE(n.b, env);
        case 'elvis': { var ev = evalE(n.a, env); return truthy(ev) ? ev : evalE(n.b, env); }
        case 'bin': {
          curLine = n.line || curLine;
          if (n.op === '&&') return truthy(evalE(n.a, env)) && truthy(evalE(n.b, env)) ? 1 : 0;
          if (n.op === '||') return truthy(evalE(n.a, env)) || truthy(evalE(n.b, env)) ? 1 : 0;
          var a = evalE(n.a, env), b = evalE(n.b, env);
          if ((n.op === '==' || n.op === '!=') && !(isNum(a) && isNum(b))) { var same = a === b || (a === null && b === null); return (n.op === '==') === same ? 1 : 0; }
          return arith(n.op, a, b);
        }
        case 'neg': { var nn = evalE(n.e, env); return nn instanceof Dbl ? new Dbl(-nn.v) : -nv(nn); }
        case 'not': return truthy(evalE(n.e, env)) ? 0 : 1;
        case 'bnot': return ~nv(evalE(n.e, env));
        case 'preinc': case 'postinc': { var r2 = lval(n.e, env), old = r2.get(); var nw = arith(n.op === '++' ? '+' : '-', old, 1); r2.set(nw); return n.t === 'preinc' ? r2.get() : old; }
        case 'addr': return lval(n.e, env);
        case 'deref': { var dr = evalE(n.e, env); if (dr instanceof Ref) return dr.get(); if (dr instanceof CArr) return dr.a[0]; rtErr('EXC_BAD_ACCESS', 'can\'t use * here'); break; }
        case 'cast': { var cv = evalE(n.e, env); if (n.type.kind === 'int') return Math.trunc(nv(numify(cv))); if (n.type.kind === 'double') return new Dbl(nv(numify(cv))); if (n.type.kind === 'char') return Math.trunc(nv(cv)) & 255; if (n.type.kind === 'bool') return truthy(cv) ? 1 : 0; return cv; }
        case 'index': return lval(n, env).get();
        case 'dot': {
          curLine = n.line || curLine;
          var o = evalE(n.obj, env);
          if (o === null) return null;
          if (o && o.range) return n.name === 'location' ? o.location : n.name === 'length' ? o.length : null;
          if (o instanceof OObj || o instanceof OClass) return send(o, n.name, [], n, env);
          if (strOf(o) !== null && (n.name === 'length' || n.name === 'uppercaseString' || n.name === 'lowercaseString' || n.name === 'capitalizedString' || n.name === 'intValue' || n.name === 'doubleValue' || n.name === 'integerValue' || n.name === 'UTF8String' || n.name === 'description')) return send(o, n.name, [], n, env);
          if (o instanceof NSArr && /^(count|firstObject|lastObject|description)$/.test(n.name)) return send(o, n.name, [], n, env);
          if (o instanceof NSDict && /^(count|allKeys|allValues|description)$/.test(n.name)) return send(o, n.name, [], n, env);
          if (o instanceof NSNum && /Value$/.test(n.name)) return send(o, n.name, [], n, env);
          if (o instanceof NSExc) return send(o, n.name, [], n, env);
          rtErr('TypeError', 'property \'' + n.name + '\' not found on object of type \'' + typeName(o) + '\'');
          break;
        }
        case 'ivar': { var io = evalE(n.obj, env); if (!(io instanceof OObj)) rtErr('EXC_BAD_ACCESS', '-> needs an object'); return io.iv.get(n.name); }
        case 'blocklit': return new Block(n.params, n.body, env, selfOf(env));
        case 'call': {
          curLine = n.line || curLine;
          var args = n.args.map(function (x) { return evalE(x, env); });
          if (n.f.t === 'name') {
            var fe = env.find(n.f.name);
            if (fe) { var fv = fe.vars.get(n.f.name).v; if (fv instanceof Block) return callBlock(fv, args); }
            var fn = funcs[n.f.name];
            if (fn) return callFunc(fn, args);
            var r = builtinFunc(n.f.name, args, n, env);
            if (r !== undefined || /^(NSLog|printf|puts|exit|srand|sleep)$/.test(n.f.name)) return r;
            if (/^(NSLog|printf|scanf)$/.test(n.f.name)) return r;
            rtErr('CompileError', 'implicit declaration of function \'' + n.f.name + '\' is invalid (is it spelled right, and defined above main?)');
          }
          var bf = evalE(n.f, env);
          if (bf instanceof Block) return callBlock(bf, args);
          rtErr('TypeError', 'called object is not a function or block');
          break;
        }
        case 'msg': {
          curLine = n.line || curLine;
          var recv = evalE(n.recv, env);
          var margs = n.args.map(function (x) { return evalE(x, env); });
          n.varargsVals = (n.varargs || []).map(function (x) { return evalE(x, env); });
          if (recv && recv.nsclass) return nsClassMsg(recv.nsclass, n.sel, margs, n, env);
          if (recv && recv.allocOf) { var an = recv.allocOf; if (/^init/.test(n.sel)) { var base = an === 'NSMutableArray' ? new NSArr([], true) : an === 'NSArray' ? new NSArr([], false) : an === 'NSMutableDictionary' ? new NSDict(true) : an === 'NSDictionary' ? new NSDict(false) : an === 'NSMutableString' ? new MStr('') : ''; if (n.sel === 'init') return base; if (n.sel === 'initWithFormat:') return an === 'NSMutableString' ? new MStr(cformat(strOf(margs[0]), n.varargsVals)) : cformat(strOf(margs[0]), n.varargsVals); if (n.sel === 'initWithString:') return an === 'NSMutableString' ? new MStr(strOf(margs[0])) : strOf(margs[0]); if (n.sel === 'initWithArray:') return new NSArr(margs[0].a.slice(), an === 'NSMutableArray'); if (n.sel === 'initWithCapacity:') return base; } rtErr('NSInvalidArgumentException', '-[' + an + ' ' + n.sel + ']: unrecognized selector'); }
          if (recv && recv.superOf !== undefined) { var me = recv.superOf, cls = recv.cls; if (me instanceof OClass) { var csm = findMethod(cls.sup, n.sel, true); if (csm) return callMethod(csm, me, margs, csm.cls); if (n.sel === 'alloc') return alloc(me); if (n.sel === 'new') return send(alloc(me), 'init', [], n, env); return null; } var sm = findMethod(cls.sup, n.sel, false); if (sm) return callMethod(sm, me, margs, sm.cls); return send(me, n.sel, margs, n, env, cls); }
          if (recv && recv.enumerator) { if (n.sel === 'allObjects') return new NSArr(recv.enumerator, false); if (n.sel === 'nextObject') return recv.enumerator.length ? recv.enumerator.shift() : null; }
          if (recv && recv.date) { if (n.sel === 'description') return recv.date.toISOString(); if (n.sel === 'timeIntervalSince1970') return new Dbl(recv.date / 1000); }
          if (recv && recv.processInfo) { if (n.sel === 'processInfo') return recv; return null; }
          return send(recv, n.sel, margs, n, env);
        }
      }
      rtErr('TypeError', 'can\'t evaluate ' + n.t);
    }
    function callFunc(fn, args) {
      var env = new Env(globals);
      fn.params.forEach(function (p, i) { if (p.varargs) return; env.vars.set(p.name, { v: p.type && p.type.kind !== 'arr' ? coerce(args[i] === undefined ? 0 : args[i], p.type) : args[i], type: p.type && p.type.kind !== 'arr' ? p.type : null }); });
      depth++; if (depth > 2500) { depth = 0; rtErr('EXC_BAD_ACCESS', 'stack overflow (a function keeps calling itself and never stops)'); }
      try { execStmt(fn.body, env); return fn.rtype.kind === 'void' ? undefined : 0; }
      catch (e) { if (e instanceof RetSig) return coerce(e.v, fn.rtype); throw e; }
      finally { depth--; }
    }
    function makeArr(dims, type, env, init) {
      var sizes = dims.map(function (d) { return d ? nv(evalE(d, env)) : null; });
      var elDefault = type.kind === 'double' ? new Dbl(0) : type.kind === 'obj' || type.kind === 'cstr' ? null : 0;
      function build(i, initNode) {
        var size = sizes[i];
        var items = initNode && initNode.t === 'initlist' ? initNode.items : initNode && initNode.t === 'cstr' ? null : null;
        if (initNode && initNode.t === 'cstr') { var s = initNode.v; var a0 = []; for (var k = 0; k < (size || s.length + 1); k++) a0.push(k < s.length ? s.charCodeAt(k) : 0); return new CArr(a0, { kind: 'char' }); }
        if (size === null) size = items ? items.length : 0;
        var arr = [];
        for (var j = 0; j < size; j++) {
          if (i + 1 < sizes.length) arr.push(build(i + 1, items && items[j]));
          else arr.push(items && items[j] ? coerce(evalE(items[j], env), type) : elDefault);
        }
        return new CArr(arr, type);
      }
      return build(0, init);
    }
    function execStmt(s, env) {
      tick();
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'block': { var be = new Env(env); for (var i = 0; i < s.body.length; i++) execStmt(s.body[i], be); return; }
        case 'empty': return;
        case 'expr': evalE(s.e, env); return;
        case 'decl': {
          s.decls.forEach(function (d) {
            if (env.vars.has(d.name) && env !== globals) rtErr('CompileError', 'redefinition of \'' + d.name + '\'');
            if (d.dims && d.dims.length) { env.vars.set(d.name, { v: makeArr(d.dims, d.type, env, d.init), type: null }); return; }
            var v = d.init ? (d.init.t === 'initlist' ? rtErr('CompileError', 'use [ ] after the name for an array') : evalE(d.init, env)) : (d.type.kind === 'obj' || d.type.kind === 'cstr' ? null : d.type.kind === 'double' ? new Dbl(0) : 0);
            if (d.type.kind === 'obj' && d.type.cls && isNum(v) && !d.type.ptr) { /* NSInteger etc are ints */ }
            if (d.type.kind === 'obj' && isNum(v) && d.init && d.type.words.indexOf('id') < 0 && d.type.ptr) rtErr('TypeError', 'can\'t put a number in an object variable (' + d.type.words.join(' ') + ' *) — use @(' + 'number) to make an NSNumber');
            env.vars.set(d.name, { v: coerce(v, d.type), type: d.type.kind === 'obj' || d.type.kind === 'cstr' ? null : d.type });
          });
          return;
        }
        case 'if': if (truthy(evalE(s.c, env))) execStmt(s.a, env); else if (s.b) execStmt(s.b, env); return;
        case 'while': while (truthy(evalE(s.c, env))) { tick(); try { execStmt(s.body, env); } catch (e) { if (e instanceof BreakSig) break; if (e instanceof ContSig) continue; throw e; } } return;
        case 'dowhile': do { tick(); try { execStmt(s.body, env); } catch (e) { if (e instanceof BreakSig) break; if (e instanceof ContSig) continue; throw e; } } while (truthy(evalE(s.c, env))); return;
        case 'for': {
          var fe = new Env(env);
          if (s.init) execStmt(s.init, fe);
          for (;;) {
            tick();
            if (s.c && !truthy(evalE(s.c, fe))) break;
            try { execStmt(s.body, fe); } catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContSig)) throw e; }
            if (s.step) evalE(s.step, fe);
          }
          return;
        }
        case 'forin': {
          var coll = evalE(s.coll, env);
          var items = coll instanceof NSArr ? coll.a.slice() : coll instanceof NSDict ? coll.entries().map(function (e) { return e[0]; }) : coll && coll.enumerator ? coll.enumerator.slice() : coll === null ? [] : rtErr('TypeError', 'for...in needs an NSArray or NSDictionary');
          var le = new Env(env);
          for (var j = 0; j < items.length; j++) {
            tick();
            if (s.declared) le.vars.set(s.v, { v: items[j] }); else lval({ t: 'name', name: s.v }, env).set(items[j]);
            try { execStmt(s.body, le); } catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContSig)) throw e; }
          }
          return;
        }
        case 'switch': {
          var sv = evalE(s.v, env), matched = false;
          try {
            for (var k = 0; k < s.cases.length; k++) {
              var c = s.cases[k];
              if (!matched && !c.def && nv(evalE(c.v, env)) === nv(sv)) matched = true;
              if (matched) c.body.forEach(function (st) { execStmt(st, env); });
            }
            if (!matched) { var di = s.cases.findIndex(function (x) { return x.def; }); if (di >= 0) for (var q = di; q < s.cases.length; q++) s.cases[q].body.forEach(function (st) { execStmt(st, env); }); }
          } catch (e) { if (!(e instanceof BreakSig)) throw e; }
          return;
        }
        case 'return': throw new RetSig(s.e ? evalE(s.e, env) : undefined);
        case 'break': throw new BreakSig();
        case 'continue': throw new ContSig();
        case 'throw': { var tv = s.e ? evalE(s.e, env) : (env.find('_exc') ? env.find('_exc').vars.get('_exc').v : null); throw new OThrow(tv, s.line); }
        case 'try': {
          try { execStmt(s.body, env); }
          catch (e) {
            if (!(e instanceof OThrow) || !s.catches.length) throw e;
            var ce = new Env(env); ce.vars.set(s.catches[0].v, { v: e.v }); ce.vars.set('_exc', { v: e.v });
            execStmt(s.catches[0].body, ce);
          } finally { if (s.fin) execStmt(s.fin, env); }
          return;
        }
      }
      rtErr('TypeError', 'can\'t run ' + s.t);
    }

    var errOut = '', exitCode = 0;
    try {
      var items = parse(code);
      // classes first
      items.forEach(function (it) {
        if (it.t === 'interface') { var cls = classes[it.name] || (classes[it.name] = new OClass(it.name)); if (!it.isCategory) { cls.supName = it.sup; cls.ivars = cls.ivars.concat(it.ivars); cls.props = cls.props.concat(it.props); } else cls.props = cls.props.concat(it.props); }
      });
      items.forEach(function (it) { if (it.t === 'interface' && !it.isCategory) { var cls = classes[it.name]; cls.sup = it.sup && classes[it.sup] ? classes[it.sup] : NSObjectCls; } });
      items.forEach(function (it) {
        if (it.t === 'impl') {
          var cls = classes[it.name];
          if (!cls) throw new PErr('cannot find interface declaration for \'' + it.name + '\' (add an @interface first)', 1);
          cls.ivars = cls.ivars.concat(it.ivars);
          it.methods.forEach(function (m) { m.cls = cls; (m.isClass ? cls.cmethods : cls.imethods)[m.sel] = m; });
        }
        if (it.t === 'func') funcs[it.name] = it;
      });
      items.forEach(function (it) { if (it.t === 'global') execStmt(it.decl, globals); });
      if (!funcs.main) errOut = 'Undefined symbols: _main (every Objective-C program needs an int main() function)';
      else exitCode = callFunc(funcs.main, [0, null]);
      void exitCode;
    } catch (e) {
      if (e instanceof ExitSig) { /* ok */ }
      else if (e instanceof OThrow) {
        var v = e.v;
        if (v instanceof NSExc) {
          if (v.name === 'CompileError' || v.name === 'TypeError') errOut = 'main.m:' + e.line + ': error: ' + v.reason;
          else if (v.name === 'SIGFPE' || v.name === 'EXC_BAD_ACCESS') errOut = 'Program crashed (' + v.name + '): ' + v.reason + (e.line ? ' — line ' + e.line : '');
          else errOut = '*** Terminating app due to uncaught exception \'' + v.name + '\', reason: \'' + v.reason + '\'' + (e.line ? '\n(line ' + e.line + ')' : '');
        } else errOut = '*** Terminating app due to uncaught exception: ' + desc(v);
      }
      else if (e instanceof PErr) errOut = 'main.m:' + e.line + ': error: ' + e.message;
      else if (e instanceof Timeout) errOut = 'Your program ran for too long (is there a loop that never stops?)';
      else if (e instanceof RetSig) { /* ok */ }
      else if (e instanceof RangeError) errOut = 'Program crashed: stack overflow (a function keeps calling itself and never stops)';
      else errOut = String(e && e.message || e);
    }
    return { out: out, err: errOut };
  }

  G.ObjCLang = { run: run };
})();
