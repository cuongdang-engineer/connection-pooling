window.Kit = (() => {
  const stage = document.getElementById("stage");
  const tl = gsap.timeline({ paused: true, defaults: { duration: 0.5, ease: "power2.inOut" } });

  const STATES = {
    connecting: { label: "handshake", bg: "#38bdf8" },
    idle: { label: "idle", bg: "#22c55e" },
    busy: { label: "in use", bg: "#f59e0b" },
    blocked: { label: "blocked", bg: "#ef4444" },
    leaked: { label: "leaked", bg: "#ef4444" },
    stale: { label: "stale", bg: "#ef4444" },
    evicted: { label: "evicted", bg: "#64748b", fg: "#e2e8f0" },
    empty: { label: "not opened", bg: "#334155", fg: "#94a3b8" },
  };

  function mk(cls, x, y, w, h, html = "") {
    const el = document.createElement("div");
    el.className = `abs ${cls}`;
    if (x != null) el.style.left = `${x}px`;
    if (y != null) el.style.top = `${y}px`;
    if (w != null) el.style.width = `${w}px`;
    if (h != null) el.style.height = `${h}px`;
    el.innerHTML = html;
    stage.appendChild(el);
    return el;
  }

  function mover(cls, cx, cy, w, h, html = "", color) {
    const el = mk(cls, 0, 0, w, h, html);
    el._w = w;
    el._h = h;
    if (color) el.style.background = color;
    gsap.set(el, { x: cx - w / 2, y: cy - h / 2, autoAlpha: 0 });
    return el;
  }

  function moveTo(el, cx, cy, pos, duration = 0.6, ease) {
    const vars = { x: cx - el._w / 2, y: cy - el._h / 2, duration };
    if (ease) vars.ease = ease;
    tl.to(el, vars, pos);
  }

  function show(el, pos, duration = 0.25) {
    tl.to(el, { autoAlpha: 1, duration }, pos);
  }

  function hide(el, pos, duration = 0.25) {
    tl.to(el, { autoAlpha: 0, duration }, pos);
  }

  function header(title, subtitle) {
    mk("title", 24, 16, null, null, title);
    mk("subtitle", 24, 44, null, null, subtitle);
  }

  function legend(keys) {
    const html = keys
      .map((key) => `<span><i style="background:${STATES[key].bg}"></i>${STATES[key].label}</span>`)
      .join("");
    const el = mk("legend", null, 22, null, null, html);
    el.style.right = "24px";
  }

  function slot(x, y, w, h, name, initial) {
    const el = mk("slot", x, y, w, h, `<span class="name">${name}</span>`);
    const pills = {};
    for (const [key, state] of Object.entries(STATES)) {
      const pill = document.createElement("span");
      pill.className = "state";
      pill.textContent = state.label;
      pill.style.background = state.bg;
      if (state.fg) pill.style.color = state.fg;
      el.appendChild(pill);
      pills[key] = pill;
    }
    if (initial) {
      gsap.set(pills[initial], { autoAlpha: 1 });
      el.style.borderColor = STATES[initial].bg;
    }
    return { el, pills, x, y, w, h, cx: x + w / 2, cy: y + h / 2, right: x + w };
  }

  function setState(s, key, pos) {
    const others = Object.entries(s.pills).filter(([k]) => k !== key).map(([, p]) => p);
    tl.to(others, { autoAlpha: 0, duration: 0.15 }, pos);
    tl.to(s.pills[key], { autoAlpha: 1, duration: 0.15 }, pos);
    tl.to(s.el, { borderColor: STATES[key].bg, duration: 0.2 }, pos);
  }

  function trip(x1, y, x2, pos, { color = "#f59e0b", duration = 0.35, count = 1, size = 12, back = true } = {}) {
    const dot = mover("dot", x1, y, size, size, "", color);
    tl.set(dot, { autoAlpha: 1 }, pos);
    let t = pos;
    for (let i = 0; i < count; i++) {
      moveTo(dot, x2, y, t, duration, "power1.inOut");
      t += duration;
      if (back) {
        moveTo(dot, x1, y, t, duration, "power1.inOut");
        t += duration;
      }
    }
    tl.set(dot, { autoAlpha: 0 }, t);
    return t;
  }

  function wire(x1, y, x2, color) {
    const el = mk("wire", x1, y - 1, x2 - x1, 2);
    if (color) el.style.background = color;
    gsap.set(el, { scaleX: 0 });
    return el;
  }

  let currentCaption = null;
  function caption(html, pos) {
    const el = mk("caption", null, null, null, null, html);
    if (currentCaption) tl.to(currentCaption, { autoAlpha: 0, duration: 0.2 }, pos);
    tl.to(el, { autoAlpha: 1, duration: 0.3 }, pos);
    currentCaption = el;
    return el;
  }

  function tag(html, x, y, bg, fg = "#0f172a") {
    const el = mk("tag", x, y, null, null, html);
    el.style.background = bg;
    el.style.color = fg;
    return el;
  }

  function timer(cx, cy, w = 54) {
    const el = mk("timer", cx - w / 2, cy, w, 5, "<div></div>");
    gsap.set(el, { autoAlpha: 0 });
    return { el, bar: el.firstChild };
  }

  function finish(hold = 1.4) {
    const curtain = mk("", 0, 0, 800, 450);
    curtain.style.background = "var(--bg)";
    curtain.style.zIndex = 99;
    tl.fromTo(curtain, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.4 }, 0);
    tl.to(curtain, { autoAlpha: 1, duration: 0.4 }, tl.duration() + hold);
    window.tl = tl;
    window.DURATION = tl.duration();
    if (!location.search.includes("export")) tl.repeat(-1).play();
  }

  return { tl, mk, mover, moveTo, show, hide, header, legend, slot, setState, trip, wire, caption, tag, timer, finish };
})();
