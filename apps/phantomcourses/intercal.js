/* INTERCAL (1972), the joke language that wants you to say PLEASE. A C-INTERCAL-style subset for PhantomCourses / Nugget Learn. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function E(code, msg) { var e = new Error('ICL' + code + 'I ' + msg); e.icl = 1; return e; }
  function roman(n) {
    if (n === 0) return '_';
    var out = '', T = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    T.forEach(function (p) { while (n >= p[0]) { out += p[1]; n -= p[0]; } });
    return out;
  }
  var DIG = { ZERO: 0, OH: 0, ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9, NINER: 9 };
  function mingle(a, b) { if (a > 65535 || b > 65535) throw E('533', 'YOU WANT MAYBE WE SHOULD IMPLEMENT 64-BIT VARIABLES?'); var r = 0; for (var i = 15; i >= 0; i--) { r = r * 4 + ((a >>> i) & 1) * 2 + ((b >>> i) & 1); } return r >>> 0; }
  function select(a, b) { var r = 0, k = 0; for (var i = 0; i < 32; i++) if ((b >>> i) & 1) { if ((a >>> i) & 1) r += Math.pow(2, k); k++; } return r; }
  function unary(op, x, w) { var rot = w === 16 ? (((x >>> 1) | ((x & 1) << 15)) & 0xFFFF) : (((x >>> 1) | ((x & 1) << 31)) >>> 0); var r = op === '&' ? x & rot : op === 'V' ? x | rot : x ^ rot; return w === 16 ? r & 0xFFFF : r >>> 0; }

  function parseExpr(src, vars) {
    var toks = [], i = 0;
    while (i < src.length) {
      var c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      var m = /^([.:#])\s*([&V?])?\s*(\d+)/.exec(src.slice(i));
      if (m) { toks.push({ k: 'v', kind: m[1], un: m[2], n: +m[3] }); i += m[0].length; continue; }
      if (c === '$' || c === '¢' || c === '~') { toks.push({ k: 'op', v: c === '~' ? '~' : '$' }); i++; continue; }
      if (c === "'" || c === '"') { toks.push({ k: 'g', v: c }); i++; continue; }
      if (c === '&' || c === 'V' || c === '?') { toks.push({ k: 'un', v: c }); i++; continue; }
      throw E('017', 'DO YOU EXPECT ME TO FIGURE OUT WHAT "' + src.trim() + '" MEANS?');
    }
    var p = 0;
    function term() {
      var t = toks[p];
      if (!t) throw E('017', 'AN EXPRESSION IS MISSING SOMETHING');
      if (t.k === 'un') { p++; var x = term(); return { u: t.v, x: x }; }
      if (t.k === 'g') { p++; var e = expr(t.v); if (!toks[p] || toks[p].k !== 'g' || toks[p].v !== t.v) throw E('017', 'A ' + (t.v === "'" ? 'SPARK' : 'RABBIT-EAR') + ' IS NEVER CLOSED'); p++; return e; }
      if (t.k === 'v') { p++; return t; }
      throw E('017', 'DIDN\'T EXPECT ' + (t.v || t.k));
    }
    function expr(closer) {
      var left = term();
      while (toks[p] && toks[p].k === 'op') { var op = toks[p++].v; var right = term(); left = { op: op, a: left, b: right }; }
      return left;
    }
    var tree = expr();
    if (p < toks.length) throw E('017', 'THERE\'S SOMETHING LEFT OVER IN "' + src.trim() + '"');
    return tree;
  }
  function evalE(t, vars) {
    if (t.k === 'v') {
      var v;
      if (t.kind === '#') { if (t.n > 65535) throw E('017', 'CONSTANTS ONLY GO UP TO #65535'); v = t.n; }
      else v = vars[t.kind + t.n] || 0;
      return t.un ? unary(t.un, v, t.kind === ':' ? 32 : 16) : v;
    }
    if (t.u) return unary(t.u, evalE(t.x, vars), 16);
    var a = evalE(t.a, vars), b = evalE(t.b, vars);
    return t.op === '$' ? mingle(a, b) : select(a, b);
  }

  function run(code, stdin) {
    var src = String(code).replace(/\r/g, '');
    var re = /(^[ \t]*\(\s*(\d+)\s*\)[ \t]*)?(PLEASE\s+DO|PLEASE|DO)\b/gm, m, starts = [];
    while ((m = re.exec(src))) starts.push({ at: m.index, end: re.lastIndex, label: m[2] ? +m[2] : null, polite: /^PLEASE/.test(m[3]) });
    if (!starts.length) return { out: '', err: 'ICL000I THERE ARE NO STATEMENTS. EVERY STATEMENT STARTS WITH DO OR PLEASE.' };
    var stmts = starts.map(function (s, k) {
      var body = src.slice(s.end, k + 1 < starts.length ? starts[k + 1].at : src.length).replace(/\s+/g, ' ').trim();
      var st = { label: s.label, polite: s.polite, abst: false, chance: 100, text: body };
      var mm = /^(NOT|N'T)\s*/.exec(body); if (mm) { st.abst = true; body = body.slice(mm[0].length); }
      mm = /^%\s*(\d+)\s*/.exec(body); if (mm) { st.chance = +mm[1]; body = body.slice(mm[0].length); }
      st.body = body;
      return st;
    });
    var total = stmts.length, polite = stmts.filter(function (s) { return s.polite; }).length;
    if (total >= 3) {
      if (polite / total < 1 / 5) return { out: '', err: 'ICL079I PROGRAMMER IS INSUFFICIENTLY POLITE\n(Only ' + polite + ' of your ' + total + ' statements say PLEASE. Make it at least 1 in 5.)' };
      if (polite / total > 1 / 3) return { out: '', err: 'ICL099I PROGRAMMER IS OVERLY POLITE\n(' + polite + ' of your ' + total + ' statements say PLEASE. Keep it to at most 1 in 3.)' };
    }
    var labels = {}, comeFrom = {}, dup = null;
    stmts.forEach(function (s, k) { if (s.label != null) { if (labels[s.label] != null) dup = s.label; labels[s.label] = k; } });
    if (dup != null) return { out: '', err: 'ICL182I YOU MUST LIKE THIS LABEL A LOT! (label (' + dup + ') is used twice)' };
    stmts.forEach(function (s, k) { var c = /^COME FROM \(\s*(\d+)\s*\)$/.exec(s.body); if (c) comeFrom[+c[1]] = k; });
    var GER = { CALCULATING: /<-/, NEXTING: /NEXT$/, RESUMING: /^RESUME/, FORGETTING: /^FORGET/, 'READING OUT': /^READ OUT/, 'WRITING IN': /^WRITE IN/, 'COMING FROM': /^COME FROM/, ABSTAINING: /^ABSTAIN/, REINSTATING: /^REINSTATE/ };
    var vars = {}, out = '', next = [], pc = 0, steps = 0, inLines = String(stdin || '').split('\n'), li = 0;
    function setVar(name, val) {
      if (name[0] === '.' && val > 65535) throw E('275', 'DON\'T BYTE OFF MORE THAN YOU CAN CHEW (' + val + ' is too big for a 16-bit ' + name + ', use a :variable)');
      vars[name] = val >>> 0;
    }
    function targets(spec) {
      var lm = /^\(\s*(\d+)\s*\)$/.exec(spec);
      if (lm) { if (labels[+lm[1]] == null) throw E('139', 'I WASN\'T PLANNING TO GO THERE ANYWAY (there\'s no label (' + lm[1] + '))'); return [labels[+lm[1]]]; }
      var list = []; spec.split('+').forEach(function (g) { var re2 = GER[g.trim()]; if (!re2) throw E('017', 'I DON\'T KNOW HOW TO ABSTAIN FROM ' + g.trim()); stmts.forEach(function (s, k) { if (re2.test(s.body)) list.push(k); }); });
      return list;
    }
    try {
      while (true) {
        if (pc >= stmts.length) return { out: out, err: 'ICL633I PROGRAM FELL OFF THE EDGE\n(Every INTERCAL program must end with GIVE UP.)' };
        if (++steps > 1000000) return { out: out, err: 'ICL123I PROGRAM HAS DISAPPEARED INTO THE BLACK LAGOON (too many steps)' };
        var st = stmts[pc], b = st.body, here = pc;
        pc++;
        if (!st.abst && (st.chance >= 100 || Math.random() * 100 < st.chance)) {
          var mm2;
          if ((mm2 = /^([.:]\d+)\s*<-\s*(.+)$/.exec(b))) setVar(mm2[1], evalE(parseExpr(mm2[2], vars), vars));
          else if ((mm2 = /^\(\s*(\d+)\s*\)\s*NEXT$/.exec(b))) {
            var L = +mm2[1];
            if (labels[L] != null) { if (next.length >= 80) throw E('123', 'PROGRAM HAS DISAPPEARED INTO THE BLACK LAGOON (more than 80 NEXTs without RESUME or FORGET)'); next.push(pc); pc = labels[L]; }
            else {
              var a = vars['.1'] || 0, c = vars['.2'] || 0;
              if (L === 1000) setVar('.3', (a + c) & 0xFFFF);
              else if (L === 1009) { setVar('.3', (a + c) & 0xFFFF); setVar('.4', a + c > 65535 ? 2 : 1); }
              else if (L === 1010) setVar('.3', (a - c + 65536) & 0xFFFF);
              else if (L === 1020) setVar('.1', (a + 1) & 0xFFFF);
              else if (L === 1030) setVar('.3', (a * c) & 0xFFFF);
              else if (L === 1040) setVar('.3', c ? Math.floor(a / c) : 0);
              else throw E('129', 'PROGRAM HAS GOTTEN LOST (there\'s no label (' + L + '))');
            }
          }
          else if ((mm2 = /^RESUME\s+(.+)$/.exec(b))) {
            var n = evalE(parseExpr(mm2[1], vars), vars);
            if (n === 0) throw E('621', 'ERROR TYPE 621 ENCOUNTERED (can\'t RESUME #0)');
            if (n > next.length) throw E('632', 'THE NEXT STACK RUPTURES. ALL DIE. OH, THE EMBARRASSMENT!');
            var to; for (var r = 0; r < n; r++) to = next.pop();
            pc = to;
          }
          else if ((mm2 = /^FORGET\s+(.+)$/.exec(b))) { var f = evalE(parseExpr(mm2[1], vars), vars); next.splice(Math.max(0, next.length - f)); }
          else if ((mm2 = /^READ OUT\s+(.+)$/.exec(b))) mm2[1].split('+').forEach(function (x) { out += roman(evalE(parseExpr(x, vars), vars)) + '\n'; });
          else if ((mm2 = /^WRITE IN\s+([.:]\d+)$/.exec(b))) {
            var line = (inLines[li++] || '').trim().toUpperCase();
            if (!line) throw E('562', 'I DO NOT COMPUTE (the Input ran out)');
            var num = '';
            line.split(/\s+/).forEach(function (w) { if (!(w in DIG)) throw E('579', 'WHAT BASE AND/OR LANGUAGE INCLUDES ' + w + '? (write numbers as words, like ONE TWO)'); num += DIG[w]; });
            setVar(mm2[1], +num);
          }
          else if (b === 'GIVE UP') return { out: out, err: null };
          else if (/^COME FROM/.test(b)) { }
          else if ((mm2 = /^ABSTAIN FROM\s+(.+)$/.exec(b))) targets(mm2[1]).forEach(function (k) { if (!/^GIVE UP/.test(stmts[k].body)) stmts[k].abst = true; });
          else if ((mm2 = /^REINSTATE\s+(.+)$/.exec(b))) targets(mm2[1]).forEach(function (k) { stmts[k].abst = false; });
          else throw E('000', b + ' (INTERCAL doesn\'t understand this statement)');
        }
        if (st.label != null && comeFrom[st.label] != null && !stmts[comeFrom[st.label]].abst) pc = comeFrom[st.label] + 1;
      }
    } catch (e) { if (e && e.icl) return { out: out, err: e.message }; throw e; }
  }
  G.Intercal = { run: run, roman: roman };
})();
