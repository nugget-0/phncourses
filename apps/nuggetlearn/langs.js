/* Learning versions of Rust, Kotlin and Swift.
   Real compilers are far too big for a phone, so this translates the beginner parts of each language into JavaScript:
   printing, variables, maths (with whole-number division), text, if/else, loops, ranges, functions, lists,
   match / when / switch, closures and reading input. Langs.compile(lang, code) gives JavaScript; Langs.fixError makes errors friendly. */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  function LangError(msg, line) { this.message = msg; this.line = line; }
  var NAME = { rust: 'Rust', kotlin: 'Kotlin', swift: 'Swift' };
  var OPS = ['..=', '...', '..<', '??', '::', '->', '=>', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '?.', '?:', '!!', '..', '++', '--'];

  /* ---------- Tokens ---------- */
  function lex(src, lang, line0) {
    var t = [], i = 0, n = src.length, line = line0 || 1;
    function push(k, v, x) { var o = { k: k, v: v, line: line }; if (x) for (var p in x) o[p] = x[p]; t.push(o); }
    while (i < n) {
      var c = src[i];
      if (c === '\n') { push('nl', '\n'); line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') {
        var d = 0;
        while (i < n) {
          if (src[i] === '/' && src[i + 1] === '*') { d++; i += 2; continue; }
          if (src[i] === '*' && src[i + 1] === '/') { d--; i += 2; if (!d) break; continue; }
          if (src[i] === '\n') line++;
          i++;
        }
        continue;
      }
      if (/[0-9]/.test(c)) {
        var j = i, flt = false;
        if (c === '0' && /[xob]/.test(src[i + 1] || '')) { j += 2; while (j < n && /[0-9a-fA-F_]/.test(src[j])) j++; }
        else {
          while (j < n && /[0-9_]/.test(src[j])) j++;
          if (src[j] === '.' && /[0-9]/.test(src[j + 1] || '')) { flt = true; j++; while (j < n && /[0-9_]/.test(src[j])) j++; }
          if (/[eE]/.test(src[j] || '') && /[0-9+-]/.test(src[j + 1] || '')) { flt = true; j += 2; while (j < n && /[0-9]/.test(src[j])) j++; }
        }
        var num = src.slice(i, j).replace(/_/g, '');
        var suf = (src.slice(j).match(/^(i8|i16|i32|i64|i128|isize|u8|u16|u32|u64|u128|usize|f32|f64|L|f|F|u|U)\b/) || [''])[0];
        if (/^f/i.test(suf)) flt = true;
        j += suf.length;
        push('num', num, { flt: flt });
        i = j;
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        var k = i;
        while (k < n && /[A-Za-z0-9_$]/.test(src[k])) k++;
        push('id', src.slice(i, k));
        i = k;
        continue;
      }
      if (c === '"') {
        var parts = [], buf = '', p = i + 1, sl = line;
        var raw = lang === 'kotlin' && src.slice(i, i + 3) === '"""';
        if (raw) p = i + 3;
        for (;;) {
          if (p >= n) throw new LangError('A text (string) is missing its closing quote "', sl);
          var ch = src[p];
          if (raw ? src.slice(p, p + 3) === '"""' : ch === '"') { p += raw ? 3 : 1; break; }
          if (ch === '\n' && !raw) throw new LangError('A text (string) is missing its closing quote "', sl);
          if (ch === '\\' && !raw) {
            var e = src[p + 1];
            if (lang === 'swift' && e === '(') {
              var q = p + 2, dd = 1;
              while (q < n && dd) { if (src[q] === '(') dd++; else if (src[q] === ')') dd--; if (dd) q++; }
              parts.push(buf); buf = '';
              parts.push({ code: src.slice(p + 2, q) });
              p = q + 1;
              continue;
            }
            buf += e === 'n' ? '\n' : e === 't' ? '\t' : e === '0' ? '\0' : e === 'u' && src[p + 2] === '{' ? (function () {
              var close = src.indexOf('}', p);
              var hex = src.slice(p + 3, close);
              p = close - 1;
              return String.fromCodePoint(parseInt(hex, 16));
            })() : e;
            p += 2;
            continue;
          }
          if (lang === 'kotlin' && ch === '$' && src[p + 1] === '{') {
            var q2 = p + 2, d2 = 1;
            while (q2 < n && d2) { if (src[q2] === '{') d2++; else if (src[q2] === '}') d2--; if (d2) q2++; }
            parts.push(buf); buf = '';
            parts.push({ code: src.slice(p + 2, q2) });
            p = q2 + 1;
            continue;
          }
          if (lang === 'kotlin' && ch === '$' && /[A-Za-z_]/.test(src[p + 1] || '')) {
            var q3 = p + 1;
            while (q3 < n && /[A-Za-z0-9_]/.test(src[q3])) q3++;
            parts.push(buf); buf = '';
            parts.push({ code: src.slice(p + 1, q3) });
            p = q3;
            continue;
          }
          if (ch === '\n') line++;
          buf += ch;
          p++;
        }
        parts.push(buf);
        push('str', parts.length === 1 ? parts[0] : null, { parts: parts, sl: sl });
        i = p;
        continue;
      }
      if (c === "'" && lang !== 'swift') {
        var m = src.slice(i).match(/^'(\\.|\\u\{[0-9a-fA-F]+\}|[^'\\])'/);
        if (m) {
          var v = m[1][0] === '\\' ? ({ n: '\n', t: '\t', '\\': '\\', "'": "'", '0': '\0' })[m[1][1]] || m[1][1] : m[1];
          push('str', v, { parts: [v] });
          i += m[0].length;
          continue;
        }
      }
      var op = null;
      for (var o = 0; o < OPS.length; o++) if (src.substr(i, OPS[o].length) === OPS[o]) { op = OPS[o]; break; }
      if (!op) op = c;
      if (!/[-+*/%=<>!&|^~?:;,.()[\]{}@#]/.test(op[0])) throw new LangError('The symbol ' + op + ' isn\'t understood here.', line);
      push('op', op);
      i += op.length;
    }
    return t;
  }

  /* ---------- Helpers on token lists ---------- */
  var OPEN = { '(': ')', '[': ']', '{': '}' }, CLOSE = { ')': 1, ']': 1, '}': 1 };
  function isOp(t, v) { return t && t.k === 'op' && t.v === v; }
  function isId(t, v) { return t && t.k === 'id' && (v === undefined || t.v === v); }
  function match(toks, i) {
    var d = 0;
    for (var j = i; j < toks.length; j++) {
      var t = toks[j];
      if (t.k === 'op' && OPEN[t.v]) d++;
      else if (t.k === 'op' && CLOSE[t.v]) { d--; if (!d) return j; }
    }
    throw new LangError('A ' + toks[i].v + ' has no matching ' + OPEN[toks[i].v] + '.', toks[i].line);
  }
  // Index of the first token at depth 0 (from i) that passes test, or toks.length.
  function scan(toks, i, test) {
    var d = 0;
    for (var j = i; j < toks.length; j++) {
      var t = toks[j];
      if (d === 0 && test(t, j)) return j;
      if (t.k === 'op' && OPEN[t.v]) d++;
      else if (t.k === 'op' && CLOSE[t.v]) { if (d === 0) return j; d--; }
    }
    return toks.length;
  }
  // Split a token list at depth-0 separators.
  function split(toks, isSep) {
    var out = [[]], d = 0;
    toks.forEach(function (t) {
      if (d === 0 && isSep(t)) { out.push([]); return; }
      if (t.k === 'op' && OPEN[t.v]) d++;
      else if (t.k === 'op' && CLOSE[t.v]) d--;
      out[out.length - 1].push(t);
    });
    return out.map(function (a) { return a.filter(function (t) { return t.k !== 'nl'; }); }).filter(function (a) { return a.length; });
  }
  function trimNl(toks) {
    var a = 0, b = toks.length;
    while (a < b && toks[a].k === 'nl') a++;
    while (b > a && toks[b - 1].k === 'nl') b--;
    return toks.slice(a, b);
  }
  // Skip a type annotation starting at i; stops at , ) = { } ; newline (at depth 0, counting <> as brackets).
  function skipType(toks, i, stops) {
    stops = stops || { ',': 1, ')': 1, '=': 1, '{': 1, '}': 1, ';': 1 };
    var d = 0;
    for (var j = i; j < toks.length; j++) {
      var t = toks[j];
      if (t.k === 'nl' && d === 0) return j;
      if (t.k !== 'op') continue;
      if (d === 0 && stops[t.v]) return j;
      if (t.v === '<' || t.v === '(' || t.v === '[') d++;
      else if (t.v === '>' || t.v === ')' || t.v === ']') { if (d === 0) return j; d--; }
      else if (t.v === '->' && d === 0) continue;
    }
    return toks.length;
  }
  var FLOAT_TYPES = { f32: 1, f64: 1, Double: 1, Float: 1 };

  /* ---------- Converter ---------- */
  function Conv(lang) { this.lang = lang; this.floats = {}; this.scopes = [{}]; this.pending = null; this.n = 0; this.hasMain = false; }
  var C = Conv.prototype;
  C.fail = function (msg, t) { throw new LangError(msg, t && t.line); };
  C.alias = function (name) {
    for (var s = this.scopes.length - 1; s >= 0; s--) if (this.scopes[s][name]) return this.scopes[s][name];
    return name;
  };
  C.declare = function (name) {
    var sc = this.scopes[this.scopes.length - 1];
    if (this.lang === 'rust' && sc[name]) { var a = name + '__' + (++this.n); return a; }   // shadowing: let x = x + 1
    return name;
  };
  C.isFloatExpr = function (toks) {
    var self = this;
    return toks.some(function (t) {
      return (t.k === 'num' && t.flt) || (t.k === 'id' && (self.floats[t.v] || FLOAT_TYPES[t.v] || t.v === 'toDouble' || t.v === 'toFloat' || t.v === 'sqrt'));
    });
  };
  // Whole-number division: rewrite a / b as __div(a, b) unless either side is a decimal number.
  C.divPass = function (toks) {
    var self = this;
    for (var i = 0; i < toks.length; i++) {
      if (!isOp(toks[i], '/')) continue;
      var a = i - 1;
      var primStart = function (j) {
        var t = toks[j];
        if (!t) return -1;
        if (t.k === 'op' && CLOSE[t.v] && t.v !== '}') {
          var d = 0, s = j;
          for (; s >= 0; s--) { if (toks[s].k === 'op' && CLOSE[toks[s].v]) d++; else if (toks[s].k === 'op' && OPEN[toks[s].v]) { d--; if (!d) break; } }
          j = s;
          if (toks[j - 1] && (toks[j - 1].k === 'id')) j--;
        } else if (t.k === 'id' || t.k === 'num' || t.k === 'str') { /* one token */ } else return -1;
        while (j >= 2 && isOp(toks[j - 1], '.')) j = primStart(j - 2);
        return j;
      };
      var s0 = primStart(a);
      if (s0 < 0) continue;
      while (s0 >= 2 && toks[s0 - 1].k === 'op' && (toks[s0 - 1].v === '*' || toks[s0 - 1].v === '/' || toks[s0 - 1].v === '%')) {
        var s1 = primStart(s0 - 2);
        if (s1 < 0) break;
        s0 = s1;
      }
      var e = i + 1;
      if (isOp(toks[e], '-')) e++;
      if (!toks[e]) continue;
      if (toks[e].k === 'op' && OPEN[toks[e].v]) e = match(toks, e);
      else if (!(toks[e].k === 'id' || toks[e].k === 'num' || toks[e].k === 'str')) continue;
      for (;;) {
        if (isOp(toks[e + 1], '.') && toks[e + 2] && toks[e + 2].k === 'id') { e += 2; continue; }
        if (isOp(toks[e + 1], '(') || isOp(toks[e + 1], '[')) { e = match(toks, e + 1); continue; }
        break;
      }
      var left = toks.slice(s0, i), right = toks.slice(i + 1, e + 1);
      if (self.isFloatExpr(left) || self.isFloatExpr(right)) continue;
      var L = left[0].line;
      var rep = [{ k: 'id', v: '__div', line: L }, { k: 'op', v: '(', line: L }].concat(left, [{ k: 'op', v: ',', line: L }], right, [{ k: 'op', v: ')', line: L }]);
      toks.splice.apply(toks, [s0, e + 1 - s0].concat(rep));
      i = s0 + rep.length - 1;
    }
    return toks;
  };
  C.noteFloats = function (toks) {
    for (var i = 0; i < toks.length; i++) {
      if (!(isId(toks[i], 'let') || isId(toks[i], 'val') || isId(toks[i], 'var'))) continue;
      var j = i + 1;
      if (isId(toks[j], 'mut')) j++;
      if (!isId(toks[j])) continue;
      var name = toks[j].v, k = j + 1;
      if (isOp(toks[k], ':')) {
        var end = skipType(toks, k + 1);
        if (toks.slice(k + 1, end).some(function (t) { return t.k === 'id' && FLOAT_TYPES[t.v]; })) this.floats[name] = 1;
        k = end;
      }
      if (isOp(toks[k], '=')) {
        var stop = scan(toks, k + 1, function (t) { return t.k === 'nl' || isOp(t, ';'); });
        if (this.isFloatExpr(toks.slice(k + 1, stop))) this.floats[name] = 1;
      }
    }
  };

  // Turn a string token into a JS template literal (with interpolation parts converted).
  C.str = function (t) {
    if (!t.parts) return JSON.stringify(t.v);
    var self = this, out = '`';
    t.parts.forEach(function (p) {
      if (typeof p === 'string') out += p.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
      else out += '${__s(' + self.expr(lex(p.code, self.lang, t.sl)) + ')}';
    });
    return out + '`';
  };
  // Rust format strings: "{} is {name} {:?} {:.2}" + args → template literal.
  C.rustFmt = function (args, t) {
    if (!args.length) return '""';
    var f = args[0];
    if (f[0].k !== 'str' || f.length !== 1 || !f[0].parts || f[0].parts.length !== 1) this.fail('The first thing in println!(…) must be text in quotes, like println!("{}", x)', t);
    var s = f[0].parts[0], self = this, out = '`', ai = 1, m, re = /\{\{|\}\}|\{([A-Za-z_][A-Za-z0-9_]*)?(?::(\?|\.(\d+)))?\}|[^{}]+|[{}]/g;
    while ((m = re.exec(s))) {
      var x = m[0];
      if (x === '{{') { out += '{'; continue; }
      if (x === '}}') { out += '}'; continue; }
      if (x[0] === '{' && x.length > 1) {
        var code;
        if (m[1]) code = self.alias(m[1]);
        else {
          if (ai >= args.length) self.fail('println! has more {} than values. Add a value for each {}.', t);
          code = self.expr(args[ai++]);
        }
        out += '${' + (m[3] ? '__fixed(' + code + ', ' + m[3] + ')' : '__s(' + code + (m[2] === '?' ? ', 1' : '') + ')') + '}';
        continue;
      }
      out += x.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
    }
    if (ai < args.length) self.fail('println! has more values than {} in its text. Add a {} for each value.', t);
    return out + '`';
  };

  C.expr = function (toks) { return this.run(toks.slice(), true); };
  C.block = function (toks) {   // toks are the tokens inside { }
    this.scopes.push(this.pending || {});
    this.pending = null;
    var s = this.run(toks.slice());
    this.scopes.pop();
    return '{\n' + s + '\n}';
  };
  // A block used as a value (if/match/when expressions): its last line is returned.
  C.valueBlock = function (toks) {
    toks = trimNl(toks);
    var cut = -1, d = 0;
    for (var j = 0; j < toks.length; j++) {
      var t = toks[j];
      if (t.k === 'op' && OPEN[t.v]) d++;
      else if (t.k === 'op' && CLOSE[t.v]) { d--; if (d === 0 && t.v === '}' && toks[j + 1] && toks[j + 1].k === 'nl' && !isId(toks[j + 2], 'else')) cut = j; }
      if (d === 0 && (isOp(t, ';') || t.k === 'nl')) cut = j;
    }
    var head = toks.slice(0, cut + 1), tail = trimNl(toks.slice(cut + 1));
    if (tail.length && isOp(tail[tail.length - 1], ';')) tail.pop();
    if (tail.length && tail[0].k === 'id' && /^(let|val|var|const|for|while|loop|return|break|continue|fn|fun|func|use)$/.test(tail[0].v)) { head = toks; tail = []; }
    this.scopes.push(this.pending || {});
    this.pending = null;
    var s = this.run(head) + (tail.length ? '\nreturn (' + this.expr(tail) + ');' : '');
    this.scopes.pop();
    return '{\n' + s + '\n}';
  };

  // Branches for match / when / switch / if-expressions → if-chains (statement) or an IIFE (value).
  C.chain = function (subject, branches, asValue, t) {
    var self = this, v = '__m' + (++this.n), out = '';
    var cond = function (c) {
      if (c === 'else') return 'true';
      var ors = split(c, function (x) { return isOp(x, '|') || isOp(x, ','); });
      return ors.map(function (o) {
        var ri = scan(o, 0, function (x) { return x.k === 'op' && (x.v === '..' || x.v === '..=' || x.v === '...' || x.v === '..<'); });
        if (subject) {
          if (isId(o[0], 'in') && ri < o.length) o = o.slice(1), ri--;
          if (ri < o.length) {
            var incl = o[ri].v === '..=' || o[ri].v === '...' || (self.lang === 'kotlin' && o[ri].v === '..');
            return '(' + v + ' >= (' + self.expr(o.slice(0, ri)) + ') && ' + v + (incl ? ' <= (' : ' < (') + self.expr(o.slice(ri + 1)) + '))';
          }
          if (o.length === 1 && isId(o[0], '_')) return 'true';
          return '__eq(' + v + ', ' + self.expr(o) + ')';
        }
        return '(' + self.expr(o) + ')';
      }).join(' || ');
    };
    branches.forEach(function (b, i) {
      var head = b.cond === 'else' || (subject && b.cond.length === 1 && isId(b.cond[0], '_')) ? (i ? ' else ' : '') : (i ? ' else if (' : 'if (') + cond(b.cond) + ') ';
      if (head === '') head = 'if (true) ';
      var body = b.block ? (asValue ? self.valueBlock(b.body) : self.block(b.body)) : (asValue ? '{ return (' + self.expr(b.body) + '); }' : '{ ' + self.run(b.body.slice()) + ' }');
      out += head + body;
    });
    var pre = subject ? 'const ' + v + ' = (' + this.expr(subject) + ');\n' : '';
    return asValue ? '(() => {\n' + pre + out + '\nthrow new Error("No branch matched");\n})()' : '{\n' + pre + out + '\n}';
  };
  // Read "pattern -> body" / "pattern => body," / "case x: body" arms.
  C.arms = function (toks, style) {
    var out = [], i = 0, self = this;
    toks = trimNl(toks);
    while (i < toks.length) {
      while (i < toks.length && (toks[i].k === 'nl' || isOp(toks[i], ',') || isOp(toks[i], ';'))) i++;
      if (i >= toks.length) break;
      var arrow, cond;
      if (style === 'swift') {
        if (isId(toks[i], 'default')) { cond = 'else'; arrow = i + 1; }
        else {
          if (!isId(toks[i], 'case')) self.fail('Each part of a switch starts with case or default.', toks[i]);
          arrow = scan(toks, i + 1, function (t) { return isOp(t, ':'); });
          cond = toks.slice(i + 1, arrow);
        }
        if (!isOp(toks[arrow], ':')) self.fail('Put a : after each case.', toks[i]);
        var next = scan(toks, arrow + 1, function (t) { return isId(t, 'case') || isId(t, 'default'); });
        out.push({ cond: cond, body: trimNl(toks.slice(arrow + 1, next)), block: false });
        i = next;
        continue;
      }
      var sym = style === 'rust' ? '=>' : '->';
      arrow = scan(toks, i, function (t) { return isOp(t, sym); });
      if (arrow >= toks.length) self.fail('Each choice needs ' + sym + ' between the pattern and what to do.', toks[i]);
      cond = isId(toks[i], 'else') && arrow === i + 1 ? 'else' : toks.slice(i, arrow);
      var b = arrow + 1;
      while (toks[b] && toks[b].k === 'nl') b++;
      if (isOp(toks[b], '{')) {
        var e = match(toks, b);
        out.push({ cond: cond, body: toks.slice(b + 1, e), block: true });
        i = e + 1;
      } else {
        var end = scan(toks, b, function (t) { return t.k === 'nl' || isOp(t, ',') || isOp(t, ';'); });
        out.push({ cond: cond, body: toks.slice(b, end), block: false });
        i = end;
      }
    }
    return out;
  };
  // if / else if / else — as a statement or as a value.
  C.ifChain = function (toks, i, asValue) {
    var lang = this.lang, branches = [], self = this;
    for (;;) {
      var t = toks[i], cond, bodyStart;
      if (lang === 'kotlin') {
        if (!isOp(toks[i + 1], '(')) self.fail('In Kotlin the condition goes in brackets: if (x > 3)', t);
        var ce = match(toks, i + 1);
        cond = toks.slice(i + 2, ce);
        bodyStart = ce + 1;
      } else {
        var ob = scan(toks, i + 1, function (x) { return isOp(x, '{'); });
        if (ob >= toks.length) self.fail('This if needs { } around what it does.', t);
        cond = toks.slice(i + 1, ob);
        bodyStart = ob;
      }
      while (toks[bodyStart] && toks[bodyStart].k === 'nl') bodyStart++;
      var body, end;
      if (isOp(toks[bodyStart], '{')) { end = match(toks, bodyStart); body = { body: toks.slice(bodyStart + 1, end), block: true }; }
      else {
        end = scan(toks, bodyStart, function (x) { return x.k === 'nl' || isOp(x, ';') || isId(x, 'else'); }) - 1;
        body = { body: toks.slice(bodyStart, end + 1), block: false };
      }
      branches.push({ cond: cond, body: body.body, block: body.block });
      var k = end + 1;
      while (toks[k] && toks[k].k === 'nl' && (isId(toks[k + 1], 'else') || (toks[k + 1] && toks[k + 1].k === 'nl'))) k++;
      if (!isId(toks[k], 'else')) { return { code: self.chain(null, branches, asValue, t), next: k }; }
      k++;
      while (toks[k] && toks[k].k === 'nl') k++;
      if (isId(toks[k], 'if')) { i = k; continue; }
      if (isOp(toks[k], '{')) { var e2 = match(toks, k); branches.push({ cond: 'else', body: toks.slice(k + 1, e2), block: true }); return { code: self.chain(null, branches, asValue, t), next: e2 + 1 }; }
      var e3 = scan(toks, k, function (x) { return x.k === 'nl' || isOp(x, ';'); });
      branches.push({ cond: 'else', body: toks.slice(k, e3), block: false });
      return { code: self.chain(null, branches, asValue, t), next: e3 };
    }
  };
  // for loops: ranges become counting loops, anything else loops over the list.
  C.forLoop = function (pat, exprT, t) {
    var lang = this.lang, self = this, e = trimNl(exprT), rev = false, step = null;
    var tail = function (name) {   // (..).rev() / .reversed() / .step_by(n) at the end
      var n = e.length;
      if (n >= 4 && isOp(e[n - 4], '.') && isId(e[n - 3], name) && isOp(e[n - 2], '(') && isOp(e[n - 1], ')')) { e = e.slice(0, n - 4); return true; }
      return false;
    };
    if (tail('rev') || tail('reversed')) rev = true;
    var n = e.length;
    if (n >= 5 && isOp(e[n - 1], ')') && isId(e[n - 3] && e[n - 4], 'step_by')) { }
    var sb = scan(e, 0, function (x, j) { return isOp(x, '.') && isId(e[j + 1], 'step_by'); });
    if (sb < e.length) { var pe = match(e, sb + 2); step = e.slice(sb + 3, pe); e = e.slice(0, sb); }
    if (isOp(e[0], '(') && match(e, 0) === e.length - 1) e = e.slice(1, -1);
    if (lang === 'swift' && isId(e[0], 'stride') && isOp(e[1], '(')) {
      var args = split(e.slice(2, match(e, 1)), function (x) { return isOp(x, ','); });
      var get = function (lbl) { var a = args.filter(function (x) { return isId(x[0], lbl) && isOp(x[1], ':'); })[0]; return a ? a.slice(2) : null; };
      var from = get('from'), to = get('to'), thr = get('through'), by = get('by');
      if (!from || !(to || thr) || !by) self.fail('Use stride(from: 0, to: 10, by: 2)', t);
      return this.countLoop(pat, from, to || thr, !!thr, by, t);
    }
    var ks = scan(e, 0, function (x) { return isId(x, 'step'); });
    if (lang === 'kotlin' && ks < e.length) { step = e.slice(ks + 1); e = e.slice(0, ks); }
    var ri = scan(e, 0, function (x) { return x.k === 'op' && (x.v === '..' || x.v === '..=' || x.v === '...' || x.v === '..<'); });
    var ui = scan(e, 0, function (x) { return isId(x, 'until') || isId(x, 'downTo'); });
    if (ri < e.length || ui < e.length) {
      var at = ri < e.length ? ri : ui, op = e[at].v;
      var incl = op === '..=' || op === '...' || (lang === 'kotlin' && op === '..') || op === 'downTo';
      if (op === 'downTo') rev = true;
      if (rev && op !== 'downTo') return this.countLoop(pat, e.slice(at + 1), e.slice(0, at), incl, step, t, true, !incl);
      return this.countLoop(pat, e.slice(0, at), e.slice(at + 1), incl, step, t, rev);
    }
    var p = pat.filter(function (x) { return !isOp(x, '(') && !isOp(x, ')'); });
    var names = p.filter(function (x) { return x.k === 'id'; }).map(function (x) { return x.v; });
    var sc = {};
    names.forEach(function (x) { sc[x] = x; });
    var src = this.expr(e);
    this.pending = sc;
    return 'for (const ' + (names.length > 1 ? '[' + names.join(', ') + ']' : names[0]) + ' of __iter(' + (rev ? '[...__iter(' + src + ')].reverse()' : src) + ')) ';
  };
  C.countLoop = function (pat, a, b, incl, step, t, down, skipFirst) {
    var name = pat.filter(function (x) { return x.k === 'id'; })[0];
    if (!name) this.fail('A for loop needs a name for the counter, like: for i in 1..5', t);
    var v = name.v === '_' ? '__i' + (++this.n) : name.v;
    var sc = {}; sc[v] = v;
    var A = this.expr(a), B = this.expr(b), S = step ? this.expr(step) : '1', end = '__e' + (++this.n), st = '__s' + this.n;
    this.pending = sc;
    if (down) {
      // counting down: from A down to B (skipFirst when the range left out its top end, like (0..5).rev() → 4..0)
      return 'for (let ' + st + ' = (' + S + '), ' + end + ' = (' + B + '), ' + v + ' = (' + A + ')' + (skipFirst ? ' - 1' : '') + '; ' + v + ' >= ' + end + '; ' + v + ' -= ' + st + ') ';
    }
    // a negative step (stride(from: 10, to: 0, by: -2)) counts down
    return 'for (let ' + st + ' = (' + S + '), ' + end + ' = (' + B + '), ' + v + ' = (' + A + '); (' + st + ' > 0 ? ' + v + (incl ? ' <= ' : ' < ') + end + ' : ' + v + (incl ? ' >= ' : ' > ') + end + '); ' + v + ' += ' + st + ') ';
  };
  // A lambda / closure: Kotlin { a, b -> … } or { … it … }, Swift { a, b in … } or { $0 … }, Rust |a, b| …
  C.lambda = function (inner) {
    inner = trimNl(inner);
    var params = null, sym = this.lang === 'swift' ? 'in' : '->';
    var ai = scan(inner, 0, function (x) { return sym === 'in' ? isId(x, 'in') : isOp(x, '->'); });
    if (ai < inner.length && inner.slice(0, ai).every(function (x) { return x.k === 'id' || isOp(x, ',') || isOp(x, ':') || isOp(x, '(') || isOp(x, ')') || x.k === 'nl'; })) {
      params = inner.slice(0, ai).filter(function (x) { return x.k === 'id'; });
      if (this.lang === 'swift') {   // drop types: (x: Int) in
        var ps = split(inner.slice(0, ai).filter(function (x) { return !isOp(x, '(') && !isOp(x, ')'); }), function (x) { return isOp(x, ','); });
        params = ps.map(function (p) { return p[0]; });
      }
      inner = inner.slice(ai + 1);
    }
    var names = params ? params.map(function (p) { return p.v; }) : (this.lang === 'swift' ? ['$0', '$1', '$2'] : ['it']);
    var sc = {};
    names.forEach(function (x) { sc[x] = x; });
    this.pending = sc;
    return '((' + names.join(', ') + ') => ' + this.valueBlock(inner) + ')';
  };

  // The main walk over tokens.
  C.run = function (toks, isExpr) {
    var lang = this.lang, out = [], self = this, i = 0;
    toks = this.divPass(toks);
    var prevSig = function () { for (var k = out.length - 1; k >= 0; k--) if (out[k] !== '\n' && out[k] !== '') return out[k]; return null; };
    var valuePos = function () { var p = prevSig(); return p === '=' || p === 'return' || p === '(' || p === ',' || p === '=>' || p === ':' || p === '?' || p === '[' || p === '+' || p === null && isExpr; };
    while (i < toks.length) {
      var t = toks[i], nx = toks[i + 1];
      if (t.k === 'nl') { out.push('\n'); i++; continue; }
      if (t.k === 'str') { out.push(self.str(t)); out._call = undefined; i++; continue; }
      if (t.k === 'num') {
        var v = t.v;
        out.push(v + (isOp(nx, '.') && /^\d+$/.test(v) ? ' ' : ''));
        out._call = undefined;
        i++;
        continue;
      }
      if (t.k === 'op') {
        if (t.v === '{') {
          var e = match(toks, i);
          var inner = toks.slice(i + 1, e);
          var p = prevSig();
          // A trailing lambda / closure: list.forEach { … }, list.map { $0 * 2 }
          if ((lang === 'kotlin' || lang === 'swift') && p && out._call !== undefined && (/^[A-Za-z_$][\w$]*$/.test(p) || /\)$/.test(p))) {
            var lam = self.lambda(inner);
            if (/\)$/.test(p) && !/^[A-Za-z_$][\w$]*$/.test(p)) { var li2 = out.length - 1; while (out[li2] === '\n' || out[li2] === '') li2--; out[li2] = out[li2].slice(0, -1) + (out._args ? ', ' : '') + lam + ')'; }
            else out.push('(' + lam + ')');
            out._call = undefined;
          } else if ((lang === 'kotlin' || lang === 'swift') && valuePos()) {
            out.push(self.lambda(inner));
          } else out.push(self.block(inner));
          i = e + 1;
          continue;
        }
        if (t.v === '}') self.fail('There\'s an extra } here.', t);
        if (t.v === '!!') { i++; continue; }
        if (t.v === '?:') { out.push('??'); i++; continue; }
        if (t.v === '!' && lang === 'swift' && toks[i - 1] && (toks[i - 1].k === 'id' || isOp(toks[i - 1], ')') || isOp(toks[i - 1], ']'))) { i++; continue; }   // force unwrap x!
        if (t.v === '&' && lang === 'rust' && !(toks[i - 1] && ((toks[i - 1].k === 'id' && !/^(in|return|if|while|match|else|let|mut)$/.test(toks[i - 1].v)) || toks[i - 1].k === 'num' || isOp(toks[i - 1], ')') || isOp(toks[i - 1], ']')))) {
          i++;
          if (isId(toks[i], 'mut')) i++;
          continue;
        }
        if (t.v === '::') {
          if (isOp(nx, '<')) { i = skipType(toks, i + 2, { '(': 1 }) + (isOp(toks[skipType(toks, i + 2, { '(': 1 })], '>') ? 1 : 0); continue; }
          self.fail('Paths with :: like this aren\'t in the learning version of Rust.', t);
        }
        if (t.v === '..' || t.v === '..=' || t.v === '...' || t.v === '..<') self.fail('Ranges like a' + t.v + 'b work in for loops and match/when/switch here.', t);
        if (t.v === '|' && lang === 'rust' && valuePos()) {   // Rust closure |a, b| expr
          var pe2 = i + 1;
          while (pe2 < toks.length && !isOp(toks[pe2], '|')) pe2++;
          var names = toks.slice(i + 1, pe2).filter(function (x) { return x.k === 'id' && x.v !== 'mut'; });
          var ps = split(toks.slice(i + 1, pe2), function (x) { return isOp(x, ','); }).map(function (x) { return x.filter(function (y) { return y.k === 'id' && y.v !== 'mut'; })[0]; });
          var sc = {};
          ps.forEach(function (x) { if (x) sc[x.v] = x.v; });
          var bstart = pe2 + 1, body;
          if (isOp(toks[bstart], '{')) { var be = match(toks, bstart); self.pending = sc; body = self.valueBlock(toks.slice(bstart + 1, be)); i = be + 1; }
          else { var bend = scan(toks, bstart, function (x) { return isOp(x, ',') || isOp(x, ';') || x.k === 'nl'; }); self.scopes.push(sc); body = '(' + self.expr(toks.slice(bstart, bend)) + ')'; self.scopes.pop(); i = bend; }
          out.push('((' + ps.filter(Boolean).map(function (x) { return x.v; }).join(', ') + ') => ' + body + ')');
          continue;
        }
        if (t.v === '(' && out._call !== undefined) {
          var ce = match(toks, i);
          var args = split(toks.slice(i + 1, ce), function (x) { return isOp(x, ','); });
          out._call = undefined;
          var conv = args.map(function (a) {
            if (lang === 'swift' && a.length > 2 && a[0].k === 'id' && isOp(a[1], ':')) a = a.slice(2);   // argument labels
            if (lang === 'kotlin' && a.length > 2 && a[0].k === 'id' && isOp(a[1], '=') ) a = a.slice(2);  // named arguments
            if (a.length === 1 && a[0].k === 'op' && /^([-+*\/<>]|<=|>=)$/.test(a[0].v)) return '((a, b) => a ' + a[0].v + ' b)';
            return self.expr(a);
          });
          out.push('(' + conv.join(', ') + ')');
          out._args = conv.length;
          out._call = isOp(toks[ce + 1], '{') ? 1 : undefined;
          i = ce + 1;
          continue;
        }
        out.push(t.v === '->' ? '=>' : t.v);
        out._call = undefined;
        i++;
        continue;
      }
      // identifiers and keywords
      var w = t.v;
      out._call = undefined;
      if (lang === 'rust' && isOp(nx, '!')) {
        var mac = w;
        if (mac === 'vec') {
          var ve = match(toks, i + 2);
          var items = split(toks.slice(i + 3, ve), function (x) { return isOp(x, ','); });
          var semi = split(toks.slice(i + 3, ve), function (x) { return isOp(x, ';'); });
          out.push(semi.length === 2 ? 'Array.from({ length: ' + self.expr(semi[1]) + ' }, () => (' + self.expr(semi[0]) + '))' : '[' + items.map(function (a) { return self.expr(a); }).join(', ') + ']');
          i = ve + 1;
          continue;
        }
        if (!isOp(toks[i + 2], '(')) self.fail(mac + '! needs ( ) after it.', t);
        var me = match(toks, i + 2);
        var margs = split(toks.slice(i + 3, me), function (x) { return isOp(x, ','); });
        if (mac === 'println' || mac === 'eprintln') out.push('__println(' + self.rustFmt(margs, t) + ')');
        else if (mac === 'print' || mac === 'eprint') out.push('__print(' + self.rustFmt(margs, t) + ')');
        else if (mac === 'format') out.push(self.rustFmt(margs, t));
        else if (mac === 'panic') out.push('__panic(' + (margs.length ? self.rustFmt(margs, t) : '"explicit panic"') + ')');
        else if (mac === 'assert') out.push('__assert(' + self.expr(margs[0]) + ')');
        else self.fail(mac + '! isn\'t in the learning version of Rust. Try println!, print!, format! or vec!', t);
        i = me + 1;
        continue;
      }
      if (w === 'use' || w === 'import' || w === 'package') { i = scan(toks, i, function (x) { return x.k === 'nl' || isOp(x, ';'); }) + 1; continue; }
      if ((lang === 'rust' && (w === 'struct' || w === 'impl' || w === 'enum' || w === 'trait' || w === 'mod')) ||
          (lang === 'kotlin' && (w === 'class' || w === 'object' || w === 'interface' || w === 'enum')) ||
          (lang === 'swift' && (w === 'struct' || w === 'class' || w === 'enum' || w === 'protocol' || w === 'extension'))) {
        self.fail('`' + w + '` isn\'t in the learning version of ' + NAME[lang] + ' yet. It covers variables, maths, text, if, loops, functions and lists.', t);
      }
      if (w === 'let' || w === 'val' || w === 'var' || (w === 'const' && lang === 'kotlin' && isId(nx, 'val'))) {
        if (w === 'const') { i++; w = 'val'; }
        var j = i + 1, mut = w === 'var';
        if (lang === 'rust' && isId(toks[j], 'mut')) { mut = true; j++; }
        if (isOp(toks[j], '(')) {   // let (a, b) = …
          var de = match(toks, j);
          var dn = toks.slice(j + 1, de).filter(function (x) { return x.k === 'id' && x.v !== 'mut'; }).map(function (x) { return x.v; });
          dn.forEach(function (x) { self.scopes[self.scopes.length - 1][x] = x; });
          out.push((mut ? 'let ' : 'const ') + '[' + dn.join(', ') + ']');
          i = de + 1;
          continue;
        }
        if (!isId(toks[j])) self.fail('After ' + w + ' write a name, like: ' + w + ' score = 10', t);
        var name = toks[j].v, k = j + 1;
        if (isOp(toks[k], ':')) k = skipType(toks, k + 1, { '=': 1, ';': 1, '}': 1, ')': 1 });
        var js = self.declare(name);
        var decl = (lang === 'rust' ? (mut ? 'let ' : 'const ') : (mut ? 'let ' : 'const '));
        if (!isOp(toks[k], '=')) {   // declared now, given a value later
          out.push('let ' + js);
          self.scopes[self.scopes.length - 1][name] = js;
          i = k;
          continue;
        }
        // the value is worked out with the old names (Rust: let x = x + 1)
        var ve2 = scan(toks, k + 1, function (x) { return isOp(x, ';') || (x.k === 'nl' && lang !== 'rust'); });
        if (lang !== 'rust') {   // Kotlin/Swift: a value can continue on the next line after an operator
          while (ve2 < toks.length && toks[ve2].k === 'nl' && toks[ve2 - 1] && toks[ve2 - 1].k === 'op' && /^[-+*\/%=&|<>.,(]|&&|\|\|$/.test(toks[ve2 - 1].v) && toks[ve2 - 1].v !== ')') {
            ve2 = scan(toks, ve2 + 1, function (x) { return isOp(x, ';') || x.k === 'nl'; });
          }
        }
        var rhs = toks.slice(k + 1, ve2), rhsJs;
        if (isId(rhs[0], 'if') && !(rhs.length > 1 && lang === 'swift')) rhsJs = self.ifChain(rhs, 0, true).code;
        else rhsJs = self.expr(rhs);
        out.push(decl + js + ' = ' + rhsJs + ';');
        self.scopes[self.scopes.length - 1][name] = js;
        i = ve2;
        continue;
      }
      if (w === 'fn' || w === 'fun' || w === 'func') {
        if (!isId(nx)) self.fail('A function needs a name, like: ' + w + ' greet()', t);
        var fname = nx.v;
        if (fname === 'main') self.hasMain = true;
        var pi = i + 2;
        if (isOp(toks[pi], '<')) pi = skipType(toks, pi + 1, { '(': 1 }) + 1;
        if (!isOp(toks[pi], '(')) self.fail('A function needs ( ) after its name.', t);
        var pend = match(toks, pi);
        var params = split(toks.slice(pi + 1, pend), function (x) { return isOp(x, ','); }).map(function (p) {
          var ci = scan(p, 0, function (x) { return isOp(x, ':'); });
          var names2 = p.slice(0, ci).filter(function (x) { return x.k === 'id' && x.v !== 'mut' && x.v !== 'self' && x.v !== 'inout'; });
          if (!names2.length) self.fail('Each input of a function needs a name.', t);
          var nm = names2[names2.length - 1].v;   // Swift: (label name: Type) → name
          var di = scan(p, ci, function (x) { return isOp(x, '='); });
          return nm + (di < p.length ? ' = ' + self.expr(p.slice(di + 1)) : '');
        });
        var after = pend + 1;
        if (isOp(toks[after], ':') || isOp(toks[after], '->')) after = skipType(toks, after + 1, { '{': 1, '=': 1 });
        var sc2 = {};
        params.forEach(function (p) { var n2 = p.split(' ')[0]; sc2[n2] = n2; });
        if (isOp(toks[after], '=')) {   // Kotlin: fun sq(x: Int) = x * x
          var fe = scan(toks, after + 1, function (x) { return x.k === 'nl' || isOp(x, ';'); });
          self.scopes.push(sc2);
          out.push('function ' + fname + '(' + params.join(', ') + ') { return (' + self.expr(toks.slice(after + 1, fe)) + '); }');
          self.scopes.pop();
          i = fe;
          continue;
        }
        while (toks[after] && toks[after].k === 'nl') after++;
        if (!isOp(toks[after], '{')) self.fail('A function needs { } around its code.', t);
        var bend2 = match(toks, after);
        var bodyT = toks.slice(after + 1, bend2);
        self.pending = sc2;
        out.push('function ' + fname + '(' + params.join(', ') + ') ' + (lang === 'rust' ? self.valueBlock(bodyT) : self.block(bodyT)));
        i = bend2 + 1;
        continue;
      }
      if (w === 'if') {
        var ic = self.ifChain(toks, i, valuePos());
        out.push(ic.code);
        i = ic.next;
        continue;
      }
      if (w === 'while') {
        var cs, cb;
        if (lang === 'kotlin') { var we = match(toks, i + 1); cs = toks.slice(i + 2, we); cb = we + 1; }
        else { cb = scan(toks, i + 1, function (x) { return isOp(x, '{'); }); cs = toks.slice(i + 1, cb); }
        out.push('while (' + self.expr(cs) + ') ');
        i = cb;
        continue;
      }
      if (w === 'loop' && lang === 'rust') { out.push('while (true) '); i++; continue; }
      if (w === 'repeat' && lang === 'swift' && isOp(nx, '{')) {   // repeat { } while cond
        var re2 = match(toks, i + 1);
        var bl = self.block(toks.slice(i + 2, re2));
        var wi = re2 + 1;
        while (toks[wi] && toks[wi].k === 'nl') wi++;
        if (!isId(toks[wi], 'while')) self.fail('repeat { } needs while after it.', t);
        var we2 = scan(toks, wi + 1, function (x) { return x.k === 'nl' || isOp(x, ';'); });
        out.push('do ' + bl + ' while (' + self.expr(toks.slice(wi + 1, we2)) + ');');
        i = we2;
        continue;
      }
      if (w === 'repeat' && lang === 'kotlin' && isOp(nx, '(')) {   // repeat(3) { … it … }
        var rpe = match(toks, i + 1);
        var rb = rpe + 1;
        if (!isOp(toks[rb], '{')) self.fail('repeat(n) needs { } after it.', t);
        var rbe = match(toks, rb);
        var it = '__r' + (++self.n);
        self.pending = { it: it };
        out.push('for (let ' + it + ' = 0; ' + it + ' < (' + self.expr(toks.slice(i + 2, rpe)) + '); ' + it + '++) ' + self.block(toks.slice(rb + 1, rbe)));
        i = rbe + 1;
        continue;
      }
      if (w === 'for') {
        var pat, exprStart, bodyAt;
        if (lang === 'kotlin') {
          var fe2 = match(toks, i + 1);
          var hdr = toks.slice(i + 2, fe2);
          var ii = scan(hdr, 0, function (x) { return isId(x, 'in'); });
          pat = hdr.slice(0, ii);
          out.push(self.forLoop(pat, hdr.slice(ii + 1), t));
          i = fe2 + 1;
          continue;
        }
        var ii2 = scan(toks, i + 1, function (x) { return isId(x, 'in'); });
        bodyAt = scan(toks, ii2 + 1, function (x) { return isOp(x, '{'); });
        out.push(self.forLoop(toks.slice(i + 1, ii2), toks.slice(ii2 + 1, bodyAt), t));
        i = bodyAt;
        continue;
      }
      if ((w === 'match' && lang === 'rust') || (w === 'when' && lang === 'kotlin') || (w === 'switch' && lang === 'swift')) {
        var asVal = valuePos(), subj = null, ob2;
        if (lang === 'kotlin') {
          if (isOp(nx, '(')) { var se = match(toks, i + 1); subj = toks.slice(i + 2, se); ob2 = se + 1; } else ob2 = i + 1;
          while (toks[ob2] && toks[ob2].k === 'nl') ob2++;
        } else { ob2 = scan(toks, i + 1, function (x) { return isOp(x, '{'); }); subj = toks.slice(i + 1, ob2); }
        if (!isOp(toks[ob2], '{')) self.fail(w + ' needs { } with the choices inside.', t);
        var oe = match(toks, ob2);
        out.push(self.chain(subj, self.arms(toks.slice(ob2 + 1, oe), lang), asVal, t));
        i = oe + 1;
        continue;
      }
      if (lang === 'rust' && isOp(nx, '.') && isId(toks[i + 2], 'push_str') && isOp(toks[i + 3], '(')) {
        var pse = match(toks, i + 3);
        out.push('(' + self.alias(w) + ' += ' + self.expr(toks.slice(i + 4, pse)) + ')');
        i = pse + 1;
        continue;
      }
      if (lang === 'rust' && w === 'String' && isOp(nx, '::')) {
        if (isId(toks[i + 2], 'new')) { out.push('""'); i = match(toks, i + 3) + 1; continue; }
        if (isId(toks[i + 2], 'from')) { out.push('String'); i += 3; out._call = 1; continue; }
      }
      if (lang === 'rust' && w === 'Vec' && isOp(nx, '::') && isId(toks[i + 2], 'new')) { out.push('[]'); i = match(toks, i + 3) + 1; continue; }
      if (lang === 'rust' && (w === 'std' || w === 'io') && isOp(nx, '::')) {
        var si = scan(toks, i, function (x, j) { return isId(x, 'read_line'); });
        if (si < toks.length && isOp(toks[si + 1], '(')) {
          var rle = match(toks, si + 1);
          var target = toks.slice(si + 2, rle).filter(function (x) { return x.k === 'id' && x.v !== 'mut'; })[0];
          if (!target) self.fail('read_line needs a variable: read_line(&mut text)', t);
          out.push('(' + self.alias(target.v) + ' += __readline())');
          i = rle + 1;
          continue;
        }
        self.fail('Only std::io::stdin().read_line(…) is in the learning version of Rust.', t);
      }
      if (lang === 'kotlin' && (w === 'listOf' || w === 'mutableListOf' || w === 'arrayOf' || w === 'intArrayOf' || w === 'arrayListOf' || w === 'emptyList' || w === 'mutableSetOf' || w === 'setOf')) {
        var li = i + 1;
        if (isOp(toks[li], '<')) li = skipType(toks, li + 1, { '(': 1 }) + 1;
        if (!isOp(toks[li], '(')) self.fail(w + ' needs ( ) after it.', t);
        var le = match(toks, li);
        var litems = split(toks.slice(li + 1, le), function (x) { return isOp(x, ','); });
        out.push((/Set/.test(w) ? '__set' : '') + '[' + litems.map(function (a) { return self.expr(a); }).join(', ') + ']');
        i = le + 1;
        continue;
      }
      if (lang === 'kotlin' && (w === 'readln' || w === 'readLine') && isOp(nx, '(')) { out.push('__readln'); i++; out._call = 1; continue; }
      if (lang === 'swift' && w === 'readLine' && isOp(nx, '(')) { out.push('__readln'); i++; out._call = 1; continue; }
      if (lang === 'kotlin' && (w === 'println' || w === 'print') && isOp(nx, '(')) {
        var pe3 = match(toks, i + 1);
        var pa = toks.slice(i + 2, pe3);
        out.push((w === 'println' ? '__println(' : '__print(') + (pa.length ? '__s(' + self.expr(pa) + ')' : '""') + ')');
        i = pe3 + 1;
        continue;
      }
      if (lang === 'swift' && w === 'print' && isOp(nx, '(')) {
        var pe4 = match(toks, i + 1);
        var sargs = split(toks.slice(i + 2, pe4), function (x) { return isOp(x, ','); });
        var sep = '" "', term = '"\\n"', vals = [];
        sargs.forEach(function (a) {
          if (isId(a[0], 'separator') && isOp(a[1], ':')) sep = self.expr(a.slice(2));
          else if (isId(a[0], 'terminator') && isOp(a[1], ':')) term = self.expr(a.slice(2));
          else vals.push('__s(' + self.expr(a) + ')');
        });
        out.push('__swprint([' + vals.join(', ') + '], ' + sep + ', ' + term + ')');
        i = pe4 + 1;
        continue;
      }
      if (lang === 'swift' && (w === 'Int' || w === 'Double' || w === 'String' || w === 'Float' || w === 'Bool') && isOp(nx, '(')) { out.push('__' + w); out._call = 1; i++; continue; }
      if (lang === 'kotlin' && w === 'in' && !isExpr) { /* handled inside for/when */ }
      if (w === 'as' && lang === 'rust') { var ae = i + 1; if (toks[ae] && toks[ae].k === 'id') { var ty = toks[ae].v; out.push(/^[iu]/.test(ty) ? '|0' : ''); i = ae + 1; continue; } }
      if (w === 'mut' && lang === 'rust') { i++; continue; }
      if (w === 'nil') { out.push('null'); i++; continue; }
      if (w === 'null') { out.push('null'); i++; continue; }
      if (w === 'Unit') { out.push('undefined'); i++; continue; }
      var resolved = isOp(toks[i - 1], '.') ? w : self.alias(w);
      out.push(resolved);
      if (isOp(nx, '(') || (isOp(nx, '{') && (lang === 'kotlin' || lang === 'swift') && isOp(toks[i - 1], '.'))) out._call = 1;
      i++;
    }
    return out.join(' ').replace(/ \n /g, '\n');
  };

  /* ---------- Runtime (put in front of the translated code) ---------- */
  var RUNTIME = function (lang) {
    return [
      'let __pend = "";',
      'const __lang = ' + JSON.stringify(lang) + ';',
      'const __println = s => { console.log(__pend + s); __pend = ""; };',
      'const __print = s => { __pend += s; };',
      'const __swprint = (vals, sep, term) => { const s = vals.join(sep) + term; const parts = (__pend + s).split("\\n"); __pend = parts.pop(); parts.forEach(p => console.log(p)); };',
      'const __readln = () => { const x = prompt(); if (x === null && __lang === "kotlin") throw new Error("There\'s no more input to read. Add a line to the Input box."); return x; };',
      'const __readline = () => { const x = prompt(); return x === null ? "" : x + "\\n"; };',
      'const __div = (a, b) => { if (typeof a !== "number" || typeof b !== "number") return a / b; if (b === 0) throw new Error(__lang === "rust" ? "attempt to divide by zero" : "Division by zero"); const r = a / b; return Number.isInteger(a) && Number.isInteger(b) ? Math.trunc(r) : r; };',
      'const __fixed = (v, d) => Number(v).toFixed(d);',
      'const __panic = m => { throw new Error("panicked: " + m); };',
      'const __assert = c => { if (!c) throw new Error("assertion failed"); };',
      'const __eq = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => __eq(x, b[i])));',
      'const __iter = x => typeof x === "string" ? Array.from(x) : x instanceof Set ? [...x] : x;',
      'const __set = a => new Set(a);',
      'const __s = (v, dbg) => {',
      '  if (v === null || v === undefined) return __lang === "swift" ? "nil" : __lang === "rust" ? "()" : "null";',
      '  if (typeof v === "string") return dbg || (__lang === "swift" && dbg === 2) ? JSON.stringify(v) : v;',
      '  if (Array.isArray(v)) return "[" + v.map(x => typeof x === "string" ? (__lang === "kotlin" ? x : JSON.stringify(x)) : __s(x, 1)).join(", ") + "]";',
      '  if (v instanceof Set) return __s([...v]);',
      '  if (typeof v === "number" && !Number.isInteger(v)) return String(parseFloat(v.toPrecision(15)));',
      '  return String(v);',
      '};',
      'const __Int = x => { if (typeof x === "number") return Math.trunc(x); const n = Number(String(x).trim()); return /^[-+]?\\d+$/.test(String(x).trim()) ? n : null; };',
      'const __Double = x => { const n = Number(String(x).trim()); return isNaN(n) || String(x).trim() === "" ? null : n; };',
      'const __Float = __Double;',
      'const __String = x => __s(x);',
      'const __Bool = x => x === "true" ? true : x === "false" ? false : null;',
      // Methods the languages have that JavaScript doesn't: added for this run only, then taken away again.
      'const __undo = [];',
      'const __add = (proto, name, val, getter) => { const old = Object.getOwnPropertyDescriptor(proto, name); __undo.push(() => old ? Object.defineProperty(proto, name, old) : delete proto[name]);',
      '  Object.defineProperty(proto, name, getter ? { get: val, configurable: true } : { value: val, writable: true, configurable: true }); };',
      'const A = Array.prototype, S = String.prototype, N = Number.prototype, B = Boolean.prototype, St = Set.prototype;',
      '__add(A, "sum", function () { return this.reduce((a, b) => a + b, 0); });',
      '__add(A, "withIndex", function () { return this.map((v, i) => [i, v]); });',
      '__add(A, "enumerated", function () { return this.map((v, i) => [i, v]); });',
      '__add(A, "enumerate", function () { return this.map((v, i) => [i, v]); });',
      '__add(A, "contains", function (x) { return this.some(y => __eq(x, y)); });',
      '__add(S, "contains", function (x) { return this.includes(x); });',
      'if (__lang === "rust") {',
      '  [A, S].forEach(P => { __add(P, "len", function () { return this.length; }); __add(P, "is_empty", function () { return this.length === 0; }); });',
      '  __add(A, "iter", function () { return this; }); __add(S, "chars", function () { return Array.from(this); }); __add(A, "into_iter", function () { return this; });',
      '  __add(A, "max", function () { return this.length ? Math.max(...this) : null; }); __add(A, "min", function () { return this.length ? Math.min(...this) : null; });',
      '  __add(A, "rev", function () { return [...this].reverse(); }); __add(A, "collect", function () { return [...this]; }); __add(A, "count", function () { return this.length; });',
      '  __add(A, "sort", function () { A.sort.call(this, (a, b) => a < b ? -1 : a > b ? 1 : 0); }); ',
      '  __add(A, "pop", function () { return this.length ? A.splice.call(this, this.length - 1, 1)[0] : null; });',
      '  [A, S, N, B].forEach(P => { __add(P, "unwrap", function () { return this.valueOf(); }); __add(P, "expect", function () { return this.valueOf(); }); __add(P, "clone", function () { return Array.isArray(this) ? [...this] : this.valueOf(); }); });',
      '  __add(S, "to_string", function () { return String(this); }); __add(N, "to_string", function () { return __s(this.valueOf()); }); __add(B, "to_string", function () { return String(this.valueOf()); });',
      '  __add(S, "to_uppercase", function () { return this.toUpperCase(); }); __add(S, "to_lowercase", function () { return this.toLowerCase(); });',
      '  __add(S, "parse", function () { const t = this.trim(); const n = Number(t); if (t === "" || isNaN(n)) throw new Error("called `Result::unwrap()` on an `Err` value: ParseIntError { kind: InvalidDigit }"); return n; });',
      '  __add(S, "push_str", function () { throw new Error("push_str needs a mut String: use text = text + \\"more\\" here"); });',
      '  __add(N, "abs", function () { return Math.abs(this); }); __add(N, "pow", function (n) { return Math.pow(this, n); }); __add(N, "sqrt", function () { return Math.sqrt(this); });',
      '}',
      'if (__lang === "kotlin") {',
      '  __add(A, "size", function () { return this.length; }, true);',
      '  __add(A, "add", function (x) { this.push(x); return true; }); __add(A, "removeAt", function (i) { return this.splice(i, 1)[0]; });',
      '  __add(A, "remove", function (x) { const i = this.findIndex(y => __eq(x, y)); if (i < 0) return false; this.splice(i, 1); return true; });',
      '  __add(A, "first", function () { return this[0]; }); __add(A, "last", function () { return this[this.length - 1]; });',
      '  __add(A, "max", function () { return Math.max(...this); }); __add(A, "min", function () { return Math.min(...this); });',
      '  __add(A, "maxOrNull", function () { return this.length ? Math.max(...this) : null; }); __add(A, "minOrNull", function () { return this.length ? Math.min(...this) : null; });',
      '  __add(A, "sorted", function () { return [...this].sort((a, b) => a < b ? -1 : a > b ? 1 : 0); }); __add(A, "reversed", function () { return [...this].reverse(); });',
      '  __add(A, "sortedDescending", function () { return [...this].sort((a, b) => a < b ? 1 : a > b ? -1 : 0); });',
      '  __add(A, "joinToString", function (s) { return this.map(x => __s(x)).join(s === undefined ? ", " : s); });',
      '  [A, S].forEach(P => { __add(P, "isEmpty", function () { return this.length === 0; }); __add(P, "isNotEmpty", function () { return this.length > 0; }); });',
      '  __add(A, "count", function (f) { return f ? this.filter(f).length : this.length; }); __add(A, "average", function () { return this.reduce((a, b) => a + b, 0) / this.length; });',
      '  __add(A, "sumOf", function (f) { return this.reduce((a, b) => a + f(b), 0); }); __add(A, "toMutableList", function () { return [...this]; }); __add(A, "toList", function () { return [...this]; });',
      '  __add(A, "indices", function () { return this.map((v, i) => i); }, true); __add(A, "lastIndex", function () { return this.length - 1; }, true);',
      '  __add(S, "uppercase", function () { return this.toUpperCase(); }); __add(S, "lowercase", function () { return this.toLowerCase(); });',
      '  __add(S, "toInt", function () { const t = this.trim(); if (!/^[-+]?\\d+$/.test(t)) throw new Error("NumberFormatException: For input string: \\"" + this + "\\""); return Number(t); });',
      '  __add(S, "toDouble", function () { const n = Number(this.trim()); if (this.trim() === "" || isNaN(n)) throw new Error("NumberFormatException: For input string: \\"" + this + "\\""); return n; });',
      '  __add(S, "toIntOrNull", function () { const t = this.trim(); return /^[-+]?\\d+$/.test(t) ? Number(t) : null; });',
      '  __add(N, "toInt", function () { return Math.trunc(this); }); __add(N, "toDouble", function () { return +this; }); __add(N, "toString", function () { return __s(+this); });',
      '  __add(S, "reversed", function () { return Array.from(this).reverse().join(""); }); __add(S, "first", function () { return this[0]; }); __add(S, "last", function () { return this[this.length - 1]; });',
      '}',
      'if (__lang === "swift") {',
      '  [A, S].forEach(P => { __add(P, "count", function () { return Array.from(this).length; }, true); __add(P, "isEmpty", function () { return this.length === 0; }, true); });',
      '  __add(A, "first", function () { return this.length ? this[0] : null; }, true); __add(A, "last", function () { return this.length ? this[this.length - 1] : null; }, true);',
      '  __add(A, "append", function (x) { this.push(x); }); __add(A, "remove", function (i) { return this.splice(i, 1)[0]; }); __add(A, "removeLast", function () { return A.pop.call(this); });',
      '  __add(A, "insert", function (x, i) { this.splice(i, 0, x); });',
      '  __add(A, "max", function () { return this.length ? Math.max(...this) : null; }); __add(A, "min", function () { return this.length ? Math.min(...this) : null; });',
      '  __add(A, "sorted", function (f) { return [...this].sort(f ? (a, b) => f(a, b) ? -1 : f(b, a) ? 1 : 0 : (a, b) => a < b ? -1 : a > b ? 1 : 0); });',
      '  __add(A, "reversed", function () { return [...this].reverse(); }); __add(A, "joined", function (s) { return this.map(x => __s(x)).join(s === undefined ? "" : s); });',
      '  __add(A, "indices", function () { return this.map((v, i) => i); }, true);',
      '  __add(S, "uppercased", function () { return this.toUpperCase(); }); __add(S, "lowercased", function () { return this.toLowerCase(); });',
      '  __add(S, "hasPrefix", function (x) { return this.startsWith(x); }); __add(S, "hasSuffix", function (x) { return this.endsWith(x); });',
      '  __add(S, "reversed", function () { return Array.from(this).reverse(); });',
      '}'
    ].join('\n');
  };

  function compile(lang, code) {
    var toks = lex(String(code || ''), lang);
    var cv = new Conv(lang);
    cv.noteFloats(toks);
    var body = cv.run(toks);
    var start = lang === 'swift' ? '' : cv.hasMain ? '\nmain();' : '';
    if (lang !== 'swift' && !cv.hasMain && /\S/.test(code)) throw new LangError(lang === 'rust' ? 'A Rust program starts in fn main() { }. Put your code inside it.' : 'A Kotlin program starts in fun main() { }. Put your code inside it.');
    return RUNTIME(lang) + '\ntry {\n' + body + start + '\n} finally {\n  if (__pend) console.log(__pend);\n  __undo.reverse().forEach(f => f());\n}';
  }

  function fixError(lang, err) {
    if (!err) return err;
    var name = NAME[lang], m;
    if (/Assignment to constant variable/.test(err)) return lang === 'rust' ? 'cannot assign twice to an immutable variable. Use `let mut` if it needs to change.' :
      lang === 'kotlin' ? 'Val cannot be reassigned. Use `var` if it needs to change.' : 'Cannot assign to a `let` constant. Use `var` if it needs to change.';
    if ((m = err.match(/Identifier '(\w+)' has already been declared/))) return lang === 'kotlin' ? 'Conflicting declarations: `' + m[1] + '` is already declared.' : 'Invalid redeclaration of `' + m[1] + '`.';
    if ((m = err.match(/(\w+) is not defined/))) {
      var w = m[1].replace(/__\d+$/, '');
      return lang === 'rust' ? 'cannot find `' + w + '` in this scope. Check the spelling, and make it first with let.' :
        lang === 'kotlin' ? 'Unresolved reference: ' + w + '. Check the spelling, and make it first with val or var.' : 'Cannot find `' + w + '` in scope. Check the spelling, and make it first with let or var.';
    }
    if ((m = err.match(/(\w+(?:\.\w+)*) is not a function/))) return '`' + m[1].replace(/^.*\./, '') + '` isn\'t a function here (or isn\'t in the learning version of ' + name + ').';
    if (/Cannot read propert/.test(err)) return 'Something here is empty (' + (lang === 'swift' ? 'nil' : 'null') + '). ' + err.replace(/^[^:]*:\s*/, '');
    if (/SyntaxError|Unexpected token|Unexpected identifier|missing \)/.test(err)) return 'Something in this code isn\'t valid ' + name + ' (or it uses a part the learning version doesn\'t have yet). ' + err;
    return err.replace(/^Error:\s*/, '');
  }

  G.Langs = {
    compile: function (lang, code) {
      try { return { js: compile(lang, code) }; }
      catch (e) { if (e instanceof LangError) return { err: (e.line ? 'Line ' + e.line + ': ' : '') + e.message }; return { err: 'Error: ' + (e && e.message || e) }; }
    },
    fixError: fixError
  };
})();
