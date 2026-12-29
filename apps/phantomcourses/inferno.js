/* Inferno — an esoteric language made for PhantomCourses / Nugget Learn.
   The only code character is the comma. Commas are grouped into "bursts" (separated by spaces or new lines).
   Each burst is one instruction, but WHICH instruction it is changes all the time:
       op = (commas + step + acc) mod 10
   step = how many instructions have run so far (starts at 0), acc = the accumulator (0-255).
   A burst of exactly 4 commas is forbidden. If the program never reaches ☠ (halt), all its output burns. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  var OPS = [
    ['⬆', 'add 1'], ['⬇', 'take 1'], ['✖', 'double'], ['🔥', 'print'], ['↔', 'swap with memory'],
    ['→', 'next memory cell'], ['↩', 'jump to start if acc is not 0'], ['☠', 'halt'], ['⊕', 'xor 85'], ['👁', 'read a character']
  ];
  var MAX_STEPS = 200000;

  function parse(code) {
    var bursts = [], line = 1, i = 0, n = code.length;
    while (i < n) {
      var c = code[i];
      if (c === '\n') { line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c !== ',') {
        throw new Error('line ' + line + ': the Inferno only accepts commas, but you wrote \'' + c + '\'. (Spaces and new lines can only separate bursts.)');
      }
      var start = i, l0 = line;
      while (i < n && code[i] === ',') i++;
      var len = i - start;
      if (len === 4) throw new Error('line ' + l0 + ': burst #' + (bursts.length + 1) + ' has exactly 4 commas. The Inferno forbids 4. (Use 14 instead, it means the same thing.)');
      bursts.push({ n: len, line: l0 });
    }
    return bursts;
  }

  function run(code, stdin) {
    var bursts;
    try { bursts = parse(code); } catch (e) { return { out: '', err: e.message }; }
    if (!bursts.length) return { out: '', err: 'The program is empty. Even in the Inferno you need at least one comma.' };
    var acc = 0, step = 0, pc = 0, ptr = 0, mem = [0, 0, 0, 0, 0, 0, 0], out = '', inp = String(stdin || ''), ip = 0;
    var trace = [];
    function log(b, op, before) {
      trace.push('step ' + step + ': burst #' + (pc + 1) + ' (' + b.n + ' comma' + (b.n === 1 ? '' : 's') + ', acc was ' + before + ') → ' + OPS[op][0] + ' ' + OPS[op][1] + ' → acc ' + acc);
      if (trace.length > 8) trace.shift();
    }
    while (true) {
      if (pc >= bursts.length) {
        return { out: '', err: '🔥 Your program ran off the end without reaching ☠ (halt), so all its output burned.\nLast steps:\n' + trace.join('\n') };
      }
      if (step >= MAX_STEPS) return { out: '', err: '🔥 Trapped in the Inferno forever (more than ' + MAX_STEPS + ' steps). All output burned.\nLast steps:\n' + trace.join('\n') };
      var b = bursts[pc], op = (b.n + step + acc) % 10, before = acc, next = pc + 1;
      switch (op) {
        case 0: acc = (acc + 1) & 255; break;
        case 1: acc = (acc + 255) & 255; break;
        case 2: acc = (acc * 2) & 255; break;
        case 3: out += String.fromCharCode(acc); acc = (acc * 7 + 3) & 255; break;
        case 4: var t = mem[ptr]; mem[ptr] = acc; acc = t; break;
        case 5: ptr = (ptr + 1) % 7; break;
        case 6: if (acc !== 0) next = 0; break;
        case 7: log(b, op, before); return { out: out, err: null };
        case 8: acc ^= 85; break;
        case 9: acc = ip < inp.length ? inp.charCodeAt(ip++) & 255 : 0; break;
      }
      log(b, op, before);
      step++; pc = next;
    }
  }

  // Makes a straight-line program that prints text (used to make the course examples).
  function generate(text) {
    var moves = [[0, function (a) { return (a + 1) & 255; }], [1, function (a) { return (a + 255) & 255; }],
      [2, function (a) { return (a * 2) & 255; }], [8, function (a) { return a ^ 85; }]];
    function path(from, to) {
      var prev = {}; prev[from] = null; var q = [from];
      while (q.length) { var a = q.shift(); if (a === to) break; moves.forEach(function (m) { var b = m[1](a); if (!(b in prev)) { prev[b] = [a, m[0]]; q.push(b); } }); }
      var ops = []; for (var x = to; prev[x]; x = prev[x][0]) ops.unshift(prev[x][1]);
      return ops;
    }
    var acc = 0, step = 0, bursts = [];
    function emit(op) {
      var n = ((op - step - acc) % 10 + 10) % 10; if (n === 0) n = 10; if (n === 4) n = 14;
      bursts.push(','.repeat(n));
      if (op === 0) acc = (acc + 1) & 255; else if (op === 1) acc = (acc + 255) & 255; else if (op === 2) acc = (acc * 2) & 255;
      else if (op === 8) acc ^= 85; else if (op === 3) acc = (acc * 7 + 3) & 255;
      step++;
    }
    for (var i = 0; i < text.length; i++) { path(acc, text.charCodeAt(i) & 255).forEach(emit); emit(3); }
    emit(7);
    var lines = []; for (var j = 0; j < bursts.length; j += 6) lines.push(bursts.slice(j, j + 6).join(' '));
    return lines.join('\n');
  }

  G.Inferno = { run: run, generate: generate, OPS: OPS };
})();
