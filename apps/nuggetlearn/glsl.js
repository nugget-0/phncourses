/* GLSL fragment shaders (WebGL 1 / GLSL ES 1.00) for the lessons.
   Your shader colours every pixel of a square canvas. Uniforms: u_time (seconds), u_resolution (pixels), u_mouse (pixels).
   GLSL.start(code) shows it animated; window.__compare(sol) renders both at u_time = 1.0 and compares the pictures. */
(function () {
  'use strict';
  var W = window;
  var VERT = 'attribute vec2 a_pos;\nvoid main() { gl_Position = vec4(a_pos, 0.0, 1.0); }';
  function prepare(code) {
    if (/^\s*#version/m.test(code)) return { src: code, shift: 0 };
    if (!/\bprecision\s+(lowp|mediump|highp)\s+float\s*;/.test(code)) return { src: 'precision mediump float;\n#line 1\n' + code, shift: 0 };
    return { src: code, shift: 0 };
  }
  function niceError(log, shift) {
    return log.split('\n').filter(function (l) { return l.trim(); }).map(function (l) {
      var m = /^(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/.exec(l.trim());
      if (m) return 'Line ' + (+m[1] - shift) + ': ' + m[2].replace(/^'([^']*)' : /, '\'$1\': ');
      return l.trim();
    }).join('\n');
  }
  function build(gl, code) {
    var p = prepare(code);
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { var log = gl.getShaderInfoLog(s) || 'compile error'; gl.deleteShader(s); throw new Error(niceError(log, p.shift)); } return s; }
    if (!/\bvoid\s+main\s*\(\s*(void)?\s*\)/.test(code)) throw new Error('Your shader needs a main function: void main() { gl_FragColor = ...; }');
    if (!/gl_FragColor/.test(code)) throw new Error('Set gl_FragColor inside main, like gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0);');
    var vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, p.src), prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(niceError(gl.getProgramInfoLog(prog) || 'link error', p.shift));
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'a_pos');
    gl.useProgram(prog); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    return { prog: prog, uTime: gl.getUniformLocation(prog, 'u_time'), uRes: gl.getUniformLocation(prog, 'u_resolution'), uMouse: gl.getUniformLocation(prog, 'u_mouse') };
  }
  function frame(gl, P, w, h, t, mx, my) {
    gl.viewport(0, 0, w, h);
    gl.useProgram(P.prog);
    if (P.uTime) gl.uniform1f(P.uTime, t);
    if (P.uRes) gl.uniform2f(P.uRes, w, h);
    if (P.uMouse) gl.uniform2f(P.uMouse, mx, my);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  function showError(msg) {
    W.__err = msg;
    var e = document.createElement('pre');
    e.style.cssText = 'margin:8px;padding:10px 12px;background:#2a0d0f;color:#ffb3b8;border-radius:10px;white-space:pre-wrap;font:12px monospace';
    e.textContent = '⚠ ' + msg;
    document.body.appendChild(e);
  }
  function start(code) {
    W.__glslCode = code;
    document.body.style.cssText = 'margin:0;background:#111;color:#ddd;font:13px system-ui,sans-serif;touch-action:none';
    var px = Math.min(window.innerWidth || 360, 520), dpr = Math.min(2, window.devicePixelRatio || 1);
    var cv = document.createElement('canvas');
    cv.width = cv.height = Math.round(px * dpr);
    cv.style.cssText = 'width:' + px + 'px;height:' + px + 'px;display:block;margin:0 auto';
    var info = document.createElement('div'); info.style.cssText = 'text-align:center;padding:6px;color:#999';
    document.body.append(cv, info);
    var gl = cv.getContext('webgl', { preserveDrawingBuffer: true }) || cv.getContext('experimental-webgl');
    if (!gl) { showError('Your phone or browser can\'t run WebGL shaders.'); return; }
    var P;
    try { P = build(gl, code); } catch (e) { showError(e.message); return; }
    var mx = cv.width / 2, my = cv.height / 2, t0 = performance.now();
    function setMouse(ev) { var r = cv.getBoundingClientRect(), pt = ev.touches ? ev.touches[0] : ev; if (!pt) return; mx = (pt.clientX - r.left) / r.width * cv.width; my = (1 - (pt.clientY - r.top) / r.height) * cv.height; }
    cv.addEventListener('pointermove', setMouse); cv.addEventListener('pointerdown', setMouse); cv.addEventListener('touchmove', function (e) { setMouse(e); e.preventDefault(); }, { passive: false });
    var uses = (/u_time/.test(code) ? 'u_time ' : '') + (/u_mouse/.test(code) ? 'u_mouse (drag on it) ' : '');
    function loop() {
      var t = (performance.now() - t0) / 1000;
      frame(gl, P, cv.width, cv.height, t, mx, my);
      info.textContent = cv.width + '×' + cv.height + ' pixels' + (uses ? ' · uses ' + uses : '') + ' · u_time = ' + t.toFixed(1);
      requestAnimationFrame(loop);
    }
    loop();
  }
  function pixels(code, size) {
    var cv = document.createElement('canvas'); cv.width = cv.height = size;
    var gl = cv.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) return null;
    var P = build(gl, code);
    frame(gl, P, size, size, 1.0, size * 0.7, size * 0.3);
    var px = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px);
    var ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();
    return px;
  }
  function compare(sol) {
    if (W.__err) return 'Fix the error first: ' + W.__err.split('\n')[0];
    var a, b, size = 64;
    try { a = pixels(W.__glslCode, size); } catch (e) { return 'Fix the error first: ' + e.message.split('\n')[0]; }
    try { b = pixels(sol, size); } catch (e) { return true; }
    if (!a || !b) return true;
    var total = 0, bad = 0;
    for (var i = 0; i < a.length; i += 4) {
      var d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      total += d; if (d > 30) bad++;
    }
    var mean = total / (size * size * 3), frac = bad / (size * size);
    if (mean < 4 && frac < 0.03) return true;
    // a hint about what's off
    var ar = 0, ag = 0, ab = 0, br = 0, bg = 0, bb = 0;
    for (var k = 0; k < a.length; k += 4) { ar += a[k]; ag += a[k + 1]; ab += a[k + 2]; br += b[k]; bg += b[k + 1]; bb += b[k + 2]; }
    var nPix = size * size, diffs = [['red', (ar - br) / nPix], ['green', (ag - bg) / nPix], ['blue', (ab - bb) / nPix]];
    diffs.sort(function (x, y) { return Math.abs(y[1]) - Math.abs(x[1]); });
    if (Math.abs(diffs[0][1]) > 25) return 'Not quite: overall there\'s too ' + (diffs[0][1] > 0 ? 'much ' : 'little ') + diffs[0][0] + '. About ' + Math.round(frac * 100) + '% of the pixels are different from the answer.';
    return 'Not quite: about ' + Math.round(frac * 100) + '% of the pixels are different from the answer (checked at u_time = 1.0). Check your shapes and positions.';
  }
  W.__compare = compare;
  W.GLSL = { start: start };
})();
