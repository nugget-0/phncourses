/* Regex tester, JSON checker, YAML reader and Markdown renderer for the lessons.
   Data.regex(code, text)   Data.json(code)   Data.yaml(code)   Markup.md(text) -> HTML */
(function () {
  var G = typeof self !== 'undefined' ? self : window;

  /* ---------- JSON-style pretty printing (used by JSON and YAML) ---------- */
  function pretty(v, ind) {
    ind = ind || '';
    var next = ind + '  ';
    if (v === null) return 'null';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      if (v.every(function (x) { return x === null || typeof x !== 'object'; }) && JSON.stringify(v).length < 60) return '[' + v.map(function (x) { return pretty(x); }).join(', ') + ']';
      return '[\n' + v.map(function (x) { return next + pretty(x, next); }).join(',\n') + '\n' + ind + ']';
    }
    var ks = Object.keys(v);
    if (!ks.length) return '{}';
    return '{\n' + ks.map(function (k) { return next + JSON.stringify(k) + ': ' + pretty(v[k], next); }).join(',\n') + '\n' + ind + '}';
  }
  function lineCol(src, pos) { var before = src.slice(0, pos); var l = before.split('\n'); return { line: l.length, col: l[l.length - 1].length + 1 }; }
  function describe(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return 'a list of ' + v.length + ' item' + (v.length === 1 ? '' : 's');
    if (typeof v === 'object') { var n = Object.keys(v).length; return 'an object with ' + n + ' key' + (n === 1 ? '' : 's'); }
    return 'a ' + typeof v;
  }

  /* ---------- JSON ---------- */
  function json(code) {
    var src = String(code || '');
    if (!src.trim()) return { out: '', err: 'The JSON is empty. Start with { or [' };
    // friendly checks first, since JSON.parse's messages are hard to read
    var hints = [
      [/\/\/|\/\*/, "JSON can't have comments (// or /* */). Take them out."],
      [/,\s*[}\]]/, 'There\'s a comma before a closing } or ]. JSON doesn\'t allow a comma after the last item.'],
      [/'[^'\n]*'\s*[:,}\]]|:\s*'/, 'JSON text must use "double quotes", not \'single quotes\'.'],
      [/[{,]\s*[A-Za-z_]\w*\s*:/, 'Every key needs "double quotes" around it, like "name": "Ava".'],
      [/:\s*(undefined|NaN|Infinity)\b/, "JSON doesn't have undefined, NaN or Infinity. Use null or a number."],
      [/"\s*\n\s*"/, 'Two values are on separate lines with no comma between them.'],
      [/:\s*(True|False|None|TRUE|FALSE|Null|NULL)\b/, 'In JSON, it\'s lowercase: true, false and null.']
    ];
    try {
      var v = JSON.parse(src);
      return { out: '✓ Valid JSON: ' + describe(v) + '\n' + pretty(v) + '\n', err: '' };
    } catch (e) {
      var msg = String(e.message), pos = null, m;
      if ((m = /position (\d+)/.exec(msg))) pos = +m[1];
      if ((m = /line (\d+) column (\d+)/.exec(msg))) pos = null;
      var where = pos !== null ? lineCol(src, pos) : m ? { line: +m[1], col: +m[2] } : null;
      var hint = '';
      for (var i = 0; i < hints.length; i++) {
        var hm = hints[i][0].exec(src);
        if (hm) { var lc = lineCol(src, hm.index); hint = hints[i][1]; where = where && where.line < lc.line ? where : lc; break; }
      }
      if (!hint) hint = /Unexpected end/.test(msg) ? 'The JSON ends too early. Check that every { has a } and every [ has a ].' : /Unexpected token/.test(msg) ? 'Something unexpected is here. Check commas, quotes and brackets.' : msg;
      return { out: '', err: (where ? 'Line ' + where.line + ': ' : '') + hint };
    }
  }

  /* ---------- YAML (the common parts) ---------- */
  function YErr(msg, line) { this.message = msg; this.line = line; }
  function yamlScalar(s, line) {
    s = s.trim();
    if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
    if (s === 'true' || s === 'True' || s === 'TRUE') return true;
    if (s === 'false' || s === 'False' || s === 'FALSE') return false;
    if (s[0] === '"') { if (s[s.length - 1] !== '"' || s.length < 2) throw new YErr('This text is missing its closing ".', line); try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); } }
    if (s[0] === "'") { if (s[s.length - 1] !== "'" || s.length < 2) throw new YErr("This text is missing its closing '.", line); return s.slice(1, -1).replace(/''/g, "'"); }
    if (s[0] === '[' || s[0] === '{') return yamlFlow(s, line);
    if (/^[-+]?\d+$/.test(s)) return parseInt(s, 10);
    if (/^[-+]?(\d+\.\d*|\.\d+|\d+)([eE][-+]?\d+)?$/.test(s)) return parseFloat(s);
    if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
    if (s[0] === '&' || s[0] === '*') throw new YErr("Anchors (& and *) aren't in the learning version of YAML.", line);
    if (/^[|>]/.test(s)) return s;
    return s;
  }
  function yamlFlow(s, line) {
    var i = 0;
    var ws = function () { while (/\s/.test(s[i] || '')) i++; };
    var val = function () {
      ws();
      if (s[i] === '[') { i++; var a = []; ws(); if (s[i] === ']') { i++; return a; } for (;;) { a.push(val()); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === ']') { i++; return a; } throw new YErr('A [ list ] is missing a comma or its ].', line); } }
      if (s[i] === '{') { i++; var o = {}; ws(); if (s[i] === '}') { i++; return o; } for (;;) { ws(); var k = scal(':'); if (s[i] !== ':') throw new YErr('Inside { }, write key: value pairs.', line); i++; o[k] = val(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === '}') { i++; return o; } throw new YErr('A { map } is missing a comma or its }.', line); } }
      return yamlScalar(scal(), line);
    };
    var scal = function (stopColon) {
      ws();
      var st = i;
      if (s[i] === '"' || s[i] === "'") { var q = s[i]; i++; while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; i++; } i++; return stopColon ? yamlScalar(s.slice(st, i), line) : s.slice(st, i); }
      while (i < s.length && !/[,\]}]/.test(s[i]) && !(stopColon && s[i] === ':')) i++;
      return stopColon ? String(yamlScalar(s.slice(st, i), line)) : s.slice(st, i);
    };
    var v = val(); ws();
    if (i < s.length) throw new YErr('Something extra is after the closing bracket.', line);
    return v;
  }
  function yaml(code) {
    var raw = String(code || '').replace(/\r/g, '').split('\n');
    var L = [];
    raw.forEach(function (text, n) {
      if (/^\t/.test(text) || /^ *\t/.test(text)) throw new YErr("YAML doesn't allow tabs for indenting. Use spaces.", n + 1);
      // strip comments that aren't inside quotes
      var out = '', q = null;
      for (var i = 0; i < text.length; i++) {
        var c = text[i];
        if (q) { out += c; if (c === q) q = null; continue; }
        if ((c === '"' || c === "'") && (i === 0 || /[\s:\-\[{,]/.test(text[i - 1]))) { q = c; out += c; continue; }
        if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) break;
        out += c;
      }
      if (/^---\s*$/.test(out) || /^\.\.\.\s*$/.test(out)) return;
      L.push({ ind: /^ */.exec(out)[0].length, text: out.trim(), raw: text, n: n + 1 });
    });
    var lines = L.filter(function (l) { return l.text !== ''; });
    var pos = 0;
    var blockScalar = function (style, parentInd) {
      var collected = [], minInd = null;
      while (pos < lines.length && lines[pos].ind > parentInd) {
        var l = lines[pos];
        if (minInd === null) minInd = l.ind;
        collected.push(l.raw.slice(minInd));
        pos++;
      }
      var keep = style[1] === '+', strip = style[1] === '-';
      var text = style[0] === '|' ? collected.join('\n') : collected.join(' ').replace(/\s+\n/g, '\n');
      return strip ? text : text + '\n';
    };
    var parseBlock = function (ind) {
      var first = lines[pos];
      if (!first) return null;
      if (/^-( |$)/.test(first.text)) return parseSeq(first.ind);
      return parseMap(first.ind);
    };
    var parseValueAfter = function (rest, l, ownInd) {
      // what comes after "key:" or "- "
      if (rest === '') {
        var nx = lines[pos];
        if (nx && (nx.ind > ownInd || (nx.ind === ownInd && /^-( |$)/.test(nx.text) && !l.isItem))) return parseBlock(nx.ind);
        return null;
      }
      if (/^[|>][-+]?$/.test(rest)) return blockScalar(rest, ownInd);
      return yamlScalar(rest, l.n);
    };
    var splitKey = function (text, n) {
      var m;
      if ((m = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*:(?:\s+(.*)|$)/.exec(text))) return { key: String(yamlScalar(m[1], n)), rest: (m[2] || '').trim() };
      if ((m = /^([^:#]+?)\s*:(?:\s+(.*)|$)/.exec(text))) return { key: m[1], rest: (m[2] || '').trim() };
      return null;
    };
    var parseMap = function (ind) {
      var obj = {};
      while (pos < lines.length) {
        var l = lines[pos];
        if (l.ind < ind) break;
        if (l.ind > ind) throw new YErr('This line is indented more than the lines above it. Line it up with the other keys.', l.n);
        if (/^-( |$)/.test(l.text)) throw new YErr("A list item (-) can't go between keys here. Put it under a key, like  pets:", l.n);
        var kv = splitKey(l.text, l.n);
        if (!kv) {
          if (/^[^:\s]+:\S/.test(l.text)) throw new YErr('Put a space after the colon, like  name: Ava', l.n);
          throw new YErr('Expected  key: value  here.', l.n);
        }
        if (Object.prototype.hasOwnProperty.call(obj, kv.key)) throw new YErr('The key "' + kv.key + '" is used twice.', l.n);
        pos++;
        obj[kv.key] = parseValueAfter(kv.rest, l, ind);
      }
      return obj;
    };
    var parseSeq = function (ind) {
      var arr = [];
      while (pos < lines.length) {
        var l = lines[pos];
        if (l.ind < ind) break;
        if (l.ind > ind) throw new YErr('This line is indented more than the list items above it.', l.n);
        if (!/^-( |$)/.test(l.text)) break;
        var content = l.text.replace(/^-\s*/, '');
        pos++;
        if (content === '') { var nx = lines[pos]; arr.push(nx && nx.ind > ind ? parseBlock(nx.ind) : null); continue; }
        var kv = /^-( |$)/.test(content) ? null : splitKey(content, l.n);
        if (kv && !/^["'\[{]/.test(content)) {
          // "- name: Ava" starts a map whose keys line up with "name"
          var itemInd = ind + (l.text.length - content.length);
          var obj = {};
          obj[kv.key] = parseValueAfter(kv.rest, { n: l.n, isItem: true }, itemInd);
          while (pos < lines.length && lines[pos].ind === itemInd && !/^-( |$)/.test(lines[pos].text)) {
            var l2 = lines[pos], kv2 = splitKey(l2.text, l2.n);
            if (!kv2) throw new YErr('Expected  key: value  here.', l2.n);
            if (Object.prototype.hasOwnProperty.call(obj, kv2.key)) throw new YErr('The key "' + kv2.key + '" is used twice.', l2.n);
            pos++;
            obj[kv2.key] = parseValueAfter(kv2.rest, l2, itemInd);
          }
          if (pos < lines.length && lines[pos].ind > ind && lines[pos].ind !== itemInd && lines[pos].ind < itemInd + 1 && !/^-( |$)/.test(lines[pos].text)) throw new YErr('This key isn\'t lined up with the other keys in the list item.', lines[pos].n);
          arr.push(obj);
          continue;
        }
        arr.push(yamlScalar(content, l.n));
      }
      return arr;
    };
    if (!lines.length) return null;
    var result = parseBlock(lines[0].ind);
    if (pos < lines.length) throw new YErr('This line doesn\'t fit with the indentation above it.', lines[pos].n);
    return result;
  }

  /* ---------- Regex ---------- */
  function regex(code, text) {
    var ls = String(code || '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim() !== '' && !/^\s*#/.test(l); });
    if (!ls.length) return { out: '', err: 'Write a pattern on the first line, like  /cat/' };
    var first = ls[0].trim(), pat, fl = '';
    var m = /^\/(.*)\/([a-z]*)$/.exec(first);
    if (m) { pat = m[1]; fl = m[2]; } else pat = first;
    if (/[^gimsuy]/.test(fl)) return { out: '', err: 'Unknown flag. Use i (ignore case), s (. matches new lines) or u.' };
    var flags = 'gm' + fl.replace(/[gm]/g, '');
    var re;
    try { re = new RegExp(pat, flags); } catch (e) { return { out: '', err: String(e.message).replace(/^Invalid regular expression: \/.*\/[a-z]*: /, 'This pattern has a mistake: ') }; }
    var repl = null;
    for (var i = 1; i < ls.length; i++) { var r = /^\s*replace\s*:\s?(.*)$/.exec(ls[i]); if (r) repl = r[1]; }
    var t = String(text || '');
    if (!t) return { out: '', err: 'Add some text to search in the Input box.' };
    if (repl !== null) return { out: t.replace(re, repl).replace(/\n?$/, '\n'), err: '' };
    var found = [], mm, guard = 0;
    re.lastIndex = 0;
    while ((mm = re.exec(t)) && guard++ < 1000) {
      found.push(mm);
      if (mm[0] === '') re.lastIndex++;
    }
    if (!found.length) return { out: 'No matches\n', err: '' };
    var out = found.length + ' match' + (found.length === 1 ? '' : 'es') + ':\n';
    found.forEach(function (x) {
      var s = x[0] === '' ? '(empty)' : x[0];
      if (x.length > 1) {
        var gs = x.slice(1).map(function (g) { return g === undefined ? '-' : g; });
        if (x.groups) gs = Object.keys(x.groups).map(function (k) { return k + '=' + (x.groups[k] === undefined ? '-' : x.groups[k]); });
        s += '  (groups: ' + gs.join(', ') + ')';
      }
      out += s + '\n';
    });
    return { out: out, err: '' };
  }

  G.Data = {
    json: json,
    yaml: function (code) {
      try {
        var v = yaml(code);
        return { out: '✓ Valid YAML: ' + describe(v) + '. As data it looks like this:\n' + pretty(v) + '\n', err: '' };
      } catch (e) {
        if (e instanceof YErr) return { out: '', err: 'Line ' + e.line + ': ' + e.message };
        throw e;
      }
    },
    regex: regex
  };

  /* ---------- Markdown ---------- */
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  function inline(s) {
    var codes = [];
    s = s.replace(/(`+)([\s\S]*?)\1/g, function (m, t, c) { codes.push('<code>' + esc(c.trim()) + '</code>'); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, function (m, alt, src, title) { return '<img src="' + src + '" alt="' + alt + '"' + (title ? ' title="' + title + '"' : '') + '>'; });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, function (m, t, href, title) { return '<a href="' + href + '"' + (title ? ' title="' + title + '"' : '') + '>' + t + '</a>'; });
    s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1">$1</a>');
    s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>');
    s = s.replace(/(\*|_)(?=\S)([\s\S]*?\S)\1/g, function (m, d, t, off, str) { if (d === '_' && /\w/.test(str[off - 1] || '')) return m; return '<em>' + t + '</em>'; });
    s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
    s = s.replace(/ {2,}\n|\\\n/g, '<br>\n');
    return s.replace(/\u0000(\d+)\u0000/g, function (m, i) { return codes[+i]; });
  }
  function md(src) {
    var lines = String(src || '').replace(/\r/g, '').replace(/\t/g, '    ').split('\n');
    var i = 0, html = '';
    var isBlank = function (l) { return !l || !l.trim(); };
    var listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
    var block = function (stopIndent) {
      var out = '';
      while (i < lines.length) {
        var l = lines[i];
        if (isBlank(l)) { i++; continue; }
        var ind = /^ */.exec(l)[0].length;
        if (stopIndent !== undefined && ind < stopIndent) break;
        var t = l.slice(stopIndent || 0);
        var m;
        if ((m = /^(```|~~~)\s*(\w*)/.exec(t.trim()))) {
          var fence = m[1], code = [];
          i++;
          while (i < lines.length && lines[i].trim().indexOf(fence) !== 0) { code.push(lines[i].slice(stopIndent || 0)); i++; }
          i++;
          out += '<pre><code' + (m[2] ? ' class="language-' + m[2] + '"' : '') + '>' + esc(code.join('\n')) + '</code></pre>\n';
          continue;
        }
        if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(t.trim()))) { out += '<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>\n'; i++; continue; }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(t)) { out += '<hr>\n'; i++; continue; }
        if (/^\s*>/.test(t)) {
          var q = [];
          while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
          out += '<blockquote>\n' + md(q.join('\n')) + '</blockquote>\n';
          continue;
        }
        if (/^\s*\|.*\|\s*$/.test(t) && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) {
          var cells = function (row) { return row.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); };
          var head = cells(t), aligns = cells(lines[i + 1]).map(function (c) { return /^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : /^:-/.test(c) ? 'left' : ''; });
          i += 2;
          out += '<table>\n<thead><tr>' + head.map(function (c, k) { return '<th' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(c) + '</th>'; }).join('') + '</tr></thead>\n<tbody>\n';
          while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { out += '<tr>' + cells(lines[i]).map(function (c, k) { return '<td' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(c) + '</td>'; }).join('') + '</tr>\n'; i++; }
          out += '</tbody>\n</table>\n';
          continue;
        }
        if ((m = listRe.exec(t))) {
          var ordered = /\d/.test(m[2]), baseInd = m[1].length + (stopIndent || 0);
          var start = ordered ? parseInt(m[2], 10) : 1;
          out += ordered ? '<ol' + (start !== 1 ? ' start="' + start + '"' : '') + '>\n' : '<ul>\n';
          while (i < lines.length) {
            var li = lines[i];
            if (isBlank(li)) { var nx = lines[i + 1]; if (nx && listRe.test(nx) && /^ */.exec(nx)[0].length === baseInd) { i++; continue; } break; }
            var mm = listRe.exec(li);
            if (!mm || mm[1].length !== baseInd || /\d/.test(mm[2]) !== ordered) break;
            var content = mm[3], cls = '';
            var task = /^\[([ xX])\]\s+(.*)$/.exec(content);
            if (task) { content = task[2]; cls = ' class="task"'; }
            i++;
            var subInd = baseInd + mm[2].length + 1;
            var inner = '';
            var more = [];
            while (i < lines.length && !isBlank(lines[i]) && !listRe.test(lines[i]) && /^ */.exec(lines[i])[0].length >= subInd) { more.push(lines[i].trim()); i++; }
            if (i < lines.length && listRe.test(lines[i]) && /^ */.exec(lines[i])[0].length > baseInd) inner = block(/^ */.exec(lines[i])[0].length);
            out += '<li' + cls + '>' + (task ? '<input type="checkbox" disabled' + (task[1] !== ' ' ? ' checked' : '') + '> ' : '') + inline([content].concat(more).join('\n')) + inner + '</li>\n';
          }
          out += ordered ? '</ol>\n' : '</ul>\n';
          continue;
        }
        if (stopIndent !== undefined && ind >= stopIndent && listRe.test(l)) { out += block(ind); continue; }
        // paragraph (with setext headings)
        var para = [t.trim()];
        i++;
        while (i < lines.length && !isBlank(lines[i]) && !/^\s*(#{1,6}\s|>|```|~~~|\|)/.test(lines[i]) && !listRe.test(lines[i]) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i])) {
          if (/^=+\s*$/.test(lines[i])) { out += '<h1>' + inline(para.join('\n')) + '</h1>\n'; para = null; i++; break; }
          if (/^-+\s*$/.test(lines[i]) && para.length) { out += '<h2>' + inline(para.join('\n')) + '</h2>\n'; para = null; i++; break; }
          para.push(lines[i].replace(/^\s+/, '')); i++;
        }
        if (i < lines.length && para && /^-{3,}\s*$/.test(lines[i])) { out += '<h2>' + inline(para.join('\n')) + '</h2>\n'; para = null; i++; }
        if (para) out += '<p>' + inline(para.join('\n')) + '</p>\n';
      }
      return out;
    };
    html = block();
    return html;
  }
  G.Markup = { md: md };
})();
