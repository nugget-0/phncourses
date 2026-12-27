/* Learning versions of three fun languages for the lessons:
   - Brainf**k: the classic 8-command language (30,000 cells, bytes wrap around)
   - LOLCODE 1.2: HAI / VISIBLE / GIMMEH / I HAS A / O RLY? / WTF? / IM IN YR / HOW IZ I ... KTHXBYE
   - Emojicode: a learning version of the emoji language (🏁 🍇 😀 🔤…🔤❗️ 🍉), with variables, maths,
     ↪️ 🙅↪️ 🙅, 🔁, 🔂 with ⏩ ranges, 🍿 lists, closures (⁉️ calls) and 🐇 classes.
   Each exposes .run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;

  /* ===================== Brainf**k ===================== */
  function bfRun(code, stdin) {
    var prog = [], jump = [], stack = [], line = 1, col = 0, pos = [];
    for (var i = 0; i < code.length; i++) {
      var c = code[i];
      if (c === '\n') { line++; col = 0; continue; }
      col++;
      if ('+-<>.,[]'.indexOf(c) < 0) continue;
      if (c === '[') stack.push(prog.length);
      if (c === ']') {
        if (!stack.length) return { out: '', err: 'Error: this ] on line ' + line + ' (column ' + col + ') has no [ to match it.' };
        var open = stack.pop(); jump[open] = prog.length; jump[prog.length] = open;
      }
      prog.push(c); pos.push([line, col]);
    }
    if (stack.length) { var p0 = pos[stack[stack.length - 1]]; return { out: '', err: 'Error: the [ on line ' + p0[0] + ' (column ' + p0[1] + ') is never closed with a ].' }; }
    var tape = new Uint8Array(30000), ptr = 0, out = '', inp = Array.from(new TextEncoder().encode(stdin || '')), ip = 0, steps = 0, t0 = Date.now();
    var bytes = [];
    var flush = function () { if (bytes.length) { try { out += new TextDecoder().decode(new Uint8Array(bytes)); } catch (e) { out += String.fromCharCode.apply(null, bytes); } bytes = []; } };
    for (var pc = 0; pc < prog.length; pc++) {
      if (++steps % 100000 === 0 && Date.now() - t0 > TIME) { flush(); return { out: out, err: 'Time limit: your program ran for too long. A [ ] loop probably never reaches 0.' }; }
      switch (prog[pc]) {
        case '+': tape[ptr]++; break;
        case '-': tape[ptr]--; break;
        case '>': if (++ptr >= tape.length) { flush(); return { out: out, err: 'Error: the pointer moved past the last cell (cell 29999). Too many > ?' }; } break;
        case '<': if (--ptr < 0) { flush(); return { out: out, err: 'Error: the pointer moved left of cell 0 (line ' + pos[pc][0] + ', column ' + pos[pc][1] + '). Too many < ?' }; } break;
        case '.': bytes.push(tape[ptr]); if (tape[ptr] === 10) flush(); break;
        case ',': tape[ptr] = ip < inp.length ? inp[ip++] : 0; break;
        case '[': if (!tape[ptr]) pc = jump[pc]; break;
        case ']': if (tape[ptr]) pc = jump[pc]; break;
      }
    }
    flush();
    return { out: out, err: '' };
  }
  G.BF = { run: bfRun };

  /* ===================== LOLCODE ===================== */
  function LErr(msg, line) { this.message = msg; this.line = line; }
  function LRet(v) { this.v = v; }
  function LBreak() {}
  function lolTokens(src) {
    // returns array of lines: { line, toks: [ {k:'w'|'s'|'n', v} ] }
    var lines = [], cur = [], i = 0, n = src.length, line = 1, startLine = 1;
    var endLine = function () { if (cur.length) lines.push({ line: startLine, toks: cur }); cur = []; startLine = line; };
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; i++; endLine(); continue; }
      if (c === ',') { i++; endLine(); startLine = line; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '.' && src.substr(i, 3) === '...') { i += 3; while (i < n && src[i] !== '\n') i++; i++; line++; continue; }
      if (c === '…') { i++; while (i < n && src[i] !== '\n') i++; i++; line++; continue; }
      if (!cur.length) startLine = line;
      if (src.substr(i, 3) === 'BTW' && (i === 0 || /\s|,/.test(src[i - 1])) && !/\w/.test(src[i + 3] || '')) { while (i < n && src[i] !== '\n') i++; continue; }
      if (src.substr(i, 4) === 'OBTW' && !/\w/.test(src[i + 4] || '')) { var e = src.indexOf('TLDR', i); if (e < 0) throw new LErr('OBTW comment is never closed with TLDR', line); for (var q = i; q < e; q++) if (src[q] === '\n') line++; i = e + 4; continue; }
      if (c === '"') {
        var s = [], j = i + 1;
        while (j < n && src[j] !== '"') {
          if (src[j] === ':') {
            var d = src[j + 1];
            if (d === ')') { s.push('\n'); j += 2; continue; }
            if (d === '>') { s.push('\t'); j += 2; continue; }
            if (d === 'o') { s.push('\x07'); j += 2; continue; }
            if (d === '"') { s.push('"'); j += 2; continue; }
            if (d === ':') { s.push(':'); j += 2; continue; }
            if (d === '{') { var e2 = src.indexOf('}', j); s.push({ v: src.slice(j + 2, e2) }); j = e2 + 1; continue; }
            if (d === '(') { var e3 = src.indexOf(')', j); s.push(String.fromCodePoint(parseInt(src.slice(j + 2, e3), 16))); j = e3 + 1; continue; }
          }
          if (src[j] === '\n') throw new LErr('this YARN (string) is never closed with a "', line);
          s.push(src[j]); j++;
        }
        if (j >= n) throw new LErr('this YARN (string) is never closed with a "', line);
        cur.push({ k: 's', parts: s });
        i = j + 1; continue;
      }
      var m = /^-?\d+(\.\d+)?|^-?\.\d+/.exec(src.slice(i));
      if (m && !/[A-Za-z_]/.test(src[i + m[0].length] || '')) { cur.push({ k: 'n', v: parseFloat(m[0]), float: m[0].indexOf('.') >= 0 }); i += m[0].length; continue; }
      var w = /^[A-Za-z_][\w]*[?!]?|^!/.exec(src.slice(i));
      if (w) { cur.push({ k: 'w', v: w[0] }); i += w[0].length; continue; }
      throw new LErr('unexpected character "' + c + '"', line);
    }
    endLine();
    return lines;
  }
  function LolInterp(stdin) {
    var lines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    this.inp = lines; this.ip = 0; this.out = ''; this.funcs = Object.create(null); this.steps = 0; this.t0 = Date.now(); this.depth = 0;
  }
  var LP = LolInterp.prototype;
  LP.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new LErr('Time limit: your program ran for too long. A loop probably never ends.', this.line); };
  LP.typeOf = function (v) { if (v === null || v === undefined) return 'NOOB'; if (typeof v === 'boolean') return 'TROOF'; if (typeof v === 'string') return 'YARN'; if (v && v.float) return 'NUMBAR'; return 'NUMBR'; };
  function F(x) { return { float: true, v: x }; }
  LP.num = function (v) { return v && v.float ? v.v : v; };
  LP.toYarn = function (v) {
    var t = this.typeOf(v);
    if (t === 'YARN') return v;
    if (t === 'NUMBR') return String(v);
    if (t === 'NUMBAR') { var x = Math.trunc(v.v * 100) / 100; return x.toFixed(2); }
    if (t === 'TROOF') return v ? 'WIN' : 'FAIL';
    return 'NOOB';
  };
  LP.toTroof = function (v) { var t = this.typeOf(v); if (t === 'TROOF') return v; if (t === 'NOOB') return false; if (t === 'YARN') return v !== ''; return this.num(v) !== 0; };
  LP.toNumber = function (v, what) {
    var t = this.typeOf(v);
    if (t === 'NUMBR' || t === 'NUMBAR') return v;
    if (t === 'TROOF') return v ? 1 : 0;
    if (t === 'NOOB') return 0;
    var s = v.trim();
    if (/^-?\d+$/.test(s)) return parseInt(s, 10);
    if (/^-?(\d+\.\d*|\.\d+)$/.test(s)) return F(parseFloat(s));
    throw new LErr('can\'t turn the YARN "' + v + '" into a number' + (what ? ' for ' + what : ''), this.line);
  };
  LP.cast = function (v, type) {
    switch (type) {
      case 'YARN': return this.toYarn(v);
      case 'TROOF': return this.toTroof(v);
      case 'NUMBR': { var n = this.toNumber(v); return Math.trunc(this.num(n)); }
      case 'NUMBAR': { var x = this.toNumber(v); return F(this.num(x)); }
      case 'NOOB': return null;
    }
    throw new LErr('unknown type ' + type, this.line);
  };
  LP.interp = function (parts, scope) {
    var self = this;
    return parts.map(function (p) { if (typeof p === 'string') return p; return self.toYarn(self.getVar(p.v, scope)); }).join('');
  };
  LP.getVar = function (name, scope) {
    for (var s = scope; s; s = s.parent) if (name in s.vars) return s.vars[name];
    throw new LErr('the variable ' + name + ' doesn\'t exist yet. Make it first with I HAS A ' + name, this.line);
  };
  LP.setVar = function (name, v, scope) {
    for (var s = scope; s; s = s.parent) if (name in s.vars) { s.vars[name] = v; return; }
    throw new LErr('the variable ' + name + ' doesn\'t exist yet. Make it first with I HAS A ' + name, this.line);
  };
  var BINOPS = { 'SUM': 1, 'DIFF': 1, 'PRODUKT': 1, 'QUOSHUNT': 1, 'MOD': 1, 'BIGGR': 1, 'SMALLR': 1, 'BOTH': 1, 'EITHER': 1, 'WON': 1 };
  // Expression parser working on a token list with a position object
  LP.expr = function (T, scope) {
    var t = T.toks[T.p];
    if (!t) throw new LErr('an expression was expected here', this.line);
    T.p++;
    if (t.k === 'n') return t.float ? F(t.v) : t.v;
    if (t.k === 's') return this.interp(t.parts, scope);
    var w = t.v, self = this;
    var peek = function (o) { var x = T.toks[T.p + (o || 0)]; return x && x.k === 'w' ? x.v : null; };
    var eatAN = function () { if (peek() === 'AN') T.p++; };
    switch (w) {
      case 'WIN': return true;
      case 'FAIL': return false;
      case 'NOOB': return null;
      case 'IT': return scope.root.vars.IT === undefined ? null : this.getVar('IT', scope);
      case 'NOT': return !this.toTroof(this.expr(T, scope));
      case 'MAEK': { var v = this.expr(T, scope); if (peek() === 'A') T.p++; var ty = peek(); T.p++; return this.cast(v, ty); }
      case 'SMOOSH': case 'ALL': case 'ANY': {
        if (w !== 'SMOOSH') { if (peek() !== 'OF') throw new LErr(w + ' needs OF after it', this.line); T.p++; }
        var vals = [];
        while (T.p < T.toks.length && peek() !== 'MKAY') { vals.push(this.expr(T, scope)); eatAN(); }
        if (peek() === 'MKAY') T.p++;
        if (w === 'SMOOSH') return vals.map(function (x) { return self.toYarn(x); }).join('');
        if (w === 'ALL') return vals.every(function (x) { return self.toTroof(x); });
        return vals.some(function (x) { return self.toTroof(x); });
      }
      case 'DIFFRINT': { var a0 = this.expr(T, scope); eatAN(); var b0 = this.expr(T, scope); return !this.same(a0, b0); }
      case 'I': {
        if (peek() === 'IZ') {
          T.p++;
          var fname = peek(); T.p++;
          var args = [];
          while (peek() === 'YR') { T.p++; args.push(this.expr(T, scope)); if (peek() === 'AN' && peek(1) === 'YR') T.p++; }
          if (peek() === 'MKAY') T.p++;
          return this.call(fname, args, scope);
        }
        break;
      }
    }
    if (BINOPS[w]) {
      if (w === 'BOTH' && peek() === 'SAEM') { T.p++; var x1 = this.expr(T, scope); eatAN(); var y1 = this.expr(T, scope); return this.same(x1, y1); }
      if (peek() !== 'OF') throw new LErr(w + ' needs OF after it (like ' + w + ' OF x AN y)', this.line);
      T.p++;
      var a = this.expr(T, scope); eatAN(); var b = this.expr(T, scope);
      return this.binop(w, a, b);
    }
    if (/^[A-Za-z_]\w*$/.test(w)) {
      if (peek() === 'IS' || peek() === 'R') { T.p--; throw new LErr('assignment can\'t go here', this.line); }
      return this.getVar(w, scope);
    }
    throw new LErr('I don\'t understand "' + w + '" here', this.line);
  };
  LP.same = function (a, b) {
    var ta = this.typeOf(a), tb = this.typeOf(b);
    if ((ta === 'NUMBR' || ta === 'NUMBAR') && (tb === 'NUMBR' || tb === 'NUMBAR')) return this.num(a) === this.num(b);
    if (ta !== tb) return false;
    return a === b;
  };
  LP.binop = function (op, a, b) {
    if (op === 'BOTH' || op === 'EITHER' || op === 'WON') { var p = this.toTroof(a), q = this.toTroof(b); return op === 'BOTH' ? p && q : op === 'EITHER' ? p || q : p !== q; }
    var x = this.toNumber(a, op + ' OF'), y = this.toNumber(b, op + ' OF');
    var fl = (x && x.float) || (y && y.float), u = this.num(x), v = this.num(y), r;
    switch (op) {
      case 'SUM': r = u + v; break;
      case 'DIFF': r = u - v; break;
      case 'PRODUKT': r = u * v; break;
      case 'QUOSHUNT': if (v === 0) throw new LErr('QUOSHUNT OF ... AN 0: you can\'t divide by zero', this.line); r = fl ? u / v : Math.trunc(u / v); break;
      case 'MOD': if (v === 0) throw new LErr('MOD OF ... AN 0: you can\'t divide by zero', this.line); r = u % v; break;
      case 'BIGGR': r = Math.max(u, v); break;
      case 'SMALLR': r = Math.min(u, v); break;
    }
    return fl ? F(r) : r;
  };
  LP.call = function (name, args, scope) {
    var f = this.funcs[name];
    if (!f) throw new LErr('there is no function called ' + name + '. Make it with HOW IZ I ' + name, this.line);
    if (args.length !== f.params.length) throw new LErr(name + ' wants ' + f.params.length + ' YR values but got ' + args.length, this.line);
    if (++this.depth > 1000) throw new LErr('too much recursion: ' + name + ' probably calls itself forever', this.line);
    var fs = { vars: { IT: null }, parent: null }; fs.root = fs;
    f.params.forEach(function (p, i) { fs.vars[p] = args[i]; });
    var savedLine = this.line;
    try { this.block(f.body, fs); return fs.vars.IT; }
    catch (e) { if (e instanceof LRet) return e.v; if (e instanceof LBreak) return null; throw e; }
    finally { this.depth--; this.line = savedLine; }
  };
  // Parse program lines into a tree of statements
  function lolParse(lines) {
    var p = 0;
    var W = function (L, i) { var t = L.toks[i]; return t && t.k === 'w' ? t.v : null; };
    var words = function (L) { return L.toks.map(function (t) { return t.k === 'w' ? t.v : '\u0000'; }).join(' '); };
    function block(ends) {
      var out = [];
      while (p < lines.length) {
        var L = lines[p], ws = words(L);
        for (var k = 0; k < ends.length; k++) if (ws === ends[k] || ws.indexOf(ends[k] + ' ') === 0) return out;
        p++;
        out.push(stmt(L, ws));
      }
      if (ends.length) throw new LErr('this block never ends: ' + ends[0] + ' is missing', lines.length ? lines[lines.length - 1].line : 1);
      return out;
    }
    function stmt(L, ws) {
      if (ws === 'O RLY?') {
        var node = { t: 'orly', line: L.line, ya: [], mebbe: [], no: null };
        if (p >= lines.length || words(lines[p]) !== 'YA RLY') throw new LErr('O RLY? must be followed by YA RLY', L.line);
        p++;
        node.ya = block(['MEBBE', 'NO WAI', 'OIC']);
        while (words(lines[p]).indexOf('MEBBE') === 0) { var ml = lines[p]; p++; node.mebbe.push({ L: ml, body: block(['MEBBE', 'NO WAI', 'OIC']) }); }
        if (words(lines[p]) === 'NO WAI') { p++; node.no = block(['OIC']); }
        p++;
        return node;
      }
      if (ws === 'WTF?') {
        var sw = { t: 'wtf', line: L.line, cases: [], dflt: null };
        while (p < lines.length && words(lines[p]).indexOf('OMG ') === 0) { var cl = lines[p]; p++; sw.cases.push({ L: cl, body: block(['OMG', 'OMGWTF', 'OIC']) }); }
        if (p < lines.length && words(lines[p]) === 'OMGWTF') { p++; sw.dflt = block(['OIC']); }
        if (p >= lines.length || words(lines[p]) !== 'OIC') throw new LErr('WTF? must end with OIC', L.line);
        p++;
        return sw;
      }
      if (ws.indexOf('IM IN YR ') === 0) {
        var label = W(L, 3);
        var body = block(['IM OUTTA YR ' + label]);
        p++;
        return { t: 'loop', line: L.line, L: L, label: label, body: body };
      }
      if (ws.indexOf('HOW IZ I ') === 0 || ws.indexOf('HOW DUZ I ') === 0) {
        var fname = W(L, 3), params = [];
        for (var i = 4; i < L.toks.length; i++) if (W(L, i) === 'YR') params.push(W(L, i + 1));
        var fb = block(['IF U SAY SO']);
        p++;
        return { t: 'func', line: L.line, name: fname, params: params, body: fb };
      }
      return { t: 'line', line: L.line, L: L };
    }
    // HAI ... KTHXBYE
    var first = lines.length ? words(lines[0]) : '';
    if (first.indexOf('HAI') !== 0) throw new LErr('a LOLCODE program must start with HAI 1.2', lines.length ? lines[0].line : 1);
    p = 1;
    var prog = block(['KTHXBYE']);
    if (p >= lines.length) throw new LErr('the program must end with KTHXBYE', lines.length ? lines[lines.length - 1].line : 1);
    return prog;
  }
  LP.block = function (list, scope) { for (var i = 0; i < list.length; i++) this.exec(list[i], scope); };
  LP.exec = function (s, scope) {
    this.line = s.line; this.tick();
    var self = this;
    switch (s.t) {
      case 'func': this.funcs[s.name] = s; return;
      case 'orly': {
        if (this.toTroof(scope.root.vars.IT)) return this.block(s.ya, scope);
        for (var i = 0; i < s.mebbe.length; i++) {
          var T = { toks: s.mebbe[i].L.toks, p: 1 };
          this.line = s.mebbe[i].L.line;
          var c = this.expr(T, scope);
          scope.root.vars.IT = c;
          if (this.toTroof(c)) return this.block(s.mebbe[i].body, scope);
        }
        if (s.no) this.block(s.no, scope);
        return;
      }
      case 'wtf': {
        var it = scope.root.vars.IT, start = -1;
        for (var k = 0; k < s.cases.length; k++) {
          var lit = this.expr({ toks: s.cases[k].L.toks, p: 1 }, scope);
          if (this.same(it, lit)) { start = k; break; }
        }
        try {
          if (start >= 0) { for (var j = start; j < s.cases.length; j++) this.block(s.cases[j].body, scope); if (s.dflt) this.block(s.dflt, scope); }
          else if (s.dflt) this.block(s.dflt, scope);
        } catch (e) { if (!(e instanceof LBreak)) throw e; }
        return;
      }
      case 'loop': {
        var L = s.L, W = function (i) { var t = L.toks[i]; return t && t.k === 'w' ? t.v : null; };
        var op = W(4), vname = null, cond = null, condKind = null;
        if (op === 'UPPIN' || op === 'NERFIN') { vname = W(6); condKind = W(7); if (condKind === 'TIL' || condKind === 'WILE') cond = 8; }
        else if (op && /^[A-Za-z_]\w*$/.test(op) && W(5) === 'YR') { vname = W(6); condKind = W(7); if (condKind === 'TIL' || condKind === 'WILE') cond = 8; }
        var ls = scope;
        if (vname) {
          var exists = false; for (var sc = scope; sc; sc = sc.parent) if (vname in sc.vars) exists = true;
          if (!exists) { ls = { vars: {}, parent: scope, root: scope.root }; ls.vars[vname] = 0; }
        }
        for (;;) {
          this.tick();
          if (cond !== null) {
            this.line = s.line;
            var cv = this.toTroof(this.expr({ toks: L.toks, p: cond }, ls));
            if (condKind === 'TIL' ? cv : !cv) break;
          }
          try { this.block(s.body, ls); }
          catch (e) { if (e instanceof LBreak) break; throw e; }
          if (vname) {
            var cur = this.num(this.toNumber(this.getVar(vname, ls)));
            if (op === 'UPPIN') this.setVar(vname, cur + 1, ls);
            else if (op === 'NERFIN') this.setVar(vname, cur - 1, ls);
            else {
              var r = this.call(op, [this.getVar(vname, ls)], ls);
              this.setVar(vname, r, ls);
            }
          }
        }
        return;
      }
      case 'line': return this.line1(s.L, scope);
    }
  };
  LP.line1 = function (L, scope) {
    var toks = L.toks, W = function (i) { var t = toks[i]; return t && t.k === 'w' ? t.v : null; };
    var w0 = W(0), self = this;
    if (w0 === 'CAN' && W(1) === 'HAS') return;
    if (w0 === 'VISIBLE' || w0 === 'INVISIBLE') {
      var T = { toks: toks, p: 1 }, out = '', nl = true;
      while (T.p < toks.length) {
        if (W(T.p) === '!' ) { nl = false; T.p++; continue; }
        out += this.toYarn(this.expr(T, scope));
        if (W(T.p) === 'AN') T.p++;
      }
      var last = toks[toks.length - 1];
      if (last && last.k === 'w' && last.v.endsWith('!') && last.v !== '!') nl = false;
      this.out += out + (nl ? '\n' : '');
      return;
    }
    if (w0 === 'GIMMEH') {
      var line = this.ip < this.inp.length ? this.inp[this.ip++] : '';
      var name = W(1);
      try { this.setVar(name, line, scope); } catch (e) { scope.vars[name] = line; }
      return;
    }
    if (w0 === 'I' && W(1) === 'HAS' && W(2) === 'A') {
      var vn = W(3), val = null;
      if (W(4) === 'ITZ') {
        if (W(5) === 'A' && ['NUMBR', 'NUMBAR', 'YARN', 'TROOF', 'NOOB', 'BUKKIT'].indexOf(W(6)) >= 0) val = { NUMBR: 0, NUMBAR: F(0), YARN: '', TROOF: false, NOOB: null, BUKKIT: null }[W(6)];
        else { var T2 = { toks: toks, p: 5 }; val = this.expr(T2, scope); }
      }
      scope.vars[vn] = val;
      return;
    }
    if (w0 === 'GTFO') throw new LBreak();
    if (w0 === 'FOUND' && W(1) === 'YR') { var rv = this.expr({ toks: toks, p: 2 }, scope); throw new LRet(rv); }
    if (W(1) === 'R') {
      var v = this.expr({ toks: toks, p: 2 }, scope);
      this.setVar(w0, v, scope);
      return;
    }
    if (W(1) === 'IS' && W(2) === 'NOW' && W(3) === 'A') { this.setVar(w0, this.cast(this.getVar(w0, scope), W(4)), scope); return; }
    if (['YA', 'NO', 'MEBBE', 'OIC', 'OMG', 'OMGWTF', 'KTHXBYE', 'IF', 'IM'].indexOf(w0) >= 0) throw new LErr('"' + toks.map(function (t) { return t.v || '"..."'; }).join(' ') + '" is in the wrong place', L.line);
    // expression statement -> IT
    var T3 = { toks: toks, p: 0 };
    var res = this.expr(T3, scope);
    if (T3.p < toks.length) throw new LErr('I don\'t understand "' + (toks[T3.p].v || '"..."') + '" at the end of this line', L.line);
    scope.root.vars.IT = res;
    void self;
  };
  function lolRun(code, stdin) {
    var I = new LolInterp(stdin);
    try {
      var prog = lolParse(lolTokens(code));
      var root = { vars: { IT: null }, parent: null }; root.root = root;
      // functions can be used before they're defined
      prog.forEach(function (s) { if (s.t === 'func') I.funcs[s.name] = s; });
      I.block(prog, root);
      return { out: I.out, err: '' };
    } catch (e) {
      if (e instanceof LErr) return { out: I.out, err: (/^Time limit/.test(e.message) ? '' : 'Line ' + e.line + ': ') + e.message };
      if (e instanceof LBreak) return { out: I.out, err: '' };
      if (e instanceof LRet) return { out: I.out, err: '' };
      return { out: I.out, err: 'Error: ' + (e && e.message || e) };
    }
  }
  G.LOL = { run: lolRun };

  /* ===================== Emojicode ===================== */
  function EErr(msg, line) { this.message = msg; this.line = line; }
  function ERet(v) { this.v = v; }
  function EFloat(v) { this.v = v; }
  var isPict = function (ch) { return /\p{Extended_Pictographic}/u.test(ch) || /[\u2190-\u21ff\u2300-\u23ff\u25a0-\u27bf\u2b00-\u2bff\u2049\u203c\u3030\u303d]/.test(ch); };
  var TYPES = { '🔢': 1, '💯': 1, '🔡': 1, '👌': 1, '⚪': 1, '🔣': 1 };
  function emojiLex(src) {
    // strip variation selectors, zero width joiners and skin tones outside strings
    var cps = Array.from(src), toks = [], i = 0, n = cps.length, line = 1;
    var push = function (k, v) { toks.push({ k: k, v: v, line: line }); };
    var skip = function (c) { return c === '\uFE0F' || c === '\uFE0E' || c === '\u200D' || /[\u{1F3FB}-\u{1F3FF}]/u.test(c); };
    while (i < n) {
      var c = cps[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c) || skip(c)) { i++; continue; }
      if (c === '💭') {
        if (cps[i + 1] === '🔜') { while (i < n && !(cps[i] === '🔚' && cps[i + 1] === '💭')) { if (cps[i] === '\n') line++; i++; } i += 2; continue; }
        while (i < n && cps[i] !== '\n') i++; continue;
      }
      if (c === '🔤') {
        var parts = [], s = '', j = i + 1, l0 = line;
        while (j < n && cps[j] !== '🔤') {
          if (cps[j] === '❌') {
            var d = cps[j + 1];
            var map = { 'n': '\n', 't': '\t', 'r': '\r', '🔤': '🔤', '❌': '❌', '🧲': '🧲', 'e': '\x1b' };
            if (map[d] !== undefined) { s += map[d]; j += 2; continue; }
          }
          if (cps[j] === '🧲') {
            var k = j + 1, inner = [];
            while (k < n && cps[k] !== '🧲') inner.push(cps[k++]);
            if (k >= n) throw new EErr('🧲 interpolation is never closed with another 🧲', line);
            if (s) parts.push(s); s = '';
            parts.push({ toks: emojiLex(inner.join('')).slice(0, -1).map(function (t) { t.line = line; return t; }) });
            j = k + 1; continue;
          }
          if (cps[j] === '\n') line++;
          s += cps[j]; j++;
        }
        if (j >= n) throw new EErr('this 🔤 string is never closed with another 🔤', l0);
        if (s || !parts.length) parts.push(s);
        toks.push({ k: 'str', parts: parts, line: l0 });
        i = j + 1; continue;
      }
      if (/[0-9]/.test(c) || (c === '-' && /[0-9]/.test(cps[i + 1] || ''))) {
        var num = c; i++;
        while (i < n && /[0-9_]/.test(cps[i])) num += cps[i++];
        if (cps[i] === '.' && /[0-9]/.test(cps[i + 1] || '')) { num += cps[i++]; while (i < n && /[0-9]/.test(cps[i])) num += cps[i++]; push('float', parseFloat(num.replace(/_/g, ''))); }
        else push('int', parseInt(num.replace(/_/g, ''), 10));
        continue;
      }
      if (isPict(c)) {
        // combine some two-emoji operators
        var two = c + (cps[i + 1] && skip(cps[i + 1]) ? '' : '');
        var nxt = i + 1; while (nxt < n && skip(cps[nxt])) nxt++;
        var c2 = cps[nxt];
        if ((c === '◀' || c === '▶') && c2 === '🙌') { push('e', c + '🙌'); i = nxt + 1; continue; }
        if (c === '🖍' && c2 === '🆕') { push('e', '🖍🆕'); i = nxt + 1; continue; }
        if (c === '🙅' && c2 === '↪') { push('e', '🙅↪'); i = nxt + 1; continue; }
        if (c === '⬅' && c2 && /[➕➖✖➗🚮]/u.test(c2)) { push('e', '⬅' + c2); i = nxt + 1; continue; }
        if (c === '🆕' && c2 === '⏩') { var nn = nxt + 1; while (nn < n && skip(cps[nn])) nn++; push('e', cps[nn] === '⏩' ? '🆕⏩' : '🆕⏩'); i = cps[nn] === '⏩' ? nn + 1 : nxt + 1; continue; }
        if (c === '🆕' && c2 === '🔡') {
          var n3 = nxt + 1; while (n3 < n && skip(cps[n3])) n3++;
          if (cps[n3] === '▶') { var n4 = n3 + 1; while (n4 < n && skip(cps[n4])) n4++; if (cps[n4] === '👂') { push('e', '👂'); i = n4 + 1; continue; } }
        }
        void two;
        push('e', c); i++; continue;
      }
      if (/[A-Za-z_\u00C0-\u024F]/.test(c)) {
        var id = '';
        while (i < n && /[\w\u00C0-\u024F]/.test(cps[i])) id += cps[i++];
        push('id', id); continue;
      }
      if (c === '-' ) { push('e', '➖'); i++; continue; }
      throw new EErr('unexpected character "' + c + '"', line);
    }
    push('eof', '');
    return toks;
  }
  var BINP = { '✖': 3, '➗': 3, '🚮': 3, '➕': 2, '➖': 2, '👈': 2, '👉': 2, '◀': 1, '▶': 1, '◀🙌': 1, '▶🙌': 1, '🙌': 1, '😜': 1, '⭕': 0.6, '❌': 0.5, '💢': 0.4, '🤝': 0.2, '👐': 0.1 };
  function EParser(toks) { this.t = toks; this.p = 0; this.classes = {}; }
  var EP = EParser.prototype;
  EP.peek = function (o) { return this.t[this.p + (o || 0)]; };
  EP.is = function (v, o) { var t = this.peek(o); return t && t.k === 'e' && t.v === v; };
  EP.next = function () { return this.t[this.p++]; };
  EP.expect = function (v, what) { if (!this.is(v)) this.fail('expected ' + v + (what ? ' ' + what : '')); this.p++; };
  EP.fail = function (msg) { var t = this.peek(); throw new EErr(msg + (t.k === 'eof' ? ' but the code ended' : ' but found ' + (t.v !== undefined ? t.v : 'a string')), t.line); };
  EP.program = function () {
    var main = null, classes = [];
    while (this.peek().k !== 'eof') {
      if (this.is('🏁')) { this.p++; main = this.block(); continue; }
      if (this.is('🐇')) { classes.push(this.classDef()); continue; }
      if (this.is('📦')) { this.p++; this.p++; if (this.peek().k === 'e') this.p++; continue; }
      this.fail('expected 🏁 🍇 (the start of the program)');
    }
    if (!main) throw new EErr('the program needs a 🏁 🍇 ... 🍉 block to start in', 1);
    return { main: main, classes: classes };
  };
  EP.skipType = function () {
    var t = this.peek();
    if (t.k === 'e' && t.v === '🍬') { this.p++; return this.skipType(); }
    if (t.k === 'e' && t.v === '🍨') { this.p++; var d = 1; while (d && this.peek().k !== 'eof') { if (this.is('🍨')) d++; if (this.is('🍆')) d--; this.p++; } return true; }
    if (t.k === 'e' && (TYPES[t.v] || this.classes[t.v])) { this.p++; return true; }
    return false;
  };
  EP.isTypeAt = function (o) {
    var t = this.peek(o);
    return t && t.k === 'e' && (TYPES[t.v] || this.classes[t.v] || t.v === '🍨' || t.v === '🍬');
  };
  EP.classDef = function () {
    var line = this.next().line, name = this.next().v;
    this.classes[name] = true;
    this.expect('🍇', 'to start the class');
    var cls = { name: name, fields: [], inits: [], methods: {}, line: line };
    while (!this.is('🍉')) {
      if (this.peek().k === 'eof') this.fail('expected 🍉 to end the class');
      if (this.is('🖍🆕')) { this.p++; var f = this.next(); cls.fields.push(f.v); this.skipType(); continue; }
      if (this.is('🔒') || this.is('🔐') || this.is('🔓')) { this.p++; continue; }
      if (this.is('🆕')) {
        this.p++;
        var params = this.params();
        cls.inits.push({ params: params, body: this.block() });
        continue;
      }
      if (this.is('❗')) {
        this.p++;
        var mname = this.next().v;
        var mp = this.params();
        if (this.is('➡')) { this.p++; this.skipType(); }
        cls.methods[mname] = { params: mp, body: this.block() };
        continue;
      }
      this.fail('expected 🖍🆕, 🆕 or ❗️ inside the class');
    }
    this.p++;
    return cls;
  };
  EP.params = function () {
    var ps = [];
    for (;;) {
      if (this.is('🍼')) { this.p++; var pn = this.next().v; this.skipType(); ps.push({ name: pn, auto: true }); continue; }
      if (this.peek().k === 'id' && this.isTypeAt(1)) { var nm = this.next().v; this.skipType(); ps.push({ name: nm }); continue; }
      break;
    }
    return ps;
  };
  EP.block = function () {
    this.expect('🍇', 'to start a block');
    var list = [];
    while (!this.is('🍉')) {
      if (this.peek().k === 'eof') this.fail('expected 🍉 to end the block');
      list.push(this.stmt());
    }
    this.p++;
    return list;
  };
  EP.stmt = function () {
    var t = this.peek(), line = t.line;
    if (t.k === 'e') {
      switch (t.v) {
        case '😀': { this.p++; var e = this.expr(); this.expect('❗', 'after the 😀'); return { t: 'print', e: e, line: line }; }
        case '↪': {
          this.p++;
          var c = this.expr(), a = this.block(), node = { t: 'if', c: c, a: a, b: null, line: line }, cur = node;
          while (this.is('🙅↪')) { var l2 = this.next().line; var c2 = this.expr(), b2 = this.block(); cur.b = [{ t: 'if', c: c2, a: b2, b: null, line: l2 }]; cur = cur.b[0]; }
          if (this.is('🙅')) { this.p++; cur.b = this.block(); }
          return node;
        }
        case '🔁': { this.p++; var wc = this.expr(); return { t: 'while', c: wc, body: this.block(), line: line }; }
        case '🔂': { this.p++; var v = this.next(); if (v.k !== 'id') this.fail('🔂 needs a variable name'); var it = this.expr(); return { t: 'for', v: v.v, it: it, body: this.block(), line: line }; }
        case '↩': { this.p++; if (this.is('🍉')) return { t: 'ret', e: null, line: line }; return { t: 'ret', e: this.expr(), line: line }; }
        case '🖍🆕': { this.p++; var dn = this.next(); this.skipType(); return { t: 'decl', name: dn.v, line: line }; }
      }
    }
    if (t.k === 'id' && this.peek(1).k === 'e' && /^⬅/.test(this.peek(1).v)) {
      this.p += 2;
      var op = this.peek(-1).v.slice(1);
      return { t: 'opset', name: t.v, op: op || null, e: this.expr(), line: line };
    }
    var ex = this.expr();
    if (this.is('➡')) {
      this.p++;
      if (this.is('🖍🆕')) { this.p++; return { t: 'set', name: this.next().v, e: ex, decl: 'var', line: line }; }
      if (this.is('🖍')) { this.p++; return { t: 'set', name: this.next().v, e: ex, decl: null, line: line }; }
      var nt = this.next(); if (nt.k !== 'id') { this.p--; this.fail('expected a variable name after ➡️'); }
      return { t: 'set', name: nt.v, e: ex, decl: 'const', line: line };
    }
    return { t: 'expr', e: ex, line: line };
  };
  EP.expr = function (minP) {
    minP = minP || 0;
    var l = this.unary();
    for (;;) {
      var t = this.peek();
      if (t.k !== 'e' || BINP[t.v] === undefined || BINP[t.v] <= minP - 0.001 || BINP[t.v] < minP) break;
      this.p++;
      var r = this.expr(BINP[t.v] + 0.01);
      l = { t: 'bin', op: t.v, l: l, r: r, line: t.line };
    }
    return l;
  };
  EP.unary = function () {
    if (this.is('❎')) { this.p++; return { t: 'not', e: this.unary() }; }
    if (this.is('🍺')) { var l = this.next().line; return { t: 'unwrap', e: this.unary(), line: l }; }
    return this.primary();
  };
  EP.argsUntilBang = function () {
    var args = [];
    while (!this.is('❗')) { if (this.peek().k === 'eof') this.fail('expected ❗️ to finish the call'); args.push(this.expr()); }
    this.p++;
    return args;
  };
  EP.primary = function () {
    var t = this.next(), line = t.line;
    switch (t.k) {
      case 'int': return { t: 'num', v: t.v };
      case 'float': return { t: 'float', v: t.v };
      case 'str': {
        var self = this;
        return { t: 'str', parts: t.parts.map(function (p) { if (typeof p === 'string') return p; var sub = new EParser(p.toks.concat([{ k: 'eof', v: '' }])); sub.classes = self.classes; return sub.expr(); }), line: line };
      }
      case 'id': return { t: 'var', name: t.v, line: line };
      case 'e':
        switch (t.v) {
          case '👍': return { t: 'lit', v: true };
          case '👎': return { t: 'lit', v: false };
          case '🤷': return { t: 'lit', v: null };
          case '🤜': { var e = this.expr(); this.expect('🤛', 'to close the 🤜 group'); return e; }
          case '🍿': { var items = []; while (!this.is('🍆')) { if (this.peek().k === 'eof') this.fail('expected 🍆 to end the 🍿 list'); items.push(this.expr()); } this.p++; return { t: 'list', items: items, line: line }; }
          case '🍪': { var ps = []; while (!this.is('🍪')) { if (this.peek().k === 'eof') this.fail('expected 🍪 to end the string join'); ps.push(this.expr()); } this.p++; return { t: 'concat', parts: ps, line: line }; }
          case '🆕⏩': { var ra = this.argsUntilBang(); return { t: 'range', args: ra, line: line }; }
          case '👂': { this.expect('❗', 'after 🆕🔡▶️👂🏼'); return { t: 'readline', line: line }; }
          case '🆕': {
            var cn = this.next();
            if (cn.k === 'e' && cn.v === '🔡' && this.is('▶')) { this.p++; if (this.is('👂')) this.p++; this.expect('❗'); return { t: 'readline', line: line }; }
            var na = this.argsUntilBang();
            return { t: 'new', cls: cn.v, args: na, line: line };
          }
          case '🍇': { // closure: 🍇 name 🔢 ➡️ 🔢  ...statements... 🍉
            var params = this.params();
            if (this.is('➡')) { this.p++; this.skipType(); }
            var body = [];
            while (!this.is('🍉')) { if (this.peek().k === 'eof') this.fail('expected 🍉 to end the closure'); body.push(this.stmt()); }
            this.p++;
            return { t: 'closure', params: params, body: body, line: line };
          }
          case '⁉': { var callee = this.unary(); var ca = this.argsUntilBang(); return { t: 'callc', f: callee, args: ca, line: line }; }
          case '🐕': return { t: 'this', line: line };
        }
        // method call: 🔡 value args❗️
        if (!BINP[t.v] && ['🍉', '🍇', '❗', '➡', '🍆', '🤛'].indexOf(t.v) < 0) {
          var recv = this.expr();
          var margs = this.argsUntilBang();
          return { t: 'mcall', m: t.v, recv: recv, args: margs, line: line };
        }
    }
    this.p--;
    this.fail('expected a value');
  };

  function EInterp(stdin, classes) {
    var lines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    this.inp = lines; this.ip = 0; this.out = ''; this.steps = 0; this.t0 = Date.now(); this.depth = 0;
    var self = this; this.classes = {};
    classes.forEach(function (c) { self.classes[c.name] = c; });
  }
  var EI = EInterp.prototype;
  EI.tick = function () { if (++this.steps % 20000 === 0 && Date.now() - this.t0 > TIME) throw new EErr('Time limit: your program ran for too long. A 🔁 loop probably never ends.', this.line); };
  EI.typeName = function (v) { if (typeof v === 'number') return '🔢'; if (v instanceof EFloat) return '💯'; if (typeof v === 'string') return '🔡'; if (typeof v === 'boolean') return '👌'; if (Array.isArray(v)) return '🍨'; if (v === null) return '🤷'; if (v && v.closure) return '🍇'; if (v && v.cls) return v.cls.name; return '?'; };
  EI.toStr = function (v) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    if (v instanceof EFloat) return String(v.v);
    if (typeof v === 'boolean') return v ? '👍' : '👎';
    if (v === null) return '🤷';
    if (Array.isArray(v)) { var self = this; return '🍿' + v.map(function (x) { return self.toStr(x); }).join(' ') + '🍆'; }
    if (v && v.cls) return v.cls.name;
    return '🍇';
  };
  EI.numv = function (v, op) { if (typeof v === 'number') return v; if (v instanceof EFloat) return v.v; throw new EErr(op + ' only works on numbers (🔢 or 💯), not on ' + this.typeName(v) + '. Turn text into a number with 🔢 text 10❗️', this.line); };
  EI.lookup = function (name, env) {
    for (var e = env; e; e = e.parent) if (e.vars.has(name)) return e;
    return null;
  };
  EI.get = function (name, env) {
    var e = this.lookup(name, env);
    if (!e) throw new EErr('variable "' + name + '" doesn\'t exist. Make it first, like: 5 ➡️ ' + name, this.line);
    return e.vars.get(name);
  };
  EI.set = function (name, v, env, decl) {
    var e = this.lookup(name, env);
    if (decl === 'const') { if (e && e === env) throw new EErr('"' + name + '" already exists. To change a variable, make it with 🖍🆕 and change it with ➡️ 🖍 ' + name, this.line); env.vars.set(name, v); env.consts[name] = true; return; }
    if (decl === 'var') { env.vars.set(name, v); return; }
    if (!e) throw new EErr('variable "' + name + '" doesn\'t exist. Make it first with ' + this.toStr(v) + ' ➡️ 🖍🆕 ' + name, this.line);
    if (e.consts && e.consts[name]) throw new EErr('"' + name + '" is a constant (made with ➡️ ' + name + '). Make it with ➡️ 🖍🆕 ' + name + ' if you want to change it.', this.line);
    e.vars.set(name, v);
  };
  function Env(parent) { this.vars = new Map(); this.parent = parent || null; this.consts = {}; }
  EI.block = function (list, env) { for (var i = 0; i < list.length; i++) this.stmt(list[i], env); };
  EI.stmt = function (s, env) {
    this.line = s.line || this.line; this.tick();
    switch (s.t) {
      case 'print': {
        var v = this.eval(s.e, env);
        if (typeof v !== 'string') throw new EErr('😀 prints 🔡 text, but this is a ' + this.typeName(v) + '. Turn it into text first: 😀 🔡 value❗️❗️ or put it inside a string with 🧲value🧲', this.line);
        this.out += v + '\n'; return;
      }
      case 'if': {
        var c = this.eval(s.c, env);
        if (typeof c !== 'boolean') throw new EErr('↪️ needs a 👌 (👍 or 👎) condition, not a ' + this.typeName(c), this.line);
        if (c) this.block(s.a, new Env(env)); else if (s.b) this.block(s.b, new Env(env));
        return;
      }
      case 'while': {
        for (;;) {
          this.tick();
          var w = this.eval(s.c, env);
          if (typeof w !== 'boolean') throw new EErr('🔁 needs a 👌 (👍 or 👎) condition', this.line);
          if (!w) break;
          this.block(s.body, new Env(env));
        }
        return;
      }
      case 'for': {
        var it = this.eval(s.it, env), items;
        if (Array.isArray(it)) items = it.slice();
        else if (typeof it === 'string') items = Array.from(it);
        else if (it && it.range) { items = []; var r = it.range; if (r[2] > 0) for (var k = r[0]; k < r[1]; k += r[2]) items.push(k); else for (var k2 = r[0]; k2 > r[1]; k2 += r[2]) items.push(k2); }
        else throw new EErr('🔂 can go through a 🍿 list, a ⏩ range or a 🔡 string, not a ' + this.typeName(it), this.line);
        for (var i = 0; i < items.length; i++) { this.tick(); var e2 = new Env(env); e2.vars.set(s.v, items[i]); this.block(s.body, e2); }
        return;
      }
      case 'ret': throw new ERet(s.e ? this.eval(s.e, env) : null);
      case 'decl': env.vars.set(s.name, null); return;
      case 'set': { var sv = this.eval(s.e, env); if (s.decl === null && this.inObj && this.inObj.fields.has(s.name) && !this.lookup(s.name, env)) { this.inObj.fields.set(s.name, sv); return; } this.set(s.name, sv, env, s.decl); return; }
      case 'opset': {
        var objF = !this.lookup(s.name, env) && this.inObj && this.inObj.fields.has(s.name);
        var cur = objF ? this.inObj.fields.get(s.name) : this.get(s.name, env);
        var nv = s.op ? this.binop(s.op, cur, this.eval(s.e, env)) : this.eval(s.e, env);
        if (objF) this.inObj.fields.set(s.name, nv); else this.set(s.name, nv, env, null);
        return;
      }
      case 'expr': this.eval(s.e, env); return;
    }
  };
  EI.binop = function (op, a, b) {
    switch (op) {
      case '🤝': return a && b;
      case '👐': return a || b;
      case '🙌': return this.eq(a, b);
      case '😜': return a === b;
    }
    if (op === '➕' && typeof a === 'string' && typeof b === 'string') return a + b;
    var x = this.numv(a, op), y = this.numv(b, op), fl = a instanceof EFloat || b instanceof EFloat, r;
    switch (op) {
      case '➕': r = x + y; break;
      case '➖': r = x - y; break;
      case '✖': r = x * y; break;
      case '➗': if (y === 0 && !fl) throw new EErr('🤯 you can\'t divide a 🔢 by zero', this.line); r = fl ? x / y : Math.trunc(x / y); break;
      case '🚮': if (y === 0 && !fl) throw new EErr('🤯 you can\'t divide a 🔢 by zero', this.line); r = x % y; break;
      case '◀': return x < y;
      case '▶': return x > y;
      case '◀🙌': return x <= y;
      case '▶🙌': return x >= y;
      case '⭕': r = x & y; break;
      case '💢': r = x | y; break;
      case '❌': r = x ^ y; break;
      case '👈': r = x << y; break;
      case '👉': r = x >> y; break;
      default: throw new EErr('unknown operator ' + op, this.line);
    }
    return fl ? new EFloat(r) : r;
  };
  EI.eq = function (a, b) {
    if ((typeof a === 'number' || a instanceof EFloat) && (typeof b === 'number' || b instanceof EFloat)) return this.numv(a) === this.numv(b);
    if (Array.isArray(a) && Array.isArray(b)) { var self = this; return a.length === b.length && a.every(function (x, i) { return self.eq(x, b[i]); }); }
    return a === b;
  };
  EI.callFn = function (f, args) {
    if (!f || !f.closure) throw new EErr('⁉️ can only call a closure (🍇 ... 🍉)', this.line);
    if (args.length !== f.params.length) throw new EErr('this closure wants ' + f.params.length + ' value(s) but got ' + args.length, this.line);
    if (++this.depth > 800) throw new EErr('too much recursion', this.line);
    var e = new Env(f.env);
    f.params.forEach(function (p, i) { e.vars.set(p.name, args[i]); });
    var savedObj = this.inObj; this.inObj = f.obj || savedObj;
    try { this.block(f.body, e); return null; }
    catch (x) { if (x instanceof ERet) return x.v; throw x; }
    finally { this.depth--; this.inObj = savedObj; }
  };
  EI.eval = function (n, env) {
    var self = this;
    switch (n.t) {
      case 'num': return n.v;
      case 'float': return new EFloat(n.v);
      case 'lit': return n.v;
      case 'str': return n.parts.map(function (p) { return typeof p === 'string' ? p : self.toStr(self.eval(p, env)); }).join('');
      case 'var': {
        var e = this.lookup(n.name, env);
        if (e) return e.vars.get(n.name);
        if (this.inObj && this.inObj.fields.has(n.name)) return this.inObj.fields.get(n.name);
        return this.get(n.name, env);
      }
      case 'this': if (!this.inObj) throw new EErr('🐕 means "this object", so it only works inside a class', n.line); return this.inObj;
      case 'not': { var v = this.eval(n.e, env); if (typeof v !== 'boolean') throw new EErr('❎ needs a 👌 value', this.line); return !v; }
      case 'unwrap': { var u = this.eval(n.e, env); if (u === null) throw new EErr('🚨 unwrapped an optional that contained no value (🤷). The text probably wasn\'t a number.', n.line); return u; }
      case 'bin': {
        if (n.op === '🤝') { var a = this.eval(n.l, env); return a ? this.eval(n.r, env) : a; }
        if (n.op === '👐') { var b = this.eval(n.l, env); return b ? b : this.eval(n.r, env); }
        this.line = n.line || this.line;
        return this.binop(n.op, this.eval(n.l, env), this.eval(n.r, env));
      }
      case 'list': return n.items.map(function (x) { return self.eval(x, env); });
      case 'concat': return n.parts.map(function (x) { var v = self.eval(x, env); if (typeof v !== 'string') throw new EErr('🍪 joins 🔡 text only', n.line); return v; }).join('');
      case 'range': { var ra = n.args.map(function (x) { return self.numv(self.eval(x, env), '⏩'); }); return { range: [ra[0], ra[1], ra.length > 2 ? ra[2] : 1] }; }
      case 'readline': return this.ip < this.inp.length ? this.inp[this.ip++] : '';
      case 'closure': return { closure: true, params: n.params, body: n.body, env: env, obj: this.inObj };
      case 'callc': { var f = this.eval(n.f, env); this.line = n.line; return this.callFn(f, n.args.map(function (x) { return self.eval(x, env); })); }
      case 'new': {
        var cls = this.classes[n.cls];
        if (!cls) throw new EErr('there is no class ' + n.cls + '. Make it with 🐇 ' + n.cls + ' 🍇 ... 🍉', n.line);
        var obj = { cls: cls, fields: new Map() };
        cls.fields.forEach(function (f) { obj.fields.set(f, null); });
        var args = n.args.map(function (x) { return self.eval(x, env); });
        var init = cls.inits.filter(function (i) { return i.params.length === args.length; })[0];
        if (!init && (cls.inits.length || args.length)) throw new EErr(n.cls + ' has no 🆕 that takes ' + args.length + ' value(s)', n.line);
        if (init) {
          var ie = new Env(null), saved = this.inObj; this.inObj = obj;
          init.params.forEach(function (p, i) { if (p.auto) obj.fields.set(p.name, args[i]); else ie.vars.set(p.name, args[i]); });
          try { this.block(init.body, ie); } catch (x) { if (!(x instanceof ERet)) throw x; } finally { this.inObj = saved; }
        }
        return obj;
      }
      case 'mcall': return this.method(n, env);
    }
    throw new EErr('can\'t work out this value', this.line);
  };
  EI.method = function (n, env) {
    var self = this, recv = this.eval(n.recv, env), args = n.args.map(function (x) { return self.eval(x, env); });
    this.line = n.line;
    if (recv && recv.cls) {
      var m = recv.cls.methods[n.m];
      if (!m) throw new EErr(recv.cls.name + ' has no method ' + n.m, n.line);
      var me = new Env(null);
      m.params.forEach(function (p, i) { me.vars.set(p.name, args[i]); });
      var saved = this.inObj; this.inObj = recv;
      if (++this.depth > 800) throw new EErr('too much recursion', this.line);
      try { this.block(m.body, me); return null; }
      catch (x) { if (x instanceof ERet) return x.v; throw x; }
      finally { this.inObj = saved; this.depth--; }
    }
    switch (n.m) {
      case '🔡': {
        if (typeof recv === 'string') return recv;
        if (recv instanceof EFloat && args.length) return recv.v.toFixed(this.numv(args[0]));
        if (typeof recv === 'number' && args.length) return recv.toString(this.numv(args[0]));
        if (typeof recv === 'number' || recv instanceof EFloat || typeof recv === 'boolean') return this.toStr(recv);
        break;
      }
      case '🔢': {
        if (typeof recv === 'string') { var base = args.length ? this.numv(args[0]) : 10; var s = recv.trim(); var ok = base === 10 ? /^-?\d+$/.test(s) : /^-?[0-9a-z]+$/i.test(s); var p = parseInt(s, base); return ok && !isNaN(p) ? p : null; }
        if (recv instanceof EFloat) return Math.trunc(recv.v);
        if (typeof recv === 'number') return recv;
        break;
      }
      case '💯': {
        if (typeof recv === 'string') { var f = recv.trim(); return /^-?(\d+\.?\d*|\.\d+)$/.test(f) ? new EFloat(parseFloat(f)) : null; }
        if (typeof recv === 'number') return new EFloat(recv);
        if (recv instanceof EFloat) return recv;
        break;
      }
      case '🐔': case '📏': if (typeof recv === 'string') return Array.from(recv).length; if (Array.isArray(recv)) return recv.length; break;
      case '🐽': {
        if (Array.isArray(recv)) { var i = this.numv(args[0]); if (i < 0 || i >= recv.length) throw new EErr('🚨 index ' + i + ' is outside the list (it has ' + recv.length + ' items, numbered 0 to ' + (recv.length - 1) + ')', n.line); return recv[i]; }
        if (typeof recv === 'string') { var cs = Array.from(recv), j = this.numv(args[0]); return j >= 0 && j < cs.length ? cs[j] : null; }
        break;
      }
      case '🐷': if (Array.isArray(recv)) { recv[this.numv(args[0])] = args[1]; return null; } break;
      case '🐻': if (Array.isArray(recv)) { recv.push(args[0]); return null; } break;
      case '🐨': if (Array.isArray(recv)) { return recv.splice(this.numv(args[0]), 1)[0]; } break;
      case '🦁': if (Array.isArray(recv)) { var srt = recv.slice().sort(function (x, y) { return self.numv(x) - self.numv(y); }); recv.length = 0; recv.push.apply(recv, srt); return null; } break;
      case '🔠': if (typeof recv === 'string') return recv.toUpperCase(); break;
      case '🔡⬇': if (typeof recv === 'string') return recv.toLowerCase(); break;
      case '🔫': if (typeof recv === 'string') return recv.split(this.toStr(args[0])); break;
      case '🔍': if (typeof recv === 'string') return recv.indexOf(this.toStr(args[0])) >= 0; if (Array.isArray(recv)) return recv.some(function (x) { return self.eq(x, args[0]); }); break;
      case '🏧': if (typeof recv === 'number' || recv instanceof EFloat) { var a0 = this.numv(recv); return recv instanceof EFloat ? new EFloat(Math.abs(a0)) : Math.abs(a0); } break;
      case '🧲': return this.toStr(recv);
    }
    throw new EErr(this.typeName(recv) + ' has no method ' + n.m, n.line);
  };
  function emojiRun(code, stdin) {
    var I;
    try {
      var P = new EParser(emojiLex(code));
      var prog = P.program();
      I = new EInterp(stdin, prog.classes);
      I.block(prog.main, new Env(null));
      return { out: I.out, err: '' };
    } catch (e) {
      var out = I ? I.out : '';
      if (e instanceof EErr) return { out: out, err: (/^Time limit/.test(e.message) ? '' : '🚨 line ' + e.line + ': ') + e.message };
      if (e instanceof ERet) return { out: out, err: '' };
      return { out: out, err: '🚨 ' + (e && e.message || e) };
    }
  }
  G.Emojicode = { run: emojiRun };
})();
