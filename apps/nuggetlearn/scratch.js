/* Scratch-style blocks: a drag-and-drop block editor, a stage with a sprite, and the engine that runs the blocks.
   A program is saved as simple text (one block per line), so lessons, saving and checking work like the other languages:

     whenflag
     set "score" 0
     repeat 10
       change "score" 1
       move 10
     end
     if (> (var "score") 5)
       say (join "Score: " (var "score"))
     else
       say "low"
     end
*/
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  var HAS_DOM = typeof document !== 'undefined';

  /* ---------- The blocks ---------- */
  // op: [category, shape, label, default values]
  // shapes: hat, stack, cap, c (one mouth), e (if/else), rep (round reporter), bool (hexagon)
  // slots in labels: %n number, %s text, %b true/false, %v variable, %l list, %m maths choice
  var SPEC = {
    whenflag: ['events', 'hat', 'when ⚑ clicked'],
    move: ['motion', 'stack', 'move %n steps', ['10']],
    turnr: ['motion', 'stack', 'turn ↻ %n degrees', ['15']],
    turnl: ['motion', 'stack', 'turn ↺ %n degrees', ['15']],
    goto: ['motion', 'stack', 'go to x: %n y: %n', ['0', '0']],
    glide: ['motion', 'stack', 'glide %n secs to x: %n y: %n', ['1', '100', '0']],
    point: ['motion', 'stack', 'point in direction %n', ['90']],
    changex: ['motion', 'stack', 'change x by %n', ['10']],
    setx: ['motion', 'stack', 'set x to %n', ['0']],
    changey: ['motion', 'stack', 'change y by %n', ['10']],
    sety: ['motion', 'stack', 'set y to %n', ['0']],
    bounce: ['motion', 'stack', 'if on edge, bounce'],
    xpos: ['motion', 'rep', 'x position'],
    ypos: ['motion', 'rep', 'y position'],
    dir: ['motion', 'rep', 'direction'],
    say: ['looks', 'stack', 'say %s', ['Hello!']],
    sayfor: ['looks', 'stack', 'say %s for %n seconds', ['Hello!', '2']],
    think: ['looks', 'stack', 'think %s', ['Hmm...']],
    thinkfor: ['looks', 'stack', 'think %s for %n seconds', ['Hmm...', '2']],
    show: ['looks', 'stack', 'show'],
    hide: ['looks', 'stack', 'hide'],
    changesize: ['looks', 'stack', 'change size by %n', ['10']],
    setsize: ['looks', 'stack', 'set size to %n %', ['100']],
    changecolor: ['looks', 'stack', 'change color effect by %n', ['25']],
    cleareffects: ['looks', 'stack', 'clear graphic effects'],
    size: ['looks', 'rep', 'size'],
    wait: ['control', 'stack', 'wait %n seconds', ['1']],
    repeat: ['control', 'c', 'repeat %n', ['10']],
    forever: ['control', 'c', 'forever'],
    'if': ['control', 'c', 'if %b then'],
    ifelse: ['control', 'e', 'if %b then'],
    until: ['control', 'c', 'repeat until %b'],
    stop: ['control', 'cap', 'stop all'],
    ask: ['sensing', 'stack', 'ask %s and wait', ["What's your name?"]],
    answer: ['sensing', 'rep', 'answer'],
    timer: ['sensing', 'rep', 'timer'],
    resettimer: ['sensing', 'stack', 'reset timer'],
    add: ['operators', 'rep', '%n + %n', ['', '']],
    sub: ['operators', 'rep', '%n - %n', ['', '']],
    mul: ['operators', 'rep', '%n * %n', ['', '']],
    div: ['operators', 'rep', '%n / %n', ['', '']],
    random: ['operators', 'rep', 'pick random %n to %n', ['1', '10']],
    gt: ['operators', 'bool', '%s > %s', ['', '50']],
    lt: ['operators', 'bool', '%s < %s', ['', '50']],
    eq: ['operators', 'bool', '%s = %s', ['', '50']],
    and: ['operators', 'bool', '%b and %b'],
    or: ['operators', 'bool', '%b or %b'],
    not: ['operators', 'bool', 'not %b'],
    join: ['operators', 'rep', 'join %s %s', ['apple ', 'banana']],
    letter: ['operators', 'rep', 'letter %n of %s', ['1', 'apple']],
    length: ['operators', 'rep', 'length of %s', ['apple']],
    contains: ['operators', 'bool', '%s contains %s ?', ['apple', 'a']],
    mod: ['operators', 'rep', '%n mod %n', ['', '']],
    round: ['operators', 'rep', 'round %n', ['']],
    mathop: ['operators', 'rep', '%m of %n', ['abs', '']],
    set: ['variables', 'stack', 'set %v to %s', ['@v', '0']],
    change: ['variables', 'stack', 'change %v by %n', ['@v', '1']],
    'var': ['variables', 'rep', '%v', ['@v']],
    addlist: ['lists', 'stack', 'add %s to %l', ['thing', '@l']],
    deletelist: ['lists', 'stack', 'delete %n of %l', ['1', '@l']],
    clearlist: ['lists', 'stack', 'delete all of %l', ['@l']],
    item: ['lists', 'rep', 'item %n of %l', ['1', '@l']],
    listlen: ['lists', 'rep', 'length of %l', ['@l']],
    listhas: ['lists', 'bool', '%l contains %s ?', ['@l', 'thing']],
    list: ['lists', 'rep', '%l', ['@l']]
  };
  var CATS = [
    ['motion', 'Motion', '#4C97FF'], ['looks', 'Looks', '#9966FF'], ['events', 'Events', '#FFBF00'], ['control', 'Control', '#FFAB19'],
    ['sensing', 'Sensing', '#5CB1D6'], ['operators', 'Operators', '#59C059'], ['variables', 'Variables', '#FF8C1A'], ['lists', 'Lists', '#FF661A']
  ];
  var COLOR = {}; CATS.forEach(function (c) { COLOR[c[0]] = c[2]; });
  var MATHOPS = ['abs', 'floor', 'ceiling', 'sqrt', 'sin', 'cos'];
  var slotTypes = function (op) { return (SPEC[op][2].match(/%[nsbvlm]/g) || []).map(function (s) { return s[1]; }); };

  /* ---------- Text <-> blocks ---------- */
  function SErr(msg, line) { this.message = (line ? 'Line ' + line + ': ' : '') + msg; }
  function parseLine(s, line) {
    var i = 0;
    var ws = function () { while (i < s.length && /\s/.test(s[i])) i++; };
    var value = function () {
      ws();
      if (s[i] === '(') {
        i++; ws();
        var m = /^[A-Za-z_]+/.exec(s.slice(i));
        if (!m) throw new SErr('A ( needs a block name after it.', line);
        i += m[0].length;
        var op = m[0];
        if (!SPEC[op] || (SPEC[op][1] !== 'rep' && SPEC[op][1] !== 'bool')) throw new SErr('"' + op + '" isn\'t a reporter block.', line);
        var args = [];
        for (;;) { ws(); if (s[i] === ')') { i++; break; } if (i >= s.length) throw new SErr('A ( is missing its ).', line); args.push(value()); }
        return fill({ op: op, args: args });
      }
      if (s[i] === '"') {
        var j = i + 1;
        while (j < s.length && s[j] !== '"') { if (s[j] === '\\') j++; j++; }
        if (j >= s.length) throw new SErr('This text is missing its closing ".', line);
        var str = JSON.parse(s.slice(i, j + 1)); i = j + 1; return str;
      }
      var m2 = /^[^\s()]+/.exec(s.slice(i));
      if (!m2) throw new SErr('Something is missing here.', line);
      i += m2[0].length;
      return m2[0] === '_' ? '' : m2[0];
    };
    ws();
    var mo = /^[A-Za-z_]+/.exec(s.slice(i));
    if (!mo) throw new SErr('Each line starts with a block name, like move or say.', line);
    i += mo[0].length;
    var args = [];
    for (;;) { ws(); if (i >= s.length) break; if (s[i] === ')') throw new SErr('There\'s an extra ).', line); args.push(value()); }
    return { op: mo[0], args: args };
  }
  // Give every slot a value (the defaults), so blocks always have the right number of inputs.
  function fill(b) {
    var types = slotTypes(b.op), defs = SPEC[b.op][3] || [];
    for (var k = 0; k < types.length; k++) {
      if (b.args[k] === undefined) b.args[k] = types[k] === 'b' ? null : types[k] === 'v' ? 'score' : types[k] === 'l' ? 'list' : (defs[k] !== undefined && defs[k][0] !== '@' ? defs[k] : '');
      if (types[k] === 'b' && b.args[k] === '') b.args[k] = null;
    }
    b.args.length = types.length;
    return b;
  }
  function parse(text) {
    var root = [], stack = [{ list: root }], lines = String(text || '').split('\n'), hat = false;
    lines.forEach(function (raw, n) {
      var s = raw.replace(/\s+$/, '');
      if (!s.trim() || /^\s*#/.test(s)) return;
      var w = s.trim();
      if (w === 'end') {
        if (stack.length < 2) throw new SErr('There\'s an extra end.', n + 1);
        stack.pop(); return;
      }
      if (w === 'else') {
        var top = stack[stack.length - 1];
        if (!top.block || top.block.op !== 'if' || top.inElse) throw new SErr('else only goes inside an if.', n + 1);
        top.block.op = 'ifelse'; top.block.kids2 = []; top.list = top.block.kids2; top.inElse = true; return;
      }
      var b = parseLine(w, n + 1);
      if (!SPEC[b.op]) throw new SErr('There\'s no block called "' + b.op + '".', n + 1);
      var shape = SPEC[b.op][1];
      if (shape === 'rep' || shape === 'bool') throw new SErr('"' + b.op + '" is a reporter. Put it inside another block, like say (' + b.op + ').', n + 1);
      if (shape === 'hat') { if (n === 0 || !root.length) { hat = true; return; } throw new SErr('when ⚑ clicked goes at the very top.', n + 1); }
      fill(b);
      stack[stack.length - 1].list.push(b);
      if (shape === 'c' || shape === 'e') { b.kids = []; stack.push({ list: b.kids, block: b }); }
    });
    if (stack.length > 1) throw new SErr('A ' + (stack[stack.length - 1].block.op === 'ifelse' ? 'if' : stack[stack.length - 1].block.op) + ' block is missing its end.');
    return { hat: true, blocks: root };
  }
  function valText(v) {
    if (v === null || v === undefined) return '_';
    if (typeof v === 'object') return '(' + [v.op].concat(v.args.map(valText)).join(' ') + ')';
    if (v === '') return '""';
    return /^-?\d+(\.\d+)?$/.test(v) ? v : JSON.stringify(v);
  }
  function serialize(prog) {
    var out = ['whenflag'];
    var walk = function (list, d) {
      list.forEach(function (b) {
        var pad = new Array(d + 1).join('  ');
        var op = b.op === 'ifelse' ? 'if' : b.op;
        out.push(pad + [op].concat(b.args.map(valText)).join(' '));
        if (b.kids) { walk(b.kids, d + 1); if (b.op === 'ifelse') { out.push(pad + 'else'); walk(b.kids2 || [], d + 1); } out.push(pad + 'end'); }
      });
    };
    walk(prog.blocks, 0);
    return out.join('\n') + '\n';
  }

  /* ---------- Running the blocks ---------- */
  var FPS = 30, MAX_TIME = 20;
  function isNumLike(v) { if (typeof v === 'number') return true; if (typeof v === 'boolean') return false; var t = String(v).trim(); return t !== '' && !isNaN(Number(t)); }
  function toNum(v) { if (typeof v === 'number') return isNaN(v) ? 0 : v; if (typeof v === 'boolean') return v ? 1 : 0; var n = Number(String(v).trim()); return String(v).trim() === '' || isNaN(n) ? 0 : n; }
  function toStr(v) {
    if (typeof v === 'number') { if (v === Infinity) return 'Infinity'; if (v === -Infinity) return '-Infinity'; return String(Math.abs(v) < 1e-12 ? 0 : v); }
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return v === null || v === undefined ? '' : String(v);
  }
  function toBool(v) { if (typeof v === 'boolean') return v; if (typeof v === 'number') return v !== 0; var t = String(v).toLowerCase(); return !(t === '' || t === '0' || t === 'false'); }
  function cmp(a, b) {
    if (isNumLike(a) && isNumLike(b)) return toNum(a) - toNum(b);
    var x = toStr(a).toLowerCase(), y = toStr(b).toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  function clean(n) { return Math.round(n * 1e8) / 1e8; }

  function run(code, stdin) {
    var prog;
    try { prog = parse(code); } catch (e) { return { out: '', err: e.message }; }
    var lines = stdin ? String(stdin).split('\n') : [];
    var S = { x: 0, y: 0, dir: 90, size: 100, shown: true, bubble: '', think: false, hue: 0 };
    var vars = {}, lists = {}, out = [], frames = [], T = 0, timer0 = 0, steps = 0, dirty = false, answer = '', stopped = false;
    var snap = function () { var f = { t: Math.round(T * 1000) / 1000 }; for (var k in S) f[k] = S[k]; frames.push(f); dirty = false; };
    var STOP = {};
    var tick = function (dt) {
      T += dt;
      if (frames.length < 5000) snap();
      if (T > MAX_TIME) throw STOP;
    };
    var yieldFrame = function () { if (dirty) tick(1 / FPS); };
    var touch = function () { dirty = true; };
    var fence = function () {
      var r = 25 * S.size / 100;
      S.x = Math.max(-240 - r + 15, Math.min(240 + r - 15, S.x));
      S.y = Math.max(-180 - r + 15, Math.min(180 + r - 15, S.y));
    };
    var wrapDir = function (d) { d = ((d + 180) % 360 + 360) % 360 - 180; return d === -180 ? 180 : clean(d); };
    var list = function (name) { if (!lists[name]) lists[name] = []; return lists[name]; };
    var say = function (v, think) {
      var s = toStr(v);
      S.bubble = s; S.think = !!think; touch();
      if (s !== '') out.push(s);
    };
    var ev = function (v) {
      if (v === null || v === undefined) return '';
      if (typeof v !== 'object') return v;
      var a = v.args, n;
      switch (v.op) {
        case 'xpos': return clean(S.x);
        case 'ypos': return clean(S.y);
        case 'dir': return S.dir;
        case 'size': return Math.round(S.size);
        case 'answer': return answer;
        case 'timer': return Math.round((T - timer0) * 1000) / 1000;
        case 'add': return toNum(ev(a[0])) + toNum(ev(a[1]));
        case 'sub': return toNum(ev(a[0])) - toNum(ev(a[1]));
        case 'mul': return toNum(ev(a[0])) * toNum(ev(a[1]));
        case 'div': return toNum(ev(a[0])) / toNum(ev(a[1]));
        case 'random': {
          var lo = ev(a[0]), hi = ev(a[1]), l = toNum(lo), h = toNum(hi);
          if (l > h) { var t = l; l = h; h = t; }
          var ints = Number.isInteger(l) && Number.isInteger(h) && String(lo).indexOf('.') < 0 && String(hi).indexOf('.') < 0;
          return ints ? l + Math.floor(Math.random() * (h - l + 1)) : l + Math.random() * (h - l);
        }
        case 'gt': return cmp(ev(a[0]), ev(a[1])) > 0;
        case 'lt': return cmp(ev(a[0]), ev(a[1])) < 0;
        case 'eq': return cmp(ev(a[0]), ev(a[1])) === 0;
        case 'and': return toBool(ev(a[0])) && toBool(ev(a[1]));
        case 'or': return toBool(ev(a[0])) || toBool(ev(a[1]));
        case 'not': return !toBool(ev(a[0]));
        case 'join': return toStr(ev(a[0])) + toStr(ev(a[1]));
        case 'letter': { n = toNum(ev(a[0])); var s = toStr(ev(a[1])); return n >= 1 && n <= s.length ? s[Math.floor(n) - 1] : ''; }
        case 'length': return toStr(ev(a[0])).length;
        case 'contains': return toStr(ev(a[0])).toLowerCase().indexOf(toStr(ev(a[1])).toLowerCase()) >= 0;
        case 'mod': { var x = toNum(ev(a[0])), y = toNum(ev(a[1])); var r = x % y; return r !== 0 && (r < 0) !== (y < 0) ? r + y : r; }
        case 'round': return Math.round(toNum(ev(a[0])));
        case 'mathop': {
          n = toNum(ev(a[1]));
          switch (a[0]) {
            case 'abs': return Math.abs(n); case 'floor': return Math.floor(n); case 'ceiling': return Math.ceil(n); case 'sqrt': return Math.sqrt(n);
            case 'sin': return clean(Math.sin(n * Math.PI / 180)); case 'cos': return clean(Math.cos(n * Math.PI / 180));
          }
          return n;
        }
        case 'var': return vars[a[0]] !== undefined ? vars[a[0]] : 0;
        case 'item': { var L = list(a[1]); n = Math.floor(toNum(ev(a[0]))); return n >= 1 && n <= L.length ? L[n - 1] : ''; }
        case 'listlen': return list(a[0]).length;
        case 'listhas': { var want = toStr(ev(a[1])).toLowerCase(); return list(a[0]).some(function (x) { return toStr(x).toLowerCase() === want; }); }
        case 'list': { var L2 = list(a[0]); var sep = L2.every(function (x) { return toStr(x).length === 1; }) ? '' : ' '; return L2.map(toStr).join(sep); }
      }
      return '';
    };
    var wait = function (secs) {
      secs = Math.max(0, secs);
      if (dirty) snap();
      var end = T + secs;
      while (T + 1e-9 < end) tick(Math.min(1 / FPS, end - T));
      if (secs === 0) yieldFrame();
    };
    var exec = function (blocks) {
      for (var i = 0; i < blocks.length; i++) {
        if (stopped) return;
        if (++steps > 2e6) throw new Error('Your blocks ran too long. Check for a loop that never ends.');
        var b = blocks[i], a = b.args, n;
        switch (b.op) {
          case 'move': n = toNum(ev(a[0])); S.x += n * Math.sin(S.dir * Math.PI / 180); S.y += n * Math.cos(S.dir * Math.PI / 180); S.x = clean(S.x); S.y = clean(S.y); fence(); touch(); break;
          case 'turnr': S.dir = wrapDir(S.dir + toNum(ev(a[0]))); touch(); break;
          case 'turnl': S.dir = wrapDir(S.dir - toNum(ev(a[0]))); touch(); break;
          case 'goto': S.x = toNum(ev(a[0])); S.y = toNum(ev(a[1])); fence(); touch(); break;
          case 'glide': {
            var secs = toNum(ev(a[0])), x0 = S.x, y0 = S.y, x1 = toNum(ev(a[1])), y1 = toNum(ev(a[2])), t0 = T;
            if (dirty) snap();
            while (T - t0 < secs - 1e-9) { tick(Math.min(1 / FPS, secs - (T - t0))); var p = Math.min(1, (T - t0) / secs); S.x = clean(x0 + (x1 - x0) * p); S.y = clean(y0 + (y1 - y0) * p); frames[frames.length - 1].x = S.x; frames[frames.length - 1].y = S.y; }
            S.x = x1; S.y = y1; fence(); touch(); break;
          }
          case 'point': S.dir = wrapDir(toNum(ev(a[0]))); touch(); break;
          case 'changex': S.x = clean(S.x + toNum(ev(a[0]))); fence(); touch(); break;
          case 'setx': S.x = toNum(ev(a[0])); fence(); touch(); break;
          case 'changey': S.y = clean(S.y + toNum(ev(a[0]))); fence(); touch(); break;
          case 'sety': S.y = toNum(ev(a[0])); fence(); touch(); break;
          case 'bounce': {
            var r = 25 * S.size / 100;
            if (S.x > 240 - r || S.x < -240 + r) { S.dir = wrapDir(-S.dir); S.x = Math.max(-240 + r, Math.min(240 - r, S.x)); }
            if (S.y > 180 - r || S.y < -180 + r) { S.dir = wrapDir(180 - S.dir); S.y = Math.max(-180 + r, Math.min(180 - r, S.y)); }
            touch(); break;
          }
          case 'say': say(ev(a[0])); break;
          case 'think': say(ev(a[0]), true); break;
          case 'sayfor': case 'thinkfor': say(ev(a[0]), b.op === 'thinkfor'); wait(toNum(ev(a[1]))); S.bubble = ''; touch(); break;
          case 'show': S.shown = true; touch(); break;
          case 'hide': S.shown = false; touch(); break;
          case 'changesize': S.size = Math.max(5, Math.min(500, S.size + toNum(ev(a[0])))); touch(); break;
          case 'setsize': S.size = Math.max(5, Math.min(500, toNum(ev(a[0])))); touch(); break;
          case 'changecolor': S.hue = (S.hue + toNum(ev(a[0]))) % 200; touch(); break;
          case 'cleareffects': S.hue = 0; touch(); break;
          case 'wait': wait(toNum(ev(a[0]))); break;
          case 'repeat': { n = Math.round(toNum(ev(a[0]))); for (var k = 0; k < n && !stopped; k++) { exec(b.kids); yieldFrame(); } break; }
          case 'forever': for (;;) { exec(b.kids); if (stopped) return; if (!dirty) tick(1 / FPS); else yieldFrame(); }
          case 'if': if (toBool(ev(a[0]))) exec(b.kids); break;
          case 'ifelse': exec(toBool(ev(a[0])) ? b.kids : b.kids2 || []); break;
          case 'until': { var guard = 0; while (!toBool(ev(a[0])) && !stopped) { exec(b.kids); if (dirty) yieldFrame(); else if (++guard % 1000 === 0) tick(1 / FPS); } break; }
          case 'stop': stopped = true; return;
          case 'ask': {
            say(ev(a[0]));
            out.pop();
            if (!lines.length) throw new Error('The ask block needs an answer. Type one in the Input box (one answer per line).');
            answer = lines.shift(); S.bubble = ''; touch(); break;
          }
          case 'resettimer': timer0 = T; break;
          case 'set': vars[a[0]] = ev(a[1]); break;
          case 'change': vars[a[0]] = toNum(vars[a[0]] !== undefined ? vars[a[0]] : 0) + toNum(ev(a[1])); break;
          case 'addlist': list(a[1]).push(ev(a[0])); break;
          case 'deletelist': { var L = list(a[1]); n = Math.floor(toNum(ev(a[0]))); if (n >= 1 && n <= L.length) L.splice(n - 1, 1); break; }
          case 'clearlist': lists[a[0]] = []; break;
        }
      }
    };
    snap();
    var err = '';
    try { exec(prog.blocks); } catch (e) { if (e !== STOP) err = e && e.message || String(e); }
    snap();
    return { out: out.length ? out.join('\n') + '\n' : '', err: err, frames: frames };
  }

  G.Scratch = { parse: parse, serialize: serialize, run: run, SPEC: SPEC };
  if (!HAS_DOM) return;

  /* ---------- Look ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '.sced{background:#f9f9fb;border-radius:12px;color:#fff;user-select:none;-webkit-user-select:none;overflow:hidden}',
    '.sctabs{display:flex;gap:6px;overflow-x:auto;padding:8px;background:#e9eef6;scrollbar-width:none}',
    '.sctabs button{flex:none;padding:6px 10px;border-radius:999px;font-size:13px;font-weight:700;color:#575e75;background:#fff;display:flex;align-items:center;gap:6px}',
    '.sctabs button i{width:12px;height:12px;border-radius:50%;display:inline-block}',
    '.sctabs button.on{color:#fff}',
    '.scpal{display:flex;gap:10px;overflow-x:auto;padding:10px;background:#fff;border-bottom:1px solid #dde;min-height:64px;align-items:flex-start;touch-action:pan-x}',
    '.scpal>*{flex:none}',
    '.scpal .scmk{display:flex;gap:6px;align-items:center;color:#575e75;font-size:13px}',
    '.scpal .scmk input{width:110px;padding:6px 8px;border:1px solid #ccd;border-radius:8px;font:inherit;color:#222;background:#fff}',
    '.scpal .scmk button{padding:6px 10px;border-radius:8px;background:#FF8C1A;color:#fff;font-weight:700}',
    '.scws{position:relative;min-height:230px;padding:12px 12px 40px;background:#f9f9fb;background-image:radial-gradient(#d9dce4 1px,transparent 1px);background-size:20px 20px}',
    '.scws.drop-del{background-color:#ffe9e9}',
    '.schint{color:#8a90a6;font-size:12px;margin:8px 2px 0}',
    '.scstack{display:inline-flex;flex-direction:column;align-items:flex-start;white-space:normal;font:600 13px/1.2 system-ui,Roboto,sans-serif}',
    '.sb{display:inline-flex;align-items:center;flex-wrap:wrap;gap:5px;padding:7px 10px;border-radius:6px;color:#fff;min-height:34px;margin-bottom:2px;box-shadow:inset 0 -2px 0 rgba(0,0,0,.18);touch-action:none;cursor:grab;max-width:100%}',
    '.sb.hat{border-radius:18px 18px 6px 6px;padding-top:12px;cursor:default}',
    '.sb.cap{border-radius:6px 6px 12px 12px}',
    '.scc{display:inline-flex;flex-direction:column;margin-bottom:2px;touch-action:none}',
    '.scc>.sb{margin:0;border-radius:6px 6px 0 6px}',
    '.scc>.sb.mid{border-radius:0 6px 6px 0}',
    '.scmouth{display:flex;flex-direction:column;align-items:flex-start;min-height:26px;padding:3px 0 3px 0;border-left:14px solid;min-width:60px}',
    '.scfoot{height:16px;width:80px;border-radius:0 0 6px 6px;box-shadow:inset 0 -2px 0 rgba(0,0,0,.18)}',
    '.sr{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;color:#fff;min-height:26px;box-shadow:inset 0 -2px 0 rgba(0,0,0,.15);touch-action:none;cursor:grab}',
    '.sbool{display:inline-flex;align-items:center;gap:4px;padding:3px 14px;color:#fff;min-height:26px;clip-path:polygon(10px 0,calc(100% - 10px) 0,100% 50%,calc(100% - 10px) 100%,10px 100%,0 50%);touch-action:none;cursor:grab}',
    '.scin{border:0;outline:0;background:#fff;color:#222;font:600 13px system-ui,Roboto,sans-serif;min-width:24px;padding:4px 7px;border-radius:999px;text-align:center}',
    '.scin.txt{border-radius:4px}',
    '.scslotb{display:inline-block;width:40px;height:22px;background:rgba(0,0,0,.18);clip-path:polygon(9px 0,calc(100% - 9px) 0,100% 50%,calc(100% - 9px) 100%,9px 100%,0 50%)}',
    '.scsel{border:0;outline:0;font:600 13px system-ui,Roboto,sans-serif;color:#fff;background:rgba(0,0,0,.15);border-radius:6px;padding:4px 4px}',
    '.scsel option{color:#222}',
    '.scstatic .scin{display:inline-block}',
    '.sclit{display:inline-block;background:#fff;color:#222;padding:2px 7px;border-radius:999px;min-width:16px;text-align:center}',
    '.sclit.txt{border-radius:4px}',
    '.scdd{display:inline-block;background:rgba(0,0,0,.15);padding:2px 6px;border-radius:6px}',
    '.scdd:after{content:" ▾";opacity:.7}',
    '.scghost{position:fixed;z-index:1000;pointer-events:none;opacity:.88;filter:drop-shadow(0 6px 10px rgba(0,0,0,.35))}',
    '.scind{position:absolute;height:5px;width:120px;border-radius:3px;background:#5c5c5c;opacity:.6;pointer-events:none;display:none}',
    '.scover{outline:3px solid #fff;outline-offset:1px;box-shadow:0 0 0 5px rgba(0,0,0,.25)}',
    'pre.code .scstack,.body .scstack{margin:2px 0}',
    'pre.code:has(.scstack){background:#f9f9fb;white-space:normal}',
    '.scstage{position:relative;background:#fff;border-radius:10px;overflow:hidden;margin-bottom:8px;border:1px solid #dde}',
    '.scstage canvas{display:block;width:100%;height:auto}',
    '.scstage button{position:absolute;right:8px;top:8px;padding:5px 10px;font-size:13px;background:rgba(0,0,0,.55);color:#fff}'
  ].join('\n');
  document.head.appendChild(css);

  var colorOf = function (op) { return COLOR[SPEC[op][0]]; };
  var shade = function (hex, f) {
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return 'rgb(' + Math.round(r * f) + ',' + Math.round(g * f) + ',' + Math.round(b * f) + ')';
  };
  var h = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  /* ---------- Drawing blocks (for the editor and for lesson examples) ---------- */
  // ctx: { live, vars(), lists(), onEdit(), onDragStart(e, info) }
  function blockEl(b, ctx, loc) {
    var sp = SPEC[b.op], shape = sp[1], col = colorOf(b.op);
    var row = h('div', shape === 'rep' ? 'sr' : shape === 'bool' ? 'sbool' : 'sb' + (shape === 'hat' ? ' hat' : shape === 'cap' ? ' cap' : ''));
    row.style.background = col;
    var parts = sp[2].split(/(%[nsbvlm])/), k = 0;
    parts.forEach(function (p) {
      if (!p) return;
      if (p[0] === '%' && p.length === 2) { row.appendChild(slotEl(b, k, p[1], ctx)); k++; }
      else if (p.trim()) row.appendChild(h('span', '', p.trim()));
    });
    var root = row;
    if (shape === 'c' || shape === 'e') {
      root = h('div', 'scc');
      root.appendChild(row);
      root.appendChild(mouthEl(b, 'kids', col, ctx));
      if (shape === 'e') {
        var mid = h('div', 'sb mid', 'else'); mid.style.background = col; root.appendChild(mid);
        root.appendChild(mouthEl(b, 'kids2', col, ctx));
      }
      var foot = h('div', 'scfoot'); foot.style.background = col; root.appendChild(foot);
    }
    if (ctx.live && loc) {
      root.__loc = loc; root.__b = b;
      // The innermost block under the finger takes the drag (events bubble from the inside out)
      var grab = function (e) {
        if (e.__sc || e.target.closest('input,select,button')) return;
        e.__sc = true;
        ctx.onDragStart(e, { b: b, loc: loc, el: root });
      };
      root.addEventListener('pointerdown', grab);
    }
    return root;
  }
  function mouthEl(b, key, col, ctx) {
    var m = h('div', 'scmouth');
    m.style.borderColor = col;
    var kids = b[key] || (b[key] = []);
    if (ctx.live) { m.__mouth = { arr: kids }; }
    kids.forEach(function (kb, i) { m.appendChild(blockEl(kb, ctx, { arr: kids, i: i })); });
    return m;
  }
  function slotEl(b, k, type, ctx) {
    var v = b.args[k];
    if (v && typeof v === 'object') {
      var r = blockEl(v, ctx, { pb: b, k: k });
      if (ctx.live) r.__slot = { b: b, k: k, type: type };
      return r;
    }
    var el;
    if (type === 'b') {
      el = h('span', 'scslotb');
    } else if (type === 'v' || type === 'l' || type === 'm') {
      var opts = type === 'v' ? ctx.vars() : type === 'l' ? ctx.lists() : MATHOPS;
      if (!ctx.live) { el = h('span', 'scdd', String(v)); }
      else {
        el = h('select', 'scsel');
        var names = opts.indexOf(v) >= 0 ? opts : [v].concat(opts);
        names.forEach(function (n) { var o = h('option', '', n); o.value = n; if (n === v) o.selected = true; el.appendChild(o); });
        if (type !== 'm') { var add = h('option', '', type === 'v' ? 'New variable…' : 'New list…'); add.value = '\u0001new'; el.appendChild(add); }
        el.addEventListener('change', function () {
          if (el.value === '\u0001new') { el.value = v; ctx.askName(type, function (n) { if (n) { b.args[k] = n; ctx.onEdit(true); } }); return; }
          b.args[k] = el.value; ctx.onEdit(true);
        });
      }
      return el;
    } else if (!ctx.live) {
      el = h('span', 'sclit' + (type === 's' ? ' txt' : ''), String(v === null || v === undefined ? '' : v));
    } else {
      el = h('input', 'scin' + (type === 's' ? ' txt' : ''));
      el.value = v === null || v === undefined ? '' : v;
      el.setAttribute('autocapitalize', 'off'); el.setAttribute('autocomplete', 'off'); el.spellcheck = false;
      if (type === 'n') el.setAttribute('inputmode', 'decimal');
      var size = function () { el.style.width = Math.max(26, Math.min(220, 10 + 8.2 * String(el.value).length)) + 'px'; };
      size();
      el.addEventListener('input', function () { b.args[k] = el.value; size(); ctx.onEdit(false); });
    }
    if (ctx.live) el.__slot = { b: b, k: k, type: type };
    return el;
  }
  function stackEl(prog, ctx) {
    var wrap = h('div', 'scstack' + (ctx.live ? '' : ' scstatic'));
    var hat = blockEl({ op: 'whenflag', args: [] }, ctx);
    wrap.appendChild(hat);
    prog.blocks.forEach(function (b, i) { wrap.appendChild(blockEl(b, ctx, { arr: prog.blocks, i: i })); });
    return wrap;
  }
  function namesIn(prog, type) {
    var out = [];
    var walkV = function (v) { if (v && typeof v === 'object') walkB(v); };
    var walkB = function (b) {
      var types = slotTypes(b.op);
      b.args.forEach(function (a, i) { if (types[i] === type && typeof a === 'string' && out.indexOf(a) < 0) out.push(a); walkV(a); });
      (b.kids || []).forEach(walkB); (b.kids2 || []).forEach(walkB);
    };
    prog.blocks.forEach(walkB);
    return out;
  }
  // Blocks drawn for lesson examples and answers
  function html(code) {
    var prog;
    try { prog = parse(code); } catch (e) { return '<span style="color:#ff6161">' + String(e.message).replace(/</g, '&lt;') + '</span>'; }
    var ctx = { live: false, vars: function () { return []; }, lists: function () { return []; } };
    return stackEl(prog, ctx).outerHTML;
  }

  /* ---------- The editor ---------- */
  function editor(value, onChange) {
    var prog, bad = '';
    var load = function (v) { try { prog = parse(v); bad = ''; } catch (e) { prog = { hat: true, blocks: [] }; bad = e.message; } };
    load(value);
    var extraVars = [], extraLists = [];
    var vars = function () { var n = namesIn(prog, 'v').concat(extraVars.filter(function (x) { return namesIn(prog, 'v').indexOf(x) < 0; })); return n.length ? n : ['score']; };
    var lists = function () { var n = namesIn(prog, 'l').concat(extraLists.filter(function (x) { return namesIn(prog, 'l').indexOf(x) < 0; })); return n.length ? n : ['list']; };
    var el = h('div', 'sced');
    var tabs = h('div', 'sctabs'), pal = h('div', 'scpal'), ws = h('div', 'scws'), hint = h('div', 'schint');
    var ind = h('div', 'scind');
    el.append(tabs, pal, ws);
    var cat = 'motion', timer;
    var emit = function (now) { clearTimeout(timer); var go = function () { onChange && onChange(serialize(prog)); }; if (now) go(); else timer = setTimeout(go, 300); };
    var ctx = {
      live: true, vars: vars, lists: lists,
      onEdit: function (rerender) { if (rerender) render(); emit(rerender); },
      onDragStart: function (e, info) { startDrag(e, info, false); },
      askName: function (type, cb) { cat = type === 'v' ? 'variables' : 'lists'; renderPal(type); cb(null); }
    };
    var palCtx = { live: false, vars: vars, lists: lists };

    CATS.forEach(function (c) {
      var b = h('button'); b.type = 'button';
      var dot = h('i'); dot.style.background = c[2];
      b.append(dot, document.createTextNode(c[1]));
      b.addEventListener('click', function () { cat = c[0]; renderTabs(); renderPal(); });
      b.__cat = c[0]; b.__col = c[2];
      tabs.appendChild(b);
    });
    var renderTabs = function () { Array.prototype.forEach.call(tabs.children, function (b) { var on = b.__cat === cat; b.classList.toggle('on', on); b.style.background = on ? b.__col : '#fff'; }); };
    var makeBlock = function (op) {
      var defs = SPEC[op][3] || [], types = slotTypes(op);
      var b = { op: op, args: types.map(function (t, i) {
        var d = defs[i];
        if (t === 'b') return null;
        if (d === '@v') return vars()[0];
        if (d === '@l') return lists()[0];
        return d !== undefined ? d : '';
      }) };
      if (SPEC[op][1] === 'c' || SPEC[op][1] === 'e') b.kids = [];
      if (SPEC[op][1] === 'e') b.kids2 = [];
      return b;
    };
    var renderPal = function (focusMake) {
      pal.innerHTML = '';
      if (cat === 'variables' || cat === 'lists') {
        var isV = cat === 'variables';
        var mk = h('div', 'scmk');
        var inp = h('input'); inp.placeholder = isV ? 'new variable' : 'new list'; inp.setAttribute('autocapitalize', 'off');
        var btn = h('button', '', 'Make'); btn.type = 'button';
        var make = function () {
          var n = inp.value.trim();
          if (!n) { inp.focus(); return; }
          (isV ? extraVars : extraLists).push(n);
          renderPal();
        };
        btn.addEventListener('click', make);
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); make(); } });
        mk.append(inp, btn);
        pal.appendChild(mk);
        if (focusMake) setTimeout(function () { inp.focus(); }, 50);
        (isV ? vars() : lists()).forEach(function (n) {
          var b = { op: isV ? 'var' : 'list', args: [n] };
          addPal(b);
        });
        Object.keys(SPEC).forEach(function (op) { if (SPEC[op][0] === cat && op !== 'var' && op !== 'list') addPal(makeBlock(op)); });
        return;
      }
      Object.keys(SPEC).forEach(function (op) { if (SPEC[op][0] === cat && SPEC[op][1] !== 'hat') addPal(makeBlock(op)); });
      if (cat === 'events') { var t = h('div', 'scmk', 'Your blocks go under "when ⚑ clicked" below. Press ▶ Run to start them.'); t.style.maxWidth = '260px'; pal.appendChild(t); }
    };
    var addPal = function (b) {
      var e = blockEl(b, palCtx);
      e.style.touchAction = 'pan-x';
      e.style.cursor = 'grab';
      e.addEventListener('pointerdown', function (ev) { startDrag(ev, { b: b, fromPal: true, el: e }, true); });
      pal.appendChild(e);
    };
    var render = function () {
      ws.innerHTML = '';
      ws.appendChild(stackEl(prog, ctx));
      ws.appendChild(ind);
      hint.textContent = bad ? '⚠️ ' + bad : prog.blocks.length ? 'Drag a block back up to the top to delete it.' : 'Drag blocks from above and drop them under "when ⚑ clicked".';
      hint.style.color = bad ? '#d33' : '';
      ws.appendChild(hint);
    };

    /* ---- dragging ---- */
    var clone = function (v) { return JSON.parse(JSON.stringify(v)); };
    var isRep = function (b) { var s = SPEC[b.op][1]; return s === 'rep' || s === 'bool'; };
    var drag = null;
    var startDrag = function (e, info, fromPal) {
      if (e.button !== undefined && e.button !== 0) return;
      var sx = e.clientX, sy = e.clientY, pid = e.pointerId, started = false;
      var move = function (ev) {
        if (ev.pointerId !== pid) return;
        var dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!started) {
          if (Math.abs(dx) + Math.abs(dy) < 7) return;
          // In the palette, a sideways swipe scrolls it; dragging down takes the block
          if (fromPal && Math.abs(dx) > Math.abs(dy) * 1.2) { cleanup(); return; }
          started = true;
          begin(info, fromPal, ev);
        }
        ev.preventDefault();
        dragMove(ev);
      };
      var up = function (ev) { if (ev.pointerId !== pid) return; cleanup(); if (started) dragEnd(ev); };
      var cleanup = function () { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    };
    var begin = function (info, fromPal, ev) {
      var b = fromPal ? clone(info.b) : info.b;
      var r = info.el.getBoundingClientRect();
      drag = { b: b, rep: isRep(b), fromPal: fromPal, orig: info.loc, ox: ev.clientX - r.left, oy: ev.clientY - r.top, target: null };
      if (!fromPal) {
        var L = info.loc;
        if (L.arr) L.arr.splice(L.i, 1);
        else { var types = slotTypes(L.pb.op); L.pb.args[L.k] = types[L.k] === 'b' ? null : ''; }
        render();
      }
      var g = h('div', 'scghost');
      g.appendChild(blockEl(b, palCtx));
      document.body.appendChild(g);
      drag.ghost = g;
      try { navigator.vibrate && navigator.vibrate(8); } catch (x) {}
    };
    var stackTargets = function () {
      var out = [];
      var stack = ws.querySelector('.scstack');
      if (!stack) return out;
      var hatEl = stack.firstChild;
      var hr = hatEl.getBoundingClientRect();
      out.push({ arr: prog.blocks, i: 0, y: hr.bottom, x: hr.left });
      var walk = function (container, arr) {
        Array.prototype.forEach.call(container.children, function (c) {
          if (!c.__loc || !c.__loc.arr) return;
          var r = c.getBoundingClientRect();
          out.push({ arr: arr, i: c.__loc.i + 1, y: r.bottom, x: r.left });
          if (c.classList.contains('scc')) {
            Array.prototype.forEach.call(c.querySelectorAll(':scope > .scmouth'), function (m) {
              var mr = m.getBoundingClientRect();
              out.push({ arr: m.__mouth.arr, i: 0, y: mr.top + 3, x: mr.left + 2 });
              walk(m, m.__mouth.arr);
            });
          }
        });
      };
      walk(stack, prog.blocks);
      return out;
    };
    var clearOver = function () { var o = ws.querySelector('.scover'); if (o) o.classList.remove('scover'); };
    var dragMove = function (ev) {
      var g = drag.ghost;
      g.style.left = (ev.clientX - drag.ox) + 'px';
      g.style.top = (ev.clientY - drag.oy) + 'px';
      // scroll the page while dragging near the edges
      if (ev.clientY < 60) window.scrollBy(0, -12); else if (ev.clientY > innerHeight - 60) window.scrollBy(0, 12);
      var wr = ws.getBoundingClientRect(), pr = pal.getBoundingClientRect();
      ind.style.display = 'none'; clearOver(); drag.target = null;
      drag.del = !drag.fromPal && ev.clientY < pr.bottom + 4 && ev.clientY > pr.top - 80;
      ws.classList.toggle('drop-del', drag.del);
      if (drag.del) return;
      if (ev.clientX < wr.left - 30 || ev.clientX > wr.right + 30 || ev.clientY < wr.top - 20 || ev.clientY > wr.bottom + 60) return;
      if (drag.rep) {
        var gx = ev.clientX - drag.ox + 6, gy = ev.clientY - drag.oy + 10;
        var best = null, bd = 1e9;
        Array.prototype.forEach.call(ws.querySelectorAll('input,select,.scslotb,.sr,.sbool'), function (s) {
          var sl = s.__slot; if (!sl || sl.type === 'v' || sl.type === 'l' || sl.type === 'm') return;
          if (sl.type === 'b' && SPEC[drag.b.op][1] !== 'bool') return;
          var r = s.getBoundingClientRect();
          var d = Math.hypot(Math.max(r.left - gx, 0, gx - r.right), Math.max(r.top - gy, 0, gy - r.bottom));
          if (d < bd) { bd = d; best = s; }
        });
        if (best && bd < 34) { best.classList.add('scover'); drag.target = { slot: best.__slot }; }
        return;
      }
      var ts = stackTargets(), gy2 = ev.clientY - drag.oy, gx2 = ev.clientX - drag.ox, bt = null, bs = 1e9;
      ts.forEach(function (t) { var s = Math.abs(t.y - gy2) + 0.35 * Math.abs(t.x - gx2); if (s < bs) { bs = s; bt = t; } });
      if (bt && bs < 90) {
        drag.target = bt;
        ind.style.display = 'block';
        ind.style.left = (bt.x - wr.left) + 'px';
        ind.style.top = (bt.y - wr.top - 2) + 'px';
      }
    };
    var dragEnd = function () {
      var d = drag; drag = null;
      if (!d) return;
      d.ghost.remove(); ind.style.display = 'none'; clearOver(); ws.classList.remove('drop-del');
      if (d.target) {
        if (d.target.slot) d.target.slot.b.args[d.target.slot.k] = d.b;
        else d.target.arr.splice(d.target.i, 0, d.b);
      } else if (!d.fromPal && !d.del) {
        // Dropped somewhere that isn't a gap: put it back where it was
        if (d.orig.arr) d.orig.arr.splice(Math.min(d.orig.i, d.orig.arr.length), 0, d.b);
        else d.orig.pb.args[d.orig.k] = d.b;
      }
      render(); emit(true);
    };

    renderTabs(); renderPal(); render();
    var dummy = h('textarea'); dummy.style.display = 'none';
    return {
      el: el, ta: dummy,
      get: function () { return serialize(prog); },
      set: function (v) { load(v); render(); renderPal(); onChange && onChange(v); },
      refresh: function () { render(); }
    };
  }

  /* ---------- The stage ---------- */
  function stage(box, r) {
    if (!r || !r.frames || !r.frames.length) return;
    var wrap = h('div', 'scstage');
    var cv = h('canvas'); cv.width = 480; cv.height = 360;
    var again = h('button', '', '⟲ Replay'); again.type = 'button';
    wrap.append(cv, again);
    box.insertBefore(wrap, box.firstChild);
    var g = cv.getContext('2d');
    var main = (getComputedStyle(document.documentElement).getPropertyValue('--y') || '#E5232E').trim() || '#E5232E';
    var frames = r.frames, raf = 0;
    var draw = function (f) {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, 480, 360);
      g.strokeStyle = '#eef0f5'; g.lineWidth = 1;
      for (var x = 0; x <= 480; x += 40) { g.beginPath(); g.moveTo(x + .5, 0); g.lineTo(x + .5, 360); g.stroke(); }
      for (var y = 0; y <= 360; y += 40) { g.beginPath(); g.moveTo(0, y + .5); g.lineTo(480, y + .5); g.stroke(); }
      g.strokeStyle = '#dfe3ec'; g.beginPath(); g.moveTo(240.5, 0); g.lineTo(240.5, 360); g.moveTo(0, 180.5); g.lineTo(480, 180.5); g.stroke();
      if (!f.shown) return;
      var sx = 240 + f.x, sy = 180 - f.y, s = f.size / 100;
      g.save();
      g.translate(sx, sy);
      g.rotate((f.dir - 90) * Math.PI / 180);
      g.scale(s, s);
      g.filter = f.hue ? 'hue-rotate(' + (f.hue * 1.8) + 'deg)' : 'none';
      // An original sprite: a round blob with big eyes, looking the way it points
      g.fillStyle = main;
      g.beginPath(); g.ellipse(0, 0, 30, 26, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(-4, 8, 22, 12, 0, 0, Math.PI); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(10, -8, 9, 0, Math.PI * 2); g.arc(-8, -8, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1b1b1b'; g.beginPath(); g.arc(13, -7, 4.5, 0, Math.PI * 2); g.arc(-5, -7, 4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#1b1b1b'; g.lineWidth = 2.5; g.lineCap = 'round'; g.beginPath(); g.arc(6, 6, 7, 0.2, Math.PI - 0.6); g.stroke();
      g.restore();
      if (f.bubble) {
        g.font = '600 15px system-ui,Roboto,sans-serif';
        var words = String(f.bubble).split(' '), lines = [], cur = '';
        words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > 170 && cur) { lines.push(cur); cur = w; } else cur = t; });
        lines.push(cur);
        lines = lines.slice(0, 6);
        var bw = Math.min(200, Math.max.apply(null, lines.map(function (l) { return g.measureText(l).width; })) + 20), bh = lines.length * 19 + 14;
        var bx = Math.max(4, Math.min(476 - bw, sx + 18 * s)), by = Math.max(4, sy - 30 * s - bh - 12);
        g.fillStyle = '#fff'; g.strokeStyle = '#c8ccd6'; g.lineWidth = 2;
        g.beginPath();
        if (g.roundRect) g.roundRect(bx, by, bw, bh, 12); else g.rect(bx, by, bw, bh);
        g.fill(); g.stroke();
        if (f.think) { g.beginPath(); g.arc(bx + 18, by + bh + 8, 5, 0, Math.PI * 2); g.arc(bx + 10, by + bh + 17, 3, 0, Math.PI * 2); g.fill(); g.stroke(); }
        else { g.beginPath(); g.moveTo(bx + 16, by + bh - 1); g.lineTo(bx + 10, by + bh + 12); g.lineTo(bx + 30, by + bh - 1); g.fill(); g.beginPath(); g.moveTo(bx + 16, by + bh); g.lineTo(bx + 10, by + bh + 12); g.lineTo(bx + 30, by + bh); g.stroke(); }
        g.fillStyle = '#575e75';
        lines.forEach(function (l, i) { g.fillText(l, bx + 10, by + 23 + i * 19); });
      }
    };
    var play = function () {
      cancelAnimationFrame(raf);
      var t0 = performance.now(), i = 0;
      var step = function (now) {
        if (!wrap.isConnected) return;
        var t = (now - t0) / 1000;
        while (i < frames.length - 1 && frames[i + 1].t <= t) i++;
        draw(frames[i]);
        if (i < frames.length - 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    again.addEventListener('click', play);
    play();
  }

  G.Scratch.html = html;
  G.Scratch.editor = editor;
  G.Scratch.stage = stage;
})();
