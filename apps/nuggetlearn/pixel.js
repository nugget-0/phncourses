/* P1XEL — an esoteric language made for PhantomCourses / Nugget Learn. Runs inside the preview page.
   The only code character is the dot. Dots are grouped into bursts (separated by spaces or new lines).
   The screen is 128x128 pixels and EVERY pixel must be coded exactly once, left to right, top to bottom.
     .      paint the next pixel with the current colour
     ..     colour: the next burst is the colour (1-9)
     ...    repeat: the next burst is how many times, until ....
     ....   end of repeat
     .....  log: the next burst is a character (1-26 A-Z, 27 space, 28 new line, 29-38 0-9, 39 ! 40 ? 41 . 42 ,)
   P1xel.start(code) draws; window.__compare(sol) checks a drawing against the answer. */
(function () {
  var W = typeof window !== 'undefined' ? window : self;
  var SIZE = 128, PIXELS = SIZE * SIZE;
  var COLORS = ['#000000', '#ffffff', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#795548'];
  var NAMES = ['black', 'white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'brown'];
  var CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ \n0123456789!?.,';
  function where(p) { return 'row ' + (Math.floor(p / SIZE) + 1) + ', column ' + (p % SIZE + 1); }

  function exec(code) {
    var px = new Uint8Array(PIXELS), out = '', b = [], line = 1, i = 0, n = code.length;
    function res(err) { return { px: px, out: out, painted: p, err: err }; }
    var p = 0;
    while (i < n) {
      var c = code[i];
      if (c === '\n') { line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c !== '.') return res('line ' + line + ': P1XEL only accepts dots, but you wrote \'' + c + '\'. (Spaces and new lines can only separate bursts of dots.)');
      var s = i; while (i < n && code[i] === '.') i++;
      b.push({ n: i - s, line: line });
    }
    // match repeats with their ends
    var stack = [], match = {};
    for (var k = 0; k < b.length; k++) {
      var t = b[k];
      if (t.n === 2 || t.n === 5) { k++; if (k >= b.length) return res('line ' + t.line + ': ' + (t.n === 2 ? 'colour' : 'log') + ' (' + t.n + ' dots) needs one more burst after it.'); continue; }
      if (t.n === 3) { k++; if (k >= b.length) return res('line ' + t.line + ': repeat (3 dots) needs a burst after it saying how many times.'); stack.push(k - 1); continue; }
      if (t.n === 4) { if (!stack.length) return res('line ' + t.line + ': end of repeat (4 dots) without a repeat (3 dots) before it.'); var o = stack.pop(); match[o] = k; match[k] = o; continue; }
      if (t.n !== 1) return res('line ' + t.line + ': ' + t.n + ' dots isn\'t an instruction. Instructions are 1 (paint), 2 (colour), 3 (repeat), 4 (end) and 5 (log).');
    }
    if (stack.length) return res('line ' + b[stack[stack.length - 1]].line + ': this repeat (3 dots) never ends. Close it with 4 dots.');
    var col = 1, pc = 0, loops = [], ops = 0;
    while (pc < b.length) {
      if (++ops > 5e6) return res('Too many steps. Is a repeat count huge?');
      var x = b[pc];
      switch (x.n) {
        case 1:
          if (p >= PIXELS) return res('line ' + x.line + ': you painted past the last pixel. The screen only has ' + PIXELS + ' pixels (128×128), and every one must be coded exactly once.');
          px[p++] = col; pc++; break;
        case 2:
          var cn = b[pc + 1];
          if (cn.n > 9) return res('line ' + cn.line + ': colour ' + cn.n + ' doesn\'t exist. Colours go from 1 to 9.');
          col = cn.n; pc += 2; break;
        case 3: loops.push({ start: pc, left: b[pc + 1].n }); pc += 2; break;
        case 4:
          var L = loops[loops.length - 1];
          if (--L.left > 0) pc = L.start + 2; else { loops.pop(); pc++; }
          break;
        case 5:
          var ch = b[pc + 1];
          if (ch.n > CHARS.length) return res('line ' + ch.line + ': character ' + ch.n + ' doesn\'t exist. Characters go up to 42 (a comma).');
          out += CHARS[ch.n - 1]; pc += 2; break;
      }
    }
    if (p < PIXELS) return res('You only coded ' + p + ' of the ' + PIXELS + ' pixels. P1XEL makes you code EVERY SINGLE PIXEL of the screen. ' + (p ? 'You stopped before ' + where(p) + '.' : 'Paint with 1 dot.'));
    return res(null);
  }

  function draw(cv, r) {
    var ctx = cv.getContext('2d'), img = ctx.createImageData(SIZE, SIZE);
    for (var i = 0; i < PIXELS; i++) {
      var h = r.px[i] ? COLORS[r.px[i] - 1] : null, o = i * 4;
      if (!h) { var dark = ((i % SIZE >> 3) + (Math.floor(i / SIZE) >> 3)) % 2; img.data[o] = img.data[o + 1] = img.data[o + 2] = dark ? 60 : 90; img.data[o + 3] = 255; continue; }
      img.data[o] = parseInt(h.slice(1, 3), 16); img.data[o + 1] = parseInt(h.slice(3, 5), 16); img.data[o + 2] = parseInt(h.slice(5, 7), 16); img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  function compare(sol) {
    var me = exec(W.__pxCode), ans = exec(sol);
    if (me.err) return 'Fix the error first: ' + me.err;
    if (ans.err) return true;
    for (var i = 0; i < PIXELS; i++) {
      if (me.px[i] !== ans.px[i]) {
        var wrong = 0; for (var j = 0; j < PIXELS; j++) if (me.px[j] !== ans.px[j]) wrong++;
        return wrong + ' pixel' + (wrong === 1 ? ' is' : 's are') + ' the wrong colour. The first one is at ' + where(i) + ': it should be ' + NAMES[ans.px[i] - 1] + ', not ' + NAMES[me.px[i] - 1] + '.';
      }
    }
    if (me.out !== ans.out) return ans.out ? 'The picture is right! But the console should say:\n' + ans.out : 'The picture is right, but this task doesn\'t log anything.';
    return true;
  }

  function start(code) {
    W.__pxCode = code;
    document.body.style.cssText = 'margin:0;background:#111;color:#eee;font:14px/1.4 system-ui,sans-serif';
    var cv = document.createElement('canvas'); cv.width = SIZE; cv.height = SIZE;
    var side = Math.min(window.innerWidth || 360, (window.innerHeight || 600) - 70);
    cv.style.cssText = 'width:' + side + 'px;height:' + side + 'px;display:block;margin:0 auto;image-rendering:pixelated;image-rendering:crisp-edges';
    var out = document.createElement('pre'); out.style.cssText = 'margin:8px 10px;white-space:pre-wrap;font:13px monospace;color:#9effa8';
    var hidden = false; try { hidden = localStorage.getItem('p1xelHideScreen') === '1'; } catch (e) {}
    var tog = document.createElement('button');
    tog.style.cssText = 'display:block;margin:8px 10px 0;padding:6px 12px;border:1px solid #444;border-radius:8px;background:#222;color:#eee;font:13px system-ui,sans-serif';
    function applyHide() { cv.style.display = hidden ? 'none' : 'block'; tog.textContent = hidden ? '🖥 Show screen' : '🙈 Hide screen (console only)'; }
    tog.onclick = function () { hidden = !hidden; try { localStorage.setItem('p1xelHideScreen', hidden ? '1' : '0'); } catch (e) {} applyHide(); };
    applyHide();
    document.body.append(tog, cv, out);
    var r = exec(code);
    draw(cv, r);
    out.textContent = r.out;
    if (r.err) {
      W.__err = r.err;
      var e = document.createElement('pre'); e.style.cssText = 'margin:8px 10px;padding:8px 10px;background:#2a0d0f;color:#ffb3b8;border-radius:10px;white-space:pre-wrap;font:12px monospace';
      e.textContent = '⚠ ' + r.err; document.body.append(e);
    }
  }

  // Course helper: turns P C3 R16 E L"HI" into dots.
  function assemble(src) {
    return src.replace(/L"([^"]*)"/g, function (m, t) { return t.split('').map(function (ch) { return '..... ' + '.'.repeat(CHARS.indexOf(ch) + 1); }).join(' '); })
      .replace(/\bP\b/g, '.').replace(/\bC(\d+)/g, function (m, d) { return '.. ' + '.'.repeat(+d); })
      .replace(/\bR(\d+)/g, function (m, d) { return '... ' + '.'.repeat(+d); }).replace(/\bE\b/g, '....');
  }

  W.__compare = compare;
  W.P1xel = { start: start, run: exec, assemble: assemble };
})();
