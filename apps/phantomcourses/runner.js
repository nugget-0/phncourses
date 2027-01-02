/* PhantomCourses code runner.
   Runs JavaScript, Python, Lua, C/C++ and SQL. Works as a Web Worker (so endless loops can be stopped)
   or, if workers aren't available, inside the page as window.NuggetRun. */
(function () {
  'use strict';
  var G = typeof self !== 'undefined' ? self : window;
  var IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && G instanceof WorkerGlobalScope;
  var BASE = (IS_WORKER ? G.location.href : document.baseURI).replace(/[#?].*$/, '').replace(/[^/]*$/, '');
  var TIME = 6000; // ms before Lua / C code is stopped
  var loaded = {};

  function load(src) {
    if (loaded[src]) return loaded[src];
    if (IS_WORKER) {
      G.window = G; // fengari's wrapper expects a window
      try { importScripts(BASE + src); }
      catch (e) { return Promise.reject(new Error('Could not load ' + src + ' (' + (e && e.message || e) + ')')); }
      return (loaded[src] = Promise.resolve());
    }
    loaded[src] = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = BASE + src;
      s.onload = function () { res(); };
      s.onerror = function () { delete loaded[src]; rej(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }

  function errText(e) {
    if (e && e.name && e.message !== undefined) return e.name + ': ' + e.message;
    return String(e);
  }

  // Turns a value into text the way the console shows it.
  function fmt(v, depth, inner) {
    depth = depth || 0;
    if (typeof v === 'string') return inner ? JSON.stringify(v) : v;
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return '[Function' + (v.name ? ': ' + v.name : '') + ']';
    if (typeof v === 'bigint') return v + 'n';
    if (typeof v !== 'object') return String(v);
    if (v instanceof Error) return v.name + ': ' + v.message;
    if (depth > 3) return Array.isArray(v) ? '[Array]' : '[Object]';
    if (Array.isArray(v)) return '[' + v.map(function (x) { return fmt(x, depth + 1, true); }).join(', ') + ']';
    if (v instanceof Map) return 'Map(' + v.size + ') {' + Array.from(v).map(function (p) { return fmt(p[0], depth + 1, true) + ' => ' + fmt(p[1], depth + 1, true); }).join(', ') + '}';
    if (v instanceof Set) return 'Set(' + v.size + ') {' + Array.from(v).map(function (x) { return fmt(x, depth + 1, true); }).join(', ') + '}';
    var keys = Object.keys(v);
    if (!keys.length) return '{}';
    return '{' + keys.map(function (k) {
      return (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + fmt(v[k], depth + 1, true);
    }).join(', ') + '}';
  }

  /* ---------- JavaScript ---------- */
  async function runJS(code, stdin) {
    var out = '', err = '';
    var lines = stdin ? stdin.split('\n') : [];
    var write = function () { out += Array.prototype.map.call(arguments, function (x) { return fmt(x); }).join(' ') + '\n'; };
    var con = { log: write, info: write, warn: write, error: write, debug: write, table: write };
    // errLine: the line in the user's code (3 wrapper lines come first), for the playground's error highlight
    var errLine = 0;
    var onErr = function (e) {
      if (err) return;
      err = errText(e);
      var m = /<anonymous>:(\d+):\d+/.exec(e && e.stack || '');
      if (m) errLine = Math.max(0, m[1] - 3);
    };
    var timers = new Map();
    var _st = G.setTimeout.bind(G), _ct = G.clearTimeout.bind(G), _si = G.setInterval.bind(G), _ci = G.clearInterval.bind(G);
    var sT = function (f, ms) {
      var args = Array.prototype.slice.call(arguments, 2);
      var id = _st(function () { timers.delete(id); try { if (typeof f === 'function') f.apply(null, args); } catch (e) { onErr(e); } }, ms);
      timers.set(id, 't');
      return id;
    };
    var cT = function (id) { timers.delete(id); _ct(id); };
    var sI = function (f, ms) {
      var args = Array.prototype.slice.call(arguments, 2);
      var id = _si(function () { try { f.apply(null, args); } catch (e) { onErr(e); cI(id); } }, ms);
      timers.set(id, 'i');
      return id;
    };
    var cI = function (id) { timers.delete(id); _ci(id); };
    var prompt = function () { return lines.length ? lines.shift() : null; };
    var alert = function (m) { write(m); };
    var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    try {
      // The user's code goes in its own inner function, so it can declare any names it likes.
      var f = new AsyncFunction('console', 'prompt', 'alert', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
        'return (async () => {\n' + code + '\n})();');
      await f(con, prompt, alert, sT, cT, sI, cI);
      var t0 = Date.now();
      while (timers.size && Date.now() - t0 < 4000) await new Promise(function (r) { _st(r, 20); });
      timers.forEach(function (kind, id) { (kind === 'i' ? _ci : _ct)(id); });
    } catch (e) { onErr(e); }
    return { out: out, err: err, line: errLine };
  }

  /* ---------- Python (Pyodide) ---------- */
  var py = null;
  async function getPy() {
    if (py) return py;
    await load('runtimes/pyodide/pyodide.js');
    py = await G.loadPyodide({ indexURL: BASE + 'runtimes/pyodide/' });
    return py;
  }

  function pyErr(msg) {
    var lines = msg.trim().split('\n');
    var ln = '';
    lines.forEach(function (l) { var m = l.match(/File "<exec>", line (\d+)/); if (m) ln = m[1]; });
    return (ln ? 'Line ' + ln + ': ' : '') + lines[lines.length - 1];
  }

  function fixLine(err, off) { return err ? String(err).replace(/^Line (\d+)/, function (m, n) { return 'Line ' + Math.max(1, n - off); }) : err; }

  async function runPython(code, stdin) {
    var p = await getPy();
    var out = '';
    var d1 = new TextDecoder(), d2 = new TextDecoder();
    p.setStdout({ write: function (b) { out += d1.decode(b, { stream: true }); return b.length; } });
    p.setStderr({ write: function (b) { out += d2.decode(b, { stream: true }); return b.length; } });
    var lines = stdin ? stdin.split('\n') : [];
    p.setStdin({ stdin: function () { return lines.length ? lines.shift() : null; } });
    var g = p.globals.get('dict')();
    var err = '';
    try { await p.runPythonAsync(code, { globals: g }); }
    catch (e) { err = pyErr(String(e && e.message || e)); }
    finally { try { g.destroy(); } catch (e) {} }
    return { out: out, err: err };
  }

  /* ---------- Lua (fengari) ---------- */
  async function runLua(code, stdin) {
    await load('runtimes/fengari-web.js');
    var F = G.fengari, lua = F.lua, lauxlib = F.lauxlib, lualib = F.lualib, to_luastring = F.to_luastring;
    var L = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(L);
    var out = '';
    var lines = stdin ? stdin.split('\n') : [];
    var str = function (S, i) { lauxlib.luaL_tolstring(S, i); var s = lua.lua_tojsstring(S, -1); lua.lua_pop(S, 1); return s; };
    var def = function (name, fn) { lua.lua_pushjsfunction(L, fn); lua.lua_setglobal(L, to_luastring(name)); };
    def('print', function (S) {
      var n = lua.lua_gettop(S), parts = [];
      for (var i = 1; i <= n; i++) parts.push(str(S, i));
      out += parts.join('\t') + '\n';
      return 0;
    });
    def('__write', function (S) {
      var n = lua.lua_gettop(S);
      for (var i = 1; i <= n; i++) out += str(S, i);
      return 0;
    });
    def('__read', function (S) {
      if (lines.length) lua.lua_pushstring(S, to_luastring(lines.shift()));
      else lua.lua_pushnil(S);
      return 1;
    });
    var t0 = Date.now();
    lua.lua_sethook(L, function (S) {
      if (Date.now() - t0 > TIME) lauxlib.luaL_error(S, to_luastring('Time limit exceeded (is there a loop that never ends?)'));
    }, lua.LUA_MASKCOUNT, 1000);
    var exec = function (src, name) {
      var b = to_luastring(src);
      var st = lauxlib.luaL_loadbuffer(L, b, b.length, to_luastring(name));
      if (st === lua.LUA_OK) st = lua.lua_pcall(L, 0, 0, 0);
      if (st !== lua.LUA_OK) {
        var m = lua.lua_tojsstring(L, -1);
        lua.lua_pop(L, 1);
        return m || 'Error';
      }
      return '';
    };
    exec('io.write = function(...) __write(...) return io end ' +
      'io.read = function(f) local l = __read() if l ~= nil and f ~= nil and tostring(f):find("n") then return tonumber(l) end return l end', '=prelude');
    var err = exec(code, '=code').replace(/^code:(\d+):\s*/, 'Line $1: ');
    return { out: out, err: err };
  }

  /* ---------- C and C++ (JSCPP) ---------- */
  async function runCpp(code, stdin) {
    await load('runtimes/jscpp.js');
    var J = G.JSCPP.default || G.JSCPP;
    var out = '', err = '';
    try {
      var r = J.run(code, stdin || '', { stdio: { write: function (s) { out += s; } }, maxTimeout: TIME });
      if (typeof r === 'number' && r !== 0) err = 'Program ended with code ' + r;
    } catch (e) {
      err = String(e && e.message || e).replace(/^Error:\s*/, '');
      if (/Time limit/i.test(err)) err = 'Time limit exceeded (is there a loop that never ends?)';
    }
    return { out: out, err: err };
  }

  /* ---------- SQL (sql.js / SQLite) ---------- */
  var SQL = null;
  function table(r) {
    var rows = r.values.map(function (v) { return v.map(function (x) { return x === null ? 'NULL' : String(x); }); });
    var all = [r.columns].concat(rows);
    var w = r.columns.map(function (_, i) { return Math.max.apply(null, all.map(function (row) { return String(row[i]).length; })); });
    var line = function (row) { return row.map(function (c, i) { return String(c).padEnd(w[i]); }).join(' | ').replace(/\s+$/, ''); };
    return [line(r.columns), w.map(function (n) { return '-'.repeat(n); }).join('-+-')].concat(rows.map(line)).join('\n');
  }
  async function runSQL(code, setup) {
    if (!SQL) {
      await load('runtimes/sql-wasm.js');
      SQL = await G.initSqlJs({ locateFile: function (f) { return BASE + 'runtimes/' + f; } });
    }
    var db = new SQL.Database();
    var out = '', err = '', rows = null;
    try {
      if (setup) db.run(setup);
      var res = db.exec(code);
      res.forEach(function (r) { out += table(r) + '\n\n'; });
      if (res.length) rows = res[res.length - 1].values;
      else out = 'Done. (No rows to show.)\n';
    } catch (e) {
      err = 'SQL error: ' + e.message;
    } finally { db.close(); }
    return { out: out, err: err, rows: rows };
  }

  /* ---------- TypeScript (real type checking, then runs as JavaScript) ---------- */
  var TS_LIBS = ['lib.es5.d.ts', 'lib.es2015.core.d.ts', 'lib.es2015.collection.d.ts', 'lib.es2015.iterable.d.ts', 'lib.es2015.symbol.d.ts',
    'lib.es2015.symbol.wellknown.d.ts', 'lib.es2015.promise.d.ts', 'lib.es2015.generator.d.ts', 'lib.es2016.array.include.d.ts',
    'lib.es2017.object.d.ts', 'lib.es2017.string.d.ts', 'lib.decorators.d.ts', 'lib.decorators.legacy.d.ts'];
  var TS_GLOBALS = 'declare var console: { log(...data: any[]): void; error(...data: any[]): void; warn(...data: any[]): void; info(...data: any[]): void; table(...data: any[]): void; };\n' +
    'declare function prompt(message?: string): string | null;\n' +
    'declare function alert(message?: any): void;\n' +
    'declare function setTimeout(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number;\n' +
    'declare function clearTimeout(id?: number): void;\n' +
    'declare function setInterval(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number;\n' +
    'declare function clearInterval(id?: number): void;\n';
  var tsFiles = null, tsCache = {}, tsOld = null;
  async function getTS() {
    if (tsFiles) return G.ts;
    await load('runtimes/ts/typescript.js');
    var texts = await Promise.all(TS_LIBS.map(function (n) {
      return fetch(BASE + 'runtimes/ts/' + n).then(function (r) { if (!r.ok) throw new Error('Missing ' + n); return r.text(); });
    }));
    var f = { 'globals.d.ts': TS_GLOBALS };
    TS_LIBS.forEach(function (n, i) { f[n] = texts[i]; });
    tsFiles = f;
    return G.ts;
  }
  async function runTS(code, stdin) {
    var ts = await getTS();
    var files = Object.assign({}, tsFiles, { 'main.ts': code });
    var key = function (fn) { return fn.replace(/^\/+/, ''); };
    var host = {
      getSourceFile: function (fn, lv) {
        var k = key(fn);
        if (files[k] == null) return undefined;
        if (k !== 'main.ts' && tsCache[k]) return tsCache[k];
        var sf = ts.createSourceFile(k, files[k], lv);
        if (k !== 'main.ts') tsCache[k] = sf;
        return sf;
      },
      getDefaultLibFileName: function () { return 'lib.es5.d.ts'; },
      writeFile: function () {},
      getCurrentDirectory: function () { return ''; },
      getDirectories: function () { return []; },
      fileExists: function (fn) { return files[key(fn)] != null; },
      readFile: function (fn) { return files[key(fn)]; },
      getCanonicalFileName: function (fn) { return fn; },
      useCaseSensitiveFileNames: function () { return true; },
      getNewLine: function () { return '\n'; }
    };
    var options = { noLib: true, strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, noEmit: true };
    var program = ts.createProgram(TS_LIBS.concat(['globals.d.ts', 'main.ts']), options, host, tsOld || undefined);
    tsOld = program;
    var sf = program.getSourceFile('main.ts');
    var diags = ts.getPreEmitDiagnostics(program, sf);
    if (diags.length) {
      var msgs = diags.slice(0, 6).map(function (d) {
        var line = d.file && d.start != null ? 'Line ' + (d.file.getLineAndCharacterOfPosition(d.start).line + 1) + ': ' : '';
        return line + ts.flattenDiagnosticMessageText(d.messageText, '\n') + ' (TS' + d.code + ')';
      });
      return { out: '', err: 'Type error' + (diags.length > 1 ? 's' : '') + ':\n' + msgs.join('\n') };
    }
    var js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return runJS(js, stdin);
  }

  /* ---------- PhantomScript ---------- */
  async function runPS(code, stdin) {
    await load('phantomscript.js');
    return G.PhantomScript.run(code, stdin, TIME);
  }

  /* ---------- ESP32 (Arduino C++ on a pretend board) ---------- */
  async function runESP(code, stdin) {
    await load('esp32.js');
    return G.ESP32Sim.run(code, stdin);
  }

  async function run(job) {
    var code = job.code || '', stdin = job.stdin || '';
    switch (job.lang) {
      case 'js': return runJS(code, stdin);
      case 'ts': return runTS(code, stdin);
      case 'python': return runPython(code, stdin);
      case 'lua': return runLua(code, stdin);
      case 'ps': return runPS(code, stdin);
      case 'ws': await load('whitespace.js'); return G.WS.run(code, stdin, TIME);
      case 'java': case 'csharp': case 'dart': case 'go': {
      await load('langs3.js');
      var c3 = G.Langs3.compile(job.lang, code);
      if (c3.err) return { out: '', err: c3.err };
      var res3 = await runJS(c3.js, stdin);
      res3.err = G.Langs3.fixError(job.lang, res3.err);
      return res3;
    }
    case 'bash': case 'git': {
      await load('shell.js');
      return G.Shell.run(code, stdin, { git: job.lang === 'git' });
    }
    case 'bf': await load('esolangs.js'); return G.BF.run(code, stdin);
    case 'lol': await load('esolangs.js'); return G.LOL.run(code, stdin);
    case 'emoji': await load('esolangs.js'); return G.Emojicode.run(code, stdin);
    case 'asm': await load('asmbasic.js'); return G.ASM.run(code, stdin);
    case 'basic': await load('asmbasic.js'); return G.Basic.run(code, stdin);
    case 'awk': case 'sed': case 'make': case 'docker': case 'toml': case 'graphql': await load('tools.js'); return G.Tools[job.lang](code, stdin);
    case 'perl': await load('perl.js'); return G.PerlLang.run(code, stdin);
    case 'pwsh': await load('pwsh.js'); return G.PwshLang.run(code, stdin);
    case 'groovy': await load('groovy.js'); return G.GroovyLang.run(code, stdin);
    case 'vb': await load('vb.js'); return G.VBLang.run(code, stdin);
    case 'scala': await load('scala.js'); return G.ScalaLang.run(code, stdin);
    case 'objc': await load('objc.js'); return G.ObjCLang.run(code, stdin);
    case 'malbolge': await load('malbolge.js'); return G.Malbolge.run(code, stdin);
    case 'solidity': await load('solidity.js'); return G.SolidityLang.run(code, stdin);
    case 'verilog': await load('hdl.js'); return G.HDL.verilog(code, stdin);
    case 'vhdl': await load('hdl.js'); return G.HDL.vhdl(code, stdin);
    case 'inferno': await load('inferno.js'); return G.Inferno.run(code, stdin);
    case 'grawlix': await load('grawlix.js'); return G.Grawlix.run(code, stdin);
    case 'ook': await load('esolangs.js'); await load('esolangs2.js'); return G.Ook.run(code, stdin);
    case 'befunge': await load('esolangs2.js'); return G.Befunge.run(code, stdin);
    case 'brainflak': await load('esolangs2.js'); return G.BrainFlak.run(code, stdin);
    case 'unlambda': await load('esolangs2.js'); return G.Unlambda.run(code, stdin);
    case 'apl': await load('apl.js'); return G.APL.run(code, stdin);
    case 'intercal': await load('intercal.js'); return G.Intercal.run(code, stdin);
    case 'hexagony': await load('hexagony.js'); return G.Hexagony.run(code, stdin);
    case 'shakespeare': await load('plays.js'); return G.Shakespeare.run(code, stdin);
    case 'chef': await load('plays.js'); return G.Chef.run(code, stdin);
    case 'ocaml': await load('ml.js'); return G.ML.ocaml(code, stdin);
    case 'fsharp': await load('ml.js'); return G.ML.fsharp(code, stdin);
    case 'wasm': await load('wat.js'); return G.WAT.run(code, stdin);
    case 'arnoldc': await load('memes.js'); return G.ArnoldC.run(code, stdin);
    case 'false': await load('esolangs3.js'); return G.False.run(code, stdin);
    case 'fish': await load('esolangs3.js'); return G.Fish.run(code, stdin);
    case 'whenever': await load('esolangs3.js'); return G.Whenever.run(code, stdin);
    case 'j': await load('jk.js'); return G.JLang.run(code, stdin);
    case 'k': await load('jk.js'); return G.KLang.run(code, stdin);
    case 'ada': await load('ada.js'); return G.Ada.run(code, stdin);
    case 'rockstar': await load('memes.js'); return G.Rockstar.run(code, stdin);
    case 'haskell': await load('haskell.js'); return G.Haskell.run(code, stdin);
    case 'scheme': await load('scheme.js'); return G.Scheme.run(code, stdin);
    case 'prolog': await load('prolog.js'); return G.Prolog.run(code, stdin);
    case 'elixir': await load('elixir.js'); return G.ElixirLang.run(code, stdin);
    case 'pascal': await load('pascal.js'); return G.Pascal.run(code, stdin);
    case 'cobol': await load('cobol.js'); return G.Cobol.run(code, stdin);
    case 'fortran': await load('fortran.js'); return G.Fortran.run(code, stdin);
    case 'php': await load('php.js'); return G.PHP.run(code, stdin);
    case 'ruby': await load('ruby.js'); return G.RubyLang.run(code, stdin);
    case 'r': await load('rlang.js'); return G.RLang.run(code, stdin);
    case 'regex': case 'json': case 'yaml': {
      await load('data.js');
      return job.lang === 'regex' ? G.Data.regex(code, stdin) : G.Data[job.lang](code);
    }
    case 'luau': {
      await load('langs4.js');
      var lu = G.Luau.toLua(code);
      if (lu.err) return { out: '', err: lu.err };
      var resL = await runLua(lu.lua, stdin);
      resL.err = G.Luau.fixError(resL.err);
      return resL;
    }
    case 'mojo': {
      await load('langs5.js');
      var mj = G.PyFam.mojo(code), off = mj.split('\n').length - code.replace(/\r/g, '').split('\n').length - (/^def\s+main\s*\(/m.test(mj) ? 3 : 1);
      var resM = await runPython(mj, stdin);
      resM.err = G.PyFam.mojoFix(fixLine(resM.err, off));
      return resM;
    }
    case 'starlark': {
      await load('langs5.js');
      var bad = G.PyFam.starlarkCheck(code);
      if (bad) return { out: '', err: bad };
      var resS = await runPython(G.PyFam.starlarkPrelude + code, stdin);
      resS.err = fixLine(resS.err, G.PyFam.starlarkPrelude.split('\n').length - 1);
      if (resS.err) resS.err = resS.err.replace(/SystemExit: /, '');
      return resS;
    }
    case 'nocheesepy': return runPython(code, stdin);
    case 'cheesepy': {
      await load('langs5.js');
      var resC = await runPython(G.PyFam.cheesePrelude + code, stdin);
      resC.err = fixLine(resC.err, G.PyFam.cheesePrelude.split('\n').length - 1);
      return resC;
    }
    case 'micropython': {
      await load('langs5.js');
      var pyRes = await runPython(G.PyFam.microPrelude + code, stdin);
      pyRes.err = fixLine(pyRes.err, G.PyFam.microPrelude.split('\n').length - 1);
      return pyRes;
    }
    case 'gdscript': {
      await load('langs4.js');
      var resG = await runPython(G.GDScript.toPython(code), stdin);
      resG.err = G.GDScript.fixError(resG.err);
      return resG;
    }
    case 'scratch': {
      await load('scratch.js');
      return G.Scratch.run(code, stdin);
    }
    case 'matlab': case 'julia': {
      await load('langs2.js');
      var c2 = G.Langs2.compile(job.lang, code);
      if (c2.err) return { out: '', err: c2.err };
      var res2 = await runJS(c2.js, stdin);
      res2.err = G.Langs2.fixError(job.lang, res2.err);
      return res2;
    }
    case 'rust': case 'kotlin': case 'swift': {
        // Learning versions: translated to JavaScript (see langs.js), then run like JavaScript.
        await load('langs.js');
        var c = G.Langs.compile(job.lang, code);
        if (c.err) return { out: '', err: c.err };
        var res = await runJS(c.js, stdin);
        res.err = G.Langs.fixError(job.lang, res.err);
        return res;
      }
      case 'c': case 'cpp': return runCpp(code, stdin);
      case 'esp32': return runESP(code, stdin);
      case 'sql': return runSQL(code, job.setup || '');
      default: return { out: '', err: 'Unknown language: ' + job.lang };
    }
  }

  G.NuggetRun = { run: run };

  if (IS_WORKER) {
    var post = G.postMessage.bind(G);
    G.onmessage = async function (e) {
      var job = e.data, r;
      try { r = await run(job); } catch (x) { r = { out: '', err: errText(x) }; }
      post({ id: job.id, out: r.out, err: r.err, rows: r.rows || null, frames: r.frames || null, line: r.line || 0 });
    };
    post({ type: 'alive' });
  }
})();
