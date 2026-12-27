/* Learning version of modern Fortran (free form, like gfortran) for the lessons.
   program / implicit none / integer real double precision logical character, arrays, print *, write with formats,
   read, if / select case / do / do while / exit / cycle, functions and subroutines (contains), intrinsics.
   Fortran.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;
  function FErr(msg, line) { this.message = msg; this.line = line; }
  function StopSig() {}
  function ExitSig() {}
  function CycleSig() {}
  function RetSig() {}

  /* ---------- Lexer: logical lines ---------- */
  function splitLines(src) {
    var raw = src.replace(/\r/g, '').split('\n'), out = [], buf = '', startLine = 0;
    for (var i = 0; i < raw.length; i++) {
      var l = stripComment(raw[i]);
      var t = l.trim();
      if (!buf) startLine = i + 1;
      if (t.startsWith('&')) t = t.slice(1);
      if (/&\s*$/.test(t)) { buf += t.replace(/&\s*$/, ''); continue; }
      buf += t;
      if (buf.trim()) splitSemis(buf).forEach(function (s) { if (s.trim()) out.push({ text: s.trim(), line: startLine }); });
      buf = '';
    }
    return out;
  }
  function stripComment(l) { var q = null; for (var i = 0; i < l.length; i++) { var c = l[i]; if (q) { if (c === q) { if (l[i + 1] === q) { i++; continue; } q = null; } continue; } if (c === '"' || c === "'") q = c; else if (c === '!') return l.slice(0, i); } return l; }
  function splitSemis(l) { var out = [], q = null, cur = ''; for (var i = 0; i < l.length; i++) { var c = l[i]; if (q) { cur += c; if (c === q) q = null; continue; } if (c === '"' || c === "'") q = c; if (c === ';') { out.push(cur); cur = ''; continue; } cur += c; } out.push(cur); return out; }
  function tokenize(s, line) {
    var toks = [], i = 0, n = s.length;
    while (i < n) {
      var c = s[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      var m;
      if ((m = /^\.(true|false|and|or|not|eqv|neqv|eq|ne|lt|le|gt|ge)\./i.exec(s.slice(i)))) { var w = m[1].toLowerCase(); toks.push(w === 'true' || w === 'false' ? { k: 'lgl', v: w === 'true' } : { k: 'op', v: { eq: '==', ne: '/=', lt: '<', le: '<=', gt: '>', ge: '>=' }[w] || '.' + w + '.' }); i += m[0].length; continue; }
      if ((m = /^(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+)?(_\w+)?/.exec(s.slice(i)))) {
        var txt = m[0], isReal = /[.eEdD]/.test(m[1] + (m[2] || '')), kind = 4;
        if (/[dD]/.test(m[2] || '') || /_8|_dp|_real64/i.test(m[3] || '')) kind = 8;
        toks.push({ k: isReal ? 'real' : 'int', v: parseFloat((m[1] + (m[2] || '')).replace(/[dD]/, 'e')), kind: kind });
        i += txt.length; continue;
      }
      if (/[A-Za-z_]/.test(c)) { m = /^[A-Za-z_]\w*/.exec(s.slice(i)); toks.push({ k: 'id', v: m[0].toLowerCase() }); i += m[0].length; continue; }
      if (c === '"' || c === "'") {
        var q = c, str = '', j = i + 1;
        for (;;) { if (j >= n) throw new FErr('Unterminated character constant', line); if (s[j] === q) { if (s[j + 1] === q) { str += q; j += 2; continue; } break; } str += s[j++]; }
        toks.push({ k: 'str', v: str }); i = j + 1; continue;
      }
      var ops = ['**', '//', '==', '/=', '<=', '>=', '=>', '::', '(/', '/)', '+', '-', '*', '/', '<', '>', '=', '(', ')', ',', ':', '%', '[', ']'];
      var op = null;
      for (var k = 0; k < ops.length; k++) if (s.startsWith(ops[k], i)) { op = ops[k]; break; }
      if (op === '(/' && s[i + 2] === ')') op = '(';
      if (!op) throw new FErr('Invalid character "' + c + '"', line);
      toks.push({ k: 'op', v: op }); i += op.length;
    }
    return toks;
  }

  /* ---------- Expression parser ---------- */
  function EP(toks, line) { this.t = toks; this.p = 0; this.line = line; }
  EP.prototype.peek = function () { return this.t[this.p]; };
  EP.prototype.is = function (v) { var t = this.t[this.p]; return t && t.k === 'op' && t.v === v; };
  EP.prototype.eat = function (v) { if (this.is(v)) { this.p++; return true; } return false; };
  EP.prototype.expect = function (v) { if (!this.eat(v)) throw new FErr('Syntax error: expected "' + v + '"' + (this.peek() ? ' but found "' + (this.peek().v) + '"' : ' at the end of the line'), this.line); };
  EP.prototype.expr = function () { return this.eqv(); };
  EP.prototype.eqv = function () { var l = this.or(); while (this.is('.eqv.') || this.is('.neqv.')) { var o = this.t[this.p++].v; l = { t: 'bin', op: o, l: l, r: this.or() }; } return l; };
  EP.prototype.or = function () { var l = this.and(); while (this.is('.or.')) { this.p++; l = { t: 'bin', op: '.or.', l: l, r: this.and() }; } return l; };
  EP.prototype.and = function () { var l = this.not(); while (this.is('.and.')) { this.p++; l = { t: 'bin', op: '.and.', l: l, r: this.not() }; } return l; };
  EP.prototype.not = function () { if (this.eat('.not.')) return { t: 'not', e: this.not() }; return this.cmp(); };
  EP.prototype.cmp = function () { var l = this.concat(); var t = this.peek(); if (t && t.k === 'op' && ['==', '/=', '<', '>', '<=', '>='].indexOf(t.v) >= 0) { this.p++; return { t: 'bin', op: t.v, l: l, r: this.concat() }; } return l; };
  EP.prototype.concat = function () { var l = this.add(); while (this.is('//')) { this.p++; l = { t: 'bin', op: '//', l: l, r: this.add() }; } return l; };
  EP.prototype.add = function () {
    var l;
    if (this.is('-') || this.is('+')) { var o = this.t[this.p++].v; l = this.mul(); if (o === '-') l = { t: 'neg', e: l }; }
    else l = this.mul();
    while (this.is('+') || this.is('-')) { var op = this.t[this.p++].v; l = { t: 'bin', op: op, l: l, r: this.mul() }; }
    return l;
  };
  EP.prototype.mul = function () { var l = this.pow(); while (this.is('*') || this.is('/')) { var op = this.t[this.p++].v; l = { t: 'bin', op: op, l: l, r: this.pow() }; } return l; };
  EP.prototype.pow = function () { var b = this.prim(); if (this.is('**')) { this.p++; var e = this.is('-') ? (this.p++, { t: 'neg', e: this.pow() }) : this.pow(); return { t: 'bin', op: '**', l: b, r: e }; } return b; };
  EP.prototype.args = function () {
    var a = [];
    if (this.eat(')')) return a;
    for (;;) {
      var item;
      if (this.is(':')) { this.p++; item = { t: 'slice', lo: null, hi: this.is(')') || this.is(',') ? null : this.expr() }; }
      else {
        var t = this.peek(), t2 = this.t[this.p + 1];
        if (t && t.k === 'id' && t2 && t2.k === 'op' && t2.v === '=') { this.p += 2; item = { t: 'kw', name: t.v, e: this.expr() }; }
        else { item = this.expr(); if (this.is(':')) { this.p++; item = { t: 'slice', lo: item, hi: this.is(')') || this.is(',') ? null : this.expr() }; } }
      }
      a.push(item);
      if (this.eat(',')) continue;
      this.expect(')');
      return a;
    }
  };
  EP.prototype.prim = function () {
    var t = this.t[this.p++];
    if (!t) throw new FErr('Syntax error: a value is missing at the end of the line', this.line);
    switch (t.k) {
      case 'int': return { t: 'num', v: t.v, ty: 'i' };
      case 'real': return { t: 'num', v: t.kind === 8 ? t.v : Math.fround(t.v), ty: t.kind === 8 ? 'r8' : 'r4' };
      case 'str': return { t: 'str', v: t.v };
      case 'lgl': return { t: 'lgl', v: t.v };
      case 'id': {
        var e = { t: 'name', name: t.v };
        if (this.eat('(')) e = { t: 'ref', name: t.v, args: this.args() };
        while (this.is('%')) { this.p++; var f = this.t[this.p++].v; e = { t: 'comp', o: e, name: f }; if (this.eat('(')) e = { t: 'refc', o: e, args: this.args() }; }
        return e;
      }
      case 'op':
        if (t.v === '(') { var x = this.expr(); this.expect(')'); return x; }
        if (t.v === '(/' || t.v === '[') {
          var items = [], close = t.v === '[' ? ']' : '/)';
          while (!this.eat(close)) {
            if (this.is('(') && this.impliedDo()) { items.push(this.impliedDoParse()); }
            else items.push(this.expr());
            this.eat(',');
          }
          return { t: 'arr', items: items };
        }
    }
    throw new FErr('Syntax error: unexpected "' + t.v + '"', this.line);
  };
  EP.prototype.impliedDo = function () {
    var depth = 0;
    for (var i = this.p; i < this.t.length; i++) { var t = this.t[i]; if (t.k === 'op' && t.v === '(') depth++; else if (t.k === 'op' && t.v === ')') { depth--; if (!depth) return false; } else if (depth === 1 && t.k === 'op' && t.v === '=') return true; }
    return false;
  };
  EP.prototype.impliedDoParse = function () {
    this.expect('(');
    var items = [items0(this)];
    function items0(P) { return P.is('(') && P.impliedDo() ? P.impliedDoParse() : P.expr(); }
    while (this.eat(',')) {
      var t = this.peek(), t2 = this.t[this.p + 1];
      if (t && t.k === 'id' && t2 && t2.v === '=') {
        this.p += 2; var lo = this.expr(); this.expect(','); var hi = this.expr(), st = null; if (this.eat(',')) st = this.expr();
        this.expect(')');
        return { t: 'ido', items: items, v: t.v, lo: lo, hi: hi, st: st };
      }
      items.push(items0(this));
    }
    throw new FErr('Syntax error in implied do loop', this.line);
  };
  function parseExpr(s, line) { var P = new EP(tokenize(s, line), line); var e = P.expr(); if (P.p < P.t.length) throw new FErr('Syntax error: unexpected "' + P.t[P.p].v + '"', line); return e; }

  /* ---------- Statement parser (structure) ---------- */
  function lower(s) { return s.toLowerCase(); }
  function Program(src) {
    this.lines = splitLines(src);
    this.units = Object.create(null);
    this.main = null;
    this.parseUnits();
  }
  var PR = Program.prototype;
  PR.parseUnits = function () {
    var L = this.lines, i = 0, self = this;
    var unitStart = function (t) { return /^program\s+\w+/i.test(t) || /^((recursive|pure|elemental)\s+)*((integer|real|logical|character|double\s+precision|complex)(\s*\([^)]*\))?\s+)?(function|subroutine)\s+\w+/i.test(t) || /^module\s+\w+/i.test(t); };
    while (i < L.length) {
      var t = L[i].text;
      if (/^program\s+(\w+)/i.test(t)) { var u = this.parseUnit(i, 'program'); this.main = u.unit; i = u.next; continue; }
      if (unitStart(t)) { var u2 = this.parseUnit(i); this.units[u2.unit.name] = u2.unit; i = u2.next; continue; }
      if (/^(module|end\s*module|contains|use\b|implicit)/i.test(t)) { i++; continue; }
      // program without "program" line
      if (!this.main) { var u3 = this.parseUnit(i, 'program', true); this.main = u3.unit; i = u3.next; continue; }
      throw new FErr('Statement outside of a program unit: "' + t + '"', L[i].line);
    }
    if (!this.main) throw new FErr('There is no main program (start with: program myprog)', 1);
  };
  PR.parseUnit = function (i, kind, implicitProgram) {
    var L = this.lines, head = L[i].text, unit = { kind: kind, name: 'main', params: [], decls: [], body: [], result: null, line: L[i].line, internal: Object.create(null) };
    var m;
    if (!implicitProgram) {
      if (kind === 'program') { unit.name = lower(/^program\s+(\w+)/i.exec(head)[1]); i++; }
      else {
        m = /^((?:recursive|pure|elemental)\s+)*((integer|real|logical|character|double\s+precision|complex)(\s*\([^)]*\))?\s+)?(function|subroutine)\s+(\w+)\s*(\(([^)]*)\))?\s*(result\s*\(\s*(\w+)\s*\))?/i.exec(head);
        unit.kind = m[5].toLowerCase(); unit.name = m[6].toLowerCase();
        unit.params = m[8] ? m[8].split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean) : [];
        unit.result = m[10] ? m[10].toLowerCase() : (unit.kind === 'function' ? unit.name : null);
        if (m[2] && unit.kind === 'function') unit.decls.push({ text: m[2].trim() + ' :: ' + unit.result, line: L[i].line });
        i++;
      }
    }
    // declarations
    var DECL = /^(integer|real|double\s*precision|logical|character|complex)\b(?!\s*=)|^type\s*\(/i;
    while (i < L.length) {
      var t = L[i].text;
      if (/^implicit\b|^use\b|^save\b|^intrinsic\b|^external\b/i.test(t)) { i++; continue; }
      if (DECL.test(t) && !/^(real|integer)\s+function/i.test(t)) { unit.decls.push(L[i]); i++; continue; }
      if (/^parameter\s*\(/i.test(t)) { unit.decls.push(L[i]); i++; continue; }
      break;
    }
    // body
    var body = [];
    while (i < L.length) {
      var t2 = L[i].text;
      if (/^contains\b/i.test(t2)) {
        i++;
        while (i < L.length && !/^end\b(\s*(program|function|subroutine)\b.*)?$/i.test(L[i].text)) { var su = this.parseUnit(i); unit.internal[su.unit.name] = su.unit; this.units[su.unit.name] = su.unit; i = su.next; }
        continue;
      }
      if (/^end\s*$/i.test(t2) || /^end\s*(program|function|subroutine)\b/i.test(t2)) { i++; break; }
      body.push(L[i]); i++;
    }
    unit.body = this.parseBlock(body, 0, body.length).list;
    return { unit: unit, next: i };
  };
  PR.parseBlock = function (B, from, to) {
    var list = [], i = from;
    while (i < to) {
      var r = this.parseStmt(B, i, to);
      if (r.s) list.push(r.s);
      i = r.next;
    }
    return { list: list };
  };
  PR.findEnd = function (B, i, to, openRe, endRe, midRe) {
    var depth = 0, mids = [];
    for (var j = i + 1; j < to; j++) {
      var t = B[j].text;
      if (openRe(t)) depth++;
      else if (endRe.test(t)) { if (!depth) return { end: j, mids: mids }; depth--; }
      else if (!depth && midRe && midRe.test(t)) mids.push(j);
    }
    throw new FErr('This block is never closed (an end is missing)', B[i].line);
  };
  var isIfBlock = function (t) { return /^(\w+\s*:\s*)?if\s*\(.*\)\s*then$/i.test(t); };
  var isDo = function (t) { return /^(\w+\s*:\s*)?do\b(?!\s*=)/i.test(t) && !/^do\s*\w+\s*=.*\bwhile\b/.test(t); };
  var isSelect = function (t) { return /^(\w+\s*:\s*)?select\s*case\s*\(/i.test(t); };
  PR.parseStmt = function (B, i, to) {
    var L = B[i], t = L.text, line = L.line, m;
    if (isIfBlock(t)) {
      var f = this.findEnd(B, i, to, isIfBlock, /^end\s*if\b/i, /^else(\s*if\s*\(.*\)\s*then|\s*$)/i);
      var parts = [], cond = /^(?:\w+\s*:\s*)?if\s*\((.*)\)\s*then$/i.exec(t)[1], start = i + 1, self = this;
      f.mids.concat([f.end]).forEach(function (mi) {
        parts.push({ c: cond === null ? null : parseExpr(cond, line), body: self.parseBlock(B, start, mi).list });
        var mt = B[mi].text, em = /^else\s*if\s*\((.*)\)\s*then$/i.exec(mt);
        cond = em ? em[1] : null; line = B[mi].line; start = mi + 1;
      });
      return { s: { t: 'if', parts: parts, line: L.line }, next: f.end + 1 };
    }
    if ((m = /^if\s*\((.*)$/i.exec(t)) && !/then$/i.test(t)) {
      // single-line if: find matching paren
      var s = t.slice(t.indexOf('(')), depth = 0, k = 0;
      for (; k < s.length; k++) { if (s[k] === '(') depth++; else if (s[k] === ')') { depth--; if (!depth) break; } }
      var c = s.slice(1, k), rest = s.slice(k + 1).trim();
      var sub = this.parseStmt([{ text: rest, line: line }], 0, 1).s;
      return { s: { t: 'if', parts: [{ c: parseExpr(c, line), body: [sub] }], line: line }, next: i + 1 };
    }
    if (isDo(t)) {
      var fd = this.findEnd(B, i, to, isDo, /^end\s*do\b/i, null);
      var body = this.parseBlock(B, i + 1, fd.end).list;
      var dm;
      if ((dm = /^(?:\w+\s*:\s*)?do\s+while\s*\((.*)\)$/i.exec(t))) return { s: { t: 'dowhile', c: parseExpr(dm[1], line), body: body, line: line }, next: fd.end + 1 };
      if ((dm = /^(?:\w+\s*:\s*)?do\s+(\w+)\s*=\s*(.*)$/i.exec(t))) {
        var parts2 = splitTop(dm[2]);
        if (parts2.length < 2) throw new FErr('A do loop needs a start and an end: do i = 1, 10', line);
        return { s: { t: 'do', v: dm[1].toLowerCase(), lo: parseExpr(parts2[0], line), hi: parseExpr(parts2[1], line), st: parts2[2] ? parseExpr(parts2[2], line) : null, body: body, line: line }, next: fd.end + 1 };
      }
      return { s: { t: 'doloop', body: body, line: line }, next: fd.end + 1 };
    }
    if (isSelect(t)) {
      var fs = this.findEnd(B, i, to, isSelect, /^end\s*select\b/i, /^case\b/i);
      var subj = parseExpr(/select\s*case\s*\((.*)\)$/i.exec(t)[1], line), cases = [], selfS = this;
      fs.mids.forEach(function (mi, idx) {
        var ct = B[mi].text, endAt = idx + 1 < fs.mids.length ? fs.mids[idx + 1] : fs.end;
        var isDef = /^case\s+default$/i.test(ct);
        var sels = [];
        if (!isDef) {
          var inner = /^case\s*\((.*)\)$/i.exec(ct);
          if (!inner) throw new FErr('case needs brackets: case (1) or case (2:5) or case default', B[mi].line);
          splitTop(inner[1]).forEach(function (p) { var r = p.split(':'); if (r.length === 2) sels.push({ lo: r[0].trim() ? parseExpr(r[0], line) : null, hi: r[1].trim() ? parseExpr(r[1], line) : null, range: true }); else sels.push({ v: parseExpr(p, line) }); });
        }
        cases.push({ def: isDef, sels: sels, body: selfS.parseBlock(B, mi + 1, endAt).list });
      });
      return { s: { t: 'select', e: subj, cases: cases, line: line }, next: fs.end + 1 };
    }
    return { s: this.simpleStmt(t, line), next: i + 1 };
  };
  function splitTop(s) { var out = [], depth = 0, q = null, cur = ''; for (var i = 0; i < s.length; i++) { var c = s[i]; if (q) { cur += c; if (c === q) q = null; continue; } if (c === '"' || c === "'") q = c; if (c === '(' || c === '[') depth++; if (c === ')' || c === ']') depth--; if (c === ',' && !depth) { out.push(cur.trim()); cur = ''; continue; } cur += c; } if (cur.trim()) out.push(cur.trim()); return out; }
  PR.simpleStmt = function (t, line) {
    var m;
    if (/^print\s*(\*|['"(]|\d)/i.test(t)) {
      var rest = t.replace(/^print\s*/i, ''), parts = splitTop(rest);
      var fmt = parts.shift();
      return { t: 'write', fmt: fmt === '*' ? null : parseExpr(fmt, line), items: parts.map(function (p) { return parseIoItem(p, line); }), adv: true, line: line };
    }
    if ((m = ioCtl(t, 'write'))) {
      var ctl = splitTop(m[1]), fmtW = null, adv = true;
      ctl.forEach(function (c, idx) {
        var kv = /^(\w+)\s*=\s*(.*)$/.exec(c);
        if (kv) { var k = kv[1].toLowerCase(); if (k === 'fmt') fmtW = kv[2].trim() === '*' ? null : parseExpr(kv[2], line); if (k === 'advance') adv = !/no/i.test(kv[2]); return; }
        if (idx === 1) fmtW = c.trim() === '*' ? null : parseExpr(c, line);
      });
      return { t: 'write', fmt: fmtW, items: m[2].trim() ? splitTop(m[2]).map(function (p) { return parseIoItem(p, line); }) : [], adv: adv, line: line };
    }
    if ((m = ioCtl(t, 'read')) || (m = /^read\s*(\*)\s*,\s*(.*)$/i.exec(t))) {
      return { t: 'read', items: splitTop(m[2]).map(function (p) { return parseIoItem(p, line); }), line: line };
    }
    if ((m = /^call\s+(\w+)\s*(\((.*)\))?$/i.exec(t))) return { t: 'call', name: m[1].toLowerCase(), args: m[3] && m[3].trim() ? splitTop(m[3]).map(function (p) { return parseArg(p, line); }) : [], line: line };
    if (/^exit\b/i.test(t)) return { t: 'exit', line: line };
    if (/^cycle\b/i.test(t)) return { t: 'cycle', line: line };
    if (/^return\b/i.test(t)) return { t: 'return', line: line };
    if ((m = /^(stop|error\s+stop)\b\s*(.*)$/i.exec(t))) return { t: 'stop', msg: m[2] ? parseExpr(m[2], line) : null, err: /error/i.test(m[1]), line: line };
    if (/^continue$/i.test(t)) return null;
    if ((m = /^(allocate|deallocate)\s*\((.*)\)$/i.exec(t))) return { t: m[1].toLowerCase(), items: splitTop(m[2]).map(function (p) { return parseExpr(p, line); }), line: line };
    if (/^(else|end\b|case\b)/i.test(t)) throw new FErr('"' + t + '" is in the wrong place (is an if/do/select missing or closed too early?)', line);
    // assignment
    var depth = 0, q = null, eq = -1;
    for (var i = 0; i < t.length; i++) { var c = t[i]; if (q) { if (c === q) q = null; continue; } if (c === '"' || c === "'") q = c; else if (c === '(') depth++; else if (c === ')') depth--; else if (c === '=' && !depth && t[i + 1] !== '=' && t[i - 1] !== '/' && t[i - 1] !== '<' && t[i - 1] !== '>' && t[i - 1] !== '=') { eq = i; break; } }
    if (eq > 0) return { t: 'assign', target: parseExpr(t.slice(0, eq), line), e: parseExpr(t.slice(eq + 1), line), line: line };
    throw new FErr('Unclassifiable statement: "' + t + '"', line);
  };
  function ioCtl(t, word) {
    var m = new RegExp('^' + word + '\\s*\\(', 'i').exec(t);
    if (!m) return null;
    var depth = 1, q = null, i = m[0].length;
    for (; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === q) q = null; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '(') depth++;
      else if (c === ')') { depth--; if (!depth) break; }
    }
    if (depth) return null;
    return [t, t.slice(m[0].length, i), t.slice(i + 1).trim()];
  }
  function parseIoItem(p, line) {
    var t = p.trim();
    if (/^\(.*=.*\)$/.test(t)) { var P = new EP(tokenize(t, line), line); if (P.impliedDo()) return P.impliedDoParse(); }
    return parseExpr(t, line);
  }
  function parseArg(p, line) { var kv = /^(\w+)\s*=(?!=)\s*(.*)$/.exec(p); if (kv) return { t: 'kw', name: kv[1].toLowerCase(), e: parseExpr(kv[2], line) }; return parseExpr(p, line); }

  /* ---------- Runtime ---------- */
  function Var(ty, val, dims) { this.ty = ty; this.v = val; this.dims = dims || null; this.len = null; }
  function Interp(prog, stdin) {
    this.P = prog; this.out = ''; this.steps = 0; this.t0 = Date.now(); this.depth = 0;
    this.inBuf = stdin || ''; this.inLines = this.inBuf.replace(/\r/g, '').split('\n'); if (this.inLines.length && this.inLines[this.inLines.length - 1] === '') this.inLines.pop(); this.lp = 0;
  }
  var IP = Interp.prototype;
  IP.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new FErr('Time limit: your program ran for too long. A loop probably never ends.', this.line); };
  IP.parseType = function (spec, line) {
    var s = spec.trim().toLowerCase(), m, ty = null, len = 1, attrs = { dims: null, param: false, alloc: false, intent: null };
    if (/^integer/.test(s)) ty = 'i';
    else if (/^double\s*precision/.test(s)) ty = 'r8';
    else if ((m = /^real\s*(\(\s*(kind\s*=\s*)?(\w+)\s*\))?/.exec(s))) ty = m[3] && /8|dp|real64|double/.test(m[3]) ? 'r8' : 'r4';
    else if (/^logical/.test(s)) ty = 'l';
    else if ((m = /^character\s*(\*\s*(\d+)|\(\s*(len\s*=\s*)?(\*|\d+|\w+)\s*\))?/.exec(s))) { ty = 'c'; len = m[2] ? +m[2] : m[4] ? (m[4] === '*' ? '*' : (/^\d+$/.test(m[4]) ? +m[4] : this.constVal(m[4]))) : 1; }
    else if (/^complex/.test(s)) throw new FErr('complex numbers aren\'t supported in this learning version', line);
    else throw new FErr('Unknown type "' + spec + '"', line);
    var parts = splitTop(s);
    parts.slice(1).forEach(function (a) {
      if (/^parameter$/.test(a)) attrs.param = true;
      else if ((m = /^dimension\s*\((.*)\)$/.exec(a))) attrs.dims = m[1];
      else if (/^allocatable$/.test(a)) attrs.alloc = true;
      else if ((m = /^intent\s*\((\w+)\)$/.exec(a))) attrs.intent = m[1];
    });
    return { ty: ty, len: len, attrs: attrs };
  };
  IP.constVal = function (name) { var v = this.scope && this.lookup(name); return v ? v.v : 1; };
  IP.declare = function (decls, scope) {
    var self = this;
    decls.forEach(function (d) {
      var t = d.text, line = d.line;
      self.line = line;
      var m = /^parameter\s*\((.*)\)$/i.exec(t);
      if (m) { splitTop(m[1]).forEach(function (p) { var kv = p.split('='); var v = scope.vars[kv[0].trim().toLowerCase()]; if (v) v.v = self.coerce(self.eval(parseExpr(kv[1], line), scope), v.ty, v.len); }); return; }
      var dc = t.indexOf('::'), spec, names;
      if (dc >= 0) { spec = t.slice(0, dc); names = t.slice(dc + 2); }
      else { var mm = /^(integer|real|double\s*precision|logical|character(\s*\*\s*\d+|\s*\([^)]*\))?)\s+(.*)$/i.exec(t); if (!mm) throw new FErr('Bad declaration: ' + t, line); spec = mm[1]; names = mm[3]; }
      var T = self.parseType(spec, line);
      splitTop(names).forEach(function (nd) {
        var nm = /^(\w+)\s*(\(([^)]*)\))?\s*(\*\s*(\d+))?\s*(=\s*(.*))?$/.exec(nd.trim());
        if (!nm) throw new FErr('Bad name in declaration: ' + nd, line);
        var name = nm[1].toLowerCase(), dims = nm[3] || T.attrs.dims, len = nm[5] ? +nm[5] : T.len;
        var existing = scope.vars[name];
        var v = new Var(T.ty, null, null);
        v.len = len; v.param = T.attrs.param; v.intent = T.attrs.intent;
        if (existing && existing.isArg) { existing.ty = T.ty; existing.len = len === '*' ? existing.len : len; existing.intent = T.attrs.intent; if (T.ty !== 'c' && !existing.dims) existing.v = self.coerce(existing.v, T.ty); return; }
        if (dims && !T.attrs.alloc && !/^:/.test(dims.trim())) { v.dims = self.dimsOf(dims, scope, line); v.v = self.newArray(v.dims, T.ty, len); }
        else if (dims) { v.dims = null; v.alloc = true; v.v = null; v.isArr = true; }
        else v.v = self.zero(T.ty, len);
        if (nm[7] !== undefined) {
          var iv = self.eval(parseExpr(nm[7], line), scope);
          if (v.dims) { if (Array.isArray(iv)) iv.forEach(function (x, i) { v.v[i] = self.coerce(x, T.ty, len); }); else v.v = v.v.map(function () { return self.coerce(iv, T.ty, len); }); }
          else v.v = self.coerce(iv, T.ty, len);
        }
        scope.vars[name] = v;
      });
    });
  };
  IP.dimsOf = function (s, scope, line) {
    var self = this;
    return splitTop(s).map(function (d) { var r = d.split(':'); if (r.length === 2) return { lo: self.eval(parseExpr(r[0], line), scope), hi: self.eval(parseExpr(r[1], line), scope) }; return { lo: 1, hi: self.eval(parseExpr(d, line), scope) }; });
  };
  IP.newArray = function (dims, ty, len) { var n = 1; dims.forEach(function (d) { n *= Math.max(0, d.hi - d.lo + 1); }); if (n > 5e6) throw new FErr('array too big', this.line); var a = []; for (var i = 0; i < n; i++) a.push(this.zero(ty, len)); return a; };
  IP.zero = function (ty, len) { return ty === 'l' ? false : ty === 'c' ? ' '.repeat(len === '*' ? 0 : len) : 0; };
  IP.coerce = function (v, ty, len) {
    if (ty === 'i') { if (typeof v === 'boolean' || typeof v === 'string') throw new FErr('Can\'t convert ' + this.tyName(v) + ' to INTEGER', this.line); return Math.trunc(v); }
    if (ty === 'r4') { if (typeof v !== 'number') throw new FErr('Can\'t convert ' + this.tyName(v) + ' to REAL', this.line); return Math.fround(v); }
    if (ty === 'r8') { if (typeof v !== 'number') throw new FErr('Can\'t convert ' + this.tyName(v) + ' to REAL(8)', this.line); return v; }
    if (ty === 'l') { if (typeof v !== 'boolean') throw new FErr('Can\'t convert ' + this.tyName(v) + ' to LOGICAL', this.line); return v; }
    if (ty === 'c') { if (typeof v !== 'string') throw new FErr('Can\'t convert ' + this.tyName(v) + ' to CHARACTER', this.line); if (len === '*' || len === null || len === undefined) return v; return v.length >= len ? v.slice(0, len) : v + ' '.repeat(len - v.length); }
    return v;
  };
  IP.tyName = function (v) { return typeof v === 'boolean' ? 'LOGICAL' : typeof v === 'string' ? 'CHARACTER' : 'a number'; };
  IP.lookup = function (name) { for (var s = this.scope; s; s = s.host) if (s.vars[name]) return s.vars[name]; return null; };
  function findVar(scope, name) { for (var s = scope; s; s = s.host) if (s.vars[name]) return s.vars[name]; return null; }
  // static type of an expression: 'i','r4','r8','l','c'
  IP.ty = function (e) {
    switch (e.t) {
      case 'num': return e.ty; case 'str': return 'c'; case 'lgl': return 'l';
      case 'name': { var v = this.lookup(e.name); return v ? v.ty : 'r4'; }
      case 'ref': {
        var vr = this.lookup(e.name);
        if (vr) return vr.ty;
        var u = this.P.units[e.name];
        if (u && u.kind === 'function') return u.retTy || this.unitRetTy(u);
        var RT = { sqrt: 0, abs: 0, sin: 0, cos: 0, tan: 0, exp: 0, log: 0, log10: 0, atan: 0, asin: 0, acos: 0, max: 0, min: 0, mod: 0, modulo: 0, sum: 0, product: 0, maxval: 0, minval: 0, sign: 0, huge: 0, tiny: 0 };
        if (e.name in RT) { var tys = e.args.filter(function (a) { return a.t !== 'kw'; }).map(this.ty, this); return tys.indexOf('r8') >= 0 ? 'r8' : tys.indexOf('r4') >= 0 ? 'r4' : 'i'; }
        if (['int', 'nint', 'floor', 'ceiling', 'len', 'len_trim', 'index', 'iachar', 'ichar', 'size', 'count', 'scan', 'maxloc', 'minloc', 'lbound', 'ubound'].indexOf(e.name) >= 0) return 'i';
        if (e.name === 'real' || e.name === 'float') { var k = e.args.filter(function (a) { return a.t === 'kw' && a.name === 'kind'; })[0] || e.args[1]; return k && this.eval(k.t === 'kw' ? k.e : k) === 8 ? 'r8' : 'r4'; }
        if (e.name === 'dble' || e.name === 'dsqrt') return 'r8';
        if (['trim', 'adjustl', 'adjustr', 'achar', 'char', 'repeat', 'to_upper', 'to_lower'].indexOf(e.name) >= 0) return 'c';
        if (['any', 'all', 'present'].indexOf(e.name) >= 0) return 'l';
        return 'r4';
      }
      case 'neg': return this.ty(e.e);
      case 'not': return 'l';
      case 'arr': return e.items.length ? this.ty(e.items[0]) : 'i';
      case 'bin':
        if (['==', '/=', '<', '>', '<=', '>=', '.and.', '.or.', '.eqv.', '.neqv.'].indexOf(e.op) >= 0) return 'l';
        if (e.op === '//') return 'c';
        var a = this.ty(e.l), b = this.ty(e.r);
        if (a === 'r8' || b === 'r8') return 'r8';
        if (a === 'r4' || b === 'r4') return 'r4';
        return 'i';
    }
    return 'r4';
  };
  IP.unitRetTy = function (u) {
    var self = this, ty = 'r4';
    u.decls.forEach(function (d) {
      var t = d.text, dc = t.indexOf('::'), names = dc >= 0 ? t.slice(dc + 2) : (/^\S+\s+(.*)$/.exec(t) || [0, ''])[1], spec = dc >= 0 ? t.slice(0, dc) : t.split(/\s+/)[0];
      if (splitTop(names).some(function (n) { return n.trim().toLowerCase().split(/[\s(=*]/)[0] === u.result; })) { try { ty = self.parseType(spec).ty; } catch (e) { } }
    });
    if (ty === 'r4' && !u.decls.length) ty = /^[i-n]/.test(u.result) ? 'i' : 'r4';
    u.retTy = ty;
    return ty;
  };
  IP.index = function (v, idxs, line) {
    if (!v.dims) throw new FErr('This isn\'t an array, so it can\'t be indexed with ( )', line);
    if (idxs.length !== v.dims.length) throw new FErr('Rank mismatch: this array has ' + v.dims.length + ' dimension(s)', line);
    var off = 0, mul = 1;
    for (var i = 0; i < idxs.length; i++) {
      var d = v.dims[i], k = Math.trunc(idxs[i]);
      if (k < d.lo || k > d.hi) throw new FErr('Index ' + k + ' of dimension ' + (i + 1) + ' is outside the array bounds (' + d.lo + ':' + d.hi + ')', line);
      off += (k - d.lo) * mul; mul *= d.hi - d.lo + 1;
    }
    return off;
  };
  IP.evalArgsVals = function (args) { var self = this; return args.map(function (a) { return a.t === 'kw' ? self.eval(a.e) : self.eval(a); }); };
  IP.eval = function (e) {
    var self = this;
    switch (e.t) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'lgl': return e.v;
      case 'name': {
        var v = this.lookup(e.name);
        if (!v) { if (this.P.units[e.name] && this.P.units[e.name].kind === 'function' && !this.P.units[e.name].params.length) return this.callUnit(this.P.units[e.name], []); throw new FErr('Symbol "' + e.name + '" has no IMPLICIT type (declare it, like: integer :: ' + e.name + ')', this.line); }
        if (v.dims) return v.v.slice();
        if (v.alloc && v.v === null) throw new FErr('"' + e.name + '" is not allocated yet', this.line);
        return v.v;
      }
      case 'ref': {
        var vr = this.lookup(e.name);
        if (vr && (vr.dims || vr.ty === 'c')) {
          if (vr.ty === 'c' && !vr.dims && e.args.length === 1 && e.args[0].t === 'slice') { var s = vr.v, lo = e.args[0].lo ? this.eval(e.args[0].lo) : 1, hi = e.args[0].hi ? this.eval(e.args[0].hi) : s.length; return s.slice(lo - 1, hi); }
          if (e.args.some(function (a) { return a.t === 'slice'; })) {
            if (vr.dims.length !== 1) throw new FErr('array sections only work on 1-dimensional arrays here', this.line);
            var a0 = e.args[0], d = vr.dims[0], l2 = a0.lo ? this.eval(a0.lo) : d.lo, h2 = a0.hi ? this.eval(a0.hi) : d.hi, out = [];
            for (var q = l2; q <= h2; q++) out.push(vr.v[this.index(vr, [q], this.line)]);
            return out;
          }
          var ivals = this.evalArgsVals(e.args);
          if (ivals.length === 1 && Array.isArray(ivals[0])) return ivals[0].map(function (k) { return vr.v[self.index(vr, [k], self.line)]; });
          return vr.v[this.index(vr, ivals, this.line)];
        }
        if (vr && !vr.dims && !vr.alloc) throw new FErr('"' + e.name + '" is a variable, not a function or array', this.line);
        var u = this.P.units[e.name];
        if (u) { if (u.kind !== 'function') throw new FErr('"' + e.name + '" is a subroutine: use call ' + e.name + '(...)', this.line); return this.callUnit(u, e.args); }
        return this.intrinsic(e.name, e.args);
      }
      case 'neg': { var nv = this.eval(e.e); return Array.isArray(nv) ? nv.map(function (x) { return -x; }) : -nv; }
      case 'not': { var b = this.eval(e.e); if (typeof b !== 'boolean') throw new FErr('.not. needs a LOGICAL value', this.line); return !b; }
      case 'arr': { var res = []; e.items.forEach(function (it) { var v2 = self.eval(it); if (Array.isArray(v2)) res.push.apply(res, v2); else res.push(v2); }); return res; }
      case 'ido': {
        var outI = [], lo3 = this.eval(e.lo), hi3 = this.eval(e.hi), st = e.st ? this.eval(e.st) : 1, iv = this.lookup(e.v);
        if (!iv) throw new FErr('implied do variable "' + e.v + '" must be declared', this.line);
        for (var k = lo3; st > 0 ? k <= hi3 : k >= hi3; k += st) { iv.v = k; e.items.forEach(function (it) { var x = self.eval(it); if (Array.isArray(x)) outI.push.apply(outI, x); else outI.push(x); }); }
        return outI;
      }
      case 'bin': return this.binop(e);
      case 'slice': throw new FErr(': can only be used inside an array or string index', this.line);
    }
    throw new FErr('cannot evaluate this', this.line);
  };
  IP.binop = function (e) {
    var op = e.op;
    if (op === '.and.' || op === '.or.') {
      var l0 = this.eval(e.l);
      if (typeof l0 !== 'boolean') throw new FErr(op + ' needs LOGICAL values', this.line);
      if (op === '.and.' && !l0) return false; if (op === '.or.' && l0) return true;
      var r0 = this.eval(e.r); if (typeof r0 !== 'boolean') throw new FErr(op + ' needs LOGICAL values', this.line); return r0;
    }
    var a = this.eval(e.l), b = this.eval(e.r), self = this;
    if (Array.isArray(a) || Array.isArray(b)) {
      var n = Array.isArray(a) ? a.length : b.length;
      if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) throw new FErr('Arrays of different sizes (' + a.length + ' and ' + b.length + ')', this.line);
      var res = [];
      var ta = this.ty(e.l), tb = this.ty(e.r), rt = this.ty(e);
      for (var i = 0; i < n; i++) res.push(this.scalarOp(op, Array.isArray(a) ? a[i] : a, Array.isArray(b) ? b[i] : b, ta, tb, rt));
      return res;
    }
    return this.scalarOp(op, a, b, this.ty(e.l), this.ty(e.r), this.ty(e));
  };
  IP.scalarOp = function (op, a, b, ta, tb, rt) {
    switch (op) {
      case '//': if (typeof a !== 'string' || typeof b !== 'string') throw new FErr('// joins CHARACTER values only', this.line); return a + b;
      case '==': case '/=': case '<': case '>': case '<=': case '>=': {
        if ((typeof a === 'string') !== (typeof b === 'string')) throw new FErr('Can\'t compare CHARACTER with a number', this.line);
        if (typeof a === 'string') { var n = Math.max(a.length, b.length); a = a.padEnd(n); b = b.padEnd(n); }
        if (typeof a === 'boolean') throw new FErr('Use .eqv. to compare LOGICAL values, not ' + op, this.line);
        switch (op) { case '==': return a === b; case '/=': return a !== b; case '<': return a < b; case '>': return a > b; case '<=': return a <= b; default: return a >= b; }
      }
      case '.eqv.': return a === b;
      case '.neqv.': return a !== b;
    }
    if (typeof a !== 'number' || typeof b !== 'number') throw new FErr('Operands of "' + op + '" must be numbers', this.line);
    var r;
    switch (op) {
      case '+': r = a + b; break;
      case '-': r = a - b; break;
      case '*': r = a * b; break;
      case '/':
        if (rt === 'i') { if (b === 0) throw new FErr('Integer division by zero', this.line); return Math.trunc(a / b); }
        r = a / b; break;
      case '**': if (rt === 'i') { if (b < 0) return a === 1 ? 1 : 0; r = Math.pow(a, b); return Math.trunc(r); } r = Math.pow(a, b); break;
    }
    return rt === 'r4' ? Math.fround(r) : r;
  };
  IP.intrinsic = function (name, args) {
    var self = this, A = function (i) { var a = args[i]; return a === undefined ? undefined : self.eval(a.t === 'kw' ? a.e : a); };
    var KW = function (k) { for (var i = 0; i < args.length; i++) if (args[i].t === 'kw' && args[i].name === k) return self.eval(args[i].e); return undefined; };
    var x = A(0), tx = args[0] ? this.ty(args[0].t === 'kw' ? args[0].e : args[0]) : 'i';
    var elem = function (f) { return Array.isArray(x) ? x.map(f) : f(x); };
    var rnd = function (v) { return tx === 'r4' ? Math.fround(v) : v; };
    switch (name) {
      case 'abs': return elem(function (v) { return Math.abs(v); });
      case 'sqrt': return elem(function (v) { if (v < 0) throw new FErr('sqrt of a negative number', self.line); return rnd(Math.sqrt(v)); });
      case 'sin': return elem(function (v) { return rnd(Math.sin(v)); }); case 'cos': return elem(function (v) { return rnd(Math.cos(v)); }); case 'tan': return elem(function (v) { return rnd(Math.tan(v)); });
      case 'asin': return rnd(Math.asin(x)); case 'acos': return rnd(Math.acos(x)); case 'atan': return rnd(Math.atan(x));
      case 'exp': return elem(function (v) { return rnd(Math.exp(v)); }); case 'log': return elem(function (v) { return rnd(Math.log(v)); }); case 'log10': return rnd(Math.log10(x));
      case 'int': return elem(Math.trunc);
      case 'nint': return elem(function (v) { return Math.sign(v) * Math.round(Math.abs(v)); });
      case 'floor': return Math.floor(x); case 'ceiling': return Math.ceil(x);
      case 'real': case 'float': case 'dble': { var k = KW('kind') || (args[1] && args[1].t !== 'kw' ? A(1) : 4); return elem(function (v) { return name === 'dble' || k === 8 ? v : Math.fround(v); }); }
      case 'mod': { var b = A(1); if (b === 0) throw new FErr('mod(x, 0): division by zero', this.line); var r = x % b; return r; }
      case 'modulo': { var b2 = A(1); if (b2 === 0) throw new FErr('modulo(x, 0): division by zero', this.line); return x - b2 * Math.floor(x / b2); }
      case 'max': case 'min': { var vals = args.filter(function (a) { return a.t !== 'kw'; }).map(function (a) { return self.eval(a); }); return vals.reduce(function (m, v) { return name === 'max' ? Math.max(m, v) : Math.min(m, v); }); }
      case 'sign': { var s = A(1); return s >= 0 ? Math.abs(x) : -Math.abs(x); }
      case 'sum': { var m = KW('mask'), arr = x; return arr.reduce(function (s, v, i) { return m && !m[i] ? s : s + v; }, 0); }
      case 'product': return x.reduce(function (s, v) { return s * v; }, 1);
      case 'maxval': return x.reduce(function (m, v) { return Math.max(m, v); }, -Infinity);
      case 'minval': return x.reduce(function (m, v) { return Math.min(m, v); }, Infinity);
      case 'maxloc': { var bi = 0; x.forEach(function (v, i) { if (v > x[bi]) bi = i; }); return [bi + 1]; }
      case 'minloc': { var bj = 0; x.forEach(function (v, i) { if (v < x[bj]) bj = i; }); return [bj + 1]; }
      case 'size': { var a0 = args[0], nm = a0.name, vv = this.lookup(nm); if (vv && vv.dims) { var dimA = A(1); if (dimA) { var dd = vv.dims[dimA - 1]; return dd.hi - dd.lo + 1; } return vv.v.length; } return Array.isArray(x) ? x.length : 1; }
      case 'lbound': { var lv = this.lookup(args[0].name); return lv.dims[(A(1) || 1) - 1].lo; }
      case 'ubound': { var uv = this.lookup(args[0].name); return uv.dims[(A(1) || 1) - 1].hi; }
      case 'count': return x.filter(Boolean).length;
      case 'any': return x.some(Boolean);
      case 'all': return x.every(Boolean);
      case 'len': return x.length;
      case 'len_trim': return x.replace(/ +$/, '').length;
      case 'trim': return x.replace(/ +$/, '');
      case 'adjustl': { var t = x.replace(/^ +/, ''); return t + ' '.repeat(x.length - t.length); }
      case 'adjustr': { var t2 = x.replace(/ +$/, ''); return ' '.repeat(x.length - t2.length) + t2; }
      case 'index': return x.indexOf(A(1)) + 1;
      case 'scan': { var set = A(1); for (var i = 0; i < x.length; i++) if (set.indexOf(x[i]) >= 0) return i + 1; return 0; }
      case 'repeat': return x.repeat(A(1));
      case 'achar': case 'char': return String.fromCharCode(x);
      case 'iachar': case 'ichar': return x.charCodeAt(0);
      case 'huge': return tx === 'i' ? 2147483647 : 3.4028235e38;
      case 'tiny': return 1.1754944e-38;
      case 'epsilon': return tx === 'r8' ? Number.EPSILON : 1.1920929e-7;
      case 'present': return x !== undefined;
      case 'kind': return tx === 'r8' ? 8 : 4;
      case 'selected_real_kind': return 8;
      case 'selected_int_kind': return 4;
    }
    throw new FErr('Function "' + name + '" has no IMPLICIT type (is it a typo, or did you forget to write it?)', this.line);
  };
  IP.ref = function (e) {
    var self = this;
    if (e.t === 'name') {
      var v = this.lookup(e.name);
      if (!v) throw new FErr('Symbol "' + e.name + '" has no IMPLICIT type (declare it, like: integer :: ' + e.name + ')', this.line);
      if (v.param) throw new FErr('"' + e.name + '" is a parameter (a constant) and can\'t be changed', this.line);
      if (v.intent === 'in') throw new FErr('"' + e.name + '" is intent(in), so it can\'t be changed', this.line);
      return { v: v, get: function () { return v.v; }, set: function (x) {
        if (v.dims) { if (Array.isArray(x)) { if (x.length !== v.v.length) throw new FErr('Different shape: ' + x.length + ' values for an array of ' + v.v.length, self.line); v.v = x.map(function (y) { return self.coerce(y, v.ty, v.len); }); } else v.v = v.v.map(function () { return self.coerce(x, v.ty, v.len); }); return; }
        if (v.alloc && Array.isArray(x)) { v.v = x.map(function (y) { return self.coerce(y, v.ty, v.len); }); v.dims = [{ lo: 1, hi: x.length }]; return; }
        v.v = self.coerce(x, v.ty, v.len);
      } };
    }
    if (e.t === 'ref') {
      var vr = this.lookup(e.name);
      if (!vr) throw new FErr('Symbol "' + e.name + '" has no IMPLICIT type', this.line);
      if (vr.ty === 'c' && !vr.dims) {
        var sl = e.args[0], lo = sl.lo ? this.eval(sl.lo) : 1, hi = sl.hi ? this.eval(sl.hi) : vr.v.length;
        return { get: function () { return vr.v.slice(lo - 1, hi); }, set: function (x) { var s = vr.v, n = hi - lo + 1; x = x.padEnd(n).slice(0, n); vr.v = s.slice(0, lo - 1) + x + s.slice(hi); } };
      }
      if (e.args.some(function (a) { return a.t === 'slice'; })) {
        var a0 = e.args[0], d = vr.dims[0], l2 = a0.lo ? this.eval(a0.lo) : d.lo, h2 = a0.hi ? this.eval(a0.hi) : d.hi;
        return { get: function () { return vr.v.slice(l2 - d.lo, h2 - d.lo + 1); }, set: function (x) { for (var q = l2; q <= h2; q++) vr.v[q - d.lo] = self.coerce(Array.isArray(x) ? x[q - l2] : x, vr.ty, vr.len); } };
      }
      var off = this.index(vr, this.evalArgsVals(e.args), this.line);
      return { get: function () { return vr.v[off]; }, set: function (x) { vr.v[off] = self.coerce(x, vr.ty, vr.len); } };
    }
    throw new FErr('Can\'t assign to this', this.line);
  };
  IP.callUnit = function (u, args) {
    if (args.length > u.params.length) throw new FErr('Too many arguments in call to "' + u.name + '"', this.line);
    if (++this.depth > 2000) throw new FErr('Too much recursion in ' + u.name + ' (did you write "recursive"? Does it ever stop?)', this.line);
    var self = this, scope = { vars: Object.create(null), host: this.mainScope }, callerScope = this.scope, refs = [];
    // bind arguments by reference when they are variables
    var positional = [], named = {};
    args.forEach(function (a) { if (a.t === 'kw') named[a.name] = a.e; else positional.push(a); });
    u.params.forEach(function (p, i) {
      var a = named[p] || positional[i];
      if (!a) { var miss = new Var('r4', undefined); miss.isArg = true; miss.missing = true; scope.vars[p] = miss; return; }
      var v;
      if (a.t === 'name' && findVar(callerScope, a.name)) { var src = findVar(callerScope, a.name); v = new Var(src.ty, src.dims ? src.v : src.v, src.dims); v.len = src.len; v.isArg = true; refs.push({ v: v, src: src }); }
      else if (a.t === 'ref' && findVar(callerScope, a.name) && findVar(callerScope, a.name).dims && !a.args.some(function (x) { return x.t === 'slice'; })) { self.scope = callerScope; var r = self.ref(a); var val = r.get(); v = new Var(findVar(callerScope, a.name).ty, val); v.isArg = true; refs.push({ v: v, setter: r.set }); }
      else { self.scope = callerScope; var ev = self.eval(a); v = new Var(Array.isArray(ev) ? self.ty(a) : self.ty(a), ev, Array.isArray(ev) ? [{ lo: 1, hi: ev.length }] : null); v.isArg = true; v.len = typeof ev === 'string' ? ev.length : null; }
      scope.vars[p] = v;
    });
    this.scope = scope;
    var saved = this.line;
    try {
      this.declare(u.decls, scope);
      if (u.result && !scope.vars[u.result]) { var rv = new Var(this.unitRetTy(u), 0); rv.v = this.zero(rv.ty, 1); scope.vars[u.result] = rv; }
      try { this.execList(u.body); } catch (e) { if (!(e instanceof RetSig)) throw e; }
      refs.forEach(function (r) { if (r.v.intent === 'in') return; if (r.src) { r.src.v = r.v.v; } else r.setter(r.v.v); });
      return u.result ? scope.vars[u.result].v : null;
    } finally { this.scope = callerScope; this.depth--; this.line = saved; }
  };
  /* ---- output formatting ---- */
  function listReal(x, ty) {
    if (x !== x) return '              NaN';
    if (!isFinite(x)) return x > 0 ? '         Infinity' : '        -Infinity';
    var digits = ty === 'r8' ? 17 : 9, fieldW = ty === 'r8' ? 21 : 13, tail = ty === 'r8' ? 5 : 4;
    var ax = Math.abs(x);
    if (ax !== 0 && (ax < 0.1 || ax >= Math.pow(10, digits))) {
      var s = ax.toExponential(digits - 1), m = /^([\d.]+)e([+-])(\d+)$/.exec(s);
      var ex = m[3].length < 2 ? '0' + m[3] : m[3];
      var str = (x < 0 ? '-' : '') + m[1] + 'E' + m[2] + ex;
      return padL(str, fieldW + tail);
    }
    var intDigits = ax === 0 ? 1 : Math.max(1, Math.floor(Math.log10(ax)) + 1);
    var dec = Math.max(0, digits - (ax < 1 ? 0 : intDigits));
    var f = (x < 0 ? '-' : '') + (ax < 1 ? '0' : '') + ax.toFixed(dec).replace(/^0/, ax < 1 ? '' : '0');
    if (ax < 1) f = (x < 0 ? '-' : '') + ax.toFixed(dec);
    return padL(f, fieldW) + ' '.repeat(tail);
  }
  function padL(s, w) { return s.length >= w ? s : ' '.repeat(w - s.length) + s; }
  IP.listDirected = function (items, types) {
    var out = '', prevChar = false;
    for (var i = 0; i < items.length; i++) {
      var v = items[i], ty = types[i];
      if (typeof v === 'string') { out += (i === 0 || !prevChar ? ' ' : '') + v; prevChar = true; continue; }
      prevChar = false;
      if (typeof v === 'boolean') { out += ' ' + (v ? 'T' : 'F'); continue; }
      if (ty === 'i') out += padL(String(v), 12);
      else out += listReal(v, ty === 'r8' ? 'r8' : 'r4');
    }
    return out;
  };
  IP.formatted = function (fmt, items, types) {
    var f = fmt.trim();
    if (f[0] === '(') f = f.slice(1, f.lastIndexOf(')'));
    var descs = parseFormat(f, this.line);
    var out = '', k = 0, self = this, n = items.length;
    var run = function (list) {
      for (var i = 0; i < list.length; i++) {
        var d = list[i];
        if (d.group) { for (var r = 0; r < d.rep; r++) { if (k >= n && r > 0) break; run(d.group); } continue; }
        if (d.lit !== undefined) { if (k >= n && k > 0 && !d.always) {} out += d.lit; continue; }
        if (d.x) { out += ' '.repeat(d.x); continue; }
        if (d.slash) { out += '\n'; continue; }
        for (var rr = 0; rr < d.rep; rr++) {
          if (k >= n) return;
          out += self.editOne(d, items[k], types[k]); k++;
        }
      }
    };
    var guard = 0;
    do { run(descs); if (k < n) out += '\n'; } while (k < n && ++guard < 10000);
    return out;
  };
  function parseFormat(f, line) {
    var out = [], i = 0, n = f.length;
    while (i < n) {
      var c = f[i];
      if (c === ',' || c === ' ') { i++; continue; }
      if (c === "'" || c === '"') { var j = f.indexOf(c, i + 1); while (f[j + 1] === c) j = f.indexOf(c, j + 2); out.push({ lit: f.slice(i + 1, j).replace(new RegExp(c + c, 'g'), c) }); i = j + 1; continue; }
      if (c === '/') { out.push({ slash: true }); i++; continue; }
      var m = /^(\d*)\(/.exec(f.slice(i));
      if (m) { var depth = 0, j2 = i + m[0].length - 1; for (; j2 < n; j2++) { if (f[j2] === '(') depth++; else if (f[j2] === ')') { depth--; if (!depth) break; } } out.push({ rep: m[1] ? +m[1] : 1, group: parseFormat(f.slice(i + m[0].length, j2), line) }); i = j2 + 1; continue; }
      m = /^(\d*)([AaIiFfEeGgLlXx]|ES|es|EN|en)(\d*)(\.(\d+))?(E\d+)?/.exec(f.slice(i));
      if (m) {
        var rep = m[1] ? +m[1] : 1, kind = m[2].toUpperCase();
        if (kind === 'X') { out.push({ x: rep }); i += m[0].length; continue; }
        out.push({ rep: rep, kind: kind, w: m[3] === '' ? null : +m[3], d: m[5] === undefined ? null : +m[5] });
        i += m[0].length; continue;
      }
      throw new FErr('Bad format "' + f.slice(i) + '"', line);
    }
    return out;
  }
  IP.editOne = function (d, v, ty) {
    var s, w = d.w;
    switch (d.kind) {
      case 'A': s = typeof v === 'string' ? v : String(v); if (w !== null) s = s.length >= w ? s.slice(0, w) : ' '.repeat(w - s.length) + s; return s;
      case 'I': if (typeof v !== 'number') throw new FErr('I format needs an INTEGER', this.line); if (ty !== 'i' && !Number.isInteger(v)) throw new FErr('I format needs an INTEGER, but this is a REAL (use F format, or int())', this.line); s = String(Math.trunc(v)); if (d.d) s = s.replace(/^(-?)(\d+)$/, function (m, sg, dg) { return sg + dg.padStart(d.d, '0'); }); break;
      case 'F': { if (typeof v !== 'number') throw new FErr('F format needs a REAL', this.line); var dd = d.d === null ? 2 : d.d; s = roundHalfAway(Math.abs(v), dd).toFixed(dd); if (w !== 0 && w !== null && s[0] === '0' && s.length > w) s = s.slice(1); s = (v < 0 && Number(s) !== 0 ? '-' : '') + s; break; }
      case 'E': case 'ES': case 'EN': case 'G': {
        var dd2 = d.d === null ? 6 : d.d;
        if (d.kind === 'G') { s = String(Number(v.toPrecision(dd2 || 6))); break; }
        if (d.kind === 'E') { if (v === 0) s = '0.' + '0'.repeat(dd2) + 'E+00'; else { var ex = Math.floor(Math.log10(Math.abs(v))) + 1, mant = Math.abs(v) / Math.pow(10, ex); s = (v < 0 ? '-' : '') + '0.' + roundHalfAway(mant, dd2).toFixed(dd2).slice(2) + 'E' + (ex < 0 ? '-' : '+') + String(Math.abs(ex)).padStart(2, '0'); } }
        else { var es = Math.abs(v).toExponential(dd2), mm = /^([\d.]+)e([+-])(\d+)$/.exec(es); s = (v < 0 ? '-' : '') + mm[1] + 'E' + mm[2] + mm[3].padStart(2, '0'); }
        break;
      }
      case 'L': s = v ? 'T' : 'F'; break;
      default: s = String(v);
    }
    if (w === 0 || w === null) return s;
    if (s.length > w) return '*'.repeat(w);
    return ' '.repeat(w - s.length) + s;
  };
  function roundHalfAway(x, d) { var m = Math.pow(10, d); return Math.round(Number((x * m).toPrecision(15))) / m; }
  IP.flatItems = function (items) {
    var vals = [], tys = [], self = this;
    items.forEach(function (it) {
      var v = self.eval(it), t = it.t === 'ido' ? (it.items.length ? self.ty(it.items[0]) : 'i') : self.ty(it);
      if (Array.isArray(v)) v.forEach(function (x) { vals.push(x); tys.push(t); });
      else { vals.push(v); tys.push(t); }
    });
    return { vals: vals, tys: tys };
  };
  IP.readTokens = function () {
    for (;;) {
      if (this.tokBuf && this.tokBuf.length) return;
      if (this.lp >= this.inLines.length) throw new FErr('End of file: the program tried to read more input than there is', this.line);
      this.tokBuf = this.inLines[this.lp++].trim().split(/[\s,]+/).filter(Boolean);
      if (!this.tokBuf.length) this.tokBuf = null;
    }
  };
  IP.exec = function (s) {
    if (!s) return;
    this.line = s.line; this.tick();
    var self = this;
    switch (s.t) {
      case 'assign': { var r = this.ref(s.target); r.set(this.eval(s.e)); return; }
      case 'write': {
        var fl = this.flatItems(s.items), text;
        if (s.fmt) { var fs = this.eval(s.fmt); text = this.formatted(String(fs), fl.vals, fl.tys); }
        else text = this.listDirected(fl.vals, fl.tys);
        this.out += text + (s.adv ? '\n' : '');
        return;
      }
      case 'read': {
        s.items.forEach(function (it) {
          var targets = [];
          if (it.t === 'ido') { var iv = self.lookup(it.v), lo = self.eval(it.lo), hi = self.eval(it.hi); for (var k = lo; k <= hi; k++) { iv.v = k; it.items.forEach(function (x) { targets.push(self.ref(x)); }); } }
          else { var vv = it.t === 'name' ? self.lookup(it.name) : null; if (vv && vv.dims) { for (var q = 0; q < vv.v.length; q++) (function (q2) { targets.push({ get: function () { return vv.v[q2]; }, set: function (x) { vv.v[q2] = self.coerce(x, vv.ty, vv.len); }, ty: vv.ty }); })(q); } else targets.push(self.ref(it)); }
          targets.forEach(function (tg) {
            var ty = tg.ty || (tg.v ? tg.v.ty : self.ty(it.t === 'ido' ? it.items[0] : it));
            if (ty === 'c') { if (self.tokBuf && self.tokBuf.length) { tg.set(self.tokBuf.shift().replace(/^['"]|['"]$/g, '')); } else { if (self.lp >= self.inLines.length) throw new FErr('End of file while reading', self.line); tg.set(self.inLines[self.lp++].trim().split(/[\s,]+/)[0] || ''); } return; }
            self.readTokens();
            var tok = self.tokBuf.shift();
            if (ty === 'i') { if (!/^[+-]?\d+$/.test(tok)) throw new FErr('Bad integer for item in list input: "' + tok + '"', self.line); tg.set(parseInt(tok, 10)); }
            else if (ty === 'l') tg.set(/^\.?t/i.test(tok));
            else { var f = parseFloat(tok.replace(/[dD]/, 'e')); if (isNaN(f)) throw new FErr('Bad real number in list input: "' + tok + '"', self.line); tg.set(f); }
          });
        });
        this.tokBuf = null;
        return;
      }
      case 'if': {
        for (var i = 0; i < s.parts.length; i++) {
          var p = s.parts[i];
          if (p.c) { var c = this.eval(p.c); if (typeof c !== 'boolean') throw new FErr('IF needs a LOGICAL condition', s.line); if (!c) continue; }
          this.execList(p.body); return;
        }
        return;
      }
      case 'do': {
        var vref = this.ref({ t: 'name', name: s.v }), lo = this.eval(s.lo), hi = this.eval(s.hi), st = s.st ? this.eval(s.st) : 1;
        if (st === 0) throw new FErr('Do loop step can\'t be zero', s.line);
        var count = Math.max(0, Math.floor((hi - lo + st) / st)), x = lo;
        for (var n = 0; n < count; n++) {
          this.tick(); vref.set(x);
          try { this.execList(s.body); } catch (e) { if (e instanceof ExitSig) { return; } if (!(e instanceof CycleSig)) throw e; }
          x += st;
        }
        vref.set(x);
        return;
      }
      case 'dowhile': for (;;) { this.tick(); var w = this.eval(s.c); if (!w) break; try { this.execList(s.body); } catch (e2) { if (e2 instanceof ExitSig) break; if (!(e2 instanceof CycleSig)) throw e2; } } return;
      case 'doloop': for (;;) { this.tick(); try { this.execList(s.body); } catch (e3) { if (e3 instanceof ExitSig) break; if (!(e3 instanceof CycleSig)) throw e3; } } return;
      case 'select': {
        var v = this.eval(s.e);
        for (var ci = 0; ci < s.cases.length; ci++) {
          var cs = s.cases[ci];
          if (cs.def) continue;
          if (cs.sels.some(function (sel) { if (sel.range) { var l = sel.lo ? self.eval(sel.lo) : -Infinity, h = sel.hi ? self.eval(sel.hi) : Infinity; return v >= l && v <= h; } var sv = self.eval(sel.v); return typeof v === 'string' ? v.replace(/ +$/, '') === sv.replace(/ +$/, '') : v === sv; })) { this.execList(cs.body); return; }
        }
        for (var cd = 0; cd < s.cases.length; cd++) if (s.cases[cd].def) { this.execList(s.cases[cd].body); return; }
        return;
      }
      case 'call': {
        var u = this.P.units[s.name];
        if (!u) {
          if (s.name === 'random_number') { var rr = this.ref(s.args[0]); var cur = rr.get(); rr.set(Array.isArray(cur) ? cur.map(Math.random) : Math.random()); return; }
          if (s.name === 'random_seed' || s.name === 'flush') return;
          if (s.name === 'exit') throw new StopSig();
          throw new FErr('There is no subroutine called "' + s.name + '"', s.line);
        }
        if (u.kind !== 'subroutine') throw new FErr('"' + s.name + '" is a function: use it in an expression, not with call', s.line);
        this.callUnit(u, s.args); return;
      }
      case 'exit': throw new ExitSig();
      case 'cycle': throw new CycleSig();
      case 'return': throw new RetSig();
      case 'stop': { if (s.msg) { var m = this.eval(s.msg); if (typeof m === 'string') this.out += m + '\n'; } throw new StopSig(); }
      case 'allocate': s.items.forEach(function (it) { var vv = self.lookup(it.name); if (!vv) throw new FErr('"' + it.name + '" isn\'t declared', s.line); vv.dims = it.args.map(function (a) { if (a.t === 'slice') return { lo: self.eval(a.lo), hi: self.eval(a.hi) }; return { lo: 1, hi: self.eval(a) }; }); vv.v = self.newArray(vv.dims, vv.ty, vv.len); }); return;
      case 'deallocate': s.items.forEach(function (it) { var vv = self.lookup(it.name); vv.v = null; vv.dims = null; }); return;
    }
  };
  IP.execList = function (list) { for (var i = 0; i < list.length; i++) this.exec(list[i]); };
  function run(code, stdin) {
    var I;
    try {
      var P = new Program(code);
      I = new Interp(P, stdin);
      var scope = { vars: Object.create(null) };
      I.scope = scope; I.mainScope = scope;
      I.declare(P.main.decls, scope);
      I.execList(P.main.body);
      return { out: I.out, err: '' };
    } catch (e) {
      var out = I ? I.out : '';
      if (e instanceof StopSig) return { out: out, err: '' };
      if (e instanceof FErr) return { out: out, err: /^Time limit/.test(e.message) ? e.message : 'main.f90:' + e.line + ':\n Error: ' + e.message };
      if (e instanceof ExitSig || e instanceof CycleSig) return { out: out, err: 'Error: EXIT/CYCLE statement is not inside a DO loop' };
      if (e instanceof RetSig) return { out: out, err: '' };
      if (e instanceof RangeError) return { out: out, err: 'Error: too much recursion' };
      return { out: out, err: 'Error: ' + (e && e.message || e) };
    }
  }
  G.Fortran = { run: run };
})();
