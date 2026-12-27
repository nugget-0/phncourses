/* Luau (Roblox's Lua) and GDScript (Godot), turned into languages the app already runs.
   Luau  -> Lua 5.3 (fengari): type annotations removed, += and friends, continue, `backtick {strings}`,
            for k, v in t do (no pairs needed), and Luau's extra library functions.
   GDScript -> Python (Pyodide): the Python code below rewrites the program tree so GDScript rules apply
            (5 / 2 is 2, print joins without spaces, true/false/null, members without self, arr.size()...). */
(function () {
  var G = typeof self !== 'undefined' ? self : window;

  /* ================= Luau ================= */
  function luauTokens(src) {
    var toks = [], i = 0, n = src.length, pre = '';
    var push = function (k, v) { toks.push({ k: k, v: v, pre: pre }); pre = ''; };
    while (i < n) {
      var c = src[i];
      if (/\s/.test(c)) { pre += c; i++; continue; }
      if (src.startsWith('--', i)) {
        var m = /^--\[(=*)\[/.exec(src.slice(i));
        var e;
        if (m) { var close = ']' + m[1] + ']'; e = src.indexOf(close, i); e = e < 0 ? n : e + close.length; }
        else { e = src.indexOf('\n', i); if (e < 0) e = n; }
        pre += src.slice(i, e); i = e; continue;
      }
      var lm = /^\[(=*)\[/.exec(src.slice(i));
      if (lm) { var cl = ']' + lm[1] + ']'; var e2 = src.indexOf(cl, i); e2 = e2 < 0 ? n : e2 + cl.length; push('str', src.slice(i, e2)); i = e2; continue; }
      if (c === '"' || c === "'") {
        var j = i + 1;
        while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
        push('str', src.slice(i, j + 1)); i = j + 1; continue;
      }
      if (c === '`') {
        var k = i + 1, parts = [], cur = '';
        while (k < n && src[k] !== '`') {
          if (src[k] === '\\') { cur += src[k] + src[k + 1]; k += 2; continue; }
          if (src[k] === '{') { var d = 0, q = k; for (; q < n; q++) { if (src[q] === '{') d++; else if (src[q] === '}') { d--; if (!d) break; } } parts.push(cur); cur = ''; parts.push({ e: src.slice(k + 1, q) }); k = q + 1; continue; }
          cur += src[k]; k++;
        }
        parts.push(cur);
        push('istr', parts); i = k + 1; continue;
      }
      var nm = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(\.\d*)?([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?)/.exec(src.slice(i));
      if (nm) { push('num', nm[0].replace(/_/g, '')); i += nm[0].length; continue; }
      var id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      if (id) { push('id', id[0]); i += id[0].length; continue; }
      var ops = ['...', '..=', '//=', '::', '==', '~=', '<=', '>=', '..', '//', '+=', '-=', '*=', '/=', '%=', '^=', '->'];
      var op = null;
      for (var o = 0; o < ops.length; o++) if (src.startsWith(ops[o], i)) { op = ops[o]; break; }
      if (!op) op = c;
      push('op', op); i += op.length;
    }
    toks.push({ k: 'eof', v: '', pre: pre });
    return toks;
  }
  var LUA_KW = { 'and': 1, 'break': 1, 'do': 1, 'else': 1, 'elseif': 1, 'end': 1, 'false': 1, 'for': 1, 'function': 1, 'if': 1, 'in': 1, 'local': 1, 'nil': 1, 'not': 1, 'or': 1, 'repeat': 1, 'return': 1, 'then': 1, 'true': 1, 'until': 1, 'while': 1, 'goto': 1, 'continue': 1 };
  var luaStr = function (s) { return '"' + s.replace(/\\(?![nt"'\\{}`])/g, '\\\\').replace(/\\([{}`])/g, '$1').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"'; };

  function luauToLua(src) {
    var T = luauTokens(src), out = [];
    var nl = function (t) { return /\n/.test(t.pre); };
    // skip a type, starting at index i (just after the ':' or '->'); returns the index after it
    var skipType = function (i, stops) {
      var d = 0;
      for (; i < T.length; i++) {
        var t = T[i];
        if (t.k === 'eof') return i;
        if (d === 0 && i > 0 && nl(t) && !(t.k === 'op' && (t.v === '|' || t.v === '&' || t.v === '?'))) {
          var prev = T[i - 1];
          if (!(prev.k === 'op' && (prev.v === '|' || prev.v === '&' || prev.v === '->' || prev.v === ',' && d > 0))) return i;
        }
        if (t.k === 'op' && (t.v === '(' || t.v === '{' || t.v === '[' || t.v === '<')) { d++; continue; }
        if (t.k === 'op' && (t.v === ')' || t.v === '}' || t.v === ']' || t.v === '>')) { if (d === 0) return i; d--; continue; }
        if (d === 0 && t.k === 'op' && stops[t.v]) return i;
        if (d === 0 && t.k === 'id' && LUA_KW[t.v] && t.v !== 'nil') return i;
      }
      return i;
    };
    var blocks = [], cont = 0;
    var i = 0;
    var emit = function (t, text) { out.push(t.pre + (text === undefined ? t.v : text)); };
    while (i < T.length) {
      var t = T[i];
      if (t.k === 'eof') { out.push(t.pre); break; }
      // type Foo = ...   export type Foo = ...
      if (t.k === 'id' && (t.v === 'type' || t.v === 'export' && T[i + 1].v === 'type') && T[i + (t.v === 'export' ? 2 : 1)].k === 'id' && (T[i + (t.v === 'export' ? 3 : 2)].v === '=' || T[i + (t.v === 'export' ? 3 : 2)].v === '<') && (i === 0 || nl(t) || T[i - 1].v === ';')) {
        out.push(t.pre.replace(/[^\n]/g, ''));
        var j = i + (t.v === 'export' ? 3 : 2);
        while (T[j].v !== '=') j++;
        j = skipType(j + 1, {});
        for (var z = i + 1; z < j; z++) out.push(T[z].pre.replace(/[^\n]/g, ''));
        i = j; continue;
      }
      // local a: number, b: string = ...
      if (t.k === 'id' && t.v === 'local' && T[i + 1].k === 'id' && T[i + 1].v !== 'function') {
        emit(t); i++;
        for (;;) {
          emit(T[i]); i++;
          if (T[i].v === ':' && T[i].k === 'op') { var e = skipType(i + 1, { '=': 1, ',': 1, ';': 1 }); for (var z2 = i; z2 < e; z2++) out.push(T[z2].pre.replace(/[^\n]/g, '')); i = e; }
          if (T[i].v === ',' && T[i + 1].k === 'id') { emit(T[i]); i++; continue; }
          break;
        }
        continue;
      }
      // function f(a: number, ...: string): number
      if (t.k === 'id' && t.v === 'function') {
        emit(t); i++;
        while (T[i].v !== '(' && T[i].k !== 'eof') {
          if (T[i].v === '<') { var e3 = skipType(i + 1, {}); i = e3 + 1; continue; }
          emit(T[i]); i++;
        }
        emit(T[i]); i++;
        while (T[i].v !== ')' && T[i].k !== 'eof') {
          if (T[i].k === 'op' && T[i].v === ':') { var e4 = skipType(i + 1, { ',': 1 }); i = e4; continue; }
          emit(T[i]); i++;
        }
        emit(T[i]); i++;
        if (T[i].k === 'op' && T[i].v === ':') { var e5 = skipType(i + 1, {}); for (var z3 = i; z3 < e5; z3++) out.push(T[z3].pre.replace(/[^\n]/g, '')); i = e5; }
        blocks.push({ k: 'func' });
        continue;
      }
      // for i: number = 1, 10 do   /   for k, v in t do  (no pairs() needed in Luau)
      if (t.k === 'id' && t.v === 'for') {
        emit(t); i++;
        while (T[i].k !== 'eof' && !(T[i].k === 'id' && (T[i].v === 'in' || T[i].v === 'do')) && !(T[i].k === 'op' && T[i].v === '=')) {
          if (T[i].k === 'op' && T[i].v === ':') { var e6 = skipType(i + 1, { ',': 1, '=': 1 }); i = e6; continue; }
          emit(T[i]); i++;
        }
        if (T[i].v === 'in') {
          emit(T[i]); i++;
          var s0 = i, d0 = 0, call = false;
          while (T[i].k !== 'eof' && !(T[i].k === 'id' && T[i].v === 'do' && d0 === 0)) { if (T[i].v === '(' || T[i].v === '{' || T[i].v === '[') { d0++; if (T[i].v === '(') call = true; } if (T[i].v === ')' || T[i].v === '}' || T[i].v === ']') d0--; if (T[i].v === ',' && d0 === 0) call = true; i++; }
          var exprToks = T.slice(s0, i);
          var exprTxt = exprToks.map(function (x) { return x.pre + (x.k === 'istr' ? '""' : x.v); }).join('');
          out.push(call ? exprTxt : ' __iter(' + exprTxt.replace(/^\s+/, '') + ')');
        }
        blocks.push({ k: 'loop', pendingDo: true, id: 0 });
        continue;
      }
      if (t.k === 'id') {
        switch (t.v) {
          case 'while': blocks.push({ k: 'loop', pendingDo: true }); break;
          case 'repeat': blocks.push({ k: 'repeat' }); break;
          case 'if': blocks.push({ k: 'if' }); break;
          case 'do': { var top = blocks[blocks.length - 1]; if (top && top.pendingDo) top.pendingDo = false; else blocks.push({ k: 'do' }); break; }
          case 'end': case 'until': {
            var b = blocks.pop();
            if (b && b.cont) out.push(t.pre + '::__cont' + b.cont + '::'), t = { pre: ' ', v: t.v };
            break;
          }
          case 'continue': {
            var nextT = T[i + 1];
            if (!(nextT.k === 'op' && (nextT.v === '=' || nextT.v === '(' || nextT.v === '.'))) {
              var loop = null;
              for (var q = blocks.length - 1; q >= 0; q--) { if (blocks[q].k === 'func') break; if (blocks[q].k === 'loop' || blocks[q].k === 'repeat') { loop = blocks[q]; break; } }
              if (!loop) throw new Error('Line ' + lineOf(T, i) + ': continue can only go inside a loop.');
              if (!loop.cont) loop.cont = ++cont;
              emit(t, 'goto __cont' + loop.cont); i++; continue;
            }
            break;
          }
        }
      }
      // x :: number   (type cast)
      if (t.k === 'op' && t.v === '::' && !(T[i + 1].k === 'id' && T[i + 2] && T[i + 2].v === '::')) { var e7 = skipType(i + 1, { ')': 1, ',': 1, '=': 1 }); i = e7; continue; }
      // `Hello {name}!`
      if (t.k === 'istr') {
        var pieces = t.v.map(function (p) { return typeof p === 'string' ? (p ? luaStr(p) : null) : 'tostring(' + luauToLua(p.e).trim() + ')'; }).filter(Boolean);
        emit(t, '(' + (pieces.length ? pieces.join(' .. ') : '""') + ')'); i++; continue;
      }
      // x += 1   s ..= "!"
      if (t.k === 'op' && /^(\+|-|\*|\/|\/\/|%|\^|\.\.)=$/.test(t.v)) {
        // find where the target starts
        var s1 = out.length - 1, depth = 0, k2 = i - 1;
        while (k2 >= 0) {
          var tk = T[k2];
          if (tk.k === 'op' && (tk.v === ']' || tk.v === ')')) depth++;
          else if (tk.k === 'op' && (tk.v === '[' || tk.v === '(')) depth--;
          if (depth === 0 && (nl(tk) || k2 === 0 || (T[k2 - 1].k === 'id' && LUA_KW[T[k2 - 1].v]) || T[k2 - 1].v === ';')) break;
          k2--;
        }
        var lhs = T.slice(k2, i).map(function (x, idx) { return (idx ? x.pre : '') + x.v; }).join('');
        var op = t.v.slice(0, -1);
        // the value runs to the end of the line
        var j2 = i + 1, d2 = 0;
        while (T[j2].k !== 'eof') {
          var x2 = T[j2];
          if (j2 > i + 1 && d2 === 0 && (nl(x2) || x2.v === ';' || (x2.k === 'id' && (x2.v === 'end' || x2.v === 'else' || x2.v === 'elseif' || x2.v === 'until')))) break;
          if (x2.v === '(' || x2.v === '{' || x2.v === '[') d2++;
          if (x2.v === ')' || x2.v === '}' || x2.v === ']') d2--;
          j2++;
        }
        var rhsToks = T.slice(i + 1, j2);
        var rhs = luauToLua(rhsToks.map(function (x) { return x.pre + (x.k === 'istr' ? '`' + x.v.map(function (p) { return typeof p === 'string' ? p : '{' + p.e + '}'; }).join('') + '`' : x.v); }).join('')).replace(/\s+$/, '');
        out.push(t.pre + '= ' + lhs + ' ' + op + ' (' + rhs.replace(/^\s+/, '') + ')');
        i = j2; continue;
      }
      emit(t); i++;
    }
    return out.join('');
  }
  function lineOf(T, i) { var n = 1; for (var k = 0; k <= i; k++) n += (T[k].pre.match(/\n/g) || []).length; return n; }

  // Luau's extra library, all on line 1 so line numbers stay the same
  var LUAU_PRELUDE = [
    'local __pairs = pairs',
    'function __iter(t) if type(t) == "function" then return t end return __pairs(t) end',
    'function typeof(v) return type(v) end',
    'table.find = function(t, v, init) for i = init or 1, #t do if t[i] == v then return i end end return nil end',
    'table.clear = function(t) for k in __pairs(t) do t[k] = nil end end',
    'table.clone = function(t) local c = {} for k, v in __pairs(t) do c[k] = v end return c end',
    'table.create = function(n, v) local t = {} for i = 1, n do t[i] = v end return t end',
    'string.split = function(s, sep) sep = sep or "," local out = {} if sep == "" then for i = 1, #s do out[i] = s:sub(i, i) end return out end local start = 1 while true do local a, b = s:find(sep, start, true) if not a then out[#out + 1] = s:sub(start) break end out[#out + 1] = s:sub(start, a - 1) start = b + 1 end return out end',
    'math.clamp = function(x, a, b) if x < a then return a elseif x > b then return b end return x end',
    'math.round = function(x) if x >= 0 then return math.floor(x + 0.5) end return math.ceil(x - 0.5) end',
    'math.sign = function(x) if x > 0 then return 1 elseif x < 0 then return -1 end return 0 end',
    'local __rawtostring = tostring',
    'function tostring(v) if math.type and math.type(v) == "float" and v == math.floor(v) and v > -1e15 and v < 1e15 then return string.format("%d", v) end return __rawtostring(v) end',
    'local __rawprint = print',
    'function print(...) local n = select("#", ...) local p = {} for i = 1, n do p[i] = tostring((select(i, ...))) end __rawprint(table.concat(p, " ")) end',
    'function warn(...) print(...) end',
    'task = { wait = function() return 0 end, spawn = function(f, ...) f(...) end, delay = function(t, f, ...) f(...) end }',
    'function wait() return 0 end',
    'function tick() return os.clock() end'
  ].join('; ') + '; ';

  G.Luau = {
    toLua: function (code) {
      try { return { lua: LUAU_PRELUDE + luauToLua(String(code || '')) }; }
      catch (e) { return { err: e.message }; }
    },
    fixError: function (err) {
      if (!err) return err;
      return String(err)
        .replace(/no visible label '__cont\d+' for goto/, 'continue can only go inside a loop')
        .replace(/__iter/g, 'pairs');
    }
  };

  /* ================= GDScript ================= */
  // Line by line: keep exactly one output line per input line, so error line numbers match.
  function gdToPython(src) {
    var lines = String(src || '').replace(/\r/g, '').split('\n');
    var out = [], stack = [], matchIndent = null, patIndent = null, inTriple = false;
    var indentOf = function (l) { return /^[ \t]*/.exec(l)[0].replace(/\t/g, '    ').length; };
    // change code outside strings and comments
    var codeMap = function (l, f) {
      var res = '', i = 0, seg = '';
      while (i < l.length) {
        var c = l[i];
        if (c === '#') { res += f(seg) + l.slice(i); return res; }
        if (c === '"' || c === "'") {
          res += f(seg); seg = '';
          var j = i + 1;
          while (j < l.length && l[j] !== c) { if (l[j] === '\\') j++; j++; }
          res += l.slice(i, j + 1); i = j + 1; continue;
        }
        seg += c; i++;
      }
      return res + f(seg);
    };
    var words = function (s) {
      return s
        .replace(/[&^](?=")/g, '')
        .replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')
        .replace(/&&/g, ' and ').replace(/\|\|/g, ' or ').replace(/!(?!=)/g, ' not ')
        .replace(/\bsuper\(/g, 'super().__init__(').replace(/\bsuper\./g, 'super().')
        .replace(/\bfunc\s*\(([^)]*)\)\s*(->\s*\w+\s*)?:\s*return\s+/g, function (m, ps) { return 'lambda ' + ps.split(',').map(function (p) { return p.replace(/:.*$/, '').trim(); }).filter(Boolean).join(', ') + ': '; })
        .replace(/\bfunc\s*\(([^)]*)\)\s*(->\s*\w+\s*)?:/g, function (m, ps) { return 'lambda ' + ps.split(',').map(function (p) { return p.replace(/:.*$/, '').trim(); }).filter(Boolean).join(', ') + ':'; })
        .replace(/\bassert\s*\(/g, '_gd_assert(');
    };
    var DEF = { 'int': '0', 'float': '0.0', 'String': '""', 'bool': 'False', 'Array': '[]', 'Dictionary': '{}', 'Vector2': 'Vector2()' };
    for (var n = 0; n < lines.length; n++) {
      var raw = lines[n];
      if (inTriple) { if (/"""/.test(raw)) inTriple = false; out.push(raw); continue; }
      if ((raw.match(/"""/g) || []).length % 2 === 1) inTriple = true;
      var trimmed = raw.trim();
      if (!trimmed || trimmed[0] === '#') { out.push(raw); continue; }
      var ind = indentOf(raw), pad = /^[ \t]*/.exec(raw)[0];
      while (stack.length && stack[stack.length - 1].indent >= ind) stack.pop();
      if (matchIndent !== null && ind <= matchIndent) { matchIndent = null; patIndent = null; }
      var inFunc = stack.some(function (s) { return s.k === 'def'; });
      var line = trimmed;
      // annotations
      line = line.replace(/^@(export|onready|export_range\([^)]*\)|export_enum\([^)]*\)|export_multiline|warning_ignore\([^)]*\))\s*/, '');
      if (/^@tool\b|^extends\b|^class_name\b|^signal\b|^@icon/.test(line)) { out.push(pad + 'pass' + (/^signal\b/.test(line) ? '' : '')); continue; }
      // match patterns
      if (matchIndent !== null && ind > matchIndent && (patIndent === null || ind === patIndent) && /:\s*(#.*)?$/.test(line)) {
        patIndent = ind;
        var pat = line.replace(/:\s*(#.*)?$/, '');
        pat = codeMap(pat, function (s) { return words(s).replace(/,/g, ' |').replace(/\bvar\s+/g, ''); });
        out.push(pad + 'case ' + pat + ':'); continue;
      }
      var m;
      if ((m = /^(static\s+)?func\s+(\w+)\s*\((.*)$/.exec(line))) {
        stack.push({ k: 'def', indent: ind });
        line = 'def ' + m[2] + '(' + m[3];
        out.push(pad + codeMap(line, words)); continue;
      }
      if ((m = /^class\s+(\w+)(\s+extends\s+(\w+))?\s*:(.*)$/.exec(line))) {
        stack.push({ k: 'class', indent: ind });
        out.push(pad + 'class ' + m[1] + (m[3] ? '(' + m[3] + ')' : '') + ':' + m[4]); continue;
      }
      if ((m = /^(var|const)\s+(\w+)\s*(:\s*([\w\[\]]+)\s*)?(:?=)?\s*(.*)$/.exec(line))) {
        var name = m[2], ty = m[4], hasInit = !!m[5], val = m[6];
        if (!hasInit && val && !/^#/.test(val)) { out.push(raw); continue; }
        var comment = '';
        var init = hasInit ? codeMap(val, words) : (DEF[(ty || '').replace(/\[.*$/, '')] || 'None');
        if (inFunc) out.push(pad + name + ' = _gd_var(' + init.replace(/\s*(#.*)?$/, '') + ')' + (/#/.test(init) ? '' : ''));
        else out.push(pad + name + (ty && m[5] !== ':=' ? ': "' + ty + '"' : '') + ' = ' + init);
        continue;
      }
      if ((m = /^for\s+(\w+)\s+in\s+(.*):\s*(#.*)?$/.exec(line))) {
        out.push(pad + 'for ' + m[1] + ' in _gd_iter(' + codeMap(m[2], words) + '):'); continue;
      }
      if (/^match\s+.*:\s*(#.*)?$/.test(line)) { matchIndent = ind; patIndent = null; out.push(pad + codeMap(line, words)); continue; }
      out.push(pad + codeMap(line, words));
    }
    return out.join('\n');
  }

  var GD_PY = String.raw`
import ast as _ast, json as _json, math as _math, random as _random, sys as _sys, __future__ as _fut, functools as _ft, traceback as _tb
_src = _json.loads(__SRC__)
class _GDError(Exception): pass
def _gd_num_str(v):
    if v == _math.inf: return "inf"
    if v == -_math.inf: return "-inf"
    if v != v: return "nan"
    return repr(v)
def _gd_str(*vals):
    def one(v):
        if v is None: return "<null>"
        if v is True: return "true"
        if v is False: return "false"
        if isinstance(v, float): return _gd_num_str(v)
        if isinstance(v, str): return v
        if isinstance(v, list): return "[" + ", ".join(_gd_repr(x) for x in v) + "]"
        if isinstance(v, dict): return "{ " + ", ".join(_gd_repr(k) + ": " + _gd_repr(x) for k, x in v.items()) + " }" if v else "{  }"
        f = getattr(v, "_to_string", None)
        if f: return f()
        if callable(v): return "Callable"
        return "<" + type(v).__name__ + "#" + str(id(v) % 100000) + ">"
    return "".join(one(v) for v in vals)
def _gd_repr(v): return '"' + v + '"' if isinstance(v, str) else _gd_str(v)
def _gd_print(*a): _sys.stdout.write(_gd_str(*a) + "\n")
def _gd_prints(*a): _sys.stdout.write(" ".join(_gd_str(x) for x in a) + "\n")
def _gd_printt(*a): _sys.stdout.write("\t".join(_gd_str(x) for x in a) + "\n")
def _gd_var(v): return v
def _gd_assert(c, msg="Assertion failed."):
    if not c: raise _GDError("Assertion failed: " + msg if msg != "Assertion failed." else msg)
def _isint(v): return isinstance(v, int) and not isinstance(v, bool)
def _gd_div(a, b):
    if _isint(a) and _isint(b):
        if b == 0: raise _GDError("Division by zero error in operator '/'.")
        q = abs(a) // abs(b)
        return q if (a >= 0) == (b >= 0) else -q
    if b == 0 and isinstance(b, (int, float)) and not isinstance(a, Vector2):
        return _math.nan if a == 0 else (_math.inf if a > 0 else -_math.inf)
    return a / b
def _gd_mod(a, b):
    if isinstance(a, str): return a % (tuple(b) if isinstance(b, list) else (b,))
    if _isint(a) and _isint(b):
        if b == 0: raise _GDError("Division by zero error in operator '%'.")
        r = abs(a) % abs(b)
        return r if a >= 0 else -r
    raise _GDError("Invalid operands '" + _gd_tn(a) + "' and '" + _gd_tn(b) + "' in operator '%'. Use fmod() for decimals.")
def _gd_tn(v):
    if v is None: return "Nil"
    if isinstance(v, bool): return "bool"
    if isinstance(v, int): return "int"
    if isinstance(v, float): return "float"
    if isinstance(v, str): return "String"
    if isinstance(v, list): return "Array"
    if isinstance(v, dict): return "Dictionary"
    return type(v).__name__
def _gd_iter(v):
    if _isint(v): return range(v)
    if isinstance(v, float): return range(int(v))
    return v
class Vector2:
    def __init__(self, x=0.0, y=0.0): self.x = float(x); self.y = float(y)
    def __add__(s, o): return Vector2(s.x + o.x, s.y + o.y)
    def __sub__(s, o): return Vector2(s.x - o.x, s.y - o.y)
    def __mul__(s, k): return Vector2(s.x * k.x, s.y * k.y) if isinstance(k, Vector2) else Vector2(s.x * k, s.y * k)
    __rmul__ = __mul__
    def __truediv__(s, k): return Vector2(s.x / k, s.y / k)
    def __neg__(s): return Vector2(-s.x, -s.y)
    def __eq__(s, o): return isinstance(o, Vector2) and s.x == o.x and s.y == o.y
    def length(s): return _math.hypot(s.x, s.y)
    def normalized(s):
        l = s.length()
        return Vector2(s.x / l, s.y / l) if l else Vector2()
    def distance_to(s, o): return (o - s).length()
    def dot(s, o): return s.x * o.x + s.y * o.y
    def _to_string(s): return "(" + _gd_num_str(s.x) + ", " + _gd_num_str(s.y) + ")"
Vector2.ZERO = Vector2(); Vector2.ONE = Vector2(1, 1); Vector2.UP = Vector2(0, -1); Vector2.DOWN = Vector2(0, 1); Vector2.LEFT = Vector2(-1, 0); Vector2.RIGHT = Vector2(1, 0)
def _to_int(s):
    t = str(s).strip()
    try: return int(t)
    except ValueError:
        try: return int(float(t))
        except ValueError:
            import re
            d = re.sub(r"[^0-9-]", "", t)
            return int(d) if d not in ("", "-") else 0
def _to_float(s):
    try: return float(str(s).strip())
    except ValueError: return 0.0
def _cap(s):
    import re
    words = re.sub(r"([a-z])([A-Z])", r"\1 \2", s).replace("_", " ").split()
    return " ".join(w[:1].upper() + w[1:].lower() for w in words)
def _gd_cmp(f):
    return _ft.cmp_to_key(lambda a, b: -1 if f(a, b) else (1 if f(b, a) else 0))
def _gd_bad_index(arr, i):
    raise _GDError("Out of bounds get index '" + str(i) + "' (on base: 'Array')")
_STR = {
    "length": len, "to_upper": str.upper, "to_lower": str.lower, "begins_with": str.startswith, "ends_with": str.endswith,
    "contains": lambda s, x: x in s, "find": lambda s, x, f=0: s.find(x, f), "rfind": lambda s, x: s.rfind(x), "replace": lambda s, a, b: s.replace(a, b),
    "split": lambda s, d="", allow_empty=True, mx=0: ([c for c in s] if d == "" else ([x for x in s.split(d)] if allow_empty else [x for x in s.split(d) if x])),
    "strip_edges": lambda s, l=True, r=True: s.strip(), "substr": lambda s, f, l=-1: s[f:] if l < 0 else s[f:f + l],
    "to_int": _to_int, "to_float": _to_float, "is_valid_int": lambda s: s.strip().lstrip("+-").isdigit(), "is_valid_float": lambda s: _to_float(s) != 0.0 or s.strip() in ("0", "0.0"),
    "capitalize": _cap, "repeat": lambda s, n: s * n, "reverse": lambda s: s[::-1], "left": lambda s, n: s[:n] if n >= 0 else s[:n], "right": lambda s, n: s[-n:] if n > 0 else s[-n:],
    "count": lambda s, x: s.count(x), "join": lambda s, arr: s.join(_gd_str(x) for x in arr), "is_empty": lambda s: len(s) == 0, "pad_zeros": lambda s, n: s.zfill(n),
    "lpad": lambda s, n, c=" ": s.rjust(n, c), "rpad": lambda s, n, c=" ": s.ljust(n, c), "unicode_at": lambda s, i: ord(s[i]), "to_lower": str.lower, "trim_prefix": lambda s, p: s[len(p):] if s.startswith(p) else s,
    "trim_suffix": lambda s, p: s[:-len(p)] if p and s.endswith(p) else s, "md5_text": lambda s: s, "format": lambda s, d: s.format(**d) if isinstance(d, dict) else s.format(*d)
}
def _arr_erase(a, v):
    if v in a: a.remove(v)
def _arr_remove_at(a, i):
    if not (-len(a) <= i < len(a)): raise _GDError("Out of bounds index '" + str(i) + "' in remove_at()")
    del a[i]
def _arr_pop(a, front=False):
    if not a: return None
    return a.pop(0) if front else a.pop()
def _arr_sort(a): a.sort(key=lambda v: (0, v) if isinstance(v, (int, float)) else (1, str(v)))
def _arr_reduce(a, f, *init):
    it = list(a)
    if init: acc = init[0]
    else:
        if not it: return None
        acc = it.pop(0)
    for x in it: acc = f(acc, x)
    return acc
_ARR = {
    "size": len, "append": lambda a, v: a.append(v), "push_back": lambda a, v: a.append(v), "push_front": lambda a, v: a.insert(0, v),
    "pop_back": lambda a: _arr_pop(a), "pop_front": lambda a: _arr_pop(a, True), "front": lambda a: a[0] if a else None, "back": lambda a: a[-1] if a else None,
    "has": lambda a, v: v in a, "find": lambda a, v, f=0: a.index(v, f) if v in a[f:] else -1, "erase": _arr_erase, "remove_at": _arr_remove_at,
    "insert": lambda a, i, v: a.insert(i, v), "sort": _arr_sort, "sort_custom": lambda a, f: a.sort(key=_gd_cmp(f)), "reverse": lambda a: a.reverse(),
    "is_empty": lambda a: len(a) == 0, "clear": lambda a: a.clear(), "slice": lambda a, b, e=2**31: a[b:e], "duplicate": lambda a, deep=False: _json.loads(_json.dumps(a)) if deep else list(a),
    "map": lambda a, f: [f(x) for x in a], "filter": lambda a, f: [x for x in a if f(x)], "reduce": _arr_reduce, "max": lambda a: max(a) if a else None, "min": lambda a: min(a) if a else None,
    "count": lambda a, v: a.count(v), "pick_random": lambda a: _random.choice(a) if a else None, "shuffle": lambda a: _random.shuffle(a), "any": lambda a, f: any(f(x) for x in a),
    "all": lambda a, f: all(f(x) for x in a), "append_array": lambda a, b: a.extend(b), "fill": lambda a, v: a.__setitem__(slice(None), [v] * len(a)), "resize": lambda a, n: a.extend([None] * (n - len(a))) if n > len(a) else a.__delitem__(slice(n, None)),
    "sum": lambda a: sum(a)
}
def _dict_erase(d, k):
    had = k in d
    d.pop(k, None)
    return had
_DICT = {
    "size": len, "has": lambda d, k: k in d, "keys": lambda d: list(d.keys()), "values": lambda d: list(d.values()), "erase": _dict_erase,
    "get": lambda d, k, default=None: d.get(k, default), "is_empty": lambda d: len(d) == 0, "merge": lambda d, o, ow=False: [d.__setitem__(k, v) for k, v in o.items() if ow or k not in d] and None,
    "clear": lambda d: d.clear(), "duplicate": lambda d, deep=False: dict(d), "has_all": lambda d, ks: all(k in d for k in ks), "find_key": lambda d, v: next((k for k, x in d.items() if x == v), None)
}
def _gd_m(o, name, *args):
    if isinstance(o, str): f = _STR.get(name)
    elif isinstance(o, list): f = _ARR.get(name)
    elif isinstance(o, dict): f = _DICT.get(name)
    else: f = None
    if f: return f(o, *args)
    if name == "new" and isinstance(o, type): return o(*args)
    if name in ("call", "callv") and callable(o): return o(*args) if name == "call" else o(*args[0])
    a = getattr(o, name, None)
    if a is None or not callable(a):
        raise _GDError("Invalid call. Nonexistent function '" + name + "' in base '" + _gd_tn(o) + "'.")
    return a(*args)
def _gd_is(v, t):
    if t is int: return _isint(v)
    if t is float: return isinstance(v, float)
    if t is _gd_str or t is str: return isinstance(v, str)
    if t is bool: return isinstance(v, bool)
    if t is list: return isinstance(v, list)
    if t is dict: return isinstance(v, dict)
    return isinstance(v, t)
def _gd_round(x): return float(_math.floor(x + 0.5)) if x >= 0 else -float(_math.floor(-x + 0.5))
def _gd_int(x):
    if isinstance(x, str): return _to_int(x)
    return int(x)
def _gd_float(x):
    if isinstance(x, str): return _to_float(x)
    return float(x)
class _OS:
    @staticmethod
    def read_string_from_stdin(*a):
        try: return input()
        except EOFError: return ""
    @staticmethod
    def get_name(): return "Android"
_gd_env = {
    "print": _gd_print, "prints": _gd_prints, "printt": _gd_printt, "print_rich": _gd_print, "push_error": _gd_print, "push_warning": _gd_print, "printerr": _gd_print,
    "str": _gd_str, "int": _gd_int, "float": _gd_float, "bool": bool, "len": len, "range": range, "abs": abs, "absi": abs, "absf": abs,
    "min": min, "max": max, "mini": min, "maxi": max, "minf": min, "maxf": max, "clamp": lambda x, a, b: a if x < a else (b if x > b else x), "clampi": lambda x, a, b: a if x < a else (b if x > b else x), "clampf": lambda x, a, b: a if x < a else (b if x > b else x),
    "floor": lambda x: float(_math.floor(x)), "floori": lambda x: _math.floor(x), "ceil": lambda x: float(_math.ceil(x)), "ceili": lambda x: _math.ceil(x),
    "round": _gd_round, "roundi": lambda x: int(_gd_round(x)), "sqrt": lambda x: _math.sqrt(x), "pow": lambda a, b: float(a) ** b, "sin": _math.sin, "cos": _math.cos, "tan": _math.tan,
    "fmod": _math.fmod, "posmod": lambda a, b: a % b, "sign": lambda x: (x > 0) - (x < 0), "lerp": lambda a, b, t: a + (b - a) * t, "snapped": lambda x, s: round(x / s) * s if s else x,
    "is_equal_approx": lambda a, b: abs(a - b) < 1e-5, "randi": lambda: _random.randint(0, 2**32 - 1), "randf": _random.random, "randi_range": _random.randint, "randf_range": _random.uniform, "randomize": lambda: None,
    "PI": _math.pi, "TAU": _math.tau, "INF": _math.inf, "NAN": _math.nan, "Vector2": Vector2, "String": _gd_str, "Array": list, "Dictionary": dict, "OS": _OS, "Callable": object,
    "_gd_var": _gd_var, "_gd_div": _gd_div, "_gd_mod": _gd_mod, "_gd_m": _gd_m, "_gd_iter": _gd_iter, "_gd_is": _gd_is, "_gd_assert": _gd_assert,
    "type_string": lambda t: str(t), "typeof": lambda v: _gd_tn(v), "char": chr, "ord": ord, "len": len, "deg_to_rad": _math.radians, "rad_to_deg": _math.degrees, "wrapi": lambda v, a, b: a + (v - a) % (b - a)
}
class _T(_ast.NodeTransformer):
    def __init__(self, module_names):
        self.module_names = module_names
        self.cls = None
        self.locals = set()
        self.members = set()
    def visit_Module(self, node):
        self.generic_visit(node)
        return node
    def _locals(self, fn):
        names = set(a.arg for a in fn.args.args + fn.args.kwonlyargs)
        if fn.args.vararg: names.add(fn.args.vararg.arg)
        for n in _ast.walk(fn):
            if isinstance(n, _ast.Assign) and isinstance(n.value, _ast.Call) and isinstance(n.value.func, _ast.Name) and n.value.func.id == "_gd_var":
                for t in n.targets:
                    if isinstance(t, _ast.Name): names.add(t.id)
            if isinstance(n, (_ast.For, _ast.comprehension)) and isinstance(n.target, _ast.Name): names.add(n.target.id)
            if isinstance(n, _ast.Lambda):
                for a in n.args.args: names.add(a.arg)
        return names
    def visit_ClassDef(self, node):
        prev = (self.cls, self.members)
        fields = []
        body = []
        members = set()
        for st in node.body:
            if isinstance(st, (_ast.Assign, _ast.AnnAssign)):
                tgt = st.targets[0] if isinstance(st, _ast.Assign) else st.target
                if isinstance(tgt, _ast.Name):
                    members.add(tgt.id)
                    fields.append(_ast.Assign(targets=[_ast.Attribute(value=_ast.Name(id="self", ctx=_ast.Load()), attr=tgt.id, ctx=_ast.Store())], value=st.value or _ast.Constant(None)))
                    continue
            if isinstance(st, _ast.FunctionDef): members.add(st.name if st.name != "_init" else "__init__")
            body.append(st)
        # inherited members
        for b in node.bases:
            if isinstance(b, _ast.Name) and b.id in _class_members: members |= _class_members[b.id]
        _class_members[node.name] = members
        self.cls = node.name
        self.members = members
        has_init = False
        for st in body:
            if isinstance(st, _ast.FunctionDef):
                if st.name == "_init": st.name = "__init__"
                if st.name == "__init__": has_init = True
        fname = "_gd_fields_" + node.name
        fdef = _ast.FunctionDef(name=fname, args=_ast.arguments(posonlyargs=[], args=[_ast.arg(arg="self")], kwonlyargs=[], kw_defaults=[], defaults=[]), body=[self.visit(f) for f in fields] or [_ast.Pass()], decorator_list=[], returns=None, type_params=[])
        call_fields = _ast.Expr(_ast.Call(func=_ast.Attribute(value=_ast.Name(id="self", ctx=_ast.Load()), attr=fname, ctx=_ast.Load()), args=[], keywords=[]))
        new_body = [fdef]
        for st in body:
            if isinstance(st, _ast.FunctionDef):
                st = self.method(st)
                if st.name == "__init__": st.body.insert(0, call_fields)
            else: st = self.visit(st)
            new_body.append(st)
        if not has_init:
            sup = [_ast.Expr(_ast.Call(func=_ast.Attribute(value=_ast.Call(func=_ast.Name(id="super", ctx=_ast.Load()), args=[], keywords=[]), attr="__init__", ctx=_ast.Load()), args=[_ast.Starred(value=_ast.Name(id="a", ctx=_ast.Load()), ctx=_ast.Load())], keywords=[]))] if node.bases else []
            new_body.append(_ast.FunctionDef(name="__init__", args=_ast.arguments(posonlyargs=[], args=[_ast.arg(arg="self")], vararg=_ast.arg(arg="a"), kwonlyargs=[], kw_defaults=[], defaults=[]), body=sup + [call_fields], decorator_list=[], returns=None, type_params=[]))
        node.body = new_body
        self.cls, self.members = prev
        return node
    def method(self, fn):
        if not (fn.args.args and fn.args.args[0].arg == "self"):
            fn.args.args.insert(0, _ast.arg(arg="self"))
        prev = self.locals
        self.locals = self._locals(fn)
        fn.body = [self.visit(s) for s in fn.body]
        self.locals = prev
        return fn
    def visit_FunctionDef(self, fn):
        if self.cls is not None and fn.args.args and fn.args.args[0].arg == "self": return self.method(fn)
        prev = self.locals
        self.locals = self._locals(fn)
        assigned = set()
        for n in _ast.walk(fn):
            if isinstance(n, _ast.Name) and isinstance(n.ctx, _ast.Store): assigned.add(n.id)
        glob = sorted(x for x in assigned if x in self.module_names and x not in self.locals)
        fn.body = [self.visit(s) for s in fn.body]
        if glob: fn.body.insert(0, _ast.Global(names=glob))
        self.locals = prev
        return fn
    def visit_Name(self, node):
        if self.cls is not None and node.id in self.members and node.id not in self.locals and node.id != "self":
            return _ast.copy_location(_ast.Attribute(value=_ast.Name(id="self", ctx=_ast.Load()), attr=node.id, ctx=node.ctx), node)
        return node
    def visit_Call(self, node):
        self.generic_visit(node)
        if isinstance(node.func, _ast.Name) and node.func.id == "_gd_var" and node.args: return node.args[0]
        if isinstance(node.func, _ast.Attribute):
            return _ast.copy_location(_ast.Call(func=_ast.Name(id="_gd_m", ctx=_ast.Load()), args=[node.func.value, _ast.Constant(node.func.attr)] + node.args, keywords=node.keywords), node)
        return node
    def visit_BinOp(self, node):
        self.generic_visit(node)
        if isinstance(node.op, _ast.Div): return _ast.copy_location(_ast.Call(func=_ast.Name(id="_gd_div", ctx=_ast.Load()), args=[node.left, node.right], keywords=[]), node)
        if isinstance(node.op, _ast.Mod): return _ast.copy_location(_ast.Call(func=_ast.Name(id="_gd_mod", ctx=_ast.Load()), args=[node.left, node.right], keywords=[]), node)
        return node
    def visit_AugAssign(self, node):
        self.generic_visit(node)
        if isinstance(node.op, (_ast.Div, _ast.Mod)):
            fn = "_gd_div" if isinstance(node.op, _ast.Div) else "_gd_mod"
            load = _ast.parse(_ast.unparse(node.target), mode="eval").body
            load = self.visit(load)
            return _ast.copy_location(_ast.Assign(targets=[node.target], value=_ast.Call(func=_ast.Name(id=fn, ctx=_ast.Load()), args=[load, node.value], keywords=[])), node)
        return node
    def visit_Compare(self, node):
        self.generic_visit(node)
        if len(node.ops) == 1 and isinstance(node.ops[0], (_ast.Is, _ast.IsNot)) and not (isinstance(node.comparators[0], _ast.Constant)):
            call = _ast.Call(func=_ast.Name(id="_gd_is", ctx=_ast.Load()), args=[node.left, node.comparators[0]], keywords=[])
            return _ast.copy_location(call if isinstance(node.ops[0], _ast.Is) else _ast.UnaryOp(op=_ast.Not(), operand=call), node)
        return node
_class_members = {}
def _gd_friendly(e):
    m = str(e)
    if isinstance(e, NameError):
        n = m.split("'")[1] if "'" in m else m
        return "Identifier \"" + n + "\" not declared in the current scope."
    if isinstance(e, IndexError): return "Out of bounds get index (on base: 'Array')"
    if isinstance(e, KeyError): return "Invalid access to key " + m + " on a base object of type 'Dictionary'."
    if isinstance(e, TypeError):
        if "can only concatenate str" in m or "unsupported operand" in m:
            return "Invalid operands in operator. To join text and numbers, use str(): \"Score: \" + str(score)"
        return m
    if isinstance(e, RecursionError): return "Stack overflow (a function kept calling itself)."
    if isinstance(e, SyntaxError): return "Parse Error: " + (e.msg or m)
    if isinstance(e, ZeroDivisionError): return "Division by zero error."
    return m
try:
    _tree = _ast.parse(_src, "<gdscript>")
    _mods = set()
    for _st in _tree.body:
        if isinstance(_st, _ast.Assign):
            for _t in _st.targets:
                if isinstance(_t, _ast.Name): _mods.add(_t.id)
        if isinstance(_st, _ast.AnnAssign) and isinstance(_st.target, _ast.Name): _mods.add(_st.target.id)
    _tree = _T(_mods).visit(_tree)
    _ast.fix_missing_locations(_tree)
    _env = dict(_gd_env)
    _sys.setrecursionlimit(900)
    exec(compile(_tree, "<gdscript>", "exec", flags=_fut.annotations.compiler_flag, dont_inherit=True), _env)
    if "_init" in _env and callable(_env["_init"]): _env["_init"]()
    if "_ready" in _env and callable(_env["_ready"]): _env["_ready"]()
    elif "_init" not in _env: print("(Nothing ran: put your code inside  func _ready():)")
except BaseException as _e:
    _line = getattr(_e, "lineno", None) if isinstance(_e, SyntaxError) else None
    for _fr in _tb.extract_tb(_e.__traceback__):
        if _fr.filename == "<gdscript>": _line = _fr.lineno
    raise Exception("GDERR|" + str(_line or 0) + "|" + _gd_friendly(_e)) from None
`;

  G.GDScript = {
    toPython: function (code) {
      var py = gdToPython(code);
      return GD_PY.replace('__SRC__', JSON.stringify(JSON.stringify(py)));
    },
    fixError: function (err) {
      if (!err) return err;
      var m = /GDERR\|(\d+)\|([\s\S]*)$/.exec(String(err));
      if (m) return (+m[1] ? 'Line ' + m[1] + ': ' : '') + m[2].trim();
      return String(err);
    }
  };
})();
