/* PhantomScript Games: runs a PhantomScript program as a game.
   The top of the program runs once (setup). If it makes a function called frame, that runs every frame.
   tap(x, y) runs when the screen is tapped, key(name) when a key or button is pressed.
   2D: background, box, circle, line, write. 3D (three.js): cube, block, ball, ground, camera, lookAt.
   Info for lesson checks: window.__psStats, window.__psOut, window.__psErr */
(function () {
  'use strict';
  const PS = window.PhantomScript;
  const KEYS = { arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down', ' ': 'space', spacebar: 'space' };
  const keyName = k => { k = String(k).toLowerCase(); return KEYS[k] || k; };
  const stats = window.__psStats = { frames: 0, background: 0, box: 0, circle: 0, line: 0, write: 0, cube: 0, block: 0, ball: 0, ground: 0, camera: 0, taps: 0, sprite: 0 };
  window.__psOut = '';
  window.__psErr = '';

  let g, hud, ctx, logEl, msgEl, W = 300, H = 300, dpr = 1;
  let sess = null, hasFrame = false, running = true, ended = false;
  let touching = false, touchX = 0, touchY = 0;
  const keys = new Set();
  const logLines = [];
  // 3D
  let R = null, scene, cam, target, groundMesh, geo, pools, used;

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error('Could not load ' + src));
      document.head.appendChild(s);
    });
  }
  function el(tag, css, parent) {
    const e = document.createElement(tag);
    e.style.cssText = css;
    (parent || g).appendChild(e);
    return e;
  }
  function fail(msg) {
    running = false;
    window.__psErr = msg;
    msgEl.style.display = 'flex';
    msgEl.innerHTML = '<div style="background:#2a0d0f;border:2px solid #E5232E;color:#ffb3b8;padding:14px 16px;border-radius:12px;font:14px/1.4 monospace;max-width:90%;white-space:pre-wrap"></div>';
    msgEl.firstChild.textContent = '⚠ ' + msg;
  }
  function over(text) {
    ended = true;
    msgEl.style.display = 'flex';
    msgEl.innerHTML = '<div style="background:rgba(0,0,0,.75);color:#fff;padding:18px 22px;border-radius:14px;text-align:center;font:bold 26px system-ui,sans-serif">' +
      '<div></div><div style="font-size:15px;font-weight:normal;margin-top:8px;opacity:.8">Tap to play again</div></div>';
    msgEl.firstChild.firstChild.textContent = text;
  }
  function resize() {
    W = innerWidth || 300; H = innerHeight || 300; dpr = Math.min(2, devicePixelRatio || 1);
    hud.width = Math.round(W * dpr); hud.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (R) { R.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); render3D(); }
    if (sess) { sess.set('width', W); sess.set('height', H); }
  }

  /* ---------- sprites (from 🎨 Pixel art, plus a few built in) ---------- */
  const PAL = { W: '#f4f4f8', K: '#1a1a1a', Y: '#ffc61a', O: '#d99500', R: '#e5232e', P: '#ff9fb5' };
  const art = rows => ({ w: rows[0].length, h: rows.length, px: rows.join('').split('').map(ch => PAL[ch] || '') });
  const BUILTIN = {
    ghost: art(['....WWWW....', '..WWWWWWWW..', '.WWWWWWWWWW.', '.WWKKWWKKWW.', 'WWWKKWWKKWWW', 'WWWWWWWWWWWW', 'WWWWPWWPWWWW',
      'WWWWWKKWWWWW', 'WWWWWWWWWWWW', 'WWWWWWWWWWWW', 'WW.WWW.WWW.W', 'W...W...W...']),
    coin: art(['...YYYY...', '.YYYYYYYY.', '.YYOOOOYY.', 'YYOYYYYOYY', 'YYOYYYYOYY', 'YYOYYYYOYY', 'YYOYYYYOYY', '.YYOOOOYY.', '.YYYYYYYY.', '...YYYY...']),
    heart: art(['.RR...RR.', 'RRRR.RRRR', 'RRRRRRRRR', 'RRRRRRRRR', '.RRRRRRR.', '..RRRRR..', '...RRR...', '....R....']),
    star: art(['.....Y.....', '.....Y.....', '....YYY....', '....YYY....', 'YYYYYYYYYYY', '.YYYYYYYYY.', '..YYYYYYY..', '..YYYYYYY..', '.YYYY.YYYY.', '.YYY...YYY.', 'YY.......YY'])
  };
  const spriteCache = {};
  function spriteImg(name, L) {
    if (spriteCache[name]) return spriteCache[name];
    let sp = (window.__sprites || {})[name];
    if (sp && sp.del) sp = null;
    if (!sp) sp = BUILTIN[name];
    if (!sp) throw PS.error('There\'s no sprite called "' + name + '". Draw one in 🎨 Pixel art on the home screen, or use "ghost", "coin", "heart" or "star".', L);
    const c = document.createElement('canvas');
    c.width = sp.w; c.height = sp.h;
    const x = c.getContext('2d');
    sp.px.forEach((col, i) => { if (col) { x.fillStyle = col; x.fillRect(i % sp.w, Math.floor(i / sp.w), 1, 1); } });
    return (spriteCache[name] = c);
  }

  /* ---------- checking values ---------- */
  const what = v => v === null || v === undefined ? 'nothing' : typeof v === 'string' ? 'text' : typeof v === 'boolean' ? 'a yes/no' : Array.isArray(v) ? 'a list' : 'something else';
  const num = (v, f, L) => { if (typeof v !== 'number' || !isFinite(v)) throw PS.error(f + ' needs numbers, but one of them is ' + what(v) + '.', L); return v; };
  const col = (v, f, L, d) => {
    if (v === undefined) return d;
    if (typeof v !== 'string') throw PS.error(f + ' needs a colour in quotes, like "red" or "#ff0000".', L);
    return v;
  };

  /* ---------- 3D ---------- */
  function need3D(L) {
    if (R) return;
    const T = window.THREE;
    if (!T) throw PS.error('3D isn\'t available. Reinstall the newest version of the app to get it.', L);
    R = new T.WebGLRenderer({ antialias: true });
    R.setPixelRatio(dpr);
    R.setSize(W, H, false);
    R.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    g.insertBefore(R.domElement, hud);
    scene = new T.Scene();
    scene.background = new T.Color('#87ceeb');
    cam = new T.PerspectiveCamera(60, W / H, 0.1, 2000);
    cam.position.set(0, 5, 10);
    target = new T.Vector3(0, 0, 0);
    scene.add(new T.HemisphereLight(0xffffff, 0x445544, 1.6));
    const sun = new T.DirectionalLight(0xffffff, 1.8);
    sun.position.set(5, 12, 7);
    scene.add(sun);
    geo = { cube: new T.BoxGeometry(1, 1, 1), ball: new T.SphereGeometry(1, 24, 16) };
    groundMesh = new T.Mesh(new T.PlaneGeometry(1000, 1000), new T.MeshStandardMaterial({ color: '#3a7d44' }));
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.visible = false;
    scene.add(groundMesh);
    pools = { cube: [], ball: [] };
    used = { cube: 0, ball: 0 };
  }
  function mesh(kind, color) {
    let m = pools[kind][used[kind]];
    if (!m) {
      m = new window.THREE.Mesh(geo[kind], new window.THREE.MeshStandardMaterial());
      scene.add(m);
      pools[kind].push(m);
    }
    used[kind]++;
    m.visible = true;
    m.material.color.set(color);
    return m;
  }
  function begin3D() { used.cube = 0; used.ball = 0; groundMesh.visible = false; }
  function render3D() {
    if (!R) return;
    for (const k in pools) for (let i = used[k]; i < pools[k].length; i++) pools[k][i].visible = false;
    cam.lookAt(target);
    R.render(scene, cam);
  }

  /* ---------- the commands PhantomScript games get ---------- */
  const natives = {
    background: [1, 1, ([c], L) => {
      c = col(c, 'background()', L);
      stats.background++;
      if (R) scene.background = new window.THREE.Color(c);
      else { ctx.fillStyle = c; ctx.fillRect(0, 0, W, H); }
    }],
    box: [4, 5, ([x, y, w, h, c], L) => {
      ctx.fillStyle = col(c, 'box()', L, 'white');
      ctx.fillRect(num(x, 'box()', L), num(y, 'box()', L), num(w, 'box()', L), num(h, 'box()', L));
      stats.box++;
    }],
    circle: [3, 4, ([x, y, r, c], L) => {
      ctx.fillStyle = col(c, 'circle()', L, 'white');
      ctx.beginPath();
      ctx.arc(num(x, 'circle()', L), num(y, 'circle()', L), Math.max(0, num(r, 'circle()', L)), 0, Math.PI * 2);
      ctx.fill();
      stats.circle++;
    }],
    line: [4, 6, ([x1, y1, x2, y2, c, w], L) => {
      ctx.strokeStyle = col(c, 'line()', L, 'white');
      ctx.lineWidth = w === undefined ? 3 : num(w, 'line()', L);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(num(x1, 'line()', L), num(y1, 'line()', L));
      ctx.lineTo(num(x2, 'line()', L), num(y2, 'line()', L));
      ctx.stroke();
      stats.line++;
    }],
    write: [3, 5, ([t, x, y, size, c], L) => {
      ctx.fillStyle = col(c, 'write()', L, 'white');
      ctx.font = 'bold ' + (size === undefined ? 20 : num(size, 'write()', L)) + 'px system-ui, sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillText(PS.fmt(t), num(x, 'write()', L), num(y, 'write()', L));
      stats.write++;
    }],
    sprite: [3, 4, ([n, x, y, size], L) => {
      const img = spriteImg(PS.fmt(n), L);
      const w = size === undefined ? 48 : num(size, 'sprite()', L);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, num(x, 'sprite()', L), num(y, 'sprite()', L), w, w * img.height / img.width);
      stats.sprite++;
    }],
    keyDown: [1, 1, ([k]) => keys.has(keyName(PS.fmt(k)))],
    distance: [4, 6, (a, L) => {
      a.forEach(v => num(v, 'distance()', L));
      return a.length === 6 ? Math.hypot(a[3] - a[0], a[4] - a[1], a[5] - a[2]) : Math.hypot(a[2] - a[0], a[3] - a[1]);
    }],
    gameOver: [0, 1, ([t]) => { over(t === undefined ? 'Game over' : PS.fmt(t)); }],
    cube: [4, 5, ([x, y, z, s, c], L) => {
      need3D(L);
      const m = mesh('cube', col(c, 'cube()', L, 'orange'));
      m.position.set(num(x, 'cube()', L), num(y, 'cube()', L), num(z, 'cube()', L));
      const k = s === undefined ? 1 : num(s, 'cube()', L);
      m.scale.set(k, k, k);
      stats.cube++;
    }],
    block: [6, 7, ([x, y, z, w, h, d, c], L) => {
      need3D(L);
      const m = mesh('cube', col(c, 'block()', L, 'gray'));
      m.position.set(num(x, 'block()', L), num(y, 'block()', L), num(z, 'block()', L));
      m.scale.set(num(w, 'block()', L), num(h, 'block()', L), num(d, 'block()', L));
      stats.block++;
    }],
    ball: [4, 5, ([x, y, z, r, c], L) => {
      need3D(L);
      const m = mesh('ball', col(c, 'ball()', L, 'white'));
      m.position.set(num(x, 'ball()', L), num(y, 'ball()', L), num(z, 'ball()', L));
      const k = r === undefined ? 1 : num(r, 'ball()', L);
      m.scale.set(k, k, k);
      stats.ball++;
    }],
    ground: [0, 1, ([c], L) => {
      need3D(L);
      groundMesh.material.color.set(col(c, 'ground()', L, '#3a7d44'));
      groundMesh.visible = true;
      stats.ground++;
    }],
    camera: [3, 3, ([x, y, z], L) => { need3D(L); cam.position.set(num(x, 'camera()', L), num(y, 'camera()', L), num(z, 'camera()', L)); stats.camera++; }],
    lookAt: [3, 3, ([x, y, z], L) => { need3D(L); target.set(num(x, 'lookAt()', L), num(y, 'lookAt()', L), num(z, 'lookAt()', L)); }]
  };

  function onSay(text) {
    window.__psOut += text + '\n';
    logLines.push(text);
    while (logLines.length > 6) logLines.shift();
    logEl.textContent = logLines.join('\n');
  }
  function after() {
    if (!hasFrame) render3D();
  }
  function event(name, args) {
    if (!running || !sess || !sess.has(name)) return;
    const e = sess.call(name, args);
    if (e) return fail(e);
    after();
  }

  let last = 0, t0 = 0;
  function frame(now) {
    if (!running || ended) return;
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    sess.set('delta', dt);
    sess.set('time', (now - t0) / 1000);
    sess.set('touching', touching);
    sess.set('touchX', touchX);
    sess.set('touchY', touchY);
    ctx.clearRect(0, 0, W, H);
    if (R) begin3D();
    const e = sess.call('frame', []);
    stats.frames++;
    render3D();
    if (e) return fail(e);
    requestAnimationFrame(frame);
  }

  // On-screen buttons for phones (only when the game reads keys).
  function pad(code) {
    if (!/keyDown\s*\(|make\s+key\s*\(/.test(code)) return;
    if (!(matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window)) return;
    const btn = (label, key, css) => {
      const b = el('div', 'position:absolute;width:54px;height:54px;border-radius:50%;background:rgba(255,255,255,.18);border:2px solid rgba(255,255,255,.35);' +
        'color:#fff;font:bold 15px system-ui;display:flex;align-items:center;justify-content:center;touch-action:none;user-select:none;-webkit-user-select:none;' + css);
      b.textContent = label;
      const up = () => { keys.delete(key); b.style.background = 'rgba(255,255,255,.18)'; };
      b.addEventListener('pointerdown', e => {
        e.stopPropagation(); e.preventDefault();
        keys.add(key); b.style.background = 'rgba(229,35,46,.55)';
        event('key', [key]);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, up));
    };
    btn('◀', 'left', 'left:10px;bottom:70px');
    btn('▶', 'right', 'left:122px;bottom:70px');
    btn('▲', 'up', 'left:66px;bottom:126px');
    btn('▼', 'down', 'left:66px;bottom:14px');
    btn('Jump', 'space', 'right:14px;bottom:40px;width:64px;height:64px');
    btn('Run', 'shift', 'right:88px;bottom:24px');
  }

  async function start(code) {
    document.body.style.cssText = 'margin:0;background:#000;overflow:hidden';
    g = document.createElement('div');
    g.style.cssText = 'position:fixed;inset:0;overflow:hidden;background:#000;touch-action:none;user-select:none;-webkit-user-select:none';
    document.body.appendChild(g);
    hud = el('canvas', 'position:absolute;inset:0;width:100%;height:100%');
    ctx = hud.getContext('2d');
    logEl = el('div', 'position:absolute;left:8px;top:6px;color:#fff;font:13px/1.35 monospace;text-shadow:0 1px 3px #000;pointer-events:none;white-space:pre-wrap;max-width:92%');
    msgEl = el('div', 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:none');
    resize();
    addEventListener('resize', resize);

    g.addEventListener('pointerdown', e => {
      if (ended) { location.reload(); return; }
      touching = true; touchX = e.clientX; touchY = e.clientY;
      stats.taps++;
      if (sess) { sess.set('touching', true); sess.set('touchX', touchX); sess.set('touchY', touchY); }
      event('tap', [touchX, touchY]);
    });
    g.addEventListener('pointermove', e => { if (touching) { touchX = e.clientX; touchY = e.clientY; } });
    ['pointerup', 'pointercancel'].forEach(t => g.addEventListener(t, () => { touching = false; }));
    addEventListener('keydown', e => {
      const k = keyName(e.key);
      if (['left', 'right', 'up', 'down', 'space'].indexOf(k) >= 0) e.preventDefault();
      if (!keys.has(k)) { keys.add(k); event('key', [k]); }
    });
    addEventListener('keyup', e => { keys.delete(keyName(e.key)); });

    if (/\b(cube|block|ball|ground|camera|lookAt)\s*\(/.test(code) && !window.THREE) {
      try { await loadScript('runtimes/three.min.js'); }
      catch (e) { return fail('3D isn\'t available. Reinstall the newest version of the app to get it.'); }
    }
    pad(code);
    sess = PS.run(code, '', 3000, {
      natives, onSay,
      vars: { width: W, height: H, touching: false, touchX: 0, touchY: 0, time: 0, delta: 0 }
    });
    if (sess.err) return fail(sess.err);
    hasFrame = sess.has('frame');
    render3D();
    if (hasFrame && !ended) { last = t0 = performance.now(); requestAnimationFrame(frame); }
  }

  window.PSGame = { start };
})();
