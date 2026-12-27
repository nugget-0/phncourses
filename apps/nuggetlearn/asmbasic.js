/* Learning versions of Assembly and BASIC for the lessons.
   - Assembly: x86 (NASM / Intel syntax, 32-bit) on a simulated CPU with registers, flags, memory and a stack.
     Supports the SASM "io.inc" helpers (PRINT_DEC, PRINT_STRING, NEWLINE, GET_DEC ...) and Linux int 0x80 write/read/exit.
   - BASIC: a QBasic-style BASIC: PRINT, INPUT, IF/ELSEIF/ELSE/END IF, FOR/NEXT, WHILE/WEND, DO/LOOP, SELECT CASE,
     GOTO/GOSUB, DIM arrays, SUB/FUNCTION and the classic string and maths functions.
   ASM.run(code, stdin) / Basic.run(code, stdin) -> { out, err } */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var TIME = 6000;

  /* ======================= Assembly ======================= */
  function AErr(msg, line) { this.message = msg; this.line = line; }
  var REG32 = { eax: 0, ecx: 1, edx: 2, ebx: 3, esp: 4, ebp: 5, esi: 6, edi: 7 };
  var REGMAP = {};
  Object.keys(REG32).forEach(function (r) { REGMAP[r] = { i: REG32[r], size: 4, sh: 0 }; REGMAP['r' + r.slice(1)] = { i: REG32[r], size: 4, sh: 0 }; });
  [['ax', 'eax'], ['bx', 'ebx'], ['cx', 'ecx'], ['dx', 'edx'], ['si', 'esi'], ['di', 'edi'], ['sp', 'esp'], ['bp', 'ebp']].forEach(function (p) { REGMAP[p[0]] = { i: REG32[p[1]], size: 2, sh: 0 }; });
  [['al', 'eax', 0], ['ah', 'eax', 8], ['bl', 'ebx', 0], ['bh', 'ebx', 8], ['cl', 'ecx', 0], ['ch', 'ecx', 8], ['dl', 'edx', 0], ['dh', 'edx', 8]].forEach(function (p) { REGMAP[p[0]] = { i: REG32[p[1]], size: 1, sh: p[2] }; });
  var SIZES = { byte: 1, word: 2, dword: 4, qword: 4 };
  var DATA_BASE = 0x1000, MEM = 0x100000;

  function splitOperands(s) {
    var out = [], cur = '', q = null, depth = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) { cur += c; if (c === q) q = null; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
      if (c === '[') depth++; if (c === ']') depth--;
      if (c === ',' && !depth) { out.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function stripComment(line) {
    var q = null;
    for (var i = 0; i < line.length; i++) { var c = line[i]; if (q) { if (c === q) q = null; continue; } if (c === '"' || c === "'" || c === '`') q = c; else if (c === ';') return line.slice(0, i); }
    return line;
  }
  function parseNum(t) {
    t = t.trim();
    var m;
    if (/^[+-]?\d+$/.test(t)) return parseInt(t, 10);
    if ((m = /^([+-]?)0x([0-9a-f]+)$/i.exec(t))) return (m[1] === '-' ? -1 : 1) * parseInt(m[2], 16);
    if ((m = /^([+-]?)([0-9][0-9a-f]*)h$/i.exec(t))) return (m[1] === '-' ? -1 : 1) * parseInt(m[2], 16);
    if ((m = /^([+-]?)0b([01]+)$/i.exec(t))) return (m[1] === '-' ? -1 : 1) * parseInt(m[2], 2);
    if ((m = /^([01]+)b$/i.exec(t))) return parseInt(m[1], 2);
    if ((m = /^'(.)'$|^"(.)"$|^`(.)`$/.exec(t))) return (m[1] || m[2] || m[3]).charCodeAt(0);
    return null;
  }
  function Asm(code, stdin) {
    this.mem = new Uint8Array(MEM);
    this.reg = new Int32Array(8);
    this.reg[4] = MEM - 16;
    this.flags = { zf: 0, sf: 0, cf: 0, of: 0 };
    this.out = '';
    this.inBuf = stdin || '';
    this.inPos = 0;
    this.labels = Object.create(null);
    this.consts = Object.create(null);
    this.prog = [];
    this.assemble(code);
  }
  var AP = Asm.prototype;
  AP.assemble = function (code) {
    var lines = code.split('\n'), dataPtr = DATA_BASE, self = this, pendingData = [];
    var lastGlobal = '';
    var fullName = function (l) { return l[0] === '.' ? lastGlobal + l : l; };
    lines.forEach(function (raw, idx) {
      var line = idx + 1, s = stripComment(raw).trim();
      if (!s) return;
      if (/^%include\b|^global\b|^extern\b|^bits\b|^default\b|^section\b|^segment\b|^cpu\b|^org\b/i.test(s)) return;
      var m;
      // label (with colon)
      while ((m = /^([A-Za-z_.$?@][\w.$?@]*):\s*/.exec(s))) {
        var ln = m[1];
        if (ln[0] !== '.') lastGlobal = ln;
        self.defineLabel(fullName(ln), { code: self.prog.length, data: dataPtr }, line);
        s = s.slice(m[0].length);
      }
      if (!s) return;
      var parts = /^([A-Za-z_.$?@][\w.$?@]*)(?:\s+(.*))?$/.exec(s);
      if (!parts) throw new AErr('I don\'t understand this line', line);
      var w1 = parts[1], rest = parts[2] || '';
      // label without colon followed by data directive
      var dm = /^(db|dw|dd|dq|resb|resw|resd|resq|equ|times)\b\s*(.*)$/i.exec(rest);
      var name = null, dir = null, args = '';
      if (dm && !/^(db|dw|dd|dq|resb|resw|resd|resq|times)$/i.test(w1)) { name = w1; dir = dm[1].toLowerCase(); args = dm[2]; }
      else if (/^(db|dw|dd|dq|resb|resw|resd|resq|times)$/i.test(w1)) { dir = w1.toLowerCase(); args = rest; }
      if (dir) {
        if (name && name[0] !== '.') lastGlobal = name;
        if (dir === 'equ') { self.consts[fullName(name)] = self.evalExpr(args, line, dataPtr); return; }
        if (name) self.defineLabel(fullName(name), { code: self.prog.length, data: dataPtr }, line);
        var times = 1;
        if (dir === 'times') { var tm = /^(\S+)\s+(db|dw|dd|dq)\s+(.*)$/i.exec(args); if (!tm) throw new AErr('times needs: times N db value', line); times = self.evalExpr(tm[1], line, dataPtr); dir = tm[2].toLowerCase(); args = tm[3]; }
        var unit = { db: 1, dw: 2, dd: 4, dq: 8, resb: 1, resw: 2, resd: 4, resq: 8 }[dir];
        if (dir.slice(0, 3) === 'res') { dataPtr += unit * self.evalExpr(args, line, dataPtr); return; }
        for (var t = 0; t < times; t++) {
          splitOperands(args).forEach(function (a) {
            var sm = /^(["'`])([\s\S]*)\1$/.exec(a);
            if (sm && (sm[2].length !== 1 || unit === 1)) {
              var str = sm[1] === '`' ? sm[2].replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\0/g, '\0') : sm[2];
              var bytes = new TextEncoder().encode(str);
              for (var b = 0; b < bytes.length; b++) self.mem[dataPtr++] = bytes[b];
              while (unit > 1 && (dataPtr - DATA_BASE) % unit) self.mem[dataPtr++] = 0;
              return;
            }
            pendingData.push({ addr: dataPtr, size: unit, expr: a, line: line, here: dataPtr });
            dataPtr += unit;
          });
        }
        return;
      }
      var op = w1.toLowerCase();
      if (op === 'rep' || op === 'lock') { var r2 = /^(\S+)\s*(.*)$/.exec(rest); op = r2[1].toLowerCase(); rest = r2[2]; }
      self.prog.push({ op: op, args: splitOperands(rest), line: line, src: raw.trim() });
    });
    this.dataEnd = dataPtr;
    pendingData.forEach(function (d) { self.store(d.addr, d.size, self.evalExpr(d.expr, d.line, d.here)); });
    // resolve local labels in operands
    var lg = '';
    this.prog.forEach(function (ins, i) {
      for (var k in self.labels) if (self.labels[k].code === i && k.indexOf('.') < 0) lg = k;
      ins.args = ins.args.map(function (a) { return a.replace(/(^|[^\w.$])(\.[A-Za-z_][\w]*)/g, function (m0, pre, l) { return pre + lg + l; }); });
    });
  };
  AP.defineLabel = function (name, v, line) {
    if (this.labels[name]) throw new AErr('label "' + name + '" is defined twice', line);
    this.labels[name] = v;
  };
  AP.labelAddr = function (name) { var l = this.labels[name]; if (!l) return null; return l.isCode ? l.code : l.data; };
  AP.evalExpr = function (e, line, here) {
    var self = this;
    var toks = e.replace(/\s+/g, ' ').match(/0x[0-9a-f]+|[0-9][0-9a-f]*h\b|\d+|'.'|"."|`.`|[A-Za-z_.$?@][\w.$?@]*|\$\$|\$|[-+*\/()%]/gi);
    if (!toks) throw new AErr('expected a number', line);
    var p = 0;
    function prim() {
      var t = toks[p++];
      if (t === '(') { var v = add(); p++; return v; }
      if (t === '-') return -prim();
      if (t === '+') return prim();
      if (t === '$') return here;
      var n = parseNum(t);
      if (n !== null) return n;
      if (t in self.consts) return self.consts[t];
      if (self.labels[t]) return self.labels[t].data;
      throw new AErr('unknown name "' + t + '"', line);
    }
    function mul() { var v = prim(); while (toks[p] === '*' || toks[p] === '/' || toks[p] === '%') { var o = toks[p++], r = prim(); v = o === '*' ? v * r : o === '/' ? Math.trunc(v / r) : v % r; } return v; }
    function add() { var v = mul(); while (toks[p] === '+' || toks[p] === '-') { var o = toks[p++], r = mul(); v = o === '+' ? v + r : v - r; } return v; }
    var r = add();
    if (p < toks.length) throw new AErr('I don\'t understand "' + e + '"', line);
    return r;
  };
  AP.load = function (addr, size) {
    if (addr < 0 || addr + size > MEM) throw new AErr('Segmentation fault: tried to read memory address ' + addr + ' which doesn\'t exist', this.line);
    var m = this.mem;
    if (size === 1) return m[addr];
    if (size === 2) return m[addr] | (m[addr + 1] << 8);
    return (m[addr] | (m[addr + 1] << 8) | (m[addr + 2] << 16) | (m[addr + 3] << 24)) | 0;
  };
  AP.store = function (addr, size, v) {
    if (addr < 0 || addr + size > MEM) throw new AErr('Segmentation fault: tried to write memory address ' + addr + ' which doesn\'t exist', this.line);
    var m = this.mem;
    m[addr] = v & 255;
    if (size >= 2) m[addr + 1] = (v >> 8) & 255;
    if (size >= 4) { m[addr + 2] = (v >> 16) & 255; m[addr + 3] = (v >> 24) & 255; }
  };
  AP.getReg = function (r) { var v = this.reg[r.i]; if (r.size === 4) return v; if (r.size === 2) return v & 0xffff; return (v >> r.sh) & 255; };
  AP.setReg = function (r, val) {
    if (r.size === 4) { this.reg[r.i] = val | 0; return; }
    if (r.size === 2) { this.reg[r.i] = (this.reg[r.i] & ~0xffff) | (val & 0xffff); return; }
    this.reg[r.i] = (this.reg[r.i] & ~(255 << r.sh)) | ((val & 255) << r.sh);
  };
  // operand descriptor: { kind: 'reg'|'mem'|'imm', ... }
  AP.operand = function (s, sizeHint) {
    var o = s.trim(), size = null, m;
    if ((m = /^(byte|word|dword|qword)\s+(?:ptr\s+)?(.*)$/i.exec(o))) { size = SIZES[m[1].toLowerCase()]; o = m[2].trim(); }
    var low = o.toLowerCase();
    if (REGMAP[low]) return { kind: 'reg', r: REGMAP[low], size: REGMAP[low].size };
    if ((m = /^\[(.*)\]$/.exec(o))) return { kind: 'mem', addr: this.memAddr(m[1]), size: size || sizeHint || null };
    var v = this.immValue(o);
    return { kind: 'imm', v: v, size: size };
  };
  AP.immValue = function (o) {
    var n = parseNum(o);
    if (n !== null) return n;
    if (/^(["'`]).*\1$/.test(o)) { var s = o.slice(1, -1), v = 0; for (var i = s.length - 1; i >= 0; i--) v = (v << 8) | s.charCodeAt(i); return v; }
    var self = this, t = o;
    return this.evalExprR(t);
  };
  AP.evalExprR = function (e) {
    // expression with registers allowed (for [ ] addresses)
    var self = this;
    var toks = e.match(/0x[0-9a-f]+|[0-9][0-9a-f]*h\b|\d+|'.'|[A-Za-z_.$?@][\w.$?@]*|[-+*()]/gi) || [];
    var p = 0;
    function prim() {
      var t = toks[p++];
      if (t === undefined) throw new AErr('a value is missing in "' + e + '"', self.line);
      if (t === '(') { var v = add(); p++; return v; }
      if (t === '-') return -prim();
      var low = t.toLowerCase();
      if (REGMAP[low]) return self.getReg(REGMAP[low]);
      var n = parseNum(t);
      if (n !== null) return n;
      if (t in self.consts) return self.consts[t];
      if (self.labels[t]) return self.labels[t].data;
      throw new AErr('unknown name "' + t + '" (is it a typo, or a missing label?)', self.line);
    }
    function mul() { var v = prim(); while (toks[p] === '*') { p++; v *= prim(); } return v; }
    function add() { var v = mul(); while (toks[p] === '+' || toks[p] === '-') { var o = toks[p++], r = mul(); v = o === '+' ? v + r : v - r; } return v; }
    return add() | 0;
  };
  AP.memAddr = function (e) { return this.evalExprR(e); };
  AP.read = function (op, size) {
    if (op.kind === 'reg') return op.r.size === 4 ? this.getReg(op.r) : this.getReg(op.r);
    if (op.kind === 'imm') return op.v | 0;
    return this.load(op.addr, op.size || size || 4);
  };
  AP.write = function (op, v, size) {
    if (op.kind === 'reg') return this.setReg(op.r, v);
    if (op.kind === 'imm') throw new AErr('can\'t write into a number. The first operand must be a register or [memory]', this.line);
    this.store(op.addr, op.size || size || 4, v);
  };
  AP.opSize = function (a, b) {
    var s = (a && a.kind !== 'imm' && (a.size || (a.kind === 'reg' ? a.r.size : null))) || (b && b.kind !== 'imm' && (b.size || (b.kind === 'reg' ? b.r.size : null))) || (a && a.size) || 4;
    return s;
  };
  function signed(v, size) { if (size === 1) return (v << 24) >> 24; if (size === 2) return (v << 16) >> 16; return v | 0; }
  function unsigned(v, size) { if (size === 1) return v & 255; if (size === 2) return v & 0xffff; return v >>> 0; }
  AP.setZS = function (r, size) { this.flags.zf = unsigned(r, size) === 0 ? 1 : 0; this.flags.sf = signed(r, size) < 0 ? 1 : 0; };
  AP.arith = function (kind, a, b, size) {
    var ua = unsigned(a, size), ub = unsigned(b, size), max = size === 4 ? 4294967296 : size === 2 ? 65536 : 256, r;
    if (kind === 'add') { r = ua + ub; this.flags.cf = r >= max ? 1 : 0; var sr = signed(a, size) + signed(b, size); this.flags.of = sr !== signed(r, size) ? 1 : 0; }
    else { r = ua - ub; this.flags.cf = ua < ub ? 1 : 0; var sr2 = signed(a, size) - signed(b, size); this.flags.of = sr2 !== signed(r, size) ? 1 : 0; }
    this.setZS(r, size);
    return signed(r, size);
  };
  AP.cond = function (cc) {
    var f = this.flags;
    switch (cc) {
      case 'e': case 'z': return f.zf; case 'ne': case 'nz': return !f.zf;
      case 'g': case 'nle': return !f.zf && f.sf === f.of; case 'ge': case 'nl': return f.sf === f.of;
      case 'l': case 'nge': return f.sf !== f.of; case 'le': case 'ng': return f.zf || f.sf !== f.of;
      case 'a': case 'nbe': return !f.cf && !f.zf; case 'ae': case 'nb': case 'nc': return !f.cf;
      case 'b': case 'nae': case 'c': return f.cf; case 'be': case 'na': return f.cf || f.zf;
      case 's': return f.sf; case 'ns': return !f.sf; case 'o': return f.of; case 'no': return !f.of;
    }
    return null;
  };
  AP.target = function (s) {
    var t = s.trim().replace(/^(short|near)\s+/i, '');
    var l = this.labels[t];
    if (l) return l.code;
    var low = t.toLowerCase();
    if (REGMAP[low]) return this.getReg(REGMAP[low]);
    throw new AErr('unknown label "' + t + '"', this.line);
  };
  AP.push = function (v) { this.reg[4] -= 4; this.store(this.reg[4] >>> 0, 4, v); };
  AP.pop = function () { var v = this.load(this.reg[4] >>> 0, 4); this.reg[4] += 4; return v; };
  AP.readToken = function () {
    while (this.inPos < this.inBuf.length && /\s/.test(this.inBuf[this.inPos])) this.inPos++;
    var st = this.inPos;
    while (this.inPos < this.inBuf.length && !/\s/.test(this.inBuf[this.inPos])) this.inPos++;
    return this.inBuf.slice(st, this.inPos);
  };
  AP.cstring = function (addr) {
    var bytes = [];
    while (addr < MEM && this.mem[addr] !== 0 && bytes.length < 100000) bytes.push(this.mem[addr++]);
    return new TextDecoder().decode(new Uint8Array(bytes));
  };
  AP.run = function () {
    var entry = this.labels.main ? this.labels.main.code : this.labels._start ? this.labels._start.code : this.labels.start ? this.labels.start.code : 0;
    var pc = entry, steps = 0, t0 = Date.now(), callDepth = 0, self = this;
    this.push(-1); // return address for main's ret
    while (pc >= 0 && pc < this.prog.length) {
      if (++steps % 50000 === 0 && Date.now() - t0 > TIME) throw new AErr('Time limit: your program ran for too long. A loop probably never ends (check the jump and the counter).', this.line);
      var ins = this.prog[pc], a = ins.args, op = ins.op;
      this.line = ins.line;
      var next = pc + 1;
      var need = function (n) { if (a.length !== n) throw new AErr(op + ' needs ' + n + ' operand' + (n === 1 ? '' : 's') + ' (it got ' + a.length + ')', ins.line); };
      var A, B, size, v;
      var jm = /^j(n?[a-z]{1,3})$/.exec(op);
      if (jm && op !== 'jmp' && op !== 'jecxz' && op !== 'jcxz') {
        var c = this.cond(jm[1]);
        if (c === null) throw new AErr('unknown instruction "' + op + '"', ins.line);
        need(1); if (c) next = this.target(a[0]); pc = next; continue;
      }
      var cm = /^cmov(n?[a-z]{1,3})$/.exec(op);
      if (cm) { need(2); if (this.cond(cm[1])) { A = this.operand(a[0]); B = this.operand(a[1]); this.write(A, this.read(B, 4)); } pc = next; continue; }
      var sm = /^set(n?[a-z]{1,3})$/.exec(op);
      if (sm && this.cond(sm[1]) !== null) { need(1); A = this.operand(a[0], 1); this.write(A, this.cond(sm[1]) ? 1 : 0, 1); pc = next; continue; }
      switch (op) {
        case 'mov': need(2); A = this.operand(a[0]); B = this.operand(a[1]); size = this.opSize(A, B); if (A.kind === 'mem' && B.kind === 'mem') throw new AErr('mov can\'t copy memory to memory directly. Use a register in between.', ins.line); if (A.kind === 'mem' && B.kind === 'imm' && !A.size) throw new AErr('the size is unknown: write mov dword [' + a[0].replace(/^\[|\]$/g, '') + '], ' + a[1], ins.line); this.write(A, this.read(B, size), size); break;
        case 'movzx': case 'movsx': need(2); A = this.operand(a[0]); B = this.operand(a[1], 1); v = this.read(B, B.size || 1); var bs = B.size || (B.kind === 'reg' ? B.r.size : 1); this.write(A, op === 'movsx' ? signed(v, bs) : unsigned(v, bs)); break;
        case 'lea': need(2); A = this.operand(a[0]); var lm = /\[(.*)\]/.exec(a[1]); this.write(A, this.memAddr(lm ? lm[1] : a[1])); break;
        case 'xchg': need(2); A = this.operand(a[0]); B = this.operand(a[1]); v = this.read(A); this.write(A, this.read(B)); this.write(B, v); break;
        case 'add': case 'sub': case 'cmp': case 'adc': case 'sbb': {
          need(2); A = this.operand(a[0]); B = this.operand(a[1]); size = this.opSize(A, B);
          var x = this.read(A, size), y = this.read(B, size);
          if (op === 'adc') y += this.flags.cf; if (op === 'sbb') y += this.flags.cf;
          v = this.arith(op === 'add' || op === 'adc' ? 'add' : 'sub', x, y, size);
          if (op !== 'cmp') this.write(A, v, size);
          break;
        }
        case 'inc': case 'dec': { need(1); A = this.operand(a[0]); size = this.opSize(A); var cf = this.flags.cf; v = this.arith(op === 'inc' ? 'add' : 'sub', this.read(A, size), 1, size); this.flags.cf = cf; this.write(A, v, size); break; }
        case 'neg': need(1); A = this.operand(a[0]); size = this.opSize(A); v = this.arith('sub', 0, this.read(A, size), size); this.write(A, v, size); break;
        case 'and': case 'or': case 'xor': case 'test': {
          need(2); A = this.operand(a[0]); B = this.operand(a[1]); size = this.opSize(A, B);
          var p1 = this.read(A, size), p2 = this.read(B, size);
          v = op === 'and' || op === 'test' ? p1 & p2 : op === 'or' ? p1 | p2 : p1 ^ p2;
          this.flags.cf = 0; this.flags.of = 0; this.setZS(v, size);
          if (op !== 'test') this.write(A, v, size);
          break;
        }
        case 'not': need(1); A = this.operand(a[0]); size = this.opSize(A); this.write(A, ~this.read(A, size), size); break;
        case 'shl': case 'sal': case 'shr': case 'sar': case 'rol': case 'ror': {
          A = this.operand(a[0]); size = this.opSize(A);
          var cnt = a.length > 1 ? this.read(this.operand(a[1]), 1) & 31 : 1;
          var x2 = this.read(A, size), bits = size * 8;
          if (op === 'shl' || op === 'sal') { v = x2 << cnt; this.flags.cf = cnt ? (unsigned(x2, size) >>> (bits - cnt)) & 1 : this.flags.cf; }
          else if (op === 'shr') { v = unsigned(x2, size) >>> cnt; this.flags.cf = cnt ? (unsigned(x2, size) >>> (cnt - 1)) & 1 : this.flags.cf; }
          else if (op === 'sar') { v = signed(x2, size) >> cnt; this.flags.cf = cnt ? (signed(x2, size) >> (cnt - 1)) & 1 : this.flags.cf; }
          else { var ux = unsigned(x2, size); cnt %= bits; v = op === 'rol' ? (ux << cnt) | (ux >>> (bits - cnt)) : (ux >>> cnt) | (ux << (bits - cnt)); }
          this.setZS(v, size); this.write(A, v, size);
          break;
        }
        case 'imul': {
          if (a.length === 1) { B = this.operand(a[0]); var r1 = BigInt(this.reg[0]) * BigInt(this.read(B, 4)); this.reg[0] = Number(BigInt.asIntN(32, r1)); this.reg[2] = Number(BigInt.asIntN(32, r1 >> 32n)); break; }
          A = this.operand(a[0]); B = this.operand(a[1]);
          var f1 = a.length === 3 ? this.read(B) : this.read(A), f2 = a.length === 3 ? this.read(this.operand(a[2])) : this.read(B);
          var full = BigInt(f1) * BigInt(f2), lo = Number(BigInt.asIntN(32, full));
          this.flags.of = this.flags.cf = BigInt(lo) !== full ? 1 : 0;
          this.write(A, lo); this.setZS(lo, 4);
          break;
        }
        case 'mul': { need(1); B = this.operand(a[0]); size = this.opSize(B); var r2 = BigInt(unsigned(this.reg[0], 4)) * BigInt(unsigned(this.read(B, size), size)); this.reg[0] = Number(BigInt.asIntN(32, r2)); this.reg[2] = Number(BigInt.asIntN(32, r2 >> 32n)); this.flags.cf = this.flags.of = this.reg[2] ? 1 : 0; break; }
        case 'div': case 'idiv': {
          need(1); B = this.operand(a[0]); size = this.opSize(B);
          var d = this.read(B, size);
          if (d === 0) throw new AErr('Division by zero! The program crashed (in real life: "Floating point exception").', ins.line);
          if (op === 'idiv') {
            var num = (BigInt(this.reg[2]) << 32n) | BigInt(unsigned(this.reg[0], 4)), q = num / BigInt(signed(d, size)), rr = num % BigInt(signed(d, size));
            if (q > 2147483647n || q < -2147483648n) throw new AErr('Division overflow: the answer doesn\'t fit in eax. Did you forget cdq (or xor edx, edx) before idiv?', ins.line);
            this.reg[0] = Number(q); this.reg[2] = Number(rr);
          } else {
            var unum = (BigInt(unsigned(this.reg[2], 4)) << 32n) | BigInt(unsigned(this.reg[0], 4)), ud = BigInt(unsigned(d, size));
            var uq = unum / ud;
            if (uq > 4294967295n) throw new AErr('Division overflow: the answer doesn\'t fit in eax. Did you forget xor edx, edx before div?', ins.line);
            this.reg[0] = Number(BigInt.asIntN(32, uq)); this.reg[2] = Number(BigInt.asIntN(32, unum % ud));
          }
          break;
        }
        case 'cdq': case 'cltd': this.reg[2] = this.reg[0] < 0 ? -1 : 0; break;
        case 'cbw': this.setReg(REGMAP.ax, signed(this.getReg(REGMAP.al), 1)); break;
        case 'cwde': this.reg[0] = signed(this.reg[0] & 0xffff, 2); break;
        case 'push': need(1); this.push(this.read(this.operand(a[0]), 4)); break;
        case 'pop': need(1); this.write(this.operand(a[0]), this.pop(), 4); break;
        case 'pushad': case 'pusha': for (var pr = 0; pr < 8; pr++) this.push(this.reg[pr]); break;
        case 'popad': case 'popa': for (var pq = 7; pq >= 0; pq--) { var pv = this.pop(); if (pq !== 4) this.reg[pq] = pv; } break;
        case 'jmp': need(1); next = this.target(a[0]); break;
        case 'jecxz': case 'jcxz': need(1); if (this.reg[1] === 0) next = this.target(a[0]); break;
        case 'loop': need(1); this.reg[1]--; if (this.reg[1] !== 0) next = this.target(a[0]); break;
        case 'call': need(1); if (++callDepth > 10000) throw new AErr('Stack overflow: too many calls (a function probably calls itself forever)', ins.line); this.push(next); next = this.target(a[0]); break;
        case 'ret': { var ra = this.pop(); callDepth--; if (a.length) this.reg[4] += this.immValue(a[0]); if (ra === -1) return; next = ra; break; }
        case 'leave': this.reg[4] = this.reg[5]; this.reg[5] = this.pop(); break;
        case 'enter': this.push(this.reg[5]); this.reg[5] = this.reg[4]; this.reg[4] -= this.immValue(a[0]); break;
        case 'nop': break;
        case 'hlt': return;
        case 'clc': this.flags.cf = 0; break; case 'stc': this.flags.cf = 1; break;
        case 'int': { var n = this.immValue(a[0]); if (n !== 0x80) throw new AErr('only int 0x80 (Linux system calls) works here', ins.line); if (this.syscall32()) return; break; }
        case 'syscall': if (this.syscall64()) return; break;
        // SASM io.inc helpers
        case 'print_dec': case 'print_udec': case 'print_hex': {
          if (a.length !== 2) throw new AErr(op.toUpperCase() + ' needs a size and a value, like ' + op.toUpperCase() + ' 4, eax', ins.line);
          var sz = this.immValue(a[0]); B = this.operand(a[1], sz); v = this.read(B, sz);
          if (sz > 4) sz = 4;
          this.out += op === 'print_dec' ? String(signed(v, sz)) : op === 'print_udec' ? String(unsigned(v, sz)) : unsigned(v, sz).toString(16).toUpperCase();
          break;
        }
        case 'print_char': need(1); B = this.operand(a[0], 1); this.out += String.fromCharCode(this.read(B, 1) & 255); break;
        case 'print_string': {
          need(1);
          var sa = a[0].trim();
          if (/^(["'`]).*\1$/.test(sa)) this.out += sa.slice(1, -1).replace(/\\n/g, '\n');
          else { var addrS = this.labels[sa] ? this.labels[sa].data : (/^\[.*\]$/.test(sa) ? this.memAddr(sa.slice(1, -1)) : this.read(this.operand(sa), 4)); this.out += this.cstring(addrS >>> 0); }
          break;
        }
        case 'newline': this.out += '\n'; break;
        case 'get_dec': case 'get_udec': case 'get_hex': {
          if (a.length !== 2) throw new AErr(op.toUpperCase() + ' needs a size and a place, like ' + op.toUpperCase() + ' 4, eax', ins.line);
          var gs = this.immValue(a[0]), tok = this.readToken();
          var val = op === 'get_hex' ? parseInt(tok, 16) : parseInt(tok, 10);
          if (isNaN(val)) val = 0;
          this.write(this.operand(a[1], gs), val, gs);
          break;
        }
        case 'get_char': { need(1); var ch = this.inPos < this.inBuf.length ? this.inBuf.charCodeAt(this.inPos++) : 0; this.write(this.operand(a[0], 1), ch, 1); break; }
        case 'get_string': {
          var dst = this.labels[a[0].trim()] ? this.labels[a[0].trim()].data : this.read(this.operand(a[0]), 4), maxN = this.immValue(a[1]);
          var nl = this.inBuf.indexOf('\n', this.inPos); if (nl < 0) nl = this.inBuf.length;
          var str = this.inBuf.slice(this.inPos, Math.min(nl, this.inPos + maxN - 1)); this.inPos = nl + 1;
          var by = new TextEncoder().encode(str); for (var bi = 0; bi < by.length; bi++) this.mem[dst + bi] = by[bi]; this.mem[dst + by.length] = 0;
          break;
        }
        default: throw new AErr('unknown instruction "' + op + '"', ins.line);
      }
      pc = next;
    }
  };
  AP.syscall32 = function () {
    var n = this.reg[0];
    if (n === 1) return true; // exit
    if (n === 4) { // write(fd, buf, len)
      var buf = this.reg[1] >>> 0, len = this.reg[2] >>> 0;
      if (len > 1000000) throw new AErr('write: the length in edx is too big (' + len + ')', this.line);
      this.out += new TextDecoder().decode(this.mem.slice(buf, buf + len));
      this.reg[0] = len; return false;
    }
    if (n === 3) { // read(fd, buf, len)
      var b = this.reg[1] >>> 0, l = this.reg[2] >>> 0, nl = this.inBuf.indexOf('\n', this.inPos);
      var end = nl < 0 ? this.inBuf.length : nl + 1, chunk = new TextEncoder().encode(this.inBuf.slice(this.inPos, end)).slice(0, l);
      this.mem.set(chunk, b); this.inPos = end; this.reg[0] = chunk.length; return false;
    }
    throw new AErr('system call ' + n + ' isn\'t supported here (1 = exit, 3 = read, 4 = write work)', this.line);
  };
  AP.syscall64 = function () {
    var n = this.reg[0];
    if (n === 60 || n === 231) return true;
    if (n === 1) { var buf = this.reg[6] >>> 0, len = this.reg[2] >>> 0; this.out += new TextDecoder().decode(this.mem.slice(buf, buf + len)); this.reg[0] = len; return false; }
    if (n === 0) { var b = this.reg[6] >>> 0, l = this.reg[2] >>> 0, nl = this.inBuf.indexOf('\n', this.inPos); var end = nl < 0 ? this.inBuf.length : nl + 1, chunk = new TextEncoder().encode(this.inBuf.slice(this.inPos, end)).slice(0, l); this.mem.set(chunk, b); this.inPos = end; this.reg[0] = chunk.length; return false; }
    throw new AErr('syscall ' + n + ' isn\'t supported here (rax = 1 write, 0 read, 60 exit)', this.line);
  };
  function asmRun(code, stdin) {
    var A;
    try { A = new Asm(code, stdin); A.run(); return { out: A.out, err: '' }; }
    catch (e) {
      var out = A ? A.out : '';
      if (e instanceof AErr) return { out: out, err: (/^Time limit/.test(e.message) ? '' : 'Line ' + e.line + ': ') + e.message };
      return { out: out, err: 'Error: ' + (e && e.message || e) };
    }
  }
  G.ASM = { run: asmRun };

  /* ======================= BASIC ======================= */
  function BErr(msg, line) { this.message = msg; this.line = line; }
  function BEnd() {}
  var BKW = 'PRINT LET INPUT LINE IF THEN ELSE ELSEIF END FOR TO STEP NEXT WHILE WEND DO LOOP UNTIL GOTO GOSUB RETURN DIM REM SELECT CASE IS SUB FUNCTION CALL EXIT AND OR NOT XOR MOD STOP CLS RANDOMIZE AS SHARED CONST SWAP SLEEP BEEP COLOR LOCATE SYSTEM DATA READ RESTORE'.split(' ');
  var BKWS = {}; BKW.forEach(function (k) { BKWS[k] = 1; });
  function bLex(line, ln) {
    var toks = [], i = 0, n = line.length;
    while (i < n) {
      var c = line[i];
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === "'") break;
      if (c === '"') { var e = line.indexOf('"', i + 1); if (e < 0) e = n; toks.push({ k: 's', v: line.slice(i + 1, e) }); i = e + 1; continue; }
      var m = /^(\d+\.?\d*([eEdD][+-]?\d+)?|\.\d+([eEdD][+-]?\d+)?)[!#%&]?/.exec(line.slice(i));
      if (m) { toks.push({ k: 'n', v: parseFloat(m[1].replace(/[dD]/, 'e')) }); i += m[0].length; continue; }
      if ((m = /^&H([0-9A-F]+)/i.exec(line.slice(i)))) { toks.push({ k: 'n', v: parseInt(m[1], 16) }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_][\w.]*[$%!#&]?/.exec(line.slice(i)))) {
        var w = m[0], u = w.toUpperCase();
        if (u === 'REM') break;
        toks.push(BKWS[u] ? { k: 'kw', v: u } : { k: 'id', v: u });
        i += m[0].length; continue;
      }
      var two = line.substr(i, 2);
      if (two === '<>' || two === '<=' || two === '>=') { toks.push({ k: 'op', v: two }); i += 2; continue; }
      if ('+-*/\\^=<>(),;:'.indexOf(c) >= 0) { toks.push({ k: 'op', v: c }); i++; continue; }
      throw new BErr('Syntax error: unexpected "' + c + '"', ln);
    }
    return toks;
  }
  function BasicProg(code) {
    var self = this;
    this.stmts = []; this.labels = Object.create(null); this.subs = Object.create(null); this.data = [];
    code.replace(/\r/g, '').split('\n').forEach(function (raw, idx) {
      var ln = idx + 1, toks = bLex(raw, ln);
      if (!toks.length) return;
      // line number label
      if (toks[0].k === 'n' && Number.isInteger(toks[0].v)) { self.labels[String(toks[0].v)] = self.stmts.length; toks.shift(); }
      // name: label
      if (toks.length >= 2 && toks[0].k === 'id' && toks[1].k === 'op' && toks[1].v === ':') { self.labels[toks[0].v] = self.stmts.length; toks.splice(0, 2); }
      // split by :
      var cur = [];
      var pushStmt = function () { if (cur.length) self.stmts.push({ toks: cur, line: ln }); cur = []; };
      // single-line IF: keep the rest of the line together (THEN ... ELSE ...)
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i];
        if (t.k === 'kw' && t.v === 'IF' && !cur.length) {
          var thenAt = -1; for (var j = i; j < toks.length; j++) if (toks[j].k === 'kw' && toks[j].v === 'THEN') { thenAt = j; break; }
          if (thenAt >= 0 && thenAt < toks.length - 1) { self.stmts.push({ toks: toks.slice(i), line: ln, inlineIf: true }); cur = []; i = toks.length; break; }
        }
        if (t.k === 'op' && t.v === ':') { pushStmt(); continue; }
        cur.push(t);
      }
      pushStmt();
    });
    this.link();
  }
  var BPP = BasicProg.prototype;
  function kwAt(s, i, v) { var t = s.toks[i]; return t && t.k === 'kw' && t.v === v; }
  BPP.link = function () {
    var stack = [], self = this, curSub = null;
    this.stmts.forEach(function (s, i) {
      var t0 = s.toks[0], k = t0.k === 'kw' ? t0.v : null;
      var err = function (m) { throw new BErr(m, s.line); };
      if (k === 'DATA') { s.toks.slice(1).forEach(function (t) { if (t.k === 'n' || t.k === 's' || t.k === 'id') self.data.push(t.k === 'n' ? t.v : t.v); }); }
      if ((k === 'SUB' || k === 'FUNCTION') && !kwAt(s, 0, 'END')) {
        if (curSub) err('SUB/FUNCTION can\'t be inside another SUB/FUNCTION');
        var name = s.toks[1].v, params = [];
        for (var p = 2; p < s.toks.length; p++) if (s.toks[p].k === 'id') params.push(s.toks[p].v);
        curSub = { name: name, kind: k, params: params, start: i, end: -1 };
        self.subs[name.replace(/[$%!#&]$/, '')] = curSub; self.subs[name] = curSub;
        s.sub = curSub; return;
      }
      if (k === 'END' && s.toks[1] && (s.toks[1].v === 'SUB' || s.toks[1].v === 'FUNCTION')) { if (!curSub) err('END ' + s.toks[1].v + ' without ' + s.toks[1].v); curSub.end = i; s.endSub = curSub; curSub = null; return; }
      if (k === 'FOR') { stack.push({ k: 'FOR', i: i }); return; }
      if (k === 'NEXT') { var f = stack.pop(); if (!f || f.k !== 'FOR') err('NEXT without FOR'); s.forIdx = f.i; self.stmts[f.i].nextIdx = i; return; }
      if (k === 'WHILE') { stack.push({ k: 'WHILE', i: i }); return; }
      if (k === 'WEND') { var w = stack.pop(); if (!w || w.k !== 'WHILE') err('WEND without WHILE'); s.whileIdx = w.i; self.stmts[w.i].wendIdx = i; return; }
      if (k === 'DO') { stack.push({ k: 'DO', i: i }); return; }
      if (k === 'LOOP') { var d = stack.pop(); if (!d || d.k !== 'DO') err('LOOP without DO'); s.doIdx = d.i; self.stmts[d.i].loopIdx = i; return; }
      if (k === 'IF' && !s.inlineIf) { stack.push({ k: 'IF', i: i, parts: [i] }); return; }
      if (k === 'ELSEIF' || (k === 'ELSE' && !s.inlineIf)) { var top = stack[stack.length - 1]; if (!top || top.k !== 'IF') err(k + ' without IF'); top.parts.push(i); return; }
      if (k === 'END' && kwAt(s, 1, 'IF')) { var ifb = stack.pop(); if (!ifb || ifb.k !== 'IF') err('END IF without IF'); ifb.parts.push(i); for (var q = 0; q < ifb.parts.length - 1; q++) { self.stmts[ifb.parts[q]].nextPart = ifb.parts[q + 1]; self.stmts[ifb.parts[q]].endIf = i; } return; }
      if (k === 'SELECT') { stack.push({ k: 'SELECT', i: i, cases: [] }); return; }
      if (k === 'CASE') { var sel = stack[stack.length - 1]; if (!sel || sel.k !== 'SELECT') err('CASE without SELECT CASE'); sel.cases.push(i); s.selIdx = sel.i; return; }
      if (k === 'END' && kwAt(s, 1, 'SELECT')) { var sb = stack.pop(); if (!sb || sb.k !== 'SELECT') err('END SELECT without SELECT CASE'); self.stmts[sb.i].cases = sb.cases; self.stmts[sb.i].endSel = i; sb.cases.forEach(function (c) { self.stmts[c].endSel = i; }); return; }
      if (k === 'EXIT') {
        var what = s.toks[1] && s.toks[1].v;
        for (var z = stack.length - 1; z >= 0; z--) if (stack[z].k === what) { s.exitOf = stack[z].i; break; }
        if (what === 'SUB' || what === 'FUNCTION') { s.exitSub = true; return; }
        if (s.exitOf === undefined) err('EXIT ' + what + ' is not inside a ' + what + ' block');
        return;
      }
    });
    if (stack.length) { var open = stack[stack.length - 1]; throw new BErr(open.k + ' without ' + { FOR: 'NEXT', WHILE: 'WEND', DO: 'LOOP', IF: 'END IF', SELECT: 'END SELECT' }[open.k], this.stmts[open.i].line); }
    if (curSub) throw new BErr(curSub.kind + ' without END ' + curSub.kind, this.stmts[curSub.start].line);
    // fill exits now that ends are known
    this.stmts.forEach(function (s) {
      if (s.exitOf !== undefined) { var o = self.stmts[s.exitOf]; s.exitTo = (o.nextIdx !== undefined ? o.nextIdx : o.wendIdx !== undefined ? o.wendIdx : o.loopIdx) + 1; }
    });
  };
  function BasicVM(prog, stdin) {
    this.P = prog; this.out = ''; this.col = 0;
    var lines = stdin ? stdin.replace(/\r/g, '').split('\n') : [];
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    this.inp = lines; this.ip = 0; this.steps = 0; this.t0 = Date.now();
    this.globals = { vars: Object.create(null), arrays: Object.create(null) };
    this.dataPos = 0; this.depth = 0;
  }
  var BV = BasicVM.prototype;
  BV.write = function (s) { for (var i = 0; i < s.length; i++) { if (s[i] === '\n') this.col = 0; else this.col++; } this.out += s; };
  function fmtNum(x) {
    if (x !== x) return 'NaN';
    if (!isFinite(x)) return x > 0 ? 'Inf' : '-Inf';
    var s;
    if (Number.isInteger(x) && Math.abs(x) < 1e15) s = String(x);
    else {
      s = String(Number(x.toPrecision(7)));
      if (/e/.test(s)) { var m = s.split('e'); s = m[0] + 'E' + (m[1][0] === '-' ? '-' : '+') + ('0' + m[1].replace(/^[+-]/, '')).slice(-2); }
      s = s.replace(/^(-?)0\./, '$1.');
    }
    return s;
  }
  BV.numStr = function (x) { var s = fmtNum(x); return (x >= 0 ? ' ' : '') + s; };
  BV.isStrName = function (n) { return /\$$/.test(n); };
  BV.scope = function () { return this.local || this.globals; };
  BV.getVar = function (name) {
    var sc = this.scope();
    if (name in sc.vars) return sc.vars[name];
    if (this.local && name in this.globals.vars && this.globals.shared && this.globals.shared[name]) return this.globals.vars[name];
    if (this.P.consts && name in this.P.consts) return this.P.consts[name];
    return this.isStrName(name) ? '' : 0;
  };
  BV.setVar = function (name, v, line) {
    if (this.isStrName(name) !== (typeof v === 'string')) throw new BErr('Type mismatch: ' + name + (this.isStrName(name) ? ' holds text (it ends with $)' : ' holds numbers (only names ending in $ hold text)'), line);
    if (/%$/.test(name)) v = roundEven(v);
    var sc = this.scope();
    if (this.P.consts && name in this.P.consts) throw new BErr('Duplicate definition: ' + name + ' is a CONST', line);
    sc.vars[name] = v;
  };
  function roundEven(v) { var f = Math.floor(v), d = v - f; if (d > 0.5) return f + 1; if (d < 0.5) return f; return f % 2 === 0 ? f : f + 1; }
  BV.arr = function (name, create, line) {
    var sc = this.local && this.local.arrays[name] ? this.local : this.globals;
    var a = sc.arrays[name];
    if (!a && create) { a = { lo: 0, dims: [10], vals: [] }; this.globals.arrays[name] = a; }
    if (!a) throw new BErr('Array ' + name + ' was never made with DIM', line);
    return a;
  };
  BV.arrIndex = function (a, idx, line) {
    if (idx.length !== a.dims.length) throw new BErr('Wrong number of dimensions', line);
    var off = 0, mul = 1;
    for (var i = idx.length - 1; i >= 0; i--) {
      var k = Math.round(idx[i]) - a.lo;
      if (k < 0 || k > a.dims[i] - a.lo) throw new BErr('Subscript out of range: ' + Math.round(idx[i]) + ' (this array goes from ' + a.lo + ' to ' + a.dims[i] + ')', line);
      off += k * mul; mul *= a.dims[i] - a.lo + 1;
    }
    return off;
  };
  // ---- expressions ----
  BV.expr = function (T) { return this.eImp(T); };
  BV.peek = function (T) { return T.toks[T.p]; };
  BV.isOp = function (T, v) { var t = T.toks[T.p]; return t && (t.k === 'op' || t.k === 'kw') && t.v === v; };
  BV.eImp = function (T) { var l = this.eOr(T); while (this.isOp(T, 'XOR')) { T.p++; l = this.toI(l, T) ^ this.toI(this.eOr(T), T); } return l; };
  BV.eOr = function (T) { var l = this.eAnd(T); while (this.isOp(T, 'OR')) { T.p++; l = this.toI(l, T) | this.toI(this.eAnd(T), T); } return l; };
  BV.eAnd = function (T) { var l = this.eNot(T); while (this.isOp(T, 'AND')) { T.p++; l = this.toI(l, T) & this.toI(this.eNot(T), T); } return l; };
  BV.eNot = function (T) { if (this.isOp(T, 'NOT')) { T.p++; return ~this.toI(this.eNot(T), T); } return this.eCmp(T); };
  BV.toI = function (v, T) { if (typeof v === 'string') throw new BErr('Type mismatch: AND / OR / NOT need numbers', T.line); return Math.round(v) | 0; };
  BV.eCmp = function (T) {
    var l = this.eAdd(T);
    for (;;) {
      var t = this.peek(T);
      if (!t || t.k !== 'op' || ['=', '<>', '<', '>', '<=', '>='].indexOf(t.v) < 0) return l;
      T.p++;
      var r = this.eAdd(T);
      if (typeof l !== typeof r) throw new BErr('Type mismatch: can\'t compare text with a number', T.line);
      var c = l < r ? -1 : l > r ? 1 : 0, res;
      switch (t.v) { case '=': res = c === 0; break; case '<>': res = c !== 0; break; case '<': res = c < 0; break; case '>': res = c > 0; break; case '<=': res = c <= 0; break; case '>=': res = c >= 0; break; }
      l = res ? -1 : 0;
    }
  };
  BV.eAdd = function (T) {
    var l = this.eMod(T);
    for (;;) {
      if (this.isOp(T, '+')) { T.p++; var r = this.eMod(T); if (typeof l !== typeof r) throw new BErr('Type mismatch: can\'t add text and a number. Use STR$(n) to turn a number into text', T.line); l = l + r; }
      else if (this.isOp(T, '-')) { T.p++; var r2 = this.eMod(T); this.numCheck(l, r2, T); l = l - r2; }
      else return l;
    }
  };
  BV.numCheck = function (a, b, T) { if (typeof a === 'string' || typeof b === 'string') throw new BErr('Type mismatch: maths only works on numbers', T.line); };
  BV.eMod = function (T) { var l = this.eIdiv(T); while (this.isOp(T, 'MOD')) { T.p++; var r = this.eIdiv(T); this.numCheck(l, r, T); var a = roundEven(l), b = roundEven(r); if (b === 0) throw new BErr('Division by zero', T.line); l = a % b; } return l; };
  BV.eIdiv = function (T) { var l = this.eMul(T); while (this.isOp(T, '\\')) { T.p++; var r = this.eMul(T); this.numCheck(l, r, T); var a = roundEven(l), b = roundEven(r); if (b === 0) throw new BErr('Division by zero', T.line); l = Math.trunc(a / b); } return l; };
  BV.eMul = function (T) {
    var l = this.eNeg(T);
    for (;;) {
      if (this.isOp(T, '*')) { T.p++; var r = this.eNeg(T); this.numCheck(l, r, T); l = l * r; }
      else if (this.isOp(T, '/')) { T.p++; var r2 = this.eNeg(T); this.numCheck(l, r2, T); if (r2 === 0) throw new BErr('Division by zero', T.line); l = l / r2; }
      else return l;
    }
  };
  BV.eNeg = function (T) { if (this.isOp(T, '-')) { T.p++; var v = this.eNeg(T); this.numCheck(v, 0, T); return -v; } if (this.isOp(T, '+')) { T.p++; return this.eNeg(T); } return this.ePow(T); };
  BV.ePow = function (T) { var b = this.ePrim(T); while (this.isOp(T, '^')) { T.p++; var e = this.ePrim(T); this.numCheck(b, e, T); b = Math.pow(b, e); } return b; };
  BV.args = function (T) {
    var a = [];
    if (!this.isOp(T, '(')) return a;
    T.p++;
    if (this.isOp(T, ')')) { T.p++; return a; }
    for (;;) { a.push(this.expr(T)); if (this.isOp(T, ',')) { T.p++; continue; } break; }
    if (!this.isOp(T, ')')) throw new BErr('Expected )', T.line);
    T.p++;
    return a;
  };
  var BFN = {
    ABS: function (a) { return Math.abs(a[0]); }, INT: function (a) { return Math.floor(a[0]); }, FIX: function (a) { return Math.trunc(a[0]); },
    SQR: function (a, L) { if (a[0] < 0) throw new BErr('Illegal function call: SQR of a negative number', L); return Math.sqrt(a[0]); },
    SIN: function (a) { return Math.sin(a[0]); }, COS: function (a) { return Math.cos(a[0]); }, TAN: function (a) { return Math.tan(a[0]); }, ATN: function (a) { return Math.atan(a[0]); },
    EXP: function (a) { return Math.exp(a[0]); }, LOG: function (a, L) { if (a[0] <= 0) throw new BErr('Illegal function call: LOG needs a number above 0', L); return Math.log(a[0]); },
    SGN: function (a) { return Math.sign(a[0]); }, RND: function () { return Math.random(); }, TIMER: function () { var d = new Date(); return (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) + d.getMilliseconds() / 1000; },
    CINT: function (a) { return roundEven(a[0]); }, CLNG: function (a) { return roundEven(a[0]); }, CSNG: function (a) { return a[0]; }, CDBL: function (a) { return a[0]; },
    LEN: function (a) { return String(a[0]).length; },
    'LEFT$': function (a) { return String(a[0]).slice(0, Math.max(0, a[1])); },
    'RIGHT$': function (a) { var s = String(a[0]); return a[1] <= 0 ? '' : s.slice(-a[1]); },
    'MID$': function (a) { var s = String(a[0]), st = Math.round(a[1]) - 1; return a.length > 2 ? s.substr(st, Math.round(a[2])) : s.slice(st); },
    'UCASE$': function (a) { return String(a[0]).toUpperCase(); }, 'LCASE$': function (a) { return String(a[0]).toLowerCase(); },
    'LTRIM$': function (a) { return String(a[0]).replace(/^ +/, ''); }, 'RTRIM$': function (a) { return String(a[0]).replace(/ +$/, ''); },
    'STR$': function (a) { return (a[0] >= 0 ? ' ' : '') + fmtNum(a[0]); },
    VAL: function (a) { var m = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(String(a[0])); return m ? parseFloat(m[0]) : 0; },
    'CHR$': function (a) { return String.fromCharCode(a[0]); }, ASC: function (a, L) { var s = String(a[0]); if (!s) throw new BErr('Illegal function call: ASC of empty text', L); return s.charCodeAt(0); },
    INSTR: function (a) { var st = 0, h, nd; if (a.length > 2) { st = a[0] - 1; h = a[1]; nd = a[2]; } else { h = a[0]; nd = a[1]; } return String(h).indexOf(String(nd), st) + 1; },
    'SPACE$': function (a) { return ' '.repeat(Math.max(0, a[0])); },
    'STRING$': function (a) { var c = typeof a[1] === 'string' ? a[1].charAt(0) : String.fromCharCode(a[1]); return c.repeat(Math.max(0, a[0])); },
    'HEX$': function (a) { return (Math.round(a[0]) >>> 0).toString(16).toUpperCase(); }, 'OCT$': function (a) { return (Math.round(a[0]) >>> 0).toString(8); },
    'DATE$': function () { var d = new Date(); return ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + '-' + d.getFullYear(); },
    'TIME$': function () { return new Date().toTimeString().slice(0, 8); }
  };
  BV.ePrim = function (T) {
    var t = T.toks[T.p++];
    if (!t) throw new BErr('Syntax error: a value is missing', T.line);
    if (t.k === 'n') return t.v;
    if (t.k === 's') return t.v;
    if (t.k === 'op' && t.v === '(') { var v = this.expr(T); if (!this.isOp(T, ')')) throw new BErr('Expected )', T.line); T.p++; return v; }
    if (t.k === 'id') {
      var name = t.v;
      if (BFN[name]) { var a = this.args(T); return BFN[name](a, T.line); }
      var base = name.replace(/[$%!#&]$/, '');
      var sub = this.P.subs[name] || this.P.subs[base];
      if (sub && sub.kind === 'FUNCTION') { var fa = this.args(T); return this.callSub(sub, fa, T.line); }
      if (this.isOp(T, '(')) {
        var idx = this.args(T), arr = this.arr(name, true, T.line);
        var v2 = arr.vals[this.arrIndex(arr, idx, T.line)];
        return v2 === undefined ? (this.isStrName(name) ? '' : 0) : v2;
      }
      return this.getVar(name);
    }
    throw new BErr('Syntax error: unexpected "' + (t.v === undefined ? '' : t.v) + '"', T.line);
  };
  BV.callSub = function (sub, args, line) {
    if (args.length !== sub.params.length) throw new BErr('Argument-count mismatch: ' + sub.name + ' needs ' + sub.params.length + ' value(s)', line);
    if (++this.depth > 1000) throw new BErr('Out of stack space (a SUB or FUNCTION probably calls itself forever)', line);
    var saved = this.local;
    this.local = { vars: Object.create(null), arrays: Object.create(null) };
    var self = this;
    sub.params.forEach(function (p, i) { self.setVar(p, args[i], line); });
    try { this.exec(sub.start + 1, sub.end, true); }
    finally { var ret = this.local.vars[sub.name]; this.local = saved; this.depth--; }
    if (sub.kind === 'FUNCTION') return ret === undefined ? (this.isStrName(sub.name) ? '' : 0) : ret;
    return null;
  };
  // ---- statements ----
  BV.exec = function (from, to, inSub) {
    var S = this.P.stmts, pc = from, gosub = [], forState = {};
    while (pc < to) {
      if (++this.steps % 10000 === 0 && Date.now() - this.t0 > TIME) throw new BErr('Time limit: your program ran for too long. A loop probably never ends.', S[pc].line);
      var s = S[pc], r = this.stmt(s, pc, forState, gosub, inSub);
      if (r === 'exitsub') return;
      pc = r === undefined ? pc + 1 : r;
    }
  };
  BV.stmt = function (s, pc, forState, gosub, inSub) {
    var T = { toks: s.toks, p: 1, line: s.line }, t0 = s.toks[0], k = t0.k === 'kw' ? t0.v : null, self = this, S = this.P.stmts;
    var label = function (t) { var key = t.k === 'n' ? String(t.v) : t.v; var at = self.P.labels[key]; if (at === undefined) throw new BErr('Label not defined: ' + key, s.line); return at; };
    switch (k) {
      case 'REM': case 'CLS': case 'RANDOMIZE': case 'SLEEP': case 'BEEP': case 'COLOR': case 'LOCATE': case 'DATA': case 'DIM_': return;
      case 'END':
        if (kwAt(s, 1, 'IF') || kwAt(s, 1, 'SELECT')) return;
        if (kwAt(s, 1, 'SUB') || kwAt(s, 1, 'FUNCTION')) return inSub ? 'exitsub' : undefined;
        throw new BEnd();
      case 'STOP': case 'SYSTEM': throw new BEnd();
      case 'SUB': case 'FUNCTION': return s.sub.end + 1;
      case 'LET': T.p = 1; return this.assign(T, s);
      case 'PRINT': return this.print(T, s);
      case 'INPUT': return this.input(T, s, false);
      case 'LINE': if (kwAt(s, 1, 'INPUT')) { T.p = 2; return this.input(T, s, true); } throw new BErr('Syntax error: LINE INPUT expected', s.line);
      case 'CONST': { T.p = 1; this.P.consts = this.P.consts || {}; for (;;) { var cn = T.toks[T.p++].v; T.p++; this.P.consts[cn] = this.expr(T); if (this.isOp(T, ',')) { T.p++; continue; } break; } return; }
      case 'DIM': {
        T.p = 1;
        if (kwAt(s, 1, 'SHARED')) T.p++;
        for (;;) {
          var nt = T.toks[T.p++]; if (!nt || nt.k !== 'id') throw new BErr('Syntax error in DIM', s.line);
          var nm = nt.v;
          if (this.isOp(T, '(')) {
            T.p++; var lo = 0, dims = [];
            for (;;) { var d1 = this.expr(T); if (this.isOp(T, 'TO')) { T.p++; lo = d1; d1 = this.expr(T); } dims.push(Math.round(d1)); if (this.isOp(T, ',')) { T.p++; continue; } break; }
            T.p++;
            var sc = this.local || this.globals;
            sc.arrays[nm] = { lo: lo, dims: dims, vals: [] };
          }
          if (this.isOp(T, 'AS')) { T.p++; var ty = T.toks[T.p++]; if (ty && ty.v === 'STRING' && !/\$$/.test(nm)) { /* typed string */ } }
          if (this.isOp(T, ',')) { T.p++; continue; }
          break;
        }
        return;
      }
      case 'IF': {
        if (s.inlineIf) {
          var thenAt = 0; while (!(s.toks[thenAt].k === 'kw' && s.toks[thenAt].v === 'THEN')) thenAt++;
          T.toks = s.toks.slice(0, thenAt); T.p = 1;
          var c = this.expr(T);
          var rest = s.toks.slice(thenAt + 1), elseAt = -1;
          for (var q = 0; q < rest.length; q++) if (rest[q].k === 'kw' && rest[q].v === 'ELSE') { elseAt = q; break; }
          var branch = c !== 0 ? (elseAt >= 0 ? rest.slice(0, elseAt) : rest) : (elseAt >= 0 ? rest.slice(elseAt + 1) : []);
          if (!branch.length) return;
          if (branch.length === 1 && branch[0].k === 'n') return label(branch[0]);
          // run each : part
          var partsL = [], cur = [];
          branch.forEach(function (t) { if (t.k === 'op' && t.v === ':') { if (cur.length) partsL.push(cur); cur = []; } else cur.push(t); });
          if (cur.length) partsL.push(cur);
          for (var pi = 0; pi < partsL.length; pi++) { var r = this.stmt({ toks: partsL[pi], line: s.line }, pc, forState, gosub, inSub); if (r !== undefined) return r; }
          return;
        }
        T.toks = s.toks.slice(0, s.toks.length - 1); T.p = 1;
        if (!kwAt(s, s.toks.length - 1, 'THEN')) throw new BErr('IF needs THEN at the end of the line', s.line);
        if (this.expr(T) !== 0) return;
        return this.ifNext(s);
      }
      case 'ELSEIF': return S[s.endIf] ? s.endIf + 1 : undefined;
      case 'ELSE': return s.endIf + 1;
      case 'SELECT': {
        T.p = 2;
        var sv = this.expr(T);
        for (var ci = 0; ci < s.cases.length; ci++) {
          var cs = S[s.cases[ci]];
          if (kwAt(cs, 1, 'ELSE')) return s.cases[ci] + 1;
          var CT = { toks: cs.toks, p: 1, line: cs.line };
          for (;;) {
            var hit = false;
            if (this.isOp(CT, 'IS')) { CT.p++; var opT = CT.toks[CT.p++].v, cv = this.expr(CT); var cmp = sv < cv ? -1 : sv > cv ? 1 : 0; hit = { '=': cmp === 0, '<>': cmp !== 0, '<': cmp < 0, '>': cmp > 0, '<=': cmp <= 0, '>=': cmp >= 0 }[opT]; }
            else { var a1 = this.expr(CT); if (this.isOp(CT, 'TO')) { CT.p++; var a2 = this.expr(CT); hit = sv >= a1 && sv <= a2; } else hit = sv === a1; }
            if (hit) return s.cases[ci] + 1;
            if (this.isOp(CT, ',')) { CT.p++; continue; }
            break;
          }
        }
        return s.endSel + 1;
      }
      case 'CASE': return s.endSel + 1;
      case 'FOR': {
        var vt = s.toks[1].v; T.p = 3;
        var start = this.expr(T); if (!this.isOp(T, 'TO')) throw new BErr('FOR needs TO, like FOR i = 1 TO 10', s.line); T.p++;
        var end = this.expr(T), step = 1;
        if (this.isOp(T, 'STEP')) { T.p++; step = this.expr(T); }
        this.setVar(vt, start, s.line);
        forState[pc] = { end: end, step: step, v: vt };
        if (s.nextIdx === undefined) throw new BErr('FOR without NEXT', s.line);
        if (step >= 0 ? start > end : start < end) return s.nextIdx + 1;
        return;
      }
      case 'NEXT': {
        var fs = forState[s.forIdx];
        if (!fs) return;
        var nv = this.getVar(fs.v) + fs.step;
        this.setVar(fs.v, nv, s.line);
        if (fs.step >= 0 ? nv <= fs.end : nv >= fs.end) return s.forIdx + 1;
        return;
      }
      case 'WHILE': T.p = 1; if (this.expr(T) === 0) return s.wendIdx + 1; return;
      case 'WEND': return s.whileIdx;
      case 'DO': {
        if (kwAt(s, 1, 'WHILE') || kwAt(s, 1, 'UNTIL')) { T.p = 2; var dv = this.expr(T) !== 0; if (kwAt(s, 1, 'WHILE') ? !dv : dv) return s.loopIdx + 1; }
        return;
      }
      case 'LOOP': {
        if (kwAt(s, 1, 'WHILE') || kwAt(s, 1, 'UNTIL')) { T.p = 2; var lv = this.expr(T) !== 0; if (kwAt(s, 1, 'WHILE') ? lv : !lv) return s.doIdx + 1; return; }
        var dos = S[s.doIdx];
        if (kwAt(dos, 1, 'WHILE') || kwAt(dos, 1, 'UNTIL')) return s.doIdx;
        return s.doIdx + 1;
      }
      case 'EXIT': if (s.exitSub) return inSub ? 'exitsub' : undefined; return s.exitTo;
      case 'GOTO': return label(s.toks[1]);
      case 'GOSUB': gosub.push(pc + 1); return label(s.toks[1]);
      case 'RETURN': if (!gosub.length) throw new BErr('RETURN without GOSUB', s.line); return gosub.pop();
      case 'CALL': { var cnm = s.toks[1].v, sb = this.P.subs[cnm]; if (!sb) throw new BErr('Subprogram not defined: ' + cnm, s.line); T.p = 2; var ca = this.args(T); this.callSub(sb, ca, s.line); return; }
      case 'SWAP': { var n1 = s.toks[1].v, n2 = s.toks[3].v, tv = this.getVar(n1); this.setVar(n1, this.getVar(n2), s.line); this.setVar(n2, tv, s.line); return; }
      case 'READ': { T.p = 1; for (;;) { var rn = T.toks[T.p++].v; if (this.dataPos >= this.P.data.length) throw new BErr('Out of DATA', s.line); var dvv = this.P.data[this.dataPos++]; this.setVar(rn, this.isStrName(rn) ? String(dvv) : Number(dvv), s.line); if (this.isOp(T, ',')) { T.p++; continue; } break; } return; }
      case 'RESTORE': this.dataPos = 0; return;
    }
    if (t0.k === 'id' && (t0.v === 'DECLARE' || t0.v === 'OPTION' || t0.v === 'DEFINT' || t0.v === 'DEFSNG' || t0.v === 'DEFDBL' || t0.v === 'DEFSTR' || t0.v === 'WIDTH' || t0.v === 'SCREEN' || t0.v === 'VIEW')) return;
    if (t0.k === 'id') {
      // SUB call without CALL:  Greet "Ava"
      var sub = this.P.subs[t0.v];
      if (sub && sub.kind === 'SUB' && !(s.toks[1] && s.toks[1].k === 'op' && s.toks[1].v === '=')) {
        T.p = 1; var sa = [];
        if (T.p < T.toks.length) { if (this.isOp(T, '(')) sa = this.args(T); else for (;;) { sa.push(this.expr(T)); if (this.isOp(T, ',')) { T.p++; continue; } break; } }
        this.callSub(sub, sa, s.line); return;
      }
      T.p = 0; return this.assign(T, s);
    }
    throw new BErr('Syntax error: "' + (t0.v === undefined ? '' : t0.v) + '" can\'t start a line here', s.line);
  };
  BV.ifNext = function (s) {
    var S = this.P.stmts, idx = s.nextPart;
    while (idx !== undefined) {
      var ps = S[idx];
      if (kwAt(ps, 0, 'ELSEIF')) {
        var T = { toks: ps.toks.slice(0, ps.toks.length - (kwAt(ps, ps.toks.length - 1, 'THEN') ? 1 : 0)), p: 1, line: ps.line };
        if (this.expr(T) !== 0) return idx + 1;
        idx = ps.nextPart; continue;
      }
      if (kwAt(ps, 0, 'ELSE')) return idx + 1;
      return idx + 1; // END IF
    }
    return s.endIf + 1;
  };
  BV.assign = function (T, s) {
    var nt = T.toks[T.p++];
    if (!nt || nt.k !== 'id') throw new BErr('Syntax error: expected a variable name', s.line);
    var name = nt.v;
    if (this.isOp(T, '(')) {
      var idx = this.args(T);
      if (!this.isOp(T, '=')) throw new BErr('Syntax error: expected =', s.line);
      T.p++;
      var v = this.expr(T), arr = this.arr(name, true, s.line);
      if (this.isStrName(name) !== (typeof v === 'string')) throw new BErr('Type mismatch', s.line);
      arr.vals[this.arrIndex(arr, idx, s.line)] = v;
      return;
    }
    if (!this.isOp(T, '=')) throw new BErr('Syntax error: I don\'t understand "' + name + '". (Is it a typo? Commands are words like PRINT, INPUT, IF, FOR.)', s.line);
    T.p++;
    var val = this.expr(T);
    if (T.p < T.toks.length) throw new BErr('Syntax error: unexpected "' + T.toks[T.p].v + '"', s.line);
    this.setVar(name, val, s.line);
  };
  BV.print = function (T, s) {
    var nl = true;
    while (T.p < T.toks.length) {
      var t = T.toks[T.p];
      if (t.k === 'op' && t.v === ';') { T.p++; nl = false; continue; }
      if (t.k === 'op' && t.v === ',') { T.p++; nl = false; var z = 14 - (this.col % 14); this.write(' '.repeat(z)); continue; }
      nl = true;
      if (t.k === 'id' && (t.v === 'TAB' || t.v === 'SPC') && T.toks[T.p + 1] && T.toks[T.p + 1].v === '(') {
        T.p++; var a = this.args(T)[0];
        if (t.v === 'TAB') { var target = Math.max(1, Math.round(a)) - 1; if (this.col > target) this.write('\n'); this.write(' '.repeat(Math.max(0, target - this.col))); }
        else this.write(' '.repeat(Math.max(0, Math.round(a))));
        continue;
      }
      var v = this.expr(T);
      this.write(typeof v === 'string' ? v : this.numStr(v) + ' ');
    }
    if (nl) this.write('\n');
  };
  BV.input = function (T, s, whole) {
    var prompt = '', q = true;
    if (T.toks[T.p] && T.toks[T.p].k === 'op' && T.toks[T.p].v === ';') T.p++;
    if (T.toks[T.p] && T.toks[T.p].k === 's') {
      prompt = T.toks[T.p].v; T.p++;
      if (this.isOp(T, ',')) { q = false; T.p++; } else if (this.isOp(T, ';')) T.p++;
    }
    this.write(prompt + (q && !whole ? '? ' : ''));
    var names = [];
    while (T.p < T.toks.length) { var nt = T.toks[T.p++]; if (nt.k === 'id') names.push(nt.v); }
    var line = this.ip < this.inp.length ? this.inp[this.ip++] : '';
    if (whole) { this.setVar(names[0], line, s.line); return; }
    var parts = names.length > 1 ? line.split(',') : [line];
    var self = this;
    names.forEach(function (n, i) {
      var raw = (parts[i] || '').trim();
      if (self.isStrName(n)) self.setVar(n, raw.replace(/^"|"$/g, ''), s.line);
      else { var num = raw === '' ? 0 : Number(raw); if (isNaN(num)) num = 0; self.setVar(n, num, s.line); }
    });
  };
  function basicRun(code, stdin) {
    var vm;
    try {
      var prog = new BasicProg(code);
      vm = new BasicVM(prog, stdin);
      vm.exec(0, prog.stmts.length, false);
      return { out: vm.out, err: '' };
    } catch (e) {
      var out = vm ? vm.out : '';
      if (e instanceof BEnd) return { out: out, err: '' };
      if (e instanceof BErr) return { out: out, err: /^Time limit/.test(e.message) ? e.message : e.message + ' in line ' + e.line };
      return { out: out, err: 'Error: ' + (e && e.message || e) };
    }
  }
  G.Basic = { run: basicRun };
})();
