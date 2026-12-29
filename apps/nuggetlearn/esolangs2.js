/* More esoteric languages for PhantomCourses / Nugget Learn: Ook!, Befunge-93, Brain-Flak, Unlambda. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;

  /* ---------- Ook! (Brainf**k for orangutans) ---------- */
  var OOK = { '.?': '>', '?.': '<', '..': '+', '!!': '-', '!.': '.', '.!': ',', '!?': '[', '?!': ']' };
  var Ook = {
    toBF: function (code) {
      var words = String(code).match(/Ook[.?!]/g) || [], bf = '';
      if (words.length % 2) throw new Error('Ook! words come in pairs, but there are ' + words.length + '. The last one, "' + words[words.length - 1] + '", has no partner.');
      for (var i = 0; i < words.length; i += 2) {
        var op = OOK[words[i][3] + words[i + 1][3]];
        if (!op) throw new Error('"' + words[i] + ' ' + words[i + 1] + '" (pair ' + (i / 2 + 1) + ') isn\'t an Ook! instruction. The orangutan is confused.');
        bf += op;
      }
      return bf;
    },
    fromBF: function (bf) {
      var back = {}; for (var k in OOK) back[OOK[k]] = 'Ook' + k[0] + ' Ook' + k[1];
      return bf.split('').filter(function (c) { return back[c]; }).map(function (c) { return back[c]; }).join(' ');
    },
    run: function (code, stdin) {
      var bf;
      try { bf = Ook.toBF(code); } catch (e) { return { out: '', err: e.message }; }
      return G.BF.run(bf, stdin);
    }
  };

  /* ---------- Befunge-93 ---------- */
  var Befunge = {
    run: function (code, stdin) {
      var W = 80, H = 25, lines = String(code).replace(/\r/g, '').split('\n');
      if (lines.length > H || lines.some(function (l) { return l.length > W; })) return { out: '', err: 'Befunge code must fit in 80 columns × 25 rows.' };
      var g = []; for (var y = 0; y < H; y++) { g.push([]); for (var x = 0; x < W; x++) g[y].push(lines[y] && x < lines[y].length ? lines[y].charCodeAt(x) : 32); }
      var st = [], out = '', px = 0, py = 0, dx = 1, dy = 0, str = false, steps = 0, inp = String(stdin || ''), ip = 0;
      function pop() { return st.length ? st.pop() : 0; }
      function readInt() {
        while (ip < inp.length && !/[-0-9]/.test(inp[ip])) ip++;
        var m = /^-?\d+/.exec(inp.slice(ip)); if (!m) return 0; ip += m[0].length; return parseInt(m[0], 10);
      }
      while (true) {
        if (++steps > 2000000) return { out: out, err: 'Too many steps. The program probably runs in a loop forever (did you forget @?).' };
        var c = g[py][px], ch = String.fromCharCode(c), a, b;
        if (str) { if (ch === '"') str = false; else st.push(c); }
        else if (c >= 48 && c <= 57) st.push(c - 48);
        else switch (ch) {
          case '+': b = pop(); a = pop(); st.push(a + b); break;
          case '-': b = pop(); a = pop(); st.push(a - b); break;
          case '*': b = pop(); a = pop(); st.push(a * b); break;
          case '/': b = pop(); a = pop(); st.push(b ? Math.trunc(a / b) : 0); break;
          case '%': b = pop(); a = pop(); st.push(b ? a % b : 0); break;
          case '!': st.push(pop() ? 0 : 1); break;
          case '`': b = pop(); a = pop(); st.push(a > b ? 1 : 0); break;
          case '>': dx = 1; dy = 0; break;
          case '<': dx = -1; dy = 0; break;
          case '^': dx = 0; dy = -1; break;
          case 'v': dx = 0; dy = 1; break;
          case '?': var r = Math.floor(Math.random() * 4); dx = [1, -1, 0, 0][r]; dy = [0, 0, -1, 1][r]; break;
          case '_': if (pop()) { dx = -1; dy = 0; } else { dx = 1; dy = 0; } break;
          case '|': if (pop()) { dx = 0; dy = -1; } else { dx = 0; dy = 1; } break;
          case '"': str = true; break;
          case ':': a = pop(); st.push(a, a); break;
          case '\\': b = pop(); a = pop(); st.push(b, a); break;
          case '$': pop(); break;
          case '.': out += pop() + ' '; break;
          case ',': out += String.fromCharCode(pop()); break;
          case '#': px = (px + dx + W) % W; py = (py + dy + H) % H; break;
          case 'p': b = pop(); a = pop(); var v = pop(); if (a >= 0 && a < W && b >= 0 && b < H) g[b][a] = v; break;
          case 'g': b = pop(); a = pop(); st.push(a >= 0 && a < W && b >= 0 && b < H ? g[b][a] : 0); break;
          case '&': st.push(readInt()); break;
          case '~': st.push(ip < inp.length ? inp.charCodeAt(ip++) : -1); break;
          case '@': return { out: out, err: null };
          case ' ': break;
          default: return { out: out, err: 'Unknown instruction \'' + ch + '\' at row ' + (py + 1) + ', column ' + (px + 1) + '.' };
        }
        if (out.length > 100000) return { out: out, err: 'That\'s a lot of output. Is it stuck in a loop?' };
        px = (px + dx + W) % W; py = (py + dy + H) % H;
      }
    }
  };

  /* ---------- Brain-Flak ---------- */
  var BrainFlak = {
    run: function (code, stdin) {
      var src = String(code), ascii = src.indexOf('-A') >= 0;
      var toks = src.replace(/[^()\[\]{}<>]/g, ''), pos = 0;
      var CL = { '(': ')', '[': ']', '{': '}', '<': '>' };
      function parse() {
        var list = [];
        while (pos < toks.length && !/[)\]}>]/.test(toks[pos])) {
          var o = toks[pos++];
          if (toks[pos] === CL[o]) { pos++; list.push({ n: o }); continue; }
          var body = parse();
          if (toks[pos] !== CL[o]) throw new Error(pos >= toks.length ? '"' + o + '" is never closed.' : '"' + o + '" is closed with "' + toks[pos] + '".');
          pos++; list.push({ m: o, b: body });
        }
        return list;
      }
      var prog;
      try { prog = parse(); if (pos < toks.length) throw new Error('"' + toks[pos] + '" closes something that was never opened.'); } catch (e) { return { out: '', err: e.message }; }
      var nums = String(stdin || '').trim(), left = [], right = [], cur, steps = 0;
      if (nums) {
        if (ascii) left = nums.split('').map(function (c) { return c.charCodeAt(0); }).reverse();
        else left = nums.split(/\s+/).map(function (s) { var v = parseInt(s, 10); if (isNaN(v)) throw 0; return v; }).reverse();
      }
      cur = left;
      var other = right;
      function ev(list) {
        var t = 0;
        for (var i = 0; i < list.length; i++) {
          if (++steps > 5000000) throw new Error('Too many steps. Does a { } loop ever reach 0?');
          var x = list[i];
          if (x.n) {
            if (x.n === '(') t += 1;
            else if (x.n === '[') t += cur.length;
            else if (x.n === '{') t += cur.length ? cur.pop() : 0;
            else { var s = cur; cur = other; other = s; }
          } else if (x.m === '(') { var v = ev(x.b); cur.push(v); t += v; }
          else if (x.m === '[') t -= ev(x.b);
          else if (x.m === '{') { while (cur.length && cur[cur.length - 1] !== 0) t += ev(x.b); }
          else ev(x.b);
        }
        return t;
      }
      try { ev(prog); } catch (e) { return { out: '', err: e && e.message ? e.message : 'The Input should be numbers separated by spaces.' }; }
      var outStack = cur.slice().reverse();
      return { out: ascii ? outStack.map(function (n) { return String.fromCharCode(n); }).join('') : outStack.join('\n') + (outStack.length ? '\n' : ''), err: null };
    }
  };

  /* ---------- Unlambda ---------- */
  var Unlambda = {
    run: function (code, stdin) {
      var src = String(code), i = 0;
      function skip() { while (i < src.length) { if (/\s/.test(src[i])) i++; else if (src[i] === '#') { while (i < src.length && src[i] !== '\n') i++; } else break; } }
      function parse() {
        skip();
        if (i >= src.length) throw new Error('The program ended too early: a ` is waiting for more.');
        var c = src[i++];
        if (c === '`') { var f = parse(), a = parse(); return { app: 1, f: f, a: a }; }
        if (c === '.' || c === '?') { if (i >= src.length) throw new Error('"' + c + '" needs a character after it.'); return { v: { t: c === '.' ? 'dot' : 'q', ch: src[i++] } }; }
        var m = { s: 's', k: 'k', i: 'i', v: 'v', d: 'd', c: 'c', e: 'e', r: 'r', '@': 'at', '|': 'pipe' }[c];
        if (!m) throw new Error('"' + c + '" isn\'t an Unlambda function.');
        return { v: m === 'r' ? { t: 'dot', ch: '\n' } : { t: m } };
      }
      var prog;
      try { prog = parse(); skip(); if (i < src.length) throw new Error('There\'s extra code after the program ends. Did you forget a `?'); } catch (e) { return { out: '', err: e.message }; }
      var out = '', inp = String(stdin || ''), ip = 0, curCh = null, steps = 0;
      var I = { t: 'i' }, V = { t: 'v' };
      // machine states: E eval expr, R return value, A apply f v. k is a linked list of frames.
      var mode = 'E', ex = prog, val = null, fn = null, k = null;
      while (true) {
        if (++steps > 5000000) return { out: out, err: 'Too many steps. Is something looping forever?' };
        if (out.length > 100000) return { out: out, err: 'That\'s a lot of output.' };
        if (mode === 'E') {
          if (!ex.app) { val = ex.v; mode = 'R'; }
          else { k = { t: 'arg', a: ex.a, n: k }; ex = ex.f; }
        } else if (mode === 'R') {
          if (!k) return { out: out, err: null };
          var f = k; k = k.n;
          if (f.t === 'arg') { if (val.t === 'd') { val = { t: 'd1', e: f.a }; } else { k = { t: 'to', f: val, n: k }; ex = f.a; mode = 'E'; } }
          else if (f.t === 'to') { fn = f.f; mode = 'A'; }
          else if (f.t === 'sa') { if (val.t === 'd') { val = { t: 'd1', e: { app: 1, f: { v: f.y }, a: { v: f.z } } }; } else { k = { t: 'to', f: val, n: k }; fn = f.y; val = f.z; mode = 'A'; } }
          else if (f.t === 'with') { fn = val; val = f.v; mode = 'A'; }
        } else {
          var a = val;
          mode = 'R';
          switch (fn.t) {
            case 'i': val = a; break;
            case 'v': val = V; break;
            case 'k': val = { t: 'k1', x: a }; break;
            case 'k1': val = fn.x; break;
            case 's': val = { t: 's1', x: a }; break;
            case 's1': val = { t: 's2', x: fn.x, y: a }; break;
            case 's2': k = { t: 'sa', y: fn.y, z: a, n: k }; fn = fn.x; val = a; mode = 'A'; break;
            case 'd': val = { t: 'd1', e: { v: a } }; break;
            case 'd1': k = { t: 'with', v: a, n: k }; ex = fn.e; mode = 'E'; break;
            case 'c': fn = a; val = { t: 'cont', k: k }; mode = 'A'; break;
            case 'cont': k = fn.k; val = a; break;
            case 'e': return { out: out, err: null };
            case 'dot': out += fn.ch; val = a; break;
            case 'at': if (ip < inp.length) { curCh = inp[ip++]; val = I; } else { curCh = null; val = V; } fn = a; mode = 'A'; break;
            case 'q': var qch = fn.ch; fn = a; val = curCh === qch ? I : V; mode = 'A'; break;
            case 'pipe': fn = a; val = curCh != null ? { t: 'dot', ch: curCh } : V; mode = 'A'; break;
          }
        }
      }
    }
  };

  G.Ook = Ook; G.Befunge = Befunge; G.BrainFlak = BrainFlak; G.Unlambda = Unlambda;
})();
