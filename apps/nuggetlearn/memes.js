/* Meme languages for PhantomCourses / Nugget Learn: ArnoldC (action movie quotes) and Rockstar (code that reads like song lyrics). */
(function () {
  var G = typeof self !== 'undefined' ? self : window;

  /* ---------------- ArnoldC ---------------- */
  var ArnoldC = {
    run: function (code, stdin) {
      function Fail(m) { var e = new Error(m); e.ac = 1; return e; }
      var lines = String(code).replace(/\r/g, '').split('\n').map(function (l, i) { return { t: l.trim(), n: i + 1 }; }).filter(function (l) { return l.t; });
      var out = '', steps = 0, inp = String(stdin || '').split(/\s+/).filter(Boolean), ii = 0, p = 0;
      function val(s, env, n) {
        s = s.trim();
        if (/^-?\d+$/.test(s)) return parseInt(s, 10);
        if (s === '@I LIED') return 0; if (s === '@NO PROBLEMO') return 1;
        if (!/^[A-Za-z_]\w*$/.test(s)) throw Fail('line ' + n + ': "' + s + '" isn\'t a number or a variable name.');
        if (!(s in env)) throw Fail('line ' + n + ': the variable ' + s + ' doesn\'t exist. Make it with HEY CHRISTMAS TREE first.');
        return env[s];
      }
      function startsWith(l, k) { return l.t === k || l.t.indexOf(k + ' ') === 0; }
      function rest(l, k) { return l.t.slice(k.length).trim(); }
      // parse into a tree
      function block(ends) {
        var list = [];
        while (p < lines.length) {
          var l = lines[p];
          if (ends.indexOf(l.t) >= 0) return list;
          p++;
          if (startsWith(l, 'TALK TO THE HAND')) list.push({ t: 'print', v: rest(l, 'TALK TO THE HAND'), n: l.n });
          else if (startsWith(l, 'HEY CHRISTMAS TREE')) { var nm = rest(l, 'HEY CHRISTMAS TREE'), nx = lines[p]; if (!nx || !startsWith(nx, 'YOU SET US UP')) throw Fail('line ' + l.n + ': after HEY CHRISTMAS TREE ' + nm + ' comes YOU SET US UP and a starting value.'); p++; list.push({ t: 'decl', name: nm, v: rest(nx, 'YOU SET US UP'), n: l.n }); }
          else if (startsWith(l, 'GET TO THE CHOPPER')) {
            var target = rest(l, 'GET TO THE CHOPPER'), first = lines[p];
            if (!first || !startsWith(first, 'HERE IS MY INVITATION')) throw Fail('line ' + l.n + ': after GET TO THE CHOPPER comes HERE IS MY INVITATION and a value.');
            p++; var ops = [], OPS = ['GET UP', 'GET DOWN', 'YOU\'RE FIRED', 'HE HAD TO SPLIT', 'I LET HIM GO', 'YOU ARE NOT YOU YOU ARE ME', 'LET OFF SOME STEAM BENNET', 'CONSIDER THAT A DIVORCE', 'KNOCK KNOCK'];
            while (p < lines.length && lines[p].t !== 'ENOUGH TALK') {
              var lo = lines[p], op = OPS.filter(function (o) { return startsWith(lo, o); })[0];
              if (!op) throw Fail('line ' + lo.n + ': "' + lo.t + '" isn\'t a maths line. Finish the chopper with ENOUGH TALK.');
              ops.push({ op: op, v: rest(lo, op), n: lo.n }); p++;
            }
            if (p >= lines.length) throw Fail('line ' + l.n + ': GET TO THE CHOPPER is never finished with ENOUGH TALK.');
            p++; list.push({ t: 'assign', target: target, first: rest(first, 'HERE IS MY INVITATION'), ops: ops, n: l.n });
          }
          else if (startsWith(l, 'BECAUSE I\'M GOING TO SAY PLEASE')) {
            var cond = rest(l, 'BECAUSE I\'M GOING TO SAY PLEASE'), a = block(['BULLSHIT', 'YOU HAVE NO RESPECT FOR LOGIC']), b = [];
            if (p < lines.length && lines[p].t === 'BULLSHIT') { p++; b = block(['YOU HAVE NO RESPECT FOR LOGIC']); }
            if (p >= lines.length) throw Fail('line ' + l.n + ': this if is never closed with YOU HAVE NO RESPECT FOR LOGIC.');
            p++; list.push({ t: 'if', c: cond, a: a, b: b, n: l.n });
          }
          else if (startsWith(l, 'STICK AROUND')) { var wc = rest(l, 'STICK AROUND'), body = block(['CHILL']); if (p >= lines.length) throw Fail('line ' + l.n + ': this loop is never closed with CHILL.'); p++; list.push({ t: 'while', c: wc, body: body, n: l.n }); }
          else if (startsWith(l, 'DO IT NOW')) { var parts = rest(l, 'DO IT NOW').split(/\s+/); list.push({ t: 'call', name: parts[0], args: parts.slice(1), into: null, n: l.n }); }
          else if (startsWith(l, 'GET YOUR ASS TO MARS')) {
            var into = rest(l, 'GET YOUR ASS TO MARS'), nx2 = lines[p];
            if (nx2 && nx2.t === 'DO IT NOW' && lines[p + 1] && lines[p + 1].t === 'I WANT TO ASK YOU A BUNCH OF QUESTIONS AND I WANT TO HAVE THEM ANSWERED IMMEDIATELY') { p += 2; list.push({ t: 'read', into: into, n: l.n }); continue; }
            if (!nx2 || !startsWith(nx2, 'DO IT NOW')) throw Fail('line ' + l.n + ': this needs DO IT NOW on the next line.');
            p++; var pp = rest(nx2, 'DO IT NOW').split(/\s+/); list.push({ t: 'call', name: pp[0], args: pp.slice(1), into: into, n: l.n });
          }
          else if (startsWith(l, 'I\'LL BE BACK')) list.push({ t: 'return', v: rest(l, 'I\'LL BE BACK'), n: l.n });
          else throw Fail('line ' + l.n + ': "' + l.t + '" - I don\'t know that line. (ArnoldC only understands its own movie quotes, in CAPITAL letters.)');
        }
        return list;
      }
      var methods = {}, main = null;
      try {
        while (p < lines.length) {
          var l = lines[p++];
          if (l.t === 'IT\'S SHOWTIME') { main = block(['YOU HAVE BEEN TERMINATED']); if (p >= lines.length) throw Fail('The main part never ends with YOU HAVE BEEN TERMINATED.'); p++; }
          else if (startsWith(l, 'LISTEN TO ME VERY CAREFULLY')) {
            var m = { name: rest(l, 'LISTEN TO ME VERY CAREFULLY'), params: [], returns: false };
            while (p < lines.length && startsWith(lines[p], 'I NEED YOUR CLOTHES YOUR BOOTS AND YOUR MOTORCYCLE')) m.params.push(rest(lines[p++], 'I NEED YOUR CLOTHES YOUR BOOTS AND YOUR MOTORCYCLE'));
            if (p < lines.length && lines[p].t === 'GIVE THESE PEOPLE AIR') { m.returns = true; p++; }
            m.body = block(['HASTA LA VISTA, BABY']); if (p >= lines.length) throw Fail('Method ' + m.name + ' never ends with HASTA LA VISTA, BABY.'); p++;
            methods[m.name] = m;
          } else throw Fail('line ' + l.n + ': everything must be inside IT\'S SHOWTIME ... YOU HAVE BEEN TERMINATED (or a method).');
        }
        if (!main) throw Fail('Where is the show? Start the program with IT\'S SHOWTIME.');
      } catch (e) { if (e.ac) return { out: '', err: e.message }; throw e; }
      function Ret(v) { this.v = v; }
      function exec(list, env) {
        list.forEach(function (s) {
          if (++steps > 1000000) throw Fail('Too many steps. Does STICK AROUND ever stop?');
          switch (s.t) {
            case 'print': var m2 = /^"(.*)"$/.exec(s.v); out += (m2 ? m2[1] : String(val(s.v, env, s.n))) + '\n'; break;
            case 'decl': env[s.name] = val(s.v, env, s.n); break;
            case 'assign':
              if (!(s.target in env)) throw Fail('line ' + s.n + ': the variable ' + s.target + ' doesn\'t exist yet.');
              var acc = val(s.first, env, s.n);
              s.ops.forEach(function (o) {
                var v = val(o.v, env, o.n);
                switch (o.op) {
                  case 'GET UP': acc += v; break; case 'GET DOWN': acc -= v; break; case 'YOU\'RE FIRED': acc *= v; break;
                  case 'HE HAD TO SPLIT': if (!v) throw Fail('line ' + o.n + ': you can\'t split by zero.'); acc = Math.trunc(acc / v); break;
                  case 'I LET HIM GO': if (!v) throw Fail('line ' + o.n + ': you can\'t split by zero.'); acc = acc % v; break;
                  case 'YOU ARE NOT YOU YOU ARE ME': acc = acc === v ? 1 : 0; break; case 'LET OFF SOME STEAM BENNET': acc = acc > v ? 1 : 0; break;
                  case 'CONSIDER THAT A DIVORCE': acc = acc || v ? 1 : 0; break; case 'KNOCK KNOCK': acc = acc && v ? 1 : 0; break;
                }
              });
              env[s.target] = acc; break;
            case 'if': exec(val(s.c, env, s.n) !== 0 ? s.a : s.b, env); break;
            case 'while': while (val(s.c, env, s.n) !== 0) { exec(s.body, env); if (++steps > 1000000) throw Fail('Too many steps. Does STICK AROUND ever stop?'); } break;
            case 'read': var v2 = inp[ii++]; env[s.into] = v2 != null ? parseInt(v2, 10) || 0 : 0; break;
            case 'call':
              var meth = methods[s.name]; if (!meth) throw Fail('line ' + s.n + ': there\'s no method called ' + s.name + '.');
              if (s.args.filter(Boolean).length !== meth.params.length) throw Fail('line ' + s.n + ': ' + s.name + ' needs ' + meth.params.length + ' values.');
              var e2 = {}; meth.params.forEach(function (pn, k) { e2[pn] = val(s.args[k], env, s.n); });
              var r = 0; try { exec(meth.body, e2); } catch (x) { if (x instanceof Ret) r = x.v; else throw x; }
              if (s.into) { if (!(s.into in env)) throw Fail('line ' + s.n + ': the variable ' + s.into + ' doesn\'t exist yet.'); env[s.into] = r; }
              break;
            case 'return': throw new Ret(s.v ? val(s.v, env, s.n) : 0);
          }
        });
      }
      try { exec(main, {}); } catch (e) { if (e.ac) return { out: out, err: e.message }; if (e instanceof Ret) return { out: out, err: null }; throw e; }
      return { out: out, err: null };
    }
  };

  /* ---------------- Rockstar ---------------- */
  var TRUE = /^(right|yes|ok|true)$/i, FALSE = /^(wrong|no|lies|false)$/i, NULL = /^(nothing|nobody|nowhere|gone|null|empty|silence|silent)$/i;
  var PRON = /^(it|he|she|him|her|they|them|ze|hir|zie|zir|xe|xem|ve|ver)$/i;
  var COMMON = /^(a|an|the|my|your|our)$/i;
  var KEYWORDS = /^(is|are|was|were|isn't|aren't|wasn't|weren't|ain't|not|and|or|nor|plus|with|minus|without|times|of|over|between|than|as|higher|greater|bigger|stronger|lower|less|smaller|weaker|high|great|big|strong|low|little|small|weak|taking|says|say|said|into|be|up|down|if|else|while|until|put|let|build|knock|shout|whisper|scream|listen|to|give|return|send|back|takes|wants|break|continue|take|it|top|mysterious|right|yes|ok|true|wrong|no|lies|false|nothing|nobody|nowhere|gone|null|empty)$/i;
  var Rockstar = {
    run: function (code, stdin) {
      function Fail(m) { var e = new Error(m); e.rk = 1; return e; }
      var src = String(code).replace(/\r/g, '').replace(/\([^)]*\)/g, '');
      var rawLines = src.split('\n'), lines = rawLines.map(function (l, i) { return { t: l.trim().replace(/[,.!?;]+$/, '').replace(/\s+/g, ' '), n: i + 1 }; });
      var out = '', steps = 0, inLines = String(stdin || '').split('\n'), li = 0, lastVar = null;
      // ---------- variable names ----------
      function varName(words, i) {
        var w = words[i]; if (!w) return null;
        if (COMMON.test(w) && words[i + 1] && /^[a-z]/i.test(words[i + 1])) return { name: (w + ' ' + words[i + 1]).toLowerCase(), len: 2 };
        if (/^[A-Z]/.test(w) && !KEYWORDS.test(w)) { var k = i, parts = []; while (k < words.length && /^[A-Z]/.test(words[k]) && !KEYWORDS.test(words[k])) parts.push(words[k++]); return { name: parts.join(' ').toLowerCase(), len: parts.length }; }
        if (PRON.test(w)) return { name: '#pron', len: 1 };
        if (/^[a-z]+$/i.test(w) && !KEYWORDS.test(w)) return { name: w.toLowerCase(), len: 1 };
        return null;
      }
      function resolve(n) { if (n === '#pron') { if (!lastVar) throw Fail('"it" doesn\'t point at anything yet.'); return lastVar; } return n; }
      // ---------- expressions ----------
      function tokens(s) { var t = [], re = /"[^"]*"|[^\s,&]+|&|,/g, m; while ((m = re.exec(s))) t.push(m[0]); return t; }
      function parseExpr(s, env, fns) {
        var w = tokens(s), p = 0;
        function lit() {
          var x = w[p];
          if (x == null) throw Fail('Something is missing at the end of "' + s + '".');
          if (/^"/.test(x)) { p++; return x.slice(1, -1); }
          if (/^-?\d+(\.\d+)?$/.test(x)) { p++; return parseFloat(x); }
          if (TRUE.test(x)) { p++; return true; } if (FALSE.test(x)) { p++; return false; } if (NULL.test(x)) { p++; return 0; }
          if (/^mysterious$/i.test(x)) { p++; return undefined; }
          var v = varName(w, p);
          if (!v) throw Fail('I don\'t understand "' + x + '" in "' + s + '".');
          p += v.len;
          var name = resolve(v.name);
          if (w[p] && /^taking$/i.test(w[p])) {
            p++; var args = [arith()]; while (w[p] === ',' || w[p] === '&' || /^(and|n')$/i.test(w[p] || '')) { p++; args.push(arith()); }
            if (!fns[name]) throw Fail('There\'s no function called ' + name + '.');
            return callFn(name, args, env, fns);
          }
          if (!(name in env) && !(name in globals)) throw Fail('"' + name + '" hasn\'t been given a value yet.');
          lastVar = name;
          return name in env ? env[name] : globals[name];
        }
        function unary() { if (/^not$/i.test(w[p] || '')) { p++; return !truthy(unary()); } return lit(); }
        function mul() { var a = unary(); while (/^(times|of|over|between)$/i.test(w[p] || '')) { var o = w[p++].toLowerCase(), b = unary(); a = o === 'over' || o === 'between' ? a / b : a * b; } return a; }
        function arith() { var a = mul(); while (/^(plus|with|minus|without)$/i.test(w[p] || '')) { var o = w[p++].toLowerCase(), b = mul(); a = o === 'plus' || o === 'with' ? (typeof a === 'string' || typeof b === 'string' ? show(a) + show(b) : a + b) : a - b; } return a; }
        function cmp() {
          var a = arith();
          if (/^(is|are|was|were|ain't|isn't|aren't|wasn't|weren't)$/i.test(w[p] || '')) {
            var neg = /n't$/i.test(w[p]); p++;
            if (/^not$/i.test(w[p] || '')) { neg = true; p++; }
            var x = (w[p] || '').toLowerCase();
            if (/^(higher|greater|bigger|stronger)$/.test(x) && /^than$/i.test(w[p + 1] || '')) { p += 2; return arith() < a; }
            if (/^(lower|less|smaller|weaker)$/.test(x) && /^than$/i.test(w[p + 1] || '')) { p += 2; return arith() > a; }
            if (x === 'as' && /^as$/i.test(w[p + 2] || '')) { var kind = w[p + 1].toLowerCase(); p += 3; var b = arith(); return /^(high|great|big|strong)$/.test(kind) ? a >= b : a <= b; }
            var r = equal(a, arith()); return neg ? !r : r;
          }
          return a;
        }
        function and() { var a = cmp(); while (/^and$/i.test(w[p] || '')) { p++; var b = cmp(); a = truthy(a) && truthy(b); } return a; }
        function or() { var a = and(); while (/^(or|nor)$/i.test(w[p] || '')) { var o = w[p++].toLowerCase(), b = and(); a = o === 'or' ? truthy(a) || truthy(b) : !(truthy(a) || truthy(b)); } return a; }
        var v = or();
        if (p < w.length) throw Fail('I don\'t understand "' + w.slice(p).join(' ') + '" in "' + s + '".');
        return v;
      }
      function truthy(v) { return !(v === false || v === 0 || v === '' || v === undefined || v === null); }
      function equal(a, b) { if (typeof a === 'boolean' || typeof b === 'boolean') return truthy(a) === truthy(b); return a == b; }
      function show(v) { if (v === undefined) return 'mysterious'; if (v === true) return 'true'; if (v === false) return 'false'; if (typeof v === 'number') return String(+v.toFixed(10)); return String(v); }
      function poetic(rest) {
        var dot = rest.indexOf('.'), words = (dot >= 0 ? rest.slice(0, dot) : rest).split(/[\s,]+/).filter(Boolean), dec = dot >= 0 ? rest.slice(dot + 1).split(/\s+/).filter(Boolean) : [];
        var digits = words.map(function (x) { return x.replace(/[^A-Za-z]/g, '').length % 10; }).join('');
        var d2 = dec.map(function (x) { return x.replace(/[^A-Za-z]/g, '').length % 10; }).join('');
        return parseFloat((digits || '0') + (d2 ? '.' + d2 : ''));
      }
      var globals = {}, fns = {};
      // ---------- blocks ----------
      var p = 0;
      function block(top) {
        var list = [];
        while (p < lines.length) {
          var l = lines[p];
          if (!l.t) { p++; if (top) continue; return list; }
          if (/^else$/i.test(l.t)) return list;
          p++;
          var m, t = l.t;
          if ((m = /^(if|while|until) (.+)$/i.exec(t))) {
            var body = block(false), els = [];
            if (/^if$/i.test(m[1]) && p < lines.length && /^else$/i.test(lines[p].t)) { p++; els = block(false); }
            list.push({ t: m[1].toLowerCase(), c: m[2], body: body, els: els, n: l.n }); continue;
          }
          if ((m = /^([A-Za-z][\w ]*?) (takes|wants) (.+)$/.exec(t))) { var params = m[3].split(/\s*(?:,|&|\band\b|\bn'\b)\s*/i).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean); var fb = block(false); fns[m[1].toLowerCase()] = { params: params, body: fb }; continue; }
          list.push({ t: 'line', s: t, n: l.n });
        }
        return list;
      }
      function Brk() { } function Cont() { } function Ret(v) { this.v = v; }
      function callFn(name, args, env, fns2) {
        var f = fns[name], e2 = Object.create(null); f.params.forEach(function (pn, k) { e2[pn] = args[k]; });
        try { exec(f.body, e2); } catch (x) { if (x instanceof Ret) return x.v; throw x; }
        return undefined;
      }
      function exec(list, env) {
        for (var i = 0; i < list.length; i++) {
          if (++steps > 1000000) throw Fail('Too many steps. Does a loop ever stop?');
          var s = list[i];
          if (s.t === 'if') { exec(truthy(parseExpr(s.c, env, fns)) ? s.body : s.els, env); continue; }
          if (s.t === 'while' || s.t === 'until') {
            while (truthy(parseExpr(s.c, env, fns)) === (s.t === 'while')) { try { exec(s.body, env); } catch (x) { if (x instanceof Brk) break; if (x instanceof Cont) continue; throw x; } if (++steps > 1000000) throw Fail('Too many steps. Does the loop ever stop?'); }
            continue;
          }
          line(s.s, env, s.n);
        }
      }
      function setVar(env, name, v) { name = resolve(name); lastVar = name; if (env !== globals && !(name in env) && name in globals) globals[name] = v; else env[name] = v; }
      function line(t, env, n) {
        var m;
        try {
          if ((m = /^(say|shout|whisper|scream) (.+)$/i.exec(t))) { out += show(parseExpr(m[2], env, fns)) + '\n'; return; }
          if ((m = /^put (.+) into (.+)$/i.exec(t))) { var v = parseExpr(m[1], env, fns), vn = varName(tokens(m[2]), 0); if (!vn) throw Fail('"' + m[2] + '" isn\'t a variable name.'); setVar(env, vn.name, v); return; }
          if ((m = /^let (.+?) be (.+)$/i.exec(t))) { var vn2 = varName(tokens(m[1]), 0); setVar(env, vn2.name, parseExpr(m[2], env, fns)); return; }
          if ((m = /^build (.+?) up((?:,? up)*)$/i.exec(t))) { var b = varName(tokens(m[1]), 0), nm = resolve(b.name), env2 = nm in env ? env : globals; env2[nm] = (env2[nm] || 0) + 1 + (m[2].match(/up/gi) || []).length; lastVar = nm; return; }
          if ((m = /^knock (.+?) down((?:,? down)*)$/i.exec(t))) { var k = varName(tokens(m[1]), 0), nm2 = resolve(k.name), env3 = nm2 in env ? env : globals; env3[nm2] = (env3[nm2] || 0) - 1 - (m[2].match(/down/gi) || []).length; lastVar = nm2; return; }
          if ((m = /^listen to (.+)$/i.exec(t))) { var lv = varName(tokens(m[1]), 0), raw = li < inLines.length ? inLines[li++] : ''; setVar(env, lv.name, /^-?\d+(\.\d+)?$/.test(raw.trim()) ? parseFloat(raw) : raw); return; }
          if (/^(break|break it down)$/i.test(t)) throw new Brk();
          if (/^(continue|take it to the top)$/i.test(t)) throw new Cont();
          if ((m = /^(give back|return|send back|send|give) (.+)$/i.exec(t))) throw new Ret(parseExpr(m[2], env, fns));
          if ((m = /^(.+?) (says|said) (.*)$/i.exec(t))) { var sv = varName(tokens(m[1]), 0); if (sv && sv.len === tokens(m[1]).length) { var rawLine = rawLines[n - 1], at = rawLine.search(/\b(says|said) /i); setVar(env, sv.name, rawLine.slice(at).replace(/^(says|said) /i, '')); return; } }
          if ((m = /^(.+?) (is|are|was|were|'s|'re) (.+)$/i.exec(t)) || (m = /^(.+?)('s|'re) (.+)$/i.exec(t))) {
            var tv = varName(tokens(m[1]), 0);
            if (tv && tv.len === tokens(m[1]).length) {
              var rhs = m[3], first = tokens(rhs)[0];
              var isLit = /^"/.test(rhs) || /^-?\d/.test(rhs) || TRUE.test(rhs) || FALSE.test(rhs) || NULL.test(rhs) || /^mysterious$/i.test(rhs);
              if (isLit) setVar(env, tv.name, parseExpr(rhs, env, fns));
              else setVar(env, tv.name, poetic(rawLines[n - 1].slice(rawLines[n - 1].search(/ (is|are|was|were) /i) + 1).replace(/^(is|are|was|were) /i, '').replace(/\([^)]*\)/g, '')));
              return;
            }
          }
          var fc = /^(.+?) taking (.+)$/i.exec(t); if (fc) { parseExpr(t, env, fns); return; }
          throw Fail('I don\'t understand this lyric.');
        } catch (e) { if (e.rk && !/^line /.test(e.message)) e.message = 'line ' + n + ': ' + e.message; throw e; }
      }
      try { var prog = block(true); exec(prog, globals); }
      catch (e) { if (e.rk) return { out: out, err: e.message }; if (e instanceof Brk || e instanceof Cont || e instanceof Ret) return { out: out, err: null }; if (e instanceof RangeError) return { out: out, err: 'A function called itself too many times.' }; throw e; }
      return { out: out, err: null };
    }
  };
  G.ArnoldC = ArnoldC; G.Rockstar = Rockstar;
})();
