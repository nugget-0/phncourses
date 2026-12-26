/* Whitespace: a joke language (2003) where only Space, Tab and Enter (line feed) count. Everything else is a comment.
   WS.run(code, stdin, timeLimitMs) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function WSErr(msg) { this.message = msg; }
  var NAMES = { push: 'push', dup: 'duplicate', copy: 'copy', swap: 'swap', drop: 'discard', slide: 'slide', add: 'add', sub: 'subtract', mul: 'multiply',
    div: 'divide', mod: 'modulo', store: 'store', load: 'retrieve', mark: 'mark label', call: 'call', jump: 'jump', jz: 'jump if zero', jn: 'jump if negative',
    ret: 'return', end: 'end', outc: 'print character', outn: 'print number', readc: 'read character', readn: 'read number' };
  // Every instruction, written with S = Space, T = Tab, L = Line feed (Enter).
  var CMDS = [
    ['SS', 'push', 'num'], ['SLS', 'dup'], ['STS', 'copy', 'num'], ['SLT', 'swap'], ['SLL', 'drop'], ['STL', 'slide', 'num'],
    ['TSSS', 'add'], ['TSST', 'sub'], ['TSSL', 'mul'], ['TSTS', 'div'], ['TSTT', 'mod'],
    ['TTS', 'store'], ['TTT', 'load'],
    ['LSS', 'mark', 'label'], ['LST', 'call', 'label'], ['LSL', 'jump', 'label'], ['LTS', 'jz', 'label'], ['LTT', 'jn', 'label'], ['LTL', 'ret'], ['LLL', 'end'],
    ['TLSS', 'outc'], ['TLST', 'outn'], ['TLTS', 'readc'], ['TLTT', 'readn']
  ];
  var show = function (s) { return s.split('').join(' '); };

  function parse(code) {
    var src = [];
    for (var i = 0; i < code.length; i++) {
      var c = code[i];
      if (c === ' ') src.push('S'); else if (c === '\t') src.push('T'); else if (c === '\n') src.push('L');
    }
    var p = 0, prog = [], labels = {};
    function num(n) {
      if (p >= src.length) throw new WSErr('Instruction ' + n + ': the code ends before the number.');
      var sign = src[p++];
      if (sign === 'L') throw new WSErr('Instruction ' + n + ': a number has to start with its sign: S (Space) for +, or T (Tab) for −.');
      var bits = '';
      while (p < src.length && src[p] !== 'L') bits += src[p++] === 'T' ? '1' : '0';
      if (p >= src.length) throw new WSErr('Instruction ' + n + ': a number has to end with L (Enter).');
      p++;
      var v = bits ? parseInt(bits, 2) : 0;
      return sign === 'T' ? -v : v;
    }
    function label(n) {
      var b = '';
      while (p < src.length && src[p] !== 'L') b += src[p++];
      if (p >= src.length) throw new WSErr('Instruction ' + n + ': a label has to end with L (Enter).');
      p++;
      return b;
    }
    while (p < src.length) {
      var found = null;
      for (var k = 0; k < CMDS.length; k++) {
        var key = CMDS[k][0];
        if (src.slice(p, p + key.length).join('') === key) { found = CMDS[k]; break; }
      }
      var n = prog.length + 1;
      if (!found) {
        var rest = src.slice(p, p + 4).join('');
        throw new WSErr('Instruction ' + n + ': "' + show(rest) + '" isn\'t a Whitespace instruction' + (rest.length < 3 ? ' (the code ends too early)' : '') + '.');
      }
      p += found[0].length;
      var ins = { op: found[1], n: n };
      if (found[2] === 'num') ins.arg = num(n);
      if (found[2] === 'label') ins.arg = label(n);
      if (ins.op === 'mark') {
        if (labels[ins.arg] !== undefined) throw new WSErr('Instruction ' + n + ': the label "' + show(ins.arg || '(empty)') + '" is marked twice.');
        labels[ins.arg] = prog.length;
      }
      prog.push(ins);
    }
    return { prog: prog, labels: labels };
  }

  function run(code, stdin, limit) {
    limit = limit || 6000;
    var out = '';
    try {
      code = String(code || '');
      // In the app, Whitespace can be written with the letters S, T and L: they become real Space, Tab and Enter here.
      if (/[STL]/.test(code)) code = code.replace(/[ \t\n\r]/g, '').replace(/[STL]/g, function (ch) { return ch === 'S' ? ' ' : ch === 'T' ? '\t' : '\n'; });
      var P = parse(code), prog = P.prog, labels = P.labels;
      var stack = [], heap = {}, calls = [], ip = 0, steps = 0, t0 = Date.now();
      var input = String(stdin || '').replace(/\r/g, ''), ipos = 0;
      var fail = function (ins, msg) { throw new WSErr('Instruction ' + ins.n + ' (' + NAMES[ins.op] + '): ' + msg); };
      var pop = function (ins) { if (!stack.length) fail(ins, 'the stack is empty, so there\'s nothing to use. Push a number first.'); return stack.pop(); };
      var target = function (ins) { var t = labels[ins.arg]; if (t === undefined) fail(ins, 'there\'s no label "' + show(ins.arg || '(empty)') + '". Mark it first with L S S.'); return t; };
      if (!prog.length) return { out: '', err: 'There\'s no code yet. Whitespace only reads Spaces, Tabs and Enters.' };
      while (ip < prog.length) {
        var ins = prog[ip++], a, b, addr;
        if (++steps % 1000 === 0 && Date.now() - t0 > limit) throw new WSErr('Time limit: your program ran for too long. A loop probably never ends.');
        switch (ins.op) {
          case 'push': stack.push(ins.arg); break;
          case 'dup': a = pop(ins); stack.push(a, a); break;
          case 'copy':
            if (ins.arg < 0 || ins.arg >= stack.length) fail(ins, 'there aren\'t enough values on the stack to copy number ' + ins.arg + '.');
            stack.push(stack[stack.length - 1 - ins.arg]); break;
          case 'swap': b = pop(ins); a = pop(ins); stack.push(b, a); break;
          case 'drop': pop(ins); break;
          case 'slide': a = pop(ins); for (var s = 0; s < ins.arg; s++) pop(ins); stack.push(a); break;
          case 'add': b = pop(ins); a = pop(ins); stack.push(a + b); break;
          case 'sub': b = pop(ins); a = pop(ins); stack.push(a - b); break;
          case 'mul': b = pop(ins); a = pop(ins); stack.push(a * b); break;
          case 'div': b = pop(ins); a = pop(ins); if (b === 0) fail(ins, 'you can\'t divide by zero.'); stack.push(Math.floor(a / b)); break;
          case 'mod': b = pop(ins); a = pop(ins); if (b === 0) fail(ins, 'you can\'t use modulo with zero.'); stack.push(((a % b) + b) % b); break;
          case 'store': b = pop(ins); addr = pop(ins); heap[addr] = b; break;
          case 'load': addr = pop(ins); stack.push(heap[addr] || 0); break;
          case 'mark': break;
          case 'call': calls.push(ip); if (calls.length > 10000) fail(ins, 'too many calls inside calls. Something calls itself forever.'); ip = target(ins); break;
          case 'jump': ip = target(ins); break;
          case 'jz': if (pop(ins) === 0) ip = target(ins); break;
          case 'jn': if (pop(ins) < 0) ip = target(ins); break;
          case 'ret': if (!calls.length) fail(ins, 'there\'s nothing to return to. Use call (L S T) to go into a subroutine first.'); ip = calls.pop(); break;
          case 'end': return { out: out, err: '' };
          case 'outc': out += String.fromCharCode(pop(ins)); break;
          case 'outn': out += String(pop(ins)); break;
          case 'readc': addr = pop(ins); heap[addr] = ipos < input.length ? input.charCodeAt(ipos++) : -1; break;
          case 'readn':
            addr = pop(ins);
            var nl = input.indexOf('\n', ipos), line = input.slice(ipos, nl < 0 ? input.length : nl);
            if (ipos >= input.length) fail(ins, 'there\'s no more input to read. Add a line to the Input box.');
            ipos = nl < 0 ? input.length : nl + 1;
            var v = parseInt(line.trim(), 10);
            if (isNaN(v)) fail(ins, 'the input line "' + line + '" isn\'t a number.');
            heap[addr] = v; break;
        }
        if (out.length > 100000) throw new WSErr('Too much output! A loop is probably running forever.');
      }
      throw new WSErr('The program ran off the end. Every Whitespace program must finish with end: L L L (three Enters).');
    } catch (e) {
      return { out: out, err: e instanceof WSErr ? e.message : 'Error: ' + (e && e.message || e) };
    }
  }
  G.WS = { run: run };
})();
