/* J and K, two array languages, for PhantomCourses / Nugget Learn. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function isA(v) { return Array.isArray(v); }
  function isN(v) { return typeof v === 'number'; }
  function isC(v) { return typeof v === 'string'; }
  function shape(v) { if (!isA(v)) return []; return [v.length].concat(v.length ? shape(v[0]) : []); }
  function rank(v) { return shape(v).length; }
  function flat(v) { return isA(v) ? v.reduce(function (a, x) { return a.concat(flat(x)); }, []) : [v]; }
  function same(a, b) { if (isA(a) !== isA(b)) return false; if (!isA(a)) return a === b; if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false; return true; }
  function reshape(sh, items) {
    if (!items.length) items = [0];
    var k = 0;
    function build(d) { if (d === sh.length) return items[k++ % items.length]; var r = []; for (var i = 0; i < sh[d]; i++) r.push(build(d + 1)); return r; }
    return build(0);
  }
  function mkErr(prefix) { return function (m) { var e = new Error(prefix + m); e.jk = 1; return e; }; }
  function am(f) { return function g(y) { return isA(y) ? y.map(g) : f(y); }; }
  function ad(f, E) {
    return function g(x, y) {
      if (isA(x) && isA(y)) { if (x.length !== y.length) throw E('length error: the two sides have different lengths (' + x.length + ' and ' + y.length + ').'); return x.map(function (xi, i) { return g(xi, y[i]); }); }
      if (isA(x)) return x.map(function (xi) { return g(xi, y); });
      if (isA(y)) return y.map(function (yi) { return g(x, yi); });
      return f(x, y);
    };
  }
  function fact(n) { var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a; }
  function grade(y, down) { var idx = y.map(function (_, i) { return i; }); idx.sort(function (a, b) { var c = cmp(y[a], y[b]); return (down ? -c : c) || a - b; }); return idx; }
  function cmp(a, b) { if (isA(a) || isA(b)) { var fa = flat(a), fb = flat(b); for (var i = 0; i < Math.min(fa.length, fb.length); i++) { var c = cmp(fa[i], fb[i]); if (c) return c; } return fa.length - fb.length; } if (isC(a) && isC(b)) return a < b ? -1 : a > b ? 1 : 0; if (isC(a)) return 1; if (isC(b)) return -1; return a - b; }
  function nub(y) { var r = []; y.forEach(function (v) { if (!r.some(function (u) { return same(u, v); })) r.push(v); }); return r; }
  function indexOf(x, v) { for (var i = 0; i < x.length; i++) if (same(x[i], v)) return i; return x.length; }

  /* ================================ J ================================ */
  var JE = mkErr('|');
  function num(v, who) { if (!isN(v)) throw JE('domain error: ' + who + ' needs numbers, not the character \'' + v + '\'.'); return v; }
  function V(m, d) { return { verb: 1, m: m, d: d }; }
  function nm(f) { return function (y) { return f(y); }; }
  var A = function (f) { return am(f); }, D = function (f) { return ad(f, JE); };
  function items(y) { return isA(y) ? y : [y]; }
  function boolN(b) { return b ? 1 : 0; }
  function take(n, y, padWith) { var it = items(y), r = []; var len = Math.abs(n); var fill = it.length && isC(flat(it[0])[0]) ? ' ' : 0; for (var i = 0; i < len; i++) { var k = n >= 0 ? i : it.length - len + i; r.push(k >= 0 && k < it.length ? it[k] : (padWith != null ? padWith : fill)); } return r; }
  var JV = {
    '+': V(A(function (y) { return num(y, '+'); }), D(function (x, y) { return num(x, '+') + num(y, '+'); })),
    '-': V(A(function (y) { return -num(y, '-'); }), D(function (x, y) { return num(x, '-') - num(y, '-'); })),
    '*': V(A(function (y) { return Math.sign(num(y, '*')); }), D(function (x, y) { return num(x, '*') * num(y, '*'); })),
    '%': V(A(function (y) { return 1 / num(y, '%'); }), D(function (x, y) { num(x, '%'); num(y, '%'); return y === 0 ? (x === 0 ? 0 : x > 0 ? Infinity : -Infinity) : x / y; })),
    '^': V(A(function (y) { return Math.exp(num(y, '^')); }), D(function (x, y) { return Math.pow(num(x, '^'), num(y, '^')); })),
    '^.': V(A(function (y) { return Math.log(num(y, '^.')); }), D(function (x, y) { return Math.log(num(y, '^.')) / Math.log(num(x, '^.')); })),
    '>.': V(A(function (y) { return Math.ceil(num(y, '>.')); }), D(function (x, y) { return Math.max(num(x, '>.'), num(y, '>.')); })),
    '<.': V(A(function (y) { return Math.floor(num(y, '<.')); }), D(function (x, y) { return Math.min(num(x, '<.'), num(y, '<.')); })),
    '|': V(A(function (y) { return Math.abs(num(y, '|')); }), D(function (x, y) { num(x, '|'); num(y, '|'); if (!x) return y; var r = y % x; return r && (r < 0) !== (x < 0) ? r + x : r; })),
    '=': V(null, D(function (x, y) { return boolN(x === y); })),
    '<': V(null, D(function (x, y) { return boolN(num(x, '<') < num(y, '<')); })),
    '>': V(null, D(function (x, y) { return boolN(num(x, '>') > num(y, '>')); })),
    '<:': V(A(function (y) { return num(y, '<:') - 1; }), D(function (x, y) { return boolN(num(x, '<:') <= num(y, '<:')); })),
    '>:': V(A(function (y) { return num(y, '>:') + 1; }), D(function (x, y) { return boolN(num(x, '>:') >= num(y, '>:')); })),
    '+:': V(A(function (y) { return 2 * num(y, '+:'); }), D(function (x, y) { return boolN(!(x || y)); })),
    '-:': V(A(function (y) { return num(y, '-:') / 2; }), function (x, y) { return boolN(same(x, y)); }),
    '*:': V(A(function (y) { return num(y, '*:') * y; }), D(function (x, y) { return boolN(!(x && y)); })),
    '%:': V(A(function (y) { return Math.sqrt(num(y, '%:')); }), D(function (x, y) { return Math.pow(num(y, '%:'), 1 / num(x, '%:')); })),
    '!': V(A(function (y) { if (num(y, '!') < 0 || y !== Math.floor(y)) throw JE('domain error: ! needs a whole number that isn\'t negative.'); return fact(y); }), D(function (x, y) { return fact(y) / (fact(x) * fact(y - x)); })),
    '+.': V(null, D(function (x, y) { return gcd(num(x, '+.'), num(y, '+.')); })),
    '*.': V(null, D(function (x, y) { return x && y ? Math.abs(x * y) / gcd(x, y) : 0; })),
    '-.': V(A(function (y) { return 1 - num(y, '-.'); }), function (x, y) { var yy = items(y); return items(x).filter(function (v) { return !yy.some(function (u) { return same(u, v); }); }); }),
    'i.': V(function (y) { var sh = items(y).map(function (n) { return num(n, 'i.'); }); var n = Math.abs(sh.reduce(function (a, b) { return a * b; }, 1)); var r = []; for (var i = 0; i < n; i++) r.push(i); if (!isA(y)) { if (y < 0) r.reverse(); return r; } return reshape(sh.map(Math.abs), r); },
      function (x, y) { var xs = items(x); var lookup = function g(v) { return isA(v) && rank(v) >= rank(xs[0] != null ? xs[0] : 0) + (rank(x) === 0 ? 1 : 0) && !(rank(xs[0]) === rank(v) && rank(v) > 0) ? v.map(g) : indexOf(xs, v); }; return isA(y) && rank(y) >= rank(x) && rank(x) > 0 && rank(y) > rank(xs[0] != null ? xs[0] : 0) ? y.map(function (v) { return indexOf(xs, v); }) : indexOf(xs, y); }),
    'e.': V(null, function (x, y) { var ys = items(y); return am(function (v) { return boolN(ys.some(function (u) { return same(u, v); })); })(x); }),
    '#': V(function (y) { return isA(y) ? y.length : 1; }, function (x, y) { var it = items(y), r = []; if (!isA(x)) { it.forEach(function (v) { for (var k = 0; k < num(x, '#'); k++) r.push(v); }); return r; } if (x.length !== it.length) throw JE('length error: the two sides of # have different lengths.'); it.forEach(function (v, i) { for (var k = 0; k < num(x[i], '#'); k++) r.push(v); }); return r; }),
    '$': V(function (y) { return shape(y); }, function (x, y) { return reshape(items(x).map(function (n) { return num(n, '$'); }), flat(y)); }),
    ',': V(function (y) { return flat(y); }, function (x, y) { var a = isA(x) ? x : [x], b = isA(y) ? y : [y]; if (isA(x) && !isA(y) && rank(x) > 1) b = [reshape(shape(x).slice(1), [y])]; return a.concat(b); }),
    '|.': V(function (y) { return isA(y) ? y.slice().reverse() : y; }, function (x, y) { var it = items(y), n = it.length; if (!n) return it; var k = ((num(x, '|.') % n) + n) % n; return it.slice(k).concat(it.slice(0, k)); }),
    '|:': V(function (y) { if (rank(y) < 2) return y; return y[0].map(function (_, j) { return y.map(function (r) { return r[j]; }); }); }, null),
    '{.': V(function (y) { var it = items(y); return it.length ? it[0] : 0; }, function (x, y) { return take(num(x, '{.'), y); }),
    '}.': V(function (y) { return items(y).slice(1); }, function (x, y) { var it = items(y); num(x, '}.'); return x >= 0 ? it.slice(x) : it.slice(0, Math.max(0, it.length + x)); }),
    '{:': V(function (y) { var it = items(y); return it.length ? it[it.length - 1] : 0; }, null),
    '}:': V(function (y) { return items(y).slice(0, -1); }, null),
    '{': V(null, function (x, y) { var it = items(y); return am(function (i) { num(i, '{'); var k = i < 0 ? it.length + i : i; if (k < 0 || k >= it.length) throw JE('index error: ' + i + ' is outside the list (it has ' + it.length + ' items).'); return it[k]; })(x); }),
    '/:': V(function (y) { return grade(items(y)); }, function (x, y) { var g = grade(items(y)); var xs = items(x); return g.map(function (i) { return xs[i]; }); }),
    '\\:': V(function (y) { return grade(items(y), true); }, function (x, y) { var g = grade(items(y), true); var xs = items(x); return g.map(function (i) { return xs[i]; }); }),
    '~.': V(function (y) { return nub(items(y)); }, null),
    '~:': V(function (y) { var seen = []; return items(y).map(function (v) { if (seen.some(function (u) { return same(u, v); })) return 0; seen.push(v); return 1; }); }, D(function (x, y) { return boolN(x !== y); })),
    '[': V(function (y) { return y; }, function (x, y) { return x; }),
    ']': V(function (y) { return y; }, function (x, y) { return y; }),
    '":': V(function (y) { return jfmt(y).split(''); }, null),
    '#:': V(function (y) { var n = num(y, '#:'), r = []; if (!n) return [0]; while (n > 0) { r.unshift(n % 2); n = Math.floor(n / 2); } return r; }, null),
    '#.': V(function (y) { return items(y).reduce(function (a, b) { return a * 2 + b; }, 0); }, function (x, y) { return items(y).reduce(function (a, b) { return a * x + b; }, 0); }),
    'p:': V(A(function (y) { var c = 0, n = 1; while (c <= y) { n++; var p = true; for (var k = 2; k * k <= n; k++) if (n % k === 0) { p = false; break; } if (p) c++; } return n; }), null),
    'toupper': V(function (y) { return am(function (c) { return isC(c) ? c.toUpperCase() : c; })(y); }, null),
    'tolower': V(function (y) { return am(function (c) { return isC(c) ? c.toLowerCase() : c; })(y); }, null)
  };
  var JADV = '/ \\ ~ /. \\.'.split(' ');
  var JCONJ = '& @: @ ^: " &:'.split(' ');
  function identityOf(v) { if (v === JV['+'] || v === JV['-'] || v === JV['+.']) return 0; if (v === JV['*'] || v === JV['%'] || v === JV['*.']) return 1; if (v === JV['>.']) return -Infinity; if (v === JV['<.']) return Infinity; return null; }
  function adverb(a, u) {
    if (!u.verb) throw JE('syntax error: ' + a + ' needs a verb on its left.');
    if (a === '/') return V(function (y) { var it = items(y); if (!it.length) { var id = identityOf(u); if (id == null) throw JE('domain error: can\'t insert into an empty list.'); return id; } var r = it[it.length - 1]; for (var i = it.length - 2; i >= 0; i--) r = dy(u, it[i], r); return r; },
      function (x, y) { return items(x).map(function (xi) { return items(y).map(function (yi) { return dy(u, xi, yi); }); }); });
    if (a === '\\') return V(function (y) { var it = items(y); return it.map(function (_, i) { return mo(u, it.slice(0, i + 1)); }); }, null);
    if (a === '\\.') return V(function (y) { var it = items(y); return it.map(function (_, i) { return mo(u, it.slice(i)); }); }, null);
    if (a === '~') return V(function (y) { return dy(u, y, y); }, function (x, y) { return dy(u, y, x); });
    if (a === '/.') return V(function (y) { var it = items(y), keys = nub(it); return keys.map(function (k) { return mo(u, it.filter(function (v) { return same(v, k); })); }); }, function (x, y) { var xs = items(x), ys = items(y), keys = nub(xs); return keys.map(function (k) { return mo(u, ys.filter(function (_, i) { return same(xs[i], k); })); }); });
  }
  function applyRank(f, r, y) { return rank(y) <= r ? f(y) : y.map(function (v) { return applyRank(f, r, v); }); }
  function conj(c, u, v) {
    if (c === '&' || c === '&:') {
      if (!u.verb && v.verb) return V(function (y) { return dy(v, u, y); }, null);
      if (u.verb && !v.verb) return V(function (y) { return dy(u, y, v); }, null);
      return V(function (y) { return mo(u, mo(v, y)); }, function (x, y) { return dy(u, mo(v, x), mo(v, y)); });
    }
    if (c === '@:' || c === '@') return V(function (y) { return mo(u, mo(v, y)); }, function (x, y) { return mo(u, dy(v, x, y)); });
    if (c === '^:') { if (v.verb) throw JE('domain error: ^: needs a number on its right in this version.'); return V(function (y) { var n = num(v, '^:'); for (var i = 0; i < n; i++) y = mo(u, y); return y; }, function (x, y) { var n = num(v, '^:'); for (var i = 0; i < n; i++) y = dy(u, x, y); return y; }); }
    if (c === '"') { var r = num(isA(v) ? v[0] : v, '"'); return V(function (y) { return applyRank(function (z) { return mo(u, z); }, r, y); }, function (x, y) { if (rank(x) <= r && rank(y) <= r) return dy(u, x, y); if (rank(x) > r && rank(y) > r) return x.map(function (xi, i) { return dy(V(null, function (a, b) { return dy(u, a, b); }), xi, y[i]); }).map(function (z) { return z; }); if (rank(x) > r) return x.map(function (xi) { return conj('"', u, v).d(xi, y); }); return y.map(function (yi) { return conj('"', u, v).d(x, yi); }); }); }
  }
  function mo(v, y) { if (!v.m) throw JE('domain error: that verb can\'t be used with just one side (monadic).'); return v.m(y); }
  function dy(v, x, y) { if (!v.d) throw JE('domain error: that verb can\'t be used with two sides (dyadic).'); return v.d(x, y); }
  function train(vs) {
    if (vs.length === 1) return vs[0];
    if (vs.length === 2) { var f = vs[0], g = vs[1]; return V(function (y) { return dy(f, y, mo(g, y)); }, function (x, y) { return dy(f, x, mo(g, y)); }); }
    var h = vs[vs.length - 1], gg = vs[vs.length - 2], ff = vs[vs.length - 3];
    var fork = ff.cap ? V(function (y) { return mo(gg, mo(h, y)); }, function (x, y) { return mo(gg, dy(h, x, y)); })
      : V(function (y) { return dy(gg, ff.verb ? mo(ff, y) : ff, mo(h, y)); }, function (x, y) { return dy(gg, ff.verb ? dy(ff, x, y) : ff, dy(h, x, y)); });
    return train(vs.slice(0, -3).concat([fork]));
  }
  function jlex(line) {
    var t = [], i = 0, s = line;
    while (i < s.length) {
      var c = s[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (s.slice(i, i + 3) === 'NB.') break;
      if (c === "'") { var str = ''; i++; while (true) { if (i >= s.length) throw JE('open quote: a \'string\' is never closed.'); if (s[i] === "'") { if (s[i + 1] === "'") { str += "'"; i += 2; continue; } i++; break; } str += s[i++]; } t.push({ k: 'n', v: str.length === 1 ? str : str.split('') }); continue; }
      var m = /^_?(\d+\.?\d*|\.\d+)(e_?\d+)?|^__?(?![\w.:])/.exec(s.slice(i));
      if (m && (/[\d_.]/.test(c))) {
        var nums = [];
        while (true) {
          var mm = /^(_?)(\d+\.?\d*|\.\d+)(e_?\d+)?|^(__?)(?![\w.:])/.exec(s.slice(i));
          if (!mm) break;
          nums.push(mm[4] ? (mm[4] === '__' ? -Infinity : Infinity) : parseFloat((mm[1] ? '-' : '') + mm[2] + (mm[3] ? mm[3].replace('_', '-') : '')));
          i += mm[0].length;
          var j = i; while (s[j] === ' ') j++;
          if (j > i && /^(_?\d|_?\.\d|__?(?![\w.:]))/.test(s.slice(j))) i = j; else break;
        }
        t.push({ k: 'n', v: nums.length === 1 ? nums[0] : nums }); continue;
      }
      var w = /^[A-Za-z][A-Za-z0-9_]*[.:]*/.exec(s.slice(i));
      if (w) {
        var word = w[0];
        if (/[.:]$/.test(word) && !/^(i\.|e\.|p:|do\.|end\.)$/.test(word)) { word = word.replace(/[.:]+$/, ''); }
        t.push(/^(i\.|e\.|p:)$/.test(word) ? { k: 'p', v: word } : { k: 'name', v: word }); i += word.length; continue;
      }
      if (s.slice(i, i + 2) === '=:' || s.slice(i, i + 2) === '=.') { t.push({ k: 'copula' }); i += 2; continue; }
      if (s.slice(i, i + 2) === '{{') { t.push({ k: '{{' }); i += 2; continue; }
      if (s.slice(i, i + 2) === '}}') { t.push({ k: '}}' }); i += 2; continue; }
      if (c === '(' || c === ')') { t.push({ k: c }); i++; continue; }
      if ('+-*%^|=<>!#$,{}/\\~[]";@&'.indexOf(c) >= 0) {
        var p = c; if (s[i + 1] === '.' || s[i + 1] === ':') p += s[i + 1]; if (p === '[:') { t.push({ k: 'cap' }); i += 2; continue; }
        if (!JV[p] && JADV.indexOf(p) < 0 && JCONJ.indexOf(p) < 0) p = c;
        t.push({ k: 'p', v: p }); i += p.length; continue;
      }
      throw JE('spelling error: J doesn\'t know \'' + c + '\'.');
    }
    return t;
  }
  function J(code, stdin) {
    var out = '', env = {}, inp = String(stdin || '').replace(/\r/g, '');
    env.echo = V(function (y) { out += jfmt(y) + '\n'; return { quiet: 1 }; }, null);
    env.stdin = inp.replace(/\n$/, '').split('');
    if (env.stdin.length === 1) env.stdin = env.stdin[0];
    env.num = V(function (y) { var s = isA(y) ? y.join('') : String(y); var ns = s.trim().split(/\s+/).filter(Boolean).map(function (w) { var v = parseFloat(w.replace(/^_/, '-')); if (isNaN(v)) throw JE('domain error: "' + w + '" isn\'t a number.'); return v; }); return ns.length === 1 ? ns[0] : ns; }, null);
    function lookup(name, scope) { if (scope && name in scope) return scope[name]; if (name in env) return env[name]; if (JV[name]) return JV[name]; throw JE('value error: ' + name + ' hasn\'t been defined.'); }
    function sentence(toks, scope) {
      var it = [], k = 0;
      function word() {
        var t = toks[k++];
        if (!t) throw JE('syntax error: something is missing.');
        if (t.k === 'n') return t.v;
        if (t.k === 'cap') return { cap: 1, verb: 1 };
        if (t.k === 'p') { if (JV[t.v]) return JV[t.v]; throw JE('syntax error: ' + t.v + ' is in a strange place.'); }
        if (t.k === 'name') return lookup(t.v, scope);
        if (t.k === '(') { var depth = 1, st = k; while (k < toks.length && depth) { if (toks[k].k === '(') depth++; if (toks[k].k === ')') depth--; k++; } if (depth) throw JE('syntax error: a ( is never closed.'); var r = sentence(toks.slice(st, k - 1), scope); return r.v; }
        if (t.k === '{{') { var d2 = 1, st2 = k; while (k < toks.length && d2) { if (toks[k].k === '{{') d2++; if (toks[k].k === '}}') d2--; k++; } if (d2) throw JE('syntax error: {{ is never closed with }}.'); var body = toks.slice(st2, k - 1); return explicit([body]); }
        throw JE('syntax error: unexpected ' + (t.v || t.k) + '.');
      }
      while (k < toks.length) {
        var t = toks[k];
        if (t.k === 'name' && toks[k + 1] && toks[k + 1].k === 'copula') { k += 2; var rest = sentence(toks.slice(k), scope); if (scope && (scope.__local)) scope[t.v] = rest.v; else env[t.v] = rest.v; it.push(rest.v); k = toks.length; return finish(it, true); }
        if (t.k === 'p' && JADV.indexOf(t.v) >= 0) { k++; if (!it.length) throw JE('syntax error: ' + t.v + ' needs a verb on its left.'); it.push(adverb(t.v, it.pop())); continue; }
        if (t.k === 'p' && JCONJ.indexOf(t.v) >= 0) { k++; if (!it.length) throw JE('syntax error: ' + t.v + ' needs something on its left.'); var left = it.pop(); var right = word(); it.push(conj(t.v, left, right)); continue; }
        it.push(word());
      }
      return finish(it, false);
    }
    function finish(it, assigned) {
      if (!it.length) return { v: { quiet: 1 }, assigned: true };
      if (it.every(function (x) { return x && x.verb; }) || (it.length >= 3 && it[it.length - 1].verb && it[it.length - 2].verb)) {
        if (it.every(function (x) { return x && x.verb; }) || it.length % 2 === 1 && it.every(function (x, i) { return (i % 2 === 1) ? x.verb : true; }) && it[it.length - 1].verb) return { v: train(it), assigned: assigned };
      }
      var i = it.length - 1, val = it[i];
      if (val && val.verb) throw JE('syntax error: a verb needs a noun (a value) on its right.');
      i--;
      while (i >= 0) {
        var v = it[i];
        if (!v.verb) throw JE('syntax error: two values next to each other with no verb between them.');
        if (i > 0 && !it[i - 1].verb) { val = dy(v, it[i - 1], val); i -= 2; }
        else { val = mo(v, val); i--; }
        if (val && val.quiet && i >= 0) val = '';
      }
      return { v: val, assigned: assigned };
    }
    function explicit(bodies) {
      var lines = [];
      bodies.forEach(function (b) { var cur = []; b.forEach(function (t) { if (t.k === 'nl') { if (cur.length) lines.push(cur); cur = []; } else cur.push(t); }); if (cur.length) lines.push(cur); });
      function run(x, y) { var scope = { __local: 1, y: y }; if (x !== undefined) scope.x = x; var r = { quiet: 1 }; lines.forEach(function (l) { r = sentence(l, scope).v; }); return r; }
      return V(function (y) { return run(undefined, y); }, function (x, y) { return run(x, y); });
    }
    try {
      var src = String(code).replace(/\r/g, '').split('\n'), pending = null, depth = 0;
      for (var ln = 0; ln < src.length; ln++) {
        var toks = jlex(src[ln]);
        if (pending) { pending.push({ k: 'nl' }); }
        toks.forEach(function (t) { if (t.k === '{{') depth++; if (t.k === '}}') depth--; });
        if (pending) { pending = pending.concat(toks); if (depth > 0) continue; toks = pending; pending = null; }
        else if (depth > 0) { pending = toks; continue; }
        if (!toks.length) continue;
        var r = sentence(toks, null);
        if (!r.assigned && !(r.v && r.v.quiet) && !(r.v && r.v.verb)) out += jfmt(r.v) + '\n';
        if (out.length > 100000) throw JE('That\'s a lot of output.');
      }
      if (pending) throw JE('syntax error: {{ is never closed with }}.');
    } catch (e) { if (e.jk) return { out: out, err: e.message }; if (e instanceof RangeError) return { out: out, err: '|stack error: too deep.' }; throw e; }
    return { out: out, err: null };
  }
  function jnum(n) { if (isC(n)) return n; if (n === Infinity) return '_'; if (n === -Infinity) return '__'; if (isNaN(n)) return '_.'; var s = Number.isInteger(n) ? String(n) : String(+n.toPrecision(6)); return s.replace('-', '_').replace(/e\+?/, 'e'); }
  function jfmt(v) {
    if (v && v.quiet) return '';
    if (!isA(v)) return jnum(v);
    var r = rank(v);
    if (r === 1) { if (v.length && v.every(isC)) return v.join(''); return v.map(jnum).join(' '); }
    if (r === 2) {
      if (v.length && flat(v).every(isC)) return v.map(function (row) { return row.join(''); }).join('\n');
      var cells = v.map(function (row) { return row.map(jnum); }), w = [];
      cells.forEach(function (row) { row.forEach(function (c, j) { w[j] = Math.max(w[j] || 0, c.length); }); });
      return cells.map(function (row) { return row.map(function (c, j) { return ' '.repeat(w[j] - c.length) + c; }).join(' '); }).join('\n');
    }
    return v.map(jfmt).join('\n\n');
  }

  /* ================================ K ================================ */
  var KE = mkErr('');
  function kn(v, who) { if (!isN(v)) throw KE('type error: ' + who + ' needs numbers.'); return v; }
  var KA = function (f) { return am(f); }, KD = function (f) { return ad(f, KE); };
  function lst(y) { return isA(y) ? y : [y]; }
  var KV = {
    '+': [function (y) { if (rank(y) < 2) return y; return y[0].map(function (_, j) { return y.map(function (r) { return r[j]; }); }); }, KD(function (x, y) { return kn(x, '+') + kn(y, '+'); })],
    '-': [KA(function (y) { return -kn(y, '-'); }), KD(function (x, y) { return kn(x, '-') - kn(y, '-'); })],
    '*': [function (y) { return isA(y) ? (y.length ? y[0] : 0) : y; }, KD(function (x, y) { return kn(x, '*') * kn(y, '*'); })],
    '%': [KA(function (y) { return Math.sqrt(kn(y, '%')); }), KD(function (x, y) { return kn(x, '%') / kn(y, '%'); })],
    '!': [function (y) { if (!isN(y)) throw KE('type error: !x needs a whole number.'); var r = []; for (var i = 0; i < y; i++) r.push(i); return r; }, function (x, y) { if (!isN(x)) throw KE('type error: x!y needs a number on the left.'); return am(function (v) { kn(v, '!'); if (!x) return v; var r = v % x; return r && (r < 0) !== (x < 0) ? r + x : r; })(y); }],
    '&': [function (y) { var r = []; lst(y).forEach(function (n, i) { for (var k = 0; k < kn(n, '&'); k++) r.push(i); }); return r; }, KD(function (x, y) { return Math.min(kn(x, '&'), kn(y, '&')); })],
    '|': [function (y) { return isA(y) ? y.slice().reverse() : y; }, KD(function (x, y) { return Math.max(kn(x, '|'), kn(y, '|')); })],
    '<': [function (y) { return grade(lst(y)); }, KD(function (x, y) { return cmp(x, y) < 0 ? 1 : 0; })],
    '>': [function (y) { return grade(lst(y), true); }, KD(function (x, y) { return cmp(x, y) > 0 ? 1 : 0; })],
    '=': [function (y) { var r = []; for (var i = 0; i < kn(y, '='); i++) { var row = []; for (var j = 0; j < y; j++) row.push(i === j ? 1 : 0); r.push(row); } return r; }, KD(function (x, y) { return x === y ? 1 : 0; })],
    '~': [KA(function (y) { return y === 0 ? 1 : 0; }), function (x, y) { return same(x, y) ? 1 : 0; }],
    ',': [function (y) { return [y]; }, function (x, y) { return lst(x).concat(lst(y)); }],
    '^': [null, function (x, y) { var ys = lst(y); return lst(x).filter(function (v) { return !ys.some(function (u) { return same(u, v); }); }); }],
    '#': [function (y) { return isA(y) ? y.length : 1; }, function (x, y) { var it = lst(y), n = kn(x, '#'), r = []; if (!it.length) return r; for (var i = 0; i < Math.abs(n); i++) r.push(n >= 0 ? it[i % it.length] : it[((it.length - Math.abs(n) + i) % it.length + it.length) % it.length]); return r; }],
    '_': [KA(function (y) { return Math.floor(kn(y, '_')); }), function (x, y) { var it = lst(y); kn(x, '_'); return x >= 0 ? it.slice(x) : it.slice(0, Math.max(0, it.length + x)); }],
    '$': [function (y) { return am(function (v) { return kfmt(v).split(''); })(y); }, null],
    '?': [function (y) { return nub(lst(y)); }, function (x, y) { var xs = lst(x); return isA(y) && !(isA(xs[0])) && !y.every(isC) ? y.map(function (v) { return indexOf(xs, v); }) : indexOf(xs, y); }],
    '@': [function (y) { return isA(y) ? 0 : isN(y) ? 1 : 2; }, function (x, y) { return index(x, y); }]
  };
  function kfnum(n) { if (n === Infinity) return '0w'; if (n === -Infinity) return '-0w'; if (isNaN(n)) return '0n'; return Number.isInteger(n) ? String(n) : String(+n.toPrecision(10)); }
  function kchar(c) { return c.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n'); }
  function kfmt(v) {
    if (v && v.fn) return v.src || '{..}';
    if (v && v.kv) return v.name;
    if (!isA(v)) return isC(v) ? '"' + kchar(v) + '"' : kfnum(v);
    if (!v.length) return '!0';
    if (v.every(isC)) return (v.length === 1 ? ',' : '') + '"' + kchar(v.join('')) + '"';
    if (v.every(isN)) return (v.length === 1 ? ',' : '') + v.map(kfnum).join(' ');
    if (v.length === 1) return ',' + kfmt(v[0]);
    return '(' + v.map(kfmt).join(';') + ')';
  }
  function kshow(v) { if (isA(v) && v.length && v.every(function (r) { return isA(r) && r.length && r.every(isN); }) && v.every(function (r) { return r.length === v[0].length; })) return v.map(function (r) { return r.map(kfnum).join(' '); }).join('\n'); return kfmt(v); }
  function index(x, i) {
    if (x && x.fn) return call(x, isA(i) && i.__args ? i : [i]);
    if (x && x.kv) return call(x, [i]);
    var it = lst(x);
    return am(function (k) { if (!isN(k)) throw KE('type error: an index must be a number.'); if (k < 0 || k >= it.length || k !== Math.floor(k)) { return isA(x) && x.length && x.every(isC) ? ' ' : 0; } return it[k]; })(i);
  }
  function call(f, args) {
    if (f.kv) { if (args.length === 1) { if (!f.m) throw KE('rank error: ' + f.name + ' needs two values.'); return f.m(args[0]); } if (!f.d) throw KE('rank error: ' + f.name + ' needs one value.'); return f.d(args[0], args[1]); }
    if (f.derived) return args.length === 1 ? f.m(args[0]) : f.d(args[0], args[1]);
    if (f.fn) return f.call(args);
    return index(f, args[0]);
  }
  function kverb(c) { var p = KV[c]; return { kv: 1, name: c, m: p[0], d: p[1] }; }
  function kadverb(a, f) {
    function ap(x) { return call(f, x); }
    var name = (f.name || '') + a;
    if (a === "'") return { kv: 1, derived: 1, name: name, m: function (y) { return lst(y).map(function (v) { return ap([v]); }); }, d: function (x, y) { if (isA(x) && isA(y)) { if (x.length !== y.length) throw KE('length error: each needs lists of the same length.'); return x.map(function (v, i) { return ap([v, y[i]]); }); } if (isA(x)) return x.map(function (v) { return ap([v, y]); }); return lst(y).map(function (v) { return ap([x, v]); }); } };
    if (a === '/') return { kv: 1, derived: 1, name: name, m: function (y) { var it = lst(y); if (!it.length) return f.name === '+' ? 0 : f.name === '*' ? 1 : 0; var r = it[0]; for (var i = 1; i < it.length; i++) r = ap([r, it[i]]); return r; }, d: function (x, y) { if (isN(x) && monadicOnly(f)) { var r2 = y; for (var k = 0; k < x; k++) r2 = ap([r2]); return r2; } var r = x; lst(y).forEach(function (v) { r = ap([r, v]); }); return r; } };
    if (a === '\\') return { kv: 1, derived: 1, name: name, m: function (y) { var it = lst(y), out = []; if (!it.length) return out; var r = it[0]; out.push(r); for (var i = 1; i < it.length; i++) { r = ap([r, it[i]]); out.push(r); } return out; }, d: function (x, y) { if (isN(x) && monadicOnly(f)) { var out2 = [y], r2 = y; for (var k = 0; k < x; k++) { r2 = ap([r2]); out2.push(r2); } return out2; } var r = x, out = []; lst(y).forEach(function (v) { r = ap([r, v]); out.push(r); }); return out; } };
  }
  function monadicOnly(f) { return f.fn && f.arity === 1; }
  function klex(src) {
    var t = [], i = 0, s = src;
    while (i < s.length) {
      var c = s[i];
      if (c === ' ' || c === '\t') { i++; if (s[i] === '/') { while (i < s.length && s[i] !== '\n') i++; } continue; }
      if (c === '\n') { t.push({ k: 'nl' }); i++; if (s[i] === '/') { while (i < s.length && s[i] !== '\n') i++; } continue; }
      if (c === '/' && (i === 0)) { while (i < s.length && s[i] !== '\n') i++; continue; }
      if (c === '"') { var str = ''; i++; while (true) { if (i >= s.length) throw KE('parse error: a "string" is never closed.'); if (s[i] === '\\') { var n = s[i + 1]; str += n === 'n' ? '\n' : n === 't' ? '\t' : n; i += 2; continue; } if (s[i] === '"') { i++; break; } str += s[i++]; } t.push({ k: 'n', v: str.length === 1 ? str : str.split('') }); continue; }
      var prev = t[t.length - 1];
      var negOk = !prev || prev.k === 'v' || prev.k === '(' || prev.k === '[' || prev.k === '{' || prev.k === ';' || prev.k === 'nl' || prev.k === ':' || (prev.k === 'a') || (s[i - 1] === ' ' && prev.k !== 'n' && prev.k !== 'name' && prev.k !== ')' && prev.k !== ']' && prev.k !== '}');
      if (/\d/.test(c) || (c === '-' && /[\d.]/.test(s[i + 1] || '') && (negOk || (s[i - 1] === ' ' && prev && prev.k === 'n'))) || (c === '.' && /\d/.test(s[i + 1] || ''))) {
        var nums = [];
        while (true) {
          var mm = /^-?(\d+\.?\d*|\.\d+)(e-?\d+)?/.exec(s.slice(i));
          if (!mm) break;
          nums.push(parseFloat(mm[0])); i += mm[0].length;
          var j = i; while (s[j] === ' ') j++;
          if (j > i && /^-?(\d|\.\d)/.test(s.slice(j))) i = j; else break;
        }
        t.push({ k: 'n', v: nums.length === 1 ? nums[0] : nums }); continue;
      }
      if (c === '`') { var sym = /^`[A-Za-z0-9]*:?/.exec(s.slice(i))[0]; if (sym === '`0:' || sym === '`1:') { t.push({ k: 'print' }); i += sym.length; continue; } throw KE('nyi: symbols aren\'t in this version of K.'); }
      var w = /^[A-Za-z][A-Za-z0-9]*/.exec(s.slice(i));
      if (w) { t.push({ k: 'name', v: w[0] }); i += w[0].length; continue; }
      if ('()[]{};'.indexOf(c) >= 0) { t.push({ k: c }); i++; continue; }
      if (c === "'" || c === '/' || c === '\\') { t.push({ k: 'a', v: c }); i++; continue; }
      if (c === ':') { t.push({ k: ':' }); i++; continue; }
      if ('+-*%!&|<>=~,^#_$?@.'.indexOf(c) >= 0) { if (c === '$' && s[i + 1] === '[') { t.push({ k: 'cond' }); i++; continue; } if (s[i + 1] === ':' && !(s[i + 2] === ' ' || s[i + 2] === undefined) && false) {} t.push({ k: 'v', v: c }); i++; if (s[i] === ':' && /[^\s]/.test(s[i + 1] || ' ') && !(prev && prev.k === 'name')) { t[t.length - 1].mon = 1; i++; } continue; }
      throw KE('parse error: K doesn\'t know \'' + c + '\'.');
    }
    return t;
  }
  function K(code, stdin) {
    var out = '', env = {}, steps = 0;
    var inpLines = String(stdin || '').replace(/\r/g, '').replace(/\n$/, '').split('\n');
    env.input = String(stdin || '').replace(/\r/g, '').replace(/\n$/, '').split('');
    if (env.input.length === 1) env.input = env.input[0];
    env.lines = inpLines.map(function (l) { return l.length === 1 ? [l] : l.split(''); });
    env.num = { kv: 1, name: 'num', m: function (y) { var s = isA(y) ? y.join('') : String(y); var ns = s.trim().split(/\s+/).filter(Boolean).map(Number); if (ns.some(isNaN)) throw KE('type error: "' + s + '" isn\'t a number.'); return ns.length === 1 ? ns[0] : ns; } };
    function splitTop(toks, sep) { var parts = [[]], d = 0; toks.forEach(function (t) { if (t.k === '(' || t.k === '[' || t.k === '{') d++; if (t.k === ')' || t.k === ']' || t.k === '}') d--; if (d === 0 && (t.k === sep || (sep === ';' && t.k === 'nl'))) parts.push([]); else parts[parts.length - 1].push(t); }); return parts; }
    function close(toks, k, open, shut) { var d = 1, st = k; while (k < toks.length && d) { if (toks[k].k === open) d++; if (toks[k].k === shut) d--; k++; } if (d) throw KE('parse error: a ' + open + ' is never closed.'); return { inner: toks.slice(st, k - 1), next: k }; }
    function lambda(body, srcText) {
      var uses = { x: 0, y: 0, z: 0 }; body.forEach(function (t) { if (t.k === 'name' && t.v in uses) uses[t.v] = 1; });
      var params = null, b = body;
      if (b[0] && b[0].k === '[') { var c = close(b, 1, '[', ']'); params = c.inner.filter(function (t) { return t.k === 'name'; }).map(function (t) { return t.v; }); b = b.slice(c.next); }
      var arity = params ? params.length : (uses.z ? 3 : uses.y ? 2 : 1);
      var f = { fn: 1, arity: arity, src: srcText, call: function (args) {
        if (++steps > 300000) throw KE('stack error: too many calls.');
        var scope = Object.create(null), names = params || ['x', 'y', 'z'];
        names.forEach(function (n, i) { if (i < args.length) scope[n] = args[i]; });
        if (args.length < arity && !(args.length === 1 && arity === 1)) { if (args.length < arity) throw KE('rank error: this function needs ' + arity + ' values but got ' + args.length + '.'); }
        var res = null; splitTop(b, ';').forEach(function (st) { if (st.length) res = unwrap(expr(st, scope)); });
        return res;
      } };
      return f;
    }
    function lookup(n, scope) { if (scope && n in scope) return scope[n]; if (n in env) return env[n]; throw KE('value error: ' + n + ' hasn\'t been defined.'); }
    function expr(toks, scope) {
      var it = [], k = 0;
      if (toks.length >= 2 && toks[0].k === 'name' && toks[1].k === ':') { var v = unwrap(expr(toks.slice(2), scope)); if (scope) scope[toks[0].v] = v; else env[toks[0].v] = v; return { assigned: 1, v: v }; }
      if (toks.length >= 3 && toks[0].k === 'name' && toks[1].k === 'v' && toks[2].k === ':') { var cur = lookup(toks[0].v, scope); var v2 = expr(toks.slice(3), scope); var nv = KV[toks[1].v][1](cur, unwrap(v2)); if (scope && toks[0].v in scope) scope[toks[0].v] = nv; else env[toks[0].v] = nv; return { assigned: 1, v: nv }; }
      while (k < toks.length) {
        var t = toks[k++];
        var item;
        if (t.k === 'n') item = { noun: t.v };
        else if (t.k === 'name') { if (t.v === 'x' || t.v === 'y' || t.v === 'z') item = { noun: lookup(t.v, scope) }; else item = { noun: lookup(t.v, scope) }; }
        else if (t.k === 'v') item = { verb: kverb(t.v), mon: t.mon };
        else if (t.k === 'print') item = { verb: { kv: 1, name: '`0:', m: function (y) { var lines2 = isA(y) && y.length && y.every(isA) ? y.map(function (l) { return l.join(''); }) : [isA(y) ? y.join('') : kfmt(y)]; out += lines2.join('\n') + '\n'; return { quiet: 1 }; } } };
        else if (t.k === '(') { var c = close(toks, k, '(', ')'); k = c.next; var parts = splitTop(c.inner, ';'); if (parts.length === 1) { item = { noun: parts[0].length ? unwrap(expr(parts[0], scope)) : [] }; } else item = { noun: parts.map(function (p) { return unwrap(expr(p, scope)); }) }; }
        else if (t.k === '{') { var c2 = close(toks, k, '{', '}'); k = c2.next; item = { noun: lambda(c2.inner, '{' + toksSrc(c2.inner) + '}') }; }
        else if (t.k === 'cond') { var c3 = close(toks, k + 1, '[', ']'); k = c3.next; var ps = splitTop(c3.inner, ';'); var val = null; for (var q = 0; q + 1 < ps.length; q += 2) { var cv = unwrap(expr(ps[q], scope)); if (!(cv === 0 || (isA(cv) && !cv.length))) { val = unwrap(expr(ps[q + 1], scope)); break; } } if (q + 1 >= ps.length && ps.length % 2 === 1 && val === null && q === ps.length - 1) val = unwrap(expr(ps[ps.length - 1], scope)); item = { noun: val === null ? [] : val }; }
        else if (t.k === 'a') { var prevI = it.pop(); if (!prevI) throw KE('parse error: ' + t.v + ' needs a verb on its left.'); var base = prevI.verb || prevI.noun; it.push({ verb: kadverb(t.v, base) }); continue; }
        else if (t.k === '[') { var c4 = close(toks, k, '[', ']'); k = c4.next; var args = splitTop(c4.inner, ';').map(function (p) { return p.length ? unwrap(expr(p, scope)) : null; }); var tgt = it.pop(); if (!tgt) throw KE('parse error: [ ] needs something on its left.'); var f = tgt.verb || tgt.noun; it.push({ noun: (f && (f.fn || f.kv)) ? call(f, args) : args.length === 1 ? index(f, args[0]) : args.reduce(function (acc, a) { return index(acc, a); }, f) }); continue; }
        else if (t.k === ':') throw KE('parse error: : in a strange place.');
        else throw KE('parse error: unexpected ' + t.k + '.');
        it.push(item);
      }
      if (!it.length) return { v: null, assigned: 1 };
      var i = it.length - 1, cur2 = it[i];
      if (cur2.verb) { if (it.length === 1) return { v: cur2.verb }; if (it[i - 1] && it[i - 1].noun !== undefined) { var lhs = it[i - 1].noun; var vb = cur2.verb; var proj = { kv: 1, name: 'proj', m: function (y) { return call(vb, [lhs, y]); } }; if (i - 1 === 0) return { v: proj }; } throw KE('parse error: a verb at the end needs a value on its right.'); }
      var val2 = cur2.noun; i--;
      while (i >= 0) {
        if (++steps > 2000000) throw KE('That took too many steps.');
        var x = it[i];
        if (x.verb) {
          if (i > 0 && it[i - 1].noun !== undefined && !x.mon) { val2 = call(x.verb, [it[i - 1].noun, val2]); i -= 2; }
          else { val2 = call(x.verb, [val2]); i--; }
        } else { val2 = index(x.noun, val2); i--; }
      }
      return { v: val2 };
    }
    function unwrap(r) { return r && r.v !== undefined ? r.v : r; }
    function toksSrc(toks) { return toks.map(function (t) { return t.k === 'n' ? (isA(t.v) ? (t.v.every(isC) ? '"' + t.v.join('') + '"' : t.v.join(' ')) : isC(t.v) ? '"' + t.v + '"' : t.v) : t.k === 'name' ? t.v : t.k === 'v' ? t.v : t.k === 'a' ? t.v : t.k === 'nl' ? ';' : t.k === 'cond' ? '$[' : t.k; }).join(''); }
    try {
      var all = klex(String(code).replace(/\r/g, ''));
      var stmts = [], cur = [], d = 0;
      all.forEach(function (t) { if (t.k === '(' || t.k === '[' || t.k === '{') d++; if (t.k === ')' || t.k === ']' || t.k === '}') d--; if (d === 0 && t.k === 'nl') { stmts.push(cur); cur = []; } else cur.push(t); });
      stmts.push(cur);
      stmts.forEach(function (st) {
        if (!st.length) return;
        var silent = st[st.length - 1].k === ';';
        var parts = splitTop(st, ';'), r = null;
        parts.forEach(function (p) { if (p.length) r = expr(p, null); });
        if (r && !r.assigned && !silent && r.v !== null && !(r.v && r.v.quiet)) out += kshow(r.v) + '\n';
        if (out.length > 100000) throw KE('That\'s a lot of output.');
      });
    } catch (e) { if (e.jk) return { out: out, err: "'" + e.message }; if (e instanceof RangeError) return { out: out, err: "'stack error: too deep." }; throw e; }
    return { out: out, err: null };
  }
  G.JLang = { run: J }; G.KLang = { run: K };
})();
