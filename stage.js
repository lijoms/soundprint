/* =========================================================
   LACQUER — stage.js
   ---------------------------------------------------------
   The index page (the first screen):
   1. Live clock in the header
   2. Depth carousel: record sleeves drifting through 3D space
      (an isometric camera, spring physics, auto-advance and
      scroll-driven motion)
   3. Dot cursor
   4. Bottom pill navigation (active section)

   Loads after script.js, so it can use its helpers
   (state, startConnection, applyMood, moodLibrary...).
   ========================================================= */

(() => {
  const qs = (s, r = document) => r.querySelector(s);
  const qsa = (s, r = document) => [...r.querySelectorAll(s)];
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;


  /* -------------------------------------------------------
     1. CLOCK — local time in Madrid, updated every 15s
     ------------------------------------------------------- */
  const clock = qs("#ixTime");
  if (clock) {
    const fmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
    const tick = () => { clock.textContent = fmt.format(new Date()); };
    tick();
    setInterval(tick, 15000);
  }


  /* -------------------------------------------------------
     2. DEPTH CAROUSEL
     ------------------------------------------------------- */
  // Well-known records for the stack. The sleeves are Lacquer's own
  // typographic designs (title, artist, year), not the real cover art.
  // Colours: c = sleeve, k = ink, l = record label. t = layout (1–4).
  const ITEMS = [
    { title: "Rumours",                 artist: "Fleetwood Mac",    year: 1977, c: "#d9b77e", k: "#2a1f10", l: "#8f3027", t: 1 },
    { title: "Back to Black",           artist: "Amy Winehouse",    year: 2006, c: "#211a14", k: "#e8d9c0", l: "#c9a24a", t: 2 },
    { title: "Purple Rain",             artist: "Prince",           year: 1984, c: "#5b3a6b", k: "#f1e3ff", l: "#e7c6f2", t: 3 },
    { title: "Blue",                    artist: "Joni Mitchell",    year: 1971, c: "#4f6378", k: "#eef0ee", l: "#b9c8d6", t: 4 },
    { title: "Motomami",                artist: "Rosalía",          year: 2022, c: "#e04a2f", k: "#fff1e6", l: "#211a14", t: 1 },
    { title: "Kind of Blue",            artist: "Miles Davis",      year: 1959, c: "#e8d9c0", k: "#211a14", l: "#4f6378", t: 2 },
    { title: "Thriller",                artist: "Michael Jackson",  year: 1982, c: "#efe9dc", k: "#7c1f2c", l: "#7c1f2c", t: 3 },
    { title: "Random Access Memories",  artist: "Daft Punk",        year: 2013, c: "#141210", k: "#d4b26a", l: "#d4b26a", t: 4 },
    { title: "Abbey Road",              artist: "The Beatles",      year: 1969, c: "#94a585", k: "#1d2418", l: "#f3efe2", t: 1 },
    { title: "Un Verano Sin Ti",        artist: "Bad Bunny",        year: 2022, c: "#f1d27a", k: "#2a1f10", l: "#d9642c", t: 2 },
    { title: "Nevermind",               artist: "Nirvana",          year: 1991, c: "#34495e", k: "#e9f0f2", l: "#d5a29c", t: 3 },
    { title: "The Miseducation of Lauryn Hill", artist: "Lauryn Hill", year: 1998, c: "#8a5a3c", k: "#f6ead8", l: "#e8d9c0", t: 4 },
    { title: "OK Computer",             artist: "Radiohead",        year: 1997, c: "#d5d9d6", k: "#1f2a34", l: "#8f3027", t: 1 },
    { title: "1989",                    artist: "Taylor Swift",     year: 2014, c: "#d8aaa4", k: "#3b1218", l: "#f6dcd5", t: 2 }
  ];

  const CFG = {
    perspective: 1900,
    cameraRotation: -45,   // deg around Y
    cameraTilt: -25,       // deg around X
    spacing: 128,          // px between sleeves along the depth axis
    scaleMin: .6,
    scaleMax: 1.4,
    opacity: .94,
    springStiffness: 100,
    springDamping: 30,
    autoAdvanceDelay: 5000,
    stepDuration: 300,
    scrollSensitivity: .55
  };

  const carousel = qs("#ixCarousel");
  const scene = qs("#ixScene");
  const info = qs("#ixInfo");
  if (!carousel || !scene) return;

  const esc = t => String(t).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  function itemTitle(it) { return it.title; }
  function itemSub(it)   { return `${it.artist} · ${it.year}`; }

  scene.innerHTML = ITEMS.map((it, i) => {
    const words = it.title.length > 16 ? 16 : Math.max(5, it.title.length);
    return `<button class="ix-card ix-card--lp ix-lp--t${it.t}" data-i="${i}"
        style="--c:${it.c};--k:${it.k};--l:${it.l};--len:${words}"
        aria-label="${esc(it.title)} by ${esc(it.artist)}, ${it.year}">
      <span class="ix-card__disc" aria-hidden="true"><i></i></span>
      <span class="ix-card__lift">
        <span class="ix-lp__art" aria-hidden="true"></span>
        <span class="ix-lp__top mono"><span>${esc(it.artist)}</span><span>LP · ${it.year}</span></span>
        <span class="ix-lp__title">${esc(it.title)}</span>
        <span class="ix-lp__bottom mono"><span>Stereo</span><span>33⅓</span></span>
      </span>
    </button>`;
  }).join("");

  const cards = qsa(".ix-card", scene);
  const layers = cards.length;
  const total = layers * CFG.spacing;
  const half = total / 2;
  const scaleRange = CFG.scaleMax - CFG.scaleMin;

  // Card size follows the viewport (400px on desktop, like the reference)
  function sizeCards() {
    const s = Math.round(Math.max(190, Math.min(400, window.innerWidth * .56, window.innerHeight * .44)));
    carousel.style.setProperty("--ix-card", `${s}px`);
    carousel.style.perspective = `${CFG.perspective}px`;
  }
  sizeCards();
  window.addEventListener("resize", sizeCards);

  // Physics state
  let target = 0, pos = 0, vel = 0;        // depth travel
  let wobble = 0, wobbleVel = 0;           // camera tilt nudged by speed
  let step = null;                         // eased auto-advance step
  let last = performance.now();
  let raf = 0, running = false;

  function layout() {
    cards.forEach((card, i) => {
      const depth = ((-i * CFG.spacing + pos) % total + total) % total - half;
      const scale = CFG.scaleMin + (depth + half) / total * scaleRange;
      // fade in at the back, out at the front, so the wrap-around never pops
      const fromBack = (depth + half) / (CFG.spacing * 1.6);
      const toFront = (half - depth) / (CFG.spacing * 1.2);
      const fade = Math.max(0, Math.min(1, fromBack, toFront));
      card.style.setProperty("--d", `${depth.toFixed(2)}px`);
      card.style.setProperty("--s", scale.toFixed(5));
      card.style.opacity = (fade * CFG.opacity).toFixed(3);
      card.style.zIndex = String(Math.round(5000 + 10 * depth));
      card.style.pointerEvents = fade > .5 ? "" : "none";
      card.tabIndex = fade > .5 ? 0 : -1;
    });
    scene.style.transform = `rotateX(${CFG.cameraTilt + wobble}deg) rotateY(${CFG.cameraRotation}deg)`;
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, .033);
    last = now;
    if (step) {
      const t = Math.min((now - step.start) / (step.dur || CFG.stepDuration), 1);
      const e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      target = step.from + (step.to - step.from) * e;
      if (t === 1) step = null;
    }
    if (reduceMotion) { pos = target; vel = 0; }
    else {
      const f = CFG.springStiffness * (target - pos) - CFG.springDamping * vel;
      vel += f * dt; pos += vel * dt;
      const goal = Math.max(-5, Math.min(5, vel / 200));
      const wf = CFG.springStiffness * (goal - wobble) - CFG.springDamping * wobbleVel;
      wobbleVel += wf * dt; wobble += wobbleVel * dt;
    }
    layout();
    raf = requestAnimationFrame(frame);
  }

  function start() { if (running) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop()  { running = false; cancelAnimationFrame(raf); }

  // Auto-advance: one sleeve forward every few seconds
  let hovering = false;
  let picking = false;
  if (!reduceMotion) {
    setInterval(() => {
      if (!running || hovering || picking || document.hidden) return;
      step = { from: target, to: target + CFG.spacing, start: performance.now() };
    }, CFG.autoAdvanceDelay);
  }

  // Scrolling the page pushes the sleeves along (no scroll hijacking)
  let lastY = window.scrollY;
  window.addEventListener("scroll", () => {
    const y = window.scrollY, dy = y - lastY;
    lastY = y;
    if (running && !picking && y < window.innerHeight * 1.1) { step = null; target += dy * CFG.scrollSensitivity; }
  }, { passive: true });

  // Drag sideways on touch / pen / mouse to scrub the stack
  let drag = null;
  carousel.addEventListener("pointerdown", e => { if (picking) return; drag = { x: e.clientX, y: e.clientY, moved: false }; });
  window.addEventListener("pointermove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 8) return;
    if (!drag.moved && Math.abs(e.clientY - drag.y) > Math.abs(dx)) { drag = null; return; } // vertical = page scroll
    drag.moved = true; step = null;
    target += (e.clientX - drag.x) * 1.1;
    drag.x = e.clientX;
  });
  window.addEventListener("pointerup", () => { if (drag && drag.moved) carousel.dataset.dragged = "1"; drag = null; });

  // Keyboard: arrow keys move the stack while it has focus
  carousel.addEventListener("keydown", e => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    step = { from: target, to: target + (e.key === "ArrowRight" ? CFG.spacing : -CFG.spacing), start: performance.now() };
  });

  // Run only while the stage is on screen
  new IntersectionObserver(([entry]) => { entry.isIntersecting ? start() : stop(); }).observe(carousel);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); else if (window.scrollY < window.innerHeight) start(); });
  layout();

  // Hover / focus caption (bottom right, like the reference)
  const infoTitle = qs(".ix-info__title", info), infoSub = qs(".ix-info__sub", info);
  function showInfo(card) {
    if (!card) { info.dataset.visible = "false"; hovering = false; return; }
    const it = ITEMS[Number(card.dataset.i)];
    infoTitle.textContent = itemTitle(it);
    infoSub.textContent = itemSub(it);
    info.dataset.visible = "true";
    hovering = true;
  }
  scene.addEventListener("pointerover", e => { if (e.pointerType === "mouse") showInfo(e.target.closest(".ix-card")); });
  scene.addEventListener("pointerout",  e => { if (e.pointerType === "mouse" && !e.relatedTarget?.closest?.(".ix-card")) showInfo(null); });
  scene.addEventListener("focusin",  e => showInfo(e.target.closest(".ix-card")));
  scene.addEventListener("focusout", () => showInfo(null));

  // Clicking a sleeve
  const connected = () => typeof state !== "undefined" && state.isConnected;
  const goTo = sel => qs(sel)?.scrollIntoView({ behavior: "smooth" });
  scene.addEventListener("click", e => {
    if (carousel.dataset.dragged) { delete carousel.dataset.dragged; return; }
    const card = e.target.closest(".ix-card");
    if (!card) return;
    if (connected()) { goTo("#record"); return; }
    connectSequence(Number(card.dataset.i));
  });

  /* -------------------------------------------------------
     2b. CONNECT SPOTIFY — a random record is pulled from the
         stack, its sleeve opens, and the record spins while
         the (simulated) connection runs. Then the site turns
         into your personal version.
     ------------------------------------------------------- */
  const startBtn = qs("#ixStart");
  const stage = qs("#index");
  const wait = ms => new Promise(r => setTimeout(r, ms));
  function depthOf(i) { return ((-i * CFG.spacing + pos) % total + total) % total - half; }

  async function connectSequence(chosen) {
    if (picking || connected()) return;
    picking = true;
    if (typeof state !== "undefined") state.isLanding = true;   // blocks the old flow
    startBtn.disabled = true;
    showInfo(null);
    if (window.scrollY > 4) { window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" }); await wait(reduceMotion ? 50 : 650); }

    // 1. flip through the crate and land on a random record
    //    (or bring the one you clicked to the front)
    const snapped = Math.round(target / CFG.spacing) * CFG.spacing;
    let pick;
    if (Number.isInteger(chosen)) {
      pick = chosen;                // you clicked it: that's the one
      step = null; target = pos;
    } else {
      const steps = 5 + Math.floor(Math.random() * layers);
      step = { from: target, to: snapped + steps * CFG.spacing, start: performance.now(), dur: 1700 };
    }
    await wait(reduceMotion || Number.isInteger(chosen) ? 100 : 2150);
    if (!Number.isInteger(pick)) {
      let best = Infinity;
      cards.forEach((c, i) => { const d = Math.abs(depthOf(i) - CFG.spacing); if (d < best) { best = d; pick = i; } });
    }
    const card = cards[pick];
    const it = ITEMS[pick];
    const from = qs(".ix-card__lift", card).getBoundingClientRect();

    // 2. a flat copy that starts exactly where the 3D sleeve is
    const size = Math.round(Math.min(400, window.innerWidth * .46, window.innerHeight * .42));
    const wrap = document.createElement("div");
    wrap.className = "ix-pick";
    wrap.style.setProperty("--pick", size + "px");
    const clone = card.cloneNode(true);
    clone.style.removeProperty("opacity"); clone.style.removeProperty("z-index"); clone.style.removeProperty("--d"); clone.style.removeProperty("--s");
    clone.style.pointerEvents = "none"; clone.tabIndex = -1; clone.setAttribute("aria-hidden", "true");
    qs(".ix-card__disc", clone).dataset.label = it.artist;
    wrap.appendChild(clone);
    const cap = document.createElement("div");
    cap.className = "ix-pick__caption";
    cap.setAttribute("role", "status");
    cap.innerHTML = `<b></b><span class="ix-pick__who"></span>
      <span class="ix-pick__status"><span class="ix-pick__dot" aria-hidden="true"></span><span class="ix-pick__msg">Connecting to Spotify…</span></span>
      <span class="ix-pick__bar" aria-hidden="true"><i></i></span>`;
    qs("b", cap).textContent = it.title;
    qs(".ix-pick__who", cap).textContent = `${it.artist} · ${it.year}`;
    wrap.appendChild(cap);
    document.body.appendChild(wrap);

    const box = wrap.getBoundingClientRect();
    const dx = (from.left + from.width / 2) - (box.left + box.width / 2);
    const dy = (from.top + from.height / 2) - (box.top + box.height / 2);
    const k = Math.max(from.width, from.height) / size * .72;
    card.style.visibility = "hidden";
    stage.classList.add("is-picking");

    // 3. it lifts out of the stack and turns to face you
    if (!reduceMotion) {
      await wrap.animate([
        { transform: `translate(${dx}px, ${dy}px) perspective(1900px) rotateX(${CFG.cameraTilt}deg) rotateY(${CFG.cameraRotation}deg) scale(${k})` },
        { transform: `translate(${dx * .4}px, ${dy * .4 - 60}px) perspective(1900px) rotateX(-8deg) rotateY(-14deg) scale(1.04)`, offset: .55 },
        { transform: "none" }
      ], { duration: 1100, easing: "cubic-bezier(.22,.7,.2,1)", fill: "forwards" }).finished;
      await wait(150);
    }

    // 4. the sleeve opens, the record slides out and starts to spin…
    wrap.classList.add("is-open");
    await wait(reduceMotion ? 0 : 900);
    wrap.classList.add("is-spinning");

    // 5. …while we "connect" (same steps as the old overlay)
    const msgs = (typeof connectionSteps !== "undefined" ? connectionSteps : ["Connecting to Spotify…"]);
    const msg = qs(".ix-pick__msg", cap), bar = qs(".ix-pick__bar i", cap);
    for (let n = 0; n < msgs.length; n++) {
      msg.textContent = msgs[n];
      bar.style.width = `${((n + 1) / msgs.length) * 100}%`;
      await wait(1050);
    }
    const name = typeof spotifyProfile !== "undefined" ? spotifyProfile.name : "";
    msg.textContent = `Spotify connected — welcome, ${name}.`;
    cap.classList.add("is-done");
    await wait(1300);

    // 6. your personal site takes over and the page glides down to
    //    "Side A — A record of your year", where the record lands on the player
    if (typeof state !== "undefined") state.isLanding = false;
    finishConnection();   // no target: runs the four intro scenes, then "See my record" scrolls down
    wrap.classList.add("is-leaving");
    const leave = reduceMotion ? null : wrap.animate([
      { transform: "none", opacity: 1 },
      { transform: `translateY(${window.innerHeight * .55}px) scale(.55)`, opacity: 0 }
    ], { duration: 900, easing: "cubic-bezier(.55,0,.35,1)", fill: "forwards" });
    if (window.Turntable && Turntable.place) { try { Turntable.place(); } catch (err) {} }
    document.body.classList.add("has-landed");
    if (leave) await leave.finished;

    wrap.remove();
    card.style.visibility = "";
    stage.classList.remove("is-picking");
    startBtn.disabled = false;
    picking = false;
  }

  // Every "Connect Spotify" button now runs this sequence (see startConnection in script.js)
  window.ixConnect = () => connectSequence();
  if (startBtn) startBtn.addEventListener("click", () => {
    if (connected()) { goTo("#record"); return; }
    connectSequence();
  });

  /* -------------------------------------------------------
     3. DOT CURSOR (desktop with a mouse only)
     ------------------------------------------------------- */
  const dot = qs("#ixCursor");
  const fine = window.matchMedia("(min-width: 1100px) and (hover: hover) and (pointer: fine)");
  if (dot && !reduceMotion) {
    let tx = 0, ty = 0, cx = 0, cy = 0, seen = false, craf = 0;
    const move = () => {
      cx += (tx - cx) * .45; cy += (ty - cy) * .45;
      dot.style.transform = `translate3d(${cx}px, ${cy}px, 0) translate(-50%, -50%)`;
      craf = Math.abs(tx - cx) + Math.abs(ty - cy) > .15 ? requestAnimationFrame(move) : 0;
    };
    const hide = () => { document.documentElement.removeAttribute("data-dot-cursor"); seen = false; };
    window.addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse" || !fine.matches) return hide();
      tx = e.clientX; ty = e.clientY;
      if (!seen) { cx = tx; cy = ty; seen = true; }
      document.documentElement.setAttribute("data-dot-cursor", "on");
      const el = e.target instanceof Element ? e.target : null;
      const native = el?.closest("input, textarea, select, canvas, [contenteditable]");
      const card = el?.closest(".ix-card");
      const ctl = el?.closest("a, button, label, summary, [role='button']");
      dot.dataset.state = native ? "native" : card ? "media" : ctl ? "control" : "default";
      const accent = ctl ? getComputedStyle(ctl).getPropertyValue("--nav-accent").trim() : "";
      dot.style.setProperty("--dot", accent || "#fff");
      if (!craf) craf = requestAnimationFrame(move);
    }, { passive: true });
    document.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);
  }


  /* -------------------------------------------------------
     4. BOTTOM NAVIGATION — highlight the section on screen
     ------------------------------------------------------- */
  const links = qsa(".ix-nav a");
  const setActive = id => links.forEach(a => {
    const on = a.getAttribute("href") === `#${id}`;
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const watched = qsa("main > section[id]").filter(s => links.some(a => a.getAttribute("href") === `#${s.id}`));
  const navObserver = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting) setActive(en.target.id); });
  }, { rootMargin: "-45% 0px -50% 0px" });
  watched.forEach(s => navObserver.observe(s));

  // On small screens the pill scrolls sideways; keep the active link in view
  new MutationObserver(() => {
    const cur = qs(".ix-nav a[aria-current]");
    if (cur && cur.parentElement.scrollWidth > cur.parentElement.clientWidth) {
      cur.parentElement.scrollTo({ left: cur.offsetLeft - 40, behavior: "smooth" });
    }
  }).observe(qs(".ix-nav") || document.body, { attributes: true, subtree: true, attributeFilter: ["aria-current"] });
})();
