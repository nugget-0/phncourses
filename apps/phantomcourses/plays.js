/* Shakespeare (programs are plays) and Chef (programs are recipes), for PhantomCourses / Nugget Learn. */
(function () {
  var G = typeof self !== 'undefined' ? self : window;
  function romanToInt(s) { var v = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }, t = 0; s = s.toUpperCase(); for (var i = 0; i < s.length; i++) { var a = v[s[i]], b = v[s[i + 1]] || 0; t += a < b ? -a : a; } return t; }

  /* ---------------- Shakespeare ---------------- */
  var POS = 'lord king queen angel flower rose hero cat cow purse horse happiness joy heaven sun sky squirrel tree town brother sister father mother son daughter uncle aunt cousin kingdom nose plum road rock pony hamster fellow god lady gentleman day fine summer'.split(' ');
  var NEG = 'pig toad coward devil death hell war plague snake villain beggar wolf famine hound hog leech lie misfortune starvation thief trouble codpiece goat curse blister bastard'.split(' ');
  var NEUTRAL = 'animal aunt brother cat chihuahua cousin cow daughter door face father fellow granddaughter grandfather grandmother grandson hair hamster horse lamp lantern mistletoe moon morning mother nephew niece nose purse road roman sister sky son squirrel stone wall thing town tree uncle wind'.split(' ');
  var GREATER = /\b(better|bigger|fresher|friendlier|nicer|jollier|stronger|cuter|larger|happier)\b/, LESS = /\b(worse|smaller|punier|weaker|uglier)\b/;
  var Shakespeare = {
    run: function (code, stdin) {
      var src = String(code).replace(/\r/g, '');
      function fail(m) { var e = new Error(m); e.sp = 1; throw e; }
      try {
        var firstDot = src.indexOf('.');
        if (firstDot < 0) fail('A play starts with a title that ends with a full stop.');
        var rest = src.slice(firstDot + 1), actAt = rest.search(/\bAct\s+[IVXLCDM]+\s*:/i);
        if (actAt < 0) fail('There\'s no "Act I:" in the play.');
        var persText = rest.slice(0, actAt), body = rest.slice(actAt), chars = {};
        persText.split('\n').forEach(function (line) { var m = /^\s*([A-Z][A-Za-z' ]*?)\s*,/.exec(line); if (m) chars[m[1].toLowerCase()] = { v: 0, stack: [], name: m[1] }; });
        if (!Object.keys(chars).length) fail('List the characters before Act I, like "Romeo, a young man."');
        var names = Object.keys(chars).sort(function (a, b) { return b.length - a.length; });
        // split into scenes and events
        var events = [], scenes = {}, act = 0, re = /(Act\s+([IVXLCDM]+)\s*:[^\n]*)|(Scene\s+([IVXLCDM]+)\s*:[^\n]*)|(\[[^\]]*\])|(([A-Z][A-Za-z' ]*?)\s*:)/g, m, last = 0, speaker = null, pieces = [];
        while ((m = re.exec(body))) {
          if (speaker && m.index > last) pieces.push({ t: 'lines', who: speaker, text: body.slice(last, m.index) });
          if (m[1]) { act = romanToInt(m[2]); pieces.push({ t: 'act', n: act }); speaker = null; }
          else if (m[3]) { pieces.push({ t: 'scene', act: act, n: romanToInt(m[4]) }); speaker = null; }
          else if (m[5]) { pieces.push({ t: 'stage', text: m[5].slice(1, -1) }); speaker = null; }
          else { var nm = m[7].toLowerCase().trim(); if (chars[nm]) speaker = nm; else { re.lastIndex = m.index + m[0].length; continue; } }
          last = re.lastIndex;
        }
        if (speaker && last < body.length) pieces.push({ t: 'lines', who: speaker, text: body.slice(last) });
        pieces.forEach(function (p) {
          if (p.t === 'scene') scenes[p.act + ':' + p.n] = events.length;
          if (p.t === 'act') { scenes[p.n + ':0'] = events.length; return; }
          if (p.t === 'lines') p.text.split(/(?<=[.!?])/).forEach(function (s) { s = s.trim(); if (s) events.push({ t: 'say', who: p.who, s: s, act: curAct }); });
          else { if (p.t === 'scene') curAct = p.act; events.push(p); }
        });
        var curAct = 0;
      } catch (e) { if (e.sp) return { out: '', err: e.message }; throw e; }
      // fix act numbers on events
      var a2 = 0; events.forEach(function (e) { if (e.t === 'scene') a2 = e.act; e.inAct = a2; });
      var stage = [], out = '', cond = null, inp = String(stdin || ''), ip = 0, steps = 0, pc = 0;
      function other(who) { var o = stage.filter(function (n) { return n !== who; }); if (stage.indexOf(who) < 0) fail(chars[who].name + ' is talking but isn\'t on stage. Use [Enter ' + chars[who].name + '].'); if (o.length !== 1) fail(chars[who].name + ' says "you", but ' + (o.length ? 'there are ' + (o.length + 1) + ' people on stage, so who is "you"?' : 'nobody else is on stage!')); return o[0]; }
      function value(t, who) {
        t = t.trim().replace(/^(as\s+\w+\s+as\s+)/, '').trim();
        var mm;
        if (/^(nothing|zero)$/.test(t)) return 0;
        if ((mm = /^the sum of (.+?) and (.+)$/.exec(t))) return value(mm[1], who) + value(mm[2], who);
        if ((mm = /^the difference between (.+?) and (.+)$/.exec(t))) return value(mm[1], who) - value(mm[2], who);
        if ((mm = /^the product of (.+?) and (.+)$/.exec(t))) return value(mm[1], who) * value(mm[2], who);
        if ((mm = /^the quotient between (.+?) and (.+)$/.exec(t))) { var d = value(mm[2], who); if (!d) fail('Dividing by nothing!'); return Math.trunc(value(mm[1], who) / d); }
        if ((mm = /^the remainder of the quotient between (.+?) and (.+)$/.exec(t))) { var d2 = value(mm[2], who); if (!d2) fail('Dividing by nothing!'); return value(mm[1], who) % d2; }
        if ((mm = /^the square of (.+)$/.exec(t))) { var s = value(mm[1], who); return s * s; }
        if ((mm = /^the cube of (.+)$/.exec(t))) { var c = value(mm[1], who); return c * c * c; }
        if ((mm = /^the square root of (.+)$/.exec(t))) return Math.floor(Math.sqrt(value(mm[1], who)));
        if ((mm = /^twice (.+)$/.exec(t))) return 2 * value(mm[1], who);
        if (/^(you|thee|thou|thyself|yourself)$/.test(t)) return chars[other(who)].v;
        if (/^(i|me|myself)$/.test(t)) return chars[who].v;
        for (var k = 0; k < names.length; k++) if (t === names[k]) return chars[names[k]].v;
        var words = t.split(/\s+/).filter(function (w) { return !/^(a|an|the|my|your|his|her|their|our|thy|its)$/.test(w); });
        if (!words.length) fail('I don\'t understand the value "' + t + '".');
        var noun = words[words.length - 1], adj = words.length - 1;
        var sign = NEG.indexOf(noun) >= 0 ? -1 : 1;
        if (NEG.indexOf(noun) < 0 && POS.indexOf(noun) < 0 && NEUTRAL.indexOf(noun) < 0) fail('"' + noun + '" isn\'t a noun Shakespeare knows. Try cat, flower, hero (worth 1) or pig, toad, coward (worth -1).');
        return sign * Math.pow(2, adj);
      }
      function goTo(kind, n, who) { var key = kind === 'act' ? n + ':0' : events[pc - 1].inAct + ':' + n; if (scenes[key] == null) fail('There\'s no ' + kind + ' ' + n + ' to go to.'); pc = scenes[key]; }
      try {
        while (pc < events.length) {
          if (++steps > 500000) fail('The play goes on forever (too many steps).');
          var ev = events[pc++];
          if (ev.t === 'stage') {
            var st = ev.text.trim(), sm;
            if ((sm = /^enter\s+(.+)$/i.exec(st))) sm[1].split(/\s*(?:,|\band\b)\s*/i).forEach(function (n) { n = n.trim().toLowerCase(); if (!chars[n]) fail(n + ' isn\'t in the list of characters.'); if (stage.indexOf(n) < 0) stage.push(n); });
            else if ((sm = /^exit\s+(.+)$/i.exec(st))) { var n1 = sm[1].trim().toLowerCase(); stage = stage.filter(function (x) { return x !== n1; }); }
            else if ((sm = /^exeunt\s*(.*)$/i.exec(st))) { if (!sm[1].trim()) stage = []; else sm[1].split(/\s*(?:,|\band\b)\s*/i).forEach(function (n) { n = n.trim().toLowerCase(); stage = stage.filter(function (x) { return x !== n; }); }); }
            continue;
          }
          if (ev.t !== 'say') continue;
          var who = ev.who, s0 = ev.s.replace(/[.!?]$/, '').trim(), s = s0.toLowerCase().replace(/\s+/g, ' '), mm;
          if ((mm = /^if (so|not),\s*(.+)$/.exec(s))) { if (cond === null) fail('"If so" needs a question first.'); if ((mm[1] === 'so') !== cond) continue; s = mm[2]; }
          if ((mm = /^(?:let us|we shall|we must) (?:proceed|return) to (act|scene) ([ivxlcdm]+)$/.exec(s))) { goTo(mm[1], romanToInt(mm[2]), who); continue; }
          if (/^(speak|open) (your|thy) mind$/.test(s) && /^speak/.test(s)) { out += String.fromCharCode(chars[other(who)].v); continue; }
          if (/^open (your|thy) heart$/.test(s)) { out += String(chars[other(who)].v); continue; }
          if (/^listen to (your|thy) heart$/.test(s)) { while (ip < inp.length && !/[-0-9]/.test(inp[ip])) ip++; var nm2 = /^-?\d+/.exec(inp.slice(ip)); chars[other(who)].v = nm2 ? +nm2[0] : 0; if (nm2) ip += nm2[0].length; continue; }
          if (/^open (your|thy) mind$/.test(s)) { chars[other(who)].v = ip < inp.length ? inp.charCodeAt(ip++) : -1; continue; }
          if ((mm = /^remember (.+)$/.exec(s))) { chars[other(who)].stack.push(value(mm[1], who)); continue; }
          if (/^recall\b/.test(s)) { var o2 = chars[other(who)]; if (!o2.stack.length) fail(o2.name + ' has nothing to recall!'); o2.v = o2.stack.pop(); continue; }
          if ((mm = /^(?:is|am|are|art) (.+?) (?:as \w+ as|(\w+) than) (.+)$/.exec(s))) {
            var lhs = value(mm[1], who), rhs = value(mm[3], who), neg = / not /.test(' ' + mm[1] + ' ');
            if (!mm[2]) cond = lhs === rhs; else if (GREATER.test(mm[2])) cond = lhs > rhs; else if (LESS.test(mm[2])) cond = lhs < rhs; else fail('I don\'t know the comparison "' + mm[2] + ' than". Try better than or worse than.');
            continue;
          }
          if ((mm = /^(?:you|thou)(?: are| art)?(?: as \w+ as)? (.+)$/.exec(s))) { chars[other(who)].v = value(mm[1], who); continue; }
          if ((mm = /^(?:i am|i'm)(?: as \w+ as)? (.+)$/.exec(s))) { chars[who].v = value(mm[1], who); continue; }
          fail(chars[who].name + ' says "' + s0 + '", but I don\'t understand that line.');
        }
      } catch (e) { if (e.sp) return { out: out, err: e.message }; throw e; }
      return { out: out, err: null };
    }
  };

  /* ---------------- Chef ---------------- */
  var Chef = {
    run: function (code, stdin) {
      var src = String(code).replace(/\r/g, '');
      function fail(m) { var e = new Error(m); e.chef = 1; throw e; }
      try {
        var im = /Ingredients\.\s*\n([\s\S]*?)\n\s*Method\.\s*\n([\s\S]*)$/i.exec(src);
        if (!im) fail('A recipe needs an "Ingredients." list and then a "Method.".');
        var ings = {}, order = [];
        im[1].split('\n').forEach(function (line) {
          line = line.trim(); if (!line) return;
          var m = /^(\d+)?\s*(?:(heaped|level)\s+)?(?:(g|kg|pinch(?:es)?|ml|l|dash(?:es)?|cups?|teaspoons?|tablespoons?)\s+)?(.+)$/i.exec(line);
          if (!m) m = [null, undefined, null, null, line];
          var unit = (m[3] || '').toLowerCase(), liquid = /^(ml|l|dash)/.test(unit), name = m[4].trim().toLowerCase();
          ings[name] = { v: m[1] != null ? +m[1] : null, liquid: liquid };
          order.push(name);
        });
        var methodText = im[2], serves = 0, sm = /\bServes\s+(\d+)\s*\.?\s*$/i.exec(methodText);
        if (sm) { serves = +sm[1]; methodText = methodText.slice(0, sm.index); }
        var stmts = methodText.replace(/\s+/g, ' ').split('.').map(function (s) { return s.trim(); }).filter(Boolean);
      } catch (e) { if (e.chef) return { out: '', err: e.message }; throw e; }
      var bowls = [[]], dishes = [[]], out = '', inp = String(stdin || '').split(/\s+/).filter(Boolean), ii = 0, steps = 0;
      function bowl(n) { n = n ? n - 1 : 0; while (bowls.length <= n) bowls.push([]); return bowls[n]; }
      function dish(n) { n = n ? n - 1 : 0; while (dishes.length <= n) dishes.push([]); return dishes[n]; }
      function ord(s) { var m = s && /(\d+)(?:st|nd|rd|th)/.exec(s); return m ? +m[1] : 0; }
      function ing(name) { name = name.trim().toLowerCase().replace(/^the\s+/, ''); if (!ings[name]) fail('"' + name + '" isn\'t in the ingredients list.'); if (ings[name].v == null) fail('"' + name + '" has no amount yet. Give it a number in the ingredients, or Take it from the refrigerator.'); return ings[name]; }
      function top(b) { if (!b.length) fail('The mixing bowl is empty!'); return b[b.length - 1]; }
      // loops: find matching "until"
      var loops = {};
      (function () {
        var st = [];
        stmts.forEach(function (s, k) {
          if (/ until \w+$/i.test(' ' + s) || /^\w+ until \w+$/i.test(s)) { var o = st.pop(); if (o == null) fail('"' + s + '" has no loop start.'); loops[o] = k; loops[k] = o; }
          else if (/^\w+ the [\w ]+$/i.test(s) && !/^(put|fold|add|remove|combine|divide|liquefy|liquify|stir|mix|clean|pour|take|serve|refrigerate|set)\b/i.test(s)) st.push(k);
        });
        if (st.length) fail('"' + stmts[st[0]] + '" starts a loop that never ends (it needs a "... until ...ed" line).');
      })();
      try {
        var pc = 0;
        while (pc < stmts.length) {
          if (++steps > 500000) fail('The kitchen is on fire (too many steps). Does a loop ever end?');
          var s = stmts[pc], m, k = pc;
          pc++;
          if ((m = /^Take (.+?) from (?:the )?refrigerator$/i.exec(s))) { var t = inp[ii++]; ings[m[1].trim().toLowerCase()].v = t != null ? +t : 0; }
          else if ((m = /^Put (.+?) into (?:the )?(?:(\d+\w\w) )?mixing bowl$/i.exec(s))) { var g1 = ing(m[1]); bowl(ord(m[2])).push({ v: g1.v, liquid: g1.liquid }); }
          else if ((m = /^Fold (.+?) into (?:the )?(?:(\d+\w\w) )?mixing bowl$/i.exec(s))) { var b1 = bowl(ord(m[2])); if (!b1.length) fail('Can\'t fold from an empty bowl.'); var it = b1.pop(), nm = m[1].trim().toLowerCase(); if (!ings[nm]) fail('"' + nm + '" isn\'t in the ingredients list.'); ings[nm].v = it.v; }
          else if ((m = /^Add dry ingredients(?: to (?:the )?(?:(\d+\w\w) )?mixing bowl)?$/i.exec(s))) { var sum = 0; order.forEach(function (n) { if (!ings[n].liquid && ings[n].v != null) sum += ings[n].v; }); bowl(ord(m[1])).push({ v: sum, liquid: false }); }
          else if ((m = /^(Add|Remove|Combine|Divide) (.+?)(?: (?:to|from|into) (?:the )?(?:(\d+\w\w) )?mixing bowl)?$/i.exec(s))) {
            var g2 = ing(m[2]), b2 = bowl(ord(m[3])), tp = top(b2), op = m[1].toLowerCase();
            if (op === 'add') tp.v += g2.v; else if (op === 'remove') tp.v -= g2.v; else if (op === 'combine') tp.v *= g2.v; else { if (!g2.v) fail('Can\'t divide by 0.'); tp.v = Math.trunc(tp.v / g2.v); }
          }
          else if ((m = /^Liqu[ei]fy contents of the (?:(\d+\w\w) )?mixing bowl$/i.exec(s))) bowl(ord(m[1])).forEach(function (x) { x.liquid = true; });
          else if ((m = /^Liqu[ei]fy (.+)$/i.exec(s))) ing(m[1]).liquid = true;
          else if ((m = /^Stir (?:the (?:(\d+\w\w) )?mixing bowl )?for (\d+) minutes?$/i.exec(s))) { var b3 = bowl(ord(m[1])), n3 = Math.min(+m[2], b3.length - 1); if (n3 > 0) { var x = b3.pop(); b3.splice(b3.length - n3, 0, x); } }
          else if ((m = /^Clean (?:the )?(?:(\d+\w\w) )?mixing bowl$/i.exec(s))) bowl(ord(m[1])).length = 0;
          else if ((m = /^Mix (?:the (?:(\d+\w\w) )?mixing bowl )?well$/i.exec(s))) { var b4 = bowl(ord(m[1])); for (var z = b4.length - 1; z > 0; z--) { var j = Math.floor(Math.random() * (z + 1)), tmp = b4[z]; b4[z] = b4[j]; b4[j] = tmp; } }
          else if ((m = /^Pour contents of the (?:(\d+\w\w) )?mixing bowl into the (?:(\d+\w\w) )?baking dish$/i.exec(s))) { var src2 = bowl(ord(m[1])), d = dish(ord(m[2])); src2.forEach(function (x) { d.push({ v: x.v, liquid: x.liquid }); }); }
          else if (/^Set aside$/i.test(s)) { var start = null; for (var q = k; q >= 0; q--) if (loops[q] != null && loops[q] > k) { start = q; break; } if (start == null) fail('"Set aside" only works inside a loop.'); pc = loops[start] + 1; }
          else if ((m = /^Refrigerate(?: for (\d+) hours?)?$/i.exec(s))) { if (m[1]) serves = +m[1]; break; }
          else if (/^Serve with/i.test(s)) { }
          else if (loops[k] != null && loops[k] > k) { var lm = /^\w+ the (.+)$/i.exec(s); if (!ing(lm[1]).v) pc = loops[k] + 1; }
          else if (loops[k] != null) {
            var um = /^(?:\w+ (?:the )?(.+?) )?until \w+$/i.exec(s);
            if (um && um[1]) { var gi = ing(um[1]); gi.v -= 1; }
            pc = loops[k];
          }
          else fail('The chef doesn\'t understand "' + s + '."');
        }
      } catch (e) { if (e.chef) return { out: out, err: e.message }; throw e; }
      for (var n = 0; n < serves; n++) { var dd = dishes[n] || []; for (var i = dd.length - 1; i >= 0; i--) out += dd[i].liquid ? String.fromCharCode(dd[i].v) : dd[i].v + ' '; }
      return { out: out, err: null };
    }
  };
  G.Shakespeare = Shakespeare; G.Chef = Chef;
})();
