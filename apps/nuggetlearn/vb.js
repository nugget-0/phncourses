/* Learning version of Visual Basic (.NET) for the lessons: a small VB interpreter written in JavaScript.
   Supports Module/Sub Main, Dim (As/New/arrays), Const, Console.WriteLine/Write/ReadLine with {0} formats and
   $"..." strings, If/ElseIf (block and one-line), Select Case (values, ranges, Is), For/Step/Next, For Each,
   While, Do/Loop While/Until, Exit/Continue, Subs and Functions (ByVal/ByRef/Optional), arrays, ReDim,
   List(Of T), Dictionary(Of K, V), classes with fields, Sub New, methods and properties, Try/Catch/Finally/Throw,
   and the classic helpers (Len, Mid, UCase, CInt, CStr, Math.*, String.Join, Integer.Parse...).
   VBLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function VBThrow(v, line) { this.v = v; this.line = line; }
  function ExitSig(kind) { this.kind = kind; }
  function ContSig(kind) { this.kind = kind; }
  function RetSig(v) { this.v = v; }
  function EndSig() {}
  function Timeout() {}

  function VList() { this.a = []; }
  function VDict() { this.m = new Map(); }
  VDict.prototype.key = function (k) { return (typeof k) + ':' + String(k); };
  VDict.prototype.get = function (k) { var e = this.m.get(this.key(k)); return e; };
  VDict.prototype.set = function (k, v) { var kk = this.key(k), e = this.m.get(kk); if (e) e[1] = v; else this.m.set(kk, [k, v]); };
  function VObj(cls) { this.cls = cls; this.f = new Map(); this.id = ++ids; }
  function VClass(decl) { this.decl = decl; this.name = decl.name; this.lname = decl.name.toLowerCase(); this.parent = null; this.members = Object.create(null); this.fields = []; }
  function VExc(type, msg) { this.type = type; this.message = msg; }
  function KVP(k, v) { this.Key = k; this.Value = v; }
  var ids = 0;

  /* ---------- formatting ---------- */
  function netDouble(x) {
    if (Number.isNaN(x)) return 'NaN';
    if (x === Infinity) return '∞';
    if (x === -Infinity) return '-∞';
    var s = String(x);
    if (/e/.test(s)) s = s.replace(/e([+-])(\d+)$/, function (m, sg, d) { return 'E' + sg + d.padStart(2, '0'); });
    return s;
  }
  function str(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return netDouble(v);
    if (typeof v === 'boolean') return v ? 'True' : 'False';
    if (v instanceof Date) return (v.getMonth() + 1) + '/' + v.getDate() + '/' + v.getFullYear() + ' ' + (v.getHours() % 12 || 12) + ':' + String(v.getMinutes()).padStart(2, '0') + ':' + String(v.getSeconds()).padStart(2, '0') + ' ' + (v.getHours() < 12 ? 'AM' : 'PM');
    if (Array.isArray(v)) return 'System.' + (v.elType ? v.elType : 'Object') + '[]';
    if (v instanceof VList) return 'System.Collections.Generic.List`1[System.' + (v.elType || 'Object') + ']';
    if (v instanceof VDict) return 'System.Collections.Generic.Dictionary`2[System.String,System.Object]';
    if (v instanceof KVP) return '[' + str(v.Key) + ', ' + str(v.Value) + ']';
    if (v instanceof VExc) return 'System.' + v.type + ': ' + v.message;
    if (v instanceof VObj) return v.toStr ? v.toStr() : v.cls.name;
    return String(v);
  }
  function groupDigits(s) { var neg = s[0] === '-'; if (neg) s = s.slice(1); var p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (neg ? '-' : '') + p.join('.'); }
  function netFormat(v, spec) {
    if (spec === undefined || spec === '') return str(v);
    var m = /^([NnFfCcPpDdXxEeGg])(\d*)$/.exec(spec);
    if (m && typeof v === 'number') {
      var x = v, d = m[2] === '' ? null : +m[2], k = m[1].toUpperCase();
      switch (k) {
        case 'N': return groupDigits(x.toFixed(d === null ? 2 : d));
        case 'F': return x.toFixed(d === null ? 2 : d);
        case 'C': return (x < 0 ? '-$' : '$') + groupDigits(Math.abs(x).toFixed(d === null ? 2 : d));
        case 'P': return groupDigits((x * 100).toFixed(d === null ? 2 : d)) + '%';
        case 'D': { var s = String(Math.abs(Math.trunc(x))); if (d) s = s.padStart(d, '0'); return (x < 0 ? '-' : '') + s; }
        case 'X': { var hx = (Math.trunc(x) >>> 0).toString(16); if (m[1] === 'X') hx = hx.toUpperCase(); return d ? hx.padStart(d, '0') : hx; }
        case 'E': return x.toExponential(d === null ? 6 : d).replace(/e([+-])(\d+)$/, function (a, sg, ex) { return (m[1] === 'E' ? 'E' : 'e') + sg + ex.padStart(3, '0'); });
        case 'G': return d ? String(+x.toPrecision(d)) : netDouble(x);
      }
    }
    if (/^[0#,.%]+$/.test(spec) && typeof v === 'number') {
      var y = v, pct = /%/.test(spec); if (pct) y *= 100;
      var sp = spec.replace(/%/g, ''), parts = sp.split('.'), dec = parts[1] || '', minDec = (dec.match(/0/g) || []).length, maxDec = dec.length;
      var st = Math.abs(y).toFixed(maxDec);
      if (maxDec > minDec) st = st.replace(new RegExp('0{1,' + (maxDec - minDec) + '}$'), '').replace(/\.$/, '');
      var ip = st.split('.'), minInt = (parts[0].match(/0/g) || []).length;
      ip[0] = ip[0].replace(/^0+(?=\d)/, ''); if (ip[0] === '0' && minInt === 0) ip[0] = ''; ip[0] = ip[0].padStart(minInt, '0');
      if (/,/.test(parts[0])) ip[0] = ip[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return (y < 0 ? '-' : '') + ip.join('.') + (pct ? '%' : '');
    }
    if (v instanceof Date) return str(v);
    return str(v);
  }
  function compositeFormat(fmt, args, rt) {
    return fmt.replace(/\{\{|\}\}|\{(\d+)(?:,(-?\d+))?(?::([^}]*))?\}/g, function (all, i, w, spec) {
      if (all === '{{') return '{';
      if (all === '}}') return '}';
      if (+i >= args.length) rt('FormatException', 'Index (zero based) must be greater than or equal to zero and less than the size of the argument list.');
      var s = netFormat(args[+i], spec);
      if (w) { var wn = +w; s = wn < 0 ? s.padEnd(-wn) : s.padStart(wn); }
      return s;
    });
  }
  function bankRound(x, d) { var f = Math.pow(10, d || 0), y = x * f, r = Math.round(y); if (Math.abs(Math.abs(y % 1) - 0.5) < 1e-9) r = 2 * Math.round(y / 2); return r / f; }

  /* ---------- lexer ---------- */
  var CONT_AFTER = { ',': 1, '(': 1, '{': 1, '&': 1, '+': 1, '-': 1, '*': 1, '/': 1, '\\': 1, '=': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '<>': 1, '&=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '^': 1, '.': 1 };
  var CONT_WORDS = { and: 1, or: 1, andalso: 1, orelse: 1, xor: 1, mod: 1, not: 1, is: 1, isnot: 1, like: 1 };
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    function push(t) { t.line = t.line || line; toks.push(t); }
    function last() { return toks[toks.length - 1]; }
    while (i < n) {
      var c = src[i];
      if (c === '\n') {
        line++; i++;
        var t = last();
        if (!t || t.k === 'nl') continue;
        if (t.k === 'op' && CONT_AFTER[t.v]) continue;
        if (t.k === 'id' && CONT_WORDS[t.v.toLowerCase()]) continue;
        // a line starting with ) or } or . continues
        var j = i; while (j < n && /[ \t\r]/.test(src[j])) j++;
        if (src[j] === ')' || src[j] === '}' || (src[j] === '.' && /[A-Za-z]/.test(src[j + 1] || '') && t.k !== 'nl' && false)) continue;
        push({ k: 'nl', line: line - 1 });
        continue;
      }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '_' && /^_[ \t]*\r?\n/.test(src.slice(i))) { i = src.indexOf('\n', i) + 1; line++; continue; }
      if (c === "'" || ((c === 'R' || c === 'r') && /^rem\b/i.test(src.slice(i, i + 4)) && (!last() || last().k === 'nl' || last().k === 'op' && last().v === ':'))) { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '"' || (c === '$' && src[i + 1] === '"')) {
        var interp = c === '$', startLine = line; i += interp ? 2 : 1;
        var s = '', parts = [];
        for (;;) {
          if (i >= n || src[i] === '\n') throw new PErr('String constants must end with a double quote.', startLine);
          var ch = src[i];
          if (ch === '"') { if (src[i + 1] === '"') { s += '"'; i += 2; continue; } i++; break; }
          if (interp && ch === '{') {
            if (src[i + 1] === '{') { s += '{'; i += 2; continue; }
            var d = 0, j2 = i; for (; j2 < n; j2++) { if (src[j2] === '{') d++; else if (src[j2] === '}') { d--; if (!d) break; } else if (src[j2] === '"') { j2++; while (j2 < n && src[j2] !== '"') j2++; } }
            if (s) { parts.push(s); s = ''; }
            var inner = src.slice(i + 1, j2), fmt = null, align = null;
            var cm = /^([\s\S]*?)(?:,\s*(-?\d+))?(?::([^"]*))?$/.exec(inner);
            // only split on : that is not inside parentheses/quotes
            var depthP = 0, colon = -1, comma = -1;
            for (var q = 0; q < inner.length; q++) { var cc = inner[q]; if (cc === '(') depthP++; else if (cc === ')') depthP--; else if (cc === '"') { q = inner.indexOf('"', q + 1); if (q < 0) break; } else if (!depthP && cc === ':' && colon < 0) colon = q; else if (!depthP && cc === ',' && comma < 0 && colon < 0) comma = q; }
            var exprText = inner;
            if (colon >= 0) { fmt = inner.slice(colon + 1); exprText = inner.slice(0, colon); }
            if (comma >= 0) { align = +exprText.slice(comma + 1).trim(); exprText = exprText.slice(0, comma); }
            void cm;
            parts.push({ code: exprText, fmt: fmt, align: align, line: line });
            i = j2 + 1; continue;
          }
          if (interp && ch === '}' && src[i + 1] === '}') { s += '}'; i += 2; continue; }
          s += ch; i++;
        }
        if (/^c$/i.test(src[i] || '') && !interp) { i++; push({ k: 'str', v: s.charAt(0), isChar: true, line: startLine }); continue; }
        if (interp) { if (s || !parts.length) parts.push(s); push({ k: 'istr', parts: parts, line: startLine }); }
        else push({ k: 'str', v: s, line: startLine });
        continue;
      }
      if (c === '#' && /^#\d+\/\d+\/\d+#/.test(src.slice(i))) { var dm = /^#([^#]+)#/.exec(src.slice(i)); push({ k: 'date', v: dm[1] }); i += dm[0].length; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        var nm = /^(&H[0-9A-Fa-f]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+)([DdRr!#@FfSLIU%&]|UI|UL|US)?/.exec(src.slice(i));
        var txt = nm[1], v = /^&H/i.test(txt) ? parseInt(txt.slice(2), 16) : parseFloat(txt);
        push({ k: 'num', v: v, dbl: /[.eE]/.test(txt) || /^[RrDdFf!#@]$/.test(nm[2] || '') }); i += nm[0].length; continue;
      }
      if (c === '&' && /^&H/i.test(src.slice(i, i + 2)) && /[0-9A-Fa-f]/.test(src[i + 2] || '')) { var hm = /^&H([0-9A-Fa-f]+)/i.exec(src.slice(i)); push({ k: 'num', v: parseInt(hm[1], 16) }); i += hm[0].length; continue; }
      if (/[A-Za-z_]/.test(c)) {
        var wm = /^[A-Za-z_]\w*/.exec(src.slice(i)); var w = wm[0];
        if (/[$%&!#]/.test(src[i + w.length] || '') && !/[A-Za-z0-9_"]/.test(src[i + w.length + 1] || '') && src[i + w.length] !== '&' ) { /* type char suffix like Name$ */ if (src[i + w.length] === '$' && src[i + w.length + 1] !== '"') { i++; } }
        push({ k: 'id', v: w }); i += w.length; continue;
      }
      if (c === '[' ) { var be = src.indexOf(']', i); push({ k: 'id', v: src.slice(i + 1, be), escaped: true }); i = be + 1; continue; }
      var ops = ['<>', '<=', '>=', '+=', '-=', '*=', '/=', '\\=', '&=', '^=', '<<', '>>', ':=', '+', '-', '*', '/', '\\', '^', '&', '=', '<', '>', '(', ')', '{', '}', ',', '.', ':', '?', '!'];
      var op = null;
      for (var k = 0; k < ops.length; k++) if (src.startsWith(ops[k], i)) { op = ops[k]; break; }
      if (!op) throw new PErr('Character is not valid: \'' + c + '\'', line);
      if (op === ':' && toks.length && last().k !== 'nl') { push({ k: 'nl', colon: true }); i++; continue; }
      if (op === ':') { i++; continue; }
      push({ k: 'op', v: op }); i += op.length;
    }
    push({ k: 'nl' });
    push({ k: 'eof' });
    return toks;
  }

  /* ---------- parser ---------- */
  var TYPE_NAMES = { integer: 'Integer', int32: 'Integer', long: 'Long', int64: 'Long', short: 'Short', byte: 'Byte', double: 'Double', single: 'Single', decimal: 'Decimal', string: 'String', boolean: 'Boolean', char: 'Char', object: 'Object', date: 'Date', datetime: 'Date' };
  function parse(src, lineOffset) {
    var toks = lex(src), p = 0;
    if (lineOffset) toks.forEach(function (t) { if (t.line) t.line += lineOffset; });
    function peek(o) { return toks[p + (o || 0)]; }
    function next() { return toks[p++]; }
    function isOp(v, o) { var t = peek(o); return t.k === 'op' && t.v === v; }
    function isKw(w, o) { var t = peek(o); return t.k === 'id' && !t.escaped && t.v.toLowerCase() === w; }
    function desc(t) { return t.k === 'eof' ? 'end of file' : t.k === 'nl' ? 'end of line' : t.k === 'str' || t.k === 'istr' ? 'a string' : '\'' + t.v + '\''; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg, t.line); }
    function expectKw(w, msg) { if (!isKw(w)) err(msg || '\'' + w[0].toUpperCase() + w.slice(1) + '\' expected (found ' + desc(peek()) + ').'); return next(); }
    function expectOp(v) { if (!isOp(v)) err('\'' + v + '\' expected (found ' + desc(peek()) + ').'); return next(); }
    function endLine() { if (peek().k === 'nl') { next(); return; } if (peek().k === 'eof') return; err('End of statement expected (found ' + desc(peek()) + ').'); }
    function skipNL() { while (peek().k === 'nl') next(); }
    function isEnd(words) {
      // e.g. ['end if'] / ['else'] / ['next'] / ['loop']
      var t = peek(); if (t.k !== 'id') return false;
      var w = t.v.toLowerCase();
      for (var i = 0; i < words.length; i++) {
        var parts = words[i].split(' ');
        if (w !== parts[0]) continue;
        if (parts.length === 1) return true;
        var t2 = peek(1); if (t2.k === 'id' && t2.v.toLowerCase() === parts[1]) return true;
      }
      return false;
    }
    function body(enders, what) {
      var stmts = [];
      for (;;) {
        skipNL();
        if (peek().k === 'eof') err('\'' + what + '\' must end with a matching \'' + enders[0].split(' ').map(function (x) { return x[0].toUpperCase() + x.slice(1); }).join(' ') + '\'.');
        if (isEnd(enders)) return stmts;
        stmts.push(statement());
      }
    }
    function typeName(noArr) {
      // As Integer / As List(Of String) / As Integer()
      var t = next(); if (t.k !== 'id') err('Type expected.');
      var name = t.v;
      while (isOp('.') && peek(1).k === 'id') { next(); name += '.' + next().v; }
      var gen = null;
      if (isOp('(') && isKw('of', 1)) { next(); next(); gen = [typeName()]; while (isOp(',')) { next(); gen.push(typeName()); } expectOp(')'); }
      var arr = false;
      if (!noArr && isOp('(') && isOp(')', 1)) { next(); next(); arr = true; }
      var short = name.replace(/^System\.(Collections\.Generic\.)?/i, '');
      return { name: short, lname: short.toLowerCase(), gen: gen, arr: arr };
    }
    function program() {
      var items = [];
      skipNL();
      while (peek().k !== 'eof') {
        if (isKw('imports') || isKw('option')) { while (peek().k !== 'nl') next(); skipNL(); continue; }
        modifiers();
        if (isKw('module')) { next(); var mn = next().v; endLine(); var mb = moduleBody(['end module'], 'Module'); next(); next(); endLine(); items.push({ t: 'module', name: mn, members: mb }); skipNL(); continue; }
        if (isKw('class') || isKw('structure')) { items.push(classDecl()); skipNL(); continue; }
        if (isKw('sub') || isKw('function')) { items.push(subDecl()); skipNL(); continue; }
        if (isKw('enum')) { items.push(enumDecl()); skipNL(); continue; }
        items.push({ t: 'toplevel', s: statement() });
        skipNL();
      }
      return items;
    }
    function modifiers() { var mods = {}; while (peek().k === 'id' && /^(public|private|protected|friend|shared|static|overrides|overridable|readonly|partial|notinheritable|mustinherit|shadows|overloads|const)$/i.test(peek().v) && !(peek().v.toLowerCase() === 'const')) mods[next().v.toLowerCase()] = true; return mods; }
    function moduleBody(enders, what) {
      var members = [];
      for (;;) {
        skipNL();
        if (peek().k === 'eof') err('\'' + what + '\' must end with a matching \'' + enders[0].replace(/\b\w/g, function (c) { return c.toUpperCase(); }) + '\'.');
        if (isEnd(enders)) return members;
        var mods = modifiers();
        if (isKw('sub') || isKw('function')) { var sd = subDecl(); sd.mods = mods; members.push(sd); continue; }
        if (isKw('property')) { members.push(propDecl(mods)); continue; }
        if (isKw('class') || isKw('structure')) { members.push(classDecl()); continue; }
        if (isKw('enum')) { members.push(enumDecl()); continue; }
        if (isKw('dim') || isKw('const') || peek().k === 'id' && (isKw('as', 1) || isOp('=', 1) || isOp('(', 1) && peek(2).k === 'num' || isOp(',', 1))) {
          if (isKw('dim')) next();
          var isConst = false; if (isKw('const')) { next(); isConst = true; }
          var d = dimRest(); d.isConst = isConst; d.mods = mods; members.push({ t: 'field', d: d, mods: mods }); endLine(); continue;
        }
        err('Statement is not valid in a ' + what.toLowerCase() + ' (found ' + desc(peek()) + ').');
      }
    }
    function enumDecl() { next(); var name = next().v; endLine(); var vals = [], v = 0; skipNL(); while (!isEnd(['end enum'])) { var nm = next().v; if (isOp('=')) { next(); var e = expr(); v = e.v; } vals.push({ name: nm, v: v++ }); endLine(); skipNL(); } next(); next(); endLine(); return { t: 'enum', name: name, vals: vals }; }
    function classDecl() {
      next(); var name = next().v; endLine(); skipNL();
      var inherits = null;
      if (isKw('inherits')) { next(); inherits = next().v; endLine(); }
      skipNL(); if (isKw('implements')) { while (peek().k !== 'nl') next(); endLine(); }
      var members = moduleBody(['end class', 'end structure'], 'Class'); next(); next(); endLine();
      return { t: 'class', name: name, inherits: inherits, members: members };
    }
    function propDecl(mods) {
      next(); var name = next().v; var ps = []; if (isOp('(')) ps = paramList(); var type = null; if (isKw('as')) { next(); type = typeName(); }
      var init = null; if (isOp('=')) { next(); init = expr(); }
      endLine(); skipNL();
      if (mods.readonly && !isKw('get')) return { t: 'autoprop', name: name, type: type, init: init };
      if (!isKw('get') && !isKw('set')) return { t: 'autoprop', name: name, type: type, init: init };
      var getter = null, setter = null, setParam = 'value';
      for (;;) {
        skipNL(); modifiers();
        if (isKw('get')) { next(); endLine(); getter = body(['end get'], 'Get'); next(); next(); endLine(); continue; }
        if (isKw('set')) { next(); if (isOp('(')) { var sp = paramList(); if (sp.length) setParam = sp[0].name; } endLine(); setter = body(['end set'], 'Set'); next(); next(); endLine(); continue; }
        if (isEnd(['end property'])) { next(); next(); endLine(); break; }
        err('\'End Property\' expected.');
      }
      return { t: 'prop', name: name, type: type, getter: getter, setter: setter, setParam: setParam };
    }
    function paramList() {
      expectOp('('); var ps = [];
      while (!isOp(')')) {
        var byRef = false, optional = false, paramArray = false;
        while (peek().k === 'id' && /^(byval|byref|optional|paramarray)$/i.test(peek().v)) { var m = next().v.toLowerCase(); if (m === 'byref') byRef = true; if (m === 'optional') optional = true; if (m === 'paramarray') paramArray = true; }
        var nm = next(); if (nm.k !== 'id') err('Identifier expected.');
        var isArr = false; if (isOp('(') && isOp(')', 1)) { next(); next(); isArr = true; }
        var type = null; if (isKw('as')) { next(); type = typeName(); if (isArr) type.arr = true; }
        var def = null; if (isOp('=')) { next(); def = expr(); }
        ps.push({ name: nm.v, lname: nm.v.toLowerCase(), byRef: byRef, optional: optional || !!def, def: def, type: type, paramArray: paramArray });
        if (isOp(',')) next(); else if (!isOp(')')) err('\',\' or \')\' expected.');
      }
      next(); return ps;
    }
    function subDecl() {
      var kind = next().v.toLowerCase(), line = peek().line;
      var nmTok = next(); var name = nmTok.v;
      var ps = isOp('(') ? paramList() : [];
      var rtype = null; if (isKw('as')) { next(); rtype = typeName(); }
      if (isKw('handles') || isKw('implements')) while (peek().k !== 'nl') next();
      endLine();
      var b = body(kind === 'sub' ? ['end sub'] : ['end function'], kind === 'sub' ? 'Sub' : 'Function');
      next(); next(); endLine();
      return { t: 'sub', kind: kind, name: name, lname: name.toLowerCase(), params: ps, rtype: rtype, body: b, line: line };
    }
    function dimRest() {
      // a As Integer = 1, b, c As String / arr(5) As Integer / x = 5 / list As New List(Of Integer)
      var decls = [];
      var group = [];
      do {
        if (isOp(',')) next();
        var nm = next(); if (nm.k !== 'id') err('Identifier expected.');
        var bounds = null, isArr = false;
        if (isOp('(')) { next(); if (isOp(')')) { isArr = true; } else { bounds = [expr()]; while (isOp(',')) { next(); bounds.push(expr()); } } expectOp(')'); }
        var d = { name: nm.v, lname: nm.v.toLowerCase(), bounds: bounds, isArr: isArr, type: null, init: null, isNew: false, line: nm.line };
        group.push(d);
        if (isKw('as')) {
          next();
          if (isKw('new')) { next(); d.isNew = true; d.type = typeName(true); d.newArgs = isOp('(') ? callArgs() : []; if (isKw('from')) { next(); d.fromInit = expr(); } else if (isOp('{')) d.fromInit = expr(); }
          else d.type = typeName();
          group.forEach(function (g) { if (!g.type) { g.type = d.type; } });
          if (isOp('=')) { next(); d.init = expr(); }
          decls = decls.concat(group); group = [];
        } else if (isOp('=')) { next(); d.init = expr(); decls = decls.concat(group); group = []; }
      } while (isOp(','));
      decls = decls.concat(group);
      return { t: 'dim', decls: decls, line: decls[0] && decls[0].line };
    }
    function statement() {
      var t = peek(), line = t.line;
      if (t.k !== 'id') { var e0 = postfix(primary()); return exprStmt(e0, line); }
      var w = t.escaped ? '' : t.v.toLowerCase();
      switch (w) {
        case 'dim': case 'static': { next(); var d = dimRest(); endLine(); return d; }
        case 'const': { next(); var cd = dimRest(); cd.isConst = true; endLine(); return cd; }
        case 'redim': {
          next(); var pres = false; if (isKw('preserve')) { next(); pres = true; }
          var target = postfix(primaryId()); endLine();
          if (target.t !== 'call') err('ReDim needs an array with a new size, like ReDim arr(10).');
          return { t: 'redim', name: target.f, args: target.args, preserve: pres, line: line };
        }
        case 'if': return ifStmt();
        case 'select': {
          next(); expectKw('case'); var sv = expr(); endLine(); var cases = [];
          skipNL();
          while (!isEnd(['end select'])) {
            if (!isKw('case')) err('\'Case\' expected.');
            next();
            var conds = null;
            if (isKw('else')) { next(); }
            else {
              conds = [];
              do {
                if (isOp(',')) next();
                if (isKw('is')) { next(); var op = next().v; conds.push({ t: 'is', op: op, e: expr() }); }
                else { var a = expr(); if (isKw('to')) { next(); conds.push({ t: 'range', a: a, b: expr() }); } else conds.push({ t: 'eq', e: a }); }
              } while (isOp(','));
            }
            endLine();
            var b = [];
            for (;;) { skipNL(); if (isKw('case') || isEnd(['end select'])) break; if (peek().k === 'eof') err('\'Select Case\' must end with a matching \'End Select\'.'); b.push(statement()); }
            cases.push({ conds: conds, body: b });
          }
          next(); next(); endLine();
          return { t: 'select', v: sv, cases: cases, line: line };
        }
        case 'for': {
          next();
          if (isKw('each')) {
            next(); var vn = next().v, vtype = null; if (isKw('as')) { next(); vtype = typeName(); }
            expectKw('in'); var coll = expr(); endLine();
            var fb = body(['next'], 'For Each'); next(); if (peek().k === 'id' && !isKw('next')) next(); endLine();
            return { t: 'foreach', v: vn.toLowerCase(), declared: !!vtype, coll: coll, body: fb, line: line };
          }
          var vtok = next(); var vname = vtok.v.toLowerCase(), declT = null; if (isKw('as')) { next(); declT = typeName(); }
          expectOp('='); var from = expr(); expectKw('to'); var to = expr(); var step = null; if (isKw('step')) { next(); step = expr(); }
          endLine();
          var b2 = body(['next'], 'For'); next(); if (peek().k === 'id') next(); endLine();
          return { t: 'for', v: vname, declared: !!declT, from: from, to: to, step: step, body: b2, line: line };
        }
        case 'while': { next(); var wc = expr(); endLine(); var wb = body(['end while', 'wend'], 'While'); if (isKw('wend')) next(); else { next(); next(); } endLine(); return { t: 'while', cond: wc, body: wb, line: line }; }
        case 'do': {
          next(); var pre = null, until = false;
          if (isKw('while') || isKw('until')) { until = next().v.toLowerCase() === 'until'; pre = expr(); }
          endLine();
          var db = body(['loop'], 'Do'); next();
          var post = null, puntil = false;
          if (isKw('while') || isKw('until')) { puntil = next().v.toLowerCase() === 'until'; post = expr(); }
          endLine();
          return { t: 'do', pre: pre, until: until, post: post, puntil: puntil, body: db, line: line };
        }
        case 'exit': { next(); var kind = next().v.toLowerCase(); endLine(); return { t: 'exit', kind: kind, line: line }; }
        case 'continue': { next(); var ck = next().v.toLowerCase(); endLine(); return { t: 'continue', kind: ck, line: line }; }
        case 'return': { next(); var rv = peek().k === 'nl' || peek().k === 'eof' ? null : expr(); endLine(); return { t: 'return', e: rv, line: line }; }
        case 'try': {
          next(); endLine();
          var tb = body(['catch', 'finally', 'end try'], 'Try'), catches = [], fin = null;
          for (;;) {
            if (isKw('catch')) { next(); var cv = null, ctype = null, when = null; if (peek().k === 'id' && !isKw('when')) { cv = next().v.toLowerCase(); if (isKw('as')) { next(); ctype = typeName(); } } if (isKw('when')) { next(); when = expr(); } endLine(); var cb = body(['catch', 'finally', 'end try'], 'Catch'); catches.push({ v: cv, type: ctype, when: when, body: cb }); continue; }
            if (isKw('finally')) { next(); endLine(); fin = body(['end try'], 'Finally'); continue; }
            if (isEnd(['end try'])) { next(); next(); endLine(); break; }
            err('\'End Try\' expected.');
          }
          return { t: 'try', body: tb, catches: catches, fin: fin, line: line };
        }
        case 'throw': { next(); var te = peek().k === 'nl' ? null : expr(); endLine(); return { t: 'throw', e: te, line: line }; }
        case 'call': { next(); var ce = expr(); endLine(); return { t: 'expr', e: ce, line: line }; }
        case 'end': if (peek(1).k === 'nl' || peek(1).k === 'eof') { next(); endLine(); return { t: 'end', line: line }; } err('\'' + t.v + ' ' + peek(1).v + '\' must be preceded by a matching \'' + peek(1).v + '\'.'); break;
        case 'next': err('\'Next\' must be preceded by a matching \'For\'.'); break;
        case 'loop': err('\'Loop\' must be preceded by a matching \'Do\'.'); break;
        case 'else': case 'elseif': err('\'' + t.v + '\' must be preceded by a matching \'If\'.'); break;
        case 'with': { next(); var wobj = expr(); endLine(); var wbody = body(['end with'], 'With'); next(); next(); endLine(); return { t: 'with', obj: wobj, body: wbody, line: line }; }
        case 'sub': case 'function': err('Statement cannot appear within a method body (a Sub or Function can\'t go inside another one — did you forget End Sub?).'); break;
      }
      var e = postfix(primary());
      return exprStmt(e, line);
    }
    function exprStmt(e, line) {
      // assignment?
      if (peek().k === 'op' && /^(=|\+=|-=|\*=|\/=|\\=|&=|\^=)$/.test(peek().v)) {
        var op = next().v; var r = expr(); endLine();
        return { t: 'assign', op: op, l: e, r: r, line: line };
      }
      if (peek().k !== 'nl' && peek().k !== 'eof') {
        if (peek().k === 'op' && /^(<|>|<=|>=|<>)$/.test(peek().v) || isKw('and') || isKw('or')) err('Expression is not a statement: a line has to do something (like X = 5 or Console.WriteLine(X)).');
        err('End of statement expected (found ' + desc(peek()) + ').');
      }
      endLine();
      return { t: 'expr', e: e, line: line };
    }
    function ifStmt() {
      var line = peek().line; next();
      var cond = expr(); if (isKw('then')) next(); else err('\'Then\' expected.');
      if (peek().k !== 'nl') {
        // one-line If
        var then = [oneLineStmt()], els = null;
        while (peek().k === 'nl' && peek().colon) { next(); if (isKw('else')) break; then.push(oneLineStmt()); }
        if (isKw('else')) { next(); els = [oneLineStmt()]; while (peek().k === 'nl' && peek().colon) { next(); els.push(oneLineStmt()); } }
        if (peek().k === 'nl') next();
        return { t: 'if', clauses: [{ cond: cond, body: then }], els: els, line: line };
      }
      endLine();
      var clauses = [{ cond: cond, body: body(['elseif', 'else', 'end if'], 'If') }], els2 = null;
      for (;;) {
        if (isKw('elseif') || isKw('else') && isKw('if', 1)) { if (isKw('else')) { next(); } next(); var c2 = expr(); if (isKw('then')) next(); endLine(); clauses.push({ cond: c2, body: body(['elseif', 'else', 'end if'], 'ElseIf') }); continue; }
        if (isKw('else')) { next(); endLine(); els2 = body(['end if'], 'Else'); continue; }
        if (isEnd(['end if'])) { next(); next(); endLine(); break; }
        err('\'End If\' expected.');
      }
      return { t: 'if', clauses: clauses, els: els2, line: line };
    }
    function oneLineStmt() {
      var line = peek().line;
      var w = peek().k === 'id' ? peek().v.toLowerCase() : '';
      if (w === 'exit') { next(); return { t: 'exit', kind: next().v.toLowerCase(), line: line }; }
      if (w === 'return') { next(); return { t: 'return', e: peek().k === 'nl' || isKw('else') ? null : expr(), line: line }; }
      if (w === 'continue') { next(); return { t: 'continue', kind: next().v.toLowerCase(), line: line }; }
      if (w === 'throw') { next(); return { t: 'throw', e: expr(), line: line }; }
      var e = postfix(primary());
      if (peek().k === 'op' && /^(=|\+=|-=|\*=|\/=|\\=|&=)$/.test(peek().v)) { var op = next().v; return { t: 'assign', op: op, l: e, r: expr(), line: line }; }
      return { t: 'expr', e: e, line: line };
    }
    // expressions
    function expr() { return orElse(); }
    function orElse() { var l = andAlso(); while (isKw('orelse') || isKw('or') || isKw('xor')) { var o = next().v.toLowerCase(); l = { t: o === 'orelse' ? 'orelse' : 'bin', op: o, a: l, b: andAlso() }; } return l; }
    function andAlso() { var l = notE(); while (isKw('andalso') || isKw('and')) { var o = next().v.toLowerCase(); l = { t: o === 'andalso' ? 'andalso' : 'bin', op: o, a: l, b: notE() }; } return l; }
    function notE() { if (isKw('not')) { next(); return { t: 'not', e: notE() }; } return comparison(); }
    function comparison() {
      var l = concat();
      for (;;) {
        if (peek().k === 'op' && /^(=|<>|<|>|<=|>=)$/.test(peek().v)) { var o = next().v, ln = peek().line; l = { t: 'bin', op: o, a: l, b: concat(), line: ln }; continue; }
        if (isKw('is') || isKw('isnot')) { var o2 = next().v.toLowerCase(); l = { t: 'is', neg: o2 === 'isnot', a: l, b: concat() }; continue; }
        if (isKw('like')) { next(); l = { t: 'like', a: l, b: concat() }; continue; }
        return l;
      }
    }
    function concat() { var l = shiftE(); while (isOp('&')) { next(); l = { t: 'bin', op: '&', a: l, b: shiftE() }; } return l; }
    function shiftE() { var l = additive(); while (isOp('<<') || isOp('>>')) { var o = next().v; l = { t: 'bin', op: o, a: l, b: additive() }; } return l; }
    function additive() { var l = modE(); while (isOp('+') || isOp('-')) { var o = next().v, ln = peek().line; l = { t: 'bin', op: o, a: l, b: modE(), line: ln }; } return l; }
    function modE() { var l = intDiv(); while (isKw('mod')) { next(); l = { t: 'bin', op: 'mod', a: l, b: intDiv(), line: peek().line }; } return l; }
    function intDiv() { var l = mult(); while (isOp('\\')) { next(); l = { t: 'bin', op: '\\', a: l, b: mult(), line: peek().line }; } return l; }
    function mult() { var l = unary(); while (isOp('*') || isOp('/')) { var o = next().v; l = { t: 'bin', op: o, a: l, b: unary(), line: peek().line }; } return l; }
    function unary() { if (isOp('-')) { next(); var e = unary(); return e.t === 'num' ? { t: 'num', v: -e.v, dbl: e.dbl } : { t: 'neg', e: e }; } if (isOp('+')) { next(); return unary(); } return power(); }
    function power() { var b = postfix(primary()); while (isOp('^')) { next(); var r = isOp('-') ? (next(), { t: 'neg', e: postfix(primary()) }) : postfix(primary()); b = { t: 'bin', op: '^', a: b, b: r }; } return b; }
    function callArgs() {
      expectOp('('); var args = [];
      while (!isOp(')')) {
        if (isOp(',')) { args.push({ t: 'missing' }); next(); continue; }
        if (peek().k === 'id' && isOp(':=', 1)) { var pn = next().v; next(); var ne = expr(); ne.named = pn.toLowerCase(); args.push(ne); }
        else args.push(expr());
        if (isOp(',')) { next(); if (isOp(')')) args.push({ t: 'missing' }); } else if (!isOp(')')) err('\')\' expected (found ' + desc(peek()) + ').');
      }
      next(); return args;
    }
    function postfix(e) {
      for (;;) {
        if (isOp('.')) {
          next(); var nt = next(); if (nt.k !== 'id') err('Identifier expected after \'.\'.');
          e = { t: 'member', obj: e, name: nt.v, lname: nt.v.toLowerCase(), line: nt.line };
          continue;
        }
        if (isOp('!') && peek(1).k === 'id') { next(); var key = next().v; e = { t: 'call', f: e, args: [{ t: 'str', v: key }], line: e.line }; continue; }
        if (isOp('(')) { var args = callArgs(); e = { t: 'call', f: e, args: args, line: peek().line }; continue; }
        return e;
      }
    }
    function primaryId() { var t = next(); return { t: 'name', name: t.v, lname: t.v.toLowerCase(), line: t.line }; }
    function primary() {
      var t = peek();
      switch (t.k) {
        case 'num': next(); return { t: 'num', v: t.v, dbl: t.dbl };
        case 'str': next(); return { t: 'str', v: t.v };
        case 'date': next(); return { t: 'date', v: t.v };
        case 'istr': next(); return { t: 'istr', parts: t.parts.map(function (x) { if (typeof x === 'string') return x; var sub = parse('X = ' + x.code, (x.line || t.line) - 1); var st = sub[0] && sub[0].s; return { e: st && st.r ? st.r : { t: 'str', v: '' }, fmt: x.fmt, align: x.align }; }) };
        case 'op':
          if (t.v === '(') { next(); var e = expr(); expectOp(')'); return { t: 'paren', e: e }; }
          if (t.v === '{') { next(); var items = []; while (!isOp('}')) { items.push(expr()); if (isOp(',')) next(); else if (!isOp('}')) err('\'}\' expected.'); } next(); return { t: 'arrlit', items: items }; }
          if (t.v === '.' ) { next(); var mn = next(); return { t: 'member', obj: { t: 'withobj' }, name: mn.v, lname: mn.v.toLowerCase() }; }
          break;
        case 'id': {
          var w = t.escaped ? '' : t.v.toLowerCase();
          if (w === 'true') { next(); return { t: 'lit', v: true }; }
          if (w === 'false') { next(); return { t: 'lit', v: false }; }
          if (w === 'nothing') { next(); return { t: 'lit', v: null }; }
          if (w === 'me' || w === 'mybase') { next(); return { t: w }; }
          if (w === 'new') {
            next(); var ty = typeName(true); var args = isOp('(') ? callArgs() : [];
            if (ty.arr || isOp('{')) { var init = isOp('{') ? primary() : { t: 'arrlit', items: [] }; if (args.length && !ty.arr) { /* New Integer(4) {} */ } return init; }
            var from = null; if (isKw('from')) { next(); from = primary(); } else if (isKw('with')) { next(); from = primary(); }
            return { t: 'new', type: ty, args: args, from: from, line: t.line };
          }
          if (w === 'if' && isOp('(', 1)) { next(); var ia = callArgs(); return { t: 'iif', args: ia }; }
          if (w === 'ctype' || w === 'directcast' || w === 'trycast') { next(); expectOp('('); var ce = expr(); expectOp(','); var ct = typeName(); expectOp(')'); return { t: 'ctype', e: ce, type: ct }; }
          if (w === 'gettype') { next(); expectOp('('); var gt = typeName(); expectOp(')'); return { t: 'str', v: 'System.' + gt.name }; }
          if (w === 'typeof') { next(); var te = postfix(primary()); expectKw('is'); var tt = typeName(); return { t: 'typeof', e: te, type: tt }; }
          if (w === 'function' || w === 'sub') {
            next(); var lps = paramList();
            if (peek().k === 'nl') { endLine(); var lb = body([w === 'sub' ? 'end sub' : 'end function'], 'lambda'); next(); next(); return { t: 'lambda', params: lps, body: lb }; }
            var le = w === 'sub' ? oneLineStmt() : { t: 'return', e: expr() };
            return { t: 'lambda', params: lps, body: [le] };
          }
          if (/^(then|else|end|next|loop|to|step|in|as)$/.test(w)) err('Expression expected (found \'' + t.v + '\').');
          next();
          return { t: 'name', name: t.v, lname: t.v.toLowerCase(), line: t.line };
        }
        case 'istr': break;
        case 'nl': err('Expression expected.'); break;
        case 'eof': err('Expression expected.'); break;
      }
      err('Expression expected (found ' + desc(t) + ').');
    }
    return program();
  }

  /* ---------- interpreter ---------- */
  function run(code, stdin) {
    var out = '', steps = 0, MAX = 2e7, curLine = 0;
    var inLines = (stdin || '').length ? stdin.replace(/\n$/, '').split('\n') : [];
    function tick() { if (++steps > MAX) throw new Timeout(); }
    function write(s) { out += s; if (out.length > 200000) { out = out.slice(0, 200000) + '\n...(too much output, stopped)'; throw new EndSig(); } }
    function rt(type, msg) { throw new VBThrow(new VExc(type, msg), curLine); }
    function compileErr(msg) { throw new PErr(msg, curLine); }
    function Env(parent) { this.vars = new Map(); this.parent = parent; }
    Env.prototype.find = function (n) { for (var e = this; e; e = e.parent) if (e.vars.has(n)) return e; return null; };
    var moduleVars = new Env(null), subs = Object.create(null), classes = Object.create(null), enums = Object.create(null);

    // ----- conversions -----
    function isNumeric(s) { return /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(s); }
    function toNum(v, target) {
      if (typeof v === 'number') return v;
      if (typeof v === 'boolean') return v ? -1 : 0;
      if (v === null || v === undefined) return 0;
      if (typeof v === 'string') { if (isNumeric(v)) return parseFloat(v); if (/^\s*&H[0-9a-f]+\s*$/i.test(v)) return parseInt(v.trim().slice(2), 16); rt('InvalidCastException', 'Conversion from string "' + v + '" to type \'' + (target || 'Double') + '\' is not valid.'); }
      if (v instanceof Date) return v.getTime();
      rt('InvalidCastException', 'Conversion from type \'' + typeOf(v) + '\' to type \'' + (target || 'Double') + '\' is not valid.');
    }
    function typeOf(v) { if (v === null) return 'Nothing'; if (typeof v === 'string') return 'String'; if (typeof v === 'number') return Number.isInteger(v) ? 'Integer' : 'Double'; if (typeof v === 'boolean') return 'Boolean'; if (Array.isArray(v)) return (v.elType || 'Object') + '()'; if (v instanceof VList) return 'List(Of ' + (v.elType || 'Object') + ')'; if (v instanceof VDict) return 'Dictionary'; if (v instanceof VObj) return v.cls.name; return 'Object'; }
    function convert(v, type) {
      if (!type) return v;
      var t = type.lname || type;
      if (type.arr) return v;
      switch (t) {
        case 'integer': case 'int32': case 'long': case 'int64': case 'short': case 'byte': {
          if (v === null) return 0;
          var n = toNum(v, 'Integer');
          if (typeof v === 'string' && !isNumeric(v)) rt('InvalidCastException', 'Conversion from string "' + v + '" to type \'Integer\' is not valid.');
          var r = bankRound(n, 0);
          if ((t === 'integer' || t === 'int32') && (r > 2147483647 || r < -2147483648)) rt('OverflowException', 'Arithmetic operation resulted in an overflow.');
          return r;
        }
        case 'double': case 'single': case 'decimal': return v === null ? 0 : toNum(v, 'Double');
        case 'string': return v === null ? null : typeof v === 'string' ? v : str(v);
        case 'boolean': if (typeof v === 'string') { if (/^true$/i.test(v)) return true; if (/^false$/i.test(v)) return false; if (isNumeric(v)) return parseFloat(v) !== 0; rt('InvalidCastException', 'Conversion from string "' + v + '" to type \'Boolean\' is not valid.'); } return v === null ? false : typeof v === 'number' ? v !== 0 : !!v;
        case 'char': return v === null ? '\0' : typeof v === 'number' ? String.fromCharCode(v) : str(v).charAt(0);
        case 'date': case 'datetime': return v instanceof Date ? v : new Date(str(v));
      }
      return v;
    }
    function defaultFor(type) {
      if (!type) return null;
      if (type.arr) return null;
      switch (type.lname) { case 'integer': case 'int32': case 'long': case 'int64': case 'short': case 'byte': case 'double': case 'single': case 'decimal': return 0; case 'boolean': return false; case 'char': return '\0'; case 'date': case 'datetime': return new Date(1, 0, 1); }
      if (classes[type.lname] && classes[type.lname].decl.isStructure) return newObj(classes[type.lname], []);
      return null;
    }
    function truthy(v) { if (typeof v === 'boolean') return v; if (typeof v === 'number') return v !== 0; if (v === null || v === undefined) return false; if (typeof v === 'string') return convert(v, 'boolean'); rt('InvalidCastException', 'Conversion from type \'' + typeOf(v) + '\' to type \'Boolean\' is not valid.'); }
    function veq(a, b) {
      if (a === null || a === undefined) a = typeof b === 'string' ? '' : typeof b === 'number' ? 0 : a;
      if (b === null || b === undefined) b = typeof a === 'string' ? '' : typeof a === 'number' ? 0 : b;
      if (typeof a === 'number' || typeof b === 'number') { if (typeof a === 'boolean' || typeof b === 'boolean') return toNum(a) === toNum(b); return toNum(a) === toNum(b); }
      if (typeof a === 'boolean' || typeof b === 'boolean') return truthy(a) === truthy(b);
      if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
      return a === b;
    }
    function vcmp(a, b) {
      if (typeof a === 'number' || typeof b === 'number') { var x = toNum(a), y = toNum(b); return x < y ? -1 : x > y ? 1 : 0; }
      if (a instanceof Date && b instanceof Date) return a - b;
      var s = str(a), t = str(b); return s < t ? -1 : s > t ? 1 : 0;
    }
    function arith(op, a, b) {
      switch (op) {
        case '&': return str(a) + str(b);
        case '+':
          if (typeof a === 'string' && typeof b === 'string') return a + b;
          if (a === null && typeof b === 'string') return b;
          if (typeof a === 'string' && b === null) return a;
          if (a instanceof Date) rt('InvalidCastException', 'Use .AddDays() to add to a date.');
          return toNum(a) + toNum(b);
        case '-': return toNum(a) - toNum(b);
        case '*': return toNum(a) * toNum(b);
        case '/': { var y = toNum(b), x = toNum(a); return x / y; }
        case '\\': { var y2 = bankRound(toNum(b), 0); if (y2 === 0) rt('DivideByZeroException', 'Attempted to divide by zero.'); return Math.trunc(bankRound(toNum(a), 0) / y2); }
        case 'mod': { var y3 = toNum(b); if (y3 === 0 && Number.isInteger(toNum(a))) rt('DivideByZeroException', 'Attempted to divide by zero.'); return toNum(a) % y3; }
        case '^': return Math.pow(toNum(a), toNum(b));
        case '<<': return toNum(a) << toNum(b);
        case '>>': return toNum(a) >> toNum(b);
        case 'and': if (typeof a === 'boolean' && typeof b === 'boolean') return a && b; return toNum(a) & toNum(b);
        case 'or': if (typeof a === 'boolean' && typeof b === 'boolean') return a || b; return toNum(a) | toNum(b);
        case 'xor': if (typeof a === 'boolean' && typeof b === 'boolean') return a !== b; return toNum(a) ^ toNum(b);
        case '=': return veq(a, b);
        case '<>': return !veq(a, b);
        case '<': return vcmp(a, b) < 0;
        case '>': return vcmp(a, b) > 0;
        case '<=': return vcmp(a, b) <= 0;
        case '>=': return vcmp(a, b) >= 0;
      }
    }

    // ----- objects and classes -----
    function findMember(cls, lname) { for (var c = cls; c; c = c.parent) if (c.members[lname]) return c.members[lname]; return null; }
    function newObj(cls, args) {
      var o = new VObj(cls);
      var chain = []; for (var c = cls; c; c = c.parent) chain.unshift(c);
      chain.forEach(function (c) { c.fields.forEach(function (fd) { fd.d.decls.forEach(function (d) { o.f.set(d.lname, d.init ? convert(ev(d.init, new Env(moduleVars), o), d.type) : d.isNew ? makeNew(d.type, (d.newArgs || []).map(function (a) { return ev(a, moduleVars, o); }), d.fromInit ? ev(d.fromInit, moduleVars, o) : null) : d.bounds ? makeArray(d, moduleVars, o) : defaultFor(d.type)); }); }); c.autoProps.forEach(function (ap) { o.f.set(ap.name.toLowerCase(), ap.init ? ev(ap.init, moduleVars, o) : defaultFor(ap.type)); }); });
      o.toStr = function () { var ts = findMember(cls, 'tostring'); if (ts && ts.kind === 'function') return str(callSub(ts, [], o)); return cls.name; };
      var ctor = findMember(cls, 'new');
      if (ctor) callSub(ctor, args, o, true);
      else if (args.length) rt('MissingMemberException', 'Class \'' + cls.name + '\' has no Sub New that takes ' + args.length + ' argument' + (args.length === 1 ? '' : 's') + '.');
      return o;
    }
    function makeNew(type, args, from) {
      var t = type.lname;
      if (classes[t]) return newObj(classes[t], args);
      if (t === 'list' || t === 'arraylist' || t === 'hashset' || t === 'stack' || t === 'queue') { var l = new VList(); l.kind = t; l.elType = type.gen ? type.gen[0].name : 'Object'; if (args.length && (Array.isArray(args[0]) || args[0] instanceof VList)) l.a = iter(args[0]).slice(); if (from) l.a = iter(from).slice(); return l; }
      if (t === 'dictionary' || t === 'hashtable' || t === 'sorteddictionary') { var d = new VDict(); d.sorted = t === 'sorteddictionary'; return d; }
      if (t === 'random') return { random: true };
      if (t === 'stringbuilder' || t === 'text.stringbuilder') return { sb: args.length ? str(args[0]) : '' };
      if (t === 'exception' || /exception$/.test(t)) return new VExc(type.name, args.length ? str(args[0]) : 'Exception of type \'System.' + type.name + '\' was thrown.');
      if (t === 'date' || t === 'datetime') return new Date(toNum(args[0]), toNum(args[1]) - 1, toNum(args[2]));
      if (t === 'object') return new VObj(new VClass({ name: 'Object', members: [] }));
      if (t === 'string') return str(args[0]).repeat(toNum(args[1]));
      rt('TypeLoadException', 'Type \'' + type.name + '\' is not defined.');
    }
    function makeArray(d, env, self) {
      var dims = d.bounds.map(function (b) { return Math.trunc(toNum(ev(b, env, self))) + 1; });
      var build = function (i) { var a = []; a.elType = d.type ? d.type.name : 'Object'; for (var k = 0; k < dims[i]; k++) a.push(i + 1 < dims.length ? build(i + 1) : defaultFor(d.type && { lname: d.type.lname })); return a; };
      return build(0);
    }
    function iter(v) {
      if (Array.isArray(v)) return v;
      if (v instanceof VList) return v.a;
      if (v instanceof VDict) return Array.from(v.m.values()).sort(v.sorted ? function (x, y) { return vcmp(x[0], y[0]); } : undefined).map(function (e) { return new KVP(e[0], e[1]); });
      if (typeof v === 'string') return v.split('');
      if (v === null) rt('NullReferenceException', 'Object reference not set to an instance of an object.');
      if (v && v.keysOf) return v.keysOf;
      rt('InvalidCastException', 'Expression of type \'' + typeOf(v) + '\' is not a collection.');
    }

    // ----- calling subs -----
    var depth = 0;
    function callSub(sub, args, self, isCtor) {
      var env = new Env(moduleVars);
      var refs = [];
      var ps = sub.params;
      for (var i = 0; i < ps.length; i++) {
        var p = ps[i];
        if (p.paramArray) { env.vars.set(p.lname, { v: args.slice(i).map(function (a) { return a && a.ref ? a.v : a; }) }); break; }
        var a = args[i];
        var v;
        if (a === undefined || a && a.missing) { if (!p.optional) rt('ArgumentException', 'Argument not specified for parameter \'' + p.name + '\' of \'' + sub.name + '\'.'); v = p.def ? ev(p.def, env, self) : defaultFor(p.type); }
        else if (a && a.ref) { v = a.v; if (p.byRef) refs.push({ p: p, a: a }); }
        else v = a;
        env.vars.set(p.lname, { v: p.type ? (p.type.arr ? v : convert(v, p.type)) : v, type: p.type });
      }
      if (args.length > ps.length && !(ps.length && ps[ps.length - 1].paramArray)) rt('ArgumentException', 'Too many arguments to \'' + sub.name + '\' (it takes ' + ps.length + ').');
      if (sub.kind === 'function') env.vars.set(sub.lname, { v: defaultFor(sub.rtype), type: sub.rtype, isRet: true });
      depth++;
      if (depth > 3000) { depth = 0; rt('StackOverflowException', 'The program kept calling itself and never stopped (stack overflow).'); }
      var result = null;
      try { execBody(sub.body, env, self); if (sub.kind === 'function') result = env.vars.get(sub.lname).v; }
      catch (e) {
        if (e instanceof RetSig) result = e.v;
        else if (e instanceof ExitSig && (e.kind === 'sub' || e.kind === 'function' || e.kind === 'property')) result = sub.kind === 'function' ? env.vars.get(sub.lname).v : null;
        else throw e;
      } finally { depth--; }
      refs.forEach(function (r) { r.a.set(env.vars.get(r.p.lname).v); });
      if (sub.kind === 'function' && sub.rtype) result = convert(result, sub.rtype);
      return isCtor ? self : result;
    }
    function callLambda(lam, args) {
      if (lam && lam.lambda) lam = lam.lambda;
      if (!lam || !lam.params) rt('InvalidCastException', 'Expected a lambda like Function(x) x * 2 here.');
      var env = new Env(lam.env);
      lam.params.forEach(function (p, i) { env.vars.set(p.lname, { v: args[i] === undefined ? null : args[i] && args[i].ref ? args[i].v : args[i] }); });
      try { var r = null; for (var i = 0; i < lam.body.length; i++) { var s = lam.body[i]; if (s.t === 'expr' && lam.body.length === 1 && lam.isFn) return ev(s.e, env, lam.self); exec(s, env, lam.self); } return r; }
      catch (e) { if (e instanceof RetSig) return e.v; throw e; }
    }
    function evArgs(args, env, self, refs) {
      return args.map(function (a) {
        if (a.t === 'missing') return { missing: true };
        if (refs && (a.t === 'name' || a.t === 'member' || a.t === 'call')) {
          var v = ev(a, env, self);
          if (a.t === 'name') { var lv = lvalue(a, env, self, true); if (lv) return { ref: true, v: v, set: lv.set }; }
          return v;
        }
        return ev(a, env, self);
      });
    }

    // ----- name lookup -----
    function lookupName(node, env, self) {
      var n = node.lname;
      var e = env.find(n);
      if (e) return e.vars.get(n).v;
      if (self) { if (self.f.has(n)) return self.f.get(n); for (var sc = self.cls; sc; sc = sc.parent) if (sc.shared && sc.shared.has(n)) return sc.shared.get(n); var m = findMember(self.cls, n); if (m) { if (m.t === 'prop') return callProp(m, self, null); if (m.kind === 'function' && !m.params.some(function (p) { return !p.optional; })) return callSub(m, [], self); if (m.kind === 'sub' && !m.params.length) return callSub(m, [], self); } }
      var mv = moduleVars.find(n); if (mv) return mv.vars.get(n).v;
      if (subs[n]) { var s = subs[n]; if (!s.params.some(function (p) { return !p.optional; })) return callSub(s, [], null); }
      if (enums[n]) return { enumType: enums[n] };
      if (classes[n]) return { classRef: classes[n] };
      var b = builtinName(n, node);
      if (b !== undefined) return b;
      compileErr('\'' + node.name + '\' is not declared. It may be inaccessible due to its protection level.');
    }
    function builtinName(n) {
      switch (n) {
        case 'console': return { console: true };
        case 'math': return { math: true };
        case 'string': return { strType: true };
        case 'integer': case 'int32': case 'long': case 'int64': return { intType: true };
        case 'double': case 'single': case 'decimal': return { dblType: true };
        case 'char': return { charType: true };
        case 'convert': return { convert: true };
        case 'array': return { arrayType: true };
        case 'datetime': case 'date': return { dateType: true };
        case 'environment': return { environment: true };
        case 'vbcrlf': case 'vbnewline': case 'vblf': return '\n';
        case 'vbtab': return '\t';
        case 'vbcr': return '\r';
        case 'now': return new Date();
        case 'today': { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
        case 'timer': return Date.now() / 1000;
        case 'system': return { system: true };
        case 'threading': case 'thread': return { thread: true };
        case 'boolean': return { boolType: true };
        case 'stringcomparison': return { stringComparison: true };
        case 'stringsplitoptions': return { splitOptions: true };
      }
      return undefined;
    }
    function callProp(m, self, setVal) {
      if (m.t === 'autoprop') { if (setVal === null) return self.f.get(m.name.toLowerCase()); self.f.set(m.name.toLowerCase(), setVal); return null; }
      var env = new Env(moduleVars);
      if (setVal !== null) { if (!m.setter) rt('MissingMemberException', 'Property \'' + m.name + '\' is ReadOnly.'); env.vars.set(m.setParam.toLowerCase(), { v: setVal }); try { execBody(m.setter, env, self); } catch (e) { if (!(e instanceof RetSig || e instanceof ExitSig)) throw e; } return null; }
      if (!m.getter) rt('MissingMemberException', 'Property \'' + m.name + '\' is WriteOnly.');
      env.vars.set(m.name.toLowerCase(), { v: defaultFor(m.type) });
      try { execBody(m.getter, env, self); return env.vars.get(m.name.toLowerCase()).v; } catch (e) { if (e instanceof RetSig) return e.v; throw e; }
    }

    // ----- members of built-in values -----
    function readLine() { return inLines.length ? inLines.shift() : null; }
    function memberGet(obj, name, node) {
      var n = name.toLowerCase();
      if (obj === null || obj === undefined) rt('NullReferenceException', 'Object reference not set to an instance of an object.');
      if (obj instanceof VObj) {
        if (obj.f.has(n)) return obj.f.get(n);
        var m = findMember(obj.cls, n);
        if (m) { if (m.t === 'prop' || m.t === 'autoprop') return callProp(m, obj, null); return { boundSub: m, self: obj }; }
        if (n === 'tostring') return { boundFn: function () { return obj.toStr(); } };
        if (n === 'gettype') return { boundFn: function () { return { typeObj: obj.cls.name }; } };
        rt('MissingMemberException', '\'' + name + '\' is not a member of \'' + obj.cls.name + '\'.');
      }
      if (obj.enumType) { var ev0 = obj.enumType.vals.filter(function (x) { return x.name.toLowerCase() === n; })[0]; if (ev0) return ev0.v; rt('MissingMemberException', '\'' + name + '\' is not a member of \'' + obj.enumType.name + '\'.'); }
      if (obj.classRef) { var sm = findMember(obj.classRef, n); if (sm) { if (sm.t === 'field') return obj.classRef.shared.get(n); return { boundSub: sm, self: null }; } }
      if (obj.typeObj) { if (n === 'name') return obj.typeObj; if (n === 'tostring') return { boundFn: function () { return obj.typeObj; } }; }
      if (obj instanceof KVP) { if (n === 'key') return obj.Key; if (n === 'value') return obj.Value; }
      if (obj instanceof VExc) { if (n === 'message') return obj.message; if (n === 'tostring') return { boundFn: function () { return str(obj); } }; if (n === 'gettype') return { boundFn: function () { return { typeObj: obj.type }; } }; }
      if (obj.math) { if (n === 'pi') return Math.PI; if (n === 'e') return Math.E; }
      if (obj.intType) { if (n === 'maxvalue') return 2147483647; if (n === 'minvalue') return -2147483648; }
      if (obj.dblType) { if (n === 'maxvalue') return Number.MAX_VALUE; if (n === 'nan') return NaN; if (n === 'positiveinfinity') return Infinity; }
      if (obj.strType && n === 'empty') return '';
      if (obj.environment && n === 'newline') return '\n';
      if (obj.dateType) { if (n === 'now') return new Date(); if (n === 'today') { var d0 = new Date(); return new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()); } }
      if (obj.system) { return builtinName(n) || { system: true }; }
      if (obj.stringComparison) return n;
      if (obj.splitOptions) return n;
      if (obj instanceof Date) { switch (n) { case 'year': return obj.getFullYear(); case 'month': return obj.getMonth() + 1; case 'day': return obj.getDate(); case 'hour': return obj.getHours(); case 'minute': return obj.getMinutes(); case 'second': return obj.getSeconds(); case 'dayofweek': return obj.getDay(); case 'dayofyear': return Math.floor((obj - new Date(obj.getFullYear(), 0, 0)) / 864e5); } }
      if (obj.console) { if (n === 'readline') return readLine(); if (n === 'writeline') { write('\n'); return null; } }
      if (obj.sb !== undefined) { if (n === 'length') return obj.sb.length; if (n === 'tostring') return { boundFn: function () { return obj.sb; } }; }
      if (typeof obj === 'string') { if (n === 'length') return obj.length; }
      if (Array.isArray(obj)) { if (n === 'length' || n === 'count') return obj.length; if (n === 'rank') return 1; }
      if (obj instanceof VList) { if (n === 'count') return obj.a.length; if (n === 'capacity') return obj.a.length; }
      if (obj instanceof VDict) { if (n === 'count') return obj.m.size; if (n === 'keys') return Array.from(obj.m.values()).map(function (e) { return e[0]; }); if (n === 'values') return Array.from(obj.m.values()).map(function (e) { return e[1]; }); }
      return { boundMethod: name, obj: obj };
    }
    function methodCall(obj, name, args, node) {
      var n = name.toLowerCase(), a0 = args[0], a1 = args[1];
      if (obj === null || obj === undefined) rt('NullReferenceException', 'Object reference not set to an instance of an object.');
      if (obj.console) {
        if (n === 'writeline' || n === 'write') {
          var text = args.length === 0 ? '' : args.length > 1 && typeof a0 === 'string' ? compositeFormat(a0, args.slice(1), rt) : str(a0);
          write(text + (n === 'writeline' ? '\n' : '')); return null;
        }
        if (n === 'readline') return readLine();
        if (n === 'read') { var l = readLine(); return l === null ? -1 : l.charCodeAt(0); }
        if (n === 'readkey' || n === 'clear' || n === 'beep') return null;
      }
      if (obj.math) {
        var x = toNum(a0), y = args.length > 1 ? toNum(a1) : 0;
        switch (n) {
          case 'sqrt': return Math.sqrt(x); case 'abs': return Math.abs(x); case 'pow': return Math.pow(x, y);
          case 'max': return Math.max(x, y); case 'min': return Math.min(x, y);
          case 'round': return bankRound(x, args.length > 1 && typeof a1 === 'number' ? y : 0);
          case 'floor': return Math.floor(x); case 'ceiling': return Math.ceil(x); case 'truncate': return Math.trunc(x);
          case 'sin': return Math.sin(x); case 'cos': return Math.cos(x); case 'tan': return Math.tan(x); case 'atan': return Math.atan(x); case 'atan2': return Math.atan2(x, y);
          case 'log': return args.length > 1 ? Math.log(x) / Math.log(y) : Math.log(x); case 'log10': return Math.log10(x); case 'exp': return Math.exp(x); case 'sign': return Math.sign(x);
        }
      }
      if (obj.strType) {
        switch (n) {
          case 'join': return (args.length > 2 ? args.slice(1) : iter(a1)).map(str).join(str(a0));
          case 'format': return compositeFormat(str(a0), args.length === 2 && Array.isArray(a1) ? a1 : args.slice(1), rt);
          case 'isnullorempty': return a0 === null || str(a0) === '';
          case 'isnullorwhitespace': return a0 === null || str(a0).trim() === '';
          case 'concat': return args.map(str).join('');
          case 'compare': return vcmp(str(a0), str(a1));
          case 'equals': return str(a0) === str(a1);
          case 'new': return str(a0).repeat(toNum(a1));
        }
      }
      if (obj.intType || obj.dblType) {
        if (n === 'parse') { var s = str(a0).trim(); if (obj.intType ? !/^[+-]?\d+$/.test(s) : !isNumeric(s)) rt('FormatException', 'The input string \'' + str(a0) + '\' was not in a correct format.'); return obj.intType ? parseInt(s, 10) : parseFloat(s); }
        if (n === 'tryparse') { var s2 = str(a0).trim(), ok = obj.intType ? /^[+-]?\d+$/.test(s2) : isNumeric(s2); if (node && node.refArgs && node.refArgs[1]) node.refArgs[1].set(ok ? parseFloat(s2) : 0); return ok; }
        if (n === 'maxvalue') return 2147483647;
      }
      if (obj.boolType && n === 'parse') return convert(str(a0), 'boolean');
      if (obj.charType) {
        var c = str(a0)[0] || '';
        switch (n) { case 'isdigit': return /^\d$/.test(c); case 'isletter': return /^\p{L}$/u.test(c); case 'isupper': return /^\p{Lu}$/u.test(c); case 'islower': return /^\p{Ll}$/u.test(c); case 'iswhitespace': return /^\s$/.test(c); case 'isletterordigit': return /^[\p{L}\d]$/u.test(c); case 'toupper': return c.toUpperCase(); case 'tolower': return c.toLowerCase(); case 'ispunctuation': return /^[!-\/:-@\[-`{-~]$/.test(c); }
      }
      if (obj.convert) {
        switch (n) { case 'toint32': case 'toint64': case 'toint16': return convert(a0, 'integer'); case 'todouble': case 'todecimal': case 'tosingle': return convert(a0, 'double'); case 'tostring': return str(a0); case 'toboolean': return convert(a0, 'boolean'); case 'tochar': return convert(a0, 'char'); }
      }
      if (obj.arrayType) {
        switch (n) {
          case 'sort': iter(a0).sort(vcmp); return null;
          case 'reverse': iter(a0).reverse(); return null;
          case 'indexof': { var arr = iter(a0); for (var i = 0; i < arr.length; i++) if (veq(arr[i], a1)) return i; return -1; }
          case 'clear': { var ar = iter(a0); for (var j = 0; j < ar.length; j++) ar[j] = typeof ar[j] === 'number' ? 0 : null; return null; }
          case 'resize': break;
          case 'copy': { var src = iter(a0), dst = iter(a1); for (var k = 0; k < toNum(args[2]); k++) dst[k] = src[k]; return null; }
          case 'exists': return iter(a0).some(function (v) { return truthy(callLambda(a1, [v])); });
          case 'find': { var fa = iter(a0); for (var q = 0; q < fa.length; q++) if (truthy(callLambda(a1, [fa[q]]))) return fa[q]; return null; }
        }
      }
      if (obj.dateType) { if (n === 'daysinmonth') return new Date(toNum(a0), toNum(a1), 0).getDate(); if (n === 'isleapyear') { var yr = toNum(a0); return yr % 4 === 0 && yr % 100 !== 0 || yr % 400 === 0; } if (n === 'parse') return new Date(str(a0)); }
      if (obj.thread && n === 'sleep') return null;
      if (obj.random) { if (n === 'next') { if (args.length === 2) return toNum(a0) + Math.floor(Math.random() * (toNum(a1) - toNum(a0))); if (args.length === 1) return Math.floor(Math.random() * toNum(a0)); return Math.floor(Math.random() * 2147483647); } if (n === 'nextdouble') return Math.random(); }
      if (obj.sb !== undefined) { if (n === 'append') { obj.sb += str(a0); return obj; } if (n === 'appendline') { obj.sb += (args.length ? str(a0) : '') + '\n'; return obj; } if (n === 'tostring') return obj.sb; if (n === 'clear') { obj.sb = ''; return obj; } if (n === 'insert') { obj.sb = obj.sb.slice(0, toNum(a0)) + str(a1) + obj.sb.slice(toNum(a0)); return obj; } }
      if (n === 'tostring') { if (args.length && typeof obj === 'number') return netFormat(obj, str(a0)); if (obj instanceof Date && args.length) return fmtDate(obj, str(a0)); return str(obj); }
      if (n === 'equals') return veq(obj, a0);
      if (n === 'gettype') return { typeObj: typeOf(obj) };
      if (n === 'compareto') return vcmp(obj, a0);
      if (typeof obj === 'string') {
        var s3 = obj;
        switch (n) {
          case 'toupper': case 'toupperinvariant': return s3.toUpperCase();
          case 'tolower': case 'tolowerinvariant': return s3.toLowerCase();
          case 'trim': return args.length ? trimChars(s3, args.map(str).join(''), true, true) : s3.trim();
          case 'trimstart': return args.length ? trimChars(s3, args.map(str).join(''), true, false) : s3.replace(/^\s+/, '');
          case 'trimend': return args.length ? trimChars(s3, args.map(str).join(''), false, true) : s3.replace(/\s+$/, '');
          case 'substring': { var st = toNum(a0), ln = args.length > 1 ? toNum(a1) : s3.length - st; if (st < 0 || st > s3.length || ln < 0 || st + ln > s3.length) rt('ArgumentOutOfRangeException', (st > s3.length ? 'startIndex cannot be larger than length of string.' : 'Index and length must refer to a location within the string.') + ' (Parameter \'' + (st > s3.length ? 'startIndex' : 'length') + '\')'); return s3.substr(st, ln); }
          case 'replace': return s3.split(str(a0)).join(str(a1));
          case 'contains': return s3.indexOf(str(a0)) >= 0;
          case 'startswith': return s3.startsWith(str(a0));
          case 'endswith': return s3.endsWith(str(a0));
          case 'indexof': return s3.indexOf(str(a0), args.length > 1 && typeof a1 === 'number' ? a1 : 0);
          case 'lastindexof': return s3.lastIndexOf(str(a0));
          case 'split': { var seps = args.length ? (Array.isArray(a0) ? a0.map(str) : [str(a0)]) : [' ']; if (args.length && !Array.isArray(a0) && typeof a0 === 'string' && a0.length > 1 && !(a1 !== undefined)) seps = [a0]; var re = new RegExp(seps.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|')); var parts = s3.split(re); if (args.some(function (x) { return x === 'removeemptyentries'; })) parts = parts.filter(Boolean); parts.elType = 'String'; return parts; }
          case 'padleft': return s3.padStart(toNum(a0), args.length > 1 ? str(a1) : ' ');
          case 'padright': return s3.padEnd(toNum(a0), args.length > 1 ? str(a1) : ' ');
          case 'insert': return s3.slice(0, toNum(a0)) + str(a1) + s3.slice(toNum(a0));
          case 'remove': return s3.slice(0, toNum(a0)) + (args.length > 1 ? s3.slice(toNum(a0) + toNum(a1)) : '');
          case 'tochararray': { var ca = s3.split(''); ca.elType = 'Char'; return ca; }
          case 'chars': return s3[toNum(a0)];
          case 'length': return s3.length;
        }
      }
      if (Array.isArray(obj)) {
        switch (n) {
          case 'contains': return obj.some(function (v) { return veq(v, a0); });
          case 'indexof': for (var q2 = 0; q2 < obj.length; q2++) if (veq(obj[q2], a0)) return q2; return -1;
          case 'getupperbound': return obj.length - 1;
          case 'getlength': return obj.length;
          case 'sum': return obj.reduce(function (s4, v) { return s4 + toNum(v); }, 0);
          case 'max': return obj.reduce(function (m, v) { return vcmp(v, m) > 0 ? v : m; });
          case 'min': return obj.reduce(function (m, v) { return vcmp(v, m) < 0 ? v : m; });
          case 'average': return obj.reduce(function (s5, v) { return s5 + toNum(v); }, 0) / obj.length;
          case 'count': return a0 ? obj.filter(function (v) { return truthy(callLambda(a0, [v])); }).length : obj.length;
          case 'reverse': return obj.slice().reverse();
          case 'tolist': { var l2 = new VList(); l2.a = obj.slice(); l2.elType = obj.elType; return l2; }
          case 'toarray': return obj.slice();
          case 'where': { var w = obj.filter(function (v) { return truthy(callLambda(a0, [v])); }); w.elType = obj.elType; return w; }
          case 'select': return obj.map(function (v) { return callLambda(a0, [v]); });
          case 'orderby': return obj.slice().sort(function (x, y) { return vcmp(callLambda(a0, [x]), callLambda(a0, [y])); });
          case 'orderbydescending': return obj.slice().sort(function (x, y) { return vcmp(callLambda(a0, [y]), callLambda(a0, [x])); });
          case 'first': return obj[0];
          case 'last': return obj[obj.length - 1];
          case 'any': return a0 ? obj.some(function (v) { return truthy(callLambda(a0, [v])); }) : obj.length > 0;
          case 'distinct': return obj.filter(function (v, i) { return obj.findIndex(function (u) { return veq(u, v); }) === i; });
          case 'clone': return obj.slice();
        }
      }
      if (obj instanceof VList) {
        var A = obj.a;
        switch (n) {
          case 'add': case 'push': case 'enqueue': A.push(obj.elType ? convertEl(a0, obj.elType) : a0); return null;
          case 'addrange': iter(a0).forEach(function (v) { A.push(v); }); return null;
          case 'insert': A.splice(toNum(a0), 0, a1); return null;
          case 'remove': for (var r = 0; r < A.length; r++) if (veq(A[r], a0)) { A.splice(r, 1); return true; } return false;
          case 'removeat': if (toNum(a0) >= A.length || toNum(a0) < 0) rt('ArgumentOutOfRangeException', 'Index was out of range. Must be non-negative and less than the size of the collection. (Parameter \'index\')'); A.splice(toNum(a0), 1); return null;
          case 'removeall': { var before = A.length; for (var r2 = A.length - 1; r2 >= 0; r2--) if (truthy(callLambda(a0, [A[r2]]))) A.splice(r2, 1); return before - A.length; }
          case 'clear': A.length = 0; return null;
          case 'contains': return A.some(function (v) { return veq(v, a0); });
          case 'indexof': for (var q3 = 0; q3 < A.length; q3++) if (veq(A[q3], a0)) return q3; return -1;
          case 'sort': if (a0) A.sort(function (x, y) { return toNum(callLambda(a0, [x, y])); }); else A.sort(vcmp); return null;
          case 'reverse': A.reverse(); return null;
          case 'toarray': { var ta = A.slice(); ta.elType = obj.elType; return ta; }
          case 'pop': if (!A.length) rt('InvalidOperationException', 'Stack empty.'); return A.pop();
          case 'dequeue': if (!A.length) rt('InvalidOperationException', 'Queue empty.'); return A.shift();
          case 'peek': return obj.kind === 'queue' ? A[0] : A[A.length - 1];
          case 'find': for (var q4 = 0; q4 < A.length; q4++) if (truthy(callLambda(a0, [A[q4]]))) return A[q4]; return null;
          case 'findall': { var fl = new VList(); fl.elType = obj.elType; fl.a = A.filter(function (v) { return truthy(callLambda(a0, [v])); }); return fl; }
          case 'exists': return A.some(function (v) { return truthy(callLambda(a0, [v])); });
          case 'foreach': A.forEach(function (v) { callLambda(a0, [v]); }); return null;
        }
        var ar2 = methodCall(A, name, args, node);
        return ar2;
      }
      if (obj instanceof VDict) {
        switch (n) {
          case 'add': if (obj.get(a0)) rt('ArgumentException', 'An item with the same key has already been added. Key: ' + str(a0)); obj.set(a0, a1); return null;
          case 'containskey': return !!obj.get(a0);
          case 'containsvalue': return Array.from(obj.m.values()).some(function (e) { return veq(e[1], a0); });
          case 'remove': return obj.m.delete(obj.key(a0));
          case 'clear': obj.m.clear(); return null;
          case 'trygetvalue': { var e = obj.get(a0); if (node && node.refArgs && node.refArgs[1]) node.refArgs[1].set(e ? e[1] : null); return !!e; }
          case 'item': { var e2 = obj.get(a0); if (!e2) rt('KeyNotFoundException', 'The given key \'' + str(a0) + '\' was not present in the dictionary.'); return e2[1]; }
        }
      }
      if (obj instanceof Date) { switch (n) { case 'adddays': return new Date(obj.getTime() + toNum(a0) * 864e5); case 'addyears': { var d2 = new Date(obj); d2.setFullYear(d2.getFullYear() + toNum(a0)); return d2; } case 'addmonths': { var d3 = new Date(obj); d3.setMonth(d3.getMonth() + toNum(a0)); return d3; } case 'toshortdatestring': return (obj.getMonth() + 1) + '/' + obj.getDate() + '/' + obj.getFullYear(); case 'tolongdatestring': return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][obj.getDay()] + ', ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][obj.getMonth()] + ' ' + obj.getDate() + ', ' + obj.getFullYear(); } }
      if (obj instanceof VExc) { if (n === 'tostring') return str(obj); }
      rt('MissingMemberException', 'Public member \'' + name + '\' on type \'' + typeOf(obj) + '\' not found.');
    }
    function convertEl(v, elType) { var t = elType.toLowerCase(); if (/^(integer|int32|long|short|byte|double|single|decimal|string|boolean|char)$/.test(t)) return convert(v, t); return v; }
    function trimChars(s, chars, start, end) { var a = 0, b = s.length; if (start) while (a < b && chars.indexOf(s[a]) >= 0) a++; if (end) while (b > a && chars.indexOf(s[b - 1]) >= 0) b--; return s.slice(a, b); }
    function fmtDate(d, f) {
      var p2 = function (x) { return String(x).padStart(2, '0'); };
      return f.replace(/yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|ss|tt/g, function (t) {
        switch (t) { case 'yyyy': return d.getFullYear(); case 'yy': return p2(d.getFullYear() % 100); case 'MMMM': return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()]; case 'MMM': return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]; case 'MM': return p2(d.getMonth() + 1); case 'M': return d.getMonth() + 1; case 'dddd': return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()]; case 'ddd': return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]; case 'dd': return p2(d.getDate()); case 'd': return d.getDate(); case 'HH': return p2(d.getHours()); case 'H': return d.getHours(); case 'hh': return p2(d.getHours() % 12 || 12); case 'h': return d.getHours() % 12 || 12; case 'mm': return p2(d.getMinutes()); case 'ss': return p2(d.getSeconds()); case 'tt': return d.getHours() < 12 ? 'AM' : 'PM'; }
      });
    }
    // classic VB functions
    function vbFunction(n, args, node) {
      var a0 = args[0], a1 = args[1], a2 = args[2];
      switch (n) {
        case 'len': return a0 === null ? 0 : Array.isArray(a0) ? a0.length : str(a0).length;
        case 'ucase': return str(a0).toUpperCase();
        case 'lcase': return str(a0).toLowerCase();
        case 'trim': return str(a0).trim();
        case 'ltrim': return str(a0).replace(/^\s+/, '');
        case 'rtrim': return str(a0).replace(/\s+$/, '');
        case 'left': return str(a0).slice(0, toNum(a1));
        case 'right': { var s = str(a0); return toNum(a1) ? s.slice(-toNum(a1)) : ''; }
        case 'mid': { var s2 = str(a0), st = toNum(a1) - 1; if (st < 0) rt('ArgumentException', 'Argument \'Start\' must be greater than zero.'); return args.length > 2 ? s2.substr(st, toNum(a2)) : s2.slice(st); }
        case 'instr': { if (args.length === 3) return str(a1).indexOf(str(a2), toNum(a0) - 1) + 1; return str(a0).indexOf(str(a1)) + 1; }
        case 'instrrev': return str(a0).lastIndexOf(str(a1)) + 1;
        case 'strreverse': return Array.from(str(a0)).reverse().join('');
        case 'replace': return str(a0).split(str(a1)).join(str(a2));
        case 'space': return ' '.repeat(toNum(a0));
        case 'strdup': return str(a1).charAt(0).repeat(toNum(a0));
        case 'chr': case 'chrw': return String.fromCharCode(toNum(a0));
        case 'asc': case 'ascw': return str(a0).charCodeAt(0);
        case 'cstr': return str(a0);
        case 'cint': case 'clng': case 'cshort': case 'cbyte': return convert(a0, 'integer');
        case 'cdbl': case 'csng': case 'cdec': return convert(a0, 'double');
        case 'cbool': return convert(a0, 'boolean');
        case 'cchar': return convert(a0, 'char');
        case 'cdate': return new Date(str(a0));
        case 'val': { var m = /^\s*[+-]?(\d+\.?\d*|\.\d+)/.exec(str(a0)); return m ? parseFloat(m[0]) : 0; }
        case 'int': return Math.floor(toNum(a0));
        case 'fix': return Math.trunc(toNum(a0));
        case 'abs': return Math.abs(toNum(a0));
        case 'sqr': return Math.sqrt(toNum(a0));
        case 'rnd': return Math.random();
        case 'randomize': return null;
        case 'isnumeric': return typeof a0 === 'number' || typeof a0 === 'string' && isNumeric(a0);
        case 'isnothing': return a0 === null;
        case 'isarray': return Array.isArray(a0);
        case 'ubound': return iter(a0).length - 1;
        case 'lbound': return 0;
        case 'format': return netFormat(typeof a0 === 'string' && isNumeric(a0) ? parseFloat(a0) : a0, str(a1));
        case 'formatnumber': return groupDigits(toNum(a0).toFixed(args.length > 1 ? toNum(a1) : 2));
        case 'formatcurrency': return netFormat(toNum(a0), 'C' + (args.length > 1 ? toNum(a1) : 2));
        case 'formatpercent': return netFormat(toNum(a0), 'P' + (args.length > 1 ? toNum(a1) : 2));
        case 'msgbox': write(str(a0) + '\n'); return 1;
        case 'inputbox': { if (a0 !== undefined) write(str(a0) + ' '); var l = readLine(); write((l || '') + '\n'); return l === null ? '' : l; }
        case 'iif': return truthy(a0) ? a1 : a2;
        case 'split': { var parts = str(a0).split(args.length > 1 ? str(a1) : ' '); parts.elType = 'String'; return parts; }
        case 'join': return iter(a0).map(str).join(args.length > 1 ? str(a1) : ' ');
        case 'typename': return typeOf(a0);
        case 'now': return new Date();
        case 'year': return a0.getFullYear();
        case 'month': return a0.getMonth() + 1;
        case 'day': return a0.getDate();
        case 'string': return str(a1).charAt(0).repeat(toNum(a0));
      }
      return undefined;
    }

    // ----- lvalues -----
    function lvalue(node, env, self, soft) {
      if (node.t === 'name') {
        var n = node.lname;
        var e = env.find(n);
        if (e) { var cell = e.vars.get(n); if (cell.isConst) compileErr('Constant cannot be the target of an assignment.'); return { set: function (v) { cell.v = cell.type ? (cell.type.arr ? v : convert(v, cell.type)) : v; } }; }
        if (self) { if (self.f.has(n)) return { set: function (v) { var ft = fieldType(self.cls, n); self.f.set(n, ft ? convert(v, ft) : v); } }; for (var sc2 = self.cls; sc2; sc2 = sc2.parent) if (sc2.shared && sc2.shared.has(n)) { var holder = sc2; return { set: function (v) { holder.shared.set(n, v); } }; } var pm = findMember(self.cls, n); if (pm && (pm.t === 'prop' || pm.t === 'autoprop')) return { set: function (v) { callProp(pm, self, v); } }; }
        var mv = moduleVars.find(n); if (mv) { var mc = mv.vars.get(n); if (mc.isConst) compileErr('Constant cannot be the target of an assignment.'); return { set: function (v) { mc.v = mc.type ? (mc.type.arr ? v : convert(v, mc.type)) : v; } }; }
        if (soft) return null;
        compileErr('\'' + node.name + '\' is not declared. It may be inaccessible due to its protection level.');
      }
      if (node.t === 'member') {
        var obj = node.obj.t === 'withobj' ? withStack[withStack.length - 1] : ev(node.obj, env, self);
        var ln = node.lname;
        if (obj === null || obj === undefined) rt('NullReferenceException', 'Object reference not set to an instance of an object.');
        if (obj instanceof VObj) { if (obj.f.has(ln)) return { set: function (v) { var ft = fieldType(obj.cls, ln); obj.f.set(ln, ft ? convert(v, ft) : v); } }; var m = findMember(obj.cls, ln); if (m && (m.t === 'prop' || m.t === 'autoprop')) return { set: function (v) { callProp(m, obj, v); } }; rt('MissingMemberException', '\'' + node.name + '\' is not a member of \'' + obj.cls.name + '\'.'); }
        if (obj && obj.classRef) { return { set: function (v) { obj.classRef.shared.set(ln, v); } }; }
        if (obj && obj.sb !== undefined) rt('MissingMemberException', 'Property is ReadOnly.');
        rt('MissingMemberException', 'Property \'' + node.name + '\' is ReadOnly.');
      }
      if (node.t === 'call') {
        var target = ev(node.f, env, self);
        var idxs = node.args.map(function (a) { return ev(a, env, self); });
        if (Array.isArray(target)) return { set: function (v) { var arr = target; for (var i = 0; i < idxs.length - 1; i++) arr = arr[toNum(idxs[i])]; var ix = Math.trunc(toNum(idxs[idxs.length - 1])); if (ix < 0 || ix >= arr.length) rt('IndexOutOfRangeException', 'Index was outside the bounds of the array.'); arr[ix] = arr.elType ? convertEl(v, arr.elType) : v; } };
        if (target instanceof VList) return { set: function (v) { var ix = toNum(idxs[0]); if (ix < 0 || ix >= target.a.length) rt('ArgumentOutOfRangeException', 'Index was out of range. Must be non-negative and less than the size of the collection. (Parameter \'index\')'); target.a[ix] = v; } };
        if (target instanceof VDict) return { set: function (v) { target.set(idxs[0], v); } };
        if (typeof target === 'string') compileErr('Property \'Chars\' is \'ReadOnly\'.');
      }
      if (soft) return null;
      compileErr('Expression is a value and therefore cannot be the target of an assignment.');
    }
    function fieldType(cls, ln) { for (var c = cls; c; c = c.parent) for (var i = 0; i < c.fields.length; i++) { var ds = c.fields[i].d.decls; for (var j = 0; j < ds.length; j++) if (ds[j].lname === ln) return ds[j].type && !ds[j].type.arr && !ds[j].bounds ? ds[j].type : null; } return null; }
    var withStack = [];

    // ----- expressions -----
    function ev(node, env, self) {
      tick();
      switch (node.t) {
        case 'num': return node.v;
        case 'str': return node.v;
        case 'lit': return node.v;
        case 'date': return new Date(node.v);
        case 'istr': return node.parts.map(function (p) { if (typeof p === 'string') return p; var v = ev(p.e, env, self); var s = p.fmt ? netFormat(v, p.fmt) : str(v); if (p.align) s = p.align < 0 ? s.padEnd(-p.align) : s.padStart(p.align); return s; }).join('');
        case 'paren': return ev(node.e, env, self);
        case 'me': return self;
        case 'mybase': return self;
        case 'withobj': return withStack[withStack.length - 1];
        case 'arrlit': { var a = node.items.map(function (x) { return ev(x, env, self); }); a.elType = a.length && typeof a[0] === 'string' ? 'String' : a.length && typeof a[0] === 'number' ? (a.every(function (x) { return Number.isInteger(x); }) ? 'Int32' : 'Double') : 'Object'; return a; }
        case 'not': { var nv = ev(node.e, env, self); if (typeof nv === 'number') return ~nv; return !truthy(nv); }
        case 'neg': return -toNum(ev(node.e, env, self));
        case 'andalso': return truthy(ev(node.a, env, self)) && truthy(ev(node.b, env, self));
        case 'orelse': return truthy(ev(node.a, env, self)) || truthy(ev(node.b, env, self));
        case 'bin': { if (node.line) curLine = node.line; var a1 = ev(node.a, env, self), b1 = ev(node.b, env, self); if ((node.op === 'and' || node.op === 'or' || node.op === 'xor') && (typeof a1 === 'string' || typeof b1 === 'string')) { a1 = truthy(a1); b1 = truthy(b1); } return arith(node.op, a1, b1); }
        case 'is': { var x = ev(node.a, env, self), y = ev(node.b, env, self); var same = x === y; return node.neg ? !same : same; }
        case 'like': { var pat = '^' + str(ev(node.b, env, self)).replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/#/g, '\\d') + '$'; return new RegExp(pat).test(str(ev(node.a, env, self))); }
        case 'typeof': { var tv = ev(node.e, env, self); var tn = node.type.lname; if (tv instanceof VObj) { for (var c = tv.cls; c; c = c.parent) if (c.lname === tn) return true; return false; } return typeOf(tv).toLowerCase() === tn || tn === 'object'; }
        case 'iif': { var c0 = ev(node.args[0], env, self); if (node.args.length === 2) return c0 !== null ? c0 : ev(node.args[1], env, self); return truthy(c0) ? ev(node.args[1], env, self) : ev(node.args[2], env, self); }
        case 'ctype': return convert(ev(node.e, env, self), node.type);
        case 'lambda': { var lam = { params: node.params, body: node.body, env: env, self: self, isFn: true }; lam.body = node.body; return { lambda: lam, call: function (args) { return callLambda(lam, args); } }; }
        case 'new': {
          if (node.line) curLine = node.line;
          var args = node.args.map(function (a2) { return ev(a2, env, self); });
          var o = makeNew(node.type, args, node.from ? ev(node.from, env, self) : null);
          if (node.from && node.from.t === 'arrlit' && o instanceof VDict) { /* From {{"a", 1}} */ ev(node.from, env, self).forEach(function (pair) { o.set(pair[0], pair[1]); }); }
          return o;
        }
        case 'name': {
          if (node.line) curLine = node.line;
          var v = lookupName(node, env, self);
          return v;
        }
        case 'member': {
          if (node.line) curLine = node.line;
          var obj = node.obj.t === 'withobj' ? withStack[withStack.length - 1] : node.obj.t === 'mybase' ? { mybase: self } : ev(node.obj, env, self);
          if (obj && obj.mybase) { var bm = findMember(self.cls.parent, node.lname); if (bm) { if (bm.t === 'prop' || bm.t === 'autoprop') return callProp(bm, self, null); return { boundSub: bm, self: self }; } if (node.lname === 'tostring') return { boundFn: function () { return self.cls.parent ? self.cls.parent.name : 'Object'; } }; }
          var mv = memberGet(obj, node.name, node);
          if (mv && mv.boundSub && !mv.boundSub.params.some(function (p) { return !p.optional; })) return callSub(mv.boundSub, [], mv.self);
          if (mv && mv.boundFn) return mv.boundFn();
          if (mv && mv.boundMethod) return methodCall(mv.obj, mv.boundMethod, [], node);
          return mv;
        }
        case 'call': return evCall(node, env, self);
      }
      rt('NotSupportedException', 'Can\'t run this yet (' + node.t + ')');
    }
    function evCall(node, env, self) {
      if (node.line) curLine = node.line;
      var f = node.f;
      // name(args): array index, collection index, sub/function call or builtin
      if (f.t === 'name') {
        var n = f.lname;
        var e = env.find(n);
        if (e && e.vars.get(n).isRet) e = null;
        var target;
        if (e) target = e.vars.get(n).v;
        else if (self && self.f.has(n)) target = self.f.get(n);
        else if (!(e === null && env.find(n)) && moduleVars.find(n)) target = moduleVars.find(n).vars.get(n).v;
        if (target !== undefined && !(self && findMember(self.cls, n) && !self.f.has(n) && !e)) return indexInto(target, node.args.map(function (a) { return ev(a, env, self); }), node);
        var sub = self && findMember(self.cls, n) || subs[n];
        if (sub && sub.t === 'sub') { var refArgs = evArgs(node.args, env, self, true); return callSub(sub, refArgs, sub.isShared ? null : self); }
        var args = node.args.map(function (a) { return a.t === 'missing' ? undefined : ev(a, env, self); });
        var r = vbFunction(n, args, node);
        if (r !== undefined) return r;
        if (classes[n] || builtinName(n)) compileErr('\'' + f.name + '\' is a type and cannot be used as an expression.');
        compileErr('\'' + f.name + '\' is not declared. It may be inaccessible due to its protection level.');
      }
      if (f.t === 'member') {
        var obj = f.obj.t === 'withobj' ? withStack[withStack.length - 1] : f.obj.t === 'mybase' ? null : ev(f.obj, env, self);
        if (f.obj.t === 'mybase') { var bm = findMember(self.cls.parent, f.lname); if (bm && bm.t === 'sub') return callSub(bm, evArgs(node.args, env, self, true), self, f.lname === 'new'); if (f.lname === 'new') return null; rt('MissingMemberException', '\'' + f.name + '\' is not a member of the base class.'); }
        if (obj instanceof VObj) {
          if (obj.f.has(f.lname)) return indexInto(obj.f.get(f.lname), node.args.map(function (a) { return ev(a, env, self); }), node);
          var m = findMember(obj.cls, f.lname);
          if (m && m.t === 'sub') return callSub(m, evArgs(node.args, env, self, true), obj);
          if (m && (m.t === 'prop' || m.t === 'autoprop')) return indexInto(callProp(m, obj, null), node.args.map(function (a) { return ev(a, env, self); }), node);
        }
        if (obj && obj.classRef) { var sm = findMember(obj.classRef, f.lname); if (sm && sm.t === 'sub') return callSub(sm, evArgs(node.args, env, self, true), null); }
        var args2 = node.args.map(function (a) { return ev(a, env, self); });
        // ByRef arguments for TryParse / TryGetValue
        if (/^(tryparse|trygetvalue)$/.test(f.lname) && node.args[1]) { var lv = lvalue(node.args[1], env, self, true); node.refArgs = [null, lv]; }
        var mvv = obj !== null && typeof obj === 'object' && !(obj instanceof VList) && !(obj instanceof VDict) && !Array.isArray(obj) && !(obj instanceof Date) ? null : null; void mvv;
        // property that returns a collection, then indexed: obj.Items(0)
        if (obj !== null && obj !== undefined && !(obj instanceof VObj) && typeof obj !== 'string' && !Array.isArray(obj) && !(obj instanceof VList) && !(obj instanceof VDict)) return methodCall(obj, f.name, args2, node);
        if (typeof obj === 'string' && f.lname === 'chars') return obj[toNum(args2[0])];
        if ((Array.isArray(obj) || obj instanceof VList || obj instanceof VDict || typeof obj === 'string') && !hasMethod(obj, f.lname)) { var pv = memberGet(obj, f.name, f); if (!(pv && pv.boundMethod)) return indexInto(pv, args2, node); }
        return methodCall(obj, f.name, args2, node);
      }
      var tv = ev(f, env, self);
      if (tv && tv.lambda) return tv.call(node.args.map(function (a) { return ev(a, env, self); }));
      return indexInto(tv, node.args.map(function (a) { return ev(a, env, self); }), node);
    }
    function hasMethod(obj, ln) {
      var common = /^(tostring|equals|gettype|compareto)$/;
      if (common.test(ln)) return true;
      if (typeof obj === 'string') return /^(toupper|tolower|toupperinvariant|tolowerinvariant|trim|trimstart|trimend|substring|replace|contains|startswith|endswith|indexof|lastindexof|split|padleft|padright|insert|remove|tochararray|chars)$/.test(ln);
      if (Array.isArray(obj)) return /^(contains|indexof|getupperbound|getlength|sum|max|min|average|count|reverse|tolist|toarray|where|select|orderby|orderbydescending|first|last|any|distinct|clone)$/.test(ln);
      if (obj instanceof VList) return /^(add|push|enqueue|addrange|insert|remove|removeat|removeall|clear|contains|indexof|sort|reverse|toarray|pop|dequeue|peek|find|findall|exists|foreach|sum|max|min|average|count|where|select|orderby|orderbydescending|first|last|any|distinct)$/.test(ln);
      if (obj instanceof VDict) return /^(add|containskey|containsvalue|remove|clear|trygetvalue|item)$/.test(ln);
      return false;
    }
    function indexInto(target, idxs, node) {
      if (target && target.lambda) return target.call(idxs);
      if (target && target.boundSub) return callSub(target.boundSub, idxs, target.self);
      if (Array.isArray(target)) { var v = target; for (var i = 0; i < idxs.length; i++) { var ix = Math.trunc(toNum(idxs[i])); if (!Array.isArray(v) || ix < 0 || ix >= v.length) rt('IndexOutOfRangeException', 'Index was outside the bounds of the array.'); v = v[ix]; } return v; }
      if (target instanceof VList) { var li = toNum(idxs[0]); if (li < 0 || li >= target.a.length) rt('ArgumentOutOfRangeException', 'Index was out of range. Must be non-negative and less than the size of the collection. (Parameter \'index\')'); return target.a[li]; }
      if (target instanceof VDict) { var e = target.get(idxs[0]); if (!e) rt('KeyNotFoundException', 'The given key \'' + str(idxs[0]) + '\' was not present in the dictionary.'); return e[1]; }
      if (typeof target === 'string') { var si = toNum(idxs[0]); if (si < 0 || si >= target.length) rt('IndexOutOfRangeException', 'Index was outside the bounds of the array.'); return target[si]; }
      if (target === null) rt('NullReferenceException', 'Object reference not set to an instance of an object.');
      if (!idxs.length) return target;
      rt('MissingMemberException', 'Expression is not an array or a method, and cannot have an argument list.');
    }

    // ----- statements -----
    function execBody(stmts, env, self) { for (var i = 0; i < stmts.length; i++) exec(stmts[i], env, self); }
    function declare(d, env, self, isConst) {
      d.decls.forEach(function (dc) {
        if (env.vars.has(dc.lname) && env.local) compileErr('Local variable \'' + dc.name + '\' is already declared in the current block.');
        var v;
        if (dc.bounds) v = makeArray(dc, env, self);
        else if (dc.isNew) { v = makeNew(dc.type, (dc.newArgs || []).map(function (a) { return ev(a, env, self); }), dc.fromInit ? ev(dc.fromInit, env, self) : null); if (dc.fromInit && dc.fromInit.t === 'arrlit' && v instanceof VDict) ev(dc.fromInit, env, self).forEach(function (pair) { v.set(pair[0], pair[1]); }); }
        else if (dc.init) { v = ev(dc.init, env, self); if (dc.type && !dc.isArr && !dc.type.arr) v = convert(v, dc.type); }
        else v = dc.isArr || (dc.type && dc.type.arr) ? null : defaultFor(dc.type);
        var cellType = dc.isArr || (dc.type && dc.type.arr) || dc.bounds ? null : dc.type;
        if (!dc.type && dc.init && !isConst) { /* inferred type: keep numbers numeric */ var iv = v; cellType = typeof iv === 'string' ? { lname: 'string', name: 'String' } : typeof iv === 'number' ? (Number.isInteger(iv) && !(dc.init.dbl) && !isDoubleExpr(dc.init) ? { lname: 'integer', name: 'Integer' } : { lname: 'double', name: 'Double' }) : typeof iv === 'boolean' ? { lname: 'boolean', name: 'Boolean' } : null; }
        env.vars.set(dc.lname, { v: v, type: cellType, isConst: isConst });
      });
    }
    function isDoubleExpr(e) { if (!e) return false; if (e.t === 'num') return !!e.dbl; if (e.t === 'bin') return e.op === '/' || e.op === '^' || isDoubleExpr(e.a) || isDoubleExpr(e.b); if (e.t === 'neg' || e.t === 'paren') return isDoubleExpr(e.e); if (e.t === 'call' && e.f.t === 'member' && e.f.obj.t === 'name' && e.f.obj.lname === 'math') return !/^(max|min|abs)$/.test(e.f.lname) || false; return false; }
    function loopCatch(e, kind) {
      if (e instanceof ExitSig && e.kind === kind) return 'exit';
      if (e instanceof ContSig && e.kind === kind) return 'continue';
      throw e;
    }
    function blockEnv(env) { var b = new Env(env); b.local = true; return b; }
    function exec(s, env, self) {
      tick();
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'dim': declare(s, env, self, !!s.isConst); return;
        case 'expr': {
          var e = s.e;
          // a bare name or member that is a Sub: call it
          var v = ev(e, env, self);
          if (v && v.boundSub) callSub(v.boundSub, [], v.self);
          if (v && v.boundMethod) methodCall(v.obj, v.boundMethod, [], e);
          return;
        }
        case 'assign': {
          var rv = ev(s.r, env, self);
          if (s.op !== '=') { var cur = ev(s.l, env, self); var op = s.op.slice(0, -1); rv = arith(op === '&' ? '&' : op, cur, rv); }
          if (s.l.t === 'name' && s.l.lname && env.find(s.l.lname) && env.find(s.l.lname).vars.get(s.l.lname).isRet) { var rc = env.find(s.l.lname).vars.get(s.l.lname); rc.v = rc.type ? convert(rv, rc.type) : rv; return; }
          lvalue(s.l, env, self).set(rv);
          return;
        }
        case 'redim': {
          var lv = lvalue(s.name, env, self);
          var old = s.preserve ? ev(s.name, env, self) : null;
          var size = Math.trunc(toNum(ev(s.args[0], env, self))) + 1;
          var arr = []; arr.elType = old && old.elType || 'Object';
          var dv = old && old.length && typeof old[0] === 'number' ? 0 : old && old.length && typeof old[0] === 'string' ? null : null;
          for (var i = 0; i < size; i++) arr.push(old && i < old.length ? old[i] : dv);
          if (!s.preserve) { var cur2 = null; try { cur2 = ev(s.name, env, self); } catch (er) { /* ignore */ } if (cur2 && cur2.elType && /^(int32|integer|double)$/i.test(cur2.elType)) for (var k = 0; k < size; k++) arr[k] = 0; if (cur2) arr.elType = cur2.elType; }
          lv.set(arr);
          return;
        }
        case 'if': {
          for (var c = 0; c < s.clauses.length; c++) if (truthy(ev(s.clauses[c].cond, env, self))) { execBody(s.clauses[c].body, blockEnv(env), self); return; }
          if (s.els) execBody(s.els, blockEnv(env), self);
          return;
        }
        case 'select': {
          var sv = ev(s.v, env, self);
          for (var q = 0; q < s.cases.length; q++) {
            var cs = s.cases[q], hit = !cs.conds;
            if (cs.conds) hit = cs.conds.some(function (cd) {
              if (cd.t === 'eq') return veq(sv, ev(cd.e, env, self));
              if (cd.t === 'range') return vcmp(sv, ev(cd.a, env, self)) >= 0 && vcmp(sv, ev(cd.b, env, self)) <= 0;
              if (cd.t === 'is') return arith(cd.op, sv, ev(cd.e, env, self));
              return false;
            });
            if (hit) { try { execBody(cs.body, blockEnv(env), self); } catch (e2) { if (!(e2 instanceof ExitSig && e2.kind === 'select')) throw e2; } return; }
          }
          return;
        }
        case 'for': {
          var from = ev(s.from, env, self), to = ev(s.to, env, self), step = s.step ? toNum(ev(s.step, env, self)) : 1;
          var fenv = env, cell;
          if (s.declared || !lvalue({ t: 'name', lname: s.v, name: s.v }, env, self, true)) { fenv = blockEnv(env); cell = { v: toNum(from), type: Number.isInteger(toNum(from)) && Number.isInteger(step) ? { lname: 'integer' } : null }; fenv.vars.set(s.v, cell); }
          var setter = cell ? function (x) { cell.v = x; } : lvalue({ t: 'name', lname: s.v, name: s.v }, env, self).set;
          var getter = cell ? function () { return cell.v; } : function () { return ev({ t: 'name', lname: s.v, name: s.v }, env, self); };
          setter(toNum(from));
          var limit = toNum(to);
          if (step === 0) rt('ArgumentException', 'Step can\'t be 0 (the loop would never end).');
          while (step > 0 ? getter() <= limit : getter() >= limit) {
            tick();
            try { execBody(s.body, blockEnv(fenv), self); } catch (e3) { if (loopCatch(e3, 'for') === 'exit') return; }
            setter(toNum(getter()) + step);
          }
          return;
        }
        case 'foreach': {
          var items = iter(ev(s.coll, env, self)).slice();
          var fe = blockEnv(env), cell2 = { v: null };
          var outer = !s.declared ? lvalue({ t: 'name', lname: s.v, name: s.v }, env, self, true) : null;
          if (!outer) fe.vars.set(s.v, cell2);
          for (var j = 0; j < items.length; j++) {
            tick();
            if (outer) outer.set(items[j]); else cell2.v = items[j];
            try { execBody(s.body, blockEnv(fe), self); } catch (e4) { if (loopCatch(e4, 'for') === 'exit') return; }
          }
          return;
        }
        case 'while': {
          while (truthy(ev(s.cond, env, self))) { tick(); try { execBody(s.body, blockEnv(env), self); } catch (e5) { if (loopCatch(e5, 'while') === 'exit') return; } }
          return;
        }
        case 'do': {
          for (;;) {
            tick();
            if (s.pre) { var pv = truthy(ev(s.pre, env, self)); if (s.until ? pv : !pv) return; }
            try { execBody(s.body, blockEnv(env), self); } catch (e6) { if (loopCatch(e6, 'do') === 'exit') return; }
            if (s.post) { var qv = truthy(ev(s.post, env, self)); if (s.puntil ? qv : !qv) return; }
          }
        }
        case 'exit': throw new ExitSig(s.kind);
        case 'continue': throw new ContSig(s.kind);
        case 'return': throw new RetSig(s.e ? ev(s.e, env, self) : null);
        case 'end': throw new EndSig();
        case 'throw': { var tv = s.e ? ev(s.e, env, self) : (env.find('__exc') ? env.find('__exc').vars.get('__exc').v : new VExc('Exception', 'Exception')); if (!(tv instanceof VExc) && !(tv instanceof VObj)) tv = new VExc('Exception', str(tv)); throw new VBThrow(tv, s.line); }
        case 'with': { withStack.push(ev(s.obj, env, self)); try { execBody(s.body, blockEnv(env), self); } finally { withStack.pop(); } return; }
        case 'try': {
          try { execBody(s.body, blockEnv(env), self); }
          catch (e7) {
            if (!(e7 instanceof VBThrow)) throw e7;
            var ex = e7.v, handled = false;
            for (var k2 = 0; k2 < s.catches.length; k2++) {
              var cc = s.catches[k2];
              var tn = cc.type ? cc.type.lname : 'exception';
              var exType = ex instanceof VExc ? ex.type.toLowerCase() : ex.cls.lname;
              if (tn !== 'exception' && tn !== 'system.exception' && tn !== exType && !(ex instanceof VObj && isSubclass(ex.cls, tn))) continue;
              var ce = blockEnv(env);
              if (cc.v) ce.vars.set(cc.v, { v: ex });
              ce.vars.set('__exc', { v: ex });
              if (cc.when && !truthy(ev(cc.when, ce, self))) continue;
              handled = true;
              execBody(cc.body, ce, self);
              break;
            }
            if (!handled) throw e7;
          } finally { if (s.fin) execBody(s.fin, blockEnv(env), self); }
          return;
        }
      }
      rt('NotSupportedException', 'Can\'t run this statement (' + s.t + ')');
    }
    function isSubclass(cls, ln) { for (var c = cls; c; c = c.parent) if (c.lname === ln) return true; return false; }

    var errOut = '';
    try {
      var items = parse(code);
      var mains = [], top = [];
      var registerMembers = function (members, owner) {
        members.forEach(function (m) {
          if (m.t === 'sub') { if (owner) { owner.members[m.lname] = m; if (m.mods && m.mods.shared) m.isShared = true; } else subs[m.lname] = m; }
          else if (m.t === 'field') { if (owner) { if (m.mods.shared || m.d.isConst) { owner.sharedFields.push(m); owner.members[m.d.decls[0].lname] = { t: 'field' }; } else owner.fields.push(m); } else moduleFields.push(m); }
          else if (m.t === 'prop' || m.t === 'autoprop') { if (owner) { owner.members[m.name.toLowerCase()] = m; if (m.t === 'autoprop') owner.autoProps.push(m); } }
          else if (m.t === 'class') { var cls = new VClass(m); cls.decl.isStructure = false; cls.autoProps = []; cls.sharedFields = []; cls.shared = new Map(); classes[cls.lname] = cls; pendingClasses.push(cls); registerMembers(m.members, cls); }
          else if (m.t === 'enum') enums[m.name.toLowerCase()] = m;
        });
      };
      var moduleFields = [], pendingClasses = [];
      items.forEach(function (it) {
        if (it.t === 'module') registerMembers(it.members, null);
        else if (it.t === 'class' || it.t === 'enum') registerMembers([it], null);
        else if (it.t === 'sub') subs[it.lname] = it;
        else if (it.t === 'toplevel') top.push(it.s);
      });
      pendingClasses.forEach(function (cls) { if (cls.decl.inherits) { cls.parent = classes[cls.decl.inherits.toLowerCase()] || null; if (!cls.parent && !/exception$/i.test(cls.decl.inherits)) compileErr('Type \'' + cls.decl.inherits + '\' is not defined.'); } });
      pendingClasses.forEach(function (cls) { cls.sharedFields.forEach(function (f) { f.d.decls.forEach(function (d) { cls.shared.set(d.lname, d.init ? ev(d.init, moduleVars, null) : defaultFor(d.type)); }); }); });
      moduleFields.forEach(function (f) { declare(f.d, moduleVars, null, !!f.d.isConst); });
      if (top.length) execBody(top, moduleVars, null);
      if (subs.main) callSub(subs.main, subs.main.params.length ? [[]] : [], null);
      else if (!top.length) errOut = 'error BC30420: \'Sub Main\' was not found. (Put your code inside Sub Main() ... End Sub, inside a Module.)';
      void mains;
    } catch (e) {
      if (e instanceof EndSig) { /* End */ }
      else if (e instanceof VBThrow) { var v = e.v; var type = v instanceof VExc ? v.type : v.cls.name; var msg = v instanceof VExc ? v.message : v.f.get('message') || ''; errOut = 'Unhandled exception. System.' + type.replace(/^System\./, '') + ': ' + msg + (e.line ? '\n   at line ' + e.line : ''); }
      else if (e instanceof PErr) errOut = 'error BC30000: Line ' + e.line + ': ' + e.message;
      else if (e instanceof Timeout) errOut = 'Your program ran for too long (is there a loop that never stops?)';
      else if (e instanceof RetSig) { /* return in Main */ }
      else if (e instanceof ExitSig) { if (e.kind !== 'sub') errOut = 'error BC30096: \'Exit ' + e.kind + '\' can only appear inside a matching loop.'; }
      else if (e instanceof RangeError) errOut = 'Stack overflow: the program kept calling itself and never stopped.';
      else errOut = String(e && e.message || e);
    }
    return { out: out, err: errOut };
  }

  G.VBLang = { run: run };
})();
