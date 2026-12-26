/* PhantomScript: a small language that reads like English.
   Easy things are one plain line (say "Hi", set score to 5, repeat 3 times).
   Harder things (functions, lists, things, map/filter, try/catch) are there too, with friendly errors.
   PhantomScript.run(code, stdin, timeLimitMs, host) -> { out, err, has, set, call, arity }
   host (for games): { natives: { name: [minArgs, maxArgs, fn(args, line)] }, vars: { name: value }, onSay(text) } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;

  class PSError { constructor(message, line) { this.message = message; this.line = line; } }
  class TimeUp { constructor(line) { this.message = 'Time limit: your code ran for too long. A loop probably never stops.'; this.line = line; } }
  class Ret { constructor(v) { this.v = v; } }
  const BREAK = { brk: 1 }, CONTINUE = { cont: 1 };
  const fail = (msg, line) => { throw new PSError(msg, line); };

  const RESERVED = {};
  ('say set to add take from remove multiply divide by if else end then repeat times while until forever for each in count ' +
    'stop skip make return try catch error ask into is not and or has yes no true false nothing').split(' ').forEach(w => { RESERVED[w] = 1; });
  const BLOCKS = 'Every if, repeat, for each, count, make and try needs an `end` to close it.';

  /* ---------- Reading the code into tokens ---------- */
  function lex(src, startLine) {
    const toks = [];
    let i = 0, line = startLine || 1, depth = 0;
    const n = src.length;
    const push = (type, value) => toks.push({ type, value, line });
    const nl = () => { if (toks.length && toks[toks.length - 1].type !== 'nl') push('nl', '\n'); };
    while (i < n) {
      const ch = src[i];
      if (ch === '\n') { if (depth === 0) nl(); line++; i++; continue; }
      if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
      if (ch === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (ch === ';') { nl(); i++; continue; }
      if (ch >= '0' && ch <= '9') {
        let j = i;
        while (j < n && /[0-9_]/.test(src[j])) j++;
        if (src[j] === '.' && /[0-9]/.test(src[j + 1] || '')) { j++; while (j < n && /[0-9_]/.test(src[j])) j++; }
        push('num', Number(src.slice(i, j).replace(/_/g, '')));
        i = j;
        continue;
      }
      if (ch === '"' || ch === "'") {
        const q = ch, sl = line, parts = [];
        let j = i + 1, buf = '';
        for (;;) {
          if (j >= n || src[j] === '\n') fail('This text is missing its closing ' + q + ' at the end.', sl);
          const c = src[j];
          if (c === q) { j++; break; }
          if (c === '\\') {
            const e = src[j + 1];
            buf += e === 'n' ? '\n' : e === 't' ? '\t' : (e === undefined || e === '\n' ? '' : e);
            j += 2;
            continue;
          }
          if (c === '{') {
            let k = j + 1, d = 1;
            while (k < n && src[k] !== '\n') {
              if (src[k] === '{') d++;
              else if (src[k] === '}' && --d === 0) break;
              k++;
            }
            if (d) fail('A { in this text has no matching }. To show a real { write \\{', sl);
            parts.push(buf); buf = '';
            const inner = src.slice(j + 1, k);
            if (!inner.trim()) fail('There\'s nothing inside the { } in this text. Put a name in it, like "Hi {name}".', sl);
            parts.push({ code: inner });
            j = k + 1;
            continue;
          }
          buf += c; j++;
        }
        parts.push(buf);
        push('str', parts.length === 1 ? parts[0] : parts);
        i = j;
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let j = i;
        while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
        push('name', src.slice(i, j));
        i = j;
        continue;
      }
      const two = src.slice(i, i + 2);
      if (two === '&&') fail('PhantomScript uses the word `and` instead of &&.', line);
      if (two === '||') fail('PhantomScript uses the word `or` instead of ||.', line);
      if (two === '==' || two === '!=' || two === '>=' || two === '<=') { push('op', two); i += 2; continue; }
      if (ch === '!') fail('PhantomScript uses the word `not` instead of !.', line);
      if ('+-*/%^()[]{},.:=<>'.indexOf(ch) >= 0) {
        if ('([{'.indexOf(ch) >= 0) depth++;
        else if (')]}'.indexOf(ch) >= 0) depth = Math.max(0, depth - 1);
        push('op', ch);
        i++;
        continue;
      }
      fail('I don\'t understand the symbol ' + ch + ' here.', line);
    }
    nl();
    push('eof', '');
    return toks;
  }

  const show = t => t.type === 'nl' ? 'the end of the line' : t.type === 'eof' ? 'the end of the code' :
    t.type === 'str' ? 'some text' : '`' + t.value + '`';

  /* ---------- Turning tokens into a tree ---------- */
  class Parser {
    constructor(toks) { this.t = toks; this.p = 0; this.open = []; this.loops = 0; this.funcs = 0; }
    peek(o) { return this.t[Math.min(this.p + (o || 0), this.t.length - 1)]; }
    next() { const k = this.peek(); if (this.p < this.t.length - 1) this.p++; return k; }
    isW(w) { const k = this.peek(); return k.type === 'name' && k.value === w; }
    isOp(v) { const k = this.peek(); return k.type === 'op' && k.value === v; }
    eatW(w) { if (this.isW(w)) { this.p++; return true; } return false; }
    eatOp(v) { if (this.isOp(v)) { this.p++; return true; } return false; }
    atEnd() { const k = this.peek(); return k.type === 'nl' || k.type === 'eof'; }
    needW(w, msg) { if (!this.eatW(w)) fail(msg || 'I expected `' + w + '` here, but found ' + show(this.peek()) + '.', this.peek().line); }
    needOp(v, msg) { if (!this.eatOp(v)) fail(msg || 'I expected ' + v + ' here, but found ' + show(this.peek()) + '.', this.peek().line); }
    endLine() {
      const k = this.peek();
      if (k.type === 'nl') { this.p++; return; }
      if (k.type === 'eof') return;
      if (k.type === 'op' && k.value === '{') fail('PhantomScript doesn\'t use { } for blocks. Go to the next line instead, and finish the block with `end`.', k.line);
      fail('I didn\'t expect ' + show(k) + ' here. Each instruction goes on its own line.', k.line);
    }
    newName() {
      const k = this.next();
      if (k.type !== 'name') fail('I expected a name here, but found ' + show(k) + '.', k.line);
      if (RESERVED[k.value]) fail('`' + k.value + '` is a PhantomScript word, so it can\'t be used as a name. Pick another name.', k.line);
      return k.value;
    }
    program() { return this.block([]); }
    block(stops) {
      const body = [];
      for (;;) {
        while (this.peek().type === 'nl') this.p++;
        const k = this.peek();
        if (k.type === 'eof') return body;
        if (k.type === 'name' && stops.indexOf(k.value) >= 0) return body;
        body.push(this.statement());
      }
    }
    closeEnd(open) {
      if (this.peek().type === 'eof') fail('The `' + open.w + '` on line ' + open.line + ' has no `end`. ' + BLOCKS, open.line);
      this.needW('end');
      this.endLine();
      this.open.pop();
    }
    body(w, line, stops) {
      const open = { w, line };
      this.open.push(open);
      return { open, body: this.block(stops || ['end']) };
    }
    cond() {
      const e = this.expr();
      if (this.isOp('=')) fail('To compare things use `is` (or ==), like: if score is 10', this.peek().line);
      this.eatW('then');
      this.eatOp(':');
      return e;
    }
    target() {
      const e = this.postfix();
      this.checkTarget(e);
      return e;
    }
    checkTarget(e) {
      if (e.t !== 'var' && e.t !== 'get' && e.t !== 'index')
        fail('You can only change a variable (like score) or part of one (like player.hp or list[1]).', e.line);
    }
    statement() {
      const k = this.peek(), L = k.line;
      if (k.type === 'op' && k.value === '}') fail('PhantomScript blocks finish with the word `end`, not }.', L);
      if (k.type !== 'name') fail('A line can\'t start with ' + show(k) + '. Lines start with an instruction, like say, set, if or repeat.', L);
      const w = k.value;
      switch (w) {
        case 'say': {
          this.next();
          const args = [];
          if (!this.atEnd()) {
            args.push(this.expr());
            while (this.eatOp(',')) args.push(this.expr());
          }
          const after = this.peek();
          if (after.type === 'str' || after.type === 'name' || after.type === 'num')
            fail('To join things together use +, like: say "Score: " + score', L);
          this.endLine();
          return { t: 'say', args, line: L };
        }
        case 'set': {
          this.next();
          const target = this.target();
          if (this.isOp('=')) fail('Write `set ' + (target.name || 'name') + ' to ...` (with `to`, not =).', L);
          this.needW('to', 'Write it like: set score to 10');
          const value = this.expr();
          this.endLine();
          return { t: 'set', target, value, line: L };
        }
        case 'add': case 'take': case 'remove': {
          this.next();
          const value = this.expr();
          const word = w === 'add' ? 'to' : 'from';
          this.needW(word, w === 'add' ? 'Write it like: add 5 to score' : w === 'take' ? 'Write it like: take 1 from lives' : 'Write it like: remove "pear" from fruits');
          const target = this.target();
          this.endLine();
          return { t: w === 'remove' ? 'remove' : 'change', op: w, target, value, line: L };
        }
        case 'multiply': case 'divide': {
          this.next();
          const target = this.target();
          this.needW('by', 'Write it like: ' + w + ' score by 2');
          const value = this.expr();
          this.endLine();
          return { t: 'change', op: w, target, value, line: L };
        }
        case 'ask': {
          this.next();
          let prompt = this.expr(), target;
          if (this.eatW('into')) target = this.target();
          else { target = prompt; prompt = null; this.checkTarget(target); }
          this.endLine();
          return { t: 'ask', prompt, target, line: L };
        }
        case 'if': {
          this.next();
          const branches = [];
          let cond = this.cond();
          this.endLine();
          const b = this.body('if', L, ['else', 'end']);
          branches.push({ cond, body: b.body });
          let other = null;
          while (this.isW('else')) {
            this.next();
            if (this.eatW('if')) {
              cond = this.cond();
              this.endLine();
              branches.push({ cond, body: this.block(['else', 'end']) });
              continue;
            }
            this.eatOp(':');
            this.endLine();
            b.open.hasElse = true;
            other = this.block(['end']);
            break;
          }
          this.closeEnd(b.open);
          return { t: 'if', branches, other, line: L };
        }
        case 'repeat': {
          this.next();
          let kind, e = null;
          if (this.eatW('while')) { kind = 'while'; e = this.cond(); }
          else if (this.eatW('until')) { kind = 'until'; e = this.cond(); }
          else if (this.atEnd() || this.isW('forever')) { this.eatW('forever'); kind = 'forever'; }
          else { kind = 'times'; e = this.expr(); this.needW('times', 'Write it like: repeat 5 times'); }
          this.endLine();
          this.loops++;
          const b = this.body('repeat', L);
          this.loops--;
          this.closeEnd(b.open);
          return { t: 'repeat', kind, e, body: b.body, line: L };
        }
        case 'for': {
          this.next();
          this.needW('each', 'Loops over a list are written `for each item in list`. To count numbers use `count i from 1 to 10`.');
          const name = this.newName();
          this.needW('in', 'Write it like: for each fruit in fruits');
          const list = this.expr();
          this.endLine();
          this.loops++;
          const b = this.body('for each', L);
          this.loops--;
          this.closeEnd(b.open);
          return { t: 'each', name, list, body: b.body, line: L };
        }
        case 'count': {
          this.next();
          const name = this.newName();
          this.needW('from', 'Write it like: count i from 1 to 10');
          const a = this.expr();
          this.needW('to', 'Write it like: count i from 1 to 10');
          const z = this.expr();
          const step = this.eatW('by') ? this.expr() : null;
          this.endLine();
          this.loops++;
          const b = this.body('count', L);
          this.loops--;
          this.closeEnd(b.open);
          return { t: 'count', name, a, z, step, body: b.body, line: L };
        }
        case 'stop': case 'skip': {
          this.next();
          this.endLine();
          if (!this.loops) fail('`' + w + '` only works inside a loop (repeat, for each or count).', L);
          return { t: w, line: L };
        }
        case 'make': {
          this.next();
          const name = this.newName();
          const params = [];
          if (this.eatOp('(')) {
            if (!this.isOp(')')) {
              params.push(this.newName());
              while (this.eatOp(',')) params.push(this.newName());
            }
            this.needOp(')', 'This ( needs a matching ). Write it like: make greet(name)');
          }
          this.endLine();
          const loops = this.loops;
          this.loops = 0;
          this.funcs++;
          const b = this.body('make', L);
          this.funcs--;
          this.loops = loops;
          this.closeEnd(b.open);
          return { t: 'make', name, params, body: b.body, line: L };
        }
        case 'return': {
          this.next();
          const value = this.atEnd() ? null : this.expr();
          this.endLine();
          if (!this.funcs) fail('`return` only works inside a function (one made with `make`).', L);
          return { t: 'return', value, line: L };
        }
        case 'try': {
          this.next();
          this.endLine();
          const b = this.body('try', L, ['catch', 'end']);
          let name = null, handler = [];
          if (this.eatW('catch')) {
            if (!this.atEnd()) name = this.newName();
            this.endLine();
            handler = this.block(['end']);
          }
          this.closeEnd(b.open);
          return { t: 'try', body: b.body, name, handler, line: L };
        }
        case 'error': {
          this.next();
          const value = this.expr();
          this.endLine();
          return { t: 'error', value, line: L };
        }
        case 'end': case 'else': case 'catch': {
          const top = this.open[this.open.length - 1];
          if (w === 'else' && top && top.w === 'if' && top.hasElse) fail('This `if` already has an `else`. Use `else if` for the middle choices and one `else` at the very end.', L);
          if (top) fail('The `' + top.w + '` on line ' + top.line + ' needs its `end` before this `' + w + '`.', L);
          if (w === 'end') fail('There\'s an extra `end` here with nothing to close.', L);
          fail('`' + w + '` needs ' + (w === 'else' ? 'an `if`' : 'a `try`') + ' above it.', L);
        }
        case 'print': case 'console': case 'log': case 'echo': case 'puts': case 'printf': case 'cout':
          if (this.peek(1).type !== 'op' || this.peek(1).value !== '=') fail('PhantomScript uses `say` to show things, like: say "Hi"', L);
          break;
        case 'let': case 'var': case 'const': case 'local': case 'int':
          fail('To make a variable write `set name to value`, like: set score to 0', L);
        case 'function': case 'def': case 'func': case 'fn':
          fail('Functions are made with `make`, like: make greet(name)', L);
        case 'while': fail('Write `repeat while ...` for this kind of loop.', L);
        case 'elif': case 'elseif': fail('Write `else if`, with a space.', L);
        case 'break': fail('Use `stop` to leave a loop early.', L);
        case 'continue': fail('Use `skip` to jump to the next go of the loop.', L);
        case 'input': fail('Use `ask` to read input, like: ask name', L);
      }
      if (RESERVED[w]) fail('`' + w + '` can\'t start a line.', L);
      const e = this.expr();
      if (this.eatOp('=')) {
        this.checkTarget(e);
        const value = this.expr();
        this.endLine();
        return { t: 'set', target: e, value, line: L };
      }
      if (e.t !== 'call') fail('This line doesn\'t do anything. To show it, put `say` in front. To change a variable, use `set`.', L);
      this.endLine();
      return { t: 'expr', e, line: L };
    }

    expr() { return this.or(); }
    or() {
      let l = this.and();
      while (this.isW('or')) { const L = this.next().line; l = { t: 'or', l, r: this.and(), line: L }; }
      return l;
    }
    and() {
      let l = this.not();
      while (this.isW('and')) { const L = this.next().line; l = { t: 'and', l, r: this.not(), line: L }; }
      return l;
    }
    not() {
      if (this.isW('not')) { const L = this.next().line; return { t: 'not', e: this.not(), line: L }; }
      return this.cmp();
    }
    cmp() {
      const l = this.sum(), L = this.peek().line;
      let op = null;
      const sym = { '==': 'eq', '!=': 'ne', '>': 'gt', '<': 'lt', '>=': 'ge', '<=': 'le' };
      const k = this.peek();
      if (k.type === 'op' && sym[k.value]) { this.next(); op = sym[k.value]; }
      else if (this.eatW('has')) op = 'has';
      else if (this.eatW('is')) {
        const neg = this.eatW('not');
        if (this.eatW('more') || this.eatW('bigger') || this.eatW('greater')) { this.needW('than', 'Write it like: is more than 5'); op = neg ? 'le' : 'gt'; }
        else if (this.eatW('less') || this.eatW('smaller') || this.eatW('fewer')) { this.needW('than', 'Write it like: is less than 5'); op = neg ? 'ge' : 'lt'; }
        else if (this.eatW('at')) {
          if (this.eatW('least')) op = neg ? 'lt' : 'ge';
          else if (this.eatW('most')) op = neg ? 'gt' : 'le';
          else fail('Write `is at least` or `is at most`.', L);
        } else op = neg ? 'ne' : 'eq';
      }
      if (!op) return l;
      return { t: 'cmp', op, l, r: this.sum(), line: L };
    }
    sum() {
      let l = this.term();
      while (this.isOp('+') || this.isOp('-')) { const k = this.next(); l = { t: 'bin', op: k.value, l, r: this.term(), line: k.line }; }
      return l;
    }
    term() {
      let l = this.unary();
      while (this.isOp('*') || this.isOp('/') || this.isOp('%')) { const k = this.next(); l = { t: 'bin', op: k.value, l, r: this.unary(), line: k.line }; }
      return l;
    }
    unary() {
      if (this.isOp('-')) { const L = this.next().line; return { t: 'neg', e: this.unary(), line: L }; }
      return this.power();
    }
    power() {
      const b = this.postfix();
      if (this.isOp('^')) { const L = this.next().line; return { t: 'bin', op: '^', l: b, r: this.unary(), line: L }; }
      return b;
    }
    postfix() {
      let e = this.primary();
      for (;;) {
        const L = this.peek().line;
        if (this.eatOp('(')) {
          const args = [];
          if (!this.isOp(')')) {
            args.push(this.expr());
            while (this.eatOp(',')) args.push(this.expr());
          }
          this.needOp(')', 'This ( needs a matching ).');
          e = { t: 'call', fn: e, args, line: L };
        } else if (this.eatOp('.')) {
          const k = this.next();
          if (k.type !== 'name') fail('After a . write a name, like player.hp', L);
          e = { t: 'get', obj: e, key: k.value, line: L };
        } else if (this.eatOp('[')) {
          const i = this.expr();
          this.needOp(']', 'This [ needs a matching ].');
          e = { t: 'index', obj: e, i, line: L };
        } else return e;
      }
    }
    primary() {
      const k = this.next(), L = k.line;
      if (k.type === 'num') return { t: 'lit', v: k.value, line: L };
      if (k.type === 'str') {
        if (typeof k.value === 'string') return { t: 'lit', v: k.value, line: L };
        const parts = k.value.map(p => {
          if (typeof p === 'string') return p;
          const sub = new Parser(lex(p.code, L));
          const e = sub.expr();
          if (sub.peek().type !== 'nl' && sub.peek().type !== 'eof') fail('Something inside the { } in this text isn\'t right.', L);
          return e;
        });
        return { t: 'interp', parts, line: L };
      }
      if (k.type === 'name') {
        if (k.value === 'yes' || k.value === 'true') return { t: 'lit', v: true, line: L };
        if (k.value === 'no' || k.value === 'false') return { t: 'lit', v: false, line: L };
        if (k.value === 'nothing') return { t: 'lit', v: null, line: L };
        if (RESERVED[k.value]) fail('`' + k.value + '` is a PhantomScript word and can\'t go here.', L);
        return { t: 'var', name: k.value, line: L };
      }
      if (k.type === 'op') {
        if (k.value === '(') {
          const e = this.expr();
          this.needOp(')', 'This ( needs a matching ).');
          return e;
        }
        if (k.value === '[') {
          const items = [];
          while (!this.isOp(']')) {
            items.push(this.expr());
            if (!this.eatOp(',')) break;
          }
          this.needOp(']', 'This list needs a ] at the end, and commas between the items.');
          return { t: 'list', items, line: L };
        }
        if (k.value === '{') {
          const pairs = [];
          while (!this.isOp('}')) {
            const kk = this.next();
            if (kk.type !== 'name' && !(kk.type === 'str' && typeof kk.value === 'string'))
              fail('Each part of a thing needs a name, like {name: "Bo", hp: 100}', kk.line);
            this.needOp(':', 'Put a : between the name and the value, like hp: 100');
            pairs.push([kk.value, this.expr()]);
            if (!this.eatOp(',')) break;
          }
          this.needOp('}', 'This thing needs a } at the end, and commas between the parts.');
          return { t: 'obj', pairs, line: L };
        }
      }
      if (k.type === 'nl' || k.type === 'eof') fail('Something is missing at the end of this line.', L);
      fail('I didn\'t expect ' + show(k) + ' here.', L);
    }
  }

  /* ---------- Values ---------- */
  class Fn { constructor(name, params, body, env) { this.name = name; this.params = params; this.body = body; this.env = env; } }
  class Native { constructor(name, fn, min, max) { this.name = name; this.fn = fn; this.min = min; this.max = max; } }
  const newThing = () => Object.create(null);
  const isThing = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === null;
  const isFn = v => v instanceof Fn || v instanceof Native;
  const typeName = v => v === null || v === undefined ? 'nothing' : typeof v === 'number' ? 'number' : typeof v === 'string' ? 'text' :
    typeof v === 'boolean' ? 'yes/no' : Array.isArray(v) ? 'list' : isFn(v) ? 'function' : 'thing';
  const aType = v => ({ nothing: 'nothing', number: 'a number', text: 'text', 'yes/no': 'a yes/no', list: 'a list', function: 'a function', thing: 'a thing' })[typeName(v)];

  function fmt(v, inner, depth) {
    depth = depth || 0;
    if (v === null || v === undefined) return 'nothing';
    if (v === true) return 'yes';
    if (v === false) return 'no';
    if (typeof v === 'number') return Number.isInteger(v) || !isFinite(v) ? String(v) : String(parseFloat(v.toPrecision(12)));
    if (typeof v === 'string') return inner ? JSON.stringify(v) : v;
    if (isFn(v)) return '[function ' + v.name + ']';
    if (depth > 12) return '…';
    if (Array.isArray(v)) return '[' + v.map(x => fmt(x, true, depth + 1)).join(', ') + ']';
    return '{' + Object.keys(v).map(k => k + ': ' + fmt(v[k], true, depth + 1)).join(', ') + '}';
  }
  function same(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
    if (isThing(a) && isThing(b)) {
      const ka = Object.keys(a), kb = Object.keys(b);
      return ka.length === kb.length && ka.every(k => k in b && same(a[k], b[k]));
    }
    return false;
  }
  const truthy = v => !(v === false || v === null || v === undefined || v === 0 || v === '');
  function label(n) {
    if (n.t === 'var') return '`' + n.name + '`';
    if (n.t === 'get' || n.t === 'index' || n.t === 'call') {
      const inner = label(n.fn || n.obj);
      if (inner.charAt(0) !== '`') return 'that value';
      const base = inner.slice(1, -1);
      return '`' + base + (n.t === 'get' ? '.' + n.key : n.t === 'index' ? '[…]' : '(…)') + '`';
    }
    return 'that value';
  }
  function close(word, words) {
    let best = null, bd = 3;
    for (const w of words) {
      if (Math.abs(w.length - word.length) >= bd) continue;
      const d = dist(word.toLowerCase(), w.toLowerCase());
      if (d < bd && w !== word) { bd = d; best = w; }
    }
    return best && (bd <= 1 || word.length > 3) ? best : null;
  }
  function dist(a, b) {
    const m = a.length, n = b.length, d = [];
    for (let i = 0; i <= m; i++) { d[i] = [i]; }
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++)
      for (let j = 1; j <= n; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }

  class Env {
    constructor(parent) { this.vars = new Map(); this.parent = parent; }
    find(n) { let e = this; while (e) { if (e.vars.has(n)) return e; e = e.parent; } return null; }
    names() { const s = []; let e = this; while (e) { e.vars.forEach((v, k) => s.push(k)); e = e.parent; } return s; }
  }

  /* ---------- Running the tree ---------- */
  function run(code, stdin, limit, host) {
    limit = limit || 6000;
    let out = '', steps = 0, depth = 0;
    const input = stdin ? String(stdin).replace(/\r/g, '').split('\n') : [];
    if (input.length && input[input.length - 1] === '') input.pop();
    let t0 = Date.now();
    const root = new Env(null), global = new Env(root);

    const tick = line => { if (++steps % 500 === 0 && Date.now() - t0 > limit) throw new TimeUp(line); };
    const write = (s, line) => {
      out += s + '\n';
      if (host && host.onSay) host.onSay(s);
      if (out.length > 200000) fail('Too much output! A loop is probably running way too many times.', line);
    };
    const num = (v, fname, line) => {
      if (typeof v !== 'number') fail(fname + ' needs a number, but got ' + aType(v) + '.', line);
      return v;
    };
    const txt = (v, fname, line) => {
      if (typeof v !== 'string') fail(fname + ' needs text, but got ' + aType(v) + '.', line);
      return v;
    };
    const list = (v, fname, line) => {
      if (!Array.isArray(v)) fail(fname + ' needs a list, but got ' + aType(v) + '.', line);
      return v;
    };
    const def = (name, min, max, fn) => root.vars.set(name, new Native(name, fn, min, max));

    def('size', 1, 1, ([x], L) => {
      if (Array.isArray(x) || typeof x === 'string') return x.length;
      if (isThing(x)) return Object.keys(x).length;
      fail('size() works on lists, text and things, not ' + aType(x) + '.', L);
    });
    def('upper', 1, 1, ([x], L) => txt(x, 'upper()', L).toUpperCase());
    def('lower', 1, 1, ([x], L) => txt(x, 'lower()', L).toLowerCase());
    def('trim', 1, 1, ([x], L) => txt(x, 'trim()', L).trim());
    def('number', 1, 1, ([x], L) => {
      if (typeof x === 'number') return x;
      const v = typeof x === 'string' && x.trim() !== '' ? Number(x.trim()) : NaN;
      if (isNaN(v)) fail(fmt(x, true) + ' can\'t be turned into a number.', L);
      return v;
    });
    def('text', 1, 1, ([x]) => fmt(x));
    def('round', 1, 2, ([x, p], L) => {
      const m = Math.pow(10, p === undefined ? 0 : num(p, 'round()', L));
      return Math.round(num(x, 'round()', L) * m) / m;
    });
    def('floor', 1, 1, ([x], L) => Math.floor(num(x, 'floor()', L)));
    def('ceil', 1, 1, ([x], L) => Math.ceil(num(x, 'ceil()', L)));
    def('abs', 1, 1, ([x], L) => Math.abs(num(x, 'abs()', L)));
    def('sqrt', 1, 1, ([x], L) => {
      if (num(x, 'sqrt()', L) < 0) fail('You can\'t take the square root of a negative number.', L);
      return Math.sqrt(x);
    });
    const nums = (a, fname, L) => {
      const l = a.length === 1 && Array.isArray(a[0]) ? a[0] : a;
      if (!l.length) fail(fname + ' needs at least one number.', L);
      l.forEach(x => num(x, fname, L));
      return l;
    };
    def('min', 1, 999, (a, L) => Math.min.apply(null, nums(a, 'min()', L)));
    def('max', 1, 999, (a, L) => Math.max.apply(null, nums(a, 'max()', L)));
    def('sum', 1, 1, ([x], L) => list(x, 'sum()', L).reduce((s, v) => s + num(v, 'sum()', L), 0));
    def('random', 0, 2, (a, L) => {
      if (!a.length) return Math.random();
      if (a.length === 1) {
        if (Array.isArray(a[0])) {
          if (!a[0].length) fail('random() can\'t pick from an empty list.', L);
          return a[0][Math.floor(Math.random() * a[0].length)];
        }
        return 1 + Math.floor(Math.random() * Math.floor(num(a[0], 'random()', L)));
      }
      const lo = Math.ceil(num(a[0], 'random()', L)), hi = Math.floor(num(a[1], 'random()', L));
      if (hi < lo) fail('In random(a, b) the first number must be the smaller one.', L);
      return lo + Math.floor(Math.random() * (hi - lo + 1));
    });
    def('join', 1, 2, ([l, sep], L) => list(l, 'join()', L).map(x => fmt(x)).join(sep === undefined ? ', ' : fmt(sep)));
    def('split', 1, 2, ([t, sep], L) => {
      txt(t, 'split()', L);
      return sep === undefined ? t.trim().split(/\s+/).filter(Boolean) : t.split(fmt(sep));
    });
    def('replace', 3, 3, ([t, a, b], L) => {
      txt(t, 'replace()', L);
      if (fmt(a) === '') fail('replace() needs something to look for.', L);
      return t.split(fmt(a)).join(fmt(b));
    });
    def('keys', 1, 1, ([x], L) => { if (!isThing(x)) fail('keys() needs a thing, but got ' + aType(x) + '.', L); return Object.keys(x); });
    def('values', 1, 1, ([x], L) => { if (!isThing(x)) fail('values() needs a thing, but got ' + aType(x) + '.', L); return Object.keys(x).map(k => x[k]); });
    def('sort', 1, 1, ([x], L) => {
      const c = list(x, 'sort()', L).slice();
      if (c.every(v => typeof v === 'number')) return c.sort((a, b) => a - b);
      if (c.every(v => typeof v === 'string')) return c.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
      fail('sort() needs a list of all numbers or all text.', L);
    });
    def('reverse', 1, 1, ([x], L) => {
      if (typeof x === 'string') return Array.from(x).reverse().join('');
      return list(x, 'reverse()', L).slice().reverse();
    });
    def('part', 2, 3, ([x, a, b], L) => {
      if (!Array.isArray(x) && typeof x !== 'string') fail('part() needs a list or text, but got ' + aType(x) + '.', L);
      const len = x.length;
      num(a, 'part()', L);
      const from = a < 0 ? len + a : a - 1;
      const to = b === undefined ? len : num(b, 'part()', L) < 0 ? len + b + 1 : b;
      return x.slice(Math.max(0, from), Math.max(0, to));
    });
    def('find', 2, 2, ([x, v], L) => {
      if (Array.isArray(x)) return x.findIndex(y => same(y, v)) + 1;
      if (typeof x === 'string') return x.indexOf(fmt(v)) + 1;
      fail('find() needs a list or text, but got ' + aType(x) + '.', L);
    });
    def('type', 1, 1, ([x]) => typeName(x));
    def('map', 2, 2, ([l, f], L) => list(l, 'map()', L).map(x => callFn(f, [x], L, 'the second value of map()')));
    def('filter', 2, 2, ([l, f], L) => list(l, 'filter()', L).filter(x => truthy(callFn(f, [x], L, 'the second value of filter()'))));
    def('copy', 1, 1, ([x]) => {
      const cp = v => Array.isArray(v) ? v.map(cp) : isThing(v) ? Object.keys(v).reduce((o, k) => { o[k] = cp(v[k]); return o; }, newThing()) : v;
      return cp(x);
    });

    if (host && host.natives) for (const k in host.natives) { const n = host.natives[k]; def(k, n[0], n[1], n[2]); }
    if (host && host.vars) for (const k in host.vars) global.vars.set(k, host.vars[k]);

    function missing(name, env) {
      const hints = {
        print: 'PhantomScript uses `say` to show things, like: say "Hi"', len: 'Use size(x) to get the size of something.', length: 'Use size(x) to get the size of something.',
        input: 'Use `ask` to read input, like: ask name', null: 'PhantomScript calls an empty value `nothing`.', undefined: 'PhantomScript calls an empty value `nothing`.',
        None: 'PhantomScript calls an empty value `nothing`.', nil: 'PhantomScript calls an empty value `nothing`.', True: 'Use `yes` or `true`.', False: 'Use `no` or `false`.'
      };
      if (hints[name]) return hints[name];
      const near = close(name, env.names());
      return '`' + name + '` doesn\'t exist yet. ' + (near ? 'Did you mean `' + near + '`?' : 'Make it first, like: set ' + name + ' to 0');
    }
    function setVar(name, v, env) {
      const e = env.find(name);
      (e && e !== root ? e : env).vars.set(name, v);
    }
    function listPos(l, i, line, forSet) {
      const what = typeof l === 'string' ? 'letter' : 'item';
      if (typeof i !== 'number' || !Number.isInteger(i)) fail('A position must be a whole number, like list[1].', line);
      if (i === 0) fail('Positions start at 1 in PhantomScript, so the first ' + what + ' is [1].', line);
      const k = i > 0 ? i - 1 : l.length + i;
      if (k < 0 || k > l.length - (forSet ? 0 : 1))
        fail('There are only ' + l.length + ' ' + what + (l.length === 1 ? '' : 's') + ', so there\'s no ' + what + ' ' + i + '.', line);
      return k;
    }
    const keyOf = (k, line) => {
      if (typeof k !== 'string' && typeof k !== 'number') fail('Use text in [ ] to get part of a thing, like player["hp"].', line);
      return String(k);
    };
    function assign(t, v, env) {
      if (t.t === 'var') return setVar(t.name, v, env);
      const o = ev(t.obj, env);
      if (t.t === 'get') {
        if (!isThing(o)) fail(label(t.obj) + ' is ' + aType(o) + ', not a thing, so it has no .' + t.key + '.', t.line);
        o[t.key] = v;
        return;
      }
      const i = ev(t.i, env);
      if (Array.isArray(o)) o[listPos(o, i, t.line, true)] = v;
      else if (isThing(o)) o[keyOf(i, t.line)] = v;
      else if (typeof o === 'string') fail('You can\'t change one letter of a text. Make a new text instead.', t.line);
      else fail(label(t.obj) + ' is ' + aType(o) + ', so you can\'t use [ ] on it.', t.line);
    }
    function plus(a, b, line) {
      if (typeof a === 'number' && typeof b === 'number') return a + b;
      if (typeof a === 'string' || typeof b === 'string') {
        if (a === null || b === null || a === undefined || b === undefined) fail('You\'re joining text with nothing. One of the values hasn\'t been given a value yet.', line);
        return fmt(a) + fmt(b);
      }
      if (Array.isArray(a) && Array.isArray(b)) return a.concat(b);
      if (Array.isArray(a)) fail('To put something in a list, use: add x to list', line);
      fail('You can\'t add ' + aType(a) + ' and ' + aType(b) + '.', line);
    }
    function binop(n, a, b) {
      const op = n.op;
      if (op === '+') return plus(a, b, n.line);
      if (op === '*' && typeof a === 'string' && typeof b === 'number') return a.repeat(Math.max(0, Math.floor(b)));
      if (op === '*' && typeof b === 'string' && typeof a === 'number') return b.repeat(Math.max(0, Math.floor(a)));
      [[a, n.l], [b, n.r]].forEach(([v, node]) => {
        if (typeof v === 'number') return;
        let tip = '';
        if (v === null || v === undefined) tip = ' Give it a value first.';
        else if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) tip = ' Turn it into a number with number(...).';
        fail('You can only use ' + op + ' with numbers, but ' + label(node) + ' is ' + aType(v) + '.' + tip, n.line);
      });
      switch (op) {
        case '-': return a - b;
        case '*': return a * b;
        case '/': if (b === 0) fail('You can\'t divide by zero.', n.line); return a / b;
        case '%': if (b === 0) fail('You can\'t use % with zero.', n.line); return a % b;
        case '^': return Math.pow(a, b);
      }
    }
    function compare(op, a, b, line) {
      if (op === 'eq') return same(a, b);
      if (op === 'ne') return !same(a, b);
      if (op === 'has') {
        if (Array.isArray(a)) return a.some(x => same(x, b));
        if (typeof a === 'string') return a.indexOf(fmt(b)) >= 0;
        if (isThing(a)) return fmt(b) in a;
        fail('`has` looks inside a list, text or thing, but this is ' + aType(a) + '.', line);
      }
      if (!((typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string'))) {
        const numText = v => typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v));
        fail('You can\'t compare ' + aType(a) + ' with ' + aType(b) + '.' + (numText(a) || numText(b) ? ' Turn the text into a number with number(...).' : ''), line);
      }
      switch (op) {
        case 'gt': return a > b;
        case 'lt': return a < b;
        case 'ge': return a >= b;
        case 'le': return a <= b;
      }
    }
    function callFn(f, args, line, lbl) {
      if (f instanceof Native) {
        if (args.length < f.min || args.length > f.max) {
          const need = f.min === f.max ? f.min + ' value' + (f.min === 1 ? '' : 's') : f.max >= 999 ? 'at least ' + f.min : f.min + ' to ' + f.max + ' values';
          fail('`' + f.name + '()` needs ' + need + ', but got ' + args.length + '.', line);
        }
        return f.fn(args, line);
      }
      if (!(f instanceof Fn)) fail(lbl + ' isn\'t a function, so you can\'t use ( ) after it.', line);
      if (args.length !== f.params.length)
        fail('`' + f.name + '` needs ' + f.params.length + ' value' + (f.params.length === 1 ? '' : 's') + ' in the ( ), but got ' + args.length + '.', line);
      depth++;
      try {
        if (depth > 250) fail('Too many functions calling each other. A function probably calls itself forever, so give it a case where it stops.', line);
        const e = new Env(f.env);
        f.params.forEach((p, i) => e.vars.set(p, args[i]));
        execBlock(f.body, e);
        return null;
      } catch (x) {
        if (x instanceof Ret) return x.v;
        throw x;
      } finally { depth--; }
    }
    function ev(n, env) {
      switch (n.t) {
        case 'lit': return n.v;
        case 'interp': return n.parts.map(p => typeof p === 'string' ? p : fmt(ev(p, env))).join('');
        case 'var': {
          const e = env.find(n.name);
          if (!e) fail(missing(n.name, env), n.line);
          return e.vars.get(n.name);
        }
        case 'list': return n.items.map(x => ev(x, env));
        case 'obj': {
          const o = newThing();
          n.pairs.forEach(([k, x]) => { o[k] = ev(x, env); });
          return o;
        }
        case 'get': {
          const o = ev(n.obj, env);
          if (isThing(o)) {
            if (!(n.key in o)) {
              const near = close(n.key, Object.keys(o));
              fail(label(n.obj) + ' has no `' + n.key + '`.' + (near ? ' Did you mean `' + near + '`?' : ''), n.line);
            }
            return o[n.key];
          }
          if (n.key === 'size' && (Array.isArray(o) || typeof o === 'string')) return o.length;
          fail(label(n.obj) + ' is ' + aType(o) + ', not a thing, so it has no .' + n.key + '.' + (o === null || o === undefined ? ' Give it a value first.' : ''), n.line);
        }
        case 'index': {
          const o = ev(n.obj, env), i = ev(n.i, env);
          if (Array.isArray(o) || typeof o === 'string') return o[listPos(o, i, n.line)];
          if (isThing(o)) {
            const k = keyOf(i, n.line);
            if (!(k in o)) fail(label(n.obj) + ' has no `' + k + '`.', n.line);
            return o[k];
          }
          fail(label(n.obj) + ' is ' + aType(o) + ', so you can\'t use [ ] on it.', n.line);
        }
        case 'neg': {
          const v = ev(n.e, env);
          if (typeof v !== 'number') fail('Only numbers can be made negative, but ' + label(n.e) + ' is ' + aType(v) + '.', n.line);
          return -v;
        }
        case 'not': return !truthy(ev(n.e, env));
        case 'and': return truthy(ev(n.l, env)) ? truthy(ev(n.r, env)) : false;
        case 'or': return truthy(ev(n.l, env)) ? true : truthy(ev(n.r, env));
        case 'bin': return binop(n, ev(n.l, env), ev(n.r, env));
        case 'cmp': return compare(n.op, ev(n.l, env), ev(n.r, env), n.line);
        case 'call': {
          const f = ev(n.fn, env);
          return callFn(f, n.args.map(a => ev(a, env)), n.line, label(n.fn));
        }
      }
      fail('Something went wrong reading this line.', n.line);
    }
    function loopBody(body, env) {
      try { execBlock(body, env); }
      catch (e) {
        if (e === BREAK) return true;
        if (e === CONTINUE) return false;
        throw e;
      }
      return false;
    }
    function execBlock(body, env) {
      for (const s of body) if (s.t === 'make') env.vars.set(s.name, new Fn(s.name, s.params, s.body, env));
      for (const s of body) exec(s, env);
    }
    function exec(s, env) {
      tick(s.line);
      switch (s.t) {
        case 'say': write(s.args.map(a => fmt(ev(a, env))).join(' '), s.line); return;
        case 'set': assign(s.target, ev(s.value, env), env); return;
        case 'change': {
          const cur = ev(s.target, env), v = ev(s.value, env), L = s.line;
          if (s.op === 'add' && Array.isArray(cur)) { cur.push(v); return; }
          if (cur === null || cur === undefined) fail(label(s.target) + ' is nothing, so you can\'t ' + s.op + ' it yet. Give it a value first, like: set ' + (s.target.name || 'x') + ' to 0', L);
          let nv;
          if (s.op === 'add') nv = plus(cur, v, L);
          else {
            const word = s.op === 'take' ? 'take away' : s.op;
            if (typeof cur !== 'number') fail('You can only ' + word + ' with numbers, but ' + label(s.target) + ' is ' + aType(cur) + '.', L);
            if (typeof v !== 'number') fail('You can only ' + word + ' with numbers, but the value is ' + aType(v) + '.', L);
            if (s.op === 'divide' && v === 0) fail('You can\'t divide by zero.', L);
            nv = s.op === 'take' ? cur - v : s.op === 'multiply' ? cur * v : cur / v;
          }
          assign(s.target, nv, env);
          return;
        }
        case 'remove': {
          const c = ev(s.target, env), v = ev(s.value, env);
          if (Array.isArray(c)) {
            const i = c.findIndex(x => same(x, v));
            if (i < 0) fail(fmt(v, true) + ' isn\'t in ' + label(s.target) + ', so it can\'t be removed.', s.line);
            c.splice(i, 1);
          } else if (isThing(c)) {
            const k = keyOf(v, s.line);
            if (!(k in c)) fail(label(s.target) + ' has no `' + k + '` to remove.', s.line);
            delete c[k];
          } else fail('You can only remove things from a list or a thing, but ' + label(s.target) + ' is ' + aType(c) + '.', s.line);
          return;
        }
        case 'ask': {
          if (s.prompt) write(fmt(ev(s.prompt, env)), s.line);
          if (!input.length) fail('There\'s no more input to read. Add another line to the Input box.', s.line);
          const a = input.shift(), tr = a.trim();
          assign(s.target, tr !== '' && !isNaN(Number(tr)) ? Number(tr) : a, env);
          return;
        }
        case 'if': {
          for (const b of s.branches) if (truthy(ev(b.cond, env))) { execBlock(b.body, env); return; }
          if (s.other) execBlock(s.other, env);
          return;
        }
        case 'repeat': {
          if (s.kind === 'times') {
            const n = ev(s.e, env);
            if (typeof n !== 'number') fail('repeat needs a number of times, like: repeat 5 times. This is ' + aType(n) + '.', s.line);
            for (let i = 0; i < Math.floor(n); i++) { tick(s.line); if (loopBody(s.body, env)) break; }
            return;
          }
          for (;;) {
            tick(s.line);
            if (s.kind === 'while' && !truthy(ev(s.e, env))) break;
            if (s.kind === 'until' && truthy(ev(s.e, env))) break;
            if (loopBody(s.body, env)) break;
          }
          return;
        }
        case 'each': {
          const c = ev(s.list, env);
          let items;
          if (Array.isArray(c)) items = c.slice();
          else if (typeof c === 'string') items = Array.from(c);
          else if (isThing(c)) items = Object.keys(c);
          else fail('`for each` needs a list, text or thing, but this is ' + aType(c) + '.', s.line);
          for (const it of items) { tick(s.line); setVar(s.name, it, env); if (loopBody(s.body, env)) break; }
          return;
        }
        case 'count': {
          const a = ev(s.a, env), z = ev(s.z, env);
          if (typeof a !== 'number' || typeof z !== 'number') fail('count needs numbers, like: count i from 1 to 10', s.line);
          const st = s.step ? ev(s.step, env) : (a <= z ? 1 : -1);
          if (typeof st !== 'number' || st === 0) fail('The `by` step must be a number that isn\'t 0.', s.line);
          for (let i = a; st > 0 ? i <= z : i >= z; i += st) { tick(s.line); setVar(s.name, i, env); if (loopBody(s.body, env)) break; }
          return;
        }
        case 'stop': throw BREAK;
        case 'skip': throw CONTINUE;
        case 'make': return;
        case 'return': throw new Ret(s.value ? ev(s.value, env) : null);
        case 'error': throw new PSError(fmt(ev(s.value, env)), s.line);
        case 'try': {
          try { execBlock(s.body, env); }
          catch (e) {
            if (!(e instanceof PSError)) throw e;
            if (s.name) setVar(s.name, e.message, env);
            execBlock(s.handler, env);
          }
          return;
        }
        case 'expr': ev(s.e, env); return;
      }
    }

    const errText = e => e instanceof PSError || e instanceof TimeUp ? (e.line ? 'Line ' + e.line + ': ' : '') + e.message :
      e instanceof RangeError ? 'Too many functions calling each other. A function probably calls itself forever.' : 'Error: ' + (e && e.message || e);
    let err = '';
    try {
      const prog = new Parser(lex(String(code || ''))).program();
      execBlock(prog, global);
    } catch (e) { err = errText(e); }
    const fnOf = name => { const f = global.vars.get(name); return f instanceof Fn ? f : null; };
    return {
      out, err,
      has: name => !!fnOf(name),
      arity: name => fnOf(name) ? fnOf(name).params.length : -1,
      set: (name, v) => { global.vars.set(name, v); },
      // Runs one of the program's functions (like frame or tap). Gives back '' or the error text.
      call(name, args) {
        const f = fnOf(name);
        if (!f) return '';
        steps = 0; depth = 0; t0 = Date.now();
        try { callFn(f, (args || []).slice(0, f.params.length), 0, '`' + name + '`'); return ''; }
        catch (e) { return errText(e); }
      }
    };
  }

  G.PhantomScript = { run: run, error: (msg, line) => new PSError(msg, line), fmt: v => fmt(v) };
})();
