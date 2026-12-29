/* Learning version of LaTeX for the lessons: turns a LaTeX document into a page.
   Supports the document skeleton, title, sections, text styles, sizes, lists, tables, figures,
   footnotes, links, labels/refs, \newcommand and maths (shown with MathML).
   LaTeX.start(code) renders into the preview; window.__compare(sol) checks against the answer. */
(function () {
  'use strict';
  var W = window;
  function TeXErr(msg, line) { this.message = msg; this.line = line; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------- maths: a TeX subset to MathML ---------- */
  var GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
  var OPS = { times: '×', cdot: '⋅', div: '÷', pm: '±', mp: '∓', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼', propto: '∝', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', leftrightarrow: '↔', Leftrightarrow: '⇔', iff: '⟺', implies: '⟹', mapsto: '↦', in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨', partial: '∂', nabla: '∇', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', circ: '∘', bullet: '•', star: '⋆', ast: '∗', oplus: '⊕', otimes: '⊗', perp: '⊥', parallel: '∥', angle: '∠', degree: '°', prime: '′', ll: '≪', gg: '≫', mid: '∣', colon: ':', lt: '<', gt: '>', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', uparrow: '↑', downarrow: '↓', hbar: 'ℏ', ell: 'ℓ', aleph: 'ℵ', Re: 'ℜ', Im: 'ℑ', triangle: '△', square: '□', checkmark: '✓', dagger: '†', S: '§' };
  var BIG = { sum: '∑', prod: '∏', int: '∫', iint: '∬', iiint: '∭', oint: '∮', bigcup: '⋃', bigcap: '⋂', coprod: '∐' };
  var FUNCS = { sin: 1, cos: 1, tan: 1, cot: 1, sec: 1, csc: 1, arcsin: 1, arccos: 1, arctan: 1, sinh: 1, cosh: 1, tanh: 1, log: 1, ln: 1, lg: 1, exp: 1, lim: 1, max: 1, min: 1, sup: 1, inf: 1, det: 1, gcd: 1, deg: 1, dim: 1, arg: 1, ker: 1, Pr: 1, liminf: 1, limsup: 1 };
  var ACCENT = { hat: '^', widehat: '^', bar: '¯', overline: '¯', vec: '→', dot: '˙', ddot: '¨', tilde: '~', widetilde: '~' };
  var DS = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ' };
  function mathML(src, display, lineOf) {
    var i = 0, n = src.length;
    function err(msg) { throw new TeXErr(msg, lineOf ? lineOf(i) : 0); }
    function ws() { while (i < n && /\s/.test(src[i])) i++; }
    function group() {
      ws();
      if (src[i] === '{') { i++; var r = seq('}'); if (src[i] !== '}') err('! Missing } inserted.'); i++; return r.length === 1 ? r[0] : '<mrow>' + r.join('') + '</mrow>'; }
      return atom();
    }
    function rawGroup() { ws(); if (src[i] !== '{') err('! Missing { inserted.'); var d = 0, s = i; for (; i < n; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (!d) break; } } var t = src.slice(s + 1, i); i++; return t; }
    function atom() {
      ws();
      if (i >= n) err('! Missing { inserted. (something is missing after ^ or _)');
      var c = src[i];
      if (c === '{') return group();
      if (c === '\\') {
        var m = /^\\([A-Za-z]+|.)/.exec(src.slice(i)); i += m[0].length; var cmd = m[1];
        if (GREEK[cmd]) return '<mi>' + GREEK[cmd] + '</mi>';
        if (OPS[cmd]) return '<mo>' + OPS[cmd] + '</mo>';
        if (BIG[cmd]) return '<mo largeop="true" movablelimits="' + (display ? 'false' : 'true') + '">' + BIG[cmd] + '</mo>';
        if (FUNCS[cmd]) return '<mi mathvariant="normal">' + cmd + '</mi><mo>&#x2061;</mo>';
        switch (cmd) {
          case 'frac': case 'dfrac': case 'tfrac': { var a = group(), b = group(); return '<mfrac>' + a + b + '</mfrac>'; }
          case 'binom': { var a2 = group(), b2 = group(); return '<mrow><mo>(</mo><mfrac linethickness="0">' + a2 + b2 + '</mfrac><mo>)</mo></mrow>'; }
          case 'sqrt': { ws(); if (src[i] === '[') { var e = src.indexOf(']', i); var idx = mathML(src.slice(i + 1, e), false, null).replace(/^<math[^>]*>|<\/math>$/g, ''); i = e + 1; return '<mroot>' + group() + '<mrow>' + idx + '</mrow></mroot>'; } return '<msqrt>' + group() + '</msqrt>'; }
          case 'text': case 'textrm': case 'mbox': case 'textbf': case 'textit': return '<mtext' + (cmd === 'textbf' ? ' mathvariant="bold"' : cmd === 'textit' ? ' mathvariant="italic"' : '') + '>' + esc(rawGroup()).replace(/ /g, '&#xa0;') + '</mtext>';
          case 'mathrm': case 'operatorname': return '<mi mathvariant="normal">' + esc(rawGroup()) + '</mi>';
          case 'mathbf': return '<mi mathvariant="bold">' + esc(rawGroup()) + '</mi>';
          case 'mathit': return '<mi mathvariant="italic">' + esc(rawGroup()) + '</mi>';
          case 'mathbb': { var t = rawGroup(); return '<mi>' + t.split('').map(function (ch) { return DS[ch] || ch; }).join('') + '</mi>'; }
          case 'mathcal': return '<mi mathvariant="script">' + esc(rawGroup()) + '</mi>';
          case 'left': case 'right': case 'big': case 'Big': case 'bigg': case 'Bigg': { ws(); var d = src[i]; if (d === '\\') { var dm = /^\\([A-Za-z]+|.)/.exec(src.slice(i)); i += dm[0].length; d = dm[1] === '{' ? '{' : dm[1] === '}' ? '}' : dm[1] === '|' ? '‖' : OPS[dm[1]] || ''; } else { i++; if (d === '.') d = ''; } return '<mo stretchy="true">' + esc(d) + '</mo>'; }
          case ',': case ':': case ';': case ' ': return '<mspace width="0.25em"/>';
          case '!': return '';
          case 'quad': return '<mspace width="1em"/>';
          case 'qquad': return '<mspace width="2em"/>';
          case '{': return '<mo>{</mo>';
          case '}': return '<mo>}</mo>';
          case '|': return '<mo>‖</mo>';
          case '%': return '<mo>%</mo>';
          case '$': return '<mo>$</mo>';
          case '#': return '<mo>#</mo>';
          case '&': return '<mo>&amp;</mo>';
          case '_': return '<mo>_</mo>';
          case 'displaystyle': case 'limits': case 'nolimits': case 'nonumber': case 'notag': return '';
          case 'label': rawGroup(); return '';
          case 'boxed': return '<menclose notation="box">' + group() + '</menclose>';
          case 'overbrace': case 'underbrace': return group();
          case 'pmod': return '<mspace width="0.5em"/><mo>(</mo><mi mathvariant="normal">mod</mi><mspace width="0.25em"/>' + group() + '<mo>)</mo>';
          case 'bmod': case 'mod': return '<mi mathvariant="normal">mod</mi>';
        }
        if (ACCENT[cmd]) { var base = group(); return '<mover accent="true">' + base + '<mo>' + ACCENT[cmd] + '</mo></mover>'; }
        if (cmd === 'begin') { var env = rawGroup(); return matrix(env); }
        err('! Undefined control sequence. \\' + cmd);
      }
      i++;
      if (/[0-9.]/.test(c)) { var num = c; while (i < n && /[0-9.]/.test(src[i])) num += src[i++]; return '<mn>' + num + '</mn>'; }
      if (/[A-Za-z]/.test(c)) return '<mi>' + c + '</mi>';
      if (c === '^' || c === '_') err('! Double superscript or subscript problem: put the thing before ' + c + ' in { }.');
      if (c === '}') err('! Extra }, or forgotten $.');
      if (c === "'") return '<mo>′</mo>';
      if (c === '&') return '<mo>&amp;</mo>';
      if (c === '<') return '<mo>&lt;</mo>';
      if (c === '>') return '<mo>&gt;</mo>';
      if (c === '~') return '<mspace width="0.3em"/>';
      if (c === '#') err('! You can\'t use \'#\' in math mode.');
      return '<mo>' + esc(c) + '</mo>';
    }
    function matrix(env) {
      var close = '\\end{' + env + '}', e = src.indexOf(close, i);
      if (e < 0) err('! LaTeX Error: \\begin{' + env + '} is never ended.');
      var body = src.slice(i, e); i = e + close.length;
      var rows = body.split(/\\\\/).map(function (r) { return r.trim(); }).filter(function (r, k, all) { return r || k < all.length - 1; });
      var tbl = '<mtable>' + rows.map(function (r) { return '<mtr>' + r.split('&').map(function (cell) { return '<mtd>' + mathML(cell, false, null).replace(/^<math[^>]*>|<\/math>$/g, '') + '</mtd>'; }).join('') + '</mtr>'; }).join('') + '</mtable>';
      var br = { pmatrix: ['(', ')'], bmatrix: ['[', ']'], vmatrix: ['|', '|'], Bmatrix: ['{', '}'], cases: ['{', ''] }[env];
      return br ? '<mrow><mo stretchy="true">' + br[0] + '</mo>' + tbl + (br[1] ? '<mo stretchy="true">' + br[1] + '</mo>' : '') + '</mrow>' : tbl;
    }
    function seq(stop) {
      var out = [];
      for (;;) {
        ws();
        if (i >= n || src[i] === stop) return out;
        if (src[i] === '}' && stop !== '}') err('! Extra }, or forgotten $.');
        var a = atom();
        ws();
        var sub = null, sup = null;
        while (src[i] === '^' || src[i] === '_') { var k = src[i]; i++; var g = atom(); if (k === '^') { if (sup) err('! Double superscript.'); sup = g; } else { if (sub) err('! Double subscript.'); sub = g; } ws(); }
        while (src[i] === "'") { i++; sup = (sup ? sup : '') + '<mo>′</mo>'; }
        var big = /largeop/.test(a);
        if (sub && sup) a = big ? '<munderover>' + a + sub + sup + '</munderover>' : '<msubsup>' + a + sub + sup + '</msubsup>';
        else if (sub) a = big || /lim|max|min/.test(a) ? '<munder>' + a + sub + '</munder>' : '<msub>' + a + sub + '</msub>';
        else if (sup) a = big ? '<mover>' + a + sup + '</mover>' : '<msup>' + a + sup + '</msup>';
        out.push(a);
      }
    }
    var parts = seq(null);
    return '<math' + (display ? ' display="block"' : '') + '>' + (parts.length === 1 ? parts[0] : '<mrow>' + parts.join('') + '</mrow>') + '</math>';
  }

  /* ---------- the document ---------- */
  var SIZES = { tiny: '0.6em', scriptsize: '0.7em', footnotesize: '0.8em', small: '0.9em', normalsize: '1em', large: '1.2em', Large: '1.44em', LARGE: '1.73em', huge: '2.07em', Huge: '2.49em' };
  var COLORS = { red: '#d00', blue: '#0645ad', green: '#080', black: '#000', white: '#fff', gray: '#888', grey: '#888', orange: '#e67e00', purple: '#808', violet: '#808', magenta: '#d0d', cyan: '#0aa', yellow: '#cc0', brown: '#8b4513', teal: '#088', olive: '#880', pink: '#e8a', lime: '#7c0', darkgray: '#444' };
  var PACKAGES = { amsmath: 1, amssymb: 1, amsthm: 1, graphicx: 1, hyperref: 1, xcolor: 1, color: 1, geometry: 1, enumitem: 1, booktabs: 1, inputenc: 1, fontenc: 1, babel: 1, lipsum: 1, url: 1, float: 1, caption: 1, multicol: 1, array: 1, mathtools: 1, parskip: 1, setspace: 1, titlesec: 1, fancyhdr: 1, tikz: 1, listings: 1, verbatim: 1, csquotes: 1, lmodern: 1, microtype: 1, siunitx: 1, physics: 1, wasysym: 1, textcomp: 1, cancel: 1, ulem: 1, soul: 1 };
  function render(src, pass1) {
    var lineStarts = [0];
    for (var q = 0; q < src.length; q++) if (src[q] === '\n') lineStarts.push(q + 1);
    function lineOf(pos) { var lo = 0, hi = lineStarts.length - 1; while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo + 1; }
    var st = { title: null, author: null, date: null, sec: [0, 0, 0], secList: [], labels: pass1 ? pass1.labels : {}, foot: [], eq: 0, fig: 0, tab: 0, lastLabel: '', usedPkgs: {}, macros: Object.create(null), docclass: null, enumDepth: 0 };
    var s = src, i = 0, n = s.length;
    function err(msg, pos) { throw new TeXErr(msg, lineOf(pos === undefined ? i : pos)); }
    function skipSpaces() { while (i < n && (s[i] === ' ' || s[i] === '\t')) i++; }
    function skipWs() { while (i < n && /\s/.test(s[i])) i++; }
    function readGroupRaw() {
      skipWs();
      if (s[i] !== '{') err('! Missing { inserted. (a command needs its argument in { })');
      var d = 0, start = i;
      for (; i < n; i++) { if (s[i] === '\\') { i++; continue; } if (s[i] === '{') d++; else if (s[i] === '}') { d--; if (!d) break; } }
      if (i >= n) err('! File ended while scanning use of a command (a { is never closed with }).', start);
      var t = s.slice(start + 1, i); i++; return { text: t, pos: start + 1 };
    }
    function readOpt() { skipSpaces(); if (s[i] !== '[') return null; var e = s.indexOf(']', i); if (e < 0) err('! Missing ] (an [option] is never closed).'); var t = s.slice(i + 1, e); i = e + 1; return t; }
    // render a piece of source (a group) in its own sub-scanner
    function sub(text, pos) { var saveS = s, saveI = i, saveN = n; s = text; i = 0; n = text.length; var off = pos; var r; try { r = inline(null, off); } finally { s = saveS; i = saveI; n = saveN; } return r; }
    function inline(stopEnv, off) {
      // returns HTML; paragraphs are separated with \u0001
      var out = '';
      off = off || 0;
      while (i < n) {
        var c = s[i];
        if (c === '%') { while (i < n && s[i] !== '\n') i++; i++; skipSpaces(); continue; }
        if (c === '\n') {
          var j = i + 1; while (j < n && (s[j] === ' ' || s[j] === '\t')) j++;
          if (s[j] === '\n') { out += '\u0001'; i = j + 1; while (i < n && /\s/.test(s[i])) i++; continue; }
          out += ' '; i++; continue;
        }
        if (c === '{') {
          var g = readGroupRaw();
          out += '<span>' + sub(g.text, g.pos + off) + '</span>';
          continue;
        }
        if (c === '}') err('! Too many }\'s.', i + off);
        if (c === '$') {
          var display = s[i + 1] === '$', start = i + (display ? 2 : 1), close = display ? '$$' : '$';
          var e = s.indexOf(close, start);
          while (e > 0 && s[e - 1] === '\\') e = s.indexOf(close, e + 1);
          if (e < 0) err('! Missing $ inserted. (a $ is never closed)', i + off);
          var m = s.slice(start, e); i = e + close.length;
          out += mathML(m, display, function (p) { return lineOf(start + p + off); });
          continue;
        }
        if (c === '&') err('! Misplaced alignment tab character &. (use \\& for a real & sign)', i + off);
        if (c === '#') err('! You can\'t use \'macro parameter character #\' here. (use \\# for a real # sign)', i + off);
        if (c === '^' || c === '_') err('! Missing $ inserted. (' + c + ' only works in maths, between $ signs; use \\' + c + ' for a real ' + c + ')', i + off);
        if (c === '~') { out += '&nbsp;'; i++; continue; }
        if (c === '-' && s[i + 1] === '-') { if (s[i + 2] === '-') { out += '—'; i += 3; } else { out += '–'; i += 2; } continue; }
        if (c === '`' && s[i + 1] === '`') { out += '“'; i += 2; continue; }
        if (c === "'" && s[i + 1] === "'") { out += '”'; i += 2; continue; }
        if (c === '`') { out += '‘'; i++; continue; }
        if (c === "'") { out += '’'; i++; continue; }
        if (c === '\\') {
          var mm = /^\\([A-Za-z]+\*?|.)/.exec(s.slice(i));
          if (!mm) { i++; continue; }
          var cmd = mm[1], cmdPos = i;
          i += mm[0].length;
          if (/^[A-Za-z]/.test(cmd)) { /* a space after a word command is eaten */ if (s[i] === ' ') skipSpaces(); }
          var r = command(cmd, cmdPos, off, stopEnv);
          if (r === '\u0002END') return out;
          if (r && r.rest) { out += r.html; continue; }
          out += r;
          continue;
        }
        out += esc(c); i++;
      }
      if (stopEnv) err('! LaTeX Error: \\begin{' + stopEnv + '} is never ended with \\end{' + stopEnv + '}.');
      return out;
    }
    // the rest of the current group, wrapped (for switches like \large or \bfseries)
    function restOfGroup(open, off) { var rest = s.slice(i); i = n; return { rest: true, html: open + sub(rest, i + off) + '</span>' }; }
    function paras(html) { return html.split('\u0001').map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) { return /^<(div|ul|ol|dl|table|h\d|figure|blockquote|pre|hr)[\s>]/.test(p) ? p : '<p>' + p + '</p>'; }).join(''); }
    function blk(html) { return '\u0001' + html + '\u0001'; }
    function secNum(level) { st.sec[level]++; for (var k = level + 1; k < 3; k++) st.sec[k] = 0; return st.sec.slice(0, level + 1).join('.'); }
    function command(cmd, pos, off, stopEnv) {
      var g, t;
      // user macros
      if (st.macros[cmd]) {
        var mac = st.macros[cmd], args = [];
        var opt = mac.def !== null ? readOpt() : null;
        if (mac.def !== null) args.push(opt === null ? mac.def : opt);
        while (args.length < mac.n) args.push(readGroupRaw().text);
        var body = mac.body.replace(/#(\d)/g, function (x, k) { return args[+k - 1] !== undefined ? args[+k - 1] : ''; });
        return sub(body, pos + off);
      }
      switch (cmd) {
        case '\\': case 'newline': { readOpt(); return '<br>'; }
        case 'par': return '\u0001';
        case '%': case '$': case '&': case '#': case '_': case '{': case '}': return esc(cmd);
        case ' ': return ' ';
        case ',': case ';': case ':': return '&thinsp;';
        case '!': return '';
        case '/': case '-': return '';
        case '@': return '';
        case 'textbackslash': return '\\';
        case 'ldots': case 'dots': case 'textellipsis': return '…';
        case 'LaTeX': return '<span class="ltx">L<sup>a</sup>T<sub>e</sub>X</span>';
        case 'TeX': return '<span class="ltx">T<sub>e</sub>X</span>';
        case 'today': { var d = new Date(); return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear(); }
        case 'copyright': case 'textcopyright': return '©';
        case 'S': return '§';
        case 'P': return '¶';
        case 'pounds': return '£';
        case 'euro': return '€';
        case 'textdegree': case 'degree': return '°';
        case 'checkmark': return '✓';
        case 'quad': return '&emsp;';
        case 'qquad': return '&emsp;&emsp;';
        case 'noindent': case 'indent': case 'centering': if (cmd === 'centering') return restOfGroup('<span class="center">', off); return '';
        case 'smallskip': return blk('<div style="height:.4em"></div>');
        case 'medskip': return blk('<div style="height:.8em"></div>');
        case 'bigskip': return blk('<div style="height:1.4em"></div>');
        case 'vspace': case 'vspace*': { var v = readGroupRaw().text; return blk('<div style="height:' + (/^-/.test(v) ? '0' : Math.min(8, parseFloat(v) || 1)) + 'em"></div>'); }
        case 'hspace': case 'hspace*': { var h = readGroupRaw().text; return '<span style="display:inline-block;width:' + Math.min(20, parseFloat(h) || 1) + 'em"></span>'; }
        case 'hfill': return '<span style="display:inline-block;width:2em"></span>';
        case 'newpage': case 'clearpage': case 'pagebreak': return blk('<hr class="page">');
        case 'hrule': return blk('<hr>');
        case 'rule': { readOpt(); var rw = readGroupRaw().text, rh = readGroupRaw().text; return '<span style="display:inline-block;background:#000;width:' + Math.min(30, parseFloat(rw) || 1) + 'em;height:' + Math.max(1, Math.min(40, (parseFloat(rh) || 0.1) * 16)) + 'px;vertical-align:baseline"></span>'; }
        case 'textbf': g = readGroupRaw(); return '<b>' + sub(g.text, g.pos + off) + '</b>';
        case 'textit': case 'textsl': g = readGroupRaw(); return '<i>' + sub(g.text, g.pos + off) + '</i>';
        case 'emph': g = readGroupRaw(); return '<em>' + sub(g.text, g.pos + off) + '</em>';
        case 'underline': case 'uline': g = readGroupRaw(); return '<u>' + sub(g.text, g.pos + off) + '</u>';
        case 'sout': g = readGroupRaw(); return '<s>' + sub(g.text, g.pos + off) + '</s>';
        case 'texttt': g = readGroupRaw(); return '<code>' + sub(g.text, g.pos + off) + '</code>';
        case 'textsc': g = readGroupRaw(); return '<span style="font-variant:small-caps">' + sub(g.text, g.pos + off) + '</span>';
        case 'textsf': g = readGroupRaw(); return '<span style="font-family:sans-serif">' + sub(g.text, g.pos + off) + '</span>';
        case 'textrm': case 'textnormal': case 'mbox': case 'text': g = readGroupRaw(); return '<span>' + sub(g.text, g.pos + off) + '</span>';
        case 'textsuperscript': g = readGroupRaw(); return '<sup>' + sub(g.text, g.pos + off) + '</sup>';
        case 'textsubscript': g = readGroupRaw(); return '<sub>' + sub(g.text, g.pos + off) + '</sub>';
        case 'textcolor': case 'color': {
          if (!st.usedPkgs.xcolor && !st.usedPkgs.color) err('! Undefined control sequence. \\' + cmd + ' (add \\usepackage{xcolor} to the preamble)', pos + off);
          var col = readGroupRaw().text.trim(), css = COLORS[col] || (/^[a-z]+$/i.test(col) ? col : null);
          if (!css) err('! Package xcolor Error: Undefined color `' + col + '\'.', pos + off);
          if (cmd === 'color') return restOfGroup('<span style="color:' + css + '">', off);
          g = readGroupRaw(); return '<span style="color:' + css + '">' + sub(g.text, g.pos + off) + '</span>';
        }
        case 'colorbox': { var bc = readGroupRaw().text.trim(); g = readGroupRaw(); return '<span style="background:' + (COLORS[bc] || bc) + ';padding:0 3px">' + sub(g.text, g.pos + off) + '</span>'; }
        case 'fbox': case 'framebox': g = readGroupRaw(); return '<span style="border:1px solid #000;padding:1px 4px">' + sub(g.text, g.pos + off) + '</span>';
        case 'bfseries': case 'bf': return restOfGroup('<span style="font-weight:bold">', off);
        case 'itshape': case 'it': case 'slshape': case 'em': return restOfGroup('<span style="font-style:italic">', off);
        case 'ttfamily': case 'tt': return restOfGroup('<span style="font-family:monospace">', off);
        case 'sffamily': return restOfGroup('<span style="font-family:sans-serif">', off);
        case 'scshape': return restOfGroup('<span style="font-variant:small-caps">', off);
        case 'rmfamily': case 'normalfont': case 'upshape': case 'mdseries': return '';
        case 'url': g = readGroupRaw(); return '<a href="' + esc(g.text) + '" target="_blank">' + esc(g.text) + '</a>';
        case 'href': { if (!st.usedPkgs.hyperref) err('! Undefined control sequence. \\href (add \\usepackage{hyperref} to the preamble)', pos + off); var u = readGroupRaw().text; g = readGroupRaw(); return '<a href="' + esc(u) + '" target="_blank">' + sub(g.text, g.pos + off) + '</a>'; }
        case 'footnote': { g = readGroupRaw(); st.foot.push(sub(g.text, g.pos + off)); return '<sup class="fn">' + st.foot.length + '</sup>'; }
        case 'label': { t = readGroupRaw().text.trim(); st.labels[t] = st.lastLabel; return '<a id="lbl-' + esc(t) + '"></a>'; }
        case 'ref': case 'eqref': case 'pageref': { t = readGroupRaw().text.trim(); var lv = st.labels[t]; var shown = lv === undefined ? '<b>??</b>' : cmd === 'eqref' ? '(' + lv + ')' : cmd === 'pageref' ? '1' : lv; return shown; }
        case 'cite': { readOpt(); readGroupRaw(); return '[?]'; }
        case 'section': case 'section*': case 'subsection': case 'subsection*': case 'subsubsection': case 'subsubsection*': {
          var star = /\*$/.test(cmd), base = cmd.replace('*', ''), level = base === 'section' ? 0 : base === 'subsection' ? 1 : 2;
          readOpt(); g = readGroupRaw();
          var num = star ? '' : secNum(level);
          if (!star) st.lastLabel = num;
          var titleHtml = sub(g.text, g.pos + off);
          if (!star) st.secList.push({ level: level, num: num, title: titleHtml });
          return blk('<h' + (level + 2) + '>' + (num ? '<span class="sn">' + num + '</span>' : '') + titleHtml + '</h' + (level + 2) + '>');
        }
        case 'paragraph': case 'paragraph*': g = readGroupRaw(); return '<b>' + sub(g.text, g.pos + off) + '</b>&ensp;';
        case 'maketitle': {
          if (st.title === null) err('! LaTeX Error: No \\title given.', pos + off);
          return blk('<div class="title"><h1>' + st.title + '</h1>' + (st.author !== null ? '<div class="author">' + st.author + '</div>' : '') + '<div class="date">' + (st.date !== null ? st.date : command('today')) + '</div></div>');
        }
        case 'tableofcontents': return blk('<div class="toc">\u0003TOC\u0003</div>');
        case 'title': g = readGroupRaw(); st.title = sub(g.text, g.pos + off); return '';
        case 'author': g = readGroupRaw(); st.author = sub(g.text, g.pos + off).replace(/\\and/g, ', '); return '';
        case 'date': g = readGroupRaw(); st.date = sub(g.text, g.pos + off); return '';
        case 'and': return '&emsp;';
        case 'thanks': readGroupRaw(); return '';
        case 'item': err('! LaTeX Error: Lonely \\item--perhaps a missing list environment.', pos + off); break;
        case 'caption': g = readGroupRaw(); return '\u0004CAP' + sub(g.text, g.pos + off) + '\u0004';
        case 'includegraphics': { readOpt(); var f = readGroupRaw().text; return '<span class="img">🖼 ' + esc(f) + '</span>'; }
        case 'begin': return environment(readGroupRaw().text.trim(), pos, off);
        case 'end': { var en = readGroupRaw().text.trim(); if (stopEnv === en) return '\u0002END'; err(stopEnv ? '! LaTeX Error: \\begin{' + stopEnv + '} ended by \\end{' + en + '}.' : '! LaTeX Error: \\end{' + en + '} without a \\begin{' + en + '}.', pos + off); break; }
        case '(': case '[': { var close = cmd === '(' ? '\\)' : '\\]', e = s.indexOf(close, i); if (e < 0) err('! Missing $ inserted. (\\' + cmd + ' is never closed with ' + close + ')', pos + off); var mth = s.slice(i, e), st0 = i; i = e + 2; var mml = mathML(mth, cmd === '[', function (p) { return lineOf(st0 + p + off); }); return cmd === '[' ? blk('<div class="eq">' + mml + '</div>') : mml; }
        case ')': case ']': err('! LaTeX Error: Bad math environment delimiter.', pos + off); break;
        case 'newcommand': case 'renewcommand': case 'providecommand': {
          skipWs();
          var nameRaw;
          if (s[i] === '{') nameRaw = readGroupRaw().text.trim(); else { var nm = /^\\[A-Za-z]+/.exec(s.slice(i)); if (!nm) err('! Missing control sequence inserted.', pos + off); nameRaw = nm[0]; i += nm[0].length; }
          var nargs = readOpt(), def = readOpt(), bd = readGroupRaw().text;
          st.macros[nameRaw.replace(/^\\/, '')] = { n: nargs ? +nargs : 0, def: def, body: bd };
          return '';
        }
        case 'documentclass': case 'usepackage': err('! LaTeX Error: \\' + cmd + ' can only be used in the preamble (before \\begin{document}).', pos + off); break;
        case 'setlength': case 'addtolength': case 'setcounter': readGroupRaw(); readGroupRaw(); return '';
        case 'pagestyle': case 'thispagestyle': case 'pagenumbering': readGroupRaw(); return '';
        case 'linebreak': case 'nolinebreak': case 'nopagebreak': case 'clearpage*': case 'protect': case 'relax': case 'leavevmode': case 'null': case 'appendix': case 'raggedright': case 'raggedleft': case 'frenchspacing': case 'hline': case 'midrule': case 'toprule': case 'bottomrule': return '';
        case 'lipsum': { readOpt(); return 'Lorem ipsum dolor sit amet, consectetuer adipiscing elit. Ut purus elit, vestibulum ut, placerat ac, adipiscing vitae, felis.'; }
        case 'verb': { var dl = s[i], ve = s.indexOf(dl, i + 1); var vt = s.slice(i + 1, ve); i = ve + 1; return '<code>' + esc(vt) + '</code>'; }
      }
      if (SIZES[cmd]) return restOfGroup('<span style="font-size:' + SIZES[cmd] + '">', off);
      if (/^(frac|sqrt|alpha|beta|pi|times|cdot|sum|int|infty|leq|geq|neq)$/.test(cmd)) err('! Missing $ inserted. (\\' + cmd + ' only works in maths, between $ signs)', pos + off);
      err('! Undefined control sequence. \\' + cmd, pos + off);
    }
    function envBody(name) { return inline(name, 0); }
    function listItems(name, off) {
      // collect \item pieces up to \end{name}
      var start = i, depth = 0, k = i, items = [], cur = null, re = /\\(begin|end)\{([^}]*)\}|\\item\b/g;
      re.lastIndex = i;
      var m, endPos = -1;
      while ((m = re.exec(s))) {
        if (m[1] === 'begin') { depth++; continue; }
        if (m[1] === 'end') { if (depth) { depth--; continue; } if (m[2] !== name) err('! LaTeX Error: \\begin{' + name + '} ended by \\end{' + m[2] + '}.', m.index + off); endPos = m.index; break; }
        if (!depth) { if (cur) cur.end = m.index; else if (s.slice(start, m.index).replace(/%.*$/gm, '').trim()) err('! LaTeX Error: Something\'s wrong--perhaps a missing \\item.', start + off); cur = { start: m.index + 5, end: null }; items.push(cur); }
      }
      void k;
      if (endPos < 0) err('! LaTeX Error: \\begin{' + name + '} is never ended with \\end{' + name + '}.', start + off);
      if (cur) cur.end = endPos;
      i = endPos + ('\\end{' + name + '}').length;
      return items.map(function (it) {
        var txt = s.slice(it.start, it.end), label = null, p = 0;
        var lm = /^\s*\[([^\]]*)\]/.exec(txt);
        if (lm) { label = lm[1]; p = lm[0].length; }
        return { label: label, html: paras(sub(txt.slice(p), it.start + p + off)), pos: it.start };
      });
    }
    function environment(name, pos, off) {
      switch (name) {
        case 'document': err('! LaTeX Error: Can be used only in preamble (there\'s a second \\begin{document}).', pos + off); break;
        case 'itemize': {
          var its = listItems(name, off);
          return blk('<ul>' + its.map(function (x) { return '<li' + (x.label !== null ? ' class="lbl" data-l="' + esc(x.label) + '"' : '') + '>' + (x.label !== null ? '<span class="il">' + esc(x.label) + '</span>' : '') + x.html + '</li>'; }).join('') + '</ul>');
        }
        case 'enumerate': {
          st.enumDepth++;
          var depth = st.enumDepth, its2;
          try { its2 = listItems(name, off); } finally { st.enumDepth--; }
          var type = depth === 1 ? '1' : depth === 2 ? 'a' : depth === 3 ? 'i' : 'A';
          var k = 0;
          return blk('<ol type="' + type + '">' + its2.map(function (x) { k++; return '<li>' + x.html.replace(/<a id="lbl-/g, '<a data-n="' + k + '" id="lbl-') + '</li>'; }).join('') + '</ol>');
        }
        case 'description': {
          var its3 = listItems(name, off);
          return blk('<dl>' + its3.map(function (x) { return '<dt>' + (x.label ? sub(x.label, x.pos + off) : '') + '</dt><dd>' + x.html + '</dd>'; }).join('') + '</dl>');
        }
        case 'center': case 'flushleft': case 'flushright': case 'quote': case 'quotation': case 'abstract': case 'minipage': case 'small': case 'multicols': {
          if (name === 'minipage' || name === 'multicols') { readOpt(); readGroupRaw(); }
          var inner = paras(envBody(name));
          if (name === 'abstract') return blk('<div class="abstract"><div class="abs-t">Abstract</div>' + inner + '</div>');
          if (name === 'quote' || name === 'quotation') return blk('<blockquote>' + inner + '</blockquote>');
          return blk('<div class="' + name + '">' + inner + '</div>');
        }
        case 'verbatim': { var close = '\\end{verbatim}', e = s.indexOf(close, i); if (e < 0) err('! LaTeX Error: \\begin{verbatim} is never ended.', pos + off); var t = s.slice(i, e).replace(/^\n/, ''); i = e + close.length; return blk('<pre>' + esc(t) + '</pre>'); }
        case 'equation': case 'equation*': case 'displaymath': case 'math': case 'align': case 'align*': case 'gather': case 'gather*': case 'multline': case 'multline*': case 'eqnarray': case 'eqnarray*': {
          var close2 = '\\end{' + name + '}', e2 = s.indexOf(close2, i);
          if (e2 < 0) err('! LaTeX Error: \\begin{' + name + '} is never ended with \\end{' + name + '}.', pos + off);
          var body = s.slice(i, e2), st0 = i; i = e2 + close2.length;
          var numbered = !/\*$/.test(name) && name !== 'displaymath' && name !== 'math';
          var rows = /^(align|gather|multline|eqnarray)/.test(name) ? body.split(/\\\\/).filter(function (r) { return r.trim(); }) : [body];
          var lm = /\\label\{([^}]*)\}/;
          var html = rows.map(function (r) {
            var label = lm.exec(r), noNum = /\\(nonumber|notag)/.test(r);
            var mml = mathML(r.replace(/&/g, ' '), true, function (p) { return lineOf(st0 + p + off); });
            var numTxt = '';
            if (numbered && !noNum) { st.eq++; numTxt = '(' + st.eq + ')'; if (label) st.labels[label[1]] = String(st.eq); }
            return '<div class="eq">' + mml + (numTxt ? '<span class="eqn">' + numTxt + '</span>' : '') + '</div>';
          }).join('');
          if (name === 'math') return html;
          return blk(html);
        }
        case 'tabular': case 'tabular*': case 'array': {
          if (name === 'tabular*') readGroupRaw();
          readOpt();
          var spec = readGroupRaw().text.replace(/\s/g, ''), cols = [], borders = [], bi = 0;
          for (var q = 0; q < spec.length; q++) {
            var ch = spec[q];
            if (ch === '|') { borders[cols.length] = true; continue; }
            if ('lcr'.indexOf(ch) >= 0) { cols.push(ch); continue; }
            if ('pmb'.indexOf(ch) >= 0 && spec[q + 1] === '{') { var ce = spec.indexOf('}', q); cols.push('l'); q = ce; continue; }
            if (ch === '@' || ch === '>' || ch === '<') { var ce2 = spec.indexOf('}', q); q = ce2; continue; }
            if (ch === '*') continue;
            err('! LaTeX Error: Illegal character in array arg: ' + ch + ' (use l, c, r or |).', pos + off);
          }
          void bi;
          var close3 = '\\end{' + name + '}', depth3 = 0, re = /\\(begin|end)\{([^}]*)\}/g, endAt = -1, mm;
          re.lastIndex = i;
          while ((mm = re.exec(s))) { if (mm[1] === 'begin') depth3++; else if (depth3) depth3--; else { if (mm[2] !== name) err('! LaTeX Error: \\begin{' + name + '} ended by \\end{' + mm[2] + '}.', mm.index + off); endAt = mm.index; break; } }
          if (endAt < 0) err('! LaTeX Error: \\begin{' + name + '} is never ended with \\end{' + name + '}.', pos + off);
          var bodyT = s.slice(i, endAt), bodyStart = i; i = endAt + close3.length;
          var rowsT = bodyT.split(/\\\\/), html2 = '<table class="tab">', lines = [];
          var cursor = bodyStart;
          rowsT.forEach(function (row, ri) {
            var rowPos = cursor; cursor += row.length + 2;
            var hl = (row.match(/\\(hline|toprule|midrule|bottomrule)/g) || []).length;
            var clean = row.replace(/\\(hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g, '');
            if (!clean.trim()) { if (hl) lines.push(ri); return; }
            var cells = clean.split(/(?<!\\)&/);
            if (cells.length > cols.length) err('! Extra alignment tab has been changed to \\cr. (this row has more cells than columns: ' + cells.length + ' instead of ' + cols.length + ')', rowPos + off);
            html2 += '<tr' + (hl ? ' class="hl"' : '') + '>' + cells.map(function (cell, ci) {
              var mc = /^\s*\\multicolumn\{(\d+)\}\{([^}]*)\}\{([\s\S]*)\}\s*$/.exec(cell), span = 1, align = cols[ci];
              if (mc) { span = +mc[1]; align = mc[2].replace(/\|/g, '') || 'c'; cell = mc[3]; }
              var cls = 'a-' + align + (borders[ci] ? ' bl' : '') + (borders[ci + span] ? ' br' : '');
              return '<td' + (span > 1 ? ' colspan="' + span + '"' : '') + ' class="' + cls + '">' + sub(cell.trim(), rowPos + off) + '</td>';
            }).join('') + '</tr>';
          });
          html2 += '</table>';
          var bottom = /\\(hline|bottomrule)\s*$/.test(bodyT);
          if (bottom) html2 = html2.replace('class="tab"', 'class="tab bottom"');
          return name === 'array' ? html2 : blk('<div class="tabwrap">' + html2 + '</div>');
        }
        case 'table': case 'table*': case 'figure': case 'figure*': {
          readOpt();
          var kind = name.replace('*', '');
          var save = st.lastLabel;
          var num = kind === 'table' ? ++st.tab : ++st.fig;
          st.lastLabel = String(num);
          var body2 = paras(envBody(name));
          st.lastLabel = save;
          body2 = body2.replace(/\u0004CAP([\s\S]*?)\u0004/g, function (x, c) { return '<div class="cap">' + (kind === 'table' ? 'Table ' : 'Figure ') + num + ': ' + c + '</div>'; });
          return blk('<figure>' + body2 + '</figure>');
        }
      }
      err('! LaTeX Error: Environment ' + name + ' undefined.', pos + off);
    }
    // ---- preamble ----
    var bd = s.indexOf('\\begin{document}');
    var pre = s.slice(0, bd < 0 ? n : bd);
    var dc = /\\documentclass(\[[^\]]*\])?\{([^}]*)\}/.exec(pre.replace(/%.*$/gm, ''));
    if (!dc) throw new TeXErr('! LaTeX Error: Missing \\begin{document}. (a LaTeX file must start with \\documentclass{article})', 1);
    st.docclass = dc[2];
    if (bd < 0) throw new TeXErr('! LaTeX Error: Missing \\begin{document}.', lineOf(n));
    // scan the preamble line by line for the commands we know
    i = 0; n = bd;
    while (i < n) {
      var c = s[i];
      if (c === '%') { while (i < n && s[i] !== '\n') i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c !== '\\') throw new TeXErr('! LaTeX Error: Missing \\begin{document}. (text must go after \\begin{document})', lineOf(i));
      var m = /^\\([A-Za-z]+)/.exec(s.slice(i));
      if (!m) throw new TeXErr('! LaTeX Error: Missing \\begin{document}.', lineOf(i));
      var cmd = m[1], at = i; i += m[0].length;
      if (cmd === 'documentclass') { readOpt(); var cls = readGroupRaw().text.trim(); if (!/^(article|report|book|letter|memoir|beamer|scrartcl|minimal)$/.test(cls)) throw new TeXErr('! LaTeX Error: File `' + cls + '.cls\' not found.', lineOf(at)); continue; }
      if (cmd === 'usepackage') { readOpt(); readGroupRaw().text.split(',').forEach(function (p) { p = p.trim(); if (!p) return; if (!PACKAGES[p]) throw new TeXErr('! LaTeX Error: File `' + p + '.sty\' not found. (this learning version knows the common packages, like amsmath, graphicx, hyperref and xcolor)', lineOf(at)); st.usedPkgs[p] = true; }); continue; }
      if (cmd === 'title' || cmd === 'author' || cmd === 'date') { n = s.length; command(cmd, at, 0, null); n = bd; continue; }
      if (cmd === 'newcommand' || cmd === 'renewcommand' || cmd === 'providecommand') { n = s.length; command(cmd, at, 0, null); n = bd; continue; }
      if (/^(geometry|hypersetup|setlength|pagestyle|setcounter|definecolor|graphicspath|onehalfspacing|doublespacing|linespread|newtheorem|setlist|lstset|DeclareMathOperator)$/.test(cmd)) { n = s.length; while (s[i] === '{' || s[i] === '[' || s[i] === ' ' || s[i] === '*') { if (s[i] === '{') readGroupRaw(); else if (s[i] === '[') readOpt(); else i++; } n = bd; continue; }
      throw new TeXErr('! Undefined control sequence. \\' + cmd + ' (or it needs to go after \\begin{document})', lineOf(at));
    }
    // ---- body ----
    var endDoc = s.indexOf('\\end{document}', bd);
    if (endDoc < 0) throw new TeXErr('! Emergency stop. *** (job aborted, no legal \\end found) — add \\end{document} at the end.', lineOf(s.length));
    i = bd + '\\begin{document}'.length; n = endDoc;
    var bodyHtml = inline(null, 0);
    var html = paras(bodyHtml);
    if (st.foot.length) html += '<div class="foot">' + st.foot.map(function (f, k) { return '<div><sup>' + (k + 1) + '</sup> ' + f + '</div>'; }).join('') + '</div>';
    html = html.replace(/\u0003TOC\u0003/, '<div class="toc-t">Contents</div>' + st.secList.map(function (x) { return '<div class="toc-l' + x.level + '"><span class="sn">' + x.num + '</span>' + x.title + '</div>'; }).join(''));
    html = html.replace(/\u0004CAP[\s\S]*?\u0004/g, '');
    return { html: html, labels: st.labels };
  }
  function toHtml(code) { var p1 = render(code, null); return render(code, p1).html; }
  var CSS = 'body{margin:0;background:#e9e9ec;font:16px/1.55 "Latin Modern Roman","Computer Modern",Georgia,"Times New Roman",serif;color:#111}' +
    '.page{background:#fff;max-width:720px;margin:10px auto;padding:22px 24px 30px;box-shadow:0 1px 4px rgba(0,0,0,.15);min-height:60vh}' +
    'p{margin:0 0 .7em;text-indent:0;text-align:justify}h2{font-size:1.35em;margin:1.1em 0 .5em}h3{font-size:1.15em;margin:1em 0 .4em}h4{font-size:1em;margin:.9em 0 .3em}.sn{margin-right:.8em}' +
    '.title{text-align:center;margin:.6em 0 1.6em}.title h1{font-size:1.7em;font-weight:normal;margin:0 0 .5em}.author,.date{font-size:1.1em;margin:.2em 0}' +
    'ul,ol{margin:.3em 0 .8em;padding-left:1.8em}li p,dd p{margin:.15em 0}li.lbl{list-style:none;margin-left:-1.2em}.il{font-weight:bold;margin-right:.5em}dl{margin:.4em 0}dt{font-weight:bold;float:left;margin-right:.6em}dd{margin:0 0 .3em 0}' +
    '.center{text-align:center;display:block}.flushright{text-align:right}blockquote{margin:.6em 2em}.abstract{margin:1em 2.5em;font-size:.93em}.abs-t{text-align:center;font-weight:bold;margin-bottom:.3em}' +
    '.eq{display:flex;align-items:center;justify-content:center;position:relative;margin:.7em 0}.eqn{position:absolute;right:0}math{font-size:1.1em}' +
    'table.tab{border-collapse:collapse;margin:.6em auto}.tab td{padding:3px 9px}.tab tr.hl td{border-top:1px solid #000}.tab.bottom tr:last-child td{border-bottom:1px solid #000}.tab td.bl{border-left:1px solid #000}.tab td.br{border-right:1px solid #000}.a-l{text-align:left}.a-c{text-align:center}.a-r{text-align:right}' +
    'figure{margin:1em 0;text-align:center}.cap{margin-top:.4em;font-size:.95em}.img{display:inline-block;border:1px dashed #999;padding:20px 30px;color:#666;font:13px sans-serif}' +
    '.foot{border-top:1px solid #999;margin-top:2em;padding-top:.4em;font-size:.85em;width:40%;min-width:200px}.foot div{width:250%}sup.fn{font-size:.7em}' +
    'code,pre{font-family:"Courier New",monospace}pre{background:#f6f6f6;padding:8px;overflow:auto;text-align:left}hr.page{border:0;border-top:2px dashed #bbb;margin:2em -24px}a{color:#0645ad}' +
    '.toc-t{font-size:1.35em;font-weight:bold;margin:.6em 0}.toc-l1{margin-left:1.5em}.toc-l2{margin-left:3em}.ltx sup,.ltx sub{font-size:.75em}.ltx sub{vertical-align:-.35em}' +
    '.err{max-width:720px;margin:10px auto;padding:10px 12px;background:#2a0d0f;color:#ffb3b8;border-radius:10px;white-space:pre-wrap;font:12px monospace}';
  function start(code) {
    var style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    W.__latexCode = code;
    try {
      var html = toHtml(code);
      var page = document.createElement('div'); page.className = 'page'; page.innerHTML = html; document.body.appendChild(page);
    } catch (e) {
      var msg = e instanceof TeXErr ? e.message + (e.line ? '\nl.' + e.line : '') : String(e && e.message || e);
      W.__err = msg;
      var box = document.createElement('pre'); box.className = 'err'; box.textContent = '⚠ ' + msg; document.body.appendChild(box);
    }
  }
  function signature(root) {
    var parts = [];
    (function walk(el) {
      Array.from(el.childNodes).forEach(function (c) {
        if (c.nodeType === 3) { var t = c.textContent.replace(/\s+/g, ' '); if (t.trim()) parts.push('"' + t.trim()); return; }
        if (c.nodeType !== 1) return;
        var tag = c.tagName.toLowerCase();
        if (tag !== 'span' && tag !== 'a') parts.push('<' + tag + (c.getAttribute('style') ? ' ' + c.getAttribute('style') : '') + (c.className && typeof c.className === 'string' ? '.' + c.className : ''));
        else if (c.getAttribute('style')) parts.push('<span ' + c.getAttribute('style'));
        walk(c);
      });
    })(root);
    return parts;
  }
  function textOf(root) { return root.textContent.replace(/\s+/g, ' ').trim(); }
  function compare(sol) {
    if (W.__err) return 'Fix the error first: ' + W.__err.split('\n')[0];
    var ansHtml;
    try { ansHtml = toHtml(sol); } catch (e) { return true; }
    var mine = document.createElement('div'), ans = document.createElement('div');
    mine.innerHTML = toHtml(W.__latexCode).replace(/(January|February|March|April|May|June|July|August|September|October|November|December) \d+, \d{4}/g, 'DATE');
    ans.innerHTML = ansHtml.replace(/(January|February|March|April|May|June|July|August|September|October|November|December) \d+, \d{4}/g, 'DATE');
    var a = textOf(mine), b = textOf(ans);
    if (a !== b) {
      var k = 0; while (k < a.length && a[k] === b[k]) k++;
      return 'The text doesn\'t match the task yet. Look near: "' + (b.slice(Math.max(0, k - 15), k + 25) || '(the end)') + '"';
    }
    var sa = signature(mine).join('|'), sb = signature(ans).join('|');
    if (sa !== sb) return 'The words are right, but the formatting (headings, bold, lists, sizes...) isn\'t quite what the task asks yet.';
    return true;
  }
  W.__compare = compare;
  W.LaTeX = { start: start, toHtml: toHtml, mathML: mathML };
})();
