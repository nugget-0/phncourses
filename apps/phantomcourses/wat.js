/* WebAssembly text format (.wat) interpreter for PhantomCourses / Nugget Learn.
   Imports it provides: (import "console" "log" (func (param i32))) prints a number and a new line,
   "console" "char" prints a character, "console" "write" (param i32 i32) prints bytes from memory,
   "console" "read" (result i32) reads a number from the Input. The exported "main" (or the start function) runs. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function WErr(m) { var e = new Error(m); e.w = 1; return e; }
  function parseS(src) {
    var i = 0, n = src.length, line = 1;
    function skip() { while (i < n) { var c = src[i]; if (c === '\n') { line++; i++; } else if (/\s/.test(c)) i++; else if (src.startsWith(';;', i)) { while (i < n && src[i] !== '\n') i++; } else if (src.startsWith('(;', i)) { var e = src.indexOf(';)', i); i = e < 0 ? n : e + 2; } else break; } }
    function item() {
      skip();
      if (i >= n) throw WErr('The code ended early: a "(" is never closed.');
      if (src[i] === '(') { var l = line; i++; var list = []; list.line = l; while (true) { skip(); if (i >= n) throw WErr('line ' + l + ': a "(" is never closed.'); if (src[i] === ')') { i++; return list; } list.push(item()); } }
      if (src[i] === ')') throw WErr('line ' + line + ': there\'s an extra ")".');
      if (src[i] === '"') { var s = '', j = i + 1; while (j < n && src[j] !== '"') { if (src[j] === '\\') { var nx = src[j + 1]; if (nx === 'n') { s += '\n'; j += 2; } else if (nx === 't') { s += '\t'; j += 2; } else if (/[0-9a-fA-F]/.test(nx)) { s += String.fromCharCode(parseInt(src.substr(j + 1, 2), 16)); j += 3; } else { s += nx; j += 2; } } else s += src[j++]; } i = j + 1; return { str: s }; }
      var m = /^[^\s()";]+/.exec(src.slice(i)); i += m[0].length; return m[0];
    }
    var top = []; skip(); while (i < n) { top.push(item()); skip(); }
    return top;
  }
  var I32 = function (x) { return x | 0; };
  function run(code, stdin) {
    var out = '', steps = 0, inp = String(stdin || '').split(/\s+/).filter(Boolean), ii = 0;
    var tree;
    try { tree = parseS(String(code)); } catch (e) { return { out: '', err: e.message }; }
    var mod = tree.length === 1 && Array.isArray(tree[0]) && tree[0][0] === 'module' ? tree[0].slice(1) : tree;
    var funcs = [], fnames = {}, globals = [], gnames = {}, mem = new Uint8Array(65536), exportsF = {}, startF = null, types = {};
    function say(s) { out += s; if (out.length > 100000) throw WErr('That\'s a lot of output. Is a loop stuck?'); }
    var HOST = {
      'console.log': function (a) { say(String(a[0]) + '\n'); }, 'console.char': function (a) { say(String.fromCharCode(a[0])); },
      'console.write': function (a) { var s = ''; for (var k = 0; k < a[1]; k++) s += String.fromCharCode(mem[a[0] + k]); say(s); },
      'console.read': function () { var v = inp[ii++]; return v != null ? parseInt(v, 10) | 0 : 0; }
    };
    try {
      mod.forEach(function (f) {
        if (!Array.isArray(f)) throw WErr('Expected (func ...), (import ...) and so on inside the module, but found "' + f + '".');
        if (f[0] === 'type') return;
        if (f[0] === 'import') {
          var key = f[1].str + '.' + f[2].str, d = f[3]; if (!HOST[key]) throw WErr('line ' + f.line + ': there\'s no import "' + f[1].str + '" "' + f[2].str + '". You can use console.log, console.char, console.write and console.read.');
          var fn = { host: HOST[key], name: typeof d[1] === 'string' && d[1][0] === '$' ? d[1] : null, params: [], result: [] };
          d.forEach(function (x) { if (Array.isArray(x) && x[0] === 'param') fn.params.push.apply(fn.params, x.slice(1).filter(function (t) { return typeof t === 'string' && t[0] !== '$'; })); if (Array.isArray(x) && x[0] === 'result') fn.result = x.slice(1); });
          if (fn.name) fnames[fn.name] = funcs.length; funcs.push(fn); return;
        }
        if (f[0] === 'memory') { if (Array.isArray(f[1]) && f[1][0] === 'export') { } return; }
        if (f[0] === 'data') { var off = 0, k = 1; if (typeof f[1] === 'string' && f[1][0] === '$') k = 2; if (Array.isArray(f[k])) { off = +f[k][1]; k++; } var s = ''; for (; k < f.length; k++) if (f[k].str != null) s += f[k].str; for (var q = 0; q < s.length; q++) mem[off + q] = s.charCodeAt(q) & 255; return; }
        if (f[0] === 'global') {
          var gname = typeof f[1] === 'string' && f[1][0] === '$' ? f[1] : null, idx = gname ? 2 : 1, ty = f[idx], mut = Array.isArray(ty) && ty[0] === 'mut', init = f[idx + 1];
          if (gname) gnames[gname] = globals.length; globals.push({ v: init ? constVal(init) : 0, mut: mut }); return;
        }
        if (f[0] === 'export') { if (Array.isArray(f[2]) && f[2][0] === 'func') exportsF[f[1].str] = f[2][1]; return; }
        if (f[0] === 'start') { startF = f[1]; return; }
        if (f[0] === 'func') {
          var fn2 = { name: null, params: [], pnames: {}, result: [], locals: [], body: [], line: f.line }, j = 1;
          if (typeof f[1] === 'string' && f[1][0] === '$') { fn2.name = f[1]; j = 2; }
          for (; j < f.length; j++) {
            var x = f[j];
            if (Array.isArray(x) && x[0] === 'export') { exportsF[x[1].str] = funcs.length; continue; }
            if (Array.isArray(x) && x[0] === 'param') { if (typeof x[1] === 'string' && x[1][0] === '$') { fn2.pnames[x[1]] = fn2.params.length; fn2.params.push(x[2]); } else x.slice(1).forEach(function (t) { fn2.params.push(t); }); continue; }
            if (Array.isArray(x) && x[0] === 'result') { fn2.result = x.slice(1); continue; }
            if (Array.isArray(x) && x[0] === 'local') { if (typeof x[1] === 'string' && x[1][0] === '$') { fn2.pnames[x[1]] = fn2.params.length + fn2.locals.length; fn2.locals.push(x[2]); } else x.slice(1).forEach(function (t) { fn2.locals.push(t); }); continue; }
            fn2.body = f.slice(j); break;
          }
          if (fn2.name) fnames[fn2.name] = funcs.length; funcs.push(fn2); return;
        }
        throw WErr('line ' + f.line + ': "' + f[0] + '" isn\'t something that goes in a module.');
      });
    } catch (e) { if (e.w) return { out: '', err: e.message }; throw e; }
    function constVal(x) { if (!Array.isArray(x)) throw WErr('Expected a constant like (i32.const 0).'); return num(x[0], x[1]); }
    function num(op, s) { var v = /^f/.test(op) ? parseFloat(s) : (/^-?0x/i.test(s) ? parseInt(s, 16) : parseInt(String(s).replace(/_/g, ''), 10)); if (isNaN(v)) throw WErr('"' + s + '" isn\'t a number.'); return /^i32/.test(op) ? v | 0 : v; }
    function fnIndex(ref) { if (typeof ref === 'string' && ref[0] === '$') { if (fnames[ref] == null) throw WErr('There\'s no function called ' + ref + '.'); return fnames[ref]; } return +ref; }
    // turn a body (flat and/or folded) into a list of instructions {op, imm, body, else, label}
    function compile(items) {
      var outI = [], k = 0;
      function imm(op) {
        if (/^(i32|i64|f32|f64)\.const$/.test(op)) return [items[k++]];
        if (/^(local|global)\.(get|set|tee)$|^call$|^br$|^br_if$/.test(op)) return [items[k++]];
        if (/\.(load|store)/.test(op)) { var r = []; while (typeof items[k] === 'string' && /^(offset|align)=/.test(items[k])) r.push(items[k++]); return r; }
        return [];
      }
      while (k < items.length) {
        var it = items[k++];
        if (Array.isArray(it)) { outI.push.apply(outI, folded(it)); continue; }
        if (it.str != null) throw WErr('Didn\'t expect a string "' + it.str + '" here.');
        if (it === 'block' || it === 'loop' || it === 'if') {
          var label = null; if (typeof items[k] === 'string' && items[k][0] === '$') label = items[k++];
          while (Array.isArray(items[k]) && (items[k][0] === 'result' || items[k][0] === 'param')) k++;
          var depth = 1, start = k, elseAt = -1;
          while (k < items.length) { var t = items[k]; if (t === 'block' || t === 'loop' || t === 'if') depth++; else if (t === 'end') { depth--; if (!depth) break; } else if (t === 'else' && depth === 1 && it === 'if') elseAt = k; k++; }
          if (k >= items.length) throw WErr('A "' + it + '" is missing its "end".');
          var body = compile(items.slice(start, elseAt >= 0 ? elseAt : k)), els = elseAt >= 0 ? compile(items.slice(elseAt + 1, k)) : [];
          k++;
          outI.push({ op: it, label: label, body: body, els: els });
          continue;
        }
        outI.push({ op: it, imm: imm(it) });
      }
      return outI;
    }
    function folded(list) {
      var op = list[0];
      if (op === 'block' || op === 'loop') {
        var j = 1, label = null; if (typeof list[1] === 'string' && list[1][0] === '$') { label = list[1]; j = 2; }
        while (Array.isArray(list[j]) && (list[j][0] === 'result' || list[j][0] === 'param')) j++;
        return [{ op: op, label: label, body: compile(list.slice(j)), els: [] }];
      }
      if (op === 'if') {
        var j2 = 1, label2 = null; if (typeof list[1] === 'string' && list[1][0] === '$') { label2 = list[1]; j2 = 2; }
        while (Array.isArray(list[j2]) && (list[j2][0] === 'result' || list[j2][0] === 'param')) j2++;
        var cond = [], thenI = [], elseI = [];
        for (; j2 < list.length; j2++) { var x = list[j2]; if (Array.isArray(x) && x[0] === 'then') thenI = compile(x.slice(1)); else if (Array.isArray(x) && x[0] === 'else') elseI = compile(x.slice(1)); else cond.push(x); }
        return compile(cond).concat([{ op: 'if', label: label2, body: thenI, els: elseI }]);
      }
      // (op immediates... operands...)
      var imms = [], ops = [], k2 = 1;
      while (k2 < list.length && !Array.isArray(list[k2])) imms.push(list[k2++]);
      for (; k2 < list.length; k2++) ops.push(list[k2]);
      var pre = []; ops.forEach(function (o) { pre.push.apply(pre, folded(o)); });
      return pre.concat([{ op: op, imm: imms }]);
    }
    funcs.forEach(function (f) { if (!f.host) { try { f.code = compile(f.body); } catch (e) { f.err = e; } } });
    function Br(depth) { this.depth = depth; }
    function Ret() { }
    function call(fi, args) {
      var f = funcs[fi];
      if (!f) throw WErr('There\'s no function number ' + fi + '.');
      if (f.host) return f.host(args);
      if (f.err) throw f.err;
      var locals = args.slice(); f.locals.forEach(function () { locals.push(0); });
      var stack = [], labels = [];
      function lidx(r) { if (typeof r === 'string' && r[0] === '$') { if (f.pnames[r] == null) throw WErr('There\'s no local called ' + r + ' in ' + (f.name || 'this function') + '.'); return f.pnames[r]; } return +r; }
      function pop() { if (!stack.length) throw WErr('The stack is empty, but an instruction needs a value. (Did you forget to push something?)'); return stack.pop(); }
      function depthOf(r) { if (typeof r === 'string' && r[0] === '$') { for (var d = labels.length - 1; d >= 0; d--) if (labels[d] === r) return labels.length - 1 - d; throw WErr('There\'s no block or loop called ' + r + '.'); } return +r; }
      function exec(list) {
        for (var p = 0; p < list.length; p++) {
          if (++steps > 5000000) throw WErr('Too many steps. Does a loop ever stop?');
          var ins = list[p], op = ins.op, a, b;
          if (op === 'block' || op === 'loop' || op === 'if') {
            var body = ins.body;
            if (op === 'if') body = pop() !== 0 ? ins.body : ins.els;
            labels.push(ins.label || '');
            try {
              while (true) {
                try { exec(body); break; }
                catch (sig) { if (sig instanceof Br) { if (sig.depth === 0) { if (op === 'loop') continue; break; } sig.depth--; throw sig; } throw sig; }
              }
            } finally { labels.pop(); }
            continue;
          }
          var im = ins.imm || [];
          switch (op) {
            case 'nop': break;
            case 'unreachable': throw WErr('Reached "unreachable"!');
            case 'drop': pop(); break;
            case 'select': var c = pop(); b = pop(); a = pop(); stack.push(c ? a : b); break;
            case 'return': throw new Ret();
            case 'br': throw new Br(depthOf(im[0]));
            case 'br_if': if (pop() !== 0) throw new Br(depthOf(im[0])); break;
            case 'call': var fi2 = fnIndex(im[0]), callee = funcs[fi2]; if (!callee) throw WErr('There\'s no function ' + im[0] + '.'); var as = []; for (var q = 0; q < callee.params.length; q++) as.unshift(pop()); var r = call(fi2, as); if (callee.result && callee.result.length) stack.push(r); break;
            case 'local.get': stack.push(locals[lidx(im[0])]); break;
            case 'local.set': locals[lidx(im[0])] = pop(); break;
            case 'local.tee': locals[lidx(im[0])] = stack[stack.length - 1]; if (!stack.length) throw WErr('local.tee needs a value on the stack.'); break;
            case 'global.get': var gi = typeof im[0] === 'string' && im[0][0] === '$' ? gnames[im[0]] : +im[0]; if (globals[gi] == null) throw WErr('There\'s no global ' + im[0] + '.'); stack.push(globals[gi].v); break;
            case 'global.set': var gj = typeof im[0] === 'string' && im[0][0] === '$' ? gnames[im[0]] : +im[0]; if (!globals[gj]) throw WErr('There\'s no global ' + im[0] + '.'); if (!globals[gj].mut) throw WErr('Global ' + im[0] + ' isn\'t mutable. Declare it with (mut i32).'); globals[gj].v = pop(); break;
            default:
              var m = /^(i32|i64|f32|f64)\.(.+)$/.exec(op);
              if (!m) throw WErr('Unknown instruction "' + op + '".');
              var ty = m[1], o = m[2], fl = ty[0] === 'f', W = function (x) { return fl ? x : (ty === 'i32' ? x | 0 : Math.trunc(x)); };
              if (o === 'const') { stack.push(num(op, im[0])); break; }
              if (o === 'eqz') { stack.push(pop() === 0 ? 1 : 0); break; }
              if (/^load/.test(o)) { var addr = pop() + offOf(im); if (o === 'load8_u') stack.push(mem[addr]); else if (o === 'load8_s') stack.push((mem[addr] << 24) >> 24); else stack.push(mem[addr] | mem[addr + 1] << 8 | mem[addr + 2] << 16 | mem[addr + 3] << 24); break; }
              if (/^store/.test(o)) { var v = pop(), ad = pop() + offOf(im); if (o === 'store8') mem[ad] = v & 255; else { mem[ad] = v & 255; mem[ad + 1] = v >> 8 & 255; mem[ad + 2] = v >> 16 & 255; mem[ad + 3] = v >> 24 & 255; } break; }
              if (o === 'sqrt' || o === 'abs' || o === 'neg' || o === 'floor' || o === 'ceil') { a = pop(); stack.push(o === 'sqrt' ? Math.sqrt(a) : o === 'abs' ? Math.abs(a) : o === 'neg' ? -a : o === 'floor' ? Math.floor(a) : Math.ceil(a)); break; }
              if (/^(trunc_f\d\d_s|trunc_f\d\d_u)$/.test(o)) { stack.push(W(Math.trunc(pop()))); break; }
              if (/^convert_i\d\d_[su]$/.test(o)) { stack.push(pop()); break; }
              if (o === 'wrap_i64' || /^extend_i32/.test(o)) { stack.push(W(pop())); break; }
              b = pop(); a = pop();
              switch (o) {
                case 'add': stack.push(W(a + b)); break; case 'sub': stack.push(W(a - b)); break; case 'mul': stack.push(fl ? a * b : (ty === 'i32' ? Math.imul(a, b) : a * b)); break;
                case 'div': stack.push(a / b); break;
                case 'div_s': case 'div_u': if (b === 0) throw WErr('Integer divide by zero!'); stack.push(W(Math.trunc((o === 'div_u' ? a >>> 0 : a) / (o === 'div_u' ? b >>> 0 : b)))); break;
                case 'rem_s': case 'rem_u': if (b === 0) throw WErr('Integer divide by zero!'); stack.push(W(a % b)); break;
                case 'and': stack.push(a & b); break; case 'or': stack.push(a | b); break; case 'xor': stack.push(a ^ b); break;
                case 'shl': stack.push(a << b); break; case 'shr_s': stack.push(a >> b); break; case 'shr_u': stack.push(W(a >>> b)); break;
                case 'eq': stack.push(a === b ? 1 : 0); break; case 'ne': stack.push(a !== b ? 1 : 0); break;
                case 'lt_s': case 'lt': stack.push(a < b ? 1 : 0); break; case 'gt_s': case 'gt': stack.push(a > b ? 1 : 0); break;
                case 'le_s': case 'le': stack.push(a <= b ? 1 : 0); break; case 'ge_s': case 'ge': stack.push(a >= b ? 1 : 0); break;
                case 'lt_u': stack.push((a >>> 0) < (b >>> 0) ? 1 : 0); break; case 'gt_u': stack.push((a >>> 0) > (b >>> 0) ? 1 : 0); break;
                case 'le_u': stack.push((a >>> 0) <= (b >>> 0) ? 1 : 0); break; case 'ge_u': stack.push((a >>> 0) >= (b >>> 0) ? 1 : 0); break;
                case 'min': stack.push(Math.min(a, b)); break; case 'max': stack.push(Math.max(a, b)); break;
                default: throw WErr('Unknown instruction "' + op + '".');
              }
          }
        }
      }
      try { exec(f.code); } catch (sig) { if (!(sig instanceof Ret) && !(sig instanceof Br)) throw sig; }
      if (f.result && f.result.length) { if (!stack.length) throw WErr((f.name || 'A function') + ' should give back a value, but the stack is empty at the end.'); return stack[stack.length - 1]; }
      return undefined;
    }
    function offOf(im) { var o = 0; im.forEach(function (x) { var m = /^offset=(\d+)/.exec(x); if (m) o = +m[1]; }); return o; }
    try {
      var entry = startF != null ? fnIndex(startF) : exportsF.main != null ? fnIndex(exportsF.main) : exportsF._start != null ? fnIndex(exportsF._start) : fnames.$main;
      if (entry == null) return { out: '', err: 'Nothing to run. Export a function called "main": (func (export "main") ...).' };
      var res = call(entry, []);
      if (res !== undefined && startF == null) say('main returned ' + res + '\n');
    } catch (e) { if (e.w) return { out: out, err: e.message }; if (e instanceof RangeError) return { out: out, err: 'Call stack exhausted: a function called itself too many times.' }; return { out: out, err: 'Something went wrong: ' + e.message }; }
    return { out: out, err: null };
  }
  G.WAT = { run: run };
})();
