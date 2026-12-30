/* FALSE, ><> (Fish) and Whenever, for PhantomCourses / Nugget Learn. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;

  /* ---------------- FALSE (1993) ---------------- */
  var False = {
    run: function (code, stdin) {
      var src = String(code), out = '', st = [], vars = {}, inp = String(stdin || ''), ip = 0, steps = 0;
      function Fail(m) { var e = new Error(m); e.f = 1; return e; }
      // parse into a nested list
      var i = 0;
      function parse(end) {
        var list = [];
        while (i < src.length) {
          var c = src[i];
          if (c === ']') { if (!end) throw Fail('There\'s a "]" with no "[" before it.'); i++; return list; }
          if (c === '[') { i++; list.push({ fn: parse(true) }); continue; }
          if (c === '{') { var e = src.indexOf('}', i); if (e < 0) throw Fail('A { comment } is never closed.'); i = e + 1; continue; }
          if (c === '"') { var e2 = src.indexOf('"', i + 1); if (e2 < 0) throw Fail('A "string" is never closed.'); list.push({ str: src.slice(i + 1, e2) }); i = e2 + 1; continue; }
          if (c === "'") { list.push({ num: src.charCodeAt(i + 1) }); i += 2; continue; }
          if (/[0-9]/.test(c)) { var m = /^\d+/.exec(src.slice(i))[0]; list.push({ num: +m }); i += m.length; continue; }
          if (/[a-z]/.test(c)) { list.push({ v: c }); i++; continue; }
          if (/\s/.test(c)) { i++; continue; }
          if ('+-*/_=>~&|$%\\@ø!?#.,^:;ß`'.indexOf(c) < 0) throw Fail('"' + c + '" isn\'t a FALSE command.');
          list.push({ op: c }); i++;
        }
        if (end) throw Fail('A "[" is never closed with "]".');
        return list;
      }
      var prog;
      try { prog = parse(false); } catch (e) { if (e.f) return { out: '', err: e.message }; throw e; }
      function pop() { if (!st.length) throw Fail('The stack is empty, but something needs a value.'); return st.pop(); }
      function exec(list) {
        for (var k = 0; k < list.length; k++) {
          if (++steps > 2000000) throw Fail('Too many steps. Does a # loop ever stop?');
          var t = list[k], a, b, c;
          if (t.num != null) { st.push(t.num); continue; }
          if (t.str != null) { out += t.str; continue; }
          if (t.fn) { st.push(t); continue; }
          if (t.v) { st.push({ ref: t.v }); continue; }
          switch (t.op) {
            case '+': b = pop(); a = pop(); st.push(a + b); break;
            case '-': b = pop(); a = pop(); st.push(a - b); break;
            case '*': b = pop(); a = pop(); st.push(a * b); break;
            case '/': b = pop(); a = pop(); if (!b) throw Fail('Division by zero!'); st.push(Math.trunc(a / b)); break;
            case '_': st.push(-pop()); break;
            case '=': b = pop(); a = pop(); st.push(a === b ? -1 : 0); break;
            case '>': b = pop(); a = pop(); st.push(a > b ? -1 : 0); break;
            case '~': st.push(~pop()); break;
            case '&': b = pop(); a = pop(); st.push(a & b); break;
            case '|': b = pop(); a = pop(); st.push(a | b); break;
            case '$': a = pop(); st.push(a, a); break;
            case '%': pop(); break;
            case '\\': b = pop(); a = pop(); st.push(b, a); break;
            case '@': c = pop(); b = pop(); a = pop(); st.push(b, c, a); break;
            case 'ø': a = pop(); if (a < 0 || a >= st.length) throw Fail('ø can\'t reach that far down the stack.'); st.push(st[st.length - 1 - a]); break;
            case ':': a = pop(); b = pop(); if (!a || !a.ref) throw Fail(': needs a variable (a to z) on top.'); vars[a.ref] = b; break;
            case ';': a = pop(); if (!a || !a.ref) throw Fail('; needs a variable (a to z) on top.'); if (!(a.ref in vars)) throw Fail('Variable ' + a.ref + ' hasn\'t been set yet.'); st.push(vars[a.ref]); break;
            case '!': a = pop(); if (!a || !a.fn) throw Fail('! needs a [lambda] on top of the stack.'); exec(a.fn); break;
            case '?': a = pop(); b = pop(); if (!a || !a.fn) throw Fail('? needs a [lambda] on top of the stack.'); if (b !== 0) exec(a.fn); break;
            case '#': a = pop(); b = pop(); if (!a || !a.fn || !b || !b.fn) throw Fail('# needs two [lambdas]: [condition][body]#'); while (true) { exec(b.fn); if (pop() === 0) break; exec(a.fn); if (++steps > 2000000) throw Fail('Too many steps. Does a # loop ever stop?'); } break;
            case '.': a = pop(); if (typeof a !== 'number') throw Fail('. prints a number, but the top isn\'t a number.'); out += String(a); break;
            case ',': a = pop(); out += String.fromCharCode(a); break;
            case '^': st.push(ip < inp.length ? inp.charCodeAt(ip++) : -1); break;
            case 'ß': case '`': break;
          }
          if (out.length > 100000) throw Fail('That\'s a lot of output.');
        }
      }
      try { exec(prog); } catch (e) { if (e.f) return { out: out, err: e.message }; if (e instanceof RangeError) return { out: out, err: 'Lambdas called each other too deeply.' }; throw e; }
      return { out: out, err: null };
    }
  };

  /* ---------------- ><> (Fish, 2009) ---------------- */
  var Fish = {
    run: function (code, stdin) {
      var lines = String(code).replace(/\r/g, '').split('\n'), H = lines.length, W = Math.max.apply(null, lines.map(function (l) { return l.length; }).concat([1]));
      var grid = lines.map(function (l) { var r = []; for (var x = 0; x < W; x++) r.push(x < l.length ? l[x] : ' '); return r; });
      var x = 0, y = 0, dx = 1, dy = 0, stacks = [{ s: [], reg: null }], out = '', inp = String(stdin || ''), ip = 0, steps = 0, strMode = null;
      function S() { return stacks[stacks.length - 1].s; }
      function fishy(why) { return { out: out, err: 'something smells fishy... (' + why + ')' }; }
      function get(gx, gy) { var row = grid[gy]; if (!row || gx < 0 || gx >= row.length) return 0; var c = row[gx]; return c === ' ' ? 0 : c.charCodeAt(0); }
      while (true) {
        if (++steps > 2000000) return { out: out, err: 'The fish swam too long (too many steps). Does it ever reach ; ?' };
        if (out.length > 100000) return { out: out, err: 'That\'s a lot of output.' };
        var c = grid[y] && grid[y][x] !== undefined ? grid[y][x] : ' ', s = S(), a, b;
        if (strMode) { if (c === strMode) strMode = null; else s.push(c.charCodeAt(0)); }
        else {
          if (/[0-9a-f]/.test(c)) s.push(parseInt(c, 16));
          else switch (c) {
            case ' ': break;
            case '>': dx = 1; dy = 0; break; case '<': dx = -1; dy = 0; break; case '^': dx = 0; dy = -1; break; case 'v': dx = 0; dy = 1; break;
            case '/': a = dx; dx = -dy; dy = -a; break;
            case '\\': a = dx; dx = dy; dy = a; break;
            case '|': dx = -dx; break; case '_': dy = -dy; break;
            case '#': dx = -dx; dy = -dy; break;
            case 'x': var r = Math.floor(Math.random() * 4); dx = [1, -1, 0, 0][r]; dy = [0, 0, 1, -1][r]; break;
            case '!': x += dx; y += dy; break;
            case '?': if (!s.length) return fishy('? needs a value'); if (s.pop() === 0) { x += dx; y += dy; } break;
            case '.': if (s.length < 2) return fishy('. needs two values'); b = s.pop(); a = s.pop(); x = a; y = b; x -= dx; y -= dy; break;
            case '+': case '-': case '*': case ',': case '%': case '=': case ')': case '(':
              if (s.length < 2) return fishy('"' + c + '" needs two values on the stack');
              b = s.pop(); a = s.pop();
              if ((c === ',' || c === '%') && b === 0) return fishy('division by zero');
              s.push(c === '+' ? a + b : c === '-' ? a - b : c === '*' ? a * b : c === ',' ? a / b : c === '%' ? ((a % b) + b) % b : c === '=' ? (a === b ? 1 : 0) : c === ')' ? (a > b ? 1 : 0) : (a < b ? 1 : 0)); break;
            case '\'': case '"': strMode = c; break;
            case ':': if (!s.length) return fishy(': needs a value'); s.push(s[s.length - 1]); break;
            case '~': if (!s.length) return fishy('~ needs a value'); s.pop(); break;
            case '$': if (s.length < 2) return fishy('$ needs two values'); b = s.pop(); a = s.pop(); s.push(b, a); break;
            case '@': if (s.length < 3) return fishy('@ needs three values'); var c3 = s.pop(), b3 = s.pop(), a3 = s.pop(); s.push(c3, a3, b3); break;
            case '}': if (s.length) s.unshift(s.pop()); break; case '{': if (s.length) s.push(s.shift()); break;
            case 'r': s.reverse(); break; case 'l': s.push(s.length); break;
            case '[': if (!s.length) return fishy('[ needs a count'); var n = s.pop(); if (n > s.length) return fishy('[ wants more values than there are'); stacks.push({ s: s.splice(s.length - n, n), reg: null }); break;
            case ']': var old = stacks.pop(); if (!stacks.length) stacks.push({ s: [], reg: null }); else S().push.apply(S(), old.s); break;
            case 'n': if (!s.length) return fishy('n needs a value'); var v = s.pop(); out += String(Number.isInteger(v) ? v : +v.toFixed(10)); break;
            case 'o': if (!s.length) return fishy('o needs a value'); out += String.fromCharCode(s.pop()); break;
            case 'i': s.push(ip < inp.length ? inp.charCodeAt(ip++) : -1); break;
            case '&': var st0 = stacks[stacks.length - 1]; if (st0.reg === null) { if (!s.length) return fishy('& needs a value'); st0.reg = s.pop(); } else { s.push(st0.reg); st0.reg = null; } break;
            case 'g': b = s.pop(); a = s.pop(); s.push(get(a, b)); break;
            case 'p': b = s.pop(); a = s.pop(); var vv = s.pop(); while (grid.length <= b) grid.push([]); while (grid[b].length <= a) grid[b].push(' '); grid[b][a] = String.fromCharCode(vv); W = Math.max(W, a + 1); H = grid.length; break;
            case ';': return { out: out, err: null };
            default: return fishy('"' + c + '" isn\'t an instruction');
          }
        }
        x += dx; y += dy;
        H = grid.length;
        if (y < 0) y = H - 1; if (y >= H) y = 0;
        if (x < 0) x = W - 1; if (x >= W) x = 0;
      }
    }
  };

  /* ---------------- Whenever (2004) ---------------- */
  var Whenever = {
    run: function (code, stdin) {
      function Fail(m) { var e = new Error(m); e.w = 1; return e; }
      var lines = {}, order = [], out = '', inp = String(stdin || '').split('\n'), ii = 0, seed = 42;
      function rnd() { seed = (seed + 0x6D2B79F5) | 0; var t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
      try {
        String(code).replace(/\r/g, '').split('\n').forEach(function (raw, k) {
          var l = raw.trim(); if (!l) return;
          var m = /^(\d+)\s+(.*?);?\s*$/.exec(l);
          if (!m) throw Fail('line ' + (k + 1) + ': every line starts with its number, like "1 print(\\"hi\\");".');
          var n = +m[1]; if (lines[n]) throw Fail('Line number ' + n + ' is used twice.');
          lines[n] = m[2]; order.push(n);
        });
      } catch (e) { if (e.w) return { out: '', err: e.message }; throw e; }
      var todo = {}; order.forEach(function (n) { todo[n] = 1; });
      function total() { var t = 0; for (var k in todo) t += todo[k]; return t; }
      function expr(s, cond) {
        var t = [], re = /\s*("(?:[^"\\]|\\.)*"|\d+|N\s*\(|U\s*\(|read\s*\(\s*\)|&&|\|\||==|!=|<=|>=|[-+*\/%()<>!,])\s*/gy, m, pos = 0;
        s = s.trim();
        while (pos < s.length) { re.lastIndex = pos; m = re.exec(s); if (!m) throw Fail('I don\'t understand "' + s.slice(pos) + '".'); t.push(m[1][0] === '"' ? m[1] : m[1].replace(/\s+/g, '')); pos = re.lastIndex; }
        var p = 0;
        function prim() {
          var x = t[p++];
          if (x == null) throw Fail('Something is missing in "' + s + '".');
          if (x[0] === '"') return JSON.parse(x);
          if (/^\d+$/.test(x)) { var prevT = t[p - 2], nextT = t[p]; if (cond && (nextT == null || nextT === '||' || nextT === '&&' || nextT === ')') && (prevT == null || prevT === '(' || prevT === '||' || prevT === '&&' || prevT === '!')) return (todo[+x] || 0) > 0; return +x; }
          if (x === '-') return -prim();
          if (x === '!') return !truth(prim());
          if (x === '(') { var v = or(); if (t[p++] !== ')') throw Fail('A "(" is never closed in "' + s + '".'); return v; }
          if (x === 'N(') { var n = or(); p++; return todo[n] || 0; }
          if (x === 'U(') { var u = or(); p++; return String.fromCharCode(u); }
          if (x === 'read()') { var line = inp[ii++]; return line == null ? 0 : (/^-?\d+$/.test(line.trim()) ? +line : line); }
          throw Fail('Didn\'t expect "' + x + '" in "' + s + '".');
        }
        function mul() { var a = prim(); while (t[p] === '*' || t[p] === '/' || t[p] === '%') { var o = t[p++], b = prim(); a = o === '*' ? a * b : o === '/' ? Math.trunc(a / b) : a % b; } return a; }
        function add() { var a = mul(); while (t[p] === '+' || t[p] === '-') { var o = t[p++], b = mul(); a = o === '+' ? (typeof a === 'string' || typeof b === 'string' ? '' + a + b : a + b) : a - b; } return a; }
        function cmp() { var a = add(); while (/^(==|!=|<|>|<=|>=)$/.test(t[p] || '')) { var o = t[p++], b = add(); a = o === '==' ? a == b : o === '!=' ? a != b : o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : a >= b; } return a; }
        function and() { var a = cmp(); while (t[p] === '&&') { p++; var b = cmp(); a = truth(a) && truth(b); } return a; }
        function or() { var a = and(); while (t[p] === '||') { p++; var b = and(); a = truth(a) || truth(b); } return a; }
        var v = or(); if (p < t.length) throw Fail('Extra stuff in "' + s + '".'); return v;
      }
      function truth(v) { return !(v === false || v === 0 || v === ''); }
      function splitTop(s, sep) { var parts = [], depth = 0, inStr = false, cur = ''; for (var k = 0; k < s.length; k++) { var ch = s[k]; if (ch === '"' && s[k - 1] !== '\\') inStr = !inStr; if (!inStr) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === sep && depth === 0) { parts.push(cur); cur = ''; continue; } } cur += ch; } parts.push(cur); return parts; }
      function condPart(s) { var depth = 0; for (var k = 0; k < s.length; k++) { if (s[k] === '(') depth++; if (s[k] === ')') { depth--; if (!depth) return [s.slice(1, k), s.slice(k + 1).trim()]; } } throw Fail('A condition in brackets is never closed.'); }
      var steps = 0;
      try {
        while (total() > 0) {
          if (++steps > 200000) throw Fail('Too many steps. Lines keep adding themselves back forever?');
          if (out.length > 100000) throw Fail('That\'s a lot of output.');
          var r = rnd() * total(), pick = null;
          for (var k in todo) { r -= todo[k]; if (r < 0) { pick = +k; break; } }
          if (pick == null) for (var k2 in todo) if (todo[k2] > 0) { pick = +k2; break; }
          var st = lines[pick], keep = false, mm;
          if ((mm = /^defer\s*(\(.*)$/.exec(st))) { var dp = condPart(mm[1]); if (truth(expr(dp[0], true))) continue; st = dp[1]; }
          if ((mm = /^again\s*(\(.*)$/.exec(st))) { var ap = condPart(mm[1]); keep = truth(expr(ap[0], true)); st = ap[1]; }
          if (!keep) { todo[pick]--; if (!todo[pick]) delete todo[pick]; }
          splitTop(st, ',').forEach(function (part) {
            part = part.trim(); var m2;
            if (!part) return;
            if ((m2 = /^print\s*\((.*)\)$/.exec(part))) { var v = expr(m2[1]); out += (typeof v === 'boolean' ? String(v) : v) + '\n'; return; }
            if ((m2 = /^(-?)(\d+)(?:\s*#\s*(-?\d+|.+))?$/.exec(part))) {
              var ln = +m2[2], cnt = m2[3] != null ? expr(m2[3]) : 1; if (m2[1]) cnt = -cnt;
              if (!lines[ln]) throw Fail('There\'s no line ' + ln + '.');
              todo[ln] = Math.max(0, (todo[ln] || 0) + cnt); if (!todo[ln]) delete todo[ln]; return;
            }
            throw Fail('Line ' + pick + ': I don\'t understand "' + part + '".');
          });
        }
      } catch (e) { if (e.w) return { out: out, err: e.message }; throw e; }
      return { out: out, err: null };
    }
  };
  G.False = False; G.Fish = Fish; G.Whenever = Whenever;
})();
