/* ESP32 simulator: turns Arduino C++ into JavaScript and runs it on a pretend ESP32 with a virtual clock.
   delay(1000) is instant here, but millis(), pins, interrupts, Serial, WiFi and WebServer all behave as if the time passed.

   The Input box controls the outside world, one thing per line:
     run 10               simulate 10 seconds (normal is 5)
     pin 4 = 0            set what an input pin reads (digital, analog, touch or pulseIn)
     at 2000 pin 4 = 1    same, but 2000 ms after start
     at 1000 serial on    type "on" into the Serial Monitor at 1000 ms
     at 3000 visit /on    open that page of the ESP32's web server
     anything else        typed into the Serial Monitor at the start */
(function () {
  'use strict';
  const G = typeof self !== 'undefined' ? self : globalThis;
  const MAX_LINES = 80;

  class CompileError extends Error {}
  const bad = (line, msg) => { throw new CompileError((line ? 'Line ' + line + ': ' : '') + msg); };

  /* ---------- Types ---------- */
  const T = {
    void: { k: 'void', n: 'void' }, bool: { k: 'int', n: 'bool', size: 1 }, char: { k: 'int', n: 'char', size: 1 },
    i8: { k: 'int', n: 'int8_t', size: 1 }, u8: { k: 'int', n: 'uint8_t', size: 1 }, i16: { k: 'int', n: 'int16_t', size: 2 }, u16: { k: 'int', n: 'uint16_t', size: 2 },
    int: { k: 'int', n: 'int', size: 4 }, u32: { k: 'int', n: 'unsigned long', size: 4 }, i64: { k: 'int', n: 'long long', size: 8 },
    float: { k: 'flt', n: 'float', size: 4 }, double: { k: 'flt', n: 'double', size: 8 },
    String: { k: 'str', n: 'String', size: 16 }, cstr: { k: 'cstr', n: 'const char*', size: 4 }, fn: { k: 'fn', n: 'function' }, auto: { k: 'auto', n: 'auto' }
  };
  const NAMED = {
    void: T.void, int: T.int, bool: T.bool, boolean: T.bool, char: T.char, byte: T.u8, uint8_t: T.u8, int8_t: T.i8, int16_t: T.i16, uint16_t: T.u16, word: T.u16,
    int32_t: T.int, uint32_t: T.u32, int64_t: T.i64, uint64_t: T.i64, size_t: T.u32, float: T.float, double: T.double, String: T.String, auto: T.auto, gpio_num_t: T.int, wl_status_t: T.int
  };
  const OBJ = n => ({ k: 'obj', n });
  const num = t => t.k === 'int' || t.k === 'flt';

  /* What each built-in object can do: name -> [return type, fewest values, most values] */
  const IPT = { k: 'ip', n: 'IPAddress' };
  const CLASSES = {
    Serial: {
      begin: [T.void, 1, 4], end: [T.void, 0, 0], print: [T.u32, 1, 2], println: [T.u32, 0, 2], printf: [T.u32, 1, 30], write: [T.u32, 1, 1], available: [T.int, 0, 0],
      read: [T.int, 0, 0], peek: [T.int, 0, 0], readString: [T.String, 0, 0], readStringUntil: [T.String, 1, 1], parseInt: [T.int, 0, 0], parseFloat: [T.float, 0, 0], setTimeout: [T.void, 1, 1], flush: [T.void, 0, 0]
    },
    WiFi: {
      begin: [T.int, 1, 2], status: [T.int, 0, 0], localIP: [IPT, 0, 0], softAP: [T.bool, 1, 2], softAPIP: [IPT, 0, 0], mode: [T.bool, 1, 1], disconnect: [T.bool, 0, 2], RSSI: [T.int, 0, 0],
      SSID: [T.String, 0, 0], macAddress: [T.String, 0, 0], isConnected: [T.bool, 0, 0], setSleep: [T.bool, 1, 1]
    },
    ESP: { restart: [T.void, 0, 0], getFreeHeap: [T.u32, 0, 0], getChipModel: [T.cstr, 0, 0], getCpuFreqMHz: [T.u32, 0, 0] },
    WebServer: {
      on: [T.void, 2, 3], onNotFound: [T.void, 1, 1], begin: [T.void, 0, 0], handleClient: [T.void, 0, 0], send: [T.void, 1, 3], sendHeader: [T.void, 2, 3],
      arg: [T.String, 1, 1], hasArg: [T.bool, 1, 1], uri: [T.String, 0, 0]
    },
    Servo: { attach: [T.int, 1, 3], write: [T.void, 1, 1], read: [T.int, 0, 0], detach: [T.void, 0, 0], attached: [T.bool, 0, 0], setPeriodHertz: [T.void, 1, 1] }
  };
  CLASSES.IPAddress = { toString: [T.String, 0, 0] };
  const HEADERS = { 'Arduino.h': 1, 'WiFi.h': 1, 'WebServer.h': 1, 'ESP32Servo.h': 1, 'math.h': 1, 'cmath': 1, 'stdint.h': 1, 'string.h': 1, 'stdio.h': 1, 'WString.h': 1 };
  const NEEDS = { WiFi: 'WiFi.h', WebServer: 'WebServer.h', Servo: 'ESP32Servo.h' };

  const CONSTS = {
    HIGH: 1, LOW: 0, INPUT: 1, OUTPUT: 3, INPUT_PULLUP: 5, INPUT_PULLDOWN: 9, LED_BUILTIN: 2, RISING: 1, FALLING: 2, CHANGE: 3, DEC: 10, HEX: 16, BIN: 2, OCT: 8,
    WL_IDLE_STATUS: 0, WL_NO_SSID_AVAIL: 1, WL_CONNECTED: 3, WL_CONNECT_FAILED: 4, WL_DISCONNECTED: 6, WIFI_OFF: 0, WIFI_STA: 1, WIFI_AP: 2, WIFI_AP_STA: 3,
    HTTP_GET: 1, HTTP_POST: 3, HTTP_ANY: 255, T0: 4, T3: 15, T4: 13, T5: 12, T6: 14, T7: 27, T8: 33, T9: 32, INT_MAX: 2147483647
  };
  /* Built-in functions: name -> [return type, fewest, most, parameter types ('p' = any number, 'f' = function, 's' = C text)] */
  const D = T.double, I = T.int, V = T.void, U = T.u32;
  const FUNCS = {
    pinMode: [V, 2, 2], digitalWrite: [V, 2, 2], digitalRead: [I, 1, 1], analogRead: [I, 1, 1], analogReadMilliVolts: [U, 1, 1], analogWrite: [V, 2, 2], touchRead: [I, 1, 1],
    analogReadResolution: [V, 1, 1], analogWriteResolution: [V, 2, 2], ledcAttach: [T.bool, 3, 3], ledcWrite: [T.bool, 2, 2], pulseIn: [U, 2, 3], tone: [V, 2, 3], noTone: [V, 1, 1],
    delay: [V, 1, 1], delayMicroseconds: [V, 1, 1], yield: [V, 0, 0], millis: [U, 0, 0], micros: [U, 0, 0], random: [I, 1, 2], randomSeed: [V, 1, 1], esp_random: [U, 0, 0],
    map: [I, 5, 5], attachInterrupt: [V, 3, 3, 'pfp'], detachInterrupt: [V, 1, 1], digitalPinToInterrupt: [I, 1, 1], noInterrupts: [V, 0, 0], interrupts: [V, 0, 0],
    sqrt: [D, 1, 1], pow: [D, 2, 2], sin: [D, 1, 1], cos: [D, 1, 1], tan: [D, 1, 1], atan2: [D, 2, 2], floor: [D, 1, 1], ceil: [D, 1, 1], round: [I, 1, 1], fabs: [D, 1, 1], log: [D, 1, 1], exp: [D, 1, 1],
    isDigit: [T.bool, 1, 1], isAlpha: [T.bool, 1, 1], bitRead: [I, 2, 2], strlen: [U, 1, 1, 's'], strcmp: [I, 2, 2, 'ss'], atoi: [I, 1, 1, 's']
  };
  const SAMETYPE = { abs: 1, min: 2, max: 2, constrain: 3 };
  const STRM = {
    length: [U, 0, 0], charAt: [T.char, 1, 1], substring: [T.String, 1, 2], indexOf: [I, 1, 2], lastIndexOf: [I, 1, 1], toInt: [I, 0, 0], toFloat: [T.float, 0, 0], startsWith: [T.bool, 1, 1],
    endsWith: [T.bool, 1, 1], equals: [T.bool, 1, 1], equalsIgnoreCase: [T.bool, 1, 1], isEmpty: [T.bool, 0, 0], c_str: [T.cstr, 0, 0], reserve: [T.bool, 1, 1],
    trim: [V, 0, 0, 1], toUpperCase: [V, 0, 0, 1], toLowerCase: [V, 0, 0, 1], replace: [V, 2, 2, 1], concat: [V, 1, 1, 1], remove: [V, 1, 2, 1]
  };

  /* ---------- Tokens ---------- */
  function unescape(s, line) {
    return s.replace(/\\(x[0-9a-fA-F]{1,2}|[0-7]{1,3}|.)/g, (m, c) => {
      if (c[0] === 'x' && c.length > 1) return String.fromCharCode(parseInt(c.slice(1), 16));
      if (/^[0-7]/.test(c)) return String.fromCharCode(parseInt(c, 8));
      return { n: '\n', t: '\t', r: '\r', '"': '"', "'": "'", '\\': '\\' }[c] || bad(line, 'unknown escape \\' + c);
    });
  }
  const TOK = /(\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)|R"(\w*)\(([\s\S]*?)\)\2"|(0[xX][\da-fA-F]+|0[bB][01]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([uUlLfF]*)|"((?:\\.|[^"\\\n])*)"|'((?:\\.|[^'\\\n])+)'|([A-Za-z_]\w*)|(<<=|>>=|\+\+|--|->|::|&&|\|\||[-+*\/%&|^=!<>]=|<<|>>|[-+*\/%&|^=!<>~?:;,.(){}\[\]#])/y;
  function tokenize(src, headers) {
    const out = [], macros = Object.create(null);
    let line = 1;
    const push = (text, ln, list) => {
      TOK.lastIndex = 0;
      let at = ln;
      while (TOK.lastIndex < text.length) {
        const pos = TOK.lastIndex, m = TOK.exec(text);
        if (!m) {
          if (text[pos] === '"') bad(at, 'this text is missing its closing "');
          if (text[pos] === "'") bad(at, "this character is missing its closing '");
          bad(at, 'strange character ' + text[pos]);
        }
        const t = { l: at };
        at += (m[0].match(/\n/g) || []).length;
        if (m[1] !== undefined) continue;
        if (m[3] !== undefined) { t.t = 's'; t.v = m[3]; }
        else if (m[4] !== undefined) {
          t.t = 'n';
          const isF = !/^0[xXbB]/.test(m[4]) && /[.eE]/.test(m[4]);
          t.v = Number(m[4]);
          t.ty = isF ? (/f/i.test(m[5]) ? T.float : T.double) : /u/i.test(m[5]) || t.v > 2147483647 ? (t.v > 4294967295 ? T.i64 : T.u32) : T.int;
        } else if (m[6] !== undefined) { t.t = 's'; t.v = unescape(m[6], t.l); }
        else if (m[7] !== undefined) {
          t.t = 'n'; t.ty = T.char;
          const s = unescape(m[7], t.l);
          if (s.length !== 1) bad(t.l, "single quotes hold one character. Use double quotes for text: \"" + s + '"');
          t.v = s.charCodeAt(0);
        } else if (m[8] !== undefined) {
          t.t = 'i'; t.v = m[8];
          if (macros[t.v] && list === out) { macros[t.v].forEach(x => out.push(Object.assign({}, x, { l: t.l }))); continue; }
        } else { t.t = 'p'; t.v = m[9]; }
        list.push(t);
      }
    };
    // Lines starting with # are for the preprocessor, everything else goes through in chunks (comments can span lines).
    let chunk = '', start = 1, inC = false, inRaw = false;
    const flush = () => { if (chunk) push(chunk, start, out); chunk = ''; };
    src.replace(/\r/g, '').split('\n').forEach(L => {
      const h = !inC && !inRaw && L.match(/^\s*#\s*(\w+)\s*(.*?)\s*(?:\/\/.*)?$/);
      if (h) {
        flush();
        if (h[1] === 'include') {
          const f = h[2].match(/^[<"]([^>"]+)[>"]$/);
          if (!f) bad(line, '#include needs a name like <WiFi.h>');
          if (!HEADERS[f[1]]) bad(line, 'this simulator doesn\'t have ' + f[1] + '. It knows WiFi.h, WebServer.h and ESP32Servo.h.');
          headers[f[1]] = 1;
        } else if (h[1] === 'define') {
          const d = h[2].match(/^([A-Za-z_]\w*)(\()?\s*(.*)$/);
          if (!d || d[2]) bad(line, 'only simple #define NAME value works in this simulator');
          if (/;$/.test(d[3])) bad(line, 'no ; at the end of a #define line');
          const list = [], res = [];
          push(d[3], line, list);
          list.forEach(t => t.t === 'i' && macros[t.v] ? res.push(...macros[t.v]) : res.push(t));
          macros[d[1]] = res;
        } else bad(line, '#' + h[1] + ' isn\'t supported in this simulator');
      } else {
        if (!chunk) start = line;
        chunk += L + '\n';
        const s = L.replace(/"(?:\\.|[^"\\])*"/g, m => /R$/.test(L.slice(0, L.indexOf(m))) ? m : '""');
        if (!inRaw && !inC && /R"\w*\(/.test(L)) inRaw = true;
        if (inRaw && /\)\w*"/.test(L)) inRaw = false;
        if (!inRaw) for (const c of s.replace(/([^:]|^)\/\/(?!.*\*\/).*/, '$1').match(/\/\*|\*\//g) || []) inC = c === '/*';
      }
      line++;
    });
    flush();
    out.push({ t: 'e', v: 'the end of the code', l: line - 1 });
    return out;
  }

  /* ---------- Parser: makes a tree ---------- */
  function parse(toks, structs) {
    let p = 0;
    const peek = (o) => toks[Math.min(p + (o || 0), toks.length - 1)];
    const is = (v, o) => { const t = peek(o); return (t.t === 'p' || t.t === 'i') && t.v === v; };
    const next = () => toks[Math.min(p++, toks.length - 1)];
    const eat = v => is(v) && (p++, true);
    const show = t => t.t === 's' ? '"' + t.v + '"' : String(t.v);
    const need = (v, why) => {
      if (eat(v)) return;
      const t = peek(), prev = toks[p - 1] || t;
      if (v === ';') bad(prev.l, 'missing ; after `' + show(prev) + '`');
      if (t.t === 'e') bad(prev.l, 'missing ' + v + ' before the end of the code');
      bad(t.l, 'expected ' + v + ' but found `' + show(t) + '`' + (why ? ' ' + why : ''));
    };
    const ident = what => { const t = next(); if (t.t !== 'i') bad(t.l, 'expected ' + what + ' but found `' + show(t) + '`'); return t; };
    const QUAL = { const: 1, static: 1, volatile: 1, constexpr: 1, inline: 1, unsigned: 1, signed: 1, long: 1, short: 1, IRAM_ATTR: 1, RTC_DATA_ATTR: 1, extern: 1 };
    const isType = o => {
      const t = peek(o);
      if (t.t !== 'i') return false;
      if (QUAL[t.v] || t.v === 'struct' || t.v === 'enum') return true;
      if (!(Object.hasOwn(NAMED, t.v) || structs[t.v] || t.v === 'WebServer' || t.v === 'Servo' || t.v === 'IPAddress')) return false;
      const n = peek((o || 0) + 1);
      return n.t === 'i' || (n.t === 'p' && (n.v === '*' || n.v === '&' || n.v === ')' || n.v === '>'));
    };
    function type() {
      const q = {}, first = peek();
      let base = null;
      for (;;) {
        const t = peek();
        if (t.t !== 'i') break;
        if (QUAL[t.v]) { if (t.v === 'long' && q.long) q.ll = 1; q[t.v] = 1; p++; continue; }
        if (t.v === 'struct' && !base) { p++; continue; }
        if (base) break;
        const intish = q.unsigned || q.signed || q.long || q.short;
        if (intish && !['int', 'char', 'double'].includes(t.v)) break;
        if (Object.hasOwn(NAMED, t.v)) base = NAMED[t.v];
        else if (structs[t.v]) base = structs[t.v];
        else if (t.v === 'WebServer' || t.v === 'Servo') base = OBJ(t.v);
        else if (t.v === 'IPAddress') base = IPT;
        else break;
        p++;
      }
      if (!base && !(q.unsigned || q.signed || q.long || q.short)) {
        if ((q.const || q.static || q.constexpr) && peek().t === 'i') bad(first.l, '`' + peek().v + '` isn\'t a type. Write one like int before the name.');
        bad(first.l, 'expected a type like int but found `' + show(first) + '`');
      }
      if (q.short) base = q.unsigned ? T.u16 : T.i16;
      else if (q.ll) base = T.i64;
      else if (base === T.char) base = q.unsigned ? T.u8 : q.signed ? T.i8 : T.char;
      else if (base !== T.double && (q.unsigned || q.signed || q.long)) base = q.unsigned ? T.u32 : T.int;
      if (is('*')) {
        const l = next().l;
        if (base !== T.char) bad(l, 'pointers (*) aren\'t supported in this simulator, except const char* for text');
        base = T.cstr;
        eat('const');
        q.const = 0;
      }
      return { ty: base, konst: !!(q.const || q.constexpr), stat: !!q.static };
    }

    /* Expressions */
    const BIN = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
    const ASG = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
    function expr() {
      let e = assign();
      while (is(',')) { const l = next().l; e = { e: 'comma', a: e, b: assign(), l }; }
      return e;
    }
    function assign() {
      const a = cond();
      const t = peek();
      if (t.t === 'p' && ASG.has(t.v)) { p++; return { e: 'asg', op: t.v.slice(0, -1), a, b: is('{') ? init() : assign(), l: t.l }; }
      return a;
    }
    function cond() {
      const c = bin(1);
      if (!is('?')) return c;
      const l = next().l, a = assign();
      need(':');
      return { e: 'cond', c, a, b: assign(), l };
    }
    function bin(min) {
      let a = unary();
      for (;;) {
        const t = peek(), pr = t.t === 'p' && BIN[t.v];
        if (!pr || pr < min) return a;
        p++;
        a = { e: 'bin', op: t.v, a, b: bin(pr + 1), l: t.l };
      }
    }
    function unary() {
      const t = peek();
      if (t.t === 'p') {
        if (t.v === '++' || t.v === '--') { p++; return { e: 'inc', op: t.v[0], pre: 1, a: unary(), l: t.l }; }
        if ('-+!~'.includes(t.v)) { p++; return { e: 'un', op: t.v, a: unary(), l: t.l }; }
        if (t.v === '*' || t.v === '&') bad(t.l, 'pointers (' + t.v + ') aren\'t supported in this simulator');
        if (t.v === '(' && isType(1) && !is('(', 2)) {
          const save = p;
          p++;
          const ty = type();
          if (eat(')')) return { e: 'cast', ty: ty.ty, a: unary(), l: t.l };
          p = save;
        }
      }
      if (t.t === 'i' && t.v === 'sizeof') {
        p++;
        need('(');
        let r;
        if (isType()) r = { e: 'sizeof', ty: type().ty, l: t.l };
        else r = { e: 'sizeof', a: expr(), l: t.l };
        need(')');
        return r;
      }
      return postfix(primary());
    }
    function args() {
      const out = [];
      if (eat(')')) return out;
      do out.push(assign()); while (eat(','));
      need(')');
      return out;
    }
    function postfix(e) {
      for (;;) {
        const t = peek();
        if (t.t !== 'p') return e;
        if (t.v === '(') { p++; e = { e: 'call', f: e, args: args(), l: t.l }; }
        else if (t.v === '[') { p++; e = { e: 'idx', a: e, i: expr(), l: t.l }; need(']'); }
        else if (t.v === '.') { p++; e = { e: 'mem', a: e, n: ident('a name after the dot').v, l: t.l }; }
        else if (t.v === '->') bad(t.l, 'pointers (->) aren\'t supported in this simulator. Use a dot.');
        else if (t.v === '++' || t.v === '--') { p++; e = { e: 'inc', op: t.v[0], a: e, l: t.l }; }
        else return e;
      }
    }
    function primary() {
      const t = next();
      if (t.t === 'n') return { e: 'num', v: t.v, ty: t.ty, l: t.l };
      if (t.t === 's') { let v = t.v; while (peek().t === 's') v += next().v; return { e: 'str', v, l: t.l }; }
      if (t.t === 'i') {
        if (t.v === 'true' || t.v === 'false') return { e: 'num', v: t.v === 'true' ? 1 : 0, ty: T.bool, l: t.l };
        if (t.v === 'static_cast') { need('<'); const ty = type().ty; need('>'); need('('); const a = expr(); need(')'); return { e: 'cast', ty, a, l: t.l }; }
        if (t.v === 'new' || t.v === 'delete') bad(t.l, '`' + t.v + '` isn\'t supported in this simulator');
        if (t.v === 'std') bad(t.l, 'std:: isn\'t available in this simulator. Arduino code uses String and plain arrays.');
        if (is('(') && Object.hasOwn(NAMED, t.v) && t.v !== 'String') { p++; const a = expr(); need(')'); return { e: 'cast', ty: NAMED[t.v], a, l: t.l }; }
        return { e: 'id', n: t.v, l: t.l };
      }
      if (t.v === '(') { const e = expr(); need(')'); return e; }
      if (t.v === '[') {
        eat('&') || eat('=');
        need(']');
        const ps = is('(') ? (p++, params()) : [];
        return { e: 'lam', params: ps, body: block(), l: t.l };
      }
      if (t.t === 'e') bad(toks[p - 2] ? toks[p - 2].l : t.l, 'the code ends too early. Is a } or ) missing?');
      const prev = toks[p - 2];
      if (t.v === ')' || t.v === ';' || t.v === '}' || t.v === ']') bad(prev.l, 'something is missing after `' + show(prev) + '`');
      bad(t.l, 'didn\'t expect `' + show(t) + '` here');
    }
    function init() {
      if (!is('{')) return assign();
      const l = next().l, items = [];
      while (!is('}')) { items.push(init()); if (!eat(',')) break; }
      need('}');
      return { e: 'list', items, l };
    }

    /* Statements */
    function params() {
      const ps = [];
      if (eat(')')) return ps;
      if (is('void') && is(')', 1)) { p += 2; return ps; }
      do {
        const l = peek().l, ty = type();
        let ref = false;
        if (is('&')) {
          p++;
          if (!ty.konst && ty.ty.k !== 'struct') bad(l, 'reference parameters (&) only work for structs in this simulator. Return the value instead.');
          ref = true;
        }
        const n = peek().t === 'i' ? next().v : '';
        let t = ty.ty;
        if (eat('[')) { if (!is(']')) expr(); need(']'); t = { k: 'arr', of: t, len: null, n: t.n + '[]' }; }
        ps.push({ n, ty: t, ref, konst: ty.konst, def: eat('=') ? assign() : null, l });
      } while (eat(','));
      need(')');
      return ps;
    }
    function declRest(ty, nameTok) {
      // After "int x": arrays, values and more names separated by commas.
      const vars = [];
      let nm = nameTok;
      for (;;) {
        const v = { n: nm.v, l: nm.l, dims: [], ty: ty.ty, konst: ty.konst, stat: ty.stat, init: null, args: null };
        while (eat('[')) { v.dims.push(is(']') ? null : cond()); need(']'); }
        if (eat('=')) v.init = init();
        else if (is('{')) v.init = init();
        else if (is('(')) { p++; v.args = args(); }
        vars.push(v);
        if (!eat(',')) break;
        nm = ident('a name');
      }
      if (peek().t === 'i' && toks[p - 1].l === peek().l && toks[p - 1].t === 'i') bad(peek().l, 'names can\'t have spaces: `' + toks[p - 1].v + ' ' + peek().v + '`');
      need(';');
      return { s: 'decl', vars, l: nameTok.l };
    }
    function block() {
      const l = peek().l;
      need('{');
      const body = [];
      while (!is('}')) {
        if (peek().t === 'e') bad(l, 'this { never gets its closing }');
        body.push(stmt());
      }
      p++;
      return { s: 'block', body, l };
    }
    function stmt() {
      const t = peek();
      if (is('{')) return block();
      if (eat(';')) return { s: 'empty', l: t.l };
      if (t.t === 'i') {
        switch (t.v) {
          case 'if': {
            p++; need('(', 'after if'); const c = expr(); need(')');
            if (is(';')) bad(t.l, 'remove the ; after if (...), it makes the if do nothing');
            const a = stmt(); return { s: 'if', c, a, b: eat('else') ? stmt() : null, l: t.l };
          }
          case 'else': return bad(t.l, 'this else has no if before it. Check the { and } above.');
          case 'while': { p++; need('(', 'after while'); const c = expr(); need(')'); return { s: 'while', c, a: stmt(), l: t.l }; }
          case 'do': {
            p++; const a = stmt(); if (!eat('while')) bad(peek().l, 'do { } needs while (...) after it');
            need('('); const c = expr(); need(')'); need(';'); return { s: 'do', c, a, l: t.l };
          }
          case 'for': {
            p++; need('(', 'after for');
            if (isType()) {
              const save = p, ty = type();
              eat('&');
              if (peek().t === 'i' && is(':', 1)) { const n = next().v; p++; const of = expr(); need(')'); return { s: 'each', ty: ty.ty, n, of, a: stmt(), l: t.l }; }
              p = save;
            }
            let i = null;
            if (!eat(';')) { if (isType()) { const ty = type(); i = declRest(ty, ident('a name')); } else { i = { s: 'expr', x: expr(), l: t.l }; need(';'); } }
            const c = is(';') ? null : expr(); need(';', '(a for loop has 3 parts split by ;)');
            const u = is(')') ? null : expr(); need(')');
            return { s: 'for', i, c, u, a: stmt(), l: t.l };
          }
          case 'switch': {
            p++; need('('); const v = expr(); need(')'); need('{');
            const cases = [];
            while (!is('}')) {
              if (peek().t === 'e') bad(t.l, 'this switch never gets its closing }');
              if (eat('case')) { const c = cond(); need(':'); cases.push({ c, body: [] }); }
              else if (eat('default')) { need(':'); cases.push({ c: null, body: [] }); }
              else { if (!cases.length) bad(peek().l, 'code in a switch must come after a case'); cases[cases.length - 1].body.push(stmt()); }
            }
            p++;
            return { s: 'switch', v, cases, l: t.l };
          }
          case 'return': { p++; const x = is(';') ? null : expr(); need(';'); return { s: 'ret', x, l: t.l }; }
          case 'break': case 'continue': p++; need(';'); return { s: t.v, l: t.l };
        }
        if (t.v === 'enum') return enumDecl();
        if (isType()) {
          const ty = type();
          eat('&');
          const nm = ident('a name');
          if (is('(') && (is(')', 1) || ty.ty === T.void)) bad(nm.l, nm.v + '() starts inside another function. Add the missing } above it.');
          return declRest(ty, nm);
        }
        if (peek(1).t === 'i' && !Object.hasOwn(CLASSES, t.v)) bad(t.l, '`' + t.v + '` isn\'t a type I know. Check the spelling (capitals matter).');
      }
      const x = expr();
      need(';');
      return { s: 'expr', x, l: t.l };
    }
    function enumDecl() {
      const l = next().l;
      eat('class');
      if (peek().t === 'i') NAMEDX(next().v);
      need('{');
      const items = [];
      while (!is('}')) { const n = ident('a name').v; items.push({ n, v: eat('=') ? cond() : null }); if (!eat(',')) break; }
      need('}'); need(';');
      return { s: 'enum', items, l };
    }
    const NAMEDX = n => { structs[n] = T.int; };
    function structDecl() {
      next();
      const nt = ident('a name');
      const st = structs[nt.v] = { k: 'struct', n: nt.v, fields: [], methods: Object.create(null), ctor: null, l: nt.l, size: 4 };
      need('{');
      while (!is('}')) {
        const t = peek();
        if (t.t === 'e') bad(nt.l, 'this ' + nt.v + ' never gets its closing }');
        if ((is('public') || is('private') || is('protected')) && is(':', 1)) { p += 2; continue; }
        if (is(nt.v) && is('(', 1)) {
          p += 2;
          const ps = params(), inits = [];
          if (eat(':')) do { const f = ident('a field name'); if (!eat('(')) need('{'); const v = expr(); if (!eat(')')) need('}'); inits.push({ n: f.v, v, l: f.l }); } while (eat(','));
          st.ctor = { params: ps, inits, body: block(), l: t.l };
          continue;
        }
        const ty = type(), name = ident('a name');
        if (eat('(')) { const ps = params(); eat('const'); st.methods[name.v] = { n: name.v, ret: ty.ty, params: ps, body: block(), l: name.l }; }
        else st.fields.push(...declRest(ty, name).vars);
      }
      p++;
      need(';');
      return st;
    }

    const prog = { fns: [], items: [], structs: [] };
    while (peek().t !== 'e') {
      const t = peek();
      if (eat(';')) continue;
      if (is('struct') || is('class')) { if (is('{', 2)) { prog.structs.push(structDecl()); continue; } }
      if (is('enum')) { prog.items.push(enumDecl()); continue; }
      if (is('using')) { while (!eat(';')) if (next().t === 'e') bad(t.l, 'missing ;'); continue; }
      if (is('}')) bad(t.l, 'there\'s one } too many here');
      if (t.t !== 'i') bad(t.l, 'didn\'t expect `' + show(t) + '` here');
      if (!isType()) {
        if (is('(', 1) || is('.', 1) || is('=', 1)) bad(t.l, 'code like `' + t.v + '` must go inside setup() or loop()');
        bad(t.l, '`' + t.v + '` isn\'t a type I know. Check the spelling (capitals matter).');
      }
      const ty = type(), name = ident('a name');
      const isCtor = ty.ty.k === 'obj';
      if (is('(') && !isCtor && (is(')', 1) || isType(1) || (peek(1).t === 'i' && (Object.hasOwn(NAMED, peek(1).v) || structs[peek(1).v])))) {
        p++;
        const ps = params();
        if (eat(';')) continue; // a prototype
        prog.fns.push({ n: name.v, ret: ty.ty, params: ps, body: block(), l: name.l });
      } else prog.items.push(declRest(ty, name));
    }
    return prog;
  }

  /* ---------- Turns the tree into JavaScript, checking types on the way ---------- */
  function compile(src) {
    const headers = {}, structs = Object.create(null);
    const prog = parse(tokenize(src, headers), structs);
    let uid = 0;
    const statics = [];
    const globals = Object.create(null), fns = Object.create(null);
    let scopes = [globals], self = null, retT = null;
    const lookup = n => { for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i][n]) return scopes[i][n]; return null; };
    const declare = (n, ty, o, l) => {
      const s = scopes[scopes.length - 1];
      if (s[n]) bad(l, '`' + n + '` already exists. Pick another name, or drop the type to change its value.');
      return (s[n] = Object.assign({ js: 'v' + (uid++) + '_' + n, ty }, o));
    };
    const Q = JSON.stringify;
    const same = (a, b) => a === b || (a.k === b.k && a.n === b.n);

    // Wraps a number so it behaves like the C++ type (uint8_t goes 255 -> 0, ints lose their decimals...).
    function wrapNum(js, from, to) {
      if (from === to) return js;
      if (to === T.double) return js;
      if (to === T.float) return 'Math.fround(' + js + ')';
      if (to === T.bool) return '(' + js + '?1:0)';
      if (to === T.int) return '(' + js + '|0)';
      if (to === T.u32) return '(' + js + '>>>0)';
      if (to === T.i64) return 'Math.trunc(' + js + ')';
      if (to === T.u8) return '(' + js + '&255)';
      if (to === T.u16) return '(' + js + '&65535)';
      if (to === T.i16) return '(' + js + '<<16>>16)';
      return '(' + js + '<<24>>24)'; // char, int8_t
    }
    function conv(x, to, l) {
      const f = x.ty;
      if (to === T.auto) return x.js;
      if (num(f) && num(to)) return wrapNum(x.js, f, to);
      if (to.k === 'str') {
        if (f.k === 'str' || f.k === 'cstr') return x.js;
        if (num(f)) return text(x, l);
      }
      if (to.k === 'cstr') {
        if (f.k === 'cstr') return x.js;
        if (f.k === 'str') bad(l, 'this needs plain text, not a String. Add .c_str() after the String.');
        if (f === T.char) bad(l, 'single quotes make one character. Use double quotes for text.');
      }
      if (num(to)) {
        if (f.k === 'str') bad(l, 'a String can\'t go into ' + aan(to.n) + '. Use .toInt() or .toFloat().');
        if (f.k === 'cstr') bad(l, to === T.char ? 'a char holds one character in single quotes, like \'A\'. Use String for text.' : 'text can\'t go into ' + aan(to.n) + '. Use String for text.');
        if (f.k === 'void') bad(l, 'this function gives nothing back (void), so there\'s no value to use');
      }
      if (to.k === 'struct' && f.k === 'struct' && f.n === to.n) return '$.clone(' + x.js + ')';
      if (to.k === 'arr' && f.k === 'arr' && same(to.of, f.of)) return x.js;
      if (to.k === 'fn' && f.k === 'fn') return x.js;
      if (to.k === 'ip' && f.k === 'ip') return x.js;
      bad(l, 'can\'t turn ' + aan(f.n) + ' into ' + aan(to.n));
    }
    const aan = n => (/^[aeiou]/i.test(n) ? 'an ' : 'a ') + n;
    // A value as text, the way Serial.print shows it.
    function text(x, l, fmt) {
      const t = x.ty;
      if (t.k === 'str' || t.k === 'cstr') return x.js;
      if (t === T.char && !fmt) return 'String.fromCharCode(' + x.js + '&255)';
      if (t.k === 'flt') return '$.flt(' + x.js + ',' + (fmt || 2) + ')';
      if (t.k === 'int') return fmt ? '$.base(' + x.js + ',' + fmt + ')' : 'String(' + x.js + ')';
      if (t.k === 'ip') return x.js;
      if (t.k === 'void') bad(l, 'this function gives nothing back (void), so there\'s nothing to print');
      bad(l, 'can\'t print ' + aan(t.n) + (t.k === 'arr' ? '. Loop over it and print each item.' : '. Print its parts instead.'));
    }
    const cond = (x, l) => {
      if (num(x.ty) || x.ty.k === 'cstr') return x.js;
      if (x.ty.k === 'obj') return 'true';
      bad(l, 'can\'t use ' + aan(x.ty.n) + ' as a true/false check');
    };
    const count = (name, a, lo, hi, l) => {
      if (a.length < lo || a.length > hi) bad(l, name + '() needs ' + (lo === hi ? lo : lo + ' to ' + hi) + ' value' + (hi === 1 ? '' : 's') + ', but got ' + a.length);
    };
    const promote = t => t === T.i64 || t === T.u32 ? t : T.int;
    function arith(a, b) {
      if (a.k === 'flt' || b.k === 'flt') return a === T.double || b === T.double ? T.double : T.float;
      a = promote(a); b = promote(b);
      return a === T.i64 || b === T.i64 ? T.i64 : a === T.u32 || b === T.u32 ? T.u32 : T.int;
    }

    function binary(op, a, b, l) {
      const ta = a.ty, tb = b.ty;
      if (op === '&&' || op === '||') return { js: '((' + cond(a, l) + ')' + op + '(' + cond(b, l) + ')?1:0)', ty: T.bool };
      const txt = t => t.k === 'str' || t.k === 'cstr';
      if (ta.k === 'str' || tb.k === 'str') {
        if (op === '+') return { js: '(' + text(a, l) + '+' + text(b, l) + ')', ty: T.String };
        if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
          if (!txt(ta) || !txt(tb)) bad(l, 'can\'t compare a String with ' + aan((txt(ta) ? tb : ta).n) + '. Text needs double quotes.');
          return { js: '(' + a.js + (op === '==' ? '===' : op === '!=' ? '!==' : op) + b.js + '?1:0)', ty: T.bool };
        }
        bad(l, 'Strings can\'t use ' + op);
      }
      if (ta.k === 'cstr' || tb.k === 'cstr') {
        if (op === '+') bad(l, 'plain text in quotes can\'t be joined with +. Start with String: String("Score: ") + 5');
        if (ta.k === tb.k) bad(l, 'comparing plain text with ' + op + ' doesn\'t work in C++. Make one of them a String.');
        bad(l, 'can\'t use ' + op + ' on text and a number');
      }
      if (!num(ta) || !num(tb)) bad(l, 'can\'t use ' + op + ' on ' + aan(ta.n) + ' and ' + aan(tb.n));
      if (op === '<<' || op === '>>') {
        const r = promote(ta);
        const js = op === '<<' ? '(' + a.js + '<<' + b.js + ')' : r === T.u32 ? '(' + a.js + '>>>' + b.js + ')' : '(' + a.js + '>>' + b.js + ')';
        return { js: r === T.u32 ? '(' + js + '>>>0)' : js, ty: r };
      }
      const r = arith(ta, tb), x = wrapNum(a.js, promoteFrom(ta), r), y = wrapNum(b.js, promoteFrom(tb), r);
      if (['==', '!=', '<', '>', '<=', '>='].includes(op)) return { js: '(' + x + (op === '==' ? '===' : op === '!=' ? '!==' : op) + y + '?1:0)', ty: T.bool };
      if (r.k === 'flt') {
        if ('%&|^'.includes(op)) bad(l, op + ' only works on whole numbers' + (op === '%' ? '. Use fmod or an int.' : ''));
        return { js: r === T.float ? 'Math.fround(' + x + op + y + ')' : '(' + x + op + y + ')', ty: r };
      }
      if (op === '/' || op === '%') return { js: wrapNum('$.' + (op === '/' ? 'div' : 'mod') + '(' + x + ',' + y + ',' + l + ')', null, r), ty: r };
      if (op === '*' && r !== T.i64) return { js: wrapNum('Math.imul(' + x + ',' + y + ')', T.int, r), ty: r };
      return { js: wrapNum('(' + x + op + y + ')', null, r), ty: r };
    }
    // Small ints already fit in an int, so no wrapping is needed.
    const promoteFrom = t => t.k === 'int' && t.size < 4 ? T.int : t;

    // Something that can be changed: { obj, key } or a plain variable.
    function lval(e, change) {
      if (e.e === 'id') {
        const v = lookup(e.n);
        if (v) {
          if (change && v.konst) bad(e.l, '`' + e.n + '` is const, so it can\'t change');
          if (v.enumv) bad(e.l, '`' + e.n + '` can\'t change');
          return { js: v.js, ty: v.ty };
        }
        const f = self && self.fields.find(x => x.n === e.n);
        if (f) { if (change && f.konst) bad(e.l, '`' + e.n + '` is const, so it can\'t change'); return { js: 'self.' + e.n, ty: fieldType(f) }; }
        if (Object.hasOwn(CONSTS, e.n)) bad(e.l, '`' + e.n + '` is built in, so it can\'t change. Pick another name.');
        unknown(e.n, e.l);
      }
      if (e.e === 'idx') {
        const a = expr(e.a);
        if (change && e.a.e === 'id') lval(e.a, a.ty.k === 'arr');
        if (a.ty.k !== 'arr') bad(e.l, a.ty.k === 'str' || a.ty.k === 'cstr' ? 'single letters of text can\'t be changed in this simulator' : 'only arrays can use [ ]');
        return { obj: a.js, key: '$.ix(' + a.js + ',' + conv(expr(e.i), T.int, e.l) + ',' + e.l + ')', ty: a.ty.of };
      }
      if (e.e === 'mem') {
        const a = expr(e.a);
        if (a.ty.k === 'struct') {
          const f = a.ty.fields.find(x => x.n === e.n);
          if (!f) bad(e.l, a.ty.n + ' has no `' + e.n + '`');
          if (change && e.a.e === 'id' && e.a.n !== 'this') lval(e.a, true);
          return { js: a.js + '.' + e.n, ty: fieldType(f) };
        }
      }
      bad(e.l, 'only variables can be changed with = here');
    }
    function unknown(n, l) {
      const all = Object.keys(FUNCS).concat(Object.keys(SAMETYPE), Object.keys(CONSTS), Object.keys(CLASSES), Object.keys(fns));
      scopes.forEach(s => all.push(...Object.keys(s)));
      const c = all.find(x => x.toLowerCase() === n.toLowerCase());
      bad(l, '`' + n + '` was not declared' + (c ? '. Did you mean `' + c + '`? Capitals matter.' : '. Check the spelling, or create it first.'));
    }
    const fieldType = f => f.full || (f.full = arrType(f));
    function store(t, val) { return t.obj ? t.obj + '[' + t.key + ']=' + val('') : t.js + '=' + val(''); }

    function builtinObj(n, l) {
      if (NEEDS[n] && !headers[NEEDS[n]]) bad(l, '`' + n + '` needs #include <' + NEEDS[n] + '> at the top');
      return OBJ(n);
    }
    function callUser(name, f, args, l, js) {
      const min = f.params.filter(q => !q.def).length;
      count(name, args, min, f.params.length, l);
      const a = f.params.map((q, i) => i < args.length ? (q.ref && q.ty.k === 'struct' ? expr(args[i]).js : conv(expr(args[i]), q.ty, args[i].l || l)) : conv(expr(q.def), q.ty, l));
      return { js: js + '(' + a.join(',') + ')', ty: f.ret };
    }
    function call(e) {
      const l = e.l, f = e.f;
      if (f.e === 'id') {
        const n = f.n;
        if (self && self.methods[n]) return callUser(n, self.methods[n], e.args, l, 'self.$' + n);
        if (fns[n]) return callUser(n, fns[n], e.args, l, fns[n].js);
        if (lookup(n)) bad(l, '`' + n + '` is a variable, not a function');
        if (structs[n] && structs[n].k === 'struct') return { js: make(structs[n], e.args, l), ty: structs[n] };
        const a = e.args.map(expr);
        if (n === 'String') {
          count(n, a, 0, 2, l);
          if (!a.length) return { js: '""', ty: T.String };
          return { js: '(' + text(a[0], l, a[1] && conv(a[1], T.int, l)) + ')', ty: T.String };
        }
        if (n === 'F') { count(n, a, 1, 1, l); return a[0]; }
        if (n === 'printf') bad(l, 'use Serial.printf(...) on an ESP32');
        if (Object.hasOwn(SAMETYPE, n)) {
          count(n, a, SAMETYPE[n], SAMETYPE[n], l);
          const t = a.map(x => { if (!num(x.ty)) bad(l, n + '() needs numbers'); return x.ty; }).reduce((x, y) => arith(x, y), T.int);
          return { js: '$.' + n + '(' + a.map(x => wrapNum(x.js, promoteFrom(x.ty), t)).join(',') + ')', ty: t };
        }
        if (Object.hasOwn(FUNCS, n)) {
          const F = FUNCS[n];
          count(n, a, F[1], F[2], l);
          const js = a.map((x, i) => {
            const w = F[3] && F[3][i];
            if (w === 'f') { if (x.ty.k !== 'fn') bad(l, 'give ' + n + ' the function\'s name, without ( )'); return x.js; }
            if (w === 's') return conv(x, T.cstr, l);
            if (!num(x.ty)) bad(l, n + '() needs a number here, not ' + aan(x.ty.n));
            return F[0] === D || n === 'round' ? x.js : conv(x, n === 'delay' ? T.u32 : T.i64, l);
          });
          if (F[0] === D) return { js: 'Math.' + (n === 'fabs' ? 'abs' : n) + '(' + js.join(',') + ')', ty: D };
          return { js: '$.' + n + '(' + js.concat(l).join(',') + ')', ty: F[0] };
        }
        unknown(n, l);
      }
      if (f.e !== 'mem') bad(l, 'this isn\'t a function');
      const isThis = f.a.e === 'id' && f.a.n === 'this';
      const o = isThis ? { js: 'self', ty: self } : expr(f.a), n = f.n;
      if (o.ty.k === 'struct') {
        if (!o.ty.methods[n]) bad(l, o.ty.n + ' has no function called ' + n);
        return callUser(n, o.ty.methods[n], e.args, l, o.js + '.$' + n);
      }
      const table = o.ty.k === 'str' ? STRM : o.ty.k === 'obj' ? CLASSES[o.ty.n] : o.ty.k === 'ip' ? CLASSES.IPAddress : null;
      if (!table) bad(l, aan(o.ty.n) + ' has no functions, so .' + n + '() doesn\'t work' + (o.ty.k === 'cstr' ? '. Use String for text.' : ''));
      const nice = o.ty.k === 'obj' ? o.ty.n : 'String';
      if (!Object.hasOwn(table, n)) {
        const c = Object.keys(table).find(x => x.toLowerCase() === n.toLowerCase());
        bad(l, nice + ' has no ' + n + '()' + (c ? '. Did you mean ' + c + '? Capitals matter.' : ' in this simulator'));
      }
      const F = table[n], a = e.args.map(expr);
      count((o.ty.k === 'obj' ? nice + '.' : '.') + n, a, F[1], F[2], l);
      if (o.ty.k === 'ip') return { js: o.js, ty: T.String };
      if (o.ty.k === 'str') {
        const js = a.map((x, i) => x.ty.k === 'int' && x.ty !== T.char && n !== 'concat' ? x.js : text(x, l));
        if (F[3]) {
          const t = lval(f.a, true);
          const cur = t.obj ? t.obj + '[' + t.key + ']' : t.js;
          return { js: '(' + store(t, () => '$.s_' + n + '(' + [cur].concat(js).join(',') + ')') + ')', ty: T.void };
        }
        return { js: '$.s_' + n + '(' + [o.js].concat(js).join(',') + ')', ty: F[0] };
      }
      let js;
      if (n === 'print' || n === 'println') js = a.length ? [text(a[0], l, a[1] && conv(a[1], T.int, l))] : ['""'];
      else if (n === 'printf') {
        const kinds = a.slice(1).map(x => {
          if (x.ty.k === 'str') bad(l, 'printf can\'t take a String for %s. Add .c_str() after it.');
          if (!num(x.ty) && x.ty.k !== 'cstr') bad(l, 'printf can\'t print ' + aan(x.ty.n));
          return x.ty.k === 'cstr' ? 's' : x.ty.k === 'flt' ? 'f' : 'd';
        }).join('');
        js = [conv(a[0], T.cstr, l), Q(kinds), '[' + a.slice(1).map(x => x.js) + ']', l];
      } else js = a.map(x => x.ty === T.char && n === 'readStringUntil' ? 'String.fromCharCode(' + x.js + ')' : x.js);
      if (o.ty.n === 'WebServer') {
        if (n === 'on' || n === 'onNotFound') { if (a[a.length - 1].ty.k !== 'fn') bad(l, 'give server.' + n + ' the function\'s name, without ( )'); }
        if (n === 'on') js = [js[0], js[js.length - 1]];
        if (n === 'send' && a[2]) js[2] = text(a[2], l);
      }
      if (o.ty.n === 'WiFi' && (n === 'begin' || n === 'softAP')) js = a.map(x => conv(x, x.ty.k === 'str' ? T.String : T.cstr, l));
      return { js: o.js + '.' + n + '(' + js.join(',') + ')', ty: F[0] };
    }

    function expr(e) {
      const l = e.l;
      switch (e.e) {
        case 'num': return { js: String(e.v), ty: e.ty };
        case 'str': return { js: Q(e.v), ty: T.cstr };
        case 'id': {
          const v = lookup(e.n);
          if (v) return { js: v.js, ty: v.ty };
          if (self) {
            const f = self.fields.find(x => x.n === e.n);
            if (f) return { js: 'self.' + e.n, ty: fieldType(f) };
          }
          if (fns[e.n]) return { js: fns[e.n].js, ty: T.fn };
          if (e.n === 'PI') return { js: 'Math.PI', ty: D };
          if (Object.hasOwn(CONSTS, e.n)) return { js: String(CONSTS[e.n]), ty: T.int };
          if (e.n === 'Serial' || e.n === 'WiFi' || e.n === 'ESP') return { js: '$.' + e.n, ty: builtinObj(e.n, l) };
          if (e.n === 'this' && self) bad(l, 'use the field\'s name on its own instead of this');
          return unknown(e.n, l);
        }
        case 'comma': return { js: '(' + expr(e.a).js + ',' + expr(e.b).js + ')', ty: expr(e.b).ty };
        case 'un': {
          const a = expr(e.a);
          if (e.op === '!') return { js: '(' + cond(a, l) + '?0:1)', ty: T.bool };
          if (!num(a.ty)) bad(l, 'can\'t use ' + e.op + ' on ' + aan(a.ty.n));
          if (a.ty.k === 'flt') { if (e.op === '~') bad(l, '~ only works on whole numbers'); return { js: '(' + e.op + ' ' + a.js + ')', ty: a.ty }; }
          const r = promote(a.ty);
          return { js: wrapNum('(' + e.op + ' ' + a.js + ')', null, r), ty: r };
        }
        case 'cast': return { js: conv(expr(e.a), e.ty, l), ty: e.ty };
        case 'sizeof': {
          const t = e.ty || expr(e.a).ty;
          if (t.k === 'arr' && t.len == null) bad(l, 'sizeof doesn\'t work on an array parameter in C++. Pass the length as another parameter.');
          const size = x => x.k === 'arr' ? x.len * size(x.of) : x.k === 'struct' ? x.fields.reduce((s, f) => s + size(fieldType(f)), 0) : x.size || 4;
          return { js: String(size(t)), ty: T.u32 };
        }
        case 'bin': return binary(e.op, expr(e.a), expr(e.b), l);
        case 'cond': {
          const a = expr(e.a), b = expr(e.b);
          const t = same(a.ty, b.ty) ? a.ty : num(a.ty) && num(b.ty) ? arith(a.ty, b.ty) : a.ty.k === 'str' || b.ty.k === 'str' ? T.String : bad(l, 'both sides of ? : must be the same kind of value');
          return { js: '(' + cond(expr(e.c), l) + '?' + conv(a, t, l) + ':' + conv(b, t, l) + ')', ty: t };
        }
        case 'idx': {
          const a = expr(e.a);
          if (a.ty.k === 'str' || a.ty.k === 'cstr') return { js: '$.s_charAt(' + a.js + ',' + conv(expr(e.i), T.int, l) + ')', ty: T.char };
          const t = lval(e, false);
          return { js: t.obj + '[' + t.key + ']', ty: t.ty };
        }
        case 'mem': {
          const a = e.a.e === 'id' && e.a.n === 'this' ? null : expr(e.a);
          if (a && a.ty.k !== 'struct') bad(l, a.ty.k === 'obj' || a.ty.k === 'str' ? '.' + e.n + ' needs ( ) after it' : aan(a.ty.n) + ' has no .' + e.n);
          if (a && a.ty.methods[e.n]) bad(l, '.' + e.n + ' needs ( ) after it');
          const t = lval(e, false);
          return { js: t.js, ty: t.ty };
        }
        case 'call': return call(e);
        case 'lam': return { js: fnBody(e.params, e.body, T.void, true), ty: T.fn };
        case 'asg': {
          const t = lval(e.a, true);
          if (t.ty.k === 'arr') bad(l, 'a whole array can\'t be replaced with =. Change its items one by one.');
          if (e.b.e === 'list') return { js: '(' + store(t, () => initList(t.ty, e.b, l)) + ')', ty: t.ty };
          const b = expr(e.b);
          if (!e.op) return { js: '(' + store(t, () => conv(b, t.ty, l)) + ')', ty: t.ty };
          return change(t, cur => conv(binary(e.op, { js: cur, ty: t.ty }, b, l), t.ty, l), false);
        }
        case 'inc': {
          const t = lval(e.a, true);
          if (!num(t.ty)) bad(l, e.op + e.op + ' only works on numbers');
          return change(t, cur => conv(binary(e.op, { js: cur, ty: t.ty }, { js: '1', ty: T.int }, l), t.ty, l), !e.pre);
        }
        case 'list': bad(l, '{ } lists only work when you create an array or struct');
      }
    }
    function change(t, fn, old) {
      if (t.obj) return { js: old ? '((o,k,q)=>(q=o[k],o[k]=' + fn('q') + ',q))(' + t.obj + ',' + t.key + ')' : '((o,k)=>o[k]=' + fn('o[k]') + ')(' + t.obj + ',' + t.key + ')', ty: t.ty };
      return { js: old ? '((q)=>(' + t.js + '=' + fn('q') + ',q))(' + t.js + ')' : '(' + t.js + '=' + fn(t.js) + ')', ty: t.ty };
    }

    /* Variables */
    function constInt(e, l) {
      const x = expr(e);
      if (x.ty.k !== 'int') bad(l, 'an array size must be a whole number');
      if (/^\d+$/.test(x.js)) return +x.js;
      const val = n => {
        if (n.e === 'num') return n.v;
        if (n.e === 'id') { const v = lookup(n.n); if (v && v.val != null) return v.val; if (Object.hasOwn(CONSTS, n.n)) return CONSTS[n.n]; }
        if (n.e === 'bin') { const a = val(n.a), b = val(n.b); if (n.op === '+') return a + b; if (n.op === '-') return a - b; if (n.op === '*') return a * b; if (n.op === '/') return Math.trunc(a / b); }
        return bad(l, 'an array size must be a fixed number or a const int');
      };
      return val(e);
    }
    function arrType(v) {
      let t = v.ty;
      if (t === T.char && v.dims.length === 1) {
        if (!v.init || v.init.e !== 'str') bad(v.l, 'char arrays only work with text in this simulator, like char name[] = "Bob". Use String instead.');
        return T.cstr;
      }
      for (let i = v.dims.length - 1; i >= 0; i--) {
        let len;
        if (v.dims[i]) len = constInt(v.dims[i], v.l);
        else {
          if (i > 0 || !v.init || v.init.e !== 'list') bad(v.l, '`' + v.n + '[]` needs a size, or a { } list of values');
          len = v.init.items.length;
        }
        if (len > 100000) bad(v.l, 'that array is too big for an ESP32\'s memory');
        t = { k: 'arr', of: t, len, n: t.n + '[]' };
      }
      return t;
    }
    function make(st, args, l) {
      if (!st.ctor) {
        if (args && args.length) bad(l, st.n + ' has no constructor that takes values');
        return 'new S_' + st.n + '()';
      }
      const c = callUser(st.n, { params: st.ctor.params, ret: st }, args || [], l, 'new S_' + st.n + '().$ctor');
      return c.js;
    }
    function zero(t, l) {
      if (num(t)) return '0';
      if (t.k === 'str' || t.k === 'cstr' || t.k === 'ip') return '""';
      if (t.k === 'arr') return 'Array.from({length:' + t.len + '},()=>' + zero(t.of, l) + ')';
      if (t.k === 'struct') return make(t, [], l);
      if (t.k === 'obj') { builtinObj(t.n, l); return 'new $.' + t.n + '()'; }
      bad(l, 'can\'t make a variable of type ' + t.n);
    }
    function initList(t, e, l) {
      if (e.e !== 'list') return conv(expr(e), t, e.l || l);
      if (t.k === 'arr') {
        if (e.items.length > t.len) bad(l, 'too many values: this array only has room for ' + t.len);
        const items = e.items.map(x => initList(t.of, x, l));
        while (items.length < Math.min(t.len, 1000)) items.push(zero(t.of, l));
        return items.length < t.len ? '$.fill([' + items + '],' + t.len + ')' : '[' + items + ']';
      }
      if (t.k === 'struct') {
        if (t.ctor) return make(t, e.items, l);
        if (e.items.length > t.fields.length) bad(l, 'too many values for ' + t.n);
        return 'Object.assign(new S_' + t.n + '(),{' + e.items.map((x, i) => t.fields[i].n + ':' + initList(fieldType(t.fields[i]), x, l)) + '})';
      }
      if (e.items.length > 1) bad(l, 'only one value fits in ' + aan(t.n));
      return e.items.length ? conv(expr(e.items[0]), t, l) : zero(t, l);
    }
    function declVar(v, target) {
      if (v.ty === T.void) bad(v.l, 'a variable can\'t be void. Pick a type like int.');
      let ty = arrType(v), js;
      if (ty === T.auto) {
        if (!v.init) bad(v.l, 'auto needs a value right away');
        const x = expr(v.init);
        ty = x.ty; js = x.js;
      } else if (v.args) {
        if (ty.k === 'struct') js = make(ty, v.args, v.l);
        else if (ty.k === 'obj') { builtinObj(ty.n, v.l); js = 'new $.' + ty.n + '(' + v.args.map(a => expr(a).js) + ')'; }
        else if (v.args.length === 1) js = conv(expr(v.args[0]), ty, v.l);
        else bad(v.l, 'use = to give `' + v.n + '` a value');
      } else if (v.init) js = initList(ty, v.init, v.l);
      else {
        if (v.konst && ty.k !== 'struct') bad(v.l, 'a const needs a value right away');
        js = zero(ty, v.l);
      }
      let val = null;
      if (v.konst && ty.k === 'int' && v.init && v.init.e !== 'list') { try { val = constInt(v.init, v.l); } catch (e) { val = null; } }
      const d = declare(v.n, ty, { konst: v.konst, val }, v.l);
      if (v.stat && target !== 'global') { statics.push('let ' + d.js + ',i' + d.js + '=0;'); return 'if(!i' + d.js + '){i' + d.js + '=1;' + d.js + '=' + js + ';}'; }
      return 'let ' + d.js + '=' + js + ';';
    }
    function enumJs(s) {
      let n = -1;
      return s.items.map(it => {
        n = it.v ? constInt(it.v, s.l) : n + 1;
        const d = declare(it.n, T.int, { konst: true, val: n }, s.l);
        return 'const ' + d.js + '=' + n + ';';
      }).join('');
    }

    /* Statements */
    let depth = 0, sw = 0;
    const scoped = fn => { scopes.push(Object.create(null)); const r = fn(); scopes.pop(); return r; };
    const loopBody = s => { depth++; const save = sw; const r = '{$.tick();' + scoped(() => stmt(s)) + '}'; sw = save; depth--; return r; };
    function stmt(s) {
      switch (s.s) {
        case 'empty': return ';';
        case 'block': return '{' + scoped(() => s.body.map(stmt).join('\n')) + '}';
        case 'decl': return s.vars.map(v => declVar(v)).join('');
        case 'enum': return enumJs(s);
        case 'expr': {
          const x = s.x;
          if (x.e === 'id' && (fns[x.n] || Object.hasOwn(FUNCS, x.n))) bad(s.l, '`' + x.n + '` needs ( ) after it to run');
          if (x.e === 'bin' && x.op === '==') bad(s.l, '== only compares. Use a single = to set a value.');
          return expr(x).js + ';';
        }
        case 'if': return 'if(' + cond(expr(s.c), s.l) + '){' + scoped(() => stmt(s.a)) + '}' + (s.b ? 'else{' + scoped(() => stmt(s.b)) + '}' : '');
        case 'while': return 'while(' + cond(expr(s.c), s.l) + ')' + loopBody(s.a);
        case 'do': { const b = loopBody(s.a); return 'do' + b + 'while(' + cond(expr(s.c), s.l) + ');'; }
        case 'for': return scoped(() => {
          const i = s.i ? stmt(s.i) : '';
          // "let" is outside the for so the update sees the same variable.
          return '{' + i + 'for(;' + (s.c ? cond(expr(s.c), s.l) : '') + ';' + (s.u ? expr(s.u).js : '') + ')' + loopBody(s.a) + '}';
        });
        case 'each': return scoped(() => {
          const of = expr(s.of);
          if (of.ty.k !== 'arr' && of.ty.k !== 'str') bad(s.l, 'for ( : ) needs an array');
          const it = of.ty.k === 'str' ? T.char : of.ty.of, ty = s.ty === T.auto ? it : s.ty;
          const d = declare(s.n, ty, {}, s.l), k = 'k' + (uid++);
          return 'for(const ' + k + ' of ' + (of.ty.k === 'str' ? '$.codes(' + of.js + ')' : of.js) + '){let ' + d.js + '=' + conv({ js: k, ty: it }, ty, s.l) + ';' + loopBody(s.a) + '}';
        });
        case 'switch': {
          const v = expr(s.v);
          if (v.ty.k !== 'int') bad(s.l, 'switch only works with whole numbers and characters. Use if / else if for ' + v.ty.n + '.');
          sw++;
          const js = 'switch(' + v.js + '){' + scoped(() => s.cases.map(c => (c.c ? 'case ' + conv(expr(c.c), T.int, s.l) : 'default') + ':' + c.body.map(stmt).join('\n')).join('\n')) + '}';
          sw--;
          return js;
        }
        case 'ret':
          if (retT === T.void) { if (s.x) bad(s.l, 'a void function can\'t return a value. Change void to a type like int.'); return 'return;'; }
          if (retT === null) return s.x ? 'return ' + expr(s.x).js + ';' : 'return;';
          if (!s.x) bad(s.l, 'this return needs a value (' + retT.n + ')');
          return 'return ' + conv(expr(s.x), retT, s.l) + ';';
        case 'break': if (!depth && !sw) bad(s.l, 'break only works inside a loop or switch'); return 'break;';
        case 'continue': if (!depth) bad(s.l, 'continue only works inside a loop'); return 'continue;';
      }
    }
    function fnBody(params, body, ret, lambda) {
      const saveR = retT, saveD = depth, saveS = sw;
      retT = lambda ? null : ret; depth = 0; sw = 0;
      const r = scoped(() => {
        const ps = params.map(q => declare(q.n || '_' + uid, q.ty, { konst: q.konst }, q.l).js);
        return '(' + ps + ')=>{$.enter();try{' + body.body.map(stmt).join('\n') + (ret !== T.void && num(ret) ? '\nreturn 0;' : '') + '}finally{$.leave();}}';
      });
      retT = saveR; depth = saveD; sw = saveS;
      return '(' + r + ')';
    }

    prog.fns.forEach(f => {
      if (fns[f.n]) bad(f.l, 'there are two functions called ' + f.n);
      if (Object.hasOwn(FUNCS, f.n)) bad(f.l, '`' + f.n + '` is already built in. Pick another name.');
      fns[f.n] = { params: f.params, ret: f.ret, js: 'f_' + f.n };
    });
    ['setup', 'loop'].forEach(n => {
      if (fns[n]) return;
      const c = prog.fns.find(f => f.n.toLowerCase() === n);
      if (fns.main) bad(fns.main.l, 'Arduino code has no main(). Use void setup() and void loop() instead.');
      bad(0, 'every ESP32 program needs void ' + n + '() { }' + (c ? '. You wrote ' + c.n + ', but capitals matter.' : ', even if it\'s empty'));
    });
    // Globals first (in order), so const pins can be used in structs and functions.
    const out = [];
    const items = prog.items.map(s => s.s === 'enum' ? enumJs(s) : s.vars.map(v => { if (fns[v.n]) bad(v.l, '`' + v.n + '` is already a function'); return declVar(v, 'global'); }).join(''));
    prog.structs.forEach(st => {
      const save = self;
      self = st;
      out.push('class S_' + st.n + '{constructor(){const self=this;' + st.fields.map(f => {
        const t = fieldType(f);
        return 'self.' + f.n + '=' + (f.init ? initList(t, f.init, f.l) : zero(t, f.l)) + ';';
      }).join('') + '\n' + Object.values(st.methods).map(m => 'self.$' + m.n + '=' + fnBody(m.params, m.body, m.ret) + ';').join('\n') + '}');
      if (st.ctor) {
        const c = st.ctor, saveR = retT;
        retT = T.void;
        out.push(scoped(() => {
          const ps = c.params.map(q => declare(q.n, q.ty, {}, q.l).js);
          return '$ctor(' + ps + '){const self=this;' + c.inits.map(i => {
            const f = st.fields.find(x => x.n === i.n);
            if (!f) bad(i.l, st.n + ' has no field called ' + i.n);
            return 'self.' + i.n + '=' + conv(expr(i.v), fieldType(f), i.l) + ';';
          }).join('') + '(()=>{' + c.body.body.map(stmt).join('\n') + '})();return self;}';
        }));
        retT = saveR;
      }
      out.push('}');
      self = save;
    });
    const fnJs = prog.fns.map(f => 'const f_' + f.n + '=' + fnBody(f.params, f.body, f.ret) + ';');
    return '"use strict";\n' + statics.join('') + '\n' + out.join('\n') + '\n' + fnJs.join('\n') + '\n' + items.join('\n') + '\nreturn{setup:f_setup,loop:f_loop};';
  }

  /* ---------- The pretend ESP32 ---------- */
  class Stop extends Error {}
  function board(stdin) {
    const pins = {}, events = [], warned = {};
    let now = 0, end = 5e6, out = '', col = 0, held = [], lines = 0, stopped = '', ticks = 0, depth = 0, inIsr = false, seed = 12345;
    let serialOn = false, rx = '', wifiAt = -1, wifiName = '', ap = '', visits = [];
    const t0 = Date.now();
    const fail = (l, m) => { throw new Error((l ? 'Line ' + l + ': ' : '') + m); };

    (stdin || '').split('\n').forEach(line => {
      line = line.trim();
      if (!line) return;
      let at = 0, m;
      if ((m = line.match(/^run\s+(\d+(?:\.\d+)?)\s*s?$/i))) { end = Math.min(120, +m[1]) * 1e6; return; }
      if ((m = line.match(/^at\s+(\d+)\s*(?:ms)?\s+(.*)$/i))) { at = +m[1] * 1000; line = m[2]; }
      if ((m = line.match(/^pin\s+(\d+)\s*=\s*(\d+|high|low)$/i))) events.push({ at, pin: +m[1], v: /high/i.test(m[2]) ? 1 : /low/i.test(m[2]) ? 0 : +m[2] });
      else if ((m = line.match(/^visit\s+(\/\S*)$/i))) events.push({ at, visit: m[1] });
      else events.push({ at, serial: line.replace(/^serial\s/i, '') + '\n' });
    });
    events.sort((a, b) => a.at - b.at);

    const pin = n => pins[n] || (pins[n] = { mode: 0, in: null, out: 0, shown: '' });
    const addLine = s => {
      out += s + '\n';
      if (++lines >= MAX_LINES) { stopped = 'too much output'; throw new Stop(); }
    };
    // Things the board does show up between Serial lines, never in the middle of one.
    const show = s => { if (col) held.push(s); else addLine(s); };
    const stamp = () => '[' + (Math.floor(now / 1e4) / 100).toFixed(2) + 's] ';
    const event = s => show(stamp() + s);
    const warn = s => { if (!warned[s]) { warned[s] = 1; show('⚠️ ' + s); } };
    const write = s => {
      if (!serialOn) { warn('Nothing prints until you call Serial.begin(115200) in setup().'); return; }
      const parts = String(s).replace(/\r/g, '').split('\n');
      parts.forEach((x, i) => {
        out += x;
        if (x) col = 1;
        if (i < parts.length - 1) {
          out += '\n';
          col = 0;
          if (++lines >= MAX_LINES) { stopped = 'too much output'; throw new Stop(); }
          const h = held;
          held = [];
          h.forEach(addLine);
        }
      });
      if (out.length > 60000) { stopped = 'too much output'; throw new Stop(); }
    };
    const level = p => p.in == null ? (p.mode === 5 ? 1 : p.mode === 3 ? (p.out ? 1 : 0) : 0) : p.in > 1 ? (p.in >= 2048 ? 1 : 0) : p.in;
    function advance(us) {
      const to = now + us;
      while (events.length && events[0].at <= to && events[0].at < end) {
        const e = events.shift();
        now = Math.max(now, e.at);
        if (e.serial) rx += e.serial;
        else if (e.visit) visits.push(e.visit);
        else {
          const p = pin(e.pin), was = level(p);
          p.in = e.v;
          const is = level(p);
          if (p.isr && !inIsr && is !== was && (p.when === 3 || (p.when === 1) === (is === 1))) {
            inIsr = true;
            try { p.isr(); } finally { inIsr = false; }
          }
        }
      }
      now = Math.max(now, to);
      if (now >= end) throw new Stop();
    }
    const okPin = (n, l, output) => {
      if (n < 0 || n > 39 || n === 20 || n === 24 || (n >= 28 && n <= 31)) fail(l, 'an ESP32 has no GPIO ' + n);
      if (n >= 6 && n <= 11) warn('GPIO ' + n + ' is used by the ESP32\'s own memory. On a real board this crashes it. Pick another pin.');
      if (output && n >= 34) warn('GPIO ' + n + ' can only be an input, so it can\'t control anything. Pins 34 to 39 are input only.');
      return pin(n);
    };
    const setOut = (n, what, val) => {
      const p = pin(n);
      p.out = val;
      if (p.shown !== what) { p.shown = what; event('GPIO ' + n + ' → ' + what); }
    };
    const pwm = (n, v, max) => { v = Math.max(0, Math.min(max, v)); setOut(n, 'PWM ' + v + ' (' + Math.round(v / max * 100) + '%)', v ? 1 : 0); };
    const rand = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x80000000; };
    const wifiUp = () => wifiAt >= 0 && now >= wifiAt;

    const $ = {
      tick() {
        if ((++ticks & 1023) === 0 && Date.now() - t0 > 5500) fail(0, 'Time limit exceeded (is there a loop that never ends?)');
        if (inIsr) { if (ticks > 5e6) fail(0, 'an interrupt function never finished. Keep them tiny.'); return; }
        advance(1);
      },
      enter() { if (++depth > 300) fail(0, 'Stack overflow: a function keeps calling itself. The ESP32 crashed.'); },
      leave() { depth--; },
      ix(a, i, l) { if (i < 0 || i >= a.length) fail(l, 'item ' + i + ' doesn\'t exist. This array has ' + a.length + ' items, numbered 0 to ' + (a.length - 1) + '.'); return i; },
      div(a, b, l) { if (b === 0) fail(l, 'divided by zero. The ESP32 crashed.'); return Math.trunc(a / b); },
      mod(a, b, l) { if (b === 0) fail(l, 'divided by zero (%). The ESP32 crashed.'); return a % b; },
      clone(o) {
        const c = new o.constructor();
        for (const k in o) if (typeof o[k] !== 'function') c[k] = Array.isArray(o[k]) ? JSON.parse(JSON.stringify(o[k])) : o[k] && o[k].constructor && typeof o[k] === 'object' ? $.clone(o[k]) : o[k];
        return c;
      },
      fill(a, n) { while (a.length < n) a.push(typeof a[0] === 'string' ? '' : 0); return a; },
      codes: s => Array.from(s, c => c.charCodeAt(0)),
      flt: (x, d) => Number.isNaN(x) ? 'nan' : !Number.isFinite(x) ? (x < 0 ? '-inf' : 'inf') : x.toFixed(Math.max(0, Math.min(20, d))),
      base: (x, b) => (b === 10 ? x : x < 0 ? x >>> 0 : x).toString(b < 2 || b > 36 ? 10 : b).toUpperCase(),
      abs: Math.abs, min: Math.min, max: Math.max, constrain: (x, a, b) => x < a ? a : x > b ? b : x, round: x => x < 0 ? -Math.round(-x) : Math.round(x),

      pinMode(n, m, l) { const p = okPin(n, l, m === 3); p.mode = m; },
      digitalWrite(n, v, l) {
        const p = okPin(n, l, true);
        if (n >= 34) return;
        if (p.mode !== 3) { warn('GPIO ' + n + ' isn\'t an output yet. Add pinMode(' + n + ', OUTPUT); in setup().'); return; }
        setOut(n, v ? 'HIGH' : 'LOW', v ? 1 : 0);
      },
      digitalRead(n, l) { const p = okPin(n, l); if (!p.mode) warn('GPIO ' + n + ' has no pinMode yet, so its reading can\'t be trusted.'); return level(p); },
      analogRead(n, l) {
        const p = okPin(n, l);
        if (![0, 2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33, 34, 35, 36, 37, 38, 39].includes(n)) fail(l, 'GPIO ' + n + ' can\'t read analog values. Use 32 to 39.');
        if (wifiAt >= 0 && n < 32) warn('Analog reading on GPIO ' + n + ' doesn\'t work while WiFi is on. Use 32 to 39.');
        return p.in == null ? 0 : Math.min(4095, p.in);
      },
      analogReadMilliVolts(n, l) { return Math.round($.analogRead(n, l) * 3300 / 4095); },
      touchRead(n, l) {
        const p = okPin(n, l);
        if (![0, 2, 4, 12, 13, 14, 15, 27, 32, 33].includes(n)) fail(l, 'GPIO ' + n + ' isn\'t a touch pin. Try 4, 13, 14, 27, 32 or 33.');
        return p.in == null ? 70 : p.in;
      },
      analogReadResolution() {}, analogWriteResolution() {},
      analogWrite(n, v, l) { okPin(n, l, true); if (n < 34) pwm(n, v, 255); },
      ledcAttach(n, f, bits, l) { okPin(n, l, true).bits = bits; return 1; },
      ledcWrite(n, v, l) {
        const p = okPin(n, l, true);
        if (!p.bits) { warn('Call ledcAttach(' + n + ', 5000, 8) before ledcWrite.'); return 0; }
        pwm(n, v, Math.pow(2, p.bits) - 1);
        return 1;
      },
      pulseIn(n, v, l) { const us = okPin(n, l).in || 0; advance(us || 1000); return us; },
      tone(n, f, a, b) { okPin(n, b === undefined ? a : b, true); setOut(n, '🔊 ' + f + ' Hz', 1); },
      noTone(n) { setOut(n, '🔇 quiet', 0); },
      delay(ms) { if (inIsr) fail(0, 'delay() inside an interrupt function crashes the ESP32. Set a flag and do the work in loop().'); advance(ms * 1000); },
      delayMicroseconds(us) { advance(us); },
      yield() {}, noInterrupts() {}, interrupts() {},
      millis() { return Math.floor(now / 1000) >>> 0; },
      micros() { return Math.floor(now) >>> 0; },
      random(a, b, l) { if (l === undefined) { b = a; a = 0; } return b <= a ? a : a + Math.floor(rand() * (b - a)); },
      randomSeed(s) { seed = s & 0x7fffffff; },
      esp_random() { return Math.floor(rand() * 4294967296); },
      map(x, a, b, c, d, l) { if (a === b) fail(l, 'map() needs two different numbers for the first range'); return Math.trunc((x - a) * (d - c) / (b - a)) + c; },
      digitalPinToInterrupt: n => n,
      attachInterrupt(n, f, when, l) { const p = okPin(n, l); if (!p.mode) warn('Set pinMode for GPIO ' + n + ' before attachInterrupt.'); p.isr = f; p.when = when; },
      detachInterrupt(n) { pin(n).isr = null; },
      isDigit: c => c >= 48 && c <= 57 ? 1 : 0, isAlpha: c => /[a-z]/i.test(String.fromCharCode(c)) ? 1 : 0,
      bitRead: (x, b) => (x >> b) & 1, strlen: s => s.length, strcmp: (a, b) => a < b ? -1 : a > b ? 1 : 0, atoi: s => parseInt(s, 10) || 0,

      s_length: s => s.length, s_charAt: (s, i) => i >= 0 && i < s.length ? s.charCodeAt(i) : 0, s_substring: (s, a, b) => s.substring(a, b === undefined ? s.length : b),
      s_indexOf: (s, x, f) => s.indexOf(x, f || 0), s_lastIndexOf: (s, x) => s.lastIndexOf(x), s_toInt: s => (parseInt(s, 10) || 0) | 0, s_toFloat: s => Math.fround(parseFloat(s) || 0),
      s_startsWith: (s, x) => s.startsWith(x) ? 1 : 0, s_endsWith: (s, x) => s.endsWith(x) ? 1 : 0, s_equals: (s, x) => s === x ? 1 : 0,
      s_equalsIgnoreCase: (s, x) => s.toLowerCase() === x.toLowerCase() ? 1 : 0, s_isEmpty: s => s ? 0 : 1, s_c_str: s => s, s_reserve: () => 1,
      s_trim: s => s.trim(), s_toUpperCase: s => s.toUpperCase(), s_toLowerCase: s => s.toLowerCase(), s_replace: (s, a, b) => s.split(a).join(b), s_concat: (s, x) => s + x,
      s_remove: (s, i, n) => s.slice(0, i) + (n === undefined ? '' : s.slice(i + n)),

      Serial: {
        begin(b) {
          serialOn = true;
          if (b !== 115200) warn('Serial runs at ' + b + ' now. Set your Serial Monitor to the same speed, or you\'ll see junk.');
        },
        end() { serialOn = false; }, flush() {}, setTimeout() {},
        print(s) { write(s); return s.length; }, println(s) { write(s + '\n'); return s.length + 2; },
        write(x) { write(typeof x === 'number' ? String.fromCharCode(x & 255) : x); return 1; },
        printf(f, kinds, a, l) {
          let i = 0;
          const s = f.replace(/%([-+0 #]*)(\d*)(?:\.(\d+))?(?:hh|h|ll|l|z)?([a-zA-Z%])/g, (m, flags, w, prec, c) => {
            if (c === '%') return '%';
            if (i >= a.length) fail(l, 'printf has more % marks than values');
            const k = kinds[i], v = a[i++];
            if ('feg'.includes(c) !== (k === 'f') || (c === 's') !== (k === 's')) fail(l, m + ' is wrong for this value. Use %d for whole numbers, %f for decimals, %s for text.');
            let r;
            if (c === 'd' || c === 'i') r = String(v);
            else if (c === 'u') r = String(v < 0 ? v >>> 0 : v);
            else if (c === 'f' || c === 'g') r = v.toFixed(prec === undefined ? 6 : +prec);
            else if (c === 'e') r = v.toExponential(prec === undefined ? 6 : +prec);
            else if (c === 's') r = prec === undefined ? v : v.slice(0, +prec);
            else if (c === 'c') r = String.fromCharCode(v);
            else if (c === 'x' || c === 'X') { r = (v < 0 ? v >>> 0 : v).toString(16); if (c === 'X') r = r.toUpperCase(); }
            else fail(l, 'printf doesn\'t know %' + c);
            if (flags.includes('+') && 'dif'.includes(c) && v >= 0) r = '+' + r;
            if (r.length < +w) {
              if (flags.includes('-')) r = r.padEnd(+w);
              else if (flags.includes('0') && c !== 's') r = (/^[-+]/.test(r) ? r[0] : '') + r.replace(/^[-+]/, '').padStart(+w - (/^[-+]/.test(r) ? 1 : 0), '0');
              else r = r.padStart(+w);
            }
            return r;
          });
          if (i < a.length) fail(l, 'printf got more values than % marks');
          write(s);
          return s.length;
        },
        available: () => serialOn ? rx.length : 0,
        read() { if (!rx) return -1; const c = rx.charCodeAt(0); rx = rx.slice(1); return c; },
        peek: () => rx ? rx.charCodeAt(0) : -1,
        // On a real board this waits a second in case more is coming.
        readString() { advance(1e6); const s = rx; rx = ''; return s; },
        readStringUntil(c) {
          const i = rx.indexOf(c);
          if (i < 0) return this.readString();
          const s = rx.slice(0, i);
          rx = rx.slice(i + 1);
          return s;
        },
        parseInt() { const m = rx.match(/^[^\d-]*(-?\d+)/); if (!m) { rx = ''; advance(1e6); return 0; } rx = rx.slice(m[0].length); return +m[1] | 0; },
        parseFloat() { const m = rx.match(/^[^\d-]*(-?\d+(?:\.\d+)?)/); if (!m) { rx = ''; advance(1e6); return 0; } rx = rx.slice(m[0].length); return +m[1]; }
      },
      WiFi: {
        begin(name) { wifiName = name; if (wifiAt < 0) wifiAt = now + 1.6e6; return 6; },
        status: () => wifiUp() ? 3 : 6, isConnected: () => wifiUp() ? 1 : 0, localIP: () => wifiUp() ? '192.168.1.50' : '0.0.0.0',
        softAP(name) { ap = name; event('📶 WiFi network "' + name + '" is on'); return 1; }, softAPIP: () => ap ? '192.168.4.1' : '0.0.0.0',
        mode: () => 1, setSleep: () => 1, disconnect() { wifiAt = -1; return 1; }, RSSI: () => wifiUp() ? -52 : 0, SSID: () => wifiUp() ? wifiName : '', macAddress: () => '24:6F:28:AA:BB:CC'
      },
      ESP: { restart() { event('🔄 The ESP32 restarted'); stopped = 'restart'; throw new Stop(); }, getFreeHeap: () => 290000, getChipModel: () => 'ESP32-D0WD-V3', getCpuFreqMHz: () => 240 },
      Servo: class {
        attach(n) { okPin(n, 0, true); this.p = n; this.a = 90; return 1; }
        write(a) { a = Math.max(0, Math.min(180, a)); if (this.p === undefined) { warn('Call .attach(pin) before moving a servo.'); return; } this.a = a; setOut(this.p, 'servo ' + a + '°', 1); }
        read() { return this.a | 0; }
        detach() { this.p = undefined; }
        attached() { return this.p === undefined ? 0 : 1; }
        setPeriodHertz() {}
      },
      WebServer: class {
        constructor() { this.r = {}; this.up = false; this.q = {}; this.u = ''; }
        on(path, f) { this.r[path] = f; }
        onNotFound(f) { this.nf = f; }
        begin() { this.up = true; }
        handleClient() {
          if (!this.up || !visits.length || !(wifiUp() || ap)) return;
          const v = visits.shift(), i = v.indexOf('?');
          this.u = i < 0 ? v : v.slice(0, i);
          this.q = {};
          if (i >= 0) v.slice(i + 1).split('&').forEach(kv => { const j = kv.indexOf('='); let x = j < 0 ? '' : kv.slice(j + 1).replace(/\+/g, ' '); try { x = decodeURIComponent(x); } catch (e) {} this.q[j < 0 ? kv : kv.slice(0, j)] = x; });
          this.sent = false;
          event('🌐 Someone opened ' + v);
          const f = Object.hasOwn(this.r, this.u) ? this.r[this.u] : this.nf;
          if (f) f(); else this.send(404, 'text/plain', 'Not found: ' + this.u);
          if (!this.sent) warn('The page at ' + this.u + ' never answered. Call server.send(...) in its function.');
        }
        send(code, type, body) { this.sent = true; show('   ↳ ' + code + ' ' + (type || '') + (body ? ': ' + body.replace(/\s*\n\s*/g, ' ').trim().slice(0, 400) : '')); }
        sendHeader() {}
        arg(n) { return Object.hasOwn(this.q, n) ? this.q[n] : ''; }
        hasArg(n) { return Object.hasOwn(this.q, n) ? 1 : 0; }
        uri() { return this.u; }
      }
    };
    return {
      $,
      run(prog) {
        let err = '';
        try {
          const p = prog($);
          advance(0);
          p.setup();
          for (;;) { p.loop(); advance(10); $.tick(); }
        } catch (e) {
          if (!(e instanceof Stop)) err = e instanceof RangeError ? 'Stack overflow: a function keeps calling itself. The ESP32 crashed.' : String(e && e.message || e);
        }
        if (held.length) { out += '\n' + held.join('\n') + '\n'; col = 0; }
        if (stopped === 'too much output') out += (col ? '\n' : '') + '… stopped after ' + MAX_LINES + ' lines. Add a delay() to slow it down.\n';
        return { out, err };
      }
    };
  }

  function run(code, stdin) {
    let js;
    try { js = compile(code); } catch (e) {
      if (e instanceof CompileError) return { out: '', err: e.message };
      if (e instanceof RangeError) return { out: '', err: 'This code is nested too deeply.' };
      throw e;
    }
    return board(stdin).run(new Function('$', js));
  }
  G.ESP32Sim = { run, compile };
})();
