/*! goo-panel.js • Liquid button disclosure for flubber.lol • MIT */
(function () {
  let serial = 0;
  function install() {
    if (document.getElementById("goo-panel-filter")) return;
    const style = document.createElement("style");
    style.textContent = `
    .goo-panel {
      --bw: 6.5rem; --bh: 2.1rem; --ph: 12rem; --gap: 12px;
      --pw: min(17rem, calc(100vw - 2rem));
      position: relative;
    }
    .goo-panel .goo {
      position: absolute; top: 0; right: 0; pointer-events: none;
      width: var(--pw); height: calc(var(--bh) + var(--gap) + var(--ph) + 24px);
      filter: url(#goo-panel-filter) drop-shadow(0 0 12px rgba(140,255,58,.12));
      transition: opacity .12s;
    }
    .goo-panel .goo i { position: absolute; display: block; background: var(--goo-fill, #6fcf33); }
    .goo-panel .g-pill {
      top: 0; right: 0; width: var(--bw); height: var(--bh); border-radius: 999px;
      transition: width .3s cubic-bezier(.3,1.5,.5,1);
    }
    .goo-panel .g-panel {
      top: 0; right: calc(var(--bw) / 2 - var(--bh) / 2);
      width: var(--bh); height: var(--bh); border-radius: 50%;
      transition: top .28s ease-in, right .3s ease-in, width .26s ease-in, height .22s ease-in, border-radius .3s;
    }
    .goo-panel .g-neck {
      width: 22px; height: 22px; border-radius: 50%;
      top: calc(var(--bh) / 2 - 11px); right: calc(var(--bw) / 2 - 11px);
      transition: top .25s ease-in;
    }
    .goo-panel .g-drip {
      width: 18px; height: 18px; border-radius: 50%;
      top: calc(var(--bh) / 2 - 9px); right: calc(var(--bw) / 2 - 9px);
      transition: top .25s ease-in, right .25s ease-in;
    }
    .goo-panel.open .g-panel {
      top: calc(var(--bh) + var(--gap)); right: 0;
      width: var(--pw); height: var(--ph); border-radius: 22px;
      transition: top .35s cubic-bezier(.3,1.6,.5,1), right .45s cubic-bezier(.3,1.4,.5,1),
        width .55s cubic-bezier(.3,1.35,.45,1) .05s, height .65s cubic-bezier(.3,1.5,.45,1) .08s, border-radius .4s;
    }
    .goo-panel.open .g-neck { top: calc(var(--bh) - 4px); transition: top .4s cubic-bezier(.3,1.8,.5,1); }
    .goo-panel.open .g-drip {
      top: calc(var(--bh) + var(--gap) + var(--ph) - 10px); right: calc(var(--pw) * .72);
      transition: top .8s cubic-bezier(.3,1.5,.45,1) .12s, right .6s cubic-bezier(.3,1.3,.5,1) .12s;
    }
    .goo-panel > button {
      border: 0; cursor: pointer; position: relative; display: block; margin-left: auto;
      color: var(--goo-ink, #0f1a0c); background: transparent; border-radius: 999px; padding: .45rem .9rem;
    }
    .goo-panel > .goo-content {
      position: absolute; right: 0; top: calc(var(--bh) + var(--gap));
      box-sizing: border-box; width: var(--pw); padding: .85rem 1rem 1rem; color: var(--goo-ink, #0f1a0c); line-height: 1.3;
      opacity: 0; visibility: hidden; transform: translateY(-6px);
      transition: opacity .12s, transform .12s, visibility 0s .12s;
    }
    .goo-panel.open > .goo-content {
      opacity: 1; visibility: visible; transform: none;
      transition: opacity .25s .28s, transform .35s cubic-bezier(.3,1.6,.5,1) .28s, visibility 0s;
    }
    @media (prefers-reduced-motion: reduce) {
      .goo-panel *, .goo-panel .goo i { transition-duration: 0s !important; transition-delay: 0s !important; }
    }
    `;
    document.head.append(style);
    document.body.insertAdjacentHTML("beforeend", `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
      <filter id="goo-panel-filter" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="blur" />
        <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" />
      </filter>
    </svg>
    `);
  }

  window.GooPanel = function (root, { manual = false } = {}) {
    install();
    const button = root.querySelector(":scope > button");
    const panel = button.nextElementSibling;
    root.classList.add("goo-panel");
    panel.classList.add("goo-content");
    panel.id ||= "goo-content-" + ++serial;
    button.setAttribute("aria-controls", panel.id);
    root.insertAdjacentHTML("afterbegin", ' <div class="goo" aria-hidden="true"><i class="g-panel"></i><i class="g-neck"></i><i class="g-drip"></i><i class="g-pill"></i></div>');
    const layer = root.firstElementChild;
    function measure() {
      root.style.setProperty("--bw", `${button.offsetWidth}px`);
      root.style.setProperty("--bh", `${button.offsetHeight}px`);
      root.style.setProperty("--ph", `${panel.offsetHeight}px`);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(button);
    observer.observe(panel);
    const isOpen = () => root.classList.contains("open");
    function setOpen(open) {
      measure();
      root.classList.toggle("open", open);
      panel.inert = !open;
      button.setAttribute("aria-expanded", String(open));
    }
    setOpen(isOpen());
    const events = new AbortController();
    const options = { signal: events.signal };
    if (!manual) {
      button.addEventListener("click", () => setOpen(!isOpen()), options);
      document.addEventListener("pointerdown", e => {
        if (isOpen() && !root.contains(e.target)) setOpen(false);
      }, options);
      document.addEventListener("keydown", e => {
        if (isOpen() && e.key === "Escape") { setOpen(false); button.focus(); }
      }, options);
    }
    return { setOpen, isOpen, destroy() {
      events.abort();
      observer.disconnect();
      layer.remove();
      root.classList.remove("goo-panel", "open");
      panel.classList.remove("goo-content");
      panel.inert = false;
      button.removeAttribute("aria-expanded");
      button.removeAttribute("aria-controls");
    } };
  };
})();
