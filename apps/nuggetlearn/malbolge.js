/* Malbolge (1998), the language designed to be as hard as possible.
   Runs real Malbolge, and also "normalized" Malbolge (a program written only with the letters j i * p < / v o,
   which is turned into real Malbolge first). Memory: 59049 ten-trit words; registers a, c, d.
   Note: when an instruction writes to the cell it is running from, the value may not be a printable character;
   real interpreters do something undefined there, this one simply leaves that cell as it is.
   Malbolge.run(code, stdin) -> { out, err }    Malbolge.normalize / Malbolge.denormalize help in the lessons. */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var XLAT1 = '+b(29e*j1VMEKLyC})8&m#~W>qxdRp0wkrUo[D7,XTcA"lI.v%{gJh4G\\-=O@5`_3i<?Z\';FNQuY]szf$!BS/|t:Pn6^Ha';
  var XLAT2 = '5z]&gqtyfr$(we4{WP)H-Zn,[%\\3dL+Q;>U!pJS72FhOA1CB6v^=I_0/8|jsb9m<.TVac`uY*MK\'X~xDl}REokN:#?G"i@';
  var MEM = 59049, P9 = [1, 9, 81, 729, 6561];
  var T = [[1, 0, 0], [1, 0, 2], [2, 2, 1]];
  // crazy operation, trit by trit: result = T[y][x]
  function crz(x, y) { var r = 0, p = 1; for (var k = 0; k < 10; k++) { r += T[y % 3][x % 3] * p; x = Math.floor(x / 3); y = Math.floor(y / 3); p *= 3; } return r; }
  function rotr(v) { return Math.floor(v / 3) + (v % 3) * 19683; }
  function normalize(raw) { var out = '', i = 0; for (var k = 0; k < raw.length; k++) { var ch = raw[k]; if (/\s/.test(ch)) continue; out += XLAT1[(ch.charCodeAt(0) - 33 + i) % 94]; i++; } return out; }
  function denormalize(norm) { var out = '', i = 0; for (var k = 0; k < norm.length; k++) { var ch = norm[k]; if (/\s/.test(ch)) continue; var idx = XLAT1.indexOf(ch); var c = ((idx - i) % 94 + 94) % 94 + 33; out += String.fromCharCode(c); i++; } return out; }
  function run(code, stdin, opts) {
    var src = code.replace(/\s+/g, '');
    if (!src.length) return { out: '', err: 'The program is empty (Malbolge needs at least one instruction).' };
    var normalized = /^[ji*p<\/vo]+$/.test(src);
    if (normalized) {
      // only "ji*p</vo": could be normalized code (very likely) — check if it's also valid raw code
      var rawValid = true;
      for (var q = 0; q < src.length; q++) if ('ji*p</vo'.indexOf(XLAT1[(src.charCodeAt(q) - 33 + q) % 94]) < 0) { rawValid = false; break; }
      if (!rawValid) src = denormalize(src);
    }
    var mem = new Array(MEM), i;
    for (i = 0; i < src.length; i++) {
      var x = src.charCodeAt(i);
      if (x < 33 || x > 126) return { out: '', err: 'Invalid character in the program at position ' + i + ' (only printable characters ! to ~ are allowed).' };
      if ('ji*p</vo'.indexOf(XLAT1[(x - 33 + i) % 94]) < 0) return { out: '', err: 'Invalid character \'' + src[i] + '\' at position ' + i + ': in Malbolge every character must turn into one of the 8 instructions (j i * p < / v o) at its position. Tip: you can write normalized Malbolge using only those 8 letters.' };
      mem[i] = x;
    }
    if (src.length === 1) mem[1] = crz(mem[0], 0), i = 2;
    for (; i < MEM; i++) mem[i] = crz(mem[i - 1], mem[i - 2]);
    var a = 0, c = 0, d = 0, out = '', inPos = 0, steps = 0, input = stdin || '';
    var max = (opts && opts.maxSteps) || 5e6;
    for (;;) {
      if (++steps > max) return { out: out, err: 'Your program ran for too long (it never reached v, the stop instruction).' };
      var m = mem[c];
      if (m < 33 || m > 126) return { out: out, err: 'The machine tried to run a cell that isn\'t a valid instruction (at address ' + c + '), so it stopped. In real Malbolge this would hang.' };
      var ins = XLAT1[(m - 33 + c) % 94];
      switch (ins) {
        case 'j': d = mem[d]; break;
        case 'i': c = mem[d]; break;
        case '*': a = mem[d] = rotr(mem[d]); break;
        case 'p': a = mem[d] = crz(a, mem[d]); break;
        case '<': out += String.fromCharCode(a % 256); if (out.length > 100000) return { out: out, err: 'Too much output.' }; break;
        case '/': a = inPos < input.length ? input.charCodeAt(inPos++) : 59048; break;
        case 'v': return { out: out, err: '' };
      }
      if (mem[c] >= 33 && mem[c] <= 126) mem[c] = XLAT2.charCodeAt(mem[c] - 33);
      c = c === MEM - 1 ? 0 : c + 1;
      d = d === MEM - 1 ? 0 : d + 1;
    }
  }
  // Builds a (normalized) program that prints text, by searching straight-line code where d == c.
  function generate(text) {
    var prog = '', a = 0, pos = 0;
    function raw(ins, p) { return ((XLAT1.indexOf(ins) - p) % 94 + 94) % 94 + 33; }
    for (var t = 0; t < text.length; t++) {
      var target = text.charCodeAt(t);
      // breadth-first search over (steps, a)
      var frontier = [{ a: a, path: '' }], seen = Object.create(null), found = null;
      for (var depth = 0; depth < 400 && !found; depth++) {
        var nextF = [], p = pos + depth;
        for (var k = 0; k < frontier.length && !found; k++) {
          var st = frontier[k];
          if (st.a % 256 === target) { found = st; break; }
          var opts2 = [['o', st.a], ['*', rotr(raw('*', p))], ['p', crz(st.a, raw('p', p))]];
          for (var q = 0; q < opts2.length; q++) {
            var key = (depth + 1) + ':' + opts2[q][1];
            if (seen[key]) continue; seen[key] = 1;
            nextF.push({ a: opts2[q][1], path: st.path + opts2[q][0] });
          }
        }
        if (!found) frontier = nextF;
        if (frontier.length > 200000) frontier = frontier.slice(0, 200000);
      }
      if (!found) throw new Error('could not build ' + text[t]);
      prog += found.path + '<';
      pos += found.path.length + 1;
      a = found.a;
    }
    return prog + 'v';
  }
  G.Malbolge = { run: run, normalize: normalize, denormalize: denormalize, generate: generate, crz: crz, rotr: rotr };
})();
