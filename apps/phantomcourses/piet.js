/* Piet for PhantomCourses / Nugget Learn. The program is a picture, written as a grid of colour letters:
   light rygcbm · normal RYGCBM · dark 123456 (red yellow green cyan blue magenta) · w white · k black. */
(function () {
  var W = typeof window !== 'undefined' ? window : self;
  var HUES = 'rygcbm';
  var RGB = { r: '#ffc0c0', y: '#ffffc0', g: '#c0ffc0', c: '#c0ffff', b: '#c0c0ff', m: '#ffc0ff',
    R: '#ff0000', Y: '#ffff00', G: '#00ff00', C: '#00ffff', B: '#0000ff', M: '#ff00ff',
    '1': '#c00000', '2': '#c0c000', '3': '#00c000', '4': '#00c0c0', '5': '#0000c0', '6': '#c000c0', w: '#ffffff', k: '#000000' };
  function info(ch) {
    var i = HUES.indexOf(ch); if (i >= 0) return { h: i, l: 0 };
    i = HUES.toUpperCase().indexOf(ch); if (i >= 0) return { h: i, l: 1 };
    i = '123456'.indexOf(ch); if (i >= 0) return { h: i, l: 2 };
    return null;
  }
  var CMD = [['', 'push', 'pop'], ['add', 'subtract', 'multiply'], ['divide', 'mod', 'not'], ['greater', 'pointer', 'switch'], ['duplicate', 'roll', 'in(number)'], ['in(char)', 'out(number)', 'out(char)']];
  function parse(code) {
    var lines = String(code).replace(/\r/g, '').split('\n').map(function (l) { return l.replace(/\s+/g, ''); }).filter(function (l) { return l.length; });
    if (!lines.length) throw new Error('The picture is empty.');
    var w = Math.max.apply(null, lines.map(function (l) { return l.length; }));
    var grid = lines.map(function (l) { var row = l.split(''); while (row.length < w) row.push('k'); return row; });
    grid.forEach(function (row, y) { row.forEach(function (c, x) { if (!RGB[c]) throw new Error('Row ' + (y + 1) + ', column ' + (x + 1) + ': "' + c + '" isn\'t a Piet colour. Use r y g c b m (light), R Y G C B M (normal), 1-6 (dark), w (white) or k (black).'); }); });
    return grid;
  }
  function exec(code, stdin) {
    var grid, out = '';
    try { grid = parse(code); } catch (e) { return { out: '', err: e.message, grid: null }; }
    var H = grid.length, Wd = grid[0].length, st = [], inp = String(stdin || ''), ip = 0, steps = 0;
    var dp = 0, cc = 0, x = 0, y = 0; // dp: 0 right 1 down 2 left 3 up; cc: 0 left 1 right
    var DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
    function col(xx, yy) { return xx < 0 || yy < 0 || xx >= Wd || yy >= H ? 'k' : grid[yy][xx]; }
    if (col(0, 0) === 'k') return { out: '', err: 'The top-left codel is black, so the program can\'t start.', grid: grid };
    function block(x0, y0) {
      var c = grid[y0][x0], seen = {}, q = [[x0, y0]], cells = []; seen[x0 + ',' + y0] = 1;
      while (q.length) { var p = q.pop(); cells.push(p); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { var nx = p[0] + d[0], ny = p[1] + d[1]; if (!seen[nx + ',' + ny] && col(nx, ny) === c) { seen[nx + ',' + ny] = 1; q.push([nx, ny]); } }); }
      return cells;
    }
    function exitCodel(cells) {
      var best = null, bv = -Infinity;
      cells.forEach(function (p) { var v = p[0] * DX[dp] + p[1] * DY[dp]; if (v > bv) bv = v; });
      var edge = cells.filter(function (p) { return p[0] * DX[dp] + p[1] * DY[dp] === bv; });
      var cd = (dp + (cc ? 1 : 3)) % 4, cv = -Infinity;
      edge.forEach(function (p) { var v = p[0] * DX[cd] + p[1] * DY[cd]; if (v > cv) { cv = v; best = p; } });
      return best;
    }
    function pop() { if (!st.length) throw 'empty'; return st.pop(); }
    while (true) {
      if (++steps > 200000) return { out: out, err: 'The program ran too long. Is it going round in circles?', grid: grid };
      var c0 = grid[y][x], cells = block(x, y), moved = false;
      for (var attempt = 0; attempt < 8; attempt++) {
        var e = exitCodel(cells), nx = e[0] + DX[dp], ny = e[1] + DY[dp], nc = col(nx, ny);
        if (nc !== 'k') {
          if (nc === 'w') {
            // slide through white
            var sx = nx, sy = ny, tries = 0, seenW = {};
            while (col(sx, sy) === 'w') {
              var tx = sx + DX[dp], ty = sy + DY[dp];
              if (col(tx, ty) === 'k') { cc = 1 - cc; dp = (dp + 1) % 4; if (++tries > 8 || seenW[sx + ',' + sy + ',' + dp]) return { out: out, err: null, grid: grid }; seenW[sx + ',' + sy + ',' + dp] = 1; continue; }
              sx = tx; sy = ty;
            }
            x = sx; y = sy; moved = true; break;
          }
          var a = info(c0), b = info(nc), dh = (b.h - a.h + 6) % 6, dl = (b.l - a.l + 3) % 3, cmd = CMD[dh][dl], n = cells.length;
          try {
            switch (cmd) {
              case 'push': st.push(n); break;
              case 'pop': pop(); break;
              case 'add': var q1 = pop(), q2 = pop(); st.push(q2 + q1); break;
              case 'subtract': q1 = pop(); q2 = pop(); st.push(q2 - q1); break;
              case 'multiply': q1 = pop(); q2 = pop(); st.push(q2 * q1); break;
              case 'divide': q1 = pop(); q2 = pop(); if (!q1) { st.push(q2, q1); break; } st.push(Math.floor(q2 / q1)); break;
              case 'mod': q1 = pop(); q2 = pop(); if (!q1) { st.push(q2, q1); break; } st.push(((q2 % q1) + q1) % q1); break;
              case 'not': st.push(pop() ? 0 : 1); break;
              case 'greater': q1 = pop(); q2 = pop(); st.push(q2 > q1 ? 1 : 0); break;
              case 'pointer': dp = (((dp + pop()) % 4) + 4) % 4; break;
              case 'switch': if (Math.abs(pop()) % 2) cc = 1 - cc; break;
              case 'duplicate': q1 = pop(); st.push(q1, q1); break;
              case 'roll': var rolls = pop(), depth = pop(); if (depth > 0 && depth <= st.length) { var part = st.splice(st.length - depth); rolls = ((rolls % depth) + depth) % depth; st.push.apply(st, part.slice(depth - rolls).concat(part.slice(0, depth - rolls))); } break;
              case 'in(number)': while (ip < inp.length && !/[-0-9]/.test(inp[ip])) ip++; var mm = /^-?\d+/.exec(inp.slice(ip)); if (mm) { ip += mm[0].length; st.push(+mm[0]); } break;
              case 'in(char)': if (ip < inp.length) st.push(inp.charCodeAt(ip++)); break;
              case 'out(number)': out += String(pop()); break;
              case 'out(char)': out += String.fromCharCode(pop()); break;
            }
          } catch (er) { if (er !== 'empty') throw er; }
          x = nx; y = ny; moved = true; break;
        }
        if (attempt % 2 === 0) cc = 1 - cc; else dp = (dp + 1) % 4;
      }
      if (!moved) return { out: out, err: null, grid: grid };
      if (out.length > 50000) return { out: out, err: 'That\'s a lot of output.', grid: grid };
    }
  }
  // Course helper: a straight-line program from commands, like [['push',8],['push',9],['multiply'],['out(char)']].
  function generate(ops) {
    var cur = { h: 0, l: 1 }, blocks = [];
    function name(c) { return [HUES, HUES.toUpperCase(), '123456'][c.l][c.h]; }
    function find(cmd) { for (var h = 0; h < 6; h++) for (var l = 0; l < 3; l++) if (CMD[h][l] === cmd) return [h, l]; }
    ops.forEach(function (op, i) {
      var size = op[0] === 'push' ? op[1] : 1;
      blocks.push({ c: name(cur), n: size });
      var d = find(op[0]); cur = { h: (cur.h + d[0]) % 6, l: (cur.l + d[1]) % 3 };
    });
    var d2 = find('push'), fin = name(cur);
    var row0 = '', row1 = '';
    blocks.forEach(function (b) { row0 += Array(b.n + 1).join(b.c); row1 += Array(b.n + 1).join('k'); });
    row0 += fin + 'k'; row1 = row1.slice(0, -1) + fin + fin + 'k';
    return row0 + '\n' + row1;
  }
  function compare(sol) {
    var me = exec(W.__pietCode, W.__pietIn), ans = exec(sol, W.__pietIn);
    if (me.err) return 'Fix the error first: ' + me.err;
    if (me.out !== ans.out) return 'The program printed "' + me.out + '", but it should print "' + ans.out + '".';
    return true;
  }
  function start(code, stdin) {
    W.__pietCode = code; W.__pietIn = stdin;
    document.body.style.cssText = 'margin:0;background:#111;color:#eee;font:14px/1.4 system-ui,sans-serif';
    var r = exec(code, stdin), wrap = document.createElement('div'), pre = document.createElement('pre');
    wrap.style.cssText = 'padding:10px;overflow:auto';
    if (r.grid) {
      var cv = document.createElement('canvas'), Hh = r.grid.length, Ww = r.grid[0].length, s = Math.max(4, Math.min(28, Math.floor(((window.innerWidth || 360) - 20) / Ww)));
      cv.width = Ww * s; cv.height = Hh * s;
      var ctx = cv.getContext('2d');
      r.grid.forEach(function (row, y) { row.forEach(function (c, x) { ctx.fillStyle = RGB[c]; ctx.fillRect(x * s, y * s, s, s); }); });
      ctx.strokeStyle = 'rgba(128,128,128,.35)';
      for (var gx = 0; gx <= Ww; gx++) { ctx.beginPath(); ctx.moveTo(gx * s, 0); ctx.lineTo(gx * s, Hh * s); ctx.stroke(); }
      for (var gy = 0; gy <= Hh; gy++) { ctx.beginPath(); ctx.moveTo(0, gy * s); ctx.lineTo(Ww * s, gy * s); ctx.stroke(); }
      cv.style.cssText = 'image-rendering:pixelated;border:1px solid #444;border-radius:4px;max-width:none';
      wrap.append(cv);
    }
    pre.style.cssText = 'margin:8px 10px;white-space:pre-wrap;font:14px monospace;color:#9effa8';
    pre.textContent = r.out;
    document.body.append(wrap, pre);
    if (r.err) { W.__err = r.err; var e = document.createElement('pre'); e.style.cssText = 'margin:8px 10px;padding:8px 10px;background:#2a0d0f;color:#ffb3b8;border-radius:10px;white-space:pre-wrap;font:12px monospace'; e.textContent = '⚠ ' + r.err; document.body.append(e); }
  }
  W.__compare = compare;
  W.Piet = { start: start, run: exec, generate: generate };
})();
