/*! goo.js: GPU-drawn flubber blobs for flubber.lol. No dependencies. MIT. */
(function (root) {
  "use strict";

  // ---- palettes -------------------------------------------------------------
  // [highlight, body, shadow, glow]. Glow carries its own alpha.
  const PALETTES = {
    ok:    ["#b6ff7a", "#8cff3a", "#3fb81a", "rgba(140,255,58,.35)"],
    warn:  ["#ffe88a", "#ffd23a", "#c99a12", "rgba(255,210,58,.35)"],
    down:  ["#ff9a8a", "#ff5a4a", "#b02a20", "rgba(255,90,74,.4)"],
    soon:  ["#d6f5c4", "#a9d98e", "#5f8f4a", "rgba(169,217,142,.18)"],
    sleep: ["#d6f5c4", "#a9d98e", "#5f8f4a", "rgba(169,217,142,.18)"],
    stale: ["#a3ae9c", "#7d8a76", "#4c5848", "rgba(125,138,118,.2)"],
    big:   ["#d4ff9e", "#8cff3a", "#2f9a12", "rgba(140,255,58,.35)"],
  };
  const INK = "#0f1a0c";
  const EYES = { none: 0, open: 1, x: 2, sleep: 3, happy: 4, angry: 5 };
  const STEP = 1 / 60;
  const REST = 50;          // px/s: slower impacts than this don't bounce (like Box2D's threshold)

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  const colorCache = new Map();
  function parseColor(c) {
    if (Array.isArray(c)) return c;
    let v = colorCache.get(c);
    if (v) return v;
    let m;
    if ((m = /^#([0-9a-f]{6})$/i.exec(c))) {
      const n = parseInt(m[1], 16);
      v = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, 1];
    } else if ((m = /^rgba?\(([^)]+)\)$/i.exec(c))) {
      const p = m[1].split(",").map(Number);
      v = [p[0] / 255, p[1] / 255, p[2] / 255, p.length > 3 ? p[3] : 1];
    } else v = [1, 0, 1, 1];
    colorCache.set(c, v);
    return v;
  }

  // ---- shaders --------------------------------------------------------------
  // One quad per blob. The fragment shader draws the body as a wobbling superellipse with
  // the favicon's gradient, its highlight, glow, eyes and mouth, all as distance fields.
  const BLOB_VS = `
    attribute vec2 aPos;
    uniform vec2 uRes, uCenter;
    uniform mat2 uM;
    uniform float uExtent;
    varying vec2 vQ;
    void main() {
      vQ = aPos * uExtent;
      vec2 p = (uCenter + uM * vQ) / uRes * 2.0 - 1.0;
      gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
    }`;
  const BLOB_FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec2 vQ;
    uniform vec3 uHi, uMid, uLo, uInk;
    uniform vec4 uGlow;
    uniform float uSigma, uTime, uSeed, uWobble, uPx, uAlpha, uSimple, uShine;
    uniform float uEyes, uBlink, uLine, uMouth;
    uniform vec2 uEye, uEyeR, uLook;

    float shape(vec2 q) {
      if (uSimple > 0.5) return length(q);
      // Domed on top, flatter underneath, widest a little below the middle.
      float n = mix(2.4, 2.8, smoothstep(-0.24, 0.24, q.y));
      // Ease the taper's slope from 0.16 to zero across the widest part.
      // Integrating smoothstep keeps both slope and curvature continuous.
      float dy = q.y - 0.12;
      float t = clamp((0.24 - dy) / 0.48, 0.0, 1.0);
      float taper = 1.0 + 0.16 * (min(dy + 0.24, 0.0) - 0.24 * t*t*t * (2.0 - t));
      vec2 a = max(abs(q) / vec2(taper, 0.975), 1e-4);
      return pow(pow(a.x, n) + pow(a.y, n), 1.0 / n);
    }
    float seg(vec2 p, vec2 a, vec2 b) {
      vec2 pa = p - a, ba = b - a;
      return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
    }
    float arc(vec2 p, vec2 c, float r, float a0, float a1) {
      vec2 v = p - c;
      float a = atan(v.y, v.x);
      if (a < 0.0) a += 6.2831853;
      if (a >= a0 && a <= a1) return abs(length(v) - r);
      return min(length(p - c - r * vec2(cos(a0), sin(a0))), length(p - c - r * vec2(cos(a1), sin(a1))));
    }
    float cover(float d) { return clamp(0.5 - d / uPx, 0.0, 1.0); }

    float eye(vec2 q, vec2 c) {
      if (uEyes < 1.5 || uEyes > 4.5) {        // open, blinking (angry adds brows)
        vec2 r = vec2(uEyeR.x, uEyeR.y * uBlink);
        return cover((length((q - c) / r) - 1.0) * min(r.x, r.y));
      }
      if (uEyes < 2.5) {                       // x x
        float d = 0.08;
        return cover(min(seg(q, c - d, c + d), seg(q, c + vec2(d, -d), c + vec2(-d, d))) - uLine * 0.5);
      }
      if (uEyes < 3.5) return cover(arc(q, c - vec2(0.0, 0.04), 0.09, 0.471, 2.670) - uLine * 0.45); // asleep
      return cover(arc(q, c + vec2(0.0, 0.04), 0.09, 3.613, 5.812) - uLine * 0.5);                     // happy ^ ^
    }
    // Angry brow: low by the nose, high at the outside.
    float brow(vec2 q, vec2 c) {
      float s = sign(c.x - uLook.x);
      return cover(seg(q, c + vec2(-0.14 * s, -0.75 * uEyeR.y), c + vec2(0.14 * s, -uEyeR.y - 0.11)) - uLine * 0.8);
    }

    void main() {
      vec2 q = vQ;
      float th = atan(q.y, q.x);
      float w = uWobble * (0.6 * sin(3.0 * th + 1.9 * uTime + uSeed) + 0.4 * sin(5.0 * th - 2.3 * uTime + 2.0 * uSeed));
      float d = shape(q) - (1.0 + w);

      // Most of the quad is glow: settle those pixels cheaply and stop.
      if (d > uPx) {
        float g = uGlow.a * exp(-d * d / (2.0 * uSigma * uSigma));
        gl_FragColor = vec4(uGlow.rgb, 1.0) * g * uAlpha;
        return;
      }
      float body = cover(d);

      // The favicon's two-point radial gradient: focus (80,70), circle (100,110) r 100, in a 156-wide blob.
      vec2 f0 = vec2(-0.256, -0.462), c1 = vec2(0.0, 0.051);
      vec2 v = q - f0;
      float len = length(v);
      vec2 dir = v / max(len, 1e-4), fc = c1 - f0;
      float b = dot(dir, fc);
      float t = len / (b + sqrt(max(b * b - dot(fc, fc) + 1.643, 0.0)));
      vec3 col = t < 0.55 ? mix(uHi, uMid, t / 0.55) : mix(uMid, uLo, clamp((t - 0.55) / 0.45, 0.0, 1.0));

      if (uSimple < 0.5) {
        // Shine: the white ellipse up and to the left.
        vec2 h = q - vec2(-0.385, -0.564);
        if (dot(h, h) < 0.07) {
          h = mat2(0.8776, 0.4794, -0.4794, 0.8776) * h;
          col = mix(col, vec3(1.0), 0.28 * cover((length(h / vec2(0.231, 0.128)) - 1.0) * 0.128));
        }
        // Eyes and mouth only where they can be.
        if (uEyes > 0.5 && abs(abs(q.x - uLook.x) - uEye.x) < 0.25 && abs(q.y - uEye.y - uLook.y) < 0.4) {
          vec2 c = vec2(sign(q.x - uLook.x) * uEye.x, uEye.y) + uLook;
          col = mix(col, uInk, eye(q, c));
          if ((uEyes < 1.5 || uEyes > 4.5) && uShine > 0.5 && uBlink > 0.5)
            col = mix(col, vec3(1.0), cover(length(q - c - vec2(0.33, -0.33) * uEyeR) - uEyeR.x * 0.33));
          if (uEyes > 4.5) col = mix(col, uInk, brow(q, c));
        }
        if (uMouth > 0.5 && abs(q.x) < 0.2 && abs(q.y - 0.41) < 0.1) {
          // Smile: the favicon's quadratic from (88,135) via (100,146) to (112,135). A frown flips it.
          float x = clamp(q.x, -0.154, 0.154);
          float bend = uMouth > 1.5 ? -0.0705 : 0.0705;
          float y = (uMouth > 1.5 ? 0.45 : 0.372) + bend * (1.0 - (x / 0.154) * (x / 0.154));
          float slope = -2.0 * bend * x / (0.154 * 0.154);
          float dm = abs(q.y - y) / sqrt(1.0 + slope * slope);
          if (abs(q.x) > 0.154) dm = length(q - vec2(x, y));
          col = mix(col, uInk, cover(dm - 0.0256));
        }
      }

      float g = uGlow.a * exp(-max(d, 0.0) * max(d, 0.0) / (2.0 * uSigma * uSigma)) * (1.0 - body);
      gl_FragColor = (vec4(col * body, body) + vec4(uGlow.rgb, 1.0) * g) * uAlpha;
    }`;

  const TEXT_VS = `
    attribute vec2 aPos;
    uniform vec2 uRes, uCenter, uOff, uHalf;
    uniform mat2 uM;
    varying vec2 vUV;
    void main() {
      vUV = aPos * 0.5 + 0.5;
      vec2 p = (uCenter + uM * (uOff + aPos * uHalf)) / uRes * 2.0 - 1.0;
      gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
    }`;
  const TEXT_FS = `
    precision mediump float;
    varying vec2 vUV;
    uniform sampler2D uTex;
    uniform float uAlpha;
    void main() { gl_FragColor = texture2D(uTex, vUV) * uAlpha; }`;

  // ---- WebGL renderer -----------------------------------------------------------
  function GLRenderer(canvas) {
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false })
      || canvas.getContext("experimental-webgl");
    if (!gl) return null;

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, "aPos");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name;
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    }
    let blobP, textP;
    try { blobP = program(BLOB_VS, BLOB_FS); textP = program(TEXT_VS, TEXT_FS); }
    catch (err) { console.warn("goo: WebGL shaders failed, using 2D", err); return null; }

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

    // Text is rasterized once per distinct string and size, then drawn as a textured quad.
    const texts = new Map();
    const scratch = document.createElement("canvas").getContext("2d");
    let frameNo = 0;
    function textTexture(key, draw) {
      let t = texts.get(key);
      if (!t) {
        const { w, h, paint } = draw(scratch);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
        const x = c.getContext("2d");
        paint(x);
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        t = { tex, w: c.width, h: c.height };
        texts.set(key, t);
      }
      t.used = frameNo;
      return t;
    }

    let W = 0, H = 0, dpr = 1, cur = null;
    const use = prog => {
      if (cur === prog) return;
      cur = prog;
      gl.useProgram(prog.p);
      gl.uniform2f(prog.u.uRes, W, H);
    };

    return {
      kind: "webgl",
      resize(w, h, d) { W = w; H = h; dpr = d; gl.viewport(0, 0, canvas.width, canvas.height); cur = null; },
      begin() {
        frameNo++;
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      },
      end() {
        if (frameNo % 120) return;
        for (const [k, t] of texts) if (frameNo - t.used > 120) { gl.deleteTexture(t.tex); texts.delete(k); }
      },
      blob(s) {
        use(blobP);
        const u = blobP.u, pal = s.colors;
        gl.uniform2f(u.uCenter, s.x, s.y);
        gl.uniformMatrix2fv(u.uM, false, s.m);
        gl.uniform1f(u.uExtent, s.extent);
        gl.uniform3fv(u.uHi, pal[0].slice(0, 3));
        gl.uniform3fv(u.uMid, pal[1].slice(0, 3));
        gl.uniform3fv(u.uLo, pal[2].slice(0, 3));
        gl.uniform4fv(u.uGlow, pal[3]);
        gl.uniform3fv(u.uInk, parseColor(INK).slice(0, 3));
        gl.uniform1f(u.uSigma, s.sigma);
        gl.uniform1f(u.uTime, s.time);
        gl.uniform1f(u.uSeed, s.seed);
        gl.uniform1f(u.uWobble, s.wobble);
        gl.uniform1f(u.uPx, 1 / (s.r * dpr));
        gl.uniform1f(u.uAlpha, s.alpha);
        gl.uniform1f(u.uSimple, s.simple ? 1 : 0);
        gl.uniform1f(u.uShine, s.shine ? 1 : 0);
        gl.uniform1f(u.uEyes, s.eyes);
        gl.uniform1f(u.uBlink, s.blink);
        gl.uniform1f(u.uLine, s.line);
        gl.uniform1f(u.uMouth, s.mouth === "frown" ? 2 : s.mouth ? 1 : 0);
        gl.uniform2f(u.uEye, s.eyeX, s.eyeY);
        gl.uniform2f(u.uEyeR, s.eyeRx, s.eyeRy);
        gl.uniform2f(u.uLook, s.lookX, s.lookY);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      // m: 2×2 (column-major) from text units to CSS px; off and half in text units.
      text(key, draw, x, y, m, offX, offY, unit, alpha) {
        const t = textTexture(key, draw);
        use(textP);
        const u = textP.u;
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.uniform2f(u.uCenter, x, y);
        gl.uniformMatrix2fv(u.uM, false, m);
        gl.uniform2f(u.uOff, offX, offY);
        gl.uniform2f(u.uHalf, t.w / dpr / 2 / unit, t.h / dpr / 2 / unit);
        gl.uniform1f(u.uAlpha, alpha);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      get dpr() { return dpr; },
    };
  }

  // ---- 2D fallback, for browsers without WebGL ------------------------------------
  const SHAPE_PATH = "M100 30 C145 30 175 70 178 115 C181 160 150 182 100 182 C50 182 19 160 22 115 C25 70 55 30 100 30 Z";
  function CanvasRenderer(canvas) {
    const ctx = canvas.getContext("2d");
    const shape = new Path2D(SHAPE_PATH);
    let W = 0, H = 0, dpr = 1;
    const css = c => `rgba(${c[0] * 255 | 0},${c[1] * 255 | 0},${c[2] * 255 | 0},${c[3]})`;
    return {
      kind: "2d",
      resize(w, h, d) { W = w; H = h; dpr = d; },
      begin() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); },
      end() {},
      blob(s) {
        const m = s.m, k = 1 / 78;
        ctx.save();
        ctx.globalAlpha = s.alpha;
        ctx.transform(m[0], m[1], m[2], m[3], s.x, s.y);
        if (s.simple) {
          ctx.fillStyle = css(s.colors[1]);
          ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          return;
        }
        ctx.save();
        ctx.scale(k, k); ctx.translate(-100, -106);
        const g = ctx.createRadialGradient(80, 70, 10, 100, 110, 100);
        g.addColorStop(0, css(s.colors[0])); g.addColorStop(0.55, css(s.colors[1])); g.addColorStop(1, css(s.colors[2]));
        ctx.fillStyle = g; ctx.fill(shape);
        ctx.fillStyle = "rgba(255,255,255,.28)";
        ctx.beginPath(); ctx.ellipse(70, 62, 18, 10, -0.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.fillStyle = ctx.strokeStyle = INK;
        ctx.lineWidth = s.line; ctx.lineCap = "round";
        if (s.eyes) for (const sx of [-1, 1]) {
          const cx = sx * s.eyeX + s.lookX, cy = s.eyeY + s.lookY;
          ctx.beginPath();
          if (s.eyes === EYES.x) { const d = 0.08; ctx.moveTo(cx - d, cy - d); ctx.lineTo(cx + d, cy + d); ctx.moveTo(cx + d, cy - d); ctx.lineTo(cx - d, cy + d); ctx.stroke(); }
          else if (s.eyes === EYES.sleep) { ctx.arc(cx, cy - 0.04, 0.09, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
          else if (s.eyes === EYES.happy) { ctx.arc(cx, cy + 0.04, 0.09, 1.15 * Math.PI, 1.85 * Math.PI); ctx.stroke(); }
          else { ctx.ellipse(cx, cy, s.eyeRx, s.eyeRy * s.blink, 0, 0, Math.PI * 2); ctx.fill(); }
          if (s.eyes === EYES.angry) {
            ctx.lineWidth = s.line * 1.6;
            ctx.beginPath(); ctx.moveTo(cx - 0.14 * sx, cy - 0.75 * s.eyeRy); ctx.lineTo(cx + 0.14 * sx, cy - s.eyeRy - 0.11); ctx.stroke();
            ctx.lineWidth = s.line;
          }
        }
        if (s.mouth) {
          ctx.lineWidth = 0.051;
          const frown = s.mouth === "frown", end = frown ? 0.45 : 0.372;
          ctx.beginPath(); ctx.moveTo(-0.154, end); ctx.quadraticCurveTo(0, frown ? 0.309 : 0.513, 0.154, end); ctx.stroke();
        }
        ctx.restore();
      },
      text(key, draw, x, y, m, offX, offY, unit, alpha) {
        const { w, h, paint } = draw(ctx);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.transform(m[0], m[1], m[2], m[3], x, y);
        ctx.scale(1 / unit, 1 / unit);
        ctx.translate(offX * unit - w / dpr / 2, offY * unit - h / dpr / 2);
        ctx.scale(1 / dpr, 1 / dpr);
        paint(ctx);
        ctx.restore();
      },
      get dpr() { return dpr; },
    };
  }

  // ---- the world ----------------------------------------------------------------
  /**
   * Goo.create(canvas, options) → world
   *   gravity        px/s² (default 600; 0 when the user prefers reduced motion)
   *   font           CSS font family for labels and text (default: the canvas's computed font)
   *   pauseOnBlur    stop animating after the window loses focus (default true).
   *                  It always stops while the page is hidden.
   *   onFrame(dt, now)  called once per animation frame before physics, while running
   *   onResize(w, h)    called after the canvas changes size
   *   renderer       "auto" | "webgl" | "2d"
   */
  function create(canvas, opts = {}) {
    const reduced = opts.reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches;
    const world = {
      blobs: [], particles: [], glowScale: 1,
      gravity: opts.gravity ?? (reduced ? 0 : 600),
      reduced, width: 0, height: 0, time: 0,
      paused: true,
      onFrame: opts.onFrame || null,
      onResize: opts.onResize || null,
    };
    const font = opts.font || getComputedStyle(canvas).fontFamily || "system-ui, sans-serif";
    let r = opts.renderer === "2d" ? null : GLRenderer(canvas);
    if (!r && opts.renderer === "webgl") throw new Error("goo: WebGL unavailable");
    if (!r) r = CanvasRenderer(canvas);
    world.renderer = r.kind;

    // ---- blobs ----
    let nextSeed = 1;
    world.add = function (o = {}) {
      const b = Object.assign({
        x: world.width / 2, y: world.height / 2, vx: 0, vy: 0, r: 30,
        colors: "ok", glow: 1, alpha: 1,
        eyes: "open", eyeX: 0.28, eyeY: -0.36, eyeRx: 0.1, eyeRy: 0.14, shine: false, mouth: false,
        text: "", textSize: 0.46, textMax: 1.35, textY: 0.3, textColor: INK,
        label: "", labelSize: 0.3, labelMin: 12, labelColor: "#eaffd9", labelBg: "rgba(15,26,12,.55)",
        zzz: false,
        restitution: reduced ? 1 : 0.85, friction: 0.3, damping: reduced ? 0 : 0.05,
        fixed: false, anchor: null, stiffness: 60, anchorDamping: 5,
        draggable: !reduced, href: "", onTap: null, description: null, data: null,
        wobble: reduced ? 0 : 0.012, energy: 0,
      }, o);
      Object.assign(b, {
        squash: 0, squashV: 0, squashAngle: 0, seed: (nextSeed++ * 2.39996) % 6.283,
        nextBlink: performance.now() + rand(1000, 6000), blinkUntil: 0,
        hop(vx, vy, squash = 5) { b.vx = vx; b.vy = vy; b.squashV += squash; wake(); },
        poke(amount = 1) { b.energy = Math.min(1.5, b.energy + amount); b.squashV += 7 * amount; wake(); },
      });
      world.blobs.push(b);
      wake();
      return b;
    };
    world.remove = b => {
      if (detail?.blob === b) dismiss(true);
      if (drag?.blob === b) cancelDrag();
      const i = world.blobs.indexOf(b); if (i >= 0) world.blobs.splice(i, 1); wake();
    };
    world.blobAt = (x, y) => {
      for (let i = world.blobs.length - 1; i >= 0; i--) {
        const b = world.blobs[i];
        if (Math.hypot(b.x - x, b.y - y) < Math.max(b.r * 1.2, 32)) return b;
      }
      return null;
    };
    // A burst of little droplets, e.g. on a poke.
    world.splash = (x, y, o = {}) => {
      if (reduced) return;
      const n = o.count ?? 10;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = rand(150, 420);
        world.particles.push({
          x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 180, r: rand(4, 8) * (o.scale ?? 1),
          life: 0, ttl: rand(0.6, 0.95), colors: o.colors || "ok",
        });
      }
      wake();
    };

    let drag = null;   // { blob, x, y, ... } while a pointer holds a blob

    // ---- physics ----
    const mass = b => (b.fixed ? 0 : 1 / (b.r * b.r));
    function impact(b, dv, nx, ny) {
      if (dv < 50) return;   // 1 m/s at 50 px per metre
      b.squashV -= Math.min(dv / 50 * 0.9, 9);
      b.squashAngle = Math.atan2(ny, nx) + Math.PI / 2;
    }
    function step(dt) {
      const W = world.width, H = world.height, g = world.gravity;
      for (const b of world.blobs) { b.px = b.x; b.py = b.y; }
      for (const p of world.particles) { p.px = p.x; p.py = p.y; }
      for (const b of world.blobs) {
        if (b.fixed || detail?.blob === b) continue;
        if (drag && drag.blob === b && b.draggable) {
          b.vx = clamp((drag.x - b.x) * 14, -1500, 1500);
          b.vy = clamp((drag.y - b.y) * 14, -1500, 1500);
        } else if (b.anchor) {
          b.vx += (-b.stiffness * (b.x - b.anchor.x) - b.anchorDamping * b.vx) * dt;
          b.vy += (-b.stiffness * (b.y - b.anchor.y) - b.anchorDamping * b.vy) * dt;
        } else {
          b.vy += g * dt;
        }
        const k = 1 - b.damping * dt;
        b.vx *= k; b.vy *= k;
        b.x += b.vx * dt; b.y += b.vy * dt;

        // Walls.
        if (b.anchor) continue;
        const e = b.restitution;
        if (b.y + b.r > H) {
          b.y = H - b.r;
          if (b.vy > 0) { impact(b, b.vy * (1 + e), 0, -1); b.vy = b.vy > REST ? -b.vy * e : 0; }
          const f = b.friction * g * dt;
          b.vx -= Math.sign(b.vx) * Math.min(Math.abs(b.vx), f);
        }
        if (b.y - b.r < 0) { b.y = b.r; if (b.vy < 0) { impact(b, -b.vy * (1 + e), 0, 1); b.vy = -b.vy > REST ? -b.vy * e : 0; } }
        if (b.x - b.r < 0) { b.x = b.r; if (b.vx < 0) { impact(b, -b.vx * (1 + e), 1, 0); b.vx = -b.vx > REST ? -b.vx * e : 0; } }
        if (b.x + b.r > W) { b.x = W - b.r; if (b.vx > 0) { impact(b, b.vx * (1 + e), -1, 0); b.vx = b.vx > REST ? -b.vx * e : 0; } }
      }
      // Blob against blob: push apart, then trade momentum.
      const list = world.blobs;
      for (let iter = 0; iter < 2; iter++) {
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          if (detail && (detail.blob === a || detail.blob === b)) continue;
          const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr || d2 === 0) continue;
          const ia = mass(a), ib = mass(b);
          if (ia + ib === 0) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, pen = rr - d;
          const pa = pen * ia / (ia + ib), pb = pen * ib / (ia + ib);
          a.x -= nx * pa; a.y -= ny * pa; b.x += nx * pb; b.y += ny * pb;
          const vrel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (vrel >= 0) continue;
          const e = -vrel > REST ? Math.min(a.restitution, b.restitution) : 0;
          const jn = -(1 + e) * vrel / (ia + ib);
          a.vx -= jn * ia * nx; a.vy -= jn * ia * ny;
          b.vx += jn * ib * nx; b.vy += jn * ib * ny;
          impact(a, jn * ia, -nx, -ny);
          impact(b, jn * ib, nx, ny);
        }
      }
      for (const b of list) {
        // Damped spring back to round, and the poke wobble dying away.
        b.squashV += (-170 * b.squash - 9 * b.squashV) * dt;
        b.squash += b.squashV * dt;
        b.energy *= Math.pow(0.08, dt);
      }
      for (const p of world.particles) {
        p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life += dt;
      }
      world.particles = world.particles.filter(p => p.life < p.ttl);
    }

    // ---- drawing ----
    const M = new Float32Array(4), I = new Float32Array([1, 0, 0, 1]);
    function blobMatrix(b) {
      // Squash along the last impact, stretch along the velocity (as the 2D pages did).
      const sq = clamp(b.squash, -0.22, 0.22);
      let c = Math.cos(b.squashAngle), s = Math.sin(b.squashAngle);
      const sx = 1 - sq * 0.7, sy = 1 + sq;
      // R S Rᵀ
      let a00 = c * c * sx + s * s * sy, a01 = c * s * (sx - sy), a11 = s * s * sx + c * c * sy;
      const speed = Math.hypot(b.vx, b.vy) / 50;
      if (speed > 0.5 && !b.anchor) {
        const st = Math.min(speed / 100, 0.08), ang = Math.atan2(b.vy, b.vx);
        c = Math.cos(ang); s = Math.sin(ang);
        const tx = 1 + st, ty = 1 - st * 0.7;
        const b00 = c * c * tx + s * s * ty, b01 = c * s * (tx - ty), b11 = s * s * tx + c * c * ty;
        const n00 = a00 * b00 + a01 * b01, n01 = a00 * b01 + a01 * b11, n11 = a01 * b01 + a11 * b11;
        a00 = n00; a01 = n01; a11 = n11;
      }
      M[0] = a00 * b.r; M[1] = a01 * b.r; M[2] = a01 * b.r; M[3] = a11 * b.r;
      return M;
    }
    const fontOf = (weight, px) => `${weight} ${px}px ${font}`;

    function bellyText(b) {
      const dpr = r.dpr;
      return {
        key: `t|${b.text}|${Math.round(b.r * dpr)}|${b.textSize}|${b.textMax}|${b.textColor}`,
        draw(ctx) {
          let px = b.textSize * b.r * dpr;
          ctx.font = fontOf(800, px);
          const w = ctx.measureText(b.text).width, max = b.textMax * b.r * dpr;
          if (w > max) px *= max / w;
          px = Math.max(1, Math.round(px));
          ctx.font = fontOf(800, px);
          const tw = ctx.measureText(b.text).width + px * 0.3, th = px * 1.3;
          return { w: tw, h: th, paint(x) {
            x.font = fontOf(800, px); x.textAlign = "center"; x.textBaseline = "middle";
            x.fillStyle = b.textColor; x.fillText(b.text, tw / 2, th / 2);
          } };
        },
      };
    }
    function labelDraw(text, size, color, bg) {
      const dpr = r.dpr;
      return {
        key: `l|${text}|${size}|${color}|${bg}|${dpr}`,
        size,
        draw(ctx) {
          const px = size * dpr;
          ctx.font = fontOf(700, px);
          const w = ctx.measureText(text).width + px * 0.8, h = px * 1.3;
          return { w, h, paint(x) {
            x.fillStyle = bg;
            x.beginPath();
            if (x.roundRect) x.roundRect(0, 0, w, h, h / 2); else x.rect(0, 0, w, h);
            x.fill();
            x.font = fontOf(700, px); x.textAlign = "center"; x.textBaseline = "alphabetic";
            x.fillStyle = color; x.fillText(text, w / 2, px * 0.95);
          } };
        },
      };
    }

    // How far the clock is into the next physics step (0–1). Drawing at that point between the
    // last two positions keeps motion smooth at 120 Hz and through timing jitter.
    let blend = 1;
    const lerp = (a, b) => (a === undefined ? b : a + (b - a) * blend);
    function render(now) {
      r.begin();
      const W = world.width;
      for (const p of world.particles) {
        const k = 1 - p.life / p.ttl, rad = p.r * (0.3 + 0.7 * k);
        M[0] = rad; M[1] = 0; M[2] = 0; M[3] = rad;
        r.blob({
          x: lerp(p.px, p.x), y: lerp(p.py, p.y), m: M, r: rad, extent: 1.15, colors: (PALETTES[p.colors] || p.colors).map(parseColor),
          sigma: 0.2, time: 0, seed: 0, wobble: 0, alpha: Math.min(1, k * 1.5), simple: true, eyes: 0, blink: 1,
          line: 0, mouth: false, eyeX: 0, eyeY: 0, eyeRx: 1, eyeRy: 1, lookX: 0, lookY: 0, shine: false,
        });
      }
      for (const b of world.blobs) { b.rx = lerp(b.px, b.x); b.ry = lerp(b.py, b.y); }
      for (const b of world.blobs) {
        if (now > b.nextBlink) { b.blinkUntil = now + 130; b.nextBlink = now + rand(2500, 7000); }
        if (detail?.blob === b) continue;
        const pal = (PALETTES[b.colors] || b.colors).map(parseColor);
        const sigma = Math.max(0.15 * b.glow * world.glowScale, 0.001);
        const m = blobMatrix(b);
        const speedX = b.anchor ? 0 : b.vx / 50, speedY = b.anchor ? 0 : b.vy / 50;
        r.blob({
          x: b.rx, y: b.ry, m, r: b.r, extent: 1.08 + 2.5 * sigma + b.wobble + b.energy * 0.1,
          colors: pal, sigma, time: world.time, seed: b.seed,
          wobble: b.wobble + b.energy * 0.06, alpha: b.alpha, simple: false,
          eyes: EYES[b.eyes] || 0, blink: now < b.blinkUntil ? 0.11 : 1,
          line: Math.max(2 / b.r, 0.05), mouth: b.mouth,
          eyeX: b.eyeX, eyeY: b.eyeY, eyeRx: b.eyeRx, eyeRy: b.eyeRy, shine: b.shine,
          lookX: clamp(speedX / 10, -1, 1) * 0.05, lookY: clamp(speedY / 10, -1, 1) * 0.04,
        });
        if (b.text) {
          const t = bellyText(b);
          r.text(t.key, t.draw, b.rx, b.ry, m, 0, b.textY, b.r, b.alpha);
        }
      }
      // Labels and Zzz go on top of every blob, unsquashed, kept on screen.
      for (const b of world.blobs) {
        if (detail?.blob === b) continue;
        if (b.zzz && !reduced) {
          const zs = Math.round(Math.max(10, b.r * 0.4)), z = labelDraw("z", zs, "#d6f5c4", "rgba(0,0,0,0)");
          const t = world.time;
          for (let i = 0; i < 3; i++) {
            const ph = (t * 0.4 + i / 3) % 1, sc = 0.55 + ph * 0.45;
            I[0] = sc; I[3] = sc;
            r.text(z.key, z.draw, b.rx + b.r * (0.85 + ph * 0.4), b.ry - b.r * (0.35 + ph * 0.6), I, 0, 0, 1, Math.sin(ph * Math.PI) * 0.8 * b.alpha);
          }
          I[0] = 1; I[3] = 1;
        }
        if (!b.label) continue;
        const size = Math.round(Math.max(b.labelMin, b.r * b.labelSize));
        const l = labelDraw(b.label, size, b.labelColor, b.labelBg);
        const half = (b.label.length * size * 0.32 + size * 0.4);
        const x = clamp(b.rx, Math.min(half + 4, W / 2), Math.max(W - half - 4, W / 2));
        const baseline = Math.max(b.ry - b.r * 1.02 - 4, size * 1.2);
        r.text(l.key, l.draw, x, baseline - size * 0.3, I, 0, 0, 1, b.alpha);
      }
      r.end();
    }

    // ---- sizing ----
    // Resolution cap. Drops by steps if frames run slow (see frame()), never below 1.
    const query = new URLSearchParams(location.search);
    let maxDpr = Number(query.get("goo-dpr")) || opts.maxDpr || 2;
    world.setMaxDpr = n => { maxDpr = n; resize(); };
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const rect = canvas.getBoundingClientRect();
      const w = rect.width || innerWidth, h = rect.height || innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      world.width = w; world.height = h;
      r.resize(w, h, dpr);
      if (world.onResize) world.onResize(w, h);
      for (const b of world.blobs) {
        if (b.anchor || b.fixed) continue;
        b.x = clamp(b.x, b.r, Math.max(b.r, w - b.r));
        b.y = clamp(b.y, b.r, Math.max(b.r, h - b.r));
      }
      blend = 1;
      render(performance.now());
    }
    world.resize = resize;
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(canvas); else addEventListener("resize", resize);

    // ---- loop; it only runs while the page is visible (and focused, unless pauseOnBlur is false) ----
    const pauseOnBlur = opts.pauseOnBlur !== false;
    let raf = 0, last = 0, acc = 0, slowFrames = 0, frames = 0;
    // Count the window as focused until a blur event says otherwise: document.hasFocus() is often
    // false on a fresh load (opened from another app or a link, or in Safari), and no focus event
    // follows until the first click, so checking it left the blobs frozen until then.
    let blurred = false;
    const shouldRun = () => !document.hidden && !(pauseOnBlur && blurred);
    // ---- ?goo-debug: frame rate, time spent in JS, and what's drawing ----
    let dbg = null;
    if (opts.debug || query.has("goo-debug")) {
      dbg = { el: document.createElement("pre"), n: 0, js: 0, t0: performance.now() };
      dbg.el.style.cssText = "position:fixed;left:8px;top:calc(8px + env(safe-area-inset-top));z-index:99;margin:0;" +
        "padding:6px 8px;font:12px/1.35 ui-monospace,monospace;color:#eaffd9;background:rgba(0,0,0,.7);" +
        "border-radius:6px;pointer-events:none;white-space:pre";
      document.body.appendChild(dbg.el);
      if (query.has("goo-glow")) world.glowScale = Number(query.get("goo-glow"));
    }
    world.debugInfo = () => {
      let gpu = "";
      try {
        const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
        const ext = gl && gl.getExtension("WEBGL_debug_renderer_info");
        gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "";
      } catch (_) {}
      return { renderer: r.kind, gpu, dpr: r.dpr, px: `${canvas.width}x${canvas.height}`, maxDpr, glow: world.glowScale };
    };
    function frame(now) {
      raf = 0;
      const jsStart = performance.now();
      if (!shouldRun()) { world.paused = true; return; }
      // Book the next frame first: onFrame and taps call wake(), which must see the loop running
      // (otherwise every hop started another loop, and they piled up).
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      // Struggling (well under 40 fps for a couple of seconds)? Draw fewer pixels.
      if (++frames > 30) {
        slowFrames = dt > 0.025 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
        if (slowFrames > 90 && maxDpr > 1 && (window.devicePixelRatio || 1) > 1) {
          maxDpr = Math.max(1, Math.min(maxDpr, window.devicePixelRatio) - 0.5);
          slowFrames = 0; frames = 0;
          resize();
        }
      }
      if (world.onFrame) world.onFrame(dt, now);
      acc += dt;
      while (acc >= STEP) { step(STEP); acc -= STEP; }
      world.time += dt;
      blend = acc / STEP;
      render(now);
      if (dbg) {
        dbg.n++; dbg.js += performance.now() - jsStart;
        const span = now - dbg.t0;
        if (span > 500) {
          const i = world.debugInfo();
          dbg.el.textContent = `${(dbg.n * 1000 / span).toFixed(0)} fps  js ${(dbg.js / dbg.n).toFixed(1)} ms\n` +
            `${i.renderer} ${i.px} @${i.dpr}x glow ${i.glow}\n${i.gpu}`;
          dbg.n = 0; dbg.js = 0; dbg.t0 = now;
        }
      }
    }
    function wake() {
      if (raf || !shouldRun()) { if (!raf) { blend = 1; render(performance.now()); } return; }
      world.paused = false;
      last = performance.now();
      frames = 0; slowFrames = 0;
      raf = requestAnimationFrame(frame);
    }
    function sleep() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      world.paused = true;
    }
    const onVis = () => (shouldRun() ? wake() : sleep());
    const onFocus = () => { blurred = false; onVis(); };
    const onBlur = () => { cancelDrag(); blurred = true; onVis(); };
    document.addEventListener("visibilitychange", onVis);
    addEventListener("focus", onFocus);
    addEventListener("blur", onBlur);
    addEventListener("pageshow", onVis);
    addEventListener("pagehide", sleep);
    world.wake = wake;

    // A stationary grab becomes a reading gesture. Keep the original body in
    // physics, pinned under the HTML surface until it shrinks back.
    let detail = null;
    function dismiss(immediate = false) {
      if (!detail) return;
      const current = detail;
      const finish = () => {
        if (detail !== current) return;
        detail = null;
        removeEventListener("resize", current.onResize);
        current.dialog.close();
        current.dialog.remove();
      };
      if (immediate || reduced || !current.motion) return finish();
      if (current.closing) return;
      current.closing = true;
      current.motion.onfinish = finish;
      current.motion.playbackRate = -1.6;
      current.motion.play();
    }

    async function describe(b) {
      const dialog = document.createElement("dialog");
      const [hi, mid, lo, glow] = PALETTES[b.colors] || b.colors;
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(1, Math.min(Math.max(248, b.r * 2.5), innerWidth - 24, innerHeight - 24));
      const x = rect.left + b.x, y = rect.top + b.y;
      const left = clamp(x - size / 2, 12, innerWidth - size - 12);
      const top = clamp(y - size / 2, 12, innerHeight - size - 12);
      dialog.setAttribute("aria-label", b.label || "Description");
      dialog.style.cssText = `position:fixed;inset:${top}px auto auto ${left}px;margin:0;
        box-sizing:border-box;width:${size}px;height:${size}px;padding:0;border:0;border-radius:17%;
        background:radial-gradient(ellipse at 28% 9%,${hi},${mid} 57%,${lo} 115%);
        box-shadow:inset 0 3px 5px #ffffff66,0 8px 42px ${glow};color:${INK};
        font:16px/1.45 ${font};overflow:hidden;
        -webkit-user-select:none;user-select:none;-webkit-touch-callout:none`;
      const close = document.createElement("button");
      close.type = "button";
      close.textContent = "×";
      close.setAttribute("aria-label", "Close");
      close.style.cssText = "position:absolute;right:9%;top:6%;border:none;border-radius:50%;background:#ffffff57;color:inherit;font:22px/32px system-ui;width:32px;padding:0;cursor:pointer";
      const body = document.createElement("div");
      body.style.cssText = "position:absolute;inset:23% 11% 13%;overflow:auto;overflow-wrap:anywhere;overscroll-behavior:contain";
      body.setAttribute("aria-live", "polite");
      body.textContent = "Loading…";
      dialog.append(close, body);
      close.onclick = () => dismiss();
      dialog.oncancel = e => { e.preventDefault(); dismiss(); };
      dialog.onpointerdown = e => {
        const box = dialog.getBoundingClientRect();
        if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dismiss();
      };
      document.body.append(dialog);
      const onResize = () => dismiss(true);
      addEventListener("resize", onResize);
      detail = { blob: b, dialog, onResize };
      dialog.onclose = () => { if (detail?.dialog === dialog) dismiss(true); };
      dialog.showModal();
      if (!reduced) {
        // Let a faint glint travel across the surface as it settles.
        const glint = document.createElement("div");
        glint.style.cssText = "position:absolute;inset:0;pointer-events:none;background:linear-gradient(115deg,transparent 35%,#ffffff24 49%,transparent 62%);opacity:0";
        dialog.prepend(glint);
        glint.animate([
          { transform: "translateX(-75%)", opacity: 0 },
          { opacity: 1, offset: .38 },
          { transform: "translateX(75%)", opacity: 0 }
        ], 780);
        detail.motion = dialog.animate([
          { transform: `translate(${x-left-size/2}px,${y-top-size/2}px) scale(${2*b.r/size})`, borderRadius: "50%" },
          { transform: "scale(1.018,.988)", borderRadius: "18% 16% 18% 16%", offset: .76 },
          { transform: "scale(1)", borderRadius: "17%" }
        ], { duration: 370, easing: "cubic-bezier(.3,0,.25,1)" });
        body.animate([{opacity:0},{opacity:0,offset:.48},{opacity:1}], 340);
      }
      try {
        const html = await b.description(b);
        if (detail?.dialog !== dialog) return;
        if (!html) return dismiss();
        body.innerHTML = html; // Application-supplied trusted HTML only.
      } catch {
        body.textContent = "Couldn’t load the description.";
      }
    }

    function cancelDrag() {
      clearTimeout(drag?.timer);
      drag = null;
    }

    // ---- poking: tap a blob, drag to fling ----
    function armHold(d) {
      clearTimeout(d.timer);
      d.holdX = d.x;
      d.holdY = d.y;
      d.timer = setTimeout(() => {
        cancelDrag();
        describe(d.blob);
      }, 240);
    }
    const onDown = e => {
      if (drag || detail) return;
      const b = world.blobAt(e.clientX - canvas.getBoundingClientRect().left, e.clientY - canvas.getBoundingClientRect().top);
      if (!b) return;
      e.preventDefault();
      canvas.setPointerCapture?.(e.pointerId);
      const rect = canvas.getBoundingClientRect();
      drag = { id: e.pointerId, blob: b, x: e.clientX - rect.left, y: e.clientY - rect.top, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false };
      if (typeof b.description === "function" && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (!reduced) b.poke(.55);
        drag.touchHold = e.pointerType === "touch";
        armHold(drag);
      }
      wake();
    };
    const onMove = e => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      if (drag) {
        if (drag.id !== e.pointerId) return;
        drag.x = x; drag.y = y;
        if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) {
          drag.moved = true;
          if (!drag.touchHold) clearTimeout(drag.timer);
        }
        // Finger drift shouldn't permanently disarm a hold. After a larger
        // move, wait for the finger to settle again before opening.
        if (drag.touchHold && Math.hypot(x - drag.holdX, y - drag.holdY) > 16) {
          if ((!drag.blob.draggable || drag.blob.fixed) && world.blobAt(x, y) !== drag.blob) {
            clearTimeout(drag.timer);
            drag.touchHold = false;
          } else {
            armHold(drag);
          }
        }
      }
      const b = drag ? drag.blob : world.blobAt(x, y);
      canvas.style.cursor = !b ? "" : b.href && !drag ? "pointer" : b.draggable && !b.fixed ? "grab" : "pointer";
    };
    const onUp = e => {
      if (drag?.id !== e.pointerId) return;
      const d = drag;
      cancelDrag();
      if (d.moved || performance.now() - d.t0 > 400) return;
      tap(d.blob, e);
    };
    function tap(b, e) {
      if (b.onTap && b.onTap(e, b) === false) return;
      if (b.href) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) open(b.href, "_blank", "noopener");
        else location.href = b.href;
        return;
      }
      if (!b.onTap && !reduced && !b.fixed) b.hop(rand(-150, 150), -rand(450, 650), 6);
    }
    const onCancel = e => { if (drag?.id === e.pointerId) cancelDrag(); };
    const onAux = e => e.preventDefault();
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("lostpointercapture", onCancel);
    canvas.addEventListener("auxclick", onAux);

    world.destroy = () => {
      sleep();
      cancelDrag();
      dismiss(true);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("lostpointercapture", onCancel);
      canvas.removeEventListener("auxclick", onAux);

      ro?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      removeEventListener("focus", onFocus); removeEventListener("blur", onBlur);
      removeEventListener("pageshow", onVis); removeEventListener("pagehide", sleep);
    };

    canvas.goo = world;
    resize();
    wake();
    return world;
  }

  root.Goo = { create, palettes: PALETTES, rand, clamp, version: "1.0.0" };
})(typeof window !== "undefined" ? window : this);
