/* Learning version of PowerShell for the lessons: a small PowerShell interpreter written in JavaScript.
   Supports variables, strings with "$x" and "$(...)" interpolation, here-strings, arrays, hashtables,
   [PSCustomObject], the -eq/-like/-match/-replace/-split/-join/-contains/-f operators, if/elseif/else, switch,
   foreach, for, while, do/while/until, functions with param() and switches, pipelines with ForEach-Object,
   Where-Object, Sort-Object, Select-Object, Measure-Object, Group-Object, Write-Host/Write-Output/Read-Host,
   try/catch/finally/throw, [math]:: methods, casts like [int] and output formatted like the real console.
   PwshLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function Throw(v, line) { this.v = v; this.line = line; }
  function BreakSig(label) { this.label = label; }
  function ContinueSig(label) { this.label = label; }
  function RetSig(v) { this.v = v; }
  function ExitSig() {}
  function Timeout() {}

  /* ---------- values ---------- */
  function PSHash(ordered) { this.m = new Map(); this.ordered = !!ordered; }
  PSHash.prototype.get = function (k) { var e = this.m.get(keyOf(k)); return e ? e[1] : null; };
  PSHash.prototype.has = function (k) { return this.m.has(keyOf(k)); };
  PSHash.prototype.set = function (k, v) { var kk = keyOf(k), e = this.m.get(kk); if (e) e[1] = v; else this.m.set(kk, [k, v]); };
  PSHash.prototype.del = function (k) { this.m.delete(keyOf(k)); };
  PSHash.prototype.entries = function () { return Array.from(this.m.values()); };
  function keyOf(k) { return typeof k === 'string' ? 's' + k.toLowerCase() : typeof k === 'number' ? 'n' + k : 'o' + String(k); }
  function PSObj() { this.h = new PSHash(true); }
  function SB(body, src, params) { this.body = body; this.src = src; this.params = params; }
  function PSList(kind) { this.a = []; this.kind = kind; }
  function TypeLit(name) { this.name = name; }
  function PSDate(d) { this.d = d; }
  function ErrRec(msg) { this.msg = msg; }

  function isNum(v) { return typeof v === 'number'; }
  var fmtNum = function (n) {
    if (Number.isNaN(n)) return 'NaN';
    if (n === Infinity) return '∞';
    if (n === -Infinity) return '-∞';
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
    var s = n.toPrecision(15);
    if (/e/.test(s)) { var p = s.split('e'); var mant = p[0].indexOf('.') >= 0 ? p[0].replace(/0+$/, '').replace(/\.$/, '') : p[0]; var ex = +p[1]; return mant + 'E' + (ex < 0 ? '-' : '+') + String(Math.abs(ex)).padStart(2, '0'); }
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  };
  function pad2(n) { return String(n).padStart(2, '0'); }
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function fmtDate(d, f) {
    if (!f) return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + '/' + d.getFullYear() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    return f.replace(/yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|ss|tt/g, function (t) {
      switch (t) {
        case 'yyyy': return d.getFullYear(); case 'yy': return pad2(d.getFullYear() % 100); case 'MMMM': return MONTHS[d.getMonth()]; case 'MMM': return MONTHS[d.getMonth()].slice(0, 3);
        case 'MM': return pad2(d.getMonth() + 1); case 'M': return d.getMonth() + 1; case 'dddd': return DAYS[d.getDay()]; case 'ddd': return DAYS[d.getDay()].slice(0, 3);
        case 'dd': return pad2(d.getDate()); case 'd': return d.getDate(); case 'HH': return pad2(d.getHours()); case 'H': return d.getHours();
        case 'hh': return pad2(d.getHours() % 12 || 12); case 'h': return d.getHours() % 12 || 12; case 'mm': return pad2(d.getMinutes()); case 'ss': return pad2(d.getSeconds()); case 'tt': return d.getHours() < 12 ? 'AM' : 'PM';
      }
    });
  }
  function toStr(v) {
    if (v === null || v === undefined) return '';
    if (v === true) return 'True';
    if (v === false) return 'False';
    if (typeof v === 'number') return fmtNum(v);
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(toStr).join(' ');
    if (v instanceof PSList) return v.a.map(toStr).join(' ');
    if (v instanceof PSHash) return 'System.Collections.' + (v.ordered ? 'Specialized.OrderedDictionary' : 'Hashtable');
    if (v instanceof PSObj) return '@{' + v.h.entries().map(function (e) { return e[0] + '=' + toStr(e[1]); }).join('; ') + '}';
    if (v instanceof SB) return v.src;
    if (v instanceof TypeLit) return v.name;
    if (v instanceof PSDate) return fmtDate(v.d);
    if (v instanceof ErrRec) return v.msg;
    if (v && v.isEntry) return '[' + toStr(v.Key) + ', ' + toStr(v.Value) + ']';
    return String(v);
  }
  function toNum(v, strict) {
    if (typeof v === 'number') return v;
    if (v === null || v === undefined) return 0;
    if (v === true) return 1;
    if (v === false) return 0;
    if (typeof v === 'string') {
      var s = v.trim();
      if (s === '') return 0;
      if (/^[+-]?0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
      if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return parseFloat(s);
      var mult = /^([+-]?(?:\d+\.?\d*|\.\d+))(kb|mb|gb)$/i.exec(s); if (mult) return parseFloat(mult[1]) * { kb: 1024, mb: 1048576, gb: 1073741824 }[mult[2].toLowerCase()];
      if (strict !== false) throw new Throw(new ErrRec('Cannot convert value "' + v + '" to type "System.Int32". Error: "The input string \'' + v + '\' was not in a correct format."'));
      return NaN;
    }
    if (Array.isArray(v) && v.length === 1) return toNum(v[0], strict);
    if (v instanceof PSDate) return v.d.getTime();
    throw new Throw(new ErrRec('Cannot convert the "' + toStr(v) + '" value of type "' + typeName(v) + '" to type "System.Int32".'));
  }
  function typeName(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'string') return 'System.String';
    if (typeof v === 'boolean') return 'System.Boolean';
    if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) < 2147483648 ? 'System.Int32' : 'System.Double';
    if (Array.isArray(v)) return 'System.Object[]';
    if (v instanceof PSHash) return 'System.Collections.Hashtable';
    if (v instanceof PSObj) return 'System.Management.Automation.PSCustomObject';
    if (v instanceof PSList) return v.kind === 'arraylist' ? 'System.Collections.ArrayList' : 'System.Collections.Generic.List';
    if (v instanceof SB) return 'System.Management.Automation.ScriptBlock';
    if (v instanceof PSDate) return 'System.DateTime';
    return 'System.Object';
  }
  function truthy(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return v.length > 0;
    if (Array.isArray(v)) return v.length === 0 ? false : v.length === 1 ? truthy(v[0]) : true;
    if (v instanceof PSList) return v.a.length > 0;
    return true;
  }
  function bankRound(x, d) {
    var f = Math.pow(10, d || 0), y = x * f, r = Math.round(y);
    if (Math.abs(Math.abs(y % 1) - 0.5) < 1e-9) r = 2 * Math.round(y / 2);
    return r / f;
  }
  function asArray(v) { if (v === null || v === undefined) return []; if (Array.isArray(v)) return v; if (v instanceof PSList) return v.a; return [v]; }
  function unroll(v) { if (Array.isArray(v)) return v; if (v instanceof PSList) return v.a.slice(); if (v === undefined) return []; return [v]; }

  /* ---------- .NET-style formatting (-f, ToString) ---------- */
  function groupDigits(s) { var neg = s[0] === '-'; if (neg) s = s.slice(1); var p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (neg ? '-' : '') + p.join('.'); }
  function netFormat(v, spec) {
    if (spec === undefined || spec === '') return toStr(v);
    if (v instanceof PSDate) return fmtDate(v.d, spec);
    var m = /^([NnFfCcPpDdXxEeGg])(\d*)$/.exec(spec);
    if (m && (typeof v === 'number' || typeof v === 'string' && !isNaN(parseFloat(v)))) {
      var x = toNum(v), d = m[2] === '' ? null : +m[2], k = m[1].toUpperCase();
      switch (k) {
        case 'N': return groupDigits(x.toFixed(d === null ? 2 : d));
        case 'F': return x.toFixed(d === null ? 2 : d);
        case 'C': { var c = groupDigits(Math.abs(x).toFixed(d === null ? 2 : d)); return (x < 0 ? '-$' : '$') + c; }
        case 'P': return groupDigits((x * 100).toFixed(d === null ? 2 : d)) + '%';
        case 'D': { var s = String(Math.abs(Math.trunc(x))); if (d) s = s.padStart(d, '0'); return (x < 0 ? '-' : '') + s; }
        case 'X': { var hx = (Math.trunc(x) >>> 0).toString(16); if (m[1] === 'X') hx = hx.toUpperCase(); return d ? hx.padStart(d, '0') : hx; }
        case 'E': return x.toExponential(d === null ? 6 : d).replace(/e([+-])(\d+)$/, function (a, sg, ex) { return (m[1] === 'E' ? 'E' : 'e') + sg + ex.padStart(3, '0'); });
        case 'G': return d ? String(+x.toPrecision(d)) : fmtNum(x);
      }
    }
    if (/^[0#,.%]+$/.test(spec) && (typeof v === 'number' || !isNaN(parseFloat(v)))) {
      var y = toNum(v), pct = /%/.test(spec); if (pct) y *= 100;
      var sp = spec.replace(/%/g, ''), parts = sp.split('.'), dec = parts[1] || '', minDec = (dec.match(/0/g) || []).length, maxDec = dec.length;
      var str = Math.abs(y).toFixed(maxDec);
      if (maxDec > minDec) str = str.replace(new RegExp('0{1,' + (maxDec - minDec) + '}$'), '').replace(/\.$/, '');
      var ip = str.split('.'), minInt = (parts[0].match(/0/g) || []).length;
      ip[0] = ip[0].replace(/^0+(?=\d)/, ''); if (ip[0] === '0' && minInt === 0) ip[0] = ''; ip[0] = ip[0].padStart(minInt, '0');
      if (/,/.test(parts[0])) ip[0] = ip[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return (y < 0 ? '-' : '') + ip.join('.') + (pct ? '%' : '');
    }
    return toStr(v);
  }
  function formatOp(fmt, args) {
    return fmt.replace(/\{\{|\}\}|\{(\d+)(?:,(-?\d+))?(?::([^}]*))?\}/g, function (all, i, w, spec) {
      if (all === '{{') return '{';
      if (all === '}}') return '}';
      if (+i >= args.length) throw new Throw(new ErrRec('Error formatting a string: Index (zero based) must be greater than or equal to zero and less than the size of the argument list.'));
      var s = netFormat(args[+i], spec);
      if (w) { var wn = +w; s = wn < 0 ? s.padEnd(-wn) : s.padStart(wn); }
      return s;
    });
  }

  /* ---------- parser ---------- */
  var KW = { 'if': 1, 'elseif': 1, 'else': 1, 'switch': 1, 'foreach': 1, 'for': 1, 'while': 1, 'do': 1, 'until': 1, 'function': 1, 'filter': 1, 'return': 1, 'break': 1, 'continue': 1, 'throw': 1, 'try': 1, 'catch': 1, 'finally': 1, 'exit': 1, 'param': 1, 'begin': 1, 'process': 1, 'end': 1, 'trap': 1 };
  var CMP = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'like', 'notlike', 'match', 'notmatch', 'contains', 'notcontains', 'in', 'notin', 'replace', 'split', 'join', 'is', 'isnot', 'as', 'band', 'bor', 'bxor', 'shl', 'shr'];
  function parse(src) {
    var pos = 0, n = src.length;
    var lineStarts = [0]; for (var q = 0; q < n; q++) if (src[q] === '\n') lineStarts.push(q + 1);
    function lineAt(p0) { var lo = 0, hi = lineStarts.length - 1; while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= p0) lo = mid; else hi = mid - 1; } return lo + 1; }
    function err(msg, at) { throw new PErr(msg, lineAt(at === undefined ? pos : at)); }
    function ws() {
      for (;;) {
        var c = src[pos];
        if (c === ' ' || c === '\t' || c === '\r') { pos++; continue; }
        if (c === '`' && (src[pos + 1] === '\n' || src[pos + 1] === '\r')) { pos += 2; if (src[pos - 1] === '\r' && src[pos] === '\n') pos++; continue; }
        if (c === '#') { while (pos < n && src[pos] !== '\n') pos++; continue; }
        if (c === '<' && src[pos + 1] === '#') { var e = src.indexOf('#>', pos + 2); if (e < 0) err('The comment <# is never closed with #>'); pos = e + 2; continue; }
        break;
      }
    }
    function wsNL() { for (;;) { ws(); if (src[pos] === '\n') { pos++; continue; } break; } }
    function wsNLsemi() { for (;;) { ws(); if (src[pos] === '\n' || src[pos] === ';') { pos++; continue; } break; } }
    function at(s) { return src.startsWith(s, pos); }
    function isWordCh(c) { return c !== undefined && /[\w]/.test(c); }
    function atWord(w) { if (src.substr(pos, w.length).toLowerCase() !== w) return false; return !isWordCh(src[pos + w.length]) && src[pos + w.length] !== '-'; }
    function atOp(names) {
      if (src[pos] !== '-') return null;
      var m = /^-([a-zA-Z]+)/.exec(src.slice(pos, pos + 16));
      if (!m) return null;
      var w = m[1].toLowerCase(), base = w;
      if (/^[ci]/.test(w) && names.indexOf(w.slice(1)) >= 0 && names.indexOf(w) < 0) base = w.slice(1);
      if (names.indexOf(base) < 0) return null;
      return { op: base, cs: w[0] === 'c' && base !== w, len: m[0].length };
    }
    function expect(s, what) { ws(); if (!at(s)) err('Missing \'' + s + '\'' + (what ? ' ' + what : '') + '.'); pos += s.length; }
    function stmtEnd() { var c = src[pos]; return pos >= n || c === '\n' || c === ';' || c === '}' || c === ')'; }

    function program() { var body = block_body(null); if (pos < n) err('Unexpected token \'' + src[pos] + '\' in expression or statement.'); return body; }
    function block_body(close) {
      var stmts = [];
      for (;;) {
        wsNLsemi();
        if (pos >= n) { if (close) err('Missing closing \'' + close + '\' in statement block.'); break; }
        if (close && src[pos] === close) break;
        if (!close && (src[pos] === '}' || src[pos] === ')')) err('Unexpected token \'' + src[pos] + '\' in expression or statement.');
        var s = statement();
        if (s) stmts.push(s);
        ws();
        if (pos < n && !stmtEnd()) err('Unexpected token \'' + src.slice(pos).split(/[\s]/)[0] + '\' in expression or statement.');
      }
      return stmts;
    }
    function scriptBlock() {
      var start = pos; expect('{');
      wsNLsemi();
      var params = null;
      if (atWord('param')) { pos += 5; ws(); params = paramList(); }
      var bodyStart = pos;
      // begin/process/end blocks
      var save = pos; wsNLsemi();
      var named = null;
      if (atWord('begin') || atWord('process') || atWord('end')) {
        named = {};
        for (;;) {
          wsNLsemi();
          var w = atWord('begin') ? 'begin' : atWord('process') ? 'process' : atWord('end') ? 'end' : null;
          if (!w) break;
          pos += w.length; ws();
          var bs = pos; expect('{'); named[w] = block_body('}'); pos++; void bs;
        }
        wsNLsemi(); expect('}');
        var sb0 = { t: 'sb', body: null, named: named, params: params, src: src.slice(start, pos) };
        return sb0;
      }
      pos = save; void bodyStart;
      var body = block_body('}'); pos++;
      return { t: 'sb', body: body, params: params, src: src.slice(start, pos), line: lineAt(start) };
    }
    function paramList() {
      expect('(');
      var params = [];
      for (;;) {
        wsNL();
        if (at(')')) { pos++; break; }
        var type = null, isSwitch = false, mandatory = false;
        while (at('[')) {
          var e = matchBracket(pos, '[', ']'), inner = src.slice(pos + 1, e).trim();
          if (/^parameter\b/i.test(inner)) { if (/mandatory/i.test(inner)) mandatory = true; }
          else if (/^validate/i.test(inner) || /^alias/i.test(inner)) { /* ignore */ }
          else { type = inner.toLowerCase(); if (type === 'switch') isSwitch = true; }
          pos = e + 1; wsNL();
        }
        if (!at('$')) err('Missing variable name in the parameter list (like $Name).');
        pos++;
        var nm = /^[\w]+/.exec(src.slice(pos))[0]; pos += nm.length; ws();
        var def = null;
        if (at('=')) { pos++; ws(); def = expression(true); }
        params.push({ name: nm, type: type, sw: isSwitch, def: def, mandatory: mandatory });
        wsNL();
        if (at(',')) { pos++; continue; }
      }
      return params;
    }
    function matchBracket(p0, o, c) {
      var d = 0;
      for (var i = p0; i < n; i++) {
        if (src[i] === "'" ) { i = src.indexOf("'", i + 1); if (i < 0) break; continue; }
        if (src[i] === '"') { var j = i + 1; while (j < n && src[j] !== '"') { if (src[j] === '`') j++; j++; } i = j; continue; }
        if (src[i] === o) d++; else if (src[i] === c) { d--; if (!d) return i; }
      }
      err('Missing closing \'' + c + '\'.', p0);
    }
    function parenCond() { ws(); expect('('); wsNL(); var e = pipeline(); wsNL(); expect(')'); return e; }
    function statement() {
      ws();
      var start = pos, line = lineAt(pos);
      if (src[pos] === ':' && /^:\w+/.test(src.slice(pos))) { var lab = /^:(\w+)/.exec(src.slice(pos)); pos += lab[0].length; ws(); var ls = statement(); if (ls) ls.label = lab[1].toLowerCase(); return ls; }
      if (atWord('if')) {
        pos += 2; var clauses = [], els = null;
        var c = parenCond(); ws(); wsNL(); clauses.push({ cond: c, body: blockOnly() });
        for (;;) {
          var save = pos; wsNL();
          if (atWord('elseif')) { pos += 6; var c2 = parenCond(); wsNL(); clauses.push({ cond: c2, body: blockOnly() }); continue; }
          if (atWord('else')) { pos += 4; ws(); if (atWord('if')) err('Use "elseif" (one word) in PowerShell, not "else if".'); wsNL(); els = blockOnly(); break; }
          pos = save; break;
        }
        return { t: 'if', clauses: clauses, els: els, line: line };
      }
      if (atWord('while')) { pos += 5; var wc = parenCond(); wsNL(); return { t: 'while', cond: wc, body: blockOnly(), line: line }; }
      if (atWord('for') && !atWord('foreach')) {
        pos += 3; ws(); expect('('); wsNL();
        var init = at(';') ? null : pipelineStatement(); ws(); if (at(';') || at('\n')) pos++; else expect(';'); wsNL();
        var cond = at(';') ? null : pipeline(); ws(); if (at(';') || at('\n')) pos++; else expect(';'); wsNL();
        var step = at(')') ? null : pipelineStatement(); wsNL(); expect(')'); wsNL();
        return { t: 'for', init: init, cond: cond, step: step, body: blockOnly(), line: line };
      }
      if (atWord('foreach')) {
        var save2 = pos; pos += 7; ws();
        if (at('(')) {
          pos++; wsNL(); if (!at('$')) err('Missing variable name after foreach (like foreach ($item in $list)).');
          pos++; var vn = /^\w+/.exec(src.slice(pos))[0]; pos += vn.length; ws();
          if (!atWord('in')) err('Missing \'in\' after variable in foreach loop.');
          pos += 2; wsNL(); var coll = pipeline(); wsNL(); expect(')'); wsNL();
          return { t: 'foreach', v: vn, coll: coll, body: blockOnly(), line: line };
        }
        pos = save2;
      }
      if (atWord('do')) {
        pos += 2; wsNL(); var db = blockOnly(); wsNL();
        var until = atWord('until'); if (!until && !atWord('while')) err('Missing while or until after do { }.');
        pos += until ? 5 : 5; var dc = parenCond();
        return { t: 'do', body: db, cond: dc, until: until, line: line };
      }
      if (atWord('switch')) {
        pos += 6; ws(); var opts = {};
        while (src[pos] === '-') { var om = /^-(\w+)/.exec(src.slice(pos)); opts[om[1].toLowerCase()] = true; pos += om[0].length; ws(); }
        var sv = parenCond(); wsNL(); expect('{'); var cases = [];
        for (;;) {
          wsNLsemi();
          if (at('}')) { pos++; break; }
          if (pos >= n) err('Missing closing \'}\' in switch statement.');
          var pat;
          if (atWord('default')) { pos += 7; pat = { t: 'default' }; }
          else if (at('{')) pat = scriptBlock();
          else if (at('"') || at("'") || at('$') || at('(') || /[\d-]/.test(src[pos]) && /^-?\d/.test(src.slice(pos))) pat = unary();
          else { var bw = /^[^\s{]+/.exec(src.slice(pos))[0]; pos += bw.length; pat = { t: 'lit', v: bw }; }
          wsNL();
          var cb = blockOnly();
          cases.push({ pat: pat, body: cb });
        }
        return { t: 'switch', v: sv, opts: opts, cases: cases, line: line };
      }
      if (atWord('function') || atWord('filter')) {
        var isFilter = atWord('filter'); pos += isFilter ? 6 : 8; ws();
        var fm = /^[\w-]+/.exec(src.slice(pos)); if (!fm) err('Missing function name.'); pos += fm[0].length; ws();
        var fparams = null; if (at('(')) fparams = paramList(); wsNL();
        var fb = scriptBlock(); if (fparams) fb.params = fparams;
        if (isFilter && fb.body) { fb.named = { process: fb.body }; fb.body = null; }
        return { t: 'funcdef', name: fm[0], sb: fb, line: line };
      }
      if (atWord('return')) { pos += 6; ws(); return { t: 'return', e: stmtEnd() ? null : pipeline(), line: line }; }
      if (atWord('break') || atWord('continue')) { var isB = atWord('break'); pos += isB ? 5 : 8; ws(); var lbl = null; var lm = /^\w+/.exec(src.slice(pos)); if (lm && !stmtEnd()) { lbl = lm[0].toLowerCase(); pos += lm[0].length; } return { t: isB ? 'break' : 'continue', label: lbl, line: line }; }
      if (atWord('exit')) { pos += 4; ws(); if (!stmtEnd()) pipeline(); return { t: 'exit', line: line }; }
      if (atWord('throw')) { pos += 5; ws(); return { t: 'throw', e: stmtEnd() ? null : pipeline(), line: line }; }
      if (atWord('try')) {
        pos += 3; wsNL(); var tb = blockOnly(), catches = [], fin = null;
        for (;;) {
          var s3 = pos; wsNL();
          if (atWord('catch')) { pos += 5; ws(); var types = []; while (at('[')) { var e2 = matchBracket(pos, '[', ']'); types.push(src.slice(pos + 1, e2)); pos = e2 + 1; ws(); if (at(',')) { pos++; ws(); } } wsNL(); catches.push({ types: types, body: blockOnly() }); continue; }
          if (atWord('finally')) { pos += 7; wsNL(); fin = blockOnly(); break; }
          pos = s3; break;
        }
        if (!catches.length && !fin) err('The Try statement is missing its Catch or Finally block.');
        return { t: 'try', body: tb, catches: catches, fin: fin, line: line };
      }
      if (atWord('param')) { pos += 5; ws(); return { t: 'param', params: paramList(), line: line }; }
      if (atWord('else') || atWord('elseif')) err('Unexpected token \'' + (atWord('else') ? 'else' : 'elseif') + '\': there\'s no if before it (put it right after the if block\'s closing }).');
      void start;
      return pipelineStatement();
    }
    function blockOnly() { ws(); if (!at('{')) err('Missing statement block (a { } is needed here).'); var sb = scriptBlock(); return sb.body; }
    var ASSIGN = ['=', '+=', '-=', '*=', '/=', '%=', '??='];
    function pipelineStatement() {
      ws();
      var start = pos, line = lineAt(pos);
      // assignment?
      if (src[pos] === '$' || src[pos] === '[') {
        var targets = [];
        try {
          targets.push(lvalueExpr());
          ws();
          while (at(',') ) { pos++; ws(); targets.push(lvalueExpr()); ws(); }
          var op = null;
          for (var k = 0; k < ASSIGN.length; k++) if (at(ASSIGN[k]) && !(ASSIGN[k] === '=' && at('=='))) { op = ASSIGN[k]; break; }
          if (op) {
            pos += op.length; wsNL();
            var rhs;
            if (atWord('if') || atWord('switch') || atWord('foreach') || atWord('for') || atWord('while') || atWord('do') || atWord('try')) rhs = { t: 'stmtval', s: statement() };
            else rhs = pipeline();
            return { t: 'assign', targets: targets, op: op, rhs: rhs, line: line };
          }
          if (targets.length === 1 && (at('++') || at('--'))) { var o2 = src.substr(pos, 2); pos += 2; return { t: 'incdec', target: targets[0], op: o2, post: true, line: line, quiet: true }; }
        } catch (e) { if (!(e instanceof PErr)) throw e; }
        pos = start;
      }
      if (at('++') || at('--')) { var o3 = src.substr(pos, 2); pos += 2; var tg = lvalueExpr(); return { t: 'incdec', target: tg, op: o3, post: false, line: line, quiet: true }; }
      var pl = pipeline();
      pl.line = line;
      return pl;
    }
    function lvalueExpr() {
      var cast = null;
      if (at('[')) { var e = matchBracket(pos, '[', ']'); cast = src.slice(pos + 1, e).trim().toLowerCase(); pos = e + 1; ws(); }
      if (!at('$')) err('not an lvalue');
      var v = postfix(variable(), true);
      if (cast) v = { t: 'typed', type: cast, e: v };
      return v;
    }
    function pipeline() {
      ws();
      var els = [element(true)];
      for (;;) {
        ws();
        if (at('|') && !at('||')) { pos++; wsNL(); els.push(element(false)); continue; }
        break;
      }
      var p = { t: 'pipe', els: els, line: lineAt(pos) };
      ws();
      if (at('&&') || at('||')) { var op = src.substr(pos, 2); pos += 2; wsNL(); return { t: 'chain', op: op, a: p, b: pipeline() }; }
      return p;
    }
    function element(first) {
      ws();
      var c = src[pos];
      if (c === '&' || (c === '.' && /[\s{$]/.test(src[pos + 1] || ''))) {
        pos++; ws(); var target = c === '&' && /[\w-]/.test(src[pos]) && !at('$') ? { t: 'str', v: /^[\w.-]+/.exec(src.slice(pos))[0] } : primary();
        if (target.t === 'str') pos += target.v.length;
        return { t: 'cmd', name: null, target: target, args: cmdArgs(), line: lineAt(pos) };
      }
      if (first && isExprStart()) return { t: 'expr', e: expression(false), line: lineAt(pos) };
      if (!first && isExprStart() && !/^[%?]/.test(c)) err('Expressions are only allowed as the first element of a pipeline.');
      var m = /^(?:[%?]|[\w][\w.\\:-]*)/.exec(src.slice(pos));
      if (!m) err('Unexpected token \'' + (c || 'end of file') + '\' in expression or statement.');
      var name = m[0]; pos += name.length;
      return { t: 'cmd', name: name, args: cmdArgs(), line: lineAt(pos) };
    }
    function isExprStart() {
      var c = src[pos], d = src[pos + 1];
      if (c === '$' || c === '"' || c === "'" || c === '(' || c === '@' || c === '[' || c === '{' || c === '!' || c === ',') return true;
      if (/\d/.test(c)) return true;
      if (c === '.' && /\d/.test(d)) return true;
      if (c === '-' && (/[\d$(.]/.test(d) || /^-(not|split|join|bnot)\b/i.test(src.slice(pos, pos + 7)))) return true;
      if (c === '+' && /[\d$(]/.test(d)) return true;
      return false;
    }
    function cmdArgs() {
      var args = [];
      for (;;) {
        ws();
        var c = src[pos];
        if (pos >= n || c === '\n' || c === ';' || c === '|' || c === ')' || c === '}' || at('&&') || at('||')) break;
        if (c === '-' && /[A-Za-z]/.test(src[pos + 1] || '')) {
          var pm = /^-([A-Za-z][\w-]*)(:?)/.exec(src.slice(pos)); pos += pm[0].length;
          var arg = { t: 'param', name: pm[1].toLowerCase() };
          if (pm[2]) arg.val = argValue();
          args.push(arg); continue;
        }
        if (c === '-' && src[pos + 1] === '-' ) { pos += 2; continue; }
        args.push({ t: 'arg', e: argValue() });
      }
      return args;
    }
    function argValue() {
      var first = argAtom(), items = [first];
      for (;;) { var save = pos; ws(); if (at(',')) { pos++; wsNL(); items.push(argAtom()); continue; } pos = save; break; }
      return items.length > 1 ? { t: 'array', items: items } : first;
    }
    function argAtom() {
      ws();
      var c = src[pos];
      if (c === '$' || c === '"' || c === "'" || c === '(' || c === '@' || c === '{') return postfix(primary(), false);
      if (c === '[' ) return unary();
      var m = /^[^\s|;(){},]+/.exec(src.slice(pos));
      if (!m) err('Missing argument.');
      pos += m[0].length;
      var w = m[0];
      if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(kb|mb|gb)?$/i.test(w) || /^0x[0-9a-f]+$/i.test(w)) return { t: 'num', v: toNum(w) };
      if (/\$/.test(w)) return interpString(w, lineAt(pos));
      return { t: 'str', v: w };
    }
    // ----- expressions -----
    function expression(noComma) { return logical(noComma); }
    function logical(nc) {
      var l = comparison(nc);
      for (;;) {
        var save = pos; ws();
        var o = atOp(['and', 'or', 'xor']);
        if (!o) { pos = save; return l; }
        pos += o.len; wsNL();
        l = { t: 'logic', op: o.op, a: l, b: comparison(nc) };
      }
    }
    function comparison(nc) {
      var l = additive(nc);
      for (;;) {
        var save = pos; ws();
        var o = atOp(CMP);
        if (!o) { pos = save; return l; }
        pos += o.len; wsNL();
        var r;
        if (o.op === 'is' || o.op === 'isnot' || o.op === 'as') { ws(); if (at('[')) { var e = matchBracket(pos, '[', ']'); r = { t: 'type', name: src.slice(pos + 1, e).trim() }; pos = e + 1; } else r = additive(nc); }
        else r = additive(nc);
        l = { t: 'cmp', op: o.op, cs: o.cs, a: l, b: r, line: lineAt(pos) };
      }
    }
    function additive(nc) {
      var l = multiplicative(nc);
      for (;;) {
        var save = pos; ws();
        var c = src[pos];
        if ((c === '+' || c === '-') && src[pos + 1] !== '=' && !(c === '-' && /[A-Za-z]/.test(src[pos + 1] || '')) && src[pos + 1] !== c) { pos++; wsNL(); l = { t: 'bin', op: c, a: l, b: multiplicative(nc), line: lineAt(pos) }; continue; }
        pos = save; return l;
      }
    }
    function multiplicative(nc) {
      var l = format(nc);
      for (;;) {
        var save = pos; ws();
        var c = src[pos];
        if ((c === '*' || c === '/' || c === '%') && src[pos + 1] !== '=') { pos++; wsNL(); l = { t: 'bin', op: c, a: l, b: format(nc), line: lineAt(pos) }; continue; }
        pos = save; return l;
      }
    }
    function format(nc) {
      var l = range(nc);
      for (;;) {
        var save = pos; ws();
        var o = atOp(['f']);
        if (!o) { pos = save; return l; }
        pos += o.len; wsNL();
        l = { t: 'fmt', a: l, b: range(false), line: lineAt(pos) };
      }
    }
    function range(nc) {
      var l = comma(nc);
      var save = pos; ws();
      if (at('..')) { pos += 2; ws(); return { t: 'range', a: l, b: comma(nc) }; }
      pos = save; return l;
    }
    function comma(nc) {
      var first = unary();
      if (nc) return first;
      var items = [first];
      for (;;) { var save = pos; ws(); if (at(',')) { pos++; wsNL(); items.push(unary()); continue; } pos = save; break; }
      return items.length > 1 ? { t: 'array', items: items } : first;
    }
    function unary() {
      ws();
      var c = src[pos];
      if (c === '!') { pos++; return { t: 'not', e: unary() }; }
      var o = atOp(['not', 'split', 'join', 'bnot']);
      if (o) { pos += o.len; ws(); var e = unary(); return o.op === 'not' ? { t: 'not', e: e } : { t: 'unop', op: o.op, e: e }; }
      if (c === '-' && !/[A-Za-z]/.test(src[pos + 1] || '')) {
        if (src[pos + 1] === '-') { pos += 2; var t1 = postfix(primary(), false); return { t: 'incdec', target: t1, op: '--', post: false }; }
        pos++; var e2 = unary(); return e2.t === 'num' ? { t: 'num', v: -e2.v } : { t: 'neg', e: e2 };
      }
      if (c === '+') { if (src[pos + 1] === '+') { pos += 2; var t2 = postfix(primary(), false); return { t: 'incdec', target: t2, op: '++', post: false }; } pos++; return unary(); }
      if (c === '[') {
        var e3 = matchBracket(pos, '[', ']'), tname = src.slice(pos + 1, e3).trim();
        var after = src.slice(e3 + 1);
        if (!/^::/.test(after) && !/^\s*$/.test(after.split('\n')[0]) && !/^\s*[|;)}\],=]/.test(after)) {
          pos = e3 + 1; ws(); var operand = unary();
          return { t: 'cast', type: tname, e: operand, line: lineAt(pos) };
        }
      }
      var p = postfix(primary(), false);
      var save = pos;
      if (at('++') || at('--')) { var op = src.substr(pos, 2); pos += 2; return { t: 'incdec', target: p, op: op, post: true }; }
      pos = save;
      return p;
    }
    function postfix(e, lv) {
      for (;;) {
        if (src[pos] === '.' && src[pos + 1] !== '.' && /[\w"'$(]/.test(src[pos + 1] || '') && !(e.t === 'num' && /\d/.test(src[pos + 1]))) {
          pos++;
          var name;
          if (src[pos] === '"' || src[pos] === "'") name = primary(); else if (src[pos] === '$') name = postfix(variable(), false); else if (src[pos] === '(') { pos++; name = expression(false); expect(')'); } else { var m = /^\w+/.exec(src.slice(pos)); pos += m[0].length; name = { t: 'str', v: m[0] }; }
          if (src[pos] === '(') { pos++; var args = methodArgs(); e = { t: 'call', obj: e, name: name, args: args, line: lineAt(pos) }; }
          else e = { t: 'member', obj: e, name: name, line: lineAt(pos) };
          continue;
        }
        if (at('::')) {
          pos += 2; var sm = /^\w+/.exec(src.slice(pos)); if (!sm) err('Missing member name after ::'); pos += sm[0].length;
          if (src[pos] === '(') { pos++; var sargs = methodArgs(); e = { t: 'scall', type: e, name: sm[0], args: sargs, line: lineAt(pos) }; }
          else e = { t: 'smember', type: e, name: sm[0] };
          continue;
        }
        if (src[pos] === '[' && e.t !== 'typelit') {
          var close = matchBracket(pos, '[', ']'); void close;
          pos++; wsNL(); var ix = expression(false); wsNL(); expect(']');
          e = { t: 'index', obj: e, ix: ix, line: lineAt(pos) };
          continue;
        }
        return e;
      }
      void lv;
    }
    function methodArgs() {
      var args = [];
      wsNL();
      if (at(')')) { pos++; return args; }
      for (;;) { wsNL(); args.push(expression(true)); wsNL(); if (at(',')) { pos++; continue; } expect(')'); break; }
      return args;
    }
    function variable() {
      // at '$'
      var start = pos; pos++;
      if (src[pos] === '(') { pos++; var body = block_body(')'); pos++; return { t: 'subexpr', body: body }; }
      if (src[pos] === '{') { var e = src.indexOf('}', pos); var nm0 = src.slice(pos + 1, e); pos = e + 1; return { t: 'var', name: nm0.toLowerCase(), raw: nm0, line: lineAt(start) }; }
      var m = /^(?:(global|script|local|private|env|using):)?(\w+|\?|\^|\$)/i.exec(src.slice(pos));
      if (!m) err('Variable reference is not valid. \'$\' was not followed by a valid variable name character.', start);
      pos += m[0].length;
      var scope = m[1] ? m[1].toLowerCase() : null, name = m[2];
      return { t: 'var', name: name.toLowerCase(), raw: name, scope: scope, line: lineAt(start) };
    }
    function primary() {
      ws();
      var c = src[pos], start = pos;
      if (c === '$') return variable();
      if (c === "'" ) { pos++; var s = ''; for (;;) { if (pos >= n) err('The string is missing the terminator: \'.', start); if (src[pos] === "'") { if (src[pos + 1] === "'") { s += "'"; pos += 2; continue; } pos++; break; } s += src[pos++]; } return { t: 'str', v: s }; }
      if (c === '"') { pos++; var raw = ''; for (;;) { if (pos >= n) err('The string is missing the terminator: ".', start); var ch = src[pos]; if (ch === '`') { raw += ch + src[pos + 1]; pos += 2; continue; } if (ch === '"') { if (src[pos + 1] === '"') { raw += '`"'; pos += 2; continue; } pos++; break; } if (ch === '$' && src[pos + 1] === '(') { var e = matchParenInStr(pos + 1); raw += src.slice(pos, e + 1); pos = e + 1; continue; } raw += ch; pos++; } return interpString(raw, lineAt(start)); }
      if (c === '@' && (src[pos + 1] === '"' || src[pos + 1] === "'")) {
        var q = src[pos + 1]; var nl = src.indexOf('\n', pos); var endTag = '\n' + q + '@'; var e2 = src.indexOf(endTag, nl);
        if (nl < 0 || e2 < 0) err('The here-string is missing its end: ' + q + '@ must be at the start of a line.', start);
        var body = src.slice(nl + 1, e2).replace(/\r$/, ''); pos = e2 + endTag.length;
        return q === "'" ? { t: 'str', v: body } : interpString(body, lineAt(start));
      }
      if (c === '@' && src[pos + 1] === '(') { pos += 2; var ab = block_body(')'); pos++; return { t: 'arrexpr', body: ab }; }
      if (c === '@' && src[pos + 1] === '{') { pos += 2; return hashLit(false); }
      if (c === '(') { pos++; wsNL(); var inner; if (atWord('if') || atWord('switch') || atWord('foreach')) inner = { t: 'stmtval', s: statement() }; else inner = pipelineStatement(); wsNL(); expect(')'); return { t: 'paren', e: inner }; }
      if (c === '{') return scriptBlock();
      if (c === '[') {
        var e3 = matchBracket(pos, '[', ']'), tn = src.slice(pos + 1, e3).trim(); pos = e3 + 1;
        if (/^ordered$/i.test(tn)) { ws(); if (!at('@{')) err('[ordered] only works before a hashtable @{ }.'); pos += 2; return hashLit(true); }
        if (/^pscustomobject$/i.test(tn)) { ws(); if (at('@{')) { pos += 2; return { t: 'pscustom', h: hashLit(true) }; } }
        return { t: 'typelit', name: tn };
      }
      var nm = /^(0x[0-9a-f]+|(\d+(?:\.\d+)?|\.\d+)(e[+-]?\d+)?)(kb|mb|gb|l|d)?(?![\w])/i.exec(src.slice(pos));
      if (nm) { pos += nm[0].length; return { t: 'num', v: toNum(nm[0].replace(/[ld]$/i, '')) }; }
      if (/[A-Za-z]/.test(c || '')) {
        var w = /^[\w-]+/.exec(src.slice(pos))[0];
        err('Unexpected token \'' + w + '\' in expression or statement. (to run a command inside an expression, put it in ( ) like ($x + (Get-Random)))', start);
      }
      err('Unexpected token \'' + (c === undefined ? 'end of file' : c) + '\' in expression or statement.', start);
    }
    function matchParenInStr(p0) { var d = 0; for (var i = p0; i < n; i++) { if (src[i] === '(') d++; else if (src[i] === ')') { d--; if (!d) return i; } } err('Missing closing \')\' in subexpression.', p0); }
    function hashLit(ordered) {
      var entries = [];
      for (;;) {
        wsNLsemi();
        if (at('}')) { pos++; break; }
        if (pos >= n) err('Missing closing \'}\' in hashtable.');
        var key;
        if (at('"') || at("'") || at('$') || at('(')) key = primary();
        else { var km = /^[^\s=;}]+/.exec(src.slice(pos)); if (!km) err('Missing key before \'=\' in hash literal.'); pos += km[0].length; key = /^\d+$/.test(km[0]) ? { t: 'num', v: +km[0] } : { t: 'str', v: km[0] }; }
        ws(); if (!at('=')) err('Missing \'=\' operator after key in hash literal.'); pos++; wsNL();
        var val;
        if (atWord('if') || atWord('switch')) val = { t: 'stmtval', s: statement() }; else val = pipelineStatement();
        entries.push({ k: key, v: val });
        ws(); if (at(';')) pos++;
      }
      return { t: 'hash', entries: entries, ordered: ordered };
    }
    function interpString(raw, line) {
      var parts = [], lit = '', i = 0, L = raw.length;
      function flush() { if (lit) { parts.push({ t: 'str', v: lit }); lit = ''; } }
      while (i < L) {
        var c = raw[i];
        if (c === '`' && i + 1 < L) {
          var d = raw[i + 1]; i += 2;
          lit += { n: '\n', t: '\t', r: '\r', '0': '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', v: '\v' }[d] !== undefined ? { n: '\n', t: '\t', r: '\r', '0': '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', v: '\v' }[d] : d;
          if (d === 'u' && raw[i] === '{') { var ue = raw.indexOf('}', i); lit = lit.slice(0, -1) + String.fromCodePoint(parseInt(raw.slice(i + 1, ue), 16)); i = ue + 1; }
          continue;
        }
        if (c === '$') {
          if (raw[i + 1] === '(') {
            var d2 = 0, j = i + 1;
            for (; j < L; j++) { if (raw[j] === '(') d2++; else if (raw[j] === ')') { d2--; if (!d2) break; } }
            flush();
            var sub = parse(raw.slice(i + 2, j));
            parts.push({ t: 'subexpr', body: sub });
            i = j + 1; continue;
          }
          var m = /^\$(?:\{([^}]+)\}|(?:(global|script|env|local):)?(\w+))/i.exec(raw.slice(i));
          if (m) { flush(); var nm = m[1] || m[3]; parts.push({ t: 'var', name: nm.toLowerCase(), raw: nm, scope: m[2] ? m[2].toLowerCase() : null, line: line }); i += m[0].length; continue; }
        }
        lit += c; i++;
      }
      flush();
      if (!parts.length) return { t: 'str', v: '' };
      if (parts.length === 1 && parts[0].t === 'str') return parts[0];
      return { t: 'interp', parts: parts };
    }
    return program();
  }

  /* ---------- interpreter ---------- */
  function run(code, stdin) {
    var out = '', steps = 0, MAX = 2e7;
    var inLines = (stdin || '').length ? stdin.replace(/\n$/, '').split('\n') : [];
    function tick() { if (++steps > MAX) throw new Timeout(); }
    function write(s) { out += s; if (out.length > 200000) { out = out.slice(0, 200000) + '\n...(too much output, stopped)'; throw new ExitSig(); } }
    var curLine = 0;
    function rtErr(msg) { throw new Throw(new ErrRec(msg), curLine); }

    function Scope(parent) { this.vars = new Map(); this.parent = parent; }
    var global = new Scope(null);
    var funcs = Object.create(null);
    function setGlobal(n, v) { global.vars.set(n, { v: v }); }
    setGlobal('true', true); setGlobal('false', false); setGlobal('null', null); setGlobal('pi', Math.PI);
    setGlobal('psversiontable', (function () { var h = new PSHash(true); h.set('PSVersion', '7.4.0'); h.set('PSEdition', 'Core'); h.set('OS', 'Learning PowerShell'); return h; })());
    setGlobal('home', '/home/player'); setGlobal('pwd', '/home/player'); setGlobal('host', null); setGlobal('ofs', ' ');
    var ENV = new PSHash(); ENV.set('USERNAME', 'player'); ENV.set('USER', 'player'); ENV.set('HOME', '/home/player'); ENV.set('PATH', '/usr/bin:/bin'); ENV.set('COMPUTERNAME', 'NUGGET-PC');
    function lookup(scope, name, sc) {
      if (sc === 'env') return { v: ENV.get(name) };
      if (sc === 'global' || sc === 'script') return global.vars.get(name) || null;
      for (var s = scope; s; s = s.parent) { var c = s.vars.get(name); if (c) return c; }
      return null;
    }
    var READONLY = { 'true': 1, 'false': 1, 'null': 1 };
    function setVar(scope, name, v, sc) {
      if (READONLY[name]) rtErr('Cannot overwrite variable ' + name + ' because it is read-only or constant.');
      if (sc === 'env') { ENV.set(name, toStr(v)); return; }
      var target = sc === 'global' || sc === 'script' ? global : scope;
      var c = target.vars.get(name);
      if (c) { c.v = c.type ? convert(v, c.type) : v; return; }
      // a typed variable from a parent scope keeps its type only in that scope (like PowerShell), so make a local
      target.vars.set(name, { v: v });
    }
    function getVar(scope, node) {
      var c = lookup(scope, node.name, node.scope);
      if (!c) return null;
      return c.v;
    }

    // ----- type conversion -----
    var TYPE_ALIASES = { 'int': 'int', 'int32': 'int', 'system.int32': 'int', 'long': 'int', 'int64': 'int', 'system.int64': 'int', 'byte': 'int', 'short': 'int', 'uint32': 'int', 'double': 'double', 'float': 'double', 'single': 'double', 'decimal': 'double', 'system.double': 'double', 'string': 'string', 'system.string': 'string', 'bool': 'bool', 'boolean': 'bool', 'system.boolean': 'bool', 'char': 'char', 'array': 'array', 'object[]': 'array', 'int[]': 'int[]', 'string[]': 'string[]', 'double[]': 'double[]', 'char[]': 'char[]', 'hashtable': 'hashtable', 'pscustomobject': 'pscustomobject', 'datetime': 'datetime', 'math': 'math', 'system.math': 'math', 'object': 'object', 'psobject': 'object', 'void': 'void', 'switch': 'bool', 'regex': 'regex', 'console': 'console', 'system.console': 'console', 'system.collections.arraylist': 'arraylist', 'collections.arraylist': 'arraylist', 'arraylist': 'arraylist' };
    function normType(t) { t = t.toLowerCase().replace(/\s+/g, ''); if (/^(system\.)?collections\.generic\.list\[.*\]$/.test(t) || /^list\[.*\]$/.test(t)) return 'list'; return TYPE_ALIASES[t] || t; }
    function convert(v, type) {
      var t = normType(type);
      switch (t) {
        case 'int': {
          if (typeof v === 'string') { var s = v.trim(); if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) && !/^0x[0-9a-f]+$/i.test(s)) rtErr('Cannot convert value "' + v + '" to type "System.Int32". Error: "The input string \'' + v + '\' was not in a correct format."'); }
          if (Array.isArray(v)) { if (v.length === 1) return convert(v[0], type); rtErr('Cannot convert the "' + toStr(v) + '" value of type "System.Object[]" to type "System.Int32".'); }
          if (v === null) return 0;
          return bankRound(toNum(v), 0);
        }
        case 'double': if (typeof v === 'string' && v.trim() !== '' && isNaN(+v.trim())) rtErr('Cannot convert value "' + v + '" to type "System.Double". Error: "The input string \'' + v + '\' was not in a correct format."'); return v === null ? 0 : toNum(v);
        case 'string': return v === null ? '' : Array.isArray(v) ? v.map(toStr).join(' ') : toStr(v);
        case 'bool': return truthy(v);
        case 'char': if (typeof v === 'number') return String.fromCharCode(v); if (typeof v === 'string' && v.length === 1) return v; rtErr('Cannot convert value "' + toStr(v) + '" to type "System.Char". Error: "String must be exactly one character long."'); break;
        case 'array': case 'object[]': return asArray(v).slice();
        case 'int[]': return unroll(v).map(function (x) { return convert(x, 'int'); });
        case 'double[]': return unroll(v).map(function (x) { return convert(x, 'double'); });
        case 'string[]': return unroll(v).map(function (x) { return convert(x, 'string'); });
        case 'char[]': return typeof v === 'string' ? v.split('') : unroll(v);
        case 'hashtable': if (v instanceof PSHash) return v; break;
        case 'pscustomobject': if (v instanceof PSHash) { var o = new PSObj(); v.entries().forEach(function (e) { o.h.set(e[0], e[1]); }); return o; } return v;
        case 'object': return v;
        case 'void': return undefined;
        case 'datetime': { var d = new Date(toStr(v)); if (isNaN(d)) rtErr('Cannot convert value "' + toStr(v) + '" to type "System.DateTime".'); return new PSDate(d); }
        case 'arraylist': case 'list': { var l = new PSList(t === 'arraylist' ? 'arraylist' : 'list'); l.a = unroll(v).slice(); return l; }
        case 'regex': return toStr(v);
        case 'ordered': if (v instanceof PSHash) { v.ordered = true; return v; } break;
      }
      rtErr('Unable to find type [' + type + '].');
    }
    function isType(v, type) {
      var t = normType(type);
      switch (t) {
        case 'int': return typeof v === 'number' && Number.isInteger(v);
        case 'double': return typeof v === 'number';
        case 'string': return typeof v === 'string';
        case 'bool': return typeof v === 'boolean';
        case 'array': return Array.isArray(v);
        case 'hashtable': return v instanceof PSHash;
        case 'pscustomobject': return v instanceof PSObj;
        case 'object': return v !== null;
        case 'datetime': return v instanceof PSDate;
        case 'arraylist': case 'list': return v instanceof PSList;
      }
      return false;
    }

    // ----- comparison -----
    function eqVal(a, b, cs) {
      if (a === null || a === undefined) return b === null || b === undefined;
      if (b === null || b === undefined) return false;
      if (typeof a === 'number') { if (typeof b === 'boolean') return a === (b ? 1 : 0); var bn = typeof b === 'number' ? b : toNum(b, false); return a === bn; }
      if (typeof a === 'boolean') return a === truthy(b);
      if (typeof a === 'string') { var bs = toStr(b); return cs ? a === bs : a.toLowerCase() === bs.toLowerCase(); }
      return a === b;
    }
    function cmpVal(a, b, cs) {
      if (typeof a === 'number') { var bn = typeof b === 'number' ? b : toNum(b, false); return a < bn ? -1 : a > bn ? 1 : 0; }
      if (a instanceof PSDate && b instanceof PSDate) return a.d - b.d;
      if (a === null || a === undefined) return b === null || b === undefined ? 0 : -1;
      var x = toStr(a), y = toStr(b);
      if (!cs) { x = x.toLowerCase(); y = y.toLowerCase(); }
      return x < y ? -1 : x > y ? 1 : 0;
    }
    function wildcardRe(p, cs) {
      var r = '^' + p.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$';
      return new RegExp(r, cs ? 's' : 'is');
    }
    function regexOf(p, cs) {
      try { return new RegExp(toStr(p).replace(/\(\?<(\w+)>/g, '(?<$1>'), cs ? '' : 'i'); }
      catch (e) { rtErr('The regular expression pattern ' + toStr(p) + ' is not valid.'); }
    }
    function setMatches(scope, m) {
      var h = new PSHash();
      for (var i = 0; i < m.length; i++) if (m[i] !== undefined) h.set(i, m[i]);
      if (m.groups) Object.keys(m.groups).forEach(function (k) { if (m.groups[k] !== undefined) h.set(k, m.groups[k]); });
      setVar(scope, 'matches', h);
    }
    function compare(op, a, b, cs, scope) {
      if (Array.isArray(a) && !/^(contains|notcontains|join|split|is|isnot|as|in|notin)$/.test(op)) {
        if (op === 'replace') return a.map(function (x) { return compare(op, x, b, cs, scope); });
        return a.filter(function (x) { return truthy(compare(op, x, b, cs, scope)) && (op !== 'match' && op !== 'notmatch' || true); }).map(function (x) { return x; });
      }
      switch (op) {
        case 'eq': return eqVal(a, b, cs);
        case 'ne': return !eqVal(a, b, cs);
        case 'gt': return cmpVal(a, b, cs) > 0;
        case 'ge': return cmpVal(a, b, cs) >= 0;
        case 'lt': return cmpVal(a, b, cs) < 0;
        case 'le': return cmpVal(a, b, cs) <= 0;
        case 'like': return wildcardRe(toStr(b), cs).test(toStr(a));
        case 'notlike': return !wildcardRe(toStr(b), cs).test(toStr(a));
        case 'match': { var m = regexOf(b, cs).exec(toStr(a)); if (m) setMatches(scope, m); return !!m; }
        case 'notmatch': { var m2 = regexOf(b, cs).exec(toStr(a)); if (m2) setMatches(scope, m2); return !m2; }
        case 'contains': return asArray(a).some(function (x) { return eqVal(x, b, cs); });
        case 'notcontains': return !asArray(a).some(function (x) { return eqVal(x, b, cs); });
        case 'in': return asArray(b).some(function (x) { return eqVal(x, a, cs); });
        case 'notin': return !asArray(b).some(function (x) { return eqVal(x, a, cs); });
        case 'replace': {
          var pr = asArray(b), pat = pr[0], rep = pr.length > 1 ? toStr(pr[1]) : '';
          if (pat instanceof SB) rtErr('-replace with a scriptblock isn\'t supported in this learning version');
          var re = regexOf(pat, cs); re = new RegExp(re.source, re.flags + 'g');
          return toStr(a).replace(re, rep.replace(/\$\{(\w+)\}/g, '$<$1>'));
        }
        case 'split': {
          var sp = asArray(b), sep = sp[0], max = sp.length > 1 ? toNum(sp[1]) : 0;
          var res = [];
          unroll(a).forEach(function (s) {
            var parts = toStr(s).split(new RegExp(regexOf(sep, cs).source, cs ? '' : 'i'));
            if (max > 0 && parts.length > max) { var head = parts.slice(0, max - 1); var re2 = new RegExp(regexOf(sep, cs).source, (cs ? '' : 'i') + 'g'); var str = toStr(s), cnt = 0, lastI = 0, mm; while (cnt < max - 1 && (mm = re2.exec(str))) { lastI = mm.index + mm[0].length; cnt++; if (!mm[0]) re2.lastIndex++; } head.push(str.slice(lastI)); parts = head; }
            Array.prototype.push.apply(res, parts);
          });
          return res;
        }
        case 'join': return unroll(a).map(toStr).join(toStr(b));
        case 'is': return isType(a, b.name || toStr(b));
        case 'isnot': return !isType(a, b.name || toStr(b));
        case 'as': try { return convert(a, b.name || toStr(b)); } catch (e) { return null; }
        case 'band': return toNum(a) & toNum(b);
        case 'bor': return toNum(a) | toNum(b);
        case 'bxor': return toNum(a) ^ toNum(b);
        case 'shl': return toNum(a) << toNum(b);
        case 'shr': return toNum(a) >> toNum(b);
      }
    }
    function arith(op, a, b) {
      if (op === '+') {
        if (Array.isArray(a)) return a.concat(Array.isArray(b) ? b : [b]);
        if (a instanceof PSHash) { if (!(b instanceof PSHash)) rtErr('A hash table can only be added to another hash table.'); var h = new PSHash(a.ordered); a.entries().forEach(function (e) { h.set(e[0], e[1]); }); b.entries().forEach(function (e) { if (h.has(e[0])) rtErr('Item has already been added. Key in dictionary: \'' + e[0] + '\''); h.set(e[0], e[1]); }); return h; }
        if (typeof a === 'string') return a + toStr(b);
        if (a === null) return b;
        if (a instanceof PSDate) rtErr('Use .AddDays() to add time to a date.');
        return toNum(a) + toNumArith(b);
      }
      if (op === '*') {
        if (typeof a === 'string') { var k = toNum(b); if (k < 0) rtErr('Cannot repeat a string a negative number of times.'); return a.repeat(Math.trunc(k)); }
        if (Array.isArray(a)) { var r = []; for (var i = 0; i < toNum(b); i++) r = r.concat(a); return r; }
        return toNum(a) * toNumArith(b);
      }
      if (Array.isArray(a)) rtErr('Method invocation failed because [System.Object[]] does not contain a method named \'op_' + { '-': 'Subtraction', '/': 'Division', '%': 'Modulus' }[op] + '\'.');
      if (op === '-' && a instanceof PSDate && b instanceof PSDate) { var ts = new PSObj(); var ms = a.d - b.d; ts.h.set('Days', Math.trunc(ms / 864e5)); ts.h.set('TotalDays', ms / 864e5); ts.h.set('TotalHours', ms / 36e5); ts.h.set('TotalMinutes', ms / 6e4); ts.h.set('TotalSeconds', ms / 1e3); return ts; }
      var x = toNum(a), y = toNumArith(b);
      switch (op) {
        case '-': return x - y;
        case '/': if (y === 0) rtErr('Attempted to divide by zero.'); return x / y;
        case '%': if (y === 0) rtErr('Attempted to divide by zero.'); return x % y;
      }
    }
    function toNumArith(b) {
      if (typeof b === 'string') { var s = b.trim(); if (s !== '' && isNaN(+s) && !/^0x/i.test(s)) rtErr('Cannot convert value "' + b + '" to type "System.Int32". Error: "The input string \'' + b + '\' was not in a correct format."'); }
      if (Array.isArray(b)) rtErr('Cannot convert the "System.Object[]" value of type "System.Object[]" to type "System.Int32".');
      return toNum(b);
    }

    // ----- members and methods -----
    function getMember(obj, name) {
      var ln = name.toLowerCase();
      if (obj === null || obj === undefined) return null;
      if (obj instanceof PSHash) {
        if (obj.has(name)) return obj.get(name);
        if (ln === 'count') return obj.m.size;
        if (ln === 'keys') return obj.entries().map(function (e) { return e[0]; });
        if (ln === 'values') return obj.entries().map(function (e) { return e[1]; });
        return null;
      }
      if (obj instanceof PSObj) { if (obj.h.has(name)) return obj.h.get(name); return null; }
      if (typeof obj === 'string') { if (ln === 'length') return obj.length; return null; }
      if (Array.isArray(obj)) {
        if (ln === 'count' || ln === 'length') return obj.length;
        // member enumeration
        var vals = []; obj.forEach(function (x) { var v = getMember(x, name); if (v !== null && v !== undefined) { if (Array.isArray(v)) vals = vals.concat(v); else vals.push(v); } });
        return vals.length === 1 ? vals[0] : vals.length ? vals : null;
      }
      if (obj instanceof PSList) { if (ln === 'count') return obj.a.length; return getMember(obj.a, name); }
      if (obj && obj.isEntry) { if (ln === 'key' || ln === 'name') return obj.Key; if (ln === 'value') return obj.Value; }
      if (obj instanceof PSDate) {
        var d = obj.d;
        switch (ln) { case 'year': return d.getFullYear(); case 'month': return d.getMonth() + 1; case 'day': return d.getDate(); case 'hour': return d.getHours(); case 'minute': return d.getMinutes(); case 'second': return d.getSeconds(); case 'dayofweek': return DAYS[d.getDay()]; case 'dayofyear': return Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5); case 'date': return new PSDate(new Date(d.getFullYear(), d.getMonth(), d.getDate())); }
        return null;
      }
      if (typeof obj === 'number' || typeof obj === 'boolean') return null;
      if (obj instanceof ErrRec) { if (ln === 'exception') { var ex = new PSObj(); ex.h.set('Message', obj.msg); return ex; } if (ln === 'message') return obj.msg; return null; }
      return null;
    }
    function setMember(obj, name, v) {
      if (obj instanceof PSHash) { obj.set(name, v); return; }
      if (obj instanceof PSObj) { if (!obj.h.has(name)) rtErr('The property \'' + name + '\' cannot be found on this object. Verify that the property exists and can be set.'); obj.h.set(name, v); return; }
      if (obj === null) rtErr('The property \'' + name + '\' cannot be found on this object. Verify that the property exists and can be set.');
      rtErr('\'' + name + '\' is a ReadOnly property.');
    }
    function callMethod(obj, name, args, scope) {
      var ln = name.toLowerCase();
      if (obj === null || obj === undefined) rtErr('You cannot call a method on a null-valued expression.');
      var a0 = args[0], a1 = args[1];
      if (ln === 'tostring' && !(obj instanceof PSList)) { if (args.length && (typeof obj === 'number' || obj instanceof PSDate)) return netFormat(obj, toStr(a0)); return toStr(obj); }
      if (ln === 'gettype') { var t = new PSObj(); t.h.set('Name', typeName(obj).replace(/^.*\./, '')); t.h.set('FullName', typeName(obj)); return t; }
      if (ln === 'equals') return eqVal(obj, a0, true);
      if (typeof obj === 'string') {
        var s = obj;
        switch (ln) {
          case 'toupper': case 'toupperinvariant': return s.toUpperCase();
          case 'tolower': case 'tolowerinvariant': return s.toLowerCase();
          case 'trim': return args.length ? trimChars(s, toStr(a0), true, true) : s.trim();
          case 'trimstart': return args.length ? trimChars(s, toStr(a0), true, false) : s.replace(/^\s+/, '');
          case 'trimend': return args.length ? trimChars(s, toStr(a0), false, true) : s.replace(/\s+$/, '');
          case 'substring': { var st = toNum(a0), len = args.length > 1 ? toNum(a1) : s.length - st; if (st < 0 || st > s.length || len < 0 || st + len > s.length) rtErr('Exception calling "Substring" with "' + args.length + '" argument(s): "' + (st > s.length ? 'startIndex cannot be larger than length of string.' : 'Index and length must refer to a location within the string.') + '"'); return s.substr(st, len); }
          case 'replace': return s.split(toStr(a0)).join(toStr(a1));
          case 'split': { if (!args.length) return s.split(/\s/); var seps = asArray(a0).map(toStr); if (seps.length === 1 && seps[0].length > 1 && typeof a0 === 'string') seps = seps[0].split(''); var re = new RegExp(seps.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|')); var parts = s.split(re); if (args.length > 1 && /removeemptyentries/i.test(toStr(a1))) parts = parts.filter(function (p) { return p !== ''; }); return parts; }
          case 'contains': return s.indexOf(toStr(a0)) >= 0;
          case 'startswith': return s.startsWith(toStr(a0));
          case 'endswith': return s.endsWith(toStr(a0));
          case 'indexof': return s.indexOf(toStr(a0), args.length > 1 ? toNum(a1) : 0);
          case 'lastindexof': return s.lastIndexOf(toStr(a0));
          case 'padleft': return s.padStart(toNum(a0), args.length > 1 ? toStr(a1) : ' ');
          case 'padright': return s.padEnd(toNum(a0), args.length > 1 ? toStr(a1) : ' ');
          case 'insert': return s.slice(0, toNum(a0)) + toStr(a1) + s.slice(toNum(a0));
          case 'remove': return s.slice(0, toNum(a0)) + (args.length > 1 ? s.slice(toNum(a0) + toNum(a1)) : '');
          case 'tochararray': return s.split('');
          case 'compareto': return cmpVal(s, a0, true);
          case 'chars': return s[toNum(a0)];
          case 'normalize': return s;
        }
      }
      if (typeof obj === 'number') { if (ln === 'compareto') return cmpVal(obj, a0); }
      if (Array.isArray(obj)) {
        switch (ln) {
          case 'contains': return obj.some(function (x) { return eqVal(x, a0, true); });
          case 'indexof': { for (var i = 0; i < obj.length; i++) if (eqVal(obj[i], a0, true)) return i; return -1; }
          case 'where': { var sb = a0; return obj.filter(function (x) { return truthy(runSBItem(sb, x, scope)); }); }
          case 'foreach': { var sb2 = a0; var res = []; obj.forEach(function (x) { if (sb2 instanceof SB) res = res.concat(unroll(collectSB(sb2, x, scope))); else res.push(getMember(x, toStr(sb2))); }); return res; }
          case 'add': case 'remove': case 'insert': case 'removeat': case 'clear': rtErr('Exception calling "' + name + '" with "' + args.length + '" argument(s): "Collection was of a fixed size." (use $list += $item, or a [System.Collections.Generic.List[object]])');
          case 'clone': return obj.slice();
        }
      }
      if (obj instanceof PSList) {
        var A = obj.a;
        switch (ln) {
          case 'add': A.push(a0); return obj.kind === 'arraylist' ? A.length - 1 : undefined;
          case 'addrange': unroll(a0).forEach(function (x) { A.push(x); }); return undefined;
          case 'remove': { for (var j = 0; j < A.length; j++) if (eqVal(A[j], a0, true)) { A.splice(j, 1); return obj.kind === 'list' ? true : undefined; } return obj.kind === 'list' ? false : undefined; }
          case 'removeat': A.splice(toNum(a0), 1); return undefined;
          case 'insert': A.splice(toNum(a0), 0, a1); return undefined;
          case 'contains': return A.some(function (x) { return eqVal(x, a0, true); });
          case 'indexof': { for (var k = 0; k < A.length; k++) if (eqVal(A[k], a0, true)) return k; return -1; }
          case 'clear': A.length = 0; return undefined;
          case 'sort': A.sort(function (x, y) { return cmpVal(x, y); }); return undefined;
          case 'reverse': A.reverse(); return undefined;
          case 'toarray': return A.slice();
          case 'where': return A.filter(function (x) { return truthy(runSBItem(a0, x, scope)); });
          case 'foreach': { var r2 = []; A.forEach(function (x) { r2 = r2.concat(unroll(collectSB(a0, x, scope))); }); return r2; }
        }
      }
      if (obj instanceof PSHash) {
        switch (ln) {
          case 'add': if (obj.has(a0)) rtErr('Exception calling "Add" with "2" argument(s): "Item has already been added. Key in dictionary: \'' + toStr(a0) + '\'"'); obj.set(a0, a1); return undefined;
          case 'remove': obj.del(a0); return undefined;
          case 'containskey': return obj.has(a0);
          case 'containsvalue': return obj.entries().some(function (e) { return eqVal(e[1], a0, true); });
          case 'clear': obj.m.clear(); return undefined;
          case 'getenumerator': return obj.entries().map(function (e) { return { isEntry: true, Key: e[0], Value: e[1] }; });
          case 'clone': { var h = new PSHash(obj.ordered); obj.entries().forEach(function (e) { h.set(e[0], e[1]); }); return h; }
        }
      }
      if (obj instanceof PSDate) {
        var d = obj.d;
        switch (ln) {
          case 'adddays': return new PSDate(new Date(d.getTime() + toNum(a0) * 864e5));
          case 'addhours': return new PSDate(new Date(d.getTime() + toNum(a0) * 36e5));
          case 'addminutes': return new PSDate(new Date(d.getTime() + toNum(a0) * 6e4));
          case 'addyears': { var nd = new Date(d); nd.setFullYear(nd.getFullYear() + toNum(a0)); return new PSDate(nd); }
          case 'addmonths': { var nm = new Date(d); nm.setMonth(nm.getMonth() + toNum(a0)); return new PSDate(nm); }
          case 'toshortdatestring': return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear();
        }
      }
      if (obj instanceof SB) { if (ln === 'invoke') return collectSBArgs(obj, args, scope); }
      rtErr('Method invocation failed because [' + typeName(obj) + '] does not contain a method named \'' + name + '\'.');
    }
    function trimChars(s, chars, start, end) { var a = 0, b = s.length; if (start) while (a < b && chars.indexOf(s[a]) >= 0) a++; if (end) while (b > a && chars.indexOf(s[b - 1]) >= 0) b--; return s.slice(a, b); }
    function staticCall(type, name, args) {
      var t = normType(type), ln = name.toLowerCase(), a0 = args[0], a1 = args[1];
      if (t === 'math') {
        switch (ln) {
          case 'round': return bankRound(toNum(a0), args.length > 1 ? toNum(a1) : 0);
          case 'sqrt': return Math.sqrt(toNum(a0));
          case 'pow': return Math.pow(toNum(a0), toNum(a1));
          case 'abs': return Math.abs(toNum(a0));
          case 'floor': return Math.floor(toNum(a0));
          case 'ceiling': return Math.ceil(toNum(a0));
          case 'truncate': return Math.trunc(toNum(a0));
          case 'max': return Math.max(toNum(a0), toNum(a1));
          case 'min': return Math.min(toNum(a0), toNum(a1));
          case 'sin': return Math.sin(toNum(a0)); case 'cos': return Math.cos(toNum(a0)); case 'tan': return Math.tan(toNum(a0));
          case 'log': return args.length > 1 ? Math.log(toNum(a0)) / Math.log(toNum(a1)) : Math.log(toNum(a0));
          case 'log10': return Math.log10(toNum(a0));
          case 'exp': return Math.exp(toNum(a0));
          case 'sign': return Math.sign(toNum(a0));
        }
      }
      if (t === 'string') {
        switch (ln) {
          case 'join': return (args.length > 2 ? args.slice(1) : unroll(a1)).map(toStr).join(toStr(a0));
          case 'isnullorempty': return a0 === null || toStr(a0) === '';
          case 'isnullorwhitespace': return a0 === null || toStr(a0).trim() === '';
          case 'concat': return args.map(toStr).join('');
          case 'format': return formatOp(toStr(a0), args.length === 2 ? unroll(a1) : args.slice(1));
          case 'new': return toStr(a0).repeat(toNum(a1));
        }
      }
      if (t === 'int' || t === 'double') { if (ln === 'parse') return convert(a0, t); if (ln === 'tryparse') return !isNaN(+toStr(a0)); }
      if (t === 'char') { if (ln === 'isdigit') return /^\d$/.test(toStr(a0)); if (ln === 'isletter') return /^\p{L}$/u.test(toStr(a0)); if (ln === 'isupper') return /^\p{Lu}$/u.test(toStr(a0)); if (ln === 'islower') return /^\p{Ll}$/u.test(toStr(a0)); if (ln === 'iswhitespace') return /^\s$/.test(toStr(a0)); }
      if (t === 'console') { if (ln === 'writeline') { flushTable(); write(args.map(toStr).join('') + '\n'); return undefined; } if (ln === 'write') { flushTable(); write(args.map(toStr).join('')); return undefined; } if (ln === 'readline') return inLines.length ? inLines.shift() : null; if (ln === 'clear') return undefined; }
      if (t === 'array') { if (ln === 'reverse') { if (Array.isArray(a0)) a0.reverse(); return undefined; } if (ln === 'indexof') { var arr = asArray(a0); for (var i = 0; i < arr.length; i++) if (eqVal(arr[i], a1, true)) return i; return -1; } if (ln === 'sort') { if (Array.isArray(a0)) a0.sort(function (x, y) { return cmpVal(x, y); }); return undefined; } }
      if (t === 'datetime') { if (ln === 'now') return new PSDate(new Date()); if (ln === 'today') { var d = new Date(); return new PSDate(new Date(d.getFullYear(), d.getMonth(), d.getDate())); } if (ln === 'parse') return convert(a0, 'datetime'); if (ln === 'daysinmonth') return new Date(toNum(a0), toNum(a1), 0).getDate(); if (ln === 'isleapyear') { var y = toNum(a0); return y % 4 === 0 && y % 100 !== 0 || y % 400 === 0; } }
      if (t === 'regex') { if (ln === 'escape') return toStr(a0).replace(/[.*+?^${}()|[\]\\#\s]/g, '\\$&'); if (ln === 'matches') { var re = new RegExp(toStr(a1), 'g'), res = [], m; var str = toStr(a0); while ((m = re.exec(str))) { var o = new PSObj(); o.h.set('Value', m[0]); o.h.set('Index', m.index); res.push(o); if (!m[0]) re.lastIndex++; } return res; } if (ln === 'ismatch') return new RegExp(toStr(a1)).test(toStr(a0)); if (ln === 'replace') return toStr(a0).replace(new RegExp(toStr(a1), 'g'), toStr(args[2])); }
      if ((t === 'list' || t === 'arraylist') && ln === 'new') { var l = new PSList(t); if (args.length && typeof a0 !== 'number') l.a = unroll(a0).slice(); return l; }
      if (t === 'hashtable' && ln === 'new') return new PSHash();
      if (ln === 'new') rtErr('Cannot find a constructor for type [' + type + '] in this learning version.');
      rtErr('Method invocation failed because [' + type + '] does not contain a method named \'' + name + '\'.');
    }
    function staticMember(type, name) {
      var t = normType(type), ln = name.toLowerCase();
      if (t === 'math') { if (ln === 'pi') return Math.PI; if (ln === 'e') return Math.E; }
      if (t === 'int') { if (ln === 'maxvalue') return 2147483647; if (ln === 'minvalue') return -2147483648; }
      if (t === 'double') { if (ln === 'maxvalue') return Number.MAX_VALUE; }
      if (t === 'datetime') { if (ln === 'now') return new PSDate(new Date()); if (ln === 'today') { var d = new Date(); return new PSDate(new Date(d.getFullYear(), d.getMonth(), d.getDate())); } }
      if (t === 'string' && ln === 'empty') return '';
      if (t === 'environment' && ln === 'newline') return '\n';
      if (/environment/.test(t) && ln === 'newline') return '\n';
      rtErr('The property \'' + name + '\' cannot be found on type [' + type + '].');
    }

    // ----- output formatting -----
    var table = null; // { keys, rows }
    function flushTable() {
      if (!table) return;
      var keys = table.keys, rows = table.rows;
      if (table.list || keys.length > 4) {
        var w = Math.max.apply(null, keys.map(function (k) { return k.length; }));
        write('\n');
        rows.forEach(function (r) { keys.forEach(function (k, i) { write(k.padEnd(w) + ' : ' + fmtCell(r[i]) + '\n'); }); write('\n'); });
      } else {
        var cells = rows.map(function (r) { return r.map(fmtCell); });
        var right = keys.map(function (k, i) { return rows.length && rows.every(function (r) { return typeof r[i] === 'number' || r[i] === null; }); });
        var widths = keys.map(function (k, i) { return Math.max(k.length, Math.max.apply(null, cells.map(function (c) { return c[i].length; }).concat([0]))); });
        var line = function (vals, dash) { return vals.map(function (v, i) { var last = i === vals.length - 1; if (right[i]) return v.padStart(widths[i]); return last && !dash ? v : v.padEnd(widths[i]); }).join(' ').replace(/\s+$/, ''); };
        write('\n' + line(keys, true) + '\n' + line(keys.map(function (k, i) { return '-'.repeat(right[i] ? widths[i] : k.length).padEnd(right[i] ? 0 : 0); }), true) + '\n');
        cells.forEach(function (c) { write(line(c) + '\n'); });
        write('\n');
      }
      table = null;
    }
    function fmtCell(v) { if (Array.isArray(v)) return '{' + v.map(toStr).join(', ') + '}'; return toStr(v); }
    function emitHost(v, forceList) {
      tick();
      if (v === undefined || v === null) return;
      if (v instanceof PSObj) {
        var keys = v.h.entries().map(function (e) { return e[0]; });
        var sig = keys.join('\u0001');
        if (!table || table.sig !== sig || !!table.list !== !!forceList) { flushTable(); table = { sig: sig, keys: keys, rows: [], list: forceList }; }
        table.rows.push(v.h.entries().map(function (e) { return e[1]; }));
        return;
      }
      if (v && v.isEntry || v instanceof PSHash) {
        var entries = v instanceof PSHash ? v.entries() : [[v.Key, v.Value]];
        var sig2 = '\u0002hash';
        if (!table || table.sig !== sig2) { flushTable(); table = { sig: sig2, keys: ['Name', 'Value'], rows: [], hash: true }; }
        entries.forEach(function (e) { table.rows.push([toStr(e[0]), e[1]]); });
        return;
      }
      flushTable();
      if (Array.isArray(v)) { v.forEach(function (x) { emitHost(x); }); return; }
      if (v instanceof PSList) { v.a.forEach(function (x) { emitHost(x); }); return; }
      if (v instanceof PSDate) { var d = v.d; write('\n' + DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() + ' ' + (d.getHours() % 12 || 12) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + ' ' + (d.getHours() < 12 ? 'AM' : 'PM') + '\n\n'); return; }
      if (v instanceof ErrRec) { write(v.msg + '\n'); return; }
      write(toStr(v) + '\n');
    }
    // hashtable tables use a fixed Name column like PowerShell
    var origFlush = flushTable;
    flushTable = function () {
      if (table && table.hash) {
        var rows = table.rows, w = Math.max(4, Math.max.apply(null, rows.map(function (r) { return r[0].length; }))) + 1;
        if (w < 31) w = 31;
        write('\n' + 'Name'.padEnd(w) + 'Value\n' + '----'.padEnd(w) + '-----\n');
        rows.forEach(function (r) { write(r[0].padEnd(w) + fmtCell(r[1]) + '\n'); });
        write('\n');
        table = null; return;
      }
      origFlush();
    };

    // ----- evaluation -----
    function ev(node, scope) {
      tick();
      switch (node.t) {
        case 'num': return node.v;
        case 'str': return node.v;
        case 'interp': return node.parts.map(function (p) { if (p.t === 'str') return p.v; if (p.t === 'subexpr') { var r = collect(p.body, scope); return toStr(r.length === 1 ? r[0] : r); } var v = getVar(scope, p); return Array.isArray(v) ? v.map(toStr).join(toStr(getVar(scope, { name: 'ofs' }) || ' ')) : toStr(v); }).join('');
        case 'var': { curLine = node.line || curLine; if (node.name === 'input' ) { var c0 = lookup(scope, 'input'); return c0 ? c0.v : []; } return getVar(scope, node); }
        case 'subexpr': { var r = collect(node.body, scope); return r.length === 0 ? null : r.length === 1 ? r[0] : r; }
        case 'arrexpr': return collect(node.body, scope);
        case 'paren': { var pr = collectStmt(node.e, scope); if (node.e.t === 'assign' || node.e.t === 'incdec') return pr.length ? (pr.length === 1 ? pr[0] : pr) : lastAssigned; return pr.length === 0 ? null : pr.length === 1 ? pr[0] : pr; }
        case 'stmtval': { var sv = collectStmt(node.s, scope); return sv.length === 0 ? null : sv.length === 1 ? sv[0] : sv; }
        case 'array': return node.items.map(function (it) { return ev(it, scope); });
        case 'hash': { var h = new PSHash(node.ordered); node.entries.forEach(function (e) { var k = ev(e.k, scope); var vv = collectStmt(e.v, scope); h.set(k, vv.length === 1 ? vv[0] : vv.length === 0 ? null : vv); }); return h; }
        case 'pscustom': { var hh = ev(node.h, scope), o = new PSObj(); hh.entries().forEach(function (e) { o.h.set(e[0], e[1]); }); return o; }
        case 'sb': return new SB(node, node.src, node.params);
        case 'typelit': return new TypeLit(node.name);
        case 'type': return new TypeLit(node.name);
        case 'range': {
          var a = ev(node.a, scope), b = ev(node.b, scope);
          if (typeof a === 'string' && a.length === 1 && !/\d/.test(a) && typeof b === 'string' && b.length === 1) { var ca = a.charCodeAt(0), cb = b.charCodeAt(0), rs = []; for (var c = ca; ca <= cb ? c <= cb : c >= cb; c += ca <= cb ? 1 : -1) rs.push(String.fromCharCode(c)); return rs; }
          var lo = convert(a, 'int'), hi = convert(b, 'int');
          if (Math.abs(hi - lo) > 5e6) rtErr('The range is too big.');
          var res = []; if (lo <= hi) for (var k = lo; k <= hi; k++) res.push(k); else for (var k2 = lo; k2 >= hi; k2--) res.push(k2);
          return res;
        }
        case 'not': return !truthy(ev(node.e, scope));
        case 'neg': { var nv = ev(node.e, scope); return -toNum(nv); }
        case 'unop': { var uv = ev(node.e, scope); if (node.op === 'split') return unroll(uv).reduce(function (acc, s) { return acc.concat(toStr(s).trim().split(/\s+/).filter(Boolean)); }, []); if (node.op === 'join') return unroll(uv).map(toStr).join(''); if (node.op === 'bnot') return ~toNum(uv); break; }
        case 'logic': { var la = truthy(ev(node.a, scope)); if (node.op === 'and') return la && truthy(ev(node.b, scope)); if (node.op === 'or') return la || truthy(ev(node.b, scope)); return la !== truthy(ev(node.b, scope)); }
        case 'cmp': { curLine = node.line || curLine; var ccA = ev(node.a, scope), ccB = ev(node.b, scope); return compare(node.op, ccA, ccB, node.cs, scope); }
        case 'bin': { curLine = node.line || curLine; return arith(node.op, ev(node.a, scope), ev(node.b, scope)); }
        case 'fmt': { curLine = node.line || curLine; return formatOp(toStr(ev(node.a, scope)), unroll(ev(node.b, scope))); }
        case 'cast': { curLine = node.line || curLine; return convert(ev(node.e, scope), node.type); }
        case 'typed': return ev(node.e, scope);
        case 'member': {
          var obj = ev(node.obj, scope), nm = toStr(ev(node.name, scope));
          if (obj instanceof TypeLit) return staticMember(obj.name, nm);
          return getMember(obj, nm);
        }
        case 'call': {
          curLine = node.line || curLine;
          var o2 = ev(node.obj, scope), mn = toStr(ev(node.name, scope));
          var args = node.args.map(function (x) { return ev(x, scope); });
          if (o2 instanceof TypeLit) return staticCall(o2.name, mn, args);
          return callMethod(o2, mn, args, scope);
        }
        case 'scall': { curLine = node.line || curLine; var ty = node.type.t === 'typelit' ? node.type.name : toStr(ev(node.type, scope)); return staticCall(ty, node.name, node.args.map(function (x) { return ev(x, scope); })); }
        case 'smember': { var ty2 = node.type.t === 'typelit' ? node.type.name : toStr(ev(node.type, scope)); return staticMember(ty2, node.name); }
        case 'index': {
          curLine = node.line || curLine;
          var coll = ev(node.obj, scope), ix = ev(node.ix, scope);
          if (coll === null || coll === undefined) rtErr('Cannot index into a null array.');
          var one = function (i) {
            if (coll instanceof PSHash) return coll.get(i);
            if (coll instanceof PSObj) return coll.h.get(i);
            var arr = typeof coll === 'string' ? coll : coll instanceof PSList ? coll.a : Array.isArray(coll) ? coll : [coll];
            var n0 = toNum(i); if (n0 < 0) n0 += arr.length;
            var r1 = arr[n0]; return r1 === undefined ? null : r1;
          };
          if (Array.isArray(ix)) return ix.map(one).filter(function (x) { return x !== null; });
          return one(ix);
        }
        case 'incdec': {
          var cur = ev(node.target, scope), nv2 = toNum(cur) + (node.op === '++' ? 1 : -1);
          assignTo(node.target, nv2, scope);
          return node.quiet ? undefined : node.post ? (cur === null ? 0 : cur) : nv2;
        }
        case 'pipe': { var pv = runPipe(node, scope); return pv.length === 0 ? null : pv.length === 1 ? pv[0] : pv; }
      }
      rtErr('Can\'t run this yet (' + node.t + ')');
    }
    var lastAssigned = null;
    function assignTo(target, v, scope) {
      if (target.t === 'typed') {
        var conv = convert(v, target.type);
        var tn = target.e;
        if (tn.t !== 'var') rtErr('A type can only be given to a plain variable.');
        var sc = tn.scope === 'global' || tn.scope === 'script' ? global : scope;
        sc.vars.set(tn.name, { v: conv, type: target.type });
        return;
      }
      if (target.t === 'var') { setVar(scope, target.name, v, target.scope); return; }
      if (target.t === 'member') { var obj = ev(target.obj, scope); setMember(obj, toStr(ev(target.name, scope)), v); return; }
      if (target.t === 'index') {
        var coll = ev(target.obj, scope), ix = ev(target.ix, scope);
        if (coll instanceof PSHash) { coll.set(ix, v); return; }
        if (coll instanceof PSObj) { coll.h.set(ix, v); return; }
        var arr = Array.isArray(coll) ? coll : coll instanceof PSList ? coll.a : null;
        if (!arr) rtErr(coll === null ? 'Cannot index into a null array.' : 'Unable to index into an object of type ' + typeName(coll) + '.');
        var i = toNum(ix); if (i < 0) i += arr.length;
        if (i >= arr.length || i < 0) rtErr('Index was outside the bounds of the array.');
        arr[i] = v; return;
      }
      rtErr('The assignment expression is not valid. The input to an assignment operator must be an object that is able to accept assignments, such as a variable or a property.');
    }
    // ----- statements -----
    function collect(stmts, scope) { var outv = []; execStmts(stmts, scope, function (v) { outv.push(v); }); return outv; }
    function collectStmt(s, scope) { var outv = []; execStmt(s, scope, function (v) { outv.push(v); }); return outv; }
    function emitAll(v, emit) { if (v === undefined) return; if (Array.isArray(v)) v.forEach(function (x) { emit(x); }); else if (v instanceof PSList) v.a.forEach(function (x) { emit(x); }); else emit(v); }
    function execStmts(stmts, scope, emit) { for (var i = 0; i < stmts.length; i++) execStmt(stmts[i], scope, emit); }
    function loopBody(body, scope, emit, label) {
      try { execStmts(body, scope, emit); return null; }
      catch (e) {
        if (e instanceof BreakSig && (!e.label || e.label === label)) return 'break';
        if (e instanceof ContinueSig && (!e.label || e.label === label)) return 'continue';
        throw e;
      }
    }
    function execStmt(s, scope, emit) {
      tick();
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'pipe': case 'chain': {
          if (s.t === 'chain') { var ok = true; try { emitAll(runPipeOut(s.a, scope), emit); } catch (e) { if (e instanceof Throw) { ok = false; emitError(e); } else throw e; } if ((s.op === '&&') === ok) execStmt(s.b, scope, emit); return; }
          var outs = runPipe(s, scope);
          outs.forEach(function (v) { if (v !== undefined) emit(v); });
          return;
        }
        case 'assign': {
          var rv;
          if (s.rhs.t === 'stmtval') { var cs = collectStmt(s.rhs.s, scope); rv = cs.length === 0 ? null : cs.length === 1 ? cs[0] : cs; }
          else if (s.rhs.t === 'pipe' && s.rhs.els.length === 1 && s.rhs.els[0].t === 'expr') { curLine = s.line || curLine; rv = ev(s.rhs.els[0].e, scope); if (rv === undefined) rv = null; }
          else { var ps = runPipe(s.rhs, scope); rv = ps.length === 0 ? null : ps.length === 1 ? ps[0] : ps; }
          if (s.targets.length > 1) {
            var vals = unroll(rv);
            s.targets.forEach(function (tg, i) { assignTo(tg, i === s.targets.length - 1 ? (vals.length - i > 1 ? vals.slice(i) : vals[i] === undefined ? null : vals[i]) : vals[i] === undefined ? null : vals[i], scope); });
            return;
          }
          var tgt = s.targets[0];
          if (s.op !== '=') {
            var cur = ev(tgt.t === 'typed' ? tgt.e : tgt, scope);
            if (s.op === '??=') { if (cur !== null) return; }
            else rv = arith(s.op[0], cur, rv);
          }
          lastAssigned = rv;
          assignTo(tgt, rv, scope);
          return;
        }
        case 'incdec': ev(s, scope); return;
        case 'if': {
          for (var i = 0; i < s.clauses.length; i++) { var cv = runPipe(s.clauses[i].cond, scope); if (truthy(cv.length === 1 ? cv[0] : cv)) { execStmts(s.clauses[i].body, scope, emit); return; } }
          if (s.els) execStmts(s.els, scope, emit);
          return;
        }
        case 'while': {
          for (;;) { tick(); var wv = runPipe(s.cond, scope); if (!truthy(wv.length === 1 ? wv[0] : wv)) break; var r = loopBody(s.body, scope, emit, s.label); if (r === 'break') break; }
          return;
        }
        case 'do': {
          for (;;) { tick(); var r2 = loopBody(s.body, scope, emit, s.label); if (r2 === 'break') break; var dv = runPipe(s.cond, scope); var t = truthy(dv.length === 1 ? dv[0] : dv); if (s.until ? t : !t) break; }
          return;
        }
        case 'for': {
          if (s.init) execStmt(s.init, scope, function () {});
          for (;;) {
            tick();
            if (s.cond) { var fv = runPipe(s.cond, scope); if (!truthy(fv.length === 1 ? fv[0] : fv)) break; }
            var r3 = loopBody(s.body, scope, emit, s.label); if (r3 === 'break') break;
            if (s.step) execStmt(s.step, scope, function () {});
          }
          return;
        }
        case 'foreach': {
          var items = runPipe(s.coll, scope);
          for (var j = 0; j < items.length; j++) { tick(); setVar(scope, s.v.toLowerCase(), items[j]); var r4 = loopBody(s.body, scope, emit, s.label); if (r4 === 'break') break; }
          return;
        }
        case 'switch': {
          var vals = runPipe(s.v, scope);
          if (!vals.length) vals = [null];
          outer:
          for (var k = 0; k < vals.length; k++) {
            var val = vals[k], matched = false;
            var save = lookup(scope, '_');
            scope.vars.set('_', { v: val }); scope.vars.set('psitem', { v: val });
            for (var q = 0; q < s.cases.length; q++) {
              var cse = s.cases[q], hit = false;
              if (cse.pat.t === 'default') continue;
              if (cse.pat.t === 'sb') hit = truthy(runSBItem(new SB(cse.pat, cse.pat.src), val, scope));
              else {
                var pv = cse.pat.t === 'lit' ? cse.pat.v : ev(cse.pat, scope);
                if (s.opts.wildcard) hit = wildcardRe(toStr(pv), s.opts.casesensitive).test(toStr(val));
                else if (s.opts.regex) { var m = regexOf(pv, s.opts.casesensitive).exec(toStr(val)); if (m) setMatches(scope, m); hit = !!m; }
                else hit = typeof val === 'number' ? eqVal(val, pv, false) : eqVal(pv === null ? null : (typeof val === 'string' ? toStr(pv) : pv), val, !!s.opts.casesensitive) || eqVal(val, pv, !!s.opts.casesensitive);
              }
              if (hit) {
                matched = true;
                try { execStmts(cse.body, scope, emit); }
                catch (e) { if (e instanceof BreakSig && !e.label) break outer; if (e instanceof ContinueSig && !e.label) continue outer; throw e; }
              }
            }
            if (!matched) for (var q2 = 0; q2 < s.cases.length; q2++) if (s.cases[q2].pat.t === 'default') {
              try { execStmts(s.cases[q2].body, scope, emit); }
              catch (e2) { if (e2 instanceof BreakSig && !e2.label) break outer; if (e2 instanceof ContinueSig && !e2.label) continue outer; throw e2; }
            }
            if (save) scope.vars.set('_', save); else scope.vars.delete('_');
          }
          return;
        }
        case 'funcdef': funcs[s.name.toLowerCase()] = new SB(s.sb, s.sb.src, s.sb.params); funcs[s.name.toLowerCase()].fname = s.name; return;
        case 'return': { var rvv = s.e ? runPipe(s.e, scope) : []; rvv.forEach(function (v) { emit(v); }); throw new RetSig(); }
        case 'break': throw new BreakSig(s.label);
        case 'continue': throw new ContinueSig(s.label);
        case 'exit': throw new ExitSig();
        case 'throw': { var tv = s.e ? runPipe(s.e, scope) : ['ScriptHalted']; var msg = tv.length === 1 ? tv[0] : tv; throw new Throw(msg instanceof ErrRec ? msg : new ErrRec(toStr(msg)), s.line); }
        case 'try': {
          try { execStmts(s.body, scope, emit); }
          catch (e) {
            if (!(e instanceof Throw)) throw e;
            if (!s.catches.length) throw e;
            var saveU = lookup(scope, '_');
            scope.vars.set('_', { v: e.v instanceof ErrRec ? e.v : new ErrRec(toStr(e.v)) }); scope.vars.set('psitem', { v: scope.vars.get('_').v });
            try { execStmts(s.catches[0].body, scope, emit); }
            finally { if (saveU) scope.vars.set('_', saveU); }
          } finally { if (s.fin) execStmts(s.fin, scope, emit); }
          return;
        }
        case 'param': {
          s.params.forEach(function (p) { if (!lookup(scope, p.name.toLowerCase())) setVar(scope, p.name.toLowerCase(), p.def ? ev(p.def, scope) : p.sw ? false : null); });
          return;
        }
      }
      rtErr('Can\'t run this statement (' + s.t + ')');
    }
    function isArrayExpr(e) { return e.t === 'arrexpr' || e.t === 'array' || e.t === 'range'; }
    function runPipeOut(p, scope) { return runPipe(p, scope); }
    function emitError(e) { flushTable(); write(errText(e) + '\n'); }

    // ----- pipelines and commands -----
    function runPipe(p, scope) {
      if (p.t === 'chain') { var acc = []; execStmt(p, scope, function (v) { acc.push(v); }); return acc; }
      if (p.t !== 'pipe') { var v0 = ev(p, scope); return unroll(v0); }
      var data = null;
      for (var i = 0; i < p.els.length; i++) {
        var el = p.els[i];
        if (el.line) curLine = el.line;
        if (el.t === 'expr') {
          var v = ev(el.e, scope);
          if (el.e.t === 'incdec' && (el.e.post || el.e.quiet) && p.els.length === 1 && i === 0 && el.e.quiet) { data = []; continue; }
          data = v === undefined ? [] : unroll(v);
          if (v === null && p.els.length > 1) data = [null];
          continue;
        }
        data = runCmd(el, data, scope);
      }
      return data || [];
    }
    function bindArgs(el, scope) {
      var pos = [], named = Object.create(null);
      for (var i = 0; i < el.args.length; i++) {
        var a = el.args[i];
        if (a.t === 'param') {
          if (a.val) { named[a.name] = ev(a.val, scope); continue; }
          var nx = el.args[i + 1];
          named[a.name] = { flag: true, next: nx && nx.t === 'arg' ? nx : null };
          continue;
        }
        pos.push(ev(a.e, scope));
      }
      return { pos: pos, named: named, raw: el.args };
    }
    // a "-Name value" pair for cmdlets that take values: grab the next positional
    function takeNamed(b, names, wantsValue) {
      for (var k in b.named) {
        for (var j = 0; j < names.length; j++) {
          var nm = names[j];
          if (k === nm || (nm.indexOf(k) === 0 && k.length >= 2)) {
            var v = b.named[k];
            delete b.named[k];
            if (v && v.flag) {
              if (!wantsValue) return true;
              if (!v.next) rtErr('Missing an argument for parameter \'' + nm + '\'.');
              // consume that positional
              var idx = b.raw.indexOf(v.next), pi = 0;
              for (var q = 0; q < idx; q++) if (b.raw[q].t === 'arg' && !b.raw[q].used) pi++;
              v.next.used = true;
              return b.pos.splice(countPos(b, v.next), 1)[0];
            }
            return v;
          }
        }
      }
      return undefined;
    }
    function countPos(b, argNode) { var c = 0; for (var q = 0; q < b.raw.length; q++) { var r = b.raw[q]; if (r === argNode) return c - (b.consumed || 0) + 0; if (r.t === 'arg' && !r.consumedBefore) c++; } return c; }
    function prepCmdArgs(b) {
      // values right after a -Param (without a colon) belong to that parameter, unless the command treats it as a switch
      return b;
    }
    var SWITCHES = { 'write-host': ['nonewline'], 'sort-object': ['descending', 'unique', 'casesensitive'], 'select-object': ['unique'], 'measure-object': ['sum', 'average', 'maximum', 'minimum', 'character', 'word', 'line', 'allstats'], 'group-object': ['noelement'], 'get-unique': [], 'write-output': ['noenumerate'], 'read-host': ['assecurestring'], 'convertto-json': ['compress'], 'out-string': ['stream'], 'get-random': [], 'join-string': ['singlequote', 'doublequote'] };
    function resolveArgs(el, scope, cmdName, sbParams) {
      // returns { pos: [], named: {name: value} } with switch params as true
      var sw = SWITCHES[cmdName] || [];
      var pos = [], named = Object.create(null);
      for (var i = 0; i < el.args.length; i++) {
        var a = el.args[i];
        if (a.t === 'param') {
          var full = a.name;
          var isSwitch = sw.some(function (s) { return s === full || s.indexOf(full) === 0; });
          if (sbParams) { var pm = sbParams.filter(function (p) { return p.name.toLowerCase() === full || p.name.toLowerCase().indexOf(full) === 0; }); if (pm.length) { full = pm[0].name.toLowerCase(); isSwitch = pm[0].sw; } }
          if (a.val) { named[full] = ev(a.val, scope); continue; }
          if (isSwitch) { named[full] = true; continue; }
          var nx = el.args[i + 1];
          if (nx && nx.t === 'arg') { named[full] = ev(nx.e, scope); i++; continue; }
          named[full] = true;
          continue;
        }
        pos.push(ev(a.e, scope));
      }
      return { pos: pos, named: named };
    }
    function getNamed(b, names) { for (var k in b.named) for (var j = 0; j < names.length; j++) if (k === names[j] || (names[j].indexOf(k) === 0 && k.length >= 1)) return b.named[k]; return undefined; }
    var ALIASES = { '%': 'foreach-object', 'foreach': 'foreach-object', '?': 'where-object', 'where': 'where-object', 'sort': 'sort-object', 'select': 'select-object', 'measure': 'measure-object', 'echo': 'write-output', 'write': 'write-output', 'group': 'group-object', 'cls': 'clear-host', 'clear': 'clear-host', 'sleep': 'start-sleep', 'ft': 'format-table', 'fl': 'format-list', 'gm': 'get-member', 'oh': 'out-host' };
    function runCmd(el, input, scope) {
      if (el.name === null) {
        // & $sb / & {sb}
        var tgt = ev(el.target, scope);
        var b0 = resolveArgs(el, scope, '', tgt instanceof SB ? tgt.params : null);
        if (typeof tgt === 'string') return callCommandByName(tgt, el, input, scope);
        if (!(tgt instanceof SB)) rtErr('The expression after \'&\' in a pipeline element produced an object that was not valid. It must result in a command name, a script block, or a CommandInfo object.');
        return invokeSB(tgt, b0, input, scope, false);
      }
      return callCommandByName(el.name, el, input, scope);
    }
    function callCommandByName(rawName, el, input, scope) {
      var name = rawName.toLowerCase();
      name = ALIASES[name] || name;
      if (funcs[name]) { var f = funcs[name]; return invokeSB(f, resolveArgs(el, scope, name, f.params), input, scope, true); }
      var b = resolveArgs(el, scope, name, null);
      var res = builtin(name, b, input, scope, rawName);
      return res === undefined ? [] : res;
    }
    function invokeSB(sb, b, input, scope, isFunc) {
      var sc = new Scope(isFunc ? global : scope);
      if (!isFunc) sc.parent = scope;
      var params = sb.params || [];
      var posArgs = b.pos.slice();
      var extra = [];
      params.forEach(function (p) {
        var key = p.name.toLowerCase(), v;
        if (key in b.named) v = b.named[key];
        else if (p.sw) v = false;
        else if (posArgs.length) v = posArgs.shift();
        else if (p.def) v = ev(p.def, sc);
        else { if (p.mandatory) { v = inLines.length ? inLines.shift() : null; } else v = null; }
        if (p.type && !p.sw && v !== null) v = convert(v, p.type);
        sc.vars.set(key, p.type && !p.sw ? { v: v, type: p.type } : { v: v });
      });
      for (var k in b.named) if (!params.some(function (p) { return p.name.toLowerCase() === k; })) { if (isFunc && params.length) rtErr('A parameter cannot be found that matches parameter name \'' + k + '\'.'); }
      extra = posArgs;
      sc.vars.set('args', { v: extra });
      sc.vars.set('input', { v: input || [] });
      var outv = [];
      var emit = function (v) { outv.push(v); };
      depth++;
      if (depth > 900) { depth = 0; rtErr('The script failed due to call depth overflow (a function keeps calling itself and never stops).'); }
      try {
        var node = sb.body;
        if (node.named) {
          if (node.named.begin) execStmts(node.named.begin, sc, emit);
          if (node.named.process) (input && input.length ? input : (input ? [] : [null])).forEach(function (item) { sc.vars.set('_', { v: item }); sc.vars.set('psitem', { v: item }); try { execStmts(node.named.process, sc, emit); } catch (e) { if (!(e instanceof RetSig)) throw e; } });
          if (node.named.end) execStmts(node.named.end, sc, emit);
        } else execStmts(node.body, sc, emit);
      } catch (e) { if (!(e instanceof RetSig)) throw e; }
      finally { depth--; }
      return outv;
    }
    var depth = 0;
    function runSBItem(sb, item, scope) { var r = collectSB(sb, item, scope); return r.length === 0 ? null : r.length === 1 ? r[0] : r; }
    function collectSB(sb, item, scope) {
      if (!(sb instanceof SB)) rtErr('Expected a script block { } here.');
      var sc = new Scope(scope);
      sc.vars.set('_', { v: item }); sc.vars.set('psitem', { v: item });
      var outv = [];
      try { execStmts(sb.body.body, sc, function (v) { outv.push(v); }); }
      catch (e) { if (!(e instanceof RetSig)) throw e; }
      // let assignments in the block to existing outer variables stick (PowerShell script blocks run in a child scope, but $x++ on a parent var is common in lessons)
      sc.vars.forEach(function (c, k) { if (k !== '_' && k !== 'psitem') { var oc = lookup(scope, k); if (oc && oc !== c) oc.v = c.v; } });
      return outv;
    }
    function collectSBArgs(sb, args, scope) { var r = invokeSB(sb, { pos: args, named: {} }, null, scope, false); return r.length === 0 ? null : r.length === 1 ? r[0] : r; }
    function propOf(x, p) { if (p instanceof SB) return runSBItem(p, x, global); return getMember(x, toStr(p)); }
    function builtin(name, b, input, scope, raw) {
      var P = b.pos, inp = input || [];
      switch (name) {
        case 'write-host': {
          flushTable();
          var sep = getNamed(b, ['separator']);
          var objs = P.length ? P : (input ? inp : []);
          var text = objs.map(function (o) { return Array.isArray(o) ? o.map(toStr).join(sep !== undefined ? toStr(sep) : ' ') : toStr(o); }).join(sep !== undefined ? toStr(sep) : ' ');
          write(text + (getNamed(b, ['nonewline']) ? '' : '\n'));
          return [];
        }
        case 'write-output': { var o = []; (P.length ? P : inp).forEach(function (x) { if (getNamed(b, ['noenumerate'])) o.push(x); else o = o.concat(unroll(x)); }); return o; }
        case 'write-error': { flushTable(); write('Write-Error: ' + P.map(toStr).join(' ') + '\n'); return []; }
        case 'write-warning': { flushTable(); write('WARNING: ' + P.map(toStr).join(' ') + '\n'); return []; }
        case 'write-verbose': case 'write-debug': case 'write-information': case 'write-progress': return [];
        case 'read-host': {
          var prompt = getNamed(b, ['prompt']); if (prompt === undefined) prompt = P[0];
          flushTable();
          if (prompt !== undefined) write(toStr(prompt) + ': ');
          var line = inLines.length ? inLines.shift() : '';
          if (prompt !== undefined) write(line + '\n');
          return [line];
        }
        case 'foreach-object': {
          var sb = P[0] !== undefined ? P[0] : getNamed(b, ['process']);
          var begin = getNamed(b, ['begin']), end = getNamed(b, ['end']);
          var res = [];
          if (begin instanceof SB) res = res.concat(unroll(collectSB(begin, null, scope)));
          if (typeof sb === 'string' || getNamed(b, ['membername']) !== undefined) { var mname = sb !== undefined && typeof sb === 'string' ? sb : getNamed(b, ['membername']); inp.forEach(function (x) { var mv = getMember(x, mname); res = res.concat(unroll(mv)); }); return res; }
          if (!(sb instanceof SB)) rtErr('ForEach-Object needs a script block, like ForEach-Object { $_ * 2 }');
          inp.forEach(function (x) { tick(); res = res.concat(collectSB(sb, x, scope).reduce(function (a, v) { return a.concat(unroll(v)); }, [])); });
          if (end instanceof SB) res = res.concat(unroll(collectSB(end, null, scope)));
          return res;
        }
        case 'where-object': {
          var f = P[0] !== undefined ? P[0] : getNamed(b, ['filterscript']);
          if (f instanceof SB) return inp.filter(function (x) { tick(); return truthy(runSBItem(f, x, scope)); });
          // simple form: Where-Object Name -eq value
          var prop = toStr(f), ops = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'like', 'notlike', 'match', 'notmatch', 'contains', 'in'], opn = null, val;
          for (var k in b.named) if (ops.indexOf(k) >= 0) { opn = k; val = b.named[k]; }
          if (!opn) return inp.filter(function (x) { return truthy(getMember(x, prop)); });
          return inp.filter(function (x) { return truthy(compare(opn, getMember(x, prop), val, false, scope)); });
        }
        case 'sort-object': {
          var props = getNamed(b, ['property']); if (props === undefined && P.length) props = P[0];
          var desc = !!getNamed(b, ['descending']), uniq = !!getNamed(b, ['unique']);
          var keys = props === undefined ? null : asArray(props);
          var arr = inp.slice();
          var cmp = function (x, y) {
            if (!keys) return cmpVal(x, y);
            for (var i = 0; i < keys.length; i++) {
              var kk = keys[i], d = desc;
              if (kk instanceof PSHash) { d = truthy(kk.get('Descending')) || (kk.has('Ascending') ? !truthy(kk.get('Ascending')) : desc); kk = kk.get('Expression'); }
              var c = cmpVal(propOf(x, kk), propOf(y, kk));
              if (c) return d ? -c : c;
            }
            return 0;
          };
          arr.sort(function (x, y) { var c = cmp(x, y); return keys ? c : desc ? -c : c; });
          if (uniq) arr = arr.filter(function (x, i) { return !arr.slice(0, i).some(function (y) { return cmp(x, y) === 0; }); });
          return arr;
        }
        case 'select-object': {
          var first = getNamed(b, ['first']), last = getNamed(b, ['last']), skip = getNamed(b, ['skip']), prop2 = getNamed(b, ['property']), exp = getNamed(b, ['expandproperty']), uq = getNamed(b, ['unique']);
          if (prop2 === undefined && P.length) prop2 = P[0];
          var a2 = inp.slice();
          if (uq) a2 = a2.filter(function (x, i) { return !a2.slice(0, i).some(function (y) { return eqVal(x, y, true); }); });
          if (skip !== undefined) a2 = a2.slice(toNum(skip));
          if (first !== undefined && last !== undefined) a2 = a2.slice(0, toNum(first)).concat(a2.slice(-toNum(last)));
          else if (first !== undefined) a2 = a2.slice(0, toNum(first));
          else if (last !== undefined) a2 = toNum(last) === 0 ? [] : a2.slice(-toNum(last));
          if (exp !== undefined) return a2.reduce(function (acc, x) { return acc.concat(unroll(getMember(x, toStr(exp)))); }, []);
          if (prop2 !== undefined) {
            var ps = asArray(prop2);
            return a2.map(function (x) {
              var o = new PSObj();
              ps.forEach(function (p) {
                if (p instanceof PSHash) { var nm = p.get('Name') || p.get('Label') || p.get('n') || p.get('l'); var ex = p.get('Expression') || p.get('e'); o.h.set(toStr(nm), propOf(x, ex)); }
                else if (toStr(p) === '*') { if (x instanceof PSObj) x.h.entries().forEach(function (e) { o.h.set(e[0], e[1]); }); }
                else o.h.set(toStr(p), getMember(x, toStr(p)));
              });
              return o;
            });
          }
          return a2;
        }
        case 'measure-object': {
          var mp = getNamed(b, ['property']); if (mp === undefined && P.length) mp = P[0];
          var vals = mp !== undefined ? inp.map(function (x) { return getMember(x, toStr(mp)); }) : inp;
          var r = new PSObj();
          var all = getNamed(b, ['allstats']);
          if (getNamed(b, ['character']) || getNamed(b, ['word']) || getNamed(b, ['line'])) {
            var txt = vals.map(toStr);
            r.h.set('Lines', txt.reduce(function (a, s) { return a + s.split('\n').length; }, 0));
            r.h.set('Words', txt.reduce(function (a, s) { return a + s.split(/\s+/).filter(Boolean).length; }, 0));
            r.h.set('Characters', txt.reduce(function (a, s) { return a + s.length; }, 0));
            r.h.set('Property', null);
            return [r];
          }
          var nums = vals.map(function (x) { return toNum(x); });
          r.h.set('Count', vals.length);
          r.h.set('Average', getNamed(b, ['average']) || all ? (nums.length ? nums.reduce(function (a, c) { return a + c; }, 0) / nums.length : null) : null);
          r.h.set('Sum', getNamed(b, ['sum']) || all ? nums.reduce(function (a, c) { return a + c; }, 0) : null);
          r.h.set('Maximum', getNamed(b, ['maximum']) || all ? (vals.length ? vals.reduce(function (a, c) { return cmpVal(c, a) > 0 ? c : a; }) : null) : null);
          r.h.set('Minimum', getNamed(b, ['minimum']) || all ? (vals.length ? vals.reduce(function (a, c) { return cmpVal(c, a) < 0 ? c : a; }) : null) : null);
          r.h.set('Property', mp !== undefined ? toStr(mp) : null);
          r.measure = true;
          return [r];
        }
        case 'group-object': {
          var gp = getNamed(b, ['property']); if (gp === undefined && P.length) gp = P[0];
          var groups = [], idx = new Map();
          inp.forEach(function (x) { var key = gp === undefined ? x : propOf(x, gp); var ks = toStr(key).toLowerCase(); if (!idx.has(ks)) { var g = { name: toStr(key), items: [] }; idx.set(ks, g); groups.push(g); } idx.get(ks).items.push(x); });
          return groups.map(function (g) { var o = new PSObj(); o.h.set('Count', g.items.length); o.h.set('Name', g.name); o.h.set('Group', g.items); return o; });
        }
        case 'get-random': {
          var min = getNamed(b, ['minimum']), max = getNamed(b, ['maximum']), io = getNamed(b, ['inputobject']), cnt = getNamed(b, ['count']);
          var pool = io !== undefined ? unroll(io) : input ? inp : null;
          if (pool) { var c2 = cnt === undefined ? 1 : toNum(cnt), cp = pool.slice(), pick = []; while (pick.length < c2 && cp.length) pick.push(cp.splice(Math.floor(Math.random() * cp.length), 1)[0]); return pick; }
          if (max === undefined && P.length) max = P[0];
          var lo = min === undefined ? 0 : toNum(min), hi = max === undefined ? 2147483647 : toNum(max);
          if (hi <= lo) rtErr('The Minimum value (' + lo + ') cannot be greater than or equal to the Maximum value (' + hi + ').');
          if (Number.isInteger(lo) && Number.isInteger(hi)) return [lo + Math.floor(Math.random() * (hi - lo))];
          return [lo + Math.random() * (hi - lo)];
        }
        case 'get-date': {
          var dt = new Date(), dv = getNamed(b, ['date']); if (dv === undefined && P.length) dv = P[0];
          if (dv !== undefined) dt = dv instanceof PSDate ? new Date(dv.d) : new Date(toStr(dv));
          ['year', 'month', 'day', 'hour', 'minute', 'second'].forEach(function (k) { var v = getNamed(b, [k]); if (v !== undefined) { var n = toNum(v); if (k === 'year') dt.setFullYear(n); if (k === 'month') dt.setMonth(n - 1); if (k === 'day') dt.setDate(n); if (k === 'hour') dt.setHours(n); if (k === 'minute') dt.setMinutes(n); if (k === 'second') dt.setSeconds(n); } });
          var fmt = getNamed(b, ['format']); if (fmt !== undefined) return [fmtDate(dt, toStr(fmt))];
          return [new PSDate(dt)];
        }
        case 'start-sleep': case 'clear-host': case 'set-strictmode': case 'out-host': if (name === 'out-host') return inp; return [];
        case 'out-null': return [];
        case 'out-string': return [inp.map(toStr).join('\n') + '\n'];
        case 'join-string': { var js = getNamed(b, ['separator']); var prop3 = getNamed(b, ['property']); if (prop3 === undefined && P.length) prop3 = P[0]; var parts = inp.map(function (x) { var v = prop3 === undefined ? x : propOf(x, prop3); var s = toStr(v); if (getNamed(b, ['singlequote'])) s = "'" + s + "'"; if (getNamed(b, ['doublequote'])) s = '"' + s + '"'; return s; }); return [(getNamed(b, ['outputprefix']) !== undefined ? toStr(getNamed(b, ['outputprefix'])) : '') + parts.join(js === undefined ? '' : toStr(js)) + (getNamed(b, ['outputsuffix']) !== undefined ? toStr(getNamed(b, ['outputsuffix'])) : '')]; }
        case 'format-table': { var ft = inp.slice(); ft.forEach(function (x) { emitHost(x); }); flushTable(); return []; }
        case 'format-list': { inp.forEach(function (x) { if (x instanceof PSObj) emitHost(x, true); else emitHost(x); }); flushTable(); return []; }
        case 'get-unique': return inp.filter(function (x, i) { return i === 0 || !eqVal(x, inp[i - 1], true); });
        case 'new-object': {
          var tn = getNamed(b, ['typename']); if (tn === undefined) tn = P[0];
          var t = normType(toStr(tn));
          if (t === 'pscustomobject' || t === 'object' || /psobject/i.test(toStr(tn))) { var pr = getNamed(b, ['property']); var o2 = new PSObj(); if (pr instanceof PSHash) pr.entries().forEach(function (e) { o2.h.set(e[0], e[1]); }); return [o2]; }
          if (t === 'arraylist' || t === 'list') return [new PSList(t)];
          if (t === 'hashtable') return [new PSHash()];
          rtErr('Cannot find type [' + toStr(tn) + ']: this learning version only knows PSCustomObject, ArrayList, List and Hashtable.');
        }
        case 'convertto-json': {
          var compress = !!getNamed(b, ['compress']);
          var objs2 = P.length ? unroll(P[0]) : inp;
          var toJ = function (v, ind) {
            var pad = compress ? '' : '  '.repeat(ind + 1), pad0 = compress ? '' : '  '.repeat(ind), nl = compress ? '' : '\n', sp = compress ? '' : ' ';
            if (v === null || v === undefined) return 'null';
            if (typeof v === 'boolean') return v ? 'true' : 'false';
            if (typeof v === 'number') return fmtNum(v);
            if (typeof v === 'string') return JSON.stringify(v);
            if (Array.isArray(v) || v instanceof PSList) { var a = unroll(v); if (!a.length) return '[]'; return '[' + nl + a.map(function (x) { return pad + toJ(x, ind + 1); }).join(',' + nl) + nl + pad0 + ']'; }
            var ents = v instanceof PSObj ? v.h.entries() : v instanceof PSHash ? v.entries() : null;
            if (ents) { if (!ents.length) return '{}'; return '{' + nl + ents.map(function (e) { return pad + JSON.stringify(toStr(e[0])) + ':' + sp + toJ(e[1], ind + 1); }).join(',' + nl) + nl + pad0 + '}'; }
            return JSON.stringify(toStr(v));
          };
          var jv = objs2.length === 1 ? objs2[0] : objs2;
          return [toJ(jv, 0)];
        }
        case 'convertfrom-json': {
          var src = P.length ? toStr(P[0]) : inp.map(toStr).join('\n');
          var fromJ = function (x) { if (Array.isArray(x)) return x.map(fromJ); if (x && typeof x === 'object') { var o = new PSObj(); Object.keys(x).forEach(function (k) { o.h.set(k, fromJ(x[k])); }); return o; } return x; };
          try { return unroll(fromJ(JSON.parse(src))); } catch (e) { rtErr('Conversion from JSON failed with error: ' + e.message); }
          break;
        }
        case 'get-member': { var seen = {}; var rows = []; inp.forEach(function (x) { var tnm = typeName(x); if (seen[tnm]) return; seen[tnm] = 1; write('\n   TypeName: ' + tnm + '\n\n'); if (x instanceof PSObj) x.h.entries().forEach(function (e) { write(e[0] + '  NoteProperty\n'); }); }); void rows; return []; }
        case 'test-path': return [false];
        case 'get-variable': { var gv = lookup(scope, toStr(P[0]).toLowerCase()); return gv ? [gv.v] : []; }
        case 'set-variable': { var sv = getNamed(b, ['value']); setVar(scope, toStr(getNamed(b, ['name']) || P[0]).toLowerCase(), sv !== undefined ? sv : P[1]); return []; }
        case 'invoke-command': { var ic = getNamed(b, ['scriptblock']) || P[0]; return invokeSB(ic, { pos: [], named: {} }, input, scope, false); }
        case 'get-location': return ['/home/player'];
        case 'get-host': return [];
      }
      if (/^(get-(childitem|content|process|service|item)|set-content|out-file|add-content|remove-item|new-item|copy-item|move-item|invoke-webrequest|invoke-restmethod|start-process|stop-process|set-location|cd|ls|dir|cat|rm|del|mkdir|gci|gc|iwr|irm)$/.test(name))
        rtErr('The command \'' + raw + '\' isn\'t available in this learning PowerShell (there are no files, processes or internet here).');
      rtErr('The term \'' + raw + '\' is not recognized as a name of a cmdlet, function, script file, or executable program.\nCheck the spelling of the name, or if a path was included, verify that the path is correct and try again.');
    }

    function errText(e) {
      if (e instanceof Throw) { var v = e.v; var msg = v instanceof ErrRec ? v.msg : toStr(v); return (e.line ? 'Line ' + e.line + ': ' : '') + msg; }
      return String(e);
    }
    var errOut = '';
    try {
      var prog = parse(code);
      // functions can be used before the line they're defined on only if defined earlier (like PowerShell); we register as we go
      execStmts(prog, global, function (v) { emitHost(v); });
      flushTable();
    } catch (e) {
      try { flushTable(); } catch (e2) { /* ignore */ }
      if (e instanceof ExitSig) { /* ok */ }
      else if (e instanceof Throw) errOut = errText(e);
      else if (e instanceof PErr) errOut = 'ParserError: Line ' + e.line + ': ' + e.message;
      else if (e instanceof Timeout) errOut = 'Your script ran for too long (is there a loop that never stops?)';
      else if (e instanceof BreakSig || e instanceof ContinueSig) { /* break at top level just stops */ }
      else if (e instanceof RetSig) { /* return at top level */ }
      else if (e instanceof RangeError) errOut = 'The script failed due to call depth overflow (a function keeps calling itself and never stops).';
      else errOut = String(e && e.message || e);
    }
    return { out: out, err: errOut };
  }

  G.PwshLang = { run: run };
})();
