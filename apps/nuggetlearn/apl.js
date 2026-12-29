/* A small APL for PhantomCourses / Nugget Learn: right-to-left evaluation, vectors, matrices, operators and dfns. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function Err(m) { var e = new Error(m); e.apl = 1; return e; }
  // ---------- arrays ----------
  function A(shape, data) { return { shape: shape, data: data }; }
  function S(v) { return A([], [v]); }
  function vec(d) { return A([d.length], d); }
  function count(sh) { return sh.reduce(function (a, b) { return a * b; }, 1); }
  function isNum(x) { return typeof x === 'number'; }
  // ---------- tokens ----------
  var PRIMS = '+-×÷*⌈⌊|!○⍳⍴⌽⊖,~≢=≠<>≤≥∧∨⍋⍒↑↓∊⍉∪⊃⊣⊢?';
  function lex(src) {
    var t = [], i = 0;
    while (i < src.length) {
      var c = src[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (c === '⍝') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '\n' || c === '⋄') { t.push({ k: 'sep' }); i++; continue; }
      if (/[0-9¯.]/.test(c) && /[0-9¯.]/.test(c) && (c !== '.' || /[0-9]/.test(src[i + 1] || ''))) {
        var nums = [];
        while (i < src.length) {
          var m = /^¯?(\d+\.?\d*|\.\d+)(E¯?\d+)?/.exec(src.slice(i));
          if (!m) break;
          nums.push(parseFloat(m[0].replace(/¯/g, '-').replace('E', 'e')));
          i += m[0].length;
          var j = i; while (src[j] === ' ') j++;
          if (/[0-9¯]/.test(src[j] || '') || (src[j] === '.' && /[0-9]/.test(src[j + 1] || ''))) i = j; else break;
        }
        t.push({ k: 'arr', v: nums.length === 1 ? S(nums[0]) : vec(nums) });
        continue;
      }
      if (c === "'") {
        var s = ''; i++;
        while (true) { if (i >= src.length) throw Err('A text in \' quotes is never closed.'); if (src[i] === "'") { if (src[i + 1] === "'") { s += "'"; i += 2; continue; } i++; break; } s += src[i++]; }
        t.push({ k: 'arr', v: s.length === 1 ? S(s) : vec(s.split('')) }); continue;
      }
      if (/[A-Za-z_∆⍙]/.test(c)) { var m2 = /^[A-Za-z_∆⍙][A-Za-z_0-9∆⍙]*/.exec(src.slice(i))[0]; t.push({ k: 'name', v: m2 }); i += m2.length; continue; }
      if (c === '⎕') { if (src[i + 1] === '←') { t.push({ k: 'quad' }); i++; continue; } t.push({ k: 'name', v: '⎕' }); i++; continue; }
      if (c === '⍺' || c === '⍵' || c === '∇') { t.push({ k: 'name', v: c }); i++; continue; }
      if (c === '∘' && src[i + 1] === '.') { t.push({ k: 'outer' }); i += 2; continue; }
      if ('()[]{}←:;'.indexOf(c) >= 0) { t.push({ k: c }); i++; continue; }
      if (c === '/' || c === '\\' || c === '¨' || c === '⌿' || c === '⍀' || c === '⍨') { t.push({ k: 'op', v: c }); i++; continue; }
      if (PRIMS.indexOf(c) >= 0) { t.push({ k: 'fn', v: c }); i++; continue; }
      throw Err('APL doesn\'t know the symbol \'' + c + '\'.');
    }
    return t;
  }
  // ---------- scalar functions ----------
  function fmtN(n) { if (typeof n === 'string') return n; if (!isFinite(n)) return n > 0 ? '∞' : '¯∞'; var s = Math.abs(n - Math.round(n)) < 1e-10 ? String(Math.round(n)) : String(+n.toPrecision(10)); return s.replace(/-/g, '¯'); }
  function needNum(x, f) { if (!isNum(x)) throw Err('DOMAIN ERROR: ' + f + ' needs numbers, not the character \'' + x + '\'.'); return x; }
  function fact(n) { if (n < 0 || n !== Math.floor(n)) throw Err('DOMAIN ERROR: ! needs a whole number.'); var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
  var MON = {
    '+': function (x) { return needNum(x, '+'); }, '-': function (x) { return -needNum(x, '-'); }, '×': function (x) { needNum(x, '×'); return x > 0 ? 1 : x < 0 ? -1 : 0; },
    '÷': function (x) { if (needNum(x, '÷') === 0) throw Err('DOMAIN ERROR: can\'t divide by 0.'); return 1 / x; }, '⌈': function (x) { return Math.ceil(needNum(x, '⌈')); }, '⌊': function (x) { return Math.floor(needNum(x, '⌊')); },
    '|': function (x) { return Math.abs(needNum(x, '|')); }, '!': function (x) { return fact(needNum(x, '!')); }, '*': function (x) { return Math.exp(needNum(x, '*')); },
    '○': function (x) { return Math.PI * needNum(x, '○'); }, '~': function (x) { if (x !== 0 && x !== 1) throw Err('DOMAIN ERROR: ~ needs 0s and 1s.'); return 1 - x; }
  };
  var DY = {
    '+': function (a, b) { return needNum(a, '+') + needNum(b, '+'); }, '-': function (a, b) { return needNum(a, '-') - needNum(b, '-'); }, '×': function (a, b) { return needNum(a, '×') * needNum(b, '×'); },
    '÷': function (a, b) { if (needNum(b, '÷') === 0) { if (needNum(a, '÷') === 0) return 1; throw Err('DOMAIN ERROR: can\'t divide by 0.'); } return a / b; },
    '*': function (a, b) { return Math.pow(needNum(a, '*'), needNum(b, '*')); }, '⌈': function (a, b) { return Math.max(needNum(a, '⌈'), needNum(b, '⌈')); }, '⌊': function (a, b) { return Math.min(needNum(a, '⌊'), needNum(b, '⌊')); },
    '|': function (a, b) { needNum(a, '|'); needNum(b, '|'); if (a === 0) return b; var r = b % a; return r !== 0 && (r < 0) !== (a < 0) ? r + a : r; },
    '!': function (a, b) { return fact(b) / (fact(a) * fact(b - a)); },
    '=': function (a, b) { return a === b ? 1 : 0; }, '≠': function (a, b) { return a !== b ? 1 : 0; },
    '<': function (a, b) { return needNum(a, '<') < needNum(b, '<') ? 1 : 0; }, '>': function (a, b) { return needNum(a, '>') > needNum(b, '>') ? 1 : 0; },
    '≤': function (a, b) { return needNum(a, '≤') <= needNum(b, '≤') ? 1 : 0; }, '≥': function (a, b) { return needNum(a, '≥') >= needNum(b, '≥') ? 1 : 0; },
    '∧': function (a, b) { return a && b ? 1 : 0; }, '∨': function (a, b) { return a || b ? 1 : 0; }, '○': function (a, b) { return [Math.sin, Math.cos, Math.tan][a - 1] ? [Math.sin, Math.cos, Math.tan][a - 1](b) : Math.sqrt(1 - b * b); }
  };
  function scalarMon(f, x) { return A(x.shape.slice(), x.data.map(f)); }
  function scalarDy(f, a, b) {
    if (!a.shape.length && b.shape.length) return A(b.shape.slice(), b.data.map(function (y) { return f(a.data[0], y); }));
    if (!b.shape.length && a.shape.length) return A(a.shape.slice(), a.data.map(function (x) { return f(x, b.data[0]); }));
    if (a.data.length === 1 && b.data.length !== 1 && a.shape.length <= 1) return A(b.shape.slice(), b.data.map(function (y) { return f(a.data[0], y); }));
    if (b.data.length === 1 && a.data.length !== 1 && b.shape.length <= 1) return A(a.shape.slice(), a.data.map(function (x) { return f(x, b.data[0]); }));
    if (a.shape.join() !== b.shape.join()) throw Err('LENGTH ERROR: the two sides have different lengths (' + (a.shape.join('×') || '1') + ' and ' + (b.shape.join('×') || '1') + ').');
    return A(a.shape.slice(), a.data.map(function (x, i) { return f(x, b.data[i]); }));
  }
  function ints(x, what) { return x.data.map(function (v) { if (!isNum(v) || v !== Math.floor(v)) throw Err('DOMAIN ERROR: ' + what + ' needs whole numbers.'); return v; }); }
  function lastAxisRows(x) { var n = x.shape.length ? x.shape[x.shape.length - 1] : 1, rows = []; for (var i = 0; i < x.data.length; i += n) rows.push(x.data.slice(i, i + n)); return { n: n, rows: rows }; }
  function sameArr(a, b) { return a.shape.join() === b.shape.join() && a.data.every(function (v, i) { return v === b.data[i]; }); }
  // ---------- mixed functions ----------
  function mono(f, x) {
    if (MON[f]) return scalarMon(MON[f], x);
    switch (f) {
      case '⍳': var n = ints(x, '⍳')[0], d = []; for (var i = 1; i <= n; i++) d.push(i); return vec(d);
      case '⍴': return vec(x.shape.slice());
      case ',': return vec(x.data.slice());
      case '≢': return S(x.shape.length ? x.shape[0] : 1);
      case '⌽': var r = lastAxisRows(x); return A(x.shape.slice(), [].concat.apply([], r.rows.map(function (row) { return row.slice().reverse(); })));
      case '⊖': if (x.shape.length < 2) return mono('⌽', x); var rr = lastAxisRows(x).rows.reverse(); return A(x.shape.slice(), [].concat.apply([], rr));
      case '⍋': case '⍒': var idx = x.data.map(function (v, i) { return i; }); idx.sort(function (p, q) { var a = x.data[p], b = x.data[q], c = a < b ? -1 : a > b ? 1 : 0; return (f === '⍋' ? c : -c) || p - q; }); return vec(idx.map(function (i) { return i + 1; }));
      case '↑': case '⊃': return S(x.data.length ? x.data[0] : 0);
      case '⍉': if (x.shape.length < 2) return x; var R = x.shape[0], C = x.shape[1], out = []; for (var c = 0; c < C; c++) for (var q = 0; q < R; q++) out.push(x.data[q * C + c]); return A([C, R], out);
      case '∪': var seen = []; x.data.forEach(function (v) { if (seen.indexOf(v) < 0) seen.push(v); }); return vec(seen);
      case '⊣': case '⊢': return x;
      case '?': return scalarMon(function (v) { return 1 + Math.floor(Math.random() * v); }, x);
    }
    throw Err('\'' + f + '\' needs something on its left.');
  }
  function dyad(f, a, b) {
    if (DY[f]) return scalarDy(DY[f], a, b);
    switch (f) {
      case '⍴': var sh = ints(a, '⍴'), n = count(sh), d = []; if (!b.data.length) throw Err('LENGTH ERROR: can\'t reshape nothing.'); for (var i = 0; i < n; i++) d.push(b.data[i % b.data.length]); return A(sh, d);
      case ',':
        if (a.shape.length === 2 && b.shape.length === 2 && a.shape[0] === b.shape[0]) { var ra = lastAxisRows(a).rows, rb = lastAxisRows(b).rows; return A([a.shape[0], a.shape[1] + b.shape[1]], [].concat.apply([], ra.map(function (r, k) { return r.concat(rb[k]); }))); }
        return vec(a.data.concat(b.data));
      case '↑': var t = ints(a, '↑')[0], bd = b.data, res = []; for (var j = 0; j < Math.abs(t); j++) { var k = t >= 0 ? j : bd.length - Math.abs(t) + j; res.push(k >= 0 && k < bd.length ? bd[k] : (typeof bd[0] === 'string' ? ' ' : 0)); } return vec(res);
      case '↓': var dn = ints(a, '↓')[0]; return vec(dn >= 0 ? b.data.slice(dn) : b.data.slice(0, Math.max(0, b.data.length + dn)));
      case '⌽': var rot = ints(a, '⌽')[0], rows = lastAxisRows(b); return A(b.shape.slice(), [].concat.apply([], rows.rows.map(function (row) { var L = row.length, m = ((rot % L) + L) % L; return row.slice(m).concat(row.slice(0, m)); })));
      case '⍳': return A(b.shape.slice(), b.data.map(function (v) { var p = a.data.indexOf(v); return p < 0 ? a.data.length + 1 : p + 1; }));
      case '∊': return A(a.shape.slice(), a.data.map(function (v) { return b.data.indexOf(v) >= 0 ? 1 : 0; }));
      case '~': return vec(a.data.filter(function (v) { return b.data.indexOf(v) < 0; }));
      case '∪': var u = a.data.slice(); b.data.forEach(function (v) { if (u.indexOf(v) < 0) u.push(v); }); return vec(u);
      case '⊣': return a;
      case '⊢': return b;
      case '?': var dl = ints(a, '?')[0], top = ints(b, '?')[0], pool = []; for (var z = 1; z <= top; z++) pool.push(z); var deal = []; for (var w = 0; w < dl && pool.length; w++) deal.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]); return vec(deal);
      case '≡': return S(sameArr(a, b) ? 1 : 0);
    }
    throw Err('\'' + f + '\' can\'t take something on its left.');
  }
  // ---------- function values ----------
  function callFn(fv, a, b, env) {
    if (fv.t === 'prim') return a ? dyad(fv.v, a, b) : mono(fv.v, b);
    if (fv.t === 'dfn') return runDfn(fv, a, b);
    if (fv.t === 'red' || fv.t === 'scan') {
      if (a) throw Err('Reduce ' + (fv.t === 'scan' ? '\\' : '/') + ' doesn\'t take a left side here.');
      var r = lastAxisRows(b);
      var mapped = r.rows.map(function (row) {
        if (fv.t === 'red') { if (!row.length) return [fv.f.t === 'prim' && fv.f.v === '×' ? 1 : 0]; var acc = S(row[row.length - 1]); for (var i = row.length - 2; i >= 0; i--) acc = callFn(fv.f, S(row[i]), acc, env); return acc.data; }
        var outs = []; for (var j = 1; j <= row.length; j++) { var ac = S(row[j - 1]); for (var k = j - 2; k >= 0; k--) ac = callFn(fv.f, S(row[k]), ac, env); outs.push(ac.data[0]); } return outs;
      });
      if (fv.t === 'red') return b.shape.length <= 1 ? S(mapped[0][0]) : A(b.shape.slice(0, -1), mapped.map(function (m) { return m[0]; }));
      return A(b.shape.length ? b.shape.slice() : [1], [].concat.apply([], mapped));
    }
    if (fv.t === 'each') { var res = b.data.map(function (v, i) { var x = callFn(fv.f, a ? S(a.data.length === 1 ? a.data[0] : a.data[i]) : null, S(v), env); return x.data.length === 1 ? x.data[0] : x.data.join(''); }); return A(b.shape.slice(), res); }
    if (fv.t === 'outer') { var od = []; a.data.forEach(function (x) { b.data.forEach(function (y) { od.push(callFn(fv.f, S(x), S(y), env).data[0]); }); }); return A(a.shape.concat(b.shape), od); }
    if (fv.t === 'swap') return a ? callFn(fv.f, b, a, env) : callFn(fv.f, b, b, env);
    if (fv.t === 'repl') {
      var cnt = ints(fv.arr, 'replicate'); if (cnt.length === 1) cnt = b.data.map(function () { return cnt[0]; });
      if (cnt.length !== b.data.length) throw Err('LENGTH ERROR: the left side of / should have one number for each item.');
      var rd = []; b.data.forEach(function (v, i) { for (var z = 0; z < cnt[i]; z++) rd.push(v); }); return vec(rd);
    }
    throw Err('That isn\'t a function.');
  }
  var depth = 0, steps = 0, OUT = [];
  function runDfn(fv, a, b) {
    if (++depth > 400) { depth = 0; throw Err('Too much recursion (a function called itself too many times).'); }
    var env = Object.create(fv.env); env['⍵'] = { arr: b }; if (a) env['⍺'] = { arr: a }; env['∇'] = { fn: fv };
    try {
      var stmts = fv.body;
      for (var i = 0; i < stmts.length; i++) {
        var st = stmts[i];
        if (st.guard) { var g = evalExpr(st.guard, env); if (g.data[0] !== 0 && g.data[0] !== 1) throw Err('DOMAIN ERROR: a guard (the part before :) must be 0 or 1.'); if (g.data[0] === 1) return evalExpr(st.expr, env); continue; }
        var v = evalExpr(st.expr, env);
        if (!st.expr.assign) return v;
      }
      throw Err('This function finished without giving back a result.');
    } finally { depth--; }
  }
  // ---------- parser: statements → token lists; evaluation right to left ----------
  function splitStatements(toks) {
    var out = [], cur = [], level = 0;
    toks.forEach(function (t) { if (t.k === '{') level++; if (t.k === '}') level--; if (t.k === 'sep' && level === 0) { if (cur.length) out.push(cur); cur = []; } else cur.push(t); });
    if (cur.length) out.push(cur);
    return out;
  }
  function parseDfn(toks) {
    var stmts = splitStatements(toks.map(function (t) { return t; }));
    return stmts.map(function (s) {
      var lvl = 0;
      for (var i = 0; i < s.length; i++) { if (s[i].k === '{' || s[i].k === '(' || s[i].k === '[') lvl++; if (s[i].k === '}' || s[i].k === ')' || s[i].k === ']') lvl--; if (s[i].k === ':' && lvl === 0) return { guard: { toks: s.slice(0, i) }, expr: { toks: s.slice(i + 1) } }; }
      var asg = s.length > 2 && s[0].k === 'name' && s[1].k === '←';
      return { expr: { toks: s, assign: asg } };
    });
  }
  // Turns a token list into items: arrays (A) and functions (F), with operators bound.
  function items(toks, env) {
    var list = [], i = 0;
    function matchClose(open, close) { var lvl = 0; for (var j = i; j < toks.length; j++) { if (toks[j].k === open) lvl++; if (toks[j].k === close) { lvl--; if (!lvl) return j; } } throw Err('A "' + open + '" is never closed.'); }
    while (i < toks.length) {
      var t = toks[i], item;
      if (t.k === 'arr') { item = { A: t.v }; i++; }
      else if (t.k === '(') { var e = matchClose('(', ')'); var inner = toks.slice(i + 1, e); i = e + 1; var r = evalTokens(inner, env); item = r.fn ? { F: r.fn } : { A: r }; }
      else if (t.k === '{') { var e2 = matchClose('{', '}'); item = { F: { t: 'dfn', body: parseDfn(toks.slice(i + 1, e2)), env: env } }; i = e2 + 1; }
      else if (t.k === 'fn') { item = { F: { t: 'prim', v: t.v } }; i++; }
      else if (t.k === 'outer') { var nx = toks[i + 1]; if (!nx || nx.k !== 'fn') throw Err('∘. needs a function after it, like ∘.×'); item = { F: { t: 'outer', f: { t: 'prim', v: nx.v } } }; i += 2; }
      else if (t.k === 'name') {
        var b = env[t.v];
        if (t.v === '⎕') throw Err('Use ⎕← to print something.');
        if (!b) throw Err('VALUE ERROR: "' + t.v + '" hasn\'t been given a value yet.');
        item = b.fn ? { F: b.fn } : { A: b.arr }; i++;
      } else if (t.k === 'op') {
        var prev = list[list.length - 1];
        if (!prev) throw Err('"' + t.v + '" needs something on its left.');
        if (t.v === '⍨') { if (!prev.F) throw Err('⍨ needs a function on its left.'); prev.F = { t: 'swap', f: prev.F }; i++; continue; }
        if (t.v === '¨') { if (!prev.F) throw Err('¨ needs a function on its left.'); prev.F = { t: 'each', f: prev.F }; i++; continue; }
        if (prev.F) { prev.F = { t: t.v === '/' || t.v === '⌿' ? 'red' : 'scan', f: prev.F }; i++; continue; }
        list.pop(); list.push({ F: { t: 'repl', arr: prev.A } }); i++; continue;
      } else if (t.k === '[') {
        var e3 = matchClose('[', ']'), prevA = list[list.length - 1];
        if (!prevA || !prevA.A) throw Err('[ ] needs an array on its left to index.');
        var ix = evalTokens(toks.slice(i + 1, e3), env), src = prevA.A;
        if (src.shape.length === 2 && toks.slice(i + 1, e3).some(function (x) { return x.k === ';'; })) throw Err('Use one number at a time to index.');
        prevA.A = A(ix.shape.slice(), ix.data.map(function (k) { if (!isNum(k) || k < 1 || k > src.data.length) throw Err('INDEX ERROR: there\'s no item ' + fmtN(k) + ' (it only has ' + src.data.length + ').'); return src.data[k - 1]; }));
        i = e3 + 1; continue;
      } else throw Err('Didn\'t expect "' + (t.v || t.k) + '" there.');
      // strand: array next to array
      var last = list[list.length - 1];
      if (item.A && last && last.A && last.strand !== false && t.k !== 'arr' && false) last = null;
      if (item.A && last && last.A) { var ad = last.A.data.concat(item.A.data); last.A = vec(ad); continue; }
      list.push(item);
    }
    return list;
  }
  function evalTokens(toks, env) {
    if (!toks.length) throw Err('Something is missing here.');
    if (toks[0].k === 'name' && toks[1] && toks[1].k === '←') {
      var val = evalTokens(toks.slice(2), env);
      var target = env; if (!Object.prototype.hasOwnProperty.call(env, toks[0].v)) { /* local in dfns */ }
      env[toks[0].v] = val.fn ? { fn: val.fn } : { arr: val };
      return val.fn ? val : Object.assign(Object.create(null), val, { quiet: 1 });
    }
    var list = items(toks, env);
    if (list.length === 1 && list[0].F) return { fn: list[0].F };
    var last = list.pop();
    if (!last.A) {
      // a train like (+/÷≢) isn't supported; a lone function needs an argument
      throw Err('This line ends with a function. Give it something on its right.');
    }
    var cur = last.A;
    while (list.length) {
      if (++steps > 3000000) throw Err('Too many steps.');
      var f = list.pop();
      if (!f.F) throw Err('Two things are next to each other with no function between them.');
      var left = list.length && list[list.length - 1].A ? list.pop().A : null;
      cur = callFn(f.F, left, cur, env);
    }
    return cur;
  }
  function evalExpr(e, env) { var r = evalTokens(e.toks, env); if (r.fn) throw Err('That\'s a function, not a value.'); return r; }
  // ---------- output ----------
  function show(x) {
    var d = x.data;
    if (!x.shape.length) return fmtN(d[0]);
    var allChars = d.length && d.every(function (v) { return typeof v === 'string'; });
    if (x.shape.length === 1) return allChars ? d.join('') : d.map(fmtN).join(' ');
    var C = x.shape[x.shape.length - 1], cells = d.map(fmtN), w = [];
    for (var c = 0; c < C; c++) { var m = 0; for (var r = c; r < cells.length; r += C) m = Math.max(m, cells[r].length); w.push(m); }
    var lines = [];
    for (var i = 0; i < cells.length; i += C) lines.push(cells.slice(i, i + C).map(function (s, k) { return allChars ? s : (Array(w[k] - s.length + 1).join(' ') + s); }).join(allChars ? '' : ' '));
    return lines.join('\n');
  }
  function run(code, stdin) {
    var out = '', toks;
    depth = 0; steps = 0;
    try { toks = lex(String(code)); } catch (e) { return { out: '', err: e.message }; }
    var env = Object.create(null), inputs = String(stdin || '').split('\n'), ii = 0;
    env['⎕'] = null;
    var stmts = splitStatements(toks);
    for (var s = 0; s < stmts.length; s++) {
      var st = stmts[s], printIt = false;
      try {
        if (st[0].k === 'quad') { printIt = true; st = st.slice(2 - 1); st = st.slice(0); st = st.slice(0); }
        if (printIt) st = st.slice(0);
        // ⎕ used as input: replace name ⎕ with the next input line, evaluated
        st = st.map(function (t) { if (t.k === 'name' && t.v === '⍞') return t; return t; });
        var tk = st;
        if (printIt) tk = st.slice(0);
        if (printIt) tk = tk.filter(function (t, i) { return !(i === 0 && t.k === '←'); });
        tk = tk.reduce(function (acc, t) {
          if (t.k === 'name' && t.v === '⎕') { var line = inputs[ii++] || ''; var sub = lex(line.trim() || '0'); acc.push({ k: '(' }); sub.forEach(function (x) { acc.push(x); }); acc.push({ k: ')' }); }
          else acc.push(t);
          return acc;
        }, []);
        var r = evalTokens(tk, env);
        if (r.fn) continue;
        if (!r.quiet || printIt) out += show(r) + '\n';
      } catch (e) { return { out: out, err: (e.apl ? '' : 'Oops: ') + e.message }; }
    }
    return { out: out, err: null };
  }
  G.APL = { run: run };
})();
