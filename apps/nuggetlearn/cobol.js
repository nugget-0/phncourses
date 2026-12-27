/* Learning version of COBOL (free format, like GnuCOBOL "cobc -free") for the lessons.
   IDENTIFICATION / DATA / PROCEDURE divisions, WORKING-STORAGE with PIC X / 9 / S9 / V / Z-edited pictures,
   VALUE, OCCURS tables, group items and 88-level condition names; DISPLAY, ACCEPT, MOVE, ADD, SUBTRACT,
   MULTIPLY, DIVIDE, COMPUTE, IF, EVALUATE, PERFORM (paragraphs, TIMES, UNTIL, VARYING, inline), STRING,
   INSPECT TALLYING, INITIALIZE, SET, STOP RUN and intrinsic FUNCTIONs.
   Cobol.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;
  function CErr(msg, line) { this.message = msg; this.line = line; }
  function StopRun() {}
  function GoTo(p) { this.para = p; }
  function ExitPerform() {}

  /* ---------- Lexer ---------- */
  function lex(src) {
    var toks = [], lines = src.replace(/\r/g, '').replace(/\t/g, '    ').split('\n');
    lines.forEach(function (raw, idx) {
      var line = idx + 1, s = raw;
      // fixed format: sequence numbers in columns 1-6, indicator in column 7
      if (/^[0-9 ]{6}[*\/]/.test(s) && s.length > 6 && /^\d{6}|^ {6}/.test(s)) return;
      if (/^\d{6}[ \-]/.test(s)) s = '      ' + s.slice(6);
      if (/^\s*\*>/.test(s) || /^\s*\*\s/.test(s) && /^\s*\*/.test(s) && !/^\s*\*\*/.test(s) && false) return;
      var i = 0, n = s.length;
      while (i < n) {
        var c = s[i];
        if (c === ' ') { i++; continue; }
        if (c === '*' && s[i + 1] === '>') break;
        if (c === '"' || c === "'") {
          var q = c, j = i + 1, str = '';
          for (;;) { if (j >= n) throw new CErr('a literal is missing its closing ' + q, line); if (s[j] === q) { if (s[j + 1] === q) { str += q; j += 2; continue; } break; } str += s[j++]; }
          toks.push({ k: 'str', v: str, line: line }); i = j + 1; continue;
        }
        var m;
        if ((m = /^[+-]?(\d+(\.\d+)?|\.\d+)(?![\w-])/.exec(s.slice(i))) && !(m[0][0] === '+' || m[0][0] === '-') ) {
          toks.push({ k: 'num', v: m[0], line: line }); i += m[0].length; continue;
        }
        if ((m = /^[A-Za-z0-9][A-Za-z0-9_-]*/.exec(s.slice(i)))) {
          var w = m[0];
          if (/-$/.test(w)) w = w.replace(/-+$/, '');
          toks.push({ k: /^\d+$/.test(w) ? 'num' : 'w', v: /^\d+$/.test(w) ? w : w.toUpperCase(), line: line }); i += w.length;
          if (/^(PIC|PICTURE)$/i.test(w)) {
            var pm = /^\s+(IS\s+)?(\S+)/i.exec(s.slice(i));
            if (pm) {
              var pic = pm[2], dotAfter = false;
              if (/\.$/.test(pic)) { pic = pic.slice(0, -1); dotAfter = true; }
              toks.push({ k: 'pic', v: pic, line: line }); i += pm[0].length;
              if (dotAfter) toks.push({ k: 'op', v: '.', line: line });
            }
          }
          continue;
        }
        if (s.substr(i, 2) === '**' || s.substr(i, 2) === '>=' || s.substr(i, 2) === '<=' || s.substr(i, 2) === '<>') { toks.push({ k: 'op', v: s.substr(i, 2), line: line }); i += 2; continue; }
        if ('.()+-*/=<>,:;'.indexOf(c) >= 0) {
          if (c === ',' || c === ';') { i++; continue; }
          toks.push({ k: 'op', v: c, line: line }); i++; continue;
        }
        throw new CErr('unexpected character "' + c + '"', line);
      }
    });
    toks.push({ k: 'eof', v: '', line: lines.length });
    return toks;
  }

  /* ---------- PIC handling ---------- */
  function expandPic(p) { return p.toUpperCase().replace(/(.)\((\d+)\)/g, function (m, c, n) { return c.repeat(+n); }); }
  function picInfo(pic) {
    var e = expandPic(pic), info = { pic: e, raw: pic };
    if (/[XA]/.test(e)) { info.kind = 'X'; info.len = e.length; return info; }
    info.signed = e.indexOf('S') >= 0;
    var edited = /[Z*,.$+\-B0/]|CR|DB/.test(e.replace(/^S/, '')) && !/^S?9*V?9*$/.test(e);
    var body = e.replace(/^S/, '');
    if (!edited) {
      var parts = body.split('V');
      info.kind = '9'; info.int = (parts[0].match(/9/g) || []).length; info.dec = parts[1] ? (parts[1].match(/9/g) || []).length : 0;
      info.len = info.int + info.dec;
      return info;
    }
    info.kind = 'E';
    var dp = body.indexOf('.') >= 0 ? body.indexOf('.') : body.indexOf('V');
    var intPart = dp >= 0 ? body.slice(0, dp) : body, decPart = dp >= 0 ? body.slice(dp + 1) : '';
    info.int = (intPart.match(/[9Z*$+\-]/g) || []).length; if (/^[$+\-]/.test(intPart)) info.int--;
    info.dec = (decPart.match(/9/g) || []).length;
    info.len = body.length;
    info.signed = /[+\-]|CR|DB/.test(body);
    return info;
  }
  function trunc(v, info) {
    // keep only the digits the picture can hold (high-order truncation, extra decimals dropped)
    var neg = v < 0, a = Math.abs(v), d = info.dec || 0, m = Math.pow(10, d);
    a = Math.floor(Number((a * m).toPrecision(15))) / m;
    var lim = Math.pow(10, info.int || 0);
    if (info.int !== undefined) a = a % lim;
    a = Number(a.toFixed(d));
    if (neg && !info.signed) neg = false;
    return neg ? -a : a;
  }
  function display9(v, info) {
    var a = Math.abs(v), d = info.dec, s = a.toFixed(d).replace('.', ''), digits = info.int + d;
    s = s.padStart(digits, '0').slice(-digits || 0);
    if (info.signed) s = (v < 0 ? '-' : '+') + s;
    return s;
  }
  function displayEdited(v, info) {
    var p = info.pic.replace(/^S/, ''), neg = v < 0, a = Math.abs(v);
    var dpos = p.indexOf('.'), intPic = dpos >= 0 ? p.slice(0, dpos) : p, decPic = dpos >= 0 ? p.slice(dpos + 1) : '';
    var decDigits = (decPic.match(/9/g) || []).length;
    var fixed = a.toFixed(decDigits), ip = fixed.split('.')[0], dp = fixed.split('.')[1] || '';
    // integer part: fill digit positions from the right
    var slots = intPic.split(''), out = [], digits = ip.split(''), di = digits.length - 1;
    var digitSlot = function (c) { return c === '9' || c === 'Z' || c === '*' || ((c === '$' || c === '+' || c === '-') && false); };
    var nSlots = slots.filter(function (c) { return /[9Z*]/.test(c); }).length;
    var floatCh = null;
    if (/^\$\$/.test(intPic)) floatCh = '$'; else if (/^\+\+/.test(intPic)) floatCh = '+'; else if (/^--/.test(intPic)) floatCh = '-';
    if (floatCh) { nSlots += (intPic.match(new RegExp('\\' + floatCh, 'g')) || []).length - 1; }
    var str = ip.padStart(nSlots, '0').slice(-nSlots), si = 0, started = false, res = '';
    for (var k = 0; k < slots.length; k++) {
      var c = slots[k];
      if (floatCh && c === floatCh) {
        if (k === 0) { continue; }
        var dg = str[si++];
        if (!started && dg === '0') { res += ' '; continue; }
        if (!started) { started = true; res += floatCh === '$' ? '$' : floatCh === '+' ? (neg ? '-' : '+') : (neg ? '-' : ' '); }
        res += dg; continue;
      }
      if (c === '9') { var d9 = str[si++]; started = true; res += d9; continue; }
      if (c === 'Z' || c === '*') { var dz = str[si++]; if (!started && dz === '0') { res += c === '*' ? '*' : ' '; continue; } started = true; res += dz; continue; }
      if (c === ',') { res += started ? ',' : (slots.indexOf('*') >= 0 ? '*' : ' '); continue; }
      if (c === '$') { res += '$'; continue; }
      if (c === '+') { res += neg ? '-' : '+'; continue; }
      if (c === '-') { res += neg ? '-' : ' '; continue; }
      if (c === 'B') { res += ' '; continue; }
      if (c === '0') { res += '0'; continue; }
      if (c === '/') { res += '/'; continue; }
      res += c;
    }
    if (floatCh && !started) { /* all zero */ res = res.replace(/ (?=[^ ]*$)/, floatCh === '$' ? '$' : ' '); }
    if (floatCh) res = (res.length < intPic.length ? ' ' : '') + res;
    if (dpos >= 0) {
      var dres = '', di2 = 0;
      decPic.split('').forEach(function (c) { if (c === '9' || c === 'Z') dres += dp[di2++] || '0'; else if (c === '+') dres += neg ? '-' : '+'; else if (c === '-') dres += neg ? '-' : ' '; else if (c === 'C') dres += neg ? 'CR' : '  '; else if (c === 'R') {} else dres += c; });
      res += '.' + dres;
    }
    if (!/[1-9]/.test(fixed) && /^Z+$/.test(intPic) && !decPic) res = ' '.repeat(res.length);
    return res;
  }

  /* ---------- Parser ---------- */
  function Parser(toks) { this.t = toks; this.p = 0; }
  var PP = Parser.prototype;
  PP.peek = function (o) { return this.t[this.p + (o || 0)]; };
  PP.next = function () { return this.t[this.p++]; };
  PP.isW = function (v, o) { var t = this.peek(o); return t.k === 'w' && t.v === v; };
  PP.isOp = function (v, o) { var t = this.peek(o); return t.k === 'op' && t.v === v; };
  PP.eatW = function (v) { if (this.isW(v)) { this.p++; return true; } return false; };
  PP.eatOp = function (v) { if (this.isOp(v)) { this.p++; return true; } return false; };
  PP.fail = function (exp) { var t = this.peek(); throw new CErr('syntax error, unexpected ' + (t.k === 'eof' ? 'end of file' : '"' + t.v + '"') + (exp ? ', expecting ' + exp : ''), t.line); };
  PP.expectW = function (v) { if (!this.eatW(v)) this.fail(v); };
  PP.dot = function () { this.eatOp('.'); };
  var VERBS = { ACCEPT: 1, ADD: 1, CALL: 1, COMPUTE: 1, CONTINUE: 1, DISPLAY: 1, DIVIDE: 1, ELSE: 1, EVALUATE: 1, EXIT: 1, GOBACK: 1, GO: 1, IF: 1, INITIALIZE: 1, INSPECT: 1, MOVE: 1, MULTIPLY: 1, PERFORM: 1, SET: 1, STOP: 1, STRING: 1, SUBTRACT: 1, UNSTRING: 1, WHEN: 1, 'END-IF': 1, 'END-EVALUATE': 1, 'END-PERFORM': 1, 'END-STRING': 1, 'END-COMPUTE': 1, 'END-ADD': 1, 'END-SUBTRACT': 1, 'END-MULTIPLY': 1, 'END-DIVIDE': 1, 'END-ACCEPT': 1, 'END-DISPLAY': 1, 'NOT': 0 };
  PP.program = function () {
    var prog = { items: [], paras: [], body: [] };
    // skip to DATA / PROCEDURE divisions
    while (this.peek().k !== 'eof' && !(this.isW('DATA') && this.isW('DIVISION', 1)) && !(this.isW('PROCEDURE') && this.isW('DIVISION', 1))) this.p++;
    if (this.isW('DATA')) {
      this.p += 2; this.dot();
      while (this.peek().k !== 'eof' && !(this.isW('PROCEDURE') && this.isW('DIVISION', 1))) {
        if (this.isW('WORKING-STORAGE') || this.isW('LOCAL-STORAGE') || this.isW('FILE') || this.isW('LINKAGE')) { this.p++; this.expectW('SECTION'); this.dot(); continue; }
        if (this.peek().k === 'num') { prog.items.push(this.dataItem()); continue; }
        this.fail('a level number like 01');
      }
    }
    if (!this.isW('PROCEDURE')) throw new CErr('PROCEDURE DIVISION is missing', this.peek().line);
    this.p += 2;
    while (!this.isOp('.') && this.peek().k !== 'eof') this.p++;
    this.dot();
    // paragraphs
    var cur = { name: null, stmts: [], line: this.peek().line };
    prog.paras.push(cur);
    while (this.peek().k !== 'eof') {
      if (this.isW('END') && this.isW('PROGRAM', 1)) { while (this.peek().k !== 'eof') this.p++; break; }
      // paragraph or section header: WORD .  or WORD SECTION .
      if (this.peek().k === 'w' && !VERBS.hasOwnProperty(this.peek().v) && (this.isOp('.', 1) || (this.isW('SECTION', 1) && this.isOp('.', 2)))) {
        var nm = this.next().v; if (this.isW('SECTION')) this.p++; this.dot();
        cur = { name: nm, stmts: [], line: this.peek(-1).line };
        prog.paras.push(cur); continue;
      }
      var list = this.stmts({});
      cur.stmts = cur.stmts.concat(list);
      if (this.isOp('.')) this.p++;
      else if (!list.length) this.fail('a statement');
    }
    return prog;
  };
  PP.dataItem = function () {
    var lvT = this.next(), lvl = +lvT.v, line = lvT.line, name = 'FILLER';
    if (this.peek().k === 'w' && !['PIC', 'PICTURE', 'VALUE', 'VALUES', 'OCCURS', 'REDEFINES'].includes(this.peek().v)) name = this.next().v;
    var item = { lvl: lvl, name: name, pic: null, value: null, occurs: null, line: line, values88: null };
    while (!this.isOp('.') && this.peek().k !== 'eof') {
      if (this.eatW('PIC') || this.eatW('PICTURE')) {
        this.eatW('IS');
        if (this.peek().k === 'pic') { item.pic = this.next().v; continue; }
        var s = '';
        // gather picture tokens until a keyword or the final period
        while (!(this.isOp('.') && (this.peek(1).k !== 'num' || this.peek(1).line !== this.peek().line)) && this.peek().k !== 'eof' && !(this.peek().k === 'w' && ['VALUE', 'VALUES', 'OCCURS', 'USAGE', 'COMP', 'COMP-3', 'BINARY', 'DISPLAY', 'SIGN', 'JUSTIFIED', 'JUST'].indexOf(this.peek().v) >= 0)) {
          var t = this.next();
          s += t.v;
          if (t.line !== this.peek().line) break;
        }
        item.pic = s; continue;
      }
      if (this.eatW('VALUE') || this.eatW('VALUES')) {
        this.eatW('IS'); this.eatW('ARE');
        if (lvl === 88) { var vals = []; while (!this.isOp('.') && this.peek().k !== 'eof') { var v1 = this.literal(); if (this.eatW('THRU') || this.eatW('THROUGH')) vals.push({ lo: v1, hi: this.literal() }); else vals.push({ v: v1 }); } item.values88 = vals; continue; }
        item.value = this.literal(); continue;
      }
      if (this.eatW('OCCURS')) { item.occurs = +this.next().v; this.eatW('TIMES'); continue; }
      if (this.eatW('INDEXED')) { this.eatW('BY'); this.next(); continue; }
      this.p++;
    }
    this.dot();
    return item;
  };
  PP.literal = function () {
    var t = this.next();
    if (t.k === 'str') return { s: t.v };
    if (t.k === 'num') return { n: parseFloat(t.v), raw: t.v };
    if (t.k === 'op' && (t.v === '-' || t.v === '+') && this.peek().k === 'num') { var n = this.next(); return { n: parseFloat(t.v + n.v), raw: t.v + n.v }; }
    if (t.k === 'w') {
      if (/^(ZERO|ZEROS|ZEROES)$/.test(t.v)) return { fig: 'ZERO' };
      if (/^(SPACE|SPACES)$/.test(t.v)) return { fig: 'SPACE' };
      if (/^(HIGH-VALUE|HIGH-VALUES)$/.test(t.v)) return { fig: 'HIGH' };
      if (/^(LOW-VALUE|LOW-VALUES)$/.test(t.v)) return { fig: 'LOW' };
      if (t.v === 'ALL') { var l = this.literal(); l.all = true; return l; }
    }
    this.p--; this.fail('a value');
  };
  PP.ident = function () {
    // identifier [OF group] [(subscripts)] [(start:len)]  or FUNCTION name(args)
    var t = this.peek();
    if (t.k === 'w' && t.v === 'FUNCTION') {
      this.p++; var fn = this.next().v, args = [];
      if (this.isOp('(')) { this.p++; while (!this.eatOp(')')) args.push(this.arith()); }
      return { t: 'func', name: fn, args: args, line: t.line };
    }
    if (t.k !== 'w') this.fail('a data name');
    this.p++;
    var id = { t: 'id', name: t.v, subs: null, ref: null, line: t.line };
    while (this.eatW('OF') || this.eatW('IN')) this.next();
    if (this.isOp('(')) {
      this.p++;
      var subs = [];
      while (!this.isOp(')') && !this.isOp(':')) subs.push(this.arith());
      if (this.eatOp(':')) { id.ref = { start: subs[0], len: this.isOp(')') ? null : this.arith() }; subs = null; }
      this.eatOp(')');
      id.subs = subs;
      if (this.isOp('(') && id.subs) { this.p++; var st = this.arith(); this.eatOp(':'); var ln = this.isOp(')') ? null : this.arith(); this.eatOp(')'); id.ref = { start: st, len: ln }; }
    }
    return id;
  };
  PP.operand = function () {
    var t = this.peek();
    if (t.k === 'str' || t.k === 'num' || (t.k === 'w' && /^(ZERO|ZEROS|ZEROES|SPACE|SPACES|HIGH-VALUES?|LOW-VALUES?|ALL)$/.test(t.v))) return { t: 'lit', v: this.literal() };
    if (t.k === 'op' && (t.v === '-' || t.v === '+') && this.peek(1).k === 'num') return { t: 'lit', v: this.literal() };
    return this.ident();
  };
  // arithmetic expressions
  PP.arith = function () {
    var l = this.term();
    while (this.isOp('+') || this.isOp('-')) { var o = this.next().v; l = { t: 'bin', op: o, l: l, r: this.term() }; }
    return l;
  };
  PP.term = function () { var l = this.power(); while (this.isOp('*') || this.isOp('/')) { var o = this.next().v; l = { t: 'bin', op: o, l: l, r: this.power() }; } return l; };
  PP.power = function () { var b = this.unary(); if (this.isOp('**')) { this.p++; return { t: 'bin', op: '**', l: b, r: this.power() }; } return b; };
  PP.unary = function () {
    if (this.isOp('-')) { this.p++; return { t: 'neg', e: this.unary() }; }
    if (this.isOp('+')) { this.p++; return this.unary(); }
    if (this.isOp('(')) { this.p++; var e = this.arith(); if (!this.eatOp(')')) this.fail(')'); return e; }
    return this.operand();
  };
  // conditions
  PP.cond = function () {
    var l = this.condAnd();
    while (this.isW('OR')) { this.p++; var r = this.condAnd(l); l = { t: 'or', l: l, r: r }; }
    return l;
  };
  PP.condAnd = function (prev) {
    var l = this.condNot(prev);
    while (this.isW('AND')) { this.p++; l = { t: 'and', l: l, r: this.condNot(l) }; }
    return l;
  };
  PP.condNot = function (prev) {
    if (this.isW('NOT') && !this.relAhead()) { this.p++; return { t: 'not', e: this.condNot(prev) }; }
    if (this.isOp('(')) {
      var save = this.p;
      try { this.p++; var c = this.cond(); if (this.eatOp(')')) return c; } catch (e) { /* not a condition group */ }
      this.p = save;
    }
    // abbreviated: "A = 1 OR 2" -> reuse previous subject and operator
    if (prev && prev.t === 'rel' && (this.peek().k === 'num' || this.peek().k === 'str')) { return { t: 'rel', op: prev.op, l: prev.l, r: this.arith(), neg: prev.neg }; }
    return this.relation();
  };
  PP.relAhead = function () { var t = this.peek(1); return (t.k === 'op' && /^(=|<|>|>=|<=)$/.test(t.v)) || (t.k === 'w' && /^(EQUAL|GREATER|LESS)$/.test(t.v)); };
  PP.relation = function () {
    var l = this.arith();
    this.eatW('IS');
    var neg = this.eatW('NOT');
    var op = null;
    var t = this.peek();
    if (t.k === 'op' && ['=', '<', '>', '>=', '<=', '<>'].indexOf(t.v) >= 0) { this.p++; op = t.v; }
    else if (this.eatW('EQUAL')) { this.eatW('TO'); op = '='; }
    else if (this.eatW('GREATER')) { this.eatW('THAN'); if (this.eatW('OR')) { this.expectW('EQUAL'); this.eatW('TO'); op = '>='; } else op = '>'; }
    else if (this.eatW('LESS')) { this.eatW('THAN'); if (this.eatW('OR')) { this.expectW('EQUAL'); this.eatW('TO'); op = '<='; } else op = '<'; }
    else if (this.eatW('NUMERIC')) return { t: 'class', cls: 'NUMERIC', e: l, neg: neg };
    else if (this.eatW('ALPHABETIC')) return { t: 'class', cls: 'ALPHABETIC', e: l, neg: neg };
    else if (this.eatW('POSITIVE')) return { t: 'sign', s: 1, e: l, neg: neg };
    else if (this.eatW('NEGATIVE')) return { t: 'sign', s: -1, e: l, neg: neg };
    else if (this.eatW('ZERO')) return { t: 'sign', s: 0, e: l, neg: neg };
    else { if (neg) this.p--; return { t: 'condname', e: l }; }
    return { t: 'rel', op: op, l: l, r: this.arith(), neg: neg };
  };
  // statements
  var STOPS = ['ELSE', 'WHEN', 'END-IF', 'END-EVALUATE', 'END-PERFORM', 'END-STRING', 'END-COMPUTE', 'END-ADD', 'END-SUBTRACT', 'END-MULTIPLY', 'END-DIVIDE', 'END-ACCEPT', 'END-DISPLAY', 'NOT', 'END-READ', 'END-INSPECT'];
  PP.stmts = function (opts) {
    var list = [];
    for (;;) {
      var t = this.peek();
      if (t.k === 'eof' || (t.k === 'op' && t.v === '.')) break;
      if (t.k === 'w' && STOPS.indexOf(t.v) >= 0) break;
      if (t.k === 'w' && !VERBS[t.v]) {
        if (this.isOp('.', 1) || (this.isW('SECTION', 1))) break;
        throw new CErr('"' + t.v + '" is not a COBOL verb (statements start with words like DISPLAY, MOVE, ADD, IF, PERFORM)', t.line);
      }
      list.push(this.stmt());
    }
    return list;
  };
  PP.idList = function (stopWords) { var out = []; while (this.peek().k === 'w' && stopWords.indexOf(this.peek().v) < 0 && !VERBS[this.peek().v]) { out.push(this.ident()); if (this.eatW('ROUNDED')) out[out.length - 1].rounded = true; } return out; };
  PP.operandList = function (stopWords) { var out = []; while (!(this.peek().k === 'w' && (stopWords.indexOf(this.peek().v) >= 0 || VERBS[this.peek().v])) && !this.isOp('.') && this.peek().k !== 'eof') out.push(this.operand()); return out; };
  PP.sizeErr = function (s) {
    if (this.isW('ON') && this.isW('SIZE', 1)) { this.p += 2; this.expectW('ERROR'); s.onErr = this.stmts({}); }
    else if (this.isW('SIZE') && this.isW('ERROR', 1)) { this.p += 2; s.onErr = this.stmts({}); }
    if (this.isW('NOT') && (this.isW('ON', 1) || this.isW('SIZE', 1))) { this.p++; this.eatW('ON'); this.expectW('SIZE'); this.expectW('ERROR'); s.notErr = this.stmts({}); }
  };
  PP.stmt = function () {
    var t = this.next(), line = t.line, v = t.v, s, self = this;
    switch (v) {
      case 'DISPLAY': {
        var items = [], noAdv = false;
        while (!this.isOp('.') && this.peek().k !== 'eof' && !(this.peek().k === 'w' && (VERBS[this.peek().v] || STOPS.indexOf(this.peek().v) >= 0 || this.peek().v === 'UPON' || this.peek().v === 'WITH' || this.peek().v === 'NO'))) items.push(this.operand());
        if (this.eatW('UPON')) this.next();
        if (this.eatW('WITH') || this.isW('NO')) { this.expectW('NO'); this.expectW('ADVANCING'); noAdv = true; }
        this.eatW('END-DISPLAY');
        return { t: 'display', items: items, noAdv: noAdv, line: line };
      }
      case 'ACCEPT': { var id = this.ident(); var from = null; if (this.eatW('FROM')) from = this.next().v; this.eatW('END-ACCEPT'); return { t: 'accept', id: id, from: from, line: line }; }
      case 'MOVE': { var src = this.operand(); if (this.eatW('CORRESPONDING') || this.eatW('CORR')) {} this.expectW('TO'); return { t: 'move', src: src, dst: this.idList([]), line: line }; }
      case 'ADD': {
        var srcs = this.operandList(['TO', 'GIVING']);
        s = { t: 'add', srcs: srcs, line: line };
        if (this.eatW('TO')) s.to = this.operandList(['GIVING', 'ON', 'SIZE', 'NOT', 'ROUNDED']).map(function (x) { if (self.eatW('ROUNDED')) x.rounded = true; return x; });
        if (this.eatW('GIVING')) s.giving = this.idList(['ON', 'SIZE', 'NOT']);
        this.sizeErr(s); this.eatW('END-ADD'); return s;
      }
      case 'SUBTRACT': {
        s = { t: 'sub', srcs: this.operandList(['FROM']), line: line };
        this.expectW('FROM'); s.from = this.operandList(['GIVING', 'ON', 'SIZE', 'NOT', 'ROUNDED']);
        if (this.eatW('ROUNDED')) s.from[s.from.length - 1].rounded = true;
        if (this.eatW('GIVING')) s.giving = this.idList(['ON', 'SIZE', 'NOT']);
        this.sizeErr(s); this.eatW('END-SUBTRACT'); return s;
      }
      case 'MULTIPLY': {
        s = { t: 'mul', a: this.operand(), line: line }; this.expectW('BY');
        s.b = this.operandList(['GIVING', 'ON', 'SIZE', 'NOT', 'ROUNDED']);
        if (this.eatW('ROUNDED')) s.b[s.b.length - 1].rounded = true;
        if (this.eatW('GIVING')) s.giving = this.idList(['ON', 'SIZE', 'NOT']);
        this.sizeErr(s); this.eatW('END-MULTIPLY'); return s;
      }
      case 'DIVIDE': {
        s = { t: 'div', a: this.operand(), line: line };
        if (this.eatW('INTO')) s.into = true; else this.expectW('BY');
        s.b = this.operandList(['GIVING', 'REMAINDER', 'ON', 'SIZE', 'NOT', 'ROUNDED']);
        if (this.eatW('ROUNDED')) s.b[s.b.length - 1].rounded = true;
        if (this.eatW('GIVING')) s.giving = this.idList(['REMAINDER', 'ON', 'SIZE', 'NOT']);
        if (this.eatW('REMAINDER')) s.rem = this.ident();
        this.sizeErr(s); this.eatW('END-DIVIDE'); return s;
      }
      case 'COMPUTE': {
        var targets = this.idList([]);
        if (!this.eatOp('=') && !this.eatW('EQUAL')) this.fail('=');
        s = { t: 'compute', targets: targets, e: this.arith(), line: line };
        this.sizeErr(s); this.eatW('END-COMPUTE'); return s;
      }
      case 'IF': {
        var c = this.cond(); this.eatW('THEN');
        var a = this.stmts({}), b = null;
        if (this.eatW('ELSE')) b = this.stmts({});
        this.eatW('END-IF');
        return { t: 'if', c: c, a: a, b: b, line: line };
      }
      case 'EVALUATE': {
        var subs = [this.isW('TRUE') ? (this.p++, { t: 'true' }) : this.isW('FALSE') ? (this.p++, { t: 'false' }) : this.arith()];
        while (this.eatW('ALSO')) subs.push(this.isW('TRUE') ? (this.p++, { t: 'true' }) : this.arith());
        var whens = [], other = null, pendingGroups = [];
        while (this.isW('WHEN')) {
          this.p++;
          if (this.eatW('OTHER')) { other = this.stmts({}); continue; }
          var groups = [];
          do {
            var sels = [];
            subs.forEach(function (sub, si) {
              if (si > 0) self.expectW('ALSO');
              if (self.eatW('ANY')) { sels.push({ any: true }); return; }
              if (sub.t === 'true' || sub.t === 'false') { sels.push({ cond: self.cond() }); return; }
              var neg = self.eatW('NOT');
              var lo = self.arith(), hi = null;
              if (self.eatW('THRU') || self.eatW('THROUGH')) hi = self.arith();
              sels.push({ lo: lo, hi: hi, neg: neg });
            });
            groups.push(sels);
          } while (this.isW('WHEN') && !this.isW('OTHER', 1) && this.nextWhenIsEmptyBranch());
          var wbody = this.stmts({});
          if (!wbody.length && this.isW('WHEN') && !this.isW('OTHER', 1)) { pendingGroups = pendingGroups.concat(groups); continue; }
          whens.push({ groups: pendingGroups.concat(groups), body: wbody }); pendingGroups = [];
        }
        this.expectW('END-EVALUATE');
        return { t: 'evaluate', subs: subs, whens: whens, other: other, line: line };
      }
      case 'PERFORM': {
        s = { t: 'perform', line: line };
        if (this.peek().k === 'w' && !/^(UNTIL|VARYING|WITH|TEST)$/.test(this.peek().v) && !VERBS[this.peek().v] && !(this.peek(1).k === 'w' && this.peek(1).v === 'TIMES')) {
          s.para = this.next().v;
          if (this.eatW('THRU') || this.eatW('THROUGH')) s.thru = this.next().v;
        }
        if (this.eatW('WITH')) { this.expectW('TEST'); s.testAfter = this.next().v === 'AFTER'; }
        else if (this.eatW('TEST')) { s.testAfter = this.next().v === 'AFTER'; }
        if (this.peek().k !== 'eof' && this.isW('TIMES', 1)) { s.times = this.operand(); this.p++; }
        if (this.eatW('VARYING')) {
          s.vary = this.ident(); this.expectW('FROM'); s.from = this.arith(); this.expectW('BY'); s.by = this.arith(); this.expectW('UNTIL'); s.until = this.cond();
        } else if (this.eatW('UNTIL')) s.until = this.cond();
        if (!s.para) { s.body = this.stmts({}); this.expectW('END-PERFORM'); }
        return s;
      }
      case 'GO': { this.eatW('TO'); return { t: 'goto', para: this.next().v, line: line }; }
      case 'STOP': { this.expectW('RUN'); return { t: 'stop', line: line }; }
      case 'GOBACK': return { t: 'stop', line: line };
      case 'EXIT': { if (this.eatW('PERFORM')) { this.eatW('CYCLE'); return { t: 'exitperf', line: line }; } if (this.eatW('PROGRAM') || this.eatW('PARAGRAPH') || this.eatW('SECTION')) {} return { t: 'nop' }; }
      case 'CONTINUE': return { t: 'nop' };
      case 'INITIALIZE': return { t: 'init', ids: this.idList([]), line: line };
      case 'SET': { var ids = this.idList(['TO', 'UP', 'DOWN']); if (this.eatW('TO')) { if (this.eatW('TRUE')) return { t: 'settrue', ids: ids, line: line }; if (this.eatW('FALSE')) return { t: 'setfalse', ids: ids, line: line }; return { t: 'move', src: this.operand(), dst: ids, line: line }; } var up = this.eatW('UP'); if (!up) this.expectW('DOWN'); this.expectW('BY'); return { t: up ? 'add' : 'sub', srcs: [this.operand()], to: ids, from: ids, line: line }; }
      case 'STRING': {
        var parts = [];
        while (!this.isW('INTO')) {
          var grp = this.operandList(['DELIMITED', 'INTO']);
          var delim = 'SIZE';
          if (this.eatW('DELIMITED')) { this.eatW('BY'); delim = this.eatW('SIZE') ? 'SIZE' : this.operand(); }
          grp.forEach(function (g) { parts.push({ e: g, delim: delim }); });
        }
        this.expectW('INTO'); var into = this.ident(), ptr = null;
        if (this.eatW('WITH') || this.isW('POINTER')) { this.expectW('POINTER'); ptr = this.ident(); }
        if (this.isW('ON') && this.isW('OVERFLOW', 1)) { this.p += 2; this.stmts({}); }
        this.eatW('END-STRING');
        return { t: 'string', parts: parts, into: into, ptr: ptr, line: line };
      }
      case 'INSPECT': {
        var target = this.ident(); s = { t: 'inspect', target: target, line: line };
        if (this.eatW('TALLYING')) { s.tally = this.ident(); this.expectW('FOR'); if (this.eatW('ALL')) s.mode = 'ALL'; else if (this.eatW('LEADING')) s.mode = 'LEADING'; else if (this.eatW('CHARACTERS')) s.mode = 'CHARS'; if (s.mode !== 'CHARS') s.what = this.operand(); }
        if (this.eatW('REPLACING')) { s.rmode = this.eatW('ALL') ? 'ALL' : this.eatW('LEADING') ? 'LEADING' : this.eatW('FIRST') ? 'FIRST' : (this.eatW('CHARACTERS') ? 'CHARS' : 'ALL'); if (s.rmode !== 'CHARS') s.rfrom = this.operand(); this.expectW('BY'); s.rto = this.operand(); }
        if (this.eatW('CONVERTING')) { s.cfrom = this.operand(); this.expectW('TO'); s.cto = this.operand(); }
        this.eatW('END-INSPECT');
        return s;
      }
      case 'CALL': { this.operand(); while (!this.isOp('.') && !(this.peek().k === 'w' && VERBS[this.peek().v]) && this.peek().k !== 'eof') this.p++; return { t: 'nop' }; }
    }
    this.p--;
    throw new CErr('"' + v + '" is in the wrong place here', line);
  };
  PP.nextWhenIsEmptyBranch = function () { return false; };

  /* ---------- Runtime ---------- */
  function Interp(prog, stdin) {
    this.P = prog; this.out = ''; this.steps = 0; this.t0 = Date.now();
    var lines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    this.inp = lines; this.ip = 0; this.line = 1;
    this.data = Object.create(null);
    this.paraIdx = Object.create(null);
    var self = this;
    prog.paras.forEach(function (p, i) { if (p.name) self.paraIdx[p.name] = i; });
    this.buildData();
  }
  var IP = Interp.prototype;
  IP.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new CErr('Time limit: your program ran for too long. A PERFORM loop probably never ends (check its UNTIL).', this.line); };
  IP.buildData = function () {
    var self = this, stack = [], lastElem = null;
    this.P.items.forEach(function (it) {
      self.line = it.line;
      if (it.lvl === 88) {
        if (!lastElem) throw new CErr('88 level needs an item above it', it.line);
        self.data[it.name] = { cond88: true, parent: lastElem, values: it.values88 };
        return;
      }
      var lvl = it.lvl === 77 ? 1 : it.lvl;
      while (stack.length && stack[stack.length - 1].lvl >= lvl) stack.pop();
      var parent = stack.length ? stack[stack.length - 1] : null;
      var node = { name: it.name, lvl: lvl, parent: parent, children: [], occurs: it.occurs, line: it.line };
      if (parent) parent.children.push(node);
      if (it.pic) {
        node.info = picInfo(it.pic);
        var occ = it.occurs || (parent ? self.occOf(parent) : null);
        node.occN = occ || 0;
        var init = self.initVal(node.info, it.value);
        node.vals = occ ? Array.from({ length: occ }, function () { return init; }) : [init];
        node.initLit = it.value;
      }
      if (it.name !== 'FILLER') { if (self.data[it.name] && !self.data[it.name].dupOk) { /* allow duplicates in different groups: keep first */ } else self.data[it.name] = node; }
      if (!it.pic) node.isGroup = true;
      stack.push(node);
      lastElem = node;
      if (it.pic && it.value === null && !node.info) {}
    });
    // groups: compute occurs counts for children created before parent knew? (handled above)
  };
  IP.occOf = function (node) { for (var n = node; n; n = n.parent) if (n.occurs) return n.occurs; return null; };
  IP.initVal = function (info, lit) {
    if (!lit) return info.kind === 'X' ? ' '.repeat(info.len) : 0;
    if (lit.fig === 'ZERO') return info.kind === 'X' ? '0'.repeat(info.len) : 0;
    if (lit.fig === 'SPACE') return info.kind === 'X' ? ' '.repeat(info.len) : 0;
    if (info.kind === 'X') { var s = lit.s !== undefined ? lit.s : lit.raw; if (lit.all) { var r = ''; while (r.length < info.len) r += s; s = r; } return fitX(s, info.len); }
    return trunc(lit.n !== undefined ? lit.n : (parseFloat(lit.s) || 0), info);
  };
  function fitX(s, len) { return s.length >= len ? s.slice(0, len) : s + ' '.repeat(len - s.length); }
  IP.node = function (id) {
    var n = this.data[id.name];
    if (!n) throw new CErr('"' + id.name + '" is not defined (declare it in WORKING-STORAGE SECTION)', id.line || this.line);
    return n;
  };
  IP.subIdx = function (n, id) {
    var occ = n.cond88 ? 0 : (n.info ? n.occN : this.occOf(n));
    if (!occ) { if (id.subs && id.subs.length) throw new CErr('"' + id.name + '" is not a table (it has no OCCURS), so it can\'t have a subscript', this.line); return 0; }
    if (!id.subs || !id.subs.length) throw new CErr('"' + id.name + '" is a table: use a subscript like ' + id.name + '(1)', this.line);
    var k = Math.trunc(this.num(this.eval(id.subs[0])));
    if (k < 1 || k > occ) throw new CErr('Subscript of ' + id.name + ' out of bounds: ' + k + ' (it goes from 1 to ' + occ + ')', this.line);
    return k - 1;
  };
  // display string of a data item
  IP.dispOf = function (n, i) {
    if (n.isGroup) { var self = this; return n.children.map(function (c) { return self.dispOf(c, c.info && c.occN && !n.occurs ? null : i); }).join(''); }
    if (i === null || i === undefined) { if (n.occN) { var self2 = this; return n.vals.map(function (_, k) { return self2.dispOf(n, k); }).join(''); } i = 0; }
    var v = n.vals[i], info = n.info;
    if (info.kind === 'X') return v;
    if (info.kind === '9') return display9(v, info);
    return displayEdited(v, info);
  };
  IP.get = function (id) {
    // returns {v, n, i} where v is the value (string for X / group, number for numeric)
    var n = this.node(id);
    if (n.cond88) return { v: this.cond88(n, id) };
    var i = n.isGroup ? (this.occOf(n) && id.subs ? this.subIdx(n, id) : null) : this.subIdx(n, id);
    var v = n.isGroup ? this.dispOf(n, i) : n.vals[i];
    if (id.ref) {
      var s = n.isGroup || n.info.kind === 'X' ? v : this.dispOf(n, i), st = this.num(this.eval(id.ref.start)), len = id.ref.len ? this.num(this.eval(id.ref.len)) : s.length - st + 1;
      if (st < 1 || st > s.length) throw new CErr('Reference modification out of range: ' + id.name + '(' + st + ':...)', this.line);
      return { v: s.substr(st - 1, len), n: null };
    }
    return { v: v, n: n, i: i };
  };
  IP.cond88 = function (n88, id) {
    var p = n88.parent, i = p.info && p.occN ? this.subIdx(p, id) : 0, v = p.isGroup ? this.dispOf(p, null) : p.vals[i], self = this;
    return n88.values.some(function (c) {
      if (c.hi) { var lo = self.litVal(c.v || c.lo, p), hi = self.litVal(c.hi, p); return v >= lo && v <= hi; }
      var x = self.litVal(c.v, p);
      return typeof v === 'string' ? v.replace(/ +$/, '') === String(x).replace(/ +$/, '') : v === x;
    });
  };
  IP.litVal = function (lit, n) {
    if (lit.fig === 'ZERO') return n && n.info && n.info.kind === 'X' ? '0' : 0;
    if (lit.fig === 'SPACE') return ' ';
    if (lit.s !== undefined) return lit.s;
    return lit.n;
  };
  IP.set = function (id, val, rounded) {
    var n = this.node(id), self = this;
    if (n.cond88) throw new CErr('"' + id.name + '" is a condition name: use SET ' + id.name + ' TO TRUE', this.line);
    if (id.ref) {
      var i0 = n.isGroup ? 0 : this.subIdx(n, id), cur = n.isGroup ? this.dispOf(n, null) : n.vals[i0];
      var st = this.num(this.eval(id.ref.start)), len = id.ref.len ? this.num(this.eval(id.ref.len)) : cur.length - st + 1;
      var src = fitX(typeof val === 'string' ? val : String(val), len);
      var nv = cur.slice(0, st - 1) + src + cur.slice(st - 1 + len);
      if (n.isGroup) this.storeGroup(n, nv); else n.vals[i0] = nv;
      return;
    }
    if (n.isGroup) { this.storeGroup(n, typeof val === 'string' ? val : String(val), this.occOf(n) && id.subs ? this.subIdx(n, id) : null); return; }
    var i = this.subIdx(n, id);
    n.vals[i] = this.convert(val, n.info, rounded, id);
  };
  IP.convert = function (val, info, rounded, id) {
    if (info.kind === 'X') {
      if (typeof val === 'number') val = this.numText(val);
      return fitX(val, info.len);
    }
    var num;
    if (typeof val === 'number') num = val;
    else {
      var t = val.trim();
      if (t === '') num = 0;
      else if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) num = parseFloat(t);
      else if (/^\d+$/.test(val.replace(/ /g, '0'))) num = parseFloat(val.replace(/ /g, '0'));
      else { var digits = val.replace(/[^0-9]/g, ''); num = digits ? parseFloat(digits) : 0; }
    }
    if (rounded) { var m = Math.pow(10, info.dec || 0); num = Math.round(Number((Math.abs(num) * m).toPrecision(15))) / m * (num < 0 ? -1 : 1); }
    return trunc(num, info);
  };
  IP.numText = function (v) { var s = String(Number(v.toPrecision(15))); return s; };
  IP.storeGroup = function (n, str, idx) {
    var pos = 0, self = this;
    var fill = function (node, i) {
      node.children.forEach(function (c) {
        if (c.isGroup) { fill(c, i); return; }
        var len = c.info.len + (c.info.kind === '9' && c.info.signed ? 0 : 0);
        var reps = c.occN && !self.occOf(n) ? c.occN : 1;
        for (var r = 0; r < reps; r++) {
          var part = str.substr(pos, len); pos += len;
          var k = reps > 1 ? r : (i === null || i === undefined ? 0 : i);
          c.vals[k] = c.info.kind === 'X' ? fitX(part, len) : self.convert(part, c.info);
        }
      });
    };
    fill(n, idx);
  };
  IP.num = function (v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') { var t = v.trim(); if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return parseFloat(t); if (t === '') return 0; throw new CErr('"' + v + '" is not a number', this.line); }
    return 0;
  };
  IP.eval = function (e) {
    switch (e.t) {
      case 'lit': return this.litVal(e.v, null);
      case 'id': return this.get(e).v;
      case 'neg': return -this.num(this.eval(e.e));
      case 'bin': {
        var a = this.num(this.eval(e.l)), b = this.num(this.eval(e.r));
        switch (e.op) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b;
          case '/': if (b === 0) throw new CErr('Division by zero', this.line); return a / b;
          case '**': return Math.pow(a, b);
        }
        break;
      }
      case 'func': return this.func(e);
    }
    throw new CErr('cannot evaluate', this.line);
  };
  IP.evalStr = function (e) {
    if (e.t === 'lit') { var l = e.v; if (l.s !== undefined) return l.s; if (l.fig === 'SPACE') return ' '; if (l.fig === 'ZERO') return '0'; return l.raw; }
    if (e.t === 'id') { var g = this.get(e); if (g.n && !g.n.isGroup && g.n.info.kind !== 'X') return this.dispOf(g.n, g.i); return String(g.v); }
    var v = this.eval(e);
    return typeof v === 'number' ? this.numText(v) : v;
  };
  IP.func = function (e) {
    var self = this, A = function (i) { return self.eval(e.args[i]); }, S = function (i) { return self.evalStr(e.args[i]); };
    switch (e.name) {
      case 'TRIM': return S(0).replace(/^ +| +$/g, '');
      case 'UPPER-CASE': return S(0).toUpperCase();
      case 'LOWER-CASE': return S(0).toLowerCase();
      case 'REVERSE': return S(0).split('').reverse().join('');
      case 'LENGTH': return S(0).length;
      case 'NUMVAL': case 'NUMVAL-C': { var t = S(0).replace(/[$,\s]/g, ''); var neg = /-|CR|DB/.test(t); t = t.replace(/[-+]|CR|DB/g, ''); var n = parseFloat(t); return isNaN(n) ? 0 : (neg ? -n : n); }
      case 'MOD': { var a = this.num(A(0)), b = this.num(A(1)); return a - b * Math.floor(a / b); }
      case 'REM': { var a2 = this.num(A(0)), b2 = this.num(A(1)); return a2 % b2; }
      case 'INTEGER': return Math.floor(this.num(A(0)));
      case 'INTEGER-PART': return Math.trunc(this.num(A(0)));
      case 'SQRT': return Math.sqrt(this.num(A(0)));
      case 'ABS': return Math.abs(this.num(A(0)));
      case 'MAX': return Math.max.apply(null, e.args.map(function (x) { return self.num(self.eval(x)); }));
      case 'MIN': return Math.min.apply(null, e.args.map(function (x) { return self.num(self.eval(x)); }));
      case 'SUM': return e.args.reduce(function (s, x) { return s + self.num(self.eval(x)); }, 0);
      case 'MEAN': return e.args.reduce(function (s, x) { return s + self.num(self.eval(x)); }, 0) / e.args.length;
      case 'RANDOM': return Math.random();
      case 'ORD': return S(0).charCodeAt(0) + 1;
      case 'CHAR': return String.fromCharCode(this.num(A(0)) - 1);
      case 'CONCATENATE': return e.args.map(function (_, i) { return S(i); }).join('');
      case 'CURRENT-DATE': { var d = new Date(), p = function (x, n) { return String(x).padStart(n || 2, '0'); }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '00+0000'; }
      case 'FACTORIAL': { var f = 1; for (var i = 2; i <= this.num(A(0)); i++) f *= i; return f; }
    }
    throw new CErr('FUNCTION ' + e.name + ' is not supported in this learning version', this.line);
  };
  IP.cmpVals = function (a, b) {
    if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
    if (typeof a === 'number' && typeof b === 'string' && /^\s*[+-]?\d/.test(b)) return this.cmpVals(a, this.num(b));
    if (typeof b === 'number' && typeof a === 'string' && /^\s*[+-]?\d/.test(a)) return this.cmpVals(this.num(a), b);
    a = String(a); b = String(b);
    var n = Math.max(a.length, b.length); a = a.padEnd(n); b = b.padEnd(n);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  IP.relVal = function (e) {
    if (e.t === 'lit') { if (e.v.fig === 'SPACE') return ' '; if (e.v.fig === 'ZERO') return 0; }
    if (e.t === 'id') { var g = this.get(e); return g.v; }
    return this.eval(e);
  };
  IP.test = function (c) {
    var self = this;
    switch (c.t) {
      case 'and': return this.test(c.l) && this.test(c.r);
      case 'or': return this.test(c.l) || this.test(c.r);
      case 'not': return !this.test(c.e);
      case 'condname': {
        if (c.e.t !== 'id') throw new CErr('this isn\'t a condition', this.line);
        var n = this.node(c.e);
        if (!n.cond88) throw new CErr('"' + c.e.name + '" is not a condition (88 level). Did you forget = and a value?', this.line);
        return this.cond88(n, c.e);
      }
      case 'class': { var v = this.relVal(c.e), r; if (c.cls === 'NUMERIC') r = typeof v === 'number' || /^\d+$/.test(String(v).trim()) && String(v).trim() !== ''; else r = /^[A-Za-z ]*$/.test(String(v)); return c.neg ? !r : r; }
      case 'sign': { var x = this.num(this.relVal(c.e)), sr = c.s > 0 ? x > 0 : c.s < 0 ? x < 0 : x === 0; return c.neg ? !sr : sr; }
      case 'rel': {
        var a = this.relVal(c.l), b = this.relVal(c.r);
        if (c.r.t === 'lit' && c.r.v.fig === 'SPACE' && typeof a === 'string') b = ' '.repeat(a.length);
        var k = this.cmpVals(a, b), res;
        switch (c.op) { case '=': res = k === 0; break; case '<>': res = k !== 0; break; case '<': res = k < 0; break; case '>': res = k > 0; break; case '<=': res = k <= 0; break; case '>=': res = k >= 0; break; }
        return c.neg ? !res : res;
      }
    }
    void self;
    return false;
  };
  IP.arithStore = function (targets, value, s) {
    var self = this, err = false;
    targets.forEach(function (tg) {
      var n = self.node(tg);
      if (n.info && n.info.kind !== 'X') {
        var lim = Math.pow(10, n.info.int || 0);
        if (Math.abs(value) >= lim) err = true;
      }
    });
    if (err && s.onErr) { this.runList(s.onErr); return; }
    targets.forEach(function (tg) { self.set(tg, value, tg.rounded); });
    if (s.notErr) this.runList(s.notErr);
  };
  IP.runList = function (list) { for (var i = 0; i < list.length; i++) this.exec(list[i]); };
  IP.exec = function (s) {
    this.line = s.line || this.line; this.tick();
    var self = this;
    switch (s.t) {
      case 'nop': return;
      case 'display': {
        var txt = s.items.map(function (it) { return self.evalStr(it); }).join('');
        this.out += txt + (s.noAdv ? '' : '\n');
        return;
      }
      case 'accept': {
        if (s.from) { var d = new Date(), p = function (x) { return String(x).padStart(2, '0'); }; var v = s.from === 'DATE' ? String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) : s.from === 'TIME' ? p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '00' : ''; this.set(s.id, v); return; }
        var line = this.ip < this.inp.length ? this.inp[this.ip++] : '';
        var n = this.node(s.id);
        if (n.info && n.info.kind !== 'X') { var t = line.trim(); this.set(s.id, /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? parseFloat(t) : 0); }
        else this.set(s.id, line);
        return;
      }
      case 'move': {
        var src = s.src, val;
        if (src.t === 'lit' && src.v.fig) {
          s.dst.forEach(function (d) { var dn = self.node(d); if (dn.isGroup) { self.storeGroup(dn, (src.v.fig === 'ZERO' ? '0' : ' ').repeat(self.dispOf(dn, null).length)); return; } self.set(d, dn.info.kind === 'X' ? (src.v.fig === 'ZERO' ? '0'.repeat(dn.info.len) : ' '.repeat(dn.info.len)) : 0); });
          return;
        }
        if (src.t === 'lit') val = src.v.s !== undefined ? src.v.s : src.v.n;
        else if (src.t === 'id') { var g = this.get(src); val = g.n && !g.n.isGroup && g.n.info.kind === 'E' ? this.dispOf(g.n, g.i) : g.v; }
        else val = this.eval(src);
        s.dst.forEach(function (d) {
          var dn = self.node(d);
          if (!dn.isGroup && dn.info.kind === 'X' && typeof val === 'number' && src.t === 'id') { var gn = self.get(src); val = self.dispOf(gn.n, gn.i).replace(/^[+-]/, ''); }
          self.set(d, val, d.rounded);
        });
        return;
      }
      case 'add': {
        var sum = s.srcs.reduce(function (a, x) { return a + self.num(self.eval(x)); }, 0);
        if (s.giving) { var base = s.to ? s.to.reduce(function (a, x) { return a + self.num(self.eval(x)); }, 0) : 0; this.arithStore(s.giving, sum + base, s); return; }
        s.to.forEach(function (tg) { self.arithStore([tg], self.num(self.eval(tg)) + sum, s); });
        return;
      }
      case 'sub': {
        var tot = s.srcs.reduce(function (a, x) { return a + self.num(self.eval(x)); }, 0);
        if (s.giving) { this.arithStore(s.giving, this.num(this.eval(s.from[0])) - tot, s); return; }
        s.from.forEach(function (tg) { self.arithStore([tg], self.num(self.eval(tg)) - tot, s); });
        return;
      }
      case 'mul': {
        var a = this.num(this.eval(s.a));
        if (s.giving) { this.arithStore(s.giving, a * this.num(this.eval(s.b[0])), s); return; }
        s.b.forEach(function (tg) { self.arithStore([tg], self.num(self.eval(tg)) * a, s); });
        return;
      }
      case 'div': {
        var x = this.num(this.eval(s.a));
        var doDiv = function (num, den) { if (den === 0) { if (s.onErr) return null; throw new CErr('Division by zero (add ON SIZE ERROR to handle it)', self.line); } return num / den; };
        if (s.giving) {
          var num = s.into ? this.num(this.eval(s.b[0])) : x, den = s.into ? x : this.num(this.eval(s.b[0]));
          var q = doDiv(num, den);
          if (q === null) { this.runList(s.onErr); return; }
          this.arithStore(s.giving, q, s);
          if (s.rem) { var qStored = this.num(this.get(s.giving[0]).v); this.set(s.rem, num - qStored * den); }
          return;
        }
        s.b.forEach(function (tg) { var q2 = doDiv(self.num(self.eval(tg)), x); if (q2 === null) { self.runList(s.onErr); return; } self.arithStore([tg], q2, s); });
        return;
      }
      case 'compute': this.arithStore(s.targets, this.num(this.eval(s.e)), s); return;
      case 'if': if (this.test(s.c)) this.runList(s.a); else if (s.b) this.runList(s.b); return;
      case 'evaluate': {
        var subjVals = s.subs.map(function (sub) { return sub.t === 'true' ? true : sub.t === 'false' ? false : self.relVal(sub); });
        for (var w = 0; w < s.whens.length; w++) {
          var wh = s.whens[w];
          var hit = wh.groups.some(function (sels) {
            return sels.every(function (sel, si) {
              if (sel.any) return true;
              if (sel.cond) { var r = self.test(sel.cond); return subjVals[si] === true ? r : !r; }
              var sv = subjVals[si], m;
              if (sel.hi) { var lo = self.relVal(sel.lo), hi = self.relVal(sel.hi); m = self.cmpVals(sv, lo) >= 0 && self.cmpVals(sv, hi) <= 0; }
              else m = self.cmpVals(sv, self.relVal(sel.lo)) === 0;
              return sel.neg ? !m : m;
            });
          });
          if (hit) { this.runList(wh.body); return; }
        }
        if (s.other) this.runList(s.other);
        return;
      }
      case 'perform': {
        var body = function () {
          if (s.para) self.performPara(s.para, s.thru);
          else { try { self.runList(s.body); } catch (e) { if (!(e instanceof ExitPerform)) throw e; } }
        };
        if (s.vary) {
          this.set(s.vary, this.eval(s.from));
          for (;;) {
            this.tick();
            if (!s.testAfter && this.test(s.until)) break;
            body();
            if (s.testAfter && this.test(s.until)) break;
            this.set(s.vary, this.num(this.eval(s.vary)) + this.num(this.eval(s.by)));
          }
          return;
        }
        if (s.until) { for (;;) { this.tick(); if (!s.testAfter && this.test(s.until)) break; body(); if (s.testAfter && this.test(s.until)) break; } return; }
        var times = s.times ? Math.trunc(this.num(this.eval(s.times))) : 1;
        for (var k = 0; k < times; k++) { this.tick(); body(); }
        return;
      }
      case 'goto': throw new GoTo(s.para);
      case 'stop': throw new StopRun();
      case 'exitperf': throw new ExitPerform();
      case 'init': s.ids.forEach(function (id) { var n = self.node(id); var reset = function (nd) { if (nd.isGroup) nd.children.forEach(reset); else nd.vals = nd.vals.map(function () { return nd.info.kind === 'X' ? ' '.repeat(nd.info.len) : 0; }); }; reset(n); }); return;
      case 'settrue': case 'setfalse': s.ids.forEach(function (id) {
        var n = self.node(id);
        if (!n.cond88) throw new CErr('SET ... TO TRUE needs a condition name (an 88 level)', self.line);
        var c = n.values[0], lit = s.t === 'settrue' ? (c.v || c.lo) : null;
        var pid = { t: 'id', name: n.parent.name, subs: id.subs, line: id.line };
        if (lit) self.set(pid, self.litVal(lit, n.parent)); else self.set(pid, n.parent.info && n.parent.info.kind !== 'X' ? 0 : ' ');
      }); return;
      case 'string': {
        var outS = '';
        s.parts.forEach(function (p) {
          var str = self.evalStr(p.e);
          if (p.delim !== 'SIZE') { var dl = self.evalStr(p.delim), at = str.indexOf(dl); if (at >= 0) str = str.slice(0, at); }
          outS += str;
        });
        var tn = this.node(s.into), cur = tn.isGroup ? this.dispOf(tn, null) : tn.vals[this.subIdx(tn, s.into)];
        var start = 1;
        if (s.ptr) start = this.num(this.get(s.ptr).v);
        var len = cur.length, nv = cur.slice(0, start - 1) + outS.slice(0, Math.max(0, len - start + 1));
        nv = nv + cur.slice(nv.length);
        this.set(s.into, nv.slice(0, len));
        if (s.ptr) this.set(s.ptr, Math.min(len + 1, start + outS.length));
        return;
      }
      case 'inspect': {
        var tv = this.evalStr(s.target);
        if (s.tally) {
          var cnt = 0;
          if (s.mode === 'CHARS') cnt = tv.length;
          else { var wv = this.evalStr(s.what); if (s.mode === 'ALL') { var pos = 0; while ((pos = tv.indexOf(wv, pos)) >= 0) { cnt++; pos += wv.length; } } else { var q3 = 0; while (tv.substr(q3, wv.length) === wv) { cnt++; q3 += wv.length; } } }
          this.set(s.tally, this.num(this.get(s.tally).v) + cnt);
        }
        if (s.rto) {
          var to = this.evalStr(s.rto), nt;
          if (s.rmode === 'CHARS') nt = to[0].repeat(tv.length);
          else { var from = this.evalStr(s.rfrom); if (s.rmode === 'ALL') nt = tv.split(from).join(to); else if (s.rmode === 'FIRST') nt = tv.replace(from, to); else { nt = tv; var q4 = 0; while (nt.substr(q4, from.length) === from) { nt = nt.slice(0, q4) + to + nt.slice(q4 + from.length); q4 += to.length; } } }
          this.set(s.target, nt);
        }
        if (s.cfrom) { var cf = this.evalStr(s.cfrom), ct = this.evalStr(s.cto); this.set(s.target, tv.split('').map(function (ch) { var i = cf.indexOf(ch); return i < 0 ? ch : ct[i]; }).join('')); }
        return;
      }
    }
    throw new CErr('cannot run this statement', this.line);
  };
  IP.performPara = function (name, thru) {
    var i = this.paraIdx[name];
    if (i === undefined) throw new CErr('Paragraph "' + name + '" doesn\'t exist', this.line);
    var end = thru ? this.paraIdx[thru] : i;
    if (end === undefined) throw new CErr('Paragraph "' + thru + '" doesn\'t exist', this.line);
    if (++this.depth > 500) throw new CErr('Too many nested PERFORMs (a paragraph probably PERFORMs itself)', this.line);
    try {
      for (var k = i; k <= end; k++) {
        try { this.runList(this.P.paras[k].stmts); }
        catch (e) { if (e instanceof GoTo) { var j = this.paraIdx[e.para]; if (j === undefined) throw new CErr('Paragraph "' + e.para + '" doesn\'t exist', this.line); if (j >= i && j <= end) { k = j - 1; continue; } throw e; } throw e; }
      }
    } finally { this.depth--; }
  };
  IP.depth = 0;
  IP.runProgram = function () {
    var paras = this.P.paras, k = 0;
    while (k < paras.length) {
      try { this.runList(paras[k].stmts); k++; }
      catch (e) { if (e instanceof GoTo) { var j = this.paraIdx[e.para]; if (j === undefined) throw new CErr('Paragraph "' + e.para + '" doesn\'t exist', this.line); k = j; continue; } throw e; }
    }
  };
  function run(code, stdin) {
    var I;
    try {
      var prog = new Parser(lex(code)).program();
      I = new Interp(prog, stdin);
      I.runProgram();
      return { out: I.out, err: '' };
    } catch (e) {
      var out = I ? I.out : '';
      if (e instanceof StopRun) return { out: out, err: '' };
      if (e instanceof CErr) return { out: out, err: /^Time limit/.test(e.message) ? e.message : 'main.cob:' + e.line + ': error: ' + e.message };
      if (e instanceof ExitPerform) return { out: out, err: 'EXIT PERFORM is only allowed inside an inline PERFORM' };
      if (e instanceof RangeError) return { out: out, err: 'error: too much recursion' };
      return { out: out, err: 'error: ' + (e && e.message || e) };
    }
  }
  G.Cobol = { run: run };
})();
