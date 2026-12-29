/* Learning version of Solidity for the lessons: a small pretend Ethereum with a Solidity interpreter in JavaScript.
   The last contract in the file is deployed (from alice). Each line of Input is a transaction or a call, like Remix:
     setName("Ava")        bob: deposit{value: 1 ether}()        deploy(100)        balance(bob)
   Supports state variables, uint/int (checked maths with BigInt), bool, string, address, arrays, mappings,
   structs, enums, constructor, functions (view/pure/payable, returns), modifiers, require/revert/assert,
   custom errors, events, inheritance (is, virtual/override), msg.sender/msg.value, ether transfers and
   console.log. A transaction that reverts undoes all its changes.
   SolidityLang.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function PErr(msg, line) { this.message = msg; this.line = line; }
  function Revert(reason, kind, data) { this.reason = reason; this.kind = kind || 'revert'; this.data = data; }
  function RetSig(v) { this.v = v; }
  function BreakSig() {}
  function ContSig() {}
  function Timeout() {}

  var ACCOUNTS = { alice: '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4', bob: '0xAb8483F64d9C6d1EcF9b849Ae677dD3315835cb2', carol: '0x4B20993Bc481177ec7E8f571ceCaE8A9e22C02db', dave: '0x78731D3Ca6b7E34aC0F824c42a7cC18A495cabaB', eve: '0x617F2E2fD72FD9D5503197092aC168c91465E7f2' };
  var CONTRACT_ADDR = ['0xd9145CCE52D386f254917e481eB44e9943F39138', '0xd8b934580fcE35a11B58C6D73aDeE468a2833fa8', '0xf8e81D47203A594245E36C48e151709F0C19fBe8'];
  var ETHER = 1000000000000000000n;
  var UNITS = { wei: 1n, gwei: 1000000000n, ether: ETHER, seconds: 1n, minutes: 60n, hours: 3600n, days: 86400n, weeks: 604800n };

  /* ---------- lexer ---------- */
  var OPS = ['>>=', '<<=', '**', '=>', '++', '--', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}'];
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    function push(t) { t.line = line; toks.push(t); }
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { var e = src.indexOf('*/', i + 2); if (e < 0) e = n; for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 2; continue; }
      if (/[0-9]/.test(c)) {
        var m = /^(0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:e\d+)?)/.exec(src.slice(i));
        var txt = m[1].replace(/_/g, ''); i += m[0].length;
        var v;
        if (/^0x/i.test(txt)) { v = BigInt(txt); if (txt.length === 42) { push({ k: 'addr', v: txt }); continue; } }
        else if (/[.e]/.test(txt)) { var parts = /^(\d+)(?:\.(\d+))?(?:e(\d+))?$/.exec(txt); v = { dec: parts[1], frac: parts[2] || '', exp: +(parts[3] || 0) }; }
        else v = BigInt(txt);
        // unit
        var um = /^\s*(wei|gwei|ether|seconds|minutes|hours|days|weeks)\b/.exec(src.slice(i));
        var mult = 1n; if (um) { mult = UNITS[um[1]]; i += um[0].length; }
        if (typeof v === 'object') { var digits = v.dec + v.frac, scale = v.frac.length - v.exp; var big = BigInt(digits) * mult; if (scale > 0) { var div = 10n ** BigInt(scale); if (big % div) throw new PErr('this number isn\'t a whole number of wei', line); big = big / div; } else big = big * 10n ** BigInt(-scale); v = big; }
        else v = v * mult;
        push({ k: 'num', v: v }); continue;
      }
      if (/[A-Za-z_$]/.test(c)) { var w = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))[0]; i += w.length; if (w === 'pragma') { while (i < n && src[i] !== ';') { if (src[i] === '\n') line++; i++; } i++; continue; } push({ k: 'id', v: w }); continue; }
      if (c === '"' || c === "'") {
        var q2 = c, s = ''; i++;
        for (;;) { if (i >= n || src[i] === '\n') throw new PErr('missing closing quote', line); var ch = src[i]; if (ch === q2) { i++; break; } if (ch === '\\') { var d = src[i + 1]; s += d === 'n' ? '\n' : d === 't' ? '\t' : d; i += 2; continue; } s += ch; i++; }
        if (toks.length && toks[toks.length - 1].k === 'str' && toks[toks.length - 1].adj) { toks[toks.length - 1].v += s; continue; }
        push({ k: 'str', v: s }); toks[toks.length - 1].adj = true; continue;
      }
      var op = null;
      for (var k = 0; k < OPS.length; k++) if (src.startsWith(OPS[k], i)) { op = OPS[k]; break; }
      if (!op) throw new PErr('invalid character \'' + c + '\'', line);
      if (toks.length) toks[toks.length - 1].adj = false;
      push({ k: 'op', v: op }); i += op.length;
    }
    if (toks.length) toks[toks.length - 1].adj = false;
    push({ k: 'eof' });
    return toks;
  }

  /* ---------- parser ---------- */
  var ELEM = /^(uint\d*|int\d*|bool|address|string|bytes\d*|byte)$/;
  function parse(src) {
    var toks = lex(src), p = 0;
    var userTypes = Object.create(null);
    // pre-scan struct/enum/contract names
    for (var q = 0; q < toks.length - 1; q++) if (toks[q].k === 'id' && /^(struct|enum|contract|interface|library)$/.test(toks[q].v) && toks[q + 1].k === 'id') userTypes[toks[q + 1].v] = toks[q].v;
    function peek(o) { return toks[p + (o || 0)]; }
    function next() { return toks[p++]; }
    function isOp(v, o) { var t = peek(o); return t.k === 'op' && t.v === v; }
    function isId(v, o) { var t = peek(o); return t.k === 'id' && t.v === v; }
    function desc(t) { return t.k === 'eof' ? 'end of file' : t.k === 'str' ? 'a string' : '"' + t.v + '"'; }
    function err(msg, t) { t = t || peek(); throw new PErr(msg, t.line); }
    function expect(v) { if (!isOp(v)) err('Expected \'' + v + '\' but got ' + desc(peek())); return next(); }
    function isTypeStart(o) {
      var t = peek(o || 0);
      if (t.k !== 'id') return false;
      if (ELEM.test(t.v) || t.v === 'mapping') return true;
      if (userTypes[t.v]) return peek((o || 0) + 1).k === 'id' || isOp('[', (o || 0) + 1) && (isOp(']', (o || 0) + 2) || peek((o || 0) + 2).k === 'num' && isOp(']', (o || 0) + 3));
      return false;
    }
    function parseType() {
      var t = next(), ty;
      if (t.v === 'mapping') { expect('('); var kt = parseType(); if (peek().k === 'id' && !isOp('=>')) next(); expect('=>'); var vt = parseType(); if (peek().k === 'id') next(); expect(')'); ty = { k: 'mapping', key: kt, val: vt }; }
      else if (ELEM.test(t.v)) { ty = { k: 'elem', name: t.v === 'uint' ? 'uint256' : t.v === 'int' ? 'int256' : t.v === 'byte' ? 'bytes1' : t.v }; if (t.v === 'address' && isId('payable')) next(); }
      else if (userTypes[t.v]) ty = { k: userTypes[t.v] === 'struct' ? 'struct' : userTypes[t.v] === 'enum' ? 'enum' : 'contract', name: t.v };
      else err('Unknown type "' + t.v + '"', t);
      while (isOp('[')) { next(); var size = null; if (!isOp(']')) size = expr(); expect(']'); ty = { k: 'array', el: ty, size: size }; }
      return ty;
    }
    function skipLoc() { while (peek().k === 'id' && /^(memory|storage|calldata|payable|indexed)$/.test(peek().v)) next(); }
    function program() {
      var contracts = [];
      while (peek().k !== 'eof') {
        if (isId('pragma') || isId('import')) { while (!isOp(';')) next(); next(); continue; }
        if (isId('abstract')) next();
        if (isId('contract') || isId('interface') || isId('library')) { contracts.push(contract()); continue; }
        if (isId('struct') || isId('enum') || isId('error') || isId('event') || isId('function')) { var m = member(); if (m) (contracts.globals = contracts.globals || []).push(m); continue; }
        err('Expected "contract" but got ' + desc(peek()));
      }
      return contracts;
    }
    function contract() {
      var kind = next().v, name = next().v, bases = [];
      if (isId('is')) { next(); do { if (isOp(',')) next(); var bn = next().v; var bargs = null; if (isOp('(')) bargs = args(); bases.push({ name: bn, args: bargs }); } while (isOp(',')); }
      expect('{'); var members = [];
      while (!isOp('}')) { if (peek().k === 'eof') err('Missing } at the end of contract ' + name); var m = member(); if (m) members.push(m); }
      next();
      return { kind: kind, name: name, bases: bases, members: members };
    }
    function params() {
      expect('('); var ps = [];
      while (!isOp(')')) { var ty = parseType(); skipLoc(); var nm = peek().k === 'id' ? next().v : null; ps.push({ type: ty, name: nm }); if (isOp(',')) next(); }
      next(); return ps;
    }
    function member() {
      var t = peek(), line = t.line;
      switch (t.v) {
        case 'struct': { next(); var sn = next().v; expect('{'); var fields = []; while (!isOp('}')) { var ft = parseType(); var fn = next().v; expect(';'); fields.push({ type: ft, name: fn }); } next(); return { t: 'struct', name: sn, fields: fields }; }
        case 'enum': { next(); var en = next().v; expect('{'); var vals = []; while (!isOp('}')) { vals.push(next().v); if (isOp(',')) next(); } next(); return { t: 'enum', name: en, vals: vals }; }
        case 'event': { next(); var evn = next().v; var eps = []; expect('('); while (!isOp(')')) { var et = parseType(); var idx = false; if (isId('indexed')) { next(); idx = true; } var enm = peek().k === 'id' ? next().v : null; eps.push({ type: et, name: enm, indexed: idx }); if (isOp(',')) next(); } next(); if (isId('anonymous')) next(); expect(';'); return { t: 'event', name: evn, params: eps }; }
        case 'error': { next(); var ern = next().v; var erps = params(); expect(';'); return { t: 'error', name: ern, params: erps }; }
        case 'using': { while (!isOp(';')) next(); next(); return null; }
        case 'modifier': { next(); var mn = next().v; var mps = isOp('(') ? params() : []; while (isId('virtual') || isId('override')) next(); var mb = block(); return { t: 'modifier', name: mn, params: mps, body: mb, line: line }; }
        case 'constructor': case 'function': case 'receive': case 'fallback': {
          next(); var kind = t.v, name = kind === 'function' ? next().v : kind;
          var ps = params(); var vis = 'public', mut = 'nonpayable', mods = [], rets = [], isVirtual = false;
          for (;;) {
            if (peek().k !== 'id') break;
            var w = peek().v;
            if (/^(public|private|internal|external)$/.test(w)) { vis = next().v; continue; }
            if (/^(view|pure|payable|constant)$/.test(w)) { mut = next().v; continue; }
            if (w === 'virtual') { next(); isVirtual = true; continue; }
            if (w === 'override') { next(); if (isOp('(')) { while (!isOp(')')) next(); next(); } continue; }
            if (w === 'returns') { next(); rets = params(); continue; }
            var modName = next().v, margs = isOp('(') ? args() : [];
            mods.push({ name: modName, args: margs });
          }
          var body = null;
          if (isOp(';')) next(); else body = block();
          return { t: 'func', kind: kind, name: name, params: ps, vis: kind === 'constructor' ? 'public' : vis, mut: mut, mods: mods, rets: rets, body: body, line: line, isVirtual: isVirtual };
        }
      }
      // state variable
      if (isTypeStart()) {
        var ty = parseType(), vis2 = 'internal', isConst = false, isImm = false;
        while (peek().k === 'id' && /^(public|private|internal|constant|immutable|override)$/.test(peek().v)) { var ww = next().v; if (ww === 'constant') isConst = true; else if (ww === 'immutable') isImm = true; else if (ww !== 'override') vis2 = ww; }
        var vn = next(); if (vn.k !== 'id') err('Expected a variable name but got ' + desc(vn), vn);
        var init = null; if (isOp('=')) { next(); init = expr(); }
        expect(';');
        return { t: 'state', type: ty, name: vn.v, vis: vis2, init: init, isConst: isConst, isImm: isImm, line: line };
      }
      err('Expected a state variable, function or other contract part but got ' + desc(t));
    }
    function block() { var line = peek().line; expect('{'); var b = []; while (!isOp('}')) { if (peek().k === 'eof') err('Missing } at the end of a block'); b.push(statement()); } next(); return { t: 'block', body: b, line: line }; }
    function statement() {
      var t = peek(), line = t.line;
      if (isOp('{')) return block();
      if (t.k === 'id') {
        switch (t.v) {
          case 'if': { next(); expect('('); var c = expr(); expect(')'); var a = statement(), b = null; if (isId('else')) { next(); b = statement(); } return { t: 'if', c: c, a: a, b: b, line: line }; }
          case 'for': { next(); expect('('); var init = isOp(';') ? null : simpleStmt(); expect(';'); var cond = isOp(';') ? null : expr(); expect(';'); var step = isOp(')') ? null : expr(); expect(')'); return { t: 'for', init: init, c: cond, step: step, body: statement(), line: line }; }
          case 'while': { next(); expect('('); var wc = expr(); expect(')'); return { t: 'while', c: wc, body: statement(), line: line }; }
          case 'do': { next(); var db = statement(); if (!isId('while')) err('Expected while'); next(); expect('('); var dc = expr(); expect(')'); expect(';'); return { t: 'dowhile', c: dc, body: db, line: line }; }
          case 'return': { next(); var rv = isOp(';') ? null : expr(); expect(';'); return { t: 'return', e: rv, line: line }; }
          case 'break': next(); expect(';'); return { t: 'break', line: line };
          case 'continue': next(); expect(';'); return { t: 'continue', line: line };
          case 'emit': { next(); var en = next().v; var ea = args(); expect(';'); return { t: 'emit', name: en, args: ea, line: line }; }
          case 'revert': if (peek(1).k === 'id') { next(); var ern = next().v; var era = args(); expect(';'); return { t: 'customrevert', name: ern, args: era, line: line }; } break;
          case 'unchecked': { next(); var ub = block(); ub.unchecked = true; return ub; }
          case '_': if (isOp(';', 1)) { next(); next(); return { t: 'placeholder', line: line }; } break;
        }
      }
      var s = simpleStmt();
      expect(';');
      return s;
    }
    function simpleStmt() {
      var line = peek().line;
      // tuple declaration (uint a, uint b) = ...
      if (isOp('(') && isTypeStart(1)) { next(); var names = []; while (!isOp(')')) { if (isOp(',')) { next(); names.push(null); continue; } var ty = parseType(); skipLoc(); names.push({ type: ty, name: next().v }); if (isOp(',')) next(); } next(); expect('='); return { t: 'tupledecl', vars: names, init: expr(), line: line }; }
      if (isTypeStart() && !(peek().k === 'id' && userTypes[peek().v] && isOp('(', 1))) {
        var save = p;
        try { var ty2 = parseType(); skipLoc(); var loc = toks[p - 1].v; if (peek().k === 'id') { var nm = next().v; var init = null; if (isOp('=')) { next(); init = expr(); } return { t: 'decl', type: ty2, name: nm, init: init, loc: /^(memory|storage|calldata)$/.test(loc) ? loc : null, line: line }; } } catch (e) { if (!(e instanceof PErr)) throw e; }
        p = save;
      }
      return { t: 'expr', e: expr(), line: line };
    }
    function args() { expect('('); var a = []; if (isOp('{')) { /* named args */ next(); var named = []; while (!isOp('}')) { var k = next().v; expect(':'); named.push({ k: k, v: expr() }); if (isOp(',')) next(); } next(); expect(')'); a.named = named; return a; } while (!isOp(')')) { a.push(expr()); if (isOp(',')) next(); else if (!isOp(')')) err('Expected , or ) but got ' + desc(peek())); } next(); return a; }
    var ASSIGN = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '|=': 1, '&=': 1, '^=': 1, '<<=': 1, '>>=': 1 };
    function expr() { var l = ternary(); if (peek().k === 'op' && ASSIGN[peek().v]) { var op = next().v; return { t: 'assign', op: op, l: l, r: expr(), line: peek().line }; } return l; }
    function ternary() { var c = binary(0); if (isOp('?')) { next(); var a = expr(); expect(':'); return { t: 'tern', c: c, a: a, b: expr() }; } return c; }
    var LEVELS = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    function binary(lv) {
      if (lv === LEVELS.length) return power();
      var l = binary(lv + 1);
      while (peek().k === 'op' && LEVELS[lv].indexOf(peek().v) >= 0) { var op = next().v, ln = peek().line; l = { t: 'bin', op: op, a: l, b: binary(lv + 1), line: ln }; }
      return l;
    }
    function power() { var b = unary(); if (isOp('**')) { next(); return { t: 'bin', op: '**', a: b, b: power() }; } return b; }
    function unary() {
      if (isOp('!')) { next(); return { t: 'not', e: unary() }; }
      if (isOp('-')) { next(); var e = unary(); return { t: 'neg', e: e }; }
      if (isOp('~')) { next(); return { t: 'bnot', e: unary() }; }
      if (isOp('++') || isOp('--')) { var o = next().v; return { t: 'preinc', op: o, e: unary() }; }
      if (isId('delete')) { next(); return { t: 'delete', e: unary() }; }
      if (isId('new')) { next(); var ty = parseType(); var a = args(); return { t: 'new', type: ty, args: a }; }
      return postfix(primary());
    }
    function postfix(e) {
      for (;;) {
        if (isOp('.')) { next(); var nt = next(); e = { t: 'member', obj: e, name: nt.v, line: nt.line }; continue; }
        if (isOp('[')) { next(); if (isOp(']')) { next(); e = { t: 'arraytype', el: e }; continue; } var ix = expr(); expect(']'); e = { t: 'index', obj: e, ix: ix, line: peek().line }; continue; }
        if (isOp('(')) { var a = args(); e = { t: 'call', f: e, args: a, line: peek().line }; continue; }
        if (isOp('{') && (e.t === 'member' || e.t === 'name')) { next(); var opts = {}; while (!isOp('}')) { var k = next().v; expect(':'); opts[k] = expr(); if (isOp(',')) next(); } next(); e = { t: 'withopts', e: e, opts: opts }; continue; }
        if (isOp('++') || isOp('--')) { e = { t: 'postinc', op: next().v, e: e }; continue; }
        return e;
      }
    }
    function primary() {
      var t = next();
      switch (t.k) {
        case 'num': return { t: 'num', v: t.v };
        case 'str': return { t: 'str', v: t.v };
        case 'addr': return { t: 'addrlit', v: t.v };
        case 'id':
          if (t.v === 'true' || t.v === 'false') return { t: 'bool', v: t.v === 'true' };
          if (ELEM.test(t.v) && isOp('(')) return { t: 'typecast', name: t.v === 'uint' ? 'uint256' : t.v === 'int' ? 'int256' : t.v, line: t.line };
          if (t.v === 'type' && isOp('(')) { next(); var ty = parseType(); expect(')'); return { t: 'typeinfo', type: ty }; }
          if (t.v === 'payable' && isOp('(')) return { t: 'typecast', name: 'address' };
          return { t: 'name', name: t.v, line: t.line };
        case 'op':
          if (t.v === '(') { var items = [expr()]; while (isOp(',')) { next(); items.push(isOp(',') || isOp(')') ? null : expr()); } expect(')'); return items.length === 1 ? items[0] : { t: 'tuple', items: items }; }
          if (t.v === '[') { var arr = []; while (!isOp(']')) { arr.push(expr()); if (isOp(',')) next(); } next(); return { t: 'arrlit', items: arr }; }
          break;
      }
      err('Expected an expression but got ' + desc(t), t);
    }
    return { program: program, expr: function () { var e = expr(); return e; }, toks: toks, at: function () { return p; }, peekK: function () { return peek().k; } };
  }

  /* ---------- runtime ---------- */
  function run(code, stdin) {
    var out = '', steps = 0, MAX = 3e6, curLine = 0;
    function tick() { if (++steps > MAX) throw new Timeout(); }
    function write(s) { out += s; if (out.length > 200000) throw new Timeout(); }
    var contracts, defs = Object.create(null);
    var errOut = '';
    try { var P = parse(code); contracts = P.program(); } catch (e) { return { out: '', err: e instanceof PErr ? 'ParserError (line ' + e.line + '): ' + e.message : String(e.message || e) }; }
    if (!contracts.length) return { out: '', err: 'There is no contract to deploy. Write contract Name { ... }' };
    contracts.forEach(function (c) { defs[c.name] = c; });
    var globalsDefs = contracts.globals || [];

    // linearize inheritance (most base first)
    function linear(c) { var res = []; c.bases.forEach(function (b) { if (!defs[b.name]) throw new PErr('Identifier not found: contract "' + b.name + '"', 1); linear(defs[b.name]).forEach(function (x) { if (res.indexOf(x) < 0) res.push(x); }); }); res.push(c); return res; }

    // ----- types and values -----
    function bits(name) { var m = /^u?int(\d+)$/.exec(name); return m ? +m[1] : 256; }
    function isUint(t) { return t && t.k === 'elem' && /^uint/.test(t.name); }
    function isInt(t) { return t && t.k === 'elem' && /^int/.test(t.name); }
    function defaultOf(t, info) {
      if (!t) return 0n;
      switch (t.k) {
        case 'elem': if (/int/.test(t.name)) return 0n; if (t.name === 'bool') return false; if (t.name === 'address') return '0x0000000000000000000000000000000000000000'; if (t.name === 'string' || t.name === 'bytes') return ''; if (/^bytes\d+$/.test(t.name)) return '0x' + '00'.repeat(+t.name.slice(5)); return 0n;
        case 'mapping': return { mapping: true, m: new Map(), type: t };
        case 'array': { var a = []; a.type = t; if (t.size) { var n = Number(evalE(t.size, info || {})); for (var i = 0; i < n; i++) a.push(defaultOf(t.el, info)); a.fixed = true; } return a; }
        case 'struct': { var sd = structs[t.name]; var o = { struct: t.name, f: new Map() }; sd.fields.forEach(function (f) { o.f.set(f.name, defaultOf(f.type, info)); }); return o; }
        case 'enum': return 0n;
        case 'contract': return '0x0000000000000000000000000000000000000000';
      }
      return 0n;
    }
    function typeName(t) { if (!t) return '?'; if (t.k === 'elem') return t.name; if (t.k === 'array') return typeName(t.el) + '[]'; if (t.k === 'mapping') return 'mapping'; return t.name; }
    function checkRange(v, t, unchecked) {
      if (typeof v !== 'bigint' || !t || t.k !== 'elem') return v;
      var b = BigInt(bits(t.name));
      if (/^uint/.test(t.name)) { var max = (1n << b) - 1n; if (v < 0n || v > max) { if (unchecked) return ((v % (1n << b)) + (1n << b)) % (1n << b); throw new Revert(v < 0n ? 'Arithmetic underflow (a uint can\'t go below 0)' : 'Arithmetic overflow', 'panic'); } }
      else if (/^int/.test(t.name)) { var hi = (1n << (b - 1n)) - 1n, lo = -(1n << (b - 1n)); if (v < lo || v > hi) { if (unchecked) { var m = 1n << b; var w = ((v - lo) % m + m) % m + lo; return w; } throw new Revert('Arithmetic overflow', 'panic'); } }
      return v;
    }
    function deepCopy(v) {
      if (Array.isArray(v)) { var a = v.map(deepCopy); a.type = v.type; a.fixed = v.fixed; return a; }
      if (v && v.struct) { var o = { struct: v.struct, f: new Map() }; v.f.forEach(function (x, k) { o.f.set(k, deepCopy(x)); }); return o; }
      if (v && v.mapping) { var m = { mapping: true, m: new Map(), type: v.type }; v.m.forEach(function (x, k) { m.m.set(k, deepCopy(x)); }); return m; }
      return v;
    }
    function keyOf(v) { return typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v) ? v.toLowerCase() : typeof v + ':' + String(v); }
    function show(v, t) {
      if (typeof v === 'bigint') return v.toString();
      if (typeof v === 'boolean') return String(v);
      if (typeof v === 'string') { if (t && t.k === 'elem' && t.name !== 'string') return v; if (/^0x[0-9a-fA-F]{40}$/.test(v)) return v; return JSON.stringify(v); }
      if (Array.isArray(v)) return '[' + v.map(function (x) { return show(x, v.type && v.type.el); }).join(', ') + ']';
      if (v && v.struct) { var sd = structs[v.struct]; return v.struct + '(' + sd.fields.map(function (f) { return f.name + ': ' + show(v.f.get(f.name), f.type); }).join(', ') + ')'; }
      if (v && v.tuple) return '(' + v.items.map(function (x, i) { return show(x, v.types && v.types[i]); }).join(', ') + ')';
      if (v === undefined || v === null) return '';
      return String(v);
    }
    function addrName(a) { for (var k in ACCOUNTS) if (ACCOUNTS[k].toLowerCase() === String(a).toLowerCase()) return k; return null; }

    // ----- world state -----
    var balances = new Map(); Object.keys(ACCOUNTS).forEach(function (k) { balances.set(ACCOUNTS[k].toLowerCase(), 100n * ETHER); });
    function bal(a) { return balances.get(String(a).toLowerCase()) || 0n; }
    function setBal(a, v) { balances.set(String(a).toLowerCase(), v); }
    var structs = Object.create(null), enums = Object.create(null), events = Object.create(null), errorsDefs = Object.create(null);
    var deployed = null; // { addr, name, state: Map, funcs, mods, chain }
    var instances = [];
    var timestamp = 1767225600n, blockNum = 1n;

    function setupContract(cdef, addr) {
      var chain = linear(cdef);
      var inst = { addr: addr, name: cdef.name, def: cdef, chain: chain, state: new Map(), stateTypes: new Map(), funcs: Object.create(null), mods: Object.create(null), consts: new Set(), publicVars: Object.create(null) };
      globalsDefs.concat.apply(globalsDefs, chain.map(function (c) { return c.members; })).forEach(function (m) {
        if (m.t === 'struct') structs[m.name] = m;
        if (m.t === 'enum') enums[m.name] = m;
        if (m.t === 'event') events[m.name] = m;
        if (m.t === 'error') errorsDefs[m.name] = m;
      });
      chain.forEach(function (c) {
        c.members.forEach(function (m) {
          if (m.t === 'func') { var key = m.kind === 'function' ? m.name : m.kind; (inst.funcs[key] = inst.funcs[key] || []); inst.funcs[key] = inst.funcs[key].filter(function (f) { return f.params.length !== m.params.length; }).concat([Object.assign({ owner: c.name }, m)]); }
          if (m.t === 'modifier') inst.mods[m.name] = m;
          if (m.t === 'state') { inst.stateTypes.set(m.name, m.type); if (m.isConst) inst.consts.add(m.name); if (m.vis === 'public') inst.publicVars[m.name] = m; }
        });
      });
      // also keep base versions for super
      inst.baseFuncs = function (name, fromOwner) { var idx = chain.findIndex(function (c) { return c.name === fromOwner; }); for (var k = idx - 1; k >= 0; k--) { var f = chain[k].members.filter(function (m) { return m.t === 'func' && m.name === name; })[0]; if (f) return Object.assign({ owner: chain[k].name }, f); } return null; };
      return inst;
    }

    // ----- execution context -----
    function Ctx(inst, sender, value, fn, unchecked) { this.inst = inst; this.sender = sender; this.value = value; this.fn = fn; this.unchecked = unchecked; this.scopes = [new Map()]; this.view = fn && (fn.mut === 'view' || fn.mut === 'pure'); this.pure = fn && fn.mut === 'pure'; }
    Ctx.prototype.find = function (n) { for (var i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(n)) return this.scopes[i]; return null; };
    var logs = [];
    function evalE(n, ctx) {
      tick();
      if (n.line) curLine = n.line;
      switch (n.t) {
        case 'num': return n.v;
        case 'str': return n.v;
        case 'bool': return n.v;
        case 'addrlit': return n.v;
        case 'tuple': return { tuple: true, items: n.items.map(function (x) { return x ? evalE(x, ctx) : undefined; }) };
        case 'arrlit': { var a = n.items.map(function (x) { return evalE(x, ctx); }); a.type = { k: 'array', el: { k: 'elem', name: typeof a[0] === 'string' ? 'string' : 'uint256' } }; return a; }
        case 'name': return lookup(n.name, ctx, n);
        case 'tern': return truthy(evalE(n.c, ctx)) ? evalE(n.a, ctx) : evalE(n.b, ctx);
        case 'not': return !truthy(evalE(n.e, ctx));
        case 'neg': { var nv = evalE(n.e, ctx); if (typeof nv !== 'bigint') throw new Revert('Unary minus only works on numbers', 'type'); return -nv; }
        case 'bnot': return ~evalE(n.e, ctx);
        case 'bin': return binop(n, ctx);
        case 'assign': return assign(n, ctx);
        case 'preinc': case 'postinc': { var ref = lref(n.e, ctx), old = ref.get(); var t = ref.type; var nw = checkRange(old + (n.op === '++' ? 1n : -1n), t || { k: 'elem', name: 'uint256' }, ctx.unchecked); ref.set(nw); return n.t === 'preinc' ? nw : old; }
        case 'delete': { var dref = lref(n.e, ctx); dref.set(defaultOf(dref.type, ctx)); return undefined; }
        case 'index': return lref(n, ctx).get();
        case 'member': return memberGet(n, ctx);
        case 'typeinfo': return { typeinfo: n.type };
        case 'call': return callE(n, ctx, null);
        case 'withopts': return { withopts: true, e: n.e, opts: n.opts };
        case 'new': {
          if (n.type.k === 'array') { var len = Number(evalE(n.args[0], ctx)); var arr = []; for (var i = 0; i < len; i++) arr.push(defaultOf(n.type.el, ctx)); arr.type = n.type; return arr; }
          if (n.type.k === 'contract') { var cd = defs[n.type.name]; var addr = CONTRACT_ADDR[instances.length] || '0x' + (instances.length + 1).toString(16).padStart(40, '0'); var sub = setupContract(cd, addr); instances.push(sub); initContract(sub, n.args.map(function (a) { return evalE(a, ctx); }), ctx.inst.addr, 0n); return addr; }
          throw new Revert('new only works for arrays and contracts here', 'type');
        }
        case 'typecast': return { typecast: n.name };
      }
      throw new Revert('Can\'t evaluate ' + n.t, 'type');
    }
    function truthy(v) { if (typeof v !== 'boolean') throw new Revert('Type error: an if/require condition must be true or false (a bool), not ' + show(v), 'type'); return v; }
    function lookup(name, ctx, node) {
      var sc = ctx.find(name);
      if (sc) return sc.get(name);
      var inst = ctx.inst;
      if (inst.state.has(name)) { if (ctx.pure) throw new Revert('TypeError: a pure function can\'t read state (' + name + '). Use view instead.', 'type'); return inst.state.get(name); }
      switch (name) {
        case 'msg': return { msg: true };
        case 'block': return { block: true };
        case 'tx': return { tx: true };
        case 'this': return { thisRef: true };
        case 'console': return { console: true };
        case 'abi': return { abi: true };
        case 'string': return { stringT: true };
        case 'now': return timestamp;
      }
      if (ACCOUNTS[name] && ctx.isInput) return ACCOUNTS[name];
      if (inst.funcs[name]) return { fnref: name };
      if (enums[name]) return { enumT: enums[name] };
      if (structs[name]) return { structT: structs[name] };
      if (defs[name]) return { contractT: name };
      if (events[name] || errorsDefs[name]) return { errT: name };
      if (/^(require|assert|revert|keccak256|sha256|payable|addmod|mulmod|blockhash|gasleft)$/.test(name)) return { builtin: name };
      throw new Revert('DeclarationError: Undeclared identifier "' + name + '"', 'type');
    }
    function lref(n, ctx) {
      if (n.t === 'name') {
        var sc = ctx.find(n.name);
        if (sc) { var ty = sc.types ? sc.types.get(n.name) : null; return { get: function () { return sc.get(n.name); }, set: function (v) { sc.set(n.name, v); }, type: ty }; }
        var inst = ctx.inst;
        if (inst.state.has(n.name)) {
          if (inst.consts.has(n.name)) throw new Revert('TypeError: Cannot assign to a constant variable.', 'type');
          var st = inst.stateTypes.get(n.name);
          return { get: function () { return inst.state.get(n.name); }, set: function (v) { if (ctx.view) throw new Revert('TypeError: Function declared as ' + ctx.fn.mut + ', but this expression (potentially) modifies the state', 'type'); inst.state.set(n.name, v); }, type: st, stateVar: true };
        }
        throw new Revert('DeclarationError: Undeclared identifier "' + n.name + '"', 'type');
      }
      if (n.t === 'index') {
        var base = lref(n.obj, ctx), coll = base.get(), ix = evalE(n.ix, ctx);
        if (coll && coll.mapping) { var k = keyOf(ix), vt = coll.type.val; return { get: function () { return coll.m.has(k) ? coll.m.get(k) : (function () { var d = defaultOf(vt, ctx); if (vt.k === 'mapping' || vt.k === 'array' || vt.k === 'struct') coll.m.set(k, d); return d; })(); }, set: function (v) { if (ctx.view && base.stateVar !== false) throw new Revert('TypeError: Function declared as view, but this changes the state', 'type'); coll.m.set(k, v); }, type: vt, stateVar: base.stateVar }; }
        if (Array.isArray(coll)) { var i = Number(ix); var chk = function () { if (i < 0 || i >= coll.length || typeof ix !== 'bigint') throw new Revert('Array index out of bounds (index ' + show(ix) + ', length ' + coll.length + ')', 'panic'); }; return { get: function () { chk(); return coll[i]; }, set: function (v) { chk(); if (ctx.view && base.stateVar) throw new Revert('TypeError: view function can\'t change state', 'type'); coll[i] = v; }, type: coll.type && coll.type.el, stateVar: base.stateVar }; }
        if (typeof coll === 'string') return { get: function () { return '0x' + coll.charCodeAt(Number(ix)).toString(16).padStart(2, '0'); }, set: function () { throw new Revert('TypeError: strings can\'t be changed by index', 'type'); } };
        throw new Revert('TypeError: Indexed expression has to be a mapping or array', 'type');
      }
      if (n.t === 'member') {
        var b2 = lref(n.obj, ctx), o = b2.get();
        if (o && o.struct) { var sd = structs[o.struct]; var fd = sd.fields.filter(function (f) { return f.name === n.name; })[0]; if (!fd) throw new Revert('TypeError: Member "' + n.name + '" not found in struct ' + o.struct, 'type'); return { get: function () { return o.f.get(n.name); }, set: function (v) { if (ctx.view && b2.stateVar) throw new Revert('TypeError: view function can\'t change state', 'type'); o.f.set(n.name, v); }, type: fd.type, stateVar: b2.stateVar }; }
        if (Array.isArray(o) && n.name === 'length') return { get: function () { return BigInt(o.length); }, set: function () { throw new Revert('TypeError: Member "length" is read-only', 'type'); } };
        return { get: function () { return memberGet(n, ctx); }, set: function () { throw new Revert('TypeError: Expression has to be an lvalue', 'type'); } };
      }
      if (n.t === 'tuple') return { tupleRefs: n.items.map(function (x) { return x ? lref(x, ctx) : null; }), get: function () { return null; }, set: function (v) { var refs = this.tupleRefs; v.items.forEach(function (x, i) { if (refs[i]) refs[i].set(x); }); } };
      return { get: function () { return evalE(n, ctx); }, set: function () { throw new Revert('TypeError: Expression has to be an lvalue', 'type'); } };
    }
    function assign(n, ctx) {
      var ref = lref(n.l, ctx);
      var v = evalE(n.r, ctx);
      if (n.op !== '=') { var cur = ref.get(); v = arith(n.op.slice(0, -1), cur, v, ref.type, ctx); }
      else if (ref.type) v = coerceAssign(v, ref.type, ctx);
      if (ref.type && typeof v === 'bigint') v = checkRange(v, ref.type, ctx.unchecked);
      ref.set(v);
      return v;
    }
    function coerceAssign(v, t, ctx) {
      if (!t) return v;
      if (t.k === 'elem') {
        if (/int/.test(t.name) && typeof v !== 'bigint') throw new Revert('TypeError: Type ' + describeVal(v) + ' is not implicitly convertible to expected type ' + t.name, 'type');
        if (t.name === 'bool' && typeof v !== 'boolean') throw new Revert('TypeError: Type ' + describeVal(v) + ' is not implicitly convertible to expected type bool', 'type');
        if (t.name === 'string' && typeof v !== 'string') throw new Revert('TypeError: Type ' + describeVal(v) + ' is not implicitly convertible to expected type string', 'type');
        if (t.name === 'address' && !(typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v))) throw new Revert('TypeError: Type ' + describeVal(v) + ' is not implicitly convertible to expected type address', 'type');
        if (/^uint/.test(t.name) && v < 0n) throw new Revert('TypeError: a negative number can\'t go in a ' + t.name, 'type');
      }
      return v;
    }
    function describeVal(v) { return typeof v === 'bigint' ? 'int_const ' + v : typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? (/^0x[0-9a-fA-F]{40}$/.test(v) ? 'address' : 'literal_string "' + v + '"') : 'value'; }
    function arith(op, a, b, t, ctx) {
      if (op === '+' && typeof a === 'string' && typeof b === 'string') throw new Revert('TypeError: Operator + not compatible with types string. Use string.concat(a, b)', 'type');
      if (typeof a !== 'bigint' || typeof b !== 'bigint') throw new Revert('TypeError: Operator ' + op + ' not compatible with types ' + describeVal(a) + ' and ' + describeVal(b), 'type');
      var r;
      switch (op) {
        case '+': r = a + b; break; case '-': r = a - b; break; case '*': r = a * b; break;
        case '/': if (b === 0n) throw new Revert('Division or modulo by zero', 'panic'); r = a / b; break;
        case '%': if (b === 0n) throw new Revert('Division or modulo by zero', 'panic'); r = a % b; break;
        case '**': if (b < 0n) throw new Revert('negative exponent', 'panic'); r = a ** b; break;
        case '&': r = a & b; break; case '|': r = a | b; break; case '^': r = a ^ b; break; case '<<': r = a << b; break; case '>>': r = a >> b; break;
      }
      return checkRange(r, t || { k: 'elem', name: a < 0n || b < 0n ? 'int256' : 'uint256' }, ctx.unchecked);
    }
    function binop(n, ctx) {
      if (n.op === '&&') return truthy(evalE(n.a, ctx)) && truthy(evalE(n.b, ctx));
      if (n.op === '||') return truthy(evalE(n.a, ctx)) || truthy(evalE(n.b, ctx));
      var a = evalE(n.a, ctx), b = evalE(n.b, ctx);
      switch (n.op) {
        case '==': if (typeof a === 'string' && typeof b === 'string' && !/^0x/.test(a + b)) throw new Revert('TypeError: Operator == not compatible with types string memory. Compare with keccak256(bytes(a)) == keccak256(bytes(b))', 'type'); return typeof a === 'string' ? a.toLowerCase() === String(b).toLowerCase() : a === b;
        case '!=': return typeof a === 'string' ? a.toLowerCase() !== String(b).toLowerCase() : a !== b;
        case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
      }
      var t = typeOfExpr(n.a, ctx) || typeOfExpr(n.b, ctx);
      return arith(n.op, a, b, t, ctx);
    }
    function typeOfExpr(e, ctx) {
      if (e.t === 'name') { var sc = ctx.find(e.name); if (sc && sc.types) return sc.types.get(e.name); if (ctx.inst.stateTypes.has(e.name)) return ctx.inst.stateTypes.get(e.name); }
      if (e.t === 'index' || e.t === 'member') { try { return lref(e, ctx).type; } catch (x) { return null; } }
      return null;
    }
    function hashOf(s) { var h1 = 0x811c9dc5, out = ''; for (var r = 0; r < 8; r++) { for (var i = 0; i < s.length; i++) { h1 ^= s.charCodeAt(i) + r; h1 = Math.imul(h1, 16777619) >>> 0; } out += h1.toString(16).padStart(8, '0'); } return '0x' + out; }
    function memberGet(n, ctx) {
      var o = evalE(n.obj, ctx), name = n.name;
      if (o && o.msg) { if (name === 'sender') return ctx.sender; if (name === 'value') return ctx.value; if (name === 'data') return '0x'; if (name === 'sig') return '0x00000000'; }
      if (o && o.block) { if (name === 'timestamp') return timestamp; if (name === 'number') return blockNum; if (name === 'chainid') return 1n; if (name === 'coinbase') return '0x0000000000000000000000000000000000000000'; }
      if (o && o.tx && name === 'origin') return ctx.origin || ctx.sender;
      if (o && o.thisRef) { if (name === 'balance') return bal(ctx.inst.addr); }
      if (o && o.typeinfo) { var t = o.typeinfo; if (t.k === 'elem') { var b = BigInt(bits(t.name)); if (name === 'max') return /^uint/.test(t.name) ? (1n << b) - 1n : (1n << (b - 1n)) - 1n; if (name === 'min') return /^uint/.test(t.name) ? 0n : -(1n << (b - 1n)); } if (t.k === 'contract' && name === 'name') return t.name; }
      if (o && o.enumT) { var ix = o.enumT.vals.indexOf(name); if (ix < 0) throw new Revert('TypeError: Member "' + name + '" not found in enum ' + o.enumT.name, 'type'); return BigInt(ix); }
      if (o && o.struct) return lref(n, ctx).get();
      if (o && o.fnref) { if (name === 'selector') return '0x' + hashOf(o.fnref).slice(2, 10); }
      if (Array.isArray(o)) { if (name === 'length') return BigInt(o.length); if (name === 'push' || name === 'pop') return { arrMethod: name, arr: o, node: n }; }
      if (typeof o === 'string' && /^0x[0-9a-fA-F]{40}$/.test(o)) { if (name === 'balance') return bal(o); if (name === 'transfer' || name === 'send' || name === 'call') return { addrMethod: name, addr: o }; if (name === 'code') return '0x'; }
      if (o && o.console) return { consoleLog: true };
      if (o && o.abi) return { abiFn: name };
      if (o && o.stringT && name === 'concat') return { strConcat: true };
      if (o && o.contractT) return { contractStatic: o.contractT, member: name };
      if (o && o.bytesOf !== undefined && name === 'length') return BigInt(o.bytesOf.length);
      if (typeof o === 'string' && name === 'length') throw new Revert('TypeError: Member "length" not found for string. Use bytes(s).length', 'type');
      // calling another deployed contract: addr.method
      if (typeof o === 'string' && instances.some(function (x) { return x.addr.toLowerCase() === o.toLowerCase(); })) return { extCall: o, name: name };
      throw new Revert('TypeError: Member "' + name + '" not found', 'type');
    }
    function callE(n, ctx, opts) {
      var f = n.f;
      if (f.t === 'member' && f.obj.t === 'name' && f.obj.name === 'super') {
        var bf0 = ctx.inst.baseFuncs(f.name, ctx.fn && ctx.fn.owner);
        if (!bf0) throw new Revert('TypeError: Member "' + f.name + '" not found in base contracts', 'type');
        return callInternal(ctx.inst, bf0, n.args.map(function (a) { return evalE(a, ctx); }), ctx);
      }
      var withOpts = null;
      if (f.t === 'withopts') { withOpts = {}; for (var k in f.opts) withOpts[k] = evalE(f.opts[k], ctx); f = f.e; }
      var callee = evalE(f, ctx);
      var argv = function () { return n.args.map(function (a) { return evalE(a, ctx); }); };
      if (callee && callee.builtin) {
        var b = callee.builtin;
        if (b === 'require') { var c = evalE(n.args[0], ctx); if (!truthy(c)) { var msg = n.args[1] ? evalE(n.args[1], ctx) : ''; throw new Revert(msg, 'require'); } return undefined; }
        if (b === 'assert') { if (!truthy(evalE(n.args[0], ctx))) throw new Revert('Assertion failed (assert)', 'panic'); return undefined; }
        if (b === 'revert') { throw new Revert(n.args[0] ? evalE(n.args[0], ctx) : '', 'revert'); }
        if (b === 'keccak256' || b === 'sha256') { var x = evalE(n.args[0], ctx); return hashOf(b + ':' + (x && x.bytesOf !== undefined ? x.bytesOf : show(x))); }
        if (b === 'payable') return evalE(n.args[0], ctx);
        if (b === 'addmod') { var av = argv(); return (av[0] + av[1]) % av[2]; }
        if (b === 'mulmod') { var mv = argv(); return (mv[0] * mv[1]) % mv[2]; }
        if (b === 'gasleft') return 30000000n;
      }
      if (callee && callee.typecast) {
        var tc = callee.typecast, v = evalE(n.args[0], ctx);
        if (tc === 'address') { if (v && v.thisRef) return ctx.inst.addr; if (typeof v === 'bigint') return '0x' + v.toString(16).padStart(40, '0'); return v; }
        if (/int/.test(tc)) { if (typeof v === 'boolean') throw new Revert('TypeError: Explicit type conversion not allowed from bool to ' + tc, 'type'); if (typeof v === 'string' && /^0x/.test(v)) return BigInt(v); if (typeof v !== 'bigint') throw new Revert('TypeError: Explicit type conversion not allowed to ' + tc, 'type'); var bb = BigInt(bits(tc)); if (/^uint/.test(tc)) return ((v % (1n << bb)) + (1n << bb)) % (1n << bb); var m = 1n << bb; return ((v + (m >> 1n)) % m + m) % m - (m >> 1n); }
        if (tc === 'bytes') return { bytesOf: typeof v === 'string' ? v : show(v) };
        if (tc === 'string') return v && v.bytesOf !== undefined ? v.bytesOf : v;
        if (/^bytes\d+$/.test(tc)) return typeof v === 'string' ? v : '0x' + v.toString(16);
        return v;
      }
      if (callee && callee.consoleLog) { var la = argv(); var text; if (typeof la[0] === 'string' && /%[sdi]/.test(la[0]) && !/^0x[0-9a-fA-F]{40}$/.test(la[0])) { var ai = 1; text = la[0].replace(/%[sdi]/g, function () { var v2 = la[ai++]; return typeof v2 === 'string' ? v2 : show(v2); }); text += la.slice(ai).map(function (x) { return ' ' + (typeof x === 'string' ? x : show(x)); }).join(''); } else text = la.map(function (x) { return typeof x === 'string' ? x : show(x); }).join(' '); write('  ' + text + '\n'); return undefined; }
      if (callee && callee.abiFn) { var aa = argv(); if (callee.abiFn === 'encodePacked' || callee.abiFn === 'encode') return { bytesOf: aa.map(function (x) { return x && x.bytesOf !== undefined ? x.bytesOf : typeof x === 'string' ? x : show(x); }).join(callee.abiFn === 'encode' ? '|' : '') }; }
      if (callee && callee.strConcat) return argv().map(function (x) { return x && x.bytesOf !== undefined ? x.bytesOf : x; }).join('');
      if (callee && callee.arrMethod) {
        var arr = callee.arr, ref = lref(callee.node.obj, ctx);
        if (ctx.view && ref.stateVar) throw new Revert('TypeError: view function can\'t change state (push/pop)', 'type');
        if (arr.fixed) throw new Revert('TypeError: Member "' + callee.arrMethod + '" not found for fixed-size arrays', 'type');
        if (callee.arrMethod === 'push') { var pv = n.args.length ? evalE(n.args[0], ctx) : defaultOf(arr.type && arr.type.el, ctx); arr.push(pv); return undefined; }
        if (!arr.length) throw new Revert('Popping from an empty array', 'panic');
        arr.pop(); return undefined;
      }
      if (callee && callee.addrMethod) {
        var amt = evalE(n.args[0], ctx);
        if (callee.addrMethod === 'call') { amt = withOpts && withOpts.value || 0n; }
        if (bal(ctx.inst.addr) < amt) { if (callee.addrMethod === 'transfer') throw new Revert('Not enough ether in the contract to transfer', 'revert'); return callee.addrMethod === 'call' ? { tuple: true, items: [false, ''] } : false; }
        setBal(ctx.inst.addr, bal(ctx.inst.addr) - amt); setBal(callee.addr, bal(callee.addr) + amt);
        var tgt = instances.filter(function (x) { return x.addr.toLowerCase() === callee.addr.toLowerCase(); })[0];
        if (tgt && (tgt.funcs.receive || tgt.funcs.fallback)) callFunction(tgt, (tgt.funcs.receive || tgt.funcs.fallback)[0], [], ctx.inst.addr, amt, ctx.origin || ctx.sender);
        return callee.addrMethod === 'transfer' ? undefined : callee.addrMethod === 'call' ? { tuple: true, items: [true, ''] } : true;
      }
      if (callee && callee.errT && errorsDefs[callee.errT]) return { customErr: callee.errT, args: argv() };
      if (callee && callee.structT) { var sd = callee.structT, o = { struct: sd.name, f: new Map() }; if (n.args.named) n.args.named.forEach(function (na) { o.f.set(na.k, evalE(na.v, ctx)); }); else { if (n.args.length !== sd.fields.length) throw new Revert('TypeError: Wrong argument count for struct constructor: ' + n.args.length + ' arguments given but expected ' + sd.fields.length, 'type'); sd.fields.forEach(function (fd, i) { o.f.set(fd.name, coerceAssign(evalE(n.args[i], ctx), fd.type, ctx)); }); } return o; }
      if (callee && callee.contractT) { var ca = evalE(n.args[0], ctx); return ca; }
      if (callee && callee.extCall) {
        var target = instances.filter(function (x) { return x.addr.toLowerCase() === callee.extCall.toLowerCase(); })[0];
        var efs = target.funcs[callee.name];
        if (!efs) { if (target.publicVars[callee.name]) return target.state.get(callee.name); throw new Revert('TypeError: Member "' + callee.name + '" not found in contract ' + target.name, 'type'); }
        var ef = efs.filter(function (x) { return x.params.length === n.args.length; })[0] || efs[0];
        if (ef.vis === 'private' || ef.vis === 'internal') throw new Revert('TypeError: Member "' + callee.name + '" not visible (it is ' + ef.vis + ')', 'type');
        return callFunction(target, ef, argv(), ctx.inst.addr, withOpts && withOpts.value || 0n, ctx.origin || ctx.sender);
      }
      if (callee && callee.fnref) {
        var fs = ctx.inst.funcs[callee.fnref];
        var fn = fs.filter(function (x) { return x.params.length === n.args.length; })[0];
        if (!fn) throw new Revert('TypeError: Wrong argument count for function call: ' + n.args.length + ' arguments given but expected ' + fs[0].params.length, 'type');
        if (ctx.view && fn.mut !== 'view' && fn.mut !== 'pure') throw new Revert('TypeError: Function declared as ' + ctx.fn.mut + ', but it calls ' + fn.name + ', which can change state', 'type');
        return callInternal(ctx.inst, fn, argv(), ctx);
      }
      if (f.t === 'member' && f.obj.t === 'name' && f.obj.name === 'super') {
        var bf = ctx.inst.baseFuncs(f.name, ctx.fn.owner);
        if (!bf) throw new Revert('TypeError: Member "' + f.name + '" not found in base contracts', 'type');
        return callInternal(ctx.inst, bf, argv(), ctx);
      }
      throw new Revert('TypeError: This expression is not callable', 'type');
    }
    function callInternal(inst, fn, args, parent) {
      var ctx = new Ctx(inst, parent.sender, parent.value, fn, false);
      ctx.origin = parent.origin;
      return runFunction(fn, args, ctx);
    }
    function bindParams(fn, args, ctx) {
      var sc = ctx.scopes[0]; sc.types = new Map();
      if (args.length !== fn.params.length) throw new Revert('Wrong number of inputs for ' + fn.name + ' (got ' + args.length + ', expected ' + fn.params.length + ')', 'input');
      fn.params.forEach(function (p, i) { var v = coerceAssign(args[i], p.type, ctx); if (p.type.k === 'array' || p.type.k === 'struct') v = deepCopy(v); if (p.name) { sc.set(p.name, v); sc.types.set(p.name, p.type); } });
      fn.rets.forEach(function (r) { if (r.name) { sc.set(r.name, defaultOf(r.type, ctx)); sc.types.set(r.name, r.type); } });
    }
    function runFunction(fn, args, ctx) {
      bindParams(fn, args, ctx);
      var depthBefore = depth; depth++;
      if (depth > 400) { depth = 0; throw new Revert('Out of gas (a function kept calling itself)', 'panic'); }
      try {
        if (!fn.body) throw new Revert('Function ' + fn.name + ' has no body (it is abstract)', 'type');
        var result;
        var runBody = function () { try { execBlock(fn.body, ctx); } catch (e) { if (e instanceof RetSig) { result = e.v; return; } throw e; } };
        // modifiers wrap the body
        var chainFn = runBody;
        for (var m = fn.mods.length - 1; m >= 0; m--) {
          (function (mod, inner) {
            var md = ctx.inst.mods[mod.name];
            if (!md) { if (defs[mod.name]) { chainFn = inner; return; } throw new Revert('DeclarationError: Undeclared modifier "' + mod.name + '"', 'type'); }
            chainFn = function () {
              var margs = mod.args.map(function (a) { return evalE(a, ctx); });
              ctx.scopes.push(new Map()); md.params.forEach(function (p, i) { ctx.scopes[ctx.scopes.length - 1].set(p.name, margs[i]); });
              var saveInner = ctx.placeholder; ctx.placeholder = inner;
              try { execBlock(md.body, ctx); } catch (e) { if (!(e instanceof RetSig)) throw e; } finally { ctx.placeholder = saveInner; ctx.scopes.pop(); }
            };
          })(fn.mods[m], chainFn);
        }
        chainFn();
        if (result === undefined && fn.rets.length) { var named = fn.rets.map(function (r) { return r.name ? ctx.scopes[0].get(r.name) : defaultOf(r.type, ctx); }); result = named.length === 1 ? named[0] : { tuple: true, items: named }; }
        if (result && result.tuple) result.types = fn.rets.map(function (r) { return r.type; });
        if (fn.rets.length === 1 && result !== undefined && !(result && result.tuple)) result = coerceAssign(result, fn.rets[0].type, ctx);
        return result;
      } finally { depth = depthBefore; }
    }
    var depth = 0;
    function execBlock(b, ctx) {
      var saveU = ctx.unchecked; if (b.unchecked) ctx.unchecked = true;
      ctx.scopes.push(new Map()); ctx.scopes[ctx.scopes.length - 1].types = new Map();
      try { for (var i = 0; i < b.body.length; i++) exec(b.body[i], ctx); }
      finally { ctx.scopes.pop(); ctx.unchecked = saveU; }
    }
    function exec(s, ctx) {
      tick();
      if (s.line) curLine = s.line;
      switch (s.t) {
        case 'block': execBlock(s, ctx); return;
        case 'expr': evalE(s.e, ctx); return;
        case 'decl': {
          var sc = ctx.scopes[ctx.scopes.length - 1];
          if (sc.has(s.name)) throw new Revert('DeclarationError: Identifier already declared: ' + s.name, 'type');
          var v = s.init ? evalE(s.init, ctx) : defaultOf(s.type, ctx);
          if (s.init) v = coerceAssign(v, s.type, ctx);
          if ((s.type.k === 'array' || s.type.k === 'struct') && s.loc !== 'storage' && s.init) v = deepCopy(v);
          if ((s.type.k === 'array' || s.type.k === 'struct' || s.type.k === 'elem' && (s.type.name === 'string' || s.type.name === 'bytes')) && !s.loc && ctx.fn) throw new Revert('TypeError: Data location must be "memory" or "storage" for variable ' + s.name + ' (write ' + typeName(s.type) + ' memory ' + s.name + ')', 'type');
          if (typeof v === 'bigint') v = checkRange(v, s.type, ctx.unchecked);
          sc.set(s.name, v); sc.types.set(s.name, s.type);
          return;
        }
        case 'tupledecl': { var tv = evalE(s.init, ctx); var sc2 = ctx.scopes[ctx.scopes.length - 1]; s.vars.forEach(function (vd, i) { if (vd) { sc2.set(vd.name, tv.items[i]); sc2.types.set(vd.name, vd.type); } }); return; }
        case 'if': if (truthy(evalE(s.c, ctx))) exec(s.a, ctx); else if (s.b) exec(s.b, ctx); return;
        case 'for': {
          ctx.scopes.push(new Map()); ctx.scopes[ctx.scopes.length - 1].types = new Map();
          try {
            if (s.init) exec(s.init, ctx);
            for (;;) { tick(); if (s.c && !truthy(evalE(s.c, ctx))) break; try { exec(s.body, ctx); } catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContSig)) throw e; } if (s.step) evalE(s.step, ctx); }
          } finally { ctx.scopes.pop(); }
          return;
        }
        case 'while': while (truthy(evalE(s.c, ctx))) { tick(); try { exec(s.body, ctx); } catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContSig)) throw e; } } return;
        case 'dowhile': do { tick(); try { exec(s.body, ctx); } catch (e) { if (e instanceof BreakSig) break; if (!(e instanceof ContSig)) throw e; } } while (truthy(evalE(s.c, ctx))); return;
        case 'return': throw new RetSig(s.e ? evalE(s.e, ctx) : undefined);
        case 'break': throw new BreakSig();
        case 'continue': throw new ContSig();
        case 'placeholder': if (!ctx.placeholder) throw new Revert('_; can only be used inside a modifier', 'type'); ctx.placeholder(); return;
        case 'emit': {
          var ev = events[s.name]; if (!ev) throw new Revert('DeclarationError: Undeclared event "' + s.name + '"', 'type');
          if (ctx.view) throw new Revert('TypeError: a view function can\'t emit events', 'type');
          var vals = s.args.named ? ev.params.map(function (p) { var na = s.args.named.filter(function (x) { return x.k === p.name; })[0]; return na ? evalE(na.v, ctx) : null; }) : s.args.map(function (a) { return evalE(a, ctx); });
          if (vals.length !== ev.params.length) throw new Revert('TypeError: Wrong argument count for event ' + s.name, 'type');
          logs.push('  📣 ' + s.name + '(' + ev.params.map(function (p, i) { return (p.name ? p.name + ': ' : '') + showAddr(vals[i], p.type); }).join(', ') + ')');
          return;
        }
        case 'customrevert': { var ed = errorsDefs[s.name]; if (!ed) throw new Revert('DeclarationError: Undeclared error "' + s.name + '"', 'type'); var ea = s.args.map(function (a) { return evalE(a, ctx); }); throw new Revert(s.name + '(' + ed.params.map(function (p, i) { return (p.name ? p.name + ': ' : '') + showAddr(ea[i], p.type); }).join(', ') + ')', 'custom'); }
      }
      throw new Revert('Can\'t run ' + s.t, 'type');
    }
    function showAddr(v, t) { var s = show(v, t); var nm = typeof v === 'string' && addrName(v); return nm ? s + ' (' + nm + ')' : s; }

    // ----- transactions -----
    function snapshot() { var st = instances.map(function (inst) { var m = new Map(); inst.state.forEach(function (v, k) { m.set(k, deepCopy(v)); }); return m; }); return { st: st, bal: new Map(balances), count: instances.length }; }
    function restore(s) { instances.length = s.count; instances.forEach(function (inst, i) { inst.state = s.st[i]; }); balances = s.bal; }
    function callFunction(inst, fn, args, sender, value, origin) {
      if (value > 0n && fn.mut !== 'payable') throw new Revert('The function ' + (fn.kind === 'function' ? fn.name : fn.kind) + ' is not payable, so it can\'t receive ether (add payable)', 'revert');
      if (value > 0n) { if (bal(sender) < value) throw new Revert('Sender doesn\'t have enough ether', 'revert'); setBal(sender, bal(sender) - value); setBal(inst.addr, bal(inst.addr) + value); }
      var ctx = new Ctx(inst, sender, value, fn, false); ctx.origin = origin;
      return runFunction(fn, args, ctx);
    }
    function initContract(inst, args, sender, value) {
      var ictx = new Ctx(inst, sender, value, null, false);
      inst.chain.forEach(function (c) { c.members.forEach(function (m) { if (m.t === 'state') inst.state.set(m.name, m.init ? coerceAssign(evalE(m.init, ictx), m.type, ictx) : defaultOf(m.type, ictx)); }); });
      // constructors, base first
      inst.chain.forEach(function (c) {
        var ctor = c.members.filter(function (m) { return m.t === 'func' && m.kind === 'constructor'; })[0];
        if (!ctor) return;
        var cargs = args;
        if (c !== inst.def) { var spec = null; inst.chain.forEach(function (cc) { cc.bases.forEach(function (b) { if (b.name === c.name && b.args) spec = b.args; }); }); cargs = spec ? spec.map(function (a) { return evalE(a, ictx); }) : []; }
        if (cargs.length !== ctor.params.length) throw new Revert('The constructor of ' + c.name + ' needs ' + ctor.params.length + ' input(s): add a line like deploy(' + ctor.params.map(function (p) { return p.name || typeName(p.type); }).join(', ') + ') as the first line of Input', 'input');
        if (value > 0n && ctor.mut !== 'payable' && c === inst.def) throw new Revert('The constructor is not payable', 'revert');
        var fn = Object.assign({ owner: c.name }, ctor);
        var ctx = new Ctx(inst, sender, value, fn, false);
        runFunction(fn, cargs, ctx);
      });
      if (value > 0n) { setBal(sender, bal(sender) - value); setBal(inst.addr, bal(inst.addr) + value); }
    }
    function fmtEth(w) { var neg = w < 0n; if (neg) w = -w; var whole = w / ETHER, frac = (w % ETHER).toString().padStart(18, '0').replace(/0+$/, ''); return (neg ? '-' : '') + whole + (frac ? '.' + frac : '') + ' ETH'; }
    function inputCtx() { var c = new Ctx(deployed, ACCOUNTS.alice, 0n, null, false); c.isInput = true; return c; }

    try {
      var main = contracts.filter(function (c) { return c.kind === 'contract'; }).pop();
      if (!main) return { out: '', err: 'There is no contract to deploy (only interfaces or libraries).' };
      var lines = (stdin || '').split('\n').map(function (l) { return l.replace(/\/\/.*$/, '').trim(); }).filter(Boolean);
      var deployArgs = [], deployValue = 0n, deploySender = ACCOUNTS.alice;
      if (lines.length && /^(\w+:\s*)?deploy\b/.test(lines[0])) {
        var dl = lines.shift(), dm = /^(?:(\w+):\s*)?deploy\s*(?:\{\s*value\s*:\s*([^}]+)\})?\s*\(([\s\S]*)\)\s*$/.exec(dl);
        if (!dm) throw new Revert('Write the deploy line like deploy(1, "hi")', 'input');
        if (dm[1]) deploySender = ACCOUNTS[dm[1]] || deploySender;
        var tmpInst = setupContract(main, CONTRACT_ADDR[0]);
        var dctx = new Ctx(tmpInst, deploySender, 0n, null, false); dctx.isInput = true;
        if (dm[2]) deployValue = evalE(parseExprText(dm[2]), dctx);
        deployArgs = dm[3].trim() ? splitArgs(dm[3]).map(function (a) { return evalE(parseExprText(a), dctx); }) : [];
      }
      deployed = setupContract(main, CONTRACT_ADDR[0]);
      instances.push(deployed);
      write('✓ Deployed ' + main.name + ' at ' + deployed.addr + '\n');
      var snap0 = snapshot();
      try { initContract(deployed, deployArgs, deploySender, deployValue); }
      catch (e) { if (e instanceof Revert) { restore(snap0); flushLogs(false); errOut = 'Deploy failed: ' + revertText(e); return { out: out, err: errOut }; } throw e; }
      flushLogs(true);
      lines.forEach(function (line) {
        write('> ' + line + '\n');
        var m = /^(?:(\w+)\s*:\s*)?([A-Za-z_]\w*)\s*(?:\{([^}]*)\})?\s*\(([\s\S]*)\)\s*$/.exec(line);
        if (!m) { write('  ✗ I don\'t understand this line. Write a call like setName("Ava") or bob: deposit{value: 1 ether}()\n'); return; }
        var sender = ACCOUNTS.alice;
        if (m[1]) { if (!ACCOUNTS[m[1]]) { write('  ✗ Unknown account "' + m[1] + '" (use alice, bob, carol, dave or eve)\n'); return; } sender = ACCOUNTS[m[1]]; }
        var ictx = inputCtx(); ictx.sender = sender;
        var argsTxt = m[4].trim();
        var name = m[2];
        try {
          var argVals = argsTxt ? splitArgs(argsTxt).map(function (a) { return evalE(parseExprText(a), ictx); }) : [];
          var value = 0n;
          if (m[3]) { var vm = /value\s*:\s*(.+)$/.exec(m[3].trim()); if (vm) value = evalE(parseExprText(vm[1]), ictx); }
          if (name === 'balance') { write('  ' + fmtEth(bal(argVals[0] || ACCOUNTS.alice)) + '\n'); return; }
          if (name === 'wait') { timestamp += argVals[0]; write('  ⏳ time moved forward ' + argVals[0] + ' seconds\n'); return; }
          var fs = deployed.funcs[name];
          var snap = snapshot();
          var result;
          timestamp += 12n; blockNum += 1n;
          if (!fs) {
            if (deployed.publicVars[name]) { var pv = deployed.state.get(name); var ptype = deployed.stateTypes.get(name); if (pv && pv.mapping) { var cur = pv, t = ptype; argVals.forEach(function (a) { var k = keyOf(a); cur = cur.m.has(k) ? cur.m.get(k) : defaultOf(t.val, ictx); t = t.val; }); write('  ← ' + showAddr(cur, t) + '\n'); return; } if (Array.isArray(pv) && argVals.length) { var ai = Number(argVals[0]); if (ai >= pv.length) { write('  ✗ Reverted: array index out of bounds\n'); return; } write('  ← ' + showAddr(pv[ai], ptype.el) + '\n'); return; } write('  ← ' + showAddr(pv, ptype) + '\n'); return; }
            write('  ✗ There is no public function or variable called ' + name + '\n'); return;
          }
          var fn = fs.filter(function (x) { return x.params.length === argVals.length; })[0];
          if (!fn) { write('  ✗ ' + name + ' needs ' + fs[0].params.length + ' input(s): ' + fs[0].params.map(function (p) { return typeName(p.type) + (p.name ? ' ' + p.name : ''); }).join(', ') + '\n'); return; }
          if (fn.vis === 'private' || fn.vis === 'internal') { write('  ✗ ' + name + ' is ' + fn.vis + ', so it can only be used from inside the contract\n'); return; }
          try {
            result = callFunction(deployed, fn, argVals, sender, value, sender);
            flushLogs(true);
            if (fn.rets.length) write('  ← ' + (result && result.tuple ? result.items.map(function (x, i) { return showAddr(x, fn.rets[i].type); }).join(', ') : showAddr(result, fn.rets[0].type)) + '\n');
            else if (fn.mut !== 'view' && fn.mut !== 'pure') write('  ✓ done\n');
          } catch (e) {
            if (!(e instanceof Revert)) throw e;
            restore(snap); flushLogs(false);
            if (e.kind === 'type') throw e;
            write('  ✗ ' + revertText(e) + '\n');
          }
        } catch (e) {
          if (e instanceof Revert && (e.kind === 'type' || e.kind === 'input')) { write('  ✗ ' + e.reason + (e.kind === 'type' && curLine ? ' (line ' + curLine + ')' : '') + '\n'); return; }
          if (e instanceof PErr) { write('  ✗ ' + e.message + '\n'); return; }
          throw e;
        }
      });
    } catch (e) {
      if (e instanceof Revert) errOut = (e.kind === 'type' ? '' : 'Error: ') + e.reason + (curLine ? ' (line ' + curLine + ')' : '');
      else if (e instanceof PErr) errOut = 'ParserError (line ' + e.line + '): ' + e.message;
      else if (e instanceof Timeout) errOut = 'Out of gas: your code ran for too long (is there a loop that never stops?)';
      else errOut = String(e && e.message || e);
    }
    function flushLogs(ok) { if (ok) logs.forEach(function (l) { write(l + '\n'); }); logs = []; }
    function revertText(e) { if (e.kind === 'panic') return 'Reverted (panic): ' + e.reason; if (e.kind === 'custom') return 'Reverted with error ' + e.reason; return 'Reverted' + (e.reason !== '' && e.reason !== undefined ? ': ' + show(e.reason).replace(/^"|"$/g, '') : ''); }
    function splitArgs(s) { var out2 = [], d = 0, cur = '', q = null; for (var i = 0; i < s.length; i++) { var c = s[i]; if (q) { cur += c; if (c === q) q = null; continue; } if (c === '"' || c === "'") { q = c; cur += c; continue; } if (c === '(' || c === '[' || c === '{') d++; if (c === ')' || c === ']' || c === '}') d--; if (c === ',' && !d) { out2.push(cur); cur = ''; continue; } cur += c; } if (cur.trim()) out2.push(cur); return out2; }
    function parseExprText(t) { var P2 = parse(t); return P2.expr(); }
    return { out: out, err: errOut };
  }

  G.SolidityLang = { run: run };
})();
