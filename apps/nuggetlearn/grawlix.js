/* Grawlix — a symbols-only stack language made for PhantomCourses / Nugget Learn.
   No letters, no digits: only symbols. Numbers are made from | (a run of N bars pushes N). */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  var MAX_STEPS = 2000000;

  function run(code, stdin) {
    var toks = [], line = 1, col = 1, i = 0, n = code.length;
    while (i < n) {
      var c = code[i];
      if (c === '\n') { line++; col = 1; i++; continue; }
      if (/\s/.test(c)) { i++; col++; continue; }
      if (/[A-Za-z]/.test(c)) return { out: '', err: 'line ' + line + ': Grawlix is symbols only! You wrote the letter \'' + c + '\'.' };
      if (/[0-9]/.test(c)) return { out: '', err: 'line ' + line + ': no digits allowed! Make numbers with bars instead: ||| is 3.' };
      if (c === '|') { var s = i; while (i < n && code[i] === '|') i++; toks.push({ t: '|', v: i - s, line: line }); col += i - s; continue; }
      if ('+-*/%:\\_$=<>![]{}.,;?~^@'.indexOf(c) < 0) return { out: '', err: 'line ' + line + ': \'' + c + '\' isn\'t a Grawlix symbol.' };
      toks.push({ t: c, line: line }); i++; col++;
    }
    var jump = {}, st = [];
    for (var k = 0; k < toks.length; k++) {
      var t = toks[k].t;
      if (t === '[' || t === '{') st.push(k);
      else if (t === ']' || t === '}') {
        var o = st.pop();
        if (o === undefined) return { out: '', err: 'line ' + toks[k].line + ': \'' + t + '\' has no \'' + (t === ']' ? '[' : '{') + '\' before it.' };
        if ((toks[o].t === '[') !== (t === ']')) return { out: '', err: 'line ' + toks[k].line + ': \'' + toks[o].t + '\' is closed with \'' + t + '\'.' };
        jump[o] = k; jump[k] = o;
      }
    }
    if (st.length) return { out: '', err: 'line ' + toks[st[st.length - 1]].line + ': \'' + toks[st[st.length - 1]].t + '\' is never closed.' };

    var stack = [], out = '', box = 0, pc = 0, steps = 0;
    var nums = String(stdin || '').split(/\s+/).filter(Boolean).map(Number), ni = 0;
    var chars = String(stdin || ''), ci = 0;
    function fail(msg) { return { out: out, err: 'line ' + toks[pc].line + ': ' + msg }; }
    while (pc < toks.length) {
      if (++steps > MAX_STEPS) return { out: out, err: 'Too many steps. Does a [ ] loop ever reach 0?' };
      var tk = toks[pc], a, b;
      if ('+-*/%\\$=<>'.indexOf(tk.t) >= 0 && stack.length < 2) return fail('\'' + tk.t + '\' needs 2 numbers on the stack, but there ' + (stack.length === 1 ? 'is only 1' : 'are none') + '.');
      if ('.,:_!^{'.indexOf(tk.t) >= 0 && !stack.length) return fail('\'' + tk.t + '\' needs a number on the stack, but the stack is empty.');
      switch (tk.t) {
        case '|': stack.push(tk.v); break;
        case '+': b = stack.pop(); a = stack.pop(); stack.push(a + b); break;
        case '-': b = stack.pop(); a = stack.pop(); stack.push(a - b); break;
        case '*': b = stack.pop(); a = stack.pop(); stack.push(a * b); break;
        case '/': b = stack.pop(); a = stack.pop(); if (b === 0) return fail('can\'t divide by 0.'); stack.push(Math.floor(a / b)); break;
        case '%': b = stack.pop(); a = stack.pop(); if (b === 0) return fail('can\'t % by 0.'); stack.push(((a % b) + b) % b); break;
        case ':': stack.push(stack[stack.length - 1]); break;
        case '\\': b = stack.pop(); a = stack.pop(); stack.push(b, a); break;
        case '_': stack.pop(); break;
        case '$': stack.push(stack[stack.length - 2]); break;
        case '=': b = stack.pop(); a = stack.pop(); stack.push(a === b ? 1 : 0); break;
        case '<': b = stack.pop(); a = stack.pop(); stack.push(a < b ? 1 : 0); break;
        case '>': b = stack.pop(); a = stack.pop(); stack.push(a > b ? 1 : 0); break;
        case '!': stack.push(stack.pop() ? 0 : 1); break;
        case '.': out += String(stack.pop()); break;
        case ',': a = stack.pop(); if (a < 0 || a > 0x10FFFF) return fail(a + ' isn\'t a character code.'); out += String.fromCodePoint(a); break;
        case ';': out += '\n'; break;
        case '?': stack.push(ni < nums.length && !isNaN(nums[ni]) ? nums[ni++] : 0); break;
        case '~': stack.push(ci < chars.length ? chars.codePointAt(ci++) : 0); break;
        case '^': box = stack.pop(); break;
        case '@': stack.push(box); break;
        case '[': if (!stack.length || stack[stack.length - 1] === 0) pc = jump[pc]; break;
        case ']': if (stack.length && stack[stack.length - 1] !== 0) pc = jump[pc]; break;
        case '{': if (!stack.pop()) pc = jump[pc]; break;
        case '}': break;
      }
      if (out.length > 100000) return { out: out, err: 'That\'s a lot of output. Is a loop stuck?' };
      pc++;
    }
    return { out: out, err: null };
  }

  G.Grawlix = { run: run };
})();
