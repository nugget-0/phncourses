/* Hexagony for PhantomCourses / Nugget Learn: code on a hexagon, memory on a honeycomb. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  var DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]; // E SE SW W NW NE (axial q,r)
  var E = 0, SE = 1, SW = 2, W = 3, NW = 4, NE = 5;
  var MIRROR = {
    '_': [E, NE, NW, W, SW, SE], '|': [W, SW, SE, E, NE, NW],
    '/': [NW, W, SW, SE, E, NE], '\\': [SW, SE, E, NE, NW, W]
  };
  function layout(code) {
    var chars = String(code).replace(/[\s`]/g, '').split('');
    var n = 1; while (3 * n * (n - 1) + 1 < chars.length) n++;
    var R = n - 1, cells = {}, k = 0, rows = [];
    for (var r = -R; r <= R; r++) { var row = []; for (var q = Math.max(-R, -R - r); q <= Math.min(R, R - r); q++) { var c = k < chars.length ? chars[k] : '.'; k++; cells[q + ',' + r] = c; row.push(c); } rows.push(row); }
    return { n: n, R: R, cells: cells, rows: rows };
  }
  function pretty(L) { return L.rows.map(function (row, i) { return Array(Math.abs(i - L.R) + 1).join(' ') + row.join(' '); }).join('\n'); }
  function inside(q, r, R) { return Math.abs(q) <= R && Math.abs(r) <= R && Math.abs(q + r) <= R; }
  // memory: honeycomb drawn as a brick wall; MP = edge from a to b
  function nbrs(v) { var x = v[0], y = v[1]; return [[x - 1, y], [x + 1, y], ((x + y) & 1) === 0 ? [x, y + 1] : [x, y - 1]]; }
  function key(a, b) { return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? a + '|' + b : b + '|' + a; }
  function sides(a, b) {
    var others = nbrs(b).filter(function (u) { return !(u[0] === a[0] && u[1] === a[1]); });
    var d = [b[0] - a[0], b[1] - a[1]];
    var cr = others.map(function (u) { var e = [u[0] - b[0], u[1] - b[1]]; return d[0] * e[1] - d[1] * e[0]; });
    if (cr[0] === 0) cr[0] = -cr[1]; if (cr[1] === 0) cr[1] = -cr[0];
    return cr[0] > 0 ? { left: others[0], right: others[1] } : { left: others[1], right: others[0] };
  }
  function run(code, stdin) {
    var L = layout(code), R = L.R, mem = {}, out = '', inp = String(stdin || ''), ip = 0, steps = 0;
    var mp = { a: [0, 0], b: [1, 0] };
    function get(a, b) { return mem[key(a, b)] || 0; }
    function cur() { return get(mp.a, mp.b); }
    function set(v) { mem[key(mp.a, mp.b)] = v; }
    function lr() { var s = sides(mp.a, mp.b); return { L: get(mp.b, s.left), R: get(mp.b, s.right), s: s }; }
    function moveL() { var s = sides(mp.a, mp.b); mp = { a: mp.b, b: s.left }; }
    function moveR() { var s = sides(mp.a, mp.b); mp = { a: mp.b, b: s.right }; }
    function rev() { mp = { a: mp.b, b: mp.a }; }
    var ips = [[0, -R, E], [R, -R, SE], [R, 0, SW], [0, R, W], [-R, R, NW], [-R, 0, NE]].map(function (p) { return { q: p[0], r: p[1], d: p[2] }; });
    var act = 0;
    function step(p) {
      var nq = p.q + DIRS[p.d][0], nr = p.r + DIRS[p.d][1];
      if (R > 0 && !inside(nq, nr, R)) {
        var c3 = [nq, -nq - nr, nr], ok = [];
        for (var ci = 0; ci < 3; ci++) {
          if (Math.abs(c3[ci]) <= R) continue;
          var sg = c3[ci] > 0 ? 1 : -1, t = [0, 0, 0];
          t[ci] = -sg * (2 * R + 1); t[(ci + 1) % 3] = sg * (R + 1); t[(ci + 2) % 3] = sg * R;
          var X = c3[0] + t[0], Y = c3[1] + t[1], Z = c3[2] + t[2];
          if (Math.max(Math.abs(X), Math.abs(Y), Math.abs(Z)) <= R) ok.push([X, Z]);
        }
        if (!ok.length) ok.push([-p.q, -p.r]);
        var pick = ok.length > 1 && cur() > 0 ? ok[1] : ok[0];
        nq = pick[0]; nr = pick[1];
      }
      if (R === 0) { nq = 0; nr = 0; }
      p.q = nq; p.r = nr;
    }
    function readInt() {
      while (ip < inp.length && !/[-+0-9]/.test(inp[ip])) ip++;
      var m = /^[-+]?\d+/.exec(inp.slice(ip)); if (!m) { ip = inp.length; return 0; } ip += m[0].length; return parseInt(m[0], 10);
    }
    while (true) {
      if (++steps > 2000000) return { out: out, err: 'Too many steps. Is the program going round in circles? (It needs an @ to stop.)' };
      if (out.length > 100000) return { out: out, err: 'That\'s a lot of output.' };
      var p = ips[act], c = L.cells[p.q + ',' + p.r], v, n2, skip = false, sw = null;
      if (/[a-zA-Z]/.test(c)) set(c.charCodeAt(0));
      else if (/[0-9]/.test(c)) { v = cur(); set(v >= 0 ? v * 10 + +c : v * 10 - +c); }
      else switch (c) {
        case '.': break;
        case '@': return { out: out, err: null };
        case ';': out += String.fromCharCode(((cur() % 256) + 256) % 256); break;
        case '!': out += String(cur()); break;
        case ',': set(ip < inp.length ? inp.charCodeAt(ip++) : -1); break;
        case '?': set(readInt()); break;
        case ')': set(cur() + 1); break;
        case '(': set(cur() - 1); break;
        case '~': set(-cur()); break;
        case '+': n2 = lr(); set(n2.L + n2.R); break;
        case '-': n2 = lr(); set(n2.L - n2.R); break;
        case '*': n2 = lr(); set(n2.L * n2.R); break;
        case ':': n2 = lr(); if (!n2.R) return { out: out, err: 'Can\'t divide by 0 (the right neighbour is 0).' }; set(Math.floor(n2.L / n2.R)); break;
        case '%': n2 = lr(); if (!n2.R) return { out: out, err: 'Can\'t % by 0 (the right neighbour is 0).' }; set(((n2.L % n2.R) + n2.R) % n2.R); break;
        case '{': moveL(); break;
        case '}': moveR(); break;
        case '=': rev(); break;
        case '"': rev(); moveR(); rev(); break;
        case "'": rev(); moveL(); rev(); break;
        case '^': if (cur() > 0) moveR(); else moveL(); break;
        case '&': n2 = lr(); set(cur() > 0 ? n2.R : n2.L); break;
        case '_': case '|': case '/': case '\\': p.d = MIRROR[c][p.d]; break;
        case '<': p.d = p.d === E ? (cur() > 0 ? SE : NE) : (p.d + 3) % 6; break;
        case '>': p.d = p.d === W ? (cur() > 0 ? NW : SW) : (p.d + 3) % 6; break;
        case '$': skip = true; break;
        case '#': sw = ((cur() % 6) + 6) % 6; break;
        case '[': sw = (act + 5) % 6; break;
        case ']': sw = (act + 1) % 6; break;
        default: break;
      }
      step(p); if (skip) step(p);
      if (sw !== null) act = sw;
    }
  }
  G.Hexagony = { run: run, layout: function (c) { return pretty(layout(c)); } };
})();
