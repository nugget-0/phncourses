/* Learning version of Logo (turtle graphics, like UCBLogo / FMSLogo) for the lessons.
   Runs inside the preview page: draws on a canvas and prints text under it.
   Logo.start(code) draws; window.__compare(sol) checks a drawing against the answer. */
(function () {
  'use strict';
  var W = window;
  var TIME = 5000, MAXSEG = 200000;
  function LErr(msg) { this.message = msg; }
  function StopSig(v) { this.v = v; }

  /* ---------- tokens ---------- */
  function tokenize(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    while (i < n) {
      var c = src[i];
      if (c === '\n') { line++; toks.push({ t: 'nl', line: line - 1 }); i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === ';') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '[' || c === ']' || c === '(' || c === ')') { toks.push({ t: c, line: line }); i++; continue; }
      if ('+*/=<>'.indexOf(c) >= 0 || (c === '-' && !/\d/.test(src[i + 1] || '')) || (c === '-' && toks.length && (toks[toks.length - 1].t === 'num' || toks[toks.length - 1].t === ')' || toks[toks.length - 1].t === 'var') && src[i - 1] !== ' ')) {
        if ((c === '<' || c === '>') && (src[i + 1] === '=' || (c === '<' && src[i + 1] === '>'))) { toks.push({ t: 'op', v: c + src[i + 1], line: line }); i += 2; continue; }
        toks.push({ t: 'op', v: c, line: line }); i++; continue;
      }
      if (c === '"') { var m = /^"[^\s\[\]()]*/.exec(src.slice(i)); toks.push({ t: 'word', v: m[0].slice(1).replace(/\\(.)/g, '$1'), line: line }); i += m[0].length; continue; }
      if (c === ':') { var mv = /^:[^\s\[\]()+\-*/=<>]+/.exec(src.slice(i)); if (!mv) throw new LErr('Line ' + line + ': ":" must be followed by a variable name'); toks.push({ t: 'var', v: mv[0].slice(1).toLowerCase(), line: line }); i += mv[0].length; continue; }
      var mn = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(?![A-Za-z_])/i.exec(src.slice(i));
      if (mn) { toks.push({ t: 'num', v: parseFloat(mn[0]), line: line }); i += mn[0].length; continue; }
      var mw = /^[^\s\[\]()+\-*/=<>";:]+/.exec(src.slice(i));
      if (!mw) { toks.push({ t: 'op', v: c, line: line }); i++; continue; }
      toks.push({ t: 'name', v: mw[0].toLowerCase(), raw: mw[0], line: line }); i += mw[0].length;
    }
    return toks;
  }
  // build nested lists: '[' ... ']' becomes { t: 'list', items: [...] }
  function nest(toks) {
    var stack = [[]], lines = [toks.length ? toks[0].line : 1];
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i];
      if (t.t === '[') { stack.push([]); lines.push(t.line); continue; }
      if (t.t === ']') { if (stack.length < 2) throw new LErr('Line ' + t.line + ': there is a ] without a [ before it'); var items = stack.pop(); lines.pop(); stack[stack.length - 1].push({ t: 'list', items: items.filter(function (x) { return x.t !== 'nl'; }), line: t.line }); continue; }
      stack[stack.length - 1].push(t);
    }
    if (stack.length > 1) throw new LErr('Line ' + lines[lines.length - 1] + ': a [ is never closed with ]');
    return stack[0];
  }
  // turn list items back into a Logo value (words and lists)
  function listValue(l) { return l.items.map(function (x) { if (x.t === 'list') return listValue(x); if (x.t === 'num') return x.v; if (x.t === 'word') return x.v; if (x.t === 'var') return ':' + x.v; if (x.t === 'name') return x.raw; if (x.t === 'op') return x.v; return x.t; }); }

  /* ---------- colors ---------- */
  var PALETTE = ['#000000', '#0000ff', '#00ff00', '#00ffff', '#ff0000', '#ff00ff', '#ffff00', '#ffffff', '#9b6031', '#c5885d', '#64a240', '#78bbbb', '#ff9577', '#9071d0', '#ffa300', '#b7b7b7'];
  var NAMES = { black: 0, blue: 1, green: 2, cyan: 3, red: 4, magenta: 5, yellow: 6, white: 7, brown: 8, tan: 9, forest: 10, aqua: 11, salmon: 12, purple: 13, orange: 14, grey: 15, gray: 15 };
  function toColor(v) {
    if (typeof v === 'number') return PALETTE[((Math.round(v) % 16) + 16) % 16];
    if (Array.isArray(v)) { var rgb = v.map(function (x) { return Math.max(0, Math.min(255, Math.round(num(x)))); }); return 'rgb(' + rgb.join(',') + ')'; }
    var s = String(v).toLowerCase();
    if (NAMES[s] !== undefined) return PALETTE[NAMES[s]];
    if (/^#[0-9a-f]{3,6}$/.test(s) || /^[a-z]+$/.test(s)) return s;
    throw new LErr('setpencolor doesn\'t like ' + show(v) + ' as input');
  }
  function num(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && /^-?(\d+\.?\d*|\.\d+)$/.test(v)) return parseFloat(v);
    throw new LErr('a number was needed, but got ' + show(v));
  }
  function show(v, top) {
    if (Array.isArray(v)) { var inner = v.map(function (x) { return show(x, false); }).join(' '); return top ? inner : '[' + inner + ']'; }
    if (typeof v === 'number') { var r = Math.round(v * 1e10) / 1e10; return String(r); }
    if (v === true) return 'true';
    if (v === false) return 'false';
    return String(v);
  }

  /* ---------- interpreter ---------- */
  var PRIMS = {
    forward: 1, fd: 1, back: 1, bk: 1, left: 1, lt: 1, right: 1, rt: 1, penup: 0, pu: 0, pendown: 0, pd: 0, home: 0, clearscreen: 0, cs: 0, clean: 0,
    hideturtle: 0, ht: 0, showturtle: 0, st: 0, setxy: 2, setpos: 1, setx: 1, sety: 1, setheading: 1, seth: 1, setpencolor: 1, setpc: 1, setcolor: 1, setpensize: 1, setwidth: 1, setpenwidth: 1,
    setbackground: 1, setbg: 1, setscreencolor: 1, setsc: 1, circle: 1, circle2: 1, arc: 2, arc2: 2, label: 1, setlabelheight: 1, setfontsize: 1, fill: 0, penerase: 0, pe: 0, penpaint: 0, ppt: 0, dot: 1,
    repeat: 2, forever: 1, if: 2, ifelse: 3, test: 1, iftrue: 1, ift: 1, iffalse: 1, iff: 1, while: 2, until: 2, for: 2, do_while: 2, dotimes: 2,
    make: 2, name: 2, local: 1, localmake: 2, thing: 1, print: 1, pr: 1, show: 1, type: 1, stop: 0, output: 1, op: 1, wait: 1, run: 1, ignore: 1,
    sum: 2, difference: 2, product: 2, quotient: 2, remainder: 2, modulo: 2, minus: 1, power: 2, sqrt: 1, abs: 1, int: 1, round: 1, random: 1, sin: 1, cos: 1, tan: 1, arctan: 1, exp: 1, ln: 1, log10: 1,
    first: 1, last: 1, butfirst: 1, bf: 1, butlast: 1, bl: 1, item: 2, count: 1, sentence: 2, se: 2, list: 2, word: 2, fput: 2, lput: 2, emptyp: 1, 'empty?': 1, memberp: 2, 'member?': 2, numberp: 1, 'number?': 1, wordp: 1, listp: 1, pick: 1, reverse: 1, uppercase: 1, lowercase: 1, iseq: 2,
    equalp: 2, 'equal?': 2, lessp: 2, greaterp: 2, and: 2, or: 2, not: 1, true: 0, false: 0, xcor: 0, ycor: 0, pos: 0, heading: 0, towards: 1, distance: 1, pendownp: 0, repcount: 0, '#': 0, pi: 0,
    readword: 0, readlist: 0, rw: 0, rl: 0, char: 1, ascii: 1, invoke: 2, apply: 2, map: 2, filter: 2, reduce: 2, foreach: 2
  };
  function Turtle() { this.reset(); }
  Turtle.prototype.reset = function () { this.x = 0; this.y = 0; this.h = 0; this.pen = true; this.color = '#000000'; this.width = 1; this.shown = true; this.erase = false; this.fontSize = 14; };
  function Interp(code, stdin) {
    this.code = code; this.procs = Object.create(null); this.globals = Object.create(null); this.frames = [];
    this.turtle = new Turtle(); this.segs = []; this.labels = []; this.dots = []; this.bg = '#ffffff'; this.out = ''; this.steps = 0; this.t0 = Date.now(); this.rep = [];
    this.input = (stdin || '').split('\n'); this.ip = 0; this.depth = 0;
  }
  var IP = Interp.prototype;
  IP.tick = function () { if (++this.steps % 5000 === 0 && Date.now() - this.t0 > TIME) throw new LErr('Time limit: your program ran for too long. A forever or repeat probably never stops.'); };
  IP.load = function () {
    var toks = tokenize(this.code), main = [], i = 0;
    while (i < toks.length) {
      var t = toks[i];
      if (t.t === 'name' && t.v === 'to') {
        var nameTok = toks[i + 1];
        if (!nameTok || nameTok.t !== 'name') throw new LErr('Line ' + t.line + ': "to" needs a procedure name after it');
        if (PRIMS[nameTok.v] !== undefined) throw new LErr('Line ' + t.line + ': ' + nameTok.v + ' is already a Logo word, so pick another name');
        var params = [], j = i + 2;
        while (j < toks.length && toks[j].t === 'var') { params.push(toks[j].v); j++; }
        var body = [];
        while (j < toks.length && !(toks[j].t === 'name' && toks[j].v === 'end')) { if (toks[j].t === 'name' && toks[j].v === 'to') throw new LErr('Line ' + toks[j].line + ': "to ' + nameTok.v + '" needs an "end" before the next "to"'); body.push(toks[j]); j++; }
        if (j >= toks.length) throw new LErr('Line ' + t.line + ': "to ' + nameTok.v + '" is missing its "end"');
        this.procs[nameTok.v] = { params: params, body: nest(body).filter(function (x) { return x.t !== 'nl'; }), name: nameTok.v };
        i = j + 1; continue;
      }
      main.push(t); i++;
    }
    this.main = nest(main).filter(function (x) { return x.t !== 'nl'; });
  };
  IP.arity = function (name) { if (PRIMS[name] !== undefined) return PRIMS[name]; if (this.procs[name]) return this.procs[name].params.length; return -1; };
  // run a list of tokens as instructions
  IP.runList = function (items, wantValue) {
    var s = { items: items, p: 0 }, last;
    while (s.p < items.length) {
      this.tick();
      var start = s.p, v = this.expr(s);
      if (v !== undefined && !wantValue) {
        var tk = items[start];
        throw new LErr((tk && tk.line ? 'Line ' + tk.line + ': ' : '') + 'You don\'t say what to do with ' + show(v) + ' (did you forget a command like print?)');
      }
      last = v;
    }
    return last;
  };
  IP.expr = function (s) { return this.cmp(s); };
  IP.cmp = function (s) {
    var l = this.add(s);
    for (;;) {
      var t = s.items[s.p];
      if (!t || t.t !== 'op' || !/^(=|<|>|<=|>=|<>)$/.test(t.v)) return l;
      s.p++;
      var r = this.add(s);
      switch (t.v) {
        case '=': l = equal(l, r); break;
        case '<>': l = !equal(l, r); break;
        case '<': l = num(l) < num(r); break;
        case '>': l = num(l) > num(r); break;
        case '<=': l = num(l) <= num(r); break;
        case '>=': l = num(l) >= num(r); break;
      }
    }
  };
  function equal(a, b) { if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every(function (x, i) { return equal(x, b[i]); }); if (typeof a === 'number' || typeof b === 'number') { try { return num(a) === num(b); } catch (e) { return false; } } return String(a).toLowerCase() === String(b).toLowerCase(); }
  IP.add = function (s) {
    var l = this.mul(s);
    for (;;) { var t = s.items[s.p]; if (!t || t.t !== 'op' || (t.v !== '+' && t.v !== '-')) return l; s.p++; var r = this.mul(s); l = t.v === '+' ? num(l) + num(r) : num(l) - num(r); }
  };
  IP.mul = function (s) {
    var l = this.unary(s);
    for (;;) { var t = s.items[s.p]; if (!t || t.t !== 'op' || (t.v !== '*' && t.v !== '/')) return l; s.p++; var r = this.unary(s); if (t.v === '/' && num(r) === 0) throw new LErr('/ doesn\'t like 0 as input (you can\'t divide by zero)'); l = t.v === '*' ? num(l) * num(r) : num(l) / num(r); }
  };
  IP.unary = function (s) { var t = s.items[s.p]; if (t && t.t === 'op' && t.v === '-') { s.p++; return -num(this.unary(s)); } return this.primary(s); };
  IP.primary = function (s) {
    var t = s.items[s.p];
    if (!t) throw new LErr('not enough inputs');
    s.p++;
    switch (t.t) {
      case 'num': return t.v;
      case 'word': return t.v;
      case 'list': return t;
      case 'var': return this.getVar(t.v, t.line);
      case '(': {
        var nt = s.items[s.p];
        if (nt && nt.t === 'name' && this.arity(nt.v) >= 0 && /^(print|pr|show|type|sum|product|list|sentence|se|word)$/.test(nt.v)) {
          // variadic form: (print 1 2 3)
          s.p++; var args = [];
          while (s.items[s.p] && s.items[s.p].t !== ')') args.push(this.val(this.expr(s)));
          if (!s.items[s.p]) throw new LErr('Line ' + t.line + ': a ( is never closed with )');
          s.p++;
          return this.call(nt.v, args, nt.line, true);
        }
        var v = this.expr(s);
        if (!s.items[s.p] || s.items[s.p].t !== ')') throw new LErr('Line ' + t.line + ': a ( is never closed with )');
        s.p++;
        return v;
      }
      case ')': throw new LErr('Line ' + t.line + ': unexpected )');
      case 'op': throw new LErr('Line ' + t.line + ': unexpected ' + t.v);
      case 'name': {
        var name = t.v, ar = this.arity(name);
        if (ar < 0) throw new LErr('Line ' + t.line + ': I don\'t know how to ' + t.raw + (/^(fd|bk|rt|lt|forward|back|right|left|repeat)\d/.test(name) ? ' (put a space before the number)' : ''));
        var a = [];
        for (var k = 0; k < ar; k++) {
          if (s.p >= s.items.length || s.items[s.p].t === ')') throw new LErr('Line ' + t.line + ': not enough inputs to ' + t.raw);
          // control words keep their list inputs as code
          a.push(this.expr(s));
        }
        return this.call(name, a, t.line, false);
      }
    }
    throw new LErr('Line ' + t.line + ': I don\'t know what to do with ' + (t.v || t.t));
  };
  // a list token as data
  IP.val = function (v) { if (v && v.t === 'list') return listValue(v); return v; };
  IP.code = function (v, what, line) { if (v && v.t === 'list') return v.items; if (Array.isArray(v)) return tokenizeList(v); throw new LErr('Line ' + line + ': ' + what + ' needs a list of instructions in [ ]'); };
  function tokenizeList(arr) { return nest(tokenize(show(arr, true))).filter(function (x) { return x.t !== 'nl'; }); }
  IP.getVar = function (name, line) {
    for (var i = this.frames.length - 1; i >= 0; i--) if (name in this.frames[i]) return this.frames[i][name];
    if (name in this.globals) return this.globals[name];
    throw new LErr('Line ' + line + ': ' + name + ' has no value (did you make it with make "' + name + ' ...?)');
  };
  IP.setVar = function (name, v) {
    for (var i = this.frames.length - 1; i >= 0; i--) if (name in this.frames[i]) { this.frames[i][name] = v; return; }
    this.globals[name] = v;
  };
  IP.bool = function (v, line) { v = this.val(v); if (v === true || v === 'true') return true; if (v === false || v === 'false') return false; throw new LErr('Line ' + line + ': ' + show(v) + ' is not true or false'); };
  IP.move = function (d) {
    var T = this.turtle, rad = T.h * Math.PI / 180, nx = T.x + d * Math.sin(rad), ny = T.y + d * Math.cos(rad);
    if (T.pen) { this.segs.push({ x1: T.x, y1: T.y, x2: nx, y2: ny, c: T.erase ? this.bg : T.color, w: T.width }); if (this.segs.length > MAXSEG) throw new LErr('Too many lines drawn'); }
    T.x = nx; T.y = ny;
  };
  IP.arcDraw = function (angle, r) {
    var T = this.turtle, steps = Math.max(8, Math.ceil(Math.abs(angle) / 5)), cx = T.x, cy = T.y;
    var prev = null;
    for (var i = 0; i <= steps; i++) {
      var a = (T.h + angle * i / steps) * Math.PI / 180, px = cx + r * Math.sin(a), py = cy + r * Math.cos(a);
      if (prev && T.pen) this.segs.push({ x1: prev[0], y1: prev[1], x2: px, y2: py, c: T.color, w: T.width, arc: true });
      prev = [px, py];
    }
  };
  IP.call = function (name, a, line, variadic) {
    var T = this.turtle, self = this, v;
    switch (name) {
      case 'forward': case 'fd': this.move(num(this.val(a[0]))); return;
      case 'back': case 'bk': this.move(-num(this.val(a[0]))); return;
      case 'right': case 'rt': T.h = (T.h + num(this.val(a[0]))) % 360; return;
      case 'left': case 'lt': T.h = (T.h - num(this.val(a[0])) + 360 * 1000) % 360; return;
      case 'penup': case 'pu': T.pen = false; return;
      case 'pendown': case 'pd': T.pen = true; T.erase = false; return;
      case 'penerase': case 'pe': T.pen = true; T.erase = true; return;
      case 'penpaint': case 'ppt': T.pen = true; T.erase = false; return;
      case 'home': if (T.pen) this.segs.push({ x1: T.x, y1: T.y, x2: 0, y2: 0, c: T.color, w: T.width }); T.x = 0; T.y = 0; T.h = 0; return;
      case 'clearscreen': case 'cs': this.segs = []; this.labels = []; this.dots = []; var keep = T.color; T.reset(); T.color = keep; return;
      case 'clean': this.segs = []; this.labels = []; this.dots = []; return;
      case 'hideturtle': case 'ht': T.shown = false; return;
      case 'showturtle': case 'st': T.shown = true; return;
      case 'setxy': { var x = num(this.val(a[0])), y = num(this.val(a[1])); if (T.pen) this.segs.push({ x1: T.x, y1: T.y, x2: x, y2: y, c: T.color, w: T.width }); T.x = x; T.y = y; return; }
      case 'setpos': { var p = this.val(a[0]); return this.call('setxy', [num(p[0]), num(p[1])], line); }
      case 'setx': return this.call('setxy', [num(this.val(a[0])), T.y], line);
      case 'sety': return this.call('setxy', [T.x, num(this.val(a[0]))], line);
      case 'setheading': case 'seth': T.h = ((num(this.val(a[0])) % 360) + 360) % 360; return;
      case 'setpencolor': case 'setpc': case 'setcolor': T.color = toColor(this.val(a[0])); return;
      case 'setpensize': case 'setwidth': case 'setpenwidth': { var pw = this.val(a[0]); T.width = Math.max(0.5, num(Array.isArray(pw) ? pw[0] : pw)); return; }
      case 'setbackground': case 'setbg': case 'setscreencolor': case 'setsc': this.bg = toColor(this.val(a[0])); return;
      case 'circle': { var r = num(this.val(a[0])), sh = T.h, sx = T.x, sy = T.y; // circle centred on the turtle
        var pts = 72; for (var i = 0; i < pts; i++) { var a1 = i / pts * 2 * Math.PI, a2 = (i + 1) / pts * 2 * Math.PI; if (T.pen) this.segs.push({ x1: sx + r * Math.sin(a1), y1: sy + r * Math.cos(a1), x2: sx + r * Math.sin(a2), y2: sy + r * Math.cos(a2), c: T.color, w: T.width, arc: true }); }
        T.h = sh; return; }
      case 'circle2': { var r2 = num(this.val(a[0])); var save = T.pen; for (var q = 0; q < 72; q++) { this.move(2 * Math.PI * r2 / 72); T.h = (T.h + 5) % 360; } T.pen = save; return; }
      case 'arc': this.arcDraw(num(this.val(a[0])), num(this.val(a[1]))); return;
      case 'arc2': { var ang = num(this.val(a[0])), rr = num(this.val(a[1])), st = Math.max(4, Math.ceil(Math.abs(ang) / 5)); for (var z = 0; z < st; z++) { this.move(2 * Math.PI * rr * Math.abs(ang) / 360 / st); T.h = (T.h + ang / st + 360) % 360; } return; }
      case 'dot': { var dp = this.val(a[0]); this.dots.push({ x: num(dp[0]), y: num(dp[1]), c: T.color }); return; }
      case 'label': this.labels.push({ x: T.x, y: T.y, h: T.h, text: show(this.val(a[0]), true), c: T.color, size: T.fontSize }); return;
      case 'setlabelheight': case 'setfontsize': T.fontSize = num(this.val(a[0])); return;
      case 'fill': return;
      case 'repeat': {
        var times = Math.floor(num(this.val(a[0]))), body = this.code(a[1], 'repeat', line);
        for (var k = 1; k <= times; k++) { this.rep.push(k); try { this.runList(body); } finally { this.rep.pop(); } }
        return;
      }
      case 'forever': { var fb = this.code(a[0], 'forever', line), c = 0; for (;;) { this.rep.push(++c); try { this.runList(fb); } finally { this.rep.pop(); } } }
      case 'repcount': case '#': if (!this.rep.length) throw new LErr('Line ' + line + ': repcount only works inside repeat'); return this.rep[this.rep.length - 1];
      case 'if': { if (this.bool(a[0], line)) return this.runList(this.code(a[1], 'if', line), true); return; }
      case 'ifelse': return this.runList(this.code(this.bool(a[0], line) ? a[1] : a[2], 'ifelse', line), true);
      case 'test': this.testv = this.bool(a[0], line); return;
      case 'iftrue': case 'ift': if (this.testv) return this.runList(this.code(a[0], 'iftrue', line), true); return;
      case 'iffalse': case 'iff': if (this.testv === false) return this.runList(this.code(a[0], 'iffalse', line), true); return;
      case 'while': { var cond = this.code(a[0], 'while', line), wb = this.code(a[1], 'while', line); while (this.bool(this.runList(cond, true), line)) this.runList(wb); return; }
      case 'until': { var uc = this.code(a[0], 'until', line), ub = this.code(a[1], 'until', line); while (!this.bool(this.runList(uc, true), line)) this.runList(ub); return; }
      case 'do_while': { var db = this.code(a[0], 'do.while', line), dc = this.code(a[1], 'do.while', line); do this.runList(db); while (this.bool(this.runList(dc, true), line)); return; }
      case 'for': {
        var spec = this.val(a[0]), fb2 = this.code(a[1], 'for', line);
        if (!Array.isArray(spec) || spec.length < 3) throw new LErr('Line ' + line + ': for needs a list like [i 1 10] first');
        var vn = String(spec[0]).toLowerCase(), from = this.evalWord(spec[1]), to = this.evalWord(spec[2]), step = spec.length > 3 ? this.evalWord(spec[3]) : (to >= from ? 1 : -1);
        if (step === 0) throw new LErr('Line ' + line + ': the step of for can\'t be 0');
        var frame = {}; this.frames.push(frame);
        try { for (var iv = from; step > 0 ? iv <= to + 1e-9 : iv >= to - 1e-9; iv += step) { frame[vn] = Math.round(iv * 1e9) / 1e9; this.runList(fb2); } }
        finally { this.frames.pop(); }
        return;
      }
      case 'dotimes': { var ds = this.val(a[0]), dvn = String(ds[0]).toLowerCase(), dn = this.evalWord(ds[1]), dbody = this.code(a[1], 'dotimes', line), df = {}; this.frames.push(df); try { for (var di = 0; di < dn; di++) { df[dvn] = di; this.runList(dbody); } } finally { this.frames.pop(); } return; }
      case 'make': case 'name': { var nm = String(this.val(name === 'make' ? a[0] : a[1])).toLowerCase(); this.setVar(nm, this.val(name === 'make' ? a[1] : a[0])); return; }
      case 'local': { var ln = this.val(a[0]); (Array.isArray(ln) ? ln : [ln]).forEach(function (x) { if (self.frames.length) self.frames[self.frames.length - 1][String(x).toLowerCase()] = []; }); return; }
      case 'localmake': { var lm = String(this.val(a[0])).toLowerCase(); if (this.frames.length) this.frames[this.frames.length - 1][lm] = this.val(a[1]); else this.globals[lm] = this.val(a[1]); return; }
      case 'thing': return this.getVar(String(this.val(a[0])).toLowerCase(), line);
      case 'print': case 'pr': this.out += (variadic ? a : [a[0]]).map(function (x) { return show(self.val(x), true); }).join(' ') + '\n'; return;
      case 'show': this.out += (variadic ? a : [a[0]]).map(function (x) { return show(self.val(x), false); }).join(' ') + '\n'; return;
      case 'type': this.out += (variadic ? a : [a[0]]).map(function (x) { return show(self.val(x), true); }).join(''); return;
      case 'stop': throw new StopSig(undefined);
      case 'output': case 'op': throw new StopSig(this.val(a[0]));
      case 'wait': return;
      case 'run': return this.runList(this.code(a[0], 'run', line), true);
      case 'ignore': return;
      case 'sum': return variadic ? a.reduce(function (s, x) { return s + num(self.val(x)); }, 0) : num(this.val(a[0])) + num(this.val(a[1]));
      case 'difference': return num(this.val(a[0])) - num(this.val(a[1]));
      case 'product': return variadic ? a.reduce(function (s, x) { return s * num(self.val(x)); }, 1) : num(this.val(a[0])) * num(this.val(a[1]));
      case 'quotient': { var dv = num(this.val(a[1])); if (dv === 0) throw new LErr('quotient doesn\'t like 0 as input'); return num(this.val(a[0])) / dv; }
      case 'remainder': { var rv = num(this.val(a[1])); if (rv === 0) throw new LErr('remainder doesn\'t like 0 as input'); return num(this.val(a[0])) % rv; }
      case 'modulo': { var mv = num(this.val(a[1])), mx = num(this.val(a[0])); return ((mx % mv) + mv) % mv; }
      case 'minus': return -num(this.val(a[0]));
      case 'power': return Math.pow(num(this.val(a[0])), num(this.val(a[1])));
      case 'sqrt': return Math.sqrt(num(this.val(a[0])));
      case 'abs': return Math.abs(num(this.val(a[0])));
      case 'int': return Math.trunc(num(this.val(a[0])));
      case 'round': return Math.round(num(this.val(a[0])));
      case 'random': return Math.floor(Math.random() * num(this.val(a[0])));
      case 'sin': return Math.sin(num(this.val(a[0])) * Math.PI / 180);
      case 'cos': return Math.cos(num(this.val(a[0])) * Math.PI / 180);
      case 'tan': return Math.tan(num(this.val(a[0])) * Math.PI / 180);
      case 'arctan': return Math.atan(num(this.val(a[0]))) * 180 / Math.PI;
      case 'exp': return Math.exp(num(this.val(a[0])));
      case 'ln': return Math.log(num(this.val(a[0])));
      case 'log10': return Math.log10(num(this.val(a[0])));
      case 'pi': return Math.PI;
      case 'first': { v = this.val(a[0]); if (Array.isArray(v)) { if (!v.length) throw new LErr('first doesn\'t like [] as input'); return v[0]; } v = String(v); if (!v.length) throw new LErr('first doesn\'t like an empty word'); return v[0]; }
      case 'last': { v = this.val(a[0]); if (Array.isArray(v)) return v[v.length - 1]; v = String(v); return v[v.length - 1]; }
      case 'butfirst': case 'bf': { v = this.val(a[0]); return Array.isArray(v) ? v.slice(1) : String(v).slice(1); }
      case 'butlast': case 'bl': { v = this.val(a[0]); return Array.isArray(v) ? v.slice(0, -1) : String(v).slice(0, -1); }
      case 'item': { var idx = Math.floor(num(this.val(a[0]))); v = this.val(a[1]); var arr = Array.isArray(v) ? v : String(v).split(''); if (idx < 1 || idx > arr.length) throw new LErr('item doesn\'t like ' + idx + ' as input (the list has ' + arr.length + ' items)'); return arr[idx - 1]; }
      case 'count': { v = this.val(a[0]); return Array.isArray(v) ? v.length : String(v).length; }
      case 'sentence': case 'se': { var out = []; (variadic ? a : a.slice(0, 2)).forEach(function (x) { x = self.val(x); if (Array.isArray(x)) out = out.concat(x); else out.push(x); }); return out; }
      case 'list': return (variadic ? a : a.slice(0, 2)).map(function (x) { return self.val(x); });
      case 'word': return (variadic ? a : a.slice(0, 2)).map(function (x) { return show(self.val(x), true); }).join('');
      case 'fput': { v = this.val(a[1]); return Array.isArray(v) ? [this.val(a[0])].concat(v) : show(this.val(a[0])) + v; }
      case 'lput': { v = this.val(a[1]); return Array.isArray(v) ? v.concat([this.val(a[0])]) : v + show(this.val(a[0])); }
      case 'emptyp': case 'empty?': { v = this.val(a[0]); return Array.isArray(v) ? v.length === 0 : String(v) === ''; }
      case 'memberp': case 'member?': { v = this.val(a[1]); var it = this.val(a[0]); return Array.isArray(v) ? v.some(function (x) { return equal(x, it); }) : String(v).indexOf(String(it)) >= 0; }
      case 'numberp': case 'number?': v = this.val(a[0]); return typeof v === 'number' || (typeof v === 'string' && /^-?(\d+\.?\d*|\.\d+)$/.test(v));
      case 'wordp': return !Array.isArray(this.val(a[0]));
      case 'listp': return Array.isArray(this.val(a[0]));
      case 'pick': { v = this.val(a[0]); return v[Math.floor(Math.random() * v.length)]; }
      case 'reverse': { v = this.val(a[0]); return Array.isArray(v) ? v.slice().reverse() : String(v).split('').reverse().join(''); }
      case 'uppercase': return String(this.val(a[0])).toUpperCase();
      case 'lowercase': return String(this.val(a[0])).toLowerCase();
      case 'iseq': { var lo = num(this.val(a[0])), hi = num(this.val(a[1])), sq = []; for (var x = lo; lo <= hi ? x <= hi : x >= hi; x += lo <= hi ? 1 : -1) sq.push(x); return sq; }
      case 'equalp': case 'equal?': return equal(this.val(a[0]), this.val(a[1]));
      case 'lessp': return num(this.val(a[0])) < num(this.val(a[1]));
      case 'greaterp': return num(this.val(a[0])) > num(this.val(a[1]));
      case 'and': return this.bool(a[0], line) && this.bool(a[1], line);
      case 'or': return this.bool(a[0], line) || this.bool(a[1], line);
      case 'not': return !this.bool(a[0], line);
      case 'true': return true;
      case 'false': return false;
      case 'xcor': return Math.round(T.x * 1e6) / 1e6;
      case 'ycor': return Math.round(T.y * 1e6) / 1e6;
      case 'pos': return [Math.round(T.x * 1e6) / 1e6, Math.round(T.y * 1e6) / 1e6];
      case 'heading': return Math.round(T.h * 1e6) / 1e6;
      case 'pendownp': return T.pen;
      case 'towards': { var tp = this.val(a[0]), ang = Math.atan2(num(tp[0]) - T.x, num(tp[1]) - T.y) * 180 / Math.PI; return Math.round(((ang % 360) + 360) % 360 * 1e6) / 1e6; }
      case 'distance': { var dp2 = this.val(a[0]); return Math.hypot(num(dp2[0]) - T.x, num(dp2[1]) - T.y); }
      case 'readword': case 'rw': { if (this.ip >= this.input.length) return ''; return this.input[this.ip++].trim().split(/\s+/)[0] || ''; }
      case 'readlist': case 'rl': { if (this.ip >= this.input.length) return []; return this.input[this.ip++].trim().split(/\s+/).filter(Boolean).map(function (w) { return /^-?\d+(\.\d+)?$/.test(w) ? parseFloat(w) : w; }); }
      case 'char': return String.fromCharCode(num(this.val(a[0])));
      case 'ascii': return String(this.val(a[0])).charCodeAt(0);
      case 'invoke': case 'apply': { var fn = String(this.val(a[0])).toLowerCase(), args = name === 'apply' ? this.val(a[1]) : [this.val(a[1])]; return this.call(fn, args, line, true); }
      case 'map': { var mf = String(this.val(a[0])).toLowerCase(); return this.val(a[1]).map(function (x) { return self.call(mf, [x], line, true); }); }
      case 'filter': { var ff = String(this.val(a[0])).toLowerCase(); return this.val(a[1]).filter(function (x) { return self.call(ff, [x], line, true) === true; }); }
      case 'reduce': { var rf = String(this.val(a[0])).toLowerCase(), rl = this.val(a[1]); if (!rl.length) throw new LErr('reduce doesn\'t like [] as input'); return rl.slice(1).reduce(function (acc, x) { return self.call(rf, [acc, x], line, true); }, rl[0]); }
      case 'foreach': { var fl = this.val(a[0]), fbody = this.code(a[1], 'foreach', line), fr = {}; this.frames.push(fr); try { fl.forEach(function (x, i) { fr['?'] = x; self.rep.push(i + 1); try { self.runList(fbody); } finally { self.rep.pop(); } }); } finally { this.frames.pop(); } return; }
    }
    var proc = this.procs[name];
    if (proc) {
      if (++this.depth > 1500) throw new LErr('Too much recursion in ' + name + ' (does it ever stop?)');
      var fr2 = Object.create(null);
      proc.params.forEach(function (p, i) { fr2[p] = self.val(a[i]); });
      this.frames.push(fr2);
      try { this.runList(proc.body); return undefined; }
      catch (e) { if (e instanceof StopSig) return e.v; throw e; }
      finally { this.frames.pop(); this.depth--; }
    }
    throw new LErr('Line ' + line + ': I don\'t know how to ' + name);
  };
  IP.evalWord = function (w) { if (typeof w === 'number') return w; if (typeof w === 'string' && w[0] === ':') return num(this.getVar(w.slice(1).toLowerCase(), 0)); if (Array.isArray(w)) return num(this.runList(tokenizeList(w), true)); return num(w); };
  IP.run = function () {
    this.load();
    try { this.runList(this.main); }
    catch (e) { if (e instanceof StopSig) return; throw e; }
  };

  function exec(code, stdin) {
    var I = new Interp(code, stdin), err = '';
    try { I.run(); } catch (e) { if (e instanceof LErr) err = e.message; else if (e instanceof RangeError) err = 'Too much recursion (does your procedure ever stop?)'; else if (e instanceof StopSig) err = ''; else err = String(e && e.message || e); }
    return { I: I, err: err };
  }

  /* ---------- drawing ---------- */
  function draw(canvas, I) {
    var ctx = canvas.getContext('2d'), size = canvas.width, scale = size / 420;
    ctx.save();
    ctx.fillStyle = I.bg; ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2); ctx.scale(scale, -scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    I.segs.forEach(function (s) { ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke(); });
    I.dots.forEach(function (d) { ctx.fillStyle = d.c; ctx.fillRect(d.x - 1, d.y - 1, 2, 2); });
    I.labels.forEach(function (l) { ctx.save(); ctx.translate(l.x, l.y); ctx.scale(1, -1); ctx.rotate((l.h - 90) * Math.PI / 180 * 0); ctx.fillStyle = l.c; ctx.font = l.size + 'px sans-serif'; ctx.fillText(l.text, 0, 0); ctx.restore(); });
    var T = I.turtle;
    if (T.shown) {
      ctx.save(); ctx.translate(T.x, T.y); ctx.rotate(-T.h * Math.PI / 180);
      ctx.fillStyle = 'rgba(46,160,67,0.85)'; ctx.strokeStyle = '#14532d'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(-7, -6); ctx.lineTo(0, -2); ctx.lineTo(7, -6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- comparing two drawings ---------- */
  function normSegs(segs) {
    // merge collinear overlapping segments of the same colour, so "fd 50 fd 50" equals "fd 100"
    var groups = Object.create(null);
    segs.forEach(function (s) {
      var dx = s.x2 - s.x1, dy = s.y2 - s.y1, len = Math.hypot(dx, dy);
      if (len < 0.05) return;
      var ux = dx / len, uy = dy / len;
      if (ux < -1e-9 || (Math.abs(ux) < 1e-9 && uy < 0)) { ux = -ux; uy = -uy; }
      var ang = Math.round(Math.atan2(uy, ux) * 180 / Math.PI * 10) / 10;
      if (ang === -90) ang = 90;
      var off = Math.round((s.x1 * -uy + s.y1 * ux) * 2) / 2;
      var t1 = s.x1 * ux + s.y1 * uy, t2 = s.x2 * ux + s.y2 * uy;
      var key = ang + '|' + off + '|' + String(s.c).toLowerCase();
      (groups[key] || (groups[key] = [])).push([Math.min(t1, t2), Math.max(t1, t2)]);
    });
    var out = [];
    Object.keys(groups).forEach(function (k) {
      var iv = groups[k].sort(function (a, b) { return a[0] - b[0]; }), cur = null;
      iv.forEach(function (x) { if (cur && x[0] <= cur[1] + 0.6) cur[1] = Math.max(cur[1], x[1]); else { if (cur) out.push(k + '|' + Math.round(cur[0]) + '|' + Math.round(cur[1])); cur = [x[0], x[1]]; } });
      if (cur) out.push(k + '|' + Math.round(cur[0]) + '|' + Math.round(cur[1]));
    });
    return out.sort();
  }
  function compare(sol) {
    var me = exec(W.__logoCode, W.__logoInput), ans = exec(sol, W.__logoInput);
    if (me.err) return 'Fix the error first: ' + me.err;
    if (ans.err) return true;
    if (me.I.out.trim() !== ans.I.out.trim()) {
      if (!ans.I.out.trim()) return 'The task doesn\'t ask you to print anything.';
      return 'What you print doesn\'t match yet. It should print:\n' + ans.I.out.trim();
    }
    var a = normSegs(me.I.segs), b = normSegs(ans.I.segs);
    var setB = new Set(b), setA = new Set(a);
    var missing = b.filter(function (x) { return !setA.has(x); }).length, extra = a.filter(function (x) { return !setB.has(x); }).length;
    if (!missing && !extra) {
      var la = me.I.labels.map(function (l) { return l.text; }).join('|'), lb = ans.I.labels.map(function (l) { return l.text; }).join('|');
      if (la !== lb) return 'The drawing is right, but the label text isn\'t.';
      if (me.I.bg !== ans.I.bg) return 'The drawing is right, but the background colour isn\'t.';
      return true;
    }
    if (!a.length) return 'Nothing was drawn yet. Is the pen up?';
    var colorsA = new Set(me.I.segs.map(function (s) { return s.c; })), colorsB = new Set(ans.I.segs.map(function (s) { return s.c; }));
    if ([...colorsB].some(function (c) { return !colorsA.has(c); })) return 'Your drawing doesn\'t match yet. Check the pen colour too.';
    return 'Your drawing doesn\'t match the task yet (' + missing + ' line' + (missing === 1 ? '' : 's') + ' missing or different). Check the distances and angles.';
  }

  function start(code, stdin) {
    W.__logoCode = code; W.__logoInput = stdin || '';
    document.body.style.cssText = 'margin:0;background:#fff;font:14px/1.4 system-ui,sans-serif';
    var cv = document.createElement('canvas'), px = Math.min(window.innerWidth || 360, 520), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(px * dpr); cv.height = cv.width;
    cv.style.cssText = 'width:' + px + 'px;height:' + px + 'px;display:block;margin:0 auto;border-bottom:1px solid #ddd;touch-action:none';
    var out = document.createElement('pre'); out.style.cssText = 'margin:8px 10px;white-space:pre-wrap;font:13px monospace;color:#222';
    document.body.append(cv, out);
    var r = exec(code, stdin);
    draw(cv, r.I);
    out.textContent = r.I.out;
    if (r.err) {
      W.__err = r.err;
      var e = document.createElement('pre'); e.style.cssText = 'margin:8px 10px;padding:8px 10px;background:#2a0d0f;color:#ffb3b8;border-radius:10px;white-space:pre-wrap;font:12px monospace';
      e.textContent = '⚠ ' + r.err; document.body.append(e);
    }
  }
  W.__compare = compare;
  W.Logo = { start: start, run: exec };
})();
