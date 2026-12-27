/* A learning Bash shell with pretend files and folders, plus a pretend Git.
   Shell.run(code, stdin, { git: true }) gives { out, err }.
   Bash parts: variables, quotes, $(( )), $( ), if/[ ]/[[ ]], for, while, until, case, functions, arrays, pipes |,
   redirects > >> <, && ||, and commands like echo, printf, read, ls, cd, mkdir, touch, cat, rm, cp, mv,
   wc, head, tail, grep, sort, uniq, cut, tr, seq, sed s///, rev, basename. Git: init, status, add, commit,
   log, diff, branch, checkout/switch, merge (with conflicts), restore, rm, remote, push, pull. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  var HOME = '/home/you';

  function ShellError(msg) { this.message = msg; }
  function Exit(code) { this.code = code; }
  function Ret(code) { this.code = code; }
  function Brk(n) { this.n = n; }
  function Cont(n) { this.n = n; }

  /* ---------- Lexer ---------- */
  var RESERVED = { 'if': 1, 'then': 1, 'elif': 1, 'else': 1, 'fi': 1, 'for': 1, 'in': 1, 'do': 1, 'done': 1, 'while': 1, 'until': 1, 'case': 1, 'esac': 1, 'function': 1, '{': 1, '}': 1, '!': 1, '[[': 1 };
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    var push = function (t) { t.line = line; toks.push(t); };
    while (i < n) {
      var c = src[i];
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '\\' && src[i + 1] === '\n') { i += 2; line++; continue; }
      if (c === '\n') { push({ k: 'op', v: '\n' }); line++; i++; continue; }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      // (( arithmetic ))
      if (src.startsWith('((', i) && (!toks.length || isCmdStart(toks))) {
        var d = 0, j = i;
        for (; j < n; j++) { if (src[j] === '(') d++; else if (src[j] === ')') { d--; if (d === 0) break; } }
        push({ k: 'arith', v: src.slice(i + 2, j - 1) }); i = j + 1; continue;
      }
      var ops = [';;', '&&', '||', '>>', '2>&1', '&>', '2>', ';', '|', '&', '>', '<', '(', ')'];
      var op = null;
      for (var o = 0; o < ops.length; o++) if (src.startsWith(ops[o], i)) { op = ops[o]; break; }
      if (op && !(op === '2>' && /[^\s;|&<>()]/.test(src[i - 1] || ' '))) { push({ k: 'op', v: op }); i += op.length; continue; }
      // a word (quotes and $(...) can hold spaces)
      var s = i, w = '';
      while (i < n) {
        var ch = src[i];
        if (/[\s;|&<>()]/.test(ch)) {
          // arr=(a b c)
          if (ch === '(' && /^[A-Za-z_]\w*\+?=$/.test(w)) { var dd = 0, k = i; for (; k < n; k++) { if (src[k] === '(') dd++; else if (src[k] === ')') { dd--; if (!dd) break; } } w += src.slice(i, k + 1); i = k + 1; continue; }
          break;
        }
        if (ch === "'") { var e = src.indexOf("'", i + 1); if (e < 0) throw new ShellError('line ' + line + ": unexpected EOF while looking for matching `''"); w += src.slice(i, e + 1); line += (src.slice(i, e).match(/\n/g) || []).length; i = e + 1; continue; }
        if (ch === '"') {
          var k2 = i + 1;
          while (k2 < n && src[k2] !== '"') { if (src[k2] === '\\') k2++; else if (src[k2] === '$' && src[k2 + 1] === '(') { k2 = matchParen(src, k2 + 1); } k2++; }
          if (k2 >= n) throw new ShellError('line ' + line + ': unexpected EOF while looking for matching `"\'');
          w += src.slice(i, k2 + 1); line += (src.slice(i, k2).match(/\n/g) || []).length; i = k2 + 1; continue;
        }
        if (ch === '\\') { w += src.substr(i, 2); i += 2; continue; }
        if (ch === '$' && src[i + 1] === '(') { var e2 = matchParen(src, i + 1); w += src.slice(i, e2 + 1); i = e2 + 1; continue; }
        if (ch === '$' && src[i + 1] === '{') { var e3 = src.indexOf('}', i); w += src.slice(i, e3 + 1); i = e3 + 1; continue; }
        if (ch === '`') { var e4 = src.indexOf('`', i + 1); w += '$(' + src.slice(i + 1, e4) + ')'; i = e4 + 1; continue; }
        w += ch; i++;
      }
      push({ k: 'word', v: w });
    }
    push({ k: 'op', v: '\n' });
    push({ k: 'eof' });
    return toks;
  }
  function isCmdStart(toks) { var t = toks[toks.length - 1]; return t.k === 'op' && /^(\n|;|&&|\|\||\||\(|do|then)$/.test(t.v) || t.k === 'word' && /^(do|then|else|\{|for|while|until|if|elif|!)$/.test(t.v); }
  function matchParen(s, i) { var d = 0; for (; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')') { d--; if (!d) return i; } else if (s[i] === "'") i = s.indexOf("'", i + 1); } return s.length - 1; }

  /* ---------- Parser ---------- */
  function Parser(toks) { this.t = toks; this.p = 0; }
  var P = Parser.prototype;
  P.peek = function () { return this.t[this.p]; };
  P.isWord = function (v) { var t = this.peek(); return t.k === 'word' && t.v === v; };
  P.isOp = function (v) { var t = this.peek(); return t.k === 'op' && t.v === v; };
  P.fail = function (msg) { throw new ShellError('line ' + this.peek().line + ': ' + msg); };
  P.skipNl = function () { while (this.isOp('\n') || this.isOp(';')) this.p++; };
  P.expectWord = function (v) { this.skipNl(); if (!this.isWord(v)) this.fail("syntax error near unexpected token `" + (this.peek().v || 'end of file').replace('\n', 'newline') + "' (expected " + v + ')'); this.p++; };
  P.program = function () { var b = this.list(['__eof']); if (this.peek().k !== 'eof') this.fail("syntax error near unexpected token `" + this.peek().v + "'"); return b; };
  // statements until one of the stop words
  P.list = function (stops) {
    var out = [];
    for (;;) {
      this.skipNl();
      var t = this.peek();
      if (t.k === 'eof') return out;
      if (t.k === 'word' && stops.indexOf(t.v) >= 0) return out;
      if (t.k === 'op' && (t.v === ')' || t.v === ';;') && stops.indexOf(t.v) >= 0) return out;
      if (t.k === 'op' && t.v === ')') this.fail("syntax error near unexpected token `)'");
      out.push(this.andOr());
      if (this.isOp('&')) this.p++;
    }
  };
  P.andOr = function () {
    var left = this.pipeline();
    while (this.isOp('&&') || this.isOp('||')) {
      var op = this.peek().v; this.p++;
      while (this.isOp('\n')) this.p++;
      left = { t: 'andor', op: op, a: left, b: this.pipeline() };
    }
    return left;
  };
  P.pipeline = function () {
    var neg = false;
    if (this.isWord('!')) { this.p++; neg = true; }
    var cmds = [this.command()];
    while (this.isOp('|')) { this.p++; while (this.isOp('\n')) this.p++; cmds.push(this.command()); }
    var node = cmds.length === 1 ? cmds[0] : { t: 'pipe', cmds: cmds };
    return neg ? { t: 'not', a: node } : node;
  };
  P.redirs = function (node) {
    node.redirs = node.redirs || [];
    for (;;) {
      var t = this.peek();
      if (t.k === 'op' && /^(>|>>|<|2>|&>|2>&1)$/.test(t.v)) {
        this.p++;
        if (t.v === '2>&1') { node.redirs.push({ op: '2>&1' }); continue; }
        var f = this.peek();
        if (f.k !== 'word') this.fail("syntax error near unexpected token `" + (f.v || 'newline').replace('\n', 'newline') + "'");
        this.p++;
        node.redirs.push({ op: t.v, file: f.v });
        continue;
      }
      return node;
    }
  };
  P.command = function () {
    var t = this.peek(), line = t.line;
    if (t.k === 'arith') { this.p++; return this.redirs({ t: 'arith', e: t.v, line: line }); }
    if (t.k === 'op' && t.v === '(') { this.p++; var body = this.list([')']); if (!this.isOp(')')) this.fail("missing `)'"); this.p++; return this.redirs({ t: 'sub', body: body, line: line }); }
    if (t.k === 'word') {
      switch (t.v) {
        case 'if': {
          this.p++;
          var branches = [];
          var cond = this.list(['then']); this.expectWord('then');
          var body2 = this.list(['elif', 'else', 'fi']);
          branches.push({ c: cond, b: body2 });
          var els = null;
          for (;;) {
            if (this.isWord('elif')) { this.p++; var c2 = this.list(['then']); this.expectWord('then'); branches.push({ c: c2, b: this.list(['elif', 'else', 'fi']) }); continue; }
            if (this.isWord('else')) { this.p++; els = this.list(['fi']); }
            break;
          }
          this.expectWord('fi');
          return this.redirs({ t: 'if', branches: branches, els: els, line: line });
        }
        case 'while': case 'until': {
          this.p++;
          var wc = this.list(['do']); this.expectWord('do');
          var wb = this.list(['done']); this.expectWord('done');
          return this.redirs({ t: t.v, c: wc, body: wb, line: line });
        }
        case 'for': {
          this.p++;
          if (this.peek().k === 'arith') { var ar = this.peek().v.split(';'); this.p++; this.skipNl(); this.expectWord('do'); var fb = this.list(['done']); this.expectWord('done'); return this.redirs({ t: 'cfor', init: ar[0], cond: ar[1], step: ar[2], body: fb, line: line }); }
          var name = this.peek().v; this.p++;
          var items = null;
          this.skipNlOnly();
          if (this.isWord('in')) { this.p++; items = []; while (this.peek().k === 'word') { items.push(this.peek().v); this.p++; } }
          this.skipNl();
          this.expectWord('do');
          var fb2 = this.list(['done']); this.expectWord('done');
          return this.redirs({ t: 'for', name: name, items: items, body: fb2, line: line });
        }
        case 'case': {
          this.p++;
          var word = this.peek().v; this.p++;
          this.skipNl(); this.expectWord('in');
          var arms = [];
          for (;;) {
            this.skipNl();
            if (this.isWord('esac')) { this.p++; break; }
            if (this.isOp('(')) this.p++;
            var pats = [];
            for (;;) {
              var pt = this.peek();
              if (pt.k !== 'word') this.fail('a case pattern like  a)  or  *)  is needed');
              pats.push(pt.v); this.p++;
              if (this.isOp('|')) { this.p++; continue; }
              break;
            }
            if (!this.isOp(')')) this.fail("a case pattern needs a ) after it, like  yes)");
            this.p++;
            var ab = this.list([';;', 'esac']);
            if (this.isOp(';;')) this.p++;
            arms.push({ pats: pats, body: ab });
          }
          return this.redirs({ t: 'case', word: word, arms: arms, line: line });
        }
        case '{': {
          this.p++; var gb = this.list(['}']); this.expectWord('}');
          return this.redirs({ t: 'group', body: gb, line: line });
        }
        case 'function': {
          this.p++; var fname = this.peek().v; this.p++;
          if (this.isOp('(')) { this.p++; if (!this.isOp(')')) this.fail("syntax error: function name needs ()"); this.p++; }
          this.skipNl();
          return { t: 'func', name: fname, body: this.command(), line: line };
        }
        case 'then': case 'fi': case 'do': case 'done': case 'esac': case 'elif': case 'else': case '}':
          this.fail("syntax error near unexpected token `" + t.v + "'");
      }
      // name() { ... }
      if (this.t[this.p + 1].k === 'op' && this.t[this.p + 1].v === '(' && this.t[this.p + 2].k === 'op' && this.t[this.p + 2].v === ')' && /^[\w-]+$/.test(t.v)) {
        this.p += 3; this.skipNl();
        return { t: 'func', name: t.v, body: this.command(), line: line };
      }
    }
    // simple command
    var words = [], node = { t: 'simple', words: words, line: line, redirs: [] };
    for (;;) {
      var w = this.peek();
      if (w.k === 'word') {
        if (w.v === '[[') {
          // keep [[ ... ]] together, including && and ||
          this.p++; words.push('[[');
          while (!(this.peek().k === 'word' && this.peek().v === ']]')) {
            var x = this.peek();
            if (x.k === 'eof' || x.k === 'op' && x.v === '\n') this.fail("missing `]]'");
            words.push(x.k === 'op' ? { op: x.v } : x.v); this.p++;
          }
          this.p++; words.push(']]'); continue;
        }
        words.push(w.v); this.p++; continue;
      }
      if (w.k === 'op' && /^(>|>>|<|2>|&>|2>&1)$/.test(w.v)) { this.redirs(node); continue; }
      break;
    }
    if (!words.length && !node.redirs.length) this.fail("syntax error near unexpected token `" + (this.peek().v || 'end of file').replace('\n', 'newline') + "'");
    return node;
  };
  P.skipNlOnly = function () { while (this.isOp('\n')) this.p++; };

  /* ---------- Pretend file system ---------- */
  function FS() { this.nodes = {}; this.nodes['/'] = { dir: true }; this.mkdirp(HOME); }
  FS.prototype.norm = function (cwd, p) {
    if (p === '~' || p.indexOf('~/') === 0) p = HOME + p.slice(1);
    var parts = (p[0] === '/' ? p : cwd + '/' + p).split('/'), out = [];
    parts.forEach(function (x) { if (!x || x === '.') return; if (x === '..') out.pop(); else out.push(x); });
    return '/' + out.join('/');
  };
  FS.prototype.parent = function (p) { return p.replace(/\/[^/]*$/, '') || '/'; };
  FS.prototype.mkdirp = function (p) { var parts = p.split('/').filter(Boolean), cur = ''; var self = this; parts.forEach(function (x) { cur += '/' + x; if (!self.nodes[cur]) self.nodes[cur] = { dir: true }; }); };
  FS.prototype.isDir = function (p) { return !!(this.nodes[p] && this.nodes[p].dir); };
  FS.prototype.isFile = function (p) { return !!(this.nodes[p] && !this.nodes[p].dir); };
  FS.prototype.read = function (p) { return this.nodes[p] ? this.nodes[p].content : null; };
  FS.prototype.write = function (p, s) { this.nodes[p] = { content: s }; };
  FS.prototype.list = function (p) {
    var pre = p === '/' ? '/' : p + '/', out = [];
    for (var k in this.nodes) if (k !== p && k.indexOf(pre) === 0 && k.slice(pre.length).indexOf('/') < 0) out.push(k.slice(pre.length));
    return out.sort();
  };
  FS.prototype.remove = function (p) { var pre = p + '/'; for (var k in this.nodes) if (k === p || k.indexOf(pre) === 0) delete this.nodes[k]; };
  FS.prototype.files = function (root) { var pre = root === '/' ? '/' : root + '/', out = []; for (var k in this.nodes) if (k.indexOf(pre) === 0 && !this.nodes[k].dir) out.push(k.slice(pre.length)); return out.sort(); };

  /* ---------- Arithmetic $(( )) ---------- */
  function arith(expr, sh) {
    var toks = [], i = 0, s = String(expr);
    while (i < s.length) {
      var c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      var m = /^(\d+)/.exec(s.slice(i));
      if (m) { toks.push({ n: +m[1] }); i += m[1].length; continue; }
      m = /^\$?\{?([A-Za-z_]\w*)\}?/.exec(s.slice(i));
      if (m) { toks.push({ id: m[1] }); i += m[0].length; continue; }
      m = /^\$(\d)/.exec(s.slice(i));
      if (m) { toks.push({ n: parseInt(sh.arg(+m[1]), 10) || 0 }); i += 2; continue; }
      var ops = ['**=', '++', '--', '**', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '+', '-', '*', '/', '%', '<', '>', '!', '(', ')', '?', ':', '='];
      var op = null;
      for (var o = 0; o < ops.length; o++) if (s.startsWith(ops[o], i)) { op = ops[o]; break; }
      if (!op) throw new ShellError('arithmetic: syntax error: invalid arithmetic operator (error token is "' + s.slice(i) + '")');
      toks.push({ op: op }); i += op.length;
    }
    var p = 0;
    var peekOp = function (v) { return toks[p] && toks[p].op === v; };
    var val = function (name) { var v = sh.getVar(name); var n = parseInt(v, 10); return isNaN(n) ? 0 : n; };
    var assignExpr = function () {
      if (toks[p] && toks[p].id && toks[p + 1] && /^(=|\+=|-=|\*=|\/=|%=)$/.test(toks[p + 1].op || '')) {
        var name = toks[p].id, op = toks[p + 1].op; p += 2;
        var v = assignExpr(), cur = val(name);
        var r = op === '=' ? v : op === '+=' ? cur + v : op === '-=' ? cur - v : op === '*=' ? cur * v : op === '/=' ? Math.trunc(cur / v) : cur % v;
        sh.setVar(name, String(r)); return r;
      }
      return tern();
    };
    var tern = function () { var c = or(); if (peekOp('?')) { p++; var a = assignExpr(); if (!peekOp(':')) throw new ShellError('arithmetic: expected `:\''); p++; var b = assignExpr(); return c ? a : b; } return c; };
    var or = function () { var l = and(); while (peekOp('||')) { p++; var r = and(); l = (l || r) ? 1 : 0; } return l; };
    var and = function () { var l = eq(); while (peekOp('&&')) { p++; var r = eq(); l = (l && r) ? 1 : 0; } return l; };
    var eq = function () { var l = rel(); while (peekOp('==') || peekOp('!=')) { var o = toks[p++].op, r = rel(); l = (o === '==' ? l === r : l !== r) ? 1 : 0; } return l; };
    var rel = function () { var l = add(); while (peekOp('<') || peekOp('>') || peekOp('<=') || peekOp('>=')) { var o = toks[p++].op, r = add(); l = (o === '<' ? l < r : o === '>' ? l > r : o === '<=' ? l <= r : l >= r) ? 1 : 0; } return l; };
    var add = function () { var l = mul(); while (peekOp('+') || peekOp('-')) { var o = toks[p++].op, r = mul(); l = o === '+' ? l + r : l - r; } return l; };
    var mul = function () {
      var l = pow();
      while (peekOp('*') || peekOp('/') || peekOp('%')) {
        var o = toks[p++].op, r = pow();
        if ((o === '/' || o === '%') && r === 0) throw new ShellError('division by 0 (error token is "' + r + '")');
        l = o === '*' ? l * r : o === '/' ? Math.trunc(l / r) : l % r;
      }
      return l;
    };
    var pow = function () { var l = unary(); if (peekOp('**')) { p++; var r = pow(); return Math.pow(l, r); } return l; };
    var unary = function () {
      if (peekOp('-')) { p++; return -unary(); }
      if (peekOp('+')) { p++; return unary(); }
      if (peekOp('!')) { p++; return unary() ? 0 : 1; }
      if (peekOp('++') || peekOp('--')) { var o = toks[p++].op, name = toks[p++].id; var nv = val(name) + (o === '++' ? 1 : -1); sh.setVar(name, String(nv)); return nv; }
      return postfix();
    };
    var postfix = function () {
      var t = toks[p];
      if (!t) throw new ShellError('arithmetic: syntax error: operand expected');
      if (t.op === '(') { p++; var v = assignExpr(); if (!peekOp(')')) throw new ShellError('arithmetic: missing `)\''); p++; return v; }
      if (t.n !== undefined) { p++; return t.n; }
      if (t.id) {
        p++;
        if (peekOp('++') || peekOp('--')) { var o = toks[p++].op, old = val(t.id); sh.setVar(t.id, String(old + (o === '++' ? 1 : -1))); return old; }
        return val(t.id);
      }
      throw new ShellError('arithmetic: syntax error: operand expected (error token is "' + (t.op || '') + '")');
    };
    if (!toks.length) return 0;
    var r = assignExpr();
    if (p < toks.length) throw new ShellError('arithmetic: syntax error in expression (error token is "' + toks.slice(p).map(function (x) { return x.op || x.id || x.n; }).join(' ') + '")');
    return r;
  }

  /* ---------- The shell ---------- */
  function Shell(opts) {
    this.fs = new FS();
    this.cwd = HOME;
    this.vars = { HOME: HOME, USER: 'you', PWD: HOME, SHELL: '/bin/bash' };
    this.arrays = {};
    this.funcs = {};
    this.args = ['bash'];
    this.status = 0;
    this.locals = [];
    this.steps = 0;
    this.input = [];
    this.git = new Git(this);
    this.opts = opts || {};
    if (this.opts.git) { this.fs.mkdirp(HOME + '/project'); this.cwd = HOME + '/project'; this.vars.PWD = this.cwd; }
  }
  var S = Shell.prototype;
  S.tick = function () { if (++this.steps > 2e5) throw new ShellError('Your script ran too long. Check for a loop that never ends.'); };
  S.getVar = function (n) {
    for (var i = this.locals.length - 1; i >= 0; i--) if (n in this.locals[i]) return this.locals[i][n];
    if (n === 'RANDOM') return String(Math.floor(Math.random() * 32768));
    if (n === 'PWD') return this.cwd;
    if (this.arrays[n]) return this.arrays[n][0] === undefined ? '' : this.arrays[n][0];
    return this.vars[n] === undefined ? '' : this.vars[n];
  };
  S.isSet = function (n) { for (var i = this.locals.length - 1; i >= 0; i--) if (n in this.locals[i]) return true; return n in this.vars || n in this.arrays; };
  S.setVar = function (n, v) {
    for (var i = this.locals.length - 1; i >= 0; i--) if (n in this.locals[i]) { this.locals[i][n] = v; return; }
    if (this.arrays[n]) { this.arrays[n][0] = v; return; }
    this.vars[n] = v;
  };
  S.arg = function (i) { return i === 0 ? this.args[0] : this.args[i] === undefined ? '' : this.args[i]; };
  S.path = function (p) { return this.fs.norm(this.cwd, p); };

  // expand one word into a list of fields
  S.expand = function (word, opts) {
    opts = opts || {};
    var self = this;
    var words = opts.noBrace ? [word] : braceExpand(word);
    var out = [];
    words.forEach(function (w) {
      var fields = [''], quotedAny = false, globbable = false, i = 0;
      var addText = function (s, quoted) {
        if (quoted) { fields[fields.length - 1] += s; return; }
        // unquoted expansions are split on spaces
        var parts = s.split(/[ \t\n]+/);
        parts.forEach(function (p, k) { if (k > 0) { if (fields[fields.length - 1] !== '' || quotedAny) fields.push(''); } fields[fields.length - 1] += p; });
      };
      var expandDollar = function (inQuotes) {
        // returns { text } or { list } (for "$@" and arrays)
        if (w[i + 1] === '(' && w[i + 2] === '(') { var e = w.indexOf('))', i); var r = String(arith(self.expandSimple(w.slice(i + 3, e)), self)); i = e + 2; return { text: r }; }
        if (w[i + 1] === '(') { var e2 = matchParen(w, i + 1); var sub = self.capture(w.slice(i + 2, e2)); i = e2 + 1; return { text: sub.replace(/\n+$/, '') }; }
        if (w[i + 1] === '{') { var e3 = w.indexOf('}', i); var body = w.slice(i + 2, e3); i = e3 + 1; return self.param(body); }
        var m = /^[A-Za-z_]\w*/.exec(w.slice(i + 1));
        if (m) { i += 1 + m[0].length; return { text: self.getVar(m[0]) }; }
        var c = w[i + 1];
        if (/[0-9]/.test(c)) { i += 2; return { text: self.arg(+c) }; }
        if (c === '#') { i += 2; return { text: String(self.args.length - 1) }; }
        if (c === '?') { i += 2; return { text: String(self.status) }; }
        if (c === '@' || c === '*') { i += 2; return c === '@' && inQuotes ? { list: self.args.slice(1) } : { text: self.args.slice(1).join(' ') }; }
        if (c === '$') { i += 2; return { text: '4242' }; }
        i++; return { text: '$' };
      };
      while (i < w.length) {
        var c = w[i];
        if (c === "'") { var e = w.indexOf("'", i + 1); fields[fields.length - 1] += w.slice(i + 1, e); quotedAny = true; i = e + 1; continue; }
        if (c === '"') {
          quotedAny = true; i++;
          while (i < w.length && w[i] !== '"') {
            if (w[i] === '\\' && /["\\$`\n]/.test(w[i + 1])) { fields[fields.length - 1] += w[i + 1]; i += 2; continue; }
            if (w[i] === '$') {
              var r = expandDollar(true);
              if (r.list) { r.list.forEach(function (x, k) { if (k > 0) fields.push(''); fields[fields.length - 1] += x; }); }
              else fields[fields.length - 1] += r.text;
              continue;
            }
            fields[fields.length - 1] += w[i]; i++;
          }
          i++; continue;
        }
        if (c === '\\') { fields[fields.length - 1] += w[i + 1] || ''; i += 2; continue; }
        if (c === '$' && i + 1 < w.length) { var r2 = expandDollar(false); if (r2.list) addText(r2.list.join(' '), false); else addText(r2.text, false); continue; }
        if (c === '~' && i === 0 && (w[1] === undefined || w[1] === '/')) { fields[fields.length - 1] += HOME; i++; continue; }
        if (c === '*' || c === '?') globbable = true;
        fields[fields.length - 1] += c; i++;
      }
      if (!quotedAny && fields.length === 1 && fields[0] === '' && /\$/.test(w)) return;
      fields.forEach(function (f) {
        if (globbable && !opts.noGlob && /[*?]/.test(f)) { var g = self.glob(f); if (g.length) { out.push.apply(out, g); return; } }
        out.push(f);
      });
    });
    return out;
  };
  S.expandSimple = function (s) {
    // $var and $(...) inside $(( ))
    var self = this;
    return s.replace(/\$\(([^()]*)\)/g, function (m, c) { return self.capture(c).trim(); });
  };
  S.word = function (w) { return this.expand(w, { noGlob: true }).join(' '); };
  S.param = function (body) {
    var self = this, m;
    if ((m = /^#([A-Za-z_]\w*)\[[@*]\]$/.exec(body))) return { text: String((this.arrays[m[1]] || []).filter(function (x) { return x !== undefined; }).length) };
    if ((m = /^#([A-Za-z_]\w*)$/.exec(body))) return { text: String(this.getVar(m[1]).length) };
    if ((m = /^([A-Za-z_]\w*)\[([@*])\]$/.exec(body))) { var arr = (this.arrays[m[1]] || []).filter(function (x) { return x !== undefined; }); return m[2] === '@' ? { list: arr } : { text: arr.join(' ') }; }
    if ((m = /^([A-Za-z_]\w*)\[([^\]]+)\]$/.exec(body))) { var a = this.arrays[m[1]] || []; var idx = arith(m[2], this); if (idx < 0) idx += a.length; return { text: a[idx] === undefined ? '' : a[idx] }; }
    if ((m = /^!([A-Za-z_]\w*)\[@\]$/.exec(body))) { var ks = []; (this.arrays[m[1]] || []).forEach(function (x, k) { if (x !== undefined) ks.push(String(k)); }); return { list: ks }; }
    if ((m = /^([A-Za-z_]\w*|\d)(:?[-=+?])(.*)$/.exec(body))) {
      var name = m[1], cur = /^\d$/.test(name) ? this.arg(+name) : this.getVar(name), set = /^\d$/.test(name) ? this.args[+name] !== undefined : this.isSet(name);
      var empty = m[2][0] === ':' ? cur === '' : !set, op = m[2].slice(-1), word = this.word(m[3]);
      if (op === '-') return { text: empty ? word : cur };
      if (op === '=') { if (empty) { this.setVar(name, word); return { text: word }; } return { text: cur }; }
      if (op === '+') return { text: empty ? '' : word };
      if (op === '?') { if (empty) throw new ShellError(name + ': ' + (word || 'parameter null or not set')); return { text: cur }; }
    }
    if ((m = /^([A-Za-z_]\w*)(\^\^|,,|\^|,)$/.exec(body))) { var v = this.getVar(m[1]); return { text: m[2] === '^^' ? v.toUpperCase() : m[2] === ',,' ? v.toLowerCase() : m[2] === '^' ? v.charAt(0).toUpperCase() + v.slice(1) : v.charAt(0).toLowerCase() + v.slice(1) }; }
    if ((m = /^([A-Za-z_]\w*):(-?\d+)(?::(\d+))?$/.exec(body))) { var v2 = this.getVar(m[1]), st = +m[2]; if (st < 0) st += v2.length; return { text: m[3] !== undefined ? v2.substr(st, +m[3]) : v2.slice(st) }; }
    if ((m = /^([A-Za-z_]\w*)(\/\/?)([^/]*)\/?(.*)$/.exec(body))) { var v3 = this.getVar(m[1]); var pat = this.word(m[3]), rep = this.word(m[4]); return { text: m[2] === '//' ? v3.split(pat).join(rep) : v3.replace(pat, rep) }; }
    if ((m = /^([A-Za-z_]\w*)(##?|%%?)(.*)$/.exec(body))) {
      var v4 = this.getVar(m[1]), re = globRe(this.word(m[3]), true);
      if (m[2][0] === '#') { for (var k = m[2] === '##' ? v4.length : 0; m[2] === '##' ? k >= 0 : k <= v4.length; k += m[2] === '##' ? -1 : 1) if (re.test(v4.slice(0, k))) return { text: v4.slice(k) }; }
      else { for (var k2 = m[2] === '%%' ? 0 : v4.length; m[2] === '%%' ? k2 <= v4.length : k2 >= 0; k2 += m[2] === '%%' ? 1 : -1) if (re.test(v4.slice(k2))) return { text: v4.slice(0, k2) }; }
      return { text: v4 };
    }
    if (/^[A-Za-z_]\w*$/.test(body) || /^\d+$/.test(body)) return { text: /^\d+$/.test(body) ? this.arg(+body) : this.getVar(body) };
    throw new ShellError('${' + body + '}: bad substitution');
  };
  S.glob = function (pat) {
    var dir = pat.indexOf('/') >= 0 ? pat.replace(/\/[^/]*$/, '') : '', base = pat.replace(/^.*\//, '');
    var re = globRe(base, true), self = this;
    var where = dir ? this.path(dir) : this.cwd;
    return this.fs.list(where).filter(function (n) { return re.test(n) && (n[0] !== '.' || base[0] === '.'); }).map(function (n) { return dir ? dir + '/' + n : n; });
  };
  function globRe(p, whole) {
    var s = p.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^');
    return new RegExp(whole ? '^' + s + '$' : s);
  }
  function braceExpand(w) {
    if (/^['"]/.test(w) || w.indexOf('{') < 0) return [w];
    var m = /^(.*?)\{(-?\d+)\.\.(-?\d+)(?:\.\.(\d+))?\}(.*)$/.exec(w);
    if (m) { var a = +m[2], b = +m[3], st = +(m[4] || 1), out = []; if (a <= b) for (var i = a; i <= b; i += st) out.push(m[1] + i + m[5]); else for (var j = a; j >= b; j -= st) out.push(m[1] + j + m[5]); return [].concat.apply([], out.map(braceExpand)); }
    m = /^(.*?)\{([a-z])\.\.([a-z])\}(.*)$/.exec(w);
    if (m) { var o2 = []; for (var c = m[2].charCodeAt(0); c <= m[3].charCodeAt(0); c++) o2.push(m[1] + String.fromCharCode(c) + m[4]); return o2; }
    m = /^([^{$]*)\{([^{}]*,[^{}]*)\}(.*)$/.exec(w);
    if (m) return [].concat.apply([], m[2].split(',').map(function (x) { return braceExpand(m[1] + x + m[3]); }));
    return [w];
  }

  // run a list of statements; io = { out: function(s), err: function(s), stdin: string|null }
  S.runList = function (list, io) { var st = 0; for (var i = 0; i < list.length; i++) st = this.exec(list[i], io); return st; };
  S.capture = function (code) {
    var self = this, buf = '';
    var toks = lex(code), body = new Parser(toks).program();
    var io = { out: function (s) { buf += s; }, err: this.io.err, stdin: null };
    var savedArgs = this.args;
    try { this.runList(body, io); } catch (e) { if (e instanceof Exit) { } else throw e; }
    this.args = savedArgs;
    return buf;
  };
  S.exec = function (node, io) {
    this.tick();
    var self = this, st = 0;
    if (node.redirs && node.redirs.length) io = this.redirect(node.redirs, io);
    if (!io) return (this.status = 1);
    try {
      switch (node.t) {
        case 'simple': st = this.simple(node, io); break;
        case 'andor': st = this.exec(node.a, io); if ((node.op === '&&') === (st === 0)) st = this.exec(node.b, io); break;
        case 'not': st = this.exec(node.a, io) === 0 ? 1 : 0; break;
        case 'pipe': {
          var data = io.stdin;
          node.cmds.forEach(function (c, k) {
            var buf = '';
            var last = k === node.cmds.length - 1;
            var sub = { out: last ? io.out : function (s) { buf += s; }, err: io.err, stdin: data };
            st = self.exec(c, sub);
            data = buf;
          });
          break;
        }
        case 'if': {
          var done = false;
          for (var i = 0; i < node.branches.length; i++) {
            if (this.runList(node.branches[i].c, io) === 0) { st = this.runList(node.branches[i].b, io); done = true; break; }
          }
          if (!done) st = node.els ? this.runList(node.els, io) : 0;
          break;
        }
        case 'while': case 'until': {
          for (;;) {
            this.tick();
            var c = this.runList(node.c, io);
            if ((node.t === 'while') !== (c === 0)) break;
            try { st = this.runList(node.body, io); }
            catch (e) { if (e instanceof Brk) { if (e.n > 1) { e.n--; throw e; } break; } if (e instanceof Cont) { if (e.n > 1) { e.n--; throw e; } continue; } throw e; }
          }
          break;
        }
        case 'for': {
          var items = node.items === null ? this.args.slice(1) : [].concat.apply([], node.items.map(function (w) { return self.expand(w); }));
          for (var k = 0; k < items.length; k++) {
            this.tick();
            this.setVar(node.name, items[k]);
            try { st = this.runList(node.body, io); }
            catch (e) { if (e instanceof Brk) { if (e.n > 1) { e.n--; throw e; } break; } if (e instanceof Cont) { if (e.n > 1) { e.n--; throw e; } continue; } throw e; }
          }
          break;
        }
        case 'cfor': {
          if (node.init.trim()) arith(node.init, this);
          for (;;) {
            this.tick();
            if (node.cond.trim() && !arith(node.cond, this)) break;
            try { st = this.runList(node.body, io); }
            catch (e) { if (e instanceof Brk) { if (e.n > 1) { e.n--; throw e; } break; } if (!(e instanceof Cont)) throw e; if (e.n > 1) { e.n--; throw e; } }
            if (node.step.trim()) arith(node.step, this);
          }
          break;
        }
        case 'case': {
          var w = this.word(node.word);
          st = 0;
          for (var a = 0; a < node.arms.length; a++) {
            var arm = node.arms[a];
            if (arm.pats.some(function (p) { return globRe(self.word(p), true).test(w); })) { st = this.runList(arm.body, io); break; }
          }
          break;
        }
        case 'group': st = this.runList(node.body, io); break;
        case 'sub': {
          var saved = { cwd: this.cwd, vars: Object.assign({}, this.vars), arrays: JSON.parse(JSON.stringify(this.arrays)) };
          try { st = this.runList(node.body, io); } catch (e) { if (e instanceof Exit) st = e.code; else throw e; }
          this.cwd = saved.cwd; this.vars = saved.vars; this.arrays = saved.arrays;
          break;
        }
        case 'arith': st = arith(this.expandSimple(node.e), this) ? 0 : 1; break;
        case 'func': this.funcs[node.name] = node.body; st = 0; break;
      }
    } catch (e) {
      if (e instanceof ShellError) { io.err('bash: line ' + node.line + ': ' + e.message + '\n'); st = 1; }
      else throw e;
    }
    this.status = st;
    return st;
  };
  S.redirect = function (rs, io) {
    var self = this, nio = { out: io.out, err: io.err, stdin: io.stdin };
    for (var i = 0; i < rs.length; i++) {
      var r = rs[i];
      if (r.op === '2>&1') { nio.err = nio.out; continue; }
      var f = this.word(r.file);
      if (f === '/dev/null') { if (r.op === '2>') nio.err = function () {}; else if (r.op === '&>') { nio.out = function () {}; nio.err = function () {}; } else if (r.op !== '<') nio.out = function () {}; else nio.stdin = ''; continue; }
      var p = this.path(f);
      if (r.op === '<') {
        if (!this.fs.isFile(p)) { io.err('bash: ' + f + ': No such file or directory\n'); return null; }
        nio.stdin = this.fs.read(p); continue;
      }
      if (this.fs.isDir(p)) { io.err('bash: ' + f + ': Is a directory\n'); return null; }
      if (!this.fs.isDir(this.fs.parent(p))) { io.err('bash: ' + f + ': No such file or directory\n'); return null; }
      if (r.op === '>' || r.op === '&>' || r.op === '2>') this.fs.write(p, '');
      else if (!this.fs.isFile(p)) this.fs.write(p, '');
      var w = (function (path) { return function (s) { self.fs.write(path, self.fs.read(path) + s); }; })(p);
      if (r.op === '2>') nio.err = w; else if (r.op === '&>') { nio.out = w; nio.err = w; } else nio.out = w;
    }
    return nio;
  };
  S.simple = function (node, io) {
    var self = this, words = node.words;
    // [[ ... ]] keeps its own parts
    if (words[0] === '[[') return this.dtest(words.slice(1, -1)) ? 0 : 1;
    // VAR=value before the command
    var k = 0;
    var assigns = [];
    while (k < words.length && typeof words[k] === 'string' && /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/.test(words[k])) { assigns.push(words[k]); k++; }
    var argv = [];
    words.slice(k).forEach(function (w) { argv.push.apply(argv, typeof w === 'string' ? self.expand(w) : [w.op]); });
    if (!argv.length) { assigns.forEach(function (a) { self.assign(a); }); return 0; }
    return this.call(argv, io, node.line);
  };
  S.assign = function (a, local) {
    var m = /^([A-Za-z_]\w*)(\[([^\]]*)\])?(\+?)=(.*)$/.exec(a);
    var name = m[1], plus = m[4] === '+', raw = m[5], self = this;
    if (raw[0] === '(' && raw[raw.length - 1] === ')' && !m[2]) {
      var inner = raw.slice(1, -1), toks = lex(inner).filter(function (t) { return t.k === 'word'; });
      var vals = [].concat.apply([], toks.map(function (t) { return self.expand(t.v); }));
      if (plus) this.arrays[name] = (this.arrays[name] || (this.vars[name] !== undefined ? [this.vars[name]] : [])).concat(vals);
      else this.arrays[name] = vals;
      delete this.vars[name];
      return;
    }
    var v = this.expand(raw, { noGlob: true, noBrace: true }).join(' ');
    if (m[2]) { var arr = this.arrays[name] || (this.arrays[name] = []); var idx = arith(m[3], this); arr[idx] = plus ? (arr[idx] || '') + v : v; return; }
    if (local) { this.locals[this.locals.length - 1][name] = plus ? this.getVar(name) + v : v; return; }
    this.setVar(name, plus ? (/^-?\d+$/.test(this.getVar(name)) && /^-?\d+$/.test(v) && false ? '' : this.getVar(name) + v) : v);
  };

  // [ ... ] and test
  S.test = function (a) {
    var self = this;
    if (!a.length) return false;
    var p = 0;
    var num = function (s) { if (!/^\s*-?\d+\s*$/.test(s)) throw new ShellError('[: ' + s + ': integer expression expected'); return parseInt(s, 10); };
    var prim = function () {
      if (a[p] === '!') { p++; return !prim(); }
      if (a[p] === '(') { p++; var v = expr(); if (a[p] === ')') p++; return v; }
      if (/^-[zndfesrwx]$/.test(a[p]) && p + 1 < a.length && !/^-(eq|ne|lt|le|gt|ge|a|o)$/.test(a[p + 1] || '') || /^-[zn]$/.test(a[p]) && p + 1 === a.length - 0) {
        var op = a[p++], x = a[p++] === undefined ? '' : a[p - 1], fp = self.path(x);
        switch (op) {
          case '-z': return x.length === 0; case '-n': return x.length > 0;
          case '-f': return self.fs.isFile(fp); case '-d': return self.fs.isDir(fp); case '-e': return !!self.fs.nodes[fp];
          case '-s': return self.fs.isFile(fp) && self.fs.read(fp).length > 0; default: return !!self.fs.nodes[fp];
        }
      }
      var l = a[p++];
      var o = a[p];
      if (o !== undefined && /^(=|==|!=|<|>|-eq|-ne|-lt|-le|-gt|-ge)$/.test(o)) {
        p++; var r = a[p++];
        if (r === undefined) throw new ShellError('[: ' + o + ': unary operator expected');
        switch (o) {
          case '=': case '==': return l === r; case '!=': return l !== r; case '<': return l < r; case '>': return l > r;
          case '-eq': return num(l) === num(r); case '-ne': return num(l) !== num(r); case '-lt': return num(l) < num(r);
          case '-le': return num(l) <= num(r); case '-gt': return num(l) > num(r); case '-ge': return num(l) >= num(r);
        }
      }
      return l !== undefined && l !== '';
    };
    var and = function () { var v = prim(); while (a[p] === '-a') { p++; var r = prim(); v = v && r; } return v; };
    var expr = function () { var v = and(); while (a[p] === '-o') { p++; var r = and(); v = v || r; } return v; };
    var res = expr();
    if (p < a.length) throw new ShellError('[: too many arguments');
    return res;
  };
  // [[ ... ]]: words are expanded without splitting, == does pattern matching, =~ does regex
  S.dtest = function (parts) {
    var self = this, p = 0;
    var val = function (w) { return typeof w === 'string' ? self.expand(w, { noGlob: true }).join(' ') : w.op; };
    var raw = function (w) { return typeof w === 'string' ? w : w.op; };
    var prim = function () {
      var w = raw(parts[p]);
      if (w === '!') { p++; return !prim(); }
      if (w === '(') { p++; var v = orE(); p++; return v; }
      if (/^-[zndfes]$/.test(w) && parts.length > p + 1 && !/^(==|=|!=|<|>|=~|-eq|-ne|-lt|-le|-gt|-ge)$/.test(raw(parts[p + 1]))) {
        p++; var x = val(parts[p++]), fp = self.path(x);
        return w === '-z' ? x === '' : w === '-n' ? x !== '' : w === '-f' ? self.fs.isFile(fp) : w === '-d' ? self.fs.isDir(fp) : !!self.fs.nodes[fp];
      }
      var l = val(parts[p++]), o = parts[p] === undefined ? undefined : raw(parts[p]);
      if (o !== undefined && /^(==|=|!=|<|>|=~|-eq|-ne|-lt|-le|-gt|-ge)$/.test(o)) {
        p++;
        var rw = parts[p++], r;
        if (o === '=~') { r = raw(rw).replace(/^["']|["']$/g, ''); try { return new RegExp(r).test(l); } catch (e) { throw new ShellError('[[: invalid regex'); } }
        if (o === '==' || o === '=' || o === '!=') {
          var quoted = typeof rw === 'string' && /^["']/.test(rw);
          r = val(rw);
          var ok = quoted ? l === r : globRe(r, true).test(l);
          return o === '!=' ? !ok : ok;
        }
        r = val(rw);
        var n = function (s) { var v = arith(s, self); return v; };
        switch (o) { case '<': return l < r; case '>': return l > r; case '-eq': return n(l) === n(r); case '-ne': return n(l) !== n(r); case '-lt': return n(l) < n(r); case '-le': return n(l) <= n(r); case '-gt': return n(l) > n(r); case '-ge': return n(l) >= n(r); }
      }
      return l !== '';
    };
    var andE = function () { var v = prim(); while (parts[p] && raw(parts[p]) === '&&') { p++; var r = prim(); v = v && r; } return v; };
    var orE = function () { var v = andE(); while (parts[p] && raw(parts[p]) === '||') { p++; var r = andE(); v = v || r; } return v; };
    return orE();
  };

  S.call = function (argv, io, line) {
    var name = argv[0], args = argv.slice(1), self = this;
    if (this.funcs[name]) {
      var saved = this.args;
      this.args = [name].concat(args);
      this.locals.push({});
      if (this.locals.length > 200) throw new ShellError(name + ': maximum function nesting level exceeded');
      var st = 0;
      try { st = this.exec(this.funcs[name], io); } catch (e) { if (e instanceof Ret) st = e.code; else { this.locals.pop(); this.args = saved; throw e; } }
      this.locals.pop();
      this.args = saved;
      return st;
    }
    var b = BUILTINS[name];
    if (b) return b.call(this, args, io, line) || 0;
    if (name === 'git') return this.git.run(args, io);
    if (/^[A-Za-z_]\w*=/.test(name)) { io.err('bash: ' + name + ': command not found\n(Tip: no spaces around = when you make a variable, like  name=Ava)\n'); return 127; }
    io.err('bash: ' + name + ': command not found\n');
    return 127;
  };

  /* ---------- Commands ---------- */
  var lines = function (s) { if (s === null || s === undefined || s === '') return []; var l = s.split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };
  var unescape = function (s) { return s.replace(/\\(n|t|\\|e|a|r)/g, function (m, c) { return ({ n: '\n', t: '\t', '\\': '\\', e: '\x1b', a: '', r: '\r' })[c]; }); };
  var flags = function (args, known) {
    var f = {}, rest = [];
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (a === '--') { rest = rest.concat(args.slice(i + 1)); break; }
      if (/^-[A-Za-z]+$/.test(a) && a.length > 1) {
        var letters = a.slice(1).split('');
        for (var k = 0; k < letters.length; k++) {
          var l = letters[k];
          if (known && known[l] === 'arg') { f[l] = k < letters.length - 1 ? letters.slice(k + 1).join('') : args[++i]; break; }
          f[l] = true;
        }
        continue;
      }
      if (/^-\d+$/.test(a) && known && known.n) { f.n = a.slice(1); continue; }
      rest.push(a);
    }
    return { f: f, rest: rest };
  };
  var readInput = function (sh, files, io, cmd) {
    if (!files.length) return io.stdin === null || io.stdin === undefined ? sh.stdinAll() : io.stdin;
    var out = '';
    for (var i = 0; i < files.length; i++) {
      var p = sh.path(files[i]);
      if (sh.fs.isDir(p)) { io.err(cmd + ': ' + files[i] + ': Is a directory\n'); continue; }
      if (!sh.fs.isFile(p)) { io.err(cmd + ': ' + files[i] + ': No such file or directory\n'); sh.badFile = true; continue; }
      out += sh.fs.read(p);
    }
    return out;
  };
  S.stdinAll = function () { var s = this.input.join('\n'); this.input = []; return s ? s + '\n' : ''; };
  var printfFmt = function (fmt, args) {
    var out = '', ai = 0;
    var once = function () {
      var used = 0;
      var s = unescape(fmt).replace(/%([-0 +]*)(\d+)?(?:\.(\d+))?([sdifbcxo%])/g, function (m, fl, w, pr, c) {
        if (c === '%') return '%';
        used++;
        var v = args[ai++]; if (v === undefined) v = c === 's' || c === 'b' ? '' : '0';
        var r;
        if (c === 's') r = pr !== undefined ? v.slice(0, +pr) : v;
        else if (c === 'b') r = unescape(v);
        else if (c === 'd' || c === 'i') { var n = parseInt(v, 10); if (isNaN(n)) throw new ShellError('printf: ' + v + ': invalid number'); r = String(n); }
        else if (c === 'f') { var x = parseFloat(v); if (isNaN(x)) throw new ShellError('printf: ' + v + ': invalid number'); r = x.toFixed(pr === undefined ? 6 : +pr); }
        else if (c === 'c') r = v.charAt(0);
        else if (c === 'x') r = (parseInt(v, 10) || 0).toString(16);
        else r = (parseInt(v, 10) || 0).toString(8);
        if (w && r.length < +w) { var pad = new Array(+w - r.length + 1).join(fl.indexOf('0') >= 0 && c !== 's' ? '0' : ' '); r = fl.indexOf('-') >= 0 ? r + pad.replace(/0/g, ' ') : pad + r; }
        return r;
      });
      out += s;
      return used;
    };
    do { var u = once(); } while (u && ai < args.length);
    return out;
  };
  var BUILTINS = {
    echo: function (args, io) {
      var nl = true, esc = false;
      while (args.length && /^-[neE]+$/.test(args[0])) { if (args[0].indexOf('n') >= 0) nl = false; if (args[0].indexOf('e') >= 0) esc = true; args = args.slice(1); }
      var s = args.join(' ');
      io.out((esc ? unescape(s) : s) + (nl ? '\n' : ''));
      return 0;
    },
    printf: function (args, io) { if (!args.length) { io.err('printf: usage: printf format [arguments]\n'); return 2; } io.out(printfFmt(args[0], args.slice(1))); return 0; },
    read: function (args, io) {
      var o = flags(args, { p: 'arg', r: 1, a: 'arg', n: 'arg', s: 1, t: 'arg' });
      if (o.f.p) io.out(o.f.p);
      var line;
      if (io.stdin !== null && io.stdin !== undefined) {
        var ls = io.stdin.split('\n'); line = ls.length && !(ls.length === 1 && ls[0] === '') ? ls.shift() : null; io.stdin = ls.join('\n');
      } else line = this.input.length ? this.input.shift() : null;
      if (o.f.p) io.out('\n');
      if (line === null) { (o.rest.length ? o.rest : ['REPLY']).forEach(function (v) { this.setVar(v, ''); }, this); return 1; }
      if (o.f.a) { this.arrays[o.f.a] = line.trim().split(/\s+/).filter(Boolean); return 0; }
      var names = o.rest.length ? o.rest : ['REPLY'];
      if (names.length === 1) { this.setVar(names[0], names[0] === 'REPLY' ? line : line.trim()); return 0; }
      var parts = line.trim().split(/\s+/);
      for (var i = 0; i < names.length; i++) this.setVar(names[i], i === names.length - 1 ? parts.slice(i).join(' ') : parts[i] || '');
      return 0;
    },
    cd: function (args, io) {
      var to = args[0] === undefined || args[0] === '~' ? HOME : args[0] === '-' ? (this.vars.OLDPWD || this.cwd) : args[0];
      var p = this.path(to);
      if (!this.fs.nodes[p]) { io.err('bash: cd: ' + args[0] + ': No such file or directory\n'); return 1; }
      if (!this.fs.isDir(p)) { io.err('bash: cd: ' + args[0] + ': Not a directory\n'); return 1; }
      this.vars.OLDPWD = this.cwd; this.cwd = p; return 0;
    },
    pwd: function (args, io) { io.out(this.cwd + '\n'); return 0; },
    ls: function (args, io) {
      var o = flags(args), self = this, st = 0;
      var targets = o.rest.length ? o.rest : ['.'];
      var show = function (dir, label) {
        var names = self.fs.list(dir).filter(function (n) { return o.f.a || n[0] !== '.'; });
        if (o.f.a) names = ['.', '..'].concat(names);
        if (label) io.out(label + ':\n');
        if (o.f.l) {
          io.out('total ' + names.length * 4 + '\n');
          names.forEach(function (n) {
            var p = n === '.' ? dir : n === '..' ? self.fs.parent(dir) : dir + (dir === '/' ? '' : '/') + n;
            var isD = self.fs.isDir(p), size = isD ? 4096 : new TextEncoder().encode(self.fs.read(p) || '').length;
            io.out((isD ? 'drwxr-xr-x' : '-rw-r--r--') + ' 1 you you ' + String(size).padStart(5) + ' Dec 27 18:30 ' + n + '\n');
          });
        } else if (names.length) io.out(names.join('\n') + '\n');
      };
      targets.forEach(function (t, i) {
        var p = self.path(t);
        if (!self.fs.nodes[p]) { io.err("ls: cannot access '" + t + "': No such file or directory\n"); st = 2; return; }
        if (!self.fs.isDir(p)) { io.out(t + '\n'); return; }
        show(p, targets.length > 1 ? t : null);
        if (targets.length > 1 && i < targets.length - 1) io.out('\n');
      });
      return st;
    },
    mkdir: function (args, io) {
      var o = flags(args), self = this, st = 0;
      if (!o.rest.length) { io.err('mkdir: missing operand\n'); return 1; }
      o.rest.forEach(function (d) {
        var p = self.path(d);
        if (self.fs.nodes[p]) { if (!o.f.p) { io.err("mkdir: cannot create directory '" + d + "': File exists\n"); st = 1; } return; }
        if (!o.f.p && !self.fs.isDir(self.fs.parent(p))) { io.err("mkdir: cannot create directory '" + d + "': No such file or directory\n"); st = 1; return; }
        self.fs.mkdirp(p);
      });
      return st;
    },
    touch: function (args, io) {
      var self = this, st = 0;
      if (!args.length) { io.err('touch: missing file operand\n'); return 1; }
      args.forEach(function (f) { var p = self.path(f); if (!self.fs.isDir(self.fs.parent(p))) { io.err("touch: cannot touch '" + f + "': No such file or directory\n"); st = 1; return; } if (!self.fs.nodes[p]) self.fs.write(p, ''); });
      return st;
    },
    cat: function (args, io) {
      var o = flags(args); this.badFile = false;
      var s = readInput(this, o.rest, io, 'cat');
      if (o.f.n) s = lines(s).map(function (l, i) { return String(i + 1).padStart(6) + '\t' + l; }).join('\n') + (s ? '\n' : '');
      io.out(s); return this.badFile ? 1 : 0;
    },
    rm: function (args, io) {
      var o = flags(args), self = this, st = 0;
      if (!o.rest.length) { io.err('rm: missing operand\n'); return 1; }
      o.rest.forEach(function (f) {
        var p = self.path(f);
        if (!self.fs.nodes[p]) { if (!o.f.f) { io.err("rm: cannot remove '" + f + "': No such file or directory\n"); st = 1; } return; }
        if (self.fs.isDir(p) && !o.f.r && !o.f.R) { io.err("rm: cannot remove '" + f + "': Is a directory\n"); st = 1; return; }
        self.fs.remove(p);
      });
      return st;
    },
    rmdir: function (args, io) { var self = this, st = 0; args.forEach(function (d) { var p = self.path(d); if (!self.fs.isDir(p)) { io.err("rmdir: failed to remove '" + d + "': No such file or directory\n"); st = 1; return; } if (self.fs.list(p).length) { io.err("rmdir: failed to remove '" + d + "': Directory not empty\n"); st = 1; return; } self.fs.remove(p); }); return st; },
    cp: function (args, io) {
      var o = flags(args), self = this;
      if (o.rest.length < 2) { io.err('cp: missing destination file operand\n'); return 1; }
      var dest = this.path(o.rest[o.rest.length - 1]), srcs = o.rest.slice(0, -1), st = 0;
      srcs.forEach(function (s) {
        var sp = self.path(s);
        if (!self.fs.nodes[sp]) { io.err("cp: cannot stat '" + s + "': No such file or directory\n"); st = 1; return; }
        var to = self.fs.isDir(dest) ? dest + '/' + sp.replace(/^.*\//, '') : dest;
        if (self.fs.isDir(sp)) {
          if (!o.f.r && !o.f.R) { io.err("cp: -r not specified; omitting directory '" + s + "'\n"); st = 1; return; }
          Object.keys(self.fs.nodes).forEach(function (k) { if (k === sp || k.indexOf(sp + '/') === 0) self.fs.nodes[to + k.slice(sp.length)] = JSON.parse(JSON.stringify(self.fs.nodes[k])); });
        } else self.fs.write(to, self.fs.read(sp));
      });
      return st;
    },
    mv: function (args, io) {
      var self = this;
      if (args.length < 2) { io.err('mv: missing destination file operand\n'); return 1; }
      var dest = this.path(args[args.length - 1]), st = 0;
      args.slice(0, -1).forEach(function (s) {
        var sp = self.path(s);
        if (!self.fs.nodes[sp]) { io.err("mv: cannot stat '" + s + "': No such file or directory\n"); st = 1; return; }
        var to = self.fs.isDir(dest) ? dest + '/' + sp.replace(/^.*\//, '') : dest;
        Object.keys(self.fs.nodes).forEach(function (k) { if (k === sp || k.indexOf(sp + '/') === 0) { self.fs.nodes[to + k.slice(sp.length)] = self.fs.nodes[k]; delete self.fs.nodes[k]; } });
      });
      return st;
    },
    wc: function (args, io) {
      var o = flags(args), self = this;
      var one = function (s) { return { l: (s.match(/\n/g) || []).length, w: s.split(/\s+/).filter(Boolean).length, c: new TextEncoder().encode(s).length }; };
      var fmt = function (r, name) {
        var parts = [];
        var any = o.f.l || o.f.w || o.f.c || o.f.m;
        if (!any || o.f.l) parts.push(r.l); if (!any || o.f.w) parts.push(r.w); if (!any || o.f.c || o.f.m) parts.push(r.c);
        var single = parts.length === 1 && !name;
        return (single ? String(parts[0]) : parts.map(function (x) { return String(x).padStart(name || parts.length > 1 ? 7 : 0); }).join(' ').replace(/^ +/, function (m) { return name ? m : m; })) + (name ? ' ' + name : '') + '\n';
      };
      if (!o.rest.length) { var s = io.stdin === null || io.stdin === undefined ? this.stdinAll() : io.stdin; var r = one(s); io.out(fmt(r, '').replace(/^\s+/, function (m) { return Object.keys(o.f).length === 1 ? '' : m; })); return 0; }
      var tot = { l: 0, w: 0, c: 0 };
      o.rest.forEach(function (f) { var p = self.path(f); if (!self.fs.isFile(p)) { io.err('wc: ' + f + ': No such file or directory\n'); return; } var r2 = one(self.fs.read(p)); tot.l += r2.l; tot.w += r2.w; tot.c += r2.c; io.out(fmt(r2, f).replace(/^ +/, '')); });
      if (o.rest.length > 1) io.out(fmt(tot, 'total').replace(/^ +/, ''));
      return 0;
    },
    head: function (args, io) { var o = flags(args, { n: 'arg' }); var n = o.f.n === undefined ? 10 : +o.f.n; var ls = lines(readInput(this, o.rest, io, 'head')); io.out(ls.slice(0, n < 0 ? ls.length + n : n).map(function (l) { return l + '\n'; }).join('')); return 0; },
    tail: function (args, io) { var o = flags(args, { n: 'arg' }); var n = o.f.n === undefined ? 10 : +String(o.f.n).replace('+', ''); var ls = lines(readInput(this, o.rest, io, 'tail')); io.out((String(o.f.n)[0] === '+' ? ls.slice(n - 1) : ls.slice(Math.max(0, ls.length - n))).map(function (l) { return l + '\n'; }).join('')); return 0; },
    grep: function (args, io) {
      var o = flags(args, { e: 'arg' }), pat = o.f.e !== undefined ? o.f.e : o.rest.shift();
      if (pat === undefined) { io.err('Usage: grep [OPTION]... PATTERNS [FILE]...\n'); return 2; }
      var re;
      try { re = new RegExp(o.f.F ? pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pat.replace(/\\([(){}|+?])/g, '$1'), o.f.i ? 'gi' : 'g'); } catch (e) { io.err('grep: Invalid regular expression\n'); return 2; }
      var self = this, count = 0, multi = o.rest.length > 1, found = false;
      var files = o.rest.length ? o.rest : [null];
      if (o.f.r && o.rest.length) files = [].concat.apply([], o.rest.map(function (d) { var p = self.path(d); return self.fs.isDir(p) ? self.fs.files(p).map(function (f) { return (d === '.' ? '' : d.replace(/\/$/, '') + '/') + f; }) : [d]; })), multi = true;
      files.forEach(function (f) {
        var text = f === null ? (io.stdin === null || io.stdin === undefined ? self.stdinAll() : io.stdin) : (self.fs.isFile(self.path(f)) ? self.fs.read(self.path(f)) : (io.err('grep: ' + f + ': No such file or directory\n'), null));
        if (text === null) return;
        var c = 0;
        lines(text).forEach(function (l, i) {
          re.lastIndex = 0;
          var hit = re.test(l);
          if (hit === !o.f.v) {
            c++; found = true;
            if (o.f.c || o.f.l || o.f.q) return;
            var pre = (multi ? f + ':' : '') + (o.f.n ? (i + 1) + ':' : '');
            if (o.f.o && !o.f.v) { re.lastIndex = 0; var m; while ((m = re.exec(l))) { io.out(pre + m[0] + '\n'); if (!m[0]) re.lastIndex++; } }
            else io.out(pre + l + '\n');
          }
        });
        if (o.f.c) io.out((multi ? f + ':' : '') + c + '\n');
        if (o.f.l && c) io.out(f + '\n');
        count += c;
      });
      return found ? 0 : 1;
    },
    sort: function (args, io) {
      var o = flags(args, { k: 'arg', t: 'arg' }), ls = lines(readInput(this, o.rest, io, 'sort'));
      var key = function (l) { if (!o.f.k) return l; var f = l.split(o.f.t || /\s+/); return f.slice(+String(o.f.k).split(',')[0] - 1).join(' '); };
      ls.sort(function (a, b) { var x = key(a), y = key(b); if (o.f.n) return (parseFloat(x) || 0) - (parseFloat(y) || 0); if (o.f.f) { x = x.toLowerCase(); y = y.toLowerCase(); } return x < y ? -1 : x > y ? 1 : 0; });
      if (o.f.r) ls.reverse();
      if (o.f.u) ls = ls.filter(function (l, i) { return i === 0 || l !== ls[i - 1]; });
      io.out(ls.map(function (l) { return l + '\n'; }).join('')); return 0;
    },
    uniq: function (args, io) {
      var o = flags(args), ls = lines(readInput(this, o.rest, io, 'uniq')), out = [];
      ls.forEach(function (l) { if (out.length && out[out.length - 1].l === l) out[out.length - 1].n++; else out.push({ l: l, n: 1 }); });
      if (o.f.d) out = out.filter(function (x) { return x.n > 1; });
      if (o.f.u) out = out.filter(function (x) { return x.n === 1; });
      io.out(out.map(function (x) { return (o.f.c ? String(x.n).padStart(7) + ' ' : '') + x.l + '\n'; }).join('')); return 0;
    },
    cut: function (args, io) {
      var o = flags(args, { d: 'arg', f: 'arg', c: 'arg' }), ls = lines(readInput(this, o.rest, io, 'cut'));
      var ranges = function (spec) { var out = []; String(spec).split(',').forEach(function (r) { var m = /^(\d*)-(\d*)$/.exec(r); if (m) { var a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : 999; for (var i = a; i <= b; i++) out.push(i); } else out.push(+r); }); return out; };
      io.out(ls.map(function (l) {
        if (o.f.c) { var cs = ranges(o.f.c); return cs.map(function (i) { return l[i - 1] || ''; }).join('') + '\n'; }
        var d = o.f.d === undefined ? '\t' : o.f.d, fs = l.split(d);
        if (fs.length === 1) return l + '\n';
        return ranges(o.f.f).filter(function (i) { return i <= fs.length; }).map(function (i) { return fs[i - 1]; }).join(d) + '\n';
      }).join('')); return 0;
    },
    tr: function (args, io) {
      var o = flags(args), s = io.stdin === null || io.stdin === undefined ? this.stdinAll() : io.stdin;
      var set = function (x) { return String(x || '').replace(/\[:upper:\]/g, 'A-Z').replace(/\[:lower:\]/g, 'a-z').replace(/\[:digit:\]/g, '0-9').replace(/\[:space:\]/g, ' \t\n').replace(/(.)-(.)/g, function (m, a, b) { var r = ''; for (var c = a.charCodeAt(0); c <= b.charCodeAt(0); c++) r += String.fromCharCode(c); return r; }).replace(/\\n/g, '\n').replace(/\\t/g, '\t'); };
      var a = set(o.rest[0]), b = set(o.rest[1]);
      if (o.f.d) { io.out(s.split('').filter(function (c) { return a.indexOf(c) < 0; }).join('')); return 0; }
      if (o.f.s && !b) { io.out(s.replace(new RegExp('([' + a.replace(/[\]\\^-]/g, '\\$&') + '])\\1+', 'g'), '$1')); return 0; }
      io.out(s.split('').map(function (c) { var i = a.indexOf(c); return i < 0 ? c : b[Math.min(i, b.length - 1)]; }).join('')); return 0;
    },
    seq: function (args, io) {
      var n = args.map(Number), a = 1, st = 1, b;
      if (n.length === 1) b = n[0]; else if (n.length === 2) { a = n[0]; b = n[1]; } else { a = n[0]; st = n[1]; b = n[2]; }
      var out = '';
      if (st > 0) for (var i = a; i <= b; i += st) out += i + '\n'; else if (st < 0) for (var j = a; j >= b; j += st) out += j + '\n';
      io.out(out); return 0;
    },
    rev: function (args, io) { io.out(lines(readInput(this, args, io, 'rev')).map(function (l) { return Array.from(l).reverse().join('') + '\n'; }).join('')); return 0; },
    sed: function (args, io) {
      var o = flags(args, { e: 'arg' }), script = o.f.e || o.rest.shift();
      var m = /^s(.)(.*?)\1(.*?)\1([gi]*)$/.exec(script || '');
      if (!m) { io.err('sed: the learning version only does  s/old/new/  and  s/old/new/g\n'); return 1; }
      var re = new RegExp(m[2].replace(/\\([(){}|+?])/g, '$1'), m[4].indexOf('g') >= 0 ? 'g' + (m[4].indexOf('i') >= 0 ? 'i' : '') : (m[4].indexOf('i') >= 0 ? 'i' : ''));
      var rep = m[3].replace(/\\(\d)/g, '$$$1').replace(/&/g, '$$&');
      io.out(lines(readInput(this, o.rest, io, 'sed')).map(function (l) { return l.replace(re, rep) + '\n'; }).join('')); return 0;
    },
    awk: function (args, io) {
      var o = flags(args, { F: 'arg' }), prog = o.rest.shift() || '';
      var m = /^\s*\{\s*print\s*(.*?)\s*;?\s*\}\s*$/.exec(prog);
      if (!m) { io.err("awk: the learning version only does  '{print $1}'  style programs\n"); return 1; }
      var parts = m[1] ? m[1].split(/\s*,\s*/) : ['$0'];
      io.out(lines(readInput(this, o.rest, io, 'awk')).map(function (l) {
        var f = o.f.F ? l.split(o.f.F) : l.trim().split(/\s+/);
        return parts.map(function (p) { var mm = /^\$(\d+|NF)$/.exec(p); if (mm) return mm[1] === 'NF' ? f[f.length - 1] : mm[1] === '0' ? l : f[+mm[1] - 1] || ''; if (p === 'NF') return String(f.length); return p.replace(/^"|"$/g, ''); }).join(' ') + '\n';
      }).join('')); return 0;
    },
    basename: function (args, io) { var b = (args[0] || '').replace(/\/+$/, '').replace(/^.*\//, ''); if (args[1] && b.endsWith(args[1])) b = b.slice(0, -args[1].length); io.out(b + '\n'); return 0; },
    dirname: function (args, io) { var d = (args[0] || '').replace(/\/[^/]*$/, ''); io.out((d || (args[0][0] === '/' ? '/' : '.')) + '\n'); return 0; },
    true: function () { return 0; }, false: function () { return 1; }, ':': function () { return 0; },
    test: function (args) { return this.test(args) ? 0 : 1; },
    '[': function (args, io) { if (args[args.length - 1] !== ']') throw new ShellError("[: missing `]'"); return this.test(args.slice(0, -1)) ? 0 : 1; },
    exit: function (args) { throw new Exit(args.length ? parseInt(args[0], 10) || 0 : this.status); },
    return: function (args) { throw new Ret(args.length ? parseInt(args[0], 10) || 0 : this.status); },
    break: function (args) { throw new Brk(args.length ? +args[0] : 1); },
    continue: function (args) { throw new Cont(args.length ? +args[0] : 1); },
    local: function (args) { var self = this; if (!this.locals.length) throw new ShellError('local: can only be used in a function'); args.forEach(function (a) { if (/=/.test(a)) self.assign(a, true); else self.locals[self.locals.length - 1][a] = ''; }); return 0; },
    export: function (args) { var self = this; args.forEach(function (a) { if (/=/.test(a)) self.assign(a); }); return 0; },
    declare: function (args) { var self = this; args.filter(function (a) { return a[0] !== '-'; }).forEach(function (a) { if (/=/.test(a)) self.assign(a); else if (args.indexOf('-a') >= 0) self.arrays[a] = []; }); return 0; },
    readonly: function (args) { var self = this; args.forEach(function (a) { if (/=/.test(a)) self.assign(a); }); return 0; },
    unset: function (args) { var self = this; args.forEach(function (a) { delete self.vars[a]; delete self.arrays[a]; delete self.funcs[a]; }); return 0; },
    shift: function (args) { var n = args.length ? +args[0] : 1; this.args = [this.args[0]].concat(this.args.slice(1 + n)); return 0; },
    let: function (args) { var r = 0, self = this; args.forEach(function (a) { r = arith(a, self); }); return r ? 0 : 1; },
    expr: function (args, io) {
      var a = args;
      if (a.length === 3) {
        var x = parseInt(a[0], 10), y = parseInt(a[2], 10), r;
        switch (a[1]) { case '+': r = x + y; break; case '-': r = x - y; break; case '*': r = x * y; break; case '/': if (!y) { io.err('expr: division by zero\n'); return 2; } r = Math.trunc(x / y); break; case '%': r = x % y; break; case '<': r = +(x < y); break; case '>': r = +(x > y); break; case '=': r = +(a[0] === a[2]); break; default: io.err('expr: syntax error\n'); return 2; }
        io.out(r + '\n'); return r ? 0 : 1;
      }
      if (a[0] === 'length') { io.out(String((a[1] || '').length) + '\n'); return 0; }
      io.out((a[0] || '') + '\n'); return 0;
    },
    sleep: function () { return 0; },
    clear: function () { return 0; },
    date: function (args, io) { var d = new Date(); var days = 'Sun Mon Tue Wed Thu Fri Sat'.split(' '), mons = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '); if (args[0] === '+%Y') { io.out(d.getFullYear() + '\n'); return 0; } io.out(days[d.getDay()] + ' ' + mons[d.getMonth()] + ' ' + String(d.getDate()).padStart(2) + ' ' + d.toTimeString().slice(0, 8) + ' ' + d.getFullYear() + '\n'); return 0; },
    whoami: function (args, io) { io.out('you\n'); return 0; },
    history: function () { return 0; },
    tee: function (args, io) { var o = flags(args), s = io.stdin === null || io.stdin === undefined ? this.stdinAll() : io.stdin, self = this; o.rest.forEach(function (f) { var p = self.path(f); self.fs.write(p, (o.f.a && self.fs.isFile(p) ? self.fs.read(p) : '') + s); }); io.out(s); return 0; },
    find: function (args, io) {
      var dir = args[0] && args[0][0] !== '-' ? args[0] : '.', i = args.indexOf('-name'), t = args.indexOf('-type');
      var re = i >= 0 ? globRe(args[i + 1], true) : null, type = t >= 0 ? args[t + 1] : null, self = this, base = this.path(dir);
      var out = [dir];
      Object.keys(this.fs.nodes).sort().forEach(function (k) { if (k.indexOf(base + '/') === 0) out.push((dir.replace(/\/$/, '') + k.slice(base.length))); });
      out = out.filter(function (p) { var full = self.path(p); if (type === 'f' && !self.fs.isFile(full)) return false; if (type === 'd' && !self.fs.isDir(full)) return false; if (re && !re.test(p.replace(/^.*\//, ''))) return false; return true; });
      io.out(out.map(function (p) { return p + '\n'; }).join('')); return 0;
    },
    type: function (args, io) { var self = this; args.forEach(function (a) { io.out(a + (self.funcs[a] ? ' is a function' : BUILTINS[a] ? ' is a shell builtin' : a === 'git' ? ' is /usr/bin/git' : ' not found') + '\n'); }); return 0; },
    source: function () { return 0; },
    set: function () { return 0; },
    shopt: function () { return 0; },
    trap: function () { return 0; },
    nano: function (args, io) { io.err("nano: there's no editor here. Use  echo \"text\" > " + (args[0] || 'file.txt') + "  to write a file.\n"); return 1; },
    vim: function (args, io) { io.err("vim: there's no editor here. Use  echo \"text\" > " + (args[0] || 'file.txt') + "  to write a file.\n"); return 1; }
  };
  BUILTINS.code = BUILTINS.nano; BUILTINS.vi = BUILTINS.vim;

  /* ---------- Pretend Git ---------- */
  function Git(sh) { this.sh = sh; this.root = null; this.commits = {}; this.branches = {}; this.head = 'main'; this.index = null; this.n = 0; this.remotes = {}; this.pushed = {}; this.cfg = {}; this.merging = null; }
  var Gt = Git.prototype;
  var hash = function (s) {
    var h1 = 0x811c9dc5, h2 = 0x1b873593;
    for (var i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0; h2 = Math.imul(h2 + s.charCodeAt(i), 2246822519) >>> 0; }
    var x = (h1.toString(16) + h2.toString(16) + (h1 ^ h2).toString(16)).padEnd(40, '7');
    return x.slice(0, 40);
  };
  Gt.files = function () { var self = this, out = {}; this.sh.fs.files(this.root).forEach(function (f) { if (f.indexOf('.git/') !== 0 && f !== '.git') out[f] = self.sh.fs.read(self.root + '/' + f); }); return out; };
  Gt.headCommit = function () { return this.branches[this.head] ? this.commits[this.branches[this.head]] : null; };
  Gt.tree = function (c) { return c ? c.tree : {}; };
  Gt.ignored = function () {
    var gi = this.sh.fs.read(this.root + '/.gitignore');
    if (!gi) return function () { return false; };
    var pats = gi.split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l && l[0] !== '#'; });
    return function (f) { return pats.some(function (p) { var re = globRe(p.replace(/\/$/, ''), true); return re.test(f) || re.test(f.replace(/^.*\//, '')) || f.split('/').some(function (part) { return re.test(part); }); }); };
  };
  Gt.short = function (h) { return h.slice(0, 7); };
  var countLines = function (a, b) {
    // insertions/deletions with a simple longest-common-subsequence
    var x = lines(a || ''), y = lines(b || ''), n = x.length, m = y.length;
    var dp = []; for (var i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); }
    for (var i2 = n - 1; i2 >= 0; i2--) for (var j = m - 1; j >= 0; j--) dp[i2][j] = x[i2] === y[j] ? dp[i2 + 1][j + 1] + 1 : Math.max(dp[i2 + 1][j], dp[i2][j + 1]);
    var ops = [], p = 0, q = 0;
    while (p < n && q < m) { if (x[p] === y[q]) { ops.push([' ', x[p]]); p++; q++; } else if (dp[p + 1][q] >= dp[p][q + 1]) { ops.push(['-', x[p]]); p++; } else { ops.push(['+', y[q]]); q++; } }
    while (p < n) ops.push(['-', x[p++]]); while (q < m) ops.push(['+', y[q++]]);
    return { ops: ops, ins: ops.filter(function (o) { return o[0] === '+'; }).length, del: ops.filter(function (o) { return o[0] === '-'; }).length, a: n, b: m };
  };
  Gt.statusOf = function () {
    var head = this.tree(this.headCommit()), idx = this.index, work = this.files(), ign = this.ignored();
    var staged = [], unstaged = [], untracked = [];
    var all = {};
    [head, idx, work].forEach(function (t) { Object.keys(t).forEach(function (k) { all[k] = 1; }); });
    Object.keys(all).sort().forEach(function (f) {
      var h = head[f], i = idx[f], w = work[f];
      if (i !== undefined && h === undefined) staged.push(['new file', f]);
      else if (i === undefined && h !== undefined) staged.push(['deleted', f]);
      else if (i !== undefined && h !== undefined && i !== h) staged.push(['modified', f]);
      if (i !== undefined && w === undefined) unstaged.push(['deleted', f]);
      else if (i !== undefined && w !== undefined && w !== i) unstaged.push(['modified', f]);
      if (i === undefined && w !== undefined && !ign(f)) untracked.push(f);
    });
    return { staged: staged, unstaged: unstaged, untracked: untracked };
  };
  Gt.need = function (io) {
    if (this.root && (this.sh.cwd === this.root || this.sh.cwd.indexOf(this.root + '/') === 0)) return true;
    io.err('fatal: not a git repository (or any of the parent directories): .git\n');
    return false;
  };
  Gt.rel = function (p) { var full = this.sh.path(p); return full === this.root ? '' : full.slice(this.root.length + 1); };
  Gt.commit = function (msg, parents) {
    var tree = Object.assign({}, this.index);
    this.n++;
    var h = hash(msg + '|' + JSON.stringify(tree) + '|' + parents.join(',') + '|' + this.n);
    this.commits[h] = { hash: h, msg: msg, tree: tree, parents: parents, n: this.n, author: (this.cfg['user.name'] || 'You') + ' <' + (this.cfg['user.email'] || 'you@example.com') + '>' };
    this.branches[this.head] = h;
    return h;
  };
  Gt.dateOf = function (c) {
    var d = new Date(2026, 0, 5, 10, 0 + c.n * 7);
    var days = 'Sun Mon Tue Wed Thu Fri Sat'.split(' '), mons = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
    return days[d.getDay()] + ' ' + mons[d.getMonth()] + ' ' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':00 ' + d.getFullYear() + ' +0800';
  };
  Gt.ancestors = function (h) { var seen = {}, stack = [h], self = this; while (stack.length) { var x = stack.pop(); if (!x || seen[x]) continue; seen[x] = 1; (self.commits[x].parents || []).forEach(function (p) { stack.push(p); }); } return seen; };
  Gt.decor = function (h) {
    var self = this, names = [];
    Object.keys(this.branches).sort().forEach(function (b) { if (self.branches[b] === h) names.push(b === self.head ? 'HEAD -> ' + b : b); });
    Object.keys(this.pushed).sort().forEach(function (k) { if (self.pushed[k] === h) names.push(k); });
    names.sort(function (a, b) { return a.indexOf('HEAD') === 0 ? -1 : b.indexOf('HEAD') === 0 ? 1 : 0; });
    return names.length ? ' (' + names.join(', ') + ')' : '';
  };
  Gt.writeTree = function (tree) {
    var self = this, cur = this.files();
    Object.keys(cur).forEach(function (f) { if (!(f in tree) && (self.index[f] !== undefined || self.tree(self.headCommit())[f] !== undefined)) self.sh.fs.remove(self.root + '/' + f); });
    Object.keys(tree).forEach(function (f) { var p = self.root + '/' + f; self.sh.fs.mkdirp(self.sh.fs.parent(p)); self.sh.fs.write(p, tree[f]); });
  };
  Gt.changeSummary = function (fromTree, toTree, io, showCreate) {
    var files = {}, ins = 0, del = 0, created = [], deleted = [];
    Object.keys(fromTree).concat(Object.keys(toTree)).forEach(function (f) { files[f] = 1; });
    var changed = Object.keys(files).filter(function (f) { return fromTree[f] !== toTree[f]; }).sort();
    changed.forEach(function (f) { var c = countLines(fromTree[f], toTree[f]); ins += c.ins; del += c.del; if (fromTree[f] === undefined) created.push(f); if (toTree[f] === undefined) deleted.push(f); });
    var s = ' ' + changed.length + ' file' + (changed.length === 1 ? '' : 's') + ' changed';
    if (ins || !del) s += ', ' + ins + ' insertion' + (ins === 1 ? '' : 's') + '(+)';
    if (del) s += ', ' + del + ' deletion' + (del === 1 ? '' : 's') + '(-)';
    io.out(s + '\n');
    if (showCreate) { created.forEach(function (f) { io.out(' create mode 100644 ' + f + '\n'); }); deleted.forEach(function (f) { io.out(' delete mode 100644 ' + f + '\n'); }); }
  };
  Gt.diffText = function (a, b, f, io) {
    var c = countLines(a, b);
    io.out('diff --git a/' + f + ' b/' + f + '\n');
    if (a === undefined) io.out('new file mode 100644\n');
    if (b === undefined) io.out('deleted file mode 100644\n');
    io.out('index ' + (a === undefined ? '0000000' : hash(a).slice(0, 7)) + '..' + (b === undefined ? '0000000' : hash(b).slice(0, 7)) + (a !== undefined && b !== undefined ? ' 100644' : '') + '\n');
    io.out('--- ' + (a === undefined ? '/dev/null' : 'a/' + f) + '\n+++ ' + (b === undefined ? '/dev/null' : 'b/' + f) + '\n');
    io.out('@@ -' + (c.a ? '1' + (c.a === 1 ? '' : ',' + c.a) : '0,0') + ' +' + (c.b ? '1' + (c.b === 1 ? '' : ',' + c.b) : '0,0') + ' @@\n');
    c.ops.forEach(function (o) { io.out(o[0] + o[1] + '\n'); });
  };
  Gt.run = function (args, io) {
    var self = this, sub = args[0], rest = args.slice(1), o;
    switch (sub) {
      case undefined: case '--help': case 'help':
        io.out('usage: git <command>\n\n   init      start a repository\n   status    see what changed\n   add       stage changes\n   commit    save a snapshot\n   log       see history\n   diff      see exact changes\n   branch    list or make branches\n   switch    move to a branch\n   merge     join a branch in\n   restore   undo changes to a file\n   push/pull share with a remote\n');
        return 0;
      case '--version': case 'version': io.out('git version 2.47.1\n'); return 0;
      case 'config': {
        var key = rest.filter(function (a) { return a[0] !== '-'; });
        if (key.length >= 2) this.cfg[key[0]] = key.slice(1).join(' ');
        else if (key.length === 1) { if (this.cfg[key[0]] === undefined) return 1; io.out(this.cfg[key[0]] + '\n'); }
        return 0;
      }
      case 'init': {
        var dir = rest[0] ? this.sh.path(rest[0]) : this.sh.cwd;
        if (rest[0]) this.sh.fs.mkdirp(dir);
        if (this.root === dir) { io.out('Reinitialized existing Git repository in ' + dir + '/.git/\n'); return 0; }
        this.root = dir; this.commits = {}; this.branches = {}; this.head = 'main'; this.index = {}; this.n = 0;
        this.sh.fs.mkdirp(dir + '/.git');
        io.out('Initialized empty Git repository in ' + dir + '/.git/\n');
        return 0;
      }
      case 'clone': {
        var url = rest[0] || '', name = (rest[1] || url.replace(/\/$/, '').replace(/^.*\//, '').replace(/\.git$/, '')) || 'repo';
        var dir2 = this.sh.path(name);
        if (this.sh.fs.nodes[dir2]) { io.err("fatal: destination path '" + name + "' already exists and is not an empty directory.\n"); return 128; }
        io.err("Cloning into '" + name + "'...\n");
        this.sh.fs.mkdirp(dir2 + '/.git');
        this.root = dir2; this.commits = {}; this.branches = {}; this.head = 'main'; this.n = 0;
        this.index = { 'README.md': '# ' + name + '\n\nCloned from ' + url + '\n' };
        this.writeTree(this.index);
        var h0 = this.commit('Initial commit', []);
        this.remotes.origin = url; this.pushed['origin/main'] = h0;
        return 0;
      }
    }
    if (!this.need(io)) return 128;
    switch (sub) {
      case 'status': {
        var st = this.statusOf(), hc = this.headCommit();
        if (rest.indexOf('-s') >= 0 || rest.indexOf('--short') >= 0) {
          var map = {};
          st.staged.forEach(function (x) { map[x[1]] = (map[x[1]] || '  ').split(''); map[x[1]][0] = x[0] === 'new file' ? 'A' : x[0] === 'deleted' ? 'D' : 'M'; map[x[1]] = map[x[1]].join(''); });
          st.unstaged.forEach(function (x) { var a = (map[x[1]] || '  ').split(''); a[1] = x[0] === 'deleted' ? 'D' : 'M'; map[x[1]] = a.join(''); });
          Object.keys(map).sort().forEach(function (f) { io.out(map[f] + ' ' + f + '\n'); });
          st.untracked.forEach(function (f) { io.out('?? ' + f + '\n'); });
          return 0;
        }
        io.out('On branch ' + this.head + '\n');
        if (this.remotes.origin && this.pushed['origin/' + this.head]) {
          var ahead = 0, cur = this.branches[this.head], anc = this.ancestors(this.pushed['origin/' + this.head]);
          var all = this.ancestors(cur); Object.keys(all).forEach(function (h) { if (!anc[h]) ahead++; });
          io.out(ahead ? "Your branch is ahead of 'origin/" + this.head + "' by " + ahead + ' commit' + (ahead === 1 ? '' : 's') + '.\n  (use "git push" to publish your local commits)\n' : "Your branch is up to date with 'origin/" + this.head + "'.\n");
        }
        if (this.merging) io.out('\nYou have unmerged paths.\n  (fix conflicts and run "git commit")\n');
        if (!hc) io.out('\nNo commits yet\n');
        var pad = function (k) { return (k + ':').padEnd(12); };
        if (st.staged.length) { io.out('\nChanges to be committed:\n  (use "git ' + (hc ? 'restore --staged' : 'rm --cached') + ' <file>..." to unstage)\n'); st.staged.forEach(function (x) { io.out('\t' + pad(x[0]) + x[1] + '\n'); }); }
        if (st.unstaged.length) { io.out('\nChanges not staged for commit:\n  (use "git add' + (st.unstaged.some(function (x) { return x[0] === 'deleted'; }) ? '/rm' : '') + ' <file>..." to update what will be committed)\n  (use "git restore <file>..." to discard changes in working directory)\n'); st.unstaged.forEach(function (x) { io.out('\t' + pad(x[0]) + x[1] + '\n'); }); }
        if (st.untracked.length) { io.out('\nUntracked files:\n  (use "git add <file>..." to include in what will be committed)\n'); st.untracked.forEach(function (f) { io.out('\t' + f + '\n'); }); }
        io.out('\n');
        if (!st.staged.length) {
          if (st.unstaged.length) io.out('no changes added to commit (use "git add" and/or "git commit -a")\n');
          else if (st.untracked.length) io.out('nothing added to commit but untracked files present (use "git add" to track)\n');
          else io.out(hc ? 'nothing to commit, working tree clean\n' : 'nothing to commit (create/copy files and use "git add" to track)\n');
        }
        return 0;
      }
      case 'add': {
        if (!rest.length) { io.err('Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?\n'); return 0; }
        var work = this.files(), ign = this.ignored(), bad = null;
        rest.forEach(function (a) {
          if (a === '-A' || a === '--all' || a === '.' || a === '-u') {
            var base = a === '.' ? self.rel('.') : '';
            Object.keys(work).forEach(function (f) { if ((!base || f.indexOf(base + '/') === 0) && !ign(f) && (a !== '-u' || self.index[f] !== undefined)) self.index[f] = work[f]; });
            Object.keys(self.index).forEach(function (f) { if (work[f] === undefined && (!base || f.indexOf(base + '/') === 0)) delete self.index[f]; });
            return;
          }
          var expanded = self.sh.glob(a).length ? self.sh.glob(a) : [a];
          expanded.forEach(function (x) {
            var r = self.rel(x);
            var matched = Object.keys(work).filter(function (f) { return f === r || f.indexOf(r + '/') === 0; });
            if (!matched.length && self.index[r] !== undefined) { delete self.index[r]; return; }
            if (!matched.length) { bad = x; return; }
            matched.forEach(function (f) { self.index[f] = work[f]; });
          });
        });
        if (bad) { io.err("fatal: pathspec '" + bad + "' did not match any files\n"); return 128; }
        return 0;
      }
      case 'commit': {
        o = { m: null, a: false, amend: false };
        for (var i = 0; i < rest.length; i++) {
          if (rest[i] === '-m' || rest[i] === '--message') o.m = (o.m ? o.m + '\n\n' : '') + rest[++i];
          else if (rest[i] === '-am' || rest[i] === '-a') { o.a = true; if (rest[i] === '-am') o.m = rest[++i]; }
          else if (rest[i] === '--amend') o.amend = true;
          else if (/^-m./.test(rest[i])) o.m = rest[i].slice(2);
        }
        if (o.a) { var w = this.files(); Object.keys(this.index).forEach(function (f) { if (w[f] === undefined) delete self.index[f]; else self.index[f] = w[f]; }); }
        if (o.m === null) { io.err('error: no commit message. In this app write it with -m, like:  git commit -m "Add homepage"\n'); return 1; }
        if (!o.m.trim()) { io.err('Aborting commit due to empty commit message.\n'); return 1; }
        var hc2 = this.headCommit();
        if (this.merging) {
          var conflictLeft = Object.keys(this.index).filter(function (f) { return /^<<<<<<< /m.test(self.index[f]); });
          if (conflictLeft.length) { io.err('error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use \'git add <file>\'\n' + conflictLeft.map(function (f) { return 'U\t' + f + '\n'; }).join('') + 'fatal: Exiting because of an unresolved conflict.\n'); return 128; }
        }
        if (!this.merging && !o.amend && JSON.stringify(sortObj(this.index)) === JSON.stringify(sortObj(this.tree(hc2)))) {
          var st2 = this.statusOf();
          io.out('On branch ' + this.head + '\n' + (!hc2 ? '\nInitial commit\n\n' : ''));
          if (st2.unstaged.length) io.out('Changes not staged for commit:\n' + st2.unstaged.map(function (x) { return '\t' + (x[0] + ':').padEnd(12) + x[1] + '\n'; }).join('') + '\nno changes added to commit (use "git add" and/or "git commit -a")\n');
          else if (st2.untracked.length) io.out('Untracked files:\n' + st2.untracked.map(function (f) { return '\t' + f + '\n'; }).join('') + '\nnothing added to commit but untracked files present (use "git add" to track)\n');
          else io.out('nothing to commit, working tree clean\n');
          return 1;
        }
        var parents = hc2 ? [hc2.hash] : [];
        if (o.amend && hc2) parents = hc2.parents;
        if (this.merging) parents.push(this.merging.hash);
        var before = o.amend && hc2 && hc2.parents[0] ? this.commits[hc2.parents[0]].tree : this.tree(hc2);
        var h = this.commit(o.m, parents);
        io.out('[' + this.head + (parents.length ? '' : ' (root-commit)') + ' ' + this.short(h) + '] ' + o.m.split('\n')[0] + '\n');
        this.changeSummary(before, this.index, io, true);
        this.merging = null;
        return 0;
      }
      case 'log': {
        var one = rest.indexOf('--oneline') >= 0, nIdx = rest.findIndex(function (a) { return /^-\d+$/.test(a) || a === '-n'; });
        var limit = nIdx < 0 ? Infinity : rest[nIdx] === '-n' ? +rest[nIdx + 1] : +rest[nIdx].slice(1);
        var start = this.branches[this.head];
        var target = rest.filter(function (a) { return a[0] !== '-' && self.branches[a]; })[0];
        if (target) start = this.branches[target];
        if (!start) { io.err("fatal: your current branch '" + this.head + "' does not have any commits yet\n"); return 128; }
        var list = Object.keys(this.ancestors(start)).map(function (h) { return self.commits[h]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, limit);
        var graph = rest.indexOf('--graph') >= 0;
        list.forEach(function (c, k) {
          if (one) io.out((graph ? '* ' : '') + '\x1b' + self.short(c.hash) + self.decor(c.hash) + ' ' + c.msg.split('\n')[0] + '\n');
          else {
            io.out((k ? '\n' : '') + 'commit ' + c.hash + self.decor(c.hash) + '\n' + (c.parents.length > 1 ? 'Merge: ' + c.parents.map(function (p) { return p.slice(0, 7); }).join(' ') + '\n' : '') + 'Author: ' + c.author + '\nDate:   ' + self.dateOf(c) + '\n\n' + c.msg.split('\n').map(function (l) { return '    ' + l + '\n'; }).join(''));
          }
        });
        return 0;
      }
      case 'diff': {
        var staged = rest.indexOf('--staged') >= 0 || rest.indexOf('--cached') >= 0;
        var stat = rest.indexOf('--stat') >= 0;
        var only = rest.filter(function (a) { return a[0] !== '-'; }).map(function (a) { return self.rel(a); });
        var A = staged ? this.tree(this.headCommit()) : this.index, B = staged ? this.index : this.files();
        var names = {}; Object.keys(A).forEach(function (f) { names[f] = 1; }); if (staged) Object.keys(B).forEach(function (f) { names[f] = 1; });
        Object.keys(names).sort().forEach(function (f) {
          if (only.length && only.indexOf(f) < 0) return;
          var a = A[f], b = B[f];
          if (a === b) return;
          if (!staged && a === undefined) return;
          if (stat) { var c = countLines(a, b); io.out(' ' + f + ' | ' + (c.ins + c.del) + ' ' + new Array(c.ins + 1).join('+') + new Array(c.del + 1).join('-') + '\n'); }
          else self.diffText(a, b, f, io);
        });
        return 0;
      }
      case 'branch': {
        var del = rest.indexOf('-d') >= 0 || rest.indexOf('-D') >= 0, names2 = rest.filter(function (a) { return a[0] !== '-'; });
        if (rest.indexOf('-m') >= 0 && names2.length) {
          var from = names2.length > 1 ? names2[0] : this.head, to = names2[names2.length - 1];
          this.branches[to] = this.branches[from]; delete this.branches[from]; if (this.head === from) this.head = to; return 0;
        }
        if (!names2.length) {
          var all = Object.keys(this.branches).sort();
          if (!all.length && this.head) return 0;
          all.forEach(function (b) { io.out((b === self.head ? '* ' : '  ') + b + '\n'); });
          return 0;
        }
        if (del) {
          var b = names2[0];
          if (!this.branches[b]) { io.err("error: branch '" + b + "' not found\n"); return 1; }
          if (b === this.head) { io.err("error: cannot delete branch '" + b + "' used by worktree at '" + this.root + "'\n"); return 1; }
          if (rest.indexOf('-D') < 0 && !this.ancestors(this.branches[this.head])[this.branches[b]]) { io.err("error: the branch '" + b + "' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D " + b + "'\n"); return 1; }
          io.out('Deleted branch ' + b + ' (was ' + this.short(this.branches[b]) + ').\n');
          delete this.branches[b]; return 0;
        }
        if (!this.branches[this.head]) { io.err("fatal: not a valid object name: '" + this.head + "'\n"); return 128; }
        if (this.branches[names2[0]]) { io.err("fatal: a branch named '" + names2[0] + "' already exists\n"); return 128; }
        this.branches[names2[0]] = this.branches[this.head];
        return 0;
      }
      case 'checkout': case 'switch': {
        var create = rest.indexOf('-b') >= 0 || rest.indexOf('-c') >= 0 || rest.indexOf('-B') >= 0;
        var target2 = rest.filter(function (a) { return a[0] !== '-'; })[0];
        if (sub === 'checkout' && rest[0] === '--') return this.run(['restore'].concat(rest.slice(1)), io);
        if (!target2) { io.err('fatal: missing branch name\n'); return 128; }
        if (sub === 'checkout' && !create && !this.branches[target2] && this.index[this.rel(target2)] !== undefined) return this.run(['restore', target2], io);
        if (create) {
          if (this.branches[target2]) { io.err("fatal: a branch named '" + target2 + "' already exists\n"); return 128; }
          if (this.branches[this.head]) this.branches[target2] = this.branches[this.head];
          this.head = target2;
          io.err("Switched to a new branch '" + target2 + "'\n");
          return 0;
        }
        if (!this.branches[target2]) { io.err(sub === 'switch' ? "fatal: invalid reference: " + target2 + '\n' : "error: pathspec '" + target2 + "' did not match any file(s) known to git\n"); return 128; }
        if (target2 === this.head) { io.err("Already on '" + target2 + "'\n"); return 0; }
        var st3 = this.statusOf(), newTree = this.commits[this.branches[target2]].tree, curTree = this.tree(this.headCommit());
        var blocked = st3.unstaged.concat(st3.staged).map(function (x) { return x[1]; }).filter(function (f) { return newTree[f] !== curTree[f]; });
        if (blocked.length) { io.err('error: Your local changes to the following files would be overwritten by checkout:\n' + blocked.map(function (f) { return '\t' + f + '\n'; }).join('') + 'Please commit your changes or stash them before you switch branches.\nAborting\n'); return 1; }
        // keep uncommitted changes that don't clash
        var work2 = this.files();
        Object.keys(curTree).forEach(function (f) { if (!(f in newTree) && work2[f] === curTree[f]) { self.sh.fs.remove(self.root + '/' + f); delete self.index[f]; } });
        Object.keys(newTree).forEach(function (f) { if (curTree[f] !== newTree[f]) { var p = self.root + '/' + f; self.sh.fs.mkdirp(self.sh.fs.parent(p)); self.sh.fs.write(p, newTree[f]); self.index[f] = newTree[f]; } });
        this.head = target2;
        io.err("Switched to branch '" + target2 + "'\n");
        return 0;
      }
      case 'merge': {
        if (rest[0] === '--abort') { if (!this.merging) { io.err('fatal: There is no merge to abort (MERGE_HEAD missing).\n'); return 128; } var ht = this.tree(this.headCommit()); this.index = Object.assign({}, ht); this.writeTree(ht); this.merging = null; return 0; }
        var other = rest.filter(function (a) { return a[0] !== '-'; })[0];
        if (!other || !this.branches[other]) { io.err('merge: ' + other + ' - not something we can merge\n'); return 1; }
        var ours = this.branches[this.head], theirs = this.branches[other];
        var ancOurs = this.ancestors(ours), ancTheirs = this.ancestors(theirs);
        if (ancOurs[theirs]) { io.out('Already up to date.\n'); return 0; }
        if (ancTheirs[ours]) {
          io.out('Updating ' + this.short(ours) + '..' + this.short(theirs) + '\nFast-forward\n');
          var fromT = this.commits[ours].tree, toT = this.commits[theirs].tree;
          var files = Object.keys(Object.assign({}, fromT, toT)).filter(function (f) { return fromT[f] !== toT[f]; }).sort();
          files.forEach(function (f) { var c = countLines(fromT[f], toT[f]); io.out(' ' + f + ' | ' + (c.ins + c.del) + ' ' + new Array(c.ins + 1).join('+') + new Array(c.del + 1).join('-') + '\n'); });
          this.changeSummary(fromT, toT, io, true);
          this.branches[this.head] = theirs;
          this.index = Object.assign({}, toT);
          this.writeTree(toT);
          return 0;
        }
        // three-way merge
        var base = null, best = -1;
        Object.keys(ancOurs).forEach(function (h) { if (ancTheirs[h] && self.commits[h].n > best) { best = self.commits[h].n; base = h; } });
        var B0 = base ? this.commits[base].tree : {}, O = this.commits[ours].tree, T = this.commits[theirs].tree;
        var result = {}, conflicts = [];
        Object.keys(Object.assign({}, B0, O, T)).sort().forEach(function (f) {
          var b = B0[f], o2 = O[f], t = T[f];
          if (o2 === t) { if (o2 !== undefined) result[f] = o2; return; }
          if (o2 === b) { if (t !== undefined) result[f] = t; return; }
          if (t === b) { if (o2 !== undefined) result[f] = o2; return; }
          conflicts.push(f);
          io.out('Auto-merging ' + f + '\n');
          result[f] = '<<<<<<< HEAD\n' + (o2 || '') + (o2 && !/\n$/.test(o2) ? '\n' : '') + '=======\n' + (t || '') + (t && !/\n$/.test(t) ? '\n' : '') + '>>>>>>> ' + other + '\n';
        });
        this.index = result;
        this.writeTree(result);
        if (conflicts.length) {
          conflicts.forEach(function (f) { io.out('CONFLICT (content): Merge conflict in ' + f + '\n'); });
          io.out('Automatic merge failed; fix conflicts and then commit the result.\n');
          this.merging = this.commits[theirs];
          return 1;
        }
        this.merging = this.commits[theirs];
        var mh = this.commit("Merge branch '" + other + "'", [ours, theirs]);
        this.merging = null;
        io.out("Merge made by the 'ort' strategy.\n");
        this.changeSummary(O, result, io, true);
        return 0;
      }
      case 'restore': {
        var stagedR = rest.indexOf('--staged') >= 0 || rest.indexOf('-S') >= 0;
        var targets = rest.filter(function (a) { return a[0] !== '-'; });
        if (!targets.length) { io.err('fatal: you must specify path(s) to restore\n'); return 128; }
        var htree = this.tree(this.headCommit());
        var bad2 = null;
        targets.forEach(function (t) {
          var fs2 = t === '.' ? Object.keys(Object.assign({}, self.index, htree)) : [self.rel(t)];
          fs2.forEach(function (f) {
            if (stagedR) { if (htree[f] === undefined && self.index[f] === undefined) { bad2 = t; return; } if (htree[f] === undefined) delete self.index[f]; else self.index[f] = htree[f]; }
            else { if (self.index[f] === undefined) { bad2 = t; return; } var p = self.root + '/' + f; self.sh.fs.write(p, self.index[f]); }
          });
        });
        if (bad2) { io.err("error: pathspec '" + bad2 + "' did not match any file(s) known to git\n"); return 1; }
        return 0;
      }
      case 'rm': {
        var cached = rest.indexOf('--cached') >= 0, ts = rest.filter(function (a) { return a[0] !== '-'; });
        for (var q = 0; q < ts.length; q++) {
          var f = this.rel(ts[q]);
          if (this.index[f] === undefined) { io.err("fatal: pathspec '" + ts[q] + "' did not match any files\n"); return 128; }
          delete this.index[f];
          if (!cached) this.sh.fs.remove(this.root + '/' + f);
          io.out("rm '" + f + "'\n");
        }
        return 0;
      }
      case 'mv': {
        var a1 = this.rel(rest[0]), b1 = this.rel(rest[1]);
        if (this.index[a1] === undefined) { io.err('fatal: not under version control, source=' + rest[0] + ', destination=' + rest[1] + '\n'); return 128; }
        this.sh.fs.write(this.root + '/' + b1, this.sh.fs.read(this.root + '/' + a1)); this.sh.fs.remove(this.root + '/' + a1);
        this.index[b1] = this.index[a1]; delete this.index[a1];
        return 0;
      }
      case 'remote': {
        if (rest[0] === 'add') { if (this.remotes[rest[1]]) { io.err('error: remote ' + rest[1] + ' already exists.\n'); return 3; } this.remotes[rest[1]] = rest[2]; return 0; }
        if (rest[0] === 'remove' || rest[0] === 'rm') { delete this.remotes[rest[1]]; return 0; }
        Object.keys(this.remotes).forEach(function (r) { io.out(rest[0] === '-v' ? r + '\t' + self.remotes[r] + ' (fetch)\n' + r + '\t' + self.remotes[r] + ' (push)\n' : r + '\n'); });
        return 0;
      }
      case 'push': {
        var pos = rest.filter(function (a) { return a[0] !== '-'; });
        var remote = pos[0] || 'origin', br = pos[1] || this.head;
        if (!this.remotes[remote]) { io.err("fatal: '" + remote + "' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n"); return 128; }
        if (!pos.length && !this.pushed[remote + '/' + br] && rest.indexOf('-u') < 0) { io.err('fatal: The current branch ' + br + ' has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream ' + remote + ' ' + br + '\n\n'); return 128; }
        if (!this.branches[br]) { io.err('error: src refspec ' + br + ' does not match any\n'); return 1; }
        var old = this.pushed[remote + '/' + br];
        if (old === this.branches[br]) { io.err('Everything up-to-date\n'); return 0; }
        io.err('To ' + this.remotes[remote] + '\n' + (old ? '   ' + this.short(old) + '..' + this.short(this.branches[br]) + '  ' + br + ' -> ' + br : ' * [new branch]      ' + br + ' -> ' + br) + '\n');
        if (rest.indexOf('-u') >= 0 || rest.indexOf('--set-upstream') >= 0) io.out("branch '" + br + "' set up to track '" + remote + '/' + br + "'.\n");
        this.pushed[remote + '/' + br] = this.branches[br];
        return 0;
      }
      case 'pull': case 'fetch': {
        if (!Object.keys(this.remotes).length) { io.err('fatal: No remote repository specified.\n'); return 128; }
        if (sub === 'pull') io.out('Already up to date.\n');
        return 0;
      }
      case 'show': {
        var c0 = this.headCommit();
        if (!c0) { io.err("fatal: your current branch '" + this.head + "' does not have any commits yet\n"); return 128; }
        io.out('commit ' + c0.hash + this.decor(c0.hash) + '\nAuthor: ' + c0.author + '\nDate:   ' + this.dateOf(c0) + '\n\n    ' + c0.msg + '\n\n');
        var pt = c0.parents[0] ? this.commits[c0.parents[0]].tree : {};
        Object.keys(Object.assign({}, pt, c0.tree)).sort().forEach(function (f) { if (pt[f] !== c0.tree[f]) self.diffText(pt[f], c0.tree[f], f, io); });
        return 0;
      }
      case 'reset': {
        var hard = rest.indexOf('--hard') >= 0, tgt = rest.filter(function (a) { return a[0] !== '-'; })[0] || 'HEAD';
        var m2 = /^HEAD~(\d+)$/.exec(tgt), hh = this.branches[this.head];
        if (m2) { for (var z = 0; z < +m2[1]; z++) { if (!hh || !this.commits[hh].parents[0]) { io.err("fatal: ambiguous argument '" + tgt + "': unknown revision\n"); return 128; } hh = this.commits[hh].parents[0]; } }
        else if (tgt !== 'HEAD') { var asFile = this.rel(tgt); if (this.index[asFile] !== undefined || this.files()[asFile] !== undefined) return this.run(['restore', '--staged', tgt], io); }
        this.branches[this.head] = hh;
        this.index = Object.assign({}, this.commits[hh].tree);
        if (hard) { this.writeTree(this.index); io.out('HEAD is now at ' + this.short(hh) + ' ' + this.commits[hh].msg.split('\n')[0] + '\n'); }
        return 0;
      }
    }
    io.err("git: '" + sub + "' is not a git command. See 'git --help'.\n");
    return 1;
  };
  function sortObj(o) { var r = {}; Object.keys(o).sort().forEach(function (k) { r[k] = o[k]; }); return r; }

  G.Shell = {
    run: function (code, stdin, opts) {
      var out = '', sh = new Shell(opts), err = '';
      sh.input = stdin ? String(stdin).split('\n') : [];
      if (sh.input.length && sh.input[sh.input.length - 1] === '') sh.input.pop();
      var io = { out: function (s) { out += s; }, err: function (s) { out += s; }, stdin: null };
      sh.io = io;
      try {
        var body = new Parser(lex(String(code || ''))).program();
        sh.runList(body, io);
      } catch (e) {
        if (e instanceof Exit) { if (e.code) err = 'Exited with code ' + e.code; }
        else if (e instanceof ShellError) err = 'bash: ' + e.message;
        else if (e instanceof Ret) { }
        else if (e instanceof Brk || e instanceof Cont) { }
        else throw e;
      }
      // the \x1b marks a short hash in git log --oneline (kept plain here)
      return { out: out.replace(/\x1b/g, ''), err: err };
    }
  };
})();
