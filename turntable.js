/* =========================================================
   SOUNDPRINT — turntable.js
   ---------------------------------------------------------
   The 3D record player in "Your Record". Uses three.js
   (three.min.js, loaded before this file).

   It does not own any playback logic. It READS the app state
   from script.js (state.isPlaying, state.currentTrack,
   state.elapsed) and CALLS play(), pause(), playTrack(),
   loadTrack() when you touch the player.

   What you can do on it:
     - drag the tonearm onto the record  → plays, and where you
       drop it picks the song (outer groove = first song)
     - click the tonearm or the power button → play / pause
     - drag the record                    → scratch
     - click a floating music note        → play that song
     - drag the empty background          → look around

   Sections:
   1. Settings & helpers
   2. Theme (reads the mood colours from CSS)
   3. Textures (vinyl grooves + label)
   4. Building the scene
   5. Music notes (playlist notes + rising notes)
   6. Interaction
   7. Animation loop
   8. Vinyl crackle sound
   ========================================================= */

(function () {
  if (!window.THREE) return;
  const THREE = window.THREE;

  /* =======================================================
     1. SETTINGS & HELPERS
     ======================================================= */
  const VINYL_R = 1.9;                 // record radius
  const R_OUT = 1.82, R_IN = 0.72;     // grooves run between these radii
  const TOP_Y = 0.17;                  // height of the record surface
  const PIVOT = new THREE.Vector2(2.55, -1.55);   // tonearm pivot (x, z)
  const ARM_LEN = 3.3;                 // pivot → stylus
  const R_REST = 2.9;                  // where the arm rests (outside the record)
  const RPM_SPEED = (33.33 / 60) * Math.PI * 2;   // radians per second
  const FIT_H = 4.7, FIT_W = 5.6;      // half-height / half-width of the scene the camera must keep in frame (fill mode)

  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

  let container, canvas, renderer, scene, camera, raycaster;
  let discGroup, vinylMesh, vinylMats, shine, platter, plinth, plinthTop;
  let armYaw, armTilt, powerBtn, powerMat, noteGroup;
  let totalDuration = 0, boundaries = [];
  let ready = false, visible = true, lastTime = 0, frame = 0;
  let recordIn = 0, recordDropping = false;   // the record starts off the player and is dropped on after connecting

  const view = { theta: 0, phi: 0.92, dist: 11.6, targetTheta: 0, targetPhi: 0.92 };
  const arm = { angle: 0, lift: 1, dragging: false, boost: 0 };
  const disc = { rot: 0, speed: 0, scratching: false, lastAngle: 0, swap: 1 };
  const notes = [];              // the ten playlist notes
  const rising = [];             // little notes that float up while playing
  let hoverNote = -1, lastTrack = -1, lastMood = "", spawnTimer = 0;
  const gravity = { g: 1, target: 1 };   // 1 = normal, 0 = everything floats
  let spindleMesh = null;
  let theme = null, themeSig = "", themeCheckAt = 0;

  /* =======================================================
     2. THEME — read the mood colours from CSS
     ======================================================= */
  function parseColor(value) {
    value = (value || "").trim();
    if (value[0] === "#") return new THREE.Color(value);
    const n = (value.match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number);
    if (n.length < 3) return new THREE.Color(0x888888);
    if (value.startsWith("color(")) return new THREE.Color(n[0], n[1], n[2]);
    return new THREE.Color(n[0] / 255, n[1] / 255, n[2] / 255);
  }

  function readTheme() {
    const css = getComputedStyle(document.body);
    const get = name => parseColor(css.getPropertyValue(name));
    return {
      vinyl: get("--vinyl"), label: get("--label"), labelInk: get("--label-ink"),
      sleeve: get("--sleeve"), ink: get("--ink"), accent: get("--accent"), bg: get("--bg"),
      title: (typeof state !== "undefined" && state.record.title) || "Your Year"
    };
  }

  function applyTheme(force) {
    const t = readTheme();
    const sig = [t.vinyl, t.label, t.labelInk, t.sleeve, t.ink, t.accent].map(c => c.getHexString()).join("") + t.title;
    if (!force && sig === themeSig) return;
    themeSig = sig;
    theme = t;

    drawVinyl();
    // vintage: walnut plinth + brass platter, whatever the mood
    plinth.material.color.set(0x0e0e0e);
    plinthTop.material.color.set(0x1c1c1c);
    platter.material.color.set(0x2b2b2b);
    notes.forEach((note, i) => { note.userData.mat.color.copy(t.ink); });
  }

  /* =======================================================
     3. TEXTURES
     ======================================================= */
  const vinylCanvas = document.createElement("canvas");
  vinylCanvas.width = vinylCanvas.height = 1024;
  let vinylTexture;

  const css3 = c => `#${c.getHexString()}`;

  let vinylStyle = "classic";
  window.setVinylStyle = name => { vinylStyle = name; drawVinyl(); };

  function drawVinyl() {
    const S = 1024, ctx = vinylCanvas.getContext("2d"), c = S / 2, k = c / VINYL_R;
    const t = theme;

    ctx.fillStyle = css3(t.vinyl);
    ctx.fillRect(0, 0, S, S);
    // darker towards the edge
    const edge = ctx.createRadialGradient(c, c, c * 0.5, c, c, c);
    edge.addColorStop(0, "rgba(0,0,0,0)");
    edge.addColorStop(1, "rgba(0,0,0,.42)");
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, S, S);

    // vinyl styles (flat colour treatments, like pressing variants)
    if (vinylStyle === "swirl" && ctx.createConicGradient) {
      const g = ctx.createConicGradient(0.4, c, c);
      ["#e8b4c8", "#b9c6f0", "#f3e3b5", "#bfe3d0", "#e8b4c8"].forEach((col, i, a) => g.addColorStop(i / (a.length - 1), col));
      ctx.globalAlpha = 0.9; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(c, c, VINYL_R * k, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    } else if (vinylStyle === "clear") {
      ctx.fillStyle = "#cfe3cf"; ctx.beginPath(); ctx.arc(c, c, VINYL_R * k, 0, Math.PI * 2); ctx.fill();
      for (let r = 0.7 * k; r < VINYL_R * k; r += 26) {
        ctx.strokeStyle = "rgba(60,110,70,.45)"; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (vinylStyle === "painted") {
      ctx.fillStyle = "#1a1613"; ctx.beginPath(); ctx.arc(c, c, VINYL_R * k, 0, Math.PI * 2); ctx.fill();
    }
    // fine grooves
    for (let r = 0.66 * k; r < VINYL_R * k - 4; r += 2.3) {
      ctx.strokeStyle = `rgba(0,0,0,${0.08 + 0.08 * ((r * 7) % 3 / 3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
    }
    // gaps between songs (the space between songs is shiny and smooth)
    boundaries.forEach(f => {
      const r = (R_OUT - f * (R_OUT - R_IN)) * k;
      ctx.strokeStyle = "rgba(255,255,255,.28)"; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c, c, r + 3.5, 0, Math.PI * 2); ctx.stroke();
    });
    // lead-in ring
    ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(c, c, (VINYL_R - 0.05) * k, 0, Math.PI * 2); ctx.stroke();

    // splatter + bold accent rings on the vinyl (the "cool pressing" look)
    const rnd = (() => { let x = 7; return () => (x = (x * 16807) % 2147483647) / 2147483647; })();
    const mood = document.body.dataset.mood || "melancholic";
    ctx.save();
    ctx.beginPath(); ctx.arc(c, c, (VINYL_R - 0.04) * k, 0, Math.PI * 2); ctx.clip();
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2, rr = (0.66 + rnd() * 0.32) * k * VINYL_R;
      ctx.fillStyle = i % 5 === 0 ? "rgba(255,244,220,.7)" : css3(t.accent); ctx.globalAlpha = 0.35 + rnd() * 0.45;
      ctx.beginPath(); ctx.arc(c + Math.cos(a) * rr, c + Math.sin(a) * rr, 2 + rnd() * 9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore(); ctx.globalAlpha = 1;
    ctx.strokeStyle = css3(t.accent); ctx.globalAlpha = 0.9; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(c, c, (VINYL_R - 0.11) * k, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3; ctx.setLineDash([4, 12]);
    ctx.beginPath(); ctx.arc(c, c, (VINYL_R - 0.2) * k, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;

    // label
    const lr = 0.62 * k;
    ctx.fillStyle = css3(t.label);
    ctx.beginPath(); ctx.arc(c, c, lr, 0, Math.PI * 2); ctx.fill();
    if (vinylStyle === "painted") {
      const cols = ["#c9683a", "#e3c08c", "#b9c6e0", "#f1e6d2", "#7b8a68"];
      for (let i = 0; i < 26; i++) {
        ctx.strokeStyle = cols[i % cols.length]; ctx.lineWidth = 9 + (i % 4) * 3; ctx.globalAlpha = 0.85;
        const a0 = i * 0.7, rr = lr * (0.25 + (i % 7) * 0.1);
        ctx.beginPath(); ctx.arc(c, c, rr, a0, a0 + 1.6 + (i % 3) * 0.5); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // sunburst rays on the label
    ctx.fillStyle = css3(t.labelInk); ctx.globalAlpha = 0.1;
    for (let i = 0; i < 28; i += 2) {
      ctx.beginPath(); ctx.moveTo(c, c);
      ctx.arc(c, c, lr, (i / 28) * Math.PI * 2, ((i + 1) / 28) * Math.PI * 2); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = css3(t.labelInk); ctx.globalAlpha = 0.25; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(c, c, lr - 8, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    // a ring of little stars around the label
    const drawIcon = (name, x, y, size, color, rot) => {
      const p = (typeof ICON_PATHS !== "undefined") && ICON_PATHS[name]; if (!p) return;
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.scale(size / 24, size / 24); ctx.translate(-12, -12);
      ctx.fillStyle = color; ctx.fill(new Path2D(p)); ctx.restore();
    };
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      drawIcon(i % 2 ? "sparkle" : "star", c + Math.cos(a) * lr * 1.2, c + Math.sin(a) * lr * 1.2, i % 2 ? 22 : 16, css3(t.label), a);
    }

    ctx.fillStyle = css3(t.labelInk);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "500 17px 'IBM Plex Mono', monospace";
    ctx.fillText("S O U N D P R I N T", c, c - lr * 0.62);
    ctx.fillText("SIDE A", c, c + lr * 0.7);
    // title, wrapped to two lines
    // title, wrapped to two lines, each line shrunk to fit the label
    const maxW = lr * 1.45;
    let size = 40;
    const setFont = px => { ctx.font = `800 ${px}px Archivo, "Arial Narrow", sans-serif`; };
    setFont(size);
    const words = String(t.title).toUpperCase().split(" "), lines = [];
    let line = "";
    words.forEach(w => {
      const test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    });
    lines.push(line);
    const shown = lines.slice(0, 3);
    const widest = Math.max(...shown.map(ln => ctx.measureText(ln).width));
    if (widest > maxW) { size = Math.max(22, Math.floor(size * maxW / widest)); setFont(size); }
    const lh = size * 1.02;
    shown.forEach((ln, i, arr) => ctx.fillText(ln, c, c - lr * 0.2 + (i - (arr.length - 1) / 2) * lh - 2));
    const moodIcon = { happy: "sun", calm: "moon", melancholic: "drop", romantic: "heart", intense: "bolt" }[mood] || "star";
    drawIcon(moodIcon, c, c + lr * 0.4, 62, css3(t.labelInk), 0);

    // spindle hole
    ctx.fillStyle = "rgba(0,0,0,.8)";
    ctx.beginPath(); ctx.arc(c, c, 7, 0, Math.PI * 2); ctx.fill();

    if (vinylTexture) vinylTexture.needsUpdate = true;
  }

  function makeShineTexture() {
    const S = 512, cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const ctx = cv.getContext("2d");
    if (ctx.createConicGradient) {
      const g = ctx.createConicGradient(0.35, S / 2, S / 2);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.04, "rgba(255,255,255,.34)");
      g.addColorStop(0.1, "rgba(255,255,255,0)");
      g.addColorStop(0.5, "rgba(255,255,255,0)");
      g.addColorStop(0.55, "rgba(255,255,255,.24)");
      g.addColorStop(0.62, "rgba(255,255,255,0)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    }
    return new THREE.CanvasTexture(cv);
  }

  /* =======================================================
     4. BUILDING THE SCENE
     ======================================================= */
  function metal(color, shininess) {
    return new THREE.MeshPhongMaterial({ color, shininess: shininess || 80, specular: 0x999999 });
  }

  function build() {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
    raycaster = new THREE.Raycaster();

    // lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.34));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445060, 0.28));
    const sun = new THREE.DirectionalLight(0xffffff, 0.72);
    sun.position.set(-4.5, 9, 5.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 });
    scene.add(sun);

    // soft ground shadow
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.28 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.62; ground.receiveShadow = true;
    scene.add(ground);

    // plinth (the base)
    plinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.6, 5.6), new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.55, metalness: 0.1 }));
    plinth.position.y = -0.3; plinth.castShadow = plinth.receiveShadow = true;
    scene.add(plinth);
    plinthTop = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.04, 5.4), new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.8 }));
    plinthTop.position.y = 0.005; plinthTop.receiveShadow = true;
    scene.add(plinthTop);
    [[-3.2, -2.4], [3.2, -2.4], [-3.2, 2.4], [3.2, 2.4]].forEach(([x, z]) => {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.1, 20), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }));
      foot.position.set(x, -0.65, z); scene.add(foot);
    });

    // platter
    platter = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 0.14, 64), metal(0x8d8f93, 60));
    platter.position.y = 0.09; platter.castShadow = platter.receiveShadow = true;
    scene.add(platter);

    // the record
    vinylTexture = new THREE.CanvasTexture(vinylCanvas);
    vinylTexture.anisotropy = 8;
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 });
    const topMat = new THREE.MeshStandardMaterial({ map: vinylTexture, roughness: 0.38, metalness: 0.15 });
    vinylMats = [sideMat, topMat, sideMat];
    vinylMesh = new THREE.Mesh(new THREE.CylinderGeometry(VINYL_R, VINYL_R, 0.03, 96), vinylMats);
    vinylMesh.castShadow = true;
    vinylMesh.userData.kind = "vinyl";
    discGroup = new THREE.Group();
    discGroup.position.y = TOP_Y - 0.015;
    discGroup.add(vinylMesh);
    scene.add(discGroup);

    // light reflection that stays still while the record turns
    shine = new THREE.Mesh(
      new THREE.CircleGeometry(VINYL_R - 0.03, 64),
      new THREE.MeshBasicMaterial({ map: makeShineTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    shine.rotation.x = -Math.PI / 2; shine.position.y = TOP_Y + 0.004;
    scene.add(shine);

    // spindle
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 16), metal(0xdddddd, 120));
    spindle.position.y = TOP_Y + 0.1; scene.add(spindle); spindleMesh = spindle;

    // power button + decorative controls
    powerMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.4, emissive: 0x000000 });
    powerBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 28), powerMat);
    powerBtn.position.set(-2.75, 0.07, 2.05); powerBtn.castShadow = true;
    powerBtn.userData.kind = "power";
    scene.add(powerBtn);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.025, 8, 32), metal(0xbbbbbb));
    ring.rotation.x = Math.PI / 2; ring.position.set(-2.75, 0.04, 2.05); scene.add(ring);
    const rpm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.07, 24), metal(0x999999));
    rpm.position.set(-2.0, 0.06, 2.05); scene.add(rpm);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.01, 0.9), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    slot.position.set(3.0, 0.03, 1.1); scene.add(slot);
    const knob = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.16), metal(0xcccccc));
    knob.position.set(3.0, 0.08, 0.95); scene.add(knob);

    buildArm();
    buildNotes();
  }

  // Position of the stylus tip for a given distance from the record centre.
  function needleAt(r) {
    const d = PIVOT.length();
    const ux = PIVOT.x / d, uz = PIVOT.y / d;
    const x = (d * d + r * r - ARM_LEN * ARM_LEN) / (2 * d);
    const h = Math.sqrt(Math.max(r * r - x * x, 0));
    return new THREE.Vector2(x * ux + h * -uz, x * uz + h * ux);
  }
  function angleForR(r) {
    const n = needleAt(r);
    return Math.atan2(n.x - PIVOT.x, n.y - PIVOT.y);
  }
  function radiusForAngle(a) {
    const x = PIVOT.x + ARM_LEN * Math.sin(a), z = PIVOT.y + ARM_LEN * Math.cos(a);
    return Math.hypot(x, z);
  }

  function buildArm() {
    const chrome = metal(0xc9ccd0, 140);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.5 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.34, 32), metal(0x2a2a2a, 40));
    base.position.set(PIVOT.x, 0.19, PIVOT.y); base.castShadow = true; scene.add(base);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 32), chrome);
    cap.position.set(PIVOT.x, 0.4, PIVOT.y); scene.add(cap);

    armYaw = new THREE.Group();
    armYaw.position.set(PIVOT.x, 0.44, PIVOT.y);
    armTilt = new THREE.Group();
    armYaw.add(armTilt);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, ARM_LEN - 0.1, 16), chrome);
    rod.rotation.x = Math.PI / 2; rod.position.z = (ARM_LEN - 0.1) / 2; rod.castShadow = true;
    const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 24), dark);
    weight.rotation.x = Math.PI / 2; weight.position.z = -0.6; weight.castShadow = true;
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 12), chrome);
    stub.rotation.x = Math.PI / 2; stub.position.z = -0.3;
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.46), chrome);
    shell.position.set(0, 0, ARM_LEN - 0.02); shell.castShadow = true;
    const cart = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.16, 0.24), new THREE.MeshStandardMaterial({ color: 0xe04a2f, roughness: 0.5 }));
    cart.position.set(0, -0.1, ARM_LEN + 0.04);
    cart.userData.accent = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.1, 8), metal(0xffffff));
    tip.rotation.x = Math.PI; tip.position.set(0, -0.23, ARM_LEN + 0.08);
    armTilt.add(rod, weight, stub, shell, cart, tip);
    // a generous invisible hit area so the arm is easy to grab
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, ARM_LEN + 0.8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.z = ARM_LEN / 2 - 0.1;
    armTilt.add(hit);

    armYaw.userData.kind = "arm";
    scene.add(armYaw);
    arm.angle = angleForR(R_REST);
  }

  /* =======================================================
     5. MUSIC NOTES
     The ten playlist songs float behind the player as 3D notes.
     The current song glows. Click one to play it.
     ======================================================= */
  let noteGeometries = null;

  function makeNoteGeometries() {
    const head = new THREE.SphereGeometry(0.2, 24, 16);
    head.scale(1.25, 0.8, 1);
    head.rotateZ(0.35);
    const stem = new THREE.CylinderGeometry(0.035, 0.035, 0.95, 10);
    stem.translate(0.22, 0.47, 0);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.12, -0.08, 0.38, -0.12, 0.38, -0.5);
    shape.lineTo(0.38, -0.66);
    shape.bezierCurveTo(0.34, -0.38, 0.12, -0.3, 0, -0.26);
    shape.closePath();
    const flag = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false });
    flag.translate(0.25, 0.95, -0.03);
    return { head, stem, flag };
  }

  function makeNote(material) {
    if (!noteGeometries) noteGeometries = makeNoteGeometries();
    const g = new THREE.Group();
    [noteGeometries.head, noteGeometries.stem, noteGeometries.flag].forEach(geo => {
      const m = new THREE.Mesh(geo, material);
      m.castShadow = true;
      g.add(m);
    });
    g.position.y = -0.4;      // centre the note on its own origin
    const wrap = new THREE.Group();
    wrap.add(g);
    return wrap;
  }

  function buildNotes() {
    noteGroup = new THREE.Group();
    scene.add(noteGroup);
    const count = tracks.length;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.2, emissive: 0x000000 });
      const note = makeNote(mat);
      const a = THREE.MathUtils.lerp(-1.22, 1.22, i / (count - 1));
      note.userData = {
        kind: "note", index: i, mat,
        base: new THREE.Vector3(Math.sin(a) * 4.4, 1.55 + Math.cos(a * 2) * 0.3, -2.0 - Math.cos(a) * 1.6),
        scale: 0.8,
        free: new THREE.Vector3(), vel: new THREE.Vector3(), spin: new THREE.Vector3(), extra: new THREE.Vector3()
      };
      note.position.copy(note.userData.base);
      note.scale.setScalar(0.8);
      noteGroup.add(note);
      notes.push(note);
    }
  }

  function spawnRising(dt) {
    spawnTimer -= dt;
    if (spawnTimer > 0 || !theme) return;
    spawnTimer = 0.45 + Math.random() * 0.4;
    const mat = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0 });
    const n = makeNote(mat);
    const a = Math.random() * Math.PI * 2, r = 0.9 + Math.random() * 0.9;
    n.position.set(Math.cos(a) * r, 0.4, Math.sin(a) * r);
    n.userData = { mat, life: 0, speed: 0.55 + Math.random() * 0.35, sway: Math.random() * 6, x0: n.position.x, z0: n.position.z };
    n.scale.setScalar(0.34 + Math.random() * 0.14);
    scene.add(n);
    rising.push(n);
  }

  function updateRising(dt) {
    for (let i = rising.length - 1; i >= 0; i--) {
      const n = rising[i], u = n.userData;
      u.life += dt;
      const t = u.life / 3.4;
      n.position.y = 0.4 + u.life * u.speed * 1.5;
      n.position.x = u.x0 + Math.sin(u.life * 1.6 + u.sway) * 0.25;
      n.position.z = u.z0 + Math.cos(u.life * 1.3 + u.sway) * 0.15;
      n.rotation.y += dt * 1.2;
      u.mat.opacity = Math.sin(clamp(t, 0, 1) * Math.PI) * 0.9;
      if (t >= 1) { scene.remove(n); u.mat.dispose(); rising.splice(i, 1); }
    }
  }

  /* =======================================================
     6. INTERACTION
     ======================================================= */
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2);
  const hitPoint = new THREE.Vector3();
  let drag = null;     // { kind, startX, startY, moved }

  function setPointer(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }

  function pickKind() {
    const targets = [armYaw, powerBtn, vinylMesh, ...notes];
    const hits = raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      let obj = hit.object;
      while (obj && !obj.userData.kind) obj = obj.parent;
      if (obj) return { kind: obj.userData.kind, index: obj.userData.index };
    }
    return { kind: "none" };
  }

  function groundPoint() {
    return raycaster.ray.intersectPlane(plane, hitPoint) ? hitPoint : null;
  }

  function onDown(event) {
    if (!ready) return;
    setPointer(event);
    const picked = pickKind();
    drag = { kind: picked.kind, index: picked.index, startX: event.clientX, startY: event.clientY, moved: false, lastX: event.clientX, lastY: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    if (picked.kind === "arm") { arm.dragging = true; }
    if (picked.kind === "vinyl") {
      const p = groundPoint();
      if (p) { disc.scratching = true; disc.lastAngle = Math.atan2(p.x, p.z); }
    }
  }

  function onMove(event) {
    setPointer(event);
    if (!drag) {                 // just hovering
      const picked = pickKind();
      hoverNote = picked.kind === "note" ? picked.index : -1;
      canvas.style.cursor = picked.kind === "none" ? "grab" : picked.kind === "vinyl" ? "ew-resize" : "pointer";
      return;
    }
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true;

    if (drag.kind === "arm" && drag.moved) {
      const p = groundPoint();
      if (p) {
        const a1 = angleForR(R_IN - 0.12), a2 = angleForR(R_REST);
        arm.angle = clamp(Math.atan2(p.x - PIVOT.x, p.z - PIVOT.y), Math.min(a1, a2), Math.max(a1, a2));
      }
    } else if (drag.kind === "vinyl" && disc.scratching) {
      const p = groundPoint();
      if (p) {
        const a = Math.atan2(p.x, p.z);
        let delta = a - disc.lastAngle;
        if (delta > Math.PI) delta -= Math.PI * 2;
        if (delta < -Math.PI) delta += Math.PI * 2;
        disc.rot += delta;
        disc.speed = delta / Math.max((event.timeStamp - (drag.lastT || event.timeStamp - 16)) / 1000, 0.008);
        disc.lastAngle = a;
        drag.lastT = event.timeStamp;
      }
    } else if (drag.kind === "none") {
      view.targetTheta = clamp(view.targetTheta - (event.clientX - drag.lastX) * 0.006, -0.95, 0.95);
      view.targetPhi = clamp(view.targetPhi - (event.clientY - drag.lastY) * 0.005, 0.35, 1.3);
      canvas.style.cursor = "grabbing";
    }
    drag.lastX = event.clientX; drag.lastY = event.clientY;
  }

  function onUp(event) {
    if (!drag) return;
    const d = drag; drag = null;
    arm.dragging = false;
    disc.scratching = false;
    canvas.style.cursor = "grab";

    if (d.kind === "arm") {
      if (!d.moved) { togglePlay(); return; }
      const r = radiusForAngle(arm.angle);
      if (r <= R_OUT + 0.06 && r >= R_IN - 0.1) dropAt(r); else pause();
    } else if (d.kind === "power" && !d.moved) {
      togglePlay();
    } else if (d.kind === "none" && !d.moved) {
      toggleGravity();
    } else if (d.kind === "note" && !d.moved) {
      if (d.index === state.currentTrack) togglePlay(); else playTrack(d.index);
    }
  }

  // Needle dropped at radius r → pick the song and the moment in it
  function dropAt(r) {
    const f = clamp((R_OUT - r) / (R_OUT - R_IN), 0, 0.9999);
    let time = f * totalDuration, index = 0;
    for (let i = 0; i < tracks.length; i++) {
      const len = toSeconds(tracks[i].duration);
      if (time < len) { index = i; break; }
      time -= len;
    }
    loadTrack(index);
    state.elapsed = time;
    updateProgress();
    play();
  }

  function progressFraction() {
    let before = 0;
    for (let i = 0; i < state.currentTrack; i++) before += toSeconds(tracks[i].duration);
    return clamp((before + state.elapsed) / totalDuration, 0, 1);
  }

  /* =======================================================
     7. ANIMATION LOOP
     ======================================================= */
  function resize() {
    const w = container.clientWidth;
    if (!w) return;
    // "fill" mode: the canvas takes the height CSS gives it (the landing page).
    // Otherwise it keeps a fixed aspect ratio.
    const fill = container.hasAttribute("data-fill") && container.clientHeight > 0;
    const h = fill ? container.clientHeight : Math.round(w * (w < 560 ? 0.95 : 0.82));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 560 ? 44 : 34;
    camera.updateProjectionMatrix();
    if (fill) {
      // pull the camera in until the plinth and the floating notes just fit
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      view.dist = Math.max(FIT_H / tanHalf, FIT_W / (tanHalf * camera.aspect));
    }
  }

  function updateCamera(dt) {
    view.theta += (view.targetTheta - view.theta) * damp(6, dt);
    view.phi += (view.targetPhi - view.phi) * damp(6, dt);
    const s = Math.sin(view.phi);
    camera.position.set(Math.sin(view.theta) * s * view.dist, Math.cos(view.phi) * view.dist, Math.cos(view.theta) * s * view.dist + 0.4);
    camera.lookAt(0, 0.45, 0.2);
  }

  function updateOverlay() {
    const playBtn = document.getElementById("ttPlay");
    if (playBtn) playBtn.textContent = state.isPlaying ? "Pause" : "Play";
    const gBtn = document.getElementById("ttGravity");
    if (gBtn) { gBtn.textContent = gravity.target < 0.5 ? "Put it back down" : "Float the record"; gBtn.classList.toggle("is-active", gravity.target < 0.5); }
    const tip = document.getElementById("ttTip");
    if (tip) {
      if (hoverNote >= 0 && ready) {
        const note = notes[hoverNote];
        const v = note.position.clone().add(new THREE.Vector3(0, 0.55, 0)).project(camera);
        const x = (v.x * 0.5 + 0.5) * canvas.clientWidth, y = (-v.y * 0.5 + 0.5) * canvas.clientHeight;
        const track = tracks[hoverNote];
        tip.textContent = `${sideLabel(hoverNote)} · ${track.title}`;
        tip.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
        tip.classList.add("is-on");
      } else tip.classList.remove("is-on");
    }
  }

  function tick(time) {
    requestAnimationFrame(tick);
    if (!ready || !visible) { lastTime = time; return; }
    const dt = Math.min((time - lastTime) / 1000 || 0.016, 0.05);
    lastTime = time; frame++;

    // theme follows the mood (checked a few times a second)
    if (time > themeCheckAt) { themeCheckAt = time + 120; applyTheme(false); }
    const mood = document.body.dataset.mood;
    if (mood !== lastMood) { if (lastMood) disc.swap = 0; lastMood = mood; }   // new mood → swap the record

    // song changed → lift the needle for a moment
    if (state.currentTrack !== lastTrack) { if (lastTrack >= 0 && state.isPlaying) arm.boost = 1; lastTrack = state.currentTrack; }
    arm.boost = Math.max(0, arm.boost - dt * 1.8);

    // record spin
    if (!disc.scratching) {
      const target = state.isPlaying ? RPM_SPEED : 0;
      disc.speed += (target - disc.speed) * damp(state.isPlaying ? 2.6 : 1.1, dt);
      disc.rot += disc.speed * dt;
    }
    discGroup.rotation.y = disc.rot;

    // gravity off: the record lifts off the platter and tilts, like it is floating
    const free = 1 - gravity.g;
    gravity.g += (gravity.target - gravity.g) * damp(2.2, dt);
    const tt = time / 1000;
    const floatLift = free * (1.15 + Math.sin(tt * 1.4) * 0.14);
    discGroup.rotation.x = free * (0.45 + Math.sin(tt * 0.9) * 0.1);
    discGroup.rotation.z = free * Math.sin(tt * 0.7) * 0.14;
    if (spindleMesh) spindleMesh.visible = gravity.g > 0.92;

    // record swap animation (lift + drop when the mood changes)
    if (disc.swap < 1) {
      disc.swap = Math.min(1, disc.swap + dt / 0.9);
      discGroup.position.y = TOP_Y - 0.015 + Math.sin(disc.swap * Math.PI) * 1.1 + floatLift;
      shine.visible = disc.swap > 0.95 && free < 0.05;
    } else { discGroup.position.y = TOP_Y - 0.015 + floatLift; shine.visible = free < 0.05; }

    // landing: the record falls onto the platter after "Connect Spotify"
    if (recordDropping && recordIn < 1) recordIn = Math.min(1, recordIn + dt / 1.15);
    discGroup.visible = recordIn > 0;
    if (recordIn < 1) {
      const k = 1 - recordIn;
      discGroup.position.y += k * k * 4.2;
      discGroup.rotation.x += k * 0.5;
      disc.rot += k * dt * 6;
      shine.visible = false;
    }
    if (recordIn <= 0 && spindleMesh) spindleMesh.visible = true;

    // tonearm
    if (!arm.dragging) {
      const r = state.isPlaying ? R_OUT - progressFraction() * (R_OUT - R_IN) : R_REST;
      const targetAngle = angleForR(r);
      arm.angle += (targetAngle - arm.angle) * damp(state.isPlaying ? 3.2 : 2.4, dt);
      const targetLift = state.isPlaying ? Math.max(arm.boost * 0.9, Math.abs(arm.angle - targetAngle) > 0.08 ? 0.8 : 0) : 1;
      arm.lift += (targetLift - arm.lift) * damp(5, dt);
    } else {
      const onRecord = radiusForAngle(arm.angle) <= R_OUT + 0.06;
      arm.lift += ((onRecord ? 0.25 : 0.7) - arm.lift) * damp(8, dt);
    }
    arm.lift = Math.max(arm.lift, 1 - gravity.g);
    armYaw.rotation.y = arm.angle;
    armTilt.rotation.x = -0.14 * arm.lift;

    // power button glows while playing
    powerMat.emissive.copy(theme ? theme.accent : new THREE.Color(0xff5533)).multiplyScalar(state.isPlaying ? 0.9 : 0);
    powerBtn.position.y = drag && drag.kind === "power" ? 0.04 : 0.07;

    // playlist notes
    const t = time / 1000;
    const gravityOff = gravity.target < 0.5;
    notes.forEach((note, i) => {
      const u = note.userData, current = i === state.currentTrack, hover = i === hoverNote;
      const target = current ? 1.25 : hover ? 1.0 : 0.8;
      u.scale += (target - u.scale) * damp(8, dt);
      note.scale.setScalar(u.scale);
      const homeY = u.base.y + Math.sin(t * 1.3 + i * 0.9) * 0.1 + (current && state.isPlaying ? Math.sin(t * 5) * 0.04 : 0);
      if (gravityOff && !u.floating) {      // just lost gravity: start drifting from where we are
        u.floating = true;
        u.free.set(u.base.x, homeY, u.base.z);
        u.vel.set((Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 0.8, (Math.random() - 0.5) * 1.4);
        u.spin.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
      }
      if (u.floating) {
        if (gravityOff) {
          u.free.addScaledVector(u.vel, dt);
          u.vel.x += (Math.random() - 0.5) * dt * 2; u.vel.y += (Math.random() - 0.5) * dt * 2; u.vel.z += (Math.random() - 0.5) * dt * 2;
          if (u.free.x < -4.6 || u.free.x > 4.6) u.vel.x *= -1;
          if (u.free.y < 0.9 || u.free.y > 4.8) u.vel.y *= -1;
          if (u.free.z < -3.6 || u.free.z > 2.2) u.vel.z *= -1;
          u.free.x = clamp(u.free.x, -4.7, 4.7); u.free.y = clamp(u.free.y, 0.8, 4.9); u.free.z = clamp(u.free.z, -3.7, 2.3);
          u.extra.addScaledVector(u.spin, dt);
        } else {
          u.extra.multiplyScalar(Math.max(0, 1 - dt * 3));
          if (gravity.g > 0.985) u.floating = false;
        }
        const k = gravityOff ? 1 : gravity.g;           // blend back to the shelf as gravity returns
        note.position.set(
          THREE.MathUtils.lerp(u.free.x, u.base.x, k),
          THREE.MathUtils.lerp(u.free.y, homeY, k),
          THREE.MathUtils.lerp(u.free.z, u.base.z, k));
        if (!gravityOff) u.free.lerp(new THREE.Vector3(u.base.x, homeY, u.base.z), damp(3, dt));
      } else {
        note.position.set(u.base.x, homeY, u.base.z);
      }
      note.rotation.y = Math.sin(t * 0.6 + i) * 0.5 + (current ? t * (state.isPlaying ? 1.6 : 0.5) : 0) + u.extra.y;
      note.rotation.z = Math.sin(t * 0.9 + i * 1.7) * 0.08 + u.extra.z;
      note.rotation.x = u.extra.x;
      if (theme) {
        u.mat.color.copy(current ? theme.accent : theme.ink);
        u.mat.emissive.copy(theme.accent).multiplyScalar(current ? 0.55 + (state.isPlaying ? Math.sin(t * 6) * 0.15 : 0) : hover ? 0.2 : 0);
        u.mat.opacity = 1;
      }
    });

    // rising notes while playing
    if (state.isPlaying) spawnRising(dt);
    updateRising(dt);

    // crackle follows play state
    Crackle.set(state.isPlaying);

    updateCamera(dt);
    if (frame % 3 === 0) updateOverlay();
    renderer.render(scene, camera);
  }

  function toggleGravity() {
    if (document.body.classList.contains("no-gravity")) return;     // switched off in the Lab
    gravity.target = gravity.target < 0.5 ? 1 : 0;
  }

  /* =======================================================
     8. VINYL CRACKLE (generated noise, no audio files)
     ======================================================= */
  const Crackle = (function () {
    let ctx = null, gain = null, source = null, on = true, playing = false;

    function build() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      const length = ctx.sampleRate * 4;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        let v = (Math.random() * 2 - 1) * 0.018;                      // soft hiss
        if (Math.random() < 0.00045) v += (Math.random() * 2 - 1) * 0.55;   // pops
        data[i] = v;
      }
      source = ctx.createBufferSource();
      source.buffer = buffer; source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "highpass"; filter.frequency.value = 700;
      gain = ctx.createGain(); gain.gain.value = 0;
      source.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
      source.start();
      return true;
    }

    function apply() {
      if (!playing || !on) { if (gain) gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2); return; }
      if (!ctx && !build()) return;
      if (ctx.state === "suspended") ctx.resume();
      gain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.4);
    }

    return {
      set(isPlaying) { if (isPlaying !== playing) { playing = isPlaying; apply(); } },
      toggle() { on = !on; apply(); return on; }
    };
  })();

  /* =======================================================
     PUBLIC: init (called by script.js once the fake connection ends)
     ======================================================= */
  window.Turntable = {
    drop() { disc.swap = 1; recordDropping = true; },
    place() { disc.swap = 1; recordDropping = true; recordIn = 1; },
    hasRecord() { return recordIn > 0; },
    // The platter's record as seen by the camera, in canvas CSS pixels (used by the landing animation)
    discScreen() {
      if (!ready) return null;
      camera.updateMatrixWorld();
      const W = canvas.clientWidth, H = canvas.clientHeight;
      const pt = (x, z) => { const v = new THREE.Vector3(x, TOP_Y, z).project(camera); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H }; };
      const c = pt(0, 0), l = pt(-VINYL_R, 0), r = pt(VINYL_R, 0), f = pt(0, VINYL_R), b = pt(0, -VINYL_R);
      const w = Math.hypot(r.x - l.x, r.y - l.y), h = Math.hypot(f.x - b.x, f.y - b.y);
      return { x: c.x, y: c.y, w, h, squash: h / w };
    },
    init(el) {
      if (ready || !el) return ready;
      container = el;
      canvas = el.querySelector("canvas");
      try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      } catch (error) {
        return false;                                   // no WebGL → the 2D record stays
      }
      renderer.setClearColor(0x000000, 0);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      totalDuration = tracks.reduce((sum, t) => sum + toSeconds(t.duration), 0);
      let acc = 0;
      boundaries = tracks.slice(0, -1).map(t => (acc += toSeconds(t.duration)) / totalDuration);

      build();
      applyTheme(true);
      if (document.fonts && document.fonts.load) {
        // the label is painted on a canvas, so wait for the web fonts and paint it again
        Promise.all([document.fonts.load("800 40px Archivo"), document.fonts.load("500 17px 'IBM Plex Mono'")])
          .then(() => applyTheme(true)).catch(() => {});
      }
      resize();
      new ResizeObserver(resize).observe(container);
      new IntersectionObserver(entries => { visible = entries[0].isIntersecting; }, { rootMargin: "100px" }).observe(container);

      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);
      canvas.addEventListener("pointerleave", () => { hoverNote = -1; });

      const playBtn = document.getElementById("ttPlay");
      if (playBtn) playBtn.addEventListener("click", () => togglePlay());
      const gravityBtn = document.getElementById("ttGravity");
      if (gravityBtn) gravityBtn.addEventListener("click", toggleGravity);
      const noiseBtn = document.getElementById("ttNoise");
      if (noiseBtn) noiseBtn.addEventListener("click", () => {
        const isOn = Crackle.toggle();
        noiseBtn.textContent = isOn ? "Crackle on" : "Crackle off";
        noiseBtn.classList.toggle("is-active", isOn);
      });

      document.body.classList.add("has-3d");
      ready = true;
      requestAnimationFrame(tick);
      return true;
    }
  };
})();
