// Adapted from the supplied Edge Blur Marquee Hero by Cycloto (https://21st.dev/@cycloto/components/edge-blur-marquee-hero).
// Three rows share a single texture. Both renderers use the same drag and motion clock.
function marquee(surface, rows, toggle, pick) {
  const canvas = surface.querySelector('canvas');
  const flat = surface.querySelector('.strips');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mod = (n, d) => ((n % d) + d) % d;
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const offsets = [0, rows[0].length, rows[0].length + rows[1].length];
  const phase = [0.18, 0.52, 0.34];
  const drift = [-1, 1, -1];
  const velocity = [0, 0, 0];
  const images = rows.flat();
  let width, height, cardWidth, cardHeight, pitch, step, radius, span;
  let drawGL, drag, selection, clock = 0, last = 0, raf = 0;
  let paused = reduce.matches || Boolean(navigator.connection?.saveData);
  let visible = false, covered = false;
  const lines = rows.map(() => flat.appendChild(document.createElement('div')));

  function dimensions() {
    width = surface.clientWidth;
    height = surface.clientHeight;
    const small = width < 810;
    const gap = small ? 16 : clamp(width * .0195, 20, 32);
    cardHeight = Math.round(clamp((height - 2 * gap) / 3, small ? 126 : 174, 340));
    cardWidth = Math.round(clamp(width * (small ? .49 : .255), cardHeight * (small ? 1.04 : 1.28), cardHeight * 1.73));
    pitch = cardHeight + gap;
    step = cardWidth + gap;
    span = Math.max(width * .55, 300);
    radius = small ? 15 : 22;
    if (!drawGL) buildFlat();
    paint();
  }

  function buildFlat() {
    const half = Math.ceil(width / (step * 2)) + 1;
    lines.forEach((line, i) => {
      const row = rows[i];
      const children = [];
      for (let n = -half; n < half + row.length; n++) {
        const img = new Image();
        img.alt = '';
        img.src = row[mod(n,row.length)].image;
        img.style.left = (width / 2 - cardWidth / 2 + n * step) + 'px';
        img.width = cardWidth;
        img.height = cardHeight;
        img.style.borderRadius = radius + 'px';
        children.push(img);
      }
      line.style.top = (height / 2 + (i - 1) * pitch - cardHeight / 2) + 'px';
      line.replaceChildren(...children);
    });
  }

  function paint() {
    if (drawGL) drawGL();
    else lines.forEach((line, i) => {
      line.style.transform = 'translate3d(' + (-mod(phase[i],rows[i].length) * step) + 'px,0,0)';
    });
  }
  function animate(t) {
    const dt = last ? Math.min(.05, (t - last) * .001) : 0;
    last = t;
    clock += dt;
    const ease = 1 - Math.exp(-dt * 2.5);
    for (let i = 0; i < 3; i++) {
      if (drag?.row === i) continue;
      velocity[i] += (drift[i] * (width < 810 ? 23 : 36) - velocity[i]) * ease;
      phase[i] = mod(phase[i] + velocity[i] * dt / step, rows[i].length);
    }
    paint();
    raf = requestAnimationFrame(animate);
  }
  function synchronize() {
    cancelAnimationFrame(raf);
    last = 0;
    const label = paused ? 'Play motion' : 'Pause motion';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    toggle.dataset.paused = String(paused);
    if (visible && !covered && !paused && !document.hidden) raf = requestAnimationFrame(animate);
    else paint();
  }
  toggle.addEventListener('click', () => {
    paused = !paused;
    velocity.fill(0);
    synchronize();
  });
  reduce.addEventListener('change', e => { paused = e.matches; synchronize(); });
  document.addEventListener('visibilitychange', synchronize);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      synchronize();
    }).observe(surface);
  } else visible = true;

  // Invert the dominant sample of the shader so a tap opens the film under
  // the pointer even on a curved row. Soft gaps between cards stay inactive.
  function hit(event) {
    const rect = surface.getBoundingClientRect();
    let x = event.clientX - rect.left - width / 2;
    let y = event.clientY - rect.top - height / 2;
    if (drawGL) {
      const edge = Math.abs(x / span);
      y /= 1 + .9 * edge * edge;
      const k = clamp((edge - .52) / .58, 0, 1);
      const e = k * k * (3 - 2 * k);
      const z = 1 + .7 * e * e;
      const sx = x * (1 - .55 * e * e * .35) / z;
      const sy = y / (z * (1 + 1.4 * e * e * (.55 + .45 * Math.min(Math.abs(y) / (height / 2), 1.2))));
      const wobble = reduce.matches ? 0 : .2;
      const ox = wobble * e * cardWidth * .05 * Math.sin(y * 6 / cardHeight + clock * 1.3);
      const oy = wobble * e * cardHeight * .03 * Math.sin(x * 4 / cardWidth - clock * 1.1);
      x = sx + ox;
      y = sy + oy;
    }
    const row = clamp(Math.round(y / pitch) + 1, 0, 2);
    const f = x / step + phase[row];
    const column = Math.round(f);
    const inside = Math.abs(f - column) * step < cardWidth / 2 &&
      Math.abs(y - (row - 1) * pitch) < cardHeight / 2;
    return {row, film: inside ? rows[row][mod(column,rows[row].length)] : null};
  }
  surface.addEventListener('pointerdown', e => {
    selection = null;
    if (drag || e.button !== 0 || !e.isPrimary) return;
    const {row, film} = hit(e);
    drag = {row, film, pointer:e.pointerId, x:e.clientX, y:e.clientY, from:e.clientX, last:e.timeStamp, moved:false};
    velocity[row] = 0;
    surface.setPointerCapture(e.pointerId);
  });
  surface.addEventListener('pointermove', e => {
    if (drag?.pointer !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.hypot(e.clientX - drag.from, e.clientY - drag.y) < 6) return;
    drag.moved = true;
    surface.classList.add('moving');
    const row = drag.row;
    phase[row] = mod(phase[row] - dx / step, rows[row].length);
    velocity[row] = clamp(-dx * 1000 / Math.max(8, e.timeStamp - drag.last), -950, 950);
    drag.x = e.clientX;
    drag.last = e.timeStamp;
    if (paused) paint();
  });
  function finish(e) {
    if (drag?.pointer !== e.pointerId) return;
    const ended = drag;
    drag = null;
    surface.classList.remove('moving');
    if (paused || e.type !== 'pointerup' || e.timeStamp - ended.last > 90) velocity[ended.row] = 0;
    selection = e.type === 'pointerup' && !ended.moved ? ended.film : null;
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) surface.addEventListener(event,finish);
  // Opening on pointerup would send a touchscreen's subsequent click to the
  // new dialog instead, immediately dismissing it or activating a control.
  surface.addEventListener('click', () => {
    if (selection) pick(selection);
    selection = null;
  });
  surface.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const d = e.key === 'ArrowRight' ? -1 : 1;
    rows.forEach((row,i) => {
      if (paused) phase[i] = mod(phase[i] + d, row.length);
      else velocity[i] = d * step * 2.5;
    });
    paint();
  });

  function fallback() {
    drawGL = null;
    canvas.hidden = true;
    flat.hidden = false;
    surface.dataset.effect = 'flat';
    buildFlat();
    paint();
  }
  function initialize() {
    if (!width || !height) return;
    try {
      drawGL = renderer();
      paint();
      flat.hidden = true;
      lines.forEach(line => line.replaceChildren());
      canvas.hidden = false;
      surface.dataset.effect = 'webgl';
    } catch {
      fallback();
    }
  }
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); fallback(); });
  canvas.addEventListener('webglcontextrestored', initialize);
  dimensions();
  if ('ResizeObserver' in window) new ResizeObserver(dimensions).observe(surface);
  else window.addEventListener('resize', dimensions);
  synchronize();
  // The flat layer doubles as a progressive first paint while the GPU atlas loads.
  const photos = images.map(item => {
    const img = new Image();
    img.decoding = 'async';
    img.src = item.image;
    return img;
  });
  Promise.all(photos.map(img => img.decode())).then(initialize, fallback);


  const VERT = "attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }";

  // All rows are drawn in one pass. For every pixel we work out where it would
  // be on flat, undistorted rows (warp), find the row and card that point lands
  // on, and read that card from one big texture (the atlas). Near the edges we
  // take 12 samples with slightly different warp per colour: liquid smear,
  // blur and rainbow streaks.
  const FRAG = `
  precision highp float;
  uniform vec2 uRes; uniform vec2 uCard; uniform vec2 uGrid;
  uniform vec4 uPos; uniform vec4 uCnt; uniform vec4 uOff;
  uniform float uRows; uniform float uPitch; uniform float uStep; uniform float uRadius;
  uniform float uBlur; uniform float uStretch; uniform float uSmear; uniform float uRainbow;
  uniform float uFade; uniform float uFadeY; uniform float uTime; uniform float uWobble;
  uniform float uEdge; uniform float uStart; uniform float uDepth; uniform float uCurve; uniform float uRepeat;
  uniform sampler2D uTex;
  float pick(vec4 v, float r) { return r < 0.5 ? v.x : (r < 1.5 ? v.y : (r < 2.5 ? v.z : v.w)); }
  float box(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  vec4 card(vec2 q) {
    vec2 c = uRes * 0.5;
    float dy = q.y - c.y;
    float rr = floor(dy / uPitch + uRows * 0.5);
    if (uRepeat < 0.5 && (rr < 0.0 || rr > uRows - 1.0)) return vec4(0.0);
    float rc = (rr - (uRows - 1.0) * 0.5) * uPitch;
    float r = rr - uRows * floor((rr + 0.5) / uRows);
    float f = (q.x - c.x) / uStep + pick(uPos, r);
    float s = floor(f + 0.5);
    vec2 l = vec2((f - s) * uStep, dy - rc);
    float a = clamp(0.5 - box(l, uCard * 0.5, uRadius), 0.0, 1.0);
    if (a <= 0.0) return vec4(0.0);
    float cnt = max(pick(uCnt, r), 1.0);
    float idx = floor(mod(s + 0.5, cnt)) + pick(uOff, r);
    float col = floor(mod(idx + 0.5, uGrid.x));
    float row = floor((idx + 0.5) / uGrid.x);
    vec2 uv = l / uCard;
    uv.x *= min(1.0, uCard.x / uCard.y * 0.5625);
    uv.y *= min(1.0, uCard.y / uCard.x * 1.777778);
    uv = clamp(uv + 0.5, 0.002, 0.998);
    vec3 rgb = texture2D(uTex, (vec2(col, row) + uv) / uGrid).rgb;
    return vec4(rgb * a, a);
  }
  vec2 warp(vec2 d, float k, float e) {
    float e2 = e * e;
    float ny = min(abs(d.y) / max(1.0, uRes.y * 0.5), 1.2);
    float z = 1.0 + uDepth * e2 * k;
    float sy = d.y / (z * (1.0 + uStretch * e2 * k * (0.55 + 0.45 * ny)));
    float sx = d.x * (1.0 - uSmear * e2 * k * 0.35) / z;
    sx += uWobble * e * uCard.x * 0.05 * sin(d.y * 6.0 / uCard.y + uTime * 1.3);
    sy += uWobble * e * uCard.y * 0.03 * sin(d.x * 4.0 / uCard.x - uTime * 1.1);
    return uRes * 0.5 + vec2(sx, sy);
  }
  void main() {
    vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
    vec2 d0 = p - uRes * 0.5;
    float xn = d0.x / uEdge;
    vec2 d = vec2(d0.x, d0.y / (1.0 + uCurve * xn * xn));
    float e = smoothstep(uStart, 1.1, abs(d.x) / uEdge);
    vec4 col;
    if (e < 0.003) {
      col = card(uRes * 0.5 + d);
    } else {
      vec3 acc = vec3(0.0); vec3 ws = vec3(0.0); float aSum = 0.0;
      float dir = d.x < 0.0 ? -1.0 : 1.0;
      for (int i = 0; i < 12; i++) {
        float t = float(i) / 11.0;
        float k = 1.0 + (t - 0.5) * uRainbow * 0.9;
        vec2 j = vec2((t - 0.5) * uBlur * e * 2.0 * dir, (fract(t * 7.13) - 0.5) * uBlur * e * 0.7);
        vec4 sm = card(warp(d + j, k, e));
        vec3 w = vec3(1.0 - smoothstep(0.0, 0.55, t), 1.0 - abs(t - 0.5) * 1.8, smoothstep(0.45, 1.0, t));
        w = mix(vec3(1.0), max(w, 0.0), clamp(uRainbow, 0.0, 1.0));
        acc += sm.rgb * w; ws += w; aSum += sm.a;
      }
      col = vec4(acc / max(ws, vec3(0.0001)), aSum / 12.0);
    }
    float fx = p.x / uRes.x;
    float fy = p.y / uRes.y;
    float fd = max(uFade, 0.0001);
    float fe = max(uFadeY, 0.0001);
    col *= smoothstep(0.0, fd, fx) * smoothstep(0.0, fd, 1.0 - fx);
    col *= smoothstep(0.0, fe, fy) * smoothstep(0.0, fe, 1.0 - fy);
    gl_FragColor = col;
  }
  `;

  return hidden => { covered = hidden; synchronize(); };

  function renderer() {
    const gl = canvas.getContext('webgl', {alpha:true, antialias:false, premultipliedAlpha:true, depth:false});
    if (!gl) throw Error('no WebGL');
    const program = gl.createProgram();
    const vertices = gl.createBuffer();
    const texture = gl.createTexture();
    const atlas = document.createElement('canvas');
    const max = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const cols = Math.ceil(Math.sqrt(images.length * 9 / 16));
    const lines = Math.ceil(images.length / cols);
    const unit = Math.min(48, Math.floor(max / (16 * cols)), Math.floor(max / (9 * lines)));
    const w = unit * 16, h = unit * 9;
    atlas.width = cols * w;
    atlas.height = lines * h;
    const ctx = atlas.getContext('2d', {alpha:false});
    photos.forEach((image, i) => {
      ctx.drawImage(image, i % cols * w, Math.floor(i / cols) * h, w, h);
    });
    function compile(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      const ok = gl.getShaderParameter(shader,gl.COMPILE_STATUS);
      if (ok) gl.attachShader(program, shader);
      gl.deleteShader(shader);
      if (!ok) throw Error('shader unavailable');
    }
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,atlas);
      compile(gl.VERTEX_SHADER, VERT);
      compile(gl.FRAGMENT_SHADER, FRAG);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('program unavailable');
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
      const pos = gl.getAttribLocation(program,'aPos');
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
      if (gl.getError() !== gl.NO_ERROR) throw Error('texture unavailable');
    } catch (e) {
      gl.deleteBuffer(vertices);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      throw e;
    } finally {
      atlas.width = atlas.height = 0;
    }
    const locations = new Map();
    function u(name) {
      if (!locations.has(name)) locations.set(name,gl.getUniformLocation(program,'u'+name));
      return locations.get(name);
    }
    gl.uniform1i(u('Tex'),0);
    gl.uniform2f(u('Grid'),cols,lines);
    gl.uniform4f(u('Cnt'),...rows.map(row => row.length),1);
    gl.uniform4f(u('Off'),...offsets,0);
    const constants = {Rows:3, Stretch:1.4, Depth:.7, Curve:.9, Repeat:0, Smear:.55, Rainbow:.75,
      Fade:.04, FadeY:.06, Start:.52};
    for (const [name,value] of Object.entries(constants)) gl.uniform1f(u(name),value);
    return () => {
      if (!width || !height) return;
      // Limit both fill rate on retina desktops and the texture footprint on phones.
      const dpr = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(2400000 / (width * height)));
      const px = Math.round(width*dpr), py = Math.round(height*dpr);
      if (canvas.width !== px || canvas.height !== py) {
        canvas.width = px;
        canvas.height = py;
        gl.viewport(0,0,px,py);
      }
      gl.uniform2f(u('Res'),px,py);
      gl.uniform2f(u('Card'),cardWidth*dpr,cardHeight*dpr);
      gl.uniform4f(u('Pos'),...phase,0);
      gl.uniform1f(u('Pitch'),pitch*dpr);
      gl.uniform1f(u('Step'),step*dpr);
      gl.uniform1f(u('Radius'),radius*dpr);
      gl.uniform1f(u('Edge'),span*dpr);
      gl.uniform1f(u('Blur'),18*dpr);
      gl.uniform1f(u('Wobble'),reduce.matches ? 0 : .2);
      gl.uniform1f(u('Time'),clock);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    };
  }
}
