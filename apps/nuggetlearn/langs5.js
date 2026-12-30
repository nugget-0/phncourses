/* Python-family languages that run on the real Python (Pyodide): Mojo, Starlark and MicroPython. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;

  // Mojo: fn/var/let/struct/alias and type names are turned into plain Python.
  function mojoToPython(code) {
    var lines = String(code).replace(/\r/g, '').split('\n');
    var out = lines.map(function (l) {
      var m;
      if (/^\s*@(value|register_passable|always_inline|fieldwise_init)\b/.test(l)) return '';
      l = l.replace(/^(\s*)fn\s+/, '$1def ').replace(/\)\s*raises\s*(->|:)/, ')$1');
      l = l.replace(/\b(out|inout|mut|owned|read|borrowed|ref)\s+self\b/g, 'self');
      l = l.replace(/^(\s*)(var|let)\s+/, '$1');
      l = l.replace(/^(\s*)alias\s+/, '$1');
      if ((m = /^(\s*)struct\s+(\w+)(\s*\([^)]*\))?\s*:/.exec(l))) l = m[1] + 'class ' + m[2] + ':';
      // a field declared without a value inside a struct, like "var x: Int"
      if ((m = /^(\s+)(\w+)\s*:\s*[\w\[\], ]+\s*$/.exec(l)) && !/^\s*(else|try|finally)\b/.test(l)) l = m[1] + m[2] + ' = None';
      return l;
    });
    var prelude = 'from __future__ import annotations\n' +
      'Int = int; Int8 = Int16 = Int32 = Int64 = UInt8 = UInt16 = UInt32 = UInt64 = int; Float32 = Float64 = float; String = str; StringLiteral = str; Bool = bool\n' +
      'from typing import List as _L\nclass List(list):\n    def __class_getitem__(cls, item): return cls\n    def append(self, x): super().append(x)\nclass Dict(dict):\n    def __class_getitem__(cls, item): return cls\n' +
      'def __mojo_main__():\n    pass\n';
    var hasMain = /^def\s+main\s*\(/m.test(out.join('\n'));
    return prelude + out.join('\n') + (hasMain ? '\n\nmain()\n' : '\n');
  }
  function mojoFix(err) {
    if (!err) return err;
    return String(err).replace(/\bdef\b/g, 'fn').replace(/File "<exec>", line (\d+)/g, function (m, n) { return 'line ' + Math.max(1, n - 10); });
  }

  // Starlark: a safe, simple Python. No while, no classes, no try, no import, no recursion.
  function starlarkCheck(code) {
    var lines = String(code).replace(/\r/g, '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].replace(/#.*$/, ''), m;
      if ((m = /^\s*(while|class|try|except|import|from|global|nonlocal|lambda|yield|with|async|await)\b/.exec(l)))
        return 'line ' + (i + 1) + ': Starlark has no "' + m[1] + '". It keeps things simple: no while loops, classes, try, imports or global variables.';
      if (/^\s*\w+\s*\+=\s*/.test(l) && /^\S/.test(l) && false) return null;
    }
    // recursion: a function that calls itself
    var fn = null, body = [];
    for (var j = 0; j < lines.length; j++) {
      var d = /^def\s+(\w+)/.exec(lines[j]);
      if (d) fn = d[1];
      else if (/^\S/.test(lines[j])) fn = null;
      else if (fn && new RegExp('\\b' + fn + '\\s*\\(').test(lines[j])) return 'line ' + (j + 1) + ': Starlark doesn\'t allow recursion (' + fn + ' calls itself). Use a for loop instead.';
    }
    return null;
  }
  var STARLARK_PRELUDE = 'def fail(*msg):\n    raise SystemExit("fail: " + " ".join(str(m) for m in msg))\nclass struct:\n    def __init__(self, **kw):\n        self.__dict__.update(kw)\n    def __repr__(self):\n        return "struct(" + ", ".join(k + " = " + repr(v) for k, v in self.__dict__.items()) + ")"\n';

  // MicroPython: real Python plus a pretend board (machine.Pin, time.sleep_ms) that prints what the pins do.
  var MICRO_PRELUDE = [
    'import sys, types, time as _t',
    '_board_log = []',
    'class Pin:',
    '    OUT = 1; IN = 0; PULL_UP = 2; PULL_DOWN = 3',
    '    _vals = {}',
    '    def __init__(self, n, mode=-1, pull=-1, value=None):',
    '        self.n = n',
    '        if value is not None: self.value(value)',
    '    def value(self, v=None):',
    '        if v is None: return Pin._vals.get(self.n, 0)',
    '        v = 1 if v else 0',
    '        if Pin._vals.get(self.n) != v: print("[pin " + str(self.n) + " " + ("ON" if v else "OFF") + "]")',
    '        Pin._vals[self.n] = v',
    '    def on(self): self.value(1)',
    '    def off(self): self.value(0)',
    '    def toggle(self): self.value(0 if self.value() else 1)',
    '    def __call__(self, v=None): return self.value(v)',
    'class PWM:',
    '    def __init__(self, pin, freq=1000, duty=0): self.pin = pin; self.d = duty',
    '    def duty(self, d=None):',
    '        if d is None: return self.d',
    '        self.d = d; print("[pwm pin " + str(self.pin.n) + " duty " + str(d) + "]")',
    '    def freq(self, f=None): return 1000',
    'class ADC:',
    '    def __init__(self, pin): self.pin = pin',
    '    def read(self): return 2048',
    '    def read_u16(self): return 32768',
    '_m = types.ModuleType("machine"); _m.Pin = Pin; _m.PWM = PWM; _m.ADC = ADC',
    '_m.freq = lambda *a: 240000000',
    '_m.reset = lambda: print("[reset]")',
    'sys.modules["machine"] = _m',
    '_clock = [0]',
    'def _sleep(s): _clock[0] += int(s * 1000); print("[wait " + str(int(s * 1000)) + " ms]")',
    'def _sleep_ms(ms): _clock[0] += ms; print("[wait " + str(ms) + " ms]")',
    '_tm = types.ModuleType("utime"); _tm.sleep = _sleep; _tm.sleep_ms = _sleep_ms; _tm.sleep_us = lambda us: None',
    '_tm.ticks_ms = lambda: _clock[0]; _tm.ticks_diff = lambda a, b: a - b; _tm.time = lambda: _clock[0] // 1000',
    'sys.modules["utime"] = _tm; sys.modules["time"] = _tm',
    'del sys, types'
  ].join('\n') + '\n';

  // A Python With Cheese: real Python, but every print gets a 🧀 on the end.
  var CHEESE_PRELUDE = 'import builtins as _cheese_b\n_cheese_print = _cheese_b.print\ndef print(*args, sep=" ", end="\\n", **kw):\n    text = sep.join(str(a) for a in args)\n    _cheese_print((text + " " if text else "") + "🧀", end=end, **kw)\n_cheese_b.print = print\n';
  G.PyFam = {
    mojo: mojoToPython, mojoFix: mojoFix,
    starlarkCheck: starlarkCheck, starlarkPrelude: STARLARK_PRELUDE,
    microPrelude: MICRO_PRELUDE,
    cheesePrelude: CHEESE_PRELUDE
  };
})();
