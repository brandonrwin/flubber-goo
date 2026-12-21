// Pull down to refresh, shared by flubber.lol's sites. The source is flubber-goo/pull.js; the
// apps that can't use that submodule (images, lcd) hold copies made by flubber-goo/sync-pull.sh.
// Here: the management page (/_/pull.js) and the public gallery pages (lib/gallery.js inlines
// this file into their one script). A flubber shows at the top while you pull. Let go early and it slips back up; pull far enough
// and it comes loose at once, falls, bounces once on the bottom of the screen, then bounces down
// and off it, and the refresh runs when you let go. Trackpads work too: scroll up past the top.
//
//   pullToRefresh(refresh, { enabled, scroller })
//     refresh  called once a pull counts
//     enabled  () => boolean; false while something covers the page (a viewer, a dialog)
//     scroller () => the element that scrolls, when it isn't the page (default: the page)
//
// No dependencies; with prefers-reduced-motion there is no flubber, only the refresh.
function pullToRefresh(refresh, opts = {}) {
  const enabled = opts.enabled || (() => true);
  const scroller = opts.scroller || (() => document.scrollingElement || document.documentElement);
  const top = () => scroller().scrollTop <= 0;
  const zoomed = () => window.visualViewport && window.visualViewport.scale > 1.01;
  let busy = false;

  const SVG = '<svg viewBox="0 0 200 200" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="pull-goo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b8ff7a"/><stop offset=".55" stop-color="#8cff3a"/><stop offset="1" stop-color="#4fbf16"/></linearGradient></defs><path fill="url(#pull-goo)" d="M100 30 C145 30 175 70 178 115 C181 160 150 182 100 182 C50 182 19 160 22 115 C25 70 55 30 100 30 Z"/><ellipse cx="68" cy="66" rx="20" ry="11" fill="#fff" opacity=".45" transform="rotate(-25 68 66)"/><g class="eyes" style="transform-box:fill-box;transform-origin:center"><ellipse cx="78" cy="108" rx="11" ry="15" fill="#0f1a0c"/><ellipse cx="122" cy="108" rx="11" ry="15" fill="#0f1a0c"/></g></svg>';

  // The pull opens a gap at the top: the page slides down and uncovers a flubber sitting behind
  // it, so it is revealed, not dragged in. Once the gap is big enough for it to fit out
  // (the gap reaches its bottom edge), it comes loose at once: it falls, bounces once on the bottom of the screen, then
  // bounces down and off it. Let go early and the page closes the gap over it.
  const SIZE = 64, G = 2600;                // px/s²
  const GAP = 90;   // where a pull refreshes (nothing documents Safari's; this is about where it feels right)   // the gap that frees it; gap
  // The pull has tension, like Safari's: the gap opens as 1 - 1/(x*K/LIMIT + 1) of LIMIT, so it
  // follows the finger at first and gets harder to pull the further you go (never past LIMIT).
  // The flubber doesn't change it; it only picks the distance at which it falls out.
  const DROP = 7;   // he sits this much lower than the gap (looks like he falls sooner); the logic ignores it
  const LIMIT = 300, K = 1.45;
  const rubber = (x) => (1 - 1 / (x * K / LIMIT + 1)) * LIMIT;
  const NEED = LIMIT / K * (1 / (1 - GAP / LIMIT) - 1);   // px pulled that opens the gap to GAP
  const body = () => document.body;
  let blob = null, closing = 0;
  const shift = (gap, ms) => {
    const b = body();
    b.style.transition = ms ? 'transform ' + ms + 'ms cubic-bezier(.2,.8,.3,1)' : 'none';
    b.style.transform = gap ? 'translateY(' + gap + 'px)' : '';
  };
  const paint = (b, sx, sy, shake = 0) => {
    b.el.style.transform = 'translate(' + b.x + 'px,' + (b.bottom - SIZE) + 'px) rotate(' + (b.tilt + shake) + 'deg) scale(' + sx + ',' + sy + ')';
  };
  const spawn = () => {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    // Behind the page (z-index -1) until it is loose; the page's own background is the canvas's.
    el.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;will-change:transform;' +
      'width:' + SIZE + 'px;height:' + SIZE + 'px;transform-origin:50% 100%;filter:drop-shadow(0 0 8px rgba(140,255,58,.4))';
    el.innerHTML = SVG;
    // Not position:fixed: Safari cuts fixed layers off where its toolbar starts, which is where the
    // flubber used to vanish. This layer scrolls with the page (it's only used at the very top)
    // and is as tall as the whole screen, plus a bit.
    const wrap = document.createElement('div');
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.cssText = 'position:absolute;top:0;left:0;right:0;height:calc(100vh + 64px);height:calc(100lvh + 64px);overflow:hidden;z-index:-1;pointer-events:none';
    wrap.appendChild(el);
    document.documentElement.appendChild(wrap);
    const x = 8 + Math.random() * Math.max(0, innerWidth - SIZE - 16);
    blob = { el, wrap, x, tilt: Math.random() * 16 - 8,
      bottom: GAP + DROP, vy: 0, age: 0, mode: 'held', hits: 0, squash: 0, last: 0, raf: 0 };
    paint(blob, 1, 1);
  };
  const step = (b, now) => {
    const dt = Math.min(0.034, b.last ? (now - b.last) / 1000 : 0.016);
    b.last = now;
    b.age += dt;
    const H = b.wrap.offsetHeight || innerHeight;
    b.vy += G * dt;
    b.bottom += b.vy * dt;
    if (!b.through && b.bottom >= H && b.vy > 0) {
      b.hits++; b.squash = 1;
      if (b.hits === 1) { const eyes = b.el.querySelector('.eyes'); if (eyes) { eyes.style.transition = 'transform .12s'; eyes.style.transform = 'scaleY(1)'; } }
      if (b.hits === 1) { b.bottom = H; b.vy = -Math.max(b.vy, 900) * 0.62; }
      else { b.vy = 700; b.through = true; }   // the second landing bounces it down, through the floor
    }
    b.squash = Math.max(0, b.squash - dt / 0.2);
    const stretch = Math.min(0.28, Math.abs(b.vy) / 6500);
    // A giggle: its width wobbles quickly (it stays put, it doesn't shake), dying away as it falls.
    const g = Math.exp(-b.age * 1.6), w = Math.sin(b.age * 38) * 0.15 * g;
    paint(b, 1 / (1 + stretch) * (1 + 0.32 * b.squash) * (1 + w), (1 + stretch) * (1 - 0.38 * b.squash) * (1 - w) * (1 + (b.pre || 0) * Math.exp(-b.age * 7)));
    if (b.bottom - SIZE > H) { b.wrap.remove(); busy = false; if (blob === b) blob = null; return; }
    b.raf = requestAnimationFrame((t) => step(b, t));
  };

  // The pull's length so far, d px: open the gap; true once the flubber has come loose.
  const follow = (d) => {
    const gap = Math.max(0, rubber(d));
    shift(gap, 0);
  };
  const pulled = (d) => {
    if (d <= 4) return false;
    clearTimeout(closing);
    if (!blob) spawn();
    follow(d);
    if (blob.mode === 'free') return true;
    // From the blink on, it stretches up as the gap opens, like it's about to jump.
    const p = Math.max(0, Math.min(1, (rubber(d) - (GAP - 23)) / 23));   // from the blink on
    blob.pre = 0.24 * p;
    paint(blob, 1 - 0.12 * p, 1 + blob.pre);
    if (!blob.blinked && rubber(d) >= GAP - 23) {       // a blink, just before it drops
      blob.blinked = true;
      const eyes = blob.el.querySelector('.eyes');
      if (eyes && eyes.animate) eyes.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.08)', offset: .45 }, { transform: 'scaleY(1)' }], { duration: 180 });
    }
    if (d < NEED) return false;
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) { blob.wrap.remove(); blob = null; return true; }
    blob.mode = 'free'; blob.vy = 0; busy = true;
    blob.wrap.style.zIndex = '2147483647';
    const eyes = blob.el.querySelector('.eyes');   // eyes shut while he falls, open at the bounce
    if (eyes) eyes.style.transform = 'scaleY(.22)';
    blob.last = 0; blob.raf = requestAnimationFrame((t) => step(blob, t));
    return true;
  };
  // Let go (or the push ended): the page closes the gap; a flubber still in it goes with it.
  const settle = () => {
    if (!body().style.transform) return;
    shift(0, 280);
    const b = blob;
    closing = setTimeout(() => { body().style.transition = ''; if (b && b.mode === 'held') { b.wrap.remove(); if (blob === b) blob = null; } }, 300);
  };
  const trigger = () => { Promise.resolve().then(refresh).catch(() => {}); };

  let y0 = null, x0 = 0, dy = 0, loose = false;
  addEventListener('touchstart', (e) => {
    y0 = null;
    if (e.touches.length !== 1 || busy || !top() || zoomed() || !enabled()) return;
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = 0; loose = false;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    if (!loose && (e.touches.length !== 1 || !top())) { y0 = null; settle(); return; }
    const t = e.touches[0];
    dy = t.clientY - y0;
    if (!loose && Math.abs(t.clientX - x0) > Math.abs(dy)) { y0 = null; settle(); return; }   // a sideways swipe
    if (dy > 0 && e.cancelable) e.preventDefault();   // the page doesn't also bounce on its own
    if (loose) follow(dy); else if (pulled(dy)) loose = true;
  }, { passive: false });
  addEventListener('touchend', () => {
    const go = y0 !== null && loose;
    y0 = null;
    settle();
    if (go) trigger();
  }, { passive: true });
  addEventListener('touchcancel', () => { y0 = null; settle(); }, { passive: true });

  // Trackpad / wheel: scrolling up past the top. There's no "release", so it refreshes when the
  // flubber comes loose, once per gesture.
  let pushed = 0, wheelTimer = 0, spent = false;
  addEventListener('wheel', (e) => {
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { pushed = 0; spent = false; settle(); }, 350);
    if (spent || e.ctrlKey || busy || e.deltaY >= 0 || !top() || !enabled()) { if (e.deltaY >= 0) { pushed = 0; settle(); } return; }
    pushed -= e.deltaY;
    if (pulled(pushed * NEED / 200)) { spent = true; pushed = 0; trigger(); }
  }, { passive: true });
}
